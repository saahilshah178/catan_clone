// Saltwind Isles: scenario tests for the trickier rules. Each test builds a small position by hand
// and checks the engine's ruling. Usage: node test/sf/rules.js
const SF = require('./load.js');
const BH = globalThis.BH;
const E = SF.E;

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
const give = (st, p, cards) => { for (const k in cards) { st.players[p].hand[k] += cards[k]; st.supply[k] -= cards[k]; } };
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
  eq(SF.SCENARIOS.map((s) => s.id), ['outer_isles', 'scattered', 'mist', 'random']);
  for (const s of SF.SCENARIOS) ok(s.name && s.blurb && s.target >= 10, s.id);
  eq(SF.devDeckList().length, 25);
});
test('boards fit 9 rows by 11 columns and generate fairly for many seeds', () => {
  for (const sc of SF.SCENARIOS) {
    for (let s = 1; s <= 25; s++) {
      const st = E.newGame({ seed: s, scenario: sc.id, board: { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true } });
      ok(st.layout.length <= 9 && st.layout.every((r) => r.length <= 11), sc.id + ' size');
      const rep = SF.boardFairnessReport(st);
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
  for (const sc of SF.SCENARIOS) {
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
    const st = E.newGame({ seed: 300 + g, scenario: SF.SCENARIOS[g % 4].id, board: { shuffleTiles: true } });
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
  st.supply.ore = 1; st.players[0].hand.ore += 18;
  throws(() => E.apply(st, { t: 'gold', cards: { ore: 2 } }), 'bank only has 1 ore');
  E.apply(st, { t: 'gold', cards: { ore: 1, wool: 1 } });
  eq(st.players[3].hand, { wood: 0, brick: 0, wool: 1, wheat: 0, ore: 1 });
  eq(E.decision(st).type, 'main');
});
test('supply shortage: nobody gets a short resource if several are owed it; a lone taker gets the rest', () => {
  const st = blank();
  const topo = E.topo(st);
  const h = st.hexes.findIndex((x) => x.terrain === 'forest' && x.num);
  st.hexes.forEach((x, i) => { if (i !== h && x.num === st.hexes[h].num) x.num = 0; });
  B(st, topo.hexes[h].v[0], 1, 'city'); B(st, topo.hexes[h].v[3], 2, 'city');
  st.supply.wood = 3; st.players[0].hand.wood = 16;
  st.phase = 'preroll';
  rollTo(st, st.hexes[h].num);
  eq([st.players[1].hand.wood, st.players[2].hand.wood, st.supply.wood], [0, 0, 3]);
  E.apply(st, { t: 'end_turn' });
  st.buildings[topo.hexes[h].v[3]] = null;
  rollTo(st, st.hexes[h].num);
  eq([st.players[1].hand.wood, st.supply.wood], [2, 1]);
  st.supply.wood = 1; st.players[0].hand.wood = 16; st.players[1].hand.wood = 2;
  E.apply(st, { t: 'end_turn' });
  rollTo(st, st.hexes[h].num);
  eq([st.players[1].hand.wood, st.supply.wood], [3, 0], 'lone taker gets what is left');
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
test('Invention and Monopoly', () => {
  const st = blank();
  st.players[0].dev.push(takeDev(st, 'invention'), takeDev(st, 'monopoly'));
  E.apply(st, { t: 'play', card: 'invention', res: ['ore', 'ore'] });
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
test('Longest Route: needs 5, passes only to a strictly longer route', () => {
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
test('Longest Route: a broken holder passes it to the unique longest, or to nobody on a tie', () => {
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
test('bank 4:1, generic port 3:1, resource port 2:1', () => {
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
  E.apply(st, { t: 'supply_trade', give: 'ore', get: 'brick' });
  eq([st.players[0].hand.ore, st.players[0].hand.brick], [0, 1]);
  throws(() => E.apply(st, { t: 'supply_trade', give: 'ore', get: 'brick' }));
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

// ------------------------------------------------------------------ five and six players
// The 5–6 player extension: the bigger charts (checked against the rulebook's component tables), the
// bigger supply and deck, and the paired turn (player 2, third to the left of player 1, takes a part
// of every turn after player 1).
console.log('five and six players: charts and components');
const seats = (n) => Array.from({ length: n }, (_, i) => ({ name: 'P' + i, color: 'c' + i, bot: null }));
const tally = (list) => { const o = {}; for (const x of list) o[x] = (o[x] || 0) + 1; return o; };
const sameTally = (a, b, msg) => eq(JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]])), JSON.stringify(Object.keys(b).sort().map((k) => [k, b[k]])), msg);
// the hexes inside the frame (the ring of frame water around them has fewer than six neighbours)
const inside = (st) => { const topo = E.topo(st); return st.hexes.map((h, i) => i).filter((i) => topo.hexes[i].adj.length === 6); };
const BASE56 = { // the 30-hex island and 28 discs of the 5–6 player extension
  tiles: { forest: 6, pasture: 6, fields: 6, hills: 5, mountains: 5, desert: 2 },
  nums: { 2: 2, 3: 3, 4: 3, 5: 3, 6: 3, 8: 3, 9: 3, 10: 3, 11: 3, 12: 2 },
};
const addT = (a, b) => { const o = Object.assign({}, a); for (const k in b) o[k] = (o[k] || 0) + b[k]; for (const k in o) if (!o[k]) delete o[k]; return o; };
// the rulebook's tables (Seafarers 5–6 Player Extension, 2023): terrain hexes, number discs, ports
const BOOK = {
  outer_isles: { // Heading for New Shores: these come on top of the 30-hex island
    frame: 56,
    tiles: addT(BASE56.tiles, { sea: 16, desert: 0, gold: 3, fields: 1, hills: 2, mountains: 2, pasture: 1, forest: 1 }),
    nums: addT(BASE56.nums, { 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 8: 1, 9: 1, 10: 1, 11: 1, 12: 1 }),
    ports: { any: 5, wood: 1, brick: 1, wool: 2, wheat: 1, ore: 1 },
  },
  scattered: { // The Six Islands
    frame: 56,
    tiles: { sea: 24, fields: 6, hills: 6, mountains: 6, pasture: 7, forest: 7 },
    nums: { 2: 2, 3: 3, 4: 4, 5: 4, 6: 4, 8: 3, 9: 4, 10: 4, 11: 2, 12: 2 },
    ports: { any: 5, wood: 1, brick: 1, wool: 2, wheat: 1, ore: 1 },
  },
  mist: { // The Fog Island: face up, and the face-down stacks
    frame: 63,
    tiles: { sea: 12, desert: 1, gold: 2, fields: 5, hills: 5, mountains: 5, pasture: 4, forest: 4 },
    nums: { 2: 1, 3: 3, 4: 3, 5: 2, 6: 3, 8: 3, 9: 2, 10: 3, 11: 3, 12: 2 },
    fog: { sea: 12, gold: 1, fields: 2, hills: 2, mountains: 2, pasture: 3, forest: 3 },
    fogNums: { 2: 2, 3: 1, 4: 1, 5: 2, 6: 1, 8: 1, 9: 2, 10: 1, 11: 1, 12: 1 },
    ports: { any: 4, wood: 1, brick: 1, wool: 1, wheat: 1, ore: 1 },
  },
  random: { // New World (the table lists one 12 more than it has numbered hexes; we leave it out)
    frame: 63,
    tiles: { sea: 21, desert: 3, gold: 4, fields: 7, hills: 7, mountains: 7, pasture: 7, forest: 7 },
    nums: { 2: 2, 3: 3, 4: 4, 5: 5, 6: 5, 8: 5, 9: 5, 10: 4, 11: 4, 12: 2 },
    ports: { any: 5, wood: 1, brick: 1, wool: 2, wheat: 1, ore: 1 },
  },
};
test('the 5–6 box: 24 of each resource, 34 development cards, 15 ships a player', () => {
  for (const n of [5, 6]) {
    const st = E.newGame({ seed: 1, players: seats(n) });
    eq(st.supply, { wood: 24, brick: 24, wool: 24, wheat: 24, ore: 24 });
    eq(st.devDeck.length, 34);
    sameTally(tally(st.devDeck), { knight: 20, victory_point: 5, road_building: 3, invention: 3, monopoly: 3 }, 'the deck');
    eq(st.players.length, n);
    for (const pl of st.players) eq(E.pieces(st, pl.id), { roads: 15, ships: 15, settlements: 5, cities: 4 });
    eq(st.paired, true);
  }
  for (const n of [3, 4]) {
    const st = E.newGame({ seed: 1, players: seats(n) });
    eq([st.supply.ore, st.devDeck.length, st.paired, st.p2, E.second(st)], [19, 25, false, null, -1]);
  }
  eq(SF.devDeckList(6).length, 34); eq(SF.devDeckList().length, 25);
});
test('every 5–6 chart matches the rulebook: frame, terrain, discs, ports, island bonus and target', () => {
  for (const sc of SF.SCENARIOS) {
    const book = BOOK[sc.id];
    for (const n of [5, 6]) {
      for (let s = 1; s <= 6; s++) {
        const st = E.newGame({ seed: s, scenario: sc.id, players: seats(n), board: { shuffleTiles: s > 1, shuffleNumbers: s > 1, shufflePorts: s > 1 } });
        const where = sc.id + '/' + n + ' seed ' + s;
        const ins = inside(st);
        eq(ins.length, book.frame, where + ' hexes inside the frame');
        eq(st.layout.length, 9, where + ' seven rows inside the frame');
        // every hex outside the frame's interior is open water (the frame itself)
        st.hexes.forEach((h, i) => { if (!ins.includes(i)) eq([h.terrain, h.hidden], ['sea', false], where + ' frame hex ' + i); });
        sameTally(tally(ins.filter((i) => !st.hexes[i].hidden).map((i) => st.hexes[i].terrain)), book.tiles, where + ' terrain');
        sameTally(tally(ins.filter((i) => !st.hexes[i].hidden && st.hexes[i].num).map((i) => st.hexes[i].num)), book.nums, where + ' discs');
        if (book.fog) {
          sameTally(tally(st.fog.bag), book.fog, where + ' face-down hexes');
          sameTally(tally(st.fog.nums), book.fogNums, where + ' face-down discs');
          eq(st.hexes.filter((h) => h.hidden).length, st.fog.bag.length, where + ' one hidden space per face-down hex');
        } else eq(st.fog, null);
        sameTally(tally(st.ports.map((p) => p.type)), book.ports, where + ' ports');
        eq([st.target, st.islandBonus, st.setupRule], [sc.target, sc.islandBonus, sc.setup], where + ' same rules as with 3–4 players');
        const rep = SF.boardFairnessReport(st);
        ok(rep.tiles && rep.numbers, where + ' unfair ' + JSON.stringify(rep));
        st.hexes.forEach((h) => { if (h.terrain === 'gold' && h.num) ok(h.num !== 6 && h.num !== 8, where + ' gold on 6/8'); });
        ok(st.robber >= 0 && E.isLand(st, st.robber), where + ' robber on land');
        ok(st.pirate >= 0 && st.hexes[st.pirate].terrain === 'sea' && !st.hexes[st.pirate].hidden, where + ' pirate at sea');
      }
    }
  }
});
test('5–6 islands: where they lie and how big they are', () => {
  const size = (st) => st.islands.map((I) => I.hexes.length + (I.home ? 'H' : '')).sort();
  // Heading for New Shores: the 30-hex island in rows of 3-4-5-6-5-4-3, two 3-hex isles at one end, four lone hexes at the other
  const ni = E.newGame({ seed: 2, scenario: 'outer_isles', players: seats(5) });
  eq(size(ni), ['1', '1', '1', '1', '3', '3', '30H']);
  const home = ni.islands.find((I) => I.home);
  const rows = {};
  for (const h of home.hexes) rows[ni.grid[h].r] = (rows[ni.grid[h].r] || 0) + 1;
  eq(Object.keys(rows).sort().map((r) => rows[r]), [3, 4, 5, 6, 5, 4, 3]);
  eq(ni.hexes.filter((h) => h.terrain === 'desert').every((h) => ni.islands[h.island].home), true, 'both deserts on the main island');
  // The Six Islands: six islands in two rows of three, all with every resource; nobody's home yet; the robber on a 12
  const six = E.newGame({ seed: 2, scenario: 'scattered', players: seats(6), board: { shuffleTiles: true } });
  eq(size(six), ['5', '5', '5', '5', '6', '6']);
  for (const I of six.islands) {
    const have = new Set(I.hexes.map((h) => six.hexes[h].terrain));
    for (const t of ['forest', 'hills', 'pasture', 'fields', 'mountains']) ok(have.has(t), 'island lacks ' + t);
  }
  const midRow = six.grid.filter((g) => g.r === 4).length;
  ok(six.hexes.every((h, i) => six.grid[i].r !== 4 || h.terrain === 'sea'), 'open water between the two rows of islands');
  ok(midRow > 0);
  eq(six.hexes[six.robber].num, 12, 'no desert: the robber starts on a 12');
  // The Fog Island: a 24-hex home island and two lone gold fields; 25 spaces of mist between them
  const fog = E.newGame({ seed: 2, scenario: 'mist', players: seats(6) });
  eq(size(fog), ['1', '1', '24H']);
  ok(fog.islands.filter((I) => !I.home).every((I) => fog.hexes[I.hexes[0]].terrain === 'gold'), 'the lone hexes are gold fields');
  eq(fog.hexes.filter((h) => h.hidden).length, 25);
  // New World: a home island against one side and four to six outer isles, four gold fields on four of them
  for (let s = 1; s <= 30; s++) {
    const st = E.newGame({ seed: s, scenario: 'random', players: seats(5 + (s % 2)) });
    const homeI = st.islands.filter((I) => I.home);
    eq(homeI.length, 1);
    ok(homeI[0].hexes.length >= 24 && homeI[0].hexes.length <= 26, 'home size ' + homeI[0].hexes.length);
    const outer = st.islands.filter((I) => !I.home);
    ok(outer.length >= 4 && outer.length <= 6, 'outer isles ' + outer.length);
    const golds = st.hexes.map((h, i) => i).filter((i) => st.hexes[i].terrain === 'gold');
    eq(golds.length, 4);
    eq(new Set(golds.map((h) => st.hexes[h].island)).size, 4, 'gold on four different isles');
    ok(golds.every((h) => st.hexes[h].island !== homeI[0].id));
    eq(st.hexes.filter((h) => h.terrain === 'desert' && st.islands.find((I) => I.id === h.island).home).length, 1, 'one desert at home');
    eq(E.newGame({ seed: s, scenario: 'random', players: seats(5 + (s % 2)) }).layout, st.layout, 'same seed, same chart');
  }
});
test('5–6 charts: islands never touch, and dealing a chart stays quick', () => {
  const t0 = Date.now();
  let deals = 0;
  for (const sc of SF.SCENARIOS) {
    for (let s = 1; s <= 20; s++) {
      const st = E.newGame({ seed: 100 + s, scenario: sc.id, players: seats(6), board: { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true } });
      deals++;
      const topo = E.topo(st);
      st.hexes.forEach((h, i) => {
        if (h.island < 0) return;
        for (const j of topo.hexes[i].adj) if (st.hexes[j].island >= 0) eq(st.hexes[j].island, h.island, sc.id + ' islands touch');
      });
      ok(SF.boardFairnessReport(st).numbers && SF.boardFairnessReport(st).tiles, sc.id + ' seed ' + s + ' fair');
    }
  }
  const ms = (Date.now() - t0) / deals;
  ok(ms < 60, 'a 5–6 chart takes ' + ms.toFixed(1) + ' ms on average');
});
test('5–6 set-up: home island only where the scenario says so; anywhere on the Six Islands', () => {
  for (const sc of SF.SCENARIOS) {
    const st = E.newGame({ seed: 3, scenario: sc.id, players: seats(6), first: 0 });
    const home = new Set(E.homeIslandIds(st));
    const isl = new Set();
    for (const v of E.setupSpots(st)) for (const id of E.vertexIslands(st, v)) isl.add(id);
    if (sc.setup === 'home') {
      eq([...isl].every((id) => home.has(id)), true, sc.id + ' home only');
      const topo = E.topo(st);
      const away = topo.verts.find((v) => v.hexes.some((h) => land(st, h)) && !E.vertexIslands(st, v.id).some((id) => home.has(id)));
      if (away) throws(() => E.apply(st, { t: 'place_building', v: away.id }), sc.id + ' off the home island');
    } else eq(isl.size, st.islands.length, 'every island is open');
    // six players place twice each, snaking back, then player 1 of the first turn is the first to settle
    eq(st.setup.order, [0, 1, 2, 3, 4, 5, 5, 4, 3, 2, 1, 0]);
    while (st.phase === 'setup') E.apply(st, E.randomAction(st, { rng: 4 }));
    eq([st.phase, st.cur, st.p2, E.second(st)], ['preroll', 0, null, 3]);
    for (const pl of st.players) eq(st.buildings.filter((b) => b && b.p === pl.id).length, 2);
  }
});

console.log('five and six players: the paired turn');
// a mid-game position with n players: seat 0 is player 1 and has rolled
function blankN(n, scenario, seed) {
  const st = E.newGame({ seed: seed || 7, first: 0, scenario: scenario || 'outer_isles', players: seats(n) });
  st.phase = 'main'; st.turn = 10; st.cur = 0; st.dice = { a: 1, b: 2 };
  st.setup.i = st.setup.order.length; st.setup.stage = 'building';
  for (const pl of st.players) pl.homeIslands = E.homeIslandIds(st);
  return st;
}
test('player 2 is the third player to the left of player 1, with 5 and with 6', () => {
  for (const n of [5, 6]) {
    for (let cur = 0; cur < n; cur++) {
      const st = blankN(n);
      st.cur = cur;
      eq(E.second(st), (cur + 3) % n);
      eq([E.actor(st), st.p2], [cur, null], 'player 1 acts first');
      E.apply(st, { t: 'end_turn' });
      eq([st.cur, st.p2, E.actor(st), st.phase, st.turn], [cur, (cur + 3) % n, (cur + 3) % n, 'main', 10], 'player 2\'s part, same turn');
      eq(E.decision(st), { type: 'main', player: (cur + 3) % n, paired: true });
      const last = st.log[st.log.length - 1];
      eq([last.kind, last.p], ['pair', (cur + 3) % n]);
    }
  }
  eq(E.second(blankN(5)), 3);
  const st = blankN(6); st.cur = 4; eq(E.second(st), 1);
  const s5 = blankN(5); s5.cur = 4; eq(E.second(s5), 2);
});
test('with 4 players there is no player 2: ending the turn passes it on', () => {
  const st = blank();
  eq([st.paired, st.p2, E.second(st)], [false, null, -1]);
  eq(E.decision(st), { type: 'main', player: 0 });
  E.apply(st, { t: 'end_turn' });
  eq([st.cur, st.p2, st.phase, st.turn], [1, null, 'preroll', 11]);
  ok(!st.log.some((l) => l.kind === 'pair'));
});
test('turn passing: player 2 ends their part, the next seat is player 1, a new player 2 three to their left', () => {
  const st = blankN(6);
  st.players[3].devNew.push(takeDev(st, 'knight'));
  E.apply(st, { t: 'end_turn' });
  eq(st.p2, 3);
  eq(st.players[3].devNew, ['knight'], 'player 2 keeps a card bought in an earlier part as new until their part ends');
  E.apply(st, { t: 'end_turn' });
  eq([st.cur, st.p2, st.phase, st.turn, st.dice, E.second(st)], [1, null, 'preroll', 11, null, 4]);
  eq(E.decision(st), { type: 'preroll', player: 1 });
  eq(st.players[3].dev, ['knight'], 'what player 2 bought is theirs to play from now on');
  // round a whole table: player 2 is always three to the left
  for (let i = 0; i < 12; i++) {
    while (E.decision(st).type !== 'main' || E.decision(st).paired) E.apply(st, E.decision(st).type === 'main' ? { t: 'end_turn' } : E.randomAction(st, { rng: i }));
    const p1 = st.cur;
    E.apply(st, { t: 'end_turn' });
    if (st.phase === 'over') break;
    eq(E.decision(st).player, (p1 + 3) % 6);
  }
});
test('player 2 builds roads, ships, settlements and cities, buys cards and trades with the supply', () => {
  const st = blankN(5);
  E.apply(st, { t: 'end_turn' });
  const p = st.p2;
  const v = coastVert(st, { island: E.homeIslandIds(st)[0] });
  B(st, v, p);
  give(st, p, { wood: 6, brick: 3, wool: 5, wheat: 5, ore: 4 });
  const road = E.roadSpots(st, p)[0];
  E.apply(st, { t: 'build_road', e: road });
  eq(st.roads[road], p);
  const ship = E.shipSpots(st, p)[0];
  E.apply(st, { t: 'build_ship', e: ship });
  eq(st.ships[ship], p);
  E.apply(st, { t: 'build_city', v });
  eq(st.buildings[v], { p, type: 'city' });
  E.apply(st, { t: 'buy_dev' });
  eq(st.players[p].devNew.length + st.players[p].vpCards, 1);
  const wood = st.players[p].hand.wood, ratio = E.tradeRatio(st, p, 'wood');
  E.apply(st, { t: 'supply_trade', give: 'wood', get: 'brick' });
  eq([st.players[p].hand.wood, st.players[p].hand.brick], [wood - ratio, 3], 'wood for a brick at the supply');
  const acts = E.actions(st);
  ok(acts.some((a) => a.t === 'end_turn'));
  ok(!acts.some((a) => a.t === 'roll' || a.t === 'offer_trade'), 'nothing forbidden is listed');
  eq(E.decision(st).player, p);
});
test('player 2 may not roll or trade with other players; illegal moves leave everything as it was', () => {
  const st = blankN(6);
  E.apply(st, { t: 'end_turn' });
  const p = st.p2;
  give(st, p, { wood: 2, ore: 2 });
  const before = JSON.stringify(E.clone(st));
  let r = E.tryApply(st, { t: 'roll' });
  ok(!r.ok && /does not roll/.test(r.error), r.error);
  r = E.tryApply(st, { t: 'offer_trade', to: 0, give: { wood: 1 }, get: { wheat: 1 } });
  ok(!r.ok && /only with the supply/.test(r.error), r.error);
  eq(JSON.stringify(E.clone(st)), before);
  // nobody else acts in player 2's part
  for (const q of [0, 1, 2, 4, 5]) eq(E.decision(st).player === q, false);
  // player 1, though, may trade with anyone, player 2 included
  const s2 = blankN(6);
  give(s2, 0, { wool: 1 }); give(s2, 3, { ore: 1 });
  E.apply(s2, { t: 'offer_trade', to: 3, give: { wool: 1 }, get: { ore: 1 } });
  eq([E.decision(s2).type, E.decision(s2).player], ['trade_response', 3]);
  E.apply(s2, { t: 'respond', accept: true });
  eq([s2.players[0].hand.ore, s2.players[3].hand.wool], [1, 1]);
});
test('player 2 moves one ship by the usual rules; a ship built in this part stays put', () => {
  const st = blankN(6);
  // player 1 moves a ship of their own first: that does not use up player 2's move
  const w0 = (() => { const v = coastVert(st); const w = waterPath(st, v, 2); B(st, v, 0); for (const e of w.edges) st.ships[e] = 0; return w; })();
  const t0 = E.shipMoveTargets(st, 0, w0.edges[1])[0];
  E.apply(st, { t: 'move_ship', from: w0.edges[1], to: t0 });
  eq(E.movableShips(st, 0), [], 'player 1 has moved theirs');
  E.apply(st, { t: 'end_turn' });
  const p = st.p2;
  const v = coastVert(st, { skip: [] });
  const w = waterPath(st, v, 2);
  B(st, v, p);
  for (const e of w.edges) st.ships[e] = p;
  eq(E.movableShips(st, p), [w.edges[1]], 'player 2 may move a ship at an open end');
  eq(E.movableShips(st, 0), [], 'player 1 does not move in player 2\'s part');
  give(st, p, { wood: 1, wool: 1 });
  const fresh = E.shipSpots(st, p).find((e) => topoHas(st, e, w.verts[2]));
  E.apply(st, { t: 'build_ship', e: fresh });
  ok(!E.movableShips(st, p).includes(fresh), 'a ship built in this part cannot move');
  // move the old end-of-line ship back? it is no longer at an open end; build a second line to move instead
  const v2 = coastVert(st, { skip: [v] });
  const w2 = waterPath(st, v2, 1, st.ships.map((o, e) => (o != null ? e : -1)).filter((e) => e >= 0));
  B(st, v2, p);
  st.ships[w2.edges[0]] = p;
  const from = w2.edges[0];
  ok(E.movableShips(st, p).includes(from));
  const to = E.shipMoveTargets(st, p, from)[0];
  E.apply(st, { t: 'move_ship', from, to });
  eq([st.ships[from], st.ships[to]], [null, p]);
  eq(E.movableShips(st, p), [], 'one ship move in a part');
  throws(() => E.apply(st, { t: 'move_ship', from: to, to: from }), 'second move');
  E.apply(st, { t: 'end_turn' });
  eq(st.shipMoved, false, 'the next player 1 has a fresh move');
});
test('player 1 winning ends the game at once: player 2 never acts', () => {
  const st = blankN(6);
  st.target = 3;
  B(st, coastVert(st), 0, 'city');
  st.players[3].vpCards = 5; // player 2 would win too, but never gets their part
  give(st, 0, { wool: 1, wheat: 1, ore: 1 });
  st.devDeck.unshift(takeDev(st, 'victory_point'));
  E.apply(st, { t: 'buy_dev' });
  eq([st.phase, st.winner, st.p2], ['over', 0, null]);
  throws(() => E.apply(st, { t: 'end_turn' }));
  ok(!st.log.some((l) => l.kind === 'pair'));
});
test('player 2 can win: reaching the target in their part ends the game', () => {
  const st = blankN(5);
  st.target = 3;
  E.apply(st, { t: 'end_turn' });
  const p = st.p2;
  B(st, coastVert(st), p, 'city');
  eq(st.phase, 'main');
  give(st, p, { wool: 1, wheat: 1, ore: 1 });
  st.devDeck.unshift(takeDev(st, 'victory_point'));
  E.apply(st, { t: 'buy_dev' });
  eq([st.phase, st.winner, st.p2], ['over', p, p]);
  eq(st.log[st.log.length - 1].kind, 'win');
  // a player 2 who already holds enough when their part begins wins as it begins
  const s2 = blankN(6);
  s2.target = 3; s2.players[3].vpCards = 3;
  s2.players[1].vpCards = 3; // not player 2 this turn: no win
  E.apply(s2, { t: 'end_turn' });
  eq([s2.phase, s2.winner], ['over', 3]);
});
test('player 2\'s development card: one per part, never one bought in the same part; a knight moves the robber for player 2', () => {
  const st = blankN(6);
  E.apply(st, { t: 'end_turn' });
  const p = st.p2;
  st.players[p].dev.push(takeDev(st, 'knight'), takeDev(st, 'monopoly'));
  // a rival settlement on a land hex, with cards to steal
  const topo = E.topo(st);
  const hex = E.robberHexes(st).find((h) => topo.hexes[h].v.every((v) => !st.buildings[v]));
  B(st, topo.hexes[hex].v[0], 1);
  give(st, 1, { ore: 1 });
  ok(E.canPlay(st, p, 'knight'));
  E.apply(st, { t: 'play', card: 'knight' });
  eq(E.decision(st), { type: 'move_thief', player: p, reason: 'knight' });
  E.apply(st, { t: 'move_robber', hex });
  eq([st.robber, st.players[p].hand.ore, st.players[p].knights], [hex, 1, 1], 'player 2 robs for themselves');
  eq(E.decision(st), { type: 'main', player: p, paired: true });
  throws(() => E.apply(st, { t: 'play', card: 'monopoly', res: 'ore' }), 'one card a part');
  // a card bought in this part waits for a later part
  const s2 = blankN(6);
  E.apply(s2, { t: 'end_turn' });
  give(s2, 3, { wool: 1, wheat: 1, ore: 1 });
  s2.devDeck.unshift(takeDev(s2, 'monopoly'));
  E.apply(s2, { t: 'buy_dev' });
  ok(!E.canPlay(s2, 3, 'monopoly'));
  throws(() => E.apply(s2, { t: 'play', card: 'monopoly', res: 'ore' }), 'bought in this part');
  E.apply(s2, { t: 'end_turn' });
  // ... and can be played when seat 3 next acts, here as player 1
  s2.cur = 3; s2.phase = 'preroll';
  ok(E.canPlay(s2, 3, 'monopoly'), 'bought as player 2, played as player 1');
  // and player 1's own card flags do not carry into player 2's part
  const s3 = blankN(6);
  s3.players[0].dev.push(takeDev(s3, 'invention'));
  s3.players[3].dev.push(takeDev(s3, 'invention'));
  E.apply(s3, { t: 'play', card: 'invention', res: ['ore', 'ore'] });
  E.apply(s3, { t: 'end_turn' });
  ok(E.canPlay(s3, 3, 'invention'), 'player 2 has a card play of their own');
});
test('player 2 in the mist: a discovery pays player 2, and gold asks player 2 to pick', () => {
  const st = blankN(6, 'mist');
  E.apply(st, { t: 'end_turn' });
  const p = st.p2;
  const topo = E.topo(st);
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
  st.ships[pick.feed] = p;
  st.fog.bag.splice(st.fog.bag.indexOf('gold'), 1); st.fog.bag.unshift('gold');
  give(st, p, { wood: 1, wool: 1 });
  E.apply(st, { t: 'build_ship', e: pick.e });
  eq(st.hexes[pick.hex].terrain, 'gold');
  const d = E.decision(st);
  eq([d.type, d.player, d.reason], ['gold_pick', p, 'discovery']);
  E.apply(st, { t: 'gold', cards: { wheat: 1 } });
  eq(st.players[p].hand.wheat, 1);
  eq(E.decision(st), { type: 'main', player: p, paired: true });
  ok(st.log.some((l) => l.kind === 'discover' && l.p === p));
});
test('views and saves: paired and p2 pass through; nothing private reaches any of the six seats; old saves load', () => {
  const st = blankN(6);
  for (let q = 0; q < 6; q++) give(st, q, { ore: q + 1 });
  st.players[4].dev.push(takeDev(st, 'knight'));
  E.apply(st, { t: 'end_turn' });
  for (let q = 0; q < 6; q++) {
    const v = E.viewFor(st, q);
    eq([v.paired, v.p2, E.actor(v), E.decision(v).player], [true, 3, 3, 3]);
    for (let o = 0; o < 6; o++) {
      if (o === q) { eq(v.players[o].hand.ore, o + 1); continue; }
      eq([v.players[o].hand.ore, v.players[o].hand.hidden], [0, o + 1], 'seat ' + q + ' sees the hand of seat ' + o);
      ok(v.players[o].dev.every((c) => c === '?'));
    }
  }
  const old = E.clone(blank());
  delete old.paired; delete old.p2;
  eq(E.migrate(old), true);
  eq([old.paired, old.p2], [false, null]);
  eq(E.migrate(E.clone(blankN(5))), false, 'a current game is left alone');
});
test('a full random game with 5 and with 6 players runs from setup to a winner on every scenario', () => {
  for (const n of [5, 6]) {
    for (const sc of SF.SCENARIOS) {
      const st = E.newGame({ seed: 21 + n, scenario: sc.id, players: seats(n), board: { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true } });
      const box = { rng: 5 };
      let parts = 0;
      for (let k = 0; k < 30000 && st.phase !== 'over'; k++) {
        let a = E.randomAction(st, box);
        if (a.t === 'end_turn' && BH.rand(box) < 0.9) a = E.randomAction(st, box);
        if (a.t === 'end_turn' && E.decision(st).paired) parts++;
        E.apply(st, a);
      }
      eq(st.phase, 'over', sc.id + '/' + n + ' finished');
      ok(E.vp(st, st.winner) >= st.target && st.winner === E.actor(st));
      ok(parts >= st.turn - 2, 'player 2 had a part nearly every turn');
    }
  }
});

// ------------------------------------------------------------------ seven and eight players
// This project's own 7–8 player box (no such extension is in print): a bigger chart for every scenario,
// 30 of each resource, 43 development cards, and the paired turn with player 2 four seats to the left.
console.log('seven and eight players: charts, box and the paired turn');
const P78 = { any: 6, wood: 1, brick: 1, wool: 2, wheat: 2, ore: 1 };
const BASE78 = { // the 44-hex island and 42 discs of the shared 7–8 box (CL.HUGE)
  tiles: { forest: 9, pasture: 9, fields: 8, hills: 8, mountains: 8, desert: 2 },
  nums: { 2: 3, 3: 4, 4: 5, 5: 5, 6: 4, 8: 4, 9: 5, 10: 5, 11: 4, 12: 3 },
};
const BOOK78 = {
  outer_isles: {
    land: 58,
    tiles: addT(BASE78.tiles, { gold: 4, fields: 2, hills: 2, mountains: 2, pasture: 2, forest: 2 }),
    nums: addT(BASE78.nums, { 2: 1, 3: 1, 4: 2, 5: 2, 6: 1, 8: 1, 9: 2, 10: 2, 11: 1, 12: 1 }),
    ports: P78,
  },
  scattered: {
    land: 44,
    tiles: { fields: 9, hills: 9, mountains: 8, pasture: 9, forest: 9 },
    nums: { 2: 3, 3: 5, 4: 5, 5: 5, 6: 4, 8: 4, 9: 5, 10: 5, 11: 5, 12: 3 },
    ports: P78,
  },
  mist: {
    land: 36,
    tiles: { desert: 1, gold: 2, fields: 7, hills: 7, mountains: 7, pasture: 6, forest: 6 },
    nums: { 2: 2, 3: 3, 4: 5, 5: 4, 6: 4, 8: 4, 9: 4, 10: 5, 11: 3, 12: 1 },
    fog: { sea: 17, gold: 2, fields: 3, hills: 3, mountains: 3, pasture: 4, forest: 3 },
    fogNums: { 2: 2, 3: 2, 4: 2, 5: 2, 6: 2, 8: 1, 9: 2, 10: 2, 11: 2, 12: 1 },
    ports: { any: 5, wood: 1, brick: 1, wool: 2, wheat: 1, ore: 1 },
  },
  random: {
    land: 58, frame: 91,
    tiles: { desert: 3, gold: 5, fields: 10, hills: 10, mountains: 10, pasture: 10, forest: 10 },
    nums: { 2: 3, 3: 5, 4: 6, 5: 7, 6: 6, 8: 7, 9: 7, 10: 6, 11: 5, 12: 3 },
    ports: P78,
  },
};
const landOf = (st) => st.hexes.filter((h) => !h.hidden && h.terrain !== 'sea').length + (st.fog ? st.fog.bag.filter((t) => t !== 'sea').length : 0);
test('the 7–8 box: 30 of each resource, 43 development cards, 15 ships a player; big and huge', () => {
  for (const n of [7, 8]) {
    const st = E.newGame({ seed: 1, players: seats(n) });
    eq(st.supply, { wood: 30, brick: 30, wool: 30, wheat: 30, ore: 30 });
    eq(st.devDeck.length, 43);
    sameTally(tally(st.devDeck), { knight: 26, victory_point: 5, road_building: 4, invention: 4, monopoly: 4 }, 'the deck');
    eq(st.players.length, n);
    for (const pl of st.players) eq(E.pieces(st, pl.id), { roads: 15, ships: 15, settlements: 5, cities: 4 });
    eq([st.paired, st.huge], [true, true]);
    const box = SF.boxFor(n);
    eq([box.big, box.huge, box.devTotal], [true, true, 43]);
  }
  for (const n of [3, 4, 5, 6]) {
    const st = E.newGame({ seed: 1, players: seats(n) });
    eq([st.huge, SF.boxFor(n).huge, st.devDeck.length], [false, false, n >= 5 ? 34 : 25]);
  }
  eq(SF.devDeckList(8).length, 43); eq(SF.MAX_PLAYERS, 8);
});
test('every 7–8 chart: terrain, discs, ports, fair, island bonus and target as with fewer players', () => {
  for (const sc of SF.SCENARIOS) {
    const book = BOOK78[sc.id];
    for (const n of [7, 8]) {
      for (let s = 1; s <= 6; s++) {
        const st = E.newGame({ seed: s, scenario: sc.id, players: seats(n), board: { shuffleTiles: s > 1, shuffleNumbers: s > 1, shufflePorts: s > 1 } });
        const where = sc.id + '/' + n + ' seed ' + s;
        const vis = st.hexes.filter((h) => !h.hidden);
        sameTally(tally(vis.filter((h) => h.terrain !== 'sea').map((h) => h.terrain)), book.tiles, where + ' terrain');
        sameTally(tally(vis.filter((h) => h.num).map((h) => h.num)), book.nums, where + ' discs');
        eq(vis.filter((h) => h.terrain !== 'sea').length, book.land, where + ' land face up');
        if (book.frame) eq(inside(st).length, book.frame, where + ' hexes inside the frame');
        if (book.fog) {
          sameTally(tally(st.fog.bag), book.fog, where + ' face-down hexes');
          sameTally(tally(st.fog.nums), book.fogNums, where + ' face-down discs');
          eq(st.hexes.filter((h) => h.hidden).length, st.fog.bag.length, where + ' one hidden space per face-down hex');
        } else eq(st.fog, null);
        sameTally(tally(st.ports.map((p) => p.type)), book.ports, where + ' ports');
        eq([st.target, st.islandBonus, st.setupRule], [sc.target, sc.islandBonus, sc.setup], where + ' same rules as with 3–4 players');
        const rep = SF.boardFairnessReport(st);
        ok(rep.tiles && rep.numbers, where + ' unfair ' + JSON.stringify(rep));
        st.hexes.forEach((h) => { if (h.terrain === 'gold' && h.num) ok(h.num !== 6 && h.num !== 8, where + ' gold on 6/8'); });
        ok(st.robber >= 0 && E.isLand(st, st.robber), where + ' robber on land');
        ok(st.pirate >= 0 && st.hexes[st.pirate].terrain === 'sea' && !st.hexes[st.pirate].hidden, where + ' pirate at sea');
        // every land or mist hex has all six neighbours on the chart, so open water rings every coast
        const topo = E.topo(st);
        st.hexes.forEach((h, i) => { if (h.hidden || h.terrain !== 'sea') eq(topo.hexes[i].adj.length, 6, where + ' land at the chart edge'); });
      }
    }
  }
});
test('7–8 charts grow from the 5–6 ones by about the same step as 5–6 from 3–4 (some 40% more land)', () => {
  for (const sc of SF.SCENARIOS) {
    const land = (n) => landOf(E.newGame({ seed: 4, scenario: sc.id, players: seats(n) }));
    const step = land(8) / land(6);
    ok(step >= 1.3 && step <= 1.5, sc.id + ': ' + land(6) + ' land hexes with 5–6, ' + land(8) + ' with 7–8');
    eq(land(7), land(8), sc.id + ' the same chart for seven and eight');
  }
});
test('7–8 islands: where they lie and how big they are', () => {
  const size = (st) => st.islands.map((I) => I.hexes.length + (I.home ? 'H' : '')).sort();
  // The Outer Isles: the 44-hex island in rows of 4-5-6-7-7-6-5-4, two 4-hex isles at one end, three 2-hex isles at the other
  const oi = E.newGame({ seed: 2, scenario: 'outer_isles', players: seats(7) });
  eq(size(oi), ['2', '2', '2', '4', '4', '44H']);
  const home = oi.islands.find((I) => I.home);
  const rows = {};
  for (const h of home.hexes) rows[oi.grid[h].r] = (rows[oi.grid[h].r] || 0) + 1;
  eq(Object.keys(rows).sort((a, b) => a - b).map((r) => rows[r]), [4, 5, 6, 7, 7, 6, 5, 4]);
  eq(oi.hexes.filter((h) => h.terrain === 'desert').every((h) => oi.islands[h.island].home), true, 'both deserts on the main island');
  eq(oi.hexes.filter((h) => h.terrain === 'gold').every((h) => !oi.islands[h.island].home), true, 'gold only on the outer isles');
  // The Eight Islands: two rows of four, all with every resource; nobody's home yet; the robber on a 12
  for (let s = 1; s <= 10; s++) {
    const ei = E.newGame({ seed: s, scenario: 'scattered', players: seats(8), board: { shuffleTiles: true, shuffleNumbers: true } });
    eq(size(ei), ['5', '5', '5', '5', '6', '6', '6', '6']);
    for (const I of ei.islands) {
      const have = new Set(I.hexes.map((h) => ei.hexes[h].terrain));
      for (const t of ['forest', 'hills', 'pasture', 'fields', 'mountains']) ok(have.has(t), 'island lacks ' + t);
      eq(I.hexes.filter((h) => [6, 8].includes(ei.hexes[h].num)).length, 1, 'one red number an island');
      eq(I.hexes.reduce((t, h) => t + BH.PIPS[ei.hexes[h].num], 0), I.hexes.length === 5 ? 16 : 18, 'islands of a size are worth the same');
    }
    ok(ei.hexes.every((h, i) => ei.grid[i].r !== 4 || h.terrain === 'sea'), 'open water between the two rows of islands');
    eq(ei.hexes[ei.robber].num, 12, 'no desert: the robber starts on a 12');
    eq(ei.islands.filter((I) => I.home).length, 0);
  }
  // The Sea of Mist: a 34-hex home island and two lone gold fields; 35 spaces of mist
  const fog = E.newGame({ seed: 2, scenario: 'mist', players: seats(8) });
  eq(size(fog), ['1', '1', '34H']);
  ok(fog.islands.filter((I) => !I.home).every((I) => fog.hexes[I.hexes[0]].terrain === 'gold'), 'the lone hexes are gold fields');
  eq(fog.hexes.filter((h) => h.hidden).length, 35);
  // The Random Archipelago: a home island against one side and six to eight outer isles, five gold fields on five of them
  const seen = new Set();
  for (let s = 1; s <= 40; s++) {
    const st = E.newGame({ seed: s, scenario: 'random', players: seats(7 + (s % 2)) });
    const homeI = st.islands.filter((I) => I.home);
    eq(homeI.length, 1);
    ok(homeI[0].hexes.length >= 34 && homeI[0].hexes.length <= 36, 'home size ' + homeI[0].hexes.length);
    const outer = st.islands.filter((I) => !I.home);
    ok(outer.length >= 6 && outer.length <= 8, 'outer isles ' + outer.length);
    const golds = st.hexes.map((h, i) => i).filter((i) => st.hexes[i].terrain === 'gold');
    eq(golds.length, 5);
    eq(new Set(golds.map((h) => st.hexes[h].island)).size, 5, 'gold on five different isles');
    ok(golds.every((h) => st.hexes[h].island !== homeI[0].id));
    eq(st.hexes.filter((h) => h.terrain === 'desert' && st.islands.find((I) => I.id === h.island).home).length, 1, 'one desert at home');
    eq(st.layout.length, 11, 'the 91-hex frame, not the fixed chart it falls back on');
    eq(E.newGame({ seed: s, scenario: 'random', players: seats(7 + (s % 2)) }).layout, st.layout, 'same seed, same chart');
    seen.add(st.layout.join('/'));
  }
  eq(seen.size, 40, 'a fresh chart every game');
});
test('7–8 charts: islands never touch, one sea joins every coast, and dealing a chart stays quick', () => {
  const t0 = Date.now();
  let deals = 0;
  for (const sc of SF.SCENARIOS) {
    for (let s = 1; s <= 20; s++) {
      const st = E.newGame({ seed: 100 + s, scenario: sc.id, players: seats(7 + (s % 2)), board: { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true } });
      deals++;
      const topo = E.topo(st);
      st.hexes.forEach((h, i) => {
        if (h.island < 0) return;
        for (const j of topo.hexes[i].adj) if (st.hexes[j].island >= 0) eq(st.hexes[j].island, h.island, sc.id + ' islands touch');
      });
      // the open water (with the mist) is one sea, and every island has a coast on it: ships reach everywhere
      const water = st.hexes.map((h, i) => i).filter((i) => E.isSea(st, i));
      const reach = new Set([water[0]]);
      for (const q = [water[0]]; q.length;) for (const j of topo.hexes[q.pop()].adj) if (E.isSea(st, j) && !reach.has(j)) { reach.add(j); q.push(j); }
      eq(reach.size, water.length, sc.id + ' seed ' + s + ' one sea');
      for (const I of st.islands) ok(I.hexes.some((h) => topo.hexes[h].adj.some((j) => reach.has(j))), sc.id + ' island off the sea');
      ok(SF.boardFairnessReport(st).numbers && SF.boardFairnessReport(st).tiles, sc.id + ' seed ' + s + ' fair');
    }
  }
  const ms = (Date.now() - t0) / deals;
  ok(ms < 80, 'a 7–8 chart takes ' + ms.toFixed(1) + ' ms on average');
});
test('7–8 set-up: home island only where the scenario says so; eight players place twice each', () => {
  for (const sc of SF.SCENARIOS) {
    const st = E.newGame({ seed: 3, scenario: sc.id, players: seats(8), first: 0 });
    const home = new Set(E.homeIslandIds(st));
    const isl = new Set();
    for (const v of E.setupSpots(st)) for (const id of E.vertexIslands(st, v)) isl.add(id);
    if (sc.setup === 'home') eq([...isl].every((id) => home.has(id)), true, sc.id + ' home only');
    else eq(isl.size, st.islands.length, 'every island is open');
    eq(st.setup.order, [0, 1, 2, 3, 4, 5, 6, 7, 7, 6, 5, 4, 3, 2, 1, 0]);
    while (st.phase === 'setup') E.apply(st, E.randomAction(st, { rng: 4 }));
    eq([st.phase, st.cur, st.p2, E.second(st)], ['preroll', 0, null, 4]);
    for (const pl of st.players) eq(st.buildings.filter((b) => b && b.p === pl.id).length, 2);
  }
});
test('player 2 is the fourth player to the left of player 1, with 7 and with 8; round the table', () => {
  for (const n of [7, 8]) {
    for (let cur = 0; cur < n; cur++) {
      const st = blankN(n);
      st.cur = cur;
      eq(E.second(st), (cur + 4) % n);
      E.apply(st, { t: 'end_turn' });
      eq([st.cur, st.p2, E.actor(st), st.phase, st.turn], [cur, (cur + 4) % n, (cur + 4) % n, 'main', 10], 'player 2\'s part, same turn');
      eq(E.decision(st), { type: 'main', player: (cur + 4) % n, paired: true });
      E.apply(st, { t: 'end_turn' });
      eq([st.cur, st.p2, st.phase, st.turn, E.second(st)], [(cur + 1) % n, null, 'preroll', 11, (cur + 5) % n]);
    }
    const st = blankN(n);
    ok(st.log.some((l) => l.kind === 'info' && /fourth to their left/.test(l.text)), 'the log says who player 2 is');
    for (let i = 0; i < 2 * n; i++) {
      while (E.decision(st).type !== 'main' || E.decision(st).paired) E.apply(st, E.decision(st).type === 'main' ? { t: 'end_turn' } : E.randomAction(st, { rng: i }));
      const p1 = st.cur;
      E.apply(st, { t: 'end_turn' });
      if (st.phase === 'over') break;
      eq(E.decision(st).player, (p1 + 4) % n);
    }
  }
  const s6 = blankN(6); s6.cur = 5; eq(E.second(s6), 2, 'five or six: still three to the left');
});
test('player 2 with 8 players builds, trades with the supply only, and wins in their part', () => {
  const st = blankN(8);
  E.apply(st, { t: 'end_turn' });
  const p = st.p2;
  eq(p, 4);
  const v = coastVert(st, { island: E.homeIslandIds(st)[0] });
  B(st, v, p);
  give(st, p, { wood: 4, brick: 2, wool: 3, wheat: 3, ore: 4 });
  const road = E.roadSpots(st, p)[0];
  E.apply(st, { t: 'build_road', e: road });
  eq(st.roads[road], p);
  const ship = E.shipSpots(st, p)[0];
  E.apply(st, { t: 'build_ship', e: ship });
  eq(st.ships[ship], p);
  const r = E.tryApply(st, { t: 'offer_trade', to: 0, give: { wood: 1 }, get: { ore: 1 } });
  ok(!r.ok && /only with the supply/.test(r.error), r.error);
  ok(!E.tryApply(st, { t: 'roll' }).ok, 'no dice for player 2');
  // a city that reaches the target wins at once, in player 2's part
  st.players[p].vpCards = st.target - E.vp(st, p) - 1;
  E.apply(st, { t: 'build_city', v });
  eq([st.phase, st.winner], ['over', p]);
});
test('views and saves with 8 seats: huge, paired and p2 pass through; nothing private reaches any seat; old saves load', () => {
  const st = blankN(8);
  for (let q = 0; q < 8; q++) give(st, q, { ore: q + 1 });
  st.players[6].dev.push(takeDev(st, 'knight'));
  E.apply(st, { t: 'end_turn' });
  for (let q = -1; q < 8; q++) {
    const v = E.viewFor(st, q);
    eq([v.paired, v.huge, v.p2, E.actor(v), E.decision(v).player], [true, true, 4, 4, 4]);
    for (let o = 0; o < 8; o++) {
      if (o === q) { eq(v.players[o].hand.ore, o + 1); continue; }
      eq([v.players[o].hand.ore, v.players[o].hand.hidden], [0, o + 1], 'seat ' + q + ' sees the hand of seat ' + o);
      ok(v.players[o].dev.every((c) => c === '?'));
    }
    ok(v.devDeck.every((c) => c === '?') && v.rng === undefined && v.seed === undefined);
  }
  // a game saved before seven and eight players has no `huge`: it loads as not huge, player 2 three seats on
  const old = E.clone(blankN(6));
  delete old.huge;
  eq(E.migrate(old), true);
  eq([old.huge, E.second(old)], [false, 3]);
  eq(E.migrate(E.clone(blankN(8))), false, 'a current game is left alone');
});
test('a full random game with 7 and with 8 players runs from setup to a winner on every scenario', () => {
  for (const n of [7, 8]) {
    for (const sc of SF.SCENARIOS) {
      const st = E.newGame({ seed: 31 + n, scenario: sc.id, players: seats(n), board: { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true } });
      const box = { rng: 5 };
      let parts = 0;
      for (let k = 0; k < 40000 && st.phase !== 'over'; k++) {
        let a = E.randomAction(st, box);
        if (a.t === 'end_turn' && BH.rand(box) < 0.9) a = E.randomAction(st, box);
        if (a.t === 'end_turn' && E.decision(st).paired) { parts++; eq(st.p2, (st.cur + 4) % n); }
        E.apply(st, a);
      }
      eq(st.phase, 'over', sc.id + '/' + n + ' finished');
      ok(E.vp(st, st.winner) >= st.target && st.winner === E.actor(st));
      ok(parts >= st.turn - 2, 'player 2 had a part nearly every turn');
    }
  }
});
test('bots play a whole 8-player game on every 7–8 chart, player 2\'s parts included', () => {
  for (const sc of SF.SCENARIOS) {
    const st = E.newGame({ seed: 77, scenario: sc.id, players: seats(8).map((p, i) => Object.assign(p, { bot: ['easy', 'medium', 'hard'][i % 3] })) });
    let p2 = 0;
    for (let k = 0; k < 20000 && st.phase !== 'over'; k++) {
      const d = E.decision(st);
      const a = SF.Bots.decide(st, d.player);
      if (d.paired && a.t !== 'end_turn') p2++;
      E.apply(st, a);
    }
    eq(st.phase, 'over', sc.id + ' finished');
    ok(p2 > 0, 'player 2 did something in their parts');
  }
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
  for (const sc of SF.SCENARIOS) {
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
