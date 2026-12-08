// Oakhaven (classic island game) random-play fuzz test: random legal actions over many seeds, in both
// number modes, with and without strict phases and for three to eight players (five and six are paired: every turn has a
// second part for player 2, and they play on the 30-hex island with the bigger supply and development deck; seven and eight
// play this game's own 7-8 box, the 44-hex island, with player 2 four seats on), checking the rules'
// invariants after every single action. Loads only the rules engine, never the bots.
// Usage: node test/classic/fuzz.js [games] [maxActions]
const CL = require('./load-engine.js');
const BH = globalThis.BH;
const E = CL.E;
const { RES } = CL;

const games = parseInt(process.argv[2] || '100', 10);
const maxActions = parseInt(process.argv[3] || '12000', 10);

// exhaustive longest-trail search from every vertex, independent of the engine's shortcuts
function bruteRoad(state, p) {
  const topo = E.topo(state);
  let best = 0;
  const used = new Set();
  const walk = (v, start) => {
    const b = state.buildings[v];
    if (!start && b && b.p !== p) return 0;
    let m = 0;
    for (const e of topo.verts[v].edges) {
      if (used.has(e) || state.roads[e] !== p) continue;
      used.add(e);
      const ed = topo.edges[e];
      m = Math.max(m, 1 + walk(ed.a === v ? ed.b : ed.a, false));
      used.delete(e);
    }
    return m;
  };
  for (const v of topo.verts) best = Math.max(best, walk(v.id, true));
  return best;
}

function check(state, where) {
  const bad = (msg) => { throw new Error('invariant: ' + msg + ' @ ' + where); };
  const topo = E.topo(state);
  const n = state.players.length;
  const box = CL.boxFor(n);
  // cards: 19 of each resource in the supply and hands together (24 with five or six players)
  for (const r of RES) {
    let total = state.supply[r];
    if (state.supply[r] < 0) bad('negative bank ' + r);
    for (const p of state.players) {
      if (!Number.isInteger(p.hand[r]) || p.hand[r] < 0) bad('bad hand ' + r);
      total += p.hand[r];
    }
    if (total !== box.supply[r]) bad('card count drift for ' + r + ': ' + total);
  }
  // development cards: deck + hands + this turn's + played (knights, progress) + victory point cards = 25 (34 with five or six players)
  let dev = state.devDeck.length;
  for (const p of state.players) dev += p.dev.length + p.devNew.length + p.vpCards + p.played.length;
  if (dev !== CL.devDeckList(n).length) bad('development cards drifted: ' + dev);
  const perKind = {};
  for (const c of state.devDeck) perKind[c] = (perKind[c] || 0) + 1;
  for (const p of state.players) {
    for (const c of p.dev.concat(p.devNew, p.played)) perKind[c] = (perKind[c] || 0) + 1;
    perKind.victory_point = (perKind.victory_point || 0) + p.vpCards;
    if (p.dev.includes('victory_point') || p.devNew.includes('victory_point') || p.played.includes('victory_point')) bad('victory point card in the wrong pile');
    if (p.knights !== p.played.filter((c) => c === 'knight').length) bad('knight count');
    for (const c of p.dev.concat(p.devNew)) if (c === 'knight' && !CL.DEV.knight) bad('?');
  }
  for (const id of CL.DEV_IDS) if ((perKind[id] || 0) !== box.dev[id]) bad('development card kind drift for ' + id + ': ' + perKind[id]);
  // pieces
  for (const p of state.players) {
    const pc = E.pieces(state, p.id);
    for (const k in pc) if (pc[k] < 0 || pc[k] > CL.LIMITS[k]) bad('piece limit broken ' + JSON.stringify(pc));
  }
  // board
  for (const v of topo.verts) {
    const b = state.buildings[v.id];
    if (!b) continue;
    if (!E.vertexOk(state, v.id)) bad('building off the island');
    if (b.type !== 'settlement' && b.type !== 'city') bad('building type');
    for (const u of v.adj) if (state.buildings[u]) bad('distance rule broken at ' + v.id + '/' + u);
  }
  const setupBusy = state.phase === 'setup' && state.setup.stage === 'road';
  for (const v of topo.verts) {
    const b = state.buildings[v.id];
    if (!b || (setupBusy && v.id === state.setup.v)) continue;
    if (!v.edges.some((e) => state.roads[e] === b.p)) bad('building with no road of its own at ' + v.id);
  }
  for (let e = 0; e < topo.edges.length; e++) {
    const p = state.roads[e];
    if (p == null) continue;
    if (!E.roadEdgeOk(state, e)) bad('road on open sea');
    const ed = topo.edges[e];
    const joined = [ed.a, ed.b].some((v) => (state.buildings[v] && state.buildings[v].p === p) || topo.verts[v].edges.some((x) => x !== e && state.roads[x] === p));
    if (!joined) bad('road ' + e + ' of ' + p + ' is connected to nothing');
  }
  if (state.hexes[state.robber].terrain === 'sea') bad('robber at sea');
  // victory points: recomputed independently
  for (const pl of state.players) {
    let vp = pl.vpCards;
    for (const b of state.buildings) if (b && b.p === pl.id) vp += b.type === 'city' ? 2 : 1;
    if (state.largestArmy === pl.id) vp += 2;
    if (state.longestRoute === pl.id) vp += 2;
    if (vp !== E.vp(state, pl.id)) bad('vp mismatch for ' + pl.id);
    if (E.publicVp(state, pl.id) !== vp - pl.vpCards) bad('public vp');
  }
  // paired players: only five to eight players have a player 2, three on from player 1 in turn order (four with seven or eight)
  if (state.paired !== (n >= 5)) bad('paired flag');
  if (state.huge !== (n >= 7)) bad('huge flag');
  const off = n >= 7 ? 4 : 3;
  if (state.p2 != null && (!state.paired || state.p2 !== E.orderFrom(state, state.cur)[off] || state.phase !== 'main')) bad('player 2 out of place: ' + state.p2);
  if (E.second(state) !== (n >= 5 ? E.orderFrom(state, state.cur)[off] : -1)) bad('E.second');
  if (E.actor(state) !== (state.p2 != null ? state.p2 : state.cur)) bad('E.actor');
  if (state.grid.length !== (n >= 7 ? 70 : n >= 5 ? 52 : 37)) bad('island size does not match the player count');
  for (const x of state.hexes) if (x.terrain === 'sea' && x.num) bad('number on the sea');
  const lands = state.hexes.filter((x) => x.terrain !== 'sea');
  if (lands.length !== (n >= 7 ? 44 : n >= 5 ? 30 : 19)) bad('land hexes: ' + lands.length);
  if (state.ports.length !== (n >= 7 ? 13 : n >= 5 ? 11 : 9)) bad('ports: ' + state.ports.length);
  // the winner, and only the winner, reaches the target on their own turn (player 1, or player 2 in their part)
  if (state.phase === 'over') {
    if (state.winner !== state.cur && state.winner !== E.second(state)) bad('winner is neither player 1 nor player 2');
    if (state.p2 != null) bad('player 2 still marked after the game ended');
    if (E.vp(state, state.winner) < state.target) bad('winner below target');
    if (state.pending.length) bad('pending decisions after the game ended');
  } else if (state.phase !== 'setup' && E.vp(state, E.actor(state)) >= state.target) bad('current player has ' + E.vp(state, E.actor(state)) + ' points and the game has not ended');
  // Largest Army: at least 3, and nobody has more; unheld only while nobody has 3
  const mk = Math.max.apply(null, state.players.map((p) => p.knights));
  if (state.largestArmy != null) {
    const k = state.players[state.largestArmy].knights;
    if (k < CL.ARMY_MIN) bad('army holder below 3');
    if (k !== mk) bad('army holder is not (tied for) the largest');
  } else if (mk >= CL.ARMY_MIN) bad('nobody holds the army although a player has ' + mk + ' knights');
  // Longest Route: cached lengths must be right (checked whenever the roads or buildings changed)
  const sig = state.roads.join() + '|' + state.buildings.map((b) => (b ? b.p + b.type[0] : '')).join();
  if (sig !== state._sig) {
    for (const pl of state.players) {
      const brute = bruteRoad(state, pl.id);
      if (E.roadLength(state, pl.id) !== brute) bad('roadLength ' + E.roadLength(state, pl.id) + ' != exhaustive ' + brute + ' for player ' + pl.id);
      if (state.roadLen[pl.id] !== brute) bad('stale cached road length for ' + pl.id + ': ' + state.roadLen[pl.id] + ' vs ' + brute);
    }
    Object.defineProperty(state, '_sig', { value: sig, writable: true, enumerable: false, configurable: true });
  }
  const lens = state.roadLen;
  const max = Math.max.apply(null, lens);
  if (state.longestRoute != null) {
    if (lens[state.longestRoute] < CL.ROAD_MIN) bad('road holder below 5');
    if (lens[state.longestRoute] !== max) bad('road holder is not (tied for) the longest');
  } else if (max >= CL.ROAD_MIN && lens.filter((l) => l === max).length === 1) bad('a sole longest route of ' + max + ' holds no card');
  // decisions and pending queue
  const d = E.decision(state);
  if (state.phase !== 'over' && !(d.player >= 0 && d.player < n)) bad('decision has no player: ' + JSON.stringify(d));
  for (const q of state.pending) if (!(q.player >= 0 && q.player < n)) bad('pending decision without player');
  if (state.phase !== 'over' && state.phase !== 'setup' && !state.pending.length && d.player !== E.actor(state)) bad('main decision for a player who is not on turn');
  if (state.p2 != null && !state.pending.length && !d.paired) bad('decision in player 2 part lacks paired');
  if (state.p2 == null && d.paired) bad('paired flag on a player 1 decision');
  if (state.devDeck.length > CL.devDeckList(n).length) bad('deck grew');
}

// the information boundary: a player's view shows rivals only as counts
function checkView(state, where) {
  const bad = (msg) => { throw new Error('view: ' + msg + ' @ ' + where); };
  for (let p = -1; p < state.players.length; p++) {
    const v = E.viewFor(state, p);
    if ('rng' in v || 'seed' in v) bad('generator state leaks');
    if (v.devDeck.some((c) => c !== '?') || v.devDeck.length !== state.devDeck.length) bad('deck leaks');
    v.players.forEach((pl, q) => {
      if (q === p) return;
      if (E.handSize(v, q) !== E.handSize(state, q)) bad('hand count changed');
      if (RES.some((r) => pl.hand[r])) bad('rival hand visible');
      if (state.phase !== 'over' && pl.dev.some((c) => c !== '?') ) bad('rival dev cards visible');
      if (state.phase !== 'over' && pl.vpCards) bad('rival victory point cards visible');
      if (pl.devNew.some((c) => c !== '?')) bad('rival new cards visible');
    });
    if (E.decision(v).type !== E.decision(state).type) bad('decision differs in the view');
  }
}

// a random policy that finishes games: prefers building, buying and cities, rarely passes early
function choose(state, box) {
  const d = E.decision(state);
  if (d.type === 'main') {
    const list = E.actions(state);
    const pick = (t) => list.filter((a) => a.t === t);
    const r = BH.rand(box);
    if (r < 0.55) {
      for (const t of ['build_city', 'build_settlement', 'buy_dev', 'build_road']) {
        const l = pick(t);
        if (l.length && BH.rand(box) < 0.8) return l[BH.randInt(box, l.length)];
      }
    }
    const a = E.randomAction(state, box);
    if (a.t === 'end_turn' && BH.rand(box) < 0.8) return E.randomAction(state, box);
    return a;
  }
  return E.randomAction(state, box);
}

const junk = [
  null, undefined, 7, 'roll', {}, { t: 'nonsense' }, { t: 'place_building', v: -3 }, { t: 'place_building', v: 1e9 }, { t: 'place_road', e: 'x' },
  { t: 'build_road', e: -1 }, { t: 'build_road', e: 99999 }, { t: 'build_settlement', v: null }, { t: 'build_city', v: {} },
  { t: 'move_robber', hex: -1 }, { t: 'move_robber', hex: 1.5 }, { t: 'steal', target: 'a' }, { t: 'steal' },
  { t: 'discard' }, { t: 'discard', cards: null }, { t: 'discard', cards: { wood: -1 } }, { t: 'discard', cards: { gold: 1 } }, { t: 'discard', cards: { wood: 1.5 } },
  { t: 'supply_trade' }, { t: 'supply_trade', give: 'wood', get: 'wood' }, { t: 'supply_trade', give: {}, get: [] }, { t: 'supply_trade', give: 'x', get: 'y' },
  { t: 'offer_trade' }, { t: 'offer_trade', to: 'everyone', give: { wood: 1 }, get: { ore: 1 } }, { t: 'offer_trade', to: { a: 1 }, give: { wood: 1 }, get: { ore: 1 } },
  { t: 'offer_trade', to: 1, give: null, get: null }, { t: 'offer_trade', to: 1, give: { wood: 1 }, get: { wood: 1 } }, { t: 'offer_trade', to: [0, 1, 2, 3], give: { wood: 'a' }, get: { ore: 1 } },
  { t: 'respond' }, { t: 'respond', accept: true, counter: 5 }, { t: 'respond', accept: false, counter: { give: null, get: null } }, { t: 'respond', accept: true, counter: {} },
  { t: 'respond', accept: false, counter: { give: { wood: 1 }, get: { wood: 1 } } }, { t: 'choose_trade', pick: 99 }, { t: 'choose_trade', pick: 'z' },
  { t: 'play' }, { t: 'play', card: 'victory_point' }, { t: 'play', card: 'monopoly' }, { t: 'play', card: 'monopoly', res: [] }, { t: 'play', card: 'invention', res: 'wood' },
  { t: 'play', card: 'invention', res: ['wood'] }, { t: 'play', card: 'invention', res: [{}, null] }, { t: 'play', card: '__proto__' },
  { t: 'skip' }, { t: 'roll', fixed: [9, 9] }, { t: 'roll', fixed: 'ab' },
];

let finished = 0, totalActions = 0, turns = 0, sevens = 0, robbed = 0, trades = 0, tradeOffers = 0, probes = 0, p2Probes = 0, p2Actions = 0, pairedGames = 0, hugeGames = 0;
const types = {}, byMode = {}, awards = { army: 0, road: 0 };
const t0 = Date.now();
for (let g = 0; g < games; g++) {
  const mode = g % 2 ? 'random' : 'spiral';
  const shuffle = g % 3 !== 0;
  const strict = g % 5 === 4;
  const nPlayers = g % 8 === 5 ? 5 : g % 8 === 7 ? 6 : g % 16 === 1 ? 7 : g % 16 === 9 ? 8 : g % 4 === 3 ? 3 : 4;
  const defs = ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Fay', 'Gil', 'Hal'].slice(0, nPlayers).map((nm, i) => ({ name: nm, color: ['crimson', 'azure', 'ivory', 'violet', 'onyx', 'amber', 'teal', 'rose'][i] }));
  const state = E.newGame({
    seed: 9000 + g, players: defs, strictPhases: strict, target: g % 17 === 16 ? 6 : 10,
    board: { shuffleTiles: shuffle, shuffleNumbers: shuffle, shufflePorts: shuffle, numberMode: mode, fair: g % 7 !== 6 },
  });
  const box = { rng: 91 + g * 17 };
  let n = 0, last = null;
  try {
    check(state, 'start');
    // the island is made of exactly the box's tiles, discs and ports (the 7-8 box: 44 tiles, 42 discs, 13 ports)
    const set = CL.boxFor(nPlayers), sorted = (xs) => JSON.stringify(xs.slice().sort());
    const landHexes = state.hexes.filter((x) => x.terrain !== 'sea');
    if (sorted(landHexes.map((x) => x.terrain)) !== sorted(set.tiles)) throw new Error('the tiles are not the box\'s');
    if (sorted(landHexes.filter((x) => x.num).map((x) => x.num)) !== sorted(set.numbers)) throw new Error('the discs are not the box\'s');
    if (sorted(state.ports.map((p) => p.type)) !== sorted(set.ports)) throw new Error('the ports are not the box\'s');
    if (nPlayers >= 7) hugeGames++;
    for (; n < maxActions && state.phase !== 'over'; n++) {
      const d = E.decision(state);
      let a = choose(state, box);
      if (!a) throw new Error('no legal action for ' + JSON.stringify(d));
      // every action the engine lists must be accepted
      if (BH.rand(box) < 0.04) {
        for (const x of E.actions(state)) {
          const r = E.tryApply(E.clone(state, false), x);
          if (!r.ok) throw new Error('E.actions listed ' + JSON.stringify(x) + ' but it was refused: ' + r.error);
        }
      }
      // malformed or illegal probes may only ever be refused with a rule error, never crash or change anything
      if (BH.rand(box) < 0.06) {
        const probe = junk[BH.randInt(box, junk.length)];
        const before = JSON.stringify(E.clone(state, false));
        const c = E.clone(state, false);
        c.log = [];
        let outcome;
        try { E.apply(c, probe); outcome = 'ok'; } catch (err) { if (!err.rule) throw new Error('probe ' + JSON.stringify(probe) + ' crashed: ' + err.stack); outcome = 'refused'; }
        if (outcome === 'refused') {
          try { E.apply(state, probe); } catch (err) { /* refused as expected */ }
          if (JSON.stringify(E.clone(state, false)) !== before) throw new Error('refused probe changed the state: ' + JSON.stringify(probe));
          probes++;
        }
      }
      // in player 2's part, offers and rolls are refused outright and never listed
      if (state.p2 != null && d.type === 'main') {
        if (E.actions(state).some((x) => x.t === 'offer_trade' || x.t === 'roll')) throw new Error('player 2 is offered an offer or a roll');
        if (a.t === 'offer_trade' || a.t === 'roll') throw new Error('player 2 policy chose ' + a.t);
        if (BH.rand(box) < 0.1) {
          const before = JSON.stringify(E.clone(state, false));
          for (const bad of [{ t: 'offer_trade', to: 'all', give: { wood: 1 }, get: { ore: 1 } }, { t: 'offer_trade', to: state.cur, give: { wood: 1 }, get: { ore: 1 } }, { t: 'roll' }]) {
            const c = E.clone(state, false);
            c.log = [];
            let refused = false;
            try { E.apply(c, bad); } catch (err) { if (!err.rule) throw err; refused = true; }
            if (!refused) throw new Error('player 2 was allowed ' + JSON.stringify(bad));
          }
          if (JSON.stringify(E.clone(state, false)) !== before) throw new Error('probe changed the state');
          p2Probes++;
        }
      }
      if (state.p2 != null && d.type === 'main') p2Actions++;
      last = a;
      types[a.t] = (types[a.t] || 0) + 1;
      if (a.t === 'roll') { /* tally below */ }
      E.apply(state, a);
      if (a.t === 'offer_trade') tradeOffers++;
      check(state, 'game ' + g + ' action ' + n + ' ' + JSON.stringify(a));
      if (n % 40 === 0) checkView(state, 'game ' + g + ' action ' + n);
    }
    checkView(state, 'game ' + g + ' end');
  } catch (err) {
    console.error('FAILED game', g, 'mode', mode, 'strict', strict, 'players', nPlayers, 'seed', state.seed, 'after', n, 'actions; last action', JSON.stringify(last));
    console.error('decision', JSON.stringify(E.decision(state)));
    console.error(err.stack);
    process.exit(1);
  }
  if (state.paired) pairedGames++;
  totalActions += n;
  turns += state.turn;
  sevens += state.rolls[7];
  robbed += state.log.filter((l) => l.kind === 'robber').length;
  trades += state.log.filter((l) => l.kind === 'trade' && l.accepted).length;
  awards.army += state.largestArmy != null ? 1 : 0;
  awards.road += state.longestRoute != null ? 1 : 0;
  const m = (byMode[mode] = byMode[mode] || { games: 0, finished: 0 });
  m.games++;
  if (state.phase === 'over') { finished++; m.finished++; }
}
console.log(`${games} games, ${totalActions} actions, ${finished} finished, avg ${(turns / games).toFixed(0)} turns, ${sevens} sevens, ${robbed} robber moves, ${trades} player trades (${tradeOffers} offers), ${probes} refused probes, ${pairedGames} paired games (${hugeGames} of seven or eight; ${p2Actions} player-2 actions, ${p2Probes} player-2 refusals), ${Date.now() - t0} ms`);
console.log('  ' + Object.keys(byMode).map((k) => k + ': ' + byMode[k].finished + '/' + byMode[k].games + ' finished').join(', ') + `; games ending with Largest Army ${awards.army}, Longest Route ${awards.road}`);
console.log(Object.entries(types).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ':' + v).join('  '));
if (finished < games) {
  console.error('FAILED: ' + (games - finished) + ' game(s) did not terminate within ' + maxActions + ' actions');
  process.exit(1);
}
