/* Traders & Barbarians — the six scenario islands and their fair generation.
 *
 * Every scenario uses the classic 19-hex island in its 18-hex sea frame (CL.GRID) with the classic nine
 * port slots and port bag. Fixed parts of a layout are always fixed; the rest follows the board
 * options { shuffleTiles, shuffleNumbers, numberMode: 'spiral' | 'random', shufflePorts, fair } exactly like
 * CL.generateBoard (unshuffled parts come from a fixed seed, "spiral" lays the lettered discs A..R from a
 * corner skipping hexes without a disc, "random" keeps the red 6s and 8s apart, `fair` adds the classic
 * terrain/number checks). The base scenario IS CL.generateBoard (same random draws, same island).
 *
 * TB.generateBoard(box, scenario, opts) returns
 *   { grid, hexes: [{terrain, num, letter?, nums?, num2?, barbarians?}], ports: [{edge, type}], robber,
 *     numberMode, spiralStart, extras: {plazas}, layout }
 * hexes[h].nums (when present) lists every number the hex produces on (lake [2,3,11,12]; rivers [12,2]).
 * layout holds the static scenario geometry for the UI and the scenario modules:
 *   all:        neutralSpots [v, v] (Catan for Two), coast (land-sea edges clockwise from the top)
 *   fishing:    lake (hex), fishGrounds [{id, num, hex (the sea hex), notch (vertex), verts [v, notch, v]}]
 *   rivers:     rivers [[hex...], [hex...]] (source to mouth), riverHexes, swamps, bridgeSites [edge...],
 *               riverFlow {hex: {in: side k | -1 (spring), out: side k}}, twelve (hex that also makes 2)
 *   caravans:   wateringHole (hex), trainStarts [{v (hole corner), e (outward edge), k}]
 *   barbarians: castle, desert, coastal [hex...], inner [hex...], coastOrder [hex...] (expel order),
 *               castleEdges [{dice, colour, k, orient, edges}], barbarianStart [hex, hex]
 *   traders:    commodity {quarry, glassworks, ccastle} (hex ids), plazas [{hex, v, corners, paths}],
 *               xEdges [edge...], barbarianStarts [edge, edge, edge]
 * Needs src/core/boardgen.js (BH) and src/classic/core/{topology,cards,boardgen}.js (CL.GRID, fairness checks),
 * plus src/tb/core/{topology,cards}.js. */
(function (root) {
  'use strict';
  const TB = (root.TB = root.TB || {});
  const BH = root.BH;
  const CL = root.CL;
  const GRID = CL.GRID;
  const hot = (n) => n === 6 || n === 8;
  const ring = (q, r) => Math.max(Math.abs(q), Math.abs(r), Math.abs(-q - r));
  TB.GRID = GRID;
  TB.isLandCell = CL.isLandCell;
  TB.ringOf = CL.ringOf;

  const topo0 = () => TB.topo(GRID);
  const H = (q, r) => topo0().hexAt(q, r);
  const fixedTiles = { rng: 0x5eed1234 }, fixedNums = { rng: 0x0badcafe }, fixedPorts = { rng: 0x00c0ffee };
  const fresh = (o) => ({ rng: o.rng });

  // ------------------------------------------------------------------ shared pieces
  /* Fill `slots` with a shuffled `bag` on top of `base` tiles (an array over GRID). */
  function dealTiles(box, fair, base, slots, bag) {
    const topo = topo0();
    let last = null;
    for (let t = 0; t < 5000; t++) {
      const b = BH.shuffle(box, bag.slice());
      const tiles = base.slice();
      slots.forEach((h, i) => { tiles[h] = b[i]; });
      last = tiles;
      if (!fair || CL.tilesFair(topo, tiles)) return tiles;
    }
    return last;
  }

  /* Lay `discs` (values in letter order, with their letters) in the spiral from a corner, skipping hexes
   * where skip(h) is true. */
  function spiralNumbers(box, fair, skip, discs) {
    const { corners } = CL.boardInfo();
    const topo = topo0();
    const order = BH.shuffle(box, corners.slice());
    let first = null;
    for (const c of order) {
      const nums = GRID.map(() => 0);
      const letters = GRID.map(() => '');
      let k = 0;
      for (const h of CL.spiralOrder(c)) {
        if (skip(h) || k >= discs.length) continue;
        nums[h] = discs[k].num;
        letters[h] = discs[k].letter;
        k++;
      }
      const out = { nums, letters, corner: c };
      if (!first) first = out;
      if (!fair || CL.redsApart(topo, nums)) return out;
    }
    return first;
  }

  /* Deal `bag` at random over `slots`; red numbers apart (fair: the full classic checks). */
  function randomNumbers(box, fair, tiles, slots, bag, base) {
    const topo = topo0();
    let last = null;
    for (let t = 0; t < 20000; t++) {
      const b = BH.shuffle(box, bag.slice());
      const nums = base ? base.slice() : GRID.map(() => 0);
      slots.forEach((h, i) => { nums[h] = b[i]; });
      last = nums;
      if (fair ? CL.numbersFair(topo, tiles, nums) : CL.redsApart(topo, nums)) return { nums, letters: null, corner: -1 };
    }
    // the strict checks can be too much for a partly fixed island: fall back to red numbers apart
    for (let t = 0; t < 20000; t++) {
      const b = BH.shuffle(box, bag.slice());
      const nums = base ? base.slice() : GRID.map(() => 0);
      slots.forEach((h, i) => { nums[h] = b[i]; });
      last = nums;
      if (CL.redsApart(topo, nums)) break;
    }
    return { nums: last, letters: null, corner: -1 };
  }

  const discList = (omit) => {
    const out = [];
    const left = (omit || []).slice();
    TB.SPIRAL.forEach((num, i) => {
      const j = left.indexOf(num);
      if (j >= 0) { left.splice(j, 1); return; }
      out.push({ num, letter: String.fromCharCode(65 + i) });
    });
    return out;
  };
  const bagWithout = (bag, omit) => {
    const b = bag.slice();
    for (const x of omit || []) { const i = b.indexOf(x); if (i >= 0) b.splice(i, 1); }
    return b;
  };
  function numbersFor(box, opts, tiles, skip, omit) {
    const mode = opts.numberMode === 'random' ? 'random' : 'spiral';
    const nb = opts.shuffleNumbers ? box : fresh(fixedNums);
    const nf = opts.shuffleNumbers ? opts.fair !== false : true;
    if (mode === 'spiral') return spiralNumbers(nb, nf, skip, discList(omit));
    const { land } = CL.boardInfo();
    const slots = land.filter((h) => !skip(h));
    return randomNumbers(nb, nf, tiles, slots, bagWithout(TB.NUMBER_BAG, omit));
  }
  function ports(box, opts) {
    const { portSlots } = CL.boardInfo();
    const bag = BH.shuffle(opts.shufflePorts ? box : fresh(fixedPorts), TB.PORT_BAG.slice());
    return portSlots.map((edge, i) => ({ edge, type: bag[i] }));
  }
  const mkHexes = (tiles, n) => tiles.map((t, i) => {
    const o = { terrain: t, num: n.nums[i] || 0 };
    if (n.letters && n.letters[i]) o.letter = n.letters[i];
    return o;
  });

  // ------------------------------------------------------------------ layouts
  const L = {};

  L.base = function (box, opts) {
    const c = CL.generateBoard(box, opts);
    return { grid: GRID, hexes: c.hexes, ports: c.ports, robber: c.robber, numberMode: c.numberMode, spiralStart: c.spiralStart, extras: { plazas: [] }, layout: {} };
  };

  L.fishing = function (box, opts) {
    const fair = opts.fair !== false;
    const { land } = CL.boardInfo();
    const topo = topo0();
    const inner = land.filter((h) => CL.ringOf(h) <= 1);
    const tb = opts.shuffleTiles ? box : fresh(fixedTiles);
    const tf = opts.shuffleTiles ? fair : true;
    const bag = bagWithout(TB.TILE_BAG, ['desert']);
    let tiles = null;
    for (let t = 0; t < 5000; t++) {
      const lake = inner[BH.randInt(tb, inner.length)];
      const b = BH.shuffle(tb, bag.slice());
      const tl = GRID.map(() => 'sea');
      tl[lake] = 'lake';
      let i = 0;
      for (const h of land) if (h !== lake) tl[h] = b[i++];
      tiles = tl;
      if (!tf || CL.tilesFair(topo, tl)) break;
    }
    const lake = tiles.indexOf('lake');
    const n = numbersFor(box, opts, tiles, (h) => h === lake, []);
    const hexes = mkHexes(tiles, n);
    hexes[lake].num = 0;
    hexes[lake].nums = TB.LAKE_NUMS.slice();
    const p = ports(box, opts);
    // the six fishing grounds at the coastal notches
    const nb = opts.shuffleNumbers ? box : fresh(fixedNums);
    const gnums = BH.shuffle(nb, TB.FISH_GROUND_NUMS.slice());
    const notches = [[[0, -2], [1, -2]], [[0, -2], [-1, -1]], [[2, -1], [2, 0]], [[2, 0], [1, 1]], [[-2, 1], [-2, 2]], [[-2, 2], [-1, 2]]];
    const fishGrounds = notches.map((pr, id) => {
      const e = topo.edges[topo.sharedEdge(H(pr[0][0], pr[0][1]), H(pr[1][0], pr[1][1]))];
      const isSeaV = (v) => topo.verts[v].hexes.some((h) => !CL.isLandCell(h));
      const notch = isSeaV(e.a) ? e.a : e.b;
      const nv = topo.verts[notch];
      const others = nv.edges.filter((x) => x !== e.id).map((x) => (topo.edges[x].a === notch ? topo.edges[x].b : topo.edges[x].a));
      const sea = nv.hexes.find((h) => !CL.isLandCell(h));
      return { id, num: gnums[id], hex: sea, notch, verts: [others[0], notch, others[1]] };
    });
    return { grid: GRID, hexes, ports: p, robber: -1, numberMode: opts.numberMode === 'random' ? 'random' : 'spiral', spiralStart: n.corner,
      extras: { plazas: [] }, layout: { lake, fishGrounds } };
  };

  L.rivers = function (box, opts) {
    const fair = opts.fair !== false;
    const { land } = CL.boardInfo();
    const topo = topo0();
    const r1 = [[-1, -1, 'mountains'], [-1, 0, 'hills'], [-1, 1, 'pasture'], [-1, 2, 'swamp']];
    const r2 = [[1, -1, 'mountains'], [1, 0, 'hills'], [1, 1, 'swamp']];
    const base = GRID.map(() => 'sea');
    const rivers = [r1, r2].map((r) => r.map(([q, rr, t]) => { const h = H(q, rr); base[h] = t; return h; }));
    const riverHexes = rivers[0].concat(rivers[1]);
    const slots = land.filter((h) => !riverHexes.includes(h));
    const bag = ['forest', 'forest', 'forest', 'forest', 'pasture', 'pasture', 'fields', 'fields', 'fields', 'fields', 'hills', 'mountains'];
    const tiles = dealTiles(opts.shuffleTiles ? box : fresh(fixedTiles), opts.shuffleTiles ? fair : true, base, slots, bag);
    const swamps = [rivers[0][3], rivers[1][2]];
    const n = numbersFor(box, opts, tiles, (h) => swamps.includes(h), [2]);
    const hexes = mkHexes(tiles, n);
    const twelve = hexes.findIndex((x) => x.num === 12);
    if (twelve >= 0) { hexes[twelve].num2 = 2; hexes[twelve].nums = [12, 2]; }
    const bridgeSites = [];
    const riverFlow = {};
    // each river runs down the board (in through the upper-left side e4, out through the lower-right e1);
    // at the swamp it leaves for the sea: the 4-hex river through the swamp's lower-left side (e2, toward
    // (-2,3)), the 3-hex river through its right side (e0, toward (2,1)) - rulebook p.11 art
    const mouthSide = [2, 0];
    rivers.forEach((r, ri) => {
      r.forEach((h, i) => {
        const last = i === r.length - 1;
        const out = last ? mouthSide[ri] : 1;
        riverFlow[h] = { in: i === 0 ? -1 : 4, out };
        bridgeSites.push(topo.hexes[h].e[out]);
      });
    });
    return { grid: GRID, hexes, ports: ports(box, opts), robber: swamps[0], numberMode: opts.numberMode === 'random' ? 'random' : 'spiral', spiralStart: n.corner,
      extras: { plazas: [] }, layout: { rivers, riverHexes, swamps, bridgeSites, riverFlow, twelve } };
  };

  L.caravans = function (box, opts) {
    const fair = opts.fair !== false;
    const { land } = CL.boardInfo();
    const topo = topo0();
    const hole = H(0, 0);
    const base = GRID.map(() => 'sea');
    base[hole] = 'watering';
    const tiles = dealTiles(opts.shuffleTiles ? box : fresh(fixedTiles), opts.shuffleTiles ? fair : true, base, land.filter((h) => h !== hole), bagWithout(TB.TILE_BAG, ['desert']));
    const n = numbersFor(box, opts, tiles, (h) => h === hole, []);
    const hexes = mkHexes(tiles, n);
    const hx = topo.hexes[hole];
    const trainStarts = [0, 2, 4].map((k) => {
      const v = hx.v[k];
      const e = topo.verts[v].edges.find((x) => !hx.e.includes(x));
      return { k, v, e };
    });
    return { grid: GRID, hexes, ports: ports(box, opts), robber: -1, numberMode: opts.numberMode === 'random' ? 'random' : 'spiral', spiralStart: n.corner,
      extras: { plazas: [] }, layout: { wateringHole: hole, trainStarts } };
  };

  L.barbarians = function (box, opts) {
    const fair = opts.fair !== false;
    const topo = topo0();
    // [q, r, 'C' coastal | 'I' inner | terrain, printed number]
    const spots = [
      [0, -2, 'C', 3], [1, -2, 'C', 8], [2, -2, 'desert', 0],
      [-1, -1, 'C', 9], [0, -1, 'I', 4], [1, -1, 'I', 5], [2, -1, 'C', 10],
      [-2, 0, 'C', 12], [-1, 0, 'I', 6], [0, 0, 'I', 10], [1, 0, 'I', 8], [2, 0, 'C', 11],
      [-2, 1, 'C', 4], [-1, 1, 'I', 9], [0, 1, 'I', 3], [1, 1, 'C', 5],
      [-2, 2, 'castle', 0], [-1, 2, 'C', 6], [0, 2, 'C', 2],
    ];
    const base = GRID.map(() => 'sea');
    const printed = GRID.map(() => 0);
    const coastal = [], inner = [];
    let castle = -1, desert = -1;
    for (const [q, r, k, num] of spots) {
      const h = H(q, r);
      printed[h] = num;
      if (k === 'C') coastal.push(h);
      else if (k === 'I') inner.push(h);
      else { base[h] = k; if (k === 'castle') castle = h; else desert = h; }
    }
    const tb = opts.shuffleTiles ? box : fresh(fixedTiles);
    const tf = opts.shuffleTiles ? fair : true;
    const cBag = ['hills', 'hills', 'forest', 'forest', 'pasture', 'pasture', 'pasture', 'fields', 'fields', 'mountains'];
    const iBag = ['hills', 'forest', 'pasture', 'fields', 'fields', 'mountains', 'mountains'];
    let tiles = null;
    for (let t = 0; t < 5000; t++) {
      const cb = BH.shuffle(tb, cBag.slice()), ib = BH.shuffle(tb, iBag.slice());
      const tl = base.slice();
      coastal.forEach((h, i) => { tl[h] = cb[i]; });
      inner.forEach((h, i) => { tl[h] = ib[i]; });
      tiles = tl;
      if (!tf || CL.tilesFair(topo, tl)) break;
    }
    let nums = printed;
    if (opts.shuffleNumbers) {
      const ok = (ns) => (fair ? CL.numbersFair(topo, tiles, ns) : CL.redsApart(topo, ns));
      let last = null, found = false;
      for (let t = 0; t < 20000 && !found; t++) {
        const cb = BH.shuffle(box, [2, 3, 4, 5, 6, 8, 9, 10, 11, 12]), ib = BH.shuffle(box, [3, 4, 5, 6, 8, 9, 10]);
        const ns = GRID.map(() => 0);
        coastal.forEach((h, i) => { ns[h] = cb[i]; });
        inner.forEach((h, i) => { ns[h] = ib[i]; });
        last = ns;
        if (ok(ns)) found = true;
      }
      for (let t = 0; t < 20000 && !CL.redsApart(topo, last); t++) {
        const cb = BH.shuffle(box, [2, 3, 4, 5, 6, 8, 9, 10, 11, 12]), ib = BH.shuffle(box, [3, 4, 5, 6, 8, 9, 10]);
        const ns = GRID.map(() => 0);
        coastal.forEach((h, i) => { ns[h] = cb[i]; });
        inner.forEach((h, i) => { ns[h] = ib[i]; });
        last = ns;
      }
      nums = last;
    }
    const hexes = tiles.map((t, i) => ({ terrain: t, num: nums[i] || 0 }));
    const barbarianStart = [12, 2].map((num) => coastal.find((h) => nums[h] === num));
    for (const h of barbarianStart) hexes[h].barbarians = 1;
    const order = [[-2, 1], [-2, 0], [-1, -1], [0, -2], [1, -2], [2, -1], [2, 0], [1, 1], [0, 2], [-1, 2]].map(([q, r]) => H(q, r));
    const castleEdges = TB.CASTLE_COLOURS.map((c) => ({ dice: c.dice.slice(), colour: c.colour, k: c.k.slice(), orient: c.orient, edges: c.k.map((k) => topo.hexes[castle].e[k]) }));
    return { grid: GRID, hexes, ports: ports(box, opts), robber: -1, numberMode: 'fixed', spiralStart: -1,
      extras: { plazas: [] }, layout: { castle, desert, coastal, inner, coastOrder: order, castleEdges, barbarianStart } };
  };

  L.traders = function (box, opts) {
    const fair = opts.fair !== false;
    const { land } = CL.boardInfo();
    const topo = topo0();
    const commodity = { quarry: H(2, -2), ccastle: H(-2, 0), glassworks: H(0, 2) };
    const base = GRID.map(() => 'sea');
    for (const k in commodity) base[commodity[k]] = k;
    const cHexes = Object.values(commodity);
    const slots = land.filter((h) => !cHexes.includes(h));
    const bag = ['forest', 'forest', 'forest', 'forest', 'pasture', 'pasture', 'pasture', 'fields', 'fields', 'fields', 'hills', 'hills', 'hills', 'mountains', 'mountains', 'mountains'];
    const tiles = dealTiles(opts.shuffleTiles ? box : fresh(fixedTiles), opts.shuffleTiles ? fair : true, base, slots, bag);
    const n = numbersFor(box, opts, tiles, (h) => cHexes.includes(h), [2, 12]);
    const hexes = mkHexes(tiles, n);
    const plazaDefs = [], xEdges = [];
    for (const k of ['quarry', 'glassworks', 'ccastle']) {
      const h = commodity[k];
      const hx = topo.hexes[h];
      const corners = [];
      for (let c = 0; c < 6; c++) if (topo.verts[hx.v[c]].hexes.some((y) => y !== h && CL.isLandCell(y))) corners.push(c);
      plazaDefs.push({ hex: h, corners });
      for (const e of hx.e) if (topo.edges[e].hexes.some((y) => !CL.isLandCell(y))) xEdges.push(e);
    }
    const extras = { plazas: plazaDefs };
    const t2 = TB.topo(GRID, extras);
    const plazas = plazaDefs.map((p) => ({ hex: p.hex, v: t2.hexes[p.hex].plaza, corners: p.corners.slice(), paths: t2.hexes[p.hex].paths.slice() }));
    const barbarianStarts = [[[1, -2], [1, -1]], [[-1, 0], [-2, 1]], [[0, 1], [1, 1]]].map(([a, b]) => topo.sharedEdge(H(a[0], a[1]), H(b[0], b[1])));
    return { grid: GRID, hexes, ports: ports(box, opts), robber: -1, numberMode: opts.numberMode === 'random' ? 'random' : 'spiral', spiralStart: n.corner,
      extras, layout: { commodity, plazas, xEdges, barbarianStarts } };
  };

  TB.LAYOUTS = L;

  // ================================================================== the 5–6 player islands
  /* With five or six players every scenario has a bigger island. Base, Fishing, Rivers, Merchant Trains and
   * Barbarian Attack use the 30-hex island of the 5–6 player box (CL.GRID_BIG: rows 3-4-5-6-5-4-3 in a frame of
   * 22 sea hexes). Traders & Barbarians adds two frame pieces and lays a 37-hex island (rows 4-5-6-7-6-5-4, a
   * hexagon three hexes from its centre, in a frame of 24 sea hexes: TB.GRID_TB). Coordinates are axial {q, r}
   * as everywhere (the k-th hex of a row is the k-th q present in it). The fixed parts follow the 5–6 player
   * rulebook diagrams (see DESIGN.md "Five and six players"); the rest follows the board options as for 3–4. */
  const GRID_BIG = CL.GRID_BIG;
  const GRID_TB = [];
  for (let r = -4; r <= 4; r++) for (let q = -4; q <= 4; q++) if (ring(q, r) <= 4) GRID_TB.push({ q, r });
  TB.GRID_BIG = GRID_BIG;
  TB.GRID_TB = GRID_TB;

  /* Static facts about a big island, in the shape of CL.boardInfo: {grid, topo, land, sea, isLand, layer,
   * depth, coast, corners}. The 30-hex island is CL.boardInfo(CL.GRID_BIG); the traders island is worked out
   * here the same way. */
  /* The traders island of the 7–8 box (this project's own design): 52 hexes in rows of 5-6-7-8-8-7-6-5, the
   * 44-hex island one hex wider in every row (q in [-3, 4], r in [-4, 3], q + r in [-4, 4]), ringed by sea. It
   * turns into itself about the middle of the side between (0, 0) and (1, -1): (q, r) -> (1 - q, -1 - r). */
  const tbhLand = (q, r) => q >= -3 && q <= 4 && r >= -4 && r <= 3 && q + r >= -4 && q + r <= 4;
  const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];
  const GRID_TBH = [];
  for (let r = -5; r <= 4; r++) for (let q = -4; q <= 5; q++) if (tbhLand(q, r) || NB.some(([dq, dr]) => tbhLand(q + dq, r + dr))) GRID_TBH.push({ q, r });
  TB.GRID_TBH = GRID_TBH;
  TB.GRID_HUGE = CL.GRID_HUGE;

  /* Static facts about a big island, in the shape of CL.boardInfo: {grid, topo, land, sea, isLand, layer,
   * depth, coast, corners}. The 30- and 44-hex islands are CL.boardInfo's; the two traders islands are worked
   * out here the same way. */
  const tbInfos = new Map();
  TB.boardInfo = function (grid) {
    if (grid !== GRID_TB && grid !== GRID_TBH) return CL.boardInfo(grid);
    if (tbInfos.has(grid)) return tbInfos.get(grid);
    const huge = grid === GRID_TBH;
    const topo = TB.topo(grid);
    const isLand = grid.map((g) => (huge ? tbhLand(g.q, g.r) : ring(g.q, g.r) <= 3));
    const land = [], sea = [];
    grid.forEach((g, i) => (isLand[i] ? land : sea).push(i));
    // layer: 1 on the coast, one more for each hex further in
    const layer = grid.map(() => 0);
    let front = land.filter((h) => topo.hexes[h].adj.some((y) => !isLand[y]) || topo.hexes[h].adj.length < 6);
    for (let d = 1; front.length; d++) {
      for (const h of front) layer[h] = d;
      front = [...new Set([].concat(...front.map((h) => topo.hexes[h].adj)))].filter((y) => isLand[y] && !layer[y]);
    }
    const depth = Math.max.apply(null, layer);
    let cx = 0, cy = 0;
    for (const h of land) { cx += topo.hexes[h].x; cy += topo.hexes[h].y; }
    const centre = { x: Math.round((cx / land.length) * 1e6) / 1e6 || 0, y: Math.round((cy / land.length) * 1e6) / 1e6 || 0 };
    const ang = (x, y) => { let a = Math.atan2(x - centre.x, -(y - centre.y)); if (a < 0) a += Math.PI * 2; return a; };
    const coast = topo.edges
      .filter((e) => e.hexes.length === 2 && isLand[e.hexes[0]] !== isLand[e.hexes[1]])
      .map((e) => e.id)
      .sort((a, b) => ang(topo.edges[a].x, topo.edges[a].y) - ang(topo.edges[b].x, topo.edges[b].y));
    const corners = land.filter((h) => layer[h] === 1 && topo.hexes[h].adj.filter((y) => !isLand[y]).length === 3);
    const info = { grid, big: true, huge, topo, land, sea, isLand, layer, depth, centre, coast, portSlots: [], corners };
    tbInfos.set(grid, info);
    return info;
  };
  /* The island a scenario uses with this many players (n >= 5: a big one; n >= 7: a huge one). */
  TB.gridFor = (scenario, n) => (n >= 7 ? (scenario === 'traders' ? GRID_TBH : CL.GRID_HUGE)
    : n >= 5 ? (scenario === 'traders' ? GRID_TB : GRID_BIG) : GRID);
  TB.isBig = (n) => n >= 5;
  TB.isHuge = (n) => n >= 7;
  // the clump limit for the fair terrain check on a big island
  const clumpsFor = (grid) => (grid === CL.GRID_HUGE || grid === GRID_TBH ? CL.HUGE_CLUMPS : CL.BIG_CLUMPS);

  const bigTopo = (grid) => TB.topo(grid);
  const HB = (grid, q, r) => bigTopo(grid).hexAt(q, r);

  /* Fill `slots` with a shuffled `bag` on top of `base` (big island: the loosened clump limit). */
  function dealBig(box, fair, grid, base, slots, bag) {
    const topo = bigTopo(grid);
    let last = null;
    for (let t = 0; t < 5000; t++) {
      const b = BH.shuffle(box, bag.slice());
      const tiles = base.slice();
      slots.forEach((h, i) => { tiles[h] = b[i]; });
      last = tiles;
      if (!fair || CL.tilesFair(topo, tiles, clumpsFor(grid))) return tiles;
    }
    return last;
  }

  // how many ways a number layout breaks the classic fair rules (0 exactly when CL.numbersFair holds)
  function numberFaults(topo, tiles, nums) {
    let n = 0;
    for (const e of topo.edges) {
      if (e.hexes.length < 2) continue;
      const a = nums[e.hexes[0]], b = nums[e.hexes[1]];
      if (!a || !b) continue;
      if (hot(a) && hot(b)) n++;
      if (a === b) n++;
      if ((a === 2 && b === 12) || (a === 12 && b === 2)) n++;
    }
    for (const v of topo.verts) {
      let s = 0;
      for (const h of v.hexes) s += BH.PIPS[nums[h]] || 0;
      if (s > 12) n++;
    }
    const tot = {}, cnt = {}, hots = {};
    tiles.forEach((t, i) => {
      if (!nums[i] || !TB.TERRAIN[t] || !TB.TERRAIN[t].res) return;
      tot[t] = (tot[t] || 0) + BH.PIPS[nums[i]];
      cnt[t] = (cnt[t] || 0) + 1;
      if (hot(nums[i])) hots[t] = (hots[t] || 0) + 1;
    });
    for (const t in tot) {
      const avg = tot[t] / cnt[t];
      if (avg < 2.6 || avg > 3.9) n++;
      if ((hots[t] || 0) > 3) n++;
    }
    return n;
  }
  const redFaults = (topo, nums) => topo.edges.filter((e) => e.hexes.length === 2 && hot(nums[e.hexes[0]]) && hot(nums[e.hexes[1]])).length;

  /* Random discs for a big island: a shuffle, then pairwise swaps that never add a fault, until none is left
   * (fair: the classic checks; otherwise only red numbers apart). Always ends with the reds apart. */
  function settleNumbers(box, fair, grid, tiles, slots, bag) {
    const topo = bigTopo(grid);
    const faults = fair ? (ns) => numberFaults(topo, tiles, ns) : (ns) => redFaults(topo, ns);
    let last = null;
    for (let round = 0; round < 40; round++) {
      const b = BH.shuffle(box, bag.slice());
      const nums = grid.map(() => 0);
      slots.forEach((h, i) => { nums[h] = b[i]; });
      last = nums;
      let f = faults(nums);
      for (let step = 0; f > 0 && step < 3000; step++) {
        const a = slots[BH.randInt(box, slots.length)], c = slots[BH.randInt(box, slots.length)];
        if (nums[a] === nums[c]) continue;
        const t = nums[a]; nums[a] = nums[c]; nums[c] = t;
        const now = faults(nums);
        if (now <= f) f = now;
        else { nums[c] = nums[a]; nums[a] = t; }
      }
      if (!f) return nums;
    }
    if (fair) return settleNumbers(box, false, grid, tiles, slots, bag);
    return last;
  }

  /* The 28 lettered discs of the 5–6 box laid in the rulebook spiral from a corner of the 30-hex island,
   * skipping hexes where skip(h) is true. */
  function spiralBig(box, fair, skip, grid, set) {
    grid = grid || GRID_BIG;
    set = set || CL.BIG;
    const info = CL.boardInfo(grid);
    const topo = bigTopo(grid);
    const order = BH.shuffle(box, info.corners.slice());
    let first = null;
    for (const c of order) {
      const nums = grid.map(() => 0);
      const letters = grid.map(() => '');
      let k = 0;
      for (const h of CL.spiralOrder(c, grid)) {
        if (skip(h) || k >= set.SPIRAL.length) continue;
        nums[h] = set.SPIRAL[k];
        letters[h] = CL.discLetter(k);
        k++;
      }
      const out = { nums, letters, corner: c };
      if (!first) first = out;
      if (!fair || CL.redsApart(topo, nums)) return out;
    }
    return first;
  }
  /* (grid, set: the 7–8 island and CL.HUGE; `omit`: discs left in the box, in random mode; in spiral mode the
   * spiral simply runs out of hexes before its last discs) */
  function numbersBig(box, opts, tiles, skip, grid, set, omit) {
    grid = grid || GRID_BIG;
    set = set || CL.BIG;
    const mode = opts.numberMode === 'random' ? 'random' : 'spiral';
    const nb = opts.shuffleNumbers ? box : fresh(fixedNums);
    const nf = opts.shuffleNumbers ? opts.fair !== false : true;
    if (mode === 'spiral') return spiralBig(nb, nf, skip, grid, set);
    const slots = CL.boardInfo(grid).land.filter((h) => !skip(h));
    return { nums: settleNumbers(nb, nf, grid, tiles, slots, bagWithout(set.NUMBER_BAG, omit)), letters: null, corner: -1 };
  }
  /* The eleven harbours of the 5–6 frame as every scenario diagram of the Traders & Barbarians 5–6 rulebook
   * shows them: [q, r, side k] of the land hex each one faces (the fishing grounds sit on the frame pieces in
   * between). The base scenario keeps the Oakhaven island's own slots. */
  const BIG_PORTS = [[1, -3, 4], [2, -3, 5], [2, -2, 0], [1, 1, 0], [-1, 3, 0], [-2, 3, 1], [-3, 3, 2], [-3, 2, 3], [-3, 0, 3], [-1, -2, 3], [0, -3, 3]];
  const bigPortSlots = () => BIG_PORTS.map(([q, r, k]) => bigTopo(GRID_BIG).hexes[HB(GRID_BIG, q, r)].e[k]);
  function portsBig(box, opts, slots, portBag) {
    const bag = BH.shuffle(opts.shufflePorts ? box : fresh(fixedPorts), (portBag || CL.BIG.PORT_BAG).slice());
    return (slots || bigPortSlots()).map((edge, i) => ({ edge, type: bag[i] }));
  }
  const mode = (opts) => (opts.numberMode === 'random' ? 'random' : 'spiral');
  /* the river / train / notch helpers: which side k of hex a faces hex b (-1 when they do not touch) */
  const sideTo = (grid, a, b) => { const topo = bigTopo(grid); const e = topo.sharedEdge(a, b); return e < 0 ? -1 : topo.hexes[a].e.indexOf(e); };

  /* What tells one big island from another: the 5–6 kit below; the 7–8 kit (HUGE_KIT) further down. */
  const BIG_KIT = {
    grid: GRID_BIG,
    set: CL.BIG,
    portSlots: () => bigPortSlots(),
    fishing: {
      lakeNums: TB.LAKE_NUMS_BIG,
      groundNums: TB.FISH_GROUND_NUMS_BIG,
      notches: [[[1, -3], [2, -3]], [[2, -3], [2, -2]], [[2, -1], [2, 0]], [[1, 1], [0, 2]],
        [[-3, 3], [-2, 3]], [[-3, 2], [-3, 3]], [[-3, 0], [-3, 1]], [[-2, -1], [-3, 0]]],
    },
    rivers: {
      defs: [
        { hexes: [[-2, 0, 'mountains'], [-2, 1, 'hills'], [-2, 2, 'pasture'], [-2, 3, 'swamp']], mouth: [-2, 4] },
        { hexes: [[-1, -1, 'mountains'], [0, -2, 'hills'], [1, -3, 'swamp']], mouth: [1, -4] },
        { hexes: [[0, 0, 'mountains'], [1, 0, 'pasture'], [2, 0, 'pasture']], mouth: [3, 0] },
      ],
      tiles: TB.RIVER_TILES_BIG,
    },
    caravans: { holes: [[-1, -1], [0, 1]], tilesOut: ['desert', 'desert'], discsOut: [] },
    barbarians: {
      box: TB.BARB_BIG,
      spots: [
        [0, -3, 'C', 12], [1, -3, 'C', 9], [2, -3, 'C', 3],
        [-1, -2, 'C', 4], [0, -2, 'I', 5], [1, -2, 'I', 10], [2, -2, 'C', 8],
        [-2, -1, 'C', 5], [-1, -1, 'I', 11], [0, -1, 'I', 6], [1, -1, 'I', 3], [2, -1, 'desert', 0],
        [-3, 0, 'castle', 0], [-2, 0, 'I', 8], [-1, 0, 'I', 10], [0, 0, 'I', 4], [1, 0, 'I', 6], [2, 0, 'castle', 0],
        [-3, 1, 'desert', 0], [-2, 1, 'I', 3], [-1, 1, 'I', 8], [0, 1, 'I', 11], [1, 1, 'C', 9],
        [-3, 2, 'C', 6], [-2, 2, 'I', 4], [-1, 2, 'I', 9], [0, 2, 'C', 10],
        [-3, 3, 'C', 2], [-2, 3, 'C', 5], [-1, 3, 'C', 11],
      ],
      expelFrom: [-2, -1],
    },
    traders: {
      grid: GRID_TB,
      commodities: [
        { at: [0, -3], key: 'quarry', old: true }, { at: [3, -3], key: 'glassworks', old: false },
        { at: [-3, 0], key: 'glassworks', old: false }, { at: [0, 0], key: 'ccastle', old: false },
        { at: [3, 0], key: 'quarry', old: false }, { at: [-3, 3], key: 'quarry', old: false },
        { at: [0, 3], key: 'glassworks', old: true },
      ],
      printed: [
        [1, -3, 6], [2, -3, 10],
        [-1, -2, 4], [1, -2, 3], [2, -2, 12], [3, -2, 8],
        [-2, -1, 3], [-1, -1, 5], [0, -1, 10], [1, -1, 5], [2, -1, 9], [3, -1, 11],
        [-2, 0, 8], [-1, 0, 12], [1, 0, 2], [2, 0, 6],
        [-3, 1, 11], [-2, 1, 9], [-1, 1, 4], [0, 1, 9], [1, 1, 5], [2, 1, 3],
        [-3, 2, 6], [-2, 2, 2], [-1, 2, 11], [1, 2, 4],
        [-2, 3, 10], [-1, 3, 8],
      ],
      deserts: [[0, -2], [0, 2]],
      ports: [[1, -3, 4], [0, -3, 3], [-1, -2, 3], [-3, 0, 3], [-3, 2, 3], [-3, 3, 2], [-1, 3, 1], [0, 3, 0], [2, 1, 0], [3, -2, 0], [3, -3, 5]],
      barbarians: [[[2, -3], [2, -2]], [[-2, 0], [-3, 1]], [[0, 2], [1, 2]]],
    },
  };

  const LB = {};

  LB.base = function (box, opts) {
    const c = CL.generateBoard(box, Object.assign({}, opts, { players: 5 }));
    return { grid: GRID_BIG, hexes: c.hexes, ports: c.ports, robber: c.robber, numberMode: c.numberMode, spiralStart: c.spiralStart, extras: { plazas: [] }, layout: {} };
  };

  /* Fishing: the two deserts become the two lakes (the second lake fishes on 4 and 10), placed at random in the
   * inner 14 hexes; 28 discs on the other hexes; eight fishing grounds at the frame's notches without a port. */
  LB.fishing = function (box, opts, kit) {
    const K = kit || BIG_KIT;
    const G = K.grid;
    const fair = opts.fair !== false;
    const info = CL.boardInfo(G);
    const topo = bigTopo(G);
    const inner = info.land.filter((h) => info.layer[h] >= 2);
    const tb = opts.shuffleTiles ? box : fresh(fixedTiles);
    const tf = opts.shuffleTiles ? fair : true;
    const bag = bagWithout(K.set.TILE_BAG, ['desert', 'desert']);
    let tiles = null, lakes = null;
    for (let t = 0; t < 5000; t++) {
      const a = inner[BH.randInt(tb, inner.length)];
      let b = a;
      while (b === a) b = inner[BH.randInt(tb, inner.length)];
      const sh = BH.shuffle(tb, bag.slice());
      const tl = G.map(() => 'sea');
      tl[a] = 'lake'; tl[b] = 'lake';
      let i = 0;
      for (const h of info.land) if (h !== a && h !== b) tl[h] = sh[i++];
      tiles = tl; lakes = [a, b];
      if (!tf || CL.tilesFair(topo, tl, clumpsFor(G))) break;
    }
    const n = numbersBig(box, opts, tiles, (h) => lakes.includes(h), G, K.set);
    const hexes = mkHexes(tiles, n);
    lakes.forEach((h, i) => { hexes[h].num = 0; hexes[h].nums = K.fishing.lakeNums[i].slice(); delete hexes[h].letter; });
    const p = portsBig(box, opts, K.portSlots(), K.set.PORT_BAG);
    const nb = opts.shuffleNumbers ? box : fresh(fixedNums);
    const gnums = BH.shuffle(nb, K.fishing.groundNums.slice());
    const notches = K.fishing.notches;
    const fishGrounds = notches.map((pr, id) => {
      const e = topo.edges[topo.sharedEdge(HB(G, pr[0][0], pr[0][1]), HB(G, pr[1][0], pr[1][1]))];
      const isSeaV = (v) => topo.verts[v].hexes.some((h) => !info.isLand[h]) || topo.verts[v].hexes.length < 3;
      const notch = isSeaV(e.a) ? e.a : e.b;
      const nv = topo.verts[notch];
      const others = nv.edges.filter((x) => x !== e.id).map((x) => (topo.edges[x].a === notch ? topo.edges[x].b : topo.edges[x].a));
      const sea = nv.hexes.find((h) => !info.isLand[h]);
      return { id, num: gnums[id], hex: sea, notch, verts: [others[0], notch, others[1]] };
    });
    return { grid: G, hexes, ports: p, robber: -1, numberMode: mode(opts), spiralStart: n.corner,
      extras: { plazas: [] }, layout: { lake: lakes[0], lakes, fishGrounds } };
  };

  /* Rivers: three rivers. The 4-hex river (mountains, hills, pasture, swamp) runs down the left of the island,
   * the 3-hex river (mountains, hills, swamp) up to the top coast, and the new river of the 5–6 box (mountains,
   * pasture, pasture) east to the right-hand coast, with no swamp. 28 discs skip the two swamps; the 2 is not
   * moved onto the 12's hex. Bridge sites: every side between two hexes of one river and each river's mouth. */
  LB.rivers = function (box, opts, kit) {
    const K = kit || BIG_KIT;
    const G = K.grid;
    const fair = opts.fair !== false;
    const info = CL.boardInfo(G);
    const topo = bigTopo(G);
    const defs = K.rivers.defs;
    const base = G.map(() => 'sea');
    const rivers = defs.map((d) => d.hexes.map(([q, r, t]) => { const h = HB(G, q, r); base[h] = t; return h; }));
    const riverHexes = [].concat(...rivers);
    const slots = info.land.filter((h) => !riverHexes.includes(h));
    // the river tiles are their own pieces; the rest of the island is the terrain hexes left in the boxes
    const tiles = dealBig(opts.shuffleTiles ? box : fresh(fixedTiles), opts.shuffleTiles ? fair : true, G, base, slots, K.rivers.tiles.slice());
    const swamps = rivers.map((r) => r[r.length - 1]).filter((h) => tiles[h] === 'swamp');
    const n = numbersBig(box, opts, tiles, (h) => swamps.includes(h), G, K.set);
    const hexes = mkHexes(tiles, n);
    const bridgeSites = [];
    const riverFlow = {};
    rivers.forEach((r, ri) => {
      const mouth = HB(G, defs[ri].mouth[0], defs[ri].mouth[1]);
      r.forEach((h, i) => {
        const next = i === r.length - 1 ? mouth : r[i + 1];
        const out = sideTo(G, h, next);
        riverFlow[h] = { in: i === 0 ? -1 : sideTo(G, h, r[i - 1]), out };
        bridgeSites.push(topo.hexes[h].e[out]);
      });
    });
    return { grid: G, hexes, ports: portsBig(box, opts, K.portSlots(), K.set.PORT_BAG), robber: swamps[0], numberMode: mode(opts), spiralStart: n.corner,
      extras: { plazas: [] }, layout: { rivers, riverHexes, swamps, bridgeSites, riverFlow, twelve: -1 } };
  };

  /* Merchant Trains: two watering holes (second hex of the second row from the top and fourth hex of the
   * second row from the bottom); the deserts are out; 28 discs on the other 28 hexes; three train starts at
   * each watering hole (outward sides from its corners k0, k2, k4). */
  LB.caravans = function (box, opts, kit) {
    const K = kit || BIG_KIT;
    const G = K.grid;
    const fair = opts.fair !== false;
    const info = CL.boardInfo(G);
    const topo = bigTopo(G);
    const holes = K.caravans.holes.map(([q, r]) => HB(G, q, r));
    const base = G.map(() => 'sea');
    for (const h of holes) base[h] = 'watering';
    const tiles = dealBig(opts.shuffleTiles ? box : fresh(fixedTiles), opts.shuffleTiles ? fair : true, G, base, info.land.filter((h) => !holes.includes(h)), bagWithout(K.set.TILE_BAG, K.caravans.tilesOut));
    const n = numbersBig(box, opts, tiles, (h) => holes.includes(h), G, K.set, K.caravans.discsOut);
    const hexes = mkHexes(tiles, n);
    const trainStarts = [];
    holes.forEach((hole, hi) => {
      const hx = topo.hexes[hole];
      for (const k of [0, 2, 4]) {
        const v = hx.v[k];
        const e = topo.verts[v].edges.find((x) => !hx.e.includes(x));
        trainStarts.push({ k, v, e, hole, holeIndex: hi });
      }
    });
    return { grid: G, hexes, ports: portsBig(box, opts, K.portSlots(), K.set.PORT_BAG), robber: -1, numberMode: mode(opts), spiralStart: n.corner,
      extras: { plazas: [] }, layout: { wateringHole: holes[0], wateringHoles: holes, trainStarts } };
  };

  /* Barbarian Attack: printed island of the 5–6 rulebook. Two castles (left and right ends of the middle row,
   * turned the same way) and two deserts; 12 coastal hexes (C) and 14 inner hexes (I) with printed numbers (one
   * 2 and one 12 are out). Coastal terrain: 3 hills, 3 forest, 2 pasture, 2 fields, 2 mountains; inner: 2 hills,
   * 2 forest, 3 pasture, 4 fields, 3 mountains. Two coastal hexes show 5 and two show 9. */
  LB.barbarians = function (box, opts, kit) {
    const K = kit || BIG_KIT;
    const G = K.grid;
    const BB = K.barbarians.box;
    const fair = opts.fair !== false;
    const topo = bigTopo(G);
    const spots = K.barbarians.spots;
    const base = G.map(() => 'sea');
    const printed = G.map(() => 0);
    const coastal = [], inner = [], castles = [], deserts = [];
    for (const [q, r, k, num] of spots) {
      const h = HB(G, q, r);
      printed[h] = num;
      if (k === 'C') coastal.push(h);
      else if (k === 'I') inner.push(h);
      else { base[h] = k; (k === 'castle' ? castles : deserts).push(h); }
    }
    const tb = opts.shuffleTiles ? box : fresh(fixedTiles);
    const tf = opts.shuffleTiles ? fair : true;
    const cBag = BB.coastalTiles, iBag = BB.innerTiles;
    let tiles = null;
    for (let t = 0; t < 5000; t++) {
      const cb = BH.shuffle(tb, cBag.slice()), ib = BH.shuffle(tb, iBag.slice());
      const tl = base.slice();
      coastal.forEach((h, i) => { tl[h] = cb[i]; });
      inner.forEach((h, i) => { tl[h] = ib[i]; });
      tiles = tl;
      if (!tf || CL.tilesFair(topo, tl, clumpsFor(G))) break;
    }
    let nums = printed;
    if (opts.shuffleNumbers) {
      // coastal and inner numbers are dealt separately, each settled until the rules hold
      const cn = settleNumbers(box, fair, G, tiles, coastal, BB.coastalNums);
      nums = settleNumbersOn(box, fair, G, tiles, inner, BB.innerNums, cn);
    }
    const hexes = tiles.map((t, i) => ({ terrain: t, num: nums[i] || 0 }));
    const barbarianStart = [12, 2].map((num) => coastal.find((h) => nums[h] === num)).filter((h) => h != null);
    for (const h of barbarianStart) hexes[h].barbarians = 1;
    // expelling: from the coastal hex beside the left castle at its upper left (the 5), clockwise round the coast
    const ring1 = CL.boardInfo(G).land.filter((h) => coastal.includes(h));
    const c0 = K.barbarians.centre || { x: 0, y: 0 };
    const ang = (h) => { let a = Math.atan2(topo.hexes[h].x - c0.x, -(topo.hexes[h].y - c0.y)); if (a < 0) a += Math.PI * 2; return a; };
    const startH = HB(G, K.barbarians.expelFrom[0], K.barbarians.expelFrom[1]);
    const a0 = ang(startH);
    const order = ring1.slice().sort((x, y) => ((ang(x) - a0 + 4 * Math.PI) % (2 * Math.PI)) - ((ang(y) - a0 + 4 * Math.PI) % (2 * Math.PI)));
    const castleEdges = TB.CASTLE_COLOURS.map((c) => ({ dice: c.dice.slice(), colour: c.colour, k: c.k.slice(), orient: c.orient,
      edges: [].concat(...castles.map((ch) => c.k.map((k) => topo.hexes[ch].e[k]))) }));
    return { grid: G, hexes, ports: portsBig(box, opts, K.portSlots(), K.set.PORT_BAG), robber: -1, numberMode: 'fixed', spiralStart: -1,
      extras: { plazas: [] }, layout: { castle: castles[0], castles, desert: deserts[0], deserts, coastal, inner, coastOrder: order, castleEdges, barbarianStart } };
  };
  /* settleNumbers for one group of hexes while other hexes already hold numbers (`base`). */
  function settleNumbersOn(box, fair, grid, tiles, slots, bag, base) {
    const topo = bigTopo(grid);
    const faults = fair ? (ns) => numberFaults(topo, tiles, ns) : (ns) => redFaults(topo, ns);
    let best = null, bf = Infinity;
    for (let round = 0; round < 40; round++) {
      const b = BH.shuffle(box, bag.slice());
      const nums = base.slice();
      slots.forEach((h, i) => { nums[h] = b[i]; });
      let f = faults(nums);
      for (let step = 0; f > 0 && step < 3000; step++) {
        const a = slots[BH.randInt(box, slots.length)], c = slots[BH.randInt(box, slots.length)];
        if (nums[a] === nums[c]) continue;
        const t = nums[a]; nums[a] = nums[c]; nums[c] = t;
        const now = faults(nums);
        if (now <= f) f = now;
        else { nums[c] = nums[a]; nums[a] = t; }
      }
      if (!f) return nums;
      // with the coast already fixed the full checks may be out of reach: keep the reds apart at least
      if (redFaults(topo, nums) === 0 && f < bf) { bf = f; best = nums; }
    }
    if (best) return best;
    return fair ? settleNumbersOn(box, false, grid, tiles, slots, bag, base) : base;
  }

  /* Traders & Barbarians: the 37-hex island. Three quarries and three glassworks at the six corners (the
   * top-left quarry and bottom-right glassworks are the 3–4 player hexes: four interior paths and "X" coast
   * sides; the other four are the new hexes: six interior paths and coast sides that take roads) and the new
   * castle in the centre (six paths). Two deserts. The 28 terrain hexes of the two boxes fill the rest at
   * random; the 28 discs of the 5–6 box lie as printed (or shuffled with "shuffle numbers"). 3 barbarians. */
  LB.traders = function (box, opts, kit) {
    const K = kit || BIG_KIT;
    const G = K.traders.grid;
    const fair = opts.fair !== false;
    const info = TB.boardInfo(G);
    const topo = bigTopo(G);
    const H3 = (q, r) => HB(G, q, r);
    const cdefs = K.traders.commodities;
    const printed = K.traders.printed;
    const base = G.map(() => 'sea');
    const commodityList = cdefs.map((c) => { const h = H3(c.at[0], c.at[1]); base[h] = c.key; return { hex: h, key: c.key, old: c.old }; });
    const deserts = K.traders.deserts.map(([q, r]) => H3(q, r));
    for (const h of deserts) base[h] = 'desert';
    const slots = printed.map(([q, r]) => H3(q, r));
    const tiles = dealBig(opts.shuffleTiles ? box : fresh(fixedTiles), opts.shuffleTiles ? fair : true, G, base, slots, bagWithout(K.set.TILE_BAG, ['desert', 'desert']));
    let nums = G.map(() => 0);
    printed.forEach(([q, r, n]) => { nums[H3(q, r)] = n; });
    if (opts.shuffleNumbers) nums = settleNumbers(box, fair, G, tiles, slots, printed.map((x) => x[2]));
    const hexes = tiles.map((t, i) => ({ terrain: t, num: nums[i] || 0 }));
    const plazaDefs = [], xEdges = [];
    for (const c of commodityList) {
      const hx = topo.hexes[c.hex];
      const corners = [];
      for (let k = 0; k < 6; k++) if (!c.old || topo.verts[hx.v[k]].hexes.some((y) => y !== c.hex && info.isLand[y])) corners.push(k);
      plazaDefs.push({ hex: c.hex, corners });
      if (c.old) for (const e of hx.e) if (topo.edges[e].hexes.some((y) => !info.isLand[y])) xEdges.push(e);
    }
    const extras = { plazas: plazaDefs };
    const t2 = TB.topo(G, extras);
    const plazas = plazaDefs.map((p) => ({ hex: p.hex, v: t2.hexes[p.hex].plaza, corners: p.corners.slice(), paths: t2.hexes[p.hex].paths.slice() }));
    const commodity = {};
    for (const c of commodityList) if (commodity[c.key] == null) commodity[c.key] = c.hex;
    // the ports as printed: [hex q, r, side k] for the harbours round the frame
    const slotsP = K.traders.ports.map(([q, r, k]) => topo.hexes[H3(q, r)].e[k]);
    const barbarianStarts = K.traders.barbarians.map(([a, b]) => topo.sharedEdge(H3(a[0], a[1]), H3(b[0], b[1])));
    return { grid: G, hexes, ports: portsBig(box, opts, slotsP, K.set.PORT_BAG), robber: -1, numberMode: 'fixed', spiralStart: -1,
      extras, layout: { commodity, commodityList, plazas, xEdges, barbarianStarts, deserts } };
  };

  TB.LAYOUTS_BIG = LB;

  // ================================================================== the 7–8 player islands
  /* With seven or eight players (this project's own 7–8 box: there is no printed one) every scenario but Traders
   * & Barbarians is laid on the 44-hex island of the shared 7–8 box (CL.GRID_HUGE: rows of 4-5-6-7-7-6-5-4, r in
   * [-4, 3], q in [-3, 3], q + r in [-4, 3]; two deserts, 42 lettered discs, 13 ports in the slots
   * CL.boardInfo(CL.GRID_HUGE).portSlots). Traders & Barbarians gets the 52-hex TB.GRID_TBH. The 5–6 layouts
   * above do the work; this kit says where each scenario's own pieces go, placed by hand in the spirit of the
   * 5–6 diagrams (see DESIGN.md "Seven and eight players"). */
  const GRID_HUGE = CL.GRID_HUGE;
  const HUGE_KIT = {
    grid: GRID_HUGE,
    set: CL.HUGE,
    portSlots: () => CL.boardInfo(GRID_HUGE).portSlots,
    // two lakes from the two deserts; ten fishing grounds, one at every notch of the frame without a port
    fishing: {
      lakeNums: TB.LAKE_NUMS_HUGE,
      groundNums: TB.FISH_GROUND_NUMS_HUGE,
      notches: [[[1, -4], [2, -4]], [[3, -3], [3, -2]], [[3, -1], [3, 0]], [[3, 0], [2, 1]], [[1, 2], [0, 3]],
        [[-1, 3], [0, 3]], [[-3, 3], [-2, 3]], [[-3, 2], [-3, 3]], [[-3, 0], [-3, 1]], [[-1, -3], [-2, -2]]],
    },
    // four rivers: the three of the 5–6 island moved onto this one (down the left to the bottom coast, up to the
    // top coast, east to the right-hand coast) and a fourth down the middle to the bottom coast, without a swamp
    rivers: {
      defs: [
        { hexes: [[-2, 0, 'mountains'], [-2, 1, 'hills'], [-2, 2, 'pasture'], [-2, 3, 'swamp']], mouth: [-2, 4] },
        { hexes: [[-1, -2, 'mountains'], [0, -3, 'hills'], [1, -4, 'swamp']], mouth: [2, -5] },
        { hexes: [[1, -2, 'mountains'], [2, -2, 'pasture'], [3, -2, 'pasture']], mouth: [4, -3] },
        { hexes: [[0, 0, 'mountains'], [0, 1, 'hills'], [0, 2, 'fields'], [0, 3, 'pasture']], mouth: [-1, 4] },
      ],
      tiles: TB.RIVER_TILES_HUGE,
    },
    // three watering holes in a triangle round the middle, nine trains; the deserts and one forest stay in the
    // box, and so does the last disc of the spiral (Zq, a 10)
    caravans: { holes: [[-1, -2], [2, -2], [-1, 1]], tilesOut: ['desert', 'desert', 'forest'], discsOut: [10] },
    // three castles (right, bottom, left) and a desert (top) on the coast, all turned the same way; 16 coastal
    // and 24 inner hexes with printed discs; barbarians start on the coastal 2 (top left) and 12 (bottom right)
    barbarians: {
      box: TB.BARB_HUGE,
      spots: [
        [0, -4, 'C', 6], [1, -4, 'desert', 0], [2, -4, 'C', 3], [3, -4, 'C', 9],
        [-1, -3, 'C', 2], [0, -3, 'I', 3], [1, -3, 'I', 9], [2, -3, 'I', 5], [3, -3, 'C', 4],
        [-2, -2, 'C', 11], [-1, -2, 'I', 5], [0, -2, 'I', 6], [1, -2, 'I', 2], [2, -2, 'I', 9], [3, -2, 'C', 10],
        [-3, -1, 'C', 5], [-2, -1, 'I', 8], [-1, -1, 'I', 12], [0, -1, 'I', 11], [1, -1, 'I', 4], [2, -1, 'I', 5], [3, -1, 'castle', 0],
        [-3, 0, 'castle', 0], [-2, 0, 'I', 10], [-1, 0, 'I', 4], [0, 0, 'I', 6], [1, 0, 'I', 10], [2, 0, 'I', 4], [3, 0, 'C', 9],
        [-3, 1, 'C', 3], [-2, 1, 'I', 6], [-1, 1, 'I', 10], [0, 1, 'I', 3], [1, 1, 'I', 8], [2, 1, 'C', 12],
        [-3, 2, 'C', 4], [-2, 2, 'I', 11], [-1, 2, 'I', 8], [0, 2, 'I', 9], [1, 2, 'C', 11],
        [-3, 3, 'C', 8], [-2, 3, 'C', 5], [-1, 3, 'castle', 0], [0, 3, 'C', 10],
      ],
      // expelling starts beside the left castle at its upper left, as on the 5–6 island
      expelFrom: [-3, -1],
      centre: null, // filled below: the middle of the island, for the clockwise order
    },
    // the 52-hex island: quarries and glassworks take the six corners as on the 37-hex island (the top-left
    // quarry and the bottom-right glassworks are the 3–4 player hexes), two castles stand left and right of the
    // middle; two deserts; 42 printed discs (the 7–8 box's bag); 13 ports; four barbarians
    traders: {
      grid: GRID_TBH,
      commodities: [
        { at: [0, -4], key: 'quarry', old: true }, { at: [4, -4], key: 'glassworks', old: false },
        { at: [-3, -1], key: 'glassworks', old: false }, { at: [-1, 0], key: 'ccastle', old: false },
        { at: [2, -1], key: 'ccastle', old: false }, { at: [4, 0], key: 'quarry', old: false },
        { at: [-3, 3], key: 'quarry', old: false }, { at: [1, 3], key: 'glassworks', old: true },
      ],
      printed: [
        [1, -4, 8], [2, -4, 5], [3, -4, 12],
        [-1, -3, 6], [0, -3, 4], [2, -3, 3], [3, -3, 6], [4, -3, 2],
        [-2, -2, 9], [-1, -2, 3], [0, -2, 5], [1, -2, 6], [2, -2, 11], [3, -2, 4], [4, -2, 8],
        [-2, -1, 5], [-1, -1, 10], [0, -1, 2], [1, -1, 4], [3, -1, 12], [4, -1, 9],
        [-3, 0, 9], [-2, 0, 11], [0, 0, 11], [1, 0, 10], [2, 0, 6], [3, 0, 10],
        [-3, 1, 5], [-2, 1, 10], [-1, 1, 12], [0, 1, 8], [1, 1, 3], [2, 1, 11], [3, 1, 5],
        [-3, 2, 9], [-2, 2, 3], [-1, 2, 9], [1, 2, 8], [2, 2, 4],
        [-2, 3, 10], [-1, 3, 4], [0, 3, 2],
      ],
      deserts: [[1, -3], [0, 2]],
      ports: [[1, -4, 4], [2, -4, 5], [3, -4, 5], [4, -3, 5], [4, -2, 0], [3, 1, 0], [2, 2, 1], [0, 3, 1], [-1, 3, 2],
        [-3, 2, 2], [-3, 1, 3], [-2, -2, 3], [-1, -3, 4]],
      barbarians: [[[2, -3], [2, -2]], [[2, 0], [2, 1]], [[-1, 2], [-1, 1]], [[-1, -2], [-1, -1]]],
    },
  };
  HUGE_KIT.barbarians.centre = CL.boardInfo(GRID_HUGE).centre;

  const LH = {};
  LH.base = function (box, opts) {
    const c = CL.generateBoard(box, Object.assign({}, opts, { players: 7 }));
    return { grid: GRID_HUGE, hexes: c.hexes, ports: c.ports, robber: c.robber, numberMode: c.numberMode, spiralStart: c.spiralStart, extras: { plazas: [] }, layout: {} };
  };
  for (const id of ['fishing', 'rivers', 'caravans', 'barbarians', 'traders']) LH[id] = (box, opts) => LB[id](box, opts, HUGE_KIT);
  TB.LAYOUTS_HUGE = LH;

  /* The board for a scenario (unknown ids get the base island). opts.players (a count) of 5 or 6 lays the
   * scenario's 5–6 player island, 7 or 8 its 7–8 player island. */
  TB.generateBoard = function (box, scenario, opts) {
    opts = opts || {};
    if (TB.isBig(opts.players || 0)) {
      const huge = TB.isHuge(opts.players);
      const set = huge ? LH : LB;
      const id = set[scenario] ? scenario : 'base';
      const b = set[id](box, opts);
      b.scenario = id;
      b.big = true;
      b.huge = huge;
      b.layout.neutralSpots = [];
      b.layout.coast = TB.boardInfo(b.grid).coast.slice();
      return b;
    }
    const id = L[scenario] ? scenario : 'base';
    const b = L[id](box, opts);
    const topo = topo0();
    b.scenario = id;
    b.layout.neutralSpots = [topo.hexes[H(1, -2)].v[2], topo.hexes[H(-1, 2)].v[5]];
    b.layout.coast = CL.boardInfo().coast.slice();
    return b;
  };

  TB.boardFairnessReport = function (state) {
    const topo = state.grid && state.grid !== GRID ? TB.topo(state.grid) : topo0();
    const tiles = state.hexes.map((h) => h.terrain);
    const nums = state.hexes.map((h) => h.num);
    const limit = state.grid && state.grid !== GRID ? clumpsFor(state.grid) : undefined;
    return { tiles: CL.tilesFair(topo, tiles, limit), numbers: CL.numbersFair(topo, tiles, nums), redsApart: CL.redsApart(topo, nums) };
  };
  TB.ring = ring;
})(typeof globalThis !== 'undefined' ? globalThis : window);
