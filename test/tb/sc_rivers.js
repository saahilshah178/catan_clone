// Traders & Barbarians: rules tests for the "Rivers of Catan" scenario module (src/tb/core/sc_rivers.js),
// alone and combined with the variants (Catan for Two, events, friendly robber).  Usage: node test/tb/sc_rivers.js
const TB = require('./load.js');
const E = TB.E;
const { RES } = TB;
const R = TB.SC.rivers;

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { failed++; console.log('FAIL  ' + name + '\n      ' + (err.stack || String(err)).split('\n').slice(0, 5).join('\n      ')); }
}
const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, key) => { o[key] = v[key]; return o; }, {}) : v));
const eq = (a, b, msg) => { if (canon(a) !== canon(b)) throw new Error((msg || 'expected') + ': ' + canon(b) + ', got ' + canon(a)); };
const ok = (c, msg) => { if (!c) throw new Error(msg || 'assertion failed'); };
const snap = (st) => JSON.stringify(E.clone(st, false));
function refuses(st, action, msg) {
  const before = snap(st);
  let t = false;
  try { E.apply(st, action); } catch (e) { if (!e.rule) throw e; t = true; }
  if (!t) throw new Error('expected a rule error: ' + (msg || JSON.stringify(action)));
  if (snap(st) !== before) throw new Error('refused action changed the state: ' + JSON.stringify(action));
}
function blank(opts) {
  const st = E.newGame(Object.assign({ seed: 7, first: 0, scenario: 'rivers' }, opts || {}));
  st.phase = 'main'; st.turn = 10; st.cur = 0; st.dice = { a: 1, b: 2 };
  st.setup.i = st.setup.order.length; st.setup.stage = 'building';
  return st;
}
const preroll = (st) => { st.phase = 'preroll'; st.dice = null; return st; };
const T = (st) => E.topo(st);
const B = (st, v, p, type) => { st.buildings[v] = { p, type: type || 'settlement' }; };
function setHand(st, p, cards) {
  for (const r of RES) { const n = cards[r] || 0; st.supply[r] += st.players[p].hand[r] - n; st.players[p].hand[r] = n; }
}
const dice = (sum) => { const a = Math.min(6, sum - 1); return [a, sum - a]; };
const roll = (st, sum) => E.apply(st, { t: 'roll', fixed: dice(sum) });
const other = (st, e, v) => (T(st).edges[e].a === v ? T(st).edges[e].b : T(st).edges[e].a);
const items = (st, p) => E.vpBreakdown(st, p).items.map((i) => i.id + ':' + i.vp);
/* an inner bridge site (between two river hexes) and its two corners */
function innerSite(st) {
  const e = st.layout.bridgeSites.find((x) => T(st).edges[x].hexes.every((h) => st.layout.riverHexes.includes(h)));
  return { e, a: T(st).edges[e].a, b: T(st).edges[e].b };
}

console.log('Rivers of Catan');
test('set-up: coins on, no gold, 3 bridges each, robber on a swamp, 7 bridge sites, the 12 hex also makes 2', () => {
  const st = E.newGame({ seed: 4, scenario: 'rivers' });
  eq([st.coins, st.players.map((p) => p.gold), st.bridges, E.pieces(st, 0).bridges, st.target], [true, [0, 0, 0, 0], {}, 3, 10]);
  ok(st.layout.swamps.includes(st.robber));
  eq(st.layout.bridgeSites.length, 7);
  eq(E.hexNums(st.hexes[st.layout.twelve]), [12, 2]);
});
test('the river mouths: the 4-hex river leaves its swamp (-1,2) by the lower-left side toward (-2,3), the 3-hex one its swamp (1,1) by the right side toward (2,1); 5 crossings in between', () => {
  for (const o of [{}, { shuffleTiles: true, shuffleNumbers: true }]) {
    const st = E.newGame({ seed: 4, scenario: 'rivers', board: o });
    const H = (q, r) => T(st).hexAt(q, r);
    const [s1, s2] = st.layout.swamps;
    eq([s1, s2], [H(-1, 2), H(1, 1)]);
    const m1 = T(st).hexes[s1].e[2], m2 = T(st).hexes[s2].e[0];
    eq(T(st).sharedEdge(s1, H(-2, 3)), m1);
    eq(T(st).sharedEdge(s2, H(2, 1)), m2);
    ok(st.layout.bridgeSites.includes(m1) && st.layout.bridgeSites.includes(m2), 'both mouths are bridge sites');
    ok(!st.layout.bridgeSites.includes(T(st).hexes[s1].e[1]) && !st.layout.bridgeSites.includes(T(st).hexes[s2].e[1]), 'not the lower-right sides');
    eq([st.layout.riverFlow[s1].out, st.layout.riverFlow[s2].out], [2, 0]);
    const inner = st.layout.bridgeSites.filter((x) => T(st).edges[x].hexes.every((h) => st.layout.riverHexes.includes(h)));
    eq(inner.length, 5);
    for (const r of st.layout.rivers) for (let i = 1; i < r.length; i++) ok(inner.includes(T(st).sharedEdge(r[i - 1], r[i])));
  }
});
test('everyone tied on 0 gold is Poor (-2); the sole richest is Wealthiest (+1); a tie for most gives nobody the tile', () => {
  const st = blank();
  eq(st.players.map((p) => items(st, p.id)), [['poor:-2'], ['poor:-2'], ['poor:-2'], ['poor:-2']]);
  eq(E.vp(st, 0), -2);
  st.players[0].gold = 3; st.players[1].gold = 1;
  eq(st.players.map((p) => items(st, p.id)), [['wealthiest:1'], [], ['poor:-2'], ['poor:-2']]);
  st.players[1].gold = 3; st.players[2].gold = 2; st.players[3].gold = 2;
  eq(st.players.map((p) => items(st, p.id)), [[], [], ['poor:-2'], ['poor:-2']]);
  st.players[3].gold = 1;
  eq(st.players.map((p) => items(st, p.id)), [[], [], [], ['poor:-2']]);
  eq(R.wealth(st), { wealthiest: null, poor: [3] });
});
test('setup: +1 gold for a settlement on a river-tile corner and +1 for a road on a river-tile side', () => {
  const st = E.newGame({ seed: 8, scenario: 'rivers', first: 0 });
  const expect = st.players.map(() => 0);
  let guard = 0;
  while (st.phase === 'setup' && guard++ < 50) {
    const d = E.decision(st);
    if (d.type === 'setup_building') {
      const spots = E.setupSpots(st);
      const v = spots.find((x) => R.riverVertex(st, x));
      if (R.riverVertex(st, v)) expect[d.player]++;
      E.apply(st, { t: 'place_building', v });
    } else {
      const spots = E.setupRoadSpots(st);
      ok(!spots.some((e) => st.layout.bridgeSites.includes(e)), 'no road on a bridge site in setup');
      const e = spots.find((x) => R.riverEdge(st, x)) ?? spots[0];
      if (R.riverEdge(st, e)) expect[d.player]++;
      E.apply(st, { t: 'place_road', e });
    }
  }
  eq(st.players.map((p) => p.gold), expect);
  ok(expect.every((g) => g >= 2));
});
test('no roads on bridge sites, not even with Road Building', () => {
  const st = blank();
  const s = innerSite(st);
  B(st, s.a, 0);
  ok(!E.roadSpots(st, 0).includes(s.e) && !E.roadSpots(st, 0, 'free').includes(s.e));
  setHand(st, 0, { wood: 1, brick: 1 });
  refuses(st, { t: 'build_road', e: s.e });
  st.players[0].dev = ['road_building'];
  E.apply(st, { t: 'play', card: 'road_building' });
  refuses(st, { t: 'place_road', e: s.e });
});
test('bridges: 2 brick + 1 wood, joined to your road or building, +3 gold, 0 VP, at most 3', () => {
  const st = blank();
  const s = innerSite(st);
  B(st, s.a, 0);
  refuses(st, { t: 'build_bridge', e: s.e }, 'cannot afford');
  setHand(st, 0, { brick: 6, wood: 3 });
  const outer = st.layout.bridgeSites.find((x) => x !== s.e && !T(st).edges[x].hexes.every((h) => st.layout.riverHexes.includes(h)));
  refuses(st, { t: 'build_bridge', e: outer }, 'not connected');
  refuses(st, { t: 'build_bridge', e: T(st).verts[s.a].edges.find((x) => !st.layout.bridgeSites.includes(x)) }, 'not a bridge site');
  ok(E.actions(st).some((a) => a.t === 'build_bridge' && a.e === s.e));
  const vp = E.vp(st, 0);
  E.apply(st, { t: 'build_bridge', e: s.e });
  eq([st.bridges[s.e], st.players[0].gold, E.handSize(st, 0), E.pieces(st, 0).bridges, E.roadOwner(st, s.e)], [0, 3, 6, 2, 0]);
  eq(E.vp(st, 0), vp + 1 + 2, '0 VP for the bridge, but Wealthiest instead of Poor');
  refuses(st, { t: 'build_bridge', e: s.e }, 'taken');
  // the bridge connects a road beyond it
  ok(E.roadSpots(st, 0).some((e) => T(st).verts[s.b].edges.includes(e)));
  // limit of 3
  st.bridges[st.layout.bridgeSites.find((x) => x !== s.e)] = 0;
  const third = st.layout.bridgeSites.filter((x) => st.bridges[x] == null);
  st.bridges[third[0]] = 0;
  eq(E.pieces(st, 0).bridges, 0);
  ok(!E.actions(st).some((a) => a.t === 'build_bridge'));
});
test('a bridge may not be built past a rival settlement', () => {
  const st = blank();
  const s = innerSite(st);
  const u = T(st).verts[s.a].edges.find((x) => !st.layout.bridgeSites.includes(x));
  const w = other(st, u, s.a);
  st.roads[u] = 0;
  B(st, w, 0);
  B(st, s.a, 1);
  setHand(st, 0, { brick: 2, wood: 1 });
  refuses(st, { t: 'build_bridge', e: s.e });
  st.buildings[s.a] = null;
  E.apply(st, { t: 'build_bridge', e: s.e });
});
test('bridges count as roads for Longest Route', () => {
  const st = blank();
  const s = innerSite(st);
  // walk 2 roads before and 2 after the bridge
  const ext = (v, avoid) => { const e = T(st).verts[v].edges.find((x) => x !== avoid && !st.layout.bridgeSites.includes(x) && st.roads[x] == null && E.roadEdgeOk(st, x)); return { e, v: other(st, e, v) }; };
  const a1 = ext(s.a, s.e), a2 = ext(a1.v, a1.e), b1 = ext(s.b, s.e), b2 = ext(b1.v, b1.e);
  for (const x of [a1, a2, b1, b2]) st.roads[x.e] = 1;
  B(st, a2.v, 1);
  setHand(st, 1, { brick: 2, wood: 1 });
  st.cur = 1;
  E.apply(st, { t: 'build_bridge', e: s.e });
  eq([st.roadLen[1], st.longestRoute], [5, 1]);
});
test('gold in play: +1 for a river road built later (free roads too), none for a city', () => {
  const st = blank();
  const s = innerSite(st);
  B(st, s.a, 0);
  const re = T(st).verts[s.a].edges.filter((x) => !st.layout.bridgeSites.includes(x) && R.riverEdge(st, x));
  ok(re.length >= 2);
  setHand(st, 0, { wood: 1, brick: 1, wheat: 2, ore: 3 });
  E.apply(st, { t: 'build_road', e: re[0] });
  eq(st.players[0].gold, 1);
  st.players[0].dev = ['road_building'];
  E.apply(st, { t: 'play', card: 'road_building' });
  E.apply(st, { t: 'place_road', e: re[1] });
  E.apply(st, { t: 'skip' });
  eq(st.players[0].gold, 2);
  E.apply(st, { t: 'build_city', v: s.a });
  eq(st.players[0].gold, 2, 'a city is not a new settlement');
});
test('gold in play: +1 for a settlement built on a river-tile corner', () => {
  const st = blank();
  const s = innerSite(st);
  const u = T(st).verts[s.a].edges.find((x) => !st.layout.bridgeSites.includes(x));
  const w = other(st, u, s.a);
  const u2 = T(st).verts[w].edges.find((x) => x !== u && E.roadEdgeOk(st, x) && !st.layout.bridgeSites.includes(x));
  st.roads[u] = 0; st.roads[u2] = 0;
  B(st, other(st, u2, w), 0);
  setHand(st, 0, { wood: 1, brick: 1, wool: 1, wheat: 1 });
  E.apply(st, { t: 'build_settlement', v: s.a });
  eq(st.players[0].gold, 1);
});
test('the hex with the 12 also produces on a 2', () => {
  const st = preroll(blank());
  const h = st.layout.twelve;
  B(st, T(st).hexes[h].v[0], 1, 'city');
  roll(st, 2);
  const res = TB.TERRAIN[st.hexes[h].terrain].res;
  eq(st.players[1].hand[res], 2);
});
test('coins: buy gold at your bank rate, 2 gold for a resource at most twice a turn, gold is public and never stolen', () => {
  const st = blank();
  setHand(st, 0, { ore: 4 });
  E.apply(st, { t: 'buy_gold', give: 'ore' });
  st.players[0].gold = 6;
  for (let i = 0; i < 2; i++) E.apply(st, { t: 'gold_for_resource', get: 'wool' });
  refuses(st, { t: 'gold_for_resource', get: 'wool' });
  eq(E.viewFor(st, 1).players[0].gold, 2);
});
test('without Catan for Two, Robber Flees takes the robber off the board (there is no desert)', () => {
  const st = preroll(blank({ variants: { events: true } }));
  st.eventDeck.unshift({ num: 4, ev: 'robber_flees' });
  E.apply(st, { t: 'roll' });
  eq(st.robber, -1);
});

console.log('Rivers of Catan + Catan for Two');
test('two players: a settlement on a swamp gives 2 extra trade tokens and still 1 gold', () => {
  const st = blank({ variants: { two: true } });
  const sw = st.layout.swamps[0];
  const free = (x) => !st.buildings[x] && !T(st).verts[x].adj.some((u) => st.buildings[u]);
  const v = T(st).hexes[sw].v.find((x) => free(x) && T(st).verts[x].edges.some((y) => !st.layout.bridgeSites.includes(y) && E.roadEdgeOk(st, y)));
  const coast = T(st).verts[v].hexes.some((h) => st.hexes[h].terrain === 'sea') ? 1 : 0;
  const e = T(st).verts[v].edges.find((x) => !st.layout.bridgeSites.includes(x) && E.roadEdgeOk(st, x));
  const w = other(st, e, v);
  st.roads[e] = 0;
  st.roads[T(st).verts[w].edges.find((x) => x !== e && !st.layout.bridgeSites.includes(x) && E.roadEdgeOk(st, x))] = 0;
  setHand(st, 0, { wood: 1, brick: 1, wool: 1, wheat: 1 });
  const tk = st.players[0].tradeTokens;
  E.apply(st, { t: 'build_settlement', v });
  eq([st.players[0].tradeTokens - tk, st.players[0].gold], [2 + coast, 1]);
});
test('two players: the Move Robber token action and Robber Flees send the robber to a swamp', () => {
  const st = blank({ variants: { two: true } });
  ok(!E.actions(st).some((a) => a.t === 'spend_tokens' && a.what === 'move_robber'), 'already on a swamp');
  st.robber = st.layout.rivers[0][0];
  E.apply(st, { t: 'spend_tokens', what: 'move_robber' });
  eq(st.robber, st.layout.swamps[0]);
  const ev = preroll(blank({ variants: { two: true, events: true } }));
  ev.robber = ev.layout.rivers[1][0];
  ev.eventDeck.unshift({ num: 4, ev: 'robber_flees' });
  E.apply(ev, { t: 'roll' });
  ok(ev.layout.swamps.includes(ev.robber));
});
test('two players: a bridge is not a road, so it builds no neutral road; neutrals earn no gold', () => {
  const st = blank({ variants: { two: true } });
  const s = innerSite(st);
  B(st, s.a, 0);
  setHand(st, 0, { brick: 2, wood: 1 });
  E.apply(st, { t: 'build_bridge', e: s.e });
  eq(E.decision(st).type, 'main');
  eq(E.pieces(st, 2).bridges, 0);
  eq(items(st, 2), []);
});

console.log('Rivers of Catan with 5 and 6 players');
const seatsOf = (n) => ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal'].slice(0, n).map((nm, i) => ({ name: nm, color: 'c' + i }));
const big = (n, opts) => blank(Object.assign({ players: seatsOf(n) }, opts || {}));
test('set-up 5-6: three rivers, 10 bridge sites, 3 bridges each, coins, the 2 stays off the 12, robber on a swamp', () => {
  for (const n of [5, 6]) {
    const st = E.newGame({ seed: 4, scenario: 'rivers', players: seatsOf(n) });
    eq([st.coins, st.layout.rivers.length, st.layout.bridgeSites.length, E.pieces(st, n - 1).bridges, st.target, st.devDeck.length], [true, 3, 10, 3, 10, 34]);
    eq(st.players.map((p) => p.gold), new Array(n).fill(0));
    ok(st.layout.swamps.includes(st.robber));
    ok(!st.hexes.some((h) => h.nums), 'the 2 is not moved onto the 12');
  }
});
test('the new river (mountains, pasture, pasture) has bridge sites and pays gold like the others', () => {
  const st = big(5);
  const r3 = st.layout.rivers[2];
  eq(r3.map((h) => st.hexes[h].terrain), ['mountains', 'pasture', 'pasture']);
  const e = T(st).sharedEdge(r3[0], r3[1]);
  ok(st.layout.bridgeSites.includes(e));
  const a = T(st).edges[e].a;
  B(st, a, 0);
  setHand(st, 0, { brick: 2, wood: 1 });
  ok(E.actions(st).some((x) => x.t === 'build_bridge' && x.e === e));
  E.apply(st, { t: 'build_bridge', e });
  eq([st.bridges[e], st.players[0].gold], [0, 3]);
  // a settlement on any river tile earns 1 gold
  const v = T(st).hexes[r3[2]].v.find((x) => !st.buildings[x] && !T(st).verts[x].adj.some((u) => st.buildings[u]) && E.vertexOk(st, x));
  const road = T(st).verts[v].edges.find((x) => E.roadEdgeOk(st, x) && !st.layout.bridgeSites.includes(x));
  st.roads[road] = 0;
  setHand(st, 0, { wood: 1, brick: 1, wool: 1, wheat: 1 });
  E.apply(st, { t: 'build_settlement', v });
  eq(st.players[0].gold, 4);
});
test('player 2 buys resources with coins, trades resources for gold and builds bridges in their part', () => {
  for (const n of [5, 6]) {
    const st = big(n);
    const p2 = E.second(st);
    st.players[p2].gold = 5;
    const { e, a } = innerSite(st);
    B(st, a, p2);
    setHand(st, p2, { brick: 2, wood: 5 });
    E.apply(st, { t: 'end_turn' });
    eq(E.decision(st), { type: 'main', player: p2, paired: true });
    E.apply(st, { t: 'gold_for_resource', get: 'ore' });
    E.apply(st, { t: 'gold_for_resource', get: 'ore' });
    refuses(st, { t: 'gold_for_resource', get: 'ore' }, 'twice per part');
    E.apply(st, { t: 'buy_gold', give: 'wood' });
    E.apply(st, { t: 'build_bridge', e });
    eq([st.players[p2].gold, st.players[p2].hand.ore, st.bridges[e]], [1 + 1 + 3, 2, p2]);
    refuses(st, { t: 'offer_trade', to: (p2 + 1) % n, give: { gold: 1 }, get: { ore: 1 } });
  }
});
test('Wealthiest and Poor are counted over all six seats', () => {
  const st = big(6);
  st.players.forEach((pl, i) => { pl.gold = [3, 1, 1, 5, 2, 1][i]; });
  eq([0, 1, 3].map((p) => items(st, p)), [[], ['poor:-2'], ['wealthiest:1']]);
});

console.log('Rivers of Catan with 7 and 8 players');
test('set-up 7-8: four rivers, 14 bridge sites, 3 bridges each, coins, the 2 stays off the 12, robber on a swamp, 43 cards', () => {
  for (const n of [7, 8]) {
    const st = E.newGame({ seed: 4, scenario: 'rivers', players: seatsOf(n) });
    eq([st.coins, st.layout.rivers.length, st.layout.bridgeSites.length, E.pieces(st, n - 1).bridges, st.target, st.devDeck.length], [true, 4, 14, 3, 10, 43]);
    eq(st.players.map((p) => p.gold), new Array(n).fill(0));
    ok(st.layout.swamps.includes(st.robber));
    ok(!st.hexes.some((h) => h.nums), 'the 2 is not moved onto the 12');
  }
});
test('the fourth river (mountains, hills, fields, pasture) has bridge sites and pays gold like the others', () => {
  const st = big(7);
  const r4 = st.layout.rivers[3];
  eq(r4.map((h) => st.hexes[h].terrain), ['mountains', 'hills', 'fields', 'pasture']);
  const e = T(st).sharedEdge(r4[1], r4[2]);
  ok(st.layout.bridgeSites.includes(e));
  B(st, T(st).edges[e].a, 0);
  setHand(st, 0, { brick: 2, wood: 1 });
  E.apply(st, { t: 'build_bridge', e });
  eq([st.bridges[e], st.players[0].gold], [0, 3]);
});
test('player 2 (four seats on) buys with coins and builds bridges in their part with 7 and 8', () => {
  for (const n of [7, 8]) {
    const st = big(n);
    const p2 = E.second(st);
    eq(p2, 4);
    st.players[p2].gold = 5;
    const { e, a } = innerSite(st);
    B(st, a, p2);
    setHand(st, p2, { brick: 2, wood: 5 });
    E.apply(st, { t: 'end_turn' });
    eq(E.decision(st), { type: 'main', player: p2, paired: true });
    E.apply(st, { t: 'gold_for_resource', get: 'ore' });
    E.apply(st, { t: 'buy_gold', give: 'wood' });
    E.apply(st, { t: 'build_bridge', e });
    eq([st.players[p2].gold, st.bridges[e]], [3 + 1 + 3, p2]);
  }
});
test('Wealthiest and Poor are counted over all eight seats', () => {
  const st = big(8);
  st.players.forEach((pl, i) => { pl.gold = [3, 1, 1, 2, 2, 1, 6, 2][i]; });
  eq([0, 1, 6].map((p) => items(st, p)), [[], ['poor:-2'], ['wealthiest:1']]);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
