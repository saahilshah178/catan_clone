/* Corsair Reach (the explorers & pirates game) — constants: terrains, costs, piece limits, the supply,
 * the two unexplored regions' contents, spice farm abilities and the three mission tracks.
 * Everything here follows the explorers & pirates rulebook (final scenario, 3-4 players). */
(function (root) {
  'use strict';
  const EP = (root.EP = root.EP || {});

  EP.RES = ['wood', 'brick', 'wool', 'wheat', 'ore'];
  EP.LABEL = { wood: 'Wood', brick: 'Brick', wool: 'Wool', wheat: 'Wheat', ore: 'Ore', gold: 'Gold' };

  // land: roads and settlements may go on it. sea: ships sail its edges and the pirate may stop on it.
  // res: the resource card it pays on its number (gold fields pay 2 gold per building once captured).
  EP.TERRAIN = {
    forest: { name: 'Forest', res: 'wood', land: true },
    hills: { name: 'Hills', res: 'brick', land: true },
    pasture: { name: 'Pasture', res: 'wool', land: true },
    fields: { name: 'Fields', res: 'wheat', land: true },
    mountains: { name: 'Mountains', res: 'ore', land: true },
    gold: { name: 'Gold Field', res: null, land: true },     // a pirate lair until captured
    spice: { name: 'Spice Farm', res: null, land: true },    // build on it only once your crew is there
    fish: { name: 'Fish Shoal', res: null, land: false, sea: true },
    sea: { name: 'Sea', res: null, land: false, sea: true },
    council: { name: 'Council Isle', res: null, land: false }, // neither land nor sea: deliveries only
  };
  EP.RES_TERRAIN = { wood: 'forest', brick: 'hills', wool: 'pasture', wheat: 'fields', ore: 'mountains' };
  EP.TERRAIN_RES = { forest: 'wood', hills: 'brick', pasture: 'wool', fields: 'wheat', mountains: 'ore' };

  EP.COST = {
    road: { wood: 1, brick: 1 },
    settlement: { wood: 1, brick: 1, wool: 1, wheat: 1 },
    harbor: { wheat: 2, ore: 2 },           // replaces one of your coastal settlements
    ship: { wood: 1, wool: 1 },
    settler: { wood: 1, brick: 1, wool: 1, wheat: 1 },
    crew: { wool: 1, ore: 1 },
    extra_move: { wool: 1 },                // one ship sails 6 edges instead of 4 this turn
  };

  // pieces each player owns (cities and the robber are not used)
  EP.LIMITS = { roads: 15, settlements: 5, harbors: 4, ships: 3, settlers: 2, crews: 9 };
  EP.BANK_START = { wood: 19, brick: 19, wool: 19, wheat: 19, ore: 19 };
  EP.START_GOLD = 2;
  EP.FISH_HAULS = 6;
  EP.SPICE_SACKS = 24;
  EP.TARGET = 17;

  EP.VP = { settlement: 1, harbor: 2, bonusTile: 1 };

  // ships: 4 movement points, 6 when 1 wool is paid for that ship this turn; +1 per Swift Voyage farm
  EP.SHIP_MP = 4;
  EP.SHIP_MP_PAID = 6;
  EP.SHIP_SLOTS = 2;      // a ship or a harbor settlement holds 1 large piece or 2 small ones
  EP.HARBOR_SLOTS = 2;
  EP.SIZE = { settler: 2, fish: 2, crew: 1, spice: 1 };   // large pieces take both slots
  EP.MAX_GOLD_BUYS = 2;   // 2 gold -> 1 resource, twice per turn
  EP.EDGE_SHIPS = 2;      // at most 2 ships on one edge
  EP.LAIR_CREWS = 3;      // the third crew captures a pirate lair

  // the two unexplored regions (17 hexes each in the box; one sea hex per region goes back, leaving 16)
  EP.REGIONS = {
    parrot: {
      name: 'Parrot waters',
      tiles: ['hills', 'forest', 'pasture', 'fields', 'mountains', 'mountains', 'sea',
        'gold', 'gold', 'gold', 'fish', 'fish', 'fish', 'spice', 'spice', 'spice'],
      shoals: [1, 2, 3],
      discs: [3, 4, 5, 6, 9, 10],
      spices: ['swift', 'fastgold', 'pirate'],
      pirateBonus: 5,
    },
    goose: {
      name: 'Goose waters',
      tiles: ['hills', 'forest', 'pasture', 'fields', 'fields', 'mountains', 'sea',
        'gold', 'gold', 'gold', 'fish', 'fish', 'fish', 'spice', 'spice', 'spice'],
      shoals: [4, 5, 6],
      discs: [4, 5, 8, 9, 10, 11],
      spices: ['swift', 'fastgold', 'pirate'],
      pirateBonus: 4,
    },
  };
  // the numbers under the six pirate lair tokens (one face-down stack for both regions).
  // The rulebook shows one of them (a 3); the rest are this game's choice, kept off 6 and 8.
  EP.LAIR_NUMBERS = [3, 4, 5, 9, 10, 11];

  EP.SPICE = {
    swift: { name: 'Swift Voyage', text: 'All your ships have +1 movement point, from the moment your crew lands. With your crew on both Swift Voyage farms, +2.' },
    pirate: { name: 'Pirate Bonus', text: 'You chase the pirate away on a 6 or on the number shown on this farm. With crew on both, on a 4, 5 or 6.' },
    fastgold: { name: 'Fast Gold', text: 'Once in your Action phase, trade 1 resource card for 1 gold. With crew on both, twice.' },
  };

  // the three mission tracks: victory points shown beside each space (index 0 is the start space)
  EP.MISSIONS = {
    lairs: { name: 'Pirate Lairs', tile: 'Greatest Pirate Scourge', vp: [0, 1, 1, 2, 2, 2, 3, 3] },
    fish: { name: 'Fish for the Council', tile: 'Best Fisher', vp: [0, 1, 1, 2, 2, 2, 3, 3] },
    spice: { name: 'Spices for the Council', tile: 'Greatest Spice Merchant', vp: [0, 1, 1, 2, 2, 3, 3] },
  };
  EP.MISSION_IDS = ['lairs', 'fish', 'spice'];

  // the starting island's 14 land hexes (from the base box) and its 15 number discs
  EP.START_TILES = ['hills', 'hills', 'forest', 'forest', 'forest', 'forest', 'pasture', 'pasture', 'pasture',
    'fields', 'fields', 'mountains', 'mountains', 'mountains'];
  EP.START_DISCS = [3, 3, 4, 4, 5, 6, 6, 8, 8, 9, 10, 10, 11, 11, 12];
})(typeof globalThis !== 'undefined' ? globalThis : window);
