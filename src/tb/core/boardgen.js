/* Traders & Barbarians — the six scenario islands and their fair generation.
 *
 * Every scenario uses the classic 19-hex island in its 18-hex sea frame (CL.GRID) with the classic nine
 * harbor slots and harbor bag. Fixed parts of a layout are always fixed; the rest follows the board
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

  /* The board for a scenario (unknown ids get the base island). */
  TB.generateBoard = function (box, scenario, opts) {
    opts = opts || {};
    const id = L[scenario] ? scenario : 'base';
    const b = L[id](box, opts);
    const topo = topo0();
    b.scenario = id;
    b.layout.neutralSpots = [topo.hexes[H(1, -2)].v[2], topo.hexes[H(-1, 2)].v[5]];
    b.layout.coast = CL.boardInfo().coast.slice();
    return b;
  };

  TB.boardFairnessReport = function (state) {
    const topo = topo0();
    const tiles = state.hexes.map((h) => h.terrain);
    const nums = state.hexes.map((h) => h.num);
    return { tiles: CL.tilesFair(topo, tiles), numbers: CL.numbersFair(topo, tiles, nums), redsApart: CL.redsApart(topo, nums) };
  };
  TB.ring = ring;
})(typeof globalThis !== 'undefined' ? globalThis : window);
