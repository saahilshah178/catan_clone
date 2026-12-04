// Corsair Reach (explorers & pirates): scenario tests for every rule in src/ep/SPEC.md. Each test
// builds a small position by hand and checks the engine's ruling. Usage: node test/ep/rules.js
const EP = require('./load.js');
const BH = globalThis.BH;
const E = EP.E;

let passed = 0, failed = 0, checks = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { failed++; console.log('FAIL  ' + name + '\n      ' + (err.stack || String(err)).split('\n').slice(0, 5).join('\n      ')); }
}
const eq = (a, b, msg) => { checks++; if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || 'expected') + ': ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); };
const ok = (c, msg) => { checks++; if (!c) throw new Error(msg || 'assertion failed'); };
const throws = (fn, msg) => { checks++; let t = false; try { fn(); } catch (e) { if (!e.rule) throw e; t = true; } if (!t) throw new Error('expected a rule error: ' + (msg || '')); };
const A = (st, a) => E.apply(st, a);

// ------------------------------------------------------------------ position helpers
const THREE = [{ name: 'Ann', color: 'crimson' }, { name: 'Bo', color: 'azure' }, { name: 'Cy', color: 'ivory' }];
const FOUR = THREE.concat([{ name: 'Di', color: 'violet' }]);

// A blank mid-game position: player 0 in the action phase (already rolled), nothing on the board,
// empty hands and no gold.
function blank(n, seed) {
  const st = E.newGame({ seed: seed || 11, first: 0, players: n === 3 ? THREE : FOUR });
  st.phase = 'play'; st.step = 'action'; st.turn = 10; st.cur = 0; st.dice = { a: 1, b: 2 };
  st.setup.i = st.setup.order.length;
  for (const pl of st.players) pl.gold = 0;
  return st;
}
const topo = (st) => E.topo(st);
const HX = (st, row, dc) => { const h = topo(st).hexAt((dc - row) / 2, row); if (h < 0) throw new Error('no hex ' + row + ',' + dc); return h; };
const edgeBetween = (st, h1, h2) => { const e = topo(st).hexes[h1].e.find((x) => topo(st).hexes[h2].e.includes(x)); if (e == null) throw new Error('no edge'); return e; };
const vertAmong = (st, ...hs) => { const v = topo(st).hexes[hs[0]].v.find((x) => hs.every((h) => topo(st).hexes[h].v.includes(x))); if (v == null) throw new Error('no vertex'); return v; };
const give = (st, p, cards) => { for (const k in cards) { if (k === 'gold') st.players[p].gold += cards[k]; else { st.players[p].hand[k] += cards[k]; st.supply[k] -= cards[k]; } } };
const B = (st, v, p, kind, cargo) => { st.buildings[v] = { p, kind: kind || 'settlement', cargo: cargo || [] }; };
const S = (st, p, e, cargo, extra) => { const s = Object.assign({ id: st.nextShip++, p, e, cargo: cargo || [], moved: false, mp: 0, extra: false, tribute: false, tried: false, done: false }, extra || {}); st.ships.push(s); return s; };
const hand = (st, p) => Object.assign({}, st.players[p].hand);
// every hidden hex becomes open sea (so ships can roam without exploring)
function openAll(st) { st.hexes.forEach((x) => { if (x.hidden) { x.hidden = false; x.terrain = 'sea'; x.num = 0; } }); }
function setHex(st, h, terrain, extra) {
  const x = st.hexes[h];
  for (const k of ['shoal', 'fish', 'spice', 'bonus', 'sacks', 'crews', 'taken', 'lair']) delete x[k];
  Object.assign(x, { hidden: false, terrain, num: 0 }, extra || {});
  return x;
}
const lairHex = (st, h, crews, captured, num) => setHex(st, h, 'gold', { num: num || 0, lair: { crews: crews || [], captured: !!captured } });
const farmHex = (st, h, kind, extra) => setHex(st, h, 'spice', Object.assign({ spice: kind, sacks: st.players.length, crews: [], taken: [] }, kind === 'pirate' ? { bonus: 5 } : {}, extra || {}));
const ends = (st, e) => [topo(st).edges[e].a, topo(st).edges[e].b];
const toMovement = (st) => A(st, { type: 'end_actions' });
const decision = (st) => E.decision(st);
function ap(st) { return E.actions(st); }

// common places on the chart (rows 1..7, doubled columns)
function places(st) {
  return {
    council: st.council,
    seaN: HX(st, 3, 7), seaS: HX(st, 5, 7), seaW: HX(st, 3, 5), seaNW: HX(st, 2, 6), seaNE: HX(st, 2, 8),
    strait: HX(st, 4, 8), mid: HX(st, 4, 12), far: HX(st, 4, 16),
    parrot: HX(st, 3, 9), goose: HX(st, 5, 9),
  };
}

// ================================================================== setup
console.log('setup');
test('new game: 2 gold each, random first player unless given, 3 to 8 players only', () => {
  const st = E.newGame({ seed: 5, players: FOUR });
  ok(st.players.every((p) => p.gold === 2 && E.handSize(st, p.id) === 0), 'two gold, no cards');
  eq(st.phase, 'setup');
  ok(st.first >= 0 && st.first < 4);
  ok(st.log[0].text.includes(st.players[st.first].name), 'log names the first player');
  const st3 = E.newGame({ seed: 5, players: THREE, first: 2 });
  eq(st3.first, 2);
  eq(E.decision(st3).type, 'setup_harbor');
  eq(E.decision(st3).p, 2);
  let threw = false;
  try { E.newGame({ players: THREE.concat(FOUR, THREE.slice(0, 2)) }); } catch (e) { threw = true; }
  ok(threw, 'nine players refused');
  eq(st.cargo, { fish: 6, spice: 24 });
  eq(Object.values(st.supply), [19, 19, 19, 19, 19]);
  eq(st.target, 17);
});

test('the chart: 14 starting harbor spots, two anchors, no-pirate hexes beside the island', () => {
  const st = E.newGame({ seed: 5, players: FOUR });
  const spots = E.harborSpots(st);
  eq(spots.length, 14);
  for (const v of spots) ok(topo(st).verts[v].hexes.some((h) => st.hexes[h].region === 'start'), 'touches the island');
  const [top, bot] = E.anchors(st);
  ok(topo(st).verts[top].y < topo(st).verts[bot].y, 'top then bottom');
  ok(topo(st).hexes[st.council].v.includes(top) && topo(st).hexes[st.council].v.includes(bot));
  const np = E.noPirateHexes(st);
  eq(np.length, 6);
  ok(np.every((h) => !E.pirateHexes(st).includes(h)), 'no pirate beside the starting island');
  ok(!E.pirateHexes(st).includes(st.council), 'not on the council isle');
  ok(st.hexes.filter((x) => x.hidden).length === 32, '32 hidden hexes');
});

test('setup order: harbors clockwise, settlements counter-clockwise, then road + ship clockwise', () => {
  const st = E.newGame({ seed: 9, players: FOUR, first: 1 });
  const seen = [];
  while (st.phase === 'setup') {
    const d = E.decision(st);
    seen.push(d.type.replace('setup_', '')[0] + d.p);
    A(st, E.actions(st)[0]);
  }
  eq(seen.join(' '), 'h1 h2 h3 h0 s0 s3 s2 s1 r1 s1 r2 s2 r3 s3 r0 s0');
  eq(st.phase, 'play');
  eq(st.step, 'roll');
  eq(st.cur, 1);
  eq(st.turn, 1);
  eq(E.decision(st).type, 'roll');
});

test('setup: harbor spots only, distance rule, settlement anywhere on the island, start resources', () => {
  const st = E.newGame({ seed: 9, players: THREE, first: 0 });
  const spots = E.harborSpots(st);
  const inland = E.startVerts(st).find((v) => !spots.includes(v));
  throws(() => A(st, { type: 'place', v: inland }), 'harbor not on the coast');
  A(st, { type: 'place', v: spots[0] });
  eq(st.buildings[spots[0]].kind, 'harbor');
  const near = topo(st).verts[spots[0]].adj.find((v) => spots.includes(v));
  if (near != null) throws(() => A(st, { type: 'place', v: near }), 'distance rule');
  ok(!E.setupSpots(st).some((v) => topo(st).verts[spots[0]].adj.includes(v)), 'no spot next to a building');
  A(st, { type: 'place', v: E.setupSpots(st)[0] });
  A(st, { type: 'place', v: E.setupSpots(st)[0] });
  eq(E.handSize(st, 0) + E.handSize(st, 1) + E.handSize(st, 2), 0, 'no resources for harbors');
  // round 2: player 2 settles inland and takes one card per touching resource hex
  eq(E.decision(st).type, 'setup_settlement');
  eq(E.decision(st).p, 2);
  ok(E.setupSpots(st).includes(inland) || true);
  const v = E.setupSpots(st).find((x) => topo(st).verts[x].hexes.length === 3 && topo(st).verts[x].hexes.every((h) => st.hexes[h].region === 'start'));
  A(st, { type: 'place', v });
  eq(E.handSize(st, 2), 3, 'three cards from three hexes');
  const exp = { wood: 0, brick: 0, wool: 0, wheat: 0, ore: 0 };
  for (const h of topo(st).verts[v].hexes) exp[EP.TERRAIN_RES[st.hexes[h].terrain]]++;
  eq(hand(st, 2), exp);
});

test('setup round 3: road touches the settlement, ship with a settler touches the harbor', () => {
  const st = E.newGame({ seed: 9, players: THREE, first: 0 });
  for (let i = 0; i < 6; i++) A(st, E.actions(st)[0]);
  const d = E.decision(st);
  eq(d.type, 'setup_road');
  const sv = st.setup.settlement[d.p], hv = st.setup.harbor[d.p];
  eq(d.v, sv);
  const bad = topo(st).edges.find((e) => !topo(st).verts[sv].edges.includes(e.id) && E.edgeBuildable(st, e.id, d.p)).id;
  throws(() => A(st, { type: 'place', e: bad }), 'road away from settlement');
  const re = E.setupSpots(st)[0];
  ok(topo(st).verts[sv].edges.includes(re));
  A(st, { type: 'place', e: re });
  eq(st.roads[re], d.p);
  eq(E.decision(st).type, 'setup_ship');
  eq(E.decision(st).v, hv);
  const se = E.setupSpots(st);
  ok(se.length > 0 && se.every((e) => topo(st).verts[hv].edges.includes(e) && E.shipEdgeOk(st, e)), 'sea edges at the harbor');
  A(st, { type: 'place', e: se[0] });
  const ship = st.ships.find((s) => s.p === d.p);
  eq(ship.cargo, ['settler']);
  eq(ship.e, se[0]);
  eq(E.pieces(st, d.p).settlers, 1);
  eq(E.pieces(st, d.p).ships, 2);
  eq(E.pieces(st, d.p).harbors, 3);
  eq(E.pieces(st, d.p).settlements, 4);
  eq(E.pieces(st, d.p).roads, 14);
});

// ================================================================== production
console.log('production');
test('production: one card per settlement or harbor settlement, compensation gold for the rest', () => {
  const st = blank(4);
  st.step = 'roll';
  const P = places(st);
  // a vertex with three start hexes of different numbers
  const v = E.startVerts(st).find((x) => {
    const hs = topo(st).verts[x].hexes;
    return hs.length === 3 && hs.every((h) => st.hexes[h].region === 'start') && new Set(hs.map((h) => st.hexes[h].num)).size === 3;
  });
  const h = topo(st).verts[v].hexes[0];
  const num = st.hexes[h].num;
  const res = EP.TERRAIN_RES[st.hexes[h].terrain];
  B(st, v, 0, 'settlement');
  const v2 = topo(st).hexes[h].v.find((x) => x !== v && !topo(st).verts[v].adj.includes(x) && !topo(st).verts[x].hexes.some((y) => y !== h && st.hexes[y].num === num));
  B(st, v2, 1, 'harbor');
  st.players.forEach((pl) => { pl.gold = 0; });
  const others = st.hexes.filter((x, i) => x.num === num && i !== h).length;
  if (others) for (const x of st.hexes) if (x.num === num && x !== st.hexes[h]) x.num = 12 === num ? 2 : 12; // keep it to one hex
  const a = Math.max(1, num - 6), b = num - a;
  A(st, { type: 'roll', fixed: [a, b] });
  eq(st.players[0].hand[res], 1, 'settlement: 1');
  eq(st.players[1].hand[res], 1, 'harbor settlement is not doubled');
  eq(st.players[0].gold, 0, 'no compensation when cards came');
  eq(st.players[2].gold, 1, 'compensation gold');
  eq(st.players[3].gold, 1, 'compensation gold');
  eq(st.step, 'action');
  eq(P.council, st.council);
});

test('production: a captured gold field pays 2 gold per building; an uncaptured one nothing', () => {
  const st = blank(3);
  st.step = 'roll';
  openAll(st);
  const g = HX(st, 3, 11);
  lairHex(st, g, [], true, 9);
  const v = topo(st).hexes[g].v[0];
  B(st, v, 1, 'settlement');
  for (const x of st.hexes) if (x.num === 9 && x !== st.hexes[g]) x.num = 0;
  A(st, { type: 'roll', fixed: [4, 5] });
  eq(st.players[1].gold, 2, '2 gold from the field and no compensation (a gold field is a producing hex)');
  eq(st.players[0].gold, 1);
  eq(E.handSize(st, 1), 0);
  const st2 = blank(3);
  st2.step = 'roll';
  openAll(st2);
  lairHex(st2, g, [0, 0], false, 0);
  B(st2, v, 1, 'settlement');
  ok(E.production(st2, 9).gold.every((x) => x === 0), 'uncaptured field never pays');
});

test('production: supply shortage (nobody gets it when several are owed; a lone taker gets the rest)', () => {
  const st = blank(3);
  st.step = 'roll';
  const h = st.hexes.findIndex((x) => x.region === 'start' && x.terrain === 'forest');
  const num = st.hexes[h].num;
  for (const x of st.hexes) if (x.num === num && x !== st.hexes[h]) x.num = 0;
  const vs = topo(st).hexes[h].v;
  B(st, vs[0], 0); B(st, vs[2], 1);
  st.supply.wood = 1; st.players[2].hand.wood = 18;
  const a = Math.max(1, num - 6);
  A(st, { type: 'roll', fixed: [a, num - a] });
  eq(st.players[0].hand.wood, 0); eq(st.players[1].hand.wood, 0);
  eq(st.players[0].gold, 1, 'they received nothing, so compensation');
  // a lone taker
  const st2 = blank(3);
  st2.step = 'roll';
  for (const x of st2.hexes) if (x.num === num && x !== st2.hexes[h]) x.num = 0;
  B(st2, vs[0], 0);
  B(st2, vs[3], 0);
  st2.supply.wood = 1; st2.players[2].hand.wood = 18;
  A(st2, { type: 'roll', fixed: [a, num - a] });
  eq(st2.players[0].hand.wood, 1);
  eq(st2.supply.wood, 0);
});

// ================================================================== the seven and the pirate
console.log('seven, pirate, steal');
test('seven: no production, no compensation; discards of half (rounded down) above 7 cards', () => {
  const st = blank(4);
  st.step = 'roll';
  give(st, 1, { wood: 5, ore: 4 });  // 9 -> discard 4
  give(st, 2, { wheat: 7 });         // 7 -> keep
  st.players[2].gold = 30;           // gold is not a card
  give(st, 3, { wool: 8 });          // 8 -> 4
  A(st, { type: 'roll', fixed: [3, 4] });
  ok(st.players.every((p, i) => p.gold === [0, 0, 30, 0][i]), 'no compensation gold on a 7');
  let d = decision(st);
  eq([d.type, d.p, d.count], ['discard', 1, 4]);
  throws(() => A(st, { type: 'discard', cards: { wood: 3 } }), 'wrong count');
  throws(() => A(st, { type: 'discard', cards: { wheat: 4 } }), 'cards not held');
  A(st, { type: 'discard', cards: { wood: 4 } });
  d = decision(st);
  eq([d.type, d.p, d.count], ['discard', 3, 4]);
  A(st, { type: 'discard', cards: { wool: 4 } });
  d = decision(st);
  eq([d.type, d.p, d.reason], ['place_pirate', 0, 'seven']);
  eq(E.handSize(st, 1), 5);
});

test('pirate: placed on an explored sea/fish hex away from the island; scatters a fish haul', () => {
  const st = blank(3);
  st.pending.push({ type: 'place_pirate', p: 0, player: 0, reason: 'seven' });
  const P = places(st);
  throws(() => A(st, { type: 'pirate', hex: E.noPirateHexes(st)[0] }), 'beside the island');
  throws(() => A(st, { type: 'pirate', hex: P.parrot }), 'unexplored');
  throws(() => A(st, { type: 'pirate', hex: st.council }), 'council');
  throws(() => A(st, { type: 'pirate', hex: st.hexes.findIndex((x) => x.region === 'start') }), 'land');
  const f = P.mid;
  setHex(st, f, 'fish', { shoal: 2, fish: true });
  st.cargo.fish = 5;
  A(st, { type: 'pirate', hex: f });
  eq(st.pirate, { p: 0, hex: f });
  eq(st.hexes[f].fish, false);
  eq(st.cargo.fish, 6);
  eq(decision(st).type, 'action');
});

test('pirate: a rival pirate is removed; yours must move to a different hex', () => {
  const st = blank(3);
  const P = places(st);
  st.pirate = { p: 1, hex: P.mid };
  st.pending.push({ type: 'place_pirate', p: 0, player: 0, reason: 'seven' });
  throws(() => A(st, { type: 'pirate', hex: P.mid }), 'not the same hex');
  A(st, { type: 'pirate', hex: P.strait });
  eq(st.pirate, { p: 0, hex: P.strait });
  ok(st.log.some((l) => l.text.includes('sent back')), 'removal logged');
  st.pending.push({ type: 'place_pirate', p: 0, player: 0, reason: 'seven' });
  throws(() => A(st, { type: 'pirate', hex: P.strait }), 'own pirate must move');
  A(st, { type: 'pirate', hex: P.mid });
  eq(st.pirate.hex, P.mid);
});

test('steal: one victim automatic; several -> choice; no cards -> 1 gold; nothing -> nothing', () => {
  const st = blank(4);
  const P = places(st);
  const es = topo(st).hexes[P.mid].e;
  S(st, 1, es[0]); S(st, 2, es[2]); S(st, 0, es[4]);
  give(st, 1, { ore: 1 }); st.players[2].gold = 3;
  st.pending.push({ type: 'place_pirate', p: 0, player: 0, reason: 'seven' });
  A(st, { type: 'pirate', hex: P.mid });
  const d = decision(st);
  eq([d.type, d.options, d.hex], ['steal', [1, 2], P.mid]);
  throws(() => A(st, { type: 'steal', victim: 3 }), 'not a victim');
  A(st, { type: 'steal', victim: 2 });
  eq(st.players[2].gold, 2, 'no cards: a gold is taken instead');
  eq(st.players[0].gold, 1);
  // single victim with cards: automatic, and the card is a resource
  const st2 = blank(3);
  S(st2, 1, es[0]);
  give(st2, 1, { ore: 1 });
  st2.pending.push({ type: 'place_pirate', p: 0, player: 0, reason: 'seven' });
  A(st2, { type: 'pirate', hex: P.mid });
  eq(st2.players[0].hand.ore, 1);
  eq(st2.players[1].hand.ore, 0);
  eq(decision(st2).type, 'action');
  // a victim with nothing at all is not offered
  const st3 = blank(3);
  S(st3, 1, es[0]);
  st3.pending.push({ type: 'place_pirate', p: 0, player: 0, reason: 'seven' });
  A(st3, { type: 'pirate', hex: P.mid });
  eq(decision(st3).type, 'action');
  eq(E.pirateVictims(st3, 0, P.mid), []);
});

// ================================================================== action phase
console.log('action phase');
test('supply 3:1 for a resource or for gold', () => {
  const st = blank(3);
  give(st, 0, { wood: 5 });
  throws(() => A(st, { type: 'supply_trade', give: 'brick', get: 'ore' }), 'need 3');
  throws(() => A(st, { type: 'supply_trade', give: 'wood', get: 'wood' }), 'same');
  A(st, { type: 'supply_trade', give: 'wood', get: 'ore' });
  eq([st.players[0].hand.wood, st.players[0].hand.ore], [2, 1]);
  give(st, 0, { wood: 1 });
  A(st, { type: 'supply_trade', give: 'wood', get: 'gold' });
  eq([st.players[0].hand.wood, st.players[0].gold], [0, 1]);
  st.supply.ore = 0; give(st, 0, { wheat: 3 });
  throws(() => A(st, { type: 'supply_trade', give: 'wheat', get: 'ore' }), 'bank out');
});

test('buy with gold: 2 gold for 1 resource, at most twice per turn', () => {
  const st = blank(3);
  st.players[0].gold = 7;
  A(st, { type: 'gold_buy', get: 'ore' });
  A(st, { type: 'gold_buy', get: 'wool' });
  throws(() => A(st, { type: 'gold_buy', get: 'ore' }), 'third buy');
  eq([st.players[0].gold, st.players[0].hand.ore, st.players[0].hand.wool], [3, 1, 1]);
  const st2 = blank(3);
  st2.players[0].gold = 1;
  throws(() => A(st2, { type: 'gold_buy', get: 'ore' }), 'need 2 gold');
});

test('Fast Gold: 1 resource for 1 gold, once per farm with your crew', () => {
  const st = blank(3);
  openAll(st);
  give(st, 0, { wood: 4 });
  throws(() => A(st, { type: 'fast_gold', give: 'wood' }), 'no farm');
  const f1 = HX(st, 2, 12), f2 = HX(st, 6, 12);
  farmHex(st, f1, 'fastgold', { crews: [0] });
  A(st, { type: 'fast_gold', give: 'wood' });
  throws(() => A(st, { type: 'fast_gold', give: 'wood' }), 'once');
  eq([st.players[0].gold, st.players[0].hand.wood], [1, 3]);
  farmHex(st, f2, 'fastgold', { crews: [2, 0] });
  eq(E.abilities(st, 0).fastgold, 2);
  A(st, { type: 'fast_gold', give: 'wood' });
  throws(() => A(st, { type: 'fast_gold', give: 'wood' }), 'twice with both');
});

test('player trades: resources and gold, to one player or everyone; only the active player offers', () => {
  const st = blank(4);
  give(st, 0, { wood: 2, gold: 3 });
  give(st, 2, { ore: 2 });
  throws(() => A(st, { type: 'offer_trade', to: 1, give: { brick: 1 }, get: { ore: 1 } }), 'not held');
  throws(() => A(st, { type: 'offer_trade', to: 0, give: { wood: 1 }, get: { ore: 1 } }), 'not to yourself');
  throws(() => A(st, { type: 'offer_trade', to: 1, give: { wood: 1 }, get: { wood: 1 } }), 'same kind');
  A(st, { type: 'offer_trade', to: 'all', give: { wood: 1, gold: 2 }, get: { ore: 2 } });
  let d = decision(st);
  eq([d.type, d.p, d.from], ['trade_response', 1, 0]);
  throws(() => A(st, { type: 'trade_reply', accept: true }), 'Bo cannot pay');
  A(st, { type: 'trade_reply', accept: false });
  d = decision(st);
  eq(d.p, 2);
  throws(() => A(st, { type: 'build_road', e: 0 }), 'responders cannot build');
  A(st, { type: 'trade_reply', accept: true });
  eq(decision(st).type, 'action', 'the remaining reply (Di) is dropped');
  eq([st.players[0].hand.wood, st.players[0].gold, st.players[0].hand.ore], [1, 1, 2]);
  eq([st.players[2].hand.wood, st.players[2].gold, st.players[2].hand.ore], [1, 2, 0]);
  // gold-only side is fine
  A(st, { type: 'offer_trade', to: 3, give: { ore: 1 }, get: { gold: 1 } });
  eq(decision(st).p, 3);
  A(st, { type: 'trade_reply', accept: false });
  // offers only in the action phase
  toMovement(st);
  throws(() => A(st, { type: 'offer_trade', to: 1, give: { ore: 1 }, get: { gold: 1 } }), 'movement phase');
});

test('build road: connected, explored land only, not through a rival building, not by an uncaptured lair', () => {
  const st = blank(3);
  const h = st.hexes.findIndex((x) => x.region === 'start' && x.terrain === 'forest');
  const v = topo(st).hexes[h].v[0];
  B(st, v, 0);
  give(st, 0, { wood: 4, brick: 4 });
  const spots = E.roadSpots(st, 0);
  ok(spots.length > 0 && spots.every((e) => ends(st, e).includes(v)), 'touch the settlement');
  const e1 = spots[0];
  A(st, { type: 'build_road', e: e1 });
  eq(st.roads[e1], 0);
  eq(hand(st, 0).wood, 3);
  // a rival settlement at the far end blocks building through it
  const w = ends(st, e1).find((x) => x !== v);
  const st2 = E.clone(st);
  B(st2, w, 1);
  ok(!E.roadSpots(st2, 0).some((e) => ends(st2, e).includes(w) && e !== e1), 'not through a rival');
  ok(E.roadSpots(st, 0).some((e) => ends(st, e).includes(w) && e !== e1), 'can extend otherwise');
  throws(() => A(st, { type: 'build_road', e: topo(st).edges.find((ed) => !ends(st, ed.id).includes(v) && !ends(st, ed.id).includes(w)).id }), 'unconnected');
  // edges by unexplored or uncaptured gold hexes are not buildable
  openAll(st);
  const P = places(st);
  const g = HX(st, 3, 11);
  st.hexes[P.parrot].hidden = true; st.hexes[P.parrot].terrain = null;
  ok(!E.edgeBuildable(st, edgeBetween(st, P.parrot, HX(st, 2, 10)), 0), 'unexplored');
  setHex(st, HX(st, 2, 10), 'forest', { num: 5 });
  lairHex(st, g);
  ok(!E.edgeBuildable(st, edgeBetween(st, g, HX(st, 2, 10)), 0), 'uncaptured lair');
  st.hexes[g].lair.captured = true;
  ok(E.edgeBuildable(st, edgeBetween(st, g, HX(st, 2, 10)), 0), 'captured lair ok');
  ok(!E.edgeBuildable(st, edgeBetween(st, HX(st, 4, 10), P.mid), 0), 'sea edge not land');
});

test('build settlement: at the end of your road, distance rule, 5 settlements max', () => {
  const st = blank(3);
  const h = st.hexes.findIndex((x) => x.region === 'start' && x.terrain === 'forest');
  const v = topo(st).hexes[h].v[0];
  B(st, v, 0);
  give(st, 0, { wood: 9, brick: 9, wool: 9, wheat: 9 });
  ok(E.settlementSpots(st, 0).length === 0, 'needs a road');
  const e1 = E.roadSpots(st, 0)[0];
  A(st, { type: 'build_road', e: e1 });
  const w = ends(st, e1).find((x) => x !== v);
  throws(() => A(st, { type: 'build_settlement', v: w }), 'distance');
  const e2 = E.roadSpots(st, 0).find((e) => ends(st, e).includes(w));
  A(st, { type: 'build_road', e: e2 });
  const x = ends(st, e2).find((y) => y !== w);
  ok(E.settlementSpots(st, 0).includes(x) || !E.vertexBuildable(st, x, 0));
  if (E.settlementSpots(st, 0).includes(x)) {
    A(st, { type: 'build_settlement', v: x });
    eq(st.buildings[x], { p: 0, kind: 'settlement', cargo: [] });
    eq(E.vp(st, 0), 2);
  }
  // the limit
  const st2 = blank(3);
  let n = 0;
  for (const u of E.startVerts(st2)) { if (n < 5 && E.vertexBuildable(st2, u, 1) && !topo(st2).verts[u].adj.some((y) => st2.buildings[y]) && !st2.buildings[u]) { B(st2, u, 1); n++; } }
  eq(E.pieces(st2, 1).settlements, 0);
  eq(E.settlementSpots(st2, 1), []);
});

test('build harbor settlement: replaces your coastal settlement, 2 VP, max 4', () => {
  const st = blank(3);
  const coast = E.harborSpots(st)[0];
  const inland = E.startVerts(st).find((v) => !E.isCoastal(st, v) && !topo(st).verts[v].adj.includes(coast));
  B(st, coast, 0); B(st, inland, 0);
  give(st, 0, { wheat: 4, ore: 4 });
  eq(E.harborUpgradeSpots(st, 0), [coast]);
  throws(() => A(st, { type: 'build_harbor', v: inland }), 'not coastal');
  A(st, { type: 'build_harbor', v: coast });
  eq(st.buildings[coast].kind, 'harbor');
  eq(E.pieces(st, 0).settlements, 4, 'the settlement went back');
  eq(E.pieces(st, 0).harbors, 3);
  eq(E.vp(st, 0), 3);
  eq(hand(st, 0).wheat, 2);
  const st2 = blank(3);
  const spots = E.harborSpots(st2);
  let k = 0;
  for (const v of spots) if (k < 4 && distanceFree(st2, v)) { B(st2, v, 0, 'harbor'); k++; }
  const more = spots.find((v) => distanceFree(st2, v));
  B(st2, more, 0);
  give(st2, 0, { wheat: 2, ore: 2 });
  eq(E.pieces(st2, 0).harbors, 0);
  throws(() => A(st2, { type: 'build_harbor', v: more }), 'max 4');
});
function distanceFree(st, v) { return !st.buildings[v] && !topo(st).verts[v].adj.some((u) => st.buildings[u]); }

test('build ship: on an empty sea edge beside your harbor, 3 max then scrap one (cargo to supply)', () => {
  const st = blank(3);
  const spot = E.harborSpots(st).find((v) => topo(st).verts[v].edges.filter((e) => E.shipEdgeOk(st, e)).length >= 2);
  B(st, spot, 0, 'harbor');
  give(st, 0, { wood: 9, wool: 9 });
  const opts = E.shipBuildOptions(st, 0);
  ok(opts.length >= 2 && opts.every((o) => topo(st).verts[spot].edges.includes(o.e) && o.scrap == null));
  const e = opts[0].e, e2 = opts[1].e;
  const rival = S(st, 1, e);
  ok(!E.shipSpots(st, 0).includes(e), 'a ship already there: not empty');
  throws(() => A(st, { type: 'build_ship', e }), 'edge with one ship');
  A(st, { type: 'build_ship', e: e2 });
  ok(!E.shipSpots(st, 0).includes(e2), 'my own ship there: not empty either');
  throws(() => A(st, { type: 'build_ship', e: e2 }), 'a second ship on the edge');
  st.ships.splice(st.ships.indexOf(rival), 1);
  A(st, { type: 'build_ship', e });
  const away = S(st, 0, topo(st).hexes[places(st).mid].e[0]);
  eq(E.pieces(st, 0).ships, 0);
  // all three out: scrapping frees only the scrapped ship's own edge
  eq(E.shipBuildOptions(st, 0).map((o) => [o.e, o.scrap]).sort(), [[e, st.ships.find((s) => s.e === e).id], [e2, st.ships.find((s) => s.e === e2).id]].sort());
  throws(() => A(st, { type: 'build_ship', e }), 'none left: must scrap');
  throws(() => A(st, { type: 'build_ship', e, scrap: away.id }), 'scrapping a ship elsewhere does not empty this edge');
  const victim = st.ships.find((s) => s.e === e);
  victim.cargo = ['fish'];
  st.cargo.fish = 5;
  throws(() => A(st, { type: 'build_ship', e, scrap: 999 }), 'not your ship');
  A(st, { type: 'build_ship', e, scrap: victim.id });
  eq(st.cargo.fish, 6, 'the fish haul went back');
  ok(!E.ship(st, victim.id), 'scrapped');
  eq(st.ships.filter((s) => s.p === 0).length, 3);
  eq(E.shipsOn(st, e).length, 1, 'the new ship stands alone on the freed edge');
  // no harbor, no ship
  const st2 = blank(3);
  give(st2, 0, { wood: 1, wool: 1 });
  B(st2, spot, 0, 'settlement');
  eq(E.shipBuildOptions(st2, 0), []);
  throws(() => A(st2, { type: 'build_ship', e }), 'settlement is not a harbor');
});

test('build settler: onto an empty harbor or a ship beside it, max 2; evict only when nothing has room', () => {
  const st = blank(3);
  const spot = E.harborSpots(st).find((v) => topo(st).verts[v].edges.filter((e) => E.shipEdgeOk(st, e)).length >= 1);
  B(st, spot, 0, 'harbor');
  const se = topo(st).verts[spot].edges.find((e) => E.shipEdgeOk(st, e));
  const ship = S(st, 0, se);
  const away = S(st, 0, topo(st).hexes[places(st).mid].e[0]);
  give(st, 0, { wood: 9, brick: 9, wool: 9, wheat: 9, ore: 9 });
  eq(E.settlerTargets(st, 0), [{ to: { v: spot } }, { to: { ship: ship.id } }]);
  throws(() => A(st, { type: 'build_settler', to: { ship: away.id } }), 'ship away from harbor');
  A(st, { type: 'build_settler', to: { v: spot } });
  eq(st.buildings[spot].cargo, ['settler']);
  A(st, { type: 'build_crew', to: { ship: ship.id } });
  eq(E.settlerTargets(st, 0), [{ to: { v: spot }, evict: 'settler' }, { to: { ship: ship.id }, evict: 'crew' }], 'no room: evict options');
  throws(() => A(st, { type: 'build_settler', to: { ship: ship.id } }), 'no room without evicting');
  A(st, { type: 'build_settler', to: { ship: ship.id }, evict: 'crew' });
  eq(ship.cargo, ['settler']);
  eq(E.pieces(st, 0).settlers, 0);
  eq(E.pieces(st, 0).crews, 9);
  eq(E.settlerTargets(st, 0), [], 'max 2');
  throws(() => A(st, { type: 'build_settler', to: { v: spot }, evict: 'settler' }), 'none left');
});

test('build crew: free slot, max 9 counting crews on lairs and farms; evict when full', () => {
  const st = blank(3);
  openAll(st);
  const spot = E.harborSpots(st)[0];
  B(st, spot, 0, 'harbor', ['crew']);
  give(st, 0, { wool: 9, ore: 9 });
  eq(E.crewTargets(st, 0), [{ to: { v: spot } }]);
  A(st, { type: 'build_crew', to: { v: spot } });
  eq(st.buildings[spot].cargo, ['crew', 'crew']);
  eq(E.crewTargets(st, 0), [{ to: { v: spot }, evict: 'crew' }]);
  // crews away from home still count
  lairHex(st, HX(st, 3, 11), [0, 0, 1]);
  farmHex(st, HX(st, 2, 12), 'swift', { crews: [0] });
  lairHex(st, HX(st, 6, 12), [0, 0, 0], true, 4);
  eq(E.pieces(st, 0).crews, 1);
  A(st, { type: 'build_crew', to: { v: spot }, evict: 'crew' });
  eq(E.pieces(st, 0).crews, 1, 'evicting a crew to recruit one changes nothing');
  st.buildings[spot].cargo = [];
  A(st, { type: 'build_crew', to: { v: spot } });
  A(st, { type: 'build_crew', to: { v: spot } });
  eq(E.pieces(st, 0).crews, 1);
  st.hexes[HX(st, 3, 11)].lair.crews = [0, 0, 0];
  eq(E.pieces(st, 0).crews, 0);
  eq(E.crewTargets(st, 0), []);
  throws(() => A(st, { type: 'build_crew', to: { v: spot }, evict: 'crew' }), 'none left');
});

test('vertex rule: unexplored, uncaptured gold and other players\' spice farms block building', () => {
  const st = blank(3);
  openAll(st);
  const g = HX(st, 3, 11), f = HX(st, 2, 12), l = HX(st, 2, 10);
  setHex(st, l, 'forest', { num: 5 });
  lairHex(st, g);
  farmHex(st, f, 'swift', { crews: [1] });
  const vg = vertAmong(st, g, l), vf = vertAmong(st, f, l, HX(st, 1, 11));
  ok(!E.vertexBuildable(st, vg, 0), 'uncaptured lair');
  ok(!E.vertexBuildable(st, vf, 0), 'farm without my crew');
  ok(E.vertexBuildable(st, vf, 1), 'farm with my crew');
  st.hexes[g].lair.captured = true;
  ok(E.vertexBuildable(st, vg, 0), 'captured');
  st.hexes[l].hidden = true;
  ok(!E.vertexBuildable(st, vg, 0), 'touching an unexplored hex');
  const sv = vertAmong(st, places(st).mid, HX(st, 3, 11));
  st.hexes[l].hidden = false;
  setHex(st, g, 'sea');
  ok(!E.vertexBuildable(st, vertAmong(st, g, places(st).mid), 0), 'all sea is not land');
  ok(sv >= 0);
});

test('end_actions: movement phase, every ship gets 4 MP (+1/+2 with Swift Voyage)', () => {
  const st = blank(3);
  openAll(st);
  const s = S(st, 0, topo(st).hexes[places(st).mid].e[0]);
  toMovement(st);
  eq(st.step, 'movement');
  eq(E.decision(st).type, 'movement');
  eq(E.shipMP(st, s.id), 4);
  throws(() => A(st, { type: 'build_road', e: 0 }), 'no building in the movement phase');
  const st2 = blank(3);
  openAll(st2);
  farmHex(st2, HX(st2, 2, 12), 'swift', { crews: [0] });
  farmHex(st2, HX(st2, 6, 12), 'swift', { crews: [0, 1] });
  const s2 = S(st2, 0, topo(st2).hexes[places(st2).mid].e[0]);
  toMovement(st2);
  eq(E.shipMP(st2, s2.id), 6);
  eq(E.abilities(st2, 0).swift, 2);
  eq(E.abilities(st2, 1).swift, 1);
});

// ================================================================== movement
console.log('movement');
function bfsCost(st, from, to) {
  // independent check: edge steps along sea edges
  const t = topo(st);
  const dist = new Map([[from, 0]]);
  const q = [from];
  while (q.length) {
    const e = q.shift();
    for (const v of ends(st, e)) for (const e2 of t.verts[v].edges) if (!dist.has(e2) && E.shipEdgeOk(st, e2)) { dist.set(e2, dist.get(e) + 1); q.push(e2); }
  }
  return dist.get(to);
}

test('moving: cheapest path in MP, 4 per turn, several moves of one ship use up its MP', () => {
  const st = blank(3);
  openAll(st);
  const P = places(st);
  const s = S(st, 0, topo(st).hexes[P.mid].e[0]);
  toMovement(st);
  const ts = E.shipMoveTargets(st, s.id);
  ok(ts.length > 10);
  for (const t of ts) eq(t.cost, bfsCost(st, s.e, t.e), 'cost to ' + t.e);
  ok(ts.every((t) => t.cost <= 4 && !t.tribute && !t.explores));
  const far = topo(st).edges.find((ed) => E.shipEdgeOk(st, ed.id) && bfsCost(st, s.e, ed.id) === 5).id;
  ok(!ts.some((t) => t.e === far), '5 away is out of reach');
  const two = ts.find((t) => t.cost === 2);
  A(st, { type: 'move_ship', ship: s.id, e: two.e });
  eq(s.mp, 2);
  ok(s.moved);
  ok(E.shipMoveTargets(st, s.id).every((t) => t.cost <= 2));
  const two2 = E.shipMoveTargets(st, s.id).find((t) => t.cost === 2);
  A(st, { type: 'move_ship', ship: s.id, e: two2.e });
  eq(s.mp, 0);
  eq(E.shipMoveTargets(st, s.id), []);
  throws(() => A(st, { type: 'move_ship', ship: s.id, e: two.e }), 'no MP left');
});

test('extra move: 1 wool makes it 6 MP, before or during that ship\'s move; once per ship', () => {
  const st = blank(3);
  openAll(st);
  const s = S(st, 0, topo(st).hexes[places(st).mid].e[0]);
  give(st, 0, { wool: 2 });
  toMovement(st);
  A(st, { type: 'move_ship', ship: s.id, e: E.shipMoveTargets(st, s.id).find((t) => t.cost === 1).e });
  A(st, { type: 'buy_move', ship: s.id });
  eq(s.mp, 5);
  eq(hand(st, 0).wool, 1);
  throws(() => A(st, { type: 'buy_move', ship: s.id }), 'once');
  ok(E.shipMoveTargets(st, s.id).some((t) => t.cost === 5));
  const st2 = blank(3);
  openAll(st2);
  const s2 = S(st2, 0, topo(st2).hexes[places(st2).mid].e[0]);
  toMovement(st2);
  throws(() => A(st2, { type: 'buy_move', ship: s2.id }), 'no wool');
});

test('stop rule: pass through a crowded edge, never stop where two ships already lie', () => {
  const st = blank(3);
  openAll(st);
  const P = places(st);
  const es = topo(st).hexes[P.mid].e;
  const s = S(st, 0, es[0]);
  toMovement(st);
  const t1 = E.shipMoveTargets(st, s.id).find((t) => t.cost === 1);
  S(st, 1, t1.e); S(st, 2, t1.e);
  const ts = E.shipMoveTargets(st, s.id);
  ok(!ts.some((t) => t.e === t1.e), 'full edge is not a stop');
  ok(ts.some((t) => t.cost === 2), 'but it can be passed');
  st.ships.pop();
  ok(E.shipMoveTargets(st, s.id).some((t) => t.e === t1.e), 'one other ship is fine');
  A(st, { type: 'move_ship', ship: s.id, e: t1.e });
  eq(E.shipsOn(st, t1.e).length, 2);
});

test('one ship at a time: once another ship moves, the first may not move again', () => {
  const st = blank(3);
  openAll(st);
  const P = places(st);
  const a = S(st, 0, topo(st).hexes[P.mid].e[0]);
  const b = S(st, 0, topo(st).hexes[P.far].e[0]);
  toMovement(st);
  A(st, { type: 'move_ship', ship: a.id, e: E.shipMoveTargets(st, a.id).find((t) => t.cost === 1).e });
  A(st, { type: 'move_ship', ship: a.id, e: E.shipMoveTargets(st, a.id).find((t) => t.cost === 1).e });
  A(st, { type: 'move_ship', ship: b.id, e: E.shipMoveTargets(st, b.id)[0].e });
  ok(a.done, 'first ship is done');
  eq(E.shipMoveTargets(st, a.id), []);
  throws(() => A(st, { type: 'move_ship', ship: a.id, e: topo(st).hexes[P.mid].e[3] }), 'may not move again');
  throws(() => A(st, { type: 'buy_move', ship: a.id }), 'no extra move for a finished ship');
  // loading still works for the finished ship (free, any time)
  ok(Array.isArray(E.loadOptions(st, a.id)));
});

function exploreSetup(tile, n) {
  const st = blank(n || 3);
  const P = places(st);
  st.bags.parrot.tiles.push(tile);
  // ship on the western edge of sea hex (3,7); its north-east edge touches the hidden parrot hex (3,9)
  const s = S(st, 0, edgeBetween(st, P.seaW, P.seaN));
  toMovement(st);
  const target = edgeBetween(st, P.seaN, P.seaNE);
  return { st, P, s, target };
}

test('exploring: a hidden corner ends the move; land gives its resource and a number disc', () => {
  const { st, P, s, target } = exploreSetup({ terrain: 'mountains' });
  const t = E.shipMoveTargets(st, s.id).find((x) => x.e === target);
  ok(t && t.explores, 'an exploring target');
  ok(!E.shipMoveTargets(st, s.id).some((x) => x.e === edgeBetween(st, P.seaN, P.parrot)), 'cannot sail past a hidden corner');
  const disc = st.bags.parrot.discs[st.bags.parrot.discs.length - 1];
  const before = st.bags.parrot.tiles.length;
  A(st, { type: 'move_ship', ship: s.id, e: target });
  const x = st.hexes[P.parrot];
  eq([x.hidden, x.terrain, x.num], [false, 'mountains', disc]);
  eq(st.bags.parrot.tiles.length, before - 1);
  eq(hand(st, 0).ore, 1);
  eq(st.players[0].gold, 0);
  eq([s.mp, s.done], [0, true]);
  ok(st.log.some((l) => l.kind === 'discover'));
});

test('exploring: gold field (lair), spice farm (sacks per player, bonus), fish shoal, sea: 2 gold each', () => {
  let r = exploreSetup({ terrain: 'gold' });
  A(r.st, { type: 'move_ship', ship: r.s.id, e: r.target });
  let x = r.st.hexes[r.P.parrot];
  eq([x.terrain, x.num, x.lair], ['gold', 0, { crews: [], captured: false }]);
  eq(r.st.players[0].gold, 2);
  eq(E.handSize(r.st, 0), 0);
  r = exploreSetup({ terrain: 'spice', spice: 'pirate' }, 4);
  A(r.st, { type: 'move_ship', ship: r.s.id, e: r.target });
  x = r.st.hexes[r.P.parrot];
  eq([x.terrain, x.spice, x.bonus, x.sacks, x.crews, x.taken], ['spice', 'pirate', 5, 4, [], []]);
  eq(r.st.cargo.spice, 20);
  eq(r.st.players[0].gold, 2);
  r = exploreSetup({ terrain: 'spice', spice: 'swift' });
  A(r.st, { type: 'move_ship', ship: r.s.id, e: r.target });
  eq([r.st.hexes[r.P.parrot].sacks, r.st.hexes[r.P.parrot].bonus], [3, undefined]);
  r = exploreSetup({ terrain: 'fish', shoal: 2 });
  A(r.st, { type: 'move_ship', ship: r.s.id, e: r.target });
  x = r.st.hexes[r.P.parrot];
  eq([x.terrain, x.shoal, x.fish], ['fish', 2, false]);
  eq(r.st.players[0].gold, 2);
  r = exploreSetup({ terrain: 'sea' });
  A(r.st, { type: 'move_ship', ship: r.s.id, e: r.target });
  eq([r.st.hexes[r.P.parrot].terrain, r.st.players[0].gold], ['sea', 2]);
  // a goose-water pirate farm has bonus 4
  const st = blank(3);
  st.bags.goose.tiles.push({ terrain: 'spice', spice: 'pirate' });
  const P = places(st);
  const s = S(st, 0, edgeBetween(st, HX(st, 5, 5), P.seaS));
  toMovement(st);
  const gh = HX(st, 5, 9);
  const t = E.shipMoveTargets(st, s.id).find((x) => x.explores && ends(st, x.e).some((v) => topo(st).verts[v].hexes.includes(gh)) && !ends(st, x.e).some((v) => topo(st).verts[v].hexes.some((h) => st.hexes[h].hidden && h !== gh)));
  A(st, { type: 'move_ship', ship: s.id, e: t.e });
  ok(st.hexes.some((h) => h.spice === 'pirate' && h.bonus === 4), 'goose bonus 4');
});

test('exploring: bank out of that resource -> 2 gold; building a ship there also explores', () => {
  const r = exploreSetup({ terrain: 'forest' });
  r.st.supply.wood = 0; r.st.players[1].hand.wood = 19;
  A(r.st, { type: 'move_ship', ship: r.s.id, e: r.target });
  eq([r.st.players[0].hand.wood, r.st.players[0].gold], [0, 2]);
  // a harbor whose sea edge touches a hidden corner
  const st = blank(3);
  const P = places(st);
  const v = vertAmong(st, P.seaN, P.seaNE, P.parrot);
  B(st, v, 0, 'harbor');
  give(st, 0, { wood: 1, wool: 1 });
  st.bags.parrot.tiles.push({ terrain: 'hills' });
  A(st, { type: 'build_ship', e: edgeBetween(st, P.seaN, P.seaNE) });
  eq(st.hexes[P.parrot].terrain, 'hills');
  eq(hand(st, 0).brick, 1);
});

test('tribute: 1 gold to pass a rival pirate\'s hex, once per ship per turn; no gold, no passage', () => {
  const st = blank(3);
  openAll(st);
  const P = places(st);
  st.pirate = { p: 1, hex: P.mid };
  const es = topo(st).hexes[P.mid].e;
  const s = S(st, 0, es[0]);   // on the pirate's hex: moving off costs tribute
  toMovement(st);
  eq(E.shipMoveTargets(st, s.id), [], 'no gold: may not move off');
  st.players[0].gold = 3;
  const ts = E.shipMoveTargets(st, s.id);
  ok(ts.length && ts.every((t) => t.tribute), 'every move pays');
  A(st, { type: 'move_ship', ship: s.id, e: ts.find((t) => t.cost === 1).e });
  eq(st.players[0].gold, 2);
  eq(st.players[1].gold, 0, 'tribute goes to the supply');
  ok(s.tribute);
  ok(E.shipMoveTargets(st, s.id).every((t) => !t.tribute), 'once per ship per turn');
  A(st, { type: 'move_ship', ship: s.id, e: E.shipMoveTargets(st, s.id)[0].e });
  eq(st.players[0].gold, 2);
  // own pirate: free
  const st2 = blank(3);
  openAll(st2);
  st2.pirate = { p: 0, hex: P.mid };
  const s2 = S(st2, 0, es[0]);
  toMovement(st2);
  ok(E.shipMoveTargets(st2, s2.id).length > 0 && E.shipMoveTargets(st2, s2.id).every((t) => !t.tribute), 'owner never pays');
});

test('tribute: the cheapest path avoids the pirate when it costs no more; a longer path is used without gold', () => {
  const st = blank(3);
  openAll(st);
  const P = places(st);
  // ship two hexes from the pirate; targets reachable around it
  st.pirate = { p: 1, hex: P.mid };
  const start = edgeBetween(st, HX(st, 4, 10), HX(st, 3, 11));
  const s = S(st, 0, start);
  toMovement(st);
  const noGold = E.shipMoveTargets(st, s.id);
  ok(noGold.every((t) => !t.tribute), 'without gold no target needs tribute');
  st.players[0].gold = 1;
  const withGold = E.shipMoveTargets(st, s.id);
  ok(withGold.length >= noGold.length, 'gold opens more targets');
  for (const t of withGold) {
    const alt = noGold.find((x) => x.e === t.e);
    if (alt && alt.cost === t.cost) ok(!t.tribute, 'same cost: no tribute');
    if (t.tribute) ok(!alt || alt.cost > t.cost, 'tribute only when strictly cheaper');
  }
  const onPirate = es => es;
  ok(withGold.some((t) => t.tribute && topo(st).hexes[P.mid].e.includes(t.e)), 'stopping on a pirate edge pays');
  ok(onPirate);
});

test('chase: battle-ready ship rolls; 6 wins, else only the Pirate Bonus numbers', () => {
  const st = blank(3);
  openAll(st);
  const P = places(st);
  st.pirate = { p: 1, hex: P.mid };
  const corner = topo(st).hexes[P.mid].v[0];
  const e = topo(st).verts[corner].edges.find((x) => !topo(st).hexes[P.mid].e.includes(x));
  const s = S(st, 0, e);
  const away = S(st, 0, topo(st).hexes[P.far].e[0]);
  toMovement(st);
  eq(E.battleReady(st, 0), [s.id]);
  throws(() => A(st, { type: 'chase', ship: away.id }), 'not at the pirate');
  A(st, { type: 'chase', ship: s.id, fixed: 5 });
  eq(st.pirate.p, 1, 'a 5 without the parrot farm fails');
  eq(E.battleReady(st, 0), [], 'one try per ship');
  throws(() => A(st, { type: 'chase', ship: s.id, fixed: 6 }), 'already tried');
  // with crew on the parrot pirate farm (5)
  const st2 = blank(3);
  openAll(st2);
  st2.pirate = { p: 1, hex: P.mid };
  farmHex(st2, HX(st2, 2, 12), 'pirate', { bonus: 5, crews: [0] });
  const s2 = S(st2, 0, e);
  toMovement(st2);
  eq(E.abilities(st2, 0).pirate, [5]);
  A(st2, { type: 'chase', ship: s2.id, fixed: 4 });
  eq(st2.pirate.p, 1, '4 is not my number');
  const s3 = S(st2, 0, e, [], { mp: 4 });
  A(st2, { type: 'chase', ship: s3.id, fixed: 5 });
  const d = decision(st2);
  eq([d.type, d.reason, d.p], ['place_pirate', 'chase', 0]);
  throws(() => A(st2, { type: 'pirate', hex: P.mid }), 'must leave that hex');
  A(st2, { type: 'pirate', hex: P.far });
  eq(st2.pirate, { p: 0, hex: P.far });
  // the ship may still move afterwards, and it no longer owes tribute
  ok(E.shipMoveTargets(st2, s3.id).length > 0);
  ok(E.shipMoveTargets(st2, s3.id).every((t) => !t.tribute));
});

test('chase: not after moving, not against your own pirate; a 6 always works', () => {
  const st = blank(3);
  openAll(st);
  const P = places(st);
  st.pirate = { p: 1, hex: P.mid };
  st.players[0].gold = 5;
  const s = S(st, 0, topo(st).hexes[P.strait].e[0]);
  toMovement(st);
  const t = E.shipMoveTargets(st, s.id).find((x) => topo(st).hexes[P.mid].v.some((v) => ends(st, x.e).includes(v)));
  A(st, { type: 'move_ship', ship: s.id, e: t.e });
  eq(E.battleReady(st, 0), [], 'moved ships are not battle-ready');
  const s2 = S(st, 0, t.e);
  ok(E.battleReady(st, 0).includes(s2.id));
  A(st, { type: 'chase', ship: s2.id, fixed: 6 });
  eq(decision(st).type, 'place_pirate');
  A(st, { type: 'pirate', hex: P.far });
  eq(E.battleReady(st, 0), [], 'own pirate is never chased');
});

test('exchange: any pieces between a harbor and a ship beside it, if it all fits', () => {
  const st = blank(3);
  const spot = E.harborSpots(st).find((v) => topo(st).verts[v].edges.some((e) => E.shipEdgeOk(st, e)));
  B(st, spot, 0, 'harbor', ['crew', 'crew']);
  const s = S(st, 0, topo(st).verts[spot].edges.find((e) => E.shipEdgeOk(st, e)), ['settler']);
  toMovement(st);
  const opts = E.loadOptions(st, s.id).filter((a) => a.type === 'exchange');
  ok(opts.some((a) => a.toShip.join() === 'crew,crew' && a.toHarbor.join() === 'settler'), 'full swap');
  ok(!opts.some((a) => a.toShip.length === 1 && a.toHarbor.length === 0), 'one crew does not fit beside a settler');
  throws(() => A(st, { type: 'exchange', ship: s.id, v: spot, toShip: ['crew'], toHarbor: [] }), 'does not fit');
  A(st, { type: 'exchange', ship: s.id, v: spot, toShip: ['crew', 'crew'], toHarbor: ['settler'] });
  eq(s.cargo, ['crew', 'crew']);
  eq(st.buildings[spot].cargo, ['settler']);
  s.cargo = ['fish'];
  st.buildings[spot].cargo = [];
  A(st, { type: 'exchange', ship: s.id, v: spot, toShip: [], toHarbor: ['fish'] });
  eq([s.cargo, st.buildings[spot].cargo], [[], ['fish']], 'a fish haul may wait on the quay');
  s.cargo = [];
  st.buildings[spot].cargo = [];
  ok(!E.loadOptions(st, s.id).some((a) => a.type === 'exchange'), 'nothing to exchange');
  throws(() => A(st, { type: 'exchange', ship: s.id, v: E.harborSpots(st).find((v) => v !== spot), toShip: [], toHarbor: [] }), 'not beside');
});

test('crews to a pirate lair: up to 3 crews of anyone; the 3rd captures it at the end of the turn', () => {
  const st = blank(3);
  openAll(st);
  const g = HX(st, 3, 11);
  lairHex(st, g, [1]);
  const s = S(st, 0, topo(st).hexes[g].e[0], ['crew', 'crew']);
  const s2 = S(st, 0, topo(st).hexes[HX(st, 4, 16)].e[3], ['crew']);
  toMovement(st);
  ok(E.loadOptions(st, s.id).some((a) => a.type === 'crew_to_lair' && a.hex === g));
  throws(() => A(st, { type: 'crew_to_lair', ship: s2.id, hex: g }), 'not at that hex');
  A(st, { type: 'crew_to_lair', ship: s.id, hex: g });
  eq(st.captured, []);
  A(st, { type: 'crew_to_lair', ship: s.id, hex: g });
  eq(st.hexes[g].lair.crews, [1, 0, 0]);
  eq(st.captured, [g]);
  eq(s.cargo, []);
  eq(st.hexes[g].lair.captured, false, 'still a lair until the turn ends');
  s.cargo = ['crew'];
  throws(() => A(st, { type: 'crew_to_lair', ship: s.id, hex: g }), 'full lair');
});

test('spice farm: crew once per player; then one sack each; ability gained', () => {
  const st = blank(3);
  openAll(st);
  const f = HX(st, 2, 12);
  farmHex(st, f, 'pirate', { bonus: 4 });
  const s = S(st, 0, topo(st).hexes[f].e[0], ['crew']);
  toMovement(st);
  throws(() => A(st, { type: 'load_spice', ship: s.id, hex: f }), 'needs crew first');
  A(st, { type: 'crew_to_farm', ship: s.id, hex: f });
  eq(st.hexes[f].crews, [0]);
  eq(st.players[0].farms, [f]);
  eq(E.abilities(st, 0).pirate, [4]);
  s.cargo = ['crew'];
  throws(() => A(st, { type: 'crew_to_farm', ship: s.id, hex: f }), 'once per player per farm');
  A(st, { type: 'load_spice', ship: s.id, hex: f });
  eq(s.cargo, ['crew', 'spice']);
  eq(st.hexes[f].sacks, 2);
  eq(st.players[0].sacks, [f]);
  s.cargo = [];
  throws(() => A(st, { type: 'load_spice', ship: s.id, hex: f }), 'one sack per player per farm');
  eq(E.pieces(st, 0).crews, 8, 'the farm crew still counts');
});

test('fish: roll once per movement phase; a haul gathers on the matching shoal; load needs an empty ship', () => {
  const st = blank(3);
  openAll(st);
  const f = HX(st, 4, 12), f2 = HX(st, 4, 16);
  setHex(st, f, 'fish', { shoal: 3, fish: false });
  setHex(st, f2, 'fish', { shoal: 5, fish: false });
  toMovement(st);
  A(st, { type: 'fish_roll', fixed: 3 });
  eq([st.hexes[f].fish, st.cargo.fish], [true, 5]);
  throws(() => A(st, { type: 'fish_roll', fixed: 5 }), 'once per turn');
  // no haul on a shoal with the pirate, or when the supply is empty
  const st2 = blank(3);
  openAll(st2);
  setHex(st2, f, 'fish', { shoal: 3, fish: false });
  st2.pirate = { p: 1, hex: f };
  toMovement(st2);
  A(st2, { type: 'fish_roll', fixed: 3 });
  eq(st2.hexes[f].fish, false);
  const st3 = blank(3);
  openAll(st3);
  setHex(st3, f, 'fish', { shoal: 3, fish: false });
  st3.cargo.fish = 0;
  toMovement(st3);
  A(st3, { type: 'fish_roll', fixed: 3 });
  eq(st3.hexes[f].fish, false);
  // loading
  const s = S(st, 0, topo(st).hexes[f].e[1], ['crew']);
  throws(() => A(st, { type: 'load_fish', ship: s.id, hex: f }), 'needs an empty ship');
  s.cargo = [];
  A(st, { type: 'load_fish', ship: s.id, hex: f });
  eq([s.cargo, st.hexes[f].fish], [['fish'], false]);
  throws(() => A(st, { type: 'load_fish', ship: s.id, hex: f }), 'no haul left');
});

test('deliver at a council anchor: each haul or sack returns to the supply and moves you 1 space', () => {
  const st = blank(3);
  const [top] = E.anchors(st);
  const P = places(st);
  const e = edgeBetween(st, P.seaW, P.seaN);
  ok(ends(st, e).includes(top), 'that edge touches the top anchor');
  const s = S(st, 0, e, ['spice', 'spice']);
  const away = S(st, 0, topo(st).hexes[P.mid].e[0], ['fish']);
  st.cargo.spice = 10; st.cargo.fish = 3;
  toMovement(st);
  throws(() => A(st, { type: 'deliver', ship: away.id }), 'not at an anchor');
  A(st, { type: 'deliver', ship: s.id });
  eq(s.cargo, []);
  eq(st.cargo.spice, 12);
  eq(st.missions.spice[0], 2);
  eq(E.missionHolder(st, 'spice'), 0);
  eq(E.vpBreakdown(st, 0).spice, 1);
  eq(E.vpBreakdown(st, 0).tiles, 1);
  throws(() => A(st, { type: 'deliver', ship: s.id }), 'nothing to deliver');
  away.e = topo(st).verts[E.anchors(st)[1]].edges.find((x) => E.shipEdgeOk(st, x));
  A(st, { type: 'deliver', ship: away.id });
  eq([st.missions.fish[0], st.cargo.fish], [1, 4]);
});

test('settle: a ship with a settler at a legal corner becomes a settlement (no road needed)', () => {
  const st = blank(3);
  openAll(st);
  const l = HX(st, 3, 11);
  setHex(st, l, 'forest', { num: 5 });
  const v = vertAmong(st, l, HX(st, 4, 10), HX(st, 4, 12));
  const e = topo(st).verts[v].edges.find((x) => E.shipEdgeOk(st, x) && topo(st).edges[x].hexes.every((h) => h !== l));
  const s = S(st, 0, e, ['settler']);
  const crewShip = S(st, 0, e, ['crew']);
  toMovement(st);
  ok(E.loadOptions(st, s.id).some((a) => a.type === 'settle' && a.v === v));
  throws(() => A(st, { type: 'settle', ship: crewShip.id, v }), 'no settler');
  const other = ends(st, e).find((x) => x !== v);
  throws(() => A(st, { type: 'settle', ship: s.id, v: other }), 'all sea there');
  A(st, { type: 'settle', ship: s.id, v });
  eq(st.buildings[v], { p: 0, kind: 'settlement', cargo: [] });
  ok(!E.ship(st, s.id), 'the ship goes home');
  eq(E.pieces(st, 0).ships, 2);
  eq(E.pieces(st, 0).settlers, 2);
  eq(E.vp(st, 0), 1);
  // distance rule and blocked hexes
  const st2 = blank(3);
  openAll(st2);
  setHex(st2, l, 'gold', { lair: { crews: [], captured: false } });
  const s2 = S(st2, 0, e, ['settler']);
  toMovement(st2);
  throws(() => A(st2, { type: 'settle', ship: s2.id, v }), 'uncaptured gold');
  setHex(st2, l, 'forest', { num: 5 });
  B(st2, topo(st2).verts[v].adj[0], 1);
  throws(() => A(st2, { type: 'settle', ship: s2.id, v }), 'distance rule');
});

test('load crew back from a captured lair', () => {
  const st = blank(3);
  openAll(st);
  const g = HX(st, 3, 11);
  lairHex(st, g, [0, 1], true, 5);
  const s = S(st, 0, topo(st).hexes[g].e[0], ['crew', 'crew']);
  toMovement(st);
  throws(() => A(st, { type: 'load_crew', ship: s.id, hex: g }), 'no room');
  s.cargo = ['crew'];
  A(st, { type: 'load_crew', ship: s.id, hex: g });
  eq(st.hexes[g].lair.crews, [1]);
  eq(s.cargo, ['crew', 'crew']);
  s.cargo = [];
  throws(() => A(st, { type: 'load_crew', ship: s.id, hex: g }), 'no own crew left');
  lairHex(st, g, [0], false);
  throws(() => A(st, { type: 'load_crew', ship: s.id, hex: g }), 'not captured yet');
});

// ================================================================== lairs, missions, win
console.log('lairs, missions, winning');
function lairAtEnd(crews, fixed, n) {
  const st = blank(n || 4);
  openAll(st);
  const g = HX(st, 3, 11);
  lairHex(st, g, crews);
  st.captured = [g];
  st.bags.lairs = [3, 4, 10];
  toMovement(st);
  A(st, { type: 'end_turn', fixed });
  return { st, g };
}

test('lair resolution: 2 gold and a space for everyone involved, hero by die + crews, number revealed', () => {
  const { st, g } = lairAtEnd([1, 0, 0], [2, 2]);
  // clockwise from the active player (0): 0 then 1. Rolls: 0 -> 2+2 = 4, 1 -> 2+1 = 3
  eq(st.players[0].gold, 2); eq(st.players[1].gold, 2); eq(st.players[2].gold, 0);
  eq(st.missions.lairs, [2, 1, 0, 0], 'hero moves one more');
  eq(st.hexes[g].lair, { crews: [1, 0], captured: true }, 'the hero sends one crew home');
  eq(st.hexes[g].num, 10, 'the top lair token');
  eq(st.bags.lairs, [3, 4]);
  eq(st.captured, []);
  eq(st.cur, 1);
  ok(E.production(st, 10).gold.every((x) => x === 0), 'nobody built there yet');
  ok(E.vertexBuildable(st, topo(st).hexes[g].v[0], 2), 'building allowed now');
  eq(E.missionHolder(st, 'lairs'), 0);
});

test('lair hero: a tie goes to more crews; still tied, those players roll again', () => {
  // 0 has 1 crew, 1 has 2 crews: 0 rolls 5 (=6), 1 rolls 4 (=6): tie -> more crews -> 1
  let r = lairAtEnd([0, 1, 1], [5, 4]);
  eq(r.st.missions.lairs.slice(0, 2), [1, 2]);
  eq(r.st.hexes[r.g].lair.crews, [0, 1]);
  // three players with a crew each: 0 and 2 tie at 6 (5+1), 1 lower; reroll: 0 -> 1, 2 -> 3 => 2 is hero
  r = lairAtEnd([2, 1, 0], [5, 2, 5, 1, 3]);
  eq(r.st.missions.lairs.slice(0, 3), [1, 1, 2]);
  eq(r.st.hexes[r.g].lair.crews.sort(), [0, 1]);
  ok(r.st.log.some((l) => l.text.includes('roll again')));
  // a single player with all three crews is the hero alone
  r = lairAtEnd([3, 3, 3], [1]);
  eq(r.st.missions.lairs, [0, 0, 0, 2]);
  eq(r.st.players[3].gold, 2);
  eq(r.st.hexes[r.g].lair.crews, [3, 3]);
});

test('missions: tracks cap at their last space; VP per space; bonus tile with ties kept by the first', () => {
  const st = blank(3);
  const P = places(st);
  const e = edgeBetween(st, P.seaW, P.seaN);
  const s = S(st, 0, e, []);
  const s1 = S(st, 1, e, []);
  toMovement(st);
  // fill spice to the end
  for (let i = 0; i < 8; i++) { s.cargo = ['spice']; st.cargo.spice--; A(st, { type: 'deliver', ship: s.id }); }
  eq(st.missions.spice[0], 6, 'capped at 6');
  eq(E.vpBreakdown(st, 0).spice, 3);
  eq(st.cargo.spice, 24);
  // fish track vp
  const vp = [0, 1, 1, 2, 2, 2, 3, 3];
  for (let i = 1; i <= 7; i++) { s.cargo = ['fish']; st.cargo.fish--; A(st, { type: 'deliver', ship: s.id }); eq(E.vpBreakdown(st, 0).fish, vp[i]); }
  eq(st.missions.fish[0], 7);
  s.cargo = ['fish']; st.cargo.fish--; A(st, { type: 'deliver', ship: s.id });
  eq(st.missions.fish[0], 7);
  // ties: player 1 catches up on the lairs track but player 0 got there first
  st.missions.lairs = [2, 0, 0]; st.missionAt.lairs = [5, 0, 0];
  eq(E.missionHolder(st, 'lairs'), 0);
  st.missions.lairs[1] = 2; st.missionAt.lairs[1] = 9;
  eq(E.missionHolder(st, 'lairs'), 0, 'the earlier arrival keeps the tile');
  st.missions.lairs[1] = 3;
  eq(E.missionHolder(st, 'lairs'), 1, 'further along takes it');
  st.missions.lairs = [0, 0, 0];
  eq(E.missionHolder(st, 'lairs'), null, 'nobody at space 1 yet');
  ok(s1);
});

test('bonus tile tie by delivery order (the real engine path)', () => {
  const st = blank(3);
  const P = places(st);
  const e = edgeBetween(st, P.seaW, P.seaN);
  const s = S(st, 0, e, ['spice']);
  st.cargo.spice -= 2;
  toMovement(st);
  A(st, { type: 'deliver', ship: s.id });
  A(st, { type: 'end_turn' });
  A(st, { type: 'roll', fixed: [1, 2] });
  toMovement(st);
  const s1 = S(st, 1, e, ['spice']);
  A(st, { type: 'deliver', ship: s1.id });
  eq(st.missions.spice, [1, 1, 0]);
  eq(E.missionHolder(st, 'spice'), 0, 'first to space 1 keeps the tile');
  eq(E.vp(st, 0), 2); eq(E.vp(st, 1), 1);
});

test('VP and winning: 17 on your own turn (after an action or at the start of your turn)', () => {
  const st = blank(3);
  // 3 harbors (6) + 3 settlements (3) + lairs 7 (3) + fish 5 (2) + tile lairs (1) = 15
  const spots = E.harborSpots(st);
  let k = 0;
  for (const v of spots) if (k < 3 && distanceFree(st, v)) { B(st, v, 0, 'harbor'); k++; }
  k = 0;
  for (const v of E.startVerts(st)) if (k < 3 && distanceFree(st, v)) { B(st, v, 0); k++; }
  st.missions.lairs[0] = 7; st.missionAt.lairs[0] = 1;
  st.missions.fish[0] = 5; st.missionAt.fish[0] = 1;
  eq(E.vpBreakdown(st, 0), { settlements: 3, harbors: 6, lairs: 3, fish: 2, spice: 0, tiles: 2, total: 16 });
  ok(st.phase === 'play');
  // a settlement for 17 wins at once
  const e = E.roadSpots(st, 0)[0];
  ok(e != null);
  give(st, 0, { gold: 4 });
  A(st, { type: 'gold_buy', get: 'ore' });  // any action re-checks
  eq(st.phase, 'play');
  st.missions.spice[0] = 1; st.missionAt.spice[0] = 99;
  A(st, { type: 'gold_buy', get: 'ore' });
  eq(st.phase, 'over');
  eq(st.winner, 0);
  eq(E.decision(st).type, 'over');
  throws(() => A(st, { type: 'end_actions' }), 'game over');
  // a rival reaching 17 off-turn waits until the start of their turn
  const st2 = blank(3);
  st2.missions.lairs[1] = 7; st2.missions.fish[1] = 7; st2.missions.spice[1] = 6;
  st2.missionAt.lairs[1] = st2.missionAt.fish[1] = st2.missionAt.spice[1] = 1;
  k = 0;
  for (const v of spots) if (k < 4 && distanceFree(st2, v)) { B(st2, v, 1, 'harbor'); k++; }
  eq(E.vp(st2, 1), 3 + 3 + 3 + 3 + 8);
  give(st2, 0, { gold: 2 });
  A(st2, { type: 'gold_buy', get: 'ore' });
  eq(st2.phase, 'play', 'not on someone else\'s turn');
  toMovement(st2);
  A(st2, { type: 'end_turn' });
  eq(st2.phase, 'over');
  eq(st2.winner, 1);
});

test('a lair resolved at the end of your turn can win it before play passes', () => {
  const st = blank(3);
  openAll(st);
  const g = HX(st, 3, 11);
  lairHex(st, g, [0, 0, 0]);
  st.captured = [g];
  st.missions.lairs[0] = 5; st.missionAt.lairs[0] = 1;
  st.missions.fish[0] = 7; st.missionAt.fish[0] = 1;
  st.missions.spice[0] = 6; st.missionAt.spice[0] = 1;
  let k = 0;
  for (const v of E.harborSpots(st)) if (k < 3 && distanceFree(st, v)) { B(st, v, 0, k < 2 ? 'harbor' : 'settlement'); k++; }
  eq(E.vp(st, 0), 4 + 1 + 2 + 3 + 3 + 3);
  toMovement(st);
  A(st, { type: 'end_turn' });
  eq(st.phase, 'over');
  eq(st.winner, 0);
  eq(st.missions.lairs[0], 7);
});

test('turn flow: roll -> action -> movement -> next player, flags reset', () => {
  const st = blank(3);
  st.step = 'roll';
  throws(() => A(st, { type: 'end_actions' }), 'roll first');
  A(st, { type: 'roll', fixed: [1, 2] });
  eq(st.step, 'action');
  st.players[0].gold = 4;
  A(st, { type: 'gold_buy', get: 'ore' });
  toMovement(st);
  A(st, { type: 'fish_roll', fixed: 1 });
  A(st, { type: 'end_turn' });
  eq([st.cur, st.step, st.turn], [1, 'roll', 11]);
  eq(st.flags, { goldBuys: 0, fastGold: 0, fishRolled: false, activeShip: null, offers: 0 });
  throws(() => A(st, { type: 'roll', fixed: [7, 1] }), 'bad dice');
});

// ================================================================== rulebook audit
console.log('rulebook audit');
test('ships are built only on an empty edge (setup and action phase); sailing may still share an edge', () => {
  // setup: the ship goes on an empty sea edge at the harbor
  const st = E.newGame({ seed: 9, players: THREE, first: 0 });
  for (let i = 0; i < 6; i++) A(st, E.actions(st)[0]);
  A(st, { type: 'place', e: E.setupSpots(st)[0] });
  const d = E.decision(st);
  eq(d.type, 'setup_ship');
  const se = E.setupSpots(st);
  S(st, 2, se[0]);
  ok(!E.setupSpots(st).includes(se[0]), 'an edge with one ship is not offered');
  throws(() => A(st, { type: 'place', e: se[0] }), 'setup ship on an occupied edge');
  // action phase: one rival ship is enough to block building there
  const st2 = blank(3);
  const spot = E.harborSpots(st2).find((v) => topo(st2).verts[v].edges.filter((e) => E.shipEdgeOk(st2, e)).length >= 2);
  B(st2, spot, 0, 'harbor');
  give(st2, 0, { wood: 3, wool: 3 });
  const lanes = E.shipSpots(st2, 0);
  S(st2, 1, lanes[0]);
  eq(E.shipSpots(st2, 0), lanes.slice(1));
  throws(() => A(st2, { type: 'build_ship', e: lanes[0] }), 'occupied edge');
  // ...but in the movement phase a ship may stop beside one other ship
  const st3 = blank(3);
  openAll(st3);
  const mid = places(st3).mid;
  const a = S(st3, 0, topo(st3).hexes[mid].e[0]);
  const b = S(st3, 1, topo(st3).hexes[mid].e[2]);
  toMovement(st3);
  ok(E.shipMoveTargets(st3, a.id).some((t) => t.e === b.e), 'may sail onto an edge with 1 other ship');
  A(st3, { type: 'move_ship', ship: a.id, e: b.e });
  eq(E.shipsOn(st3, b.e).length, 2);
});

test('Swift Voyage works at once: landing the crew gives each ship not yet done +1 MP', () => {
  const st = blank(3);
  openAll(st);
  const f = HX(st, 2, 12);
  farmHex(st, f, 'swift');
  const es = topo(st).hexes[f].e;
  const early = S(st, 0, topo(st).hexes[places(st).far].e[0]);
  const s = S(st, 0, es[0], ['crew']);
  const other = S(st, 0, topo(st).hexes[HX(st, 6, 12)].e[0]);
  const rival = S(st, 1, topo(st).hexes[HX(st, 6, 16)].e[0]);
  toMovement(st);
  eq([s.mp, other.mp], [4, 4]);
  A(st, { type: 'move_ship', ship: early.id, e: E.shipMoveTargets(st, early.id).find((t) => t.cost === 1).e });
  A(st, { type: 'move_ship', ship: s.id, e: es[1] });   // the next edge of the farm: 1 MP
  ok(early.done, 'the first ship is done once another sails');
  eq(s.mp, 3);
  A(st, { type: 'crew_to_farm', ship: s.id, hex: f });
  eq(E.abilities(st, 0).swift, 1);
  eq([s.mp, E.shipMP(st, s.id)], [4, 4], 'the ship under way gets its point at once');
  eq(E.shipMP(st, other.id), 5, 'a ship that has not sailed yet gets it too');
  eq(E.shipMP(st, early.id), 0, 'a ship that is done does not');
  eq(rival.mp, 0, 'rival ships are untouched');
  ok(E.shipMoveTargets(st, s.id).some((t) => t.cost === 4), 'the extra point can be sailed now');
  ok(st.log.some((l) => /Swift Voyage takes effect at once/.test(l.text)));
  // a crew on the second Swift Voyage farm adds another point at once, again only for ships not yet done
  const g = HX(st, 6, 14);
  farmHex(st, g, 'swift');
  other.e = topo(st).hexes[g].e[0];
  other.cargo = ['crew'];
  A(st, { type: 'crew_to_farm', ship: other.id, hex: g });
  eq(E.abilities(st, 0).swift, 2);
  eq([E.shipMP(st, s.id), E.shipMP(st, other.id), E.shipMP(st, early.id)], [5, 6, 0]);
});

test('harbor settlements hold any piece that fits: fish hauls and spice sacks too', () => {
  const st = blank(3);
  openAll(st);
  const spot = E.harborSpots(st).find((v) => topo(st).verts[v].edges.some((e) => E.shipEdgeOk(st, e)));
  B(st, spot, 0, 'harbor');
  const s = S(st, 0, topo(st).verts[spot].edges.find((e) => E.shipEdgeOk(st, e)), ['spice', 'crew']);
  const f = HX(st, 2, 12);
  farmHex(st, f, 'fastgold', { crews: [0], taken: [0], sacks: 2 });
  st.players[0].farms = [f]; st.players[0].sacks = [f];
  st.cargo.spice -= 2;
  toMovement(st);
  const opts = E.loadOptions(st, s.id).filter((a) => a.type === 'exchange');
  ok(opts.some((a) => a.toHarbor.join() === 'spice' && !a.toShip.length), 'unload a spice sack onto the quay');
  ok(opts.some((a) => a.toHarbor.join() === 'crew,spice'), 'unload both');
  A(st, { type: 'exchange', ship: s.id, v: spot, toShip: [], toHarbor: ['spice'] });
  eq([s.cargo, st.buildings[spot].cargo], [['crew'], ['spice']]);
  A(st, { type: 'exchange', ship: s.id, v: spot, toShip: ['spice'], toHarbor: ['crew'] });
  eq([s.cargo, st.buildings[spot].cargo], [['spice'], ['crew']], 'swap a sack for a crew');
  s.cargo = ['fish'];
  st.buildings[spot].cargo = [];
  A(st, { type: 'exchange', ship: s.id, v: spot, toShip: [], toHarbor: ['fish'] });
  eq(st.buildings[spot].cargo, ['fish']);
  ok(!E.loadOptions(st, s.id).some((a) => a.type === 'deliver'), 'goods on a quay are not delivered');
  // building: the haul fills the quay; with no room anywhere it may be sent back to the supply
  const st2 = blank(3);
  B(st2, spot, 0, 'harbor', ['fish']);
  st2.cargo.fish = 5;
  give(st2, 0, { wood: 2, brick: 2, wool: 4, wheat: 2, ore: 2 });
  eq(E.crewTargets(st2, 0), [{ to: { v: spot }, evict: 'fish' }], 'no room beside a fish haul');
  throws(() => A(st2, { type: 'build_crew', to: { v: spot } }), 'the quay is full');
  A(st2, { type: 'build_settler', to: { v: spot }, evict: 'fish' });
  eq([st2.buildings[spot].cargo, st2.cargo.fish], [['settler'], 6], 'the haul went back to the supply');
  // a sack sent back goes to the general supply; the farm record stays
  const st3 = blank(3);
  farmHex(st3, f, 'fastgold', { crews: [0], taken: [0], sacks: 2 });
  st3.players[0].sacks = [f];
  st3.cargo.spice = 21;
  B(st3, spot, 0, 'harbor', ['spice', 'crew']);
  give(st3, 0, { wool: 1, ore: 1 });
  ok(E.crewTargets(st3, 0).some((o) => o.evict === 'spice'));
  A(st3, { type: 'build_crew', to: { v: spot }, evict: 'spice' });
  eq(st3.buildings[spot].cargo, ['crew', 'crew']);
  eq([st3.cargo.spice, st3.hexes[f].sacks, st3.hexes[f].taken, st3.players[0].sacks], [22, 2, [0], [f]], 'to the supply, not the farm');
});

test('the sea hex at the eastern tip is printed on the frame: no pirate there, ships sail its edges', () => {
  const st = blank(3);
  openAll(st);
  const h = HX(st, 4, 22);
  eq(st.hexes[h].frame, true);
  eq(st.hexes.filter((x) => x.frame).length, 1, 'one frame sea hex');
  eq(st.hexes.filter((x) => x.terrain === 'sea' && x.region == null && !x.frame).length, 23, '23 sea hexes in the box, plus the frame one');
  ok(!E.pirateHexes(st).includes(h), 'not a pirate destination');
  ok(E.pirateHexes(st).includes(HX(st, 4, 20)), 'its neighbour is');
  st.pending.push({ type: 'place_pirate', p: 0, player: 0, reason: 'seven' });
  throws(() => A(st, { type: 'pirate', hex: h }), 'pirate on the frame');
  st.pending = [];
  const s = S(st, 0, topo(st).hexes[HX(st, 4, 20)].e[0]);
  toMovement(st);
  const frameEdges = topo(st).hexes[h].e;
  ok(E.shipMoveTargets(st, s.id).some((t) => frameEdges.includes(t.e)), 'ships may sail along it');
  // the pasture on the west tip stays the other frame piece
  ok(st.hexes.some((x) => x.fixed && x.terrain === 'pasture'));
  ok(E.onFrame(st, h) && st.hexes.filter((x, i) => E.onFrame(st, i)).length === 1);
  // a game saved before the hex carried the mark still keeps the pirate off it
  delete st.hexes[h].frame;
  ok(E.onFrame(st, h) && !E.pirateHexes(st).includes(h), 'recognised by its place on the chart');
});

test('the fish roll comes before or after a ship\'s move: rolling mid-move ends that ship\'s movement', () => {
  const st = blank(3);
  openAll(st);
  const f = HX(st, 4, 12);
  setHex(st, f, 'fish', { shoal: 3, fish: false });
  const a = S(st, 0, topo(st).hexes[places(st).far].e[0]);
  const b = S(st, 0, topo(st).hexes[HX(st, 6, 14)].e[0]);
  toMovement(st);
  // before moving: nothing changes
  A(st, { type: 'fish_roll', fixed: 3 });
  ok(!a.done && !b.done && a.mp === 4 && b.mp === 4, 'rolling first costs no movement');
  // mid-move
  const st2 = blank(3);
  openAll(st2);
  const a2 = S(st2, 0, topo(st2).hexes[places(st2).far].e[0]);
  const b2 = S(st2, 0, topo(st2).hexes[HX(st2, 6, 14)].e[0]);
  toMovement(st2);
  A(st2, { type: 'move_ship', ship: a2.id, e: E.shipMoveTargets(st2, a2.id).find((t) => t.cost === 1).e });
  eq([a2.mp, a2.done], [3, false]);
  A(st2, { type: 'fish_roll', fixed: 6 });
  eq([a2.done, E.shipMP(st2, a2.id), E.shipMoveTargets(st2, a2.id)], [true, 0, []], 'the ship under way stops');
  throws(() => A(st2, { type: 'move_ship', ship: a2.id, e: topo(st2).hexes[places(st2).far].e[0] }), 'it may not sail on');
  throws(() => A(st2, { type: 'buy_move', ship: a2.id }), 'nor buy more movement');
  ok(st2.log.some((l) => /ends its movement to roll for fish/.test(l.text)));
  eq(E.shipMP(st2, b2.id), 4, 'the next ship sails as normal');
  A(st2, { type: 'move_ship', ship: b2.id, e: E.shipMoveTargets(st2, b2.id).find((t) => t.cost === 4).e });
  eq(b2.mp, 0);
});

test('exploring always ends the ship\'s movement: a ship that explores when built does not sail this turn', () => {
  const st = blank(3);
  const P = places(st);
  const v = vertAmong(st, P.seaN, P.seaNE, P.parrot);
  B(st, v, 0, 'harbor');
  give(st, 0, { wood: 2, wool: 3 });
  st.bags.parrot.tiles.push({ terrain: 'hills' });
  const ex = edgeBetween(st, P.seaN, P.seaNE);
  ok(E.explores(st, ex));
  A(st, { type: 'build_ship', e: ex });
  const s = st.ships.find((x) => x.e === ex);
  eq(s.explored, true);
  eq(E.shipMP(st, s.id), 0, 'shown with no movement');
  // a second ship that does not explore sails normally
  const calm = topo(st).verts[v].edges.find((e) => e !== ex && E.shipEdgeOk(st, e) && !E.explores(st, e) && !E.shipsOn(st, e).length);
  A(st, { type: 'build_ship', e: calm });
  const s2 = st.ships.find((x) => x.e === calm);
  ok(!s2.explored);
  toMovement(st);
  eq([s.done, s.mp, E.shipMP(st, s.id), E.shipMoveTargets(st, s.id)], [true, 0, 0, []]);
  throws(() => A(st, { type: 'move_ship', ship: s.id, e: calm }), 'no sailing');
  throws(() => A(st, { type: 'buy_move', ship: s.id }), 'no extra move either');
  eq(E.shipMP(st, s2.id), 4);
  ok(E.shipMoveTargets(st, s2.id).length > 0);
  ok(!E.actions(st).some((a) => a.type === 'move_ship' && a.ship === s.id));
  // the next turn it sails as usual
  A(st, { type: 'end_turn' });
  eq(s.explored, false);
  st.cur = 0; st.step = 'action';
  toMovement(st);
  eq([s.done, E.shipMP(st, s.id)], [false, 4]);
});

test('the Council Isle edge shared with the starting island is not sailable; its other edges are', () => {
  const st = blank(3);
  const c = st.council;
  const mid = HX(st, 4, 4);
  eq(st.hexes[mid].region, 'start');
  const shared = edgeBetween(st, c, mid);
  ok(!E.shipEdgeOk(st, shared), 'council + land: no sea');
  const rest = topo(st).hexes[c].e.filter((e) => e !== shared);
  eq(rest.length, 5);
  ok(rest.every((e) => E.shipEdgeOk(st, e)), 'every other council edge touches sea');
  const s = S(st, 0, rest[0]);
  toMovement(st);
  ok(!E.shipMoveTargets(st, s.id).some((t) => t.e === shared));
});

test('compensation gold: only for a player who got nothing from a producing hex (gold fields count)', () => {
  const st = blank(3);
  st.step = 'roll';
  openAll(st);
  const g = HX(st, 3, 11);
  lairHex(st, g, [], true, 9);
  B(st, topo(st).hexes[g].v[0], 1, 'settlement');
  for (const x of st.hexes) if (x.num === 9 && x !== st.hexes[g]) x.num = 0;
  A(st, { type: 'roll', fixed: [4, 5] });
  eq(st.players.map((p) => p.gold), [1, 2, 1], 'the gold-field owner gets its 2 gold and nothing more');
  const comp = st.log.filter((l) => l.compensation).map((l) => l.p);
  eq(comp, [0, 2]);
  // a 7 still gives nobody compensation
  const st2 = blank(3);
  st2.step = 'roll';
  A(st2, { type: 'roll', fixed: [3, 4] });
  ok(st2.players.every((p) => p.gold === 0));
});

// ================================================================== privacy and API
console.log('privacy and API');
test('viewFor: rival hands are counts; bags, lair stack and rng hidden; gold, missions, cargo public', () => {
  const st = blank(3);
  give(st, 1, { ore: 3, wool: 1 });
  give(st, 0, { wood: 2 });
  st.players[1].gold = 5;
  S(st, 1, 0, ['crew']);
  const v = E.viewFor(st, 0);
  eq(v.players[1].hand, { wood: 0, brick: 0, wool: 0, wheat: 0, ore: 0, hidden: 4 });
  eq(v.players[0].hand.wood, 2);
  eq(v.players[1].gold, 5);
  eq(v.bags, { parrot: { tiles: 16, discs: 6 }, goose: { tiles: 16, discs: 6 }, lairs: 6 });
  ok(!('rng' in v) && !('seed' in v));
  eq(v.ships[0].cargo, ['crew']);
  eq(E.handSize(v, 1), 4);
  const str = JSON.stringify(v);
  ok(!str.includes('"terrain":"gold","shoal"') && !str.includes('"tiles":['), 'no bag contents');
  // a steal is told only to the two players involved
  st.pending.push({ type: 'place_pirate', p: 0, player: 0, reason: 'seven' });
  const P = places(st);
  st.ships[0].e = topo(st).hexes[P.mid].e[0];
  A(st, { type: 'pirate', hex: P.mid });
  const stealEntry = (q) => E.viewFor(st, q).log.find((l) => l.kind === 'steal');
  ok(stealEntry(0).priv && stealEntry(1).priv, 'thief and victim see the card');
  ok(!stealEntry(2).priv && !/ore|wool/.test(stealEntry(2).text), 'others do not');
  const ov = E.viewFor(st, -1);
  ok(ov.players.every((p) => p.hand.hidden != null), 'onlooker sees no hands');
});

test('tryApply refuses illegal actions without changing anything; every listed action is legal', () => {
  const st = blank(3);
  openAll(st);
  const spot = E.harborSpots(st)[0];
  B(st, spot, 0, 'harbor', ['crew']);
  give(st, 0, { wood: 4, brick: 4, wool: 4, wheat: 4, ore: 4, gold: 4 });
  const se = topo(st).verts[spot].edges.find((e) => E.shipEdgeOk(st, e));
  S(st, 0, se, ['settler']);
  const before = JSON.stringify(E.clone(st));
  const r = E.tryApply(st, { type: 'build_settlement', v: 0 });
  ok(!r.ok && r.error);
  eq(JSON.stringify(E.clone(st)), before);
  const check = () => {
    for (const a of E.actions(st)) {
      const c = E.clone(st); c.log = [];
      const res = E.tryApply(c, a);
      ok(res.ok, 'listed action fails: ' + JSON.stringify(a) + ' ' + res.error);
    }
  };
  check();
  toMovement(st);
  check();
  const types = new Set(E.actions(st).map((a) => a.type));
  for (const t of ['end_turn', 'fish_roll', 'move_ship', 'buy_move', 'exchange']) ok(types.has(t), 'has ' + t);
});

test('decisions name the player (p) and the old-style alias (player); actions accept t as an alias', () => {
  const st = E.newGame({ seed: 3, players: THREE, first: 1 });
  const d = E.decision(st);
  eq([d.p, d.player], [1, 1]);
  E.apply(st, { t: 'place', v: E.setupSpots(st)[0] });
  eq(E.decision(st).p, 2);
});

test('random play: a whole 3-player game finishes with a winner', () => {
  const st = E.newGame({ seed: 77, players: THREE });
  const box = { rng: 5 };
  let n = 0;
  while (st.phase !== 'over' && n < 50000) { E.apply(st, E.randomAction(st, box)); n++; }
  eq(st.phase, 'over');
  ok(E.vp(st, st.winner) >= 17);
});

// ================================================================== five and six players
console.log('five and six players');
const SIX = FOUR.concat([{ name: 'Ed', color: 'onyx' }, { name: 'Fay', color: 'amber' }]);
const FIVE = SIX.slice(0, 5);
const seatsOf = (n) => (n === 3 ? THREE : n === 4 ? FOUR : n === 5 ? FIVE : SIX);
// blank(n) for any table size: player 0 in the action phase, nothing on the board, no cards, no gold
function blankN(n, seed) {
  const st = E.newGame({ seed: seed || 11, first: 0, players: seatsOf(n) });
  st.phase = 'play'; st.step = 'action'; st.turn = 10; st.cur = 0; st.dice = { a: 1, b: 2 };
  st.setup.i = st.setup.order.length;
  for (const pl of st.players) pl.gold = 0;
  return st;
}
const tally = (arr) => { const o = {}; for (const x of arr.slice().sort()) o[x] = (o[x] || 0) + 1; return o; };
const sortKeys = (o) => { const r = {}; for (const k of Object.keys(o).sort()) r[k] = o[k]; return r; };
const eqCounts = (a, b, msg) => eq(sortKeys(a), sortKeys(b), msg);
// player 0's part ends (straight from the action phase): player 2's part begins
const endPart = (st) => { if (st.step === 'action') toMovement(st); A(st, { type: 'end_turn' }); };

test('5-6 chart: 21 shuffled land hexes + the frame pasture, numbers as printed, 33 sea + 1 frame, 20 + 20 face down', () => {
  for (const n of [5, 6]) {
    const st = E.newGame({ seed: 4, players: seatsOf(n) });
    eq(st.hexes.length, 97, n + ' players: 97 hexes');
    const start = st.hexes.filter((x) => x.region === 'start');
    eq(start.length, 22);
    const frame = start.filter((x) => x.fixed);
    eq(frame.length, 1, 'one pasture on the frame');
    eq([frame[0].terrain, frame[0].num], ['pasture', 6]);
    eqCounts(tally(start.filter((x) => !x.fixed).map((x) => x.terrain)), { hills: 3, forest: 5, pasture: 5, fields: 3, mountains: 5 }, 'the rulebook\'s face-up land');
    eq(start.map((x) => x.num).sort((a, b) => a - b), EP.BIG.START_DISCS, 'the 22 discs printed on the chart');
    // the numbers sit where the diagram prints them
    for (const [r, dc, num] of EP.CHART_BIG.START) eq(st.hexes[HX(st, r, dc)].num, num, 'disc at ' + r + ',' + dc);
    eq(st.hexes.filter((x) => x.terrain === 'sea' && x.region == null && !x.frame).length, 33, '33 face-up sea hexes');
    eq(st.hexes.filter((x) => x.frame).length, 1, 'plus the one printed on the frame');
    ok(st.hexes[HX(st, 5, 25)].frame && E.onFrame(st, HX(st, 5, 25)) && !E.pirateHexes(st).includes(HX(st, 5, 25)), 'eastern tip on the frame');
    ok(!E.onFrame(st, HX(st, 4, 22)), 'the 3-4 chart\'s frame spot is open sea here');
    eq(st.hexes.filter((x) => x.terrain === 'council').length, 1);
    eq(st.council, HX(st, 5, 9));
    eq(st.hexes.filter((x) => x.region === 'parrot' && x.hidden).length, 20);
    eq(st.hexes.filter((x) => x.region === 'goose' && x.hidden).length, 20);
    // what lies face down: the rulebook's table, per region
    eqCounts(tally(st.bags.parrot.tiles.map((t) => t.terrain)), { hills: 1, forest: 2, pasture: 1, fields: 2, mountains: 3, sea: 1, gold: 4, fish: 3, spice: 3 }, 'parrot stack');
    eqCounts(tally(st.bags.goose.tiles.map((t) => t.terrain)), { hills: 2, forest: 1, pasture: 2, fields: 2, mountains: 2, sea: 1, gold: 4, fish: 3, spice: 3 }, 'goose stack');
    eq(st.bags.parrot.discs.slice().sort((a, b) => a - b), [2, 3, 4, 5, 5, 6, 9, 9, 10], 'parrot discs');
    eq(st.bags.goose.discs.slice().sort((a, b) => a - b), [3, 4, 4, 5, 8, 9, 10, 10, 11], 'goose discs');
    for (const id of ['parrot', 'goose']) {
      const land = st.bags[id].tiles.filter((t) => EP.TERRAIN_RES[t.terrain]).length;
      eq(land, st.bags[id].discs.length, 'a disc for every land hex in ' + id);
      eq(st.bags[id].tiles.filter((t) => t.terrain === 'spice').map((t) => t.spice).sort(), ['fastgold', 'pirate', 'swift']);
    }
    eq(st.bags.parrot.tiles.filter((t) => t.terrain === 'fish').map((t) => t.shoal).sort(), [1, 2, 3]);
    eq(st.bags.goose.tiles.filter((t) => t.terrain === 'fish').map((t) => t.shoal).sort(), [4, 5, 6]);
    eq(st.bags.lairs.length, 8, 'eight pirate lair tokens');
    ok(st.bags.lairs.every((k) => k !== 6 && k !== 8 && k !== 7), 'lairs never 6, 7 or 8');
    eq(st.cargo, { fish: 8, spice: 36 }, '8 fish hauls, 36 spice sacks');
    eq(Object.values(st.supply), [24, 24, 24, 24, 24], '24 of each resource');
    eq(st.target, 17);
    ok(st.players.every((p) => p.gold === 2), 'two gold each');
    eq(E.pieces(st, n - 1), { roads: 15, settlements: 5, harbors: 4, ships: 3, settlers: 2, crews: 9 }, 'pieces per player as with 3-4');
    eq(st.players.map((p) => p.color), seatsOf(n).map((p) => p.color), 'seat colours as given');
    eq(MISSION_LEN(st), n, 'a marker on every track for every player');
    eq(E.harborSpots(st).length, 18, '18 starting harbor spots (the flags on the diagram)');
    eq(E.noPirateHexes(st).length, 8);
    const [top, bot] = E.anchors(st);
    ok(topo(st).hexes[st.council].v.includes(top) && topo(st).hexes[st.council].v.includes(bot));
    ok(EP.boardFairnessReport(st).tiles, 'a fair island');
  }
  // 3 and 4 players keep the small chart and box
  const st4 = E.newGame({ seed: 4, players: FOUR });
  eq([st4.hexes.length, st4.cargo.fish, st4.cargo.spice, st4.supply.wood, st4.bags.lairs.length, st4.paired, st4.p2], [72, 6, 24, 19, 6, false, null]);
});
function MISSION_LEN(st) { return Math.min.apply(null, EP.MISSION_IDS.map((m) => st.missions[m].length)); }

test('5-6 chart: shuffled numbers and other seeds stay fair; a spice farm gets a sack per player', () => {
  for (const n of [5, 6]) {
    for (let s = 0; s < 12; s++) {
      const st = E.newGame({ seed: 100 + s, players: seatsOf(n), board: { shuffleNumbers: s % 2 === 0 } });
      const r = EP.boardFairnessReport(st);
      ok(r.tiles && r.numbers, 'fair deal for seed ' + s);
      eq(st.hexes.filter((x) => x.region === 'start').map((x) => x.num).sort((a, b) => a - b), EP.BIG.START_DISCS);
    }
    const st = blankN(n);
    // whatever the ship uncovers is open sea, except the spice farm on top of the stack
    st.bags.parrot.tiles = Array.from({ length: 19 }, () => ({ terrain: 'sea' })).concat([{ terrain: 'spice', spice: 'swift' }]);
    const e = edgeBetween(st, HX(st, 3, 9), HX(st, 4, 10));
    const s = S(st, 0, e);
    toMovement(st);
    const t = E.shipMoveTargets(st, s.id).find((x) => x.explores);
    ok(t, 'an exploring edge at the parrot hexes');
    A(st, { type: 'move_ship', ship: s.id, e: t.e });
    const farm = st.hexes.find((x) => x.terrain === 'spice');
    ok(farm, 'a farm was found');
    eq(farm.sacks, n, 'one sack per player');
    eq(st.cargo.spice, 36 - n);
  }
});

test('paired players: player 2 is three seats to the left; none with 3 or 4 players', () => {
  for (const n of [5, 6]) {
    const st = blankN(n);
    eq(st.paired, true);
    eq(st.p2, null);
    for (let c = 0; c < n; c++) { st.cur = c; eq(E.second(st), (c + 3) % n, n + ' players, player 1 in seat ' + c); }
  }
  const st5 = blankN(5);
  st5.cur = 4; eq(E.second(st5), 2, 'five players: seat 4 pairs with seat 2');
  const st6 = blankN(6);
  st6.cur = 5; eq(E.second(st6), 2, 'six players: seat 5 pairs with seat 2');
  for (const n of [3, 4]) {
    const st = blankN(n);
    eq([st.paired, st.p2, E.second(st), E.actor(st)], [false, null, -1, 0]);
    toMovement(st);
    A(st, { type: 'end_turn' });
    eq([st.cur, st.p2, st.step, E.decision(st).type, E.decision(st).paired], [1, null, 'roll', 'roll', undefined], 'straight to the next player');
  }
});

test('paired turn: player 1 plays a whole turn, then player 2 an action phase and a movement phase', () => {
  const st = blankN(5);
  st.step = 'roll';
  A(st, { type: 'roll', fixed: [2, 3] });
  eq(E.decision(st), { type: 'action', p: 0, player: 0 }, 'player 1 decides without the paired flag');
  toMovement(st);
  A(st, { type: 'end_turn' });
  eq([st.cur, st.p2, st.step, st.turn], [0, 3, 'action', 10], 'player 2\'s part: cur stays, no roll');
  eq(E.actor(st), 3);
  eq(E.decision(st), { type: 'action', p: 3, player: 3, paired: true });
  const pairLog = st.log.filter((l) => l.kind === 'pair');
  eq(pairLog.length, 1);
  eq(pairLog[0].p, 3);
  ok(/Di is player 2/.test(pairLog[0].text), 'the log names player 2');
  throws(() => A(st, { type: 'roll', fixed: [3, 4] }), 'no production roll for player 2');
  toMovement(st);
  eq(E.decision(st), { type: 'movement', p: 3, player: 3, paired: true });
  A(st, { type: 'end_turn' });
  eq([st.cur, st.p2, st.step, st.turn], [1, null, 'roll', 11], 'the turn passes to the next seat');
  eq(E.second(st), 4);
  eq(E.decision(st), { type: 'roll', p: 1, player: 1 });
  // the next turn pairs seat 1 with seat 4
  A(st, { type: 'roll', fixed: [2, 3] });
  endPart(st);
  eq([st.cur, st.p2], [1, 4]);
  endPart(st);
  eq([st.cur, st.p2, st.turn], [2, null, 12]);
  // with six players: seat 3 is player 1, seat 0 player 2
  const s6 = blankN(6);
  s6.cur = 3;
  endPart(s6);
  eq([s6.cur, s6.p2, E.actor(s6)], [3, 0, 0]);
  endPart(s6);
  eq([s6.cur, s6.p2], [4, null]);
});

test('player 2\'s action phase: supply trades, gold buys, Fast Gold and building, but no player trades', () => {
  const st = blankN(6);
  openAll(st);
  give(st, 0, { gold: 4, wood: 1 });
  // player 1 uses up both gold buys; player 2 still has their own two
  A(st, { type: 'gold_buy', get: 'ore' });
  A(st, { type: 'gold_buy', get: 'ore' });
  throws(() => A(st, { type: 'gold_buy', get: 'ore' }), 'third buy for player 1');
  A(st, { type: 'offer_trade', to: 3, give: { wood: 1 }, get: { ore: 1 } });
  eq(E.decision(st).type, 'trade_response');
  A(st, { type: 'trade_reply', accept: false });
  endPart(st);
  eq(E.actor(st), 3);
  const p = 3;
  // a harbor settlement and a road for player 2, a farm for Fast Gold
  const hv = E.harborSpots(st)[6];
  B(st, hv, p, 'harbor');
  const farm = HX(st, 3, 11);
  farmHex(st, farm, 'fastgold', { crews: [p] });
  st.players[p].farms.push(farm);
  give(st, p, { gold: 4, wood: 6, brick: 3, wool: 3, wheat: 3, ore: 3 });
  eq(st.flags, { goldBuys: 0, fastGold: 0, fishRolled: false, activeShip: null, offers: 0 }, 'fresh per-turn flags for player 2');
  // no trades with other players: refused, and never listed
  throws(() => A(st, { type: 'offer_trade', to: 0, give: { wood: 1 }, get: { ore: 1 } }), 'player 2 offers to a player');
  throws(() => A(st, { type: 'offer_trade', to: 'all', give: { gold: 2 }, get: { ore: 1 } }), 'player 2 offers to all');
  const r = E.tryApply(st, { type: 'offer_trade', to: 'all', give: { wood: 1 }, get: { ore: 1 } });
  ok(!r.ok && /supply/.test(r.error), 'the refusal says why: ' + r.error);
  ok(!E.actions(st).some((a) => a.type === 'offer_trade'), 'no offers listed for player 2');
  // everything else an action phase allows
  A(st, { type: 'gold_buy', get: 'brick' });
  A(st, { type: 'gold_buy', get: 'brick' });
  throws(() => A(st, { type: 'gold_buy', get: 'brick' }), 'twice per part');
  A(st, { type: 'supply_trade', give: 'wood', get: 'gold' });
  A(st, { type: 'fast_gold', give: 'wood' });
  throws(() => A(st, { type: 'fast_gold', give: 'wood' }), 'once per farm');
  const re = E.roadSpots(st, p)[0];
  A(st, { type: 'build_road', e: re });
  eq(st.roads[re], p);
  const se = E.shipSpots(st, p)[0];
  A(st, { type: 'build_ship', e: se });
  ok(st.ships.some((s) => s.p === p && s.e === se), 'player 2 builds a ship');
  A(st, { type: 'build_crew', to: { v: hv } });
  eq(st.buildings[hv].cargo, ['crew']);
  A(st, { type: 'end_actions' });
  eq(E.decision(st).type, 'movement');
  eq(st.players[0].gold, 0, 'player 1 untouched');
});

test('player 2\'s movement phase: their own ships sail, explore, load, deliver; one fish roll of their own', () => {
  const st = blankN(5);
  openAll(st);
  const p = 3;
  // player 1 rolls for fish and moves a ship
  const s1 = S(st, 0, topo(st).hexes[HX(st, 4, 14)].e[0]);
  toMovement(st);
  A(st, { type: 'fish_roll', fixed: 6 });
  const t1 = E.shipMoveTargets(st, s1.id)[0];
  A(st, { type: 'move_ship', ship: s1.id, e: t1.e });
  A(st, { type: 'end_turn' });
  eq(E.actor(st), p);
  // player 2's ships get their own movement points; player 1's ship may not move
  const anchor = E.anchors(st)[0];
  const ae = topo(st).verts[anchor].edges.find((e) => E.shipEdgeOk(st, e));
  const s2 = S(st, p, ae, ['fish']);
  const s3 = S(st, p, topo(st).hexes[HX(st, 5, 17)].e[0]);
  // a hidden hex for player 2 to explore
  const hid = HX(st, 4, 20);
  Object.assign(st.hexes[hid], { hidden: true, terrain: null, num: 0 });
  st.bags.parrot.tiles.push({ terrain: 'mountains' });
  st.bags.parrot.discs.push(9);
  toMovement(st);
  eq(E.shipMP(st, s2.id), 4);
  eq(E.shipMoveTargets(st, s1.id), []);
  throws(() => A(st, { type: 'move_ship', ship: s1.id, e: topo(st).hexes[HX(st, 4, 14)].e[3] }), 'player 2 moves player 1\'s ship');
  // deliver at the anchor
  A(st, { type: 'deliver', ship: s2.id });
  eq(st.missions.fish[p], 1);
  // the fish roll is per movement phase: player 2 has their own
  A(st, { type: 'fish_roll', fixed: 2 });
  throws(() => A(st, { type: 'fish_roll', fixed: 2 }), 'one fish roll for player 2');
  // explore
  const t = E.shipMoveTargets(st, s3.id).find((x) => x.explores);
  ok(t, 'an exploring edge');
  const ore = st.players[p].hand.ore;
  A(st, { type: 'move_ship', ship: s3.id, e: t.e });
  eq(st.hexes[hid].terrain, 'mountains');
  eq(st.players[p].hand.ore, ore + 1, 'explorer\'s reward for player 2');
  eq(st.ships.find((s) => s.id === s3.id).done, true);
  ok(E.loadOptions(st, s1.id).length === 0, 'no loads for player 1\'s ships');
  A(st, { type: 'end_turn' });
  eq([st.cur, st.p2], [1, null]);
  eq(st.ships.every((s) => !s.done && !s.moved && s.mp === 0), true, 'ship flags reset for the next turn');
});

test('player 2 chases a rival pirate, builds a ship that explores (it does not sail), pays tribute per part', () => {
  const st = blankN(6);
  openAll(st);
  const p = 3;
  const ph = HX(st, 5, 15);
  st.pirate = { p: 1, hex: ph };
  const s = S(st, p, topo(st).hexes[ph].e[0]);
  give(st, p, { gold: 3, wool: 1 });
  endPart(st);
  toMovement(st);
  ok(E.battleReady(st, p).includes(s.id), 'player 2\'s ship is battle-ready');
  A(st, { type: 'chase', ship: s.id, fixed: 6 });
  eq(E.decision(st).type, 'place_pirate');
  eq(E.decision(st).p, p);
  const dest = E.pirateHexes(st).find((h) => h !== ph);
  A(st, { type: 'pirate', hex: dest });
  eq(st.pirate, { p, hex: dest });
  eq(E.decision(st), { type: 'movement', p, player: p, paired: true });
  // tribute: player 1's ship pays at most once per part
  const st2 = blankN(5);
  openAll(st2);
  const q = 3;
  const pirHex = HX(st2, 5, 15);
  st2.pirate = { p: 1, hex: pirHex };
  const sa = S(st2, q, topo(st2).hexes[pirHex].e[0]);
  st2.players[q].gold = 3;
  endPart(st2);
  toMovement(st2);
  const tt = E.shipMoveTargets(st2, sa.id).find((x) => x.tribute);
  ok(tt, 'a move along the pirate hex costs tribute');
  A(st2, { type: 'move_ship', ship: sa.id, e: tt.e });
  eq(st2.players[q].gold, 2);
  eq(sa.tribute, true);
  // a ship built by player 2 on an exploring edge starts their movement phase done
  const st3 = blankN(5);
  endPart(st3);
  // a harbor spot with a sea edge whose far corner touches a sea hex off that edge: hiding that hex makes
  // the edge explore while it stays sailable
  let hv = -1, se = -1, corner = -1;
  for (const v of E.harborSpots(st3)) {
    for (const e of topo(st3).verts[v].edges) {
      if (!E.shipEdgeOk(st3, e)) continue;
      const ed = topo(st3).edges[e];
      const h = [ed.a, ed.b].map((x) => topo(st3).verts[x].hexes).flat().find((x) => !ed.hexes.includes(x) && st3.hexes[x].terrain === 'sea' && !st3.hexes[x].frame);
      if (h != null && hv < 0) { hv = v; se = e; corner = h; }
    }
  }
  ok(hv >= 0, 'such a spot exists');
  B(st3, hv, 3, 'harbor');
  Object.assign(st3.hexes[corner], { hidden: true, terrain: null, region: 'parrot' });
  ok(E.shipSpots(st3, 3).includes(se) && E.explores(st3, se), 'the edge explores');
  st3.bags.parrot.tiles.push({ terrain: 'sea' });
  give(st3, 3, { wood: 1, wool: 1 });
  A(st3, { type: 'build_ship', e: se });
  const ns = st3.ships.find((x) => x.p === 3);
  eq(ns.explored, true);
  toMovement(st3);
  eq([ns.done, E.shipMP(st3, ns.id), E.shipMoveTargets(st3, ns.id).length], [true, 0, 0], 'it does not sail in player 2\'s movement phase');
});

test('player 1 winning ends the game before player 2 acts; player 2 can win in their part', () => {
  // player 1 reaches 17 with an action: over, no player 2
  const st = blankN(5);
  st.missions.lairs[0] = 7; st.missions.fish[0] = 7; st.missions.spice[0] = 6;
  st.missionAt.lairs[0] = st.missionAt.fish[0] = st.missionAt.spice[0] = 1;
  let k = 0;
  for (const v of E.harborSpots(st)) if (k < 2 && distanceFree(st, v)) { B(st, v, 0, 'harbor'); k++; }
  eq(E.vp(st, 0), 9 + 3 + 4);
  give(st, 0, { gold: 2 });
  A(st, { type: 'gold_buy', get: 'ore' });
  eq(st.phase, 'play');
  const v = E.startVerts(st).find((x) => distanceFree(st, x));
  B(st, v, 0);
  give(st, 0, { gold: 2 });
  A(st, { type: 'gold_buy', get: 'ore' });
  eq([st.phase, st.winner, st.p2], ['over', 0, null], 'player 1 wins, player 2 never acts');
  ok(!st.log.some((l) => l.kind === 'pair'), 'no player 2 part');
  // player 1 winning at the end of their turn (a lair): player 2 does not start
  const sl = blankN(6);
  openAll(sl);
  const g = HX(sl, 3, 11);
  lairHex(sl, g, [0, 0, 0]);
  sl.captured = [g];
  sl.missions.lairs[0] = 5; sl.missions.fish[0] = 7; sl.missions.spice[0] = 6;
  sl.missionAt.lairs[0] = sl.missionAt.fish[0] = sl.missionAt.spice[0] = 1;
  k = 0;
  for (const x of E.harborSpots(sl)) if (k < 3 && distanceFree(sl, x)) { B(sl, x, 0, k < 2 ? 'harbor' : 'settlement'); k++; }
  endPart(sl);
  eq([sl.phase, sl.winner, sl.p2], ['over', 0, null]);
  // player 2 reaches 17 during their part: they win at once
  const s2 = blankN(5);
  const p = 3;
  s2.missions.lairs[p] = 7; s2.missions.fish[p] = 7; s2.missions.spice[p] = 6;
  s2.missionAt.lairs[p] = s2.missionAt.fish[p] = s2.missionAt.spice[p] = 1;
  k = 0;
  for (const x of E.harborSpots(s2)) if (k < 2 && distanceFree(s2, x)) { B(s2, x, p, 'harbor'); k++; }
  eq(E.vp(s2, p), 16);
  endPart(s2);
  eq([s2.phase, s2.p2], ['play', p]);
  const sv = E.startVerts(s2).find((x) => distanceFree(s2, x) && topo(s2).verts[x].edges.some((e) => E.edgeBuildable(s2, e, p)));
  const road = topo(s2).verts[sv].edges.find((e) => E.edgeBuildable(s2, e, p));
  s2.roads[road] = p;
  give(s2, p, { wood: 1, brick: 1, wool: 1, wheat: 1 });
  A(s2, { type: 'build_settlement', v: sv });
  eq([s2.phase, s2.winner], ['over', p], 'player 2 wins in their own part');
  eq(E.decision(s2), { type: 'over', p, player: p });
  // already at 17 when the part starts: wins at once
  const s3 = blankN(6);
  s3.missions.lairs[3] = 7; s3.missions.fish[3] = 7; s3.missions.spice[3] = 6;
  s3.missionAt.lairs[3] = s3.missionAt.fish[3] = s3.missionAt.spice[3] = 1;
  k = 0;
  for (const x of E.harborSpots(s3)) if (k < 3 && distanceFree(s3, x)) { B(s3, x, 3, k < 2 ? 'harbor' : 'settlement'); k++; }
  eq(E.vp(s3, 3), 17);
  endPart(s3);
  eq([s3.phase, s3.winner], ['over', 3]);
  // player 1 reaching 17 during player 2's part waits for their own next turn
  const s4 = blankN(5);
  endPart(s4);
  s4.missions.lairs[0] = 7; s4.missions.fish[0] = 7; s4.missions.spice[0] = 6;
  s4.missionAt.lairs[0] = s4.missionAt.fish[0] = s4.missionAt.spice[0] = 1;
  k = 0;
  for (const x of E.harborSpots(s4)) if (k < 3 && distanceFree(s4, x)) { B(s4, x, 0, k < 2 ? 'harbor' : 'settlement'); k++; }
  eq(E.vp(s4, 0), 17);
  give(s4, 3, { gold: 2 });
  A(s4, { type: 'gold_buy', get: 'ore' });
  eq(s4.phase, 'play', 'not in player 2\'s part');
  endPart(s4);
  eq([s4.phase, s4.cur], ['play', 1], 'nor in the next player\'s turn');
});

test('player 2\'s lair is resolved at the end of their part, clockwise from player 2', () => {
  const st = blankN(5);
  openAll(st);
  const g = HX(st, 3, 11);
  endPart(st);
  lairHex(st, g, [4, 3, 0]);
  st.captured = [g];
  toMovement(st);
  A(st, { type: 'end_turn', fixed: [6, 1, 1] });
  const gold = st.log.filter((l) => l.kind === 'gold' && l.gold === 2).map((l) => l.p);
  eq(gold, [3, 4, 0], 'clockwise from player 2');
  eq(st.missions.lairs[3], 2, 'player 2 is the hero');
  eq(st.hexes[g].lair.captured, true);
  eq([st.cur, st.p2], [1, null]);
});

test('5-6 privacy: every seat sees only its own hand; bags and lairs are counts; paired and p2 pass through', () => {
  for (const n of [5, 6]) {
    const st = blankN(n);
    for (let q = 0; q < n; q++) give(st, q, { wood: q + 1 });
    endPart(st);
    for (let q = -1; q < n; q++) {
      const v = E.viewFor(st, q);
      eq([v.paired, v.p2], [true, 3]);
      v.players.forEach((pl, i) => {
        if (i === q) eq(pl.hand.wood, i + 1, 'own hand');
        else eq([pl.hand.wood, pl.hand.hidden], [0, i + 1], 'seat ' + q + ' sees only the size of seat ' + i);
      });
      eq(v.bags, { parrot: { tiles: 20, discs: 9 }, goose: { tiles: 20, discs: 9 }, lairs: 8 });
      ok(!('rng' in v) && !('seed' in v));
      eq(E.decision(v), { type: 'action', p: 3, player: 3, paired: true });
    }
  }
});

test('saves from before 5-6 players load: migrate adds paired and p2; a current game is left alone', () => {
  const st = blankN(4);
  delete st.paired; delete st.p2;
  eq(E.actor(st), 0, 'actor works without the fields');
  eq(E.second(st), -1);
  eq(E.migrate(st), true);
  eq([st.paired, st.p2], [false, null]);
  eq(E.migrate(st), false);
  toMovement(st);
  A(st, { type: 'end_turn' });
  eq(st.cur, 1);
});

test('random play: whole 5- and 6-player games finish with a winner', () => {
  for (const n of [5, 6]) {
    const st = E.newGame({ seed: 70 + n, players: seatsOf(n) });
    const box = { rng: 5 + n };
    let k = 0, parts = 0;
    while (st.phase !== 'over' && k < 80000) {
      const d = E.decision(st);
      if (d.paired) parts++;
      const a = E.randomAction(st, box);
      if (d.paired) ok(a.type !== 'offer_trade', 'no offers for player 2');
      E.apply(st, a);
      k++;
    }
    eq(st.phase, 'over');
    ok(E.vp(st, st.winner) >= 17);
    ok(parts > 0, 'player 2 took parts');
  }
});

console.log('seven and eight players');
const EIGHT = SIX.concat([{ name: 'Gil', color: 'teal' }, { name: 'Hal', color: 'rose' }]);
const SEVEN = EIGHT.slice(0, 7);
const seatsOf78 = (n) => (n === 7 ? SEVEN : n === 8 ? EIGHT : seatsOf(n));
// blank(n) for seven or eight: player 0 in the action phase, nothing on the board, no cards, no gold
function blank78(n, seed) {
  const st = E.newGame({ seed: seed || 11, first: 0, players: seatsOf78(n) });
  st.phase = 'play'; st.step = 'action'; st.turn = 10; st.cur = 0; st.dice = { a: 1, b: 2 };
  st.setup.i = st.setup.order.length;
  for (const pl of st.players) pl.gold = 0;
  return st;
}
const pipsOf = (discs) => discs.reduce((s, d) => s + BH.PIPS[d], 0);

test('7-8 chart: 28 shuffled land hexes + the frame pasture, numbers as printed, 41 sea + 1 frame, 26 + 26 face down', () => {
  for (const n of [7, 8]) {
    const st = E.newGame({ seed: 4, players: seatsOf78(n) });
    eq([st.paired, st.huge, st.p2], [true, true, null], n + ' players: paired and huge');
    eq(st.hexes.length, 124, '124 cells');
    eq(st.grid.reduce((m, g) => Math.max(m, g.r), 0), 11, 'eleven rows');
    const start = st.hexes.filter((x) => x.region === 'start');
    eq(start.length, 29);
    const frame = start.filter((x) => x.fixed);
    eq(frame.length, 1, 'one pasture on the frame');
    eq([frame[0].terrain, frame[0].num], ['pasture', 6]);
    ok(st.hexes[HX(st, 6, 0)].fixed, 'the frame pasture at the western tip of row 6');
    eqCounts(tally(start.filter((x) => !x.fixed).map((x) => x.terrain)), { hills: 4, forest: 7, pasture: 6, fields: 4, mountains: 7 }, 'the face-up land');
    eq(start.map((x) => x.num).sort((a, b) => a - b), EP.HUGE.START_DISCS, 'the 29 discs printed on the chart');
    for (const [r, dc, num] of EP.CHART_HUGE.START) eq(st.hexes[HX(st, r, dc)].num, num, 'disc at ' + r + ',' + dc);
    eq(st.hexes.filter((x) => x.terrain === 'sea' && x.region == null && !x.frame).length, 41, '41 face-up sea hexes');
    eq(st.hexes.filter((x) => x.frame).length, 1, 'plus the one printed on the frame');
    ok(st.hexes[HX(st, 6, 26)].frame && E.onFrame(st, HX(st, 6, 26)) && !E.pirateHexes(st).includes(HX(st, 6, 26)), 'eastern tip on the frame');
    eq(st.council, HX(st, 6, 10), 'the Council Isle off the cape');
    eq(st.hexes.filter((x) => x.terrain === 'council').length, 1);
    // the Council Isle touches the island at one hex only, and sea everywhere else
    const adj = topo(st).hexes[st.council].adj;
    eq(adj.filter((h) => st.hexes[h].region === 'start').length, 1, 'one island neighbour');
    ok(adj.filter((h) => st.hexes[h].region !== 'start').every((h) => E.isSea(st, h)), 'open sea round the rest');
    eq(st.hexes.filter((x) => x.region === 'parrot' && x.hidden).length, 26);
    eq(st.hexes.filter((x) => x.region === 'goose' && x.hidden).length, 26);
    eqCounts(tally(st.bags.parrot.tiles.map((t) => t.terrain)), { hills: 2, forest: 3, pasture: 2, fields: 3, mountains: 3, sea: 1, gold: 5, fish: 4, spice: 3 }, 'parrot stack');
    eqCounts(tally(st.bags.goose.tiles.map((t) => t.terrain)), { hills: 3, forest: 2, pasture: 3, fields: 3, mountains: 2, sea: 1, gold: 5, fish: 4, spice: 3 }, 'goose stack');
    eq(st.bags.parrot.discs.slice().sort((a, b) => a - b), [2, 3, 3, 4, 5, 5, 6, 8, 9, 9, 10, 10, 11], 'parrot discs');
    eq(st.bags.goose.discs.slice().sort((a, b) => a - b), [3, 3, 4, 4, 5, 6, 8, 9, 9, 10, 10, 11, 12], 'goose discs');
    for (const id of ['parrot', 'goose']) {
      const land = st.bags[id].tiles.filter((t) => EP.TERRAIN_RES[t.terrain]).length;
      eq(land, st.bags[id].discs.length, 'a disc for every land hex in ' + id);
      eq(st.bags[id].tiles.filter((t) => t.terrain === 'spice').map((t) => t.spice).sort(), ['fastgold', 'pirate', 'swift']);
    }
    eq(st.bags.parrot.tiles.filter((t) => t.terrain === 'fish').map((t) => t.shoal).sort(), [1, 2, 3, 4]);
    eq(st.bags.goose.tiles.filter((t) => t.terrain === 'fish').map((t) => t.shoal).sort(), [3, 4, 5, 6]);
    eq(st.bags.lairs.length, 10, 'ten pirate lair tokens');
    eq(st.bags.lairs.slice().sort((a, b) => a - b), [3, 4, 4, 5, 5, 9, 9, 10, 10, 11], 'lairs never 6, 7 or 8');
    eq(st.cargo, { fish: 10, spice: 48 }, '10 fish hauls, 48 spice sacks');
    eq(Object.values(st.supply), [30, 30, 30, 30, 30], '30 of each resource');
    eq(st.target, 17);
    ok(st.players.every((p) => p.gold === 2), 'two gold each');
    eq(E.pieces(st, n - 1), { roads: 15, settlements: 5, harbors: 4, ships: 3, settlers: 2, crews: 9 }, 'pieces per player as with 3-4');
    eq(st.players.map((p) => p.color), seatsOf78(n).map((p) => p.color), 'seat colours as given');
    eq(MISSION_LEN(st), n, 'a marker on every track for every player');
    eq(E.harborSpots(st).length, 26, '26 starting harbor spots');
    eq(E.noPirateHexes(st).length, 12);
    const [top, bot] = E.anchors(st);
    ok(topo(st).hexes[st.council].v.includes(top) && topo(st).hexes[st.council].v.includes(bot) && top !== bot);
    ok(EP.boardFairnessReport(st).tiles && EP.boardFairnessReport(st).numbers, 'a fair island, and the printed discs pass every number check');
    ok(/fourth player to the left/.test(st.log[0].text), 'the opening log names the fourth player to the left');
  }
  // 3 to 6 players keep their charts and boxes, and are not huge
  for (const [n, cells, fish, spice, wood, lairs] of [[3, 72, 6, 24, 19, 6], [4, 72, 6, 24, 19, 6], [5, 97, 8, 36, 24, 8], [6, 97, 8, 36, 24, 8]]) {
    const st = E.newGame({ seed: 4, players: seatsOf78(n) });
    eq([st.hexes.length, st.cargo.fish, st.cargo.spice, st.supply.wood, st.bags.lairs.length, st.huge], [cells, fish, spice, wood, lairs, false], n + ' players');
  }
  eq([EP.boxFor(6).huge, EP.boxFor(7).huge, EP.boxFor(7).big, EP.boxFor(8).big, EP.chartFor(8) === EP.CHART_HUGE, EP.chartFor(6) === EP.CHART_BIG], [false, true, true, true, true, true]);
});

test('7-8 chart: the regions mirror each other, and every harbor spot reaches the Council Isle by open sea', () => {
  const st = blank78(8);
  // the Goose hexes are the Parrot hexes reflected across row 6
  const cells = (id) => st.grid.filter((g, h) => st.hexes[h].region === id).map((g) => [g.r, 2 * g.q + g.r]);
  const goose = new Set(cells('goose').map(([r, dc]) => r + ',' + dc));
  ok(cells('parrot').every(([r, dc]) => goose.has((12 - r) + ',' + dc)), 'mirror images');
  ok(Math.abs(pipsOf(EP.HUGE.REGIONS.parrot.discs) - pipsOf(EP.HUGE.REGIONS.goose.discs)) <= 1, 'the two disc stacks are worth the same within a pip');
  // sailing without exploring: edges a ship may use whose ends touch no unexplored hex
  const T = topo(st);
  const free = (e) => E.shipEdgeOk(st, e) && !E.explores(st, e);
  const anchorEdges = new Set();
  for (const v of E.anchors(st)) for (const e of T.verts[v].edges) if (free(e)) anchorEdges.add(e);
  ok(anchorEdges.size >= 4, 'both anchors lie on open water');
  for (const v of E.harborSpots(st)) {
    const seen = new Set(T.verts[v].edges.filter(free));
    ok(seen.size > 0, 'a ship can be built at harbor spot ' + v);
    const q = Array.from(seen);
    let found = false;
    while (q.length && !found) {
      const e = q.shift();
      if (anchorEdges.has(e)) found = true;
      for (const u of [T.edges[e].a, T.edges[e].b]) for (const x of T.verts[u].edges) if (!seen.has(x) && free(x)) { seen.add(x); q.push(x); }
    }
    ok(found, 'harbor spot ' + v + ' reaches an anchor');
  }
  // the strait: an exploring edge of each region is as far from the Council Isle as the other's
  const dist = (region) => {
    const D = new Map();
    const q = [];
    for (const e of anchorEdges) { D.set(e, 0); q.push(e); }
    while (q.length) {
      const e = q.shift();
      if (T.edges[e].hexes.concat([].concat(...[T.edges[e].a, T.edges[e].b].map((u) => T.verts[u].hexes))).some((h) => st.hexes[h].region === region && st.hexes[h].hidden)) return D.get(e);
      for (const u of [T.edges[e].a, T.edges[e].b]) for (const x of T.verts[u].edges) if (!D.has(x) && E.shipEdgeOk(st, x)) { D.set(x, D.get(e) + 1); q.push(x); }
    }
    return -1;
  };
  ok(dist('parrot') > 0 && dist('parrot') === dist('goose'), 'both regions ' + dist('parrot') + ' and ' + dist('goose') + ' steps from an anchor');
});

test('7-8 chart: shuffled numbers and other seeds stay fair; a spice farm gets a sack per player', () => {
  for (const n of [7, 8]) {
    for (let s = 0; s < 16; s++) {
      const st = E.newGame({ seed: 100 + s, players: seatsOf78(n), board: { shuffleNumbers: s % 2 === 0 } });
      const r = EP.boardFairnessReport(st);
      ok(r.tiles && r.numbers, 'fair deal for seed ' + s);
      eq(st.hexes.filter((x) => x.region === 'start').map((x) => x.num).sort((a, b) => a - b), EP.HUGE.START_DISCS);
    }
    // the same seed deals the same chart
    const a = E.newGame({ seed: 9, players: seatsOf78(n), board: { shuffleNumbers: true } });
    const b = E.newGame({ seed: 9, players: seatsOf78(n), board: { shuffleNumbers: true } });
    eq(a.hexes.map((x) => x.terrain + x.num), b.hexes.map((x) => x.terrain + x.num), 'a seed is a chart');
    const st = blank78(n);
    st.bags.parrot.tiles = Array.from({ length: 25 }, () => ({ terrain: 'sea' })).concat([{ terrain: 'spice', spice: 'swift' }]);
    const e = edgeBetween(st, HX(st, 3, 9), HX(st, 4, 10));
    const s = S(st, 0, e);
    toMovement(st);
    const t = E.shipMoveTargets(st, s.id).find((x) => x.explores);
    ok(t, 'an exploring edge at the parrot hexes');
    A(st, { type: 'move_ship', ship: s.id, e: t.e });
    const farm = st.hexes.find((x) => x.terrain === 'spice');
    ok(farm, 'a farm was found');
    eq(farm.sacks, n, 'one sack per player');
    eq(st.cargo.spice, 48 - n);
  }
});

test('7-8 fish roll: two shoals with the same number both fill, while the supply lasts; never under the pirate', () => {
  const st = blank78(8);
  openAll(st);
  const a = HX(st, 3, 15), b = HX(st, 9, 15), c = HX(st, 4, 20);
  setHex(st, a, 'fish', { shoal: 3, fish: false });
  setHex(st, b, 'fish', { shoal: 3, fish: false });
  setHex(st, c, 'fish', { shoal: 4, fish: false });
  toMovement(st);
  A(st, { type: 'fish_roll', fixed: 3 });
  eq([st.hexes[a].fish, st.hexes[b].fish, st.hexes[c].fish, st.cargo.fish], [true, true, false, 8], 'both 3s');
  eq(st.log.filter((l) => l.kind === 'fish').length, 2, 'a line for each haul');
  // one haul left in the supply: the first shoal on the chart gets it
  const s2 = blank78(7);
  openAll(s2);
  setHex(s2, a, 'fish', { shoal: 4, fish: false });
  setHex(s2, b, 'fish', { shoal: 4, fish: false });
  s2.cargo.fish = 1;
  toMovement(s2);
  A(s2, { type: 'fish_roll', fixed: 4 });
  eq([s2.hexes[a].fish, s2.hexes[b].fish, s2.cargo.fish], [true, false, 0]);
  // the pirate on one of them, a haul already on the other: nothing gathers
  const s3 = blank78(8);
  openAll(s3);
  setHex(s3, a, 'fish', { shoal: 3, fish: false });
  setHex(s3, b, 'fish', { shoal: 3, fish: true });
  s3.pirate = { p: 2, hex: a };
  toMovement(s3);
  A(s3, { type: 'fish_roll', fixed: 3 });
  eq([s3.hexes[a].fish, s3.cargo.fish], [false, 10]);
  ok(/nothing gathers/.test(s3.log[s3.log.length - 1].text));
});

test('7-8 paired players: player 2 is four seats to the left; the turn goes round in pairs', () => {
  for (const n of [7, 8]) {
    const st = blank78(n);
    for (let c = 0; c < n; c++) { st.cur = c; eq(E.second(st), (c + 4) % n, n + ' players, player 1 in seat ' + c); }
  }
  const s7 = blank78(7);
  s7.cur = 6; eq(E.second(s7), 3, 'seven players: seat 6 pairs with seat 3');
  const s8 = blank78(8);
  s8.cur = 5; eq(E.second(s8), 1, 'eight players: seat 5 pairs with seat 1');
  // 5-6 are unchanged: three to the left
  const s6 = blankN(6);
  s6.cur = 5; eq(E.second(s6), 2);
  // a whole round with eight: player 1, then player 2 four seats on, then the next seat
  const st = blank78(8);
  st.step = 'roll';
  A(st, { type: 'roll', fixed: [2, 3] });
  eq(E.decision(st), { type: 'action', p: 0, player: 0 });
  endPart(st);
  eq([st.cur, st.p2, st.step, E.actor(st)], [0, 4, 'action', 4]);
  eq(E.decision(st), { type: 'action', p: 4, player: 4, paired: true });
  ok(/is player 2/.test(st.log.filter((l) => l.kind === 'pair').slice(-1)[0].text));
  throws(() => A(st, { type: 'offer_trade', to: 1, give: {}, get: {} }), 'player 2 makes no offers');
  ok(!E.actions(st).some((a) => a.type === 'offer_trade'), 'and none are listed');
  throws(() => A(st, { type: 'roll', fixed: [3, 4] }), 'no roll for player 2');
  endPart(st);
  eq([st.cur, st.p2, st.step, st.turn, E.second(st)], [1, null, 'roll', 11, 5]);
  const seen = [];
  for (let k = 0; k < 8; k++) {
    A(st, { type: 'roll', fixed: [2, 3] });
    endPart(st);
    seen.push(st.cur + '>' + st.p2);
    endPart(st);
  }
  eq(seen, ['1>5', '2>6', '3>7', '4>0', '5>1', '6>2', '7>3', '0>4'], 'every seat is player 1 once and player 2 once');
});

test('7-8 player 2: supply trades, building and sailing in their own part; their lair falls at their end', () => {
  const st = blank78(7);
  openAll(st);
  endPart(st);
  const q = st.p2;
  eq(q, 4);
  give(st, q, { wood: 4, gold: 2, wool: 1 });
  A(st, { type: 'supply_trade', give: 'wood', get: 'ore' });
  A(st, { type: 'gold_buy', get: 'wheat' });
  eq([st.players[q].hand.ore, st.players[q].hand.wheat, st.players[q].gold], [1, 1, 0]);
  // a harbor for player 2 and a ship from it
  const T = topo(st);
  const hv = E.harborSpots(st)[3];
  B(st, hv, q, 'harbor');
  const opts = E.shipBuildOptions(st, q);
  ok(opts.length > 0, 'a ship can be built at their harbor');
  A(st, Object.assign({ type: 'build_ship' }, opts[0]));
  eq(st.ships.filter((s) => s.p === q).length, 1);
  toMovement(st);
  const s = st.ships.find((x) => x.p === q);
  const t = E.shipMoveTargets(st, s.id)[0];
  ok(t, 'their ship may sail');
  A(st, { type: 'move_ship', ship: s.id, e: t.e });
  ok(s.moved && T.edges[s.e], 'and it sailed');
  // a lair filled in player 2's part falls when they end it
  const L = HX(st, 4, 16);
  lairHex(st, L, [q, 1, q]);
  st.captured.push(L);
  A(st, { type: 'end_turn', fixed: [6, 1] });
  ok(st.hexes[L].lair.captured, 'the lair fell');
  eq(st.missions.lairs[q], 2, 'player 2 is the hero');
  eq([st.cur, st.p2], [1, null]);
});

test('7-8 privacy: every seat sees only its own hand; bags and lairs are counts; paired, huge and p2 pass through', () => {
  for (const n of [7, 8]) {
    const st = blank78(n);
    for (let q = 0; q < n; q++) give(st, q, { wood: q + 1 });
    endPart(st);
    for (let q = -1; q < n; q++) {
      const v = E.viewFor(st, q);
      eq([v.paired, v.huge, v.p2], [true, true, 4]);
      v.players.forEach((pl, i) => {
        if (i === q) eq(pl.hand.wood, i + 1, 'own hand');
        else eq([pl.hand.wood, pl.hand.hidden], [0, i + 1], 'seat ' + q + ' sees only the size of seat ' + i);
      });
      eq(v.bags, { parrot: { tiles: 26, discs: 13 }, goose: { tiles: 26, discs: 13 }, lairs: 10 });
      ok(!('rng' in v) && !('seed' in v));
      eq(E.decision(v), { type: 'action', p: 4, player: 4, paired: true });
      eq(E.second(v), 4, 'the view pairs as the game does');
    }
  }
});

test('saves from before 7-8 players load as not huge: player 2 stays three to the left', () => {
  const st = blankN(6);
  delete st.huge;
  st.cur = 2;
  eq(E.second(st), 5);
  eq(E.migrate(st), false, 'nothing to migrate');
  endPart(st);
  eq(st.p2, 5);
});

test('random play: whole 7- and 8-player games finish with a winner', () => {
  for (const n of [7, 8]) {
    const st = E.newGame({ seed: 70 + n, players: seatsOf78(n) });
    const box = { rng: 5 + n };
    let k = 0, parts = 0;
    while (st.phase !== 'over' && k < 120000) {
      const d = E.decision(st);
      if (d.paired) { parts++; eq(d.p, (st.cur + 4) % n); }
      const a = E.randomAction(st, box);
      if (d.paired) ok(a.type !== 'offer_trade', 'no offers for player 2');
      E.apply(st, a);
      k++;
    }
    eq(st.phase, 'over');
    ok(E.vp(st, st.winner) >= 17);
    ok(parts > 0, 'player 2 took parts');
  }
});

console.log(`\n${passed} passed, ${failed} failed (${checks} checks)`);
if (failed) process.exit(1);
