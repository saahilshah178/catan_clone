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
    { id: 'knights', name: 'Knights and barbarians' },
    { id: 'guilds', name: 'City improvement tracks' },
    { id: 'cards', name: 'Progress cards' },
    { id: 'strategy', name: 'Strategy' },
    { id: 'five', name: 'Five to eight players' },
  ];

  const PAGES = {
    basics: () => `
      <h3>The goal</h3>
      <p>Be the first to hold <b>13 victory points</b> during your own turn. Points come from:</p>
      <table class="rt"><tbody>
        <tr><td>Settlement</td><td>1 VP each (5 pieces)</td></tr>
        <tr><td>City</td><td>2 VPs each (4 pieces)</td></tr>
        <tr><td>Metropolis</td><td>+2 VPs on one of your cities (3 exist, one per city improvement track)</td></tr>
        <tr><td>VP token</td><td>1 VP per token, won by contributing the most active knight strength when the barbarians attack (6 tokens exist, 8 with five or six players, 10 with seven or eight)</td></tr>
        <tr><td>Longest Route</td><td>2 VPs for the longest unbroken route of 5 or more roads</td></tr>
        <tr><td>Merchant</td><td>1 VP while you control it</td></tr>
        <tr><td>Victory point cards</td><td>Printing and Constitution, 1 VP each</td></tr>
      </tbody></table>
      <h3>The island</h3>
      <p>Nineteen hexes (thirty when five or six play, forty-four when seven or eight do: see <b>Five to eight players</b>). Each carries a number disc; when the two production dice add up to that number, every building on the hex's corners is paid. The bar under each number shows how often it comes up: 6 and 8 are the best (5 rolls in 36), 2 and 12 the worst (1 in 36).</p>
      <table class="rt"><thead><tr><th>Hex</th><th>Settlement earns</th><th>City earns</th></tr></thead><tbody>
        <tr><td>Forest</td><td>${icon('wood', 'sm')} wood</td><td>${icon('wood', 'sm')} wood + ${icon('paper', 'sm')} paper</td></tr>
        <tr><td>Pasture</td><td>${icon('wool', 'sm')} wool</td><td>${icon('wool', 'sm')} wool + ${icon('cloth', 'sm')} cloth</td></tr>
        <tr><td>Mountains</td><td>${icon('ore', 'sm')} ore</td><td>${icon('ore', 'sm')} ore + ${icon('coin', 'sm')} coin</td></tr>
        <tr><td>Hills</td><td>${icon('brick', 'sm')} brick</td><td>${icon('brick', 'sm')}${icon('brick', 'sm')} 2 brick</td></tr>
        <tr><td>Fields</td><td>${icon('wheat', 'sm')} wheat</td><td>${icon('wheat', 'sm')}${icon('wheat', 'sm')} 2 wheat</td></tr>
        <tr><td>Desert</td><td colspan="2">nothing</td></tr>
      </tbody></table>
      <p>Paper, cloth and coin are <b>commodities</b>. Only cities make them, and they are what you spend on the city improvement tracks.</p>
      <h3>Setting up</h3>
      <p>Everyone places a settlement and a road, then in reverse order a <b>city</b> and a road. You start with one resource from each hex adjacent to your city. Follow the Distance Rule: no building may sit next to another.</p>
      <h3>What things cost</h3>
      <table class="rt"><tbody>
        <tr><td>Road</td><td>${cost(COST.road)}</td><td>Extends your network. 15 pieces.</td></tr>
        <tr><td>Settlement</td><td>${cost(COST.settlement)}</td><td>On your road, two edges from any building.</td></tr>
        <tr><td>City</td><td>${cost(COST.city)}</td><td>Replaces one of your settlements.</td></tr>
        <tr><td>City wall</td><td>${cost(COST.wall)}</td><td>Around a city: hold 2 more cards safely on a 7. Up to 3.</td></tr>
        <tr><td>Recruit a basic knight</td><td>${cost(COST.recruit)}</td><td>On an empty intersection connected to your road. Starts inactive.</td></tr>
        <tr><td>Promote a knight</td><td>${cost(COST.promote)}</td><td>Basic → Strong → Mighty. Once per knight per turn.</td></tr>
        <tr><td>Activate a knight</td><td>${cost(COST.activate)}</td><td>Makes an inactive knight active.</td></tr>
        <tr><td>City improvement <i>n</i></td><td><i>n</i> of that track's commodity</td><td>Needs at least one city.</td></tr>
      </tbody></table>`,

    turn: () => `
      <h3>1. Roll Dice phase</h3>
      <p>You may play Alchemy first. Then you roll three dice: a <b>red</b> die and a <b>yellow</b> die for production, and the <b>event die</b>. Resolve the event die first.</p>
      <ul>
        <li><b>Ship icon</b> (3 faces): move the barbarian ship one space along the barbarian track. When it reaches the last space, the barbarians attack.</li>
        <li><b>City improvement icon</b> (Science, Trade or Politics, 1 face each): if the number on the red die is in the range next to your cube on that track, draw a progress card from that deck. Level 1 draws on 1–2, level 5 on 1–6.</li>
      </ul>
      <h3>2. Production phase</h3>
      <p>Add the two production dice. Every hex with that number pays the buildings on its intersections, unless the robber is on it.</p>
      <p><b>On a 7</b> hexes produce nothing. Anyone holding more than 7 cards (plus 2 per city wall) returns half, rounded down, to the supply. Once the robber is on the board, you must also move it to a new hex and steal 1 random card from a player who has a building there.</p>
      <p>The robber does not activate until after the first barbarian attack. Until then a 7 only forces discards.</p>
      <h3>3. Action phase</h3>
      <p>In any order, as often as you can pay for it:</p>
      <ul>
        <li><b>Trade</b> with the supply or with other players.</li>
        <li><b>Build</b> roads, settlements, cities, city walls, and city improvements.</li>
        <li><b>Recruit, promote, and activate knights</b>.</li>
        <li><b>Take knight actions</b> with knights that were already active: move, displace, or chase away the robber. A knight becomes inactive after it acts.</li>
        <li><b>Play progress cards</b>, as many as you like (Alchemy only before the roll).</li>
      </ul>
      <h3>Trading</h3>
      <p>The supply swaps 4 matching cards for any 1. A 3:1 port improves every trade; a 2:1 port gives that rate on its resource. The merchant gives its holder 2:1 on its hex's resource, the Merchant Guild (Trade level 3) gives 2:1 on commodities, and Merchant Fleet gives 2:1 on one type for a turn. Resources and commodities can be traded for each other. Progress cards cannot be traded.</p>
      <h3>The Longest Route</h3>
      <p>The longest unbroken route of at least 5 roads is worth 2 points. Another player's building or knight on an intersection cuts a route in two there. If the holder is tied, they keep it; if their route is cut and others tie for longest, nobody holds it.</p>
      <h3>Winning</h3>
      <p>The moment you have 13 points on your own turn, you win. Points gained on someone else's turn count once your turn starts. With five or six players you can also win during your part as the second player.</p>`,

    knights: () => `
      <h3>Knights</h3>
      <p>You have six knight pieces: two basic knights (strength 1), two strong knights (2) and two mighty knights (3). You can only recruit basic knights; promotion replaces the piece with the next strength, so you need a spare piece of that strength. Mighty knights also need the Fortress (Politics level 3). Promotion keeps the same active or inactive status.</p>
      <p>A knight is either <b>inactive</b> or <b>active</b>. Only active knights count against the barbarians. Activating costs 1 wheat. You may not activate a knight and then take an action with it on the same turn.</p>
      <p>Knights stand on intersections connected to your roads (they ignore the Distance Rule). They block other players' roads and settlements there, and they cut other players' routes for the Longest Route.</p>
      <h3>Knight actions</h3>
      <p>A knight that is active at the beginning of your Action phase may do one of these, and then becomes inactive:</p>
      <ul>
        <li><b>Move</b> along your continuous routes to an empty intersection.</li>
        <li><b>Displace</b> a weaker knight of another player that you can reach along your roads. That player must then move their knight along their own routes, or return it to their supply if they cannot.</li>
        <li><b>Chase away the robber</b> from a hex the knight is adjacent to: move the robber and steal a card, as on a 7.</li>
      </ul>
      <p>You can activate a knight again after it acts (so it still counts against the barbarians), but a knight activated this turn cannot take an action until your next turn.</p>
      <h3>Barbarians attack</h3>
      <p>When the barbarian ship reaches the last space of the barbarian track, compare:</p>
      <ul>
        <li><b>Barbarians' strength</b> = the number of cities on the board, including metropolises.</li>
        <li><b>Defenders' strength</b> = the total strength of every active knight on the board.</li>
      </ul>
      <p><b>If the defenders' strength is greater than or equal to the barbarians' strength, the defenders are victorious.</b> The player who contributed the most active knight strength takes a VP token worth 1 VP. If two or more tie, each instead draws a progress card from the deck of their choice.</p>
      <p><b>If the barbarians' strength is greater, the barbarians are victorious</b> and pillage one or more cities. Among players who own a city that can be pillaged, whoever contributed the least active strength has a city reduced to a settlement; its city wall is also removed. Ties all lose one. Cities with a metropolis cannot be pillaged. If you have no settlement pieces left, turn the city on its side and upgrade it back to a city before upgrading any other settlement.</p>
      <p>Then the barbarians return home: the ship goes back to the start of the track, and every knight becomes inactive.</p>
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
          <li><b>Progress cards.</b> Each level widens the range of red-die values that draw you a card when that track's city improvement icon is rolled. The city improvement board prints the range on every space.</li>
          <li><b>Level 3</b> unlocks that track's permanent ability.</li>
          <li><b>Level 4</b>: the first player to get there takes that track's <b>metropolis</b> and places it on one of their cities: +2 VP, and that city cannot be pillaged.</li>
          <li><b>Level 5</b>: the first player to reach level 5 gains permanent control of that metropolis. Until then, another player who reaches level 5 first seizes it.</li>
        </ul>
        <p>Each metropolis needs its own city, so three metropolises need three cities.</p>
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
        <li>Add up the pips. An intersection touching 6, 9 and 4 is worth 5 + 4 + 3 = 12 pips; under 8 is thin.</li>
        <li>Put your <b>city</b> where it will make commodities: forest, pasture or mountains with good numbers. Commodities are the only way up the city improvement tracks.</li>
        <li>Make sure the pair of buildings covers <b>wheat and ore</b>. Cities cost 2 wheat + 3 ore, knights need ore and wool, and every knight needs a wheat to activate.</li>
        <li>Wood and brick matter early for roads and settlements, much less later. A port can stand in for a resource you lack.</li>
      </ul>
      <h3>The first barbarian attack</h3>
      <ul>
        <li>The barbarian ship needs 7 ship results and half of all rolls are ships, so the first attack lands around the 14th roll of the table: roughly your fourth turn at a four-player table, and fewer turns of your own with five or more.</li>
        <li>At the start there is one city per player and no knights. If nobody acts, everyone tied on zero loses their only city, and with it all commodity income.</li>
        <li>A basic knight (wool + ore) activated (wheat) before that attack is the single most important early purchase. You do not need to save the island: you only need not to be the weakest.</li>
        <li>Winning the defense is worth a VP token every time. Two basic knights active often does it early.</li>
      </ul>
      <h3>Mid game</h3>
      <ul>
        <li>Every new city raises the barbarians' strength by one. Count knights before upgrading.</li>
        <li>Knights go inactive after each attack. Keep a wheat or two in hand as the ship approaches.</li>
        <li>Pick one or two city improvement tracks that match the commodities you actually produce. Level 3 abilities are strong, and a metropolis is 2 VP plus a city that cannot be pillaged.</li>
        <li>The Merchant Guild (Trade 3) turns spare commodities into anything at 2:1. It is the best fix for an uneven economy.</li>
        <li>Over 7 cards before a likely 7? Spend, trade down, or build a city wall.</li>
        <li>Watch other players at level 4 holding a metropolis: beating them to level 5 swings 4 points.</li>
      </ul>
      <h3>Closing</h3>
      <ul>
        <li>Count where your last points come from: 4 cities (8) + 1 settlement (1) + a Metropolis (2) + a victory point token or two is a typical 13.</li>
        <li>The merchant and the Longest Route change hands. Do not count on them until the turn you win.</li>
        <li>Point the robber, Sabotage and Resource Monopoly at whoever is closest to 13, and stop trading with them.</li>
      </ul>
      <p class="muted">Stuck? The Hint button shows what the strongest bot would do in your position and why.</p>`,
  };

  PAGES.five = () => `
      <h3>Playing with five or six</h3>
      <p>Choose 5 or 6 in the New game dialog (or set the room to 5 or 6 players online) and the game is played with the extension: a bigger island, a bigger supply, and a second player who acts in every turn. Everything else, the 13 points to win, the pieces each player owns, the 54 progress cards and the barbarians, works as in a game for four.</p>
      <h3>The bigger island</h3>
      <p>Thirty hexes in rows of 3, 4, 5, 6, 5, 4 and 3: six forests, six pastures, six fields, five hills, five mountains and <b>two deserts</b>. There are 28 number discs (2 and 12 twice, every other number three times, 7 never), and <b>11 harbours</b>: five 3:1 harbours and six 2:1 harbours (two for wool, one each for wood, brick, wheat and ore). Everything about placing, producing and the robber is as on the small island. The robber still waits on a desert, and the first barbarian attack still sends it there.</p>
      <h3>What the extension adds</h3>
      <table class="rt"><tbody>
        <tr><td>Resource cards</td><td>24 of each kind in the supply (19 in a game for four)</td></tr>
        <tr><td>Commodity cards</td><td>18 each of paper, cloth and coin in the supply (12 for four)</td></tr>
        <tr><td>VP tokens</td><td>8 for the defenders of Catan (6 for four)</td></tr>
        <tr><td>Players</td><td>up to six colours: crimson, azure, ivory, onyx, violet and amber</td></tr>
        <tr><td>Progress cards</td><td>the same 54, 18 in each deck</td></tr>
      </tbody></table>
      <p>A bigger island has more cities, so the barbarians are stronger and the defenders need more knights to hold them off. Watch the strength figures in the Barbarians panel.</p>
      <h3>The paired players turn</h3>
      <p>With five or more players every turn is taken by two people. <b>Player 1</b> is the player whose turn it is and plays a completely normal turn: roll, produce, resolve the event die, trade with anyone, build, play progress cards. If player 1 reaches the target, the game ends and player 2 does not play.</p>
      <p>When player 1 ends the turn, <b>player 2</b>, the third player to their left (the fourth with seven or eight), takes an <b>action phase</b> of their own. The small <b>1</b> and <b>2</b> beside the names in the Standings show who is who; the banner and the log announce when player 2's part begins. Then the turn passes to the next player, who is player 1 in turn, with a new player 2 three seats on from them (four with seven or eight).</p>
      <p>In their part, player 2:</p>
      <ul>
        <li>does <b>not roll</b>, and nothing that happens before or because of the roll happens (no production, no event die; Alchemy cannot be played);</li>
        <li>may <b>trade with the supply</b>: the 4:1 rate, ports, the merchant, the Merchant Guild and Merchant Fleet, but <b>not with other players</b> (nobody can offer them a trade during their part either);</li>
        <li>may <b>build</b> anything: roads, settlements, cities, city walls and knights, and <b>build city improvements</b>;</li>
        <li>may <b>recruit, promote and activate knights</b>, and use knights that are already active when their part begins: move, displace a weaker knight, or chase away the robber;</li>
        <li>may <b>play any number of progress cards</b>, except Alchemy.</li>
        <li>can <b>win</b>: reaching the target during their part ends the game at once.</li>
      </ul>
      <p>As the second player you cannot use the Players tab of the trade dialog, and the roll button does not appear. Everything else works as in your own turn, and the button that finishes your part reads <b>End my part</b>. Cards you draw or buy in either role can be played in the other.</p>
      <h3>Playing with seven or eight</h3>
      <p>No 7–8 player extension has been published for this game, so the seven and eight player game here is <b>this project's own design</b>, made in the spirit of the 5–6 extension. Choose 7 or 8 in the New game dialog (or set the room to 7 or 8 players online). Every rule of the five and six player game above applies, the paired players turn included, with these changes:</p>
      <ul>
        <li><b>The huge island</b>: forty-four hexes in rows of 4, 5, 6, 7, 7, 6, 5 and 4: nine forests, nine pastures, eight fields, eight hills, eight mountains and <b>two deserts</b>. There are 42 number discs (2 and 12 three times, 3, 6, 8 and 11 four times, 4, 5, 9 and 10 five times), and <b>13 harbours</b>: six 3:1 harbours and seven 2:1 harbours (two for wool, two for wheat, one each for wood, brick and ore).</li>
        <li><b>Player 2 is the fourth player</b> to player 1's left, so the pair sits across the table from each other. The next turn's player 2 is again four seats on from the next player 1.</li>
        <li><b>A bigger supply</b>: 30 of each resource, 24 each of paper, cloth and coin, and <b>10 VP tokens</b> for the defenders of Catan.</li>
        <li>Two more colours, teal and rose, for eight in all.</li>
      </ul>
      <p>The 13 points to win, the pieces each player owns, the 54 progress cards and the barbarians (one strength per city on the board, against every active knight) are as in any other game.</p>`;

  R.html = (tab) => (PAGES[tab] || PAGES.basics)();
})(typeof globalThis !== 'undefined' ? globalThis : window);
