// Traders & Barbarians: rules tests for the "Barbarian Attack" scenario module (src/tb/core/sc_barbarians.js),
// alone and combined with the variants (event cards, Catan for Two, friendly robber, ports).
// Usage: node test/tb/sc_barbarians.js
const TB = require('./load.js');
const E = TB.E;
const { RES } = TB;
const M = TB.SC.barbarians;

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
const game = (o) => E.newGame(Object.assign({ seed: 7, first: 0, scenario: 'barbarians' }, o || {}));
function blank(o) {
  const st = game(o);
  st.phase = 'main'; st.turn = 10; st.cur = 0; st.dice = { a: 1, b: 2 };
  st.setup.i = st.setup.order.length; st.setup.stage = 'building';
  return st;
}
const preroll = (st) => { st.phase = 'preroll'; st.dice = null; return st; };
const T = (st) => E.topo(st);
const H = (st, q, r) => T(st).hexAt(q, r);
const B = (st, v, p, type) => { st.buildings[v] = { p, type: type || 'settlement' }; };
function setHand(st, p, cards) {
  for (const r of RES) { const n = cards[r] || 0; st.supply[r] += st.players[p].hand[r] - n; st.players[p].hand[r] = n; }
}
const hand = (st, p) => { const o = {}; for (const r of RES) if (st.players[p].hand[r]) o[r] = st.players[p].hand[r]; return o; };
const coastalNum = (st, n) => st.layout.coastal.find((h) => st.hexes[h].num === n);
const barbs = (st) => st.layout.coastal.map((h) => st.hexes[h].barbarians);
const castle = (st) => M.castleEdges(st);
const types = (st) => Array.from(new Set(E.actions(st).map((a) => a.t)));
/* a settlement on corner 0 of hex h with roads along sides 0 and 1, ready to build on corner 2 */
function readyToSettle(st, h, p) {
  const hx = T(st).hexes[h];
  B(st, hx.v[0], p);
  st.roads[hx.e[0]] = p; st.roads[hx.e[1]] = p;
  setHand(st, p, { wood: 1, brick: 1, wool: 1, wheat: 1 });
  return hx.v[2];
}
/* end the turn with the knights left where they are: answer knight decisions with knights_done */
function endTurn(st) {
  E.apply(st, { t: 'end_turn' });
  for (let i = 0; i < 5 && E.decision(st).type === 'knights'; i++) E.apply(st, { t: 'knights_done' });
}

console.log('Barbarian Attack');
test('config: target 12, coins, no robber, no Largest Army, the 26-card deck; barbarians on the 12 and 2 hexes', () => {
  const st = game();
  eq([st.target, st.coins, st.robber, st.devDeck.length], [12, true, -1, 26]);
  eq([M.largestArmy, M.robber, M.devImmediate, M.devReshuffle], [false, false, true, true]);
  eq(st.hexes[coastalNum(st, 12)].barbarians, 1);
  eq(st.hexes[coastalNum(st, 2)].barbarians, 1);
  eq(barbs(st).reduce((a, b) => a + b, 0), 2);
  eq(st.barbSupply, 34);
  eq(st.players.map((p) => p.prisoners), [0, 0, 0, 0]);
  eq(E.pieces(st, 0).knights, 6);
  eq(game({ variants: { ports: true } }).target, 13);
});
test('setup: the second placement is a city with 1 card per hex', () => {
  const st = game();
  let guard = 0;
  while (st.phase === 'setup' && guard++ < 40) {
    const d = E.decision(st);
    if (d.type === 'setup_building') {
      eq(d.kind, d.round === 2 ? 'city' : 'settlement');
      E.apply(st, { t: 'place_building', v: E.setupSpots(st)[0] });
    } else E.apply(st, { t: 'place_road', e: E.setupRoadSpots(st)[0] });
  }
  eq(st.buildings.filter((b) => b && b.type === 'city').length, 4);
  for (const pl of st.players) ok(E.handSize(st, pl.id) <= 3, 'one card per hex');
});
test('building a settlement starts an attack: 3 distinct non-7 rolls, one barbarian each on that coastal hex', () => {
  const st = blank();
  const v = readyToSettle(st, H(st, 0, 0), 0);
  st.diceQueue = [[3, 4], [1, 2], [2, 1], [4, 5], [6, 6], [2, 2]];
  E.apply(st, { t: 'build_settlement', v });
  eq(st.hexes[coastalNum(st, 3)].barbarians, 1);
  eq(st.hexes[coastalNum(st, 9)].barbarians, 1);
  eq(st.hexes[coastalNum(st, 12)].barbarians, 2);
  eq(st.barbSupply, 31);
  eq(st.diceQueue, [[2, 2]], 'the 7 and the repeated 3 were rolled again');
  ok(st.log.filter((l) => l.kind === 'attack').length === 3);
});
test('a city also starts an attack; a third barbarian conquers the hex, a conquered hex takes no more', () => {
  const st = blank();
  const h = coastalNum(st, 12);
  st.hexes[h].barbarians = 2;
  const v = T(st).hexes[H(st, 0, 0)].v[0];
  B(st, v, 0);
  st.roads[T(st).hexes[H(st, 0, 0)].e[0]] = 0;
  setHand(st, 0, { wheat: 2, ore: 3 });
  st.diceQueue = [[6, 6], [1, 1], [1, 2]];
  E.apply(st, { t: 'build_city', v });
  eq([st.hexes[h].barbarians, st.hexes[h].conquered], [3, true]);
  eq(st.barbSupply, 31);
  const v2 = readyToSettle(st, H(st, 1, 0), 0);
  st.diceQueue = [[6, 6], [1, 1], [1, 2]];
  E.apply(st, { t: 'build_settlement', v: v2 });
  eq(st.hexes[h].barbarians, 3, 'no fourth barbarian');
  eq(st.barbSupply, 29);
});
test('an empty supply ends the attack', () => {
  const st = blank();
  st.barbSupply = 1;
  const v = readyToSettle(st, H(st, 0, 0), 0);
  st.diceQueue = [[1, 2], [4, 5]];
  E.apply(st, { t: 'build_settlement', v });
  eq([st.barbSupply, st.diceQueue], [0, [[4, 5]]]);
});
test('a conquered hex produces nothing and nothing is built on its corners or sides (cities included)', () => {
  const st = preroll(blank());
  const h = coastalNum(st, 8);
  st.hexes[h].barbarians = 3; st.hexes[h].conquered = true;
  const hx = T(st).hexes[h];
  B(st, hx.v[0], 1);
  E.apply(st, { t: 'roll', fixed: [4, 4] });
  eq(hand(st, 1), {}, 'no production');
  st.roads[hx.e[0]] = 1;
  st.cur = 1;
  setHand(st, 1, { wood: 5, brick: 5, wool: 5, wheat: 5, ore: 5 });
  ok(!E.citySpots(st, 1).includes(hx.v[0]), 'no city on a conquered corner');
  for (const e of E.roadSpots(st, 1)) ok(!T(st).edges[e].hexes.includes(h), 'no road on a conquered side');
  for (const v of E.settlementSpots(st, 1)) ok(!T(st).verts[v].hexes.includes(h), 'no settlement on a conquered corner');
  ok(E.roadSpots(st, 1).length > 0);
});
test('a building touching only conquered hexes and the sea gives no points and no port; liberation restores it', () => {
  const st = blank();
  // a port corner whose land hexes are all coastal
  let port = null, v = -1;
  for (const p of st.ports) {
    const ed = T(st).edges[p.edge];
    for (const x of [ed.a, ed.b]) {
      const land = T(st).verts[x].hexes.filter((h) => E.isLand(st, h));
      if (land.every((h) => st.layout.coastal.includes(h))) { port = p; v = x; break; }
    }
    if (port) break;
  }
  ok(port, 'a port on coastal hexes');
  B(st, v, 0);
  eq(E.vp(st, 0), 1);
  ok(E.ports(st, 0)[port.type]);
  const land = T(st).verts[v].hexes.filter((h) => E.isLand(st, h));
  for (const h of land) { st.hexes[h].barbarians = 3; st.hexes[h].conquered = true; }
  eq(E.vp(st, 0), 0);
  eq(E.ports(st, 0), {});
  if (land.length > 1) {
    st.hexes[land[0]].barbarians = 0; st.hexes[land[0]].conquered = false;
    eq(E.vp(st, 0), 1, 'one free hex is enough');
  }
});
test('a 7: big hands discard, no robber, then steal from a player of your choice', () => {
  const st = preroll(blank());
  setHand(st, 1, { ore: 9 }); setHand(st, 2, { wood: 1 });
  E.apply(st, { t: 'roll', fixed: [3, 4] });
  eq(E.decision(st).type, 'discard');
  E.apply(st, { t: 'discard', cards: { ore: 4 } });
  eq(E.decision(st), { type: 'steal', player: 0, options: [1, 2], reason: 'seven' });
  E.apply(st, { t: 'steal', target: 2 });
  eq([hand(st, 0), hand(st, 2), st.robber], [{ wood: 1 }, {}, -1]);
});
test('friendly robber: the 7 does not steal from players with 2 points or fewer', () => {
  const st = preroll(blank({ variants: { friendlyRobber: true } }));
  setHand(st, 1, { ore: 2 }); setHand(st, 2, { wood: 1 });
  const vs = [T(st).hexes[H(st, 0, 0)].v[0], T(st).hexes[H(st, 0, -1)].v[5]];
  B(st, vs[0], 2, 'city'); B(st, vs[1], 2, 'settlement');
  E.apply(st, { t: 'roll', fixed: [3, 4] });
  eq(E.decision(st), { type: 'steal', player: 0, options: [2], reason: 'seven' });
});
test('development cards are played on purchase: Knighthood puts a knight on an empty castle side', () => {
  const st = blank();
  st.devDeck = ['knighthood', 'knighthood'];
  setHand(st, 0, { wool: 2, wheat: 2, ore: 2 });
  st.knights[castle(st)[0]] = 1;
  E.apply(st, { t: 'buy_dev' });
  const d = E.decision(st);
  eq([d.type, d.kind], ['place_knight', 'castle']);
  eq(E.actions(st).map((a) => a.e).sort((a, b) => a - b), castle(st).slice(1).sort((a, b) => a - b));
  refuses(st, { t: 'place_knight', e: castle(st)[0] });
  refuses(st, { t: 'place_knight', e: T(st).hexes[H(st, 0, 0)].e[0] });
  E.apply(st, { t: 'place_knight', e: castle(st)[1] });
  eq(st.knights[castle(st)[1]], 0);
  eq(st.devDiscard, ['knighthood']);
  eq(E.pieces(st, 0).knights, 5);
  E.apply(st, { t: 'buy_dev' });
  eq(E.decision(st).type, 'place_knight', 'any number of cards per turn');
});
test('Swift Knight: any side without a knight; with no knight left the card has no effect', () => {
  const st = blank();
  st.devDeck = ['swift_knight', 'swift_knight'];
  setHand(st, 0, { wool: 2, wheat: 2, ore: 2 });
  const e = T(st).hexes[H(st, 0, 0)].e[0];
  st.knights[e] = 1;
  E.apply(st, { t: 'buy_dev' });
  ok(!E.actions(st).some((a) => a.e === e));
  ok(E.actions(st).some((a) => a.e === castle(st)[0]), 'castle sides are fine too');
  E.apply(st, { t: 'place_knight', e: T(st).hexes[H(st, 0, 0)].e[1] });
  for (let i = 0; i < 5; i++) st.knights[T(st).hexes[H(st, 1, 0)].e[i]] = 0;
  eq(E.pieces(st, 0).knights, 0);
  E.apply(st, { t: 'buy_dev' });
  eq(E.decision(st).type, 'main');
});
test('Capture: a barbarian from a coastal hex becomes your prisoner (liberating a conquered hex); 2 prisoners = 1 point', () => {
  const st = blank();
  st.devDeck = ['capture', 'capture'];
  setHand(st, 0, { wool: 2, wheat: 2, ore: 2 });
  const h12 = coastalNum(st, 12), h2 = coastalNum(st, 2);
  st.hexes[h12].barbarians = 3; st.hexes[h12].conquered = true;
  E.apply(st, { t: 'buy_dev' });
  eq(E.actions(st).map((a) => a.hex).sort((a, b) => a - b), [h12, h2].sort((a, b) => a - b));
  refuses(st, { t: 'capture', hex: coastalNum(st, 3) });
  E.apply(st, { t: 'capture', hex: h12 });
  eq([st.hexes[h12].barbarians, st.hexes[h12].conquered, st.players[0].prisoners], [2, false, 1]);
  eq(E.vp(st, 0), 0);
  E.apply(st, { t: 'buy_dev' });
  E.apply(st, { t: 'capture', hex: h2 });
  eq(st.players[0].prisoners, 2);
  eq(E.vpBreakdown(st, 0).items, [{ id: 'prisoners', label: 'Prisoners', vp: 1 }]);
});
test('Capture with no barbarian on the coast: discarded, and the next card is drawn and played', () => {
  const st = blank();
  for (const h of st.layout.coastal) st.hexes[h].barbarians = 0;
  st.devDeck = ['capture', 'swift_knight', 'treason'];
  setHand(st, 0, { wool: 1, wheat: 1, ore: 1 });
  E.apply(st, { t: 'buy_dev' });
  eq([E.decision(st).type, E.decision(st).kind], ['place_knight', 'any']);
  eq(st.devDiscard, ['capture', 'swift_knight']);
  eq(st.devDeck, ['treason']);
  eq(hand(st, 0), {}, 'only one card was paid for');
});
test('Treason: 2 gold, then 2 barbarians from 2 different coastal hexes to 2 other unconquered ones', () => {
  const st = blank();
  st.devDeck = ['treason'];
  setHand(st, 0, { wool: 1, wheat: 1, ore: 1 });
  const h12 = coastalNum(st, 12), h2 = coastalNum(st, 2), h3 = coastalNum(st, 3), h9 = coastalNum(st, 9), h5 = coastalNum(st, 5);
  st.hexes[h5].barbarians = 3; st.hexes[h5].conquered = true;
  E.apply(st, { t: 'buy_dev' });
  eq(st.players[0].gold, 2);
  eq(E.decision(st).type, 'treason');
  refuses(st, { t: 'treason_move', from: h12, to: h5 }, 'conquered destination');
  refuses(st, { t: 'treason_move', from: h3, to: h9 }, 'no barbarian there');
  refuses(st, { t: 'treason_move', from: -1, to: h9 }, 'barbarians are on the board');
  E.apply(st, { t: 'treason_move', from: h12, to: h3 });
  refuses(st, { t: 'treason_move', from: h3, to: h9 }, 'a hex already used');
  refuses(st, { t: 'treason_move', from: h2, to: h12 }, 'back to a used hex');
  E.apply(st, { t: 'treason_move', from: h5, to: h9 });
  eq([st.hexes[h12].barbarians, st.hexes[h3].barbarians, st.hexes[h5].barbarians, st.hexes[h5].conquered, st.hexes[h9].barbarians, st.hexes[h2].barbarians], [0, 1, 2, false, 1, 1]);
  eq(E.decision(st).type, 'main');
});
test('Treason takes barbarians from the supply when too few are on the board', () => {
  const st = blank();
  st.devDeck = ['treason'];
  setHand(st, 0, { wool: 1, wheat: 1, ore: 1 });
  for (const h of st.layout.coastal) st.hexes[h].barbarians = 0;
  st.hexes[coastalNum(st, 6)].barbarians = 1;
  st.barbSupply = 35;
  E.apply(st, { t: 'buy_dev' });
  ok(E.actions(st).every((a) => a.from === coastalNum(st, 6)));
  E.apply(st, { t: 'treason_move', from: coastalNum(st, 6), to: coastalNum(st, 4) });
  ok(E.actions(st).every((a) => a.from === -1));
  E.apply(st, { t: 'treason_move', from: -1, to: coastalNum(st, 10) });
  eq([st.barbSupply, st.hexes[coastalNum(st, 4)].barbarians, st.hexes[coastalNum(st, 10)].barbarians], [34, 1, 1]);
});
test('end of turn: knights move up to 3 sides (5 for 1 wheat), never onto another knight or the castle, once each', () => {
  const st = blank();
  const h = H(st, 0, 0);
  const e0 = T(st).hexes[h].e[0];
  st.knights[e0] = 0;
  const other = T(st).hexes[h].e[2];
  st.knights[other] = 1;
  E.apply(st, { t: 'end_turn' });
  eq(E.decision(st), { type: 'knights', player: 0, neutral: false });
  const dist = M.edgeDist(st, e0, 5);
  const at = (d) => Array.from(dist.keys()).find((e) => dist.get(e) === d && st.knights[e] == null && !castle(st).includes(e));
  const far = at(5);
  refuses(st, { t: 'knight_move', from: e0, to: other }, 'occupied');
  refuses(st, { t: 'knight_move', from: e0, to: at(4) }, 'too far without wheat');
  refuses(st, { t: 'knight_move', from: e0, to: at(4), wheat: true }, 'no wheat in hand');
  refuses(st, { t: 'knight_move', from: other, to: at(1) }, 'not your knight');
  ok(!E.actions(st).some((a) => a.wheat), 'no wheat moves listed without wheat');
  setHand(st, 0, { wheat: 1 });
  ok(E.actions(st).some((a) => a.wheat && dist.get(a.to) === 5));
  refuses(st, { t: 'knight_move', from: e0, to: at(2), wheat: true }, 'wheat only for long moves');
  E.apply(st, { t: 'knight_move', from: e0, to: far, wheat: true });
  eq(hand(st, 0), {});
  eq([st.knights[e0], st.knights[far]], [undefined, 0]);
  // the moved knight may not move again, so the decision ends by itself
  eq(st.cur, 1, 'nothing left to move: the turn passes');
});
test('a knight on a castle side must move before you finish', () => {
  const st = blank();
  const c = castle(st)[0];
  st.knights[c] = 0;
  const e = T(st).hexes[H(st, 0, 0)].e[0];
  st.knights[e] = 0;
  E.apply(st, { t: 'end_turn' });
  ok(!E.actions(st).some((a) => a.t === 'knights_done'));
  refuses(st, { t: 'knights_done' });
  refuses(st, { t: 'knight_move', from: c, to: castle(st)[1] }, 'not onto the castle');
  const to = E.actions(st).find((a) => a.from === c).to;
  E.apply(st, { t: 'knight_move', from: c, to });
  ok(E.actions(st).some((a) => a.t === 'knights_done'));
  refuses(st, { t: 'knight_move', from: to, to: c }, 'moved already');
  E.apply(st, { t: 'knights_done' });
  eq(st.cur, 1);
});

// expelling: the hex beside the castle, (-2,1); its side toward the castle is a castle side
function expelSetup(o) {
  const st = blank(o);
  for (const h of st.layout.coastal) st.hexes[h].barbarians = 0;
  const h = H(st, -2, 1);
  const es = T(st).hexes[h].e;
  ok(castle(st).includes(es[1]) && st.layout.coastOrder[0] === h);
  return { st, h, es };
}
test('expel: more knights than barbarians wins; prisoners 1 each; the loss die removes knights on that orientation (+3 gold)', () => {
  const { st, h, es } = expelSetup();
  st.hexes[h].barbarians = 2;
  st.knights[es[0]] = 0; st.knights[es[4]] = 0; st.knights[es[3]] = 1;
  st.dieQueue = [3];
  endTurn(st);
  eq([st.players[0].prisoners, st.players[1].prisoners, st.hexes[h].barbarians], [1, 1, 0]);
  eq([st.knights[es[0]], st.knights[es[4]], st.knights[es[3]]], [undefined, 0, undefined], 'die 3: the vertical sides lose their knights');
  eq([st.players[0].gold, st.players[1].gold], [3, 3]);
  eq(E.pieces(st, 0).knights, 5);
});
test('expel: equal knights and barbarians is no victory', () => {
  const { st, h, es } = expelSetup();
  st.hexes[h].barbarians = 2;
  st.knights[es[0]] = 0; st.knights[es[4]] = 1;
  endTurn(st);
  eq([st.hexes[h].barbarians, st.players[0].prisoners], [2, 0]);
});
test('expel: a leftover prisoner goes to the most knights; a tie is rolled for and the loser gets 3 gold', () => {
  const { st, h, es } = expelSetup();
  st.hexes[h].barbarians = 3; st.hexes[h].conquered = true;
  st.knights[es[0]] = 0; st.knights[es[4]] = 0; st.knights[es[3]] = 1; st.knights[es[5]] = 1;
  st.dieQueue = [2, 5, 1];
  endTurn(st);
  eq([st.players[0].prisoners, st.players[1].prisoners], [1, 2]);
  eq([st.players[0].gold, st.players[1].gold], [6, 0], 'p0 lost the roll (3) and a knight on a purple side (3)');
  eq(st.hexes[h].conquered, false, 'liberated');
  eq(Object.keys(st.knights).length, 3);
  const s2 = expelSetup().st;
  s2.hexes[h].barbarians = 3;
  s2.knights[es[0]] = 0; s2.knights[es[4]] = 0; s2.knights[es[3]] = 0; s2.knights[es[5]] = 1;
  s2.dieQueue = [2];
  endTurn(s2);
  eq([s2.players[0].prisoners, s2.players[1].prisoners, s2.players[0].gold, s2.players[1].gold], [2, 1, 0, 3], 'most knights take it, no roll; p1 loses a green-side knight');
});
test('expel: too few prisoners are handed out in dice order, the rest get 3 gold; a sole player takes all', () => {
  const { st, h, es } = expelSetup();
  st.hexes[h].barbarians = 1;
  st.knights[es[0]] = 0; st.knights[es[4]] = 1;
  st.dieQueue = [1, 4, 1];
  endTurn(st);
  eq([st.players[0].prisoners, st.players[1].prisoners, st.players[0].gold, st.players[1].gold], [0, 1, 3, 3]);
  eq(st.knights[es[0]], 0);
  eq(st.knights[es[4]], undefined, 'die 1: purple (orientation 1) sides');
  const s2 = expelSetup().st;
  s2.hexes[h].barbarians = 3;
  for (const k of [0, 3, 4, 5]) s2.knights[es[k]] = 2;
  s2.dieQueue = [2];
  endTurn(s2);
  eq([s2.players[2].prisoners, E.vpBreakdown(s2, 2).items], [3, [{ id: 'prisoners', label: 'Prisoners', vp: 1 }]]);
});
test('expel runs clockwise from the hex beside the castle; a knight lost on one hex no longer counts on the next', () => {
  const { st, h, es } = expelSetup();
  const h2 = st.layout.coastOrder[1];
  const shared = T(st).sharedEdge(h, h2);
  ok(shared >= 0 && T(st).edges[shared].orient !== T(st).edges[es[0]].orient);
  st.hexes[h].barbarians = 1; st.hexes[h2].barbarians = 1;
  st.knights[shared] = 0; st.knights[es[0]] = 0;
  const e2 = T(st).hexes[h2].e.find((e) => !es.includes(e) && !castle(st).includes(e));
  st.knights[e2] = 1;
  const die = st.layout.castleEdges.find((c) => c.orient === T(st).edges[shared].orient).dice[0];
  st.dieQueue = [die];
  endTurn(st);
  eq([st.hexes[h].barbarians, st.hexes[h2].barbarians, st.players[0].prisoners, st.players[0].gold, st.players[1].prisoners], [0, 1, 1, 3, 0],
    'the shared knight fell on the first hex, so the second hex has 1 knight against 1 barbarian');
});

console.log('Barbarian Attack with event cards');
const evBlank = () => preroll(blank({ variants: { events: true } }));
test('Conflict: the player with most knights on the board steals from a player of their choice', () => {
  const st = evBlank();
  setHand(st, 0, { wood: 1 }); setHand(st, 3, { ore: 1 });
  const es = T(st).hexes[H(st, 0, 0)].e;
  st.knights[es[0]] = 2; st.knights[es[1]] = 2; st.knights[es[2]] = 1;
  st.eventDeck.unshift({ num: 3, ev: 'conflict' });
  E.apply(st, { t: 'roll' });
  eq(E.decision(st), { type: 'steal', player: 2, options: [3, 0], reason: 'conflict' });
  E.apply(st, { t: 'steal', target: 3 });
  eq(hand(st, 2), { ore: 1 });
  const s2 = evBlank();
  s2.knights[es[0]] = 2; s2.knights[es[1]] = 1;
  s2.knights[es[2]] = 1;
  s2.knights[es[3]] = 2;
  setHand(s2, 1, { wood: 1 });
  s2.eventDeck.unshift({ num: 3, ev: 'conflict' });
  E.apply(s2, { t: 'roll' });
  eq(E.decision(s2).type, 'main', 'a tie: nobody steals');
});
test('Tournament has no effect: it rewards face-up Knight cards, which this scenario does not have', () => {
  const st = evBlank();
  const es = T(st).hexes[H(st, 0, 0)].e;
  st.knights[es[0]] = 1; st.knights[es[1]] = 3;
  const hands = st.players.map((p) => E.handSize(st, p.id));
  st.eventDeck.unshift({ num: 5, ev: 'tournament' });
  E.apply(st, { t: 'roll' });
  eq(E.decision(st).type, 'main');
  eq(st.players.map((p) => E.handSize(st, p.id)), hands);
  ok(st.log.some((l) => l.kind === 'info' && /Knight cards/.test(l.text)));
});
test('Robber Attacks is the 7 (discard, then steal); Robber Flees does nothing', () => {
  const st = evBlank();
  setHand(st, 1, { ore: 2 });
  st.eventDeck.unshift({ num: 7, ev: 'robber_attacks' });
  E.apply(st, { t: 'roll' });
  eq(E.decision(st), { type: 'steal', player: 0, options: [1], reason: 'seven' });
  const s2 = evBlank();
  s2.eventDeck.unshift({ num: 4, ev: 'robber_flees' });
  E.apply(s2, { t: 'roll' });
  eq([s2.robber, E.decision(s2).type], [-1, 'main']);
});

console.log('Barbarian Attack for two');
const twoBlank = (o) => blank(Object.assign({ variants: { two: true } }, o || {}));
test('the first knight of the game brings a free neutral knight; later knights do not', () => {
  const st = twoBlank();
  st.devDeck = ['knighthood', 'swift_knight'];
  setHand(st, 0, { wool: 2, wheat: 2, ore: 2 });
  E.apply(st, { t: 'buy_dev' });
  E.apply(st, { t: 'place_knight', e: castle(st)[0] });
  eq(E.decision(st), { type: 'place_knight', player: 0, kind: 'castle', neutral: true });
  E.apply(st, { t: 'place_knight', e: castle(st)[1] });
  eq(st.knights[castle(st)[1]], 2);
  eq(E.pieces(st, 0).knights, 5);
  E.apply(st, { t: 'buy_dev' });
  E.apply(st, { t: 'place_knight', e: T(st).hexes[H(st, 0, 0)].e[0] });
  eq(E.decision(st).type, 'main');
});
test('end of turn: your knights first, then the neutral knight (either player may move it)', () => {
  const st = twoBlank();
  st.neutralKnight = true;
  const es = T(st).hexes[H(st, 0, 0)].e;
  st.knights[es[0]] = 0; st.knights[es[3]] = 2;
  E.apply(st, { t: 'end_turn' });
  eq(E.decision(st), { type: 'knights', player: 0, neutral: false });
  ok(E.actions(st).every((a) => a.t === 'knights_done' || a.from === es[0]));
  E.apply(st, { t: 'knights_done' });
  eq(E.decision(st), { type: 'knights', player: 0, neutral: true });
  refuses(st, { t: 'knight_move', from: es[0], to: es[1] });
  E.apply(st, { t: 'knight_move', from: es[3], to: es[4] });
  eq([st.knights[es[4]], st.cur], [2, 1]);
});
test('two players: the neutral rolls 3, is never removed; a missed prisoner or lost knight pays 2 gold and 1 trade token', () => {
  const { st, h, es } = expelSetup({ variants: { two: true } });
  st.neutralKnight = true;
  st.hexes[h].barbarians = 1;
  st.knights[es[0]] = 0; st.knights[es[3]] = 2;
  st.dieQueue = [2, 3];
  endTurn(st);
  eq([st.neutralPrisoners, st.players[0].prisoners], [1, 0]);
  eq([st.players[0].gold, st.players[0].tradeTokens], [4, 7], 'missed prisoner + lost knight: 2 x (2 gold + 1 token)');
  eq([st.knights[es[0]], st.knights[es[3]]], [undefined, 2], 'die 3: vertical sides; the neutral knight stays');
  eq(st.tokenSupply, 8);
});
test('two players: a settlement and its neutral settlement start two attacks', () => {
  const st = twoBlank();
  const v = readyToSettle(st, H(st, 1, 0), 0);
  // a neutral road pair from the first neutral settlement, so a neutral settlement can follow
  const n0 = st.layout.neutralSpots[0];
  const e1 = T(st).verts[n0].edges.find((e) => E.roadEdgeOk(st, e));
  const u = T(st).edges[e1].a === n0 ? T(st).edges[e1].b : T(st).edges[e1].a;
  st.roads[e1] = 2;
  for (const e of T(st).verts[u].edges) if (e !== e1 && E.roadEdgeOk(st, e)) st.roads[e] = 2;
  st.diceQueue = [[1, 2], [2, 2], [2, 3], [3, 3], [4, 4], [4, 5]];
  E.apply(st, { t: 'build_settlement', v });
  eq(st.barbSupply, 34, 'no attack before the neutral settlement is placed (p.19)');
  eq(E.decision(st).type, 'neutral_settlement');
  const a = E.actions(st)[0];
  E.apply(st, a);
  eq(st.barbSupply, 28);
  eq(barbs(st).reduce((x, y) => x + y, 0), 8);
  eq(st.log.filter((l) => l.kind === 'attack_for').map((l) => [l.p, l.neutral]), [[0, false], [0, true]]);
});
test('two players: the settlement\'s attack waits for the neutral settlement, so a conquest cannot block it', () => {
  const st = twoBlank();
  const v = readyToSettle(st, H(st, 1, 0), 0);
  const n0 = st.layout.neutralSpots[0];
  const e1 = T(st).verts[n0].edges.find((e) => E.roadEdgeOk(st, e));
  const u = T(st).edges[e1].a === n0 ? T(st).edges[e1].b : T(st).edges[e1].a;
  st.roads[e1] = 2;
  for (const e of T(st).verts[u].edges) if (e !== e1 && E.roadEdgeOk(st, e)) st.roads[e] = 2;
  // a neutral spot on a coastal hex that already holds 2 barbarians; the first roll hits that hex
  st.buildings[v] = { p: 0, type: 'settlement' };
  const spots = E.actions(Object.assign(E.clone(st, false), { pending: [{ type: 'neutral_settlement', player: 0 }] })).map((x) => x.v);
  delete st.buildings[v];
  let spot = null, c = null;
  for (const x of spots) { c = T(st).verts[x].hexes.find((h) => st.layout.coastal.includes(h) && st.hexes[h].num && !T(st).verts[v].hexes.includes(h)); if (c != null) { spot = x; break; } }
  ok(spot != null, 'a coastal neutral spot');
  st.barbSupply -= 2 - (st.hexes[c].barbarians || 0);
  st.hexes[c].barbarians = 2;
  const n = st.hexes[c].num;
  const rest = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12].filter((x) => x !== n).slice(0, 5);
  st.diceQueue = [n].concat(rest).map((x) => [Math.max(1, x - 6), Math.min(6, x - 1)]);
  E.apply(st, { t: 'build_settlement', v });
  eq(st.hexes[c].barbarians, 2, 'not attacked yet');
  ok(E.actions(st).some((x) => x.t === 'place_building' && x.v === spot), 'the neutral may still settle beside that hex');
  const nn = E.actions(st).find((x) => x.v === spot).n;
  E.apply(st, { t: 'place_building', n: nn, v: spot });
  eq(st.buildings[spot], { p: nn, type: 'settlement' });
  ok(st.hexes[c].conquered, 'then the first attack conquers it');
  eq(st.log.filter((l) => l.kind === 'attack').length, 6, 'both attacks resolved');
  eq(E.decision(st).type, 'main');
});
test('two players: no win until the deferred attacks are resolved (an attack interrupts the turn)', () => {
  // a coastal corner whose land hexes are all coastal, so the attacks can take its points away
  const setup = () => {
    const st = twoBlank();
    for (const c of st.layout.coastal) {
      const hx = T(st).hexes[c];
      const land = (x) => T(st).verts[x].hexes.filter((h) => E.isLand(st, h));
      if (!land(hx.v[2]).every((h) => st.layout.coastal.includes(h))) continue;
      const v = readyToSettle(st, c, 0);
      if (!E.settlementSpots(st, 0).includes(v)) continue;
      st.target = E.vp(st, 0) + 1;
      return { st, v, hexes: land(v) };
    }
    throw new Error('no all-coastal corner');
  };
  const nums = (hexes, st) => hexes.map((h) => st.hexes[h].num);
  const pairs = (list) => list.map((x) => [Math.max(1, x - 6), Math.min(6, x - 1)]);
  const others = (skip) => [2, 3, 4, 5, 6, 8, 9, 10, 11, 12].filter((x) => !skip.includes(x));
  // the attacks conquer the new settlement's hexes: it gives no point, so no win
  const a = setup();
  for (const h of a.hexes) { a.st.barbSupply -= 2 - (a.st.hexes[h].barbarians || 0); a.st.hexes[h].barbarians = 2; }
  const hit = nums(a.hexes, a.st);
  a.st.diceQueue = pairs(hit.concat(others(hit)).slice(0, 6));
  E.apply(a.st, { t: 'build_settlement', v: a.v });
  ok(a.st.phase !== 'over' && /^neutral_/.test(E.decision(a.st).type), 'the win waits for the attacks');
  E.apply(a.st, E.actions(a.st)[0]);
  ok(a.hexes.every((h) => a.st.hexes[h].conquered));
  eq([a.st.phase !== 'over', E.vp(a.st, 0) < E.target(a.st, 0)], [true, true], 'conquered: no win');
  // harmless attacks: the win comes once both have been resolved
  const b = setup();
  const miss = others(nums(b.hexes, b.st));
  b.st.diceQueue = pairs(miss.slice(0, 6));
  E.apply(b.st, { t: 'build_settlement', v: b.v });
  ok(b.st.phase !== 'over', 'held while the attack is queued');
  E.apply(b.st, E.actions(b.st)[0]);
  eq([b.st.phase, b.st.winner], ['over', 0]);
  ok(b.st.log.findIndex((l) => l.kind === 'win') > b.st.log.map((l) => l.kind).lastIndexOf('attack'), 'the win is logged after the attacks');
});
test('two players: with no room for a neutral settlement, the neutral road stands in and then the attack comes', () => {
  const st = twoBlank();
  const v = readyToSettle(st, H(st, 1, 0), 0);
  st.diceQueue = [[1, 2], [2, 2], [2, 3], [3, 3], [4, 4], [4, 5]];
  E.apply(st, { t: 'build_settlement', v });
  eq(st.barbSupply, 34);
  eq(E.decision(st).type, 'neutral_road');
  E.apply(st, E.actions(st)[0]);
  eq(st.barbSupply, 31, 'one attack: a neutral road adds none');
  eq(E.decision(st).type, 'main');
  // a city still attacks at once
  setHand(st, 0, { ore: 3, wheat: 2 });
  E.apply(st, { t: 'build_city', v });
  eq(st.barbSupply, 28);
});
test('two players: the token action "Move Robber" moves a barbarian between coastal hexes', () => {
  const st = twoBlank();
  ok(E.actions(st).some((a) => a.t === 'spend_tokens' && a.what === 'move_robber'));
  E.apply(st, { t: 'spend_tokens', what: 'move_robber' });
  eq(E.decision(st).type, 'token_barbarian');
  const h12 = coastalNum(st, 12), h3 = coastalNum(st, 3);
  refuses(st, { t: 'move_barbarian', from: h3, to: h12 });
  E.apply(st, { t: 'move_barbarian', from: h12, to: h3 });
  eq([st.hexes[h12].barbarians, st.hexes[h3].barbarians, st.players[0].tradeTokens], [0, 1, 4]);
});

console.log('random play');
test('every listed action is accepted and refused ones change nothing (all variants, two players)', () => {
  for (const variants of [{}, { events: true, ports: true, friendlyRobber: true }, { two: true, events: true }]) {
    const st = E.newGame({ seed: 77, scenario: 'barbarians', variants });
    const box = { rng: 3 };
    for (let n = 0; n < 2500 && st.phase !== 'over'; n++) {
      if (n % 20 === 0) {
        for (const a of E.actions(st)) {
          const r = E.tryApply(E.clone(st, false), a);
          ok(r.ok, 'listed ' + JSON.stringify(a) + ' refused: ' + r.error);
        }
        for (const a of [{ t: 'knight_move', from: -1, to: 3 }, { t: 'place_knight', e: 9999 }, { t: 'capture', hex: -5 }, { t: 'treason_move' }, { t: 'move_barbarian', from: 1, to: 1 }]) {
          if (E.tryApply(E.clone(st, false), a).ok) continue;
          refuses(st, a);
        }
      }
      E.apply(st, E.randomAction(st, box));
    }
    let total = st.barbSupply + st.neutralPrisoners;
    for (const h of st.layout.coastal) total += st.hexes[h].barbarians;
    for (const p of st.players) total += p.prisoners;
    eq(total, 36, 'barbarians are never created or lost');
  }
});
test('viewFor keeps knights, barbarians and prisoners public', () => {
  const st = blank();
  st.knights[castle(st)[0]] = 1;
  st.players[1].prisoners = 3;
  const v = E.viewFor(st, 0);
  eq([v.knights, v.players[1].prisoners, v.barbSupply], [st.knights, 3, 34]);
});

console.log('Barbarian Attack with 5 and 6 players');
const seatsOf = (n) => ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal'].slice(0, n).map((nm, i) => ({ name: nm, color: 'c' + i }));
const big = (n, o) => blank(Object.assign({ players: seatsOf(n) }, o || {}));
const coastalNums = (st, n) => st.layout.coastal.filter((h) => st.hexes[h].num === n);
const sortN = (a) => a.slice().sort((x, y) => x - y);
test('config 5-6: 48 barbarians (2 on the island), 6 knights each, two castles, the 26-card deck, target 12', () => {
  for (const n of [5, 6]) {
    const st = game({ players: seatsOf(n) });
    eq([st.target, st.coins, st.robber, st.devDeck.length, st.barbSupply], [12, true, -1, 26, 46]);
    eq(barbs(st).reduce((a, b) => a + b, 0), 2);
    eq(st.players.map((p) => E.pieces(st, p.id).knights), new Array(n).fill(6));
    eq(castle(st).length, 12, 'six sides on each of the two castles');
    eq([coastalNums(st, 5).length, coastalNums(st, 9).length], [2, 2]);
  }
});
test('a 5 or a 9 in an attack lands a barbarian on both coastal hexes with that number (up to 5 per attack)', () => {
  const st = big(5);
  const h = st.layout.inner[0];
  const v = readyToSettle(st, h, 0);
  st.diceQueue = [[1, 4], [4, 5], [5, 5]];
  const before = st.barbSupply;
  E.apply(st, { t: 'build_settlement', v });
  for (const x of coastalNums(st, 5).concat(coastalNums(st, 9))) eq(st.hexes[x].barbarians, 1);
  eq(st.hexes[coastalNums(st, 10)[0]].barbarians, 1);
  eq(st.barbSupply, before - 5);
  eq(st.log.filter((l) => l.kind === 'attack').length, 5);
});
test('Knighthood puts a knight on an empty side of either castle', () => {
  const st = big(6);
  const sides = castle(st);
  for (const e of sides.slice(0, 6)) st.knights[e] = 1;
  setHand(st, 0, { wool: 1, wheat: 1, ore: 1 });
  st.devDeck.unshift('knighthood');
  E.apply(st, { t: 'buy_dev' });
  eq(E.decision(st).type, 'place_knight');
  const spots = E.actions(st).map((a) => a.e);
  eq(sortN(spots), sortN(sides.slice(6)), 'the other castle\'s sides');
  E.apply(st, { t: 'place_knight', e: spots[0] });
  eq(st.knights[spots[0]], 0);
});
test('player 2 builds (setting off an attack), moves their knights at the end of their part, and the barbarians are expelled', () => {
  for (const n of [5, 6]) {
    const st = big(n);
    const p2 = E.second(st);
    const h = st.layout.coastOrder[0];
    st.hexes[h].barbarians = 1;
    // a knight of player 2 two sides away, ready to join one already on the hex
    const es = T(st).hexes[h].e.filter((e) => E.roadEdgeOk(st, e));
    st.knights[es[0]] = p2;
    const away = M.knightDests(st, es[1], 2).find((x) => x.dist === 2 && !T(st).hexes[h].e.includes(x.to));
    st.knights[away.to] = p2;
    endTurn(st);
    eq(E.decision(st), { type: 'main', player: p2, paired: true });
    const v = readyToSettle(st, st.layout.inner[3], p2);
    st.diceQueue = [[3, 3], [4, 4], [2, 2]];
    E.apply(st, { t: 'build_settlement', v });
    ok(st.log.some((l) => l.kind === 'attack'), 'player 2\'s building sets off an attack');
    E.apply(st, { t: 'end_turn' });
    eq(E.decision(st).type, 'knights');
    eq(E.decision(st).player, p2);
    ok(E.actions(st).some((a) => a.t === 'knight_move' && a.from === away.to && a.to === es[1]));
    st.dieQueue = [1];
    E.apply(st, { t: 'knight_move', from: away.to, to: es[1] });
    if (E.decision(st).type === 'knights') E.apply(st, { t: 'knights_done' });
    eq(st.hexes[h].barbarians, 0, 'expelled at the end of player 2\'s part');
    eq(st.players[p2].prisoners, 1);
    eq([st.cur, st.p2, st.phase], [1, null, 'preroll']);
  }
});
test('5-6 expel order: from the 5 beside the left castle clockwise round all twelve coastal hexes', () => {
  const st = big(6);
  const order = st.layout.coastOrder;
  // two knights of player 1 on each of the first and last coastal hex in the order
  for (const h of [order[0], order[11]]) {
    st.hexes[h].barbarians = 1;
    const es = T(st).hexes[h].e.filter((e) => E.roadEdgeOk(st, e) && st.knights[e] == null);
    st.knights[es[0]] = 0; st.knights[es[1]] = 0;
  }
  st.dieQueue = [1, 1];
  endTurn(st);
  const ex = st.log.filter((l) => l.kind === 'expel').map((l) => l.hex);
  eq(ex, [order[0], order[11]]);
});

console.log('Barbarian Attack with 7 and 8 players');
test('config 7-8: 60 barbarians (2 on the island), 6 knights each, three castles, the 26-card deck, target 12', () => {
  for (const n of [7, 8]) {
    const st = game({ players: seatsOf(n) });
    eq([st.target, st.coins, st.robber, st.devDeck.length, st.barbSupply], [12, true, -1, 26, 58]);
    eq(barbs(st).reduce((a, b) => a + b, 0), 2);
    eq(st.players.map((p) => E.pieces(st, p.id).knights), new Array(n).fill(6));
    eq(castle(st).length, 18, 'six sides on each of the three castles');
    eq(st.layout.coastal.length, 16);
    // every number but 2, 6, 8 and 12 is on two coastal hexes
    eq([2, 3, 4, 5, 6, 8, 9, 10, 11, 12].map((x) => coastalNums(st, x).length), [1, 2, 2, 2, 1, 1, 2, 2, 2, 1]);
  }
});
test('7-8: an attack of 3, 4 and 5 lands six barbarians, two on each pair of coastal hexes', () => {
  const st = big(8);
  const v = readyToSettle(st, st.layout.inner[5], 0);
  st.diceQueue = [[1, 2], [1, 3], [1, 4]];
  const before = st.barbSupply;
  E.apply(st, { t: 'build_settlement', v });
  for (const x of [3, 4, 5]) for (const h of coastalNums(st, x)) eq(st.hexes[h].barbarians, 1);
  eq(st.barbSupply, before - 6);
});
test('Knighthood puts a knight on an empty side of any of the three castles', () => {
  const st = big(7);
  const sides = castle(st);
  for (const e of sides.slice(0, 12)) st.knights[e] = 1;
  setHand(st, 0, { wool: 1, wheat: 1, ore: 1 });
  st.devDeck.unshift('knighthood');
  E.apply(st, { t: 'buy_dev' });
  eq(E.decision(st).type, 'place_knight');
  eq(sortN(E.actions(st).map((a) => a.e)), sortN(sides.slice(12)), 'the third castle\'s sides');
});
test('7-8: player 2 (four seats on) builds, moves knights at the end of their part, and the barbarians are expelled', () => {
  for (const n of [7, 8]) {
    const st = big(n);
    const p2 = E.second(st);
    eq(p2, 4);
    const h = st.layout.coastOrder[3];
    st.hexes[h].barbarians = 1;
    const es = T(st).hexes[h].e.filter((e) => E.roadEdgeOk(st, e));
    st.knights[es[0]] = p2;
    const away = M.knightDests(st, es[1], 2).find((x) => x.dist === 2 && !T(st).hexes[h].e.includes(x.to));
    st.knights[away.to] = p2;
    endTurn(st);
    eq(E.decision(st), { type: 'main', player: p2, paired: true });
    E.apply(st, { t: 'end_turn' });
    eq([E.decision(st).type, E.decision(st).player], ['knights', p2]);
    st.dieQueue = [1];
    E.apply(st, { t: 'knight_move', from: away.to, to: es[1] });
    if (E.decision(st).type === 'knights') E.apply(st, { t: 'knights_done' });
    eq(st.hexes[h].barbarians, 0, 'expelled at the end of player 2\'s part');
    eq(st.players[p2].prisoners, 1);
    eq([st.cur, st.p2, st.phase], [1, null, 'preroll']);
  }
});
test('7-8 expel order: from beside the left castle clockwise round all sixteen coastal hexes', () => {
  const st = big(8);
  const order = st.layout.coastOrder;
  eq(order.length, 16);
  for (const h of [order[0], order[15]]) {
    st.hexes[h].barbarians = 1;
    const es = T(st).hexes[h].e.filter((e) => E.roadEdgeOk(st, e) && st.knights[e] == null && !M.castleEdges(st).includes(e));
    st.knights[es[0]] = 0; st.knights[es[1]] = 0;
  }
  st.dieQueue = [1, 1];
  endTurn(st);
  eq(st.log.filter((l) => l.kind === 'expel').map((l) => l.hex), [order[0], order[15]]);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
