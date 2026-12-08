// Bot-vs-bot tournament harness.
// Usage: node test/sim.js <games> <levelsCSV> [seedBase] [--quiet]
//   e.g. node test/sim.js 200 hard,medium,medium,medium
//   Five or six levels seat five or six bots: the 30-hex island and the paired players turn.
//   Seven or eight levels seat seven or eight: the 44-hex island, player 2 four seats on.
// Levels rotate through the seats from game to game so seat order cannot bias the result.
// Every bot action is validated with E.tryApply and the fuzz-test invariants are checked after each one.
const BH = require('./load.js');
const E = BH.E;

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
const games = parseInt(args[0] || '100', 10);
const levels = (args[1] || 'hard,medium,medium,medium').split(',');
const seedBase = parseInt(args[2] || '5000', 10);
const verbose = flags.includes('--verbose');
const CAP = 600; // player-turns
const ACTION_CAP = 60000;

const NS = levels.length; // seats
if (NS < 4 || NS > 8 || levels.some((l) => !BH.Bot.PROFILE[l])) {
  console.error('levels must be four to eight of: ' + Object.keys(BH.Bot.PROFILE).join(', '));
  process.exit(2);
}

function check(state, where) {
  const bad = (msg) => { throw new Error('invariant: ' + msg + ' @ ' + where); };
  const topo = BH.topoFor(state);
  const start = E.supplyStart(state);
  for (const r of BH.ALL) {
    let n = state.supply[r];
    for (const p of state.players) {
      if (p.hand[r] < 0) bad('negative hand ' + r);
      n += p.hand[r];
    }
    if (state.supply[r] < 0) bad('negative bank ' + r);
    if (n !== start[r]) bad('card count drift for ' + r + ': ' + n);
  }
  let cards = 0;
  for (const t of BH.TRACK_IDS) cards += state.decks[t].length;
  for (const p of state.players) cards += p.cards.length + p.vpCards.length;
  if (cards !== 54) bad('progress cards drifted: ' + cards);
  for (const p of state.players) {
    const pc = E.pieces(state, p.id);
    if (pc.roads < 0 || pc.settlements < 0 || pc.cities < 0 || pc.walls < 0) bad('piece limit broken ' + JSON.stringify(pc));
    for (let r = 1; r <= 3; r++) if (pc.knights[r] < 0) bad('knight limit broken');
    for (const t of BH.TRACK_IDS) if (p.tracks[t] < 0 || p.tracks[t] > 5) bad('track out of range');
  }
  for (const v of topo.verts) {
    if (state.buildings[v.id] && state.knights[v.id]) bad('building and knight share a crossing');
    const b = state.buildings[v.id];
    if (b) {
      for (const u of v.adj) if (state.buildings[u]) bad('distance rule broken');
      if (b.wall && b.type !== 'city') bad('city wall on a settlement');
      if (b.hall && b.type !== 'city') bad('hall on a settlement');
    }
  }
  for (const t of BH.TRACK_IDS) {
    const h = state.halls[t];
    if (h) {
      const b = state.buildings[h.v];
      if (!b || b.p !== h.p || b.hall !== t) bad('hall bookkeeping');
      if (state.players[h.p].tracks[t] < 4) bad('hall holder below level 4');
    }
  }
  if (state.fleet < 0 || state.fleet >= BH.FLEET_STEPS) bad('fleet position ' + state.fleet);
  let tokens = 0;
  for (const p of state.players) tokens += p.tokens;
  if (tokens > E.defenderTokens(state)) bad('too many defender tokens handed out');
  if (state.paired !== (state.players.length >= 5)) bad('paired flag');
  if (state.huge !== (state.players.length >= 7)) bad('huge flag');
  if (topo.hexes.length !== (state.huge ? 44 : state.big ? 30 : 19)) bad('island size');
  if (state.p2 != null && state.p2 !== E.second(state)) bad('player 2 is not the right seat to the left');
  if (state.p2 != null && state.p2 !== (state.cur + (state.huge ? 4 : 3)) % state.players.length) bad('player 2 offset');
  if (state.phase === 'over' && E.vp(state, state.winner) < state.target) bad('winner below the target');
}

const uniq = Array.from(new Set(levels));
const mk = () => Object.fromEntries(uniq.map((l) => [l, 0]));
const wins = mk(), seatsOf = mk(), vpSum = mk(), timeSum = mk(), timeMax = mk(), decisions = mk();
const winsBySeat = new Array(NS).fill(0);
const winsByLevelSeat = Object.fromEntries(uniq.map((l) => [l, new Array(NS).fill(0)]));
const lengths = [];
let p2Wins = 0, p2Parts = 0;
let draws = 0, illegal = 0, exceptions = 0, invariantFails = 0, stuck = 0, totalActions = 0, raids = 0;
const vpSources = Object.fromEntries(uniq.map((l) => [l, { settlements: 0, cities: 0, halls: 0, tokens: 0, cards: 0, road: 0, caravan: 0 }]));
const typeCount = {};
const box = { rng: 12345 };
const t0 = Date.now();
const slow = [];

for (let g = 0; g < games; g++) {
  const seat = levels.map((x, s) => levels[(s + g) % NS]);
  const seed = seedBase + g;
  const state = E.newGame({
    seed,
    board: { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true },
    players: seat.map((lv, i) => ({ name: lv[0].toUpperCase() + lv.slice(1) + ' ' + (i + 1), color: ['crimson', 'azure', 'ivory', 'violet', 'onyx', 'amber', 'teal', 'rose'][i], bot: lv })),
  });
  let n = 0;
  let failed = false;
  while (state.phase !== 'over' && state.turn <= CAP && n < ACTION_CAP) {
    const d = E.decision(state);
    const lv = seat[d.player];
    let a = null;
    const h0 = process.hrtime.bigint();
    try {
      a = BH.Bot.choose(state, lv);
    } catch (err) {
      exceptions++;
      console.error('!! EXCEPTION in Bot.choose  seed ' + seed + ' level ' + lv + ' decision ' + JSON.stringify(d) + '\n' + err.stack);
    }
    const ms = Number(process.hrtime.bigint() - h0) / 1e6;
    timeSum[lv] += ms; decisions[lv]++;
    if (ms > timeMax[lv]) timeMax[lv] = ms;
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
    if (ok) typeCount[a.t] = (typeCount[a.t] || 0) + 1;
    if (ok && d.paired && a.t === 'end_turn') p2Parts++;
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
  raids += state.raids;
  const turns = Math.min(state.turn, CAP);
  if (state.phase === 'over') {
    const w = state.winner;
    if (state.p2 === w) p2Wins++;
    wins[seat[w]]++;
    winsBySeat[w]++;
    winsByLevelSeat[seat[w]][w]++;
    lengths.push(turns);
  } else if (failed || n >= ACTION_CAP) {
    stuck++;
    console.error('!! STUCK / ABORTED game  seed ' + seed + ' after ' + n + ' actions, turn ' + state.turn);
  } else {
    draws++;
    console.error('-- draw (turn cap) seed ' + seed + ' VPs ' + state.players.map((p) => E.vp(state, p.id)).join(','));
  }
  for (let s = 0; s < NS; s++) {
    seatsOf[seat[s]]++;
    const bd = E.vpBreakdown(state, s);
    vpSum[seat[s]] += bd.total;
    for (const k in vpSources[seat[s]]) vpSources[seat[s]][k] += bd[k];
  }
  if (verbose) console.log('game ' + g + ' seed ' + seed + ' turns ' + turns + ' winner ' + (state.winner == null ? '-' : seat[state.winner] + '@' + state.winner) + ' VPs ' + state.players.map((p) => E.vp(state, p.id)).join(','));
}

lengths.sort((a, b) => a - b);
const avg = lengths.length ? lengths.reduce((a, b) => a + b, 0) / lengths.length : 0;
const med = lengths.length ? lengths[Math.floor(lengths.length / 2)] : 0;
console.log('\n=== ' + games + ' games: ' + levels.join(', ') + '  (seeds ' + seedBase + '..' + (seedBase + games - 1) + ') ===');
console.log('finished ' + lengths.length + ', draws at the ' + CAP + '-turn cap ' + draws + ', stuck/aborted ' + stuck + '   [' + ((Date.now() - t0) / 1000).toFixed(1) + ' s, ' + totalActions + ' actions, ' + (raids / games).toFixed(1) + ' raids/game]');
console.log('game length in player-turns: avg ' + avg.toFixed(1) + ', median ' + med + ', max ' + (lengths.length ? lengths[lengths.length - 1] : 0) + ', min ' + (lengths.length ? lengths[0] : 0));
for (const l of uniq) {
  const n = levels.filter((x) => x === l).length;
  const share = (100 * wins[l]) / games;
  console.log(
    l.padEnd(7) + ' x' + n + '  wins ' + String(wins[l]).padStart(4) + ' (' + share.toFixed(1) + '% of games' + (n > 1 ? ', ' + (share / n).toFixed(1) + '% per bot' : '') + ')' +
    '  by seat [' + winsByLevelSeat[l].join(', ') + ']' +
    '  avg final VP ' + (vpSum[l] / seatsOf[l]).toFixed(2) +
    '  decision ms avg ' + (timeSum[l] / Math.max(1, decisions[l])).toFixed(3) + ' max ' + timeMax[l].toFixed(1));
  const src = vpSources[l];
  console.log('          VP from: ' + Object.keys(src).map((k) => k + ' ' + (src[k] / seatsOf[l]).toFixed(2)).join(', '));
}
console.log('wins by seat (all levels): [' + winsBySeat.join(', ') + ']');
if (NS >= 5) console.log('player 2 action phases ' + p2Parts + ', games won during a player 2 part ' + p2Wins);
if (verbose) console.log(Object.entries(typeCount).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ':' + v).join('  '));
if (slow.length) console.log('decisions over 100 ms: ' + slow.length + ' e.g. ' + JSON.stringify(slow.slice(0, 5)));
const bs = BH.Bot.stats;
console.log('illegal actions ' + illegal + ', exceptions ' + exceptions + ', invariant failures ' + invariantFails + ', bot internal errors ' + bs.errors + ', bot fallbacks ' + bs.fallbacks);
if (bs.lastError) console.log('last bot internal error: ' + (bs.lastError.stack || bs.lastError));
const badRun = illegal || exceptions || invariantFails || stuck || bs.errors;
if (badRun) { console.log('*** RUN HAD ERRORS ***'); process.exit(1); }
