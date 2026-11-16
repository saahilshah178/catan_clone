/* Catan — the in-game rulebook and strategy primer. */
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
    { id: 'knights', name: 'Knights and raids' },
    { id: 'guilds', name: 'City improvement tracks' },
    { id: 'cards', name: 'Progress cards' },
    { id: 'strategy', name: 'Strategy' },
  ];

  const PAGES = {
    basics: () => `
      <h3>The goal</h3>
      <p>Be the first to hold <b>13 victory points</b> during your own turn. Points come from:</p>
      <table class="rt"><tbody>
        <tr><td>Settlement</td><td>1 point each (5 pieces)</td></tr>
        <tr><td>City</td><td>2 points each (4 pieces)</td></tr>
        <tr><td>Metropolis</td><td>+2 points on one of your cities (3 exist, one per city improvement)</td></tr>
        <tr><td>Victory point token</td><td>1 point per token, won by having the most active knight strength when the barbarians attack (6 tokens exist)</td></tr>
        <tr><td>Longest Route</td><td>2 points for the longest unbroken route of 5 or more roads</td></tr>
        <tr><td>Merchant</td><td>1 point while it is yours</td></tr>
        <tr><td>Point cards</td><td>Printing and Constitution, 1 point each</td></tr>
      </tbody></table>
      <h3>The island</h3>
      <p>Nineteen tiles. Each carries a number disc; when the two production dice add up to that number, every building on the tile's corners is paid. The bar under each number shows how often it comes up: 6 and 8 are the best (5 rolls in 36), 2 and 12 the worst (1 in 36).</p>
      <table class="rt"><thead><tr><th>Tile</th><th>Settlement earns</th><th>City earns</th></tr></thead><tbody>
        <tr><td>Forest</td><td>${icon('wood', 'sm')} wood</td><td>${icon('wood', 'sm')} wood + ${icon('paper', 'sm')} paper</td></tr>
        <tr><td>Pasture</td><td>${icon('wool', 'sm')} wool</td><td>${icon('wool', 'sm')} wool + ${icon('cloth', 'sm')} cloth</td></tr>
        <tr><td>Mountains</td><td>${icon('ore', 'sm')} ore</td><td>${icon('ore', 'sm')} ore + ${icon('coin', 'sm')} coin</td></tr>
        <tr><td>Hills</td><td>${icon('brick', 'sm')} brick</td><td>${icon('brick', 'sm')}${icon('brick', 'sm')} 2 brick</td></tr>
        <tr><td>Fields</td><td>${icon('wheat', 'sm')} wheat</td><td>${icon('wheat', 'sm')}${icon('wheat', 'sm')} 2 wheat</td></tr>
        <tr><td>Desert</td><td colspan="2">nothing</td></tr>
      </tbody></table>
      <p>Paper, cloth and coin are <b>commodities</b>. Only cities make them, and they are what you spend on the city improvement tracks.</p>
      <h3>Setting up</h3>
      <p>Everyone places a settlement and a road, then in reverse order a <b>city</b> and a road. You start with one resource from each tile your city touches. No building may sit next to another: there must be an empty crossing between any two.</p>
      <h3>What things cost</h3>
      <table class="rt"><tbody>
        <tr><td>Road</td><td>${cost(COST.road)}</td><td>Extends your network. 15 pieces.</td></tr>
        <tr><td>Settlement</td><td>${cost(COST.settlement)}</td><td>On your road, two steps from any building.</td></tr>
        <tr><td>City</td><td>${cost(COST.city)}</td><td>Replaces one of your settlements.</td></tr>
        <tr><td>City wall</td><td>${cost(COST.wall)}</td><td>Around a city: hold 2 more cards safely on a 7. Up to 3.</td></tr>
        <tr><td>Recruit a basic knight</td><td>${cost(COST.recruit)}</td><td>On an empty crossing beside your road. Arrives inactive.</td></tr>
        <tr><td>Promote a knight</td><td>${cost(COST.promote)}</td><td>Basic → Strong → Mighty. Once per knight per turn.</td></tr>
        <tr><td>Activate a knight</td><td>${cost(COST.activate)}</td><td>Makes an inactive knight active.</td></tr>
        <tr><td>City improvement <i>n</i></td><td><i>n</i> of that track's commodity</td><td>Needs at least one city.</td></tr>
      </tbody></table>`,

    turn: () => `
      <h3>1. Roll</h3>
      <p>You roll three dice: a <b>red</b> die and a <b>yellow</b> die for production, and the <b>event die</b>. The event die is settled first.</p>
      <ul>
        <li><b>Ship</b> (3 faces): the barbarian ship moves one step closer. On its seventh step the barbarians attack.</li>
        <li><b>City improvement icon</b> (Science, Trade or Politics, 1 face each): every player with at least level 1 on that track draws a card from that deck if the red die is no higher than their level + 1. Level 1 draws on 1–2, level 5 on anything.</li>
      </ul>
      <h3>2. Production</h3>
      <p>The two production dice are added. Every tile with that number pays the buildings on its corners, unless the robber is standing on it.</p>
      <p><b>On a 7</b> nothing is produced. Anyone holding more than 7 cards (plus 2 per city wall) returns half, rounded down, to the supply. Once the robber is on the island, the roller must also move it to another tile and take one random card from a rival with a building there.</p>
      <p>The robber only arrives after the first barbarian attack. Until then a 7 just forces discards.</p>
      <h3>3. Act</h3>
      <p>In any order, as often as you can pay for it:</p>
      <ul>
        <li><b>Build</b> roads, settlements, cities, city walls and city improvements.</li>
        <li><b>Recruit, activate and promote knights</b>, and give orders to active knights.</li>
        <li><b>Trade</b> with the supply or with rivals.</li>
        <li><b>Play progress cards</b>, as many as you like.</li>
      </ul>
      <h3>Trading</h3>
      <p>The supply swaps 4 matching cards for any 1. An open harbor (3:1) improves every trade; a named harbor gives 2:1 on its resource. The merchant gives its holder 2:1 on its tile's resource, the Merchant Guild (Trade level 3) gives 2:1 on commodities, and Merchant Fleet gives 2:1 on one type for a turn. Resources and commodities can be traded for each other freely.</p>
      <p>On your turn you may also offer any swap to a rival. Progress cards cannot be traded.</p>
      <h3>The Longest Route</h3>
      <p>The longest unbroken route of at least 5 roads is worth 2 points. A rival's building or knight on a crossing cuts a route in two there. If the holder is tied, they keep it; if their route is cut and others tie for longest, nobody holds it.</p>
      <h3>Winning</h3>
      <p>The moment you have 13 points on your own turn, you win. Points gained on someone else's turn count once your turn starts.</p>`,

    knights: () => `
      <h3>Knights</h3>
      <p>You have six knight pieces: two Basic knights (strength 1), two Strong knights (2) and two Mighty knights (3). You can only recruit Basic knights; promotion swaps the piece for the next rank, so you need a spare piece of that rank. Mighty knights also need the Fortress (Politics level 3).</p>
      <p>A knight is either <b>inactive</b> or <b>active</b>. Only active knights count against the barbarians. Activating costs 1 wheat.</p>
      <p>Knights stand on crossings. They block rival roads and settlements there, and they cut rival routes for the Longest Route.</p>
      <h3>Orders</h3>
      <p>A knight that was already active when your action phase began may do one of these, and then becomes inactive:</p>
      <ul>
        <li><b>Move</b> to any empty crossing it can reach along your own roads.</li>
        <li><b>Displace</b> a weaker rival knight it can reach along your roads. The rival must move that knight to an empty crossing on their own network, or lose it if there is none.</li>
        <li><b>Chase the robber</b> off a tile it stands beside: you move the robber and rob someone, exactly as on a 7.</li>
      </ul>
      <p>You can activate a knight again after it acts (to keep it counting against the barbarians), but a knight activated this turn cannot take another order until your next turn.</p>
      <h3>The barbarian attack</h3>
      <p>When the ship lands, compare:</p>
      <ul>
        <li><b>Barbarians' strength</b> = the number of cities on the whole island.</li>
        <li><b>Defenders' strength</b> = the total strength of every active knight, all players together.</li>
      </ul>
      <p><b>If the defenders are at least as strong as the barbarians, the defenders are victorious.</b> The single biggest contributor takes a victory point token worth 1 point. If two or more tie for biggest, each of them instead draws a progress card from a deck of their choice.</p>
      <p><b>If the barbarians are stronger, the barbarians are victorious.</b> Among players who own a city that can be pillaged, whoever has the least active strength loses one city: it drops back to a settlement and its city wall is destroyed. Ties all lose one. Cities with a Metropolis cannot be pillaged. If you have no settlement pieces left the city lies in ruins and must be rebuilt before you raise any other.</p>
      <p>Afterwards every knight on the island becomes inactive and the ship returns to the horizon.</p>
      <p>The side panel always shows what would happen if the barbarians attacked right now.</p>`,

    guilds: () => {
      let s = `<h3>Three city improvements</h3><p>Each track is five levels, paid for with its own commodity. Level 1 costs 1, level 2 costs 2, and so on up to 5. You need at least one city to build a level, and you may not skip levels.</p>`;
      for (const t of TRACK_IDS) {
        const T = TRACKS[t];
        s += `<div class="rule-track t-${t}">${icon(t)}<div><strong>${T.name}</strong> <span class="muted">paid in ${LABEL[T.goods].toLowerCase()}</span>` +
          `<p>${T.levels.map((l, i) => (i + 1) + '. ' + l).join(' · ')}</p><p><b>Level 3:</b> ${T.perk}</p></div></div>`;
      }
      s += `<h3>What levels do</h3>
        <ul>
          <li><b>Cards.</b> Each level widens the range of red-die values that draw you a card when that track's icon is rolled. The city improvement board prints the range on every space.</li>
          <li><b>Level 3</b> unlocks that track's permanent perk.</li>
          <li><b>Level 4</b>: the first player to get there raises that track's <b>Metropolis</b> on one of their cities: +2 points, and that city can never be pillaged.</li>
          <li><b>Level 5</b>: a rival who reaches level 5 before the current holder seizes the Metropolis. Once its holder is at level 5 it is theirs for good.</li>
        </ul>
        <p>You need a city without a Metropolis to house a new one, so three halls need three cities.</p>
        <h3>Progress cards</h3>
        <p>You may hold 4 progress cards. Draw a fifth on someone else's turn and you discard at once; on your own turn you have until the end of the turn to play or discard down. Point cards are revealed immediately and do not count. Played cards go to the bottom of their deck.</p>`;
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
        <li>Put your <b>city</b> where it will make commodities: forest, pasture or mountains with good numbers. Goods are the only way up the city improvement tracks.</li>
        <li>Make sure the pair of buildings covers <b>wheat and ore</b>. Cities cost 2 wheat + 3 ore, knights need ore and wool, and every knight eats a wheat to go active.</li>
        <li>Wood and brick matter early for roads and settlements, much less later. A harbor can stand in for a resource you lack.</li>
      </ul>
      <h3>The first raid</h3>
      <ul>
        <li>The fleet needs 7 sail results and half of all rolls are sails, so the first raid lands around turn 14 of the table, roughly your fourth turn.</li>
        <li>At the start there are four cities and no knights. If nobody acts, everyone tied on zero loses their only city, and with it all commodities income.</li>
        <li>A basic knight (wool + ore) activated (wheat) before that attack is the single most important early purchase. You do not need to save the island: you only need not to be the weakest.</li>
        <li>Outright winning the defence is worth a point every time. Two Basic knights active often does it early.</li>
      </ul>
      <h3>Mid game</h3>
      <ul>
        <li>Every new city raises the raid strength by one. Count knights before upgrading.</li>
        <li>Knights go inactive after each attack. Keep a wheat or two in hand as the ship approaches.</li>
        <li>Pick one or two city improvement tracks that match the goods you actually produce. Level 3 perks are strong, and a Metropolis is 2 points plus a city that cannot be pillaged.</li>
        <li>The Merchant Guild (Trade 3) turns spare commodities into anything at 2:1. It is the best fix for an uneven economy.</li>
        <li>Over 7 cards before a likely 7? Spend, trade down, or build a city wall.</li>
        <li>Watch rivals at level 4 holding a Metropolis: beating them to level 5 swings 4 points.</li>
      </ul>
      <h3>Closing</h3>
      <ul>
        <li>Count where your last points come from: 4 cities (8) + 1 settlement (1) + a Metropolis (2) + a victory point token or two is a typical 13.</li>
        <li>The merchant and the Longest Route change hands. Do not count on them until the turn you win.</li>
        <li>Point the robber, Sabotage and Resource Monopoly at whoever is closest to 13, and stop trading with them.</li>
      </ul>
      <p class="muted">Stuck? The Hint button shows what the strongest bot would do in your position and why.</p>`,
  };

  R.html = (tab) => (PAGES[tab] || PAGES.basics)();
})(typeof globalThis !== 'undefined' ? globalThis : window);
