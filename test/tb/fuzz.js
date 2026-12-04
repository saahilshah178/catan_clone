// Traders & Barbarians random-play fuzz test: random legal actions over many seeds for the base game, each
// variant alone, all variants together, Catan for Two, every scenario with 5 and 6 players and with 7 and 8, and every scenario id (with whatever scenario modules
// are present in src/tb/core/sc_*.js; unregistered ids play base rules on their own island), checking the
// rules' invariants after every single action. Loads the engine and scenario modules, never the bots.
// Usage: node test/tb/fuzz.js [games] [maxActions] [filter] [only]
//   filter: a substring of the configuration name (e.g. "huge" for every 7-8 player configuration);
//   only: run just this game number (to replay a failure)
const TB = require('./load.js');
const BH = globalThis.BH;
const E = TB.E;
const { RES } = TB;

const games = parseInt(process.argv[2] || '60', 10);
const maxActions = parseInt(process.argv[3] || '30000', 10);
const filter = process.argv[4] || '';
const only = process.argv[5] != null ? parseInt(process.argv[5], 10) : -1;

const ALL = { friendlyRobber: true, ports: true, events: true };
const CONFIGS = [
  { name: 'base', scenario: 'base', variants: {} },
  { name: 'base+friendly', scenario: 'base', variants: { friendlyRobber: true } },
  { name: 'base+ports', scenario: 'base', variants: { ports: true } },
  { name: 'base+events', scenario: 'base', variants: { events: true } },
  { name: 'base+two', scenario: 'base', variants: { two: true } },
  { name: 'base+all', scenario: 'base', variants: ALL },
  { name: 'base+all+two', scenario: 'base', variants: Object.assign({ two: true }, ALL) },
];
for (const sc of TB.SCENARIOS.slice(1)) {
  CONFIGS.push({ name: sc, scenario: sc, variants: {} });
  CONFIGS.push({ name: sc + '+all', scenario: sc, variants: ALL });
  CONFIGS.push({ name: sc + '+two', scenario: sc, variants: { two: true, events: true } });
}
// five and six players (the paired turn, the 5-6 islands): every scenario plain and with every variant, plus
// each variant alone on the base island; a config cycles between 5 and 6 seats from one round to the next
for (const sc of TB.SCENARIOS) {
  CONFIGS.push({ name: sc + '@5', scenario: sc, variants: {}, seats: 5 });
  CONFIGS.push({ name: sc + '+all@6', scenario: sc, variants: ALL, seats: 6 });
}
CONFIGS.push({ name: 'base+friendly@6', scenario: 'base', variants: { friendlyRobber: true }, seats: 6 });
CONFIGS.push({ name: 'base+ports@5', scenario: 'base', variants: { ports: true }, seats: 5 });
CONFIGS.push({ name: 'base+events@6', scenario: 'base', variants: { events: true }, seats: 6 });
// seven and eight players (the paired turn with player 2 four seats on, the 7-8 islands): the same again, cycling
// between 7 and 8 seats; every name says "huge" so that `fuzz.js 30 30000 huge` plays them all with 7 and with 8
for (const sc of TB.SCENARIOS) {
  CONFIGS.push({ name: 'huge ' + sc + '@7', scenario: sc, variants: {}, seats: 7 });
  CONFIGS.push({ name: 'huge ' + sc + '+all@8', scenario: sc, variants: ALL, seats: 8 });
}
CONFIGS.push({ name: 'huge base+friendly@8', scenario: 'base', variants: { friendlyRobber: true }, seats: 8 });
CONFIGS.push({ name: 'huge base+ports@7', scenario: 'base', variants: { ports: true }, seats: 7 });
CONFIGS.push({ name: 'huge base+events@8', scenario: 'base', variants: { events: true }, seats: 8 });
const configs = CONFIGS.filter((c) => c.name.includes(filter));

// exhaustive longest-trail search from every vertex over the engine's road network (weights included)
function bruteRoad(state, p) {
  const topo = E.topo(state);
  const { own, weight } = E.roadNet(state, p);
  let best = 0;
  const used = new Set();
  const walk = (v, start) => {
    const b = state.buildings[v];
    if (!start && b && b.p !== p) return 0;
    let m = 0;
    for (const e of topo.verts[v].edges) {
      if (used.has(e) || !own[e]) continue;
      used.add(e);
      const ed = topo.edges[e];
      m = Math.max(m, weight[e] + walk(ed.a === v ? ed.b : ed.a, false));
      used.delete(e);
    }
    return m;
  };
  for (const v of topo.verts) best = Math.max(best, walk(v.id, true));
  return best;
}

function check(state, where, start) {
  const bad = (msg) => { throw new Error('invariant: ' + msg + ' @ ' + where); };
  const topo = E.topo(state);
  const n = state.players.length;
  const m = TB.SC[state.scenario] || {};
  const seats = E.seats(state);
  // resources: 19 of each (24 with 5-6 players, 30 with 7-8) in the supply and hands together
  const supplyStart = state.huge ? TB.HUGE.supply : state.paired ? TB.BIG.supply : TB.SUPPLY_START;
  for (const r of RES) {
    let total = state.supply[r];
    if (state.supply[r] < 0) bad('negative bank ' + r);
    for (const p of state.players) {
      if (!Number.isInteger(p.hand[r]) || p.hand[r] < 0) bad('bad hand ' + r);
      total += p.hand[r];
    }
    if (total !== supplyStart[r]) bad('card count drift for ' + r + ': ' + total);
  }
  for (const p of state.players) if (!Number.isInteger(p.gold) || p.gold < 0) bad('bad gold ' + p.gold);
  // development cards: nothing appears or vanishes
  let dev = state.devDeck.length + state.devDiscard.length + (state.devAside ? state.devAside.length : 0);
  for (const p of state.players) dev += p.dev.length + p.devNew.length + p.vpCards + p.played.length;
  if (dev !== start.devTotal) bad('development cards drifted: ' + dev + ' vs ' + start.devTotal);
  for (const p of state.players) {
    if (p.dev.concat(p.devNew, p.played).some((c) => { const d = E.devDef(state, c); return !d || d.kind === 'vp'; })) bad('victory point card in the wrong pile');
    const armyCards = p.played.filter((c) => E.devDef(state, c).army).length;
    if (p.knights !== armyCards && !m.knightsCount) bad('knight count ' + p.knights + ' vs ' + armyCards);
  }
  // Catan for Two trade tokens: 20 in all
  if (state.variants.two) {
    let tk = state.tokenSupply;
    for (const p of state.players) { if (!(p.tradeTokens >= 0)) bad('negative tokens'); tk += p.tradeTokens; }
    if (tk !== 20) bad('trade tokens drifted: ' + tk);
  }
  // pieces
  for (const p of seats) {
    const pc = E.pieces(state, p);
    for (const k of ['roads', 'settlements', 'cities']) if (pc[k] < 0 || pc[k] > TB.LIMITS[k]) bad('piece limit broken ' + p + ' ' + JSON.stringify(pc));
  }
  // board
  const neutralStart = new Set(state.variants.two ? state.layout.neutralSpots : []);
  const setupBusy = state.phase === 'setup' && state.setup.stage === 'road';
  for (const v of topo.verts) {
    const b = state.buildings[v.id];
    if (!b) continue;
    if (!E.vertexOk(state, v.id)) bad('building off the island');
    if (b.type !== 'settlement' && b.type !== 'city') bad('building type');
    if (!(b.p >= 0 && b.p < seats.length)) bad('building owner ' + b.p);
    if (E.isNeutral(state, b.p) && b.type !== 'settlement') bad('neutral city');
    for (const u of v.adj) if (state.buildings[u]) bad('distance rule broken at ' + v.id + '/' + u);
    if ((setupBusy && v.id === state.setup.v) || (neutralStart.has(v.id) && E.isNeutral(state, b.p))) continue;
    if (!v.edges.some((e) => E.roadOwner(state, e) === b.p)) bad('building with no road of its own at ' + v.id);
  }
  for (let e = 0; e < topo.edges.length; e++) {
    const p = state.roads[e];
    if (state.damaged[e] && p == null) bad('damage on an empty edge');
    if (p == null) continue;
    if (!E.roadEdgeOk(state, e)) bad('road on open sea');
    const ed = topo.edges[e];
    const joined = [ed.a, ed.b].some((v) => (state.buildings[v] && state.buildings[v].p === p) || topo.verts[v].edges.some((x) => x !== e && E.roadOwner(state, x) === p));
    if (!joined) bad('road ' + e + ' of ' + p + ' is connected to nothing');
  }
  if (state.robber !== -1 && (!state.hexes[state.robber] || state.hexes[state.robber].terrain === 'sea')) bad('robber at sea');
  // victory points
  for (const pl of state.players) {
    const b = E.vpBreakdown(state, pl.id);
    let sum = b.settlements + b.cities + b.vpCards + b.army + b.road + b.ports;
    for (const it of b.items) sum += it.vp;
    if (sum !== b.total || b.total !== E.vp(state, pl.id)) bad('vp breakdown does not add up');
    if (E.publicVp(state, pl.id) > b.total) bad('public vp above vp');
    if (!TB.SC[state.scenario]) {
      let vp = pl.vpCards;
      for (const x of state.buildings) if (x && x.p === pl.id) vp += x.type === 'city' ? 2 : 1;
      if (state.largestArmy === pl.id) vp += 2;
      if (state.longestRoute === pl.id) vp += 2;
      if (state.strongestPorts === pl.id) vp += 2;
      if (vp !== E.vp(state, pl.id)) bad('vp mismatch for ' + pl.id);
      if (E.publicVp(state, pl.id) !== vp - pl.vpCards) bad('public vp');
    }
  }
  // the paired turn: player 2 (three seats left of player 1, four with 7-8) acts only in their own part, after player 1
  if (state.paired !== (n >= 5)) bad('paired turn with ' + n + ' players');
  if (!!state.huge !== (n >= 7)) bad('huge box with ' + n + ' players');
  if (state.p2 != null) {
    if (!state.paired) bad('player 2 in an unpaired game');
    if (state.p2 !== E.second(state) || (state.p2 - state.cur + n) % n !== (state.huge ? 4 : 3)) bad('player 2 is not three (7-8: four) seats left of player 1');
    if (state.phase !== 'main' && state.phase !== 'endturn' && state.phase !== 'over') bad('player 2 in phase ' + state.phase);
  }
  const actor = E.actor(state);
  if (state.phase === 'over') {
    if (state.winner !== actor) bad('winner is not the player whose turn-part it is');
    if (E.vp(state, state.winner) < E.target(state, state.winner)) bad('winner below target');
    if (state.pending.length || state.steps.length) bad('pending decisions after the game ended');
  } else if (state.phase !== 'setup' && !(E.K.mod(state).holdWin && E.K.mod(state).holdWin(state)) && E.vp(state, actor) >= E.target(state, actor)) bad('acting player has ' + E.vp(state, actor) + ' points and the game has not ended');
  if (state.steps.length && !state.pending.length) bad('steps left over with nothing to decide: ' + JSON.stringify(state.steps));
  if (state.phase === 'endturn' && !state.pending.length) bad('end of turn with nothing to decide');
  // Largest Army
  if (m.largestArmy === false) { if (state.largestArmy != null) bad('army held although switched off'); } else {
    const ks = state.players.map((p) => p.knights);
    const mk = Math.max.apply(null, ks);
    if (state.largestArmy != null) {
      const k = ks[state.largestArmy];
      if (k < TB.ARMY_MIN) bad('army holder below 3');
      if (k !== mk) bad('army holder is not (tied for) the largest');
    } else if (mk >= TB.ARMY_MIN && ks.filter((k) => k === mk).length === 1) bad('nobody holds the army although a sole leader has ' + mk);
  }
  // Longest Route
  const sig = state.roads.join() + '|' + state.buildings.map((b) => (b ? b.p + b.type[0] : '')).join() + '|' + (m.roadSig ? m.roadSig(state) : '');
  if (sig !== state._sig) {
    for (const p of seats) {
      const brute = bruteRoad(state, p);
      if (E.roadLength(state, p) !== brute) bad('roadLength ' + E.roadLength(state, p) + ' != exhaustive ' + brute + ' for ' + p);
      if (state.roadLen[p] !== brute) bad('stale cached road length for ' + p + ': ' + state.roadLen[p] + ' vs ' + brute);
    }
    Object.defineProperty(state, '_sig', { value: sig, writable: true, enumerable: false, configurable: true });
  }
  const lens = state.roadLen;
  if (lens.length !== seats.length) bad('road lengths for every seat');
  const max = Math.max.apply(null, lens);
  if (m.longestRoute === false) { if (state.longestRoute != null) bad('road held although switched off'); } else if (state.longestRoute != null) {
    if (lens[state.longestRoute] < TB.ROAD_MIN) bad('road holder below 5');
    if (lens[state.longestRoute] !== max) bad('road holder is not (tied for) the longest');
  } else if (max >= TB.ROAD_MIN && lens.filter((l) => l === max).length === 1) bad('a sole longest route of ' + max + ' holds no card');
  // Strongest Ports
  if (state.variants.ports) {
    const pv = state.players.map((p) => E.portBuildings(state, p.id).vp);
    const mp = Math.max.apply(null, pv);
    if (state.strongestPorts != null) {
      if (pv[state.strongestPorts] < TB.PORTS_MIN || pv[state.strongestPorts] !== mp) bad('ports holder wrong');
    } else if (mp >= TB.PORTS_MIN && pv.filter((x) => x === mp).length === 1) bad('nobody holds the ports although a sole leader has ' + mp);
  } else if (state.strongestPorts != null) bad('ports award without the variant');
  // decisions
  const d = E.decision(state);
  if (state.phase !== 'over' && !(d.player >= 0 && d.player < n)) bad('decision has no player: ' + JSON.stringify(d));
  for (const q of state.pending) if (!(q.player >= 0 && q.player < n)) bad('pending decision without player: ' + JSON.stringify(q));
  if ((state.phase === 'main' || state.phase === 'preroll') && !state.pending.length && d.player !== actor) bad('main decision for a player who is not on turn');
  if (state.p2 != null && !state.pending.length && state.phase === 'main' && !(d.type === 'main' && d.paired === true)) bad('player 2\'s decision is not marked paired');
  if (state.variants.events && state.eventDeck.length > 37) bad('event deck grew');
}

function checkView(state, where) {
  const bad = (msg) => { throw new Error('view: ' + msg + ' @ ' + where); };
  for (let p = -1; p < state.players.length; p++) {
    const v = E.viewFor(state, p);
    if ('rng' in v || 'seed' in v || 'diceQueue' in v) bad('generator state leaks');
    if (v.devDeck.some((c) => c !== '?') || v.devDeck.length !== state.devDeck.length) bad('deck leaks');
    if (v.eventDeck.some((c) => c !== '?') || v.eventDeck.length !== state.eventDeck.length) bad('event deck leaks');
    v.players.forEach((pl, q) => {
      if (q === p) return;
      if (E.handSize(v, q) !== E.handSize(state, q)) bad('hand count changed');
      if (RES.some((r) => pl.hand[r])) bad('rival hand visible');
      if (state.phase !== 'over' && pl.dev.some((c) => c !== '?')) bad('rival dev cards visible');
      if (state.phase !== 'over' && pl.vpCards) bad('rival victory point cards visible');
      if (pl.devNew.some((c) => c !== '?')) bad('rival new cards visible');
      if (pl.gold !== state.players[q].gold) bad('gold is public');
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
    if (BH.rand(box) < 0.55) {
      for (const t of ['build_city', 'build_settlement', 'buy_dev', 'build_road', 'repair_road']) {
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
  { t: 'move_robber', hex: -2 }, { t: 'move_robber', hex: 1.5 }, { t: 'steal', target: 'a' }, { t: 'steal' },
  { t: 'discard' }, { t: 'discard', cards: null }, { t: 'discard', cards: { wood: -1 } }, { t: 'discard', cards: { gold: 1 } }, { t: 'discard', cards: { wood: 1.5 } },
  { t: 'supply_trade' }, { t: 'supply_trade', give: 'wood', get: 'wood' }, { t: 'supply_trade', give: {}, get: [] },
  { t: 'offer_trade' }, { t: 'offer_trade', to: 'everyone', give: { wood: 1 }, get: { ore: 1 } }, { t: 'offer_trade', to: 1, give: { gold: 999 }, get: { ore: 1 } },
  { t: 'offer_trade', to: 1, give: null, get: null }, { t: 'offer_trade', to: 1, give: { wood: 1 }, get: { wood: 1 } },
  { t: 'respond' }, { t: 'respond', accept: true, counter: 5 }, { t: 'respond', accept: false, counter: { give: null, get: null } },
  { t: 'choose_trade', pick: 99 }, { t: 'play' }, { t: 'play', card: 'victory_point' }, { t: 'play', card: '__proto__' }, { t: 'play', card: 'toString' },
  { t: 'play', card: 'invention', res: ['wood'] }, { t: 'skip' }, { t: 'roll', fixed: [9, 9] }, { t: 'roll', fixed: [[1, 2], [7, 1]] },
  { t: 'pick', res: 'gold' }, { t: 'give', res: 'nothing' }, { t: 'give', cards: { ore: 99 } }, { t: 'damage', e: -1 }, { t: 'repair_road', e: 0 },
  { t: 'place_road', n: 7, e: 0 }, { t: 'place_building', n: 2, v: -1 }, { t: 'spend_tokens', what: 'gold' }, { t: 'buy_gold', give: 'x' },
  { t: 'gold_for_resource', get: 'gold' }, { t: 'constructor' }, { t: '__proto__' }, { t: 'hasOwnProperty' },
];

let finished = 0, totalActions = 0, turns = 0, probes = 0;
const types = {}, byConf = {};
const t0 = Date.now();
let played = 0;
for (let g = 0; g < games; g++) {
  if (only >= 0 && g !== only) continue;
  played++;
  const conf = configs[g % configs.length];
  const k = Math.floor(g / configs.length);
  const mode = (g + k) % 2 ? 'random' : 'spiral';
  const shuffle = (g + k) % 3 !== 0;
  // 5 <-> 6 and 7 <-> 8 seats from one round to the next
  const nPlayers = conf.seats ? (k % 2 ? (conf.seats >= 7 ? 15 : 11) - conf.seats : conf.seats) : conf.variants.two ? 2 : (g % 5 === 4 ? 3 : 4);
  const defs = ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal'].slice(0, nPlayers).map((nm, i) => ({ name: nm, color: ['crimson', 'azure', 'ivory', 'violet', 'onyx', 'amber', 'teal', 'rose'][i] }));
  const state = E.newGame({
    seed: 9000 + g, players: defs, scenario: conf.scenario, variants: conf.variants, strictPhases: g % 7 === 5,
    // an unregistered scenario plays base rules, so it gets the base target (its own can be out of reach)
    // random play in two-player Traders & Barbarians rarely reaches 13 (no wagon planning, the board fills with
    // neutral roads), so that one configuration is played to 11
    target: TB.SC[conf.scenario] ? (conf.name === 'traders+two' ? 11 : undefined) : TB.TARGET + (conf.variants.ports ? 1 : 0),
    board: { shuffleTiles: shuffle, shuffleNumbers: shuffle, shufflePorts: shuffle, numberMode: mode, fair: g % 6 !== 5 },
  });
  let devTotal = state.devDeck.length;
  for (const p of state.players) devTotal += p.dev.length + p.devNew.length + p.vpCards + p.played.length;
  const start = { devTotal: devTotal + state.devDiscard.length };
  const box = { rng: 91 + g * 17 };
  let n = 0, last = null;
  try {
    check(state, 'start', start);
    for (; n < maxActions && state.phase !== 'over'; n++) {
      const d = E.decision(state);
      const a = choose(state, box);
      if (!a) throw new Error('no legal action for ' + JSON.stringify(d));
      if (BH.rand(box) < 0.03) {
        for (const x of E.actions(state)) {
          const r = E.tryApply(E.clone(state, false), x);
          if (!r.ok) throw new Error('E.actions listed ' + JSON.stringify(x) + ' but it was refused: ' + r.error);
        }
      }
      if (BH.rand(box) < 0.05) {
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
      // player 2 of a paired turn never rolls and never trades with the other players
      if (state.p2 != null && d.type === 'main' && BH.rand(box) < 0.2) {
        const q = (state.p2 + 1) % state.players.length;
        const has = RES.find((r) => state.players[state.p2].hand[r] > 0);
        const want = RES.find((r) => r !== has);
        for (const bad of [{ t: 'roll' }, has ? { t: 'offer_trade', to: q, give: { [has]: 1 }, get: { [want]: 1 } } : null, has ? { t: 'offer_trade', to: 'all', give: { [has]: 1 }, get: { [want]: 1 } } : null]) {
          if (!bad) continue;
          const before = JSON.stringify(E.clone(state, false));
          let refused = false;
          try { E.apply(state, bad); } catch (err) { if (!err.rule) throw err; refused = true; }
          if (!refused) throw new Error('player 2 was allowed ' + JSON.stringify(bad));
          if (JSON.stringify(E.clone(state, false)) !== before) throw new Error('a refused player-2 action changed the state');
          probes++;
        }
        if (E.actions(state).some((x) => x.t === 'offer_trade' || x.t === 'roll')) throw new Error('player 2 is offered a roll or a player trade');
      }
      last = a;
      types[a.t] = (types[a.t] || 0) + 1;
      E.apply(state, a);
      check(state, 'game ' + g + ' action ' + n + ' ' + JSON.stringify(a), start);
      if (n % 50 === 0) checkView(state, 'game ' + g + ' action ' + n);
    }
    checkView(state, 'game ' + g + ' end');
  } catch (err) {
    console.error('FAILED game', g, conf.name, 'mode', mode, 'players', nPlayers, 'seed', state.seed, 'after', n, 'actions; last action', JSON.stringify(last));
    console.error('decision', JSON.stringify(E.decision(state)));
    console.error(err.stack);
    process.exit(1);
  }
  totalActions += n;
  turns += state.turn;
  if (state.phase !== 'over') console.error('unfinished: game ' + g + ' ' + conf.name + ' turn ' + state.turn + ' vp ' + state.players.map((p) => E.vp(state, p.id)).join('/') + ' pieces ' + JSON.stringify(state.players.map((p) => E.pieces(state, p.id))) + ' bank ' + JSON.stringify(state.supply));
  const c = (byConf[conf.name] = byConf[conf.name] || { games: 0, finished: 0 });
  c.games++;
  if (state.phase === 'over') { finished++; c.finished++; }
}
const reg = TB.SCENARIOS.filter((s) => TB.SC[s]);
console.log(`${played} games, ${totalActions} actions, ${finished} finished, avg ${(turns / Math.max(1, played)).toFixed(0)} turns, ${probes} refused probes, ${Date.now() - t0} ms; scenario modules registered: ${reg.join(', ') || 'none'}`);
console.log('  ' + Object.keys(byConf).map((k) => k + ' ' + byConf[k].finished + '/' + byConf[k].games).join(', '));
console.log('  ' + Object.entries(types).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ':' + v).join('  '));
if (finished < played) {
  console.error('FAILED: ' + (played - finished) + ' game(s) did not terminate within ' + maxActions + ' actions');
  process.exit(1);
}
