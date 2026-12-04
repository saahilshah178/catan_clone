// Saltwind Isles random-play fuzz test: random legal actions across every scenario, with 4, 5, 6, 7 and
// 8 players in turn, checking invariants after each one. Usage: node test/sf/fuzz.js [games] [maxActions]
const SF = require('./load.js');
const BH = globalThis.BH;
const E = SF.E;

const games = parseInt(process.argv[2] || '100', 10);
const maxActions = parseInt(process.argv[3] || '6000', 10);

function check(state, where) {
  const bad = (msg) => { throw new Error('invariant: ' + msg + ' @ ' + where); };
  const topo = E.topo(state);
  const box = SF.boxFor(state.players.length);
  for (const r of SF.RES) {
    let n = state.supply[r];
    if (state.supply[r] < 0) bad('negative bank ' + r);
    for (const p of state.players) {
      if (p.hand[r] < 0) bad('negative hand ' + r);
      n += p.hand[r];
    }
    if (n !== box.supply[r]) bad('card count drift for ' + r + ': ' + n);
  }
  let cards = state.devDeck.length;
  for (const p of state.players) cards += p.dev.length + p.devNew.length + p.vpCards + p.played.length;
  if (cards !== box.devTotal) bad('development cards drifted: ' + cards);
  // paired turns: only with 5 to 8; player 2 is always third to the left of player 1 (fourth with 7 or 8),
  // and acts in the main phase
  const np = state.players.length;
  if (state.paired !== np >= 5 || state.huge !== np >= 7) bad('paired or huge flag');
  if (state.p2 != null) {
    if (state.p2 !== E.second(state) || state.p2 !== (state.cur + (np >= 7 ? 4 : 3)) % np) bad('player 2 is not third (fourth with 7-8) to the left of player 1');
    if (state.phase !== 'main' && state.phase !== 'over') bad('player 2 outside the main phase');
    if (!state.pending.length && state.phase !== 'over' && E.decision(state).player !== state.p2) bad('player 2 is not the one to act');
  }
  if (!state.paired && state.p2 != null) bad('player 2 without paired turns');
  for (const p of state.players) {
    const pc = E.pieces(state, p.id);
    for (const k in pc) if (pc[k] < 0) bad('piece limit broken ' + JSON.stringify(pc));
    if (p.knights !== p.played.filter((c) => c === 'knight').length) bad('knight count');
  }
  for (let e = 0; e < topo.edges.length; e++) {
    if (state.roads[e] != null && state.ships[e] != null) bad('road and ship share edge ' + e);
    if (state.roads[e] != null && !E.roadEdgeOk(state, e)) bad('road off land at ' + e);
  }
  for (const v of topo.verts) {
    const b = state.buildings[v.id];
    if (!b) continue;
    for (const u of v.adj) if (state.buildings[u]) bad('distance rule broken');
    if (!E.vertexOk(state, v.id)) bad('building not on land');
  }
  // VP recomputed independently
  for (const pl of state.players) {
    let vp = pl.vpCards + pl.bonusIslands.length * state.islandBonus;
    for (const b of state.buildings) if (b && b.p === pl.id) vp += b.type === 'city' ? 2 : 1;
    if (state.largestArmy === pl.id) vp += 2;
    if (state.longestRoute === pl.id) vp += 2;
    if (vp !== E.vp(state, pl.id)) bad('vp mismatch for ' + pl.id);
    for (const id of pl.bonusIslands) if (!state.islands.some((I) => I.id === id)) bad('bonus for unknown island');
    if (state.phase !== 'over' && state.phase !== 'setup' && pl.id === E.actor(state) && vp >= state.target) bad('current player should have won');
  }
  if (state.largestArmy != null) {
    const k = state.players[state.largestArmy].knights;
    if (k < 3) bad('army holder below 3');
    for (const pl of state.players) if (pl.knights > k) bad('army holder not the largest');
  }
  const sig = state.roads.join() + state.ships.join() + state.buildings.map((b) => (b ? b.p : '')).join();
  if (sig !== state._sig) {
    for (const pl of state.players) if (state.routeLen[pl.id] !== E.routeLength(state, pl.id)) bad('stale route length');
    Object.defineProperty(state, '_sig', { value: sig, writable: true, enumerable: false, configurable: true });
  }
  if (state.longestRoute != null) {
    const l = state.routeLen[state.longestRoute];
    if (l < 5) bad('route holder below 5');
    if (state.routeLen.some((x) => x > l)) bad('route holder not the longest');
  }
  const hidden = state.hexes.filter((h) => h.hidden).length;
  if (state.fog ? state.fog.bag.length !== hidden : hidden) bad('fog bookkeeping');
  if (state.pirate >= 0 && (state.hexes[state.pirate].terrain !== 'sea' || state.hexes[state.pirate].hidden)) bad('pirate not on open sea');
  if (state.robber >= 0 && !E.isLand(state, state.robber)) bad('robber not on land');
  state.hexes.forEach((h, i) => {
    const land = !h.hidden && h.terrain !== 'sea';
    if (land !== (h.island >= 0)) bad('island id on hex ' + i);
    if (land && h.terrain !== 'desert' && !h.num) bad('land without a number at ' + i);
  });
  if (state.phase === 'over' && E.vp(state, state.winner) < state.target) bad('winner below target');
}

let finished = 0, totalActions = 0, discovered = 0;
const types = {};
const byScenario = {};
const t0 = Date.now();
for (let g = 0; g < games; g++) {
  const sc = SF.SCENARIOS[g % SF.SCENARIOS.length].id;
  const shuffle = g % 3 !== 0;
  // every scenario with 4, then 5, 6, 7 and 8 players, and round again
  const np = [4, 5, 6, 7, 8][Math.floor(g / SF.SCENARIOS.length) % 5];
  const players = np === 4 ? undefined : Array.from({ length: np }, (_, i) => ({ name: 'P' + i, color: 'c' + i, bot: null }));
  const state = E.newGame({ seed: 5000 + g, scenario: sc, players, board: { shuffleTiles: shuffle, shuffleNumbers: shuffle, shufflePorts: shuffle, fair: true } });
  const box = { rng: 91 + g };
  let n = 0;
  let last = null;
  try {
    check(state, 'start');
    for (; n < maxActions && state.phase !== 'over'; n++) {
      const d = E.decision(state);
      let a = E.randomAction(state, box);
      if (!a) throw new Error('no legal action for ' + JSON.stringify(d));
      if (a.t === 'end_turn' && BH.rand(box) < 0.85) a = E.randomAction(state, box);
      if (a.t === 'end_turn' && BH.rand(box) < 0.5) a = E.randomAction(state, box);
      if (d.type === 'main' && BH.rand(box) < 0.04) {
        const me = state.players[d.player];
        const have = SF.RES.filter((k) => me.hand[k] > 0);
        if (have.length) {
          const give = {}; give[have[BH.randInt(box, have.length)]] = 1;
          const want = SF.RES.filter((k) => !give[k]);
          const get = {}; get[want[BH.randInt(box, want.length)]] = 1;
          a = { t: 'offer_trade', to: (d.player + 1 + BH.randInt(box, np - 1)) % np, give, get };
          // player 2 may not trade with other players: the offer is refused and nothing changes
          if (d.paired) {
            const before = JSON.stringify(E.clone(state));
            const r = E.tryApply(state, a);
            if (r.ok || JSON.stringify(E.clone(state)) !== before) throw new Error('player 2 made an offer');
            a = E.randomAction(state, box);
          }
        }
      }
      // illegal probes must be refused without changing anything
      if (BH.rand(box) < 0.02) {
        const before = JSON.stringify(E.clone(state));
        const probe = [{ t: 'build_ship', e: BH.randInt(box, state.ships.length) }, { t: 'move_ship', from: 0, to: 1 },
          { t: 'play', card: 'knight' }, { t: 'build_settlement', v: BH.randInt(box, state.buildings.length) },
          { t: 'roll' }][BH.randInt(box, 5)];
        const r = E.tryApply(E.clone(state), probe);
        if (!r.ok && JSON.stringify(E.clone(state)) !== before) throw new Error('probe changed state');
      }
      last = a;
      types[a.t] = (types[a.t] || 0) + 1;
      E.apply(state, a);
      check(state, 'game ' + g + ' (' + sc + ') action ' + n + ' ' + JSON.stringify(a));
    }
  } catch (err) {
    console.error('FAILED game', g, sc, 'seed', state.seed, 'after', n, 'actions; last action', JSON.stringify(last));
    console.error('decision', JSON.stringify(E.decision(state)));
    console.error(err.stack);
    process.exit(1);
  }
  totalActions += n;
  discovered += state.log.filter((l) => l.kind === 'discover').length;
  const s = (byScenario[sc + '/' + np] = byScenario[sc + '/' + np] || { games: 0, finished: 0, turns: 0 });
  s.games++;
  s.turns += state.turn;
  if (state.phase === 'over') { finished++; s.finished++; }
}
console.log(`${games} games, ${totalActions} actions, ${finished} finished, ${discovered} fog reveals, ${Date.now() - t0} ms`);
for (const k in byScenario) console.log('  ' + k + ': ' + byScenario[k].finished + '/' + byScenario[k].games + ' finished, avg ' + (byScenario[k].turns / byScenario[k].games).toFixed(0) + ' turns');
console.log(Object.entries(types).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ':' + v).join('  '));
