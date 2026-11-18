// Saltwind Isles: scenario tests for the trickier rules. Each test builds a small position by hand
// and checks the engine's ruling. Usage: node test/classic/rules.js
const CL = require('./load.js');
const BH = globalThis.BH;
const E = CL.E;

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { failed++; console.log('FAIL  ' + name + '\n      ' + (err.stack || String(err)).split('\n').slice(0, 4).join('\n      ')); }
}
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || 'expected') + ': ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); };
const ok = (c, msg) => { if (!c) throw new Error(msg || 'assertion failed'); };
const throws = (fn, msg) => { let t = false; try { fn(); } catch (e) { if (!e.rule) throw e; t = true; } if (!t) throw new Error('expected a rule error: ' + (msg || '')); };

// ------------------------------------------------------------------ position helpers
// A blank mid-game position: player 0 to act in the main phase (already rolled), nothing built.
function blank(scenario, seed) {
  const st = E.newGame({ seed: seed || 7, first: 0, scenario: scenario || 'outer_isles' });
  st.phase = 'main'; st.turn = 10; st.cur = 0; st.dice = { a: 1, b: 2 };
  st.setup.i = st.setup.order.length; st.setup.stage = 'building';
  for (const pl of st.players) pl.homeIslands = E.homeIslandIds(st);
  return st;
}
const B = (st, v, p, type) => { st.buildings[v] = { p, type: type || 'settlement' }; };
const give = (st, p, cards) => { for (const k in cards) { st.players[p].hand[k] += cards[k]; st.bank[k] -= cards[k]; } };
const takeDev = (st, card) => { const i = st.devDeck.indexOf(card); ok(i >= 0, 'deck has ' + card); st.devDeck.splice(i, 1); return card; };
const land = (st, h) => E.isLand(st, h);
const sea = (st, h) => E.isSea(st, h);
const other = (topo, e, v) => (topo.edges[e].a === v ? topo.edges[e].b : topo.edges[e].a);

// roll a chosen total by searching for a generator state that produces it
function rollTo(st, sum) {
  for (let i = 1; i < 5000; i++) {
    const c = E.clone(st); c.log = [];
    c.rng = i * 7919;
    const a = 1 + BH.randInt(c, 6), b = 1 + BH.randInt(c, 6);
    if (a + b === sum) { st.rng = i * 7919; E.apply(st, { t: 'roll' }); return; }
  }
  throw new Error('could not roll ' + sum);
}
// a vertex touching exactly one land hex (of island `isl` if given) and two revealed sea hexes,
// away from the pirate, with every neighbour also clear of buildings
function coastVert(st, opts) {
  opts = opts || {};
  const topo = E.topo(st);
  for (const v of topo.verts) {
    if (v.hexes.length !== 3) continue;
    const L = v.hexes.filter((h) => land(st, h));
    const S = v.hexes.filter((h) => !st.hexes[h].hidden && st.hexes[h].terrain === 'sea');
    if (L.length !== 1 || S.length !== 2) continue;
    if (opts.island != null && st.hexes[L[0]].island !== opts.island) continue;
    if (v.hexes.includes(st.pirate)) continue;
    if (opts.skip && opts.skip.includes(v.id)) continue;
    if (st.buildings[v.id] || v.adj.some((u) => st.buildings[u])) continue;
    return v.id;
  }
  throw new Error('no coastal vertex');
}
// a line of `len` water edges leading out from v (each touching sea, none touching the pirate)
function waterPath(st, v, len, avoid) {
  const topo = E.topo(st);
  const verts = [v], edges = [];
  const okEdge = (e) => E.shipEdgeOk(st, e) && !topo.edges[e].hexes.includes(st.pirate) && st.roads[e] == null && st.ships[e] == null && !(avoid || []).includes(e);
  const walk = () => {
    if (edges.length === len) return true;
    const u = verts[verts.length - 1];
    for (const e of topo.verts[u].edges) {
      const w = other(topo, e, u);
      if (verts.includes(w) || !okEdge(e)) continue;
      if (st.buildings[w]) continue;
      verts.push(w); edges.push(e);
      if (walk()) return true;
      verts.pop(); edges.pop();
    }
    return false;
  };
  if (!walk()) throw new Error('no water path');
  return { verts, edges };
}
function landPath(st, v, len) {
  const topo = E.topo(st);
  const verts = [v], edges = [];
  const walk = () => {
    if (edges.length === len) return true;
    const u = verts[verts.length - 1];
    for (const e of topo.verts[u].edges) {
      const w = other(topo, e, u);
      if (verts.includes(w) || !E.roadEdgeOk(st, e) || st.roads[e] != null || st.ships[e] != null || st.buildings[w]) continue;
      verts.push(w); edges.push(e);
      if (walk()) return true;
      verts.pop(); edges.pop();
    }
    return false;
  };
  if (!walk()) throw new Error('no land path');
  return { verts, edges };
}
// brute-force longest route (every start vertex, no shortcuts) for cross-checking E.routeLength
function bruteRoute(st, p) {
  const topo = E.topo(st);
  let best = 0;
  const used = new Set();
  const walk = (v, via, start) => {
    const b = st.buildings[v];
    if (!start && b && b.p !== p) return 0;
    let m = 0;
    for (const e of topo.verts[v].edges) {
      if (used.has(e)) continue;
      const kind = st.roads[e] === p ? 'r' : st.ships[e] === p ? 's' : null;
      if (!kind || (via && via !== kind && !(b && b.p === p))) continue;
      used.add(e);
      m = Math.max(m, 1 + walk(other(topo, e, v), kind, false));
      used.delete(e);
    }
    return m;
  };
  for (const v of topo.verts) best = Math.max(best, walk(v.id, null, true));
  return best;
}

// ------------------------------------------------------------------ scenarios and boards
console.log('scenarios and boards');
test('four scenarios with ids, names, blurbs and targets', () => {
  eq(CL.SCENARIOS.map((s) => s.id), ['outer_isles', 'scattered', 'mist', 'random']);
  for (const s of CL.SCENARIOS) ok(s.name && s.blurb && s.target >= 10, s.id);
  eq(CL.devDeckList().length, 25);
});
test('boards fit 9 rows by 11 columns and generate fairly for many seeds', () => {
  for (const sc of CL.SCENARIOS) {
    for (let s = 1; s <= 25; s++) {
      const st = E.newGame({ seed: s, scenario: sc.id, board: { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true } });
      ok(st.layout.length <= 9 && st.layout.every((r) => r.length <= 11), sc.id + ' size');
      const rep = CL.boardFairnessReport(st);
      ok(rep.tiles && rep.numbers, sc.id + ' seed ' + s + ' unfair ' + JSON.stringify(rep));
      st.hexes.forEach((h) => { if (h.terrain === 'gold') ok(h.num !== 6 && h.num !== 8, 'gold on 6/8'); });
      const homes = st.islands.filter((I) => I.home);
      if (sc.setup === 'home') {
        eq(homes.length, 1, sc.id + ' one home island');
        const have = new Set(homes[0].hexes.map((h) => st.hexes[h].terrain));
        for (const t of ['forest', 'hills', 'pasture', 'fields', 'mountains']) ok(have.has(t), sc.id + ' home lacks ' + t);
      }
      // every port: one land hex (of a home island when there is one) and one open sea hex; no shared corners
      const topo = E.topo(st);
      const used = new Set();
      for (const port of st.ports) {
        const hs = topo.edges[port.edge].hexes;
        eq(hs.length, 2, 'port edge has two hexes');
        const L = hs.find((h) => land(st, h)), S = hs.find((h) => st.hexes[h].terrain === 'sea' && !st.hexes[h].hidden);
        ok(L != null && S != null, 'port touches land and sea');
        if (homes.length) ok(homes.some((I) => I.id === st.hexes[L].island), 'port on home coast');
        for (const v of [topo.edges[port.edge].a, topo.edges[port.edge].b]) { ok(!used.has(v), 'ports share a corner'); used.add(v); }
      }
      ok(st.pirate >= 0 && st.hexes[st.pirate].terrain === 'sea', 'pirate at sea');
      if (homes.length) ok(!topo.hexes[st.pirate].adj.some((h) => homes[0].hexes.includes(h)), 'pirate away from home');
      if (st.robber >= 0) eq(st.hexes[st.robber].terrain, 'desert');
    }
  }
});
test('outer isles: 19-hex home island, three outer isles with 10 land and 2 gold', () => {
  const st = E.newGame({ seed: 1, scenario: 'outer_isles' });
  const home = st.islands.find((I) => I.home);
  eq(home.hexes.length, 19);
  const outer = st.islands.filter((I) => !I.home);
  eq(outer.length, 3);
  eq(outer.reduce((n, I) => n + I.hexes.length, 0), 10);
  eq(st.hexes.filter((h) => h.terrain === 'gold').length, 2);
  ok(outer.every((I) => I.hexes.every((h) => st.hexes[h].terrain !== 'desert')), 'no desert out there');
  eq(st.ports.length, 9);
});
test('scattered isles: four 6-hex islands with every resource plus a gold islet', () => {
  const st = E.newGame({ seed: 1, scenario: 'scattered', board: { shuffleTiles: true } });
  const sizes = st.islands.map((I) => I.hexes.length).sort();
  eq(sizes, [3, 6, 6, 6, 6]);
  for (const I of st.islands.filter((x) => x.hexes.length === 6)) {
    const have = new Set(I.hexes.map((h) => st.hexes[h].terrain));
    for (const t of ['forest', 'hills', 'pasture', 'fields', 'mountains']) ok(have.has(t), 'island lacks ' + t);
  }
  ok(st.islands.every((I) => !I.home));
});
test('sea of mist: hidden band holds land, sea and gold', () => {
  const st = E.newGame({ seed: 1, scenario: 'mist' });
  const hidden = st.hexes.filter((h) => h.hidden);
  eq(hidden.length, st.fog.bag.length);
  ok(hidden.every((h) => h.terrain === 'sea' && h.island === -1), 'hidden hexes act as sea');
  ok(st.fog.bag.includes('gold') && st.fog.bag.includes('sea') && st.fog.bag.includes('forest'));
  const v = E.viewFor(st, 0);
  ok(v.fog.bag.every((x) => x === '?'), 'fog contents hidden from players');
});
test('random archipelago: 28-32 land, 3-5 outer islands, 2 gold on outer islands, seeded', () => {
  for (let s = 1; s <= 40; s++) {
    const st = E.newGame({ seed: s, scenario: 'random' });
    const landN = st.hexes.filter((h) => h.terrain !== 'sea').length;
    ok(landN >= 28 && landN <= 32, 'land ' + landN);
    const outer = st.islands.filter((I) => !I.home);
    ok(outer.length >= 3 && outer.length <= 5, 'outer islands ' + outer.length);
    const home = st.islands.find((I) => I.home);
    ok(home.hexes.length >= 16, 'home size');
    const golds = st.hexes.map((h, i) => i).filter((i) => st.hexes[i].terrain === 'gold');
    eq(golds.length, 2);
    ok(golds.every((h) => st.hexes[h].island !== home.id), 'gold on outer islands');
    ok(st.hexes[golds[0]].island !== st.hexes[golds[1]].island, 'gold on two different islands');
    const again = E.newGame({ seed: s, scenario: 'random' });
    eq(again.layout, st.layout, 'same seed, same chart');
  }
});
test('unshuffled boards use the house chart; each part shuffles on its own', () => {
  const a = E.newGame({ seed: 1, scenario: 'outer_isles' });
  const b = E.newGame({ seed: 99, scenario: 'outer_isles' });
  eq(a.hexes, b.hexes); eq(a.ports, b.ports);
  const c = E.newGame({ seed: 99, scenario: 'outer_isles', board: { shuffleNumbers: true } });
  eq(c.hexes.map((h) => h.terrain), a.hexes.map((h) => h.terrain), 'tiles stay put');
  ok(JSON.stringify(c.hexes.map((h) => h.num)) !== JSON.stringify(a.hexes.map((h) => h.num)), 'numbers moved');
  eq(c.ports, a.ports, 'ports stay put');
  const d = E.newGame({ seed: 99, scenario: 'outer_isles', board: { shufflePorts: true } });
  ok(JSON.stringify(d.ports) !== JSON.stringify(a.ports), 'ports moved');
  eq(d.hexes, a.hexes);
});
test('islands are separated by sea (no two islands touch)', () => {
  for (const sc of CL.SCENARIOS) {
    const st = E.newGame({ seed: 3, scenario: sc.id });
    const topo = E.topo(st);
    st.hexes.forEach((h, i) => {
      if (h.island < 0) return;
      for (const j of topo.hexes[i].adj) if (st.hexes[j].island >= 0) eq(st.hexes[j].island, h.island, sc.id + ' islands touch');
    });
  }
});

// ------------------------------------------------------------------ setup
console.log('setup');
test('setup on the home island only; road or ship; second settlement pays and gold asks for a pick', () => {
  const st = E.newGame({ seed: 4, first: 0, scenario: 'outer_isles' });
  const topo = E.topo(st);
  const home = st.islands.find((I) => I.home).id;
  const outerV = topo.verts.find((v) => v.hexes.some((h) => land(st, h) && st.hexes[h].island !== home)).id;
  throws(() => E.apply(st, { t: 'place_building', v: outerV }), 'outer island in setup');
  ok(E.setupSpots(st).every((v) => E.vertexIslands(st, v).includes(home)));
  const cv = coastVert(st, { island: home });
  E.apply(st, { t: 'place_building', v: cv });
  eq(E.decision(st).type, 'setup_route');
  const spots = E.setupRouteSpots(st);
  ok(spots.roads.length >= 1 && spots.ships.length >= 1, 'coastal settlement may start a road or a ship');
  const pure = topo.verts[cv].edges.find((e) => topo.edges[e].hexes.every((h) => sea(st, h)));
  throws(() => E.apply(st, { t: 'place_road', e: pure }), 'road on open water');
  E.apply(st, { t: 'place_ship', e: pure });
  eq(st.ships[pure], 0);
  eq(st.players[0].homeIslands, [home]);
  // finish round one and get to player 0's second settlement: put it next to a gold field
  while (E.decision(st).player !== 0 || E.decision(st).type !== 'setup_building') E.apply(st, E.actions(st)[0]);
  eq(E.decision(st).round, 2);
  // turn an empty home vertex's hexes into gold + forest to check the payout
  const v2 = E.setupSpots(st).find((v) => topo.verts[v].hexes.filter((h) => land(st, h)).length === 3);
  const hs = topo.verts[v2].hexes;
  st.hexes[hs[0]].terrain = 'gold'; st.hexes[hs[1]].terrain = 'forest'; st.hexes[hs[2]].terrain = 'desert';
  E.apply(st, { t: 'place_building', v: v2 });
  eq(st.players[0].hand.wood, 1);
  const d = E.decision(st);
  eq([d.type, d.count, d.reason], ['gold_pick', 1, 'setup']);
  throws(() => E.apply(st, { t: 'gold', cards: { ore: 2 } }), 'too many');
  E.apply(st, { t: 'gold', cards: { ore: 1 } });
  eq(st.players[0].hand.ore, 1);
  eq(E.decision(st).type, 'setup_route');
});
test('scattered isles: setup anywhere; opening islands become home islands', () => {
  const st = E.newGame({ seed: 4, first: 0, scenario: 'scattered' });
  const all = new Set();
  for (const v of E.setupSpots(st)) for (const id of E.vertexIslands(st, v)) all.add(id);
  eq(all.size, st.islands.length, 'every island is open for setup');
  while (st.phase === 'setup') E.apply(st, E.randomAction(st, { rng: 5 }));
  for (const pl of st.players) {
    const mine = [];
    st.buildings.forEach((b, v) => { if (b && b.p === pl.id) for (const id of E.vertexIslands(st, v)) if (!mine.includes(id)) mine.push(id); });
    eq(pl.homeIslands.slice().sort(), mine.sort());
  }
});

// ------------------------------------------------------------------ edges
console.log('roads and ships');
test('roads need land, ships need water, a coast edge holds one or the other', () => {
  const st = blank();
  const topo = E.topo(st);
  const v = coastVert(st);
  B(st, v, 0);
  give(st, 0, { wood: 5, brick: 5, wool: 5 });
  const coast = topo.verts[v].edges.filter((e) => topo.edges[e].hexes.some((h) => land(st, h)));
  const water = topo.verts[v].edges.find((e) => topo.edges[e].hexes.every((h) => sea(st, h)));
  eq(coast.length, 2);
  ok(!E.roadSpots(st, 0).includes(water), 'no road on open water');
  ok(E.shipSpots(st, 0).includes(water));
  E.apply(st, { t: 'build_road', e: coast[0] });
  ok(!E.shipSpots(st, 0).includes(coast[0]), 'coast edge already has a road');
  throws(() => E.apply(st, { t: 'build_ship', e: coast[0] }));
  E.apply(st, { t: 'build_ship', e: coast[1] });
  throws(() => E.apply(st, { t: 'build_road', e: coast[1] }));
  // an inland edge (land on both sides) never takes a ship
  const inland = topo.edges.find((e) => e.hexes.length === 2 && e.hexes.every((h) => land(st, h)));
  ok(!E.shipEdgeOk(st, inland.id) && E.roadEdgeOk(st, inland.id));
  // the outer frame edge of a sea hex is fine for ships
  const frame = topo.edges.find((e) => e.hexes.length === 1 && sea(st, e.hexes[0]));
  ok(E.shipEdgeOk(st, frame.id) && !E.roadEdgeOk(st, frame.id));
});
test('roads and ships join only at your own building', () => {
  const st = blank();
  const topo = E.topo(st);
  const v = coastVert(st);
  const u = topo.verts[v].adj.find((w) => topo.verts[w].hexes.some((h) => land(st, h)) && topo.edges[topo.edgeBetween(v, w)].hexes.some((h) => land(st, h)));
  const cEdge = topo.edgeBetween(v, u);
  const water = topo.verts[v].edges.find((e) => topo.edges[e].hexes.every((h) => sea(st, h)));
  // settlement at u, road u-v: the road ends at v with no building -> no ship from v
  B(st, u, 0);
  st.roads[cEdge] = 0;
  give(st, 0, { wood: 2, wool: 2, brick: 2 });
  ok(!E.shipSpots(st, 0).includes(water), 'ship cannot hang off a road end');
  throws(() => E.apply(st, { t: 'build_ship', e: water }));
  // likewise a ship on a coast edge cannot be continued by a road at its empty far end
  const st2 = blank();
  const v0 = coastVert(st2);
  const coastE = topo.verts[v0].edges.find((e) => E.roadEdgeOk(st2, e) && E.shipEdgeOk(st2, e));
  const v1 = other(topo, coastE, v0);
  B(st2, v0, 0);
  st2.ships[coastE] = 0;
  const roadOff = topo.verts[v1].edges.filter((e) => e !== coastE && E.roadEdgeOk(st2, e));
  ok(roadOff.length > 0, 'the far end touches land');
  for (const e of roadOff) ok(!E.roadSpots(st2, 0).includes(e), 'road off a ship end');
  for (const e of roadOff) if (E.shipEdgeOk(st2, e)) ok(E.shipSpots(st2, 0).includes(e), 'but a ship may continue');
  // with a settlement at v, both work
  const st3 = blank();
  B(st3, v, 0);
  ok(E.shipSpots(st3, 0).includes(water) && E.roadSpots(st3, 0).includes(cEdge));
});
test('a rival building cuts road connection and the trade route', () => {
  const st = blank();
  const topo = E.topo(st);
  const home = st.islands.find((I) => I.home);
  const start = topo.verts.find((v) => v.hexes.length === 3 && v.hexes.every((h) => home.hexes.includes(h))).id;
  B(st, start, 0);
  const path = landPath(st, start, 6);
  for (const e of path.edges) st.roads[e] = 0;
  eq(E.routeLength(st, 0), 6);
  // rival settlement in the middle of the line (spaced from player 0's)
  const mid = path.verts[3];
  B(st, mid, 1);
  eq(E.routeLength(st, 0), 3);
  // roads beyond the rival building no longer count as connected for new roads from that vertex
  const beyond = topo.verts[mid].edges.filter((e) => !path.edges.includes(e) && E.roadEdgeOk(st, e) && st.roads[e] == null && st.ships[e] == null);
  for (const e of beyond) {
    const far = other(topo, e, mid);
    const fed = topo.verts[far].edges.some((x) => x !== e && st.roads[x] === 0);
    if (!fed) ok(!E.roadSpots(st, 0).includes(e), 'cannot build through a rival settlement');
  }
});
test('the trade route mixes roads and ships only through own buildings', () => {
  const st = blank();
  const topo = E.topo(st);
  const v = coastVert(st);
  const water = waterPath(st, v, 3);
  const u = topo.verts[v].adj.find((w) => !water.verts.includes(w) && topo.verts[w].hexes.some((h) => land(st, h)));
  const r1 = topo.edgeBetween(v, u);
  st.roads[r1] = 0;
  const lp = landPath(st, u, 2);
  for (const e of lp.edges) st.roads[e] = 0;
  for (const e of water.edges) st.ships[e] = 0;
  // 3 roads, 3 ships, meeting at v with no building: they do not chain
  eq(E.routeLength(st, 0), 3);
  B(st, v, 0);
  eq(E.routeLength(st, 0), 6);
  B(st, v, 1);
  eq(E.routeLength(st, 0), 3, 'rival building at the junction');
});
test('route length shortcut agrees with brute force on random positions', () => {
  for (let g = 0; g < 12; g++) {
    const st = E.newGame({ seed: 300 + g, scenario: CL.SCENARIOS[g % 4].id, board: { shuffleTiles: true } });
    const box = { rng: g + 1 };
    let checks = 0;
    for (let n = 0; n < 2500 && st.phase !== 'over'; n++) {
      let a = E.randomAction(st, box);
      if (a.t === 'end_turn' && BH.rand(box) < 0.9) a = E.randomAction(st, box);
      E.apply(st, a);
      if (/build|place|move_ship/.test(a.t)) {
        for (const pl of st.players) eq(E.routeLength(st, pl.id), bruteRoute(st, pl.id), 'route of ' + pl.id);
        checks++;
      }
    }
    ok(checks > 10, 'enough checks');
  }
});

// ------------------------------------------------------------------ moving ships
console.log('moving ships');
function shipLine(st, len) {
  const v = coastVert(st);
  const w = waterPath(st, v, len);
  B(st, v, 0);
  for (const e of w.edges) st.ships[e] = 0;
  return w;
}
test('only the open end of a ship line moves, once per turn, never one built this turn', () => {
  const st = blank();
  const w = shipLine(st, 3);
  const last = w.edges[2];
  eq(E.movableShips(st, 0), [last], 'only the far end is open');
  const targets = E.shipMoveTargets(st, 0, last);
  ok(targets.length > 0 && !targets.includes(last), 'targets exclude its own edge');
  throws(() => E.apply(st, { t: 'move_ship', from: w.edges[1], to: targets[0] }), 'middle ship');
  // every target must be connected with the moved ship gone
  const clone = E.clone(st); clone.ships[last] = null;
  for (const t of targets) ok(E.shipSpots(clone, 0).includes(t) || E.pieces(clone, 0).ships <= 0);
  E.apply(st, { t: 'move_ship', from: last, to: targets[0] });
  eq(st.ships[last], null); eq(st.ships[targets[0]], 0);
  eq(E.movableShips(st, 0), [], 'one move per turn');
  E.apply(st, { t: 'end_turn' });
  // a ship built this turn stays put
  const st2 = blank();
  const w2 = shipLine(st2, 1);
  give(st2, 0, { wood: 1, wool: 1 });
  const next = E.shipSpots(st2, 0).find((e) => topoHas(st2, e, w2.verts[1]));
  E.apply(st2, { t: 'build_ship', e: next });
  ok(!E.movableShips(st2, 0).includes(next), 'fresh ship cannot move');
  ok(E.movableShips(st2, 0).length === 0, 'old ship is no longer at an open end');
  // and moving is a main-phase action: not before the roll
  const st3 = blank(); shipLine(st3, 2); st3.phase = 'preroll';
  eq(E.movableShips(st3, 0), []);
});
function topoHas(st, e, v) { const ed = E.topo(st).edges[e]; return ed.a === v || ed.b === v; }
test('a ship ending at your own settlement is not at an open end; a single ship between two of your settlements is fixed', () => {
  const st = blank();
  const w = shipLine(st, 1);
  // the far end has nothing: movable
  eq(E.movableShips(st, 0), [w.edges[0]]);
  st.buildings[w.verts[1]] = { p: 0, type: 'settlement' };
  eq(E.movableShips(st, 0), [], 'both ends anchored');
});
test('the pirate blocks building, moving from and moving to its edges', () => {
  const st = blank();
  const topo = E.topo(st);
  const w = shipLine(st, 2);
  const last = w.edges[1];
  const ph = topo.edges[last].hexes.find((h) => sea(st, h) && h !== st.pirate);
  st.pirate = ph;
  ok(!E.movableShips(st, 0).includes(last), 'ship beside the pirate is stuck');
  for (const e of topo.hexes[ph].e) ok(!E.shipSpots(st, 0).includes(e), 'no new ship beside the pirate');
  // put the pirate somewhere else and check targets avoid it
  const st2 = blank();
  const w2 = shipLine(st2, 2);
  const tg = E.shipMoveTargets(st2, 0, w2.edges[1]);
  const hexNear = E.topo(st2).edges[tg[0]].hexes.find((h) => sea(st2, h) && !E.topo(st2).edges[w2.edges[1]].hexes.includes(h));
  if (hexNear != null) {
    st2.pirate = hexNear;
    for (const e of E.topo(st2).hexes[hexNear].e) ok(!E.shipMoveTargets(st2, 0, w2.edges[1]).includes(e), 'cannot move next to the pirate');
  }
});

// ------------------------------------------------------------------ robber and pirate
console.log('robber, pirate and sevens');
test('a 7 makes big hands discard half, then the roller moves the robber or the pirate', () => {
  const st = blank();
  st.phase = 'preroll'; st.dice = null;
  give(st, 1, { wheat: 9 }); give(st, 2, { ore: 7 }); give(st, 0, { wood: 8 });
  rollTo(st, 7);
  let d = E.decision(st);
  eq([d.type, d.player, d.count], ['discard', 0, 4]);
  E.apply(st, { t: 'discard', cards: { wood: 4 } });
  d = E.decision(st);
  eq([d.type, d.player, d.count], ['discard', 1, 4]);
  throws(() => E.apply(st, { t: 'discard', cards: { wheat: 3 } }), 'wrong count');
  E.apply(st, { t: 'discard', cards: { wheat: 4 } });
  d = E.decision(st);
  eq([d.type, d.player, d.reason], ['move_thief', 0, 'seven']);
  throws(() => E.apply(st, { t: 'move_robber', hex: st.robber }), 'same hex');
  throws(() => E.apply(st, { t: 'move_pirate', hex: st.pirate }), 'same hex');
  const landHex = E.robberHexes(st)[0];
  ok(E.isLand(st, landHex));
  ok(E.pirateHexes(st).every((h) => st.hexes[h].terrain === 'sea'));
  throws(() => E.apply(st, { t: 'move_pirate', hex: landHex }), 'pirate on land');
  eq(st.players[2].hand.ore, 7, 'seven cards is safe');
});
test('pirate robs players with a ship beside it; robber robs players with a building', () => {
  const st = blank();
  const topo = E.topo(st);
  const w = shipLine(st, 2);
  // player 1 owns the line instead; player 2 owns a ship on another edge of the same hex
  for (const e of w.edges) st.ships[e] = 1;
  st.buildings[w.verts[0]].p = 1;
  const hx = topo.edges[w.edges[1]].hexes.find((h) => sea(st, h) && h !== st.pirate);
  const e2 = topo.hexes[hx].e.find((e) => st.ships[e] == null && !w.edges.includes(e));
  st.ships[e2] = 2;
  give(st, 1, { ore: 1 }); give(st, 2, { wool: 1 }); give(st, 3, { wheat: 3 });
  eq(E.pirateVictims(st, 0, hx), [1, 2]);
  st.pending.push({ type: 'move_thief', player: 0, reason: 'knight' });
  E.apply(st, { t: 'move_pirate', hex: hx });
  const d = E.decision(st);
  eq([d.type, d.via, d.options], ['steal', 'pirate', [1, 2]]);
  E.apply(st, { t: 'steal', target: 2 });
  eq(st.players[0].hand.wool, 1);
  // robber: building owners only, not ship owners
  const h = st.islands.find((I) => I.home).hexes.find((x) => x !== st.robber);
  B(st, topo.hexes[h].v[0], 3);
  eq(E.robberVictims(st, 0, h), [3]);
  st.pending.push({ type: 'move_thief', player: 0, reason: 'knight' });
  E.apply(st, { t: 'move_robber', hex: h });
  eq(E.handSize(st, 0), 2, 'single victim robbed at once');
});
test('the robber silences its hex; the pirate does not stop production', () => {
  const st = blank();
  const topo = E.topo(st);
  const h = st.hexes.findIndex((x, i) => x.terrain === 'fields' && x.num && st.islands.find((I) => I.home).hexes.includes(i));
  st.hexes.forEach((x, i) => { if (i !== h && x.num === st.hexes[h].num) x.num = 0; });
  B(st, topo.hexes[h].v[0], 1, 'city');
  st.robber = h; st.phase = 'preroll';
  rollTo(st, st.hexes[h].num);
  eq(E.handSize(st, 1), 0);
  E.apply(st, { t: 'end_turn' });
  st.robber = -1;
  st.pirate = topo.hexes[h].adj.find((x) => st.hexes[x].terrain === 'sea') ?? st.pirate;
  rollTo(st, st.hexes[h].num);
  eq(st.players[1].hand.wheat, 2, 'city pays two');
});

// ------------------------------------------------------------------ production
console.log('production');
test('gold fields ask owners to pick resources, in turn order from the roller', () => {
  const st = blank();
  const topo = E.topo(st);
  const g = st.hexes.findIndex((x) => x.terrain === 'gold');
  st.hexes.forEach((x, i) => { if (i !== g && x.num === st.hexes[g].num) x.num = 0; });
  const vs = topo.hexes[g].v;
  B(st, vs[0], 3, 'city'); B(st, vs[3], 1);
  st.phase = 'preroll';
  rollTo(st, st.hexes[g].num);
  let d = E.decision(st);
  eq([d.type, d.player, d.count, d.reason], ['gold_pick', 1, 1, 'production']);
  E.apply(st, { t: 'gold', cards: { brick: 1 } });
  d = E.decision(st);
  eq([d.type, d.player, d.count], ['gold_pick', 3, 2]);
  st.bank.ore = 1; st.players[0].hand.ore += 18;
  throws(() => E.apply(st, { t: 'gold', cards: { ore: 2 } }), 'bank only has 1 ore');
  E.apply(st, { t: 'gold', cards: { ore: 1, wool: 1 } });
  eq(st.players[3].hand, { wood: 0, brick: 0, wool: 1, wheat: 0, ore: 1 });
  eq(E.decision(st).type, 'main');
});
test('bank shortage: nobody gets a short resource if several are owed it; a lone taker gets the rest', () => {
  const st = blank();
  const topo = E.topo(st);
  const h = st.hexes.findIndex((x) => x.terrain === 'forest' && x.num);
  st.hexes.forEach((x, i) => { if (i !== h && x.num === st.hexes[h].num) x.num = 0; });
  B(st, topo.hexes[h].v[0], 1, 'city'); B(st, topo.hexes[h].v[3], 2, 'city');
  st.bank.wood = 3; st.players[0].hand.wood = 16;
  st.phase = 'preroll';
  rollTo(st, st.hexes[h].num);
  eq([st.players[1].hand.wood, st.players[2].hand.wood, st.bank.wood], [0, 0, 3]);
  E.apply(st, { t: 'end_turn' });
  st.buildings[topo.hexes[h].v[3]] = null;
  rollTo(st, st.hexes[h].num);
  eq([st.players[1].hand.wood, st.bank.wood], [2, 1]);
  st.bank.wood = 1; st.players[0].hand.wood = 16; st.players[1].hand.wood = 2;
  E.apply(st, { t: 'end_turn' });
  rollTo(st, st.hexes[h].num);
  eq([st.players[1].hand.wood, st.bank.wood], [3, 0], 'lone taker gets what is left');
});

// ------------------------------------------------------------------ islands and fog
console.log('islands and fog');
test('island bonus: once per island per player, never for a home island', () => {
  const st = blank();
  const topo = E.topo(st);
  const outer = st.islands.filter((I) => !I.home);
  const I = outer[0];
  // reach the outer island by ships placed directly, then settle with a build action
  const target = topo.verts.find((v) => E.vertexIslands(st, v.id).includes(I.id) && v.hexes.some((h) => sea(st, h))).id;
  const waterEdge = topo.verts[target].edges.find((e) => E.shipEdgeOk(st, e));
  st.ships[waterEdge] = 0;
  give(st, 0, { wood: 2, brick: 2, wool: 2, wheat: 2 });
  const before = E.vp(st, 0);
  E.apply(st, { t: 'build_settlement', v: target });
  eq(E.vp(st, 0), before + 1 + st.islandBonus);
  eq(st.players[0].bonusIslands, [I.id]);
  ok(st.log.some((l) => l.kind === 'bonus'));
  // a second settlement on the same island earns no more
  const t2 = topo.verts.find((v) => E.vertexIslands(st, v.id).includes(I.id) && !st.buildings[v.id] && !v.adj.some((u) => st.buildings[u]) && v.hexes.some((h) => sea(st, h))).id;
  st.ships[topo.verts[t2].edges.find((e) => E.shipEdgeOk(st, e) && st.ships[e] == null)] = 0;
  E.apply(st, { t: 'build_settlement', v: t2 });
  eq(E.vp(st, 0), before + 2 + st.islandBonus);
  // home island settlement: no bonus
  const hv = coastVert(st, { island: st.islands.find((x) => x.home).id });
  st.ships[topo.verts[hv].edges.find((e) => E.shipEdgeOk(st, e))] = 0;
  give(st, 0, { wood: 1, brick: 1, wool: 1, wheat: 1 });
  E.apply(st, { t: 'build_settlement', v: hv });
  eq(st.players[0].bonusIslands.length, 1);
});
test('fog: building next to a hidden hex reveals it and pays the finder', () => {
  const st = blank('mist');
  const topo = E.topo(st);
  // an edge whose ends touch hidden hexes, next to a water edge we own
  let pick = null;
  for (const e of topo.edges) {
    if (!E.shipEdgeOk(st, e.id) || e.hexes.includes(st.pirate)) continue;
    const hs = new Set();
    for (const v of [e.a, e.b]) for (const h of topo.verts[v].hexes) if (st.hexes[h].hidden) hs.add(h);
    if (hs.size !== 1) continue;
    for (const v of [e.a, e.b]) {
      const feed = topo.verts[v].edges.find((x) => x !== e.id && E.shipEdgeOk(st, x) && !topo.verts[other(topo, x, v)].hexes.some((h) => st.hexes[h].hidden) && !topo.verts[v].hexes.every((h) => st.hexes[h].hidden));
      if (feed != null) { pick = { e: e.id, feed, hex: [...hs][0] }; break; }
    }
    if (pick) break;
  }
  ok(pick, 'found a fog frontier');
  st.ships[pick.feed] = 0;
  const i = st.fog.bag.indexOf('fields');
  st.fog.bag.splice(i, 1); st.fog.bag.unshift('fields');
  const numBefore = st.fog.nums[0];
  give(st, 0, { wood: 1, wool: 1 });
  E.apply(st, { t: 'build_ship', e: pick.e });
  const hx = st.hexes[pick.hex];
  eq([hx.hidden, hx.terrain, hx.num], [false, 'fields', numBefore]);
  eq(st.players[0].hand.wheat, 1, 'finder\'s reward');
  ok(hx.island >= 0 && st.islands.some((I) => I.id === hx.island), 'new land joins the island list');
  ok(st.log.some((l) => l.kind === 'discover'));
  eq(st.fog.bag.length, st.hexes.filter((h) => h.hidden).length);
});
test('fog: discovering gold asks for one pick; sea gives nothing; gold avoids 6 and 8', () => {
  const st = blank('mist');
  const topo = E.topo(st);
  const hidden = st.hexes.map((h, i) => i).filter((i) => st.hexes[i].hidden);
  const h1 = hidden[0];
  // move a ship next to it through the engine's own reveal path: place a feeder, then build
  const e = topo.hexes[h1].e.find((x) => topo.edges[x].hexes.length === 2 && topo.edges[x].hexes.some((h) => !st.hexes[h].hidden));
  ok(e != null, 'a hidden hex on the frontier');
  const v = topo.edges[e].a;
  const feed = topo.verts[v].edges.find((x) => x !== e && E.shipEdgeOk(st, x));
  st.ships[feed] = 0;
  // every hidden hex touching the new ship becomes gold/sea in a known order
  const touch = new Set();
  for (const w of [topo.edges[e].a, topo.edges[e].b]) for (const h of topo.verts[w].hexes) if (st.hexes[h].hidden) touch.add(h);
  const feedTouch = new Set();
  for (const w of [topo.edges[feed].a, topo.edges[feed].b]) for (const h of topo.verts[w].hexes) if (st.hexes[h].hidden) feedTouch.add(h);
  const n = touch.size;
  const rest = st.fog.bag.slice();
  const order = ['gold'].concat(new Array(n - 1).fill('sea'));
  for (const t of order) rest.splice(rest.indexOf(t), 1);
  st.fog.bag = order.concat(rest);
  st.fog.nums = [6, 8, 4].concat(st.fog.nums.filter((x, j) => j > 2));
  give(st, 0, { wood: 1, wool: 1 });
  const hand = E.handSize(st, 0) - 2;
  E.apply(st, { t: 'build_ship', e });
  const goldHex = [...touch].sort((a, b) => a - b)[0];
  eq(st.hexes[goldHex].terrain, 'gold');
  eq(st.hexes[goldHex].num, 4, 'gold skips the 6 and 8');
  const d = E.decision(st);
  eq([d.type, d.count, d.reason], ['gold_pick', 1, 'discovery']);
  E.apply(st, { t: 'gold', cards: { ore: 1 } });
  eq(E.handSize(st, 0), hand + 1, 'sea discoveries pay nothing');
});

// ------------------------------------------------------------------ development cards
console.log('development cards');
test('cards cannot be played the turn they are bought; one per turn; VP cards count at once', () => {
  const st = blank();
  give(st, 0, { wool: 2, wheat: 2, ore: 2 });
  st.devDeck.unshift(takeDev(st, 'knight'));
  E.apply(st, { t: 'buy_dev' });
  eq(st.players[0].devNew, ['knight']);
  throws(() => E.apply(st, { t: 'play', card: 'knight' }), 'bought this turn');
  st.devDeck.unshift(takeDev(st, 'victory_point'));
  const vp = E.vp(st, 0);
  E.apply(st, { t: 'buy_dev' });
  eq(E.vp(st, 0), vp + 1);
  eq(E.viewFor(st, 1).players[0].vpCards, 0, 'hidden from rivals');
  eq(E.viewFor(st, 1).players[0].dev.length + E.viewFor(st, 1).players[0].devNew.length, 2, 'rivals see two cards');
  throws(() => E.apply(st, { t: 'play', card: 'victory_point' }));
  E.apply(st, { t: 'end_turn' });
  for (let i = 0; i < 3; i++) { E.apply(st, { t: 'roll' }); while (E.decision(st).type !== 'main') E.apply(st, E.randomAction(st, { rng: i })); E.apply(st, { t: 'end_turn' }); }
  while (E.decision(st).type !== 'preroll') E.apply(st, E.randomAction(st, { rng: 3 }));
  eq(st.cur, 0);
  st.players[0].dev.push(takeDev(st, 'monopoly'));
  E.apply(st, { t: 'play', card: 'knight' });   // before the roll
  eq(E.decision(st).type, 'move_thief');
  E.apply(st, { t: 'move_pirate', hex: E.pirateHexes(st)[0] });
  while (E.decision(st).type === 'steal') E.apply(st, E.actions(st)[0]);
  throws(() => E.apply(st, { t: 'play', card: 'monopoly', res: 'ore' }), 'second card this turn');
  eq(st.players[0].knights, 1);
});
test('Road Building places two free roads, two ships, or one of each', () => {
  const st = blank();
  const v = coastVert(st);
  B(st, v, 0);
  st.players[0].dev.push(takeDev(st, 'road_building'));
  E.apply(st, { t: 'play', card: 'road_building' });
  let d = E.decision(st);
  eq([d.type, d.count], ['free_route', 2]);
  const s = E.shipSpots(st, 0)[0];
  E.apply(st, { t: 'place_ship', e: s });
  const r = E.roadSpots(st, 0)[0];
  E.apply(st, { t: 'place_road', e: r });
  eq(E.decision(st).type, 'main');
  eq([st.ships[s], st.roads[r]], [0, 0]);
  eq(E.handSize(st, 0), 0, 'free');
  ok(st.shipsNew.includes(s), 'a free ship counts as built this turn');
});
test('Year of Plenty and Monopoly', () => {
  const st = blank();
  st.players[0].dev.push(takeDev(st, 'year_of_plenty'), takeDev(st, 'monopoly'));
  E.apply(st, { t: 'play', card: 'year_of_plenty', res: ['ore', 'ore'] });
  eq(st.players[0].hand.ore, 2);
  st.flags.devPlayed = false; // pretend a new turn
  give(st, 1, { wool: 2 }); give(st, 2, { wool: 3 });
  E.apply(st, { t: 'play', card: 'monopoly', res: 'wool' });
  eq([st.players[0].hand.wool, st.players[1].hand.wool, st.players[2].hand.wool], [5, 0, 0]);
});
test('Largest Army: first to 3 knights; taken only by strictly more', () => {
  const st = blank();
  st.players[1].knights = 3; st.largestArmy = 1;
  st.players[0].knights = 2;
  const play = () => {
    st.flags.devPlayed = false;
    st.players[0].dev.push(takeDev(st, 'knight'));
    E.apply(st, { t: 'play', card: 'knight' });
    E.apply(st, { t: 'move_robber', hex: E.robberHexes(st)[0] });
    while (E.decision(st).type === 'steal') E.apply(st, E.actions(st)[0]);
  };
  play();
  eq(st.largestArmy, 1, 'a tie keeps the holder');
  play();
  eq(st.largestArmy, 0);
  eq(E.vpBreakdown(st, 0).army, 2);
});
function lines(st, lens) {
  // give each listed player a coastal settlement and a ship line of the given length
  const used = [], usedE = [], out = [];
  lens.forEach((len, p) => {
    if (!len) { out.push(null); return; }
    let v, w;
    const tried = used.slice();
    for (;;) {
      v = coastVert(st, { skip: tried });
      try { w = waterPath(st, v, len + 1, usedE); break; } catch (err) { tried.push(v); }
    }
    B(st, v, p);
    for (const e of w.edges.slice(0, len)) st.ships[e] = p;
    used.push(...w.verts); usedE.push(...w.edges);
    for (const x of w.verts) for (const u of E.topo(st).verts[x].adj) used.push(u);
    out.push(w);
  });
  return out;
}
// any route-changing action makes the engine re-measure: player 3 lays a road at home
function nudge(st) {
  const cur = st.cur;
  st.cur = 3;
  const topo = E.topo(st);
  const v = topo.verts.find((x) => x.hexes.length === 3 && x.hexes.every((h) => land(st, h)) && !st.buildings[x.id] && !x.adj.some((u) => st.buildings[u])).id;
  B(st, v, 3);
  give(st, 3, { wood: 1, brick: 1 });
  E.apply(st, { t: 'build_road', e: topo.verts[v].edges.find((e) => st.roads[e] == null) });
  st.cur = cur;
}
test('Longest Trade Route: needs 5, passes only to a strictly longer route', () => {
  const st = blank();
  const [w0, w1] = lines(st, [4, 5]);
  nudge(st);
  eq(st.longestRoute, 1, 'five ships qualify');
  give(st, 0, { wood: 1, wool: 1 });
  E.apply(st, { t: 'build_ship', e: w0.edges[4] });
  eq(E.routeLength(st, 0), 5);
  eq(st.longestRoute, 1, 'a tie keeps the holder');
  give(st, 0, { wood: 1, wool: 1 });
  const ext = E.shipSpots(st, 0).find((e) => { const c = E.clone(st); c.ships[e] = 0; return E.routeLength(c, 0) === 6; });
  E.apply(st, { t: 'build_ship', e: ext });
  eq(st.longestRoute, 0, 'six beats five');
  eq(E.vpBreakdown(st, 0).route, 2);
  eq(E.vpBreakdown(st, 1).route, 0);
  void w1;
});
test('Longest Trade Route: a broken holder passes it to the unique longest, or to nobody on a tie', () => {
  const st = blank();
  const [, w1] = lines(st, [0, 7, 5]);
  nudge(st);
  eq([E.routeLength(st, 1), E.routeLength(st, 2)], [7, 5]);
  eq(st.longestRoute, 1);
  st.ships[w1.edges[3]] = null;   // player 1's line is cut to 3 + 3
  nudge(st);
  eq(st.longestRoute, 2, 'the unique longest takes over');
  const s2 = blank();
  const [, x1] = lines(s2, [5, 7, 0]);
  nudge(s2);
  eq(s2.longestRoute, 1);
  for (let i = 5; i < 7; i++) s2.ships[x1.edges[i]] = null;   // player 1 drops to 5, level with player 0
  nudge(s2);
  eq([E.routeLength(s2, 0), E.routeLength(s2, 1)], [5, 5]);
  eq(s2.longestRoute, 1, 'holder tied for the lead keeps it');
  // the holder drops to 4 while players 0 and 2 both have 5
  s2.ships[x1.edges[4]] = null;
  const [, , y2] = lines(s2, [0, 0, 5]);
  nudge(s2);
  eq([E.routeLength(s2, 0), E.routeLength(s2, 2)], [5, 5]);
  eq(s2.longestRoute, null, 'two-way tie after the holder drops: nobody');
  void y2;
});

// ------------------------------------------------------------------ trading
console.log('trading');
test('bank 4:1, generic harbor 3:1, resource harbor 2:1', () => {
  const st = blank();
  const topo = E.topo(st);
  eq(E.tradeRatio(st, 0, 'wood'), 4);
  const any = st.ports.find((p) => p.type === 'any');
  B(st, topo.edges[any.edge].a, 0);
  eq(E.tradeRatio(st, 0, 'wood'), 3);
  const spec = st.ports.find((p) => p.type === 'ore');
  B(st, topo.edges[spec.edge].b, 0);
  eq(E.tradeRatio(st, 0, 'ore'), 2);
  eq(E.tradeRatio(st, 0, 'wool'), 3);
  give(st, 0, { ore: 2 });
  E.apply(st, { t: 'bank_trade', give: 'ore', get: 'brick' });
  eq([st.players[0].hand.ore, st.players[0].hand.brick], [0, 1]);
  throws(() => E.apply(st, { t: 'bank_trade', give: 'ore', get: 'brick' }));
});
test('domestic trade: offer, accept or decline', () => {
  const st = blank();
  give(st, 0, { wood: 1 }); give(st, 2, { ore: 1 });
  E.apply(st, { t: 'offer_trade', to: 2, give: { wood: 1 }, get: { ore: 1 } });
  const d = E.decision(st);
  eq([d.type, d.player, d.from], ['trade_response', 2, 0]);
  E.apply(st, { t: 'respond', accept: true });
  eq([st.players[0].hand.ore, st.players[2].hand.wood], [1, 1]);
  E.apply(st, { t: 'offer_trade', to: 1, give: { ore: 1 }, get: { wheat: 1 } });
  E.apply(st, { t: 'respond', accept: true });
  eq(st.players[0].hand.ore, 1, 'player 1 had no wheat: the trade fails');
});

// ------------------------------------------------------------------ winning
console.log('winning');
test('a player wins on reaching the target on their own turn, VP cards included', () => {
  const st = blank();
  const topo = E.topo(st);
  st.target = 4;
  const v = coastVert(st);
  B(st, v, 0, 'city');
  B(st, coastVert(st), 1, 'city');
  st.players[1].vpCards = 2;   // player 1 sits on 4 but it is not their turn
  give(st, 0, { wool: 1, wheat: 1, ore: 1 });
  st.devDeck.unshift(takeDev(st, 'knight'));
  E.apply(st, { t: 'buy_dev' });
  eq(st.phase, 'main', 'player 1 has not won during player 0\'s turn');
  st.devDeck.unshift(takeDev(st, 'victory_point'));
  give(st, 0, { wool: 1, wheat: 1, ore: 1 });
  st.players[0].vpCards = 1;
  E.apply(st, { t: 'buy_dev' });
  eq([st.phase, st.winner], ['over', 0]);
  ok(st.log[st.log.length - 1].kind === 'win');
  throws(() => E.apply(st, { t: 'end_turn' }), 'game over');
  // the waiting player wins as soon as their turn begins
  const s2 = blank();
  s2.target = 3; s2.players[1].vpCards = 3;
  E.apply(s2, { t: 'end_turn' });
  eq([s2.phase, s2.winner], ['over', 1]);
  void topo;
});

// ------------------------------------------------------------------ misc
console.log('engine plumbing');
test('illegal actions leave the state untouched; tryApply reports the rule', () => {
  const st = blank();
  const before = JSON.stringify(E.clone(st));
  const r = E.tryApply(st, { t: 'build_city', v: 0 });
  ok(!r.ok && r.error);
  eq(JSON.stringify(E.clone(st)), before);
  st.pending.push({ type: 'move_thief', player: 0, reason: 'seven' });
  const b2 = JSON.stringify(E.clone(st));
  eq(E.tryApply(st, { t: 'move_pirate', hex: st.pirate }).ok, false);
  eq(JSON.stringify(E.clone(st)), b2, 'refused thief move keeps the queue');
});
test('viewFor hides rival hands, cards, deck order and the generator', () => {
  const st = blank();
  give(st, 1, { ore: 3 });
  st.players[1].dev.push(takeDev(st, 'knight'));
  const v = E.viewFor(st, 0);
  eq(v.players[1].hand.hidden, 3);
  eq(v.players[1].hand.ore, 0);
  eq(v.players[1].dev, ['?']);
  ok(v.devDeck.every((c) => c === '?') && v.rng === undefined && v.seed === undefined);
  eq(E.handSize(v, 1), 3);
});
test('a full random game runs from setup to a winner on every scenario', () => {
  for (const sc of CL.SCENARIOS) {
    const st = E.newGame({ seed: 11, scenario: sc.id, board: { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true } });
    const box = { rng: 3 };
    let n = 0;
    for (; n < 20000 && st.phase !== 'over'; n++) {
      let a = E.randomAction(st, box);
      if (a.t === 'end_turn' && BH.rand(box) < 0.9) a = E.randomAction(st, box);
      E.apply(st, a);
    }
    eq(st.phase, 'over', sc.id + ' finished');
    ok(E.vp(st, st.winner) >= st.target);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
