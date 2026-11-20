// Oakhaven (the classic island game): scenario tests, one or more per rule of the 2020 5th-edition
// rulebook. Each test builds a small position by hand and checks the engine's ruling.
// Loads only the rules engine (never the bots).  Usage: node test/classic/rules.js
const CL = require('./load-engine.js');
const BH = globalThis.BH;
const E = CL.E;
const { RES } = CL;

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { failed++; console.log('FAIL  ' + name + '\n      ' + (err.stack || String(err)).split('\n').slice(0, 4).join('\n      ')); }
}
const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, key) => { o[key] = v[key]; return o; }, {}) : v));
const eq = (a, b, msg) => { if (canon(a) !== canon(b)) throw new Error((msg || 'expected') + ': ' + canon(b) + ', got ' + canon(a)); };
const ok = (c, msg) => { if (!c) throw new Error(msg || 'assertion failed'); };
const throws = (fn, msg) => { let t = false; try { fn(); } catch (e) { if (!e.rule) throw e; t = true; } if (!t) throw new Error('expected a rule error: ' + (msg || '')); };
const snap = (st) => JSON.stringify(E.clone(st, false));
/* The action must be refused with a rule error, and must leave the state exactly as it was. */
function refuses(st, action, msg) {
  const before = snap(st);
  throws(() => E.apply(st, action), msg || JSON.stringify(action));
  if (snap(st) !== before) throw new Error('refused action changed the state: ' + JSON.stringify(action));
}
const sorted = (a) => a.slice().sort((x, y) => x - y);
const count = (arr, x) => arr.filter((y) => y === x).length;

// ------------------------------------------------------------------ position helpers
// A blank mid-game position on the fixed house island: player 0 to act in the main phase, already rolled.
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
const give = (st, p, cards) => { for (const k in cards) { st.players[p].hand[k] += cards[k]; st.bank[k] -= cards[k]; } };
function setHand(st, p, cards) {
  for (const r of RES) { const n = cards[r] || 0; st.bank[r] += st.players[p].hand[r] - n; st.players[p].hand[r] = n; }
}
const hand = (st, p) => { const o = {}; for (const r of RES) if (st.players[p].hand[r]) o[r] = st.players[p].hand[r]; return o; };
const toTop = (st, card) => { const i = st.devDeck.indexOf(card); ok(i >= 0, 'deck has ' + card); st.devDeck.splice(i, 1); st.devDeck.unshift(card); };
const dice = (sum) => { const a = Math.min(6, sum - 1); return [a, sum - a]; };
const roll = (st, sum) => E.apply(st, { t: 'roll', fixed: dice(sum) });
const hexesWith = (st, num) => st.hexes.map((h, i) => (h.num === num ? i : -1)).filter((i) => i >= 0);
const landVerts = (st) => T(st).verts.filter((v) => E.vertexOk(st, v.id)).map((v) => v.id);
const adjacent = (st, a, b) => T(st).verts[a].adj.includes(b);
const give4 = { wood: 1, brick: 1, wool: 1, wheat: 1 };

/* Direct edits to roads/buildings are not noticed by the engine until the next real action; this makes
 * it recompute the Longest Road holder, by playing a harmless declined offer. Needs player cur in main. */
function refresh(st) {
  const p = st.cur, n = st.players.length;
  st.roadLen = [];
  st.players[p].hand.wood++; st.bank.wood--;
  E.apply(st, { t: 'offer_trade', to: (p + 1) % n, give: { wood: 1 }, get: { brick: 1 } });
  E.apply(st, { t: 'respond', accept: false });
  st.players[p].hand.wood--; st.bank.wood++;
  st.flags.offers = 0;
}

/* A simple path of `len` land edges whose vertices avoid `avoid` and carry no buildings. */
function chain(st, len, avoid, startAt) {
  const topo = T(st);
  const verts = [], edges = [];
  const walk = () => {
    if (edges.length === len) return true;
    const u = verts[verts.length - 1];
    for (const e of topo.verts[u].edges) {
      const w = other(st, e, u);
      if (verts.includes(w) || (avoid && avoid.has(w)) || st.buildings[w] || st.roads[e] != null || !E.roadEdgeOk(st, e)) continue;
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
/* Lay a chain of roads for player p (not yet refreshed). */
function lay(st, p, len, avoid, startAt) {
  const c = chain(st, len, avoid, startAt);
  for (const e of c.edges) st.roads[e] = p;
  for (const v of c.verts) avoid.add(v);
  return c;
}
/* Add one road at a free end of player p's single chain, away from the chain itself. */
function extend(st, p) {
  const topo = T(st);
  for (const v of topo.verts) {
    if (v.edges.filter((e) => st.roads[e] === p).length !== 1) continue;
    for (const e of v.edges) {
      if (st.roads[e] != null || !E.roadEdgeOk(st, e)) continue;
      const w = other(st, e, v.id);
      if (st.buildings[w] || topo.verts[w].edges.some((x) => st.roads[x] === p)) continue;
      st.roads[e] = p;
      return e;
    }
  }
  throw new Error("cannot extend " + JSON.stringify(st.roads.map((r, e) => (r === p ? e : -1)).filter((e) => e >= 0)));
}
/* n land vertices, pairwise non-adjacent and not in or next to `avoidV`. */
function spread(st, n, avoidV) {
  const bad = new Set();
  for (const v of avoidV || []) { bad.add(v); for (const u of T(st).verts[v].adj) bad.add(u); }
  const out = [];
  for (const v of landVerts(st)) {
    if (bad.has(v) || st.buildings[v]) continue;
    out.push(v);
    bad.add(v);
    for (const u of T(st).verts[v].adj) bad.add(u);
    if (out.length === n) return out;
  }
  throw new Error('no ' + n + ' spread vertices');
}
// resolve discards, robber, steals and free roads in the plainest way
function settle(st, opt) {
  opt = opt || {};
  for (let i = 0; i < 60; i++) {
    const d = E.decision(st);
    if (d.type === 'main' || d.type === 'preroll' || d.type === 'over') return;
    if (d.type === 'discard') E.apply(st, { t: 'discard', cards: E.sampleCards(st.players[d.player].hand, d.count, { rng: 5 }) });
    else if (d.type === 'move_robber') {
      const quiet = E.robberHexes(st).find((h) => T(st).hexes[h].v.every((v) => !st.buildings[v]));
      E.apply(st, { t: 'move_robber', hex: opt.hex != null ? opt.hex : quiet });
    } else if (d.type === 'steal') E.apply(st, { t: 'steal', target: d.options[0] });
    else if (d.type === 'free_road') E.apply(st, { t: 'skip' });
    else throw new Error('cannot settle ' + d.type);
  }
  throw new Error('settle did not finish');
}
// pass the turn round to the player on the left and roll a harmless 2 for them
function nextTurn(st) {
  if (st.phase === 'main') E.apply(st, { t: 'end_turn' });
  if (st.phase === 'preroll') E.apply(st, { t: 'roll', fixed: [1, 1] });
}
// play the setup phase to the end with scripted-but-legal choices; returns who acted in each decision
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
const vpOf = (st, p) => E.vp(st, p);
/* give player p exactly `n` victory points of plain buildings (cities and settlements) */
function makeVp(st, p, n, avoid) {
  const need = n - vpOf(st, p);
  const cities = Math.floor(need / 2), setts = need % 2;
  const vs = spread(st, cities + setts, avoid || []);
  vs.forEach((v, i) => B(st, v, p, i < cities ? 'city' : 'settlement'));
  return vs;
}

// ================================================================== components & board
console.log('components');
test('constants: costs, piece limits, bank, targets', () => {
  eq(CL.COST.road, { wood: 1, brick: 1 });
  eq(CL.COST.settlement, { wood: 1, brick: 1, wool: 1, wheat: 1 });
  eq(CL.COST.city, { wheat: 2, ore: 3 });
  eq(CL.COST.dev, { wool: 1, wheat: 1, ore: 1 });
  eq(CL.LIMITS, { roads: 15, settlements: 5, cities: 4 });
  eq(CL.BANK_START, { wood: 19, brick: 19, wool: 19, wheat: 19, ore: 19 });
  eq([CL.TARGET, CL.ARMY_MIN, CL.ROAD_MIN, CL.AWARD_VP, CL.HAND_LIMIT], [10, 3, 5, 2, 7]);
});
test('a new game: 19 of each resource in the bank, full piece supply, empty hands', () => {
  const st = E.newGame({ seed: 3 });
  eq(st.bank, { wood: 19, brick: 19, wool: 19, wheat: 19, ore: 19 });
  for (const pl of st.players) {
    eq(E.pieces(st, pl.id), { roads: 15, settlements: 5, cities: 4 });
    eq(E.handSize(st, pl.id), 0);
    eq(E.vp(st, pl.id), 0);
  }
  eq(st.target, 10);
  eq(st.players.length, 4);
});
test('development deck: 25 cards, 14 knights / 5 victory point / 2 each of the three progress cards', () => {
  const list = CL.devDeckList();
  eq(list.length, 25);
  eq([count(list, 'knight'), count(list, 'victory_point'), count(list, 'road_building'), count(list, 'year_of_plenty'), count(list, 'monopoly')], [14, 5, 2, 2, 2]);
  const st = E.newGame({ seed: 4 });
  eq(sorted(st.devDeck.map((c) => CL.DEV_IDS.indexOf(c))), sorted(list.map((c) => CL.DEV_IDS.indexOf(c))));
  const st2 = E.newGame({ seed: 5 });
  ok(JSON.stringify(st.devDeck) !== JSON.stringify(st2.devDeck), 'deck is shuffled from the seed');
  eq(CL.VP_NAMES.length, 5);
});
test('19 land hexes (4 forest, 4 pasture, 4 fields, 3 hills, 3 mountains, 1 desert) ringed by 18 sea hexes', () => {
  for (const opts of [{}, { board: { shuffleTiles: true } }, { board: { shuffleTiles: true, fair: false } }]) {
    for (let seed = 1; seed <= 20; seed++) {
      const st = E.newGame(Object.assign({ seed }, opts));
      const t = st.hexes.map((h) => h.terrain);
      eq(t.length, 37);
      const n = (k) => count(t, k);
      eq([n('forest'), n('pasture'), n('fields'), n('hills'), n('mountains'), n('desert'), n('sea')], [4, 4, 4, 3, 3, 1, 18], 'terrain mix, seed ' + seed);
      st.hexes.forEach((h, i) => { if (CL.ringOf(i) === 3) eq(h.terrain, 'sea', 'frame hex ' + i); else ok(h.terrain !== 'sea', 'land hex ' + i); });
    }
  }
});
test('each terrain pays out its own resource and the desert none', () => {
  eq(CL.TERRAIN.forest.res, 'wood'); eq(CL.TERRAIN.hills.res, 'brick'); eq(CL.TERRAIN.pasture.res, 'wool');
  eq(CL.TERRAIN.fields.res, 'wheat'); eq(CL.TERRAIN.mountains.res, 'ore'); eq(CL.TERRAIN.desert.res, null);
});
test('18 number tokens: 2 through 12 with one 2, one 12 and no 7; the desert gets none', () => {
  const bag = CL.NUMBER_BAG.slice().sort((a, b) => a - b);
  eq(bag, [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12]);
  for (const mode of ['spiral', 'random']) {
    for (let seed = 1; seed <= 30; seed++) {
      const st = E.newGame({ seed, board: { shuffleTiles: true, shuffleNumbers: true, numberMode: mode } });
      const nums = st.hexes.map((h) => h.num).filter(Boolean).sort((a, b) => a - b);
      eq(nums, bag, mode + ' seed ' + seed);
      eq(count(nums, 2), 1); eq(count(nums, 12), 1); eq(count(nums, 7), 0);
      st.hexes.forEach((h) => { if (h.terrain === 'desert' || h.terrain === 'sea') ok(!h.num, 'no token on ' + h.terrain); else ok(h.num, 'token on land'); });
    }
  }
});
test('9 harbors: 4 generic (3:1) and one 2:1 harbor for each resource, all on the coast', () => {
  for (const opts of [{}, { board: { shufflePorts: true } }]) {
    const st = E.newGame(Object.assign({ seed: 9 }, opts));
    eq(st.ports.length, 9);
    eq(count(st.ports.map((p) => p.type), 'any'), 4);
    for (const r of RES) eq(count(st.ports.map((p) => p.type), r), 1, r + ' harbor');
    eq(new Set(st.ports.map((p) => p.edge)).size, 9, 'distinct edges');
    for (const p of st.ports) {
      const e = T(st).edges[p.edge];
      eq(e.hexes.filter((h) => E.isLand(st, h)).length, 1, 'harbor edge has one land side');
      eq(e.hexes.filter((h) => !E.isLand(st, h)).length, 1, 'and one sea side');
      ok(E.vertexOk(st, e.a) && E.vertexOk(st, e.b));
    }
  }
});
test('the robber starts on the desert', () => {
  for (const opts of [{}, { board: { shuffleTiles: true } }]) for (let seed = 1; seed <= 15; seed++) {
    const st = E.newGame(Object.assign({ seed }, opts));
    eq(st.hexes[st.robber].terrain, 'desert');
  }
});
test('spiral numbering: letters A..R laid counterclockwise from a corner, desert skipped, in the rulebook order', () => {
  eq(CL.SPIRAL.length, 18);
  eq(sorted(CL.SPIRAL), sorted(CL.NUMBER_BAG));
  const info = CL.boardInfo();
  for (const opts of [{}, { board: { shuffleTiles: true, shuffleNumbers: true } }]) for (let seed = 1; seed <= 25; seed++) {
    const st = E.newGame(Object.assign({ seed }, opts));
    eq(st.numberMode, 'spiral');
    const byLetter = {};
    st.hexes.forEach((h, i) => { if (h.letter) byLetter[h.letter] = i; });
    const letters = 'ABCDEFGHIJKLMNOPQR'.split('');
    eq(Object.keys(byLetter).sort(), letters, 'letters A..R each once');
    letters.forEach((L, k) => eq(st.hexes[byLetter[L]].num, CL.SPIRAL[k], 'letter ' + L));
    ok(info.corners.includes(byLetter.A), 'A on a corner of the island');
    // outer ring first (12 hexes, or 11 if the desert is there), counterclockwise
    const ring = (L) => CL.ringOf(byLetter[L]);
    const outer = letters.filter((L) => ring(L) === 2);
    const inner = letters.filter((L) => ring(L) < 2);
    eq(letters, outer.concat(inner), 'outer ring is lettered before the inner one');
    const hx = T(st).hexes;
    for (let k = 0; k + 1 < outer.length; k++) {
      const a = hx[byLetter[outer[k]]], b = hx[byLetter[outer[k + 1]]];
      if (!a.adj.includes(byLetter[outer[k + 1]])) { // only the desert may sit between two letters
        ok(st.hexes.some((h, i) => h.terrain === 'desert' && a.adj.includes(i) && hx[i].adj.includes(b.id)), 'gap only at the desert');
        continue;
      }
      ok(a.x * b.y - a.y * b.x < 0, 'counterclockwise on screen (' + outer[k] + '->' + outer[k + 1] + ')');
    }
  }
});
test('the house island follows the spiral and keeps the red 6s and 8s apart', () => {
  const st = E.newGame({ seed: 1 });
  ok(CL.redsApart(T(st), st.hexes.map((h) => h.num)), 'reds apart');
});
test('random numbering: the red 6s and 8s are never on adjacent hexes (fair or not)', () => {
  for (const fair of [true, false]) for (let seed = 1; seed <= 60; seed++) {
    const st = E.newGame({ seed, board: { shuffleTiles: true, shuffleNumbers: true, numberMode: 'random', fair } });
    eq(st.numberMode, 'random');
    for (const e of T(st).edges) {
      if (e.hexes.length < 2) continue;
      const a = st.hexes[e.hexes[0]].num, b = st.hexes[e.hexes[1]].num;
      ok(!((a === 6 || a === 8) && (b === 6 || b === 8)), 'adjacent reds, seed ' + seed);
    }
    ok(st.hexes.every((h) => !h.letter), 'no letters in a random layout');
  }
});
test('shuffled tiles, numbers and harbors really do differ between seeds, and the same seed repeats', () => {
  const g = (s) => E.newGame({ seed: s, board: { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true, numberMode: 'random' } });
  const sig = (st) => JSON.stringify([st.hexes, st.ports]);
  ok(sig(g(1)) !== sig(g(2)));
  eq(sig(g(5)), sig(g(5)));
});

// ================================================================== start of play
console.log('start of play');
/* The turn order the recorded rolls give: highest total first, tied players ranked by their own
 * roll-off (the next unused round of startRolls). Also checks who rolled in each round. */
function orderFromRolls(st, tag) {
  let round = 0, ties = 0;
  const rank = (group) => {
    if (group.length < 2) return group;
    const rs = st.startRolls.filter((r) => r.round === round);
    round++;
    eq(rs.map((r) => r.p), group, 'only the tied players roll again, ' + tag);
    rs.forEach((r) => ok(r.a >= 1 && r.a <= 6 && r.b >= 1 && r.b <= 6));
    const totals = Array.from(new Set(rs.map((r) => r.a + r.b))).sort((x, y) => y - x);
    let out = [];
    for (const t of totals) {
      const tied = rs.filter((r) => r.a + r.b === t).map((r) => r.p);
      if (tied.length > 1) ties++;
      out = out.concat(rank(tied));
    }
    return out;
  };
  const order = rank(st.players.map((pl) => pl.id));
  eq(st.startRolls.filter((r) => r.round >= round).length, 0, 'no roll-off beyond the ties, ' + tag);
  return { order, ties };
}
test('roll-off: every player rolls two dice and the turn order runs from the highest total down; ties roll again', () => {
  let ties = 0, lowTies = 0, notBySeat = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const st = E.newGame({ seed });
    ok(st.startRolls.length >= 4);
    const want = orderFromRolls(st, 'seed ' + seed);
    eq(st.order, want.order, 'turn order by roll, seed ' + seed);
    eq(sorted(st.order), [0, 1, 2, 3], 'everyone has a place, seed ' + seed);
    eq([st.first, st.cur], [st.order[0], st.order[0]], 'highest roller starts');
    const r0 = st.startRolls.filter((r) => r.round === 0).map((r) => r.a + r.b);
    for (let i = 0; i < 3; i++) ok(r0[st.order[i]] >= r0[st.order[i + 1]], 'nobody plays before a higher roller, seed ' + seed);
    ties += want.ties;
    if (want.ties && r0.filter((x) => x === Math.max.apply(null, r0)).length === 1) lowTies++;
    if (st.order.some((p, i) => p !== (st.first + i) % 4)) notBySeat++;
  }
  ok(ties > 0, 'a tie-break happened in 200 seeds');
  ok(lowTies > 0, 'a tie below first place was rolled off too');
  ok(notBySeat > 100, 'the roll, not the seat, sets the order after the first player (' + notBySeat + ' of 200)');
});
test('the rolled order is the order of play: the setup snake, then every turn', () => {
  let seed = 1, st;
  do st = E.newGame({ seed: seed++ }); while (st.order.every((p, i) => p === (st.first + i) % 4));
  const order = st.order.slice();
  const who = runSetup(st);
  const seq = order.concat(order.slice().reverse());
  eq(who, [].concat(...seq.map((p) => ['setup_building:' + p, 'setup_road:' + p])), 'setup follows the roll');
  const turns = [];
  for (let i = 0; i < 9; i++) {
    turns.push(st.cur);
    E.apply(st, { t: 'roll', fixed: [1, 2] });
    E.apply(st, { t: 'end_turn' });
  }
  eq(turns, order.concat(order, order).slice(0, 9), 'turns follow the roll');
  eq(E.orderFrom(st, order[2]), [order[2], order[3], order[0], order[1]]);
});
test('an explicit turn order is used as given, and must name every player once', () => {
  const st = E.newGame({ seed: 2, order: [2, 0, 3, 1] });
  eq([st.order, st.first, st.cur, st.startRolls.length], [[2, 0, 3, 1], 2, 2, 0]);
  eq(st.setup.order, [2, 0, 3, 1, 1, 3, 0, 2]);
  throws(() => E.newGame({ seed: 2, order: [2, 0, 3] }));
  throws(() => E.newGame({ seed: 2, order: [2, 0, 3, 3] }));
});
test('a game saved before the roll set the whole order still goes round by seat', () => {
  const st = E.newGame({ seed: 3, first: 2 });
  runSetup(st);
  delete st.order;
  eq(E.turnOrder(st), [0, 1, 2, 3]);
  eq(E.orderFrom(st, 2), [2, 3, 0, 1]);
  const turns = [];
  for (let i = 0; i < 5; i++) { turns.push(st.cur); E.apply(st, { t: 'roll', fixed: [1, 2] }); E.apply(st, { t: 'end_turn' }); }
  eq(turns, [2, 3, 0, 1, 2]);
});
test('an explicit first player skips the roll-off', () => {
  const st = E.newGame({ seed: 2, first: 2 });
  eq([st.first, st.cur, st.startRolls.length], [2, 2, 0]);
  eq(st.order, [2, 3, 0, 1], 'the rest follow by seat');
});
test('setup is a snake: first player forwards, then back the other way, each with a settlement then a road', () => {
  for (const first of [0, 1, 3]) {
    const st = E.newGame({ seed: 11, first });
    const who = runSetup(st);
    const order = [0, 1, 2, 3].map((i) => (first + i) % 4);
    const seq = order.concat(order.slice().reverse());
    eq(who, [].concat(...seq.map((p) => ['setup_building:' + p, 'setup_road:' + p])), 'first=' + first);
  }
});
test('setup rounds are numbered 1 and 2; afterwards the first player takes turn 1 in the roll phase', () => {
  const st = E.newGame({ seed: 12, first: 1 });
  const rounds = [];
  while (st.phase === 'setup') {
    const d = E.decision(st);
    rounds.push(d.round);
    if (d.type === 'setup_building') E.apply(st, { t: 'place_building', v: E.setupSpots(st)[0] });
    else E.apply(st, { t: 'place_road', e: E.setupRoadSpots(st)[0] });
  }
  eq(rounds, [1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2]);
  eq([st.phase, st.cur, st.turn], ['preroll', 1, 1]);
  eq(E.decision(st), { type: 'preroll', player: 1 });
  for (const pl of st.players) {
    eq(E.pieces(st, pl.id), { roads: 13, settlements: 3, cities: 4 });
    eq(E.vp(st, pl.id), 2, 'everyone starts with 2 points');
  }
});
test('setup works for three players as well', () => {
  const st = E.newGame({ seed: 12, first: 0, players: [{ name: 'A', color: 'crimson' }, { name: 'B', color: 'azure' }, { name: 'C', color: 'ivory' }] });
  eq(runSetup(st).length, 12);
  eq(st.phase, 'preroll');
});
test('the second settlement pays one card per adjacent resource hex; the first pays nothing', () => {
  const st = E.newGame({ seed: 5, first: 0 });
  const topo = T(st);
  let seen = 0;
  while (st.phase === 'setup') {
    const d = E.decision(st);
    if (d.type === 'setup_building') {
      // prefer an inland corner touching three hexes so the haul is easy to check
      const v = E.setupSpots(st).find((x) => topo.verts[x].hexes.length === 3 && topo.verts[x].hexes.every((h) => E.isLand(st, h))) || E.setupSpots(st)[0];
      const before = E.handSize(st, d.player);
      E.apply(st, { t: 'place_building', v });
      if (d.round === 1) eq(E.handSize(st, d.player), before, 'no cards for the first settlement');
      else {
        const want = {};
        for (const h of topo.verts[v].hexes) { const r = CL.TERRAIN[st.hexes[h].terrain].res; if (r) want[r] = (want[r] || 0) + 1; }
        const got = hand(st, d.player);
        eq(got, want, 'starting cards of player ' + d.player);
        seen++;
      }
    } else E.apply(st, { t: 'place_road', e: E.setupRoadSpots(st)[0] });
  }
  eq(seen, 4);
  for (const r of RES) eq(st.bank[r] + st.players.reduce((n, p) => n + p.hand[r], 0), 19, 'cards conserved');
});
test('setup settlement: distance rule applies, corners must be land, a road must follow and touch the new settlement', () => {
  const st = E.newGame({ seed: 5, first: 0 });
  const topo = T(st);
  const v = E.setupSpots(st)[10];
  refuses(st, { t: 'roll' });
  refuses(st, { t: 'place_road', e: 0 });
  refuses(st, { t: 'place_building', v: -1 });
  const seaOnly = topo.verts.find((x) => !E.vertexOk(st, x.id)).id;
  refuses(st, { t: 'place_building', v: seaOnly });
  E.apply(st, { t: 'place_building', v });
  eq(E.decision(st), { type: 'setup_road', player: 0, v, round: 1 });
  const far = topo.edges.find((e) => e.a !== v && e.b !== v && E.roadEdgeOk(st, e.id)).id;
  refuses(st, { t: 'place_road', e: far });
  refuses(st, { t: 'place_building', v: E.setupSpots(st)[0] });
  const e = E.setupRoadSpots(st)[0];
  E.apply(st, { t: 'place_road', e });
  eq(st.roads[e], 0);
  // next player: neither the settlement nor any of its neighbours may be used
  const spots = E.setupSpots(st);
  ok(!spots.includes(v));
  for (const u of topo.verts[v].adj) { ok(!spots.includes(u), 'neighbour ' + u); refuses(st, { t: 'place_building', v: u }); }
  refuses(st, { t: 'place_building', v });
  eq(count(spots.map((x) => (adjacent(st, x, v) ? 1 : 0)), 1), 0);
});
test('second-round settlement need not connect to the first', () => {
  const st = E.newGame({ seed: 5, first: 0 });
  const order = [];
  while (st.phase === 'setup' && order.length < 8) {
    const d = E.decision(st);
    order.push(d.type);
    if (d.type === 'setup_building') E.apply(st, { t: 'place_building', v: E.setupSpots(st)[order.length > 7 ? 0 : 5] });
    else E.apply(st, { t: 'place_road', e: E.setupRoadSpots(st)[0] });
  }
  eq(E.decision(st).round, 2);
  const mine = st.buildings.map((b, v) => (b && b.p === 3 ? v : -1)).filter((v) => v >= 0);
  const free = E.setupSpots(st).find((v) => T(st).verts[v].edges.every((e) => st.roads[e] == null));
  ok(free != null, 'a corner with no road of its own is allowed');
  E.apply(st, { t: 'place_building', v: free });
  eq(mine.length, 1);
});

// ================================================================== building
console.log('building');
test('a settlement needs wood, brick, wool and wheat, which go back to the bank', () => {
  const st = blank();
  const c = chain(st, 2, new Set());
  st.roads[c.edges[0]] = 0; st.roads[c.edges[1]] = 0;
  const v = c.verts[2];
  refuses(st, { t: 'build_settlement', v });
  setHand(st, 0, { wood: 1, brick: 1, wool: 1 });
  refuses(st, { t: 'build_settlement', v });
  setHand(st, 0, { wood: 1, brick: 1, wool: 1, wheat: 1, ore: 1 });
  E.apply(st, { t: 'build_settlement', v });
  eq(st.buildings[v], { p: 0, type: 'settlement' });
  eq(hand(st, 0), { ore: 1 });
  eq(st.bank, { wood: 19, brick: 19, wool: 19, wheat: 19, ore: 18 });
  eq(E.vp(st, 0), 1);
});
test('a settlement must touch one of your own roads (not a rival road, not just any corner)', () => {
  const st = blank();
  const used = new Set();
  const c = lay(st, 1, 2, used);   // rival road
  setHand(st, 0, { wood: 3, brick: 3, wool: 3, wheat: 3 });
  refresh(st);
  refuses(st, { t: 'build_settlement', v: c.verts[2] });
  eq(E.settlementSpots(st, 0), []);
  const mine = lay(st, 0, 2, used);
  refresh(st);
  ok(E.settlementSpots(st, 0).includes(mine.verts[2]));
  ok(!E.settlementSpots(st, 0).includes(c.verts[2]));
});
test('distance rule: no settlement on a corner next to any settlement or city, even your own', () => {
  const st = blank();
  const c = chain(st, 3, new Set());
  c.edges.forEach((e) => { st.roads[e] = 0; });
  B(st, c.verts[0], 0);
  setHand(st, 0, { wood: 5, brick: 5, wool: 5, wheat: 5 });
  refresh(st);
  refuses(st, { t: 'build_settlement', v: c.verts[1] }, 'next to own settlement');
  ok(E.settlementSpots(st, 0).includes(c.verts[2]));
  B(st, c.verts[3], 1, 'city');
  refuses(st, { t: 'build_settlement', v: c.verts[2] }, 'next to a rival city');
  refuses(st, { t: 'build_settlement', v: c.verts[0] }, 'occupied');
  eq(E.settlementSpots(st, 0), []);
});
test('settlements go on corners only, never on sea-only corners', () => {
  const st = blank();
  const sea = T(st).verts.find((x) => !E.vertexOk(st, x.id)).id;
  setHand(st, 0, { wood: 1, brick: 1, wool: 1, wheat: 1 });
  refuses(st, { t: 'build_settlement', v: sea });
  refuses(st, { t: 'build_settlement', v: 'x' });
  refuses(st, { t: 'build_settlement' });
});
test('a road costs wood and brick and must join your own road, settlement or city', () => {
  const st = blank();
  const c = chain(st, 3, new Set());
  setHand(st, 0, { wood: 3, brick: 3 });
  refuses(st, { t: 'build_road', e: c.edges[0] }, 'not connected to anything');
  B(st, c.verts[0], 0);
  E.apply(st, { t: 'build_road', e: c.edges[0] });
  eq(st.roads[c.edges[0]], 0);
  eq(hand(st, 0), { wood: 2, brick: 2 });
  refuses(st, { t: 'build_road', e: c.edges[2] }, 'gap');
  E.apply(st, { t: 'build_road', e: c.edges[1] });
  E.apply(st, { t: 'build_road', e: c.edges[2] });
  refuses(st, { t: 'build_road', e: c.edges[2] }, 'path already has a road');
  setHand(st, 0, {});
  const more = T(st).verts[c.verts[3]].edges.find((e) => st.roads[e] == null && E.roadEdgeOk(st, e));
  refuses(st, { t: 'build_road', e: more }, 'no cards');
});
test('only one road per path, even against a rival road; roads never on open sea', () => {
  const st = blank();
  const c = chain(st, 1, new Set());
  st.roads[c.edges[0]] = 1;
  B(st, c.verts[0], 0);
  setHand(st, 0, { wood: 4, brick: 4 });
  refuses(st, { t: 'build_road', e: c.edges[0] });
  const seaEdge = T(st).edges.find((e) => !E.roadEdgeOk(st, e.id));
  ok(seaEdge, 'there are sea-only edges in the frame');
  refuses(st, { t: 'build_road', e: seaEdge.id });
});
test('roads may run along the coast', () => {
  const st = blank();
  const coast = T(st).edges.find((e) => e.hexes.length === 2 && e.hexes.some((h) => !E.isLand(st, h)) && e.hexes.some((h) => E.isLand(st, h)));
  B(st, coast.a, 0);
  setHand(st, 0, { wood: 1, brick: 1 });
  E.apply(st, { t: 'build_road', e: coast.id });
  eq(st.roads[coast.id], 0);
});
test('a rival settlement blocks your road from continuing through it, but not from the other side', () => {
  const st = blank();
  const c = chain(st, 3, new Set());
  st.roads[c.edges[0]] = 0;          // my road v0-v1
  B(st, c.verts[0], 0);
  B(st, c.verts[1], 1);              // a rival settlement at the far end
  refresh(st);
  const spots = E.roadSpots(st, 0);
  ok(!spots.includes(c.edges[1]), 'cannot continue through the rival settlement');
  for (const e of T(st).verts[c.verts[1]].edges) if (e !== c.edges[0]) ok(!spots.includes(e), 'edge ' + e + ' past the rival');
  const behind = T(st).verts[c.verts[0]].edges.find((e) => e !== c.edges[0] && E.roadEdgeOk(st, e));
  ok(spots.includes(behind), 'still free to build from my own settlement');
  setHand(st, 0, { wood: 2, brick: 2 });
  refuses(st, { t: 'build_road', e: c.edges[1] });
});
test('your own settlement does not block your road, and a rival road does not either', () => {
  const st = blank();
  const c = chain(st, 3, new Set());
  st.roads[c.edges[0]] = 0; B(st, c.verts[1], 0);
  ok(E.roadSpots(st, 0).includes(c.edges[1]));
  // a rival road is not a building: it does not stop you building on from the shared corner
  const st2 = blank();
  const v = T(st2).verts.find((x) => x.edges.filter((e) => E.roadEdgeOk(st2, e)).length === 3).id;
  const [e0, e1, e2] = T(st2).verts[v].edges.filter((e) => E.roadEdgeOk(st2, e));
  st2.roads[e0] = 0; st2.roads[e1] = 1;
  ok(E.roadSpots(st2, 0).includes(e2), 'can build on past a rival road');
});
test('a city is built only by upgrading your own settlement, for 2 wheat and 3 ore, returning the settlement piece', () => {
  const st = blank();
  const [a, b, c, d] = spread(st, 4);
  B(st, a, 0); B(st, b, 1); B(st, c, 0, 'city');
  setHand(st, 0, { wheat: 2, ore: 3 });
  eq(E.pieces(st, 0), { roads: 15, settlements: 4, cities: 3 });
  refuses(st, { t: 'build_city', v: b }, 'rival settlement');
  refuses(st, { t: 'build_city', v: c }, 'already a city');
  refuses(st, { t: 'build_city', v: d }, 'empty corner');
  setHand(st, 0, { wheat: 1, ore: 3 });
  refuses(st, { t: 'build_city', v: a }, 'short of wheat');
  setHand(st, 0, { wheat: 2, ore: 2 });
  refuses(st, { t: 'build_city', v: a }, 'short of ore');
  setHand(st, 0, { wheat: 2, ore: 3 });
  eq(E.citySpots(st, 0), [a]);
  E.apply(st, { t: 'build_city', v: a });
  eq(st.buildings[a], { p: 0, type: 'city' });
  eq(hand(st, 0), {});
  eq(E.pieces(st, 0), { roads: 15, settlements: 5, cities: 2 }, 'settlement piece returned to the supply');
  eq(E.vp(st, 0), 4);
});
test('piece limits: 5 settlements, 4 cities, 15 roads; upgrading frees a settlement piece', () => {
  const st = blank();
  const used = new Set();
  const c = lay(st, 0, 2, used);                    // s0 --- w
  const s0 = c.verts[0], w = c.verts[2];
  const rest = spread(st, 4, [s0, w, c.verts[1]]);
  [s0].concat(rest).forEach((v) => B(st, v, 0));
  eq(E.pieces(st, 0).settlements, 0);
  setHand(st, 0, { wood: 4, brick: 4, wool: 4, wheat: 8, ore: 6 });
  refresh(st);
  eq(E.settlementSpots(st, 0), []);
  refuses(st, { t: 'build_settlement', v: w }, 'no settlements left');
  E.apply(st, { t: 'build_city', v: rest[0] });
  eq(E.pieces(st, 0).settlements, 1);
  E.apply(st, { t: 'build_settlement', v: w });          // the returned piece
  eq(E.pieces(st, 0).settlements, 0);
  // cities: 4 at most
  const st2 = blank();
  const vs = spread(st2, 5);
  vs.slice(0, 4).forEach((v) => B(st2, v, 0, 'city'));
  B(st2, vs[4], 0);
  setHand(st2, 0, { wheat: 2, ore: 3 });
  eq(E.pieces(st2, 0).cities, 0);
  eq(E.citySpots(st2, 0), []);
  refuses(st2, { t: 'build_city', v: vs[4] }, 'no cities left');
  // roads: 15 at most
  const st3 = blank();
  const long = lay(st3, 0, 15, new Set());
  B(st3, long.verts[0], 0);
  eq(E.pieces(st3, 0).roads, 0);
  setHand(st3, 0, { wood: 2, brick: 2 });
  eq(E.roadSpots(st3, 0), []);
  const next = T(st3).verts[long.verts[15]].edges.find((e) => st3.roads[e] == null && E.roadEdgeOk(st3, e));
  if (next != null) refuses(st3, { t: 'build_road', e: next }, 'no roads left');
});
test('nothing can be built before rolling or with another decision pending', () => {
  const st = preroll(blank());
  setHand(st, 0, { wood: 1, brick: 1, wool: 1, wheat: 1, ore: 3 });
  B(st, 0, 0);
  refuses(st, { t: 'build_road', e: T(st).verts[0].edges[0] });
  refuses(st, { t: 'buy_dev' });
  refuses(st, { t: 'end_turn' }, 'cannot end the turn before rolling');
  refuses(st, { t: 'bank_trade', give: 'ore', get: 'wood' });
});
test('ending the turn passes to the player on the left, resets the turn and makes new dev cards playable', () => {
  const st = blank();
  st.players[0].devNew = ['knight'];
  st.flags.devPlayed = true;
  E.apply(st, { t: 'end_turn' });
  eq([st.cur, st.phase, st.dice, st.turn], [1, 'preroll', null, 11]);
  eq(st.flags, { devPlayed: false, offers: 0, built: false });
  eq([st.players[0].dev, st.players[0].devNew], [['knight'], []]);
  E.apply(st, { t: 'roll', fixed: [1, 1] });
  E.apply(st, { t: 'end_turn' });
  eq(st.cur, 2);
  const st2 = blank();
  st2.cur = 3;
  E.apply(st2, { t: 'end_turn' });
  eq(st2.cur, 0, 'wraps round the table');
});

// ================================================================== production & dice
console.log('production');
function prodSetup(num) {
  const st = preroll(blank());
  const h = hexesWith(st, num)[0];
  const vs = T(st).hexes[h].v;
  return { st, h, vs, res: CL.TERRAIN[st.hexes[h].terrain].res };
}
test('the dice: two dice 1..6, the sum is tallied, and a fixed roll is honoured', () => {
  const st = preroll(blank());
  roll(st, 9);
  eq(st.dice, { a: 6, b: 3 });
  eq(st.rolls[9], 1);
  eq(st.phase, 'main');
  const st2 = E.newGame({ seed: 77, first: 0 });
  runSetup(st2);
  const seen = new Set();
  for (let i = 0; i < 60; i++) {
    const s = E.clone(st2); s.log = [];
    s.rng = (s.rng + i * 7919) >>> 0;
    E.apply(s, { t: 'roll' });
    ok(s.dice.a >= 1 && s.dice.a <= 6 && s.dice.b >= 1 && s.dice.b <= 6);
    seen.add(s.dice.a + s.dice.b);
  }
  ok(seen.size > 4, 'varied results');
});
test('a settlement produces 1 card, a city 2, for each adjacent hex showing the number', () => {
  const { st, vs, res } = prodSetup(2);
  B(st, vs[0], 0); B(st, vs[2], 1, 'city');
  roll(st, 2);
  eq(hand(st, 0), { [res]: 1 });
  eq(hand(st, 1), { [res]: 2 });
  eq(hand(st, 2), {});
});
test('several settlements on one hex each pay (2 or 3 cards for one player); other numbers pay nothing', () => {
  const { st, vs, res } = prodSetup(12);
  B(st, vs[0], 0); B(st, vs[2], 0); B(st, vs[4], 0, 'city');
  roll(st, 12);
  eq(hand(st, 0), { [res]: 4 });
  const s2 = prodSetup(12);
  B(s2.st, s2.vs[0], 0);
  roll(s2.st, 3);
  eq(hand(s2.st, 0), {});
});
test('production happens for every player whatever turn it is, in their own resources', () => {
  const st = preroll(blank());
  const h5 = hexesWith(st, 5);
  const v1 = T(st).hexes[h5[0]].v[0], v2 = T(st).hexes[h5[1]].v[0];
  B(st, v1, 2); B(st, v2, 3);
  roll(st, 5);
  eq(hand(st, 2), { [CL.TERRAIN[st.hexes[h5[0]].terrain].res]: 1 });
  eq(hand(st, 3), { [CL.TERRAIN[st.hexes[h5[1]].terrain].res]: 1 });
  eq(hand(st, 0), {});
});
test('one settlement touching two producing hexes of the same number pays for both', () => {
  const st = preroll(blank());
  // a corner shared by two hexes with the same number does not exist on the house island, so fake one
  const v = T(st).verts.find((x) => x.hexes.filter((h) => st.hexes[h].terrain === 'fields' || st.hexes[h].terrain === 'forest').length >= 2 && x.hexes.every((h) => E.isLand(st, h)));
  const hs = v.hexes.filter((h) => CL.TERRAIN[st.hexes[h].terrain].res);
  hs.forEach((h) => { st.hexes[h].num = 9; });
  st.robber = st.hexes.findIndex((h) => h.terrain === 'desert');
  B(st, v.id, 0);
  roll(st, 9);
  eq(E.handSize(st, 0), hs.length);
});
test('the robber blocks its hex: no production there for any owner, other hexes unaffected', () => {
  const st = preroll(blank());
  const [h, h2] = hexesWith(st, 5);
  const v = T(st).hexes[h].v[0], v2 = T(st).hexes[h2].v[3];
  B(st, v, 0); B(st, v, 0, 'city'); B(st, v2, 1);
  st.robber = h;
  roll(st, 5);
  eq(hand(st, 0), {});
  eq(hand(st, 1), { [CL.TERRAIN[st.hexes[h2].terrain].res]: 1 });
});
test('the desert produces nothing, and a rolled number with no settlement produces nothing', () => {
  const st = preroll(blank());
  const d = st.hexes.findIndex((h) => h.terrain === 'desert');
  B(st, T(st).hexes[d].v[0], 0);
  const sum = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12].find((n) => !T(st).verts[T(st).hexes[d].v[0]].hexes.some((h) => st.hexes[h].num === n));
  roll(st, sum);
  eq(E.handSize(st, 0), 0);
});
test('E.production reports the raw yield and E.pips the expected one, ignoring the bank', () => {
  const { st, vs, res } = prodSetup(8);
  B(st, vs[0], 0); B(st, vs[2], 0, 'city');
  eq(E.production(st, 8)[0][res], 3);
  ok(E.pips(st, 0)[res] >= 5 * 3);
});

console.log('bank shortage');
function shortage(bankLeft, owners) {
  const { st, vs, res } = prodSetup(2);
  owners.forEach(([p, type], i) => B(st, vs[i * 2], p, type));
  st.bank[res] = bankLeft;
  roll(st, 2);
  return { st, res };
}
test('bank cannot pay everyone: nobody gets that resource', () => {
  const { st } = shortage(1, [[0], [1]]);
  eq([E.handSize(st, 0), E.handSize(st, 1)], [0, 0]);
  const s2 = shortage(1, [[0, 'city'], [1]]);          // owed 3, bank has 1
  eq([E.handSize(s2.st, 0), E.handSize(s2.st, 1)], [0, 0]);
  const s3 = shortage(2, [[0, 'city'], [1]]);          // owed 3, bank has 2
  eq([E.handSize(s3.st, 0), E.handSize(s3.st, 1)], [0, 0]);
});
test('bank covers everyone exactly: all are paid and the bank hits zero', () => {
  const { st, res } = shortage(2, [[0], [1]]);
  eq([E.handSize(st, 0), E.handSize(st, 1), st.bank[res]], [1, 1, 0]);
});
test('bank shortage affecting only one player: that player takes what is left', () => {
  const { st, res } = shortage(1, [[0, 'city']]);
  eq([E.handSize(st, 0), st.bank[res]], [1, 0]);
  const s2 = shortage(2, [[0], [0]].map(() => [0]));
  eq(E.handSize(s2.st, 0), 2);
  const s3 = shortage(0, [[0]]);
  eq(E.handSize(s3.st, 0), 0);
  // two settlements of the same player count as one player being owed
  const { st: s4, vs } = prodSetup(2);
  B(s4, vs[0], 2); B(s4, vs[2], 2); B(s4, vs[4], 2);
  s4.bank[CL.TERRAIN[s4.hexes[hexesWith(s4, 2)[0]].terrain].res] = 2;
  roll(s4, 2);
  eq(E.handSize(s4, 2), 2);
});
test('a shortage of one resource does not stop other resources being paid', () => {
  const st = preroll(blank());
  const [h5a, h5b] = hexesWith(st, 5);
  const r1 = CL.TERRAIN[st.hexes[h5a].terrain].res, r2 = CL.TERRAIN[st.hexes[h5b].terrain].res;
  const va = T(st).hexes[h5a].v[0], vb = T(st).hexes[h5b].v[0];
  B(st, va, 0); B(st, va, 0); B(st, vb, 0);
  // player 1 on the same hex as player 0 so the shortage of r1 hits two players
  const other1 = T(st).hexes[h5a].v.find((x) => !adjacent(st, x, va) && x !== va && !adjacent(st, x, vb) && x !== vb);
  B(st, other1, 1);
  st.bank[r1] = 1;
  roll(st, 5);
  eq(st.players[0].hand[r1], 0);
  eq(st.players[1].hand[r1], 0);
  eq(st.players[0].hand[r2], 1);
});

// ================================================================== the seven and the robber
console.log('the seven and the robber');
test('rolling 7: nobody produces; players with 8+ cards discard half rounded down, 7 or fewer keep all', () => {
  const st = preroll(blank());
  const v = T(st).hexes[hexesWith(st, 2)[0]].v[0];
  B(st, v, 0);
  setHand(st, 0, { wood: 8 }); setHand(st, 1, { brick: 7 }); setHand(st, 2, { ore: 9, wool: 2 }); setHand(st, 3, { wheat: 3 });
  roll(st, 7);
  const d1 = E.decision(st);
  eq(d1, { type: 'discard', player: 0, count: 4 });
  eq(st.pending.map((d) => d.type + ':' + d.player + ':' + (d.count || '')), ['discard:0:4', 'discard:2:5', 'move_robber:0:']);
  eq(E.discardCount(st, 1), 0);
  eq(E.discardCount(st, 3), 0);
});
test('discard amounts: 8 -> 4, 9 -> 4, 10 -> 5, 11 -> 5, 15 -> 7', () => {
  const st = blank();
  for (const [n, d] of [[7, 0], [8, 4], [9, 4], [10, 5], [11, 5], [15, 7]]) {
    setHand(st, 0, { wood: n });
    eq(E.discardCount(st, 0), d, n + ' cards');
  }
});
test('discarding must be exactly the required number of cards you actually hold, and they return to the bank', () => {
  const st = preroll(blank());
  setHand(st, 1, { wood: 5, brick: 4 });
  roll(st, 7);
  eq(E.decision(st), { type: 'discard', player: 1, count: 4 });
  refuses(st, { t: 'discard', cards: { wood: 3 } }, 'too few');
  refuses(st, { t: 'discard', cards: { wood: 5 } }, 'too many');
  refuses(st, { t: 'discard', cards: { ore: 4 } }, 'not held');
  refuses(st, { t: 'discard', cards: { wood: -1, brick: 5 } }, 'negative');
  refuses(st, { t: 'discard', cards: { wood: 'x' } });
  refuses(st, { t: 'roll' });
  refuses(st, { t: 'end_turn' });
  E.apply(st, { t: 'discard', cards: { wood: 2, brick: 2 } });
  eq(hand(st, 1), { wood: 3, brick: 2 });
  eq([st.bank.wood, st.bank.brick], [19 - 3, 19 - 2]);
  eq(E.decision(st).type, 'move_robber');
});
test('after the discards the roller must move the robber: not onto its own hex, not onto the sea, desert allowed', () => {
  const st = preroll(blank());
  roll(st, 7);
  eq(E.decision(st), { type: 'move_robber', player: 0, reason: 'seven' });
  const here = st.robber;
  refuses(st, { t: 'move_robber', hex: here }, 'cannot stay');
  refuses(st, { t: 'move_robber', hex: st.hexes.findIndex((h) => h.terrain === 'sea') }, 'sea');
  refuses(st, { t: 'move_robber', hex: 99 });
  refuses(st, { t: 'move_robber', hex: 'a' });
  refuses(st, { t: 'end_turn' });
  refuses(st, { t: 'build_road', e: 0 });
  const away = E.robberHexes(st)[0];
  ok(!E.robberHexes(st).includes(here));
  E.apply(st, { t: 'move_robber', hex: away });
  eq(st.robber, away);
  eq(E.decision(st), { type: 'main', player: 0 });
});
test('the robber may return to the desert', () => {
  const st = preroll(blank());
  const desert = st.hexes.findIndex((h) => h.terrain === 'desert');
  st.robber = hexesWith(st, 6)[0];
  roll(st, 7);
  ok(E.robberHexes(st).includes(desert));
  E.apply(st, { t: 'move_robber', hex: desert });
  eq(st.robber, desert);
});
test('stealing: one random card from the single adjacent player who has cards; none if the victim is empty-handed', () => {
  const st = preroll(blank());
  const h = hexesWith(st, 6)[0];
  const v = T(st).hexes[h].v[0];
  B(st, v, 1);
  setHand(st, 1, { ore: 1 });
  setHand(st, 0, { wood: 1 });
  roll(st, 7);
  E.apply(st, { t: 'move_robber', hex: h });
  eq(hand(st, 0), { wood: 1, ore: 1 });
  eq(hand(st, 1), {});
  eq(E.decision(st).type, 'main');
  // empty-handed victim
  const s2 = preroll(blank());
  B(s2, v, 1);
  roll(s2, 7);
  E.apply(s2, { t: 'move_robber', hex: h });
  eq([E.handSize(s2, 0), E.handSize(s2, 1)], [0, 0]);
  eq(E.decision(s2).type, 'main');
  eq(E.robberVictims(s2, 0, h), []);
});
test('stealing from a random card: each kind of card in the victim hand can be taken', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    const st = preroll(blank({ seed }));
    const h = hexesWith(st, 6)[0];
    B(st, T(st).hexes[h].v[0], 1);
    setHand(st, 1, { wood: 1, brick: 1, ore: 1 });
    st.rng = seed * 101;
    roll(st, 7);
    E.apply(st, { t: 'move_robber', hex: h });
    eq(E.handSize(st, 1), 2);
    eq(E.handSize(st, 0), 1);
    seen.add(Object.keys(hand(st, 0))[0]);
  }
  eq(seen.size, 3);
});
test('with two or more adjacent victims the mover chooses; the choice is limited to players with cards and buildings there', () => {
  const st = preroll(blank());
  const h = hexesWith(st, 6)[0];
  const vs = T(st).hexes[h].v;
  B(st, vs[0], 1); B(st, vs[2], 2); B(st, vs[4], 3);
  setHand(st, 1, { wood: 2 }); setHand(st, 2, { brick: 2 }); setHand(st, 3, {});
  B(st, T(st).hexes[hexesWith(st, 2)[0]].v[0], 0);
  setHand(st, 0, { ore: 1 });
  roll(st, 7);
  E.apply(st, { t: 'move_robber', hex: h });
  eq(E.decision(st), { type: 'steal', player: 0, options: [1, 2] });
  refuses(st, { t: 'steal', target: 3 }, 'no cards');
  refuses(st, { t: 'steal', target: 0 }, 'yourself');
  refuses(st, { t: 'steal', target: 5 });
  E.apply(st, { t: 'steal', target: 2 });
  eq(hand(st, 0), { ore: 1, brick: 1 });
  eq(hand(st, 2), { brick: 1 });
  eq(hand(st, 1), { wood: 2 });
});
test('you never rob yourself, and players with no building on the hex are never victims', () => {
  const st = blank();
  const h = hexesWith(st, 6)[0];
  const vs = T(st).hexes[h].v;
  B(st, vs[0], 0); B(st, vs[2], 1);
  setHand(st, 0, { wood: 3 }); setHand(st, 1, { wood: 3 }); setHand(st, 2, { wood: 3 });
  eq(E.robberVictims(st, 0, h), [1]);
  eq(E.robberVictims(st, 1, h), [0]);
  eq(E.robberVictims(st, 2, h), [0, 1]);
  // a settlement one corner away that does not touch the hex is not a victim
  const away = T(st).verts.find((x) => !x.hexes.includes(h) && x.adj.some((u) => vs.includes(u)));
  B(st, away.id, 3); setHand(st, 3, { wood: 1 });
  eq(E.robberVictims(st, 0, h), [1]);
});
test('rolling 7 with hands under the limit goes straight to the robber; the roller keeps their turn', () => {
  const st = preroll(blank());
  roll(st, 7);
  eq(E.decision(st).type, 'move_robber');
  settle(st);
  eq([st.cur, st.phase], [0, 'main']);
  eq(E.decision(st), { type: 'main', player: 0 });
});
test('seven discards are asked in turn order starting with the roller', () => {
  const st = preroll(blank());
  st.cur = 2;
  for (let p = 0; p < 4; p++) setHand(st, p, { wood: 8 });
  roll(st, 7);
  eq(st.pending.filter((d) => d.type === 'discard').map((d) => d.player), [2, 3, 0, 1]);
});
test('knights: you must move the robber right away; a knight can steal like a 7', () => {
  const st = blank();
  st.players[0].dev = ['knight'];
  const h = hexesWith(st, 6)[0];
  B(st, T(st).hexes[h].v[1], 1);
  setHand(st, 1, { wool: 1 });
  E.apply(st, { t: 'play', card: 'knight' });
  eq(E.decision(st), { type: 'move_robber', player: 0, reason: 'knight' });
  refuses(st, { t: 'end_turn' });
  refuses(st, { t: 'move_robber', hex: st.robber });
  E.apply(st, { t: 'move_robber', hex: h });
  eq(hand(st, 0), { wool: 1 });
  eq(st.players[0].knights, 1);
  eq(st.players[0].played, ['knight']);
  eq(st.flags.devPlayed, true);
});

// ================================================================== development cards
console.log('development cards');
test('buying a card costs ore, wool and wheat and takes the top of the deck, kept hidden in your hand', () => {
  const st = blank();
  const top = st.devDeck[0];
  setHand(st, 0, { ore: 2, wool: 1, wheat: 1 });
  const n = st.devDeck.length;
  E.apply(st, { t: 'buy_dev' });
  eq(st.devDeck.length, n - 1);
  eq(hand(st, 0), { ore: 1 });
  if (top === 'victory_point') eq(st.players[0].vpCards, 1); else eq(st.players[0].devNew, [top]);
  eq(st.bank, { wood: 19, brick: 19, wool: 19, wheat: 19, ore: 18 });
  refuses(st, { t: 'buy_dev' }, 'cannot afford a second');
  setHand(st, 0, { ore: 1, wool: 1 });
  refuses(st, { t: 'buy_dev' }, 'no wheat');
});
test('cards come off the deck in order and cannot be bought once the deck is empty', () => {
  const st = blank();
  st.devDeck = ['knight', 'monopoly'];
  setHand(st, 0, { ore: 3, wool: 3, wheat: 3 });
  E.apply(st, { t: 'buy_dev' });
  E.apply(st, { t: 'buy_dev' });
  eq(st.players[0].devNew, ['knight', 'monopoly']);
  refuses(st, { t: 'buy_dev' }, 'empty deck');
  ok(!E.actions(st).some((a) => a.t === 'buy_dev'));
});
test('a card cannot be played on the turn it was bought, but can on the next', () => {
  const st = blank();
  st.devDeck.unshift('monopoly');
  setHand(st, 0, { ore: 1, wool: 1, wheat: 1 });
  E.apply(st, { t: 'buy_dev' });
  refuses(st, { t: 'play', card: 'monopoly', res: 'wood' }, 'just bought');
  eq(E.canPlay(st, 0, 'monopoly'), false);
  for (let i = 0; i < 4; i++) nextTurn(st);
  eq(st.cur, 0);
  eq(E.canPlay(st, 0, 'monopoly'), true);
  E.apply(st, { t: 'play', card: 'monopoly', res: 'wood' });
});
test('a second copy of a card held from before is playable even if one was bought this turn', () => {
  const st = blank();
  st.players[0].dev = ['knight']; st.players[0].devNew = ['knight'];
  eq(E.canPlay(st, 0, 'knight'), true);
  E.apply(st, { t: 'play', card: 'knight' });
  settle(st);
  eq(E.canPlay(st, 0, 'knight'), false, 'the other knight is new and the turn is used');
});
test('only one development card per turn (before or after the roll)', () => {
  const st = blank();
  st.players[0].dev = ['monopoly', 'year_of_plenty', 'knight'];
  E.apply(st, { t: 'play', card: 'monopoly', res: 'ore' });
  refuses(st, { t: 'play', card: 'year_of_plenty', res: ['wood', 'wood'] });
  refuses(st, { t: 'play', card: 'knight' });
  eq(E.playableCards(st, 0), []);
  E.apply(st, { t: 'end_turn' });
  eq(st.flags.devPlayed, false);
  const pre = preroll(blank());
  pre.players[0].dev = ['monopoly', 'knight'];
  E.apply(pre, { t: 'play', card: 'monopoly', res: 'ore' });
  eq(E.decision(pre).type, 'preroll');
  refuses(pre, { t: 'play', card: 'knight' });
  roll(pre, 4);
  refuses(pre, { t: 'play', card: 'knight' });
});
test('knight, road building, year of plenty and monopoly can be played before rolling; the roll still follows', () => {
  for (const card of ['knight', 'road_building', 'year_of_plenty', 'monopoly']) {
    const st = preroll(blank());
    B(st, landVerts(st)[0], 0);
    st.players[0].dev = [card];
    const a = { t: 'play', card };
    if (card === 'year_of_plenty') a.res = ['wood', 'brick'];
    if (card === 'monopoly') a.res = 'wood';
    E.apply(st, a);
    if (card === 'road_building') { eq(E.decision(st).type, 'free_road'); E.apply(st, { t: 'skip' }); }
    if (card === 'knight') settle(st);
    eq(E.decision(st), { type: 'preroll', player: 0 }, card);
    E.apply(st, { t: 'roll', fixed: [1, 1] });
    eq(st.phase, 'main');
  }
});
test('victory point cards are never played; you cannot play cards you do not hold or unknown ones', () => {
  const st = blank();
  st.players[0].vpCards = 2;
  refuses(st, { t: 'play', card: 'victory_point' });
  refuses(st, { t: 'play', card: 'knight' }, 'not held');
  refuses(st, { t: 'play', card: 'wizard' });
  refuses(st, { t: 'play' });
  eq(E.playableCards(st, 0), []);
});
test('victory point cards count at once: buying the tenth point on your turn wins on the spot', () => {
  const st = blank();
  makeVp(st, 0, 9);
  eq(vpOf(st, 0), 9);
  toTop(st, 'victory_point');
  setHand(st, 0, { ore: 1, wool: 1, wheat: 1 });
  E.apply(st, { t: 'buy_dev' });
  eq([st.phase, st.winner, E.vp(st, 0)], ['over', 0, 10]);
  eq(E.decision(st), { type: 'over', player: 0 });
  refuses(st, { t: 'end_turn' });
});
test('a victory point card below ten points just counts and stays hidden', () => {
  const st = blank();
  makeVp(st, 0, 8);
  toTop(st, 'victory_point');
  setHand(st, 0, { ore: 1, wool: 1, wheat: 1 });
  E.apply(st, { t: 'buy_dev' });
  eq([E.vp(st, 0), E.publicVp(st, 0), st.phase], [9, 8, 'main']);
  eq(E.vpBreakdown(st, 0).vpCards, 1);
});
test('Road Building: two free roads, no cost, following the road rules', () => {
  const st = blank();
  const c = chain(st, 3, new Set());
  B(st, c.verts[0], 0);
  st.players[0].dev = ['road_building'];
  E.apply(st, { t: 'play', card: 'road_building' });
  eq(E.decision(st), { type: 'free_road', player: 0, count: 2 });
  refuses(st, { t: 'place_road', e: c.edges[1] }, 'not connected yet');
  refuses(st, { t: 'end_turn' });
  refuses(st, { t: 'buy_dev' });
  E.apply(st, { t: 'place_road', e: c.edges[0] });
  eq(E.decision(st).count, 1);
  E.apply(st, { t: 'place_road', e: c.edges[1] });   // may build on the first free road
  eq(E.decision(st), { type: 'main', player: 0 });
  eq(hand(st, 0), {});
  eq(st.roads[c.edges[0]], 0); eq(st.roads[c.edges[1]], 0);
  eq(E.pieces(st, 0).roads, 13);
});
test('Road Building: you may place one road and skip the other', () => {
  const st = blank();
  const c = chain(st, 2, new Set());
  B(st, c.verts[0], 0);
  st.players[0].dev = ['road_building'];
  E.apply(st, { t: 'play', card: 'road_building' });
  E.apply(st, { t: 'place_road', e: c.edges[0] });
  E.apply(st, { t: 'skip' });
  eq(E.decision(st).type, 'main');
});
test('Road Building with only one road piece left or one open path: the single road is placed and the card is done', () => {
  const st = blank();
  const used = new Set();
  const long = lay(st, 0, 14, used);        // 1 road piece left
  B(st, long.verts[0], 0);
  st.players[0].dev = ['road_building'];
  E.apply(st, { t: 'play', card: 'road_building' });
  eq(E.decision(st).type, 'free_road');
  const spot = E.roadSpots(st, 0)[0];
  E.apply(st, { t: 'place_road', e: spot });
  eq(E.decision(st).type, 'main', 'no pieces left, no second road asked for');
  eq(E.pieces(st, 0).roads, 0);
});
test('Road Building with nowhere to build cannot be played and the card is kept', () => {
  const st = blank();
  st.players[0].dev = ['road_building'];          // no settlement or road at all
  eq(E.roadSpots(st, 0), []);
  eq(E.playOptions(st, 0, 'road_building'), []);
  refuses(st, { t: 'play', card: 'road_building' });
  eq(st.players[0].dev, ['road_building']);
  eq(st.flags.devPlayed, false);
  // and with no road pieces at all
  const st2 = blank();
  const long = lay(st2, 0, 15, new Set());
  st2.players[0].dev = ['road_building'];
  refuses(st2, { t: 'play', card: 'road_building' });
});
test('Road Building when the second road has no legal place is dropped automatically', () => {
  const st = blank();
  // a one-edge dead end: a settlement whose only land edges are used up after one road
  const v = T(st).verts.find((x) => E.vertexOk(st, x.id) && x.edges.filter((e) => E.roadEdgeOk(st, e)).length === 2).id;
  const es = T(st).verts[v].edges.filter((e) => E.roadEdgeOk(st, e));
  B(st, v, 0);
  // block everything one step further with rival roads so only the two first edges are open
  for (const e of es) { const w = other(st, e, v); for (const f of T(st).verts[w].edges) if (f !== e && E.roadEdgeOk(st, f)) st.roads[f] = 1; }
  es.forEach((e) => ok(st.roads[e] == null));
  st.players[0].dev = ['road_building'];
  E.apply(st, { t: 'play', card: 'road_building' });
  E.apply(st, { t: 'place_road', e: es[0] });
  eq(E.decision(st).count, 1);
  E.apply(st, { t: 'place_road', e: es[1] });
  eq(E.decision(st).type, 'main');
});
test('Year of Plenty: take any two cards from the bank, same or different, usable at once', () => {
  const st = blank();
  st.players[0].dev = ['year_of_plenty', 'year_of_plenty'];
  E.apply(st, { t: 'play', card: 'year_of_plenty', res: ['ore', 'ore'] });
  eq(hand(st, 0), { ore: 2 });
  eq(st.bank.ore, 17);
  E.apply(st, { t: 'end_turn' }); nextTurn(st); nextTurn(st); nextTurn(st); nextTurn(st);
  eq(st.cur, 0);
  E.apply(st, { t: 'play', card: 'year_of_plenty', res: ['wood', 'brick'] });
  eq(hand(st, 0), { wood: 1, brick: 1, ore: 2 });
});
test('Year of Plenty: needs two named resources the bank can supply; the card is kept if refused', () => {
  const st = blank();
  st.players[0].dev = ['year_of_plenty'];
  refuses(st, { t: 'play', card: 'year_of_plenty' });
  refuses(st, { t: 'play', card: 'year_of_plenty', res: ['wood'] });
  refuses(st, { t: 'play', card: 'year_of_plenty', res: ['wood', 'gold'] });
  refuses(st, { t: 'play', card: 'year_of_plenty', res: 'wood' });
  st.bank.wood = 1;
  refuses(st, { t: 'play', card: 'year_of_plenty', res: ['wood', 'wood'] }, 'bank has only one wood');
  eq(st.players[0].dev, ['year_of_plenty']);
  E.apply(st, { t: 'play', card: 'year_of_plenty', res: ['wood', 'brick'] });
  eq(st.bank.wood, 0);
});
test('Monopoly: name a resource, every other player hands over all of it; you keep your own', () => {
  const st = blank();
  st.players[0].dev = ['monopoly'];
  setHand(st, 0, { wood: 1, ore: 1 }); setHand(st, 1, { wood: 3, ore: 2 }); setHand(st, 2, { wood: 2 }); setHand(st, 3, { brick: 4 });
  E.apply(st, { t: 'play', card: 'monopoly', res: 'wood' });
  eq(hand(st, 0), { wood: 6, ore: 1 });
  eq(hand(st, 1), { ore: 2 });
  eq(hand(st, 2), {});
  eq(hand(st, 3), { brick: 4 });
  eq(st.players[0].played, ['monopoly']);
});
test('Monopoly on a resource nobody holds gives nothing; it needs a real resource name', () => {
  const st = blank();
  st.players[0].dev = ['monopoly'];
  refuses(st, { t: 'play', card: 'monopoly' });
  refuses(st, { t: 'play', card: 'monopoly', res: 'gold' });
  E.apply(st, { t: 'play', card: 'monopoly', res: 'wheat' });
  eq(E.handSize(st, 0), 0);
});
test('progress cards are removed from the game once played; knights stay face up', () => {
  const st = blank();
  st.players[0].dev = ['monopoly'];
  E.apply(st, { t: 'play', card: 'monopoly', res: 'wood' });
  eq([st.players[0].dev, st.players[0].played], [[], ['monopoly']]);
});

// ================================================================== Largest Army
console.log('Largest Army');
function playKnight(st, p) {
  st.cur = p; st.phase = 'main'; st.flags = { devPlayed: false, offers: 0, built: false };
  st.players[p].dev.push('knight');
  E.apply(st, { t: 'play', card: 'knight' });
  settle(st);
}
const knights = (st, p, n) => { st.players[p].knights = n; st.players[p].played = new Array(n).fill('knight'); };
test('Largest Army goes to the first player to play 3 knights, worth 2 points; 2 knights are not enough', () => {
  const st = blank();
  playKnight(st, 0); playKnight(st, 0);
  eq(st.largestArmy, null);
  eq(E.vp(st, 0), 0);
  playKnight(st, 0);
  eq(st.largestArmy, 0);
  eq(E.vpBreakdown(st, 0).army, 2);
  eq(E.vp(st, 0), 2);
});
test('Largest Army: a rival who only equals the holder does not take it; strictly more does', () => {
  const st = blank();
  knights(st, 1, 3); st.largestArmy = 1;
  knights(st, 0, 2);
  playKnight(st, 0);
  eq([st.players[0].knights, st.largestArmy], [3, 1], 'a tie changes nothing');
  playKnight(st, 0);
  eq([st.players[0].knights, st.largestArmy], [4, 0], 'one more takes it');
  eq([E.vp(st, 0), E.vp(st, 1)], [2, 0]);
  playKnight(st, 1);
  eq(st.largestArmy, 0, 'a tie again changes nothing');
  playKnight(st, 1);
  eq(st.largestArmy, 1);
});
test('knights count as played only when played: unplayed knights in hand do not count', () => {
  const st = blank();
  st.players[0].dev = ['knight', 'knight', 'knight', 'knight'];
  eq(st.largestArmy, null);
  eq(E.knightsPlayed(st, 0), 0);
  playKnight(st, 0);
  eq(E.knightsPlayed(st, 0), 1);
});
test('Largest Army can win the game on the spot', () => {
  const st = blank();
  makeVp(st, 0, 8);
  knights(st, 0, 2);
  st.players[0].dev = ['knight'];
  E.apply(st, { t: 'play', card: 'knight' });
  eq([st.phase, st.winner], ['over', 0]);
});

// ================================================================== Longest Road
console.log('Longest Road');
test('Longest Road: first to a continuous road of 5 takes it (2 points); 4 is not enough', () => {
  const st = blank();
  lay(st, 0, 4, new Set());
  refresh(st);
  eq([st.roadLen[0], st.longestRoad], [4, null]);
  extend(st, 0);
  refresh(st);
  eq([st.roadLen[0], st.longestRoad, E.vp(st, 0)], [5, 0, 2]);
  eq(E.vpBreakdown(st, 0).road, 2);
});
test('Longest Road: built by real build_road actions it is awarded the moment the fifth road is placed', () => {
  const st = blank();
  const c = chain(st, 5, new Set());
  B(st, c.verts[0], 0);
  setHand(st, 0, { wood: 5, brick: 5 });
  for (let i = 0; i < 4; i++) E.apply(st, { t: 'build_road', e: c.edges[i] });
  eq(st.longestRoad, null);
  E.apply(st, { t: 'build_road', e: c.edges[4] });
  eq(st.longestRoad, 0);
});
test('branches do not count: only the single longest chain', () => {
  const st = blank();
  const used = new Set();
  const c = lay(st, 0, 4, used);          // trunk of 4
  const mid = c.verts[2];
  const spur = T(st).verts[mid].edges.find((e) => st.roads[e] == null && E.roadEdgeOk(st, e) && !c.verts.includes(other(st, e, mid)));
  st.roads[spur] = 0;
  refresh(st);
  eq(E.roadLength(st, 0), 4);
  eq(st.longestRoad, null, '5 road pieces but only 4 in a row');
  const spur2 = T(st).verts[mid].edges.find((e) => st.roads[e] == null && E.roadEdgeOk(st, e) && !c.verts.includes(other(st, e, mid)));
  if (spur2 != null) { st.roads[spur2] = 0; refresh(st); eq(E.roadLength(st, 0), 4, 'a second branch changes nothing'); }
  const end = T(st).verts[c.verts[4]].edges.find((e) => st.roads[e] == null && E.roadEdgeOk(st, e) && !c.verts.includes(other(st, e, c.verts[4])));
  st.roads[end] = 0;
  refresh(st);
  eq(E.roadLength(st, 0), 5);
  eq(st.longestRoad, 0);
});
test('a closed loop around a hex counts every road in it', () => {
  const st = blank();
  const centre = hexesWith(st, 6).concat(hexesWith(st, 8)).find((h) => T(st).hexes[h].adj.length === 6);
  const edges = T(st).hexes[centre].e;
  edges.slice(0, 5).forEach((e) => { st.roads[e] = 0; });
  refresh(st);
  eq([E.roadLength(st, 0), st.longestRoad], [5, 0]);
  st.roads[edges[5]] = 0;
  refresh(st);
  eq(E.roadLength(st, 0), 6);
});
test('the Longest Road holder keeps it when a rival only ties; a longer road takes it (a four point swing)', () => {
  const st = blank();
  const used = new Set();
  lay(st, 0, 5, used);
  refresh(st);
  eq(st.longestRoad, 0, 'player 0 got there first');
  lay(st, 1, 5, used);
  refresh(st);
  eq([st.roadLen[0], st.roadLen[1], st.longestRoad], [5, 5, 0], 'a tie does not move the card');
  extend(st, 1);
  refresh(st);
  eq([st.roadLen[1], st.longestRoad], [6, 1]);
  eq([E.vp(st, 0), E.vp(st, 1)], [0, 2]);
  extend(st, 0);
  refresh(st);
  eq(st.longestRoad, 1, 'the new holder keeps it against a tie');
  extend(st, 0);
  refresh(st);
  eq([st.roadLen[0], st.longestRoad], [7, 0], 'and loses it to a longer road');
});
test('a rival settlement on an open corner of the road breaks it, and the card moves (Illustration I)', () => {
  const st = blank();
  const used = new Set();
  const a = lay(st, 0, 6, used);
  const b = lay(st, 1, 5, used);
  refresh(st);
  eq(st.longestRoad, 0);
  B(st, a.verts[3], 2);           // splits 6 into 3 + 3
  refresh(st);
  eq(st.roadLen[0], 3);
  eq(st.longestRoad, 1);
  eq([E.vp(st, 0), E.vp(st, 1)], [0, 2]);
});
test('a rival can really build a settlement in the middle of your road, if the distance rule and their own road allow it', () => {
  const st = blank();
  const used = new Set();
  const a = lay(st, 0, 5, used);
  // find a middle corner with a free third edge leading to a corner with another free edge
  let found = null;
  for (let i = 1; i < 4 && !found; i++) {
    const v = a.verts[i];
    for (const e1 of T(st).verts[v].edges) {
      if (st.roads[e1] != null || !E.roadEdgeOk(st, e1)) continue;
      const u = other(st, e1, v);
      if (a.verts.includes(u) || st.buildings[u]) continue;
      for (const e2 of T(st).verts[u].edges) {
        if (e2 === e1 || st.roads[e2] != null || !E.roadEdgeOk(st, e2)) continue;
        const s = other(st, e2, u);
        if (a.verts.includes(s) || a.verts.some((x) => adjacent(st, x, s)) || adjacent(st, s, v)) continue;
        found = { v, e1, u, e2, s };
        break;
      }
      if (found) break;
    }
  }
  ok(found, 'found a cutting position');
  refresh(st);
  eq(st.longestRoad, 0);
  B(st, found.s, 1);
  st.cur = 1;
  setHand(st, 1, { wood: 4, brick: 4, wool: 1, wheat: 1 });
  E.apply(st, { t: 'build_road', e: found.e2 });
  E.apply(st, { t: 'build_road', e: found.e1 });
  ok(E.settlementSpots(st, 1).includes(found.v), 'legal to settle in the middle of a rival road');
  E.apply(st, { t: 'build_settlement', v: found.v });
  eq(st.longestRoad, null, 'nobody has 5 in a row any more: the card is set aside');
  ok(st.roadLen[0] < 5);
});
test('own settlements do not break your road', () => {
  const st = blank();
  const a = lay(st, 0, 5, new Set());
  B(st, a.verts[2], 0);
  refresh(st);
  eq(st.roadLen[0], 5);
  eq(st.longestRoad, 0);
});
test('a rival settlement at the very end of a road does not shorten it', () => {
  const st = blank();
  const a = lay(st, 0, 5, new Set());
  B(st, a.verts[5], 1);
  refresh(st);
  eq(st.roadLen[0], 5);
  eq(st.longestRoad, 0);
});
test('holder broken but still tied for longest keeps the card', () => {
  const st = blank();
  const used = new Set();
  const a = lay(st, 0, 6, used);
  const b = lay(st, 1, 5, used);
  refresh(st);
  eq(st.longestRoad, 0);
  B(st, a.verts[1], 2);        // leaves 1 + 5
  refresh(st);
  eq([st.roadLen[0], st.roadLen[1]], [5, 5]);
  eq(st.longestRoad, 0);
});
test('holder broken and two others tie for the new longest: the card is set aside until one leads alone', () => {
  const st = blank();
  const used = new Set();
  const a = lay(st, 0, 6, used);
  const b = lay(st, 1, 5, used);
  const c = lay(st, 2, 5, used);
  refresh(st);
  eq(st.longestRoad, 0);
  B(st, a.verts[3], 3);
  refresh(st);
  eq(st.longestRoad, null);
  eq([E.vp(st, 0), E.vp(st, 1), E.vp(st, 2)], [0, 0, 0]);
  // player 1 extends to 6 and takes it
  const end = T(st).verts.filter((v) => v.edges.filter((e) => st.roads[e] === 1).length === 1).find((v) => v.edges.some((e) => st.roads[e] == null && E.roadEdgeOk(st, e)));
  st.roads[end.edges.find((e) => st.roads[e] == null && E.roadEdgeOk(st, e))] = 1;
  st.cur = 1;
  refresh(st);
  eq([st.roadLen[1], st.longestRoad], [6, 1]);
});
test('nobody holds Longest Road when no chain reaches 5; once someone does it is theirs again', () => {
  const st = blank();
  const used = new Set();
  const a = lay(st, 0, 5, used);
  refresh(st);
  eq(st.longestRoad, 0);
  B(st, a.verts[2], 1);
  refresh(st);
  eq([st.roadLen[0], st.longestRoad], [3, null]);
  const b = lay(st, 2, 5, used);
  st.cur = 2;
  refresh(st);
  eq(st.longestRoad, 2);
});
test('a set-aside card stays set aside while two players are tied at the top', () => {
  const st = blank();
  const used = new Set();
  lay(st, 0, 5, used); lay(st, 1, 5, used);
  st.longestRoad = null;            // set aside (as after a tie)
  refresh(st);
  eq(st.longestRoad, null, 'two players tie at 5: stays set aside');
});
test('road length matches an exhaustive search on random road networks', () => {
  const rng = { rng: 123 };
  for (let n = 0; n < 150; n++) {
    const st = blank({ seed: 1 + (n % 9) });
    const edges = T(st).edges.filter((e) => E.roadEdgeOk(st, e.id)).map((e) => e.id);
    BH.shuffle(rng, edges);
    const k = 3 + BH.randInt(rng, 16);
    edges.slice(0, k).forEach((e) => { st.roads[e] = BH.randInt(rng, 3) === 0 ? 1 : 0; });
    for (let i = 0; i < BH.randInt(rng, 4); i++) B(st, BH.randInt(rng, T(st).verts.length), 1);
    for (const p of [0, 1]) eq(E.roadLength(st, p), bruteRoad(st, p), 'network ' + n);
  }
});
function bruteRoad(st, p) {
  const topo = T(st);
  let best = 0;
  const used = new Set();
  const walk = (v, start) => {
    const b = st.buildings[v];
    if (!start && b && b.p !== p) return 0;
    let m = 0;
    for (const e of topo.verts[v].edges) {
      if (used.has(e) || st.roads[e] !== p) continue;
      used.add(e);
      m = Math.max(m, 1 + walk(other(st, e, v), false));
      used.delete(e);
    }
    return m;
  };
  for (const v of topo.verts) best = Math.max(best, walk(v.id, true));
  return best;
}

// ================================================================== winning
console.log('winning');
test('victory points: settlement 1, city 2, Longest Road 2, Largest Army 2, victory point card 1', () => {
  const st = blank();
  const vs = spread(st, 3);
  B(st, vs[0], 0); B(st, vs[1], 0, 'city'); B(st, vs[2], 0, 'city');
  st.players[0].vpCards = 2; st.largestArmy = 0; st.longestRoad = 0;
  eq(E.vpBreakdown(st, 0), { settlements: 1, cities: 4, vpCards: 2, army: 2, road: 2, total: 11 });
  eq(E.publicVp(st, 0), 9);
});
test('reaching 10 points on your own turn ends the game immediately (a city, here)', () => {
  const st = blank();
  const vs = spread(st, 6);
  vs.forEach((v, i) => B(st, v, 0, i < 3 ? 'city' : 'settlement'));
  const s = vs[5];
  eq(vpOf(st, 0), 9);
  setHand(st, 0, { wheat: 2, ore: 3 });
  E.apply(st, { t: 'build_city', v: s });
  eq([st.phase, st.winner], ['over', 0]);
  ok(st.log.some((l) => l.kind === 'win'));
  refuses(st, { t: 'end_turn' }, 'game over');
});
test('nine points is not a win', () => {
  const st = blank();
  makeVp(st, 0, 8);
  const v = spread(st, 1, st.buildings.map((b, i) => (b ? i : -1)).filter((i) => i >= 0))[0];
  const c = chain(st, 1, new Set(), v);
  st.roads[c.edges[0]] = 0;
  setHand(st, 0, { wood: 1, brick: 1, wool: 1, wheat: 1 });
  E.apply(st, { t: 'build_settlement', v });
  eq([st.phase, E.vp(st, 0)], ['main', 9]);
});
test('ten points reached during someone else\'s turn: you win when your own turn comes', () => {
  const st = blank();
  st.cur = 1;
  makeVp(st, 0, 10);
  setHand(st, 1, { wood: 1 });
  E.apply(st, { t: 'offer_trade', to: 2, give: { wood: 1 }, get: { brick: 1 } });
  E.apply(st, { t: 'respond', accept: false });
  eq(st.phase, 'main', 'game goes on while it is not your turn');
  eq(E.decision(st).player, 1);
  E.apply(st, { t: 'end_turn' });
  eq(st.cur, 2);
  eq(st.phase, 'preroll');
  E.apply(st, { t: 'roll', fixed: [1, 1] });
  E.apply(st, { t: 'end_turn' });
  E.apply(st, { t: 'roll', fixed: [1, 1] });
  eq(st.phase, 'main');
  E.apply(st, { t: 'end_turn' });
  eq([st.cur, st.phase, st.winner], [0, 'over', 0]);
});
test('Longest Road passing to a player on someone else\'s turn does not end the game until their turn', () => {
  const st = blank();
  st.cur = 1;
  makeVp(st, 2, 8);
  st.longestRoad = 2;
  eq(E.vp(st, 2), 10);
  setHand(st, 1, { wood: 1 });
  E.apply(st, { t: 'offer_trade', to: 3, give: { wood: 1 }, get: { brick: 1 } });
  E.apply(st, { t: 'respond', accept: false });
  eq(st.phase, 'main');
});
test('a custom target score is honoured', () => {
  const st = blank({ target: 5 });
  eq(st.target, 5);
  makeVp(st, 0, 5);
  setHand(st, 0, { wood: 1 });
  E.apply(st, { t: 'offer_trade', to: 1, give: { wood: 1 }, get: { brick: 1 } });
  eq(st.phase, 'over');
});
test('the winner reveals victory point cards in the final view', () => {
  const st = blank();
  st.players[1].vpCards = 2;
  st.phase = 'over'; st.winner = 0;
  const v = E.viewFor(st, 0);
  eq(v.players[1].vpCards, 2);
});

// ================================================================== trading
console.log('trading');
const portOf = (st, type) => st.ports.find((p) => p.type === type);
const portVert = (st, type) => T(st).edges[portOf(st, type).edge].a;
test('bank trade 4:1 needs no harbor and gives exactly one card', () => {
  const st = blank();
  setHand(st, 0, { ore: 5 });
  eq(E.tradeRatio(st, 0, 'ore'), 4);
  refuses(st, { t: 'bank_trade', give: 'wood', get: 'ore' }, 'no wood');
  E.apply(st, { t: 'bank_trade', give: 'ore', get: 'wheat' });
  eq(hand(st, 0), { ore: 1, wheat: 1 });
  eq([st.bank.ore, st.bank.wheat], [18, 18], '4 ore went back, 1 wheat came out (the bank held 14 ore after setHand)');
});
test('bank trade: nothing like for like, valid resources only, bank must have the card, enough cards in hand', () => {
  const st = blank();
  setHand(st, 0, { ore: 4 });
  refuses(st, { t: 'bank_trade', give: 'ore', get: 'ore' });
  refuses(st, { t: 'bank_trade', give: 'ore', get: 'gold' });
  refuses(st, { t: 'bank_trade', give: 'gold', get: 'ore' });
  refuses(st, { t: 'bank_trade', give: 'ore' });
  st.bank.wood = 0;
  refuses(st, { t: 'bank_trade', give: 'ore', get: 'wood' }, 'bank is out of wood');
  setHand(st, 0, { ore: 3 });
  refuses(st, { t: 'bank_trade', give: 'ore', get: 'brick' }, 'only 3');
});
test('a generic harbor (3:1): any resource at 3 to 1, via a settlement or a city on the harbor corner', () => {
  const st = blank();
  const v = portVert(st, 'any');
  B(st, v, 0);
  setHand(st, 0, { ore: 3, wood: 3 });
  eq(E.tradeRatio(st, 0, 'ore'), 3);
  E.apply(st, { t: 'bank_trade', give: 'ore', get: 'wheat' });
  E.apply(st, { t: 'bank_trade', give: 'wood', get: 'brick' });
  eq(hand(st, 0), { brick: 1, wheat: 1 });
  const st2 = blank();
  st2.buildings[v] = { p: 0, type: 'city' };
  eq(E.tradeRatio(st2, 0, 'wool'), 3);
});
test('both corners of a harbor edge work, a neighbouring corner does not, and a rival harbor is no use', () => {
  const st = blank();
  const e = T(st).edges[portOf(st, 'any').edge];
  B(st, e.b, 0);
  eq(E.tradeRatio(st, 0, 'ore'), 3);
  const st2 = blank();
  const inland = T(st2).verts[e.a].adj.find((u) => u !== e.b && E.vertexOk(st2, u));
  B(st2, inland, 0);
  eq(E.tradeRatio(st2, 0, 'ore'), 4);
  B(st2, e.a, 1);
  eq(E.tradeRatio(st2, 0, 'ore'), 4, 'a rival harbor does not help');
  eq(E.tradeRatio(st2, 1, 'ore'), 3);
});
test('a special harbor (2:1) applies to its own resource only; others stay at 4:1', () => {
  for (const r of RES) {
    const st = blank();
    B(st, portVert(st, r), 0);
    for (const x of RES) eq(E.tradeRatio(st, 0, x), x === r ? 2 : 4, r + ' harbor, trading ' + x);
    const h = { wood: 3 }; h[r] = 2;
    setHand(st, 0, h);
    const get = r === 'brick' ? 'wool' : 'brick';
    E.apply(st, { t: 'bank_trade', give: r, get });
    eq(st.players[0].hand[r], 0);
    eq(st.players[0].hand[get], 1);
    if (r !== 'wood') refuses(st, { t: 'bank_trade', give: 'wood', get: 'ore' }, 'wood only 3, harbor is for ' + r);
  }
});
test('a special harbor does not give 3:1 on other resources; with a generic harbor too, others get 3:1', () => {
  const st = blank();
  B(st, portVert(st, 'ore'), 0);
  eq(E.tradeRatio(st, 0, 'wood'), 4);
  const used = [portVert(st, 'ore')];
  const gen = st.ports.filter((p) => p.type === 'any').map((p) => T(st).edges[p.edge].a).find((v) => !used.some((u) => u === v || adjacent(st, u, v)));
  B(st, gen, 0);
  eq([E.tradeRatio(st, 0, 'ore'), E.tradeRatio(st, 0, 'wood')], [2, 3]);
  eq(E.ports(st, 0).ore, true);
  eq(E.ports(st, 0).any, true);
});
test('the 4:1 trade is always possible, even beside a harbor', () => {
  const st = blank();
  B(st, portVert(st, 'ore'), 0);
  setHand(st, 0, { wood: 4 });
  E.apply(st, { t: 'bank_trade', give: 'wood', get: 'ore' });
  eq(hand(st, 0), { ore: 1 });
});
test('you cannot trade before rolling, nor trade with the bank outside your turn decisions', () => {
  const st = preroll(blank());
  setHand(st, 0, { ore: 4, wood: 1 });
  refuses(st, { t: 'bank_trade', give: 'ore', get: 'wood' });
  refuses(st, { t: 'offer_trade', to: 1, give: { wood: 1 }, get: { ore: 1 } });
});
test('domestic offer to one player: accepted, cards swap; declined, nothing happens', () => {
  const st = blank();
  setHand(st, 0, { wood: 2 }); setHand(st, 1, { brick: 1 });
  E.apply(st, { t: 'offer_trade', to: 1, give: { wood: 1 }, get: { brick: 1 } });
  eq(E.decision(st).type, 'trade_response');
  eq([E.decision(st).player, E.decision(st).from], [1, 0]);
  refuses(st, { t: 'end_turn' });
  refuses(st, { t: 'bank_trade', give: 'wood', get: 'ore' });
  E.apply(st, { t: 'respond', accept: true });
  eq([hand(st, 0), hand(st, 1)], [{ wood: 1, brick: 1 }, { wood: 1 }]);
  eq(E.decision(st), { type: 'main', player: 0 });
  eq(st.lastTrade.accepted, true);
  const st2 = blank();
  setHand(st2, 0, { wood: 2 }); setHand(st2, 1, { brick: 1 });
  E.apply(st2, { t: 'offer_trade', to: 1, give: { wood: 1 }, get: { brick: 1 } });
  E.apply(st2, { t: 'respond', accept: false });
  eq([hand(st2, 0), hand(st2, 1)], [{ wood: 2 }, { brick: 1 }]);
  eq(E.decision(st2).type, 'main');
  eq(st2.trade, null);
});
test('offers may be for several cards and for several kinds', () => {
  const st = blank();
  setHand(st, 0, { wood: 2, brick: 1 }); setHand(st, 1, { ore: 2, wheat: 1 });
  E.apply(st, { t: 'offer_trade', to: 1, give: { wood: 2, brick: 1 }, get: { ore: 2, wheat: 1 } });
  E.apply(st, { t: 'respond', accept: true });
  eq([hand(st, 0), hand(st, 1)], [{ ore: 2, wheat: 1 }, { wood: 2, brick: 1 }]);
});
test('no like-for-like trades (2 wool for 1 wool), and no giving cards away', () => {
  const st = blank();
  setHand(st, 0, { wool: 3, wood: 1 }); setHand(st, 1, { wool: 3, brick: 1 });
  refuses(st, { t: 'offer_trade', to: 1, give: { wool: 2 }, get: { wool: 1 } });
  refuses(st, { t: 'offer_trade', to: 1, give: { wool: 2, wood: 1 }, get: { wool: 1 } }, 'overlap');
  refuses(st, { t: 'offer_trade', to: 1, give: { wool: 1 }, get: {} }, 'asking for nothing');
  refuses(st, { t: 'offer_trade', to: 1, give: {}, get: { brick: 1 } }, 'giving nothing');
  refuses(st, { t: 'offer_trade', to: 1, give: { wool: 0 }, get: { brick: 1 } });
  refuses(st, { t: 'offer_trade', to: 1, give: { wool: -1 }, get: { brick: 2 } });
  refuses(st, { t: 'offer_trade', to: 1, give: { wool: 0.5 }, get: { brick: 1 } });
  refuses(st, { t: 'offer_trade', to: 1, give: { gold: 1 }, get: { brick: 1 } });
});
test('you can offer only cards you hold, only to others, and to somebody', () => {
  const st = blank();
  setHand(st, 0, { wool: 1 });
  refuses(st, { t: 'offer_trade', to: 1, give: { wool: 2 }, get: { brick: 1 } }, 'not enough');
  refuses(st, { t: 'offer_trade', to: 0, give: { wool: 1 }, get: { brick: 1 } }, 'yourself');
  refuses(st, { t: 'offer_trade', to: 9, give: { wool: 1 }, get: { brick: 1 } });
  refuses(st, { t: 'offer_trade', to: [], give: { wool: 1 }, get: { brick: 1 } });
  refuses(st, { t: 'offer_trade', give: { wool: 1 }, get: { brick: 1 } });
  refuses(st, { t: 'offer_trade', to: 1, give: { wool: 1 } });
});
test('a player who has not got the asked-for cards cannot make the deal happen by accepting', () => {
  const st = blank();
  setHand(st, 0, { wood: 1 }); setHand(st, 1, {});
  E.apply(st, { t: 'offer_trade', to: 1, give: { wood: 1 }, get: { brick: 1 } });
  E.apply(st, { t: 'respond', accept: true });
  eq([hand(st, 0), hand(st, 1)], [{ wood: 1 }, {}]);
  eq(E.decision(st).type, 'main');
});
test('an offer to everyone: each rival is asked in turn order; a lone acceptance goes through at once', () => {
  const st = blank();
  st.cur = 1;
  setHand(st, 1, { wood: 1 }); setHand(st, 2, { brick: 1 }); setHand(st, 3, { brick: 1 }); setHand(st, 0, {});
  E.apply(st, { t: 'offer_trade', to: 'all', give: { wood: 1 }, get: { brick: 1 } });
  eq(st.pending.map((d) => d.player), [2, 3, 0]);
  E.apply(st, { t: 'respond', accept: false });
  E.apply(st, { t: 'respond', accept: true });
  E.apply(st, { t: 'respond', accept: false });
  eq([hand(st, 1), hand(st, 2), hand(st, 3)], [{ brick: 1 }, { brick: 1 }, { wood: 1 }]);
  eq(E.decision(st), { type: 'main', player: 1 });
});
test('an offer to everyone nobody takes just lapses', () => {
  const st = blank();
  setHand(st, 0, { wood: 1 });
  E.apply(st, { t: 'offer_trade', to: 'all', give: { wood: 1 }, get: { brick: 1 } });
  for (let i = 0; i < 3; i++) E.apply(st, { t: 'respond', accept: false });
  eq(E.decision(st).type, 'main');
  eq(hand(st, 0), { wood: 1 });
  eq(st.trade, null);
});
test('several players accept: the proposer chooses whom to trade with, or calls it off (trade_choose)', () => {
  const mk = () => {
    const st = blank();
    setHand(st, 0, { wood: 1 }); setHand(st, 1, { brick: 1 }); setHand(st, 2, { brick: 1 }); setHand(st, 3, { brick: 1 });
    E.apply(st, { t: 'offer_trade', to: 'all', give: { wood: 1 }, get: { brick: 1 } });
    E.apply(st, { t: 'respond', accept: true });
    E.apply(st, { t: 'respond', accept: false });
    E.apply(st, { t: 'respond', accept: true });
    return st;
  };
  let st = mk();
  const d = E.decision(st);
  eq([d.type, d.player], ['trade_choose', 0]);
  eq(d.options.map((o) => o.player), [1, 3]);
  refuses(st, { t: 'choose_trade', pick: 5 });
  refuses(st, { t: 'end_turn' });
  E.apply(st, { t: 'choose_trade', pick: 1 });
  eq([hand(st, 0), hand(st, 1), hand(st, 3)], [{ brick: 1 }, { brick: 1 }, { wood: 1 }]);
  eq(E.decision(st).type, 'main');
  st = mk();
  E.apply(st, { t: 'choose_trade', pick: -1 });
  eq([hand(st, 0), hand(st, 1), hand(st, 3)], [{ wood: 1 }, { brick: 1 }, { brick: 1 }]);
  eq(E.decision(st).type, 'main');
  st = mk();
  E.apply(st, { t: 'choose_trade' });
  eq(hand(st, 0), { wood: 1 }, 'no pick means the proposer calls it off');
});
test('there are no counter-offers: an asked player can only accept or decline', () => {
  const st = blank();
  setHand(st, 0, { wood: 2 }); setHand(st, 1, { brick: 1, ore: 1 });
  E.apply(st, { t: 'offer_trade', to: 1, give: { wood: 1 }, get: { brick: 1 } });
  refuses(st, { t: 'respond', accept: false, counter: { give: { wood: 2 }, get: { ore: 1 } } }, 'counter refused');
  refuses(st, { t: 'respond', accept: true, counter: { give: { wood: 1 }, get: { brick: 1 } } }, 'counter refused even with accept');
  refuses(st, { t: 'offer_trade', to: 2, give: { wood: 1 }, get: { brick: 1 } }, 'a response is awaited');
  refuses(st, { t: 'roll' });
  E.apply(st, { t: 'respond', accept: false });
  eq(E.decision(st).type, 'main', 'a decline ends the offer; the proposer may make a new one');
  E.apply(st, { t: 'offer_trade', to: 1, give: { wood: 2 }, get: { ore: 1 } });
  E.apply(st, { t: 'respond', accept: true });
  eq([hand(st, 0), hand(st, 1)], [{ ore: 1 }, { brick: 1, wood: 2 }]);
});
test('in an offer to everyone, every answer is collected; with several acceptances the proposer chooses', () => {
  const st = blank();
  setHand(st, 0, { wood: 2 }); setHand(st, 1, { brick: 1 }); setHand(st, 2, { brick: 1 }); setHand(st, 3, { ore: 1 });
  E.apply(st, { t: 'offer_trade', to: 'all', give: { wood: 1 }, get: { brick: 1 } });
  E.apply(st, { t: 'respond', accept: true });
  E.apply(st, { t: 'respond', accept: true });
  E.apply(st, { t: 'respond', accept: false });
  const d = E.decision(st);
  eq(d.type, 'trade_choose');
  eq(d.options, [{ player: 1, give: { wood: 1 }, get: { brick: 1 } }, { player: 2, give: { wood: 1 }, get: { brick: 1 } }]);
  E.apply(st, { t: 'choose_trade', pick: 1 });
  eq([hand(st, 0), hand(st, 1), hand(st, 2)], [{ wood: 1, brick: 1 }, { brick: 1 }, { wood: 1 }]);
  // a single acceptance among everyone goes straight through
  const st2 = blank();
  setHand(st2, 0, { wood: 1 }); setHand(st2, 2, { brick: 1 });
  E.apply(st2, { t: 'offer_trade', to: 'all', give: { wood: 1 }, get: { brick: 1 } });
  E.apply(st2, { t: 'respond', accept: false });
  E.apply(st2, { t: 'respond', accept: true });
  E.apply(st2, { t: 'respond', accept: false });
  eq([E.decision(st2).type, hand(st2, 0), hand(st2, 2)], ['main', { brick: 1 }, { wood: 1 }]);
});
test('offers to a chosen subset of players only ask those players', () => {
  const st = blank();
  setHand(st, 0, { wood: 1 });
  E.apply(st, { t: 'offer_trade', to: [3, 1], give: { wood: 1 }, get: { brick: 1 } });
  eq(st.pending.map((d) => d.player), [1, 3]);
});
test('players may only trade with the player whose turn it is: only the active player can open an offer', () => {
  const st = blank();
  setHand(st, 1, { wood: 1 });
  // nothing in the API lets player 1 propose: the only decision belongs to player 0
  eq(E.decision(st).player, 0);
  eq(E.canTrade(st, 1), false);
  eq(E.canTrade(st, 0), true);
  eq(E.canTrade(st, 2), false);
  E.apply(st, { t: 'end_turn' });
  eq([E.canTrade(st, 0), E.decision(st).type], [false, 'preroll'], 'player 0 can no longer trade');
});
test('every player gets the offers limit per turn', () => {
  const st = blank();
  setHand(st, 0, { wood: 1 });
  for (let i = 0; i < 24; i++) { E.apply(st, { t: 'offer_trade', to: 1, give: { wood: 1 }, get: { brick: 1 } }); E.apply(st, { t: 'respond', accept: false }); }
  refuses(st, { t: 'offer_trade', to: 1, give: { wood: 1 }, get: { brick: 1 } });
});
test('strict phases: trading ends once you build or buy; without it you may mix freely', () => {
  const mk = (strict) => {
    const st = blank({ strictPhases: strict });
    const c = chain(st, 2, new Set());
    B(st, c.verts[0], 0);
    setHand(st, 0, { wood: 2, brick: 1, ore: 4 });
    return { st, c };
  };
  const { st, c } = mk(true);
  eq(E.canTrade(st, 0), true);
  E.apply(st, { t: 'bank_trade', give: 'ore', get: 'brick' });
  E.apply(st, { t: 'offer_trade', to: 1, give: { wood: 1 }, get: { ore: 1 } });
  E.apply(st, { t: 'respond', accept: false });
  E.apply(st, { t: 'build_road', e: c.edges[0] });
  eq(E.canTrade(st, 0), false);
  refuses(st, { t: 'bank_trade', give: 'wood', get: 'ore' }, 'after building');
  refuses(st, { t: 'offer_trade', to: 1, give: { wood: 1 }, get: { ore: 1 } });
  ok(!E.actions(st).some((a) => a.t === 'bank_trade' || a.t === 'offer_trade'));
  ok(E.actions(st).some((a) => a.t === 'build_road'), 'building goes on');
  const loose = mk(false);
  E.apply(loose.st, { t: 'build_road', e: loose.c.edges[0] });
  E.apply(loose.st, { t: 'bank_trade', give: 'ore', get: 'wood' });
  eq(E.canTrade(loose.st, 0), true);
  // buying a development card also ends trading in strict mode
  const s3 = blank({ strictPhases: true });
  setHand(s3, 0, { ore: 5, wool: 1, wheat: 1 });
  E.apply(s3, { t: 'buy_dev' });
  refuses(s3, { t: 'bank_trade', give: 'ore', get: 'wood' });
  const s4 = blank({ strictPhases: true });
  s4.players[0].dev = ['monopoly'];
  E.apply(s4, { t: 'play', card: 'monopoly', res: 'wood' });
  eq(E.canTrade(s4, 0), true, 'playing a card is not building');
});

// ================================================================== hidden information
console.log('hidden information');
test('viewFor hides rival hands, dev cards, victory point cards and the deck order, but not your own', () => {
  const st = blank();
  setHand(st, 0, { wood: 2, ore: 1 }); setHand(st, 1, { brick: 3, wheat: 1 });
  st.players[0].dev = ['knight']; st.players[0].devNew = ['monopoly']; st.players[0].vpCards = 1;
  st.players[1].dev = ['year_of_plenty']; st.players[1].devNew = ['knight']; st.players[1].vpCards = 2;
  st.players[1].played = ['knight'];
  const before = snap(st);
  const v = E.viewFor(st, 0);
  eq(snap(st), before, 'original untouched');
  eq(v.players[0].hand, { wood: 2, brick: 0, wool: 0, wheat: 0, ore: 1 });
  eq(v.players[0].dev, ['knight']); eq(v.players[0].devNew, ['monopoly']); eq(v.players[0].vpCards, 1);
  eq(v.players[1].hand.hidden, 4);
  eq(RES.map((r) => v.players[1].hand[r]), [0, 0, 0, 0, 0]);
  eq(E.handSize(v, 1), 4);
  eq(v.players[1].dev, ['?', '?', '?'], 'dev cards + victory point cards, unnamed');
  eq(v.players[1].devNew, ['?']);
  eq(v.players[1].vpCards, 0);
  eq(v.players[1].played, ['knight'], 'played cards are public');
  ok(v.devDeck.every((c) => c === '?'));
  eq(v.devDeck.length, st.devDeck.length);
  ok(!('rng' in v) && !('seed' in v), 'no random generator state');
  eq(E.decision(v).type, 'main');
  eq(E.vp(v, 1), E.publicVp(st, 1), 'rival points seen from outside exclude hidden cards');
});
test('viewFor an onlooker (-1) hides everyone; and rival counts never leak through the log', () => {
  const st = blank();
  setHand(st, 1, { wood: 1 }); setHand(st, 2, { brick: 1 });
  B(st, T(st).hexes[hexesWith(st, 6)[0]].v[0], 1);
  st.cur = 0; setHand(st, 0, { ore: 1, wool: 1, wheat: 1 });
  st.devDeck.unshift('victory_point');
  E.apply(st, { t: 'buy_dev' });
  const v = E.viewFor(st, 2);
  const txt = JSON.stringify(v.log);
  ok(!/Victory Point/.test(txt) && !/victory_point/.test(txt), 'bought card not named for others');
  const own = JSON.stringify(E.viewFor(st, 0).log);
  ok(/Victory Point/.test(own), 'the buyer is told what they bought');
  const o = E.viewFor(st, -1);
  o.players.forEach((pl) => ok(pl.hand.hidden !== undefined));
});
test('a steal is shown to the two players concerned, others only see that a card was taken', () => {
  const st = preroll(blank());
  const h = hexesWith(st, 6)[0];
  B(st, T(st).hexes[h].v[0], 1);
  setHand(st, 1, { ore: 1 });
  roll(st, 7);
  E.apply(st, { t: 'move_robber', hex: h });
  const last = (p) => E.viewFor(st, p).log.filter((l) => l.kind === 'steal').pop().text;
  ok(/ore/.test(last(0)) && /ore/.test(last(1)));
  ok(!/ore/.test(last(2)));
});
test('discards are private to the discarding player', () => {
  const st = preroll(blank());
  setHand(st, 1, { wood: 8 });
  roll(st, 7);
  E.apply(st, { t: 'discard', cards: { wood: 4 } });
  const t = (p) => E.viewFor(st, p).log.filter((l) => l.kind === 'discard').pop().text;
  ok(/wood/i.test(t(1)));
  ok(!/wood/i.test(t(2)));
});

// ================================================================== queries / API sanity
console.log('queries');
test('E.actions only lists legal actions, and E.tryApply reports illegal ones without changing anything', () => {
  const st = blank();
  const c = chain(st, 2, new Set());
  B(st, c.verts[0], 0);
  setHand(st, 0, { wood: 2, brick: 2, wool: 1, wheat: 1, ore: 4 });
  for (const a of E.actions(st)) {
    const r = E.tryApply(E.clone(st, false), a);
    ok(r.ok, 'listed action ' + JSON.stringify(a) + ' fails: ' + r.error);
  }
  const before = snap(st);
  const r = E.tryApply(st, { t: 'build_city', v: 3 });
  eq(r.ok, false);
  ok(r.error.length > 3);
  eq(snap(st), before);
  eq(E.tryApply(st, { t: 'end_turn' }).ok, true);
});
test('failed actions never change the state, whatever the decision', () => {
  const st = preroll(blank());
  for (const a of [{ t: 'build_road', e: 0 }, { t: 'end_turn' }, { t: 'discard', cards: {} }, null, undefined, 5, {}, { t: 'bogus' }]) refuses(st, a);
});
test('E.apply on a finished game is refused', () => {
  const st = blank();
  st.phase = 'over'; st.winner = 0;
  throws(() => E.apply(st, { t: 'end_turn' }));
});
test('game state is plain JSON and survives a round trip', () => {
  const st = E.newGame({ seed: 21 });
  const st2 = JSON.parse(JSON.stringify(st));
  eq(runSetup(st).length, runSetup(st2).length);
  eq(snap(st), snap(st2));
});
test('same seed, same actions: the game replays identically', () => {
  const run = () => {
    const st = E.newGame({ seed: 99 });
    runSetup(st);
    const box = { rng: 5 };
    for (let i = 0; i < 300 && st.phase !== 'over'; i++) E.apply(st, E.randomAction(st, box));
    return snap(st);
  };
  eq(run(), run());
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
