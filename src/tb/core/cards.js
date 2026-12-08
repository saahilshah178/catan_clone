/* Traders & Barbarians — constants: resources, terrains (including the scenario tiles), building costs,
 * piece limits, scenario names and targets, every development deck, the event deck, fish tokens,
 * commodity tokens and the wagon board. Plain data; the rules live in engine.js and the sc_*.js modules. */
(function (root) {
  'use strict';
  const TB = (root.TB = root.TB || {});

  TB.RES = ['wood', 'brick', 'wool', 'wheat', 'ore'];
  TB.LABEL = { wood: 'Wood', brick: 'Brick', wool: 'Wool', wheat: 'Wheat', ore: 'Ore', gold: 'Gold' };

  // res: what one hex pays out on its number(s); land: pieces may stand on its corners and sides
  TB.TERRAIN = {
    forest: { name: 'Forest', res: 'wood', land: true },
    hills: { name: 'Hills', res: 'brick', land: true },
    pasture: { name: 'Pasture', res: 'wool', land: true },
    fields: { name: 'Fields', res: 'wheat', land: true },
    mountains: { name: 'Mountains', res: 'ore', land: true },
    desert: { name: 'Desert', res: null, land: true },
    lake: { name: 'Lake', res: null, land: true },             // fishing: produces fish on 2, 3, 11, 12
    swamp: { name: 'Swamp', res: null, land: true },           // rivers: the river mouths, produce nothing
    watering: { name: 'Watering Hole', res: null, land: true }, // merchant trains: the centre hex
    castle: { name: 'Castle', res: null, land: true },         // barbarian attack: the castle hex
    quarry: { name: 'Quarry', res: null, land: true, commodity: true },
    glassworks: { name: 'Glassworks', res: null, land: true, commodity: true },
    ccastle: { name: 'Castle', res: null, land: true, commodity: true }, // traders: the commodity castle
    sea: { name: 'Sea', res: null, land: false },
  };
  TB.LAND_TERRAINS = ['forest', 'hills', 'pasture', 'fields', 'mountains', 'desert', 'lake', 'swamp', 'watering', 'castle', 'quarry', 'glassworks', 'ccastle'];
  TB.RES_TERRAIN = { wood: 'forest', brick: 'hills', wool: 'pasture', wheat: 'fields', ore: 'mountains' };

  TB.COST = {
    road: { wood: 1, brick: 1 },
    settlement: { wood: 1, brick: 1, wool: 1, wheat: 1 },
    city: { wheat: 2, ore: 3 },
    dev: { wool: 1, wheat: 1, ore: 1 },
    bridge: { brick: 2, wood: 1 },   // rivers
    repair: { brick: 1, wood: 1 },   // event cards: repairing a road damaged by an Earthquake
  };

  // what is in the box (per player)
  TB.LIMITS = { roads: 15, settlements: 5, cities: 4 };
  TB.SC_LIMITS = { rivers: { bridges: 3 }, barbarians: { knights: 6 }, traders: { wagons: 1 } };
  TB.SUPPLY_START = { wood: 19, brick: 19, wool: 19, wheat: 19, ore: 19 };
  TB.TILE_BAG = [
    'forest', 'forest', 'forest', 'forest', 'pasture', 'pasture', 'pasture', 'pasture',
    'fields', 'fields', 'fields', 'fields', 'hills', 'hills', 'hills', 'mountains', 'mountains', 'mountains', 'desert',
  ];
  TB.NUMBER_BAG = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
  // the lettered discs, A to R, in the order they are laid in a spiral from a corner of the island
  TB.SPIRAL = [5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11];
  TB.PORT_BAG = ['any', 'any', 'any', 'any', 'wood', 'brick', 'wool', 'wheat', 'ore'];

  // ------------------------------------------------------------------ scenarios and winning
  TB.SCENARIOS = ['base', 'fishing', 'rivers', 'caravans', 'barbarians', 'traders'];
  TB.SCENARIO_NAMES = {
    base: 'Base game', fishing: 'Fishing on Catan', rivers: 'Rivers of Catan',
    caravans: 'Merchant Trains', barbarians: 'Barbarian Attack', traders: 'Traders & Barbarians',
  };
  TB.TARGETS = { base: 10, fishing: 10, rivers: 10, caravans: 12, barbarians: 12, traders: 13 };
  TB.TARGET = 10;
  TB.ARMY_MIN = 3;    // knights needed for Largest Army
  TB.ROAD_MIN = 5;    // road segments needed for Longest Route
  TB.AWARD_VP = 2;
  TB.HAND_LIMIT = 7;  // more than this when a 7 is rolled and you discard half
  TB.PORTS_MIN = 3;   // ports variant: Strongest Ports needs 3 VP of buildings on ports
  TB.PORTS_VP = 2;
  TB.PORTS_TARGET_BONUS = 1;
  TB.FRIENDLY_VP = 2; // friendly robber: players with this many points or fewer are left alone

  // ------------------------------------------------------------------ coins (rivers, barbarians, traders)
  TB.GOLD_SUPPLY = 100;       // 15 x 5 + 25 x 1; treated as never running out
  TB.GOLD_FOR_RESOURCE = 2;   // 2 gold buy 1 resource of your choice ...
  TB.GOLD_BUYS_PER_TURN = 2;  // ... at most twice per turn
  TB.START_GOLD = { traders: 5 };
  TB.RIVER_GOLD = { settlement: 1, road: 1, bridge: 3, wealthiest: 1, poor: -2 };

  // ------------------------------------------------------------------ development decks
  TB.DEV = {
    // the classic 25
    knight: { kind: 'knight', name: 'Knight',
      text: 'Activate the robber: move it, then take 1 random resource card from a player with a settlement or city beside it. Stays face up in front of you and counts toward Largest Army.' },
    victory_point: { kind: 'vp', name: 'Victory Point',
      text: 'Worth 1 victory point. Keep it hidden; it counts toward your total the moment you draw it, so it can win you the game on your turn.' },
    road_building: { kind: 'progress', name: 'Road Building', text: 'Build 2 roads at no cost, following the normal rules for roads.' },
    invention: { kind: 'progress', name: 'Invention', text: 'Take any 2 resource cards from the supply. You may use them to build this turn.' },
    monopoly: { kind: 'progress', name: 'Monopoly', text: 'Name 1 resource. Every other player must give you all of their cards of that resource.' },
    // Barbarian Attack (each is played the moment it is bought)
    capture: { kind: 'progress', name: 'Capture',
      text: 'Take 1 barbarian from a coastal hex of your choice as your prisoner. With no barbarians on the coast, set this card aside and draw another.' },
    knighthood: { kind: 'progress', name: 'Knighthood', text: 'Put one of your knights on an empty side of the castle hex.' },
    swift_knight: { kind: 'progress', name: 'Swift Knight', text: 'Put one of your knights on any side that has no knight yet.' },
    treason: { kind: 'progress', name: 'Treason',
      text: 'Take 2 gold. Then move 2 barbarians from 2 different coastal hexes to 2 other coastal hexes that are not conquered (from the supply if too few are out).' },
    // Traders & Barbarians
    swift_journey: { kind: 'progress', name: 'Swift Journey', text: 'After you move your wagon this turn, you may move it a second time.' },
  };
  TB.DEV_DECKS = {
    base: { knight: 14, victory_point: 5, road_building: 2, invention: 2, monopoly: 2 },
    barbarians: { capture: 4, knighthood: 14, swift_knight: 4, treason: 4 },
    traders: { knight: 16, road_building: 3, swift_journey: 3, victory_point: 3 },
  };
  // card text that differs in a scenario's own deck
  TB.DEV_TEXT = {
    traders: {
      knight: 'Move 1 barbarian to a side without a barbarian. If a road stands there, take 1 random resource card from its owner. Stays face up and counts toward Largest Army.',
      victory_point: 'Worth 1 victory point. Keep it hidden; it counts toward your total the moment you draw it.',
    },
  };
  TB.DEV_IDS = ['knight', 'victory_point', 'road_building', 'invention', 'monopoly'];
  /* The cards of a deck in a fixed order (base: exactly the classic order). */
  TB.devDeckList = function (deck) {
    const counts = TB.DEV_DECKS[deck] || TB.DEV_DECKS.base;
    const out = [];
    for (const id in counts) for (let i = 0; i < counts[id]; i++) out.push(id);
    return out;
  };
  TB.devInfo = function (deck, id) {
    const d = TB.DEV[id];
    if (!d) return null;
    const t = TB.DEV_TEXT[deck] && TB.DEV_TEXT[deck][id];
    return t ? Object.assign({}, d, { text: t }) : d;
  };

  // ------------------------------------------------------------------ event cards (variant)
  TB.EVENTS = {
    beautiful_day: { name: 'A Beautiful Day', text: 'Nothing special happens. Hexes produce as normal.' },
    plentiful_year: { name: 'Plentiful Year', text: 'Every player takes 1 resource of their choice from the supply.' },
    conflict: { name: 'Conflict', text: 'The Largest Army holder takes 1 random resource from a player of their choice. Without a holder, a player with more knights than everyone else does so.' },
    robber_flees: { name: 'Robber Flees', text: 'The robber goes back to the desert without stealing (off the board if there is no desert).' },
    trade_advantage: { name: 'Trade Advantage', text: 'The Longest Route holder takes 1 random resource from a player of their choice.' },
    tournament: { name: 'Tournament', text: 'The player(s) with the most knights face up each take 1 resource of their choice from the supply.' },
    epidemic: { name: 'Epidemic', text: 'This time cities only produce 1 resource each.' },
    earthquake: { name: 'Earthquake', text: 'Each player damages one of their own roads. You cannot build roads until all yours are repaired (1 brick and 1 wood each), and nobody may settle on a corner of a damaged road. Damaged roads still count for Longest Route.' },
    good_neighbors: { name: 'Good Neighbors', text: 'Every player gives 1 resource of their choice to the player on their left (if they have any).' },
    robber_attacks: { name: 'Robber Attacks', text: 'Resolve a 7: big hands lose half, then the robber moves.' },
    calm_seas: { name: 'Calm Seas', text: 'The player(s) with the most buildings on ports each take 1 resource of their choice from the supply.' },
    helpful_neighbor: { name: 'Helpful Neighbor', text: 'The player(s) with the most points each give 1 resource of their choice to a player with fewer points.' },
    new_year: { name: 'New Year', text: 'The deck is rebuilt and the next card is revealed.' },
  };
  /* The 36 number cards (the New Year card is separate, TB.NEW_YEAR). One per dice combination, so the
   * numbers follow the two-dice odds. Sourced from the rulebook: the six 7s are Robber Attacks, 16 are
   * A Beautiful Day, Plentiful Year 2, Robber Flees 4 and 4, Trade Advantage 5, Epidemic 6 and 8,
   * Earthquake 6, Calm Seas 9 and 12.
   * RECONSTRUCTED (not verifiable from the rulebook; see DESIGN.md section 3): Conflict 3, Tournament 5,
   * Good Neighbors 6, Helpful Neighbor 10 and 11. */
  TB.EVENT_CARDS = [
    { num: 2, ev: 'plentiful_year' },
    { num: 3, ev: 'conflict' }, { num: 3, ev: 'beautiful_day' },
    { num: 4, ev: 'robber_flees' }, { num: 4, ev: 'robber_flees' }, { num: 4, ev: 'beautiful_day' },
    { num: 5, ev: 'trade_advantage' }, { num: 5, ev: 'tournament' }, { num: 5, ev: 'beautiful_day' }, { num: 5, ev: 'beautiful_day' },
    { num: 6, ev: 'epidemic' }, { num: 6, ev: 'earthquake' }, { num: 6, ev: 'good_neighbors' }, { num: 6, ev: 'beautiful_day' }, { num: 6, ev: 'beautiful_day' },
    { num: 7, ev: 'robber_attacks' }, { num: 7, ev: 'robber_attacks' }, { num: 7, ev: 'robber_attacks' },
    { num: 7, ev: 'robber_attacks' }, { num: 7, ev: 'robber_attacks' }, { num: 7, ev: 'robber_attacks' },
    { num: 8, ev: 'epidemic' }, { num: 8, ev: 'beautiful_day' }, { num: 8, ev: 'beautiful_day' }, { num: 8, ev: 'beautiful_day' }, { num: 8, ev: 'beautiful_day' },
    { num: 9, ev: 'calm_seas' }, { num: 9, ev: 'beautiful_day' }, { num: 9, ev: 'beautiful_day' }, { num: 9, ev: 'beautiful_day' },
    { num: 10, ev: 'helpful_neighbor' }, { num: 10, ev: 'beautiful_day' }, { num: 10, ev: 'beautiful_day' },
    { num: 11, ev: 'helpful_neighbor' }, { num: 11, ev: 'beautiful_day' },
    { num: 12, ev: 'calm_seas' },
  ];
  TB.NEW_YEAR = { num: 0, ev: 'new_year' };
  TB.EVENT_DEAL_UNDER = 5; // cards dealt face down under the New Year card when the deck is built

  // ------------------------------------------------------------------ five and six players
  /* What the 5–6 player boxes add (CATAN 5–6 and Traders & Barbarians 5–6). A game with 5 or 6 players uses
   * these automatically; 3–4 player games and Catan for Two never read them. */
  TB.MAX_PLAYERS = 8; // 7 and 8: this project's own 7–8 box, below
  // the scenarios that can be played with 5 to 8 players (TB.supportsBig(id) in engine.js)
  TB.BIG_READY = ['base', 'fishing', 'rivers', 'caravans', 'barbarians', 'traders'];
  TB.BIG = {
    supply: { wood: 24, brick: 24, wool: 24, wheat: 24, ore: 24 },
    // the second player of a paired turn is the third seat to the left of the first
    pairOffset: 3,
  };
  // development decks with 5 or 6 players: the 5–6 box makes the classic deck 34 cards; Traders & Barbarians
  // 5–6 adds 6 Knights, 3 Road Building and 3 Swift Journey to that scenario's deck; Barbarian Attack's own
  // deck is unchanged
  TB.DEV_DECKS.base_big = { knight: 20, victory_point: 5, road_building: 3, invention: 3, monopoly: 3 };
  TB.DEV_DECKS.traders_big = { knight: 22, road_building: 6, swift_journey: 6, victory_point: 3 };
  TB.DEV_TEXT.traders_big = TB.DEV_TEXT.traders;
  TB.FISH_TOKENS_BIG = { 1: 15, 2: 15, 3: 13, boot: 1 };  // + 4 one-fish, 5 two-fish, 5 three-fish
  TB.FISH_GROUND_NUMS_BIG = [4, 5, 5, 6, 8, 9, 9, 10];     // + two grounds showing 5 and 9
  TB.LAKE_NUMS_BIG = [[2, 3, 11, 12], [4, 10]];           // the second lake fishes on 4 and 10
  // Rivers 5–6: the island besides the 10 river hexes (2 hills, 3 pasture, 3 mountains and both deserts out)
  TB.RIVER_TILES_BIG = [
    'forest', 'forest', 'forest', 'forest', 'forest', 'forest', 'pasture', 'pasture', 'pasture',
    'fields', 'fields', 'fields', 'fields', 'fields', 'fields', 'hills', 'hills', 'hills', 'mountains', 'mountains',
  ];
  TB.CARAVAN_WAGONS_BIG = 33;       // + 11 trade wagons
  // Barbarian Attack 5–6: + 12 barbarians, 6 knights per player as before; terrain and the printed discs
  TB.BARB_BIG = {
    barbarians: 48,
    coastalTiles: ['hills', 'hills', 'hills', 'forest', 'forest', 'forest', 'pasture', 'pasture', 'fields', 'fields', 'mountains', 'mountains'],
    innerTiles: ['hills', 'hills', 'forest', 'forest', 'pasture', 'pasture', 'pasture', 'fields', 'fields', 'fields', 'fields', 'mountains', 'mountains', 'mountains'],
    coastalNums: [12, 9, 3, 4, 8, 5, 9, 6, 10, 2, 5, 11],
    innerNums: [5, 10, 11, 6, 3, 8, 10, 4, 6, 3, 8, 11, 4, 9],
  };
  // Traders & Barbarians 5–6: + 18 commodity tokens (3 of each kind per stack); still 3 barbarians
  TB.STACKS_BIG = { quarry: { sand: 9, marble: 9 }, glassworks: { glass: 9, tools: 9 }, ccastle: { tools: 9, sand: 9 } };
  TB.fishTokenListBig = function () {
    const out = [];
    for (const k of [1, 2, 3]) for (let i = 0; i < TB.FISH_TOKENS_BIG[k]; i++) out.push(k);
    out.push('boot');
    return out;
  };
  TB.stackListBig = function (hex) {
    const out = [];
    const s = TB.STACKS_BIG[hex];
    for (const k in s) for (let i = 0; i < s[k]; i++) out.push(k);
    return out;
  };

  // ------------------------------------------------------------------ seven and eight players
  /* The 7–8 player box is this project's own design: no 7–8 extension is in print for this game. It grows
   * everything again by about as much as the 5–6 box grew the base game, and keeps every 5–6 rule (the paired
   * turn above all; a 7–8 game is `paired` and `huge`). Every scenario is laid on the 44-hex island of the
   * shared 7–8 box (CL.GRID_HUGE, its tiles, 42 discs and 13 ports); Traders & Barbarians on a 52-hex island of
   * its own (TB.GRID_TBH). Player 2 of a paired turn is the fourth seat to the left of player 1. */
  TB.HUGE = {
    supply: { wood: 30, brick: 30, wool: 30, wheat: 30, ore: 30 },
    pairOffset: 4,
  };
  // the classic deck grows to 43 (as the shared 7–8 box); the Traders & Barbarians deck to 46; Barbarian
  // Attack keeps its 26 (it is shuffled again from the discards, so it never runs out)
  TB.DEV_DECKS.base_huge = { knight: 26, victory_point: 5, road_building: 4, invention: 4, monopoly: 4 };
  TB.DEV_DECKS.traders_huge = { knight: 27, road_building: 8, swift_journey: 8, victory_point: 3 };
  TB.DEV_TEXT.traders_huge = TB.DEV_TEXT.traders;
  TB.FISH_TOKENS_HUGE = { 1: 19, 2: 20, 3: 18, boot: 1 };          // + 4 one-fish, 5 two-fish, 5 three-fish again
  TB.FISH_GROUND_NUMS_HUGE = [4, 4, 5, 5, 6, 8, 9, 9, 10, 10];    // + two grounds showing 4 and 10
  TB.LAKE_NUMS_HUGE = TB.LAKE_NUMS_BIG;                           // still the two deserts' worth of lakes
  // Rivers 7–8: four rivers (14 hexes, the same 2 swamps); the island besides them
  TB.RIVER_TILES_HUGE = [
    'forest', 'forest', 'forest', 'forest', 'forest', 'forest', 'forest', 'forest', 'forest',
    'pasture', 'pasture', 'pasture', 'pasture', 'pasture', 'fields', 'fields', 'fields', 'fields', 'fields', 'fields', 'fields',
    'hills', 'hills', 'hills', 'hills', 'hills', 'mountains', 'mountains', 'mountains', 'mountains',
  ];
  TB.CARAVAN_WAGONS_HUGE = 44;      // three watering holes, nine trains: + 11 wagons again
  // Barbarian Attack 7–8: three castles and one desert on the coast, 16 coastal and 24 inner hexes, 60 barbarians
  TB.BARB_HUGE = {
    barbarians: 60,
    coastalTiles: ['hills', 'hills', 'hills', 'hills', 'forest', 'forest', 'forest', 'forest', 'pasture', 'pasture', 'pasture',
      'fields', 'fields', 'fields', 'mountains', 'mountains'],
    innerTiles: ['hills', 'hills', 'hills', 'hills', 'forest', 'forest', 'forest', 'forest', 'forest', 'pasture', 'pasture', 'pasture',
      'pasture', 'pasture', 'fields', 'fields', 'fields', 'fields', 'fields', 'mountains', 'mountains', 'mountains', 'mountains', 'mountains'],
    // the printed discs (boardgen.js places them): one 2 and one 12 on the coast, as with 3–6 players
    coastalNums: [2, 3, 3, 4, 4, 5, 5, 6, 8, 9, 9, 10, 10, 11, 11, 12],
    innerNums: [2, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 12],
  };
  // Traders & Barbarians 7–8: + 18 commodity tokens again (4 a stack of each kind) and a fourth barbarian
  TB.STACKS_HUGE = { quarry: { sand: 12, marble: 12 }, glassworks: { glass: 12, tools: 12 }, ccastle: { tools: 12, sand: 12 } };
  TB.TRADERS_BARBARIANS_HUGE = 4;
  TB.fishTokenListHuge = function () {
    const out = [];
    for (const k of [1, 2, 3]) for (let i = 0; i < TB.FISH_TOKENS_HUGE[k]; i++) out.push(k);
    out.push('boot');
    return out;
  };
  TB.stackListHuge = function (hex) {
    const out = [];
    const s = TB.STACKS_HUGE[hex];
    for (const k in s) for (let i = 0; i < s[k]; i++) out.push(k);
    return out;
  };

  // ------------------------------------------------------------------ Catan for Two
  TB.TWO = { tokensEach: 5, tokenSupply: 10, desertTokens: 2, coastTokens: 1, knightTokens: 2 };
  TB.NEUTRALS = [{ name: 'Neutral grey', color: 'slate' }, { name: 'Neutral green', color: 'moss' }];

  // ------------------------------------------------------------------ Fishing on Catan
  TB.FISH_TOKENS = { 1: 11, 2: 10, 3: 8, boot: 1 };
  TB.fishTokenList = function () {
    const out = [];
    for (const k of [1, 2, 3]) for (let i = 0; i < TB.FISH_TOKENS[k]; i++) out.push(k);
    out.push('boot');
    return out;
  };
  TB.FISH_MAX = 7; // fish tokens a player may hold (the old boot not counted)
  TB.FISH_COST = { remove_robber: 2, steal: 3, take: 4, road: 5, dev: 7 };
  TB.FISH_GROUND_NUMS = [4, 5, 6, 8, 9, 10];
  TB.LAKE_NUMS = [2, 3, 11, 12];
  TB.FISH_TWO_START = [1, 1, 2, 2, 3]; // Catan for Two: each player starts with these

  // ------------------------------------------------------------------ Merchant Trains
  TB.CARAVAN_WAGONS = 22;
  TB.VOTE_RES = ['wool', 'wheat'];

  // ------------------------------------------------------------------ Barbarian Attack
  TB.BARBARIANS = { barbarians: 36, traders: 3 };
  TB.KNIGHT_MOVE = 3;
  TB.KNIGHT_MOVE_WHEAT = 5;
  TB.KNIGHT_LOSS_GOLD = 3;
  TB.PRISONER_GOLD = 3;
  TB.PRISONERS_PER_VP = 2;
  TB.CONQUER_AT = 3;
  // castle side colours: a die roll picks the orientation class of edges that lose their knights
  TB.CASTLE_COLOURS = [
    { dice: [1, 6], colour: 'purple', k: [4, 1], orient: 1 },
    { dice: [2, 5], colour: 'green', k: [5, 2], orient: 2 },
    { dice: [3, 4], colour: 'brown', k: [0, 3], orient: 0 },
  ];

  // ------------------------------------------------------------------ Traders & Barbarians
  TB.COMMODITIES = ['sand', 'marble', 'glass', 'tools'];
  TB.COMMODITY_LABEL = { sand: 'Sand', marble: 'Marble', glass: 'Glass', tools: 'Tools' };
  TB.STACKS = { quarry: { sand: 6, marble: 6 }, glassworks: { glass: 6, tools: 6 }, ccastle: { tools: 6, sand: 6 } };
  TB.WANTS = { quarry: ['tools'], glassworks: ['sand'], ccastle: ['marble', 'glass'] };
  TB.stackList = function (hex) {
    const out = [];
    const s = TB.STACKS[hex];
    for (const k in s) for (let i = 0; i < s[k]; i++) out.push(k);
    return out;
  };
  // the wagon board, columns (levels) 1..5 as index 0..4
  TB.WAGON = {
    mp: [4, 5, 6, 7, 7],
    driveOff: [[], [6], [5, 6], [4, 5, 6], [3, 4, 5, 6]],
    value: [1, 2, 3, 4, 5],
    upgrade: [ // cost to go from level i+1 to i+2
      { wood: 1, wool: 1, ore: 1 }, { wood: 1, wool: 1, ore: 1 },
      { wood: 2, wool: 1, ore: 1 }, { wood: 2, wool: 1, ore: 1 },
    ],
    topVp: 1, // reaching level 5
  };
  TB.WAGON_MOVE = { plain: 2, own: 1, rival: 1, rivalGold: 1, barbarian: 2, wheatBonus: 2, damaged: 2 };
})(typeof globalThis !== 'undefined' ? globalThis : window);
