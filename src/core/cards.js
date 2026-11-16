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
      perk: 'Aqueduct: when a production roll gives you nothing, take 1 resource of your choice.',
    },
    trade: {
      name: 'Trade', goods: 'cloth',
      levels: ['Market', 'Trading House', 'Merchant Guild', 'Bank', 'Great Exchange'],
      perk: 'Merchant Guild: swap 2 matching commodities for any 1 card from the supply.',
    },
    politics: {
      name: 'Politics', goods: 'coin',
      levels: ['Town Hall', 'Embassy', 'Fortress', 'Courthouse', 'High Assembly'],
      perk: 'Fortress: you may promote Strong knights to Mighty knights.',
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
  BH.BANK_START = { wood: 19, brick: 19, wool: 19, wheat: 19, ore: 19, paper: 12, cloth: 12, coin: 12 };

  // when: 'preroll' cards are played before the dice; 'main' during the action phase; 'vp' reveal at once.
  BH.CARDS = {
    // ---- Science (paper) ----
    alchemy: { deck: 'science', n: 2, name: 'Alchemy', when: 'preroll',
      text: 'Play before you roll. Set both production dice to any faces you like. The event die is still rolled.' },
    crane: { deck: 'science', n: 2, name: 'Crane', when: 'main',
      text: 'Raise one city improvement track by a level for 1 commodity fewer than usual.' },
    engineering: { deck: 'science', n: 1, name: 'Engineering', when: 'main',
      text: 'Put up a city wall around one of your cities for free.' },
    invention: { deck: 'science', n: 2, name: 'Invention', when: 'main',
      text: 'Swap two number discs on the island. You may not pick a 2, 6, 8 or 12.' },
    irrigation: { deck: 'science', n: 2, name: 'Irrigation', when: 'main',
      text: 'Take 2 wheat for every fields tile that touches at least one of your buildings.' },
    mining: { deck: 'science', n: 2, name: 'Mining', when: 'main',
      text: 'Take 2 ore for every mountain tile that touches at least one of your buildings.' },
    medicine: { deck: 'science', n: 2, name: 'Medicine', when: 'main',
      text: 'Raise one of your settlements into a city for 2 ore and 1 wheat.' },
    road_building: { deck: 'science', n: 2, name: 'Road Building', when: 'main',
      text: 'Lay 2 roads for free.' },
    smithing: { deck: 'science', n: 2, name: 'Smithing', when: 'main',
      text: 'Promote up to 2 of your knights for free, one rank each. You still need a spare piece of the higher rank, and the Fortress for a mighty knight.' },
    printing: { deck: 'science', n: 1, name: 'Printing', when: 'vp',
      text: 'Worth 1 victory point. Revealed the moment it is drawn.' },

    // ---- Trade (cloth) ----
    merchant: { deck: 'trade', n: 6, name: 'Merchant', when: 'main',
      text: 'Move the merchant to any tile beside one of your buildings. While it is yours it is worth 1 victory point and lets you trade that tile\'s resource 2:1.' },
    resource_monopoly: { deck: 'trade', n: 4, name: 'Resource Monopoly', when: 'main',
      text: 'Name a resource. Every rival hands you 2 of it (or 1 if that is all they hold).' },
    trade_monopoly: { deck: 'trade', n: 2, name: 'Trade Monopoly', when: 'main',
      text: 'Name a commodity. Every rival who holds any hands you 1.' },
    commercial_harbor: { deck: 'trade', n: 2, name: 'Commercial Harbor', when: 'main',
      text: 'Once per rival: hand them 1 resource and they must hand back 1 commodity of their choosing. If they hold none you take your resource back.' },
    guild_dues: { deck: 'trade', n: 2, name: 'Guild Dues', when: 'main',
      text: 'Look at the hand of a rival with more victory points than you and take any 2 cards.' },
    merchant_fleet: { deck: 'trade', n: 2, name: 'Merchant Fleet', when: 'main',
      text: 'Pick one resource or commodity. Until your turn ends you may trade it with the supply 2:1.' },

    // ---- Politics (coin) ----
    diplomacy: { deck: 'politics', n: 2, name: 'Diplomacy', when: 'main',
      text: 'Remove a road with a loose end from the island. If it was your own, lay 1 road for free.' },
    encouragement: { deck: 'politics', n: 2, name: 'Encouragement', when: 'main',
      text: 'Activate all of your knights for free.' },
    espionage: { deck: 'politics', n: 3, name: 'Espionage', when: 'main',
      text: 'Look at a rival\'s progress cards. You may take one.' },
    intrigue: { deck: 'politics', n: 2, name: 'Intrigue', when: 'main',
      text: 'Displace a rival knight standing on a crossing that one of your roads touches. Its owner must relocate it, or lose it if there is nowhere to go.' },
    sabotage: { deck: 'politics', n: 2, name: 'Sabotage', when: 'main',
      text: 'Every rival with at least as many victory points as you discards half their hand, rounded down.' },
    taxation: { deck: 'politics', n: 2, name: 'Taxation', when: 'main',
      text: 'Move the robber to a new tile and take 1 random card from every rival with a building there. Only usable once the robber is on the island.' },
    treason: { deck: 'politics', n: 2, name: 'Treason', when: 'main',
      text: 'Choose a rival. They remove one of their knights. You may then post one of your own, of equal or lower rank and in the same state.' },
    wedding: { deck: 'politics', n: 2, name: 'Wedding', when: 'main',
      text: 'Every rival with more victory points than you gives you 2 cards of their choosing.' },
    constitution: { deck: 'politics', n: 1, name: 'Constitution', when: 'vp',
      text: 'Worth 1 victory point. Revealed the moment it is drawn.' },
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
