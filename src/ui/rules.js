/* Brackenhold — the in-game rulebook and strategy primer. */
(function (root) {
  'use strict';
  const BH = root.BH;
  const Art = BH.Art;
  const { ALL, COST, TRACKS, TRACK_IDS, CARDS, LABEL } = BH;
  const R = (BH.Rules = {});
  const icon = Art.icon;
  const cost = (c) => {
    let s = '';
    for (const k of ALL) for (let i = 0; i < (c[k] || 0); i++) s += icon(k, 'sm');
    return `<span class="cost">${s}</span>`;
  };

  R.TABS = [
    { id: 'basics', name: 'Basics' },
    { id: 'turn', name: 'Your turn' },
    { id: 'guards', name: 'Guards and raids' },
    { id: 'guilds', name: 'Guild tracks' },
    { id: 'cards', name: 'Guild cards' },
    { id: 'strategy', name: 'Strategy' },
    { id: 'names', name: 'Name guide' },
  ];

  /* How Brackenhold's names line up with the tabletop game its rules are modelled on. */
  R.REF_CARDS = {
    stargazer: 'Alchemy', scaffold: 'Crane', stonemasons: 'Engineering', surveyor: 'Invention', bumper_harvest: 'Irrigation',
    rich_vein: 'Mining', master_builder: 'Medicine', pathfinders: 'Road Building', drillmaster: 'Smithing', observatory: 'Printing (victory point)',
    caravan_master: 'Merchant', corner_market: 'Resource Monopoly', guild_levy: 'Trade Monopoly', harbor_fair: 'Commercial Harbor',
    audit: 'Guild Dues', trade_winds: 'Merchant Fleet',
    land_reform: 'Diplomacy', rally: 'Encouragement', spy: 'Espionage', ambush: 'Intrigue', arson: 'Sabotage', toll: 'Taxation',
    turncoat: 'Treason', wedding: 'Wedding', great_seal: 'Constitution (victory point)',
  };
  const REF_LEVELS = {
    lore: ['School', 'Library', 'Aqueduct', 'Theater', 'University'],
    trade: ['Market', 'Trading House', 'Merchant Guild', 'Bank', 'Great Exchange'],
    rule: ['Town Hall', 'Embassy', 'Fortress', 'Courthouse', 'High Assembly'],
  };
  const REF_TRACK = { lore: 'Science', trade: 'Trade', rule: 'Politics' };
  const NAME_GROUPS = [
    ['The table', [
      ['Brackenhold (the island)', 'Catan'],
      ['Village', 'Settlement'], ['Town', 'City'], ['Palisade', 'City wall'], ['Grand Hall', 'Metropolis'],
      ['Great Road', 'Longest Route'], ['Harbour', 'Harbor'], ['Number plaque', 'Number disc'],
      ['Bandit', 'Robber'], ['Caravan', 'Merchant'], ['Victory point card', 'Victory Point progress card'],
    ]],
    ['Tiles and cards', [
      ['Woodland → timber', 'Forest → wood (lumber)'], ['Clay pits → clay', 'Hills → brick'], ['Meadow → wool', 'Pasture → wool'],
      ['Farmland → grain', 'Fields → wheat (grain)'], ['Crags → ore', 'Mountains → ore'], ['Barrens', 'Desert'],
      ['Refined goods', 'Commodities'], ['Scrolls', 'Paper'], ['Textiles', 'Cloth'], ['Silver', 'Coin'], ['The bank', 'The supply'],
    ]],
    ['Raids', [
      ['Raider fleet', 'Barbarian ship'], ['Raider lane (horizon to landfall)', 'Barbarian track'], ['Raid', 'Barbarian attack'],
      ['Raid strength', 'Barbarians\' strength'], ['Guard strength on watch', 'Defenders\' strength'],
      ['The island holds / is overrun', 'The defenders / the barbarians are victorious'],
      ['Sacked town', 'Pillaged city'], ['Defender of the Isle token', 'Victory point token'],
    ]],
    ['Guards', [
      ['Guard', 'Knight'], ['Sentry (strength 1)', 'Basic knight'], ['Veteran (strength 2)', 'Strong knight'], ['Champion (strength 3)', 'Mighty knight'],
      ['Rouse', 'Activate'], ['On watch / resting', 'Active / inactive'], ['March', 'Move a knight'], ['Drive off', 'Displace a knight'],
      ['Chase the bandit', 'Chase away the robber'],
    ]],
    ['Dice', [
      ['Red die and yellow die', 'Red die and yellow die (the production dice)'], ['Event die', 'Event die'],
      ['Raider sail (3 faces)', 'Ship icon'], ['Guild crest (3 faces)', 'City improvement icon'],
    ]],
    ['Guilds', [
      ['Guild board', 'City improvement board'], ['Guild track', 'City improvement track'], ['Guild level', 'City improvement'],
      ['Guild cards', 'Progress cards'], ['Lore, paid in scrolls', 'Science, paid in paper'], ['Trade, paid in textiles', 'Trade, paid in cloth'],
      ['Rule, paid in silver', 'Politics, paid in coin'],
    ]],
  ];

  const PAGES = {
    basics: () => `
      <h3>The goal</h3>
      <p>Be the first to hold <b>13 victory points</b> during your own turn. Points come from:</p>
      <table class="rt"><tbody>
        <tr><td>Village</td><td>1 point each (5 pieces)</td></tr>
        <tr><td>Town</td><td>2 points each (4 pieces)</td></tr>
        <tr><td>Grand Hall</td><td>+2 points on one of your towns (3 exist, one per guild)</td></tr>
        <tr><td>Defender of the Isle</td><td>1 point per token, won by out-guarding everyone in a raid (6 tokens exist)</td></tr>
        <tr><td>Great Road</td><td>2 points for the longest unbroken route of 5 or more roads</td></tr>
        <tr><td>Caravan</td><td>1 point while it is yours</td></tr>
        <tr><td>Point cards</td><td>The Orrery and The Great Seal, 1 point each</td></tr>
      </tbody></table>
      <h3>The island</h3>
      <p>Nineteen tiles. Each carries a number plaque; when the two production dice add up to that number, every building on the tile's corners is paid. The bar under each number shows how often it comes up: 6 and 8 are the best (5 rolls in 36), 2 and 12 the worst (1 in 36).</p>
      <table class="rt"><thead><tr><th>Tile</th><th>Village earns</th><th>Town earns</th></tr></thead><tbody>
        <tr><td>Woodland</td><td>${icon('timber', 'sm')} timber</td><td>${icon('timber', 'sm')} timber + ${icon('scrolls', 'sm')} scrolls</td></tr>
        <tr><td>Meadow</td><td>${icon('wool', 'sm')} wool</td><td>${icon('wool', 'sm')} wool + ${icon('textiles', 'sm')} textiles</td></tr>
        <tr><td>Crags</td><td>${icon('ore', 'sm')} ore</td><td>${icon('ore', 'sm')} ore + ${icon('silver', 'sm')} silver</td></tr>
        <tr><td>Clay pits</td><td>${icon('clay', 'sm')} clay</td><td>${icon('clay', 'sm')}${icon('clay', 'sm')} 2 clay</td></tr>
        <tr><td>Farmland</td><td>${icon('grain', 'sm')} grain</td><td>${icon('grain', 'sm')}${icon('grain', 'sm')} 2 grain</td></tr>
        <tr><td>Barrens</td><td colspan="2">nothing</td></tr>
      </tbody></table>
      <p>Scrolls, textiles and silver are <b>refined goods</b>. Only towns make them, and they are what you spend on the guild tracks.</p>
      <h3>Setting up</h3>
      <p>Everyone places a village and a road, then in reverse order a <b>town</b> and a road. You start with one resource from each tile your town touches. No building may sit next to another: there must be an empty crossing between any two.</p>
      <h3>What things cost</h3>
      <table class="rt"><tbody>
        <tr><td>Road</td><td>${cost(COST.road)}</td><td>Extends your network. 15 pieces.</td></tr>
        <tr><td>Village</td><td>${cost(COST.village)}</td><td>On your road, two steps from any building.</td></tr>
        <tr><td>Town</td><td>${cost(COST.town)}</td><td>Replaces one of your villages.</td></tr>
        <tr><td>Palisade</td><td>${cost(COST.wall)}</td><td>Around a town: hold 2 more cards safely on a 7. Up to 3.</td></tr>
        <tr><td>Recruit a Sentry</td><td>${cost(COST.recruit)}</td><td>On an empty crossing beside your road. Arrives resting.</td></tr>
        <tr><td>Promote a guard</td><td>${cost(COST.promote)}</td><td>Sentry → Veteran → Champion. Once per guard per turn.</td></tr>
        <tr><td>Rouse a guard</td><td>${cost(COST.activate)}</td><td>Puts a resting guard on watch.</td></tr>
        <tr><td>Guild level <i>n</i></td><td><i>n</i> of that guild's refined good</td><td>Needs at least one town.</td></tr>
      </tbody></table>`,

    turn: () => `
      <h3>1. Roll</h3>
      <p>You roll three dice: a <b>red</b> die and a <b>yellow</b> die for production, and the <b>event die</b>. The event die is settled first.</p>
      <ul>
        <li><b>Raider sail</b> (3 faces): the fleet moves one step closer. On its seventh step the raid lands.</li>
        <li><b>Guild crest</b> (Lore, Trade or Rule, 1 face each): every player with at least level 1 on that track draws a card from that deck if the red die is no higher than their level + 1. Level 1 draws on 1–2, level 5 on anything.</li>
      </ul>
      <h3>2. Production</h3>
      <p>The two production dice are added. Every tile with that number pays the buildings on its corners, unless the bandit is standing on it.</p>
      <p><b>On a 7</b> nothing is produced. Anyone holding more than 7 cards (plus 2 per palisade) returns half, rounded down, to the bank. Once the bandit is on the island, the roller must also move it to another tile and take one random card from a rival with a building there.</p>
      <p>The bandit only arrives after the first raid. Until then a 7 just forces discards.</p>
      <h3>3. Act</h3>
      <p>In any order, as often as you can pay for it:</p>
      <ul>
        <li><b>Build</b> roads, villages, towns, palisades and guild levels.</li>
        <li><b>Recruit, rouse and promote guards</b>, and give orders to guards on watch.</li>
        <li><b>Trade</b> with the bank or with rivals.</li>
        <li><b>Play guild cards</b>, as many as you like.</li>
      </ul>
      <h3>Trading</h3>
      <p>The bank swaps 4 matching cards for any 1. An open harbour (3:1) improves every trade; a named harbour gives 2:1 on its resource. The caravan gives its holder 2:1 on its tile's resource, the Exchange (Trade level 3) gives 2:1 on refined goods, and Trade Winds gives 2:1 on one type for a turn. Resources and refined goods can be traded for each other freely.</p>
      <p>On your turn you may also offer any swap to a rival. Guild cards cannot be traded.</p>
      <h3>The Great Road</h3>
      <p>The longest unbroken route of at least 5 roads is worth 2 points. A rival's building or guard on a crossing cuts a route in two there. If the holder is tied, they keep it; if their route is cut and others tie for longest, nobody holds it.</p>
      <h3>Winning</h3>
      <p>The moment you have 13 points on your own turn, you win. Points gained on someone else's turn count once your turn starts.</p>`,

    guards: () => `
      <h3>Guards</h3>
      <p>You have six guard pieces: two Sentries (strength 1), two Veterans (2) and two Champions (3). You can only recruit Sentries; promotion swaps the piece for the next rank, so you need a spare piece of that rank. Champions also need the Citadel (Rule level 3).</p>
      <p>A guard is either <b>resting</b> or <b>on watch</b>. Only guards on watch count against the raid. Rousing costs 1 grain.</p>
      <p>Guards stand on crossings. They block rival roads and villages there, and they cut rival routes for the Great Road.</p>
      <h3>Orders</h3>
      <p>A guard that was already on watch when your action phase began may do one of these, and then goes to rest:</p>
      <ul>
        <li><b>March</b> to any empty crossing it can reach along your own roads.</li>
        <li><b>Drive off</b> a weaker rival guard it can reach along your roads. The rival must move that guard to an empty crossing on their own network, or lose it if there is none.</li>
        <li><b>Chase the bandit</b> off a tile it stands beside: you move the bandit and rob someone, exactly as on a 7.</li>
      </ul>
      <p>You can rouse a guard again after it acts (to keep it counting for the raid), but a guard roused this turn cannot take another order until your next turn.</p>
      <h3>The raid</h3>
      <p>When the fleet lands, compare:</p>
      <ul>
        <li><b>Raid strength</b> = the number of towns on the whole island.</li>
        <li><b>Defence</b> = the total strength of every guard on watch, all players together.</li>
      </ul>
      <p><b>If the defence is at least the raid strength, the island holds.</b> The single biggest contributor is named Defender of the Isle and takes a token worth 1 point. If two or more tie for biggest, each of them instead draws a guild card from a deck of their choice.</p>
      <p><b>If the raid is stronger, the island is overrun.</b> Among players who own a town that can be sacked, whoever has the least strength on watch loses one town: it drops back to a village and its palisade is destroyed. Ties all lose one. Towns with a Grand Hall cannot be sacked. If you have no village pieces left the town lies in ruins and must be rebuilt before you raise any other.</p>
      <p>Afterwards every guard on the island goes to rest and the fleet returns to the horizon.</p>
      <p>The side panel always shows what would happen if the raid landed right now.</p>`,

    guilds: () => {
      let s = `<h3>Three guilds</h3><p>Each guild is a five-level track paid for with its own refined good. Level 1 costs 1, level 2 costs 2, and so on up to 5. You need at least one town to build a level, and you may not skip levels.</p>`;
      for (const t of TRACK_IDS) {
        const T = TRACKS[t];
        s += `<div class="rule-track t-${t}">${icon(t)}<div><strong>${T.name}</strong> <span class="muted">paid in ${LABEL[T.goods].toLowerCase()}</span>` +
          `<p>${T.levels.map((l, i) => (i + 1) + '. ' + l).join(' · ')}</p><p><b>Level 3:</b> ${T.perk}</p></div></div>`;
      }
      s += `<h3>What levels do</h3>
        <ul>
          <li><b>Cards.</b> Each level widens the range of red-die values that draw you a card when that guild's crest is rolled. The guild board prints the range on every space.</li>
          <li><b>Level 3</b> unlocks the guild's permanent perk.</li>
          <li><b>Level 4</b>: the first player to get there raises that guild's <b>Grand Hall</b> on one of their towns: +2 points, and that town can never be sacked.</li>
          <li><b>Level 5</b>: a rival who reaches level 5 before the current holder seizes the Grand Hall. Once its holder is at level 5 it is theirs for good.</li>
        </ul>
        <p>You need a town without a Grand Hall to house a new one, so three halls need three towns.</p>
        <h3>Guild cards</h3>
        <p>You may hold 4 guild cards. Draw a fifth on someone else's turn and you discard at once; on your own turn you have until the end of the turn to play or discard down. Point cards are revealed immediately and do not count. Played cards go to the bottom of their deck.</p>`;
      return s;
    },

    cards: () => {
      let s = `<p>54 cards, 18 in each deck.</p>`;
      for (const t of TRACK_IDS) {
        s += `<h3 class="t-${t} deckhead">${icon(t)} ${TRACKS[t].name} deck</h3><div class="cardlist">`;
        for (const id in CARDS) {
          const c = CARDS[id];
          if (c.deck !== t) continue;
          s += `<div class="cardrow d-${t}"><span class="count">×${c.n}</span><div><strong>${c.name}</strong><p>${c.text}</p></div></div>`;
        }
        s += `</div>`;
      }
      return s;
    },

    strategy: () => `
      <h3>Opening placement</h3>
      <ul>
        <li>Add up the pips. A crossing touching 6, 9 and 4 is worth 5 + 4 + 3 = 12 pips; under 8 is thin.</li>
        <li>Put your <b>town</b> where it will make refined goods: woodland, meadow or crags with good numbers. Goods are the only way up the guild tracks.</li>
        <li>Make sure the pair of buildings covers <b>grain and ore</b>. Towns cost 2 grain + 3 ore, guards need ore and wool, and every guard eats a grain to go on watch.</li>
        <li>Timber and clay matter early for roads and villages, much less later. A harbour can stand in for a resource you lack.</li>
      </ul>
      <h3>The first raid</h3>
      <ul>
        <li>The fleet needs 7 sail results and half of all rolls are sails, so the first raid lands around turn 14 of the table, roughly your fourth turn.</li>
        <li>At the start there are four towns and no guards. If nobody acts, everyone tied on zero loses their only town, and with it all refined goods income.</li>
        <li>A Sentry (wool + ore) roused (grain) before that raid is the single most important early purchase. You do not need to save the island: you only need not to be the weakest.</li>
        <li>Outright winning the defence is worth a point every time. Two Sentries on watch often does it early.</li>
      </ul>
      <h3>Mid game</h3>
      <ul>
        <li>Every new town raises the raid strength by one. Count guards before upgrading.</li>
        <li>Guards rest after each raid. Keep a grain or two in hand as the fleet approaches.</li>
        <li>Pick one or two guild tracks that match the goods you actually produce. Level 3 perks are strong, and a Grand Hall is 2 points plus a town that cannot be sacked.</li>
        <li>The Exchange (Trade 3) turns spare refined goods into anything at 2:1. It is the best fix for an uneven economy.</li>
        <li>Over 7 cards before a likely 7? Spend, trade down, or build a palisade.</li>
        <li>Watch rivals at level 4 holding a Grand Hall: beating them to level 5 swings 4 points.</li>
      </ul>
      <h3>Closing</h3>
      <ul>
        <li>Count where your last points come from: 4 towns (8) + 1 village (1) + a Grand Hall (2) + a Defender token or two is a typical 13.</li>
        <li>The caravan and the Great Road change hands. Do not count on them until the turn you win.</li>
        <li>Point the bandit, Granary Fire and Corner the Market at whoever is closest to 13, and stop trading with them.</li>
      </ul>
      <p class="muted">Stuck? The Hint button shows what the strongest bot would do in your position and why.</p>`,
  };

  PAGES.names = () => {
    const table = (rows) => `<table class="rt names"><thead><tr><th>In Brackenhold</th><th>In the tabletop game</th></tr></thead><tbody>` +
      rows.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('') + `</tbody></table>`;
    let s = `<p>Brackenhold has its own names and artwork, but its rules follow CATAN: Cities &amp; Knights closely enough that what you learn here carries over. If you are studying that game, this is how the terms line up. Brackenhold is not affiliated with or endorsed by its publisher.</p>`;
    for (const g of NAME_GROUPS) s += `<h3>${g[0]}</h3>` + table(g[1]);
    for (const t of TRACK_IDS) {
      s += `<h3 class="t-${t} deckhead">${icon(t)} ${TRACKS[t].name} track and deck (${REF_TRACK[t]})</h3>`;
      s += table(TRACKS[t].levels.map((l, i) => ['Level ' + (i + 1) + ': ' + l, REF_LEVELS[t][i]]));
      const rows = [];
      for (const id in CARDS) if (CARDS[id].deck === t) rows.push([CARDS[id].name + ' <span class="muted">×' + CARDS[id].n + '</span>', R.REF_CARDS[id]]);
      s += table(rows);
    }
    return s;
  };

  R.html = (tab) => (PAGES[tab] || PAGES.basics)();
})(typeof globalThis !== 'undefined' ? globalThis : window);
