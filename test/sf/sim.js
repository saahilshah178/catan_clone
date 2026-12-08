// Saltwind Isles bot-vs-bot tournament harness.
// Usage: node test/sf/sim.js <games> <levelsCSV> [scenario|all] [seedBase] [--verbose] [--set=level.key=value ...]
//   e.g. node test/sf/sim.js 100 hard,medium,medium,easy all
//        node test/sf/sim.js 24 hard,medium,medium,easy,easy,medium all   (six seats: the 5-6 charts, paired turns)
//        node test/sf/sim.js 8 hard,medium,medium,easy,hard,medium,easy,medium all   (eight seats: the 7-8 charts)
// Levels rotate through the seats from game to game so seat order cannot bias the result; with `all` the
// scenarios rotate too. Every bot action is checked with E.tryApply and core invariants after each one.
const SF = require('./load.js');
const E = SF.E;

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
const games = parseInt(args[0] || '100', 10);
const levels = (args[1] || 'hard,medium,medium,medium').split(',');
const scArg = args[2] || 'all';
const seedBase = parseInt(args[3] || '7000', 10);
const verbose = flags.includes('--verbose');
const CAP = 300; // player-turns
const ACTION_CAP = 40000;

if (!SF.Bots) { console.error('src/sf/ai/bots.js did not load'); process.exit(2); }
if (levels.length < 2 || levels.length > 8 || levels.some((l) => !SF.Bots.PROFILE[l])) {
  console.error('levels must be 2-8 of: ' + Object.keys(SF.Bots.PROFILE).join(', '));
  process.exit(2);
}
const scenarios = scArg === 'all' ? SF.SCENARIOS.map((s) => s.id) : [scArg];
if (scenarios.some((s) => !SF.SCENARIO_BY_ID[s])) { console.error('unknown scenario ' + scArg); process.exit(2); }
const N = levels.length;
// tuning: --set=hard.exploreW=1.5 (repeatable) changes a profile weight for this run
for (const f of flags) {
  const m = /^--set=(\w+)\.(\w+)=(.+)$/.exec(f);
  if (!m) continue;
  const v = m[3] === 'true' ? true : m[3] === 'false' ? false : Number(m[3]);
  SF.Bots.PROFILE[m[1]][m[2]] = v;
  console.log('set ' + m[1] + '.' + m[2] + ' = ' + v);
}

const BOX = SF.boxFor(N);
function check(state, where) {
  const bad = (msg) => { throw new Error('invariant: ' + msg + ' @ ' + where); };
  for (const r of SF.RES) {
    let n = state.supply[r];
    if (state.supply[r] < 0) bad('negative bank ' + r);
    for (const p of state.players) {
      if (p.hand[r] < 0) bad('negative hand ' + r);
      n += p.hand[r];
    }
    if (n !== BOX.supply[r]) bad('card count drift for ' + r + ': ' + n);
  }
  let cards = state.devDeck.length;
  for (const p of state.players) cards += p.dev.length + p.devNew.length + p.vpCards + p.played.length;
  if (cards !== BOX.devTotal) bad('development cards drifted: ' + cards);
  if (state.paired !== N >= 5 || state.huge !== N >= 7) bad('paired or huge flag');
  if (state.p2 != null && state.p2 !== E.second(state)) bad('player 2 is not third (fourth with 7-8) to the left of player 1');
  if (state.p2 != null && state.p2 !== (state.cur + (N >= 7 ? 4 : 3)) % N) bad('player 2 in the wrong seat');
  for (const p of state.players) {
    const pc = E.pieces(state, p.id);
    for (const k in pc) if (pc[k] < 0) bad('piece limit broken ' + JSON.stringify(pc));
  }
  for (let e = 0; e < state.roads.length; e++) if (state.roads[e] != null && state.ships[e] != null) bad('road and ship share edge ' + e);
  if (state.phase === 'over' && E.vp(state, state.winner) < state.target) bad('winner below target');
}

const uniq = Array.from(new Set(levels));
const mk = (f) => Object.fromEntries(uniq.map((l) => [l, f()]));
const tot = { wins: mk(() => 0), seats: mk(() => 0), vp: mk(() => 0), ships: mk(() => 0), isl: mk(() => 0), ms: mk(() => 0), dec: mk(() => 0), msMax: mk(() => 0) };
const winsByLevelSeat = mk(() => new Array(N).fill(0));
const vpSrc = mk(() => ({ settlements: 0, cities: 0, vpCards: 0, army: 0, route: 0, islands: 0 }));
const perSc = {};
let illegal = 0, exceptions = 0, invariantFails = 0, stuck = 0, capped = 0, totalActions = 0, p2Acts = 0, p2Wins = 0;
const typeCount = {};
const box = { rng: 12345 };
const t0 = Date.now();
const slow = [];

for (let g = 0; g < games; g++) {
  const sc = scenarios[g % scenarios.length];
  const rot = Math.floor(g / scenarios.length);
  const seat = levels.map((_, s) => levels[(s + rot) % N]);
  const seed = seedBase + g;
  const state = E.newGame({
    seed, scenario: sc,
    board: { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true, fair: true },
    players: seat.map((lv, i) => ({ name: lv[0].toUpperCase() + lv.slice(1) + ' ' + (i + 1), color: ['crimson', 'azure', 'ivory', 'violet', 'onyx', 'amber', 'teal', 'rose'][i], bot: lv })),
  });
  let n = 0, failed = false;
  while (state.phase !== 'over' && state.turn <= CAP && n < ACTION_CAP) {
    const d = E.decision(state);
    const lv = seat[d.player];
    let a = null;
    const h0 = process.hrtime.bigint();
    try {
      a = SF.Bots.decide(state, d.player);
    } catch (err) {
      exceptions++;
      console.error('!! EXCEPTION in Bots.decide  seed ' + seed + ' ' + sc + ' level ' + lv + ' decision ' + JSON.stringify(d) + '\n' + err.stack);
    }
    const ms = Number(process.hrtime.bigint() - h0) / 1e6;
    tot.ms[lv] += ms; tot.dec[lv]++;
    if (ms > tot.msMax[lv]) tot.msMax[lv] = ms;
    if (ms > 100) slow.push({ seed, sc, lv, type: d.type, ms: ms.toFixed(1) });
    let ok = false;
    if (a) {
      try {
        const r = E.tryApply(state, a);
        ok = r.ok;
        if (!ok) {
          illegal++;
          console.error('!! ILLEGAL action  seed ' + seed + ' ' + sc + ' turn ' + state.turn + ' level ' + lv + ' decision ' + d.type + ' action ' + JSON.stringify(a) + ' : ' + r.error);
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
    if (ok) typeCount[a.t] = (typeCount[a.t] || 0) + 1;
    if (ok && d.paired && a.t !== 'end_turn') p2Acts++;
    if (!ok) E.apply(state, E.randomAction(state, box)); // keep the game going so the run still finishes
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
  const S = (perSc[sc] = perSc[sc] || { games: 0, finished: 0, turns: 0, wins: mk(() => 0), seats: mk(() => 0), ships: 0, isl: 0, reveals: 0, vp: 0 });
  S.games++;
  if (state.phase === 'over') {
    const w = state.winner;
    if (state.p2 === w) p2Wins++;
    tot.wins[seat[w]]++;
    winsByLevelSeat[seat[w]][w]++;
    S.wins[seat[w]]++;
    S.finished++;
    S.turns += state.turn;
  } else if (failed || n >= ACTION_CAP) {
    stuck++;
    console.error('!! STUCK / ABORTED game  seed ' + seed + ' ' + sc + ' after ' + n + ' actions, turn ' + state.turn);
  } else {
    capped++;
    console.error('-- no winner (turn cap) seed ' + seed + ' ' + sc + ' VPs ' + state.players.map((p) => E.vp(state, p.id)).join(','));
  }
  S.reveals += state.log.filter((l) => l.kind === 'discover').length;
  for (let s = 0; s < N; s++) {
    const lv = seat[s];
    tot.seats[lv]++; S.seats[lv]++;
    const bd = E.vpBreakdown(state, s);
    tot.vp[lv] += bd.total; S.vp += bd.total;
    for (const k in vpSrc[lv]) vpSrc[lv][k] += bd[k];
    const ships = state.ships.filter((o) => o === s).length;
    tot.ships[lv] += ships; S.ships += ships;
    tot.isl[lv] += state.players[s].bonusIslands.length; S.isl += state.players[s].bonusIslands.length;
  }
  if (verbose) {
    console.log('game ' + g + ' ' + sc + ' seed ' + seed + ' turns ' + state.turn + ' winner ' + (state.winner == null ? '-' : seat[state.winner] + '@' + state.winner)
      + ' VPs ' + state.players.map((p) => E.vp(state, p.id)).join(',') + ' ships ' + state.players.map((p) => state.ships.filter((o) => o === p.id).length).join(','));
  }
}

const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) : '0.0') + '%';
console.log('\n=== ' + games + ' games: ' + levels.join(', ') + '  scenario ' + scArg + '  (seeds ' + seedBase + '..' + (seedBase + games - 1) + ') ===');
console.log('finished ' + (games - capped - stuck) + ', no winner at the ' + CAP + '-turn cap ' + capped + ', stuck/aborted ' + stuck
  + '   [' + ((Date.now() - t0) / 1000).toFixed(1) + ' s, ' + totalActions + ' actions, ' + ((Date.now() - t0) / games).toFixed(0) + ' ms/game]');
for (const l of uniq) {
  const n = levels.filter((x) => x === l).length;
  const share = (100 * tot.wins[l]) / games;
  console.log(l.padEnd(7) + ' x' + n + '  wins ' + String(tot.wins[l]).padStart(4) + ' (' + share.toFixed(1) + '% of games' + (n > 1 ? ', ' + (share / n).toFixed(1) + '% per bot' : '') + ')'
    + '  by seat [' + winsByLevelSeat[l].join(', ') + ']'
    + '  avg VP ' + (tot.vp[l] / tot.seats[l]).toFixed(2)
    + '  ships ' + (tot.ships[l] / tot.seats[l]).toFixed(1)
    + '  islands ' + (tot.isl[l] / tot.seats[l]).toFixed(2)
    + '  ms/decision ' + (tot.ms[l] / Math.max(1, tot.dec[l])).toFixed(2) + ' (max ' + tot.msMax[l].toFixed(0) + ')');
  const src = vpSrc[l];
  console.log('          VP from: ' + Object.keys(src).map((k) => k + ' ' + (src[k] / tot.seats[l]).toFixed(2)).join(', '));
}
console.log('\nper scenario:  games  finished  avg turns  ' + uniq.map((l) => (l + ' wins').padStart(14)).join('') + '   ships/player  islands/player  fog reveals');
for (const sc in perSc) {
  const S = perSc[sc];
  console.log('  ' + sc.padEnd(12) + String(S.games).padStart(5) + String(S.finished).padStart(10) + (S.finished ? (S.turns / S.finished).toFixed(1) : '-').padStart(11) + '  '
    + uniq.map((l) => (S.wins[l] + ' (' + pct(S.wins[l], S.games) + ')').padStart(14)).join('')
    + (S.ships / (S.games * N)).toFixed(1).padStart(15) + (S.isl / (S.games * N)).toFixed(2).padStart(16) + (S.reveals / S.games).toFixed(1).padStart(13));
}
if (N >= 5) console.log('paired turns: ' + p2Acts + ' actions taken by player 2, ' + p2Wins + ' games won during a player-2 part');
if (verbose) console.log(Object.entries(typeCount).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ':' + v).join('  '));
if (slow.length) console.log('decisions over 100 ms: ' + slow.length + ' e.g. ' + JSON.stringify(slow.slice(0, 5)));
const bs = SF.Bots.stats;
console.log('illegal actions ' + illegal + ', exceptions ' + exceptions + ', invariant failures ' + invariantFails + ', bot internal errors ' + bs.errors + ', bot fallbacks ' + bs.fallbacks);
if (bs.lastError) console.log('last bot internal error: ' + (bs.lastError.stack || bs.lastError));
if (illegal || exceptions || invariantFails || stuck || bs.errors) { console.log('*** RUN HAD ERRORS ***'); process.exit(1); }
