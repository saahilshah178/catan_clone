/* Brackenhold — seeded RNG and fair island generation. */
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
    'woodland', 'woodland', 'woodland', 'woodland',
    'meadow', 'meadow', 'meadow', 'meadow',
    'farmland', 'farmland', 'farmland', 'farmland',
    'claypit', 'claypit', 'claypit',
    'crags', 'crags', 'crags',
    'barrens',
  ];
  const NUMBER_BAG = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
  const PORT_BAG = ['any', 'any', 'any', 'any', 'timber', 'clay', 'wool', 'grain', 'ore'];

  function tilesFair(topo, tiles) {
    // no terrain may form a clump: at most one touching pair per terrain, two pairs island-wide
    const pairs = {};
    let total = 0;
    for (const e of topo.edges) {
      if (e.hexes.length < 2) continue;
      const a = tiles[e.hexes[0]], b = tiles[e.hexes[1]];
      if (a === b) {
        pairs[a] = (pairs[a] || 0) + 1;
        total++;
        if (pairs[a] > 1 || total > 2) return false;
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
      if (t === 'barrens') return;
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
      const nums = tiles.map((t) => (t === 'barrens' ? 0 : bag.pop()));
      last = nums;
      if (!fair || numbersFair(topo, tiles, nums)) return nums;
    }
    return last;
  }

  /* opts: { shuffleTiles, shuffleNumbers, shufflePorts, fair } — anything not shuffled comes from
   * the house chart (a fixed seed run through the same fair generator). */
  BH.generateBoard = function (box, opts) {
    opts = opts || {};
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

  BH.boardFairnessReport = function (board) {
    const topo = BH.topo();
    const tiles = board.hexes.map((h) => h.terrain);
    const nums = board.hexes.map((h) => h.num);
    return { tiles: tilesFair(topo, tiles), numbers: numbersFair(topo, tiles, nums) };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
