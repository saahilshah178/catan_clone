// Corsair Reach bot-vs-bot tournament harness.
// Usage: node test/ep/sim.js <games> <levelsCSV> [seedBase] [--views=N] [--verbose] [--set=level.key=value ...]
//   e.g. node test/ep/sim.js 40 hard,medium,medium,easy
//        node test/ep/sim.js 12 hard,medium,medium,easy,easy,medium   (5-6 levels: the 5-6 chart and the
//        paired-players turn; player 2's parts are counted and checked too; 7-8 levels: the 7-8 chart, and
//        player 2 four seats to the left)
// Levels rotate through the seats from game to game so seat order cannot bias the result. Every bot action
// is checked with E.tryApply on the full state and core invariants are checked after each one.
// --views=N (default 1 in 4 games): in those games every bot decides from E.viewFor(state, p) — what that
// player may see — and the action is applied to the full state; each such decision is also compared with the
// decision taken on the full state (they must be identical: the bots may not peek at hidden information).
const EP = require('./load.js');
const E = EP.E;

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
const games = parseInt(args[0] || '40', 10);
const levels = (args[1] || 'hard,medium,medium,easy').split(',');
const seedBase = parseInt(args[2] || '5000', 10);
const verbose = flags.includes('--verbose');
const vf = flags.find((f) => f.startsWith('--views='));
const viewEvery = vf ? parseInt(vf.split('=')[1], 10) : 4; // every Nth game is played on views (0 = never)
const CAP = 400; // player-turns
const ACTION_CAP = 60000;

if (!EP.Bots) { console.error('src/ep/ai/bots.js did not load'); process.exit(2); }
if (levels.length < 3 || levels.length > 8 || levels.some((l) => !EP.Bots.PROFILE[l])) {
  console.error('levels must be 3-8 of: ' + Object.keys(EP.Bots.PROFILE).join(', '));
  process.exit(2);
}
for (const f of flags) {
  const m = /^--set=(\w+)\.(\w+)=(.+)$/.exec(f);
  if (!m) continue;
  const v = m[3] === 'true' ? true : m[3] === 'false' ? false : Number(m[3]);
  EP.Bots.PROFILE[m[1]][m[2]] = v;
  console.log('set ' + m[1] + '.' + m[2] + ' = ' + v);
}
const N = levels.length;

function check(state, where) {
  const bad = (msg) => { throw new Error('invariant: ' + msg + ' @ ' + where); };
  const kit = EP.boxFor(state.players.length);
  for (const r of EP.RES) {
    let n = state.supply[r];
    if (state.supply[r] < 0) bad('negative bank ' + r);
    for (const p of state.players) {
      if (p.hand[r] < 0) bad('negative hand ' + r);
      n += p.hand[r];
    }
    if (n !== kit.supply[r]) bad('card count drift for ' + r + ': ' + n);
  }
  for (const p of state.players) {
    if (!(p.gold >= 0)) bad('negative gold');
    const pc = E.pieces(state, p.id);
    for (const k in pc) if (pc[k] < 0) bad('piece limit broken ' + JSON.stringify(pc));
  }
  if (state.phase === 'over' && E.vp(state, state.winner) < state.target) bad('winner below target');
  if (state.p2 != null && (!state.paired || state.p2 !== E.second(state))) bad('player 2 in the wrong seat');
  if (state.p2 != null && state.p2 !== (state.cur + (state.players.length >= 7 ? 4 : 3)) % state.players.length) bad('player 2 not three (7-8: four) seats left');
  if (state.p2 != null && state.pending.some((d) => d.type === 'trade_response')) bad('player 2 traded with a player');
}

const uniq = Array.from(new Set(levels));
const mk = (f) => Object.fromEntries(uniq.map((l) => [l, f()]));
const tot = { wins: mk(() => 0), seats: mk(() => 0), vp: mk(() => 0), ms: mk(() => 0), dec: mk(() => 0), msMax: mk(() => 0), turnMs: mk(() => 0), turns: mk(() => 0), turnMax: mk(() => 0) };
const winsBySeat = mk(() => new Array(N).fill(0));
const vpSrc = mk(() => ({ settlements: 0, harbors: 0, lairs: 0, fish: 0, spice: 0, tiles: 0 }));
const tiles = { lairs: mk(() => 0), fish: mk(() => 0), spice: mk(() => 0) };
const tileAny = { lairs: 0, fish: 0, spice: 0 };
let illegal = 0, exceptions = 0, invariantFails = 0, stuck = 0, capped = 0, totalActions = 0, finishedTurns = 0, finished = 0;
let viewGames = 0, viewDecisions = 0, viewMismatch = 0, p2Decisions = 0, p2Wins = 0;
const typeCount = {};
const lengths = [];
const t0 = Date.now();
const slow = [];
let explored = 0, lairsCaptured = 0;

for (let g = 0; g < games; g++) {
  const seat = levels.map((_, s) => levels[(s + g) % N]);
  const seed = seedBase + g;
  const onViews = viewEvery > 0 && g % viewEvery === viewEvery - 1;
  if (onViews) viewGames++;
  const state = E.newGame({
    seed, board: { shuffleTiles: true, shuffleNumbers: g % 2 === 1, fair: true },
    players: seat.map((lv, i) => ({ name: lv[0].toUpperCase() + lv.slice(1) + ' ' + (i + 1), color: ['crimson', 'azure', 'ivory', 'violet', 'onyx', 'amber', 'teal', 'rose'][i], bot: lv })),
  });
  let n = 0, failed = false;
  let turnStart = state.turn, turnClock = 0;
  while (state.phase !== 'over' && state.turn <= CAP && n < ACTION_CAP) {
    const d = E.decision(state);
    const lv = seat[d.p];
    if (d.paired) p2Decisions++;
    let a = null;
    const h0 = process.hrtime.bigint();
    try {
      if (onViews) {
        const view = E.viewFor(state, d.p);
        a = EP.Bots.decide(view, d.p);
      } else {
        a = EP.Bots.decide(state, d.p);
      }
    } catch (err) {
      exceptions++;
      console.error('!! EXCEPTION in Bots.decide  seed ' + seed + ' level ' + lv + ' decision ' + JSON.stringify(d) + '\n' + err.stack);
    }
    const ms = Number(process.hrtime.bigint() - h0) / 1e6;
    if (onViews && a) {
      // the same decision on the full state must be identical (different memory slot, same notes)
      viewDecisions++;
      const b = EP.Bots.decide(state, d.p);
      if (JSON.stringify(b) !== JSON.stringify(a)) {
        viewMismatch++;
        if (viewMismatch <= 5) console.error('!! VIEW MISMATCH seed ' + seed + ' turn ' + state.turn + ' ' + d.type + ' view ' + JSON.stringify(a) + ' full ' + JSON.stringify(b));
      }
    }
    tot.ms[lv] += ms; tot.dec[lv]++;
    turnClock += ms;
    if (ms > tot.msMax[lv]) tot.msMax[lv] = ms;
    if (ms > 100) slow.push({ seed, lv, type: d.type, ms: ms.toFixed(1) });
    let ok = false;
    if (a) {
      try {
        const r = E.tryApply(state, a);
        ok = r.ok;
        if (!ok) {
          illegal++;
          console.error('!! ILLEGAL action  seed ' + seed + ' turn ' + state.turn + ' level ' + lv + ' decision ' + d.type + ' action ' + JSON.stringify(a) + ' : ' + r.error);
        }
      } catch (err) {
        exceptions++;
        console.error('!! ENGINE EXCEPTION  seed ' + seed + ' level ' + lv + ' action ' + JSON.stringify(a) + '\n' + err.stack);
        failed = true;
      }
    } else {
      illegal++;
      console.error('!! NO ACTION  seed ' + seed + ' level ' + lv + ' decision ' + JSON.stringify(d));
    }
    if (failed) break;
    if (ok) typeCount[a.type] = (typeCount[a.type] || 0) + 1;
    if (!ok) E.apply(state, E.randomAction(state, { rng: n + 1 }));
    if (state.turn !== turnStart) {
      // bot thinking per player-turn (the player who just finished)
      const who = seat[(state.cur + N - 1) % N];
      tot.turnMs[who] += turnClock; tot.turns[who]++;
      if (turnClock > tot.turnMax[who]) tot.turnMax[who] = turnClock;
      turnClock = 0; turnStart = state.turn;
    }
    try {
      check(state, 'seed ' + seed + ' action ' + n + ' ' + JSON.stringify(a));
    } catch (err) {
      invariantFails++;
      console.error('!! ' + err.message);
      failed = true;
      break;
    }
    n++;
  }
  totalActions += n;
  if (state.phase === 'over') {
    const w = state.winner;
    if (w !== state.cur) p2Wins++;
    tot.wins[seat[w]]++;
    winsBySeat[seat[w]][w]++;
    finished++;
    finishedTurns += state.turn;
    lengths.push(state.turn);
  } else if (failed || n >= ACTION_CAP) {
    stuck++;
    console.error('!! STUCK / ABORTED game  seed ' + seed + ' after ' + n + ' actions, turn ' + state.turn);
  } else {
    capped++;
    console.error('-- no winner (turn cap) seed ' + seed + ' VPs ' + state.players.map((p) => E.vp(state, p.id)).join(','));
  }
  for (const m of EP.MISSION_IDS) {
    const h = E.missionHolder(state, m);
    if (h != null) { tiles[m][seat[h]]++; tileAny[m]++; }
  }
  explored += state.hexes.filter((x) => x.region && x.region !== 'start' && !x.hidden).length;
  lairsCaptured += state.hexes.filter((x) => x.lair && x.lair.captured).length;
  for (let s = 0; s < N; s++) {
    const lv = seat[s];
    tot.seats[lv]++;
    const bd = E.vpBreakdown(state, s);
    tot.vp[lv] += bd.total;
    for (const k in vpSrc[lv]) vpSrc[lv][k] += bd[k];
  }
  if (verbose) {
    console.log('game ' + g + ' seed ' + seed + (onViews ? ' (views)' : '') + ' turns ' + state.turn + ' winner ' + (state.winner == null ? '-' : seat[state.winner] + '@' + state.winner)
      + ' VPs ' + state.players.map((p) => seat[p.id][0] + E.vp(state, p.id)).join(',')
      + ' tracks ' + EP.MISSION_IDS.map((m) => m[0] + ':' + state.missions[m].join('/')).join(' '));
  }
}

const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) : '0.0') + '%';
lengths.sort((a, b) => a - b);
console.log('\n=== ' + games + ' games: ' + levels.join(', ') + '  (seeds ' + seedBase + '..' + (seedBase + games - 1) + ', ' + viewGames + ' played on views) ===');
console.log('finished ' + finished + ', no winner at the ' + CAP + '-turn cap ' + capped + ', stuck/aborted ' + stuck
  + '   [' + ((Date.now() - t0) / 1000).toFixed(1) + ' s, ' + totalActions + ' actions, ' + ((Date.now() - t0) / games).toFixed(0) + ' ms/game]');
console.log('game length: avg ' + (finished ? (finishedTurns / finished).toFixed(1) : '-') + ' turns (all players), median ' + (lengths[lengths.length >> 1] || '-')
  + ', min ' + (lengths[0] || '-') + ', max ' + (lengths[lengths.length - 1] || '-')
  + '; avg ' + (explored / games).toFixed(1) + ' hexes explored, ' + (lairsCaptured / games).toFixed(1) + ' lairs captured');
for (const l of uniq) {
  const n = levels.filter((x) => x === l).length;
  const share = (100 * tot.wins[l]) / games;
  console.log(l.padEnd(7) + ' x' + n + '  wins ' + String(tot.wins[l]).padStart(4) + ' (' + share.toFixed(1) + '% of games' + (n > 1 ? ', ' + (share / n).toFixed(1) + '% per bot' : '') + ')'
    + '  by seat [' + winsBySeat[l].join(', ') + ']'
    + '  avg final VP ' + (tot.vp[l] / tot.seats[l]).toFixed(2)
    + '  ms/decision ' + (tot.ms[l] / Math.max(1, tot.dec[l])).toFixed(2) + ' (max ' + tot.msMax[l].toFixed(0) + ')'
    + '  ms/turn ' + (tot.turnMs[l] / Math.max(1, tot.turns[l])).toFixed(1) + ' (max ' + tot.turnMax[l].toFixed(0) + ')');
  const src = vpSrc[l];
  console.log('          VP from: ' + Object.keys(src).map((k) => k + ' ' + (src[k] / tot.seats[l]).toFixed(2)).join(', '));
}
console.log('mission tiles held at the end (games where anyone held it, then by level):');
for (const m of EP.MISSION_IDS) {
  console.log('  ' + EP.MISSIONS[m].tile.padEnd(26) + ' ' + pct(tileAny[m], games).padStart(6) + '   ' + uniq.map((l) => l + ' ' + tiles[m][l]).join(', '));
}
if (N >= 5) console.log('paired turns: ' + p2Decisions + ' player-2 decisions, ' + p2Wins + ' games won by player 2 in their part');
if (viewGames) console.log('view games: ' + viewDecisions + ' decisions taken on views, ' + viewMismatch + ' differed from the full-state decision');
if (verbose) console.log(Object.entries(typeCount).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ':' + v).join('  '));
if (slow.length) console.log('decisions over 100 ms: ' + slow.length + ' e.g. ' + JSON.stringify(slow.slice(0, 5)));
const bs = EP.Bots.stats;
console.log('illegal actions ' + illegal + ', exceptions ' + exceptions + ', invariant failures ' + invariantFails + ', bot internal errors ' + bs.errors + ', bot fallbacks ' + bs.fallbacks);
if (bs.lastError) console.log('last bot internal error: ' + (bs.lastError.stack || bs.lastError));
if (bs.lastIllegal) console.log('last bot idea refused by the rules (fallback used): ' + JSON.stringify(bs.lastIllegal));
if (illegal || exceptions || invariantFails || stuck || capped || bs.errors || viewMismatch) { console.log('*** RUN HAD ERRORS ***'); process.exit(1); }
