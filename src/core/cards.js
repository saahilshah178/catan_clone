/* Brackenhold — constants and the three guild decks (54 cards, 18 per guild). */
(function (root) {
  'use strict';
  const BH = (root.BH = root.BH || {});

  BH.RES = ['timber', 'clay', 'wool', 'grain', 'ore'];
  BH.GOODS = ['scrolls', 'textiles', 'silver'];
  BH.ALL = BH.RES.concat(BH.GOODS);

  BH.LABEL = {
    timber: 'Timber', clay: 'Clay', wool: 'Wool', grain: 'Grain', ore: 'Ore',
    scrolls: 'Scrolls', textiles: 'Textiles', silver: 'Silver',
  };

  BH.TERRAIN = {
    woodland: { name: 'Woodland', res: 'timber', goods: 'scrolls' },
    claypit: { name: 'Clay Pits', res: 'clay', goods: null },
    meadow: { name: 'Meadow', res: 'wool', goods: 'textiles' },
    farmland: { name: 'Farmland', res: 'grain', goods: null },
    crags: { name: 'Crags', res: 'ore', goods: 'silver' },
    barrens: { name: 'Barrens', res: null, goods: null },
  };

  BH.TRACKS = {
    lore: {
      name: 'Lore', goods: 'scrolls',
      levels: ['Scriptorium', 'Academy', 'Almanac Office', 'Observatory', 'Great Archive'],
      perk: 'Almanac: when a production roll gives you nothing, take 1 resource of your choice.',
    },
    trade: {
      name: 'Trade', goods: 'textiles',
      levels: ['Market Stall', 'Depot', 'Exchange', 'Counting House', 'Grand Bazaar'],
      perk: 'Exchange: swap 2 matching refined goods for any 1 card from the bank.',
    },
    rule: {
      name: 'Rule', goods: 'silver',
      levels: ['Moot', 'Garrison', 'Citadel', 'Tribunal', 'High Council'],
      perk: 'Citadel: you may promote Veterans to Champions.',
    },
  };
  BH.TRACK_IDS = ['lore', 'trade', 'rule'];

  BH.COST = {
    road: { timber: 1, clay: 1 },
    village: { timber: 1, clay: 1, wool: 1, grain: 1 },
    town: { grain: 2, ore: 3 },
    wall: { clay: 2 },
    recruit: { wool: 1, ore: 1 },
    promote: { wool: 1, ore: 1 },
    activate: { grain: 1 },
  };

  BH.LIMITS = { roads: 15, villages: 5, towns: 4, walls: 3, guardsPerRank: 2, cards: 4 };
  BH.RANK = ['', 'Sentry', 'Veteran', 'Champion'];
  BH.FLEET_STEPS = 7;
  BH.DEFENDER_TOKENS = 6;
  BH.BANK_START = { timber: 19, clay: 19, wool: 19, grain: 19, ore: 19, scrolls: 12, textiles: 12, silver: 12 };

  // when: 'preroll' cards are played before the dice; 'main' during the action phase; 'vp' reveal at once.
  BH.CARDS = {
    // ---- Lore (scrolls) ----
    stargazer: { deck: 'lore', n: 2, name: 'Stargazer', when: 'preroll',
      text: 'Play before you roll. Set both production dice to any faces you like. The event die is still rolled.' },
    scaffold: { deck: 'lore', n: 2, name: 'Scaffold', when: 'main',
      text: 'Raise one guild track by a level for 1 refined good fewer than usual.' },
    stonemasons: { deck: 'lore', n: 1, name: 'Stonemasons', when: 'main',
      text: 'Put up a palisade around one of your towns for free.' },
    surveyor: { deck: 'lore', n: 2, name: 'Surveyor', when: 'main',
      text: 'Swap two number plaques on the island. You may not pick a 2, 6, 8 or 12.' },
    bumper_harvest: { deck: 'lore', n: 2, name: 'Bumper Harvest', when: 'main',
      text: 'Take 2 grain for every farmland tile that touches at least one of your buildings.' },
    rich_vein: { deck: 'lore', n: 2, name: 'Rich Vein', when: 'main',
      text: 'Take 2 ore for every crag tile that touches at least one of your buildings.' },
    master_builder: { deck: 'lore', n: 2, name: 'Master Builder', when: 'main',
      text: 'Raise one of your villages into a town for 2 ore and 1 grain.' },
    pathfinders: { deck: 'lore', n: 2, name: 'Pathfinders', when: 'main',
      text: 'Lay 2 roads for free.' },
    drillmaster: { deck: 'lore', n: 2, name: 'Drillmaster', when: 'main',
      text: 'Promote up to 2 of your guards for free, one rank each. You still need a spare piece of the higher rank, and the Citadel for a Champion.' },
    observatory: { deck: 'lore', n: 1, name: 'The Orrery', when: 'vp',
      text: 'Worth 1 victory point. Revealed the moment it is drawn.' },

    // ---- Trade (textiles) ----
    caravan_master: { deck: 'trade', n: 6, name: 'Caravan Master', when: 'main',
      text: 'Move the caravan to any tile beside one of your buildings. While it is yours it is worth 1 victory point and lets you trade that tile\'s resource 2:1.' },
    corner_market: { deck: 'trade', n: 4, name: 'Corner the Market', when: 'main',
      text: 'Name a resource. Every rival hands you 2 of it (or 1 if that is all they hold).' },
    guild_levy: { deck: 'trade', n: 2, name: 'Guild Levy', when: 'main',
      text: 'Name a refined good. Every rival who holds any hands you 1.' },
    harbor_fair: { deck: 'trade', n: 2, name: 'Harbour Fair', when: 'main',
      text: 'Once per rival: hand them 1 resource and they must hand back 1 refined good of their choosing. If they hold none you take your resource back.' },
    audit: { deck: 'trade', n: 2, name: 'The Audit', when: 'main',
      text: 'Look at the hand of a rival with more victory points than you and take any 2 cards.' },
    trade_winds: { deck: 'trade', n: 2, name: 'Trade Winds', when: 'main',
      text: 'Pick one resource or refined good. Until your turn ends you may trade it with the bank 2:1.' },

    // ---- Rule (silver) ----
    land_reform: { deck: 'rule', n: 2, name: 'Land Reform', when: 'main',
      text: 'Remove a road with a loose end from the island. If it was your own, lay 1 road for free.' },
    rally: { deck: 'rule', n: 2, name: 'Rallying Horn', when: 'main',
      text: 'Rouse all of your guards for free.' },
    spy: { deck: 'rule', n: 3, name: 'Informant', when: 'main',
      text: 'Look at a rival\'s guild cards. You may take one.' },
    ambush: { deck: 'rule', n: 2, name: 'Ambush', when: 'main',
      text: 'Drive off a rival guard standing on a crossing that one of your roads touches. Its owner must relocate it, or lose it if there is nowhere to go.' },
    arson: { deck: 'rule', n: 2, name: 'Granary Fire', when: 'main',
      text: 'Every rival with at least as many victory points as you discards half their hand, rounded down.' },
    toll: { deck: 'rule', n: 2, name: 'Toll Collector', when: 'main',
      text: 'Move the bandit to a new tile and take 1 random card from every rival with a building there. Only usable once the bandit is on the island.' },
    turncoat: { deck: 'rule', n: 2, name: 'Turncoat', when: 'main',
      text: 'Choose a rival. They remove one of their guards. You may then post one of your own, of equal or lower rank and in the same state.' },
    wedding: { deck: 'rule', n: 2, name: 'Dowry', when: 'main',
      text: 'Every rival with more victory points than you gives you 2 cards of their choosing.' },
    great_seal: { deck: 'rule', n: 1, name: 'The Great Seal', when: 'vp',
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
