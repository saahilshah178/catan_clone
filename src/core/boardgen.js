/* Catan — seeded RNG and fair island generation.
 * BH.generateBoard builds the 19-hex island, or with `big` the 30-hex island of the 5–6 player box,
 * or with `huge` the 44-hex island of this project's own 7–8 player box. */
(function (root) {
  'use strict';
  const BH = (root.BH = root.BH || {});

  // mulberry32: tiny seeded generator. `box` is any object with a numeric `rng` field.
  BH.rand = function (box) {
    box.rng = (box.rng + 0x6d2b79f5) | 0;
    let t = box.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  BH.randInt = (box, n) => Math.floor(BH.rand(box) * n);
  BH.shuffle = function (box, arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = BH.randInt(box, i + 1);
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  };

  BH.PIPS = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };

  const TILE_BAG = [
    'forest', 'forest', 'forest', 'forest',
    'pasture', 'pasture', 'pasture', 'pasture',
    'fields', 'fields', 'fields', 'fields',
    'hills', 'hills', 'hills',
    'mountains', 'mountains', 'mountains',
    'desert',
  ];
  const NUMBER_BAG = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
  const PORT_BAG = ['any', 'any', 'any', 'any', 'wood', 'brick', 'wool', 'wheat', 'ore'];

  // the 5–6 player box: 30 hexes, 28 number discs, 11 ports
  const BIG_TILE_BAG = [
    'forest', 'forest', 'forest', 'forest', 'forest', 'forest',
    'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture',
    'fields', 'fields', 'fields', 'fields', 'fields', 'fields',
    'hills', 'hills', 'hills', 'hills', 'hills',
    'mountains', 'mountains', 'mountains', 'mountains', 'mountains',
    'desert', 'desert',
  ];
  const BIG_NUMBER_BAG = [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12];
  const BIG_PORT_BAG = ['any', 'any', 'any', 'any', 'any', 'wool', 'wool', 'wood', 'brick', 'wheat', 'ore'];
  BH.BIG_BOX = { tiles: BIG_TILE_BAG, numbers: BIG_NUMBER_BAG, ports: BIG_PORT_BAG };
  // with six hexes of a kind the big island allows a few more touching pairs of the same terrain
  const BIG_CLUMPS = { each: 2, total: 5 };

  /* The 7–8 player box (this project's own design, no such box is in print): 44 hexes, 42 number
   * discs, 13 ports. The bags are the classic core's (CL.HUGE), copied here because this page does
   * not load the classic core: nine forests and pastures, eight of each other terrain, two deserts;
   * three 2s and 12s, four each of 3, 6, 8 and 11, five each of 4, 5, 9 and 10; six 3:1 ports, two
   * wool, two wheat and one each of the rest. */
  const HUGE_TILE_BAG = [
    'forest', 'forest', 'forest', 'forest', 'forest', 'forest', 'forest', 'forest', 'forest',
    'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture',
    'fields', 'fields', 'fields', 'fields', 'fields', 'fields', 'fields', 'fields',
    'hills', 'hills', 'hills', 'hills', 'hills', 'hills', 'hills', 'hills',
    'mountains', 'mountains', 'mountains', 'mountains', 'mountains', 'mountains', 'mountains', 'mountains',
    'desert', 'desert',
  ];
  const HUGE_NUMBER_BAG = [2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 6, 8, 8, 8, 8, 9, 9, 9, 9, 9, 10, 10, 10, 10, 10, 11, 11, 11, 11, 12, 12, 12];
  const HUGE_PORT_BAG = ['any', 'any', 'any', 'any', 'any', 'any', 'wood', 'brick', 'wool', 'wool', 'wheat', 'wheat', 'ore'];
  BH.HUGE_BOX = { tiles: HUGE_TILE_BAG, numbers: HUGE_NUMBER_BAG, ports: HUGE_PORT_BAG };
  // nine hexes of a kind: a few more touching pairs again (the classic core's CL.HUGE_CLUMPS)
  const HUGE_CLUMPS = { each: 3, total: 9 };

  function tilesFair(topo, tiles, limit) {
    // no terrain may form a clump: at most one touching pair per terrain, two pairs island-wide
    const each = limit ? limit.each : 1, most = limit ? limit.total : 2;
    const pairs = {};
    let total = 0;
    for (const e of topo.edges) {
      if (e.hexes.length < 2) continue;
      const a = tiles[e.hexes[0]], b = tiles[e.hexes[1]];
      if (a === b) {
        pairs[a] = (pairs[a] || 0) + 1;
        total++;
        if (pairs[a] > each || total > most) return false;
      }
    }
    return true;
  }

  function numbersFair(topo, tiles, nums) {
    const hot = (n) => n === 6 || n === 8;
    for (const e of topo.edges) {
      if (e.hexes.length < 2) continue;
      const a = nums[e.hexes[0]], b = nums[e.hexes[1]];
      if (!a || !b) continue;
      if (hot(a) && hot(b)) return false; // no neighbouring 6s and 8s
      if (a === b) return false; // no neighbouring twins
      if ((a === 2 && b === 12) || (a === 12 && b === 2)) return false;
    }
    // no crossing may be worth more than 12 pips
    for (const v of topo.verts) {
      let s = 0;
      for (const h of v.hexes) s += BH.PIPS[nums[h]] || 0;
      if (s > 12) return false;
    }
    // every resource gets a fair share of the good numbers
    const tot = {}, cnt = {}, hots = {};
    tiles.forEach((t, i) => {
      if (t === 'desert') return;
      tot[t] = (tot[t] || 0) + BH.PIPS[nums[i]];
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

  // how many ways a number layout breaks the fair rules above (0 exactly when numbersFair holds)
  function numberFaults(topo, tiles, nums) {
    const hot = (n) => n === 6 || n === 8;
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
      if (t === 'desert') return;
      tot[t] = (tot[t] || 0) + BH.PIPS[nums[i]];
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

  function drawTiles(topo, box, fair) {
    for (let n = 0; n < 5000; n++) {
      const tiles = BH.shuffle(box, TILE_BAG.slice());
      if (!fair || tilesFair(topo, tiles)) return tiles;
    }
    return BH.shuffle(box, TILE_BAG.slice());
  }

  function drawNumbers(topo, box, tiles, fair) {
    let last = null;
    for (let n = 0; n < 20000; n++) {
      const bag = BH.shuffle(box, NUMBER_BAG.slice());
      const nums = tiles.map((t) => (t === 'desert' ? 0 : bag.pop()));
      last = nums;
      if (!fair || numbersFair(topo, tiles, nums)) return nums;
    }
    return last;
  }

  // ---- the big island (and the huge one: `set` is the box whose bags are drawn)
  function drawBigTiles(topo, box, fair, set) {
    let last = null;
    for (let n = 0; n < 5000; n++) {
      const tiles = BH.shuffle(box, set.tiles.slice());
      last = tiles;
      if (!fair || tilesFair(topo, tiles, set.clumps)) return tiles;
    }
    return last;
  }

  /* With 28 discs (or 42) a plain shuffle almost never passes every fair rule at once, so this starts
   * from a shuffle and swaps pairs of discs, keeping a swap whenever it adds no fault, until none are left. */
  function drawBigNumbers(topo, box, tiles, fair, set) {
    const spots = [];
    tiles.forEach((t, i) => { if (t !== 'desert') spots.push(i); });
    let last = null;
    for (let round = 0; round < 40; round++) {
      const bag = BH.shuffle(box, set.numbers.slice());
      const nums = tiles.map(() => 0);
      for (const h of spots) nums[h] = bag.pop();
      last = nums;
      if (!fair) return nums;
      let faults = numberFaults(topo, tiles, nums);
      for (let step = 0; faults > 0 && step < 3000; step++) {
        const a = spots[BH.randInt(box, spots.length)], b = spots[BH.randInt(box, spots.length)];
        if (nums[a] === nums[b]) continue;
        const t = nums[a]; nums[a] = nums[b]; nums[b] = t;
        const now = numberFaults(topo, tiles, nums);
        if (now <= faults) faults = now;
        else { nums[b] = nums[a]; nums[a] = t; }
      }
      if (!faults) return nums;
    }
    return last;
  }

  const BIG_SET = { tiles: BIG_TILE_BAG, numbers: BIG_NUMBER_BAG, ports: BIG_PORT_BAG, clumps: BIG_CLUMPS };
  const HUGE_SET = { tiles: HUGE_TILE_BAG, numbers: HUGE_NUMBER_BAG, ports: HUGE_PORT_BAG, clumps: HUGE_CLUMPS };

  function generateBig(box, opts, huge) {
    const topo = BH.topo(huge ? 'huge' : true);
    const set = huge ? HUGE_SET : BIG_SET;
    const fair = opts.fair !== false;
    const tiles = drawBigTiles(topo, opts.shuffleTiles ? box : { rng: 0x5eed1234 }, opts.shuffleTiles ? fair : true, set);
    const nums = drawBigNumbers(topo, opts.shuffleNumbers ? box : { rng: 0x0badcafe }, tiles, opts.shuffleNumbers ? fair : true, set);
    const bag = BH.shuffle(opts.shufflePorts ? box : { rng: 0x00c0ffee }, set.ports.slice());
    const hexes = tiles.map((t, i) => ({ terrain: t, num: nums[i] }));
    const ports = topo.portSlots.map((edge, i) => ({ edge, type: bag[i] }));
    return huge ? { hexes, ports, big: true, huge: true } : { hexes, ports, big: true };
  }

  /* opts: { shuffleTiles, shuffleNumbers, shufflePorts, fair, big, huge } — anything not shuffled comes
   * from the house chart (a fixed seed run through the same fair generator). `big` builds the 30-hex
   * island of the 5–6 player box, `huge` the 44-hex island of the 7–8 player box. */
  BH.generateBoard = function (box, opts) {
    opts = opts || {};
    if (opts.huge) return generateBig(box, opts, true);
    if (opts.big) return generateBig(box, opts, false);
    const topo = BH.topo();
    const fair = opts.fair !== false;
    const house = { rng: 0x5eed1234 };
    const tiles = drawTiles(topo, opts.shuffleTiles ? box : house, opts.shuffleTiles ? fair : true);
    const house2 = { rng: 0x0badcafe };
    const nums = drawNumbers(topo, opts.shuffleNumbers ? box : house2, tiles, opts.shuffleNumbers ? fair : true);
    const house3 = { rng: 0x00c0ffee };
    const bag = BH.shuffle(opts.shufflePorts ? box : house3, PORT_BAG.slice());
    const hexes = tiles.map((t, i) => ({ terrain: t, num: nums[i] }));
    const ports = topo.portSlots.map((edge, i) => ({ edge, type: bag[i] }));
    return { hexes, ports };
  };

  // `board` is a generated board or a game state; the big and huge islands are told apart by their 30 and 44 hexes
  BH.boardFairnessReport = function (board) {
    const huge = board.hexes.length === HUGE_TILE_BAG.length;
    const big = board.hexes.length === BIG_TILE_BAG.length;
    const topo = BH.topo(huge ? 'huge' : big);
    const tiles = board.hexes.map((h) => h.terrain);
    const nums = board.hexes.map((h) => h.num);
    return { tiles: tilesFair(topo, tiles, huge ? HUGE_CLUMPS : big ? BIG_CLUMPS : undefined), numbers: numbersFair(topo, tiles, nums) };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
