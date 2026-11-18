/* Oakhaven — the island and its fair generation.
 * The island is the 19-hex radius-2 board ringed by 18 sea hexes (the frame). Terrain, number discs
 * and harbors are each either shuffled from the game's seed or taken from a fixed "house" island.
 * Number discs go down either in the rulebook spiral (the lettered discs A..R, laid counterclockwise
 * from a corner towards the centre, skipping the desert) or in a random order that keeps the red
 * 6s and 8s apart. With `fair` on, terrain may not clump and random numbers pass stricter checks.
 * Needs src/core/boardgen.js (BH.rand, BH.randInt, BH.shuffle, BH.PIPS). */
(function (root) {
  'use strict';
  const CL = (root.CL = root.CL || {});
  const BH = root.BH;
  const PIPS = BH.PIPS;
  const hot = (n) => n === 6 || n === 8;

  // ------------------------------------------------------------------ the fixed grid
  const ring = (q, r) => Math.max(Math.abs(q), Math.abs(r), Math.abs(-q - r));
  const GRID = [];
  for (let r = -3; r <= 3; r++) for (let q = -3; q <= 3; q++) if (ring(q, r) <= 3) GRID.push({ q, r });
  CL.GRID = GRID;
  CL.isLandCell = (i) => ring(GRID[i].q, GRID[i].r) <= 2;
  CL.ringOf = (i) => ring(GRID[i].q, GRID[i].r);

  const ang = (x, y) => { let a = Math.atan2(x, -y); if (a < 0) a += Math.PI * 2; return a; }; // 0 at top, clockwise

  /* Static facts about the board: land hex ids, sea hex ids, coast edges clockwise from the top and
   * the nine harbor slots (spaced 3-3-4 around the 30 coast edges, as on the printed frame). */
  let info = null;
  CL.boardInfo = function () {
    if (info) return info;
    const topo = CL.topo(GRID);
    const land = [], sea = [];
    GRID.forEach((g, i) => (CL.isLandCell(i) ? land : sea).push(i));
    const coast = topo.edges
      .filter((e) => e.hexes.length === 2 && CL.isLandCell(e.hexes[0]) !== CL.isLandCell(e.hexes[1]))
      .map((e) => e.id)
      .sort((a, b) => ang(topo.edges[a].x, topo.edges[a].y) - ang(topo.edges[b].x, topo.edges[b].y));
    const portSlots = [];
    let k = 1;
    const gaps = [3, 3, 4];
    for (let n = 0; n < 9; n++) { portSlots.push(coast[k % coast.length]); k += gaps[n % 3]; }
    // the corners of the island: outer-ring land hexes with three sea neighbours
    const corners = land.filter((h) => CL.ringOf(h) === 2 && topo.hexes[h].adj.filter((y) => !CL.isLandCell(y)).length === 3);
    info = { topo, land, sea, coast, portSlots, corners };
    return info;
  };

  /* The order the lettered discs are laid in when starting at corner hex `c`: counterclockwise round
   * the outer ring, then round the inner ring starting beside the first corner, then the centre. */
  CL.spiralOrder = function (c) {
    const { topo, land } = CL.boardInfo();
    const hx = topo.hexes;
    const ccw = (list, start) => {
      const a0 = ang(hx[start].x, hx[start].y);
      const rel = (h) => { let d = a0 - ang(hx[h].x, hx[h].y); if (d < 0) d += Math.PI * 2; return d; };
      return list.slice().sort((x, y) => rel(x) - rel(y));
    };
    const outer = land.filter((h) => CL.ringOf(h) === 2);
    const inner = land.filter((h) => CL.ringOf(h) === 1);
    const centre = land.filter((h) => CL.ringOf(h) === 0);
    // the inner hex that lies in the same direction as the starting corner
    const a0 = ang(hx[c].x, hx[c].y);
    let first = inner[0], best = Infinity;
    for (const h of inner) {
      let d = Math.abs(ang(hx[h].x, hx[h].y) - a0);
      if (d > Math.PI) d = Math.PI * 2 - d;
      if (d < best) { best = d; first = h; }
    }
    return ccw(outer, c).concat(ccw(inner, first), centre);
  };

  // ------------------------------------------------------------------ fairness
  function tilesFair(topo, tiles) {
    // no terrain may clump: at most one touching pair per terrain, two pairs island-wide
    const pairs = {};
    let total = 0;
    for (const e of topo.edges) {
      if (e.hexes.length < 2) continue;
      const a = tiles[e.hexes[0]], b = tiles[e.hexes[1]];
      if (a === b && a !== 'sea') {
        pairs[a] = (pairs[a] || 0) + 1;
        total++;
        if (pairs[a] > 1 || total > 2) return false;
      }
    }
    return true;
  }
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
  CL.tilesFair = tilesFair;
  CL.numbersFair = numbersFair;
  CL.redsApart = redsApart;

  // ------------------------------------------------------------------ generation
  function drawTiles(box, fair) {
    const { topo, land } = CL.boardInfo();
    let last = null;
    for (let t = 0; t < 5000; t++) {
      const bag = BH.shuffle(box, CL.TILE_BAG.slice());
      const tiles = GRID.map(() => 'sea');
      land.forEach((h, i) => { tiles[h] = bag[i]; });
      last = tiles;
      if (!fair || tilesFair(topo, tiles)) return tiles;
    }
    return last;
  }

  function spiralNumbers(box, tiles, fair) {
    const { topo, corners } = CL.boardInfo();
    const order = BH.shuffle(box, corners.slice());
    let first = null;
    for (const c of order) {
      const nums = GRID.map(() => 0);
      const letters = GRID.map(() => '');
      let k = 0;
      for (const h of CL.spiralOrder(c)) {
        if (tiles[h] === 'desert') continue;
        nums[h] = CL.SPIRAL[k];
        letters[h] = String.fromCharCode(65 + k);
        k++;
      }
      const out = { nums, letters, corner: c };
      if (!first) first = out;
      // with fair on, prefer a starting corner that keeps the red discs apart
      if (!fair || redsApart(topo, nums)) return out;
    }
    return first;
  }

  function randomNumbers(box, tiles, fair) {
    const { topo, land } = CL.boardInfo();
    let last = null;
    for (let t = 0; t < 20000; t++) {
      const bag = BH.shuffle(box, CL.NUMBER_BAG.slice());
      const nums = GRID.map(() => 0);
      for (const h of land) if (tiles[h] !== 'desert') nums[h] = bag.pop();
      last = nums;
      // the rulebook's one rule for a random layout: red numbers never touch
      if (fair ? numbersFair(topo, tiles, nums) : redsApart(topo, nums)) return { nums, letters: null, corner: -1 };
    }
    return { nums: last, letters: null, corner: -1 };
  }

  /* opts: { shuffleTiles, shuffleNumbers, numberMode: 'spiral' | 'random', shufflePorts, fair }.
   * Returns { grid, hexes: [{terrain, num, letter}], ports: [{edge, type}], robber, numberMode }. */
  CL.generateBoard = function (box, opts) {
    opts = opts || {};
    const fair = opts.fair !== false;
    const mode = opts.numberMode === 'random' ? 'random' : 'spiral';
    const { portSlots } = CL.boardInfo();
    const tiles = drawTiles(opts.shuffleTiles ? box : { rng: 0x5eed1234 }, opts.shuffleTiles ? fair : true);
    const nb = opts.shuffleNumbers ? box : { rng: 0x0badcafe };
    const nf = opts.shuffleNumbers ? fair : true;
    const n = mode === 'spiral' ? spiralNumbers(nb, tiles, nf) : randomNumbers(nb, tiles, nf);
    const bag = BH.shuffle(opts.shufflePorts ? box : { rng: 0x00c0ffee }, CL.PORT_BAG.slice());
    const hexes = tiles.map((t, i) => {
      const o = { terrain: t, num: n.nums[i] };
      if (n.letters && n.letters[i]) o.letter = n.letters[i];
      return o;
    });
    const ports = portSlots.map((edge, i) => ({ edge, type: bag[i] }));
    const robber = tiles.indexOf('desert');
    return { grid: GRID, hexes, ports, robber, numberMode: mode, spiralStart: n.corner };
  };

  CL.boardFairnessReport = function (state) {
    const { topo } = CL.boardInfo();
    const tiles = state.hexes.map((h) => h.terrain);
    const nums = state.hexes.map((h) => h.num);
    return { tiles: tilesFair(topo, tiles), numbers: numbersFair(topo, tiles, nums), redsApart: redsApart(topo, nums) };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
