/* Seafarers — scenario definitions (our own map layouts) and the random-archipelago generator.
 *
 * Layout rows use odd-r offset coordinates: odd rows sit half a hex to the right.
 *   '.'  no hex          '~'  sea
 *   'F'  fog (hidden; terrain and number come from the scenario's fog bag when discovered)
 *   upper-case letters   a region: random land drawn from bags[letter]
 *   lower-case letters   fixed terrain: f forest, h hills, p pasture, w fields, m mountains, d desert, g gold
 * Islands that contain a cell of a `home` region are home islands (setup:'home' restricts the opening
 * settlements to them). Ports go on the coasts of the home island(s), or of every island of 4+ hexes
 * when the scenario has no home island. */
(function (root) {
  'use strict';
  const SF = (root.SF = root.SF || {});

  SF.FIXED = { f: 'forest', h: 'hills', p: 'pasture', w: 'fields', m: 'mountains', d: 'desert', g: 'gold' };

  const BASE_TILES = [
    'forest', 'forest', 'forest', 'forest', 'pasture', 'pasture', 'pasture', 'pasture',
    'fields', 'fields', 'fields', 'fields', 'hills', 'hills', 'hills', 'mountains', 'mountains', 'mountains', 'desert',
  ];
  const BASE_NUMS = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];

  const OUTER_ISLES = {
    id: 'outer_isles',
    name: 'Heading for New Shores',
    blurb: 'A large, rich home island faces a narrow strait. Beyond it lie three small isles, two of them '
      + 'hiding gold fields. A good first voyage: settle at home, then build ships and claim the outer isles.',
    target: 14,
    islandBonus: 2,
    setup: 'home',
    home: ['H'],
    layout: [
      '.~~~~~~~~~.',
      '~~~~~~~OO~.',
      '~~HHH~~O~~~',
      '~HHHH~~~~O.',
      '~HHHHH~~OO~',
      '~HHHH~~~~O.',
      '~~HHH~~O~~~',
      '~~~~~~~OO~.',
      '.~~~~~~~~~.',
    ],
    bags: {
      H: { tiles: BASE_TILES.slice(), nums: BASE_NUMS.slice() },
      O: {
        tiles: ['gold', 'gold', 'forest', 'forest', 'hills', 'pasture', 'pasture', 'fields', 'fields', 'mountains'],
        nums: [3, 4, 5, 5, 6, 8, 9, 10, 10, 11],
      },
    },
    ports: ['any', 'any', 'any', 'any', 'wood', 'brick', 'wool', 'wheat', 'ore'],
  };

  const SCATTERED = {
    id: 'scattered',
    name: 'The Four Islands',
    blurb: 'Four islands of much the same worth, each with every resource, ring a tiny gold-rich islet. '
      + 'Start wherever you like; every island you settle beyond your first ones is worth 2 extra points.',
    target: 13,
    islandBonus: 2,
    setup: 'any',
    home: [],
    layout: [
      '.~~~~~~~~~.',
      '~~AA~~~BB~.',
      '~AAA~~~BBB~',
      '~~A~~O~~B~.',
      '~~~~OO~~~~~',
      '~~C~~~~~D~.',
      '~CCC~~~DDD~',
      '~~CC~~~DD~.',
      '.~~~~~~~~~.',
    ],
    bags: {
      A: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains', 'forest'], nums: [6, 5, 4, 10, 11, 3] },
      B: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains', 'pasture'], nums: [8, 9, 10, 4, 3, 11] },
      C: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains', 'fields'], nums: [8, 5, 3, 9, 12, 10] },
      D: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains', 'hills'], nums: [6, 9, 10, 2, 11, 5] },
      O: { tiles: ['gold', 'gold', 'desert'], nums: [4, 10] },
    },
    ports: ['any', 'any', 'any', 'wood', 'brick', 'wool', 'wheat', 'ore'],
  };

  const MIST = {
    id: 'mist',
    name: 'The Fog Islands',
    blurb: 'Your home island looks out on a bank of mist. Sail or build into it to find out what lies there: '
      + 'each discovered land hex pays its finder a resource, and new islands are worth 2 points to settle.',
    target: 12,
    islandBonus: 2,
    setup: 'home',
    home: ['H'],
    layout: [
      '.~~~~~~~~~.',
      '~~~~~~FFF~.',
      '~~HHH~~FFF~',
      '~HHHH~~FF~.',
      '~HHHH~~FFF~',
      '~HHH~~~FF~.',
      '~~HH~~FFF~~',
      '~~~~~~FFF~.',
      '.~~~~~~~~~.',
    ],
    bags: {
      H: {
        tiles: ['forest', 'forest', 'forest', 'hills', 'hills', 'pasture', 'pasture', 'pasture',
          'fields', 'fields', 'fields', 'mountains', 'mountains', 'desert', 'hills', 'mountains'],
        nums: [2, 3, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 12],
      },
    },
    fog: {
      tiles: ['sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'gold', 'gold',
        'forest', 'forest', 'hills', 'hills', 'pasture', 'pasture', 'fields', 'fields', 'mountains', 'mountains', 'mountains'],
      nums: [3, 4, 4, 5, 6, 8, 9, 10, 10, 11, 3, 5, 9],
    },
    ports: ['any', 'any', 'wood', 'brick', 'wool', 'wheat', 'ore'],
  };

  const RANDOM = {
    id: 'random',
    name: 'Random Archipelago',
    blurb: 'A fresh chart every game: one large home island and a handful of outer isles, two of them with gold. '
      + 'Read the map before you settle.',
    target: 13,
    islandBonus: 2,
    setup: 'home',
    home: ['H'],
    generated: true,
    ports: ['any', 'any', 'any', 'wood', 'brick', 'wool', 'wheat', 'ore'],
  };

  SF.SCENARIOS = [OUTER_ISLES, SCATTERED, MIST, RANDOM];
  SF.SCENARIO_BY_ID = {};
  for (const s of SF.SCENARIOS) SF.SCENARIO_BY_ID[s.id] = s;
  SF.scenario = (id) => SF.SCENARIO_BY_ID[id] || OUTER_ISLES;

  // ------------------------------------------------------------------ random archipelago
  const ROWS = 9, COLS = 11;
  function frame() {
    const rows = [];
    for (let r = 0; r < ROWS; r++) {
      const row = [];
      for (let c = 0; c < COLS; c++) {
        let ch = '~';
        if ((r === 0 || r === ROWS - 1) && (c === 0 || c === COLS - 1)) ch = '.';
        if (r % 2 === 1 && c === COLS - 1) ch = '.';
        row.push(ch);
      }
      rows.push(row);
    }
    return rows;
  }
  function neighbours(c, r) {
    const odd = r & 1;
    const d = odd
      ? [[1, 0], [-1, 0], [0, -1], [1, -1], [0, 1], [1, 1]]
      : [[1, 0], [-1, 0], [-1, -1], [0, -1], [-1, 1], [0, 1]];
    return d.map(([dc, dr]) => [c + dc, r + dr]);
  }
  const inGrid = (rows, c, r) => r >= 0 && r < ROWS && c >= 0 && c < COLS && rows[r][c] !== '.';
  // land may only go where every neighbour is on the board, so the sea always rings the coast
  const landOk = (rows, c, r) => inGrid(rows, c, r) && neighbours(c, r).every(([x, y]) => inGrid(rows, x, y));

  function grow(rows, owner, box, seed, size, id, maxCol) {
    const cells = [seed];
    owner[seed[1]][seed[0]] = id;
    const touchesOther = (c, r) => neighbours(c, r).some(([x, y]) => inGrid(rows, x, y) && owner[y][x] != null && owner[y][x] !== id);
    while (cells.length < size) {
      const front = [];
      for (const [c, r] of cells) {
        for (const [x, y] of neighbours(c, r)) {
          if (!landOk(rows, x, y) || owner[y][x] != null || touchesOther(x, y)) continue;
          if (maxCol != null && x > maxCol) continue;
          const k = neighbours(x, y).filter(([u, w]) => inGrid(rows, u, w) && owner[w][u] === id).length;
          front.push({ x, y, w: k * k });
        }
      }
      if (!front.length) return null;
      let tot = 0;
      for (const f of front) tot += f.w;
      let pick = SF.rand01(box) * tot;
      let ch = front[0];
      for (const f of front) { pick -= f.w; if (pick <= 0) { ch = f; break; } }
      owner[ch.y][ch.x] = id;
      cells.push([ch.x, ch.y]);
    }
    return cells;
  }

  SF.rand01 = (box) => root.BH.rand(box);

  /* Returns { layout, bags } for a seeded random archipelago. */
  SF.randomLayout = function (box) {
    const BH = root.BH;
    for (let attempt = 0; attempt < 400; attempt++) {
      const rows = frame();
      const owner = rows.map((row) => row.map(() => null));
      const homeSize = 16 + BH.randInt(box, 3);
      const total = 28 + BH.randInt(box, 5);
      const nOuter = 3 + BH.randInt(box, 3);
      const outerTotal = total - homeSize;
      if (outerTotal < nOuter * 2) continue;
      const seed = [2 + BH.randInt(box, 2), 3 + BH.randInt(box, 3)];
      const home = grow(rows, owner, box, seed, homeSize, 0, 5);
      if (!home) continue;
      // split the outer land into islands of 2..6 hexes
      const sizes = new Array(nOuter).fill(2);
      for (let left = outerTotal - 2 * nOuter; left > 0; left--) {
        const open = sizes.map((s, i) => i).filter((i) => sizes[i] < 6);
        if (!open.length) break;
        sizes[open[BH.randInt(box, open.length)]]++;
      }
      if (sizes.reduce((a, b) => a + b, 0) !== outerTotal) continue;
      const islands = [];
      let okAll = true;
      for (let i = 0; i < nOuter && okAll; i++) {
        let placed = null;
        for (let t = 0; t < 40 && !placed; t++) {
          const c = 1 + BH.randInt(box, COLS - 2), r = 1 + BH.randInt(box, ROWS - 2);
          if (!landOk(rows, c, r) || owner[r][c] != null) continue;
          if (neighbours(c, r).some(([x, y]) => inGrid(rows, x, y) && owner[y][x] != null)) continue;
          const snap = owner.map((row) => row.slice());
          const cells = grow(rows, owner, box, [c, r], sizes[i], i + 1, null);
          if (cells) placed = cells;
          else for (let y = 0; y < ROWS; y++) owner[y] = snap[y];
        }
        if (!placed) okAll = false;
        else islands.push(placed);
      }
      if (!okAll) continue;
      for (const [c, r] of home) rows[r][c] = 'H';
      for (const isl of islands) for (const [c, r] of isl) rows[r][c] = 'O';
      // two gold fields on two different outer islands
      const order = BH.shuffle(box, islands.map((_, i) => i));
      for (const i of order.slice(0, 2)) {
        const isl = islands[i];
        const [c, r] = isl[BH.randInt(box, isl.length)];
        rows[r][c] = 'g';
      }
      const nHome = home.length, nOut = outerTotal - 2;
      const homeCycle = ['forest', 'pasture', 'fields', 'hills', 'mountains'];
      const homeTiles = ['desert'];
      for (let i = 0; homeTiles.length < nHome; i++) homeTiles.push(homeCycle[i % 5]);
      const outCycle = ['forest', 'hills', 'pasture', 'fields', 'mountains'];
      const off = BH.randInt(box, 5);
      const outTiles = [];
      for (let i = 0; outTiles.length < nOut; i++) outTiles.push(outCycle[(i + off) % 5]);
      const homeNums = BASE_NUMS.slice();
      const drop = [11, 3, 10, 4, 9, 5];
      for (let i = 0; homeNums.length > nHome - 1; i++) homeNums.splice(homeNums.indexOf(drop[i]), 1);
      const outPool = [4, 10, 5, 9, 3, 11, 6, 8, 4, 10, 5, 9, 2, 12, 3, 11];
      const outNums = outPool.slice(0, outerTotal);
      return {
        layout: rows.map((row) => row.join('')),
        bags: { H: { tiles: homeTiles, nums: homeNums }, O: { tiles: outTiles, nums: outNums } },
      };
    }
    // extremely unlikely: fall back to the fixed outer-isles chart
    return { layout: OUTER_ISLES.layout.slice(), bags: JSON.parse(JSON.stringify(OUTER_ISLES.bags)) };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
