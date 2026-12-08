// Traders & Barbarians: scenario tests for the core engine (TB.E) — constants, the six islands, base play
// identical to the classic engine, the four variants (friendly robber, ports, event cards, Catan for Two),
// coins, and the scenario hook API (proved with small test modules registered here).
// Loads only the core engine (never the scenario modules or bots).  Usage: node test/tb/rules.js
globalThis.TB_CORE_ONLY = true;
const TB = require('./load.js');
require('../../src/classic/core/engine.js'); // CL.E, for the lockstep comparison with the classic game
const CL = globalThis.CL;
const BH = globalThis.BH;
const E = TB.E;
const K = E.K;
const { RES } = TB;

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { failed++; console.log('FAIL  ' + name + '\n      ' + (err.stack || String(err)).split('\n').slice(0, 5).join('\n      ')); }
}
const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, key) => { o[key] = v[key]; return o; }, {}) : v));
const eq = (a, b, msg) => { if (canon(a) !== canon(b)) throw new Error((msg || 'expected') + ': ' + canon(b) + ', got ' + canon(a)); };
const ok = (c, msg) => { if (!c) throw new Error(msg || 'assertion failed'); };
const throws = (fn, msg) => { let t = false; try { fn(); } catch (e) { if (!e.rule) throw e; t = true; } if (!t) throw new Error('expected a rule error: ' + (msg || '')); };
const snap = (st) => JSON.stringify(E.clone(st, false));
function refuses(st, action, msg) {
  const before = snap(st);
  throws(() => E.apply(st, action), msg || JSON.stringify(action));
  if (snap(st) !== before) throw new Error('refused action changed the state: ' + JSON.stringify(action));
}
const count = (arr, x) => arr.filter((y) => y === x).length;
const sortN = (a) => a.slice().sort((x, y) => x - y);

// ------------------------------------------------------------------ position helpers
function blank(opts) {
  const st = E.newGame(Object.assign({ seed: 7, first: 0 }, opts || {}));
  st.phase = 'main'; st.turn = 10; st.cur = 0; st.dice = { a: 1, b: 2 };
  st.setup.i = st.setup.order.length; st.setup.stage = 'building';
  return st;
}
const preroll = (st) => { st.phase = 'preroll'; st.dice = null; return st; };
const T = (st) => E.topo(st);
const B = (st, v, p, type) => { st.buildings[v] = { p, type: type || 'settlement' }; };
const other = (st, e, v) => (T(st).edges[e].a === v ? T(st).edges[e].b : T(st).edges[e].a);
function setHand(st, p, cards) {
  for (const r of RES) { const n = cards[r] || 0; st.supply[r] += st.players[p].hand[r] - n; st.players[p].hand[r] = n; }
}
const hand = (st, p) => { const o = {}; for (const r of RES) if (st.players[p].hand[r]) o[r] = st.players[p].hand[r]; return o; };
const dice = (sum) => { const a = Math.min(6, sum - 1); return [a, sum - a]; };
const roll = (st, sum) => E.apply(st, { t: 'roll', fixed: dice(sum) });
const landVerts = (st) => T(st).verts.filter((v) => E.vertexOk(st, v.id)).map((v) => v.id);
const hexOf = (q, r) => T({ grid: TB.GRID, extras: null }).hexAt(q, r);
function chain(st, len, avoid, startAt) {
  const topo = T(st);
  const verts = [], edges = [];
  const walk = () => {
    if (edges.length === len) return true;
    const u = verts[verts.length - 1];
    for (const e of topo.verts[u].edges) {
      const w = other(st, e, u);
      if (verts.includes(w) || (avoid && avoid.has(w)) || st.buildings[w] || st.roads[e] != null || !E.roadEdgeOk(st, e) || topo.edges[e].path) continue;
      verts.push(w); edges.push(e);
      if (walk()) return true;
      verts.pop(); edges.pop();
    }
    return false;
  };
  const starts = startAt != null ? [startAt] : landVerts(st);
  for (const s of starts) {
    if ((avoid && avoid.has(s)) || st.buildings[s]) continue;
    verts.length = 0; edges.length = 0; verts.push(s);
    if (walk()) return { verts: verts.slice(), edges: edges.slice() };
  }
  throw new Error('no chain of ' + len);
}
function lay(st, p, len, avoid, startAt) {
  const c = chain(st, len, avoid, startAt);
  for (const e of c.edges) st.roads[e] = p;
  for (const v of c.verts) avoid.add(v);
  return c;
}
function spread(st, n, avoidV, filter) {
  const bad = new Set();
  for (const v of avoidV || []) { bad.add(v); for (const u of T(st).verts[v].adj) bad.add(u); }
  for (let v = 0; v < st.buildings.length; v++) if (st.buildings[v]) { bad.add(v); for (const u of T(st).verts[v].adj) bad.add(u); }
  const out = [];
  for (const v of landVerts(st)) {
    if (bad.has(v) || (filter && !filter(v))) continue;
    out.push(v);
    bad.add(v);
    for (const u of T(st).verts[v].adj) bad.add(u);
    if (out.length === n) return out;
  }
  throw new Error('no ' + n + ' spread vertices');
}
/* give player p `n` points of buildings, away from everything */
function makeVp(st, p, n, filter) {
  const need = n - E.vp(st, p);
  const cities = Math.floor(need / 2), setts = need % 2;
  const vs = spread(st, cities + setts, [], filter);
  vs.forEach((v, i) => B(st, v, p, i < cities ? 'city' : 'settlement'));
  return vs;
}
function settle(st) {
  for (let i = 0; i < 80; i++) {
    const d = E.decision(st);
    if (d.type === 'main' || d.type === 'preroll' || d.type === 'over') return;
    if (d.type === 'discard') E.apply(st, { t: 'discard', cards: E.sampleCards(st.players[d.player].hand, d.count, { rng: 5 }) });
    else if (d.type === 'forced_give') E.apply(st, { t: 'give', cards: E.sampleCards(st.players[d.player].hand, d.count, { rng: 5 }) });
    else if (d.type === 'move_robber') {
      const quiet = E.robberHexes(st).find((h) => h < 0 || T(st).hexes[h].v.every((v) => !st.buildings[v]));
      E.apply(st, { t: 'move_robber', hex: quiet != null ? quiet : E.robberHexes(st)[0] });
    } else if (d.type === 'free_road') E.apply(st, { t: 'skip' });
    else E.apply(st, E.actions(st)[0]);
  }
  throw new Error('settle did not finish');
}
function runSetup(st, pick) {
  const who = [];
  let guard = 0;
  while (st.phase === 'setup' && guard++ < 100) {
    const d = E.decision(st);
    who.push(d.type + ':' + d.player);
    if (d.type === 'setup_building') {
      const spots = E.setupSpots(st);
      E.apply(st, { t: 'place_building', v: spots[(pick ? pick(spots) : 0) % spots.length] });
    } else E.apply(st, { t: 'place_road', e: E.setupRoadSpots(st)[0] });
  }
  return who;
}
/* Direct edits to the board are noticed at the next action: this plays a harmless declined offer. */
function refresh(st) {
  const p = st.cur, n = st.players.length;
  st.players[p].hand.wood++; st.supply.wood--;
  E.apply(st, { t: 'offer_trade', to: (p + 1) % n, give: { wood: 1 }, get: { brick: 1 } });
  E.apply(st, { t: 'respond', accept: false });
  st.players[p].hand.wood--; st.supply.wood++;
  st.flags.offers = 0;
}
const hexesWith = (st, num) => st.hexes.map((h, i) => (E.hexNums(h).includes(num) ? i : -1)).filter((i) => i >= 0);
const land = (st) => st.hexes.map((h, i) => (h.terrain !== 'sea' ? i : -1)).filter((i) => i >= 0);
/* a vertex of hex h that is free, away from buildings, on land only (not coast) when possible */
function cornerOf(st, h, avoidCoast) {
  const topo = T(st);
  for (const v of topo.hexes[h].v) {
    if (st.buildings[v] || topo.verts[v].adj.some((u) => st.buildings[u])) continue;
    if (avoidCoast && topo.verts[v].hexes.some((x) => st.hexes[x].terrain === 'sea')) continue;
    return v;
  }
  return -1;
}

// ================================================================== components
console.log('components');
test('costs, limits, bank, targets and scenario names', () => {
  eq(TB.COST.road, { wood: 1, brick: 1 });
  eq(TB.COST.settlement, { wood: 1, brick: 1, wool: 1, wheat: 1 });
  eq(TB.COST.city, { wheat: 2, ore: 3 });
  eq(TB.COST.dev, { wool: 1, wheat: 1, ore: 1 });
  eq(TB.COST.bridge, { brick: 2, wood: 1 });
  eq(TB.COST.repair, { brick: 1, wood: 1 });
  eq(TB.LIMITS, { roads: 15, settlements: 5, cities: 4 });
  eq(TB.SC_LIMITS, { rivers: { bridges: 3 }, barbarians: { knights: 6 }, traders: { wagons: 1 } });
  eq(TB.SUPPLY_START, { wood: 19, brick: 19, wool: 19, wheat: 19, ore: 19 });
  eq(TB.TARGETS, { base: 10, fishing: 10, rivers: 10, caravans: 12, barbarians: 12, traders: 13 });
  eq(TB.SCENARIOS, ['base', 'fishing', 'rivers', 'caravans', 'barbarians', 'traders']);
  eq(TB.GOLD_SUPPLY, 100);
  eq([TB.CARAVAN_WAGONS, TB.BARBARIANS.barbarians, TB.BARBARIANS.traders], [22, 36, 3]);
  eq(TB.TWO.tokensEach * 2 + TB.TWO.tokenSupply, 20);
});
test('development decks: classic 25, barbarians 26, traders 25', () => {
  const base = TB.devDeckList('base');
  eq(base, CL.devDeckList(), 'base deck is the classic deck in the classic order');
  const b = TB.devDeckList('barbarians');
  eq([b.length, count(b, 'capture'), count(b, 'knighthood'), count(b, 'swift_knight'), count(b, 'treason')], [26, 4, 14, 4, 4]);
  const t = TB.devDeckList('traders');
  eq([t.length, count(t, 'knight'), count(t, 'road_building'), count(t, 'swift_journey'), count(t, 'victory_point')], [25, 16, 3, 3, 3]);
  ok(TB.devInfo('traders', 'knight').text !== TB.devInfo('base', 'knight').text, 'traders knight has its own text');
});
test('event deck: 36 number cards following the dice odds, exactly the listed events, plus New Year', () => {
  const cards = TB.EVENT_CARDS;
  eq(cards.length, 36);
  for (let n = 2; n <= 12; n++) eq(cards.filter((c) => c.num === n).length, 6 - Math.abs(7 - n), 'cards numbered ' + n);
  const evs = (n) => cards.filter((c) => c.num === n).map((c) => c.ev).sort();
  eq(evs(7), Array(6).fill('robber_attacks'));
  eq(cards.filter((c) => c.ev === 'beautiful_day').length, 16);
  eq(evs(2), ['plentiful_year']);
  eq(evs(3), ['beautiful_day', 'conflict']);
  eq(evs(4), ['beautiful_day', 'robber_flees', 'robber_flees']);
  eq(evs(5), ['beautiful_day', 'beautiful_day', 'tournament', 'trade_advantage']);
  eq(evs(6), ['beautiful_day', 'beautiful_day', 'earthquake', 'epidemic', 'good_neighbors']);
  eq(evs(8), ['beautiful_day', 'beautiful_day', 'beautiful_day', 'beautiful_day', 'epidemic']);
  eq(evs(9), ['beautiful_day', 'beautiful_day', 'beautiful_day', 'calm_seas']);
  eq(evs(10), ['beautiful_day', 'beautiful_day', 'helpful_neighbor']);
  eq(evs(11), ['beautiful_day', 'helpful_neighbor']);
  eq(evs(12), ['calm_seas']);
  for (const c of cards) ok(TB.EVENTS[c.ev], 'event ' + c.ev + ' described');
  eq(TB.NEW_YEAR.ev, 'new_year');
});
test('fish tokens, commodity tokens and the wagon board', () => {
  const f = TB.fishTokenList();
  eq([f.length, count(f, 1), count(f, 2), count(f, 3), count(f, 'boot')], [30, 11, 10, 8, 1]);
  for (const k of ['quarry', 'glassworks', 'ccastle']) eq(TB.stackList(k).length, 12);
  eq(TB.STACKS, { quarry: { sand: 6, marble: 6 }, glassworks: { glass: 6, tools: 6 }, ccastle: { tools: 6, sand: 6 } });
  eq(TB.WANTS, { quarry: ['tools'], glassworks: ['sand'], ccastle: ['marble', 'glass'] });
  eq(TB.WAGON.mp, [4, 5, 6, 7, 7]);
  eq(TB.WAGON.driveOff, [[], [6], [5, 6], [4, 5, 6], [3, 4, 5, 6]]);
  eq(TB.WAGON.value, [1, 2, 3, 4, 5]);
  eq(TB.WAGON.upgrade, [{ wood: 1, wool: 1, ore: 1 }, { wood: 1, wool: 1, ore: 1 }, { wood: 2, wool: 1, ore: 1 }, { wood: 2, wool: 1, ore: 1 }]);
  eq(TB.WAGON.topVp, 1);
});

// ================================================================== topology
console.log('topology');
test('TB.topo matches the classic topology id for id; plazas are appended after the ordinary pieces', () => {
  const a = TB.topo(TB.GRID), c = CL.topo(CL.GRID);
  eq(a.verts.length, c.verts.length);
  eq(a.edges.map((e) => [e.a, e.b]), c.edges.map((e) => [e.a, e.b]));
  const h = a.hexAt(2, -2);
  const t = TB.topo(TB.GRID, { plazas: [{ hex: h, corners: [1, 2, 3, 4] }] });
  eq(t.verts.length, a.verts.length + 1);
  eq(t.edges.length, a.edges.length + 4);
  for (let i = 0; i < a.edges.length; i++) eq([t.edges[i].a, t.edges[i].b], [a.edges[i].a, a.edges[i].b]);
  const pv = t.verts[t.hexes[h].plaza];
  eq(pv.plaza, h);
  ok(Math.abs(pv.x - t.hexes[h].x) < 1e-9 && Math.abs(pv.y - t.hexes[h].y) < 1e-9, 'plaza at the hex centre');
  eq(pv.adj.slice().sort(), [1, 2, 3, 4].map((k) => t.hexes[h].v[k]).sort());
  for (const e of t.hexes[h].paths) { ok(t.edges[e].path); eq(t.edges[e].hexes, [h]); }
  eq(t.hexes[h].e.length, 6, 'hex sides stay the six sides');
});
test('edge orientation classes: e0/e3 vertical, e1/e4 and e2/e5 parallel pairs, the same on both hexes of a side', () => {
  const t = TB.topo(TB.GRID);
  for (const hx of t.hexes) for (let k = 0; k < 6; k++) eq(t.edges[hx.e[k]].orient, k % 3);
  for (const e of t.edges) if (e.orient === 0) ok(Math.abs(t.verts[e.a].x - t.verts[e.b].x) < 1e-9, 'vertical');
});

// ================================================================== boards
console.log('boards');
const opts4 = [
  {}, { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true }, { shuffleTiles: true, shuffleNumbers: true, numberMode: 'random' },
  { shuffleTiles: true, shuffleNumbers: true, numberMode: 'random', fair: false },
];
test('base: exactly the classic island for every option set', () => {
  for (const seed of [1, 2, 3]) for (const o of opts4) {
    const a = TB.generateBoard({ rng: seed }, 'base', o), c = CL.generateBoard({ rng: seed }, o);
    eq(a.hexes, c.hexes); eq(a.ports, c.ports); eq(a.robber, c.robber);
  }
});
test('every scenario: 9 ports from the classic bag on the classic slots; unshuffled parts do not depend on the seed', () => {
  for (const sc of TB.SCENARIOS) {
    const a = E.newGame({ seed: 1, scenario: sc }), b = E.newGame({ seed: 2, scenario: sc });
    eq(a.ports.map((p) => p.type).sort(), TB.PORT_BAG.slice().sort());
    eq(a.ports.map((p) => p.edge), CL.boardInfo().portSlots);
    eq(a.hexes, b.hexes, sc + ' fixed island');
    eq(a.ports, b.ports);
    const s = E.newGame({ seed: 3, scenario: sc, board: opts4[1] }), s2 = E.newGame({ seed: 4, scenario: sc, board: opts4[1] });
    ok(canon(s.hexes) !== canon(s2.hexes) || canon(s.ports) !== canon(s2.ports), sc + ' shuffles');
  }
});
test('fishing: the lake replaces the desert in the inner seven with numbers 2, 3, 11, 12; 18 discs elsewhere; six grounds', () => {
  for (const o of opts4) for (const seed of [5, 6, 7]) {
    const st = E.newGame({ seed, scenario: 'fishing', board: o });
    const L = land(st);
    eq(L.filter((h) => st.hexes[h].terrain === 'lake').length, 1);
    ok(!L.some((h) => st.hexes[h].terrain === 'desert'));
    const lake = st.layout.lake;
    ok(TB.ringOf(lake) <= 1, 'lake in the inner area');
    eq(st.hexes[lake].nums, [2, 3, 11, 12]);
    eq(sortN(L.filter((h) => h !== lake).map((h) => st.hexes[h].num)), sortN(TB.NUMBER_BAG));
    eq(st.robber, -1);
    eq(sortN(st.layout.fishGrounds.map((g) => g.num)), [4, 5, 6, 8, 9, 10]);
    const topo = T(st);
    for (const g of st.layout.fishGrounds) {
      eq(g.verts.length, 3);
      eq(g.verts[1], g.notch);
      eq(topo.verts[g.notch].hexes.filter((h) => st.hexes[h].terrain !== 'sea').length, 2, 'notch between two land hexes');
      for (const v of g.verts) ok(topo.verts[v].hexes.includes(g.hex), 'ground vertex touches the ground sea hex');
      eq(st.hexes[g.hex].terrain, 'sea');
    }
  }
  const lakes = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => E.newGame({ seed: s, scenario: 'fishing', board: { shuffleTiles: true } }).layout.lake));
  ok(lakes.size > 1, 'shuffled lake moves');
});
test('rivers: fixed river tiles, swamps without numbers, the 2 joins the 12, seven bridge sites, robber on a swamp', () => {
  for (const o of opts4) for (const seed of [5, 6]) {
    const st = E.newGame({ seed, scenario: 'rivers', board: o });
    const at = (q, r) => st.hexes[hexOf(q, r)].terrain;
    eq([at(-1, -1), at(-1, 0), at(-1, 1), at(-1, 2), at(1, -1), at(1, 0), at(1, 1)], ['mountains', 'hills', 'pasture', 'swamp', 'mountains', 'hills', 'swamp']);
    const rest = land(st).filter((h) => !st.layout.riverHexes.includes(h)).map((h) => st.hexes[h].terrain);
    eq([count(rest, 'forest'), count(rest, 'pasture'), count(rest, 'fields'), count(rest, 'hills'), count(rest, 'mountains')], [4, 2, 4, 1, 1]);
    for (const h of st.layout.swamps) eq(st.hexes[h].num, 0);
    const nums = land(st).map((h) => st.hexes[h].num).filter((n) => n);
    eq(nums.length, 17);
    eq(sortN(nums), sortN(TB.NUMBER_BAG.filter((n, i) => i !== 0)));
    const tw = st.hexes[st.layout.twelve];
    eq([tw.num, tw.num2, tw.nums], [12, 2, [12, 2]]);
    eq(hexesWith(st, 2), [st.layout.twelve]);
    eq(new Set(st.layout.bridgeSites).size, 7);
    const topo = T(st);
    const mouths = st.layout.bridgeSites.filter((e) => topo.edges[e].hexes.some((h) => st.hexes[h].terrain === 'sea'));
    eq(mouths.length, 2);
    for (const e of mouths) ok(topo.edges[e].hexes.some((h) => st.hexes[h].terrain === 'swamp'));
    eq(st.robber, st.layout.swamps[0]);
    for (const h of st.layout.riverHexes) ok(st.layout.riverFlow[h] && st.layout.riverFlow[h].out === (h === hexOf(-1, 2) ? 2 : h === hexOf(1, 1) ? 0 : 1));
  }
});
test('caravans: the watering hole in the centre, 18 discs around it, three outward start edges, robber off the board', () => {
  for (const o of opts4) {
    const st = E.newGame({ seed: 9, scenario: 'caravans', board: o });
    const c = hexOf(0, 0);
    eq(st.hexes[c], { terrain: 'watering', num: 0 });
    eq(sortN(land(st).filter((h) => h !== c).map((h) => st.hexes[h].num)), sortN(TB.NUMBER_BAG));
    eq(st.robber, -1);
    const topo = T(st);
    eq(st.layout.trainStarts.length, 3);
    for (const s of st.layout.trainStarts) {
      ok(topo.hexes[c].v.includes(s.v));
      ok(!topo.hexes[c].e.includes(s.e) && topo.verts[s.v].edges.includes(s.e), 'outward edge');
    }
  }
});
test('barbarians: printed layout, coastal/inner terrain mixes, barbarians on 12 and 2, castle colours, expel order', () => {
  const st = E.newGame({ seed: 9, scenario: 'barbarians' });
  const num = (q, r) => st.hexes[hexOf(q, r)].num;
  eq([num(0, -2), num(1, -2), num(-1, -1), num(0, -1), num(1, -1), num(2, -1), num(-2, 0), num(-1, 0), num(0, 0), num(1, 0), num(2, 0), num(-2, 1), num(-1, 1), num(0, 1), num(1, 1), num(-1, 2), num(0, 2)],
    [3, 8, 9, 4, 5, 10, 12, 6, 10, 8, 11, 4, 9, 3, 5, 6, 2]);
  eq(st.hexes[hexOf(2, -2)].terrain, 'desert');
  eq(st.hexes[hexOf(-2, 2)].terrain, 'castle');
  for (const o of opts4) {
    const s = E.newGame({ seed: 4, scenario: 'barbarians', board: o });
    const c = s.layout.coastal.map((h) => s.hexes[h].terrain), i = s.layout.inner.map((h) => s.hexes[h].terrain);
    eq([count(c, 'hills'), count(c, 'forest'), count(c, 'pasture'), count(c, 'fields'), count(c, 'mountains')], [2, 2, 3, 2, 1]);
    eq([count(i, 'hills'), count(i, 'forest'), count(i, 'pasture'), count(i, 'fields'), count(i, 'mountains')], [1, 1, 1, 2, 2]);
    eq(sortN(s.layout.coastal.map((h) => s.hexes[h].num)), [2, 3, 4, 5, 6, 8, 9, 10, 11, 12]);
    eq(sortN(s.layout.inner.map((h) => s.hexes[h].num)), [3, 4, 5, 6, 8, 9, 10]);
    ok(CL.redsApart(TB.topo(TB.GRID), s.hexes.map((h) => h.num)));
    eq(s.layout.barbarianStart.map((h) => s.hexes[h].num), [12, 2]);
    for (const h of s.layout.barbarianStart) eq(s.hexes[h].barbarians, 1);
    eq(s.robber, -1);
  }
  eq(st.layout.coastOrder, [[-2, 1], [-2, 0], [-1, -1], [0, -2], [1, -2], [2, -1], [2, 0], [1, 1], [0, 2], [-1, 2]].map(([q, r]) => hexOf(q, r)));
  const topo = T(st);
  eq(st.layout.castleEdges.map((c) => [c.dice, c.colour]), [[[1, 6], 'purple'], [[2, 5], 'green'], [[3, 4], 'brown']]);
  for (const c of st.layout.castleEdges) for (const e of c.edges) { ok(topo.hexes[st.layout.castle].e.includes(e)); eq(topo.edges[e].orient, c.orient); }
});
test('traders: commodity hexes, 16 shuffled tiles, no 2 or 12, plazas with 4 paths, 9 X edges, 3 barbarian edges', () => {
  for (const o of opts4) {
    const st = E.newGame({ seed: 3, scenario: 'traders', board: o });
    eq([st.hexes[hexOf(2, -2)].terrain, st.hexes[hexOf(-2, 0)].terrain, st.hexes[hexOf(0, 2)].terrain], ['quarry', 'ccastle', 'glassworks']);
    const L = land(st).filter((h) => !TB.TERRAIN[st.hexes[h].terrain].commodity);
    const ts = L.map((h) => st.hexes[h].terrain);
    eq([count(ts, 'forest'), count(ts, 'pasture'), count(ts, 'fields'), count(ts, 'hills'), count(ts, 'mountains')], [4, 3, 3, 3, 3]);
    eq(sortN(L.map((h) => st.hexes[h].num)), sortN(TB.NUMBER_BAG.filter((n) => n !== 2 && n !== 12)));
    const topo = T(st);
    eq(st.layout.plazas.length, 3);
    for (const pz of st.layout.plazas) {
      eq(pz.corners.length, 4);
      eq(topo.verts[pz.v].plaza, pz.hex);
      for (const k of pz.corners) ok(topo.verts[topo.hexes[pz.hex].v[k]].hexes.filter((h) => st.hexes[h].terrain !== 'sea').length > 1, 'path corners touch other land');
      ok(!E.vertexOk(st, pz.v), 'no building on a plaza');
    }
    eq(st.layout.xEdges.length, 9);
    for (const e of st.layout.xEdges) ok(topo.edges[e].hexes.some((h) => st.hexes[h].terrain === 'sea'));
    eq(st.layout.barbarianStarts.map((e) => topo.edges[e].hexes.map((h) => TB.GRID[h].q + ',' + TB.GRID[h].r).sort().join(' ')),
      ['1,-1 1,-2', '-1,0 -2,1', '0,1 1,1']);
    eq(st.robber, -1);
  }
});
test('two-player neutral spots: bottom corner of (1,-2) and top corner of (-1,2)', () => {
  const st = E.newGame({ seed: 1 });
  const topo = T(st);
  eq(st.layout.neutralSpots, [topo.hexes[hexOf(1, -2)].v[2], topo.hexes[hexOf(-1, 2)].v[5]]);
});

// ================================================================== the base game is the classic game
console.log('base game = classic');
test('lockstep: random games on the base scenario reach exactly the same states as the classic engine (trading without counter-offers)', () => {
  const fields = ['buildings', 'roads', 'robber', 'devDeck', 'supply', 'phase', 'cur', 'turn', 'pending', 'rolls', 'largestArmy', 'longestRoute', 'winner', 'rng', 'dice', 'trade', 'setup', 'roadLen'];
  const pf = ['hand', 'dev', 'devNew', 'vpCards', 'knights', 'played'];
  // trade answers here carry `counter: false` (this game still has counter-offers); the classic engine's do not
  const plain = (f, v) => (f === 'pending' && Array.isArray(v) ? v.map((d) => (d.options ? Object.assign({}, d, { options: d.options.map((o) => { const x = Object.assign({}, o); if (x.counter === false) delete x.counter; return x; }) }) : d)) : v);
  const cmp = (a, b, where) => {
    for (const f of fields) if (canon(plain(f, a[f])) !== canon(plain(f, b[f]))) throw new Error('field ' + f + ' differs ' + where + ': ' + canon(a[f]).slice(0, 200) + ' vs ' + canon(b[f]).slice(0, 200));
    a.players.forEach((pl, i) => { for (const f of pf) if (canon(pl[f]) !== canon(b.players[i][f])) throw new Error('player ' + i + ' ' + f + ' differs ' + where); });
  };
  for (const g of [0, 1, 2, 3]) {
    // `first` is fixed: Oakhaven's roll-off sets the whole turn order, while this game rolls only for who
    // starts, so both start from the same player and go round by seat
    const o = { seed: 500 + g, board: opts4[g], strictPhases: g === 2, first: g % 3, players: g === 3 ? [{ name: 'A', color: 'a' }, { name: 'B', color: 'b' }, { name: 'C', color: 'c' }] : undefined };
    const c = CL.E.newGame(o), t = E.newGame(o);
    eq(t.game, 'traders');
    cmp(c, t, 'at start');
    const b1 = { rng: 77 + g };
    for (let n = 0; n < 4000 && c.phase !== 'over'; n++) {
      // the classic engine dropped counter-offers; this game keeps them, so both play the classic engine's
      // random move (never a counter) and must then agree on everything
      const a1 = CL.E.randomAction(c, b1), a2 = JSON.parse(JSON.stringify(a1));
      eq(canon(E.actions(t)), canon(CL.E.actions(c)), 'same action list at ' + n);
      CL.E.apply(c, a1); E.apply(t, a2);
      cmp(c, t, 'after action ' + n + ' ' + JSON.stringify(a1));
      if (n % 50 === 0) for (const pl of c.players) eq(E.vpBreakdown(t, pl.id).total, CL.E.vp(c, pl.id));
    }
    eq(t.phase, c.phase);
  }
});

// ================================================================== new game options
console.log('new game');
test('targets: scenario default, +1 with ports, explicit target wins', () => {
  for (const sc of TB.SCENARIOS) {
    eq(E.newGame({ seed: 1, scenario: sc }).target, TB.TARGETS[sc]);
    eq(E.newGame({ seed: 1, scenario: sc, variants: { ports: true } }).target, TB.TARGETS[sc] + 1);
  }
  eq(E.newGame({ seed: 1, scenario: 'traders', target: 8, variants: { ports: true } }).target, 8);
});
test('state basics: game traders, version 1, scenario and variants recorded, unknown scenario falls back to base', () => {
  const st = E.newGame({ seed: 1, scenario: 'rivers', variants: { events: 1 } });
  eq([st.game, st.version, st.scenario], ['traders', 1, 'rivers']);
  eq(st.variants, { friendlyRobber: false, ports: false, events: true, two: false });
  eq(E.newGame({ seed: 1, scenario: 'nowhere' }).scenario, 'base');
  eq(st.extras, { plazas: [] });
  eq(E.newGame({ seed: 1, scenario: 'traders' }).extras.plazas.length, 3);
});
test('Catan for Two needs exactly two players', () => {
  let t = false;
  try { E.newGame({ seed: 1, variants: { two: true }, players: [{ name: 'a' }, { name: 'b' }, { name: 'c' }] }); } catch (e) { t = true; }
  ok(t);
  eq(E.newGame({ seed: 1, variants: { two: true } }).players.length, 2);
});
test('unregistered scenarios set up and play on their own island with base rules', () => {
  for (const sc of TB.SCENARIOS) {
    const st = E.newGame({ seed: 12, scenario: sc });
    runSetup(st);
    eq(st.phase, 'preroll');
    roll(st, 8);
    eq(st.phase, 'main');
  }
});

// ================================================================== friendly robber
console.log('friendly robber');
test('the robber may not go next to a player with 2 points or fewer; above 2 it may', () => {
  const st = blank({ variants: { friendlyRobber: true } });
  const h = hexesWith(st, 6)[0];
  const v = cornerOf(st, h);
  B(st, v, 1);
  makeVp(st, 1, 2, (x) => !T(st).verts[x].hexes.includes(h));
  st.pending.push({ type: 'move_robber', player: 0, reason: 'seven' });
  ok(!E.robberHexes(st).includes(h), 'protected at 2 points');
  refuses(st, { t: 'move_robber', hex: h });
  makeVp(st, 1, 3, (x) => !T(st).verts[x].hexes.includes(h));
  ok(E.robberHexes(st).includes(h), 'allowed at 3 points');
});
test('friendly fallback: robber to the desert, steal only from a player above 2 points', () => {
  const st = blank({ variants: { friendlyRobber: true } });
  const desert = st.hexes.findIndex((x) => x.terrain === 'desert');
  const mod = { robberOk: (s, h) => h === desert || h === s.robber }; // every hex but the desert is ruled out ...
  TB.SC.fr_test = mod;
  st.scenario = 'fr_test';
  st.robber = hexesWith(st, 5)[0];
  // ... and the desert itself is next to a 2-point player, so nothing is valid
  const topo = T(st);
  const dv = topo.hexes[desert].v.filter((v) => !st.buildings[v]);
  B(st, dv[0], 1); // player 1: 1 point
  B(st, dv[3], 2); makeVp(st, 2, 4, (x) => !topo.verts[x].hexes.includes(desert)); // player 2: 4 points
  setHand(st, 1, { wood: 2 }); setHand(st, 2, { ore: 2 });
  eq(E.robberHexes(st), [desert]);
  st.pending.push({ type: 'move_robber', player: 0, reason: 'seven' });
  E.apply(st, { t: 'move_robber', hex: desert });
  eq(st.robber, desert);
  eq(hand(st, 1), { wood: 2 }, 'the 1-point player is left alone');
  eq(hand(st, 0), { ore: 1 }, 'the 4-point player is robbed');
  delete TB.SC.fr_test;
});
test('friendly fallback without a desert takes the robber off the board', () => {
  const st = blank({ scenario: 'caravans', variants: { friendlyRobber: true } });
  TB.SC.fr_test2 = { robberOk: () => false };
  st.scenario = 'fr_test2';
  st.robber = hexesWith(st, 5)[0];
  eq(E.robberHexes(st), [-1]);
  st.pending.push({ type: 'move_robber', player: 0, reason: 'seven' });
  E.apply(st, { t: 'move_robber', hex: -1 });
  eq(st.robber, -1);
  delete TB.SC.fr_test2;
});

// ================================================================== ports
console.log('ports of Catan');
function portCorners(st) {
  const topo = T(st);
  return st.ports.map((p) => [topo.edges[p.edge].a, topo.edges[p.edge].b]);
}
test('Strongest Ports: first to 3 points of buildings on ports (settlement 1, city 2), worth 2 points; 11 to win', () => {
  const st = blank({ variants: { ports: true } });
  eq(st.target, 11);
  const pc = portCorners(st);
  B(st, pc[0][0], 1, 'city');
  refresh(st);
  eq(st.strongestPorts, null, '2 points is not enough');
  eq(E.portBuildings(st, 1), { count: 1, vp: 2 });
  B(st, pc[1][0], 1);
  refresh(st);
  eq(st.strongestPorts, 1);
  eq(E.vpBreakdown(st, 1).ports, 2);
  eq(E.vp(st, 1), 3 + 2);
  B(st, pc[2][0], 2, 'city'); B(st, pc[3][0], 2);
  refresh(st);
  eq(st.strongestPorts, 1, 'a tie does not take it');
  B(st, pc[4][0], 2);
  refresh(st);
  eq(st.strongestPorts, 2, 'strictly more takes it');
  eq(E.vpBreakdown(st, 1).ports, 0);
});
test('Strongest Ports can win the game on your turn (11 points)', () => {
  const st = blank({ variants: { ports: true } });
  const pc = portCorners(st);
  B(st, pc[0][0], 0, 'city');
  makeVp(st, 0, 9, (v) => !pc.some((x) => x.includes(v)));
  setHand(st, 0, { wood: 1, brick: 1, wool: 1, wheat: 1 });
  // a settlement on another port: 10 points + Strongest Ports = 12
  const topo = T(st);
  const v = pc[1].find((x) => !st.buildings[x] && !topo.verts[x].adj.some((u) => st.buildings[u]));
  const e = topo.verts[v].edges[0];
  st.roads[e] = 0;
  E.apply(st, { t: 'build_settlement', v });
  eq(st.phase, 'over');
  eq(st.winner, 0);
});

// ================================================================== event cards
console.log('event cards');
const evBlank = (opts) => preroll(blank(Object.assign({ variants: { events: true } }, opts || {})));
const top = (st, ...cards) => { st.eventDeck = cards.map(([num, ev]) => ({ num, ev })).concat(st.eventDeck); };
test('the deck: 36 cards shuffled, 5 under the New Year card, the other 31 on top (New Year is the 32nd card)', () => {
  const st = E.newGame({ seed: 3, variants: { events: true } });
  eq(st.eventDeck.length, 37);
  eq(st.eventDeck[31].ev, 'new_year');
  eq(st.eventDeck.filter((c) => c.ev === 'new_year').length, 1);
  eq(canon(st.eventDeck.filter((c) => c.ev !== 'new_year').map((c) => c.num + c.ev).sort()), canon(TB.EVENT_CARDS.map((c) => c.num + c.ev).sort()));
  ok(canon(st.eventDeck) !== canon(E.newGame({ seed: 4, variants: { events: true } }).eventDeck), 'shuffled');
});
test('rolling reveals the top card instead of dice; its number produces and is tallied', () => {
  const st = evBlank();
  const h = hexesWith(st, 8)[0];
  B(st, cornerOf(st, h), 1);
  top(st, [8, 'beautiful_day']);
  const n = st.eventDeck.length;
  E.apply(st, { t: 'roll', fixed: [1, 1] }); // fixed dice are ignored with the event deck
  eq(st.event, { num: 8, ev: 'beautiful_day' });
  eq(st.eventDeck.length, n - 1);
  eq(st.rolls[8], 1);
  eq(st.rolls[2], 0);
  eq(st.dice, null);
  ok(hand(st, 1)[TB.TERRAIN[st.hexes[h].terrain].res] >= 1);
  eq(st.phase, 'main');
});
test('New Year: the deck is rebuilt and the next card revealed', () => {
  const st = evBlank();
  st.eventDeck = [{ num: 0, ev: 'new_year' }, { num: 5, ev: 'beautiful_day' }];
  E.apply(st, { t: 'roll' });
  ok(st.event.ev !== 'new_year');
  eq(st.eventDeck.length, 36);
  eq(st.eventDeck[30].ev, 'new_year');
});
test('an empty deck is rebuilt too', () => {
  const st = evBlank();
  st.eventDeck = [];
  E.apply(st, { t: 'roll' });
  ok(st.event && st.event.num >= 2);
});
test('Robber Attacks (7): big hands discard, then the robber moves', () => {
  const st = evBlank();
  setHand(st, 1, { wood: 8 });
  top(st, [7, 'robber_attacks']);
  E.apply(st, { t: 'roll' });
  eq(E.decision(st).type, 'discard');
  eq(st.rolls[7], 1);
  settle(st);
  ok(st.robber !== st.hexes.findIndex((x) => x.terrain === 'desert'));
});
test('Plentiful Year: every player in turn order picks a resource; then the 2 produces', () => {
  const st = evBlank();
  st.cur = 1;
  const h = hexesWith(st, 2)[0];
  const res = TB.TERRAIN[st.hexes[h].terrain].res;
  B(st, cornerOf(st, h), 3);
  top(st, [2, 'plentiful_year']);
  E.apply(st, { t: 'roll' });
  const order = [];
  for (const r of ['wood', 'brick', 'ore', 'wool']) {
    const d = E.decision(st);
    eq(d.type, 'event_pick');
    order.push(d.player);
    if (d.player === 3) eq(hand(st, 3), {}, 'production waits for the picks');
    refuses(st, { t: 'pick', res: 'gold' });
    E.apply(st, { t: 'pick', res: r });
  }
  eq(order, [1, 2, 3, 0]);
  eq(hand(st, 1), { wood: 1 });
  eq(hand(st, 0), { wool: 1 });
  eq(hand(st, 3)[res] >= 1 && hand(st, 3).ore >= 1, true);
});
test('Calm Seas: only the player(s) with the most buildings on ports pick; nobody with none', () => {
  const st = evBlank();
  const pc = portCorners(st);
  B(st, pc[0][0], 2); B(st, pc[1][0], 2); B(st, pc[2][0], 1);
  top(st, [9, 'calm_seas'], [12, 'calm_seas']);
  E.apply(st, { t: 'roll' });
  eq(E.decision(st), { type: 'event_pick', player: 2, ev: 'calm_seas' });
  E.apply(st, { t: 'pick', res: 'ore' });
  eq(E.decision(st).type, 'main');
  const s2 = evBlank();
  top(s2, [12, 'calm_seas']);
  E.apply(s2, { t: 'roll' });
  eq(E.decision(s2).type, 'main');
});
test('Tournament: the player(s) with the most knights face up pick', () => {
  const st = evBlank();
  st.players[1].knights = 2; st.players[3].knights = 2; st.players[0].knights = 1;
  top(st, [5, 'tournament']);
  E.apply(st, { t: 'roll' });
  eq([E.decision(st).player, st.pending.length], [1, 2]);
  E.apply(st, { t: 'pick', res: 'wood' });
  E.apply(st, { t: 'pick', res: 'wood' });
  eq([hand(st, 1), hand(st, 3)], [{ wood: 1 }, { wood: 1 }]);
});
test('Conflict: the Largest Army holder steals from a player of their choice; otherwise a sole knight leader; a tie does nothing', () => {
  const st = evBlank();
  st.largestArmy = 2; st.players[2].knights = 3; st.players[1].knights = 4;
  setHand(st, 0, { ore: 1 }); setHand(st, 3, { wool: 2 });
  top(st, [3, 'conflict']);
  E.apply(st, { t: 'roll' });
  const d = E.decision(st);
  eq([d.type, d.player, d.options], ['steal', 2, [3, 0]]);
  E.apply(st, { t: 'steal', target: 0 });
  eq(hand(st, 2), { ore: 1 });
  const s2 = evBlank();
  s2.players[3].knights = 2; s2.players[1].knights = 1;
  setHand(s2, 0, { ore: 1 });
  top(s2, [3, 'conflict']);
  E.apply(s2, { t: 'roll' });
  eq(E.decision(s2).player, 3);
  const s3 = evBlank();
  s3.players[3].knights = 2; s3.players[1].knights = 2;
  setHand(s3, 0, { ore: 1 });
  top(s3, [3, 'conflict']);
  E.apply(s3, { t: 'roll' });
  eq(E.decision(s3).type, 'main');
});
test('Trade Advantage: the Longest Route holder steals 1 random card from a player of their choice', () => {
  const st = evBlank();
  lay(st, 1, 5, new Set());
  setHand(st, 3, { brick: 1 });
  top(st, [5, 'trade_advantage']);
  E.apply(st, { t: 'roll' });
  eq(E.decision(st), { type: 'steal', player: 1, options: [3], reason: 'trade_advantage' });
  E.apply(st, { t: 'steal', target: 3 });
  eq(hand(st, 1), { brick: 1 });
  const s2 = evBlank();
  setHand(s2, 3, { brick: 1 });
  top(s2, [5, 'trade_advantage']);
  E.apply(s2, { t: 'roll' });
  eq(E.decision(s2).type, 'main', 'nobody holds the Longest Route: no effect');
});
test('Good Neighbors: everyone gives 1 card of their choice to the player on their left, all at once', () => {
  const st = evBlank();
  setHand(st, 0, { wood: 1 }); setHand(st, 1, { brick: 1 }); setHand(st, 2, {}); setHand(st, 3, { ore: 2 });
  top(st, [6, 'good_neighbors']);
  E.apply(st, { t: 'roll' });
  eq(E.decision(st), { type: 'event_give', player: 0, to: 1 });
  refuses(st, { t: 'give', res: 'ore' }, 'not held');
  E.apply(st, { t: 'give', res: 'wood' });
  eq(E.decision(st).player, 1);
  refuses(st, { t: 'give', res: 'wood' }, 'a card received in the same event cannot be passed on');
  E.apply(st, { t: 'give', res: 'brick' });
  eq(E.decision(st).player, 3, 'an empty hand gives nothing');
  const view = E.viewFor(st, 2);
  ok(view.gifts.every((g) => g.res === '?'), 'the chosen cards stay secret until handed over');
  E.apply(st, { t: 'give', res: 'ore' });
  eq([hand(st, 0), hand(st, 1), hand(st, 2), hand(st, 3)], [{ ore: 1 }, { wood: 1 }, { brick: 1 }, { ore: 1 }]);
  eq(st.gifts, undefined);
});
test('Helpful Neighbor: the leader(s) give 1 card of their choice to a player with fewer points', () => {
  const st = evBlank();
  makeVp(st, 2, 3); makeVp(st, 1, 3); makeVp(st, 0, 1);
  setHand(st, 1, { wool: 1 }); setHand(st, 2, {});
  top(st, [10, 'helpful_neighbor']);
  E.apply(st, { t: 'roll' });
  const d = E.decision(st);
  eq([d.type, d.player, d.options], ['helpful_give', 1, [0, 3]]);
  refuses(st, { t: 'give', res: 'wool', to: 2 }, 'not to an equal');
  E.apply(st, { t: 'give', res: 'wool', to: 3 });
  eq(hand(st, 3), { wool: 1 });
  eq(E.decision(st).type, 'main', 'the other leader has no cards');
});
test('Earthquake: each player damages one of their own roads; no new roads until repaired; no settling beside it; still counts', () => {
  const st = evBlank();
  const avoid = new Set();
  const c = lay(st, 0, 5, avoid);
  B(st, c.verts[0], 0);
  lay(st, 2, 1, avoid);
  top(st, [6, 'earthquake']);
  E.apply(st, { t: 'roll' });
  eq(E.decision(st), { type: 'damage_road', player: 0 });
  refuses(st, { t: 'damage', e: st.roads.findIndex((r) => r === 2) }, 'not a rival road');
  E.apply(st, { t: 'damage', e: c.edges[2] });
  eq(E.decision(st).player, 2, 'players without roads are skipped');
  E.apply(st, E.actions(st)[0]);
  eq(E.decision(st).type, 'main');
  ok(st.damaged[c.edges[2]]);
  eq(E.roadLength(st, 0), 5, 'damaged roads still count');
  setHand(st, 0, { wood: 3, brick: 3, wool: 1, wheat: 1 });
  eq(E.roadSpots(st, 0), []);
  refuses(st, { t: 'build_road', e: T(st).verts[c.verts[5]].edges.find((e) => st.roads[e] == null && E.roadEdgeOk(st, e)) });
  const mid = c.verts[3]; // a corner of the damaged road
  ok(!E.settlementSpots(st, 0).includes(mid));
  ok(!E.settlementSpots(st, 0).includes(c.verts[2]));
  ok(E.actions(st).some((a) => a.t === 'repair_road' && a.e === c.edges[2]));
  refuses(st, { t: 'repair_road', e: c.edges[1] }, 'not damaged');
  E.apply(st, { t: 'repair_road', e: c.edges[2] });
  eq(hand(st, 0), { wood: 2, brick: 2, wool: 1, wheat: 1 });
  ok(!st.damaged[c.edges[2]]);
  ok(E.roadSpots(st, 0).length > 0);
  ok(E.settlementSpots(st, 0).includes(mid) || T(st).verts[mid].adj.some((u) => st.buildings[u]));
});
test('Epidemic: cities produce only 1 this time', () => {
  const st = evBlank();
  const h = hexesWith(st, 8)[0];
  const res = TB.TERRAIN[st.hexes[h].terrain].res;
  B(st, cornerOf(st, h), 1, 'city');
  top(st, [8, 'epidemic'], [8, 'beautiful_day']);
  E.apply(st, { t: 'roll' });
  eq(hand(st, 1), { [res]: 1 });
  E.apply(st, { t: 'end_turn' });
  E.apply(st, { t: 'roll' });
  eq(hand(st, 1), { [res]: 3 });
});
test('Robber Flees: the robber goes to the desert without stealing; with no desert it leaves the board', () => {
  const st = evBlank();
  st.robber = hexesWith(st, 6)[0];
  setHand(st, 1, { wood: 3 });
  B(st, T(st).hexes[st.hexes.findIndex((x) => x.terrain === 'desert')].v[0], 1);
  top(st, [4, 'robber_flees']);
  E.apply(st, { t: 'roll' });
  eq(st.robber, st.hexes.findIndex((x) => x.terrain === 'desert'));
  eq(hand(st, 1), { wood: 3 });
  const s2 = evBlank({ scenario: 'rivers' });
  s2.robber = hexesWith(s2, 6)[0];
  top(s2, [4, 'robber_flees']);
  E.apply(s2, { t: 'roll' });
  eq(s2.robber, -1, 'rivers without a module: no desert, off the board');
});
test('a scenario module may take over an event (eventEffect hook)', () => {
  TB.SC.ev_test = { eventEffect(state, card) { if (card.ev !== 'robber_flees') return false; state.fled = true; return true; } };
  const st = evBlank({ scenario: 'ev_test' });
  const r = st.robber = hexesWith(st, 6)[0];
  top(st, [4, 'robber_flees']);
  E.apply(st, { t: 'roll' });
  eq([st.robber, st.fled], [r, true]);
  delete TB.SC.ev_test;
});

// ================================================================== Catan for Two
console.log('Catan for Two');
const twoGame = (o) => E.newGame(Object.assign({ seed: 31, first: 0, variants: { two: true } }, o || {}));
const twoBlank = (o) => { const st = twoGame(o); st.phase = 'main'; st.turn = 10; st.cur = 0; st.setup.i = st.setup.order.length; return st; };
test('two seats, two neutral players (ids 2 and 3) with settlements on their spots, 5 trade tokens each, 10 in the supply', () => {
  const st = twoGame();
  eq(st.players.length, 2);
  eq(st.neutrals.map((n) => n.id), [2, 3]);
  eq(st.layout.neutralSpots.map((v) => st.buildings[v]), [{ p: 2, type: 'settlement' }, { p: 3, type: 'settlement' }]);
  eq(st.players.map((p) => p.tradeTokens), [5, 5]);
  eq(st.tokenSupply, 10);
  eq(E.seats(st), [0, 1, 2, 3]);
  eq(E.pieces(st, 2), { roads: 15, settlements: 4, cities: 4 });
  eq(E.vp(st, 3), 1);
  eq(E.handSize(st, 2), 0);
  eq(st.roadLen.length, 4);
  const who = runSetup(st);
  eq(who.filter((w) => w.startsWith('setup_building')), ['setup_building:0', 'setup_building:1', 'setup_building:1', 'setup_building:0']);
  for (const v of st.layout.neutralSpots) for (const u of T(st).verts[v].adj) ok(!st.buildings[u], 'distance rule respects neutrals');
});
test('trade tokens for settlements: 2 beside the desert, 1 on the coast, in setup too', () => {
  const st = twoGame();
  const topo = T(st);
  const desert = st.hexes.findIndex((x) => x.terrain === 'desert');
  const coastal = (v) => topo.verts[v].hexes.some((h) => st.hexes[h].terrain === 'sea');
  const dv = E.setupSpots(st).find((v) => topo.verts[v].hexes.includes(desert) && !coastal(v));
  E.apply(st, { t: 'place_building', v: dv });
  eq([st.players[0].tradeTokens, st.tokenSupply], [7, 8]);
  E.apply(st, { t: 'place_road', e: E.setupRoadSpots(st)[0] });
  const cv = E.setupSpots(st).find((v) => coastal(v) && !topo.verts[v].hexes.includes(desert));
  E.apply(st, { t: 'place_building', v: cv });
  eq([st.players[1].tradeTokens, st.tokenSupply], [6, 7]);
  const inland = E.setupSpots(st).find((v) => !coastal(v) && !topo.verts[v].hexes.includes(desert));
  E.apply(st, { t: 'place_road', e: E.setupRoadSpots(st)[0] });
  E.apply(st, { t: 'place_building', v: inland });
  eq(st.players[1].tradeTokens, 6);
});
test('two production phases per turn with different totals (an equal second roll is rolled again)', () => {
  const st = twoBlank();
  preroll(st);
  const h6 = hexesWith(st, 6)[0], h8 = hexesWith(st, 8)[0];
  B(st, cornerOf(st, h6), 1); B(st, cornerOf(st, h8), 1);
  E.apply(st, { t: 'roll', fixed: [[3, 3], [2, 4], [4, 4]] });
  eq(st.diceTurn, [{ a: 3, b: 3 }, { a: 4, b: 4 }]);
  eq([st.rolls[6], st.rolls[8]], [1, 1]);
  eq(E.handSize(st, 1), 2);
  eq(st.dice, { a: 4, b: 4 });
});
test('the second roll waits for a 7 to be resolved; neutrals never produce', () => {
  const st = twoBlank();
  preroll(st);
  setHand(st, 1, { ore: 9 });
  const nv = st.layout.neutralSpots[0];
  const nh = T(st).verts[nv].hexes.find((h) => st.hexes[h].num && st.hexes[h].num !== 7);
  E.apply(st, { t: 'roll', fixed: [[3, 4], dice(st.hexes[nh].num)] });
  eq(E.decision(st).type, 'discard');
  eq(st.diceTurn.length, 1);
  settle(st);
  eq(st.diceTurn.length, 2);
  eq(st.rolls[st.hexes[nh].num], 1);
  ok(st.players.every((p) => p.hand), 'no crash from neutral buildings');
});
test('with event cards both productions draw a card, even with the same number', () => {
  const st = twoBlank({ variants: { two: true, events: true } });
  preroll(st);
  top(st, [8, 'beautiful_day'], [8, 'beautiful_day']);
  E.apply(st, { t: 'roll' });
  eq(st.diceTurn, [{ num: 8, ev: 'beautiful_day' }, { num: 8, ev: 'beautiful_day' }]);
  eq(st.rolls[8], 2);
});
test('every road you build makes you build a free road for a neutral, joined to that neutral\'s network', () => {
  const st = twoBlank();
  const c = chain(st, 1, new Set());
  B(st, c.verts[0], 0); st.roads[c.edges[0]] = 0;
  setHand(st, 0, { wood: 1, brick: 1 });
  const e = E.roadSpots(st, 0)[0];
  E.apply(st, { t: 'build_road', e });
  eq(E.decision(st), { type: 'neutral_road', player: 0 });
  const opts = E.actions(st);
  ok(opts.length > 0 && opts.every((a) => a.t === 'place_road' && (a.n === 2 || a.n === 3)));
  for (const a of opts) ok(E.roadConnected(st, a.n, a.e), 'joined to the neutral');
  refuses(st, { t: 'place_road', n: 2, e: E.roadSpots(st, 0)[0] }, 'not on the neutral network');
  refuses(st, { t: 'place_road', n: 0, e: opts[0].e }, 'not your own');
  E.apply(st, opts[0]);
  eq(st.roads[opts[0].e], opts[0].n);
  eq(E.decision(st).type, 'main');
  eq(E.pieces(st, opts[0].n).roads, 14);
});
test('every settlement you build makes you build a free neutral settlement, or a neutral road if none fits', () => {
  const st = twoBlank();
  const c = chain(st, 2, new Set(st.layout.neutralSpots.flatMap((v) => [v].concat(T(st).verts[v].adj))));
  B(st, c.verts[0], 0); st.roads[c.edges[0]] = 0; st.roads[c.edges[1]] = 0;
  setHand(st, 0, { wood: 2, brick: 2, wool: 2, wheat: 2 });
  E.apply(st, { t: 'build_settlement', v: c.verts[2] });
  // no neutral has a road yet: no settlement spot, so a neutral road instead
  eq(E.decision(st).type, 'neutral_road');
  E.apply(st, E.actions(st)[0]);
  // give neutral 2 a road towards an open corner, then a settlement is possible
  const n = 2, nv = st.layout.neutralSpots[0];
  const topo = T(st);
  for (const e1 of topo.verts[nv].edges) {
    if (st.roads[e1] != null || !E.roadEdgeOk(st, e1)) continue;
    const w = other(st, e1, nv);
    const e2 = topo.verts[w].edges.find((x) => x !== e1 && st.roads[x] == null && E.roadEdgeOk(st, x) && !st.buildings[other(st, x, w)] && !topo.verts[other(st, x, w)].adj.some((u) => st.buildings[u]));
    if (e2 == null) continue;
    st.roads[e1] = n; st.roads[e2] = n;
    break;
  }
  ok(E.settlementSpots(st, n, 'neutral').length > 0);
  const d2 = c.verts[0];
  // build a second settlement of our own somewhere legal
  const c2 = chain(st, 2, new Set(st.buildings.map((b, v) => (b ? v : -1)).filter((v) => v >= 0).flatMap((v) => [v].concat(T(st).verts[v].adj))));
  B(st, c2.verts[0], 0); st.roads[c2.edges[0]] = 0; st.roads[c2.edges[1]] = 0;
  ok(d2 >= 0);
  E.apply(st, { t: 'build_settlement', v: c2.verts[2] });
  eq(E.decision(st).type, 'neutral_settlement');
  const a = E.actions(st)[0];
  E.apply(st, a);
  eq(st.buildings[a.v], { p: a.n, type: 'settlement' });
  eq(E.vp(st, a.n), 2);
});
test('a neutral can hold the Longest Route', () => {
  const st = twoBlank();
  const c = lay(st, 3, 5, new Set());
  B(st, c.verts[0], 3);
  refresh(st);
  eq(st.longestRoute, 3);
  eq(st.roadLen[3], 5);
  eq(E.vpBreakdown(st, 3).road, 2);
});
test('trade tokens: once per turn, 1 token if your points are not above the rival\'s, else 2', () => {
  const st = twoBlank();
  setHand(st, 1, { ore: 3 }); setHand(st, 0, { wood: 2 });
  eq(E.tokenCost(st, 0), 1);
  makeVp(st, 0, 2);
  eq(E.tokenCost(st, 0), 2);
  ok(E.actions(st).some((a) => a.t === 'spend_tokens' && a.what === 'forced_trade'));
  E.apply(st, { t: 'spend_tokens', what: 'forced_trade' });
  eq([st.players[0].tradeTokens, st.tokenSupply], [3, 12]);
  eq(hand(st, 0), { wood: 2, ore: 2 });
  eq(E.decision(st), { type: 'forced_give', player: 0, to: 1, count: 2 });
  refuses(st, { t: 'give', cards: { wood: 1 } });
  E.apply(st, { t: 'give', cards: { wood: 2 } });
  eq([hand(st, 0), hand(st, 1)], [{ ore: 2 }, { ore: 1, wood: 2 }]);
  refuses(st, { t: 'spend_tokens', what: 'move_robber' }, 'once per turn');
  ok(!E.actions(st).some((a) => a.t === 'spend_tokens'));
});
test('Forced Trade against a single card: take it and still give 2 back', () => {
  const st = twoBlank();
  setHand(st, 1, { ore: 1 }); setHand(st, 0, { wood: 3 });
  E.apply(st, { t: 'spend_tokens', what: 'forced_trade' });
  eq(E.decision(st).count, 2);
  E.apply(st, { t: 'give', cards: { wood: 2 } });
  eq([hand(st, 0), hand(st, 1)], [{ wood: 1, ore: 1 }, { wood: 2 }]);
});
test('Move Robber with tokens: to the desert, no steal; allowed before rolling', () => {
  const st = preroll(twoBlank());
  const desert = st.hexes.findIndex((x) => x.terrain === 'desert');
  st.robber = hexesWith(st, 6)[0];
  const h = desert;
  B(st, cornerOf(st, h), 1);
  setHand(st, 1, { ore: 2 });
  E.apply(st, { t: 'spend_tokens', what: 'move_robber' });
  eq(st.robber, desert);
  eq(hand(st, 1), { ore: 2 });
  eq(st.players[0].tradeTokens, 4);
  eq(E.decision(st).type, 'preroll');
  const s2 = twoBlank();
  ok(!E.actions(s2).some((a) => a.t === 'spend_tokens' && a.what === 'move_robber'), 'already on the desert');
  refuses(s2, { t: 'spend_tokens', what: 'move_robber' });
});
test('trading a face-up knight for 2 tokens, once per turn, can cost the Largest Army', () => {
  const st = twoBlank();
  st.players[0].knights = 3; st.players[0].played = ['knight', 'knight', 'knight'];
  st.players[1].knights = 3; st.players[1].played = ['knight', 'knight', 'knight'];
  st.largestArmy = 0;
  E.apply(st, { t: 'knight_tokens' });
  eq([st.players[0].knights, st.players[0].tradeTokens, st.tokenSupply, st.devDiscard], [2, 7, 8, ['knight']]);
  eq(st.largestArmy, 1, 'the rival now has more');
  refuses(st, { t: 'knight_tokens' });
});
test('views and queries handle the neutrals', () => {
  const st = twoBlank();
  const v = E.viewFor(st, 0);
  eq(v.neutrals.length, 2);
  eq(E.decision(v).type, 'main');
  eq(E.publicVp(st, 2), 1);
  eq(E.robberVictims(st, 0, T(st).verts[st.layout.neutralSpots[0]].hexes[0]), []);
});

// ================================================================== coins
console.log('coins');
TB.SC.coin_test = { gold: true, startGold: 3 };
test('gold: start gold, resources to 1 gold at your bank rate, 2 gold for a resource at most twice a turn', () => {
  const st = blank({ scenario: 'coin_test' });
  eq(st.players.map((p) => p.gold), [3, 3, 3, 3]);
  setHand(st, 0, { wood: 5 });
  ok(E.actions(st).some((a) => a.t === 'buy_gold' && a.give === 'wood'));
  E.apply(st, { t: 'buy_gold', give: 'wood' });
  eq([hand(st, 0), st.players[0].gold], [{ wood: 1 }, 4]);
  refuses(st, { t: 'buy_gold', give: 'wood' });
  E.apply(st, { t: 'gold_for_resource', get: 'ore' });
  E.apply(st, { t: 'gold_for_resource', get: 'ore' });
  eq([hand(st, 0), st.players[0].gold], [{ wood: 1, ore: 2 }, 0]);
  st.players[0].gold = 5;
  refuses(st, { t: 'gold_for_resource', get: 'ore' }, 'twice per turn');
  ok(!E.actions(st).some((a) => a.t === 'gold_for_resource'));
  E.apply(st, { t: 'end_turn' });
  eq(st.flags.goldBuys, 0);
  const s2 = blank();
  refuses(s2, { t: 'gold_for_resource', get: 'ore' }, 'no coins in the base game');
});
test('gold in player trades, offers and counters; never in the hand size, never stolen, discarded or monopolised', () => {
  const st = blank({ scenario: 'coin_test' });
  setHand(st, 0, { wood: 1 }); setHand(st, 1, { ore: 9 });
  E.apply(st, { t: 'offer_trade', to: 1, give: { gold: 2 }, get: { ore: 1 } });
  E.apply(st, { t: 'respond', accept: true });
  eq([st.players[0].gold, st.players[1].gold, hand(st, 0)], [1, 5, { wood: 1, ore: 1 }]);
  E.apply(st, { t: 'offer_trade', to: 1, give: { wood: 1 }, get: { ore: 1 } });
  E.apply(st, { t: 'respond', accept: false, counter: { give: { wood: 1 }, get: { gold: 2 } } });
  E.apply(st, { t: 'choose_trade', pick: 0 });
  eq([st.players[0].gold, st.players[1].gold], [3, 3]);
  refuses(st, { t: 'offer_trade', to: 1, give: { gold: 9 }, get: { ore: 1 } }, 'more gold than held');
  eq(E.handSize(st, 1), 9);
  st.players[1].gold = 40;
  eq(E.discardCount(st, 1), 4);
  const s3 = preroll(blank({ scenario: 'coin_test' }));
  setHand(s3, 1, { ore: 9 });
  s3.players[1].gold = 10;
  roll(s3, 7);
  refuses(s3, { t: 'discard', cards: { gold: 4 } });
  E.apply(s3, { t: 'discard', cards: { ore: 4 } });
  const h = E.robberHexes(s3).find((x) => T(s3).hexes[x].v.every((v) => !s3.buildings[v]));
  B(s3, cornerOf(s3, h), 1);
  E.apply(s3, { t: 'move_robber', hex: h });
  eq([s3.players[1].gold, hand(s3, 0)], [10, { ore: 1 }]);
  s3.players[0].dev = ['monopoly'];
  E.apply(s3, { t: 'play', card: 'monopoly', res: 'ore' });
  eq(s3.players[1].gold, 10);
  const plain = blank();
  refuses(plain, { t: 'offer_trade', to: 1, give: { gold: 1 }, get: { ore: 1 } }, 'no gold without coins');
});

// ================================================================== scenario hooks
console.log('scenario hooks (test modules)');
const D = {
  target: 9,
  gold: true,
  init(state) { Object.assign(state, { builds: [], blockedHex: -1, noSettle: -1, noRoad: -1, noRobber: -1, bridges: {}, wagon: -1, bootHolder: -1, secret: 'shh' }); },
  setupKind: (state, p, round) => (round === 2 ? 'city' : 'settlement'),
  onBuild(state, p, piece, where, how, info) {
    state.builds.push([p, piece, where, how]);
    if (how === 'setup' && info.round === 2 && piece === 'city') K.gainGold(state, p, 2);
  },
  hexBlocked: (state, h) => h === state.blockedHex,
  production(state, sum, gains) { if (state.bonusOre) gains[0].ore += 1; },
  afterProduce(state, sum) { state.produced = (state.produced || []).concat([sum]); },
  seven(state, p) {
    if (!state.sevenMode) return false;
    state.pending.push({ type: 'dummy_choice', player: p, options: [1, 2] });
    return true;
  },
  robberOk: (state, h) => h !== state.noRobber,
  reroll: (state, sum) => !!state.no12 && sum === 12,
  canSettle: (state, v) => v !== state.noSettle,
  canRoad: (state, e) => e !== state.noRoad,
  edgePiece: (state, e) => (state.bridges[e] != null ? state.bridges[e] : null),
  roadWeight: (state, e) => (e === state.wagon ? 1 : 0),
  roadSig: (state) => JSON.stringify(state.bridges) + state.wagon,
  cost: (state, p, kind, c) => (kind === 'road' && state.cheapRoads ? { wood: 1 } : c),
  vp(state, p, out) {
    if (p === 0 && state.secretPoint) out.items.push({ id: 'secret', label: 'Secret', vp: 1, hidden: true });
    if (p === 1 && state.openPoint) out.items.push({ id: 'open', label: 'Open', vp: 2 });
  },
  targetFor: (state, p) => (p === state.bootHolder ? 1 : 0),
  pieces(state, p, out) { out.bridges = 3 - Object.values(state.bridges).filter((x) => x === p).length; },
  viewFor(state, view) { view.secret = '?'; },
  endTurn(state, p) { if (state.endVote) { state.pending.push({ type: 'dummy_choice', player: (p + 1) % state.players.length, options: [7, 8] }); K.step(state, { k: 'dummy_tally' }); } },
  turnStart(state, p) { state.started = (state.started || []).concat([p]); },
  actions: {
    dummy_dance: {
      phases: ['preroll', 'main'],
      apply(state, d, a) { K.need(!state.flags.sc.danced, 'Once per turn.'); state.flags.sc.danced = true; state.dances = (state.dances || 0) + 1; },
      list: (state) => (state.flags.sc.danced ? [] : [{ t: 'dummy_dance' }]),
      random: (state) => (state.flags.sc.danced ? null : { t: 'dummy_dance' }),
    },
  },
  decisions: {
    dummy_choice: {
      apply(state, d, a) { K.need(a.t === 'choose' && d.options.includes(a.x), 'Pick one of the options.'); state.pending.shift(); state.chosen = (state.chosen || []).concat([a.x]); },
      list: (state, d) => d.options.map((x) => ({ t: 'choose', x })),
      auto(state, d) { if (d.options.length === 0) { state.pending.shift(); return true; } return false; },
    },
  },
  steps: { dummy_tally(state) { state.tallied = (state.tallied || 0) + 1; } },
};
TB.SC.dummy = D;
const dBlank = () => blank({ scenario: 'dummy' });
test('init, target and coins come from the module; the base island is used for an unknown layout', () => {
  const st = E.newGame({ seed: 4, scenario: 'dummy' });
  eq([st.scenario, st.target, st.coins, st.secret], ['dummy', 9, true, 'shh']);
  eq(st.hexes, E.newGame({ seed: 4 }).hexes);
});
test('setup: the second placement is a city (1 card per hex), onBuild sees every setup piece and adds gold', () => {
  const st = E.newGame({ seed: 4, scenario: 'dummy', first: 0 });
  runSetup(st);
  const cities = st.buildings.filter((b) => b && b.type === 'city');
  eq(cities.length, 4);
  for (const pl of st.players) {
    eq(pl.gold, 2);
    ok(E.handSize(st, pl.id) <= 3);
  }
  eq(st.builds.filter((b) => b[3] === 'setup').length, 16);
  eq(st.started, [0]);
});
test('hexBlocked, production and afterProduce shape the yield', () => {
  const st = preroll(dBlank());
  const h = hexesWith(st, 8)[0];
  const v = cornerOf(st, h);
  B(st, v, 1);
  st.blockedHex = h;
  st.bonusOre = true;
  roll(st, 8);
  eq(hand(st, 1), {});
  eq(hand(st, 0), { ore: 1 });
  eq(st.produced, [8]);
});
test('seven hook replaces the robber with a custom decision; custom decisions list, refuse and resolve', () => {
  const st = preroll(dBlank());
  st.sevenMode = true;
  setHand(st, 2, { wood: 8 });
  roll(st, 7);
  eq(E.decision(st).type, 'discard');
  E.apply(st, { t: 'discard', cards: { wood: 4 } });
  eq(E.decision(st), { type: 'dummy_choice', player: 0, options: [1, 2] });
  eq(E.actions(st), [{ t: 'choose', x: 1 }, { t: 'choose', x: 2 }]);
  refuses(st, { t: 'choose', x: 3 });
  E.apply(st, { t: 'choose', x: 2 });
  eq([st.chosen, E.decision(st).type], [[2], 'main']);
});
test('robberOk and reroll', () => {
  const st = preroll(dBlank());
  st.noRobber = hexesWith(st, 6)[0];
  ok(!E.robberHexes(st).includes(st.noRobber));
  st.no12 = true;
  E.apply(st, { t: 'roll', fixed: [[6, 6], [6, 6], [2, 3]] });
  eq([st.rolls[12], st.rolls[5], st.diceTurn], [0, 1, [{ a: 2, b: 3 }]]);
});
test('canSettle / canRoad / cost / onBuild for building in the action phase', () => {
  const st = dBlank();
  const c = chain(st, 2, new Set());
  B(st, c.verts[0], 0); st.roads[c.edges[0]] = 0; st.roads[c.edges[1]] = 0;
  setHand(st, 0, { wood: 2, brick: 1, wool: 1, wheat: 1 });
  st.noSettle = c.verts[2];
  ok(!E.settlementSpots(st, 0).includes(c.verts[2]));
  st.noSettle = -1;
  const spots = E.roadSpots(st, 0);
  st.noRoad = spots[0];
  ok(!E.roadSpots(st, 0).includes(spots[0]));
  st.cheapRoads = true;
  ok(E.actions(st).some((a) => a.t === 'build_road'));
  E.apply(st, { t: 'build_road', e: spots[1] });
  eq(hand(st, 0), { wood: 1, brick: 1, wool: 1, wheat: 1 }, 'cost hook: a road for 1 wood');
  eq(st.builds[st.builds.length - 1], [0, 'road', spots[1], 'build']);
});
test('edgePiece (bridges) blocks roads, connects networks and counts for Longest Route; roadWeight adds wagon length', () => {
  const st = dBlank();
  const c = chain(st, 5, new Set());
  B(st, c.verts[0], 0);
  st.roads[c.edges[0]] = 0; st.bridges[c.edges[1]] = 0; st.roads[c.edges[2]] = 0;
  eq(E.roadOwner(st, c.edges[1]), 0);
  eq(E.roadLength(st, 0), 3);
  ok(!E.roadSpots(st, 0).includes(c.edges[1]), 'the bridge edge is taken');
  ok(E.roadSpots(st, 0).includes(c.edges[3]), 'the bridge connects the road beyond it');
  eq(E.pieces(st, 0).bridges, 2);
  st.roads[c.edges[3]] = 0; st.roads[c.edges[4]] = 0;
  refresh(st);
  eq(st.longestRoute, 0);
  st.wagon = c.edges[0];
  refresh(st);
  eq(st.roadLen[0], 6);
});
test('extra actions on your turn (listed, refused when used up, random generation) and per-turn flags', () => {
  const st = preroll(dBlank());
  ok(E.actions(st).some((a) => a.t === 'dummy_dance'));
  E.apply(st, { t: 'dummy_dance' });
  refuses(st, { t: 'dummy_dance' });
  roll(st, 8);
  ok(!E.actions(st).some((a) => a.t === 'dummy_dance'));
  E.apply(st, { t: 'end_turn' });
  ok(E.actions(st).some((a) => a.t === 'dummy_dance'), 'reset next turn');
  const box = { rng: 1 };
  let seen = false;
  for (let i = 0; i < 200 && !seen; i++) seen = E.randomAction(st, box).t === 'dummy_dance';
  ok(seen, 'randomAction uses the generator');
});
test('end of turn: module decisions and steps run before the turn passes', () => {
  const st = dBlank();
  st.endVote = true;
  E.apply(st, { t: 'end_turn' });
  eq(st.phase, 'endturn');
  eq(st.cur, 0);
  eq(E.decision(st), { type: 'dummy_choice', player: 1, options: [7, 8] });
  E.apply(st, { t: 'choose', x: 8 });
  eq([st.phase, st.cur, st.tallied, st.started], ['preroll', 1, 1, [1]]);
});
test('victory point items (hidden and open), win target modifier and win during the end of the turn', () => {
  const st = dBlank();
  st.secretPoint = true; st.openPoint = true;
  makeVp(st, 0, 7);
  eq([E.vp(st, 0), E.publicVp(st, 0)], [7, 6], 'the hidden item counts in vp but not in publicVp');
  eq(E.vpBreakdown(st, 1).items, [{ id: 'open', label: 'Open', vp: 2 }]);
  eq(E.publicVp(st, 1), 2);
  st.bootHolder = 0;
  eq(E.target(st, 0), 10);
  makeVp(st, 0, 9);
  refresh(st);
  eq(st.phase, 'main', '9 points do not win when the boot raises the target to 10');
  st.bootHolder = -1;
  E.apply(st, { t: 'end_turn' });
  eq([st.phase, st.winner, st.cur], ['over', 0, 0], 'the win counts during the end of the turn');
});
test('viewFor hook hides module secrets', () => {
  const st = dBlank();
  eq(E.viewFor(st, 1).secret, '?');
  eq(st.secret, 'shh');
});
TB.SC.dummy2 = {
  devDeck: () => ['swift', 'swift', 'swift', 'vpc', 'army'],
  dev: {
    swift: { play(state, p) { state.swifts = (state.swifts || 0) + 1; } },
    vpc: { kind: 'vp' },
    army: { army: true, play() {} },
  },
  devImmediate: true, devReshuffle: true, longestRoute: false, largestArmy: true, robber: false,
};
test('a module deck played the moment it is bought, any number per turn, reshuffled when empty', () => {
  const st = blank({ scenario: 'dummy2' });
  eq(st.devDeck.length, 5);
  st.devDeck = ['swift', 'swift', 'vpc', 'army', 'swift'];
  setHand(st, 0, { wool: 9, wheat: 9, ore: 9 });
  E.apply(st, { t: 'buy_dev' });
  E.apply(st, { t: 'buy_dev' });
  eq([st.swifts, st.devDiscard, st.players[0].dev, st.players[0].devNew], [2, ['swift', 'swift'], [], []]);
  E.apply(st, { t: 'buy_dev' });
  eq(st.players[0].vpCards, 1);
  E.apply(st, { t: 'buy_dev' });
  eq([st.players[0].knights, st.players[0].played], [1, ['army']]);
  E.apply(st, { t: 'buy_dev' });
  eq(st.devDeck.length, 0);
  ok(E.actions(st).some((a) => a.t === 'buy_dev'), 'the discards can be reshuffled');
  E.apply(st, { t: 'buy_dev' });
  eq([st.devDeck.length, st.devDiscard.length, st.swifts], [2, 1, 4]);
  eq(E.playableCards(st, 0), []);
});
test('awards and robber switched off by the module', () => {
  const st = preroll(blank({ scenario: 'dummy2' }));
  lay(st, 1, 6, new Set());
  setHand(st, 1, { ore: 9 });
  roll(st, 7);
  settle(st);
  eq([st.longestRoute, st.robber], [null, st.hexes.findIndex((x) => x.terrain === 'desert')]);
  eq(st.roadLen[1], 6);
  eq(E.handSize(st, 1), 5, 'still discards');
  eq(E.robberHexes(st), []);
});

// ================================================================== hidden information and API
console.log('hidden information and queries');
test('viewFor hides rival hands, dev cards, the dev and event deck order, queued dice', () => {
  const st = preroll(blank({ variants: { events: true } }));
  setHand(st, 1, { ore: 2 });
  st.players[1].dev = ['knight']; st.players[1].vpCards = 1;
  st.diceQueue = [[1, 2]];
  const v = E.viewFor(st, 0);
  ok(!('rng' in v) && !('seed' in v) && !('diceQueue' in v));
  ok(v.devDeck.every((c) => c === '?') && v.eventDeck.every((c) => c === '?'));
  eq(v.eventDeck.length, st.eventDeck.length);
  eq(v.players[1].hand.hidden, 2);
  eq(v.players[1].dev, ['?', '?']);
  eq(E.decision(v).type, 'preroll');
});
test('E.actions only lists legal actions in every variant; refused actions never change the state', () => {
  for (const variants of [{}, { friendlyRobber: true, ports: true, events: true }, { two: true, events: true }]) {
    const st = E.newGame({ seed: 41, variants });
    const box = { rng: 9 };
    for (let n = 0; n < 1500 && st.phase !== 'over'; n++) {
      if (n % 25 === 0) {
        for (const a of E.actions(st)) {
          const r = E.tryApply(E.clone(st, false), a);
          ok(r.ok, 'listed ' + JSON.stringify(a) + ' refused: ' + r.error);
        }
        for (const a of [{ t: 'build_road', e: -1 }, { t: 'bogus' }, { t: 'pick', res: 'x' }, { t: 'give', res: 'gold' }, { t: 'place_road', n: 9, e: 1 }, { t: 'spend_tokens', what: 'x' }, { t: 'repair_road', e: 3 }]) {
          if (E.tryApply(E.clone(st, false), a).ok) continue;
          refuses(st, a);
        }
      }
      E.apply(st, E.randomAction(st, box));
    }
  }
});
test('game state is plain JSON and replays identically from the same seed and actions', () => {
  const go = () => {
    const st = E.newGame({ seed: 99, scenario: 'traders', variants: { events: true, ports: true, friendlyRobber: true } });
    const box = { rng: 5 };
    for (let i = 0; i < 600 && st.phase !== 'over'; i++) {
      E.apply(st, E.randomAction(st, box));
      if (i === 300) { const c = JSON.parse(JSON.stringify(st)); eq(snap(c), snap(st)); }
    }
    return snap(st);
  };
  eq(go(), go());
});

// ================================================================== five and six players
console.log('five and six players');
const seatsOf = (n) => ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal'].slice(0, n).map((nm, i) => ({ name: nm, color: ['crimson', 'azure', 'ivory', 'violet', 'onyx', 'amber', 'teal', 'rose'][i] }));
const big = (n, opts) => blank(Object.assign({ players: seatsOf(n) }, opts || {}));
const landCount = (st) => st.hexes.filter((h) => h.terrain !== 'sea').length;
const numsOf = (st) => st.hexes.reduce((a, h) => a.concat(h.num ? [h.num] : []), []).sort((a, b) => a - b);
const bag = (b) => b.slice().sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
/* End player 1's part (and anything it queues) so player 2's part begins. */
function toSecond(st) {
  E.apply(st, { t: 'end_turn' });
  settle(st);
}

test('the 5-6 base island: 30 hexes with two deserts, 28 discs, 11 ports, supply of 24, 34 development cards', () => {
  for (const n of [5, 6]) for (const o of opts4) {
    const st = E.newGame({ seed: 3, players: seatsOf(n), board: o });
    const c = CL.generateBoard({ rng: 0 }, Object.assign({}, o, { players: n }));
    eq(st.grid, CL.GRID_BIG);
    eq([landCount(st), st.hexes.filter((h) => h.terrain === 'desert').length, st.ports.length], [30, 2, 11]);
    eq(numsOf(st), bag(CL.BIG.NUMBER_BAG));
    eq(bag(st.hexes.filter((h) => h.terrain !== 'sea').map((h) => h.terrain)), bag(CL.BIG.TILE_BAG));
    eq(st.ports.map((p) => p.type).sort(), bag(CL.BIG.PORT_BAG));
    eq(st.ports.map((p) => p.edge), c.ports.map((p) => p.edge), 'the Oakhaven 5-6 port slots');
    eq(st.supply, { wood: 24, brick: 24, wool: 24, wheat: 24, ore: 24 });
    const d = st.devDeck;
    eq([d.length, count(d, 'knight'), count(d, 'victory_point'), count(d, 'road_building'), count(d, 'invention'), count(d, 'monopoly')], [34, 20, 5, 3, 3, 3]);
    eq([st.paired, st.p2, E.second(st)], [true, null, (st.cur + 3) % n]);
    eq(st.robber, st.hexes.findIndex((h) => h.terrain === 'desert'));
  }
  // the 3-4 player game is untouched: same island, supply and deck as before, no pairing
  for (const n of [3, 4]) {
    const st = E.newGame({ seed: 3, players: seatsOf(n) });
    eq([st.grid, landCount(st), st.devDeck.length, st.supply.wood, st.paired, st.p2, E.second(st)], [TB.GRID, 19, 25, 19, false, null, -1]);
  }
});
test('every scenario has its 5-6 island (30 hexes; 37 for Traders & Barbarians), 11 ports, ready for 5 and 6 players', () => {
  for (const sc of TB.SCENARIOS) {
    ok(TB.supportsBig(sc), sc + ' supports 5-6');
    for (const n of [5, 6]) {
      const st = E.newGame({ seed: 8, scenario: sc, players: seatsOf(n) });
      eq([landCount(st), st.ports.length, st.paired], [sc === 'traders' ? 37 : 30, 11, true], sc);
      eq(st.ports.map((p) => p.type).sort(), bag(CL.BIG.PORT_BAG));
      eq(st.layout.neutralSpots, []);
      // unshuffled parts do not depend on the seed
      const b = E.newGame({ seed: 9, scenario: sc, players: seatsOf(n) });
      eq(st.hexes, b.hexes, sc + ' fixed island');
    }
  }
  ok(TB.supportsBig('nonsense'), 'an unregistered id plays the base island');
});
test('fishing 5-6: two lakes in the inner 14 (2, 3, 11, 12 and 4, 10), 28 discs elsewhere, eight fishing grounds', () => {
  for (const o of opts4) for (const seed of [5, 6]) {
    const st = E.newGame({ seed, scenario: 'fishing', players: seatsOf(5), board: o });
    const info = CL.boardInfo(CL.GRID_BIG);
    const lakes = st.hexes.map((h, i) => (h.terrain === 'lake' ? i : -1)).filter((i) => i >= 0);
    eq(lakes.length, 2);
    eq(st.layout.lakes, lakes.slice().sort((a, b) => st.layout.lakes.indexOf(a) - st.layout.lakes.indexOf(b)));
    for (const h of lakes) ok(info.layer[h] >= 2, 'lake in the inner area');
    eq(st.layout.lakes.map((h) => E.hexNums(st.hexes[h])), TB.LAKE_NUMS_BIG);
    eq(numsOf(st), bag(CL.BIG.NUMBER_BAG));
    eq(st.layout.fishGrounds.length, 8);
    eq(st.layout.fishGrounds.map((g) => g.num).sort((a, b) => a - b), [4, 5, 5, 6, 8, 9, 9, 10]);
    const portSea = new Set(st.ports.map((p) => T(st).edges[p.edge].hexes.find((h) => st.hexes[h].terrain === 'sea')));
    for (const g of st.layout.fishGrounds) {
      eq(g.verts.length, 3);
      ok(st.hexes[g.hex].terrain === 'sea' && !portSea.has(g.hex), 'a ground on a frame piece without a port');
      for (const v of g.verts) ok(E.vertexOk(st, v), 'ground corner on the coast');
    }
    eq(st.robber, -1);
  }
});
test('rivers 5-6: three rivers (4, 3 and 3 hexes; the new one has no swamp), 10 bridge sites, 28 discs, the 2 stays put', () => {
  for (const o of opts4) {
    const st = E.newGame({ seed: 4, scenario: 'rivers', players: seatsOf(6), board: o });
    const L = st.layout;
    eq(L.rivers.map((r) => r.map((h) => st.hexes[h].terrain)), [['mountains', 'hills', 'pasture', 'swamp'], ['mountains', 'hills', 'swamp'], ['mountains', 'pasture', 'pasture']]);
    eq(L.riverHexes.length, 10);
    eq(L.swamps.length, 2);
    eq(L.bridgeSites.length, 10);
    eq(new Set(L.bridgeSites).size, 10);
    eq(numsOf(st), bag(CL.BIG.NUMBER_BAG));
    for (const h of L.swamps) eq(st.hexes[h].num, 0);
    ok(!st.hexes.some((h) => h.nums), 'no hex also makes 2');
    eq(L.twelve, -1);
    eq(st.robber, L.swamps[0]);
    const rest = st.hexes.filter((h, i) => h.terrain !== 'sea' && !L.riverHexes.includes(i)).map((h) => h.terrain);
    eq(bag(rest), bag(TB.RIVER_TILES_BIG));
    // each mouth is a coast side
    for (const r of L.rivers) {
      const last = r[r.length - 1];
      const e = T(st).hexes[last].e[L.riverFlow[last].out];
      ok(T(st).edges[e].hexes.some((h) => st.hexes[h].terrain === 'sea'), 'river mouth at the coast');
    }
  }
});
test('merchant trains 5-6: two watering holes, six train starts, 28 discs on the other hexes', () => {
  const st = E.newGame({ seed: 4, scenario: 'caravans', players: seatsOf(5) });
  const L = st.layout;
  eq(L.wateringHoles.map((h) => st.grid[h]), [{ q: -1, r: -1 }, { q: 0, r: 1 }]);
  eq(L.trainStarts.length, 6);
  eq(new Set(L.trainStarts.map((s) => s.e)).size, 6);
  for (const s of L.trainStarts) ok(!T(st).hexes[s.hole].e.includes(s.e) && (T(st).edges[s.e].a === s.v || T(st).edges[s.e].b === s.v), 'an outward side from a watering-hole corner');
  eq(L.trainStarts.map((s) => s.holeIndex), [0, 0, 0, 1, 1, 1]);
  eq(numsOf(st), bag(CL.BIG.NUMBER_BAG));
  eq(st.robber, -1);
});
test('barbarian attack 5-6: printed island with two castles and two deserts, 12 coastal and 14 inner hexes', () => {
  for (const o of opts4) {
    const st = E.newGame({ seed: 4, scenario: 'barbarians', players: seatsOf(6), board: o });
    const L = st.layout;
    eq([L.castles.length, L.deserts.length, L.coastal.length, L.inner.length], [2, 2, 12, 14]);
    eq(bag(L.coastal.map((h) => st.hexes[h].terrain)), bag(TB.BARB_BIG.coastalTiles));
    eq(bag(L.inner.map((h) => st.hexes[h].terrain)), bag(TB.BARB_BIG.innerTiles));
    eq(L.coastal.map((h) => st.hexes[h].num).sort((a, b) => a - b), bag(TB.BARB_BIG.coastalNums).map(Number).sort((a, b) => a - b));
    eq(L.inner.map((h) => st.hexes[h].num).sort((a, b) => a - b), TB.BARB_BIG.innerNums.slice().sort((a, b) => a - b));
    eq(L.coastOrder.length, 12);
    eq(sortN(L.coastOrder), sortN(L.coastal));
    if (!o.shuffleNumbers) {
      eq(st.grid[L.coastOrder[0]], { q: -2, r: -1 }, 'expelling starts at the 5 beside the left castle');
      eq(L.coastOrder.map((h) => st.hexes[h].num), [5, 4, 12, 9, 3, 8, 9, 10, 11, 5, 2, 6]);
    }
    for (const c of L.castleEdges) eq(c.edges.length, 4, 'both castles turned the same way');
    eq(L.barbarianStart.map((h) => st.hexes[h].num), [12, 2]);
    eq(st.robber, -1);
  }
});
test('traders 5-6: the 37-hex island, three quarries, three glassworks and the castle, printed discs, 6 X sides, 3 barbarians', () => {
  for (const o of opts4) {
    const st = E.newGame({ seed: 4, scenario: 'traders', players: seatsOf(5), board: o });
    const L = st.layout;
    eq(st.grid, TB.GRID_TB);
    eq(L.commodityList.map((c) => c.key).sort(), ['ccastle', 'glassworks', 'glassworks', 'glassworks', 'quarry', 'quarry', 'quarry']);
    eq(L.commodityList.filter((c) => c.old).length, 2);
    eq(st.hexes.filter((h) => h.terrain === 'desert').length, 2);
    eq(bag(st.hexes.filter((h) => TB.TERRAIN[h.terrain] && TB.TERRAIN[h.terrain].res).map((h) => h.terrain)), bag(CL.BIG.TILE_BAG.filter((t) => t !== 'desert')));
    eq(numsOf(st), bag(CL.BIG.NUMBER_BAG));
    eq(L.xEdges.length, 6);
    eq(st.extras.plazas.map((p) => p.corners.length).sort(), [4, 4, 6, 6, 6, 6, 6]);
    eq(L.barbarianStarts.length, 3);
    eq(st.grid[L.commodityList.find((c) => c.key === 'ccastle').hex], { q: 0, r: 0 });
  }
  const d = TB.devDeckList('traders_big');
  eq([d.length, count(d, 'knight'), count(d, 'road_building'), count(d, 'swift_journey'), count(d, 'victory_point')], [37, 22, 6, 6, 3]);
});

test('the paired turn: player 2 (three seats to the left) takes an action phase after player 1', () => {
  for (const n of [5, 6]) {
    const st = big(n);
    st.cur = 1;
    eq(E.second(st), 4);
    eq(E.actor(st), 1);
    const turn = st.turn;
    toSecond(st);
    eq([st.cur, st.p2, st.phase, st.turn, E.actor(st)], [1, 4, 'main', turn, 4]);
    eq(E.decision(st), { type: 'main', player: 4, paired: true });
    const pair = st.log.filter((l) => l.kind === 'pair');
    eq(pair[pair.length - 1].p, 4);
    E.apply(st, { t: 'end_turn' });
    eq([st.cur, st.p2, st.phase, st.turn, E.second(st)], [2, null, 'preroll', turn + 1, (2 + 3) % n]);
    // the seat after the last wraps round
    st.cur = n - 1; st.phase = 'main';
    toSecond(st);
    eq(st.p2, 2);
  }
});
test('player 2 never rolls and never trades with other players; supply trades, building and one card are fine', () => {
  const st = big(5);
  setHand(st, 3, { wood: 6, brick: 2, wool: 3, wheat: 3, ore: 3 });
  toSecond(st);
  eq(st.p2, 3);
  refuses(st, { t: 'roll' });
  refuses(st, { t: 'offer_trade', to: 0, give: { wood: 1 }, get: { ore: 1 } });
  refuses(st, { t: 'offer_trade', to: 'all', give: { wood: 1 }, get: { ore: 1 } });
  const acts = E.actions(st);
  ok(!acts.some((a) => a.t === 'roll' || a.t === 'offer_trade'), 'never listed');
  ok(!E.canOfferTrade(st, 3) && E.canTrade(st, 3), 'supply trading only');
  let err = '';
  try { E.apply(E.clone(st, false), { t: 'offer_trade', to: 0, give: { wood: 1 }, get: { ore: 1 } }); } catch (e) { err = e.message; }
  ok(/player 2/.test(err) && /supply/.test(err), 'a plain-words reason: ' + err);
  E.apply(st, { t: 'supply_trade', give: 'wood', get: 'ore' });
  eq(hand(st, 3), { wood: 2, brick: 2, wool: 3, wheat: 3, ore: 4 });
  st.devDeck.unshift('knight', 'monopoly');
  E.apply(st, { t: 'buy_dev' });
  eq(st.players[3].devNew, ['knight']);
  eq(E.playableCards(st, 3), [], 'not in the part it was bought');
  // random play never tries the forbidden actions either
  const box = { rng: 3 };
  for (let i = 0; i < 40; i++) { const a = E.randomAction(st, box); ok(a.t !== 'offer_trade' && a.t !== 'roll', JSON.stringify(a)); }
});
test('development cards: one per part; a card bought as player 2 is played later as player 1, and the other way round', () => {
  const st = big(5);
  st.players[0].dev = ['road_building', 'monopoly'];
  st.players[3].dev = ['monopoly', 'invention'];
  setHand(st, 0, { wool: 1, wheat: 1, ore: 1 });
  st.devDeck.unshift('invention');
  E.apply(st, { t: 'buy_dev' });                    // player 1 buys...
  E.apply(st, { t: 'play', card: 'monopoly', res: 'ore' });
  refuses(st, { t: 'play', card: 'road_building' }); // one card per part
  toSecond(st);
  eq(st.players[0].dev.sort(), ['invention', 'road_building'], '...and may play it on a later part');
  E.apply(st, { t: 'play', card: 'invention', res: ['ore', 'wool'] }); // player 2 plays one card
  refuses(st, { t: 'play', card: 'monopoly', res: 'ore' });
  setHand(st, 3, { wool: 1, wheat: 1, ore: 1 });
  st.devDeck.unshift('road_building');
  E.apply(st, { t: 'buy_dev' });
  eq(st.players[3].devNew, ['road_building']);
  E.apply(st, { t: 'end_turn' });
  eq([st.players[3].dev.sort(), st.players[3].devNew], [['monopoly', 'road_building'], []]);
  // seat 3 is player 1 two turns later: it may play the card bought as player 2
  st.cur = 3; st.phase = 'main'; st.flags = K.freshFlags();
  ok(E.playableCards(st, 3).includes('road_building') || E.roadSpots(st, 3, 'free').length === 0);
  E.apply(st, { t: 'play', card: 'monopoly', res: 'wool' });
});
test('player 2 can win during their part; player 1 winning ends the game before player 2 acts', () => {
  for (const n of [5, 6]) {
    const st = big(n);
    const p2 = E.second(st);
    makeVp(st, p2, st.target - 1);
    const road = lay(st, p2, 2, new Set(st.buildings.map((b, i) => (b ? i : -1)).filter((i) => i >= 0)));
    const spot = road.verts.find((x) => E.settlementSpots(st, p2).includes(x));
    ok(spot != null, 'a spot for the winning settlement');
    eq(E.vp(st, p2), st.target - 1);
    toSecond(st);
    eq(st.phase, 'main', 'player 2 below the target: no win yet');
    setHand(st, p2, { wood: 1, brick: 1, wool: 1, wheat: 1 });
    E.apply(st, { t: 'build_settlement', v: spot });
    eq([st.phase, st.winner], ['over', p2]);
    eq(st.log[st.log.length - 1].kind, 'win');
  }
  // player 1 wins: player 2 never gets a part
  const st = big(6);
  makeVp(st, 0, st.target);
  refresh2(st);
  eq([st.phase, st.winner, st.p2], ['over', 0, null]);
  ok(!st.log.some((l) => l.kind === 'pair' && l.turn === st.turn));
});
test('you win only on your own part: player 1 reaching the target during player 2\'s part waits for their next part', () => {
  const st = big(5);
  toSecond(st);
  makeVp(st, 0, st.target);   // e.g. a Longest Route shift in player 2's part
  refresh2(st);
  eq(st.phase, 'main', 'not on player 1\'s part any more');
  E.apply(st, { t: 'end_turn' });
  // seat 0 acts next as player 2 of seat 2's turn (2 + 3 = 5 = 0 mod 5)
  const pass = () => {
    if (st.phase === 'preroll') { E.apply(st, { t: 'roll', fixed: [1, 2] }); settle(st); }
    E.apply(st, { t: 'end_turn' });
    settle(st);
  };
  eq([st.cur, st.phase], [1, 'preroll']);
  pass();
  eq([st.cur, st.p2, st.phase], [1, 4, 'main']);
  pass();
  eq([st.cur, st.phase], [2, 'preroll']);
  pass();
  eq([st.phase, st.winner, st.cur], ['over', 0, 2], 'wins the moment their own part (as player 2 of seat 2) begins');
});
/* refresh() for player 2's part: a supply trade notices direct board edits. */
function refresh2(st) {
  const p = E.actor(st);
  st.players[p].hand.wood += 4; st.supply.wood -= 4;
  E.apply(st, { t: 'supply_trade', give: 'wood', get: 'ore' });
  st.players[p].hand.ore--; st.supply.ore++;
}
test('player 1\'s trade offers reach the future player 2 as usual; per-part flags reset for player 2', () => {
  const st = big(6);
  setHand(st, 0, { wood: 1 });
  setHand(st, 3, { ore: 1 });
  E.apply(st, { t: 'offer_trade', to: 3, give: { wood: 1 }, get: { ore: 1 } });
  eq(E.decision(st).player, 3);
  E.apply(st, { t: 'respond', accept: true });
  eq([hand(st, 0), hand(st, 3)], [{ ore: 1 }, { wood: 1 }]);
  st.flags.devPlayed = true; st.flags.offers = 3; st.flags.goldBuys = 2;
  toSecond(st);
  eq([st.flags.devPlayed, st.flags.offers, st.flags.goldBuys], [false, 0, 0]);
});
test('strict phases: player 2 may supply-trade, then build', () => {
  const st = big(5, { strictPhases: true });
  setHand(st, 3, { wood: 5, brick: 1 });
  toSecond(st);
  E.apply(st, { t: 'supply_trade', give: 'wood', get: 'brick' });
  eq(st.flags.built, false);
});
test('Catan for Two is refused with 5 to 8 players, plainly; it still makes a two-player game', () => {
  for (const n of [5, 6, 7, 8]) {
    let msg = '';
    try { E.newGame({ seed: 1, variants: { two: true }, players: seatsOf(n) }); } catch (e) { msg = e.message; }
    ok(/Catan for Two/.test(msg) && /two-player/.test(msg), msg);
  }
  const st = E.newGame({ seed: 1, variants: { two: true } });
  eq([st.players.length, st.paired, st.neutrals.length], [2, false, 2]);
  let msg = '';
  try { E.newGame({ seed: 1, players: seatsOf(8).concat(seatsOf(1)) }); } catch (e) { msg = e.message; }
  ok(/At most 8/.test(msg), msg);
});
test('a scenario module can say it is not ready for 5-6 players: newGame refuses it with a plain error', () => {
  TB.SC.small_only = { big: false };
  ok(!TB.supportsBig('small_only'));
  let msg = '';
  try { E.newGame({ seed: 1, scenario: 'small_only', players: seatsOf(5) }); } catch (e) { msg = e.message; }
  ok(/cannot be played with 5 players/.test(msg), msg);
  msg = '';
  try { E.newGame({ seed: 1, scenario: 'small_only', players: seatsOf(8) }); } catch (e) { msg = e.message; }
  ok(/cannot be played with 8 players/.test(msg), msg);
  eq(E.newGame({ seed: 1, scenario: 'small_only' }).players.length, 4);
  delete TB.SC.small_only;
});
test('friendly robber with 5 and 6 players: the same 2-point shield for every seat', () => {
  for (const n of [5, 6]) {
    const st = preroll(big(n, { variants: { friendlyRobber: true } }));
    const h = land(st).find((x) => st.hexes[x].terrain !== 'desert' && x !== st.robber);
    const v = cornerOf(st, h, true);
    B(st, v, n - 1);
    ok(!E.robberHexes(st).includes(h), 'a 1-point player is shielded');
    makeVp(st, n - 1, 3, (x) => !T(st).verts[x].hexes.includes(h));
    ok(E.robberHexes(st).includes(h), 'above 2 points the robber may come');
  }
});
test('Strongest Ports with 5 and 6 players: 3 points of port buildings, 2 points, 11 to win; player 2 can take it', () => {
  for (const n of [5, 6]) {
    const st = big(n, { variants: { ports: true } });
    eq(st.target, 11);
    const p2 = E.second(st);
    const corners = [];
    const topo = T(st);
    for (const port of st.ports) for (const v of [topo.edges[port.edge].a, topo.edges[port.edge].b]) {
      if (corners.length < 3 && !st.buildings[v] && !topo.verts[v].adj.some((u) => st.buildings[u]) && E.vertexOk(st, v)) { corners.push(v); B(st, v, p2); }
    }
    eq(corners.length, 3);
    toSecond(st);
    refresh2(st);
    eq(st.strongestPorts, p2);
    eq(E.vpBreakdown(st, p2).ports, 2);
  }
});
test('event cards with 5 and 6 players: the 36-card deck replaces the dice for player 1 only', () => {
  for (const n of [5, 6]) {
    const st = preroll(big(n, { variants: { events: true } }));
    eq(st.eventDeck.length, 37);
    const top = st.eventDeck[0];
    E.apply(st, { t: 'roll' });
    settle(st);
    eq(st.event.num, top.num === 0 ? st.event.num : top.num);
    const left = st.eventDeck.length;
    toSecond(st);
    eq(st.eventDeck.length, left, 'player 2 reveals nothing');
    ok(!E.actions(st).some((a) => a.t === 'roll'));
  }
});
test('views pass the pairing through and keep every one of six hands private', () => {
  const st = big(6);
  for (let p = 0; p < 6; p++) setHand(st, p, { ore: p + 1 });
  st.players[5].dev = ['knight'];
  toSecond(st);
  for (let p = -1; p < 6; p++) {
    const v = E.viewFor(st, p);
    eq([v.paired, v.p2], [true, 3]);
    eq(E.decision(v), { type: 'main', player: 3, paired: true });
    for (let q = 0; q < 6; q++) {
      if (q === p) { eq(v.players[q].hand.ore, q + 1); continue; }
      eq([v.players[q].hand.ore, v.players[q].hand.hidden], [0, q + 1]);
    }
    if (p !== 5) eq(v.players[5].dev, ['?']);
  }
});
test('saves from before 5-6 players load as unpaired games', () => {
  const st = E.newGame({ seed: 5 });
  const old = JSON.parse(JSON.stringify(st));
  delete old.paired; delete old.p2;
  ok(E.migrate(old));
  eq([old.paired, old.p2], [false, null]);
  ok(!E.migrate(old), 'a current game is left alone');
  eq(E.decision(old).type, E.decision(st).type);
});
test('5-6 player games are plain JSON and replay identically from the same seed and actions', () => {
  for (const sc of TB.SCENARIOS) {
    const go = () => {
      const st = E.newGame({ seed: 17, scenario: sc, players: seatsOf(sc.length % 2 ? 5 : 6), variants: { events: true }, board: opts4[1] });
      const box = { rng: 2 };
      for (let i = 0; i < 400 && st.phase !== 'over'; i++) E.apply(st, E.randomAction(st, box));
      return snap(st);
    };
    eq(go(), go());
  }
});

// ================================================================== seven and eight players
console.log('seven and eight players');
const huge = (n, opts) => blank(Object.assign({ players: seatsOf(n) }, opts || {}));
const hexAtQ = (st, q, r) => T(st).hexAt(q, r);
const qr = (st, h) => [st.grid[h].q, st.grid[h].r];
const touch = (st, a, b) => T(st).hexes[a].adj.includes(b);

test('the 7-8 base island: 44 hexes with two deserts, 42 discs, 13 ports, supply of 30, 43 development cards', () => {
  for (const n of [7, 8]) for (const o of opts4) {
    const st = E.newGame({ seed: 3, players: seatsOf(n), board: o });
    const c = CL.generateBoard({ rng: 0 }, Object.assign({}, o, { players: n }));
    eq(st.grid, CL.GRID_HUGE);
    eq([landCount(st), st.hexes.filter((h) => h.terrain === 'desert').length, st.ports.length], [44, 2, 13]);
    eq(numsOf(st), bag(CL.HUGE.NUMBER_BAG));
    eq(bag(st.hexes.filter((h) => h.terrain !== 'sea').map((h) => h.terrain)), bag(CL.HUGE.TILE_BAG));
    eq(st.ports.map((p) => p.type).sort(), bag(CL.HUGE.PORT_BAG));
    eq(st.ports.map((p) => p.edge), c.ports.map((p) => p.edge), 'the Oakhaven 7-8 port slots');
    eq(st.supply, { wood: 30, brick: 30, wool: 30, wheat: 30, ore: 30 });
    const d = st.devDeck;
    eq([d.length, count(d, 'knight'), count(d, 'victory_point'), count(d, 'road_building'), count(d, 'invention'), count(d, 'monopoly')], [43, 26, 5, 4, 4, 4]);
    eq([st.paired, st.huge, st.p2, E.second(st)], [true, true, null, (st.cur + 4) % n]);
    eq(st.robber, st.hexes.findIndex((h) => h.terrain === 'desert'));
  }
  // 3-6 players are not huge
  for (const n of [3, 4, 5, 6]) eq(E.newGame({ seed: 3, players: seatsOf(n) }).huge, false);
});
test('every scenario has its 7-8 island (44 hexes; 52 for Traders & Barbarians), 13 ports, ready for 7 and 8 players', () => {
  for (const sc of TB.SCENARIOS) {
    for (const n of [7, 8]) {
      const st = E.newGame({ seed: 8, scenario: sc, players: seatsOf(n) });
      eq([landCount(st), st.ports.length, st.paired, st.huge], [sc === 'traders' ? 52 : 44, 13, true, true], sc);
      eq(st.grid, sc === 'traders' ? TB.GRID_TBH : CL.GRID_HUGE);
      eq(st.ports.map((p) => p.type).sort(), bag(CL.HUGE.PORT_BAG));
      eq(new Set(st.ports.map((p) => p.edge)).size, 13);
      for (const p of st.ports) ok(T(st).edges[p.edge].hexes.some((h) => st.hexes[h].terrain === 'sea') && T(st).edges[p.edge].hexes.some((h) => st.hexes[h].terrain !== 'sea'), 'a port on the coast');
      eq(st.layout.neutralSpots, []);
      eq(TB.gridFor(sc, n), st.grid);
      const b = E.newGame({ seed: 9, scenario: sc, players: seatsOf(n) });
      eq(st.hexes, b.hexes, sc + ' fixed island');
      // the board fairness report reads the huge islands with their own clump limit
      ok(TB.boardFairnessReport(st).redsApart, sc + ' reds apart');
    }
  }
});
test('fishing 7-8: two lakes inside (2, 3, 11, 12 and 4, 10), 42 discs elsewhere, ten fishing grounds on frame pieces without a port', () => {
  for (const o of opts4) for (const seed of [5, 6]) {
    const st = E.newGame({ seed, scenario: 'fishing', players: seatsOf(7), board: o });
    const info = CL.boardInfo(CL.GRID_HUGE);
    const lakes = st.hexes.map((h, i) => (h.terrain === 'lake' ? i : -1)).filter((i) => i >= 0);
    eq(lakes.length, 2);
    for (const h of lakes) ok(info.layer[h] >= 2, 'lake inside the coast');
    eq(st.layout.lakes.map((h) => E.hexNums(st.hexes[h])), TB.LAKE_NUMS_HUGE);
    eq(numsOf(st), bag(CL.HUGE.NUMBER_BAG));
    eq(st.layout.fishGrounds.length, 10);
    eq(sortN(st.layout.fishGrounds.map((g) => g.num)), [4, 4, 5, 5, 6, 8, 9, 9, 10, 10]);
    const portSea = new Set(st.ports.map((p) => T(st).edges[p.edge].hexes.find((h) => st.hexes[h].terrain === 'sea')));
    eq(new Set(st.layout.fishGrounds.map((g) => g.hex)).size, 10, 'one ground to a frame piece');
    for (const g of st.layout.fishGrounds) {
      eq(g.verts.length, 3);
      ok(st.hexes[g.hex].terrain === 'sea' && !portSea.has(g.hex), 'a ground on a frame piece without a port');
      for (const v of g.verts) ok(E.vertexOk(st, v), 'ground corner on the coast');
    }
    eq(st.robber, -1);
  }
});
test('rivers 7-8: four rivers (4, 3, 3 and 4 hexes; two swamps), 14 bridge sites, 42 discs, rivers apart', () => {
  for (const o of opts4) {
    const st = E.newGame({ seed: 4, scenario: 'rivers', players: seatsOf(8), board: o });
    const L = st.layout;
    eq(L.rivers.map((r) => r.map((h) => st.hexes[h].terrain)), [['mountains', 'hills', 'pasture', 'swamp'], ['mountains', 'hills', 'swamp'],
      ['mountains', 'pasture', 'pasture'], ['mountains', 'hills', 'fields', 'pasture']]);
    eq([L.riverHexes.length, L.swamps.length, L.bridgeSites.length, new Set(L.bridgeSites).size], [14, 2, 14, 14]);
    eq(numsOf(st), bag(CL.HUGE.NUMBER_BAG));
    for (const h of L.swamps) eq(st.hexes[h].num, 0);
    ok(!st.hexes.some((h) => h.nums), 'no hex also makes 2');
    eq([L.twelve, st.robber], [-1, L.swamps[0]]);
    const rest = st.hexes.filter((h, i) => h.terrain !== 'sea' && !L.riverHexes.includes(i)).map((h) => h.terrain);
    eq(bag(rest), bag(TB.RIVER_TILES_HUGE));
    eq(bag(rest.concat(L.riverHexes.map((h) => st.hexes[h].terrain)).filter((t) => t !== 'swamp')), bag(CL.HUGE.TILE_BAG.filter((t) => t !== 'desert')));
    L.rivers.forEach((r, i) => {
      const last = r[r.length - 1];
      const e = T(st).hexes[last].e[L.riverFlow[last].out];
      ok(T(st).edges[e].hexes.some((h) => st.hexes[h].terrain === 'sea'), 'river mouth at the coast');
      for (let j = 1; j < r.length; j++) ok(touch(st, r[j - 1], r[j]), 'a river runs hex to hex');
      L.rivers.forEach((r2, i2) => { if (i2 !== i) for (const a of r) for (const b of r2) ok(!touch(st, a, b), 'two rivers never touch'); });
    });
  }
});
test('merchant trains 7-8: three watering holes, nine train starts, 41 discs (the spiral\'s last stays out), one forest out', () => {
  for (const o of opts4) {
    const st = E.newGame({ seed: 4, scenario: 'caravans', players: seatsOf(7), board: o });
    const L = st.layout;
    eq(L.wateringHoles.map((h) => st.grid[h]), [{ q: -1, r: -2 }, { q: 2, r: -2 }, { q: -1, r: 1 }]);
    for (const h of L.wateringHoles) ok(CL.boardInfo(CL.GRID_HUGE).layer[h] >= 2, 'a hole inside the coast');
    eq(L.trainStarts.length, 9);
    eq(new Set(L.trainStarts.map((s) => s.e)).size, 9);
    eq(L.trainStarts.map((s) => s.holeIndex), [0, 0, 0, 1, 1, 1, 2, 2, 2]);
    for (const s of L.trainStarts) ok(!T(st).hexes[s.hole].e.includes(s.e) && (T(st).edges[s.e].a === s.v || T(st).edges[s.e].b === s.v), 'an outward side from a watering-hole corner');
    const discs = CL.HUGE.NUMBER_BAG.slice();
    discs.splice(discs.indexOf(10), 1);
    eq(numsOf(st), bag(discs));
    const tiles = CL.HUGE.TILE_BAG.filter((t) => t !== 'desert');
    tiles.splice(tiles.indexOf('forest'), 1);
    eq(bag(st.hexes.filter((h) => TB.TERRAIN[h.terrain].res).map((h) => h.terrain)), bag(tiles));
    eq(st.robber, -1);
  }
});
test('barbarian attack 7-8: three castles and a desert on the coast, 16 coastal and 24 inner hexes, printed discs', () => {
  for (const o of opts4) {
    const st = E.newGame({ seed: 4, scenario: 'barbarians', players: seatsOf(8), board: o });
    const L = st.layout;
    eq([L.castles.length, L.deserts.length, L.coastal.length, L.inner.length], [3, 1, 16, 24]);
    eq(L.castles.map((h) => qr(st, h)), [[3, -1], [-3, 0], [-1, 3]]);
    const info = CL.boardInfo(CL.GRID_HUGE);
    for (const h of L.coastal.concat(L.castles, L.deserts)) eq(info.layer[h], 1, 'on the coast');
    for (const h of L.inner) ok(info.layer[h] > 1, 'inner');
    eq(bag(L.coastal.map((h) => st.hexes[h].terrain)), bag(TB.BARB_HUGE.coastalTiles));
    eq(bag(L.inner.map((h) => st.hexes[h].terrain)), bag(TB.BARB_HUGE.innerTiles));
    eq(sortN(L.coastal.map((h) => st.hexes[h].num)), sortN(TB.BARB_HUGE.coastalNums));
    eq(sortN(L.inner.map((h) => st.hexes[h].num)), sortN(TB.BARB_HUGE.innerNums));
    eq(sortN(L.coastOrder), sortN(L.coastal));
    for (const c of L.castleEdges) eq(c.edges.length, 6, 'three castles turned the same way');
    eq(L.barbarianStart.map((h) => st.hexes[h].num), [12, 2]);
    eq(st.hexes.reduce((n, h) => n + (h.barbarians || 0), 0), 2);
    ok(CL.redsApart(T(st), st.hexes.map((h) => h.num)), 'reds apart');
    if (!o.shuffleNumbers) {
      eq(qr(st, L.coastOrder[0]), [-3, -1], 'expelling starts beside the left castle');
      eq(L.coastOrder.map((h) => qr(st, h)), [[-3, -1], [-2, -2], [-1, -3], [0, -4], [2, -4], [3, -4], [3, -3], [3, -2], [3, 0], [2, 1], [1, 2], [0, 3],
        [-2, 3], [-3, 3], [-3, 2], [-3, 1]], 'clockwise round the coast');
    }
    eq(st.robber, -1);
  }
});
test('traders 7-8: the 52-hex island, three quarries, three glassworks, two castles, printed discs, 6 X sides, 4 barbarians', () => {
  for (const o of opts4) {
    const st = E.newGame({ seed: 4, scenario: 'traders', players: seatsOf(7), board: o });
    const L = st.layout;
    eq(st.grid, TB.GRID_TBH);
    const rows = {};
    st.hexes.forEach((h, i) => { if (h.terrain !== 'sea') rows[st.grid[i].r] = (rows[st.grid[i].r] || 0) + 1; });
    eq(Object.keys(rows).map(Number).sort((a, b) => a - b).map((r) => rows[r]), [5, 6, 7, 8, 8, 7, 6, 5]);
    eq(L.commodityList.map((c) => c.key).sort(), ['ccastle', 'ccastle', 'glassworks', 'glassworks', 'glassworks', 'quarry', 'quarry', 'quarry']);
    eq(L.commodityList.filter((c) => c.old).map((c) => [c.key, qr(st, c.hex)]), [['quarry', [0, -4]], ['glassworks', [1, 3]]]);
    for (const c of L.commodityList.filter((x) => x.key !== 'ccastle')) ok(TB.boardInfo(TB.GRID_TBH).corners.includes(c.hex), 'quarries and glassworks on the corners');
    const castles = L.commodityList.filter((c) => c.key === 'ccastle').map((c) => c.hex);
    ok(!touch(st, castles[0], castles[1]), 'the castles stand apart');
    eq(st.hexes.filter((h) => h.terrain === 'desert').length, 2);
    eq(bag(st.hexes.filter((h) => TB.TERRAIN[h.terrain].res).map((h) => h.terrain)), bag(CL.HUGE.TILE_BAG.filter((t) => t !== 'desert')));
    eq(numsOf(st), bag(CL.HUGE.NUMBER_BAG));
    ok(CL.redsApart(T(st), st.hexes.map((h) => h.num)), 'reds apart');
    eq(L.xEdges.length, 6);
    eq(st.extras.plazas.map((p) => p.corners.length).sort(), [4, 4, 6, 6, 6, 6, 6, 6]);
    eq(L.barbarianStarts.length, 4);
    eq(new Set(L.barbarianStarts).size, 4);
    for (const e of L.barbarianStarts) ok(e >= 0 && T(st).edges[e].hexes.every((h) => st.hexes[h].terrain !== 'sea'), 'a barbarian on an inland side');
    // the island turns into itself: (q, r) -> (1 - q, -1 - r)
    for (const g of st.grid) ok(st.grid.some((x) => x.q === 1 - g.q && x.r === -1 - g.r));
  }
  const d = TB.devDeckList('traders_huge');
  eq([d.length, count(d, 'knight'), count(d, 'road_building'), count(d, 'swift_journey'), count(d, 'victory_point')], [46, 27, 8, 8, 3]);
});

test('the paired turn with 7 and 8: player 2 is the fourth seat to the left of player 1', () => {
  for (const n of [7, 8]) {
    const st = huge(n);
    st.cur = 1;
    eq([E.second(st), E.actor(st)], [5, 1]);
    const turn = st.turn;
    toSecond(st);
    eq([st.cur, st.p2, st.phase, st.turn, E.actor(st)], [1, 5, 'main', turn, 5]);
    eq(E.decision(st), { type: 'main', player: 5, paired: true });
    eq(st.log.filter((l) => l.kind === 'pair').pop().p, 5);
    refuses(st, { t: 'roll' });
    refuses(st, { t: 'offer_trade', to: 0, give: { wood: 1 }, get: { ore: 1 } });
    ok(!E.canOfferTrade(st, 5) && E.canTrade(st, 5));
    E.apply(st, { t: 'end_turn' });
    eq([st.cur, st.p2, st.phase, st.turn, E.second(st)], [2, null, 'preroll', turn + 1, 6]);
    // wrapping round the table
    st.cur = n - 1; st.phase = 'main';
    toSecond(st);
    eq(st.p2, 3);
    st.cur = n - 3; st.p2 = null; st.phase = 'main';
    eq(E.second(st), (n - 3 + 4) % n);
  }
  // the opening log names the fourth seat
  ok(E.newGame({ seed: 2, players: seatsOf(8) }).log.some((l) => /four seats to their left/.test(l.text || l.msg || '')), 'log says four seats');
  ok(E.newGame({ seed: 2, players: seatsOf(6) }).log.some((l) => /three seats to their left/.test(l.text || l.msg || '')), '5-6 still three seats');
});
test('player 2 can win during their part with 7 and 8 players', () => {
  for (const n of [7, 8]) {
    const st = huge(n);
    const p2 = E.second(st);
    eq(p2, 4);
    makeVp(st, p2, st.target - 1);
    const road = lay(st, p2, 2, new Set(st.buildings.map((b, i) => (b ? i : -1)).filter((i) => i >= 0)));
    const spot = road.verts.find((x) => E.settlementSpots(st, p2).includes(x));
    ok(spot != null, 'a spot for the winning settlement');
    toSecond(st);
    eq(st.phase, 'main');
    setHand(st, p2, { wood: 1, brick: 1, wool: 1, wheat: 1 });
    E.apply(st, { t: 'build_settlement', v: spot });
    eq([st.phase, st.winner], ['over', p2]);
  }
});
test('the variants with 7 and 8 players: friendly robber shield, Strongest Ports (11 to win), event deck for player 1 only', () => {
  for (const n of [7, 8]) {
    let st = preroll(huge(n, { variants: { friendlyRobber: true } }));
    const h = land(st).find((x) => st.hexes[x].terrain !== 'desert' && x !== st.robber);
    B(st, cornerOf(st, h, true), n - 1);
    ok(!E.robberHexes(st).includes(h), 'a 1-point player is shielded');
    st = huge(n, { variants: { ports: true } });
    eq(st.target, 11);
    const p2 = E.second(st);
    const corners = [];
    const topo = T(st);
    for (const port of st.ports) for (const v of [topo.edges[port.edge].a, topo.edges[port.edge].b]) {
      if (corners.length < 3 && !st.buildings[v] && !topo.verts[v].adj.some((u) => st.buildings[u]) && E.vertexOk(st, v)) { corners.push(v); B(st, v, p2); }
    }
    toSecond(st);
    refresh2(st);
    eq(st.strongestPorts, p2);
    st = preroll(huge(n, { variants: { events: true } }));
    eq(st.eventDeck.length, 37);
    E.apply(st, { t: 'roll' });
    settle(st);
    const left = st.eventDeck.length;
    toSecond(st);
    eq(st.eventDeck.length, left, 'player 2 reveals nothing');
  }
});
test('views keep every one of eight hands private and pass paired, huge and p2 through', () => {
  const st = huge(8);
  for (let p = 0; p < 8; p++) setHand(st, p, { ore: p + 1 });
  st.players[7].dev = ['knight'];
  toSecond(st);
  for (let p = -1; p < 8; p++) {
    const v = E.viewFor(st, p);
    eq([v.paired, v.huge, v.p2], [true, true, 4]);
    for (let q = 0; q < 8; q++) {
      if (q === p) { eq(v.players[q].hand.ore, q + 1); continue; }
      eq([v.players[q].hand.ore, v.players[q].hand.hidden], [0, q + 1]);
    }
    if (p !== 7) eq(v.players[7].dev, ['?']);
  }
});
test('saves from before 7-8 players load as games that are not huge', () => {
  for (const n of [4, 6]) {
    const st = E.newGame({ seed: 5, players: seatsOf(n) });
    const old = JSON.parse(JSON.stringify(st));
    delete old.huge;
    ok(E.migrate(old));
    eq(old.huge, false);
    eq(E.second(old), E.second(st));
    ok(!E.migrate(old), 'a current game is left alone');
  }
});
test('7-8 player games are plain JSON and replay identically from the same seed and actions', () => {
  for (const sc of TB.SCENARIOS) {
    const go = () => {
      const st = E.newGame({ seed: 17, scenario: sc, players: seatsOf(sc.length % 2 ? 7 : 8), variants: { events: true }, board: opts4[1] });
      const box = { rng: 2 };
      for (let i = 0; i < 400 && st.phase !== 'over'; i++) E.apply(st, E.randomAction(st, box));
      return snap(st);
    };
    eq(go(), go());
  }
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
