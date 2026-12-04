/* Oakhaven — the island and its fair generation.
 * The island is the 19-hex radius-2 board ringed by 18 sea hexes (the frame). With five or six
 * players it is the bigger island of the 5–6 player box: 30 hexes in rows of 3-4-5-6-5-4-3, ringed by
 * 22 sea hexes (CL.GRID_BIG); with seven or eight, the huge island of this project's 7–8 box: 44 hexes in
 * rows of 4-5-6-7-7-6-5-4 in its frame of sea (CL.GRID_HUGE). Terrain, number discs and ports are each either shuffled from the game's
 * seed or taken from a fixed "house" island. Number discs go down either in the rulebook spiral (the
 * lettered discs, laid counterclockwise from a corner towards the centre, skipping the deserts) or in
 * a random order that keeps the red 6s and 8s apart. With `fair` on, terrain may not clump and random
 * numbers pass stricter checks.
 * Everything that depends on the island's shape takes the grid: CL.boardInfo(grid), CL.spiralOrder(c, grid).
 * Without one they answer for the 19-hex island, as they always have.
 * Needs src/core/boardgen.js (BH.rand, BH.randInt, BH.shuffle, BH.PIPS). */
(function (root) {
  'use strict';
  const CL = (root.CL = root.CL || {});
  const BH = root.BH;
  const PIPS = BH.PIPS;
  const hot = (n) => n === 6 || n === 8;

  // ------------------------------------------------------------------ the fixed grids
  const ring = (q, r) => Math.max(Math.abs(q), Math.abs(r), Math.abs(-q - r));
  const GRID = [];
  for (let r = -3; r <= 3; r++) for (let q = -3; q <= 3; q++) if (ring(q, r) <= 3) GRID.push({ q, r });
  CL.GRID = GRID;
  CL.isLandCell = (i) => ring(GRID[i].q, GRID[i].r) <= 2;
  CL.ringOf = (i) => ring(GRID[i].q, GRID[i].r);

  // the big island: rows of 3-4-5-6-5-4-3 (top to bottom), and every sea hex that touches it
  const bigLand = (q, r) => q >= -3 && q <= 2 && r >= -3 && r <= 3 && q + r >= -3 && q + r <= 2;
  const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];
  const GRID_BIG = [];
  for (let r = -4; r <= 4; r++) {
    for (let q = -4; q <= 3; q++) {
      if (bigLand(q, r) || NEIGHBOURS.some(([dq, dr]) => bigLand(q + dq, r + dr))) GRID_BIG.push({ q, r });
    }
  }
  CL.GRID_BIG = GRID_BIG;
  // the huge island of the 7–8 player box: rows of 4-5-6-7-7-6-5-4 (top to bottom), and every sea hex that touches it
  const hugeLand = (q, r) => q >= -3 && q <= 3 && r >= -4 && r <= 3 && q + r >= -4 && q + r <= 3;
  const GRID_HUGE = [];
  for (let r = -5; r <= 4; r++) {
    for (let q = -4; q <= 4; q++) {
      if (hugeLand(q, r) || NEIGHBOURS.some(([dq, dr]) => hugeLand(q + dq, r + dr))) GRID_HUGE.push({ q, r });
    }
  }
  CL.GRID_HUGE = GRID_HUGE;
  CL.hugeLand = hugeLand;
  CL.bigLand = bigLand;
  // the island for this many players
  CL.gridFor = (nPlayers) => (CL.isHuge(nPlayers) ? GRID_HUGE : CL.isBig(nPlayers) ? GRID_BIG : GRID);
  const landTest = (grid) => (grid === GRID_HUGE ? (g) => hugeLand(g.q, g.r) : grid === GRID_BIG ? (g) => bigLand(g.q, g.r) : (g) => ring(g.q, g.r) <= 2);

  const ang = (x, y) => { let a = Math.atan2(x, -y); if (a < 0) a += Math.PI * 2; return a; }; // 0 at top, clockwise

  /* Static facts about an island (the 19-hex one unless a grid is given): land hex ids, sea hex ids,
   * isLand per hex, the layer of each hex counted in from the sea (0 sea, 1 the coastal ring, up to
   * `depth` in the middle), the island's centre, coast edges clockwise from the top, the port slots
   * (nine spaced 3-3-4 round the 30 coast edges; eleven spaced 3-4 round the big island's 38) and the
   * corners (coastal hexes with three sea neighbours). */
  const infos = new Map();
  CL.boardInfo = function (grid) {
    grid = grid || GRID;
    let info = infos.get(grid);
    if (info) return info;
    const huge = grid === GRID_HUGE;
    const big = grid === GRID_BIG || huge; // the huge island is a big one too
    const topo = CL.topo(grid);
    const test = landTest(grid);
    const isLand = grid.map(test);
    const land = [], sea = [];
    grid.forEach((g, i) => (isLand[i] ? land : sea).push(i));
    const layer = grid.map(() => 0);
    let depth = 0;
    for (let todo = land.slice(); todo.length;) {
      depth++;
      const now = todo.filter((h) => topo.hexes[h].adj.some((y) => !isLand[y] || (layer[y] > 0 && layer[y] < depth)));
      for (const h of now) layer[h] = depth;
      todo = todo.filter((h) => !layer[h]);
    }
    const snap = (x) => (Math.abs(x) < 1e-9 ? 0 : x);
    const centre = {
      x: snap(land.reduce((n, h) => n + topo.hexes[h].x, 0) / land.length),
      y: snap(land.reduce((n, h) => n + topo.hexes[h].y, 0) / land.length),
    };
    const from = (o) => ang(o.x - centre.x, o.y - centre.y);
    const coast = topo.edges
      .filter((e) => e.hexes.length === 2 && isLand[e.hexes[0]] !== isLand[e.hexes[1]])
      .map((e) => e.id)
      .sort((a, b) => from(topo.edges[a]) - from(topo.edges[b]));
    const portSlots = [];
    let k = 1;
    const gaps = huge ? [4, 3] : big ? [3, 4] : [3, 3, 4];
    for (let n = 0; n < (huge ? 13 : big ? 11 : 9); n++) { portSlots.push(coast[k % coast.length]); k += gaps[n % gaps.length]; }
    // the corners of the island: coastal land hexes with three sea neighbours
    const corners = land.filter((h) => layer[h] === 1 && topo.hexes[h].adj.filter((y) => !isLand[y]).length === 3);
    info = { grid, big, huge, topo, land, sea, isLand, layer, depth, centre, coast, portSlots, corners };
    infos.set(grid, info);
    return info;
  };

  /* The order the lettered discs are laid in when starting at corner hex `c`: counterclockwise round
   * the coastal ring, then round each ring further in, starting beside the hex the ring before it
   * started on, and so on to the middle. */
  CL.spiralOrder = function (c, grid) {
    const { topo, land, layer, depth, centre } = CL.boardInfo(grid);
    const hx = topo.hexes;
    const at = (h) => ang(hx[h].x - centre.x, hx[h].y - centre.y);
    const ccw = (list, start) => {
      const a0 = at(start);
      const rel = (h) => { let d = a0 - at(h); if (d < 0) d += Math.PI * 2; return d; };
      return list.slice().sort((x, y) => rel(x) - rel(y));
    };
    let out = [], start = c;
    for (let L = 1; L <= depth; L++) {
      const hexes = land.filter((h) => layer[h] === L);
      if (L > 1) {
        // the hex of this ring that lies in the same direction as the one the last ring started on
        const beside = hexes.filter((h) => hx[h].adj.includes(start));
        const a0 = at(start);
        let first = hexes[0], best = Infinity;
        for (const h of beside.length ? beside : hexes) {
          let d = Math.abs(at(h) - a0);
          if (d > Math.PI) d = Math.PI * 2 - d;
          if (d < best) { best = d; first = h; }
        }
        start = first;
      }
      out = out.concat(ccw(hexes, start));
    }
    return out;
  };

  // ------------------------------------------------------------------ fairness
  function tilesFair(topo, tiles, limit) {
    // no terrain may clump: at most one touching pair per terrain, two pairs island-wide
    // (`limit` = { each, total } loosens that for the big island, which has six hexes of a kind)
    const each = limit ? limit.each : 1, most = limit ? limit.total : 2;
    const pairs = {};
    let total = 0;
    for (const e of topo.edges) {
      if (e.hexes.length < 2) continue;
      const a = tiles[e.hexes[0]], b = tiles[e.hexes[1]];
      if (a === b && a !== 'sea') {
        pairs[a] = (pairs[a] || 0) + 1;
        total++;
        if (pairs[a] > each || total > most) return false;
      }
    }
    return true;
  }
  CL.BIG_CLUMPS = { each: 2, total: 5 };
  CL.HUGE_CLUMPS = { each: 3, total: 9 };
  // the clump limit for an island of this grid (undefined for the 19-hex one: the strict default)
  CL.clumpLimit = (grid) => (grid === GRID_HUGE ? CL.HUGE_CLUMPS : grid === GRID_BIG ? CL.BIG_CLUMPS : undefined);
  const redsApart = (topo, nums) => topo.edges.every((e) => e.hexes.length < 2 || !(hot(nums[e.hexes[0]]) && hot(nums[e.hexes[1]])));
  function numbersFair(topo, tiles, nums) {
    for (const e of topo.edges) {
      if (e.hexes.length < 2) continue;
      const a = nums[e.hexes[0]], b = nums[e.hexes[1]];
      if (!a || !b) continue;
      if (hot(a) && hot(b)) return false; // no neighbouring 6s and 8s
      if (a === b) return false; // no neighbouring twins
      if ((a === 2 && b === 12) || (a === 12 && b === 2)) return false;
    }
    for (const v of topo.verts) { // no corner worth more than 12 pips
      let s = 0;
      for (const h of v.hexes) s += PIPS[nums[h]] || 0;
      if (s > 12) return false;
    }
    const tot = {}, cnt = {}, hots = {}; // every resource gets its share of the good numbers
    tiles.forEach((t, i) => {
      if (!nums[i]) return;
      tot[t] = (tot[t] || 0) + PIPS[nums[i]];
      cnt[t] = (cnt[t] || 0) + 1;
      if (hot(nums[i])) hots[t] = (hots[t] || 0) + 1;
    });
    for (const t in tot) {
      const avg = tot[t] / cnt[t];
      if (avg < 2.6 || avg > 3.9) return false;
      if ((hots[t] || 0) > 2) return false;
    }
    return true;
  }
  // how many ways a number layout breaks the fair rules (0 exactly when numbersFair holds)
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
      for (const h of v.hexes) s += PIPS[nums[h]] || 0;
      if (s > 12) n++;
    }
    const tot = {}, cnt = {}, hots = {};
    tiles.forEach((t, i) => {
      if (!nums[i]) return;
      tot[t] = (tot[t] || 0) + PIPS[nums[i]];
      cnt[t] = (cnt[t] || 0) + 1;
      if (hot(nums[i])) hots[t] = (hots[t] || 0) + 1;
    });
    for (const t in tot) {
      const avg = tot[t] / cnt[t];
      if (avg < 2.6 || avg > 3.9) n++;
      if ((hots[t] || 0) > 2) n++;
    }
    return n;
  }
  CL.tilesFair = tilesFair;
  CL.numbersFair = numbersFair;
  CL.redsApart = redsApart;

  // ------------------------------------------------------------------ generation
  function drawTiles(box, fair, info, bag) {
    const { topo, land, grid } = info;
    const limit = CL.clumpLimit(grid);
    let last = null;
    for (let t = 0; t < 5000; t++) {
      const shuffled = BH.shuffle(box, bag.slice());
      const tiles = grid.map(() => 'sea');
      land.forEach((h, i) => { tiles[h] = shuffled[i]; });
      last = tiles;
      if (!fair || tilesFair(topo, tiles, limit)) return tiles;
    }
    return last;
  }

  function spiralNumbers(box, tiles, fair, info, spiral) {
    const { topo, corners, grid } = info;
    const order = BH.shuffle(box, corners.slice());
    let first = null;
    for (const c of order) {
      const nums = grid.map(() => 0);
      const letters = grid.map(() => '');
      let k = 0;
      for (const h of CL.spiralOrder(c, grid)) {
        if (tiles[h] === 'desert') continue;
        nums[h] = spiral[k];
        letters[h] = CL.discLetter(k);
        k++;
      }
      const out = { nums, letters, corner: c };
      if (!first) first = out;
      // with fair on, prefer a starting corner that keeps the red discs apart
      if (!fair || redsApart(topo, nums)) return out;
    }
    return first;
  }

  /* A fair random layout for the big island. With 28 discs a plain shuffle almost never passes every
   * fair rule at once, so this starts from a shuffle and swaps pairs of discs, keeping a swap whenever
   * it does not add a fault, until none are left. */
  function settledNumbers(box, tiles, info, bag) {
    const { topo, land, grid } = info;
    const spots = land.filter((h) => tiles[h] !== 'desert');
    let last = null;
    for (let round = 0; round < 40; round++) {
      const shuffled = BH.shuffle(box, bag.slice());
      const nums = grid.map(() => 0);
      for (const h of spots) nums[h] = shuffled.pop();
      last = nums;
      let faults = numberFaults(topo, tiles, nums);
      for (let step = 0; faults > 0 && step < 3000; step++) {
        const a = spots[BH.randInt(box, spots.length)], b = spots[BH.randInt(box, spots.length)];
        if (nums[a] === nums[b]) continue;
        const t = nums[a]; nums[a] = nums[b]; nums[b] = t;
        const now = numberFaults(topo, tiles, nums);
        if (now <= faults) faults = now;
        else { nums[b] = nums[a]; nums[a] = t; }
      }
      if (!faults) return { nums, letters: null, corner: -1 };
    }
    return null;
  }

  function randomNumbers(box, tiles, fair, info, bag) {
    const { topo, land, grid } = info;
    if (fair && info.big) {
      const settled = settledNumbers(box, tiles, info, bag);
      if (settled) return settled;
      fair = false; // could not settle: fall back to the rulebook's one rule
    }
    let last = null;
    for (let t = 0; t < 20000; t++) {
      const shuffled = BH.shuffle(box, bag.slice());
      const nums = grid.map(() => 0);
      for (const h of land) if (tiles[h] !== 'desert') nums[h] = shuffled.pop();
      last = nums;
      // the rulebook's one rule for a random layout: red numbers never touch
      if (fair ? numbersFair(topo, tiles, nums) : redsApart(topo, nums)) return { nums, letters: null, corner: -1 };
    }
    return { nums: last, letters: null, corner: -1 };
  }

  /* opts: { players, shuffleTiles, shuffleNumbers, numberMode: 'spiral' | 'random', shufflePorts, fair }.
   * `players` (a count) picks the island: five or six get the big one, seven or eight the huge one,
   * anything else the 19-hex one.
   * Returns { grid, hexes: [{terrain, num, letter}], ports: [{edge, type}], robber, numberMode, big }. */
  CL.generateBoard = function (box, opts) {
    opts = opts || {};
    const fair = opts.fair !== false;
    const mode = opts.numberMode === 'random' ? 'random' : 'spiral';
    const set = CL.boxFor(opts.players || 4);
    const grid = set.huge ? GRID_HUGE : set.big ? GRID_BIG : GRID;
    const info = CL.boardInfo(grid);
    const tiles = drawTiles(opts.shuffleTiles ? box : { rng: 0x5eed1234 }, opts.shuffleTiles ? fair : true, info, set.tiles);
    const nb = opts.shuffleNumbers ? box : { rng: 0x0badcafe };
    const nf = opts.shuffleNumbers ? fair : true;
    const n = mode === 'spiral' ? spiralNumbers(nb, tiles, nf, info, set.spiral) : randomNumbers(nb, tiles, nf, info, set.numbers);
    const bag = BH.shuffle(opts.shufflePorts ? box : { rng: 0x00c0ffee }, set.ports.slice());
    const hexes = tiles.map((t, i) => {
      const o = { terrain: t, num: n.nums[i] };
      if (n.letters && n.letters[i]) o.letter = n.letters[i];
      return o;
    });
    const ports = info.portSlots.map((edge, i) => ({ edge, type: bag[i] }));
    const robber = tiles.indexOf('desert'); // with two deserts, the first
    return { grid, hexes, ports, robber, numberMode: mode, spiralStart: n.corner, big: set.big, huge: set.huge };
  };

  CL.boardFairnessReport = function (state) {
    const topo = CL.topo(state.grid);
    const tiles = state.hexes.map((h) => h.terrain);
    const nums = state.hexes.map((h) => h.num);
    return { tiles: tilesFair(topo, tiles, CL.clumpLimit(state.grid)), numbers: numbersFair(topo, tiles, nums), redsApart: redsApart(topo, nums) };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
