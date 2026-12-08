// Random-play fuzz test: thousands of random legal actions per game, checking invariants after each.
// Usage: node test/fuzz.js [games] [maxActions]
// Plays `games` four-player games, then as many again split between five and six players (the
// 30-hex island and the paired players turn), then as many again split between seven and eight (the
// 44-hex island, player 2 four seats on).
const BH = require('./load.js');
const E = BH.E;

const games = parseInt(process.argv[2] || '200', 10);
const maxActions = parseInt(process.argv[3] || '4000', 10);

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
  // the 5-6 player extension, and the 7-8 box on top of it
  const big = state.players.length >= 5, huge = state.players.length >= 7;
  if (state.big !== big || state.paired !== big || state.huge !== huge) bad('island or pairing does not match the player count');
  if (state.hexes.length !== (huge ? 44 : big ? 30 : 19)) bad('island size');
  if (state.buildings.length !== topo.verts.length || state.roads.length !== topo.edges.length || state.hexes.length !== topo.hexes.length) bad('board arrays do not fit the island');
  let tokens = 0;
  for (const p of state.players) tokens += p.tokens;
  if (tokens > E.defenderTokens(state)) bad('too many defender tokens: ' + tokens);
  if (state.p2 != null) {
    if (!state.paired) bad('player 2 in an unpaired game');
    if (state.p2 !== (state.cur + (huge ? 4 : 3)) % state.players.length) bad('player 2 is not the third (fourth with 7-8) seat to the left');
    if (state.phase !== 'main' && state.phase !== 'over') bad('player 2 outside the action phase: ' + state.phase);
  }
  const d = E.decision(state);
  if (d.type === 'main') {
    if (d.player !== E.actor(state)) bad('the action phase is not the actor\'s');
    if (!!d.paired !== (state.p2 != null)) bad('paired decision flag');
    if (d.paired) {
      for (const a of E.actions(state)) {
        if (a.t === 'offer_trade' || (a.t === 'play' && BH.CARDS[a.card].when === 'preroll')) bad('player 2 is offered ' + JSON.stringify(a));
      }
    }
  }
  if (state.phase === 'over' && E.vp(state, state.winner) < state.target) bad('winner below the target');
}

let finished = 0, totalActions = 0, raids = 0;
const types = {};
const t0 = Date.now();
const sizes = {};
const p2Seen = { parts: 0, refused: 0, wins: 0 };
for (let g = 0; g < games * 3; g++) {
  // the first `games` with four players (as this test always played them), then five and six in turn,
  // then seven and eight
  const nP = g < games ? 4 : g < games * 2 ? 5 + (g % 2) : 7 + (g % 2);
  const players = nP === 4 ? undefined : Array.from({ length: nP }, (x, i) => ({ name: 'P' + i, color: 'c' + i, bot: null }));
  const state = E.newGame({ seed: 1000 + g, players, board: { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true } });
  sizes[nP] = (sizes[nP] || 0) + 1;
  const box = { rng: 77 + g };
  let n = 0;
  let last = null;
  try {
    for (; n < maxActions && state.phase !== 'over'; n++) {
      const d = E.decision(state);
      let a = E.randomAction(state, box);
      if (!a) throw new Error('no legal action for ' + JSON.stringify(d));
      // random play would otherwise end the turn almost immediately; lean towards doing things
      if (a.t === 'end_turn' && BH.rand(box) < 0.8) a = E.randomAction(state, box);
      // sprinkle in player trades
      if (d.type === 'main' && BH.rand(box) < 0.05) {
        const me = state.players[d.player];
        const have = BH.ALL.filter((k) => me.hand[k] > 0);
        if (have.length) {
          const give = {}; give[have[BH.randInt(box, have.length)]] = 1;
          const want = BH.ALL.filter((k) => !give[k]);
          const get = {}; get[want[BH.randInt(box, want.length)]] = 1;
          const offer = { t: 'offer_trade', to: (d.player + 1 + BH.randInt(box, nP - 1)) % nP, give, get };
          if (d.paired) {
            // player 2 may not trade with other players: the engine must refuse and change nothing
            const before = JSON.stringify(E.clone(state));
            const r = E.tryApply(state, offer);
            if (r.ok || JSON.stringify(E.clone(state)) !== before) throw new Error('player 2 was allowed to offer a trade');
            p2Seen.refused++;
          } else a = offer;
        }
      }
      if (d.paired && a.t === 'end_turn') p2Seen.parts++;
      last = a;
      types[a.t] = (types[a.t] || 0) + 1;
      E.apply(state, a);
      check(state, 'game ' + g + ' action ' + n + ' ' + JSON.stringify(a));
    }
  } catch (err) {
    console.error('FAILED game', g, 'seed', state.seed, 'after', n, 'actions; last action', JSON.stringify(last));
    console.error('decision', JSON.stringify(E.decision(state)));
    console.error(err.stack);
    process.exit(1);
  }
  totalActions += n;
  raids += state.raids;
  if (state.phase === 'over') finished++;
  if (state.phase === 'over' && state.p2 === state.winner) p2Seen.wins++;
}
console.log(`${games * 3} games (${Object.keys(sizes).map((k) => sizes[k] + ' with ' + k).join(', ')} players), ${totalActions} actions, ${finished} finished, ${raids} raids, ${Date.now() - t0} ms`);
console.log(`player 2: ${p2Seen.parts} action phases, ${p2Seen.refused} player trades refused, ${p2Seen.wins} games won`);
console.log(Object.entries(types).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ':' + v).join('  '));
