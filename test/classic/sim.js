// Oakhaven (classic island game) bot-vs-bot tournament harness.
// Usage: node test/classic/sim.js <games> <levelsCSV> [seedBase] [--verbose] [--hints] [--strict] [--set=level.key=value ...]
//   e.g. node test/classic/sim.js 200 hard,medium,medium,easy
// With 5 or 6 levels the game is paired (the 5-6 player extension: every turn has a second part for the player three on in turn order);
// with 7 or 8 it is played with this game's own 7-8 box (the 44-hex island, and player 2 is four seats on).
// Levels rotate through the seats from game to game so seat order cannot bias the result. A level may be
// `human`: that seat has bot: null and plays whatever CL.Bots.hint advises (so hints are exercised in every
// decision type, including answering the bots' offers). --hints also asks for a hint at every decision of
// every seat and checks it is legal. --strict turns on the strict trade/build phases rule.
// Every action is checked with E.tryApply and core invariants after each one.
const CL = require('./load.js');
const E = CL.E;

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
const games = parseInt(args[0] || '100', 10);
const levels = (args[1] || 'hard,medium,medium,medium').split(',');
const seedBase = parseInt(args[2] || '7000', 10);
const verbose = flags.includes('--verbose');
const allHints = flags.includes('--hints');
const strict = flags.includes('--strict');
const CAP = 300; // player-turns
const ACTION_CAP = 40000;

if (!CL.Bots) { console.error('src/classic/ai/bots.js did not load'); process.exit(2); }
if (levels.length < 2 || levels.length > 8 || levels.some((l) => l !== 'human' && !CL.Bots.PROFILE[l])) {
  console.error('levels must be 2-8 of: human, ' + Object.keys(CL.Bots.PROFILE).join(', '));
  process.exit(2);
}
const N = levels.length;
// tuning: --set=hard.offers=2 (repeatable) changes a profile weight for this run
for (const f of flags) {
  const m = /^--set=(\w+)\.(\w+)=(.+)$/.exec(f);
  if (!m) continue;
  const v = m[3] === 'true' ? true : m[3] === 'false' ? false : Number(m[3]);
  CL.Bots.PROFILE[m[1]][m[2]] = v;
  console.log('set ' + m[1] + '.' + m[2] + ' = ' + v);
}

function check(state, where) {
  const bad = (msg) => { throw new Error('invariant: ' + msg + ' @ ' + where); };
  for (const r of CL.RES) {
    let n = state.supply[r];
    if (state.supply[r] < 0) bad('negative bank ' + r);
    for (const p of state.players) {
      if (p.hand[r] < 0) bad('negative hand ' + r);
      n += p.hand[r];
    }
    if (n !== CL.boxFor(state.players.length).supply[r]) bad('card count drift for ' + r + ': ' + n);
  }
  let cards = state.devDeck.length;
  for (const p of state.players) cards += p.dev.length + p.devNew.length + p.vpCards + p.played.length;
  if (cards !== CL.devDeckList(state.players.length).length) bad('development cards drifted: ' + cards);
  for (const p of state.players) {
    const pc = E.pieces(state, p.id);
    for (const k in pc) if (pc[k] < 0) bad('piece limit broken ' + JSON.stringify(pc));
  }
  if (state.paired !== (state.players.length >= 5)) bad('paired flag wrong');
  if (state.huge !== (state.players.length >= 7)) bad('huge flag wrong');
  if (state.p2 != null && state.p2 !== E.orderFrom(state, state.cur)[(state.huge ? 4 : 3) % state.players.length]) bad('player 2 is not three on in turn order (four with seven or eight)');
  if (state.phase === 'over' && E.vp(state, state.winner) < state.target) bad('winner below target');
}

const uniq = Array.from(new Set(levels));
const mk = (f) => Object.fromEntries(uniq.map((l) => [l, f()]));
const tot = { wins: mk(() => 0), seats: mk(() => 0), vp: mk(() => 0), ms: mk(() => 0), dec: mk(() => 0), msMax: mk(() => 0),
  offers: mk(() => 0), offersDone: mk(() => 0), accepts: mk(() => 0) };
const winsByLevelSeat = mk(() => new Array(N).fill(0));
const vpSrc = mk(() => ({ settlements: 0, cities: 0, vpCards: 0, army: 0, road: 0 }));
let illegal = 0, exceptions = 0, invariantFails = 0, stuck = 0, capped = 0, totalActions = 0, finishedTurns = 0, finished = 0;
let humanOfferMax = 0, badHints = 0, humanPrompts = 0, humanRounds = 0;
const hintTypes = {};
const typeCount = {}, p2Count = {};
let p2Parts = 0, p2Wins = 0;
const box = { rng: 12345 };
const t0 = Date.now();
const slow = [];
const turnMs = mk(() => ({ sum: 0, n: 0, max: 0 }));

for (let g = 0; g < games; g++) {
  const seat = levels.map((_, s) => levels[(s + g) % N]);
  const seed = seedBase + g;
  const state = E.newGame({
    seed, strictPhases: strict,
    board: { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true, fair: true, numberMode: g % 2 ? 'random' : 'spiral' },
    players: seat.map((lv, i) => ({ name: lv[0].toUpperCase() + lv.slice(1) + ' ' + (i + 1), color: ['crimson', 'azure', 'ivory', 'violet', 'onyx', 'amber', 'teal', 'rose'][i], bot: lv === 'human' ? null : lv })),
  });
  let n = 0, failed = false;
  let curTurn = -1, curMs = 0, humanOffers = 0, curSeat = -1;
  const endTurn = () => {
    if (curTurn < 0 || curSeat < 0) return;
    const T = turnMs[seat[curSeat]];
    T.sum += curMs; T.n++; if (curMs > T.max) T.max = curMs;
  };
  while (state.phase !== 'over' && state.turn <= CAP && n < ACTION_CAP) {
    if (state.turn !== curTurn) {
      if (curTurn >= 0 && humanOffers > humanOfferMax) humanOfferMax = humanOffers;
      curTurn = state.turn; curMs = 0; humanOffers = 0; curSeat = -1;
    }
    const d = E.decision(state);
    const lv = seat[d.player];
    let a = null;
    if (lv === 'human' && d.type === 'trade_response') humanPrompts++;
    if (allHints || lv === 'human') {
      let h = null;
      try { h = CL.Bots.hint(state, d.player); } catch (err) { exceptions++; console.error('!! EXCEPTION in Bots.hint ' + d.type + '\n' + err.stack); }
      if (!h || !h.action || !h.why || !E.tryApply(E.clone(state, false), h.action).ok) {
        badHints++;
        console.error('!! BAD HINT seed ' + seed + ' decision ' + JSON.stringify(d) + ' hint ' + JSON.stringify(h));
      } else hintTypes[d.type] = (hintTypes[d.type] || 0) + 1;
      if (lv === 'human') a = h && h.action;
    }
    const h0 = process.hrtime.bigint();
    if (lv !== 'human') {
      try {
        a = CL.Bots.decide(state, d.player);
      } catch (err) {
        exceptions++;
        console.error('!! EXCEPTION in Bots.decide  seed ' + seed + ' level ' + lv + ' decision ' + JSON.stringify(d) + '\n' + err.stack);
      }
    }
    const ms = Number(process.hrtime.bigint() - h0) / 1e6;
    if (d.player === E.actor(state) && state.phase !== 'setup') { curMs += ms; curSeat = state.cur; }
    tot.ms[lv] += ms; tot.dec[lv]++;
    if (ms > tot.msMax[lv]) tot.msMax[lv] = ms;
    if (ms > 100) slow.push({ seed, lv, type: d.type, ms: ms.toFixed(1) });
    if (a && a.t === 'offer_trade') {
      if (state.p2 != null) { illegal++; console.error('!! OFFER IN PLAYER 2 PART seed ' + seed + ' ' + JSON.stringify(a)); }
      tot.offers[lv]++;
      const to = a.to === 'all' ? state.players.map((p) => p.id).filter((q) => q !== d.player) : Array.isArray(a.to) ? a.to : [a.to];
      if (to.some((q) => seat[q] === 'human')) humanOffers++;
    }
    if (a && a.t === 'respond' && a.accept) tot.accepts[lv]++;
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
      if (d.paired) { p2Count[a.t] = (p2Count[a.t] || 0) + 1; if (a.t === 'end_turn') p2Parts++; }
      for (let i = log0; i < state.log.length; i++) {
        const l = state.log[i];
        if (l.kind === 'trade' && l.accepted && !l.supply) tot.offersDone[seat[l.p]]++;
      }
    }
    if (!ok) E.apply(state, E.randomAction(state, box)); // keep the game going so the run still finishes
    try {
      check(state, 'seed ' + seed + ' action ' + n + ' ' + JSON.stringify(a));
    } catch (err) {
      invariantFails++;
      console.error('!! ' + err.message);
      failed = true;
      break;
    }
    if (state.turn !== curTurn) endTurn();
    n++;
  }
  totalActions += n;
  if (levels.includes('human')) humanRounds += state.turn / N;
  if (state.phase === 'over') {
    const w = state.winner;
    tot.wins[seat[w]]++;
    winsByLevelSeat[seat[w]][w]++;
    finished++;
    finishedTurns += state.turn;
    if (state.paired && state.winner !== state.cur) p2Wins++;
  } else if (failed || n >= ACTION_CAP) {
    stuck++;
    console.error('!! STUCK / ABORTED game  seed ' + seed + ' after ' + n + ' actions, turn ' + state.turn);
  } else {
    capped++;
    console.error('-- no winner (turn cap) seed ' + seed + ' VPs ' + state.players.map((p) => E.vp(state, p.id)).join(','));
  }
  for (let s = 0; s < N; s++) {
    const lv = seat[s];
    tot.seats[lv]++;
    const bd = E.vpBreakdown(state, s);
    tot.vp[lv] += bd.total;
    for (const k in vpSrc[lv]) vpSrc[lv][k] += bd[k];
  }
  if (verbose) {
    console.log('game ' + g + ' seed ' + seed + ' turns ' + state.turn + ' winner ' + (state.winner == null ? '-' : seat[state.winner] + '@' + state.winner)
      + ' VPs ' + state.players.map((p) => E.vp(state, p.id)).join(','));
  }
}

console.log('\n=== ' + games + ' games: ' + levels.join(', ') + (strict ? ' (strict phases)' : '') + '  (seeds ' + seedBase + '..' + (seedBase + games - 1) + ') ===');
console.log('finished ' + finished + ', avg turns ' + (finished ? (finishedTurns / finished).toFixed(1) : '-') + ' (' + (finished ? (finishedTurns / finished / N).toFixed(1) : '-') + ' rounds)'
  + ', no winner at the ' + CAP + '-turn cap ' + capped + ', stuck/aborted ' + stuck
  + '   [' + ((Date.now() - t0) / 1000).toFixed(1) + ' s, ' + totalActions + ' actions, ' + ((Date.now() - t0) / games).toFixed(0) + ' ms/game]');
for (const l of uniq) {
  const n = levels.filter((x) => x === l).length;
  const share = (100 * tot.wins[l]) / games;
  const T = turnMs[l];
  console.log(l.padEnd(7) + ' x' + n + '  wins ' + String(tot.wins[l]).padStart(4) + ' (' + share.toFixed(1) + '% of games' + (n > 1 ? ', ' + (share / n).toFixed(1) + '% per bot' : '') + ')'
    + '  by seat [' + winsByLevelSeat[l].join(', ') + ']'
    + '  avg VP ' + (tot.vp[l] / tot.seats[l]).toFixed(2)
    + '  ms/decision ' + (tot.ms[l] / Math.max(1, tot.dec[l])).toFixed(2) + ' (max ' + tot.msMax[l].toFixed(0) + ')'
    + '  ms/turn ' + (T.sum / Math.max(1, T.n)).toFixed(1) + ' (max ' + T.max.toFixed(0) + ')');
  const src = vpSrc[l];
  console.log('          VP from: ' + Object.keys(src).map((k) => k + ' ' + (src[k] / tot.seats[l]).toFixed(2)).join(', ')
    + '   offers/game ' + (tot.offers[l] / tot.seats[l]).toFixed(1) + ' (traded ' + (tot.offersDone[l] / tot.seats[l]).toFixed(1) + ')'
    + '  accepts ' + (tot.accepts[l] / tot.seats[l]).toFixed(1));
}
if (levels.includes('human')) console.log('most bot offers involving the human seat in one turn: ' + humanOfferMax + ', offers the human answers per round ' + (humanPrompts / Math.max(1, humanRounds)).toFixed(2));
if (allHints || levels.includes('human')) console.log('hints checked by decision type: ' + JSON.stringify(hintTypes) + '  bad hints ' + badHints);
if (N >= 5) {
  console.log('player 2 parts played ' + p2Parts + ', games won by player 2 ' + p2Wins + ' of ' + finished + '; their actions: '
    + Object.entries(p2Count).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ':' + v).join(' '));
  if (!p2Parts || !(p2Count.build_road || p2Count.build_settlement || p2Count.build_city || p2Count.buy_dev)) { console.log('*** player 2 never built anything ***'); process.exit(1); }
}
if (verbose) console.log(Object.entries(typeCount).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ':' + v).join('  '));
if (slow.length) console.log('decisions over 100 ms: ' + slow.length + ' e.g. ' + JSON.stringify(slow.slice(0, 5)));
const bs = CL.Bots.stats;
console.log('illegal actions ' + illegal + ', exceptions ' + exceptions + ', invariant failures ' + invariantFails + ', bot internal errors ' + bs.errors + ', bot fallbacks ' + bs.fallbacks);
if (bs.lastError) console.log('last bot internal error: ' + (bs.lastError.stack || bs.lastError));
if (illegal || exceptions || invariantFails || stuck || bs.errors || badHints) { console.log('*** RUN HAD ERRORS ***'); process.exit(1); }
