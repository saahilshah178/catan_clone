/* Saltwind Isles — constants, building costs, piece limits and the development deck (25 cards). */
(function (root) {
  'use strict';
  const SF = (root.SF = root.SF || {});

  SF.RES = ['wood', 'brick', 'wool', 'wheat', 'ore'];
  SF.LABEL = { wood: 'Wood', brick: 'Brick', wool: 'Wool', wheat: 'Wheat', ore: 'Ore', gold: 'Gold' };

  // res: what one hex pays out on its number. gold pays a resource of the owner's choice.
  SF.TERRAIN = {
    forest: { name: 'Forest', res: 'wood', land: true },
    hills: { name: 'Hills', res: 'brick', land: true },
    pasture: { name: 'Pasture', res: 'wool', land: true },
    fields: { name: 'Fields', res: 'wheat', land: true },
    mountains: { name: 'Mountains', res: 'ore', land: true },
    desert: { name: 'Desert', res: null, land: true },
    gold: { name: 'Gold Field', res: 'gold', land: true },
    sea: { name: 'Sea', res: null, land: false },
  };
  SF.LAND_TERRAINS = ['forest', 'hills', 'pasture', 'fields', 'mountains', 'desert', 'gold'];
  SF.RES_TERRAIN = { wood: 'forest', brick: 'hills', wool: 'pasture', wheat: 'fields', ore: 'mountains' };

  SF.COST = {
    road: { wood: 1, brick: 1 },
    ship: { wood: 1, wool: 1 },
    settlement: { wood: 1, brick: 1, wool: 1, wheat: 1 },
    city: { wheat: 2, ore: 3 },
    dev: { wool: 1, wheat: 1, ore: 1 },
  };

  SF.LIMITS = { roads: 15, ships: 15, settlements: 5, cities: 4 };
  SF.SUPPLY_START = { wood: 19, brick: 19, wool: 19, wheat: 19, ore: 19 };
  SF.ARMY_MIN = 3;   // knights needed for Largest Army
  SF.ROUTE_MIN = 5;  // roads + ships needed for Longest Route
  SF.AWARD_VP = 2;

  SF.DEV = {
    knight: { n: 14, name: 'Knight',
      text: 'Activate the robber or the pirate: move it, then take 1 random card from a player beside it. Counts toward Largest Army.' },
    victory_point: { n: 5, name: 'Victory Point',
      text: 'Worth 1 victory point. It counts for you as soon as you draw it; keep it hidden.' },
    road_building: { n: 2, name: 'Road Building',
      text: 'Place 2 roads, 2 ships, or one of each for free.' },
    invention: { n: 2, name: 'Invention',
      text: 'Take any 2 resource cards from the supply. You may use them to build this turn.' },
    monopoly: { n: 2, name: 'Monopoly',
      text: 'Name a resource. Every other player hands you all of theirs.' },
  };
  SF.DEV_IDS = ['knight', 'victory_point', 'road_building', 'invention', 'monopoly'];

  SF.devDeckList = function () {
    const out = [];
    for (const id of SF.DEV_IDS) for (let i = 0; i < SF.DEV[id].n; i++) out.push(id);
    return out;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
