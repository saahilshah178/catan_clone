/* Explorers & Pirates — the board: the rulebook's final-scenario chart and its fair shuffle.
 *
 * The chart (7 rows of pointy-top hexes; `dc` is the doubled column, so x = dc * sqrt3 / 2):
 *   - the starting island, 15 land hexes in two columns on the west, numbers as the rulebook lays them
 *     out (14 terrain hexes shuffled, plus a pasture printed on the frame at the western tip, always 6);
 *   - the Council of Catan just east of the island's middle, with anchors on its top and bottom corners;
 *   - a strait of sea hexes between the island and two unexplored regions, Parrot hexes (north-east)
 *     and Goose hexes (south-east), 16 face-down hexes each, with a channel of sea between them; the
 *     channel's last hex, at the eastern tip, is printed on the frame (`frame: true`: no pirate ship there).
 *
 * Unexplored hexes carry no information in the state: what lies under them is drawn from the region's
 * bag at the moment a ship discovers them (the same odds as shuffling them face down at setup), so a
 * player's view of the state can never leak them. The bags are removed by E.viewFor.
 *
 * EP.generateBoard(box, opts) -> { grid, hexes, bags, council }
 *   opts.shuffleTiles   shuffle the 14 starting-island terrain hexes (the rulebook does; default true)
 *   opts.shuffleNumbers shuffle the starting island's number discs too (default false: rulebook spots)
 *   opts.fair           keep the shuffle fair: no clumps of one terrain, no touching 6s/8s or twins,
 *                       every resource a fair share of the good numbers (default true)
 * Anything not shuffled comes from a fixed house seed, so the default chart is stable.
 */
(function (root) {
  'use strict';
  const EP = (root.EP = root.EP || {});
  const BH = root.BH;

  // [row, doubled column, number] — row 1 is the top. The pasture at (4, 0) is printed on the frame.
  const START = [
    [1, 3, 11], [1, 5, 9],
    [2, 2, 3], [2, 4, 8],
    [3, 1, 4], [3, 3, 10],
    [4, 0, 6], [4, 2, 12], [4, 4, 8],
    [5, 1, 10], [5, 3, 4],
    [6, 2, 11], [6, 4, 6],
    [7, 3, 3], [7, 5, 5],
  ];
  const FRAME_PASTURE = '4,0';
  // the sea hex at the eastern tip is printed on a frame piece (the box has 23 sea hexes + this one): ships
  // sail its edges like any sea, but no pirate ship may be placed on the frame
  const FRAME_SEA = '4,22';
  const COUNCIL = [4, 6];
  const SEA = [
    [1, 7], [1, 9], [2, 6], [2, 8], [3, 5], [3, 7], [3, 13], [3, 17],
    [4, 8], [4, 10], [4, 12], [4, 14], [4, 16], [4, 18], [4, 20], [4, 22],
    [5, 5], [5, 7], [5, 13], [5, 17], [6, 6], [6, 8], [7, 7], [7, 9],
  ];
  const PARROT = [
    [1, 11], [1, 13], [1, 15], [1, 17], [1, 19],
    [2, 10], [2, 12], [2, 14], [2, 16], [2, 18], [2, 20],
    [3, 9], [3, 11], [3, 15], [3, 19], [3, 21],
  ];
  const GOOSE = [
    [5, 9], [5, 11], [5, 15], [5, 19], [5, 21],
    [6, 10], [6, 12], [6, 14], [6, 16], [6, 18], [6, 20],
    [7, 11], [7, 13], [7, 15], [7, 17], [7, 19],
  ];
  EP.CHART = { START, COUNCIL, SEA, PARROT, GOOSE, FRAME_PASTURE, FRAME_SEA };

  const axial = (row, dc) => ({ q: (dc - row) / 2, r: row });

  // every cell of the chart in drawing order (row by row, west to east)
  function cells() {
    const out = [];
    for (const [r, dc, num] of START) out.push({ r, dc, kind: 'start', num });
    out.push({ r: COUNCIL[0], dc: COUNCIL[1], kind: 'council' });
    for (const [r, dc] of SEA) out.push({ r, dc, kind: 'sea' });
    for (const [r, dc] of PARROT) out.push({ r, dc, kind: 'parrot' });
    for (const [r, dc] of GOOSE) out.push({ r, dc, kind: 'goose' });
    out.sort((a, b) => a.r - b.r || a.dc - b.dc);
    return out;
  }

  // ------------------------------------------------------------------ fairness (starting island)
  const hot = (n) => n === 6 || n === 8;
  function tilesFair(topo, idx, tiles) {
    // no terrain may form a clump: at most one touching pair per terrain, two pairs island-wide
    const pairs = {};
    let total = 0;
    for (const e of topo.edges) {
      if (e.hexes.length < 2) continue;
      const a = tiles[e.hexes[0]], b = tiles[e.hexes[1]];
      if (!a || !b || idx[e.hexes[0]] < 0 || idx[e.hexes[1]] < 0) continue;
      if (a === b) {
        pairs[a] = (pairs[a] || 0) + 1;
        total++;
        if (pairs[a] > 1 || total > 2) return false;
      }
    }
    return true;
  }
  function numbersFair(topo, tiles, nums, checkNeighbours) {
    if (checkNeighbours) {
      for (const e of topo.edges) {
        if (e.hexes.length < 2) continue;
        const a = nums[e.hexes[0]], b = nums[e.hexes[1]];
        if (!a || !b) continue;
        if (hot(a) && hot(b)) return false;
        if (a === b) return false;
      }
      for (const v of topo.verts) {
        let s = 0;
        for (const h of v.hexes) s += BH.PIPS[nums[h]] || 0;
        if (s > 12) return false;
      }
    }
    // every resource gets a fair share of the good numbers
    const tot = {}, cnt = {}, hots = {};
    tiles.forEach((t, i) => {
      if (!t || !nums[i]) return;
      tot[t] = (tot[t] || 0) + BH.PIPS[nums[i]];
      cnt[t] = (cnt[t] || 0) + 1;
      if (hot(nums[i])) hots[t] = (hots[t] || 0) + 1;
    });
    for (const t in tot) {
      const avg = tot[t] / cnt[t];
      if (avg < 2.4 || avg > 4.4) return false;
      if ((hots[t] || 0) > 2) return false;
    }
    return true;
  }

  EP.generateBoard = function (box, opts) {
    opts = opts || {};
    const shuffleTiles = opts.shuffleTiles !== false;
    const shuffleNumbers = !!opts.shuffleNumbers;
    const fair = opts.fair !== false;
    const list = cells();
    const grid = list.map((c) => axial(c.r, c.dc));
    const topo = EP.topo(grid);
    // index into the 14 shuffled island slots (the frame pasture is fixed), -1 elsewhere
    const slots = [];
    const idx = list.map((c, i) => {
      if (c.kind !== 'start' || c.r + ',' + c.dc === FRAME_PASTURE) return -1;
      slots.push(i);
      return slots.length - 1;
    });
    const startHexes = list.map((c, i) => (c.kind === 'start' ? i : -1)).filter((i) => i >= 0);
    const fixedNums = list.map((c) => (c.kind === 'start' ? c.num : 0));

    const tileBox = shuffleTiles ? box : { rng: 0x7e5a11ed };
    const numBox = shuffleNumbers ? box : { rng: 0x0dd5eed5 };
    let tiles = null, nums = null;
    for (let n = 0; n < 40000; n++) {
      const bag = BH.shuffle(tileBox, EP.START_TILES.slice());
      const t = list.map((c, i) => (idx[i] >= 0 ? bag[idx[i]] : c.kind === 'start' ? 'pasture' : null));
      let nm = fixedNums;
      if (shuffleNumbers) {
        const nb = BH.shuffle(numBox, EP.START_DISCS.slice());
        nm = list.map((c) => (c.kind === 'start' ? nb.pop() : 0));
      }
      tiles = t; nums = nm;
      if (!fair) break;
      if (tilesFair(topo, idx, t) && numbersFair(topo, t, nm, shuffleNumbers)) break;
    }

    const hexes = list.map((c, i) => {
      if (c.kind === 'start') return { terrain: tiles[i], num: nums[i], region: 'start', hidden: false, fixed: c.r + ',' + c.dc === FRAME_PASTURE || undefined };
      if (c.kind === 'council') return { terrain: 'council', num: 0, region: null, hidden: false };
      if (c.kind === 'sea') return c.r + ',' + c.dc === FRAME_SEA ? { terrain: 'sea', num: 0, region: null, hidden: false, frame: true } : { terrain: 'sea', num: 0, region: null, hidden: false };
      return { terrain: null, num: 0, region: c.kind, hidden: true };
    });
    for (const h of hexes) if (h.fixed === undefined) delete h.fixed;

    // the face-down contents of each region, and the pirate lair tokens
    const bags = { lairs: BH.shuffle(box, EP.LAIR_NUMBERS.slice()) };
    for (const id of ['parrot', 'goose']) {
      const R = EP.REGIONS[id];
      const tilesBag = [];
      let shoal = 0, spice = 0;
      for (const t of R.tiles) {
        if (t === 'fish') tilesBag.push({ terrain: 'fish', shoal: R.shoals[shoal++] });
        else if (t === 'spice') tilesBag.push({ terrain: 'spice', spice: R.spices[spice++] });
        else tilesBag.push({ terrain: t });
      }
      bags[id] = { tiles: BH.shuffle(box, tilesBag), discs: BH.shuffle(box, R.discs.slice()) };
    }
    return { grid, hexes, bags, council: list.findIndex((c) => c.kind === 'council'), startHexes };
  };

  // for the new-game preview and the tests: is this island deal fair by the checks above?
  EP.boardFairnessReport = function (state) {
    const topo = EP.topo(state.grid);
    const idx = state.hexes.map((h) => (h.region === 'start' && !h.fixed ? 0 : -1));
    const tiles = state.hexes.map((h) => (h.region === 'start' ? h.terrain : null));
    const nums = state.hexes.map((h) => (h.region === 'start' ? h.num : 0));
    return { tiles: tilesFair(topo, idx, tiles), numbers: numbersFair(topo, tiles, nums, true) };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
