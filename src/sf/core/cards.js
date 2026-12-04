/* Saltwind Isles — constants, building costs, piece limits and the development deck (25 cards; 34 with
 * the 5–6 player extension, 43 with this project's own 7–8 player box). */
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

  /* The 5–6 player extension adds to the box: 5 more of every resource (24 each in the supply) and
   * 9 more development cards (6 knights and one each of Road Building, Invention and Monopoly), so
   * the deck has 34 cards. Pieces stay the same: each colour still has 15 roads, 15 ships, 5
   * settlements and 4 cities. With 5 or 6 players every turn is a paired turn (see engine.js). */
  SF.BIG = {
    SUPPLY_START: { wood: 24, brick: 24, wool: 24, wheat: 24, ore: 24 },
    DEV_N: { knight: 20, victory_point: 5, road_building: 3, invention: 3, monopoly: 3 },
  };
  /* The 7–8 player box is this project's own design: no 7–8 player extension is in print for this game.
   * It grows the 5–6 box by the same step again: 30 of each resource in the supply and 43 development
   * cards (26 knights, 5 Victory Points, 4 each of Road Building, Invention and Monopoly). Pieces stay the
   * same. Every 5–6 rule (the paired turn above all) carries over; only player 2 sits one seat further on,
   * the fourth player to player 1's left. The bigger charts are in scenarios.js. */
  SF.HUGE = {
    SUPPLY_START: { wood: 30, brick: 30, wool: 30, wheat: 30, ore: 30 },
    DEV_N: { knight: 26, victory_point: 5, road_building: 4, invention: 4, monopoly: 4 },
  };
  SF.MAX_PLAYERS = 8;
  SF.isBig = (nPlayers) => nPlayers >= 5;
  SF.isHuge = (nPlayers) => nPlayers >= 7;
  /* The box for a number of players: { big, huge, supply, dev: {card: copies}, devTotal }. The 7–8 box is
   * a big box too (`big` is set), so everything that holds for five or six holds for seven or eight. */
  SF.boxFor = function (nPlayers) {
    const big = SF.isBig(nPlayers || 4), huge = SF.isHuge(nPlayers || 4);
    const set = huge ? SF.HUGE : big ? SF.BIG : null;
    const dev = {};
    let devTotal = 0;
    for (const id of SF.DEV_IDS) { dev[id] = set ? set.DEV_N[id] : SF.DEV[id].n; devTotal += dev[id]; }
    return { big, huge, supply: set ? set.SUPPLY_START : SF.SUPPLY_START, dev, devTotal };
  };

  SF.devDeckList = function (nPlayers) {
    const n = SF.boxFor(nPlayers || 4).dev;
    const out = [];
    for (const id of SF.DEV_IDS) for (let i = 0; i < n[id]; i++) out.push(id);
    return out;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
