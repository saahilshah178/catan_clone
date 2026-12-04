// Traders & Barbarians: rules tests for the "Merchant Trains" scenario module (src/tb/core/sc_caravans.js),
// alone and combined with the variants (Catan for Two, events).  Usage: node test/tb/sc_caravans.js
const TB = require('./load.js');
const E = TB.E;
const { RES } = TB;
const C = TB.SC.caravans;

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
  const st = E.newGame(Object.assign({ seed: 7, first: 0, scenario: 'caravans' }, opts || {}));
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
const other = (st, e, v) => (T(st).edges[e].a === v ? T(st).edges[e].b : T(st).edges[e].a);
const starts = (st) => st.layout.trainStarts.map((s) => s.e);
/* end the turn with a wagon collected */
function endWithWagon(st) { st.flags.sc.wagon = true; E.apply(st, { t: 'end_turn' }); }
/* place wagons directly: train i grows along the given edges */
function placeDirect(st, i, e) {
  const d = { type: 'train_place', player: st.cur, count: 1, distinct: false, exclude: [] };
  C.decisions.train_place.apply(st, d, { t: 'place_wagon', train: i, e });
}
const bids = (st, list) => { for (const b of list) E.apply(st, Object.assign({ t: 'bid' }, b)); };

console.log('Merchant Trains');
test('set-up: 3 unstarted trains at the watering hole, 22 wagons, robber off the board, target 12', () => {
  const st = E.newGame({ seed: 2, scenario: 'caravans' });
  eq([st.trains.length, st.trains.every((t) => !t.edges.length && !t.ended), st.wagonsLeft, st.robber, st.target], [3, true, 22, -1, 12]);
  eq(C.wagonSpots(st).map((s) => s.e), starts(st));
  eq(E.newGame({ seed: 2, scenario: 'caravans', variants: { ports: true } }).target, 13);
  ok(E.robberHexes(st).length === 19, 'any land hex once a 7 comes');
});
test('no building in the action phase: no voting round', () => {
  const st = blank();
  E.apply(st, { t: 'end_turn' });
  eq([st.phase, st.cur], ['preroll', 1]);
});
test('building a settlement collects a wagon; the voting round goes in turn order from the active player', () => {
  const st = blank();
  st.cur = 1;
  const v = T(st).verts.find((x) => E.vertexOk(st, x.id) && x.hexes.every((h) => E.isLand(st, h))).id;
  const e = T(st).verts[v].edges[0];
  const w = other(st, e, v);
  const e2 = T(st).verts[w].edges.find((x) => x !== e);
  st.roads[e] = 1; st.roads[e2] = 1; B(st, other(st, e2, w), 1);
  setHand(st, 1, { wood: 1, brick: 1, wool: 2, wheat: 1 });
  setHand(st, 2, { wool: 1 });
  setHand(st, 3, { wheat: 2 });
  E.apply(st, { t: 'build_settlement', v });
  eq(st.flags.sc.wagon, true);
  E.apply(st, { t: 'end_turn' });
  eq([st.phase, E.decision(st)], ['endturn', { type: 'train_bid', player: 1 }]);
  ok(E.actions(st).some((a) => a.wool === 1 && a.wheat === 0));
  refuses(st, { t: 'bid', wool: 2 }, 'only 1 wool left');
  refuses(st, { t: 'bid', wool: -1 });
  E.apply(st, { t: 'bid', wool: 1 });
  eq(E.decision(st), { type: 'train_bid', player: 2 });
  E.apply(st, { t: 'bid', wool: 0, wheat: 0 });
  eq(E.decision(st), { type: 'train_bid', player: 3 });
  E.apply(st, { t: 'bid', wheat: 2 });
  // player 0 has nothing to bid: passes automatically. 3 has 2 of 3 votes: a majority
  eq(E.decision(st).type, 'train_place');
  eq(E.decision(st).player, 3);
  eq([st.vote.bids, st.supply.wool, st.supply.wheat], [{ 0: 0, 1: 1, 2: 0, 3: 2 }, 18, 19], 'bids are paid to the supply (every wool and wheat card is back except player 2s wool)');
  eq([st.players[1].hand.wool, st.players[3].hand.wheat, st.players[2].hand.wool], [0, 0, 1]);
  eq(E.actions(st).map((a) => a.e), starts(st));
  E.apply(st, { t: 'place_wagon', train: 1, e: starts(st)[1] });
  eq([st.phase, st.cur, st.vote, st.wagonsLeft, st.wagons[starts(st)[1]]], ['preroll', 2, null, 21, 1]);
});
test('without a majority every bidder votes for a location; the location with most votes wins', () => {
  const st = blank();
  setHand(st, 0, { wool: 1 }); setHand(st, 1, { wheat: 1 }); setHand(st, 2, { wool: 1 }); setHand(st, 3, { wheat: 1 });
  endWithWagon(st);
  bids(st, [{ wool: 1 }, { wheat: 1 }, { wool: 1 }, {}]);
  eq(E.decision(st), { type: 'train_vote', player: 0 });
  const [s0, s1] = starts(st);
  refuses(st, { t: 'vote', train: 0, e: s1 }, 'not that train');
  E.apply(st, { t: 'vote', train: 0, e: s0 });
  E.apply(st, { t: 'vote', train: 1, e: s1 });
  E.apply(st, { t: 'vote', train: 1, e: s1 });
  eq([st.wagons[s1], st.wagons[s0], st.cur], [1, undefined, 1]);
});
test('location tie: the player with the most votes chooses; all tied: the active player chooses', () => {
  const st = blank();
  setHand(st, 0, { wool: 1 }); setHand(st, 1, { wheat: 2 }); setHand(st, 2, { wool: 2 }); setHand(st, 3, { wheat: 3 });
  endWithWagon(st);
  bids(st, [{ wool: 1 }, { wheat: 2 }, { wool: 2 }, { wheat: 3 }]);
  const [s0, s1, s2] = starts(st);
  E.apply(st, { t: 'vote', train: 0, e: s0 });
  E.apply(st, { t: 'vote', train: 1, e: s1 });
  E.apply(st, { t: 'vote', train: 1, e: s1 });
  E.apply(st, { t: 'vote', train: 0, e: s0 });
  eq(E.decision(st), { type: 'train_place', player: 3, count: 1, distinct: false, exclude: [] }, '4 votes each place; player 3 has the most');
  E.apply(st, { t: 'place_wagon', train: 2, e: s2 });
  eq(st.wagons[s2], 2);
  const st2 = blank();
  setHand(st2, 1, { wheat: 1 }); setHand(st2, 2, { wool: 1 });
  st2.cur = 3;
  endWithWagon(st2);
  E.apply(st2, { t: 'bid', wheat: 1 });
  E.apply(st2, { t: 'bid', wool: 1 });
  E.apply(st2, { t: 'vote', train: 0, e: s0 });
  E.apply(st2, { t: 'vote', train: 1, e: s1 });
  eq(E.decision(st2).type + ':' + E.decision(st2).player, 'train_place:3', 'the active player decides even without a bid');
});
test('nobody bids: the active player places the wagon', () => {
  const st = blank();
  setHand(st, 1, { wool: 3 });
  endWithWagon(st);
  E.apply(st, { t: 'bid', wool: 0 });
  eq(E.decision(st).type + ':' + E.decision(st).player, 'train_place:0');
});
test('trains grow only at the head, never branch, never share an edge, and end when they meet another train', () => {
  const st = blank();
  const s0 = starts(st)[0];
  placeDirect(st, 0, s0);
  const t = st.trains[0];
  const heads = C.wagonSpots(st).filter((s) => s.train === 0).map((s) => s.e);
  eq(heads.length, 2, 'two ways forward from the head corner');
  ok(heads.every((e) => T(st).verts[t.head].edges.includes(e)));
  ok(!C.wagonSpots(st).some((s) => s.train === 0 && T(st).verts[t.origin].edges.includes(s.e)), 'nothing at the tail');
  placeDirect(st, 0, heads[0]);
  ok(!C.wagonSpots(st).some((s) => s.e === heads[1]), 'no branch at the old head');
  // drive train 1 into the side of train 0
  const target = t.head;
  const s1 = starts(st)[1];
  placeDirect(st, 1, s1);
  // find a path for train 1 to a corner of train 0 (breadth-first over free edges)
  const topo = T(st);
  const occupied = new Set([t.origin, other(st, s0, t.origin), target]);
  const prev = new Map([[st.trains[1].head, null]]);
  const q = [st.trains[1].head];
  let hit = null;
  while (q.length && hit == null) {
    const v = q.shift();
    for (const e of topo.verts[v].edges) {
      if (st.wagons[e] != null || !E.roadEdgeOk(st, e)) continue;
      const w = other(st, e, v);
      if (prev.has(w)) continue;
      prev.set(w, { v, e });
      if (occupied.has(w)) { hit = w; break; }
      q.push(w);
    }
  }
  const path = [];
  for (let w = hit; prev.get(w); w = prev.get(w).v) path.unshift(prev.get(w).e);
  path.forEach((e, i) => { eq(st.trains[1].ended, false); placeDirect(st, 1, e); if (i < path.length - 1) eq(st.trains[1].ended, false); });
  eq(st.trains[1].ended, true, 'merged');
  eq(st.trains[0].ended, false, 'the other train goes on');
  ok(!C.wagonSpots(st).some((s) => s.train === 1));
});
test('a wagon on a road edge adds 1 to Longest Route; a building with 2 wagon edges is worth 1 more point', () => {
  const st = blank();
  const s0 = starts(st)[0];
  placeDirect(st, 0, s0);
  const h = st.trains[0].head;
  const nx = C.wagonSpots(st).find((s) => s.train === 0).e;
  placeDirect(st, 0, nx);
  B(st, h, 1);
  eq(E.vpBreakdown(st, 1).items, [{ id: 'wagons', label: 'Buildings between wagons', vp: 1 }]);
  eq(E.vp(st, 1), 2);
  st.buildings[h] = { p: 1, type: 'city' };
  eq(E.vp(st, 1), 3);
  // roads: 3 in a row with wagons on 2 of them -> length 5
  st.buildings[h] = null;
  const third = T(st).verts[other(st, nx, h)].edges.find((e) => e !== nx && E.roadEdgeOk(st, e));
  st.roads[s0] = 1; st.roads[nx] = 1; st.roads[third] = 1;
  B(st, st.trains[0].origin, 1);
  setHand(st, 0, { wool: 1 });
  E.apply(st, { t: 'offer_trade', to: 1, give: { wool: 1 }, get: { ore: 1 } }); // any action refreshes the awards
  E.apply(st, { t: 'respond', accept: false });
  eq([st.roadLen[1], st.longestRoute], [5, 1]);
});
test('no voting round when no wagon can be placed (supply empty)', () => {
  const st = blank();
  st.wagonsLeft = 0;
  eq(C.wagonSpots(st), []);
  endWithWagon(st);
  eq([st.phase, st.cur], ['preroll', 1]);
});
test('Robber Flees takes the robber off the board; the watering hole produces nothing', () => {
  const st = preroll(blank({ variants: { events: true } }));
  st.robber = 3;
  st.eventDeck.unshift({ num: 4, ev: 'robber_flees' });
  E.apply(st, { t: 'roll' });
  eq(st.robber, -1);
  eq(E.hexNums(st.hexes[st.layout.wateringHole]), []);
});

console.log('Merchant Trains + Catan for Two');
test('two players: more votes -> that player places both wagons on different trains', () => {
  const st = blank({ variants: { two: true } });
  setHand(st, 1, { wheat: 2 });
  endWithWagon(st);
  E.apply(st, { t: 'bid', wheat: 1 });
  eq(E.decision(st), { type: 'train_place', player: 1, count: 2, distinct: true, exclude: [] });
  const [s0, s1] = starts(st);
  E.apply(st, { t: 'place_wagon', train: 0, e: s0 });
  eq(E.decision(st).exclude, [0]);
  ok(!E.actions(st).some((a) => a.train === 0));
  const nx = T(st).verts[st.trains[0].head].edges.find((e) => e !== s0 && E.roadEdgeOk(st, e));
  refuses(st, { t: 'place_wagon', train: 0, e: nx }, 'must be a different train');
  E.apply(st, { t: 'place_wagon', train: 1, e: s1 });
  eq([st.wagonsLeft, st.cur, st.phase], [20, 1, 'preroll']);
});
test('two players: a tie -> each places one wagon, the active player first', () => {
  const st = blank({ variants: { two: true } });
  setHand(st, 0, { wool: 1 }); setHand(st, 1, { wheat: 1 });
  endWithWagon(st);
  E.apply(st, { t: 'bid', wool: 1 });
  E.apply(st, { t: 'bid', wheat: 1 });
  eq(E.decision(st).type + ':' + E.decision(st).player + ':' + E.decision(st).count, 'train_place:0:1');
  const [s0] = starts(st);
  E.apply(st, { t: 'place_wagon', train: 0, e: s0 });
  eq(E.decision(st).player, 1);
  const nx = C.wagonSpots(st).find((s) => s.train === 0).e;
  E.apply(st, { t: 'place_wagon', train: 0, e: nx }); // the same train is fine in a tie
  eq([st.trains[0].edges.length, st.cur], [2, 1]);
});
test('two players: Move Robber (trade tokens) takes the robber off the board', () => {
  const st = blank({ variants: { two: true } });
  ok(!E.actions(st).some((a) => a.t === 'spend_tokens' && a.what === 'move_robber'), 'already off the board');
  st.robber = 4;
  E.apply(st, { t: 'spend_tokens', what: 'move_robber' });
  eq(st.robber, -1);
});
test('building for the neutrals does not collect a wagon by itself; viewFor hides nothing of the trains', () => {
  const st = blank({ variants: { two: true } });
  E.K.mod(st).onBuild(st, 2, 'settlement', 0, 'neutral', { by: 0 });
  ok(!st.flags.sc.wagon);
  placeDirect(st, 0, starts(st)[0]);
  eq(E.viewFor(st, 1).trains, st.trains);
});

console.log('Merchant Trains with 5 and 6 players');
const seatsOf = (n) => ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal'].slice(0, n).map((nm, i) => ({ name: nm, color: 'c' + i }));
const big = (n, opts) => blank(Object.assign({ players: seatsOf(n) }, opts || {}));
const freeSpot = (st, p) => {
  // a settlement spot for p with the road to it laid
  for (const x of T(st).verts) {
    if (!E.vertexOk(st, x.id) || st.buildings[x.id] || x.adj.some((u) => st.buildings[u])) continue;
    if (st.layout.wateringHoles.some((h) => x.hexes.includes(h))) continue;
    const e = x.edges.find((y) => E.roadEdgeOk(st, y) && st.roads[y] == null);
    const w = other(st, e, x.id);
    const e2 = T(st).verts[w].edges.find((y) => y !== e && E.roadEdgeOk(st, y) && st.roads[y] == null);
    if (e2 == null) continue;
    const y = other(st, e2, w);
    if (st.buildings[w] || st.buildings[y] || T(st).verts[y].adj.some((u) => st.buildings[u])) continue;
    st.roads[e] = p; st.roads[e2] = p; B(st, y, p);
    if (!E.settlementSpots(st, p).includes(x.id)) { st.roads[e] = null; st.roads[e2] = null; st.buildings[y] = null; continue; }
    return x.id;
  }
  return -1;
};
test('set-up 5-6: six unstarted trains (three at each watering hole), 33 wagons, robber off the board', () => {
  for (const n of [5, 6]) {
    const st = E.newGame({ seed: 2, scenario: 'caravans', players: seatsOf(n) });
    eq([st.trains.length, st.trains.every((t) => !t.edges.length && !t.ended), st.wagonsLeft, st.robber, st.target], [6, true, 33, -1, 12]);
    eq(C.wagonSpots(st).map((s) => s.e), starts(st));
    eq(st.layout.trainStarts.map((s) => s.hole), [0, 1, 2, 3, 4, 5].map((i) => st.layout.wateringHoles[i < 3 ? 0 : 1]));
  }
});
test('player 2 builds a settlement: they hold their own voting round as the active player, after player 1\'s', () => {
  for (const n of [5, 6]) {
    const st = big(n);
    const p2 = E.second(st);
    const v1 = freeSpot(st, 0);
    setHand(st, 0, { wood: 1, brick: 1, wool: 1, wheat: 1 });
    E.apply(st, { t: 'build_settlement', v: v1 });
    const v2 = freeSpot(st, p2);
    setHand(st, p2, { wood: 1, brick: 1, wool: 2, wheat: 1 });
    E.apply(st, { t: 'end_turn' });
    // player 1's round: bids in order from player 1; nobody holds wool or wheat but player 2
    eq(E.decision(st), { type: 'train_bid', player: p2 });
    E.apply(st, { t: 'bid', wool: 0, wheat: 0 });
    eq(E.decision(st), { type: 'train_place', player: 0, count: 1, distinct: false, exclude: [] });
    E.apply(st, { t: 'place_wagon', train: 0, e: starts(st)[0] });
    eq(E.decision(st), { type: 'main', player: p2, paired: true });
    E.apply(st, { t: 'build_settlement', v: v2 });
    E.apply(st, { t: 'end_turn' });
    eq([st.phase, E.decision(st).type, E.decision(st).player], ['endturn', 'train_bid', p2], 'player 2 bids first in their own round');
    E.apply(st, { t: 'bid', wool: 1 });
    // a majority (the only bid): player 2 places the wagon, any of the six locations
    eq(E.decision(st).player, p2);
    ok(E.actions(st).some((a) => a.train === 4));
    E.apply(st, { t: 'place_wagon', train: 4, e: starts(st)[4] });
    eq([st.phase, st.cur, st.p2, st.wagonsLeft], ['preroll', 1, null, 31]);
  }
});
test('nobody bids in player 2\'s round: player 2, the active player, places the wagon', () => {
  const st = big(5);
  const p2 = E.second(st);
  E.apply(st, { t: 'end_turn' });
  st.flags.sc.wagon = true;
  E.apply(st, { t: 'end_turn' });
  eq(E.decision(st).type, 'train_place');
  eq(E.decision(st).player, p2);
});
test('trains of both watering holes merge when they meet', () => {
  const st = big(6);
  // grow train 0 toward the second hole's trains with direct placements until it meets one
  const holes = st.layout.wateringHoles;
  placeDirect(st, 3, starts(st)[3]);
  let guard = 0;
  while (!st.trains[0].ended && guard++ < 30) {
    const opts = C.wagonSpots(st).filter((s) => s.train === 0);
    if (!opts.length) break;
    // pick the step closest to the head of train 3
    const tx = T(st).verts[st.trains[3].head];
    opts.sort((a, b) => { const d = (e) => { const ed = T(st).edges[e]; return Math.hypot(ed.x - tx.x, ed.y - tx.y); }; return d(a.e) - d(b.e); });
    placeDirect(st, 0, opts[0].e);
  }
  ok(st.trains[0].ended, 'train 0 ended on meeting another train');
  void holes;
});

console.log('Merchant Trains with 7 and 8 players');
test('set-up 7-8: nine unstarted trains (three at each of three watering holes), 44 wagons, robber off the board, 43 cards', () => {
  for (const n of [7, 8]) {
    const st = E.newGame({ seed: 2, scenario: 'caravans', players: seatsOf(n) });
    eq([st.trains.length, st.trains.every((t) => !t.edges.length && !t.ended), st.wagonsLeft, st.robber, st.target, st.devDeck.length], [9, true, 44, -1, 12, 43]);
    eq(C.wagonSpots(st).map((s) => s.e), starts(st));
    eq(st.layout.trainStarts.map((s) => s.hole), [0, 0, 0, 1, 1, 1, 2, 2, 2].map((i) => st.layout.wateringHoles[i]));
  }
});
test('7-8: player 2 (four seats on) holds their own voting round and may start a train at the third watering hole', () => {
  for (const n of [7, 8]) {
    const st = big(n);
    const p2 = E.second(st);
    eq(p2, 4);
    const v2 = freeSpot(st, p2);
    setHand(st, p2, { wood: 1, brick: 1, wool: 2, wheat: 1 });
    E.apply(st, { t: 'end_turn' });
    eq(E.decision(st), { type: 'main', player: p2, paired: true });
    E.apply(st, { t: 'build_settlement', v: v2 });
    E.apply(st, { t: 'end_turn' });
    eq([E.decision(st).type, E.decision(st).player], ['train_bid', p2]);
    E.apply(st, { t: 'bid', wool: 1 });
    eq(E.decision(st).player, p2);
    ok(E.actions(st).some((a) => a.train === 8), 'any of the nine trains');
    E.apply(st, { t: 'place_wagon', train: 8, e: starts(st)[8] });
    eq([st.phase, st.cur, st.p2, st.wagonsLeft], ['preroll', 1, null, 43]);
  }
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
