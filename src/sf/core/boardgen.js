/* Saltwind Isles — fair board generation for a scenario.
 * Tiles, numbers and ports are each shuffled from the game's seed when asked to; anything not
 * shuffled comes from a fixed house seed for that scenario, run through the same fair generator.
 * Needs src/core/boardgen.js (BH.rand, BH.randInt, BH.shuffle, BH.PIPS). */
(function (root) {
  'use strict';
  const SF = (root.SF = root.SF || {});
  const BH = root.BH;
  const PIPS = BH.PIPS;
  const hot = (n) => n === 6 || n === 8;
  const isLandT = (t) => t !== 'sea' && t != null;
  // red numbers one terrain may hold: two, or three on the 7–8 charts where a terrain has more than 8
  // numbered hexes (no 3–4 or 5–6 chart has that many, so the rule is the same for them as ever)
  const hotCap = (count) => (count > 8 ? 3 : 2);

  function hashStr(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  /* Parse layout rows into a grid plus per-cell info. */
  SF.parseLayout = function (layout) {
    const grid = [], cells = [];
    layout.forEach((row, r) => {
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        if (ch === '.' || ch === ' ') continue;
        grid.push(SF.offsetToAxial(c, r));
        cells.push({ col: c, row: r, ch });
      }
    });
    return { grid, cells };
  };

  /* Islands = connected groups of revealed land. Returns per-hex island ids and the island list. */
  SF.findIslands = function (topo, terrain, hidden) {
    const ids = terrain.map(() => -1);
    const islands = [];
    for (let h = 0; h < terrain.length; h++) {
      if (ids[h] >= 0 || hidden[h] || !isLandT(terrain[h])) continue;
      const id = islands.length;
      const list = [];
      const stack = [h];
      ids[h] = id;
      while (stack.length) {
        const x = stack.pop();
        list.push(x);
        for (const y of topo.hexes[x].adj) {
          if (ids[y] < 0 && !hidden[y] && isLandT(terrain[y])) { ids[y] = id; stack.push(y); }
        }
      }
      list.sort((a, b) => a - b);
      islands.push({ id, hexes: list, home: false });
    }
    return { ids, islands };
  };

  // ------------------------------------------------------------------ fairness
  function tilesFair(topo, tiles, landCount, homeHexes) {
    const pairs = {};
    let total = 0;
    const maxTotal = Math.max(2, Math.floor(landCount / 9));
    for (const e of topo.edges) {
      if (e.hexes.length < 2) continue;
      const a = tiles[e.hexes[0]], b = tiles[e.hexes[1]];
      if (a === b && isLandT(a)) {
        pairs[a] = (pairs[a] || 0) + 1;
        total++;
        if (pairs[a] > 1 || total > maxTotal) return false;
      }
    }
    if (homeHexes && homeHexes.length) {
      const have = new Set(homeHexes.map((h) => tiles[h]));
      for (const r of SF.RES) if (!have.has(SF.RES_TERRAIN[r])) return false;
    }
    return true;
  }

  function numbersFair(topo, tiles, nums) {
    for (const e of topo.edges) {
      if (e.hexes.length < 2) continue;
      const a = nums[e.hexes[0]], b = nums[e.hexes[1]];
      if (!a || !b) continue;
      if (hot(a) && hot(b)) return false;
      if (a === b) return false;
      if ((a === 2 && b === 12) || (a === 12 && b === 2)) return false;
    }
    for (const v of topo.verts) {
      let s = 0;
      for (const h of v.hexes) s += PIPS[nums[h]] || 0;
      if (s > 12) return false;
    }
    const tot = {}, cnt = {}, hots = {};
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      if (!nums[i]) continue;
      if (t === 'gold') { if (hot(nums[i])) return false; continue; }
      tot[t] = (tot[t] || 0) + PIPS[nums[i]];
      cnt[t] = (cnt[t] || 0) + 1;
      if (hot(nums[i])) hots[t] = (hots[t] || 0) + 1;
    }
    for (const t in tot) {
      if ((hots[t] || 0) > hotCap(cnt[t])) return false;
      if (cnt[t] < 2) continue;
      const avg = tot[t] / cnt[t];
      if (avg < 2.4 || avg > 4.0) return false;
    }
    return true;
  }
  SF.tilesFair = tilesFair;
  SF.numbersFair = numbersFair;

  /* The same rules as tilesFair and numbersFair, counted instead of tested: how many ways a layout breaks
   * them (0 exactly when the test passes). The 5–6 charts settle their tiles and discs with these. */
  function tileFaults(topo, tiles, landCount, homeHexes) {
    const pairs = {};
    let total = 0, n = 0;
    const maxTotal = Math.max(2, Math.floor(landCount / 9));
    for (const e of topo.edges) {
      if (e.hexes.length < 2) continue;
      const a = tiles[e.hexes[0]], b = tiles[e.hexes[1]];
      if (a === b && isLandT(a)) {
        pairs[a] = (pairs[a] || 0) + 1;
        total++;
        if (pairs[a] > 1) n++;
      }
    }
    if (total > maxTotal) n += total - maxTotal;
    if (homeHexes && homeHexes.length) {
      const have = new Set(homeHexes.map((h) => tiles[h]));
      for (const r of SF.RES) if (!have.has(SF.RES_TERRAIN[r])) n++;
    }
    return n;
  }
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
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      if (!nums[i]) continue;
      if (t === 'gold') { if (hot(nums[i])) n++; continue; }
      tot[t] = (tot[t] || 0) + PIPS[nums[i]];
      cnt[t] = (cnt[t] || 0) + 1;
      if (hot(nums[i])) hots[t] = (hots[t] || 0) + 1;
    }
    for (const t in tot) {
      if ((hots[t] || 0) > hotCap(cnt[t])) n += hots[t] - hotCap(cnt[t]);
      if (cnt[t] < 2) continue;
      const avg = tot[t] / cnt[t];
      if (avg < 2.4 || avg > 4.0) n++;
    }
    return n;
  }
  SF.tileFaults = tileFaults;
  SF.numberFaults = numberFaults;

  /* Settle a shuffled layout: swap two values inside one group (a region's hexes), keeping the swap whenever
   * it does not add a fault, until none are left. With more hexes and discs a plain reshuffle almost never
   * passes every rule at once; this gets there in a few thousand cheap steps. `groups` lists the hexes of
   * each region, `vals` is the array being settled (tiles or discs), `faults()` scores it. */
  function settle(box, groups, vals, faults) {
    const pool = [];
    for (const g of groups) if (g.length > 1) for (const h of g) pool.push(g);
    let f = faults();
    for (let step = 0; f > 0 && step < 4000 && pool.length; step++) {
      const g = pool[BH.randInt(box, pool.length)];
      const a = g[BH.randInt(box, g.length)], b = g[BH.randInt(box, g.length)];
      if (vals[a] === vals[b]) continue;
      const t = vals[a]; vals[a] = vals[b]; vals[b] = t;
      const now = faults();
      if (now <= f) f = now;
      else { vals[b] = vals[a]; vals[a] = t; }
    }
    return f;
  }

  // ------------------------------------------------------------------ generation
  /* opts: { players, shuffleTiles, shuffleNumbers, shufflePorts, fair }. With 5 or 6 `players` the
   * scenario's 5–6 chart is dealt (SF.scenarioFor), with 7 or 8 its 7–8 chart; anything else deals the 3–4
   * chart exactly as before. The 7–8 charts are dealt and settled like the 5–6 ones. */
  SF.generateBoard = function (box, scenarioId, opts) {
    opts = opts || {};
    const sc = SF.scenarioFor(scenarioId, opts.players || 4);
    const big = !!sc.big, huge = !!sc.huge;
    const fair = opts.fair !== false;
    const hseed = hashStr(huge ? sc.id + ':78' : big ? sc.id + ':56' : sc.id);
    let layout = sc.layout, bags = sc.bags;
    if (sc.generated) {
      const g = huge ? SF.randomLayoutHuge(box) : big ? SF.randomLayoutBig(box) : SF.randomLayout(box);
      layout = g.layout;
      bags = g.bags;
    }
    const { grid, cells } = SF.parseLayout(layout);
    const topo = SF.topo(grid);
    const n = grid.length;

    // which hexes each region bag fills
    const regionHexes = {};
    const fogHexes = [];
    const fixed = new Array(n).fill(null);
    cells.forEach((c, i) => {
      if (c.ch === '~') return;
      if (c.ch === 'F') { fogHexes.push(i); return; }
      if (SF.FIXED[c.ch]) { fixed[i] = SF.FIXED[c.ch]; return; }
      (regionHexes[c.ch] = regionHexes[c.ch] || []).push(i);
    });
    for (const k in regionHexes) {
      if (!bags[k] || bags[k].tiles.length !== regionHexes[k].length) {
        throw new Error('scenario ' + sc.id + ': region ' + k + ' has ' + regionHexes[k].length + ' hexes but bag has ' + (bags[k] ? bags[k].tiles.length : 0));
      }
    }
    // numbers for a fixed-terrain hex come from the bag of a neighbouring region
    const numRegion = new Array(n).fill(null);
    for (const k in regionHexes) for (const h of regionHexes[k]) numRegion[h] = k;
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < n; i++) {
        if (!fixed[i] || numRegion[i]) continue;
        for (const j of topo.hexes[i].adj) if (numRegion[j]) { numRegion[i] = numRegion[j]; break; }
      }
    }
    for (let i = 0; i < n; i++) if (fixed[i] && !numRegion[i]) numRegion[i] = Object.keys(regionHexes)[0];

    const homeRegions = sc.home || [];
    const landCount = cells.filter((c) => c.ch !== '~' && c.ch !== 'F').length;
    const isHomeCell = (i) => homeRegions.includes(cells[i].ch);

    // the 5–6 charts: shuffle each region, then settle it (see settle above)
    function settledTiles(tb, isFair) {
      let best = null, bestF = Infinity;
      const groups = Object.keys(regionHexes).map((k) => regionHexes[k]);
      for (let round = 0; round < 30; round++) {
        const tiles = new Array(n).fill('sea');
        for (let i = 0; i < n; i++) if (fixed[i]) tiles[i] = fixed[i];
        for (const k in regionHexes) {
          const bag = BH.shuffle(tb, bags[k].tiles.slice());
          regionHexes[k].forEach((h, j) => { tiles[h] = bag[j]; });
        }
        if (!isFair) return tiles;
        // the islands do not depend on which land goes where, so the home hexes are known up front
        const hid = new Array(n).fill(false);
        for (const h of fogHexes) hid[h] = true;
        const homeHexes = [];
        for (const I of SF.findIslands(topo, tiles, hid).islands) if (I.hexes.some(isHomeCell)) homeHexes.push(...I.hexes);
        const f = settle(tb, groups, tiles, () => tileFaults(topo, tiles, landCount, homeHexes));
        if (!f) return tiles;
        if (f < bestF) { bestF = f; best = tiles; }
      }
      return best;
    }
    function settledNums(nb, tiles, isFair, per) {
      let best = null, bestF = Infinity;
      const groups = Object.keys(per).map((k) => per[k]);
      for (let round = 0; round < 30; round++) {
        const nums = new Array(n).fill(0);
        for (const k in per) {
          const bag = BH.shuffle(nb, bags[k].nums.slice());
          per[k].forEach((h, j) => { nums[h] = bag[j]; });
        }
        if (!isFair) return nums;
        const f = settle(nb, groups, nums, () => numberFaults(topo, tiles, nums));
        if (!f) return nums;
        if (f < bestF) { bestF = f; best = nums; }
      }
      return best;
    }

    function drawTiles(tb, isFair) {
      if (big) return settledTiles(tb, isFair);
      let last = null;
      for (let t = 0; t < 5000; t++) {
        const tiles = new Array(n).fill('sea');
        for (let i = 0; i < n; i++) if (fixed[i]) tiles[i] = fixed[i];
        for (const k in regionHexes) {
          const bag = BH.shuffle(tb, bags[k].tiles.slice());
          regionHexes[k].forEach((h, j) => { tiles[h] = bag[j]; });
        }
        last = tiles;
        if (!isFair) return tiles;
        // home hexes: the land of islands touching a home cell
        const hid = new Array(n).fill(false);
        for (const h of fogHexes) hid[h] = true;
        const isl = SF.findIslands(topo, tiles, hid);
        const homeHexes = [];
        for (const I of isl.islands) if (I.hexes.some(isHomeCell)) homeHexes.push(...I.hexes);
        if (tilesFair(topo, tiles, landCount, homeHexes)) return tiles;
      }
      return last;
    }

    function drawNums(nb, tiles, isFair) {
      const per = {};
      for (let i = 0; i < n; i++) {
        if (!isLandT(tiles[i]) || tiles[i] === 'desert' || fogHexes.includes(i)) continue;
        (per[numRegion[i]] = per[numRegion[i]] || []).push(i);
      }
      for (const k in per) {
        if (!bags[k] || bags[k].nums.length !== per[k].length) {
          throw new Error('scenario ' + sc.id + ': region ' + k + ' needs ' + per[k].length + ' numbers but bag has ' + (bags[k] ? bags[k].nums.length : 0));
        }
      }
      if (big) return settledNums(nb, tiles, isFair, per);
      let last = null;
      for (let t = 0; t < 20000; t++) {
        const nums = new Array(n).fill(0);
        for (const k in per) {
          const bag = BH.shuffle(nb, bags[k].nums.slice());
          per[k].forEach((h, j) => { nums[h] = bag[j]; });
        }
        last = nums;
        if (!isFair || numbersFair(topo, tiles, nums)) return nums;
      }
      return last;
    }

    const houseT = { rng: (0x5eed1234 ^ hseed) | 0 };
    const tiles = drawTiles(opts.shuffleTiles ? box : houseT, opts.shuffleTiles ? fair : true);
    const houseN = { rng: (0x0badcafe ^ hseed) | 0 };
    const nums = drawNums(opts.shuffleNumbers ? box : houseN, tiles, opts.shuffleNumbers ? fair : true);

    const hidden = new Array(n).fill(false);
    for (const h of fogHexes) hidden[h] = true;
    const isl = SF.findIslands(topo, tiles, hidden);
    for (const I of isl.islands) I.home = I.hexes.some(isHomeCell);
    const hexes = tiles.map((t, i) => ({ terrain: t, num: nums[i], island: isl.ids[i], hidden: hidden[i] }));

    // fog contents
    let fog = null;
    if (fogHexes.length) {
      const fb = opts.shuffleTiles ? box : { rng: (0x0f0f0f0f ^ hseed) | 0 };
      const fnb = opts.shuffleNumbers ? box : { rng: (0x0a0b0c0d ^ hseed) | 0 };
      if (sc.fog.tiles.length !== fogHexes.length) throw new Error('scenario ' + sc.id + ': fog bag size mismatch');
      const fogLand = sc.fog.tiles.filter((t) => t !== 'sea' && t !== 'desert').length;
      if (sc.fog.nums.length !== fogLand) throw new Error('scenario ' + sc.id + ': fog needs ' + fogLand + ' numbers');
      fog = { bag: BH.shuffle(fb, sc.fog.tiles.slice()), nums: BH.shuffle(fnb, sc.fog.nums.slice()) };
    }

    const ports = placePorts(topo, hexes, isl.islands, sc.ports || [], opts.shufflePorts ? box : { rng: (0x00c0ffee ^ hseed) | 0 });

    // robber on the (first home) desert; pirate on the open sea farthest from the home coast
    let robber = -1;
    for (let i = 0; i < n; i++) {
      if (hexes[i].terrain !== 'desert' || hidden[i]) continue;
      if (robber < 0 || (isl.islands[hexes[i].island].home && !isl.islands[hexes[robber].island].home)) robber = i;
    }
    // a chart without a desert (the Six Islands) starts the robber on a 12
    if (robber < 0 && big) robber = hexes.findIndex((x) => !x.hidden && x.num === 12);
    const pirate = pirateStart(topo, hexes, isl.islands);

    return {
      scenario: sc.id, layout: layout.slice(), grid, cells, hexes, islands: isl.islands, fog, ports, robber, pirate,
    };
  };

  function pirateStart(topo, hexes, islands) {
    const homes = islands.filter((I) => I.home);
    const src = (homes.length ? homes : islands).reduce((a, I) => a.concat(I.hexes), []);
    const dist = hexes.map(() => Infinity);
    const q = [];
    for (const h of src) { dist[h] = 0; q.push(h); }
    for (let i = 0; i < q.length; i++) {
      for (const y of topo.hexes[q[i]].adj) if (dist[y] === Infinity) { dist[y] = dist[q[i]] + 1; q.push(y); }
    }
    let best = null;
    for (let h = 0; h < hexes.length; h++) {
      if (hexes[h].terrain !== 'sea' || hexes[h].hidden) continue;
      // open water (no land beside it), far from home, with plenty of sea around it
      const d = dist[h] === Infinity ? 0 : dist[h];
      const seaN = topo.hexes[h].adj.filter((y) => hexes[y].terrain === 'sea' && !hexes[y].hidden).length;
      const nearLand = topo.hexes[h].adj.some((y) => hexes[y].terrain !== 'sea' || hexes[y].hidden);
      const score = (nearLand ? 0 : 1000) + d * 10 + seaN;
      if (!best || score > best.score) best = { h, score };
    }
    return best ? best.h : -1;
  }

  function placePorts(topo, hexes, islands, types, pb) {
    if (!types.length) return [];
    const homes = islands.filter((I) => I.home);
    const targets = homes.length ? homes : islands.filter((I) => I.hexes.length >= 4);
    // coast edges of each target island: one land hex of the island, one revealed sea hex
    const coasts = targets.map((I) => {
      const set = new Set(I.hexes);
      const out = [];
      for (const e of topo.edges) {
        if (e.hexes.length !== 2) continue;
        const [a, b] = e.hexes;
        const land = set.has(a) ? a : set.has(b) ? b : -1;
        if (land < 0) continue;
        const sea = land === a ? b : a;
        if (hexes[sea].terrain !== 'sea' || hexes[sea].hidden) continue;
        if (hexes[land].terrain === 'desert') continue;
        out.push(e.id);
      }
      let cx = 0, cy = 0;
      for (const h of I.hexes) { cx += topo.hexes[h].x; cy += topo.hexes[h].y; }
      cx /= I.hexes.length; cy /= I.hexes.length;
      const ang = (id) => { let a = Math.atan2(topo.edges[id].x - cx, -(topo.edges[id].y - cy)); if (a < 0) a += Math.PI * 2; return a; };
      out.sort((x, y) => ang(x) - ang(y));
      return out;
    });
    // share the ports out by coast length (every target island gets at least one when possible)
    const totalCoast = coasts.reduce((s, c) => s + c.length, 0);
    const raw = coasts.map((c) => (types.length * c.length) / Math.max(1, totalCoast));
    const counts = raw.map(Math.floor);
    let left = types.length - counts.reduce((a, b) => a + b, 0);
    const byFrac = raw.map((x, i) => i).sort((a, b) => (raw[b] - counts[b]) - (raw[a] - counts[a]) || a - b);
    for (let i = 0; left > 0 && byFrac.length; i = (i + 1) % byFrac.length, left--) counts[byFrac[i]]++;
    const usedV = new Set();
    const nearV = new Set();
    const chosen = [];
    coasts.forEach((coast, ci) => {
      const k = counts[ci];
      if (!k || !coast.length) return;
      const step = coast.length / k;
      const off = BH.rand(pb) * step;
      for (let j = 0; j < k; j++) {
        const ideal = Math.floor(off + j * step) % coast.length;
        let pick = -1;
        for (const strict of [true, false]) {
          for (let d = 0; d < coast.length && pick < 0; d++) {
            for (const s of d ? [d, -d] : [0]) {
              const e = coast[(ideal + s + coast.length * 2) % coast.length];
              const ed = topo.edges[e];
              if (usedV.has(ed.a) || usedV.has(ed.b)) continue;
              if (strict && (nearV.has(ed.a) || nearV.has(ed.b))) continue;
              pick = e;
              break;
            }
          }
          if (pick >= 0) break;
        }
        if (pick < 0) continue;
        chosen.push(pick);
        for (const v of [topo.edges[pick].a, topo.edges[pick].b]) {
          usedV.add(v);
          for (const u of topo.verts[v].adj) nearV.add(u);
        }
      }
    });
    const bag = BH.shuffle(pb, types.slice());
    return chosen.map((edge, i) => ({ edge, type: bag[i % bag.length] }));
  }

  SF.boardFairnessReport = function (state) {
    const topo = SF.topo(state.grid);
    const tiles = state.hexes.map((h) => (h.hidden ? 'sea' : h.terrain));
    const nums = state.hexes.map((h) => (h.hidden ? 0 : h.num));
    const homeHexes = [];
    for (const I of state.islands) if (I.home) homeHexes.push(...I.hexes);
    const land = tiles.filter(isLandT).length;
    return { tiles: tilesFair(topo, tiles, land, homeHexes), numbers: numbersFair(topo, tiles, nums) };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
