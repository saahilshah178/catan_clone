/* Catan — constants and the three guild decks (54 cards, 18 per guild). */
(function (root) {
  'use strict';
  const BH = (root.BH = root.BH || {});

  BH.RES = ['wood', 'brick', 'wool', 'wheat', 'ore'];
  BH.GOODS = ['paper', 'cloth', 'coin'];
  BH.ALL = BH.RES.concat(BH.GOODS);

  BH.LABEL = {
    wood: 'Wood', brick: 'Brick', wool: 'Wool', wheat: 'Wheat', ore: 'Ore',
    paper: 'Paper', cloth: 'Cloth', coin: 'Coin',
  };

  BH.TERRAIN = {
    forest: { name: 'Forest', res: 'wood', goods: 'paper' },
    hills: { name: 'Hills', res: 'brick', goods: null },
    pasture: { name: 'Pasture', res: 'wool', goods: 'cloth' },
    fields: { name: 'Fields', res: 'wheat', goods: null },
    mountains: { name: 'Mountains', res: 'ore', goods: 'coin' },
    desert: { name: 'Desert', res: null, goods: null },
  };

  BH.TRACKS = {
    science: {
      name: 'Science', goods: 'paper',
      levels: ['School', 'Library', 'Aqueduct', 'Theater', 'University'],
      perk: 'Aqueduct: if you receive no production, take 1 resource of your choice (except on a 7).',
    },
    trade: {
      name: 'Trade', goods: 'cloth',
      levels: ['Market', 'Trading House', 'Merchant Guild', 'Bank', 'Great Exchange'],
      perk: 'Merchant Guild: you may trade any 2 identical commodities for any 1 other commodity or resource.',
    },
    politics: {
      name: 'Politics', goods: 'coin',
      levels: ['Town Hall', 'Embassy', 'Fortress', 'Courthouse', 'High Assembly'],
      perk: 'Fortress: you may promote strong knights (level 2) to mighty knights (level 3).',
    },
  };
  BH.TRACK_IDS = ['science', 'trade', 'politics'];

  BH.COST = {
    road: { wood: 1, brick: 1 },
    settlement: { wood: 1, brick: 1, wool: 1, wheat: 1 },
    city: { wheat: 2, ore: 3 },
    wall: { brick: 2 },
    recruit: { wool: 1, ore: 1 },
    promote: { wool: 1, ore: 1 },
    activate: { wheat: 1 },
  };

  BH.LIMITS = { roads: 15, settlements: 5, cities: 4, walls: 3, knightsPerRank: 2, cards: 4 };
  BH.RANK = ['', 'Basic', 'Strong', 'Mighty'];
  BH.FLEET_STEPS = 7;
  BH.DEFENDER_TOKENS = 6;
  BH.SUPPLY_START = { wood: 19, brick: 19, wool: 19, wheat: 19, ore: 19, paper: 12, cloth: 12, coin: 12 };

  /* The 5–6 player extension. Five or six players play on the bigger island (see topology.js) with
   * a bigger supply (24 of each resource, 18 of each commodity) and two more Defender of Catan
   * tokens. The progress decks (54 cards), each player's pieces and the 13 points to win stay the
   * same. */
  BH.isBig = (nPlayers) => nPlayers >= 5;
  BH.SUPPLY_BIG = { wood: 24, brick: 24, wool: 24, wheat: 24, ore: 24, paper: 18, cloth: 18, coin: 18 };
  BH.DEFENDER_TOKENS_BIG = 8;
  /* The 7–8 player box is this project's own design: no 7–8 extension is in print for this game.
   * Seven or eight players play on the huge island (44 hexes, see topology.js) with 30 of each
   * resource, 24 of each commodity and ten Defender of Catan tokens. Everything true of the 5–6 box
   * is true of this one too (the paired players turn above all), so `big` stays set; the progress
   * decks, each player's pieces and the 13 points to win are again the same. */
  BH.MAX_PLAYERS = 8;
  BH.isHuge = (nPlayers) => nPlayers >= 7;
  BH.SUPPLY_HUGE = { wood: 30, brick: 30, wool: 30, wheat: 30, ore: 30, paper: 24, cloth: 24, coin: 24 };
  BH.DEFENDER_TOKENS_HUGE = 10;
  // what comes out of the box for a game with this many players
  BH.boxFor = function (nPlayers) {
    const big = BH.isBig(nPlayers), huge = BH.isHuge(nPlayers);
    return {
      big, huge,
      supply: huge ? BH.SUPPLY_HUGE : big ? BH.SUPPLY_BIG : BH.SUPPLY_START,
      tokens: huge ? BH.DEFENDER_TOKENS_HUGE : big ? BH.DEFENDER_TOKENS_BIG : BH.DEFENDER_TOKENS,
    };
  };

  // when: 'preroll' cards are played before the dice; 'main' during the action phase; 'vp' reveal at once.
  BH.CARDS = {
    // ---- Science (paper) ----
    alchemy: { deck: 'science', n: 2, name: 'Alchemy', when: 'preroll',
      text: 'Play before you roll. Set both production dice, then roll and resolve the event die as usual.' },
    crane: { deck: 'science', n: 2, name: 'Crane', when: 'main',
      text: 'Build 1 city improvement for 1 commodity less than usual.' },
    engineering: { deck: 'science', n: 1, name: 'Engineering', when: 'main',
      text: 'Build 1 city wall at no cost.' },
    invention: { deck: 'science', n: 2, name: 'Invention', when: 'main',
      text: 'Swap 2 number discs (not a 2, 6, 8, or 12).' },
    irrigation: { deck: 'science', n: 2, name: 'Irrigation', when: 'main',
      text: 'Take 2 wheat for each field hex adjacent to at least one of your buildings.' },
    mining: { deck: 'science', n: 2, name: 'Mining', when: 'main',
      text: 'Take 2 ore for each mountain hex adjacent to at least one of your buildings.' },
    medicine: { deck: 'science', n: 2, name: 'Medicine', when: 'main',
      text: 'Upgrade one of your settlements to a city for 1 wheat and 2 ore.' },
    road_building: { deck: 'science', n: 2, name: 'Road Building', when: 'main',
      text: 'Build 2 roads at no cost.' },
    smithing: { deck: 'science', n: 2, name: 'Smithing', when: 'main',
      text: 'Promote up to 2 of your knights at no cost. A knight may only be promoted once per turn, and mighty knights still need the Fortress.' },
    printing: { deck: 'science', n: 1, name: 'Printing', when: 'vp',
      text: 'Worth 1 victory point. Play immediately, even if it is not your turn.' },

    // ---- Trade (cloth) ----
    merchant: { deck: 'trade', n: 6, name: 'Merchant', when: 'main',
      text: 'Place the merchant on a land hex next to one of your buildings. While you control it, trade that hex\'s resource 2:1. Worth 1 victory point.' },
    resource_monopoly: { deck: 'trade', n: 4, name: 'Resource Monopoly', when: 'main',
      text: 'Name a resource. Each other player gives you 2 of that type, or 1 if that is all they have.' },
    trade_monopoly: { deck: 'trade', n: 2, name: 'Trade Monopoly', when: 'main',
      text: 'Name a commodity. Each other player gives you 1 of that type if they have it.' },
    commercial_harbor: { deck: 'trade', n: 2, name: 'Commercial Harbor', when: 'main',
      text: 'Offer each other player 1 resource. They must give you 1 commodity of their choice. If they have none, take your resource back.' },
    guild_dues: { deck: 'trade', n: 2, name: 'Guild Dues', when: 'main',
      text: 'Look at the hand of a player with more victory points than you. Take any 2 resource and/or commodity cards.' },
    merchant_fleet: { deck: 'trade', n: 2, name: 'Merchant Fleet', when: 'main',
      text: 'Name 1 resource or commodity. For the rest of this turn, trade it with the supply 2:1.' },

    // ---- Politics (coin) ----
    diplomacy: { deck: 'politics', n: 2, name: 'Diplomacy', when: 'main',
      text: 'Remove an open road. If it was yours, you may build 1 road at no cost.' },
    encouragement: { deck: 'politics', n: 2, name: 'Encouragement', when: 'main',
      text: 'Activate all of your knights at no cost.' },
    espionage: { deck: 'politics', n: 3, name: 'Espionage', when: 'main',
      text: 'Look at another player\'s progress cards. You may take 1 (not a victory point card).' },
    intrigue: { deck: 'politics', n: 2, name: 'Intrigue', when: 'main',
      text: 'Displace another player\'s knight on an intersection connected to one of your roads, without using one of your knights.' },
    sabotage: { deck: 'politics', n: 2, name: 'Sabotage', when: 'main',
      text: 'Each player with as many or more victory points as you discards half their resource and/or commodity cards (rounded down).' },
    taxation: { deck: 'politics', n: 2, name: 'Taxation', when: 'main',
      text: 'Move the robber to a new hex and steal 1 random card from each player with a building there. Only after the first barbarian attack.' },
    treason: { deck: 'politics', n: 2, name: 'Treason', when: 'main',
      text: 'Choose another player. They remove one of their knights. You may then place one of equal or lower strength, with the same active or inactive status.' },
    wedding: { deck: 'politics', n: 2, name: 'Wedding', when: 'main',
      text: 'Each player with more victory points than you gives you 2 resource and/or commodity cards of their choice.' },
    constitution: { deck: 'politics', n: 1, name: 'Constitution', when: 'vp',
      text: 'Worth 1 victory point. Play immediately, even if it is not your turn.' },
  };

  BH.deckList = function (deck) {
    const out = [];
    for (const id in BH.CARDS) {
      const c = BH.CARDS[id];
      if (c.deck === deck) for (let i = 0; i < c.n; i++) out.push(id);
    }
    return out;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
