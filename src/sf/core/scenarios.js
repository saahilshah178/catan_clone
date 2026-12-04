/* Saltwind Isles — scenario definitions (our own map layouts) and the random-archipelago generator.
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
    name: 'The Outer Isles',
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
    name: 'Scattered Isles',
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
    name: 'Sea of Mist',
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

  // ------------------------------------------------------------------ the 5–6 player charts
  /* With 5 or 6 players every scenario is played on the bigger chart of the 5–6 player extension. The
   * component counts (land and sea hexes by terrain, number discs by value, ports), the number and rough
   * place of the islands and the set-up rule follow the extension's rulebook; the exact layouts are our
   * own. The points to win and the island bonus are the same as with 3–4 players (the extension keeps
   * them).
   *
   * Frames: the extension's frame holds 56 hexes for these first scenarios and 63 for the fog and the
   * free-play chart, in seven rows. Here the frame is the ring of open water around the interior, as on
   * the 3–4 charts, so the interior holds exactly the rulebook's hexes:
   *   56: rows of 7, 8, 9, 8, 9, 8, 7 hexes        63: rows of 8, 9, 10, 9, 10, 9, 8 hexes
   * (the middle row is one hex shorter at each end, where the frame pieces meet). */
  const BIG_TILES = [ // the 30-hex island of the 5–6 player extension
    'forest', 'forest', 'forest', 'forest', 'forest', 'forest', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture',
    'fields', 'fields', 'fields', 'fields', 'fields', 'fields', 'hills', 'hills', 'hills', 'hills', 'hills',
    'mountains', 'mountains', 'mountains', 'mountains', 'mountains', 'desert', 'desert',
  ];
  const BIG_NUMS = [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12];
  // 11 ports: five 3:1 and six 2:1 (wool twice)
  const BIG_PORTS = ['any', 'any', 'any', 'any', 'any', 'wood', 'brick', 'wool', 'wool', 'wheat', 'ore'];
  // the two empty frames ('I' = an interior hex, '~' = the open water of the frame)
  SF.FRAME56 = [
    '..~~~~~~~~.',
    '.~IIIIIII~.',
    '.~IIIIIIII~',
    '~IIIIIIIII~',
    '.~IIIIIIII~',
    '~IIIIIIIII~',
    '.~IIIIIIII~',
    '.~IIIIIII~.',
    '..~~~~~~~~.',
  ];
  SF.FRAME63 = [
    '..~~~~~~~~~.',
    '.~IIIIIIII~.',
    '.~IIIIIIIII~',
    '~IIIIIIIIII~',
    '.~IIIIIIIII~',
    '~IIIIIIIIII~',
    '.~IIIIIIIII~',
    '.~IIIIIIII~.',
    '..~~~~~~~~~.',
  ];

  /* Heading for New Shores, 5–6: the 30-hex island of the 5–6 extension in the middle (rows of 3-4-5-6-5-4-3),
   * at one end two 3-hex isles, at the other four single hexes: 10 hexes with 3 gold fields, 1 fields, 2 hills,
   * 2 mountains, 1 pasture, 1 forest and one disc of each number; 16 sea hexes; 11 ports on the main island. */
  OUTER_ISLES.big56 = {
    frame: 56,
    layout: [
      '..~~~~~~~~.',
      '.~O~HHH~O~.',
      '.~O~HHHH~~~',
      '~O~HHHHH~O~',
      '.~~HHHHHH~~',
      '~O~HHHHH~O~',
      '.~O~HHHH~~~',
      '.~O~HHH~O~.',
      '..~~~~~~~~.',
    ],
    bags: {
      H: { tiles: BIG_TILES.slice(), nums: BIG_NUMS.slice() },
      O: {
        tiles: ['gold', 'gold', 'gold', 'fields', 'hills', 'hills', 'mountains', 'mountains', 'pasture', 'forest'],
        nums: [2, 3, 4, 5, 6, 8, 9, 10, 11, 12],
      },
    },
    ports: BIG_PORTS.slice(),
  };

  /* The Six Islands (the 5–6 version of The Four Islands): six islands in two rows of three with a channel
   * of open water between the rows; 32 land hexes (7 forest, 7 pasture, 6 each of fields, hills and
   * mountains: every island has each resource, the two 6-hex islands one more forest or pasture), no gold,
   * no desert, 24 sea hexes, 11 ports. With no desert the robber starts on a 12. */
  SCATTERED.big56 = {
    frame: 56,
    layout: [
      '..~~~~~~~~.',
      '.~AA~BB~C~.',
      '.~AA~BB~CC~',
      '~~A~~B~CCC~',
      '.~~~~~~~~~~',
      '~KKK~E~~D~~',
      '.~KK~EE~DD~',
      '.~K~EE~DD~.',
      '..~~~~~~~~.',
    ],
    bags: {
      A: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains'], nums: [6, 4, 9, 2, 10] },
      B: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains'], nums: [8, 5, 10, 3, 11] },
      C: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains', 'forest'], nums: [6, 8, 4, 3, 10, 12] },
      D: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains'], nums: [6, 5, 9, 3, 11] },
      E: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains'], nums: [8, 4, 9, 5, 12] },
      K: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains', 'pasture'], nums: [6, 5, 10, 9, 4, 2] },
    },
    ports: BIG_PORTS.slice(),
  };

  /* The Fog Island, 5–6: a 24-hex home island along one side, two lone gold fields in the far corners, and
   * between them a broad band of 25 hexes of mist. Face up: 12 sea, 1 desert, 2 gold, 5 fields, 5 hills,
   * 5 mountains, 4 pasture, 4 forest and 25 discs. Hidden: 12 sea, 1 gold, 2 fields, 2 hills, 2 mountains,
   * 3 pasture, 3 forest and 13 discs. 9 ports (one of each 2:1, four 3:1). */
  MIST.big56 = {
    frame: 63,
    layout: [
      '..~~~~~~~~~.',
      '.~GFFFFFFG~.',
      '.~FFFFFFFFF~',
      '~FFF~~~~FFF~',
      '.~F~~HHH~~F~',
      '~F~HHHHHH~F~',
      '.~~HHHHHHH~~',
      '.~HHHHHHHH~.',
      '..~~~~~~~~~.',
    ],
    bags: {
      H: {
        tiles: ['desert', 'fields', 'fields', 'fields', 'fields', 'fields', 'hills', 'hills', 'hills', 'hills', 'hills',
          'mountains', 'mountains', 'mountains', 'mountains', 'mountains', 'pasture', 'pasture', 'pasture', 'pasture',
          'forest', 'forest', 'forest', 'forest'],
        nums: [2, 3, 3, 3, 4, 4, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 10, 10, 11, 11, 11, 12, 12],
      },
      G: { tiles: ['gold', 'gold'], nums: [4, 10] },
    },
    fog: {
      tiles: ['sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'gold',
        'fields', 'fields', 'hills', 'hills', 'mountains', 'mountains', 'pasture', 'pasture', 'pasture', 'forest', 'forest', 'forest'],
      nums: [2, 2, 3, 4, 5, 5, 6, 8, 9, 9, 10, 11, 12],
    },
    ports: ['any', 'any', 'any', 'any', 'wood', 'brick', 'wool', 'wheat', 'ore'],
  };

  /* New World, 5–6: a fresh chart every game on the 63-hex frame: 42 land hexes (7 of each resource,
   * 4 gold, 3 desert) and 21 sea hexes, 39 discs, 11 ports. Our version keeps the 3–4 shape: one large
   * home island against one side of the frame and four to six outer isles, each gold field on a
   * different one. (The rulebook's disc table lists 40 discs for its 39 numbered hexes; we leave out
   * one 12, so 2 and 12 come twice each.) */
  RANDOM.big56 = {
    frame: 63,
    generated: true,
    ports: BIG_PORTS.slice(),
  };
  const BIG_RANDOM_NUMS = [2, 2, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 8, 8, 8, 8, 8,
    9, 9, 9, 9, 9, 10, 10, 10, 10, 11, 11, 11, 11, 12, 12];

  // ------------------------------------------------------------------ the 7–8 player charts
  /* With 7 or 8 players every scenario is played on a bigger chart still. No 7–8 player extension is in
   * print for this game: these charts are this project's own, made in the spirit of the 5–6 ones and grown
   * from them by about the same step as the 5–6 charts grew from the 3–4 ones (some 40% more land and
   * resources, more outer isles, more mist, more land hexes). Points to win, the island bonus and the
   * set-up rule stay the same, as they do with five or six. There is no printed frame to match, so the
   * open water simply rings each chart as on the 3–4 charts.
   *
   * The main islands use the island of the shared 7–8 box (the classic game's, CL.HUGE): 44 hexes in rows
   * of 4-5-6-7-7-6-5-4, with its tiles (9 forest, 9 pasture, 8 fields, 8 hills, 8 mountains, 2 deserts) and
   * its 42 discs. Ports: 13 (six 3:1, two wool, two wheat, one each of the rest) where the 5–6 chart has 11. */
  const HUGE_TILES = [
    'forest', 'forest', 'forest', 'forest', 'forest', 'forest', 'forest', 'forest', 'forest',
    'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture',
    'fields', 'fields', 'fields', 'fields', 'fields', 'fields', 'fields', 'fields',
    'hills', 'hills', 'hills', 'hills', 'hills', 'hills', 'hills', 'hills',
    'mountains', 'mountains', 'mountains', 'mountains', 'mountains', 'mountains', 'mountains', 'mountains',
    'desert', 'desert',
  ];
  const HUGE_NUMS = [2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 6, 8, 8, 8, 8,
    9, 9, 9, 9, 9, 10, 10, 10, 10, 10, 11, 11, 11, 11, 12, 12, 12];
  const HUGE_PORTS = ['any', 'any', 'any', 'any', 'any', 'any', 'wood', 'brick', 'wool', 'wool', 'wheat', 'wheat', 'ore'];
  // the frame of the 7–8 random chart: 91 hexes inside, in rows of 9, 10, 11, 10, 11, 10, 11, 10, 9
  SF.FRAME91 = [
    '..~~~~~~~~~~.',
    '.~IIIIIIIII~.',
    '.~IIIIIIIIII~',
    '~IIIIIIIIIII~',
    '.~IIIIIIIIII~',
    '~IIIIIIIIIII~',
    '.~IIIIIIIIII~',
    '~IIIIIIIIIII~',
    '.~IIIIIIIIII~',
    '.~IIIIIIIII~.',
    '..~~~~~~~~~~.',
  ];

  /* The Outer Isles, 7–8: the 44-hex island in the middle, and across a strait on either side 14 outer
   * hexes: at one end two 4-hex isles, at the other three 2-hex isles. The outer hexes hold 4 gold fields
   * and two each of the five resources, with 14 discs (one of each number, and a second 4, 5, 9 and 10).
   * 13 ports on the main island. 58 land hexes in all (the 5–6 chart has 40). */
  OUTER_ISLES.huge78 = {
    layout: [
      '.~~~~~~~~~~~~.',
      '~OO~~HHHH~~O~.',
      '~O~~~HHHHH~O~~',
      '~O~~HHHHHH~~~.',
      '~~~~HHHHHHH~O~',
      '~~~~HHHHHHH~O~',
      '~O~~~HHHHHH~~~',
      '~OO~~HHHHH~O~.',
      '~~O~~~HHHH~O~~',
      '.~~~~~~~~~~~~.',
    ],
    bags: {
      H: { tiles: HUGE_TILES.slice(), nums: HUGE_NUMS.slice() },
      O: {
        tiles: ['gold', 'gold', 'gold', 'gold', 'fields', 'fields', 'hills', 'hills', 'mountains', 'mountains',
          'pasture', 'pasture', 'forest', 'forest'],
        nums: [2, 3, 4, 4, 5, 5, 6, 8, 9, 9, 10, 10, 11, 12],
      },
    },
    ports: HUGE_PORTS.slice(),
  };

  /* The Eight Islands (Scattered Isles, 7–8): eight islands in two rows of four with open water between the
   * rows; 44 land hexes. Four islands have 5 hexes and four have 6; every island has each resource, the
   * 6-hex ones one more forest, pasture, fields or hills (9, 9, 9, 9 and 8 mountains). No gold and no
   * desert, as on the Six Islands, so the robber starts on a 12. Each island has one red number, and the
   * discs are shared out so every island of a size is worth the same (16 pips for five hexes, 18 for six).
   * 13 ports. */
  SCATTERED.huge78 = {
    layout: [
      '..~~~~~~~~~~~~~.',
      '.~AA~BB~CC~DD~~.',
      '.~AA~BBB~CC~DDD~',
      '~~A~~~B~C~~~D~~.',
      '.~~~~~~~~~~~~~~~',
      '~JJ~~EE~~LL~~K~.',
      '.~JJ~EE~~LLL~KK~',
      '~~JJ~E~~~L~~KK~.',
      '..~~~~~~~~~~~~~.',
    ],
    bags: {
      A: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains'], nums: [6, 5, 10, 3, 11] },
      B: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains', 'forest'], nums: [6, 9, 4, 10, 2, 3] },
      C: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains'], nums: [8, 9, 4, 3, 11] },
      D: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains', 'pasture'], nums: [8, 5, 9, 10, 2, 12] },
      E: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains'], nums: [6, 9, 10, 3, 11] },
      J: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains', 'fields'], nums: [6, 9, 5, 4, 2, 12] },
      K: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains'], nums: [8, 5, 4, 3, 11] },
      L: { tiles: ['forest', 'hills', 'pasture', 'fields', 'mountains', 'hills'], nums: [8, 5, 4, 10, 11, 12] },
    },
    ports: HUGE_PORTS.slice(),
  };

  /* The Sea of Mist, 7–8: a 34-hex home island along one side, two lone gold fields in the far corners, and
   * between them a band of 35 spaces of mist wrapped round the island. Face up: 1 desert, 7 each of fields,
   * hills and mountains, 6 each of pasture and forest (33 discs), and the two gold fields. Hidden: 17 sea,
   * 2 gold, 3 fields, 3 hills, 3 mountains, 4 pasture, 3 forest and 18 discs. 11 ports. */
  MIST.huge78 = {
    layout: [
      '..~~~~~~~~~~~~~.',
      '.~GFFFFFFFFFG~~.',
      '.~FFFFFFFFFFF~~~',
      '~FFF~~~~~~~FFF~.',
      '.~FF~~HHHH~~FF~~',
      '~F~~HHHHHH~~F~~.',
      '.~F~HHHHHHH~~~~~',
      '~F~HHHHHHHH~F~~.',
      '.~~HHHHHHHHH~~~~',
      '..~~~~~~~~~~~~~.',
    ],
    bags: {
      H: {
        tiles: ['desert', 'fields', 'fields', 'fields', 'fields', 'fields', 'fields', 'fields',
          'hills', 'hills', 'hills', 'hills', 'hills', 'hills', 'hills',
          'mountains', 'mountains', 'mountains', 'mountains', 'mountains', 'mountains', 'mountains',
          'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture',
          'forest', 'forest', 'forest', 'forest', 'forest', 'forest'],
        nums: [2, 2, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6, 8, 8, 8, 8, 9, 9, 9, 9, 10, 10, 10, 10, 11, 11, 11, 12],
      },
      G: { tiles: ['gold', 'gold'], nums: [4, 10] },
    },
    fog: {
      tiles: ['sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea', 'sea',
        'gold', 'gold', 'fields', 'fields', 'fields', 'hills', 'hills', 'hills', 'mountains', 'mountains', 'mountains',
        'pasture', 'pasture', 'pasture', 'pasture', 'forest', 'forest', 'forest'],
      nums: [2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 9, 9, 10, 10, 11, 11, 12],
    },
    ports: BIG_PORTS.slice(),
  };

  /* The Random Archipelago, 7–8: a fresh chart every game on the 91-hex frame: 58 land hexes (10 of each
   * resource, 5 gold, 3 deserts) and 33 sea hexes, 55 discs, 13 ports. As with fewer players: one large
   * home island (34-36 hexes, one desert) against one side, and six to eight outer isles, each gold field on
   * a different one. */
  RANDOM.huge78 = {
    generated: true,
    ports: HUGE_PORTS.slice(),
  };
  const HUGE_RANDOM_NUMS = [2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6,
    8, 8, 8, 8, 8, 8, 8, 9, 9, 9, 9, 9, 9, 9, 10, 10, 10, 10, 10, 10, 11, 11, 11, 11, 11, 12, 12, 12];

  SF.SCENARIOS = [OUTER_ISLES, SCATTERED, MIST, RANDOM];
  SF.SCENARIO_BY_ID = {};
  for (const s of SF.SCENARIOS) SF.SCENARIO_BY_ID[s.id] = s;
  SF.scenario = (id) => SF.SCENARIO_BY_ID[id] || OUTER_ISLES;
  /* The scenario as played by `nPlayers`: with 5 or 6 the 5–6 chart (layout, bags, fog, ports, frame and a
   * `big: true` flag), with 7 or 8 the 7–8 chart (`big` and `huge` both set), over the same id, name,
   * target, island bonus and set-up rule. */
  SF.scenarioFor = function (id, nPlayers) {
    const sc = SF.scenario(id);
    const huge = nPlayers >= 7 && sc.huge78;
    if (!huge && (!(nPlayers >= 5) || !sc.big56)) return sc;
    const out = Object.assign({}, sc, huge ? sc.huge78 : sc.big56);
    delete out.big56;
    delete out.huge78;
    out.big = true;
    if (huge) out.huge = true;
    return out;
  };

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

  /* Returns { layout, bags } for a seeded 5–6 player random archipelago on the 63-hex frame: a home island
   * of 24-26 hexes (one desert) against one side, and four to six outer isles of 2-6 hexes holding the
   * rest (four gold fields, each on a different isle, and two deserts). With only 21 sea hexes inside the
   * frame, the home island grows from one side so its coast needs little water. */
  SF.randomLayoutBig = (box) => bigArchipelago(box, {
    frame: SF.FRAME63, land: 42, home: [24, 3], outer: [4, 3], gold: 4, each: 7, nums: BIG_RANDOM_NUMS,
    fallback: OUTER_ISLES.big56,
  });
  /* The same for 7–8 players on the 91-hex frame: a home island of 34-36 hexes (one desert) and six to eight
   * outer isles holding the rest (five gold fields, each on a different isle, and two deserts). */
  SF.randomLayoutHuge = (box) => bigArchipelago(box, {
    frame: SF.FRAME91, land: 58, home: [34, 3], outer: [6, 3], gold: 5, each: 10, nums: HUGE_RANDOM_NUMS,
    fallback: OUTER_ISLES.huge78,
  });
  /* spec: { frame, land (hexes in all), home: [least, choices], outer: [fewest isles, choices], gold (isles
   * with a gold field), each (hexes of every resource), nums (the disc bag), fallback (a fixed chart) }. */
  function bigArchipelago(box, spec) {
    const BH = root.BH;
    const T = spec.frame;
    const NR = T.length, NC = T[0].length;
    const mid = Math.floor((NC - 1) / 2); // the home island keeps to the right of this column
    const interior = (c, r) => r >= 0 && r < NR && c >= 0 && c < NC && T[r][c] === 'I';
    const onBoard = (c, r) => r >= 0 && r < NR && c >= 0 && c < NC && T[r][c] !== '.';
    for (let attempt = 0; attempt < 400; attempt++) {
      const owner = T.map((row) => row.split('').map(() => null));
      const homeSize = spec.home[0] + BH.randInt(box, spec.home[1]);
      const outerTotal = spec.land - homeSize;
      const nOuter = spec.outer[0] + BH.randInt(box, spec.outer[1]);
      const touchesOther = (c, r, id) => neighbours(c, r).some(([x, y]) => onBoard(x, y) && owner[y][x] != null && owner[y][x] !== id);
      const growOn = (seed, size, id, allow, lean) => {
        const cells = [seed];
        owner[seed[1]][seed[0]] = id;
        while (cells.length < size) {
          const front = [];
          for (const [c, r] of cells) {
            for (const [x, y] of neighbours(c, r)) {
              if (!interior(x, y) || owner[y][x] != null || touchesOther(x, y, id) || (allow && !allow(x, y))) continue;
              if (front.some((f) => f.x === x && f.y === y)) continue;
              const k = neighbours(x, y).filter(([u, w]) => onBoard(u, w) && owner[w][u] === id).length;
              front.push({ x, y, w: k * k * k * (lean ? 1 + 0.6 * (x - mid) : 1) });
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
      };
      // the home island: grown against the right-hand side of the frame (mirrored afterwards half the time)
      const home = growOn([mid + 3 + BH.randInt(box, 2), Math.floor(NR / 2) - 1 + BH.randInt(box, 3)], homeSize, 0, (x) => x >= mid, true);
      if (!home) continue;
      const sizes = new Array(nOuter).fill(2);
      for (let left = outerTotal - 2 * nOuter; left > 0; left--) {
        const open = sizes.map((s, i) => i).filter((i) => sizes[i] < 6);
        if (!open.length) break;
        sizes[open[BH.randInt(box, open.length)]]++;
      }
      if (sizes.reduce((a, b) => a + b, 0) !== outerTotal) continue;
      sizes.sort((a, b) => b - a); // the big isles first, while there is room
      // a few goes at the outer isles around the same home island before starting afresh
      const afterHome = owner.map((row) => row.slice());
      let islands = [];
      let okAll = false;
      for (let go = 0; go < 6 && !okAll; go++) {
        for (let y = 0; y < NR; y++) owner[y] = afterHome[y].slice();
        islands = [];
        okAll = true;
        for (let i = 0; i < nOuter && okAll; i++) {
          let placed = null;
          const free = [];
          for (let r = 1; r < NR - 1; r++) {
            for (let c = 0; c < NC; c++) {
              if (interior(c, r) && owner[r][c] == null && !neighbours(c, r).some(([x, y]) => onBoard(x, y) && owner[y][x] != null)) free.push([c, r]);
            }
          }
          for (let t = 0; t < 12 && !placed && free.length; t++) {
            const [c, r] = free[BH.randInt(box, free.length)];
            const snap = owner.map((row) => row.slice());
            const cells = growOn([c, r], sizes[i], i + 1, null);
            if (cells) placed = cells;
            else for (let y = 0; y < NR; y++) owner[y] = snap[y];
          }
          if (!placed) okAll = false;
          else islands.push(placed);
        }
      }
      if (!okAll) continue;
      const rows = T.map((row) => row.replace(/I/g, '~').split(''));
      for (const [c, r] of home) rows[r][c] = 'H';
      for (const isl of islands) for (const [c, r] of isl) rows[r][c] = 'O';
      // the gold fields (four, or five with 7–8) on as many different outer isles
      const order = BH.shuffle(box, islands.map((_, i) => i));
      for (const i of order.slice(0, spec.gold)) {
        const isl = islands[i];
        const [c, r] = isl[BH.randInt(box, isl.length)];
        rows[r][c] = 'g';
      }
      // resources: 7 (or 10) of each in all; the home island takes as even a share as its size allows
      const kinds = BH.shuffle(box, ['forest', 'pasture', 'fields', 'hills', 'mountains']);
      const homeTiles = ['desert'], outTiles = ['desert', 'desert'];
      for (let i = 0; i < 5; i++) {
        const nHome = Math.floor((homeSize - 1) / 5) + (i < (homeSize - 1) % 5 ? 1 : 0);
        for (let j = 0; j < spec.each; j++) (j < nHome ? homeTiles : outTiles).push(kinds[i]);
      }
      // discs: deal the 39 (or 55) out in order of value so both parts get a like mix (the generator shuffles them)
      const sorted = spec.nums.slice().sort((a, b) => (BH.PIPS[b] - BH.PIPS[a]) || (a - b));
      const nHomeNums = homeSize - 1;
      const homeNums = [], outNums = [];
      const off = SF.rand01(box);
      sorted.forEach((n, i) => {
        const want = Math.floor((i + 1) * nHomeNums / sorted.length + off) - Math.floor(i * nHomeNums / sorted.length + off);
        if (want > 0 && homeNums.length < nHomeNums) homeNums.push(n); else outNums.push(n);
      });
      while (homeNums.length < nHomeNums) homeNums.push(outNums.pop());
      if (outNums.filter((n) => n !== 6 && n !== 8).length < spec.gold) continue;
      // half the time the chart is mirrored left to right, and half the time top to bottom
      let out = rows.map((row) => row.join(''));
      if (BH.randInt(box, 2)) {
        out = out.map((row, r) => {
          const res = new Array(NC).fill('.');
          for (let c = 0; c < NC; c++) {
            const c2 = (r & 1) ? NC - 1 - c : NC - c;
            if (c2 >= 0 && c2 < NC) res[c2] = row[c];
          }
          return res.join('');
        });
      }
      if (BH.randInt(box, 2)) out = out.slice().reverse();
      return { layout: out, bags: { H: { tiles: homeTiles, nums: homeNums }, O: { tiles: outTiles, nums: outNums } } };
    }
    // extremely unlikely: fall back to the fixed Outer Isles chart for as many players
    return { layout: spec.fallback.layout.slice(), bags: JSON.parse(JSON.stringify(spec.fallback.bags)) };
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
