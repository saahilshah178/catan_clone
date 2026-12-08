// Traders & Barbarians bot-vs-bot tournament harness (like test/classic/sim.js).
// Usage: node test/tb/sim.js <games> <levelsCSV> [scenario] [variants] [seedBase] [--verbose] [--hints] [--full] [--strict] [--cap=400] [--set=level.key=value ...]
//   e.g. node test/tb/sim.js 40 hard,medium,medium,easy
//        node test/tb/sim.js 40 hard,medium,medium,easy base ports,events
//        node test/tb/sim.js 40 hard,easy base two          (Catan for Two: exactly 2 levels)
//        node test/tb/sim.js 20 hard,medium,medium,easy traders all
//        node test/tb/sim.js 8 hard,hard,medium,medium,easy,easy barbarians   (5-6 levels: the 5-6 player game)
//        node test/tb/sim.js 4 hard,hard,medium,medium,medium,easy,easy,easy traders   (7-8 levels: the 7-8 player game)
//   scenario: base | fishing | rivers | caravans | barbarians | traders (default base)
//   variants: none | all (friendly robber, ports, events) | a CSV of friendlyRobber,ports,events,two
//             (short forms: friendly, ports, events, two)
// Levels rotate through the seats from game to game. A level may be `human`: that seat plays whatever
// TB.Bots.hint advises. By default every bot decides on E.viewFor(state, p) — the information that player
// could have — and the action is applied to the real game (--full lets them see the whole state instead).
// --hints also asks for a hint at every decision and checks it is legal. Every action is checked with
// E.tryApply and the core invariants after each one. Exits 1 on errors.
process.env.TB_BOTS = '1';
const TB = require('./load.js');
const E = TB.E;

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
const games = parseInt(args[0] || '40', 10);
const levels = (args[1] || 'hard,medium,medium,easy').split(',');
const scenario = args[2] || 'base';
const varArg = (args[3] || 'none').toLowerCase();
const seedBase = parseInt(args[4] || '7000', 10);
const verbose = flags.includes('--verbose');
const allHints = flags.includes('--hints');
const full = flags.includes('--full');
const strict = flags.includes('--strict');
const capFlag = flags.find((f) => f.startsWith('--cap='));
const CAP = capFlag ? parseInt(capFlag.slice(6), 10) : 400; // player-turns
const ACTION_CAP = 60000;

if (!TB.Bots) { console.error('src/tb/ai/bots.js did not load'); process.exit(2); }
const variants = {};
if (varArg !== 'none' && varArg !== '') {
  for (const v of varArg.split(',')) {
    if (v === 'all') Object.assign(variants, { friendlyRobber: true, ports: true, events: true });
    else if (v === 'friendly' || v === 'friendlyrobber') variants.friendlyRobber = true;
    else if (v === 'ports' || v === 'harbours') variants.ports = true;
    else if (v === 'events') variants.events = true;
    else if (v === 'two') variants.two = true;
    else { console.error('unknown variant ' + v); process.exit(2); }
  }
}
if (!TB.SCENARIOS.includes(scenario)) { console.error('scenario must be one of ' + TB.SCENARIOS.join(', ')); process.exit(2); }
if (levels.length < 2 || levels.length > 8 || levels.some((l) => l !== 'human' && !TB.Bots.PROFILE[l])) {
  console.error('levels must be 2-8 of: human, ' + Object.keys(TB.Bots.PROFILE).join(', '));
  process.exit(2);
}
if (variants.two && levels.length !== 2) { console.error('Catan for Two needs exactly 2 levels'); process.exit(2); }
const N = levels.length;
for (const f of flags) {
  const m = /^--set=(\w+)\.(\w+)=(.+)$/.exec(f);
  if (!m) continue;
  const v = m[3] === 'true' ? true : m[3] === 'false' ? false : Number(m[3]);
  TB.Bots.PROFILE[m[1]][m[2]] = v;
  console.log('set ' + m[1] + '.' + m[2] + ' = ' + v);
}

function check(state, where, start) {
  const bad = (msg) => { throw new Error('invariant: ' + msg + ' @ ' + where); };
  for (const r of TB.RES) {
    let n = state.supply[r];
    if (state.supply[r] < 0) bad('negative bank ' + r);
    for (const p of state.players) {
      if (p.hand[r] < 0) bad('negative hand ' + r);
      n += p.hand[r];
    }
    if (n !== start.supply[r]) bad('card count drift for ' + r + ': ' + n);
  }
  for (const p of state.players) if (!(p.gold >= 0)) bad('negative gold');
  let cards = state.devDeck.length + state.devDiscard.length + (state.devAside ? state.devAside.length : 0);
  for (const p of state.players) cards += p.dev.length + p.devNew.length + p.vpCards + p.played.length;
  if (cards !== start.dev) bad('development cards drifted: ' + cards);
  for (const p of E.seats(state)) {
    const pc = E.pieces(state, p);
    for (const k in pc) if (pc[k] < 0) bad('piece limit broken ' + JSON.stringify(pc));
  }
  if (state.phase === 'over' && E.vp(state, state.winner) < E.target(state, state.winner)) bad('winner below target');
  if (state.paired !== (state.players.length >= 5)) bad('paired turn not set for ' + state.players.length + ' players');
  if (!!state.huge !== (state.players.length >= 7)) bad('huge box not set for ' + state.players.length + ' players');
  if (state.p2 != null && state.p2 !== E.second(state)) bad('player 2 is not three (7-8: four) seats left of player 1');
  if (state.p2 != null && (state.p2 - state.cur + state.players.length) % state.players.length !== (state.huge ? 4 : 3)) bad('player 2 at the wrong offset');
  if (state.phase === 'over' && state.winner !== (state.p2 != null ? state.p2 : state.cur)) bad('the winner won outside their own turn-part');
}

const uniq = Array.from(new Set(levels));
const mk = (f) => Object.fromEntries(uniq.map((l) => [l, f()]));
const tot = { wins: mk(() => 0), seats: mk(() => 0), vp: mk(() => 0), ms: mk(() => 0), dec: mk(() => 0), msMax: mk(() => 0),
  offers: mk(() => 0), offersDone: mk(() => 0), counters: mk(() => 0), accepts: mk(() => 0) };
const winsByLevelSeat = mk(() => new Array(N).fill(0));
const vpSrc = mk(() => ({ settlements: 0, cities: 0, vpCards: 0, army: 0, road: 0, ports: 0, other: 0 }));
let illegal = 0, exceptions = 0, invariantFails = 0, stuck = 0, capped = 0, totalActions = 0, finishedTurns = 0, finished = 0;
let badHints = 0, randomFill = 0;
const hintTypes = {};
const typeCount = {};
const decTypes = {};
const box = { rng: 12345 };
const t0 = Date.now();
const slow = [];
const COLORS = ['crimson', 'azure', 'ivory', 'violet', 'onyx', 'amber', 'teal', 'rose'];

for (let g = 0; g < games; g++) {
  const seat = levels.map((_, s) => levels[(s + g) % N]);
  const seed = seedBase + g;
  const state = E.newGame({
    seed, strictPhases: strict, scenario, variants,
    // a scenario without its rules module plays base rules, so it gets the base target
    target: TB.SC[scenario] || scenario === 'base' ? undefined : TB.TARGET + (variants.ports ? 1 : 0),
    board: { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true, fair: true, numberMode: g % 2 ? 'random' : 'spiral' },
    players: seat.map((lv, i) => ({ name: lv[0].toUpperCase() + lv.slice(1) + ' ' + (i + 1), color: COLORS[i], bot: lv === 'human' ? null : lv })),
  });
  let dev = state.devDeck.length + state.devDiscard.length;
  for (const p of state.players) dev += p.dev.length + p.devNew.length + p.vpCards + p.played.length;
  const start = { dev, supply: Object.assign({}, state.huge ? TB.HUGE.supply : state.paired ? TB.BIG.supply : TB.SUPPLY_START) };
  let n = 0, failed = false;
  while (state.phase !== 'over' && state.turn <= CAP && n < ACTION_CAP) {
    const d = E.decision(state);
    const lv = seat[d.player];
    decTypes[d.type] = (decTypes[d.type] || 0) + 1;
    let a = null;
    const view = full ? state : E.viewFor(state, d.player);
    if (allHints || lv === 'human') {
      let h = null;
      try { h = TB.Bots.hint(view, d.player); } catch (err) { exceptions++; console.error('!! EXCEPTION in Bots.hint ' + d.type + '\n' + err.stack); }
      if (!h || !h.action || !h.why || !E.tryApply(E.clone(state, false), h.action).ok) {
        badHints++;
        console.error('!! BAD HINT seed ' + seed + ' decision ' + JSON.stringify(d) + ' hint ' + JSON.stringify(h));
      } else hintTypes[d.type] = (hintTypes[d.type] || 0) + 1;
      if (lv === 'human') a = h && h.action;
    }
    const h0 = process.hrtime.bigint();
    if (lv !== 'human') {
      try {
        a = TB.Bots.decide(view, d.player);
      } catch (err) {
        exceptions++;
        console.error('!! EXCEPTION in Bots.decide  seed ' + seed + ' level ' + lv + ' decision ' + JSON.stringify(d) + '\n' + err.stack);
      }
    }
    const ms = Number(process.hrtime.bigint() - h0) / 1e6;
    tot.ms[lv] += ms; tot.dec[lv]++;
    if (ms > tot.msMax[lv]) tot.msMax[lv] = ms;
    if (ms > 150) slow.push({ seed, lv, type: d.type, ms: ms.toFixed(1) });
    if (a && a.t === 'offer_trade') tot.offers[lv]++;
    if (a && a.t === 'respond') { if (a.counter) tot.counters[lv]++; else if (a.accept) tot.accepts[lv]++; }
    const log0 = state.log.length;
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
    if (ok) {
      typeCount[a.t] = (typeCount[a.t] || 0) + 1;
      for (let i = log0; i < state.log.length; i++) {
        const l = state.log[i];
        if (l.kind === 'trade' && l.accepted && !l.supply && l.give && seat[l.p]) tot.offersDone[seat[l.p]]++;
      }
    }
    if (!ok) { randomFill++; E.apply(state, E.randomAction(state, box)); }
    try {
      check(state, 'seed ' + seed + ' action ' + n + ' ' + JSON.stringify(a), start);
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
    tot.wins[seat[w]]++;
    winsByLevelSeat[seat[w]][w]++;
    finished++;
    finishedTurns += state.turn;
  } else if (failed || n >= ACTION_CAP) {
    stuck++;
    console.error('!! STUCK / ABORTED game  seed ' + seed + ' after ' + n + ' actions, turn ' + state.turn + ' decision ' + JSON.stringify(E.decision(state)));
  } else {
    capped++;
    console.error('-- no winner (turn cap) seed ' + seed + ' VPs ' + state.players.map((p) => E.vp(state, p.id)).join(','));
  }
  for (let s = 0; s < N; s++) {
    const lv = seat[s];
    tot.seats[lv]++;
    const bd = E.vpBreakdown(state, s);
    tot.vp[lv] += bd.total;
    for (const k of ['settlements', 'cities', 'vpCards', 'army', 'road', 'ports']) vpSrc[lv][k] += bd[k];
    for (const it of bd.items) vpSrc[lv].other += it.vp;
  }
  if (verbose) {
    console.log('game ' + g + ' seed ' + seed + ' turns ' + state.turn + ' winner ' + (state.winner == null ? '-' : seat[state.winner] + '@' + state.winner)
      + ' VPs ' + state.players.map((p) => E.vp(state, p.id)).join(','));
  }
}

const vs = Object.keys(variants).filter((k) => variants[k]).join('+') || 'no variants';
console.log('\n=== ' + games + ' games: ' + levels.join(', ') + ' — ' + scenario + (TB.SC[scenario] ? '' : scenario === 'base' ? '' : ' (no rules module: base rules)') + ', ' + vs
  + (TB.Bots.scenarios[scenario] ? ', bot plug-in' : '') + (full ? ', full state' : ', player views') + (strict ? ', strict phases' : '')
  + '  (seeds ' + seedBase + '..' + (seedBase + games - 1) + ') ===');
console.log('finished ' + finished + ', avg turns ' + (finished ? (finishedTurns / finished).toFixed(1) : '-') + ' (' + (finished ? (finishedTurns / finished / N).toFixed(1) : '-') + ' rounds)'
  + ', no winner at the ' + CAP + '-turn cap ' + capped + ', stuck/aborted ' + stuck
  + '   [' + ((Date.now() - t0) / 1000).toFixed(1) + ' s, ' + totalActions + ' actions, ' + ((Date.now() - t0) / games).toFixed(0) + ' ms/game]');
for (const l of uniq) {
  const n = levels.filter((x) => x === l).length;
  const share = (100 * tot.wins[l]) / games;
  console.log(l.padEnd(7) + ' x' + n + '  wins ' + String(tot.wins[l]).padStart(4) + ' (' + share.toFixed(1) + '% of games' + (n > 1 ? ', ' + (share / n).toFixed(1) + '% per bot' : '') + ')'
    + '  by seat [' + winsByLevelSeat[l].join(', ') + ']'
    + '  avg VP ' + (tot.vp[l] / tot.seats[l]).toFixed(2)
    + '  ms/decision ' + (tot.ms[l] / Math.max(1, tot.dec[l])).toFixed(2) + ' (max ' + tot.msMax[l].toFixed(0) + ')');
  const src = vpSrc[l];
  console.log('          VP from: ' + Object.keys(src).map((k) => k + ' ' + (src[k] / tot.seats[l]).toFixed(2)).join(', ')
    + '   offers/game ' + (tot.offers[l] / tot.seats[l]).toFixed(1) + ' (traded ' + (tot.offersDone[l] / tot.seats[l]).toFixed(1) + ')'
    + '  accepts ' + (tot.accepts[l] / tot.seats[l]).toFixed(1) + '  counters ' + (tot.counters[l] / tot.seats[l]).toFixed(1));
}
if (allHints || levels.includes('human')) console.log('hints checked by decision type: ' + JSON.stringify(hintTypes) + '  bad hints ' + badHints);
if (verbose) {
  console.log('actions: ' + Object.entries(typeCount).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ':' + v).join('  '));
  console.log('decisions: ' + Object.entries(decTypes).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ':' + v).join('  '));
}
if (slow.length) console.log('decisions over 150 ms: ' + slow.length + ' e.g. ' + JSON.stringify(slow.slice(0, 5)));
const bs = TB.Bots.stats;
console.log('illegal actions ' + illegal + ', exceptions ' + exceptions + ', invariant failures ' + invariantFails + ', bot internal errors ' + bs.errors
  + ', plug-in errors ' + bs.plugErrors + ', bot fallbacks ' + bs.fallbacks + ', generic choices ' + bs.generic);
if (bs.lastError) console.log('last bot internal error: ' + (bs.lastError.stack || bs.lastError));
if (illegal || exceptions || invariantFails || stuck || bs.errors || badHints) { console.log('*** RUN HAD ERRORS ***'); process.exit(1); }
