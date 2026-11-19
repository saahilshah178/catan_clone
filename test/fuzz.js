// Random-play fuzz test: thousands of random legal actions per game, checking invariants after each.
// Usage: node test/fuzz.js [games] [maxActions]
const BH = require('./load.js');
const E = BH.E;
const topo = BH.topo();

const games = parseInt(process.argv[2] || '200', 10);
const maxActions = parseInt(process.argv[3] || '4000', 10);

function check(state, where) {
  const bad = (msg) => { throw new Error('invariant: ' + msg + ' @ ' + where); };
  for (const r of BH.ALL) {
    let n = state.supply[r];
    for (const p of state.players) {
      if (p.hand[r] < 0) bad('negative hand ' + r);
      n += p.hand[r];
    }
    if (state.supply[r] < 0) bad('negative bank ' + r);
    if (n !== BH.SUPPLY_START[r]) bad('card count drift for ' + r + ': ' + n);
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
}

let finished = 0, totalActions = 0, raids = 0;
const types = {};
const t0 = Date.now();
for (let g = 0; g < games; g++) {
  const state = E.newGame({ seed: 1000 + g, board: { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true } });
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
          a = { t: 'offer_trade', to: (d.player + 1 + BH.randInt(box, 3)) % 4, give, get };
        }
      }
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
}
console.log(`${games} games, ${totalActions} actions, ${finished} finished, ${raids} raids, ${Date.now() - t0} ms`);
console.log(Object.entries(types).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ':' + v).join('  '));
