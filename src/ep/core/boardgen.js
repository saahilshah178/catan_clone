/* Corsair Reach — the board: the rulebook's final-scenario chart and its fair shuffle.
 *
 * The chart (7 rows of pointy-top hexes; `dc` is the doubled column, so x = dc * sqrt3 / 2):
 *   - the starting island, 15 land hexes in two columns on the west, numbers as the rulebook lays them
 *     out (14 terrain hexes shuffled, plus a pasture printed on the frame at the western tip, always 6);
 *   - the Council Isle just east of the island's middle, with anchors on its top and bottom corners;
 *   - a strait of sea hexes between the island and two unexplored regions, Parrot hexes (north-east)
 *     and Goose hexes (south-east), 16 face-down hexes each, with a channel of sea between them; the
 *     channel's last hex, at the eastern tip, is printed on the frame (`frame: true`: no pirate ship there).
 *
 * Unexplored hexes carry no information in the state: what lies under them is drawn from the region's
 * bag at the moment a ship discovers them (the same odds as shuffling them face down at setup), so a
 * player's view of the state can never leak them. The bags are removed by E.viewFor.
 *
 * With 5 or 6 players (opts.players) the chart is the extension's bigger one, EP.CHART_BIG (see there);
 * with 7 or 8 it is this project's own bigger one still, EP.CHART_HUGE.
 *
 * EP.generateBoard(box, opts) -> { grid, hexes, bags, council }
 *   opts.players        number of players (5 or 6: the 5-6 chart and box, 7 or 8: the 7-8 ones; default 4)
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

  /* The 5-6 player chart (the extension rulebook's final-scenario diagram, read hex by hex): 9 rows. The
   * starting island has 21 land hexes in two to three columns on the west plus the pasture printed on the
   * frame at the western tip (row 5, always 6); the numbers are the ones printed on the diagram. The Council
   * Isle sits east of the island's middle. Parrot hexes fill the north-east (rows 1-4, 3+6+7+4 = 20) and
   * Goose hexes the south-east (rows 6-9, 4+7+6+3 = 20), mirror images of each other, with a channel of
   * open sea between them along row 5 and a strait between them and the island. 33 face-up sea hexes, plus
   * the sea at the eastern tip of row 5 printed on the frame (like the 3-4 chart's). */
  const BIG_START = [
    [1, 5, 2], [1, 7, 9],
    [2, 4, 11], [2, 6, 8],
    [3, 3, 4], [3, 5, 10],
    [4, 2, 10], [4, 4, 3], [4, 6, 8],
    [5, 1, 6], [5, 3, 5], [5, 5, 4], [5, 7, 5],
    [6, 2, 3], [6, 4, 10], [6, 6, 6],
    [7, 3, 8], [7, 5, 4],
    [8, 4, 11], [8, 6, 6],
    [9, 5, 12], [9, 7, 9],
  ];
  const BIG_SEA = [
    [1, 9], [1, 11], [1, 15], [1, 19],
    [2, 8], [2, 10],
    [3, 7], [3, 9],
    [4, 8], [4, 10], [4, 14], [4, 18], [4, 22],
    [5, 11], [5, 13], [5, 15], [5, 17], [5, 19], [5, 21], [5, 23], [5, 25],
    [6, 8], [6, 10], [6, 14], [6, 18], [6, 22],
    [7, 7], [7, 9],
    [8, 8], [8, 10],
    [9, 9], [9, 11], [9, 15], [9, 19],
  ];
  const BIG_PARROT = [
    [1, 13], [1, 17], [1, 21],
    [2, 12], [2, 14], [2, 16], [2, 18], [2, 20], [2, 22],
    [3, 11], [3, 13], [3, 15], [3, 17], [3, 19], [3, 21], [3, 23],
    [4, 12], [4, 16], [4, 20], [4, 24],
  ];
  const BIG_GOOSE = [
    [6, 12], [6, 16], [6, 20], [6, 24],
    [7, 11], [7, 13], [7, 15], [7, 17], [7, 19], [7, 21], [7, 23],
    [8, 12], [8, 14], [8, 16], [8, 18], [8, 20], [8, 22],
    [9, 13], [9, 17], [9, 21],
  ];
  EP.CHART_BIG = { START: BIG_START, COUNCIL: [5, 9], SEA: BIG_SEA, PARROT: BIG_PARROT, GOOSE: BIG_GOOSE, FRAME_PASTURE: '5,1', FRAME_SEA: '5,25' };

  /* The 7-8 player chart: this project's own design (no 7-8 extension exists for this game), the 5-6 chart
   * grown by about the same step again. 11 rows. The starting island has 28 land hexes plus the pasture on
   * the frame at the western tip (row 6, always 6): two hexes a row at the ends, three beside the middle,
   * and in row 6 a cape of five reaching east, with a bay of sea on either side of it. The Council Isle sits
   * off the cape's tip, ringed by sea. A strait two hexes wide follows the island's east coast; Parrot hexes
   * fill the north-east (rows 1-5: 3+6+7+7+3 = 26) and Goose hexes the south-east, its mirror image (rows
   * 7-11), with teeth of sea toward the rim and the channel, and the channel of open sea along row 6 to the
   * frame at the eastern tip. 41 face-up sea hexes plus the frame's; 124 cells in all. */
  const HUGE_START = [
    [1, 5, 10], [1, 7, 9],
    [2, 4, 6], [2, 6, 4],
    [3, 3, 4], [3, 5, 11],
    [4, 2, 3], [4, 4, 5], [4, 6, 8],
    [5, 1, 10], [5, 3, 6], [5, 5, 10],
    [6, 0, 6], [6, 2, 11], [6, 4, 12], [6, 6, 3], [6, 8, 8],
    [7, 1, 9], [7, 3, 6], [7, 5, 5],
    [8, 2, 11], [8, 4, 3], [8, 6, 8],
    [9, 3, 10], [9, 5, 4],
    [10, 4, 5], [10, 6, 9],
    [11, 5, 2], [11, 7, 8],
  ];
  const HUGE_SEA = [
    [1, 9], [1, 11], [1, 15], [1, 19],
    [2, 8], [2, 10],
    [3, 7], [3, 9],
    [4, 8], [4, 10],
    [5, 7], [5, 9], [5, 11], [5, 13], [5, 17], [5, 21], [5, 25],
    [6, 12], [6, 14], [6, 16], [6, 18], [6, 20], [6, 22], [6, 24], [6, 26],
    [7, 7], [7, 9], [7, 11], [7, 13], [7, 17], [7, 21], [7, 25],
    [8, 8], [8, 10],
    [9, 7], [9, 9],
    [10, 8], [10, 10],
    [11, 9], [11, 11], [11, 15], [11, 19],
  ];
  const HUGE_PARROT = [
    [1, 13], [1, 17], [1, 21],
    [2, 12], [2, 14], [2, 16], [2, 18], [2, 20], [2, 22],
    [3, 11], [3, 13], [3, 15], [3, 17], [3, 19], [3, 21], [3, 23],
    [4, 12], [4, 14], [4, 16], [4, 18], [4, 20], [4, 22], [4, 24],
    [5, 15], [5, 19], [5, 23],
  ];
  // the mirror image of the Parrot hexes across row 6
  const HUGE_GOOSE = HUGE_PARROT.map(([r, dc]) => [12 - r, dc]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  EP.CHART_HUGE = { START: HUGE_START, COUNCIL: [6, 10], SEA: HUGE_SEA, PARROT: HUGE_PARROT, GOOSE: HUGE_GOOSE, FRAME_PASTURE: '6,0', FRAME_SEA: '6,26' };
  EP.chartFor = (n) => (n >= 7 ? EP.CHART_HUGE : n >= 5 ? EP.CHART_BIG : EP.CHART);

  const axial = (row, dc) => ({ q: (dc - row) / 2, r: row });

  // every cell of the chart in drawing order (row by row, west to east)
  function cells(chart) {
    const out = [];
    for (const [r, dc, num] of chart.START) out.push({ r, dc, kind: 'start', num });
    out.push({ r: chart.COUNCIL[0], dc: chart.COUNCIL[1], kind: 'council' });
    for (const [r, dc] of chart.SEA) out.push({ r, dc, kind: 'sea' });
    for (const [r, dc] of chart.PARROT) out.push({ r, dc, kind: 'parrot' });
    for (const [r, dc] of chart.GOOSE) out.push({ r, dc, kind: 'goose' });
    out.sort((a, b) => a.r - b.r || a.dc - b.dc);
    return out;
  }

  // ------------------------------------------------------------------ fairness (starting island)
  const hot = (n) => n === 6 || n === 8;
  // size: 0 for the 3-4 island, 1 for the 5-6 one, 2 for the 7-8 one (true and false read as 1 and 0)
  function tilesFair(topo, idx, tiles, size) {
    // no terrain may form a clump: at most one touching pair per terrain, two pairs island-wide
    // (the 5-6 island has 21 hexes, five of three terrains: two pairs per terrain, five in all;
    // the 7-8 island has 28, seven of three terrains: three pairs per terrain, eight in all)
    const perT = [1, 2, 3][+size], all = [2, 5, 8][+size];
    const pairs = {};
    let total = 0;
    for (const e of topo.edges) {
      if (e.hexes.length < 2) continue;
      const a = tiles[e.hexes[0]], b = tiles[e.hexes[1]];
      if (!a || !b || idx[e.hexes[0]] < 0 || idx[e.hexes[1]] < 0) continue;
      if (a === b) {
        pairs[a] = (pairs[a] || 0) + 1;
        total++;
        if (pairs[a] > perT || total > all) return false;
      }
    }
    return true;
  }
  function numbersFair(topo, tiles, nums, checkNeighbours, size) {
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
      if ((hots[t] || 0) > (size ? 3 : 2)) return false;
    }
    return true;
  }

  /* Lay the discs on the island hex by hex (row by row), each one drawn at random from those left that keep
   * the neighbour checks of numbersFair with the hexes already laid: no touching 6s and 8s, no touching
   * twins, no corner over 12 pips. A dead end steps back. Returns the numbers per cell, or null if no
   * deal was found within a few thousand steps (the caller then tries again). */
  function dealDiscs(rngBox, topo, list, discs) {
    const at = list.map(() => 0);
    const order = list.map((c, i) => (c.kind === 'start' ? i : -1)).filter((i) => i >= 0);
    const left = {};
    for (const d of discs) left[d] = (left[d] || 0) + 1;
    let steps = 0;
    const fits = (h, x) => {
      for (const a of topo.hexes[h].adj) {
        const y = at[a];
        if (y && (y === x || (hot(x) && hot(y)))) return false;
      }
      for (const v of topo.hexes[h].v) {
        let s = BH.PIPS[x];
        for (const g of topo.verts[v].hexes) if (g !== h) s += BH.PIPS[at[g]] || 0;
        if (s > 12) return false;
      }
      return true;
    };
    const place = (k) => {
      if (k === order.length) return true;
      if (++steps > 4000) return false;
      const h = order[k];
      const choices = BH.shuffle(rngBox, Object.keys(left).filter((d) => left[d] > 0).map(Number));
      for (const x of choices) {
        if (!fits(h, x)) continue;
        at[h] = x;
        left[x]--;
        if (place(k + 1)) return true;
        left[x]++;
        at[h] = 0;
        if (steps > 4000) return false;
      }
      return false;
    };
    return place(0) ? at : null;
  }

  EP.generateBoard = function (box, opts) {
    opts = opts || {};
    const shuffleTiles = opts.shuffleTiles !== false;
    const shuffleNumbers = !!opts.shuffleNumbers;
    const fair = opts.fair !== false;
    const kit = EP.boxFor(opts.players || 4);
    const big = kit.big;
    const size = kit.huge ? 2 : big ? 1 : 0;
    const chart = kit.huge ? EP.CHART_HUGE : big ? EP.CHART_BIG : EP.CHART;
    const list = cells(chart);
    const grid = list.map((c) => axial(c.r, c.dc));
    const topo = EP.topo(grid);
    // index into the shuffled island slots (14, 21 with 5-6 players, 28 with 7-8; the frame pasture is fixed), -1 elsewhere
    const slots = [];
    const idx = list.map((c, i) => {
      if (c.kind !== 'start' || c.r + ',' + c.dc === chart.FRAME_PASTURE) return -1;
      slots.push(i);
      return slots.length - 1;
    });
    const startHexes = list.map((c, i) => (c.kind === 'start' ? i : -1)).filter((i) => i >= 0);
    const fixedNums = list.map((c) => (c.kind === 'start' ? c.num : 0));

    const tileBox = shuffleTiles ? box : { rng: 0x7e5a11ed };
    const numBox = shuffleNumbers ? box : { rng: 0x0dd5eed5 };
    let tiles = null, nums = null;
    // the 5-6 and 7-8 islands are too big to find a fair terrain and number deal in one draw: deal the
    // terrain until it is fair, then the numbers (a few hundred draws) for that terrain, and start over if none fits
    for (let n = 0; big && n < 400; n++) {
      const bag = BH.shuffle(tileBox, kit.startTiles.slice());
      tiles = list.map((c, i) => (idx[i] >= 0 ? bag[idx[i]] : c.kind === 'start' ? 'pasture' : null));
      nums = fixedNums;
      if (fair && !tilesFair(topo, idx, tiles, size)) continue;
      let found = !fair && !shuffleNumbers;
      for (let m = 0; !found && m < 400; m++) {
        if (shuffleNumbers && size === 2 && fair) {
          // the 7-8 island: a plain shuffle of 29 discs keeps the reds and twins apart about once in
          // thirty thousand draws, so they are laid hex by hex instead (see dealDiscs)
          nums = dealDiscs(numBox, topo, list, kit.startDiscs);
          if (!nums) continue;
        } else if (shuffleNumbers) {
          const nb = BH.shuffle(numBox, kit.startDiscs.slice());
          nums = list.map((c) => (c.kind === 'start' ? nb.pop() : 0));
        }
        found = !fair || numbersFair(topo, tiles, nums, shuffleNumbers, size);
        if (!shuffleNumbers) break;
      }
      if (found) break;
    }
    for (let n = 0; !big && n < 40000; n++) {
      const bag = BH.shuffle(tileBox, kit.startTiles.slice());
      const t = list.map((c, i) => (idx[i] >= 0 ? bag[idx[i]] : c.kind === 'start' ? 'pasture' : null));
      let nm = fixedNums;
      if (shuffleNumbers) {
        const nb = BH.shuffle(numBox, kit.startDiscs.slice());
        nm = list.map((c) => (c.kind === 'start' ? nb.pop() : 0));
      }
      tiles = t; nums = nm;
      if (!fair) break;
      if (tilesFair(topo, idx, t, size) && numbersFair(topo, t, nm, shuffleNumbers, size)) break;
    }

    const hexes = list.map((c, i) => {
      if (c.kind === 'start') return { terrain: tiles[i], num: nums[i], region: 'start', hidden: false, fixed: c.r + ',' + c.dc === chart.FRAME_PASTURE || undefined };
      if (c.kind === 'council') return { terrain: 'council', num: 0, region: null, hidden: false };
      if (c.kind === 'sea') return c.r + ',' + c.dc === chart.FRAME_SEA ? { terrain: 'sea', num: 0, region: null, hidden: false, frame: true } : { terrain: 'sea', num: 0, region: null, hidden: false };
      return { terrain: null, num: 0, region: c.kind, hidden: true };
    });
    for (const h of hexes) if (h.fixed === undefined) delete h.fixed;

    // the face-down contents of each region, and the pirate lair tokens
    const bags = { lairs: BH.shuffle(box, kit.lairNumbers) };
    for (const id of ['parrot', 'goose']) {
      const R = kit.regions[id];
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
    const n = state.players && state.players.length ? state.players.length : state.hexes.length > 110 ? 8 : state.hexes.length > 80 ? 6 : 4;
    const size = EP.isHuge(n) ? 2 : EP.isBig(n) ? 1 : 0;
    return { tiles: tilesFair(topo, idx, tiles, size), numbers: numbersFair(topo, tiles, nums, true, size) };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
