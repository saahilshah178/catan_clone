/* Oakhaven (the classic island game) — constants, building costs, piece limits, the development deck
 * (25 cards) and the number discs. */
(function (root) {
  'use strict';
  const CL = (root.CL = root.CL || {});

  CL.RES = ['wood', 'brick', 'wool', 'wheat', 'ore'];
  CL.LABEL = { wood: 'Wood', brick: 'Brick', wool: 'Wool', wheat: 'Wheat', ore: 'Ore' };

  // res: what one hex pays out on its number
  CL.TERRAIN = {
    forest: { name: 'Forest', res: 'wood', land: true },
    hills: { name: 'Hills', res: 'brick', land: true },
    pasture: { name: 'Pasture', res: 'wool', land: true },
    fields: { name: 'Fields', res: 'wheat', land: true },
    mountains: { name: 'Mountains', res: 'ore', land: true },
    desert: { name: 'Desert', res: null, land: true },
    sea: { name: 'Sea', res: null, land: false },
  };
  CL.LAND_TERRAINS = ['forest', 'hills', 'pasture', 'fields', 'mountains', 'desert'];
  CL.RES_TERRAIN = { wood: 'forest', brick: 'hills', wool: 'pasture', wheat: 'fields', ore: 'mountains' };

  CL.COST = {
    road: { wood: 1, brick: 1 },
    settlement: { wood: 1, brick: 1, wool: 1, wheat: 1 },
    city: { wheat: 2, ore: 3 },
    dev: { wool: 1, wheat: 1, ore: 1 },
  };

  // what is in the box
  CL.LIMITS = { roads: 15, settlements: 5, cities: 4 };
  CL.SUPPLY_START = { wood: 19, brick: 19, wool: 19, wheat: 19, ore: 19 };
  CL.TILE_BAG = [
    'forest', 'forest', 'forest', 'forest', 'pasture', 'pasture', 'pasture', 'pasture',
    'fields', 'fields', 'fields', 'fields', 'hills', 'hills', 'hills', 'mountains', 'mountains', 'mountains', 'desert',
  ];
  CL.NUMBER_BAG = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
  // the lettered discs, A to R, in the order they are laid in a spiral from a corner of the island
  CL.SPIRAL = [5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11];
  CL.PORT_BAG = ['any', 'any', 'any', 'any', 'wood', 'brick', 'wool', 'wheat', 'ore'];

  /* The 5–6 player box. With five or six at the table the island grows to 30 hexes (rows of
   * 3-4-5-6-5-4-3) with two deserts, the 28 discs lettered A to Y, Za, Zb, Zc replace the 18, two ports
   * are added (a 3:1 and a second wool port), and the supply and the development deck grow. The discs'
   * numbers follow the box's multiset (two 2s and 12s, three of everything else); their lettered order
   * is not printed in the rulebook and is a best reconstruction. */
  CL.BIG = {
    TILE_BAG: [
      'forest', 'forest', 'forest', 'forest', 'forest', 'forest', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture',
      'fields', 'fields', 'fields', 'fields', 'fields', 'fields', 'hills', 'hills', 'hills', 'hills', 'hills',
      'mountains', 'mountains', 'mountains', 'mountains', 'mountains', 'desert', 'desert',
    ],
    NUMBER_BAG: [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12],
    SPIRAL: [2, 5, 4, 6, 3, 9, 8, 11, 11, 10, 6, 3, 8, 4, 8, 10, 11, 12, 10, 5, 4, 9, 5, 9, 12, 3, 2, 6],
    PORT_BAG: ['any', 'any', 'any', 'any', 'any', 'wood', 'brick', 'wool', 'wool', 'wheat', 'ore'],
    SUPPLY_START: { wood: 24, brick: 24, wool: 24, wheat: 24, ore: 24 },
    DEV_N: { knight: 20, victory_point: 5, road_building: 3, invention: 3, monopoly: 3 },
  };
  /* The 7–8 player box (this project's own design: no 7–8 box is in print for this edition). With
   * seven or eight at the table the island grows again, to 44 hexes in rows of 4-5-6-7-7-6-5-4 with
   * two deserts, ringed by sea (CL.GRID_HUGE). 42 discs lettered A to Y, then Za to Zq: three 2s and
   * three 12s, four each of 3, 6, 8 and 11, five each of 4, 5, 9 and 10, so the rarest and the red
   * numbers keep the same share as in the 5–6 box. 13 ports (six 3:1, two wool, two wheat, one each
   * of the rest), 30 of each resource, and a 43-card development deck. Everything that is true of
   * the big box (the paired players turn above all) is true of this one too: `big` is set as well. */
  CL.HUGE = {
    TILE_BAG: [
      'forest', 'forest', 'forest', 'forest', 'forest', 'forest', 'forest', 'forest', 'forest',
      'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'pasture',
      'fields', 'fields', 'fields', 'fields', 'fields', 'fields', 'fields', 'fields',
      'hills', 'hills', 'hills', 'hills', 'hills', 'hills', 'hills', 'hills',
      'mountains', 'mountains', 'mountains', 'mountains', 'mountains', 'mountains', 'mountains', 'mountains',
      'desert', 'desert',
    ],
    NUMBER_BAG: [2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 6, 8, 8, 8, 8, 9, 9, 9, 9, 9, 10, 10, 10, 10, 10, 11, 11, 11, 11, 12, 12, 12],
    // laid from any corner with the deserts in the middle, no reds, twins, 2 beside 12 or corner over 12 pips touch
    SPIRAL: [2, 10, 3, 12, 6, 3, 6, 10, 5, 10, 4, 8, 3, 8, 4, 5, 8, 5, 9, 6, 5, 11, 4, 9, 4, 9, 12, 9, 11, 12, 10, 2, 11, 2, 3, 8, 11, 6, 4, 9, 5, 10],
    PORT_BAG: ['any', 'any', 'any', 'any', 'any', 'any', 'wood', 'brick', 'wool', 'wool', 'wheat', 'wheat', 'ore'],
    SUPPLY_START: { wood: 30, brick: 30, wool: 30, wheat: 30, ore: 30 },
    DEV_N: { knight: 26, victory_point: 5, road_building: 4, invention: 4, monopoly: 4 },
  };
  CL.MAX_PLAYERS = 8;
  // five or more players use the big box (and its paired players turn); seven or eight the huge island
  CL.isBig = (nPlayers) => nPlayers >= 5;
  CL.isHuge = (nPlayers) => nPlayers >= 7;
  // the letter on the k-th disc of a spiral: A..R for the base box, A..Y then Za, Zb, Zc for the big one
  // (Za to Zq for the huge one)
  CL.discLetter = (k) => (k < 25 ? String.fromCharCode(65 + k) : 'Z' + String.fromCharCode(97 + k - 25));
  /* What is in the box for this many players: { big, huge, tiles, numbers, spiral, ports, supply, dev } with
   * `dev` the number of each development card. */
  CL.boxFor = function (nPlayers) {
    const big = CL.isBig(nPlayers), huge = CL.isHuge(nPlayers);
    const set = huge ? CL.HUGE : big ? CL.BIG : null;
    const dev = {};
    for (const id of CL.DEV_IDS) dev[id] = set ? set.DEV_N[id] : CL.DEV[id].n;
    return set
      ? { big, huge, tiles: set.TILE_BAG, numbers: set.NUMBER_BAG, spiral: set.SPIRAL, ports: set.PORT_BAG, supply: set.SUPPLY_START, dev }
      : { big, huge, tiles: CL.TILE_BAG, numbers: CL.NUMBER_BAG, spiral: CL.SPIRAL, ports: CL.PORT_BAG, supply: CL.SUPPLY_START, dev };
  };

  CL.TARGET = 10;    // victory points to win, on your own turn
  CL.ARMY_MIN = 3;   // knights needed for Largest Army
  CL.ROAD_MIN = 5;   // road segments needed for Longest Route
  CL.AWARD_VP = 2;
  CL.HAND_LIMIT = 7; // more than this when a 7 is rolled and you discard half

  CL.DEV = {
    knight: { n: 14, kind: 'knight', name: 'Knight',
      text: 'Activate the robber: move it, then take 1 random resource card from a player with a settlement or city beside it. Stays face up in front of you and counts toward Largest Army.' },
    victory_point: { n: 5, kind: 'vp', name: 'Victory Point',
      text: 'Worth 1 victory point. Keep it hidden; it counts toward your total the moment you draw it, so it can win you the game on your turn.' },
    road_building: { n: 2, kind: 'progress', name: 'Road Building',
      text: 'Build 2 roads at no cost, following the normal rules for roads.' },
    invention: { n: 2, kind: 'progress', name: 'Invention',
      text: 'Take any 2 resource cards from the supply. You may use them to build this turn.' },
    monopoly: { n: 2, kind: 'progress', name: 'Monopoly',
      text: 'Name 1 resource. Every other player must give you all of their cards of that resource.' },
  };
  CL.DEV_IDS = ['knight', 'victory_point', 'road_building', 'invention', 'monopoly'];

  // the development deck for this many players (25 cards, 34 with five or six, 43 with seven or eight)
  CL.devDeckList = function (nPlayers) {
    const n = CL.boxFor(nPlayers || 4).dev;
    const out = [];
    for (const id of CL.DEV_IDS) for (let i = 0; i < n[id]; i++) out.push(id);
    return out;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
