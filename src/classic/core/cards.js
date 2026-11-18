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
  CL.BANK_START = { wood: 19, brick: 19, wool: 19, wheat: 19, ore: 19 };
  CL.TILE_BAG = [
    'forest', 'forest', 'forest', 'forest', 'pasture', 'pasture', 'pasture', 'pasture',
    'fields', 'fields', 'fields', 'fields', 'hills', 'hills', 'hills', 'mountains', 'mountains', 'mountains', 'desert',
  ];
  CL.NUMBER_BAG = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
  // the lettered discs, A to R, in the order they are laid in a spiral from a corner of the island
  CL.SPIRAL = [5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11];
  CL.PORT_BAG = ['any', 'any', 'any', 'any', 'wood', 'brick', 'wool', 'wheat', 'ore'];

  CL.TARGET = 10;    // victory points to win, on your own turn
  CL.ARMY_MIN = 3;   // knights needed for Largest Army
  CL.ROAD_MIN = 5;   // road segments needed for Longest Road
  CL.AWARD_VP = 2;
  CL.HAND_LIMIT = 7; // more than this when a 7 is rolled and you discard half

  CL.DEV = {
    knight: { n: 14, kind: 'knight', name: 'Knight',
      text: 'Move the robber, then take 1 random resource card from a player with a settlement or city beside it. Stays face up in front of you and counts toward Largest Army.' },
    victory_point: { n: 5, kind: 'vp', name: 'Victory Point',
      text: 'Worth 1 victory point. Keep it hidden; it counts toward your total the moment you draw it, so it can win you the game on your turn.' },
    road_building: { n: 2, kind: 'progress', name: 'Road Building',
      text: 'Place 2 roads for free, following the normal rules for roads.' },
    year_of_plenty: { n: 2, kind: 'progress', name: 'Year of Plenty',
      text: 'Take any 2 resource cards from the bank. You may use them to build this turn.' },
    monopoly: { n: 2, kind: 'progress', name: 'Monopoly',
      text: 'Name 1 resource. Every other player must give you all of their cards of that resource.' },
  };
  CL.DEV_IDS = ['knight', 'victory_point', 'road_building', 'year_of_plenty', 'monopoly'];
  // the five victory point cards each show a different building
  CL.VP_NAMES = ['Guildhall', 'Lighthouse', 'Granary', 'Scriptorium', 'Clocktower'];

  CL.devDeckList = function () {
    const out = [];
    for (const id of CL.DEV_IDS) for (let i = 0; i < CL.DEV[id].n; i++) out.push(id);
    return out;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
