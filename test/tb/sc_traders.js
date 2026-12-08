// Traders & Barbarians: rules tests for the "Traders & Barbarians" scenario module (src/tb/core/sc_traders.js),
// alone and combined with the variants (event cards, Catan for Two, friendly robber, ports).
// Usage: node test/tb/sc_traders.js
const TB = require('./load.js');
const E = TB.E;
const { RES } = TB;
const M = TB.SC.traders;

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
const game = (o) => E.newGame(Object.assign({ seed: 7, first: 0, scenario: 'traders' }, o || {}));
function blank(o) {
  const st = game(o);
  st.phase = 'main'; st.turn = 10; st.cur = 0; st.dice = { a: 1, b: 2 };
  st.setup.i = st.setup.order.length; st.setup.stage = 'building';
  for (const pl of st.players) pl.wagon.v = -1;
  return st;
}
const preroll = (st) => { st.phase = 'preroll'; st.dice = null; return st; };
const T = (st) => E.topo(st);
const B = (st, v, p, type) => { st.buildings[v] = { p, type: type || 'settlement' }; };
function setHand(st, p, cards) {
  for (const r of RES) { const n = cards[r] || 0; st.supply[r] += st.players[p].hand[r] - n; st.players[p].hand[r] = n; }
}
const hand = (st, p) => { const o = {}; for (const r of RES) if (st.players[p].hand[r]) o[r] = st.players[p].hand[r]; return o; };
const otherEnd = (st, e, v) => (T(st).edges[e].a === v ? T(st).edges[e].b : T(st).edges[e].a);
const quarry = (st) => st.layout.plazas.find((p) => p.hex === st.layout.commodity.quarry);
/* the wagon of p on vertex v with the end-of-turn decision waiting */
function wagonAt(st, p, v, o) {
  st.players[p].wagon.v = v;
  Object.assign(st.players[p].wagon, o || {});
  E.apply(st, { t: 'end_turn' });
  eq(E.decision(st).type, 'wagon');
  return E.decision(st);
}
/* a plain inner corner and its land sides (no barbarian, no X, not a path) */
function innerCorner(st, avoid) {
  for (const v of T(st).verts) {
    if (v.plaza != null || v.hexes.some((h) => !E.isLand(st, h) || st.hexes[h].terrain in { quarry: 1, glassworks: 1, ccastle: 1 })) continue;
    if (v.edges.some((e) => st.barbarians.includes(e))) continue;
    if (avoid && avoid.includes(v.id)) continue;
    return v;
  }
  throw new Error('no inner corner');
}

console.log('Traders & Barbarians');
test('config: target 13, 5 gold each, no robber, no Longest Route, Largest Army on, 25-card deck, 3 barbarians', () => {
  const st = game();
  eq([st.target, st.coins, st.robber, st.devDeck.length], [13, true, -1, 25]);
  eq(st.players.map((p) => p.gold), [5, 5, 5, 5]);
  eq([M.longestRoute, M.largestArmy, M.robber], [false, undefined, false]);
  eq(st.barbarians, st.layout.barbarianStarts);
  for (const k of ['quarry', 'glassworks', 'ccastle']) eq(st.stacks[k].slice().sort(), TB.stackList(k).sort());
  eq(st.players.map((p) => [p.wagon.level, p.wagon.cargo, p.delivered]), [[1, null, 0], [1, null, 0], [1, null, 0], [1, null, 0]]);
  eq(game({ variants: { ports: true } }).target, 14);
});
test('setup: second placement is a city and the wagon starts on its corner; no plaza or dead-end corners', () => {
  const st = game();
  const plazas = st.layout.plazas.map((p) => p.v);
  let guard = 0;
  while (st.phase === 'setup' && guard++ < 40) {
    const d = E.decision(st);
    if (d.type === 'setup_building') {
      const spots = E.setupSpots(st);
      ok(!spots.some((v) => plazas.includes(v)), 'no settlement on a plaza');
      for (const v of spots) ok(T(st).verts[v].edges.some((e) => E.roadEdgeOk(st, e) && !st.layout.xEdges.includes(e)), 'a road can be laid');
      E.apply(st, { t: 'place_building', v: spots[0] });
      if (d.round === 2) eq(st.players[d.player].wagon.v, spots[0]);
    } else {
      for (const e of E.setupRoadSpots(st)) ok(!st.layout.xEdges.includes(e));
      E.apply(st, { t: 'place_road', e: E.setupRoadSpots(st)[0] });
    }
  }
  for (const pl of st.players) ok(st.buildings[pl.wagon.v] && st.buildings[pl.wagon.v].type === 'city' && st.buildings[pl.wagon.v].p === pl.id);
});
test('roads: on interior paths and barbarian sides, never on X sides', () => {
  const st = blank();
  const q = quarry(st);
  const corner = otherEnd(st, q.paths[0], q.v);
  B(st, corner, 0);
  ok(E.roadSpots(st, 0).includes(q.paths[0]), 'a path is a road site');
  for (const x of st.layout.xEdges) ok(!E.roadSpots(st, 0).includes(x));
  const x = st.layout.xEdges.find((e) => T(st).edges[e].hexes.includes(q.hex));
  const xv = T(st).edges[x].a;
  st.buildings[corner] = null;
  B(st, xv, 0);
  ok(!E.roadSpots(st, 0).includes(x));
  const bv = T(st).edges[st.barbarians[0]].a;
  st.buildings[xv] = null;
  B(st, bv, 0);
  ok(E.roadSpots(st, 0).includes(st.barbarians[0]), 'a barbarian side takes a road');
});
test('2 and 12 are rolled again', () => {
  const st = preroll(blank());
  E.apply(st, { t: 'roll', fixed: [[1, 1], [6, 6], [2, 3]] });
  eq([st.rolls[2], st.rolls[12], st.rolls[5]], [0, 0, 1]);
});
test('a 7: discard, then move a barbarian to a free side; on a road, steal from its owner', () => {
  const st = preroll(blank());
  setHand(st, 1, { ore: 3 }); setHand(st, 2, { wood: 9 });
  const v = innerCorner(st);
  const e = v.edges[0];
  st.roads[e] = 1;
  E.apply(st, { t: 'roll', fixed: [3, 4] });
  eq(E.decision(st).type, 'discard');
  E.apply(st, { t: 'discard', cards: { wood: 4 } });
  eq(E.decision(st), { type: 'move_barbarian', player: 0, reason: 'seven' });
  refuses(st, { t: 'move_barbarian', from: st.barbarians[0], to: st.barbarians[1] }, 'occupied');
  refuses(st, { t: 'move_barbarian', from: e, to: st.barbarians[1] }, 'no barbarian there');
  const from = st.barbarians[1];
  E.apply(st, { t: 'move_barbarian', from, to: e });
  eq(st.barbarians[1], e);
  eq([hand(st, 0), hand(st, 1)], [{ ore: 1 }, { ore: 2 }]);
});
test('Knight card: move a barbarian (steal on a road), counts toward Largest Army', () => {
  const st = blank();
  st.players[0].dev = ['knight'];
  st.players[0].knights = 2; st.players[0].played = ['knight', 'knight'];
  st.devDeck.splice(st.devDeck.indexOf('knight'), 1); st.devDeck.splice(st.devDeck.indexOf('knight'), 1); st.devDeck.splice(st.devDeck.indexOf('knight'), 1);
  const v = innerCorner(st);
  st.roads[v.edges[0]] = 0;
  E.apply(st, { t: 'play', card: 'knight' });
  eq(E.decision(st), { type: 'move_barbarian', player: 0, reason: 'knight' });
  E.apply(st, { t: 'move_barbarian', from: st.barbarians[2], to: v.edges[0] });
  eq([st.largestArmy, E.vp(st, 0), hand(st, 0)], [0, 2, {}], 'own road: nothing to steal');
});
test('wagon upgrades: costs per column, level 5 is worth 1 point', () => {
  const st = blank();
  refuses(st, { t: 'upgrade_wagon' }, 'unaffordable');
  ok(!E.actions(st).some((a) => a.t === 'upgrade_wagon'));
  setHand(st, 0, { wood: 6, wool: 4, ore: 4 });
  for (let i = 0; i < 4; i++) E.apply(st, { t: 'upgrade_wagon' });
  eq([st.players[0].wagon.level, hand(st, 0)], [5, {}]);
  eq(E.vpBreakdown(st, 0).items, [{ id: 'wagon', label: 'Fully upgraded wagon', vp: 1 }]);
  setHand(st, 0, { wood: 6, wool: 4, ore: 4 });
  refuses(st, { t: 'upgrade_wagon' }, 'fully upgraded');
});
test('wagon movement costs: 2 plain, 1 own road, 1 + 1 gold to the owner on a rival road, +2 with a barbarian', () => {
  const st = blank();
  const v = innerCorner(st);
  const [a, b, c] = v.edges;
  st.roads[a] = 0; st.roads[b] = 1;
  eq([M.stepCost(st, 0, a).mp, M.stepCost(st, 0, b).mp, M.stepCost(st, 0, b).gold, M.stepCost(st, 0, c).mp], [1, 1, 1, 2]);
  st.barbarians[0] = c;
  eq(M.stepCost(st, 0, c).mp, 4);
  st.barbarians[0] = st.layout.barbarianStarts[0];
  const d = wagonAt(st, 0, v.id);
  eq(d.mp, 4);
  E.apply(st, { t: 'wagon_step', e: b });
  eq([st.players[0].gold, st.players[1].gold, E.decision(st).mp, st.players[0].wagon.v], [4, 6, 3, otherEnd(st, b, v.id)]);
  E.apply(st, { t: 'wagon_step', e: b });
  E.apply(st, { t: 'wagon_step', e: c });
  eq(E.decision(st).mp, 0);
  refuses(st, { t: 'wagon_step', e: a }, 'out of movement points');
  E.apply(st, { t: 'wagon_stop' });
  eq([st.cur, st.players[0].wagon.v], [1, otherEnd(st, c, v.id)]);
});
test('wagon: 1 wheat for +2 MP once per move; a rival road needs gold; only sides at the wagon\'s corner', () => {
  const st = blank();
  const v = innerCorner(st);
  const [a, b] = v.edges;
  st.roads[b] = 1;
  st.players[0].gold = 0;
  setHand(st, 0, { wheat: 2 });
  wagonAt(st, 0, v.id);
  refuses(st, { t: 'wagon_step', e: b }, 'no gold');
  ok(!E.actions(st).some((x) => x.e === b));
  const far = T(st).edges.find((ed) => ed.a !== v.id && ed.b !== v.id && E.roadEdgeOk(st, ed.id)).id;
  refuses(st, { t: 'wagon_step', e: far });
  E.apply(st, { t: 'wagon_wheat' });
  eq([E.decision(st).mp, hand(st, 0)], [6, { wheat: 1 }]);
  refuses(st, { t: 'wagon_wheat' }, 'once per move');
  ok(!E.actions(st).some((x) => x.t === 'wagon_wheat'));
  E.apply(st, { t: 'wagon_step', e: a });
  eq(E.decision(st).mp, 4);
});
test('entering a plaza ends the move: deliver a wanted commodity (1 point + gold by column), then draw', () => {
  const st = blank();
  const q = quarry(st);
  const corner = otherEnd(st, q.paths[0], q.v);
  st.stacks.quarry = ['marble', 'sand'];
  const d = wagonAt(st, 0, corner, { cargo: 'tools', level: 3 });
  eq(d.mp, 6);
  E.apply(st, { t: 'wagon_step', e: q.paths[0] });
  eq(E.decision(st), { type: 'deliver', player: 0, hex: q.hex, key: 'quarry' });
  E.apply(st, { t: 'deliver', yes: true });
  const pl = st.players[0];
  eq([pl.delivered, pl.gold, pl.wagon.cargo, st.stacks.quarry, pl.wagon.v], [1, 8, 'marble', ['sand'], q.v]);
  eq(E.vpBreakdown(st, 0).items, [{ id: 'commodities', label: 'Commodities delivered', vp: 1 }]);
  eq(st.cur, 1, 'movement ended at the plaza');
});
test('plaza: keeping the commodity draws nothing; an unwanted one stays; an empty wagon draws', () => {
  const st = blank();
  const q = quarry(st);
  const corner = otherEnd(st, q.paths[0], q.v);
  st.stacks.quarry = ['marble', 'sand'];
  wagonAt(st, 0, corner, { cargo: 'tools' });
  E.apply(st, { t: 'wagon_step', e: q.paths[0] });
  E.apply(st, { t: 'deliver', yes: false });
  eq([st.players[0].wagon.cargo, st.players[0].delivered, st.stacks.quarry.length], ['tools', 0, 2]);
  const s2 = blank();
  s2.stacks.quarry = ['marble', 'sand'];
  wagonAt(s2, 0, corner, { cargo: 'glass' });
  E.apply(s2, { t: 'wagon_step', e: q.paths[0] });
  eq([s2.players[0].wagon.cargo, s2.cur], ['glass', 1], 'the quarry does not want glass');
  const s3 = blank();
  s3.stacks.quarry = ['marble', 'sand'];
  wagonAt(s3, 0, corner);
  E.apply(s3, { t: 'wagon_step', e: q.paths[0] });
  eq([s3.players[0].wagon.cargo, s3.stacks.quarry], ['marble', ['sand']]);
});
test('Swift Journey: a second wagon move this turn (also out of a plaza)', () => {
  const st = blank();
  const q = quarry(st);
  const corner = otherEnd(st, q.paths[0], q.v);
  st.players[0].dev = ['swift_journey'];
  E.apply(st, { t: 'play', card: 'swift_journey' });
  wagonAt(st, 0, corner);
  E.apply(st, { t: 'wagon_step', e: q.paths[0] });
  eq(E.decision(st), { type: 'wagon', player: 0, mp: 4, move: 2, moves: 2, neutralPaid: 0, wheat: false });
  E.apply(st, { t: 'wagon_step', e: q.paths[1] });
  E.apply(st, { t: 'wagon_stop' });
  eq([st.cur, st.players[0].wagon.v], [1, otherEnd(st, q.paths[1], q.v)]);
});
test('wheat: once per wagon move, so a Swift Journey turn may feed the oxen twice (player aid: up to 2x per turn)', () => {
  const st = blank();
  const q = quarry(st);
  const corner = otherEnd(st, q.paths[0], q.v);
  setHand(st, 0, { wheat: 3 });
  st.players[0].dev = ['swift_journey'];
  E.apply(st, { t: 'play', card: 'swift_journey' });
  wagonAt(st, 0, corner);
  E.apply(st, { t: 'wagon_wheat' });
  eq([E.decision(st).mp, E.decision(st).wheat, hand(st, 0)], [6, true, { wheat: 2 }]);
  refuses(st, { t: 'wagon_wheat' }, 'once per move');
  E.apply(st, { t: 'wagon_step', e: q.paths[0] });
  eq([E.decision(st).move, E.decision(st).mp, E.decision(st).wheat], [2, 4, false]);
  ok(E.actions(st).some((x) => x.t === 'wagon_wheat'), 'the second move may use wheat too');
  E.apply(st, { t: 'wagon_wheat' });
  eq([E.decision(st).mp, hand(st, 0)], [6, { wheat: 1 }]);
  refuses(st, { t: 'wagon_wheat' }, 'max 2 per turn');
  ok(!E.actions(st).some((x) => x.t === 'wagon_wheat'));
  E.apply(st, { t: 'wagon_stop' });
  eq(st.cur, 1);
});
test('drive off: a die in the column\'s range moves the barbarian anywhere free (no steal); once per barbarian', () => {
  const st = blank();
  const be = st.barbarians[0];
  const v = T(st).edges[be].a;
  wagonAt(st, 0, v);
  ok(!E.actions(st).some((a) => a.t === 'drive_off'), 'level 1 cannot drive off');
  const s2 = blank();
  setHand(s2, 1, { ore: 3 });
  const free = innerCorner(s2).edges[0];
  s2.roads[free] = 1;
  s2.dieQueue = [6];
  wagonAt(s2, 0, v, { level: 2 });
  eq(E.actions(s2).filter((a) => a.t === 'drive_off'), [{ t: 'drive_off', e: be }]);
  E.apply(s2, { t: 'drive_off', e: be });
  eq(E.decision(s2), { type: 'move_barbarian', player: 0, reason: 'drive_off', from: be });
  refuses(s2, { t: 'move_barbarian', from: s2.barbarians[1], to: free }, 'that barbarian was not driven off');
  E.apply(s2, { t: 'move_barbarian', from: be, to: free });
  eq([s2.barbarians[0], hand(s2, 1), E.decision(s2).type], [free, { ore: 3 }, 'wagon']);
  const s3 = blank();
  s3.dieQueue = [5];
  wagonAt(s3, 0, v, { level: 2 });
  E.apply(s3, { t: 'drive_off', e: be });
  eq([s3.barbarians[0], E.decision(s3).type], [be, 'wagon'], 'a 5 is out of range in column 2');
  refuses(s3, { t: 'drive_off', e: be }, 'once per barbarian per turn');
});

console.log('Traders & Barbarians with event cards');
const evBlank = () => preroll(blank({ variants: { events: true } }));
test('Earthquake: a damaged road costs 2 MP; Robber Flees does nothing; Robber Attacks is this scenario\'s 7', () => {
  const st = blank({ variants: { events: true } });
  const v = innerCorner(st);
  st.roads[v.edges[0]] = 0; st.roads[v.edges[1]] = 1;
  st.damaged[v.edges[0]] = true; st.damaged[v.edges[1]] = true;
  eq([M.stepCost(st, 0, v.edges[0]).mp, M.stepCost(st, 0, v.edges[1]).mp, M.stepCost(st, 0, v.edges[1]).gold], [2, 2, 1]);
  const s2 = evBlank();
  const before = s2.barbarians.slice();
  s2.eventDeck.unshift({ num: 4, ev: 'robber_flees' });
  E.apply(s2, { t: 'roll' });
  eq([s2.barbarians, E.decision(s2).type], [before, 'main']);
  const s3 = evBlank();
  s3.eventDeck.unshift({ num: 7, ev: 'robber_attacks' });
  E.apply(s3, { t: 'roll' });
  eq(E.decision(s3), { type: 'move_barbarian', player: 0, reason: 'seven' });
});

console.log('Traders & Barbarians for two');
const twoBlank = () => blank({ variants: { two: true } });
test('a settlement on a commodity hex earns 1 more trade token (setup too)', () => {
  const st = game({ variants: { two: true } });
  const q = quarry(st);
  const v = otherEnd(st, q.paths[0], q.v);
  const before = st.players[0].tradeTokens;
  const coast = T(st).verts[v].hexes.some((h) => !E.isLand(st, h)) ? 1 : 0;
  E.apply(st, { t: 'place_building', v });
  eq(st.players[0].tradeTokens, before + 1 + coast);
});
test('the robber token action is replaced: give up your commodity to move a barbarian to a side with no road', () => {
  const st = twoBlank();
  ok(!E.actions(st).some((a) => a.t === 'spend_tokens' && a.what === 'move_robber'));
  refuses(st, { t: 'spend_tokens', what: 'move_robber' });
  ok(!E.actions(st).some((a) => a.t === 'commodity_barbarian'), 'no commodity carried');
  st.players[0].wagon.cargo = 'sand';
  const v = innerCorner(st);
  st.roads[v.edges[0]] = 1;
  refuses(st, { t: 'commodity_barbarian', from: st.barbarians[0], to: v.edges[0] }, 'a road is there');
  E.apply(st, { t: 'commodity_barbarian', from: st.barbarians[0], to: v.edges[1] });
  eq([st.barbarians[0], st.players[0].wagon.cargo, st.commoditySpent, st.players[0].tradeTokens], [v.edges[1], null, 1, 5]);
  st.players[0].wagon.cargo = 'sand';
  refuses(st, { t: 'commodity_barbarian', from: st.barbarians[1], to: v.edges[2] }, 'one token action per turn');
});
test('neutral roads: the gold goes half to the supply (rounded up), half to the opponent', () => {
  const st = twoBlank();
  const v = innerCorner(st);
  const path = [v.edges[0]];
  let u = otherEnd(st, v.edges[0], v.id);
  for (let i = 0; i < 2; i++) {
    const e = T(st).verts[u].edges.find((x) => !path.includes(x) && E.roadEdgeOk(st, x) && !st.barbarians.includes(x));
    path.push(e);
    u = otherEnd(st, e, u);
  }
  for (const e of path) st.roads[e] = 2;
  wagonAt(st, 0, v.id);
  let at = v.id;
  for (const e of path) { E.apply(st, { t: 'wagon_step', e }); at = otherEnd(st, e, at); }
  eq([st.players[0].gold, st.players[1].gold, st.players[0].wagon.v], [2, 6, at]);
});

console.log('random play');
test('every listed action is accepted and refused ones change nothing (all variants, two players)', () => {
  for (const variants of [{}, { events: true, ports: true, friendlyRobber: true }, { two: true, events: true }]) {
    const st = E.newGame({ seed: 78, scenario: 'traders', variants });
    const box = { rng: 4 };
    for (let n = 0; n < 2500 && st.phase !== 'over'; n++) {
      if (n % 20 === 0) {
        for (const a of E.actions(st)) {
          const r = E.tryApply(E.clone(st, false), a);
          ok(r.ok, 'listed ' + JSON.stringify(a) + ' refused: ' + r.error);
        }
        for (const a of [{ t: 'wagon_step', e: -1 }, { t: 'drive_off', e: 'x' }, { t: 'deliver', yes: 1 }, { t: 'move_barbarian', from: 1, to: 1 }, { t: 'upgrade_wagon', x: 1 }, { t: 'commodity_barbarian' }]) {
          if (E.tryApply(E.clone(st, false), a).ok) continue;
          refuses(st, a);
        }
      }
      E.apply(st, E.randomAction(st, box));
    }
    let tokens = st.commoditySpent;
    for (const k in st.stacks) tokens += st.stacks[k].length;
    for (const p of st.players) tokens += p.delivered + (p.wagon.cargo ? 1 : 0);
    eq(tokens, 36, 'commodity tokens are never created or lost');
  }
});
test('viewFor hides the stack order, keeps cargo, delivered counts and barbarians public', () => {
  const st = blank();
  st.players[1].wagon.cargo = 'glass';
  st.players[1].delivered = 2;
  const v = E.viewFor(st, 0);
  for (const k in st.stacks) eq(v.stacks[k], st.stacks[k].map(() => '?'));
  eq([v.players[1].wagon.cargo, v.players[1].delivered, v.barbarians], ['glass', 2, st.barbarians]);
  eq(st.stacks.quarry.length, 12);
  ok(st.stacks.quarry.every((c) => c !== '?'));
});

console.log('Traders & Barbarians with 5 and 6 players');
const seatsOf = (n) => ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal'].slice(0, n).map((nm, i) => ({ name: nm, color: 'c' + i }));
const big = (n, o) => blank(Object.assign({ players: seatsOf(n) }, o || {}));
const plazasOfKind = (st, k) => st.layout.commodityList.filter((c) => c.key === k).map((c) => st.layout.plazas.find((p) => p.hex === c.hex));
test('config 5-6: the 37-hex island, 18-token stacks shared by every hex of a kind, the 37-card deck, 3 barbarians, 5 gold each', () => {
  for (const n of [5, 6]) {
    const st = game({ players: seatsOf(n) });
    eq([st.target, st.coins, st.robber, st.devDeck.length, st.barbarians.length], [13, true, -1, 37, 3]);
    eq(st.players.map((p) => p.gold), new Array(n).fill(5));
    for (const k of ['quarry', 'glassworks', 'ccastle']) {
      eq(st.stacks[k].length, 18);
      eq(st.stacks[k].slice().sort(), TB.stackListBig(k).sort());
    }
    eq([plazasOfKind(st, 'quarry').length, plazasOfKind(st, 'glassworks').length, plazasOfKind(st, 'ccastle').length], [3, 3, 1]);
  }
});
test('5-6: 2 and 12 are not rolled again; those hexes produce', () => {
  const st = preroll(big(5));
  const h = st.hexes.findIndex((x) => x.num === 2);
  const v = T(st).hexes[h].v.find((x) => E.vertexOk(st, x) && !st.buildings[x]);
  B(st, v, 1, 'city');
  E.apply(st, { t: 'roll', fixed: [[1, 1], [2, 3]] });
  eq([st.rolls[2], st.rolls[5]], [1, 0]);
  const res = TB.TERRAIN[st.hexes[h].terrain].res;
  eq(st.players[1].hand[res], 2);
});
test('5-6 commodity hexes: the new ones take settlements on all six corners and roads on their coast sides; the old ones keep their X sides', () => {
  const st = big(6);
  const nw = st.layout.commodityList.find((c) => !c.old && c.key === 'quarry');
  const old = st.layout.commodityList.find((c) => c.old);
  const pzNew = st.layout.plazas.find((p) => p.hex === nw.hex);
  eq(pzNew.paths.length, 6);
  const coast = T(st).hexes[nw.hex].e.filter((e) => T(st).edges[e].hexes.some((h) => st.hexes[h].terrain === 'sea'));
  eq(coast.length, 3);
  for (const e of coast) ok(!st.layout.xEdges.includes(e), 'a new hex has no X sides');
  // a corner touching only the new hex and the sea takes a settlement
  const pure = T(st).hexes[nw.hex].v.find((v) => T(st).verts[v].hexes.every((h) => h === nw.hex || st.hexes[h].terrain === 'sea'));
  ok(pure != null && E.setupSpots(st).includes(pure), 'a coastal corner of a new hex is a building site');
  B(st, pure, 0);
  ok(coast.some((e) => E.roadSpots(st, 0).includes(e)), 'a road along its coast side');
  // the old hex: 4 paths, its X sides never take roads, its two sea-only corners are no sites
  const pzOld = st.layout.plazas.find((p) => p.hex === old.hex);
  eq(pzOld.paths.length, 4);
  const oldPure = T(st).hexes[old.hex].v.filter((v) => T(st).verts[v].hexes.every((h) => h === old.hex || st.hexes[h].terrain === 'sea'));
  eq(oldPure.length, 2);
  for (const v of oldPure) ok(!E.setupSpots(st).includes(v));
  ok(!E.setupSpots(st).includes(pzNew.v), 'never on a plaza');
});
test('5-6: a wagon delivers at any hex that wants the commodity and draws from that kind\'s one stack', () => {
  const st = big(5);
  const qs = plazasOfKind(st, 'quarry');
  for (const q of qs) {
    const s2 = big(5);
    const corner = otherEnd(s2, q.paths[0], q.v);
    s2.stacks.quarry = ['marble', 'sand'];
    wagonAt(s2, 0, corner, { cargo: 'tools', level: 2 });
    E.apply(s2, { t: 'wagon_step', e: q.paths[0] });
    eq(E.decision(s2), { type: 'deliver', player: 0, hex: q.hex, key: 'quarry' });
    E.apply(s2, { t: 'deliver', yes: true });
    eq([s2.players[0].delivered, s2.players[0].gold, s2.players[0].wagon.cargo, s2.stacks.quarry], [1, 7, 'marble', ['sand']]);
  }
});
test('player 2 upgrades and moves their wagon at the end of their part; Swift Journey works per part', () => {
  for (const n of [5, 6]) {
    const st = big(n);
    const p2 = E.second(st);
    const g = plazasOfKind(st, 'glassworks')[1];
    const corner = otherEnd(st, g.paths[0], g.v);
    st.players[p2].wagon.v = corner;
    st.players[p2].wagon.cargo = 'sand';
    setHand(st, p2, { wood: 1, wool: 1, ore: 1 });
    st.players[p2].dev = ['swift_journey'];
    E.apply(st, { t: 'end_turn' });   // player 1 has no wagon on the board here: straight on
    eq(E.decision(st), { type: 'main', player: p2, paired: true });
    E.apply(st, { t: 'upgrade_wagon' });
    E.apply(st, { t: 'play', card: 'swift_journey' });
    eq(st.players[p2].wagon.level, 2);
    E.apply(st, { t: 'end_turn' });
    const d = E.decision(st);
    eq([d.type, d.player, d.mp, d.moves], ['wagon', p2, 5, 2]);
    E.apply(st, { t: 'wagon_step', e: g.paths[0] });
    eq(E.decision(st).type, 'deliver');
    E.apply(st, { t: 'deliver', yes: true });
    eq(st.players[p2].delivered, 1);
    eq(E.decision(st).type, 'wagon', 'the Swift Journey move');
    E.apply(st, { t: 'wagon_stop' });
    eq([st.cur, st.p2, st.phase], [1, null, 'preroll']);
  }
});

console.log('Traders & Barbarians with 7 and 8 players');
test('config 7-8: the 52-hex island, 24-token stacks shared by every hex of a kind, the 46-card deck, 4 barbarians, 5 gold each', () => {
  for (const n of [7, 8]) {
    const st = game({ players: seatsOf(n) });
    eq([st.target, st.coins, st.robber, st.devDeck.length, st.barbarians.length], [13, true, -1, 46, 4]);
    eq(st.players.map((p) => p.gold), new Array(n).fill(5));
    for (const k of ['quarry', 'glassworks', 'ccastle']) {
      eq(st.stacks[k].length, 24);
      eq(st.stacks[k].slice().sort(), TB.stackListHuge(k).sort());
    }
    eq([plazasOfKind(st, 'quarry').length, plazasOfKind(st, 'glassworks').length, plazasOfKind(st, 'ccastle').length], [3, 3, 2]);
    eq(new Set(st.barbarians).size, 4);
  }
});
test('7-8: 2 and 12 are not rolled again; a wagon delivers marble at either castle', () => {
  const st = preroll(big(7));
  E.apply(st, { t: 'roll', fixed: [[6, 6], [2, 3]] });
  eq([st.rolls[12], st.rolls[5]], [1, 0]);
  for (const c of plazasOfKind(big(7), 'ccastle')) {
    const s2 = big(7);
    const corner = otherEnd(s2, c.paths[2], c.v);
    s2.stacks.ccastle = ['tools', 'sand'];
    wagonAt(s2, 0, corner, { cargo: 'marble', level: 3 });
    E.apply(s2, { t: 'wagon_step', e: c.paths[2] });
    eq(E.decision(s2), { type: 'deliver', player: 0, hex: c.hex, key: 'ccastle' });
    E.apply(s2, { t: 'deliver', yes: true });
    eq([s2.players[0].delivered, s2.players[0].wagon.cargo, s2.stacks.ccastle], [1, 'tools', ['sand']]);
  }
});
test('7-8: a knight moves any of the four barbarians', () => {
  const st = big(8);
  st.players[0].dev = ['knight'];
  E.apply(st, { t: 'play', card: 'knight' });
  const froms = new Set(E.actions(st).filter((a) => a.t === 'move_barbarian').map((a) => a.from));
  eq(froms.size, 4);
});
test('player 2 (four seats on) upgrades and moves their wagon at the end of their part with 7 and 8', () => {
  for (const n of [7, 8]) {
    const st = big(n);
    const p2 = E.second(st);
    eq(p2, 4);
    const g = plazasOfKind(st, 'glassworks')[2];
    const corner = otherEnd(st, g.paths[0], g.v);
    st.players[p2].wagon.v = corner;
    st.players[p2].wagon.cargo = 'sand';
    setHand(st, p2, { wood: 1, wool: 1, ore: 1 });
    E.apply(st, { t: 'end_turn' });
    eq(E.decision(st), { type: 'main', player: p2, paired: true });
    E.apply(st, { t: 'upgrade_wagon' });
    E.apply(st, { t: 'end_turn' });
    eq([E.decision(st).type, E.decision(st).player, E.decision(st).mp], ['wagon', p2, 5]);
    E.apply(st, { t: 'wagon_step', e: g.paths[0] });
    E.apply(st, { t: 'deliver', yes: true });
    eq(st.players[p2].delivered, 1);
    eq([st.cur, st.p2, st.phase], [1, null, 'preroll']);
  }
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
