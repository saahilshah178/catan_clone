/* Oakhaven — the in-game rulebook (in our own words), an almanac of fine points, a strategy primer
 * and the dice odds. Structured like a printed rulebook: components, setup, the turn, special cases,
 * the end, then the reference sections. */
(function (root) {
  'use strict';
  const BH = root.BH, CL = root.CL;
  const Art = CL.Art;
  const R = (CL.Rules = {});
  const icon = Art.icon;
  const cost = (c) => {
    let s = '';
    for (const k of CL.RES) for (let i = 0; i < (c[k] || 0); i++) s += icon(k, 'sm');
    return `<span class="cost">${s}</span>`;
  };
  const L = CL.LIMITS, D = CL.DEV, C = CL.COST;

  R.TABS = [
    { id: 'basics', name: 'The game' },
    { id: 'setup', name: 'Setting up' },
    { id: 'turn', name: 'Your turn' },
    { id: 'robber', name: 'The 7 and the robber' },
    { id: 'cards', name: 'Development cards' },
    { id: 'end', name: 'Winning' },
    { id: 'fivesix', name: 'Five or six players' },
    { id: 'seveneight', name: 'Seven or eight players' },
    { id: 'almanac', name: 'Almanac' },
    { id: 'strategy', name: 'Strategy' },
    { id: 'odds', name: 'Dice odds' },
  ];

  const PAGES = {
    basics: () => `
      <p class="lede">Oakhaven is an island of forests, hills, pastures, fields and mountains, ringed by the sea. You and your rivals (three at a standard table, up to five with the extension on the <i>Five or six players</i> page, up to seven with this game's own box on the <i>Seven or eight players</i> page) settle it: you gather resources, build roads, settlements and cities, trade with one another and with the ports, and race to <b>${CL.TARGET} victory points</b>.</p>
      <h3>What is in the box</h3>
      <p>This is the standard box for three or four players. The <i>Five or six players</i> page lists what the extension adds, and the <i>Seven or eight players</i> page what Oakhaven's own 7–8 box adds on top.</p>
      <table class="rt"><tbody>
        <tr><td>Terrain hexes</td><td>19: 4 forest, 4 pasture, 4 fields, 3 hills, 3 mountains and 1 desert</td></tr>
        <tr><td>Sea frame</td><td>18 sea hexes around the island, with 9 ports on its coast: 4 general ports (3:1) and one 2:1 port for each resource</td></tr>
        <tr><td>Number discs</td><td>18, lettered A to R on the back: one 2, one 12, and two each of 3, 4, 5, 6, 8, 9, 10 and 11. There is no 7.</td></tr>
        <tr><td>Resource cards</td><td>95: 19 each of ${icon('wood', 'sm')} wood, ${icon('brick', 'sm')} brick, ${icon('wool', 'sm')} wool, ${icon('wheat', 'sm')} wheat and ${icon('ore', 'sm')} ore</td></tr>
        <tr><td>Development cards</td><td>25: ${D.knight.n} Knights, ${D.victory_point.n} Victory Points, and 6 progress cards (${D.road_building.n} Road Building, ${D.invention.n} Invention, ${D.monopoly.n} Monopoly)</td></tr>
        <tr><td>Special cards</td><td>2: Longest Route and Largest Army, worth 2 points each to whoever holds them</td></tr>
        <tr><td>Pieces per player</td><td>${L.settlements} settlements, ${L.cities} cities and ${L.roads} roads, plus a building costs card</td></tr>
        <tr><td>Also</td><td>2 dice (one red, one yellow) and the robber</td></tr>
      </tbody></table>
      <h3>Terrain and resources</h3>
      <table class="rt"><thead><tr><th>Terrain</th><th>Produces</th><th>Hexes</th></tr></thead><tbody>
        <tr><td>Forest</td><td>${icon('wood', 'sm')} wood</td><td>4</td></tr>
        <tr><td>Hills</td><td>${icon('brick', 'sm')} brick</td><td>3</td></tr>
        <tr><td>Pasture</td><td>${icon('wool', 'sm')} wool</td><td>4</td></tr>
        <tr><td>Fields</td><td>${icon('wheat', 'sm')} wheat</td><td>4</td></tr>
        <tr><td>Mountains</td><td>${icon('ore', 'sm')} ore</td><td>3</td></tr>
        <tr><td>Desert</td><td>nothing; the robber starts here</td><td>1</td></tr>
      </tbody></table>
      <h3>Where things go</h3>
      <ul>
        <li><b>Settlements and cities</b> stand on <b>intersections</b>, the corners where three hexes (or hexes and the sea) meet. A building touches up to three hexes and collects from all of them.</li>
        <li><b>Roads</b> run along <b>paths</b>, the edges between two hexes or between a hex and the sea. One road per path.</li>
        <li>Every land hex except the desert carries a number disc. When the dice add up to that number, the hex produces.</li>
      </ul>
      <h3>Victory points</h3>
      <table class="rt"><tbody>
        <tr><td>Settlement</td><td>1 point</td></tr>
        <tr><td>City</td><td>2 points</td></tr>
        <tr><td>Longest Route card</td><td>2 points</td></tr>
        <tr><td>Largest Army card</td><td>2 points</td></tr>
        <tr><td>Victory Point card</td><td>1 point, kept hidden</td></tr>
      </tbody></table>
      <p>Everyone starts with two settlements, so 2 points. The other ${CL.TARGET - 2} you have to earn.</p>`,

    setup: () => `
      <h3>Laying out the island</h3>
      <p>Oakhaven always uses the <b>variable set-up</b>: a fresh island each game. The New game dialog lets you choose how it is laid. (This page describes the standard island for three or four players; five or six play on a bigger one, described on the <i>Five or six players</i> page, and seven or eight on a bigger one still, on the <i>Seven or eight players</i> page.)</p>
      <ol class="rsteps">
        <li><b>Frame.</b> The 18 sea hexes form a ring around the island.</li>
        <li><b>Terrain.</b> The 19 terrain hexes are shuffled face down and laid in the middle: rows of 3, 4, 5, 4 and 3. (Untick <i>Shuffle the hexes</i> to always play on the same Oakhaven house island.)</li>
        <li><b>Ports.</b> The 9 port pieces are shuffled and placed on the 9 port spots of the frame. (Untick <i>Shuffle the ports</i> to keep them in a fixed order.)</li>
        <li><b>Number discs.</b> Either way the desert gets none, and the robber starts on the desert.
          <ul>
            <li><b>Spiral (the rulebook way):</b> start at any corner hex of the island and lay the discs in alphabetical order, A, B, C and so on, going counterclockwise round the outer ring, then on round the inner ring, ending in the centre. Skip the desert. The letters fix the order, so the island always gets a sensible spread of numbers.</li>
            <li><b>Random:</b> lay the discs in any order, but the red 6s and 8s must never sit on neighbouring hexes; swap discs until they do not.</li>
          </ul></li>
      </ol>
      <p>With <i>Keep the shuffle fair</i> on, Oakhaven also keeps any one terrain from clumping together, and (for random discs) avoids two equal numbers side by side and any corner worth more than 12 pips.</p>
      <h3>Who starts, and the turn order</h3>
      <p>Everyone rolls both dice. The highest roll starts, the next highest plays second, and so on down to the lowest; players who tie roll again among themselves for their places. (At a table the highest roller starts and play goes clockwise; here there are no chairs, so the dice seat everyone.) The roll-off is shown in the log and on the banner, and the Standings list the players in turn order.</p>
      <h3>The set-up phase: two rounds</h3>
      <ol class="rsteps">
        <li><b>Round one, in turn order.</b> Starting with the first player, everyone places one settlement on any free intersection and one road touching it.</li>
        <li><b>Round two, back the other way.</b> The player who went last in round one goes first, then the rest in reverse turn order, so the first player places last. Everyone places a second settlement and a road touching <i>that</i> settlement. It does not have to be near the first.</li>
        <li><b>Starting cards.</b> Your second settlement pays you straight away: 1 resource card for each land hex around it (none for the desert or the sea).</li>
      </ol>
      <p>The <b>distance rule</b> applies from the very first settlement: no settlement may stand on an intersection next to another settlement or city, yours included. Then the first player rolls the dice and the game begins.</p>`,

    turn: () => `
      <p>On your turn you do three things, in this order. The 2020 rulebook (and Oakhaven, by default) lets you mix the last two freely: see <i>Combined trade and build</i> in the Almanac.</p>
      <h3>1. Roll for production</h3>
      <p>Roll both dice. Every hex showing that number produces, for everyone: each settlement on its corners takes <b>1</b> card of that hex's resource and each city <b>2</b>. Two settlements on the same hex take 1 each. A hex with the robber on it produces nothing. On a <b>7</b>, nobody produces; see <i>The 7 and the robber</i>.</p>
      <p>Before you roll you may play one development card, such as a Knight to chase the robber off your hex.</p>
      <h3>2. Trade</h3>
      <ul>
        <li><b>With the other players (domestic trade).</b> Say what you want and what you will give; each player you ask accepts or declines, and if several accept you pick whom to trade with. To haggle, you (the player whose turn it is) make a new offer. Any number of cards on either side, as often as you like. Only the player whose turn it is trades: the others may not trade among themselves.</li>
        <li><b>With the supply (maritime trade).</b> Any time on your turn, hand the supply <b>4</b> cards of one kind for <b>1</b> card of your choice. A settlement or city on a <b>3:1 port</b> lets you trade 3 matching cards for 1; on a <b>2:1 port</b>, 2 cards of that port's resource for 1 card of any kind.</li>
        <li>You may not give cards away, trade development cards, or swap a card for the same kind (2 wool for 1 wool).</li>
      </ul>
      <h3>3. Build</h3>
      <table class="rt"><thead><tr><th>Build</th><th>Cost</th><th>Rules</th></tr></thead><tbody>
        <tr><td>${icon('road', 'sm')} Road</td><td>${cost(C.road)}</td><td>On a free path joined to one of your roads, settlements or cities. ${L.roads} per player.</td></tr>
        <tr><td>${icon('settlement', 'sm')} Settlement</td><td>${cost(C.settlement)}</td><td>1 point. On a free intersection reached by one of your roads, obeying the distance rule. ${L.settlements} per player.</td></tr>
        <tr><td>${icon('city', 'sm')} City</td><td>${cost(C.city)}</td><td>2 points. Replaces one of your settlements, which goes back to your supply. Produces double. ${L.cities} per player.</td></tr>
        <tr><td>${icon('devcard', 'sm')} Development card</td><td>${cost(C.dev)}</td><td>Draw the top card of the deck and keep it hidden. Once the deck is gone (25 cards, 34 with five or six players, 43 with seven or eight), no more can be bought.</td></tr>
      </tbody></table>
      <p>Build as much as you can pay for and have pieces for. Then end your turn; play passes to the next player in the turn order. (With five to eight players a second player takes a part of the turn first: see <i>Five or six players</i>.)</p>`,

    robber: () => `
      <h3>Rolling a 7</h3>
      <ol class="rsteps">
        <li><b>Nobody produces.</b></li>
        <li><b>Big hands are halved.</b> Everyone holding <b>more than 7</b> resource cards (8 or more) chooses half of them, rounded down, and returns them to the supply. With 9 cards you discard 4; with 7 you keep them all.</li>
        <li><b>You move the robber</b> to any other land hex, the desert included. It must move: it cannot stay where it is. From now on that hex produces nothing until the robber leaves.</li>
        <li><b>You rob.</b> Take 1 random card from the hand of a player who has a settlement or city on the robber's new hex. If two or more do, you choose whom. A player with no cards has nothing to take.</li>
      </ol>
      <h3>Knights</h3>
      <p>Playing a Knight card does steps 3 and 4 without the 7: you move the robber and rob someone beside it. Nobody discards. A Knight can be played before you roll, which is the way to free one of your hexes before the dice decide.</p>
      <h3>Who gets robbed in Oakhaven</h3>
      <p>The board lights up every hex the robber may go to; the label on each says whom you could rob there. If only one player can be robbed the card is taken at once; otherwise a dialog asks you to choose.</p>`,

    cards: () => `
      <p>A development card costs ${cost(C.dev)}. You draw blind from a shuffled deck (25 cards, 34 with five or six players, 43 with seven or eight) and keep the card hidden until you play it.</p>
      <h3>The three kinds</h3>
      <table class="rt"><thead><tr><th>Card</th><th>In the deck</th><th>What it does</th></tr></thead><tbody>
        <tr><td>${icon('army', 'sm')} Knight</td><td>${D.knight.n}</td><td>${D.knight.text}</td></tr>
        <tr><td>${icon('road', 'sm')} Road Building</td><td>${D.road_building.n}</td><td>${D.road_building.text}</td></tr>
        <tr><td>${icon('cards', 'sm')} Invention</td><td>${D.invention.n}</td><td>${D.invention.text}</td></tr>
        <tr><td>${icon('swap', 'sm')} Monopoly</td><td>${D.monopoly.n}</td><td>${D.monopoly.text}</td></tr>
        <tr><td>${icon('star', 'sm')} Victory Point</td><td>${D.victory_point.n}</td><td>${D.victory_point.text}</td></tr>
      </tbody></table>
      <h3>When you may play them</h3>
      <ul>
        <li><b>One per turn</b>: a single Knight or progress card, at any moment of your own turn, even before you roll. With five to eight players you may also play one in your part as the second player (a card bought in the one part can be played in the other).</li>
        <li><b>Not on the turn you bought it.</b> A card bought this turn waits until your next turn. (Oakhaven marks such cards <i>new</i>.)</li>
        <li><b>Victory Point cards are never "played".</b> They count for you from the moment you draw them, even on the turn you buy one, so a lucky draw can win the game on the spot. Keep them hidden: the others see only how many development cards you hold.</li>
        <li>Played Knights stay face up in front of you and count toward the Largest Army. Progress cards leave the game once played.</li>
      </ul>`,

    end: () => `
      <h3>Ending the game</h3>
      <p>The game ends the moment a player has <b>${CL.TARGET} or more victory points during their own turn</b>. That player wins. (With five to eight players, the second player's part of the turn counts as their own: they can win in it too.) If you reach ${CL.TARGET} on someone else's turn (say, by being handed the Longest Route when a rival breaks theirs) you must wait until your own turn comes round, and still have the points then.</p>
      <p>Hidden Victory Point cards count toward the ${CL.TARGET}: reveal them when you claim the win. Oakhaven declares the win for you and turns every hidden card face up on the final score sheet.</p>
      <h3>Longest Route</h3>
      <p>The first player to build an unbroken road of at least <b>5</b> segments takes the Longest Route card, worth 2 points. Branches do not count: only the longest single line. If someone else builds a strictly longer road, they take the card at once (a swing of 4 points). The fine print on ties and broken roads is in the Almanac.</p>
      <h3>Largest Army</h3>
      <p>The first player with <b>3</b> Knights face up in front of them takes the Largest Army card, worth 2 points. Whoever later has strictly more Knights played takes it over.</p>
      <h3>Changing the target</h3>
      <p>The standard game is played to 10 points. The New game dialog lets you play shorter or longer games.</p>`,

    fivesix: () => {
      const b5 = CL.boxFor(5), dv = b5.dev;
      const nDev = CL.DEV_IDS.reduce((n, id) => n + dv[id], 0);
      return `
      <p class="lede">With <b>five or six players</b> Oakhaven switches to a bigger island and a new turn shape. Everything else works as on the other pages. The New game dialog and the room lobby let you choose 4 to 8 players (seven or eight: see the next page).</p>
      <h3>The bigger island</h3>
      <p>The island grows from 19 to <b>30 terrain hexes</b>, laid in rows of 3, 4, 5, 6, 5, 4 and 3, inside a wider ring of <b>22 sea hexes</b>. The coast carries <b>11 ports</b> instead of 9.</p>
      <table class="rt"><tbody>
        <tr><td>Terrain hexes</td><td>30: 6 forest, 6 pasture, 6 fields, 5 hills, 5 mountains and <b>2 deserts</b>. The robber starts on one of them.</td></tr>
        <tr><td>Number discs</td><td>28, lettered A to Y and then Za, Zb and Zc: two 2s and two 12s, and three each of 3, 4, 5, 6, 8, 9, 10 and 11. Each desert goes without.</td></tr>
        <tr><td>Ports</td><td>11: 5 general ports (3:1) and six 2:1 ports (two for wool, one for each other resource)</td></tr>
        <tr><td>Resource cards</td><td>${b5.supply.wood} of each kind in the supply (5 more of each)</td></tr>
        <tr><td>Development cards</td><td>${nDev}: ${dv.knight} Knights, ${dv.victory_point} Victory Points, ${dv.road_building} Road Building, ${dv.invention} Invention and ${dv.monopoly} Monopoly</td></tr>
        <tr><td>Pieces</td><td>Unchanged for each player: ${L.settlements} settlements, ${L.cities} cities and ${L.roads} roads. There are two more colours, violet and amber.</td></tr>
      </tbody></table>
      <p>The discs are laid the same way as on the standard island: counterclockwise from a corner hex in towards the middle (or at random with the red 6s and 8s kept apart). Oakhaven deals the island for you; the preview in the New game dialog shows exactly the one you will play on.</p>
      <h3>The paired players turn</h3>
      <p>Every turn now has <b>two players</b>. The marker <b>1</b> in the standings is <b>player 1</b>, whose turn it is; the marker <b>2</b> is <b>player 2</b>, the third player after player 1 in the turn order (the fourth with seven or eight, see the next page).</p>
      <ol class="rsteps">
        <li><b>Player 1 takes a normal turn:</b> roll, collect, deal with a 7, trade with anyone, build, play a development card. If player 1 reaches ${CL.TARGET} points the game ends there and then, before player 2 acts.</li>
        <li><b>Then player 2 takes an action phase.</b> The banner and the log say when it starts. There is no roll and nothing happens that depends on a roll.</li>
        <li><b>Then the turn moves on:</b> the next player in the turn order becomes player 1, and the new player 2 is again three places after them (four with seven or eight).</li>
      </ol>
      <h3>What player 2 may do</h3>
      <ul>
        <li><b>Trade with the supply:</b> 4 for 1, or better with a port. The Trade dialog's Other players tab is switched off.</li>
        <li><b>Not trade with players:</b> player 2 makes no offers, and nobody offers them anything during their part.</li>
        <li><b>Build and buy</b> anything on the building costs card, by the usual rules: roads, settlements, cities and development cards.</li>
        <li><b>Play one development card</b>, but not one bought in the same part. A card bought in one part can be played in the other, as player 1 or as player 2 later on. The one-card limit applies to each part separately.</li>
        <li><b>Win.</b> If player 2 reaches ${CL.TARGET} points in their part, the game ends at once and they win.</li>
      </ul>
      <p>When you are player 2, the end button reads <b>End my part</b>, the Trade button opens the supply side only, and Hint and the keyboard shortcuts work as usual. A 7 is never rolled in this part, so nobody discards and the robber stays put unless you play a Knight.</p>`;
    },

    // No 7-8 extension is in print for this edition: this box is Oakhaven's own design (CL.HUGE).
    seveneight: () => {
      const b = CL.boxFor(7), dv = b.dev;
      const nDev = CL.DEV_IDS.reduce((n, id) => n + dv[id], 0);
      const count = (bag, k) => bag.filter((x) => x === k).length;
      const t = (k) => count(b.tiles, k), nm = (k) => count(b.numbers, k), pt = (k) => count(b.ports, k);
      return `
      <p class="lede">With <b>seven or eight players</b> Oakhaven plays on a huge island. There is no seven-and-eight extension in print for this edition, so this box is <b>Oakhaven's own design</b>, made in the spirit of the five-and-six one. Every rule of the <i>Five or six players</i> page still applies, the paired players turn above all; only the island, the supply, the deck and who is player 2 change. The New game dialog and the room lobby let you choose 7 or 8 players.</p>
      <h3>The huge island</h3>
      <p>The island grows to <b>${b.tiles.length} terrain hexes</b>, laid in rows of 4, 5, 6, 7, 7, 6, 5 and 4, inside a ring of <b>26 sea hexes</b>. The coast carries <b>${b.ports.length} ports</b>.</p>
      <table class="rt"><tbody>
        <tr><td>Terrain hexes</td><td>${b.tiles.length}: ${t('forest')} forest, ${t('pasture')} pasture, ${t('fields')} fields, ${t('hills')} hills, ${t('mountains')} mountains and <b>${t('desert')} deserts</b>. The robber starts on one of them.</td></tr>
        <tr><td>Number discs</td><td>${b.numbers.length}, lettered A to Y and then Za to Zq: ${nm(2)} 2s and ${nm(12)} 12s, ${nm(3)} each of 3, 6, 8 and 11, and ${nm(4)} each of 4, 5, 9 and 10, so the red numbers and the rare ones keep about the share they have in the smaller boxes.</td></tr>
        <tr><td>Ports</td><td>${b.ports.length}: ${pt('any')} general ports (3:1) and ${b.ports.length - pt('any')} 2:1 ports (two for wool, two for wheat, one for each other resource)</td></tr>
        <tr><td>Resource cards</td><td>${b.supply.wood} of each kind in the supply (6 more of each than with five or six)</td></tr>
        <tr><td>Development cards</td><td>${nDev}: ${dv.knight} Knights, ${dv.victory_point} Victory Points, ${dv.road_building} Road Building, ${dv.invention} Invention and ${dv.monopoly} Monopoly</td></tr>
        <tr><td>Pieces</td><td>Unchanged for each player: ${L.settlements} settlements, ${L.cities} cities and ${L.roads} roads. Two more colours join, teal and rose. Points to win stay at ${CL.TARGET}.</td></tr>
      </tbody></table>
      <p>The discs are laid as on the other islands: counterclockwise from a corner hex in towards the middle, skipping the deserts (or at random with the red 6s and 8s kept apart). The order of the letters was worked out for this box to keep the red 6s and 8s, equal numbers, and a 2 and a 12 apart when the deserts lie near the middle; with <i>Keep the shuffle fair</i> Oakhaven also picks a starting corner that keeps the reds apart on the island it deals.</p>
      <h3>Who is player 2</h3>
      <p>The turn has the same two parts as with five or six. With seven or eight at the table, <b>player 2 is the fourth player after player 1 in the turn order</b> rather than the third, so the second parts still spread round the longer table and nobody waits too long between turns.</p>`;
    },

    almanac: () => `
      <p class="lede">The fine points, alphabetically, for when a question comes up.</p>
      <dl class="alma">
        <dt>Supply shortage</dt><dd>If the supply cannot pay everyone the cards of one resource that a roll produced, <b>nobody</b> gets that resource this time. The exception: if only one player is owed it, that player takes whatever is left. Other resources from the same roll are paid as normal.</dd>
        <dt>Building limits</dt><dd>You can never have more than ${L.roads} roads, ${L.settlements} settlements and ${L.cities} cities on the board. When all 5 settlements are out you must upgrade one to a city before you can build another settlement. Roads and cities never leave the board.</dd>
        <dt>Coast</dt><dd>Hexes next to the sea frame are coast. You may build roads along the coast and settlements on coastal intersections; they touch fewer hexes, but ports are only on the coast.</dd>
        <dt>Combined trade and build</dt><dd>The rulebook teaches the turn as roll, trade, build, but recommends that experienced players mix trading and building in any order after the roll: build, trade, build again. You can even use a port on the turn you settle it. Oakhaven plays this way unless you tick <i>Strict turn order</i>, which ends trading for the turn once you build or buy.</dd>
        <dt>Desert</dt><dd>Produces nothing and has no number. The robber starts there and may be sent back there.</dd>
        <dt>Development cards</dt><dd>Cannot be traded or given away. You cannot buy one when the deck is empty.</dd>
        <dt>Distance rule</dt><dd>A settlement may only go on an intersection whose three neighbouring intersections are all empty, whoever owns the buildings. Roads do not block settlements.</dd>
        <dt>Ports</dt><dd>To use a port you need a settlement or city on one of the two intersections at its pier. A 2:1 port improves only its own resource: wool port, 2 wool for any 1 card; it does not give you 3:1 on anything else. You may trade 4 ore for 2 cards at an ore port, but 4 wool there still gets you only 1.</dd>
        <dt>Longest Route: breaking</dt><dd>A rival can cut your road by building a settlement on a free intersection along it. The road then counts as two separate pieces.</dd>
        <dt>Longest Route: ties</dt><dd>If your road is cut and you are still tied for the longest, you <b>keep</b> the card. If you no longer have the longest and two or more players tie for it, or nobody has 5 in a row any more, the card is set aside and nobody scores it until one player alone has the longest route of at least 5.</dd>
        <dt>Monopoly</dt><dd>The others must hand over every card of the named resource. A player with none gives nothing.</dd>
        <dt>Number discs</dt><dd>The dots under a number are its pips: how many of the 36 combinations of two dice make it. 6 and 8 (5 pips, printed red) come up most; 2 and 12 (1 pip) least.</dd>
        <dt>Robber</dt><dd>Moves only on a 7 or a Knight, and must move to a different hex. Settlements and cities on its hex produce nothing from that hex while it stands there. You may ask how many cards someone holds; Oakhaven shows hand sizes in the standings.</dd>
        <dt>Trade</dt><dd>Only on your own turn, after rolling, and only with the player whose turn it is: rivals never trade with each other. If you do not trade on your turn, nobody trades. No gifts, no development cards, no like for like. With five to eight players, the second player trades with the supply only, and nobody offers them a trade.</dd>
        <dt>Victory point cards</dt><dd>Keep them hidden until someone wins. Several unplayed cards sitting in front of a player for a long time are a clue.</dd>
        <dt>Winning</dt><dd>Only on your own turn (or, with five to eight players, your own part as the second player), at ${CL.TARGET} or more points, counting hidden Victory Point cards.</dd>
      </dl>`,

    strategy: () => `
      <h3>Opening placement</h3>
      <ul>
        <li><b>Count pips.</b> Add the dots on the discs around an intersection: 12 or more is a strong spot, under 8 a weak one. Oakhaven shows that number on every free corner while you place.</li>
        <li><b>Spread your numbers.</b> Two settlements on 6, 8 and 5 can go silent for several rolls. A mix of numbers produces more steadily than the same numbers twice.</li>
        <li><b>Brick and wood early.</b> Roads and settlements both need them, and the early game is all expansion. At least one opening should touch a good forest or hills hex, ideally both.</li>
        <li><b>Look ahead.</b> Leave yourself a free corner two paths away to build toward, and point your opening roads at it. Watch rivals' roads: being boxed in early is hard to recover from.</li>
        <li><b>The second settlement pays now.</b> It gives starting cards, so a spot on brick and wood lets you build a road at once.</li>
      </ul>
      <h3>Ports</h3>
      <ul>
        <li>A 2:1 port is worth having when you produce plenty of its resource: a wheat port next to two good fields turns every surplus wheat into anything you like.</li>
        <li>A 3:1 port helps everyone a little; it is a good second-settlement or third-settlement target when the inland spots are taken.</li>
      </ul>
      <h3>Building up</h3>
      <ul>
        <li><b>Cities win games.</b> With 5 settlements you top out at 5 points from buildings; cities double both points and production. Plan wheat and ore for the middle game.</li>
        <li><b>Buy development cards</b> when you have wool, wheat and ore to spare and no good build: Knights protect your hexes and build toward the Largest Army; a good share of the deck is hidden points.</li>
        <li><b>Longest Route</b> is easiest early, when roads are cheap and you are expanding anyway. Do not chase it late with roads that reach nothing.</li>
      </ul>
      <h3>The robber</h3>
      <ul>
        <li>Put it on the hex that costs the leader most, ideally a 6 or 8 you do not touch yourself, and rob the player with the most cards.</li>
        <li>Keep your hand at 7 or fewer at the end of your turn when you can: spend or trade rather than risk losing half on a 7.</li>
        <li>A Knight before your roll clears the robber from your own best hex.</li>
      </ul>
      <h3>Trading</h3>
      <ul>
        <li>Trade with players who are behind; be stingy with the leader. The bots think the same way about you.</li>
        <li>Ask everyone at once, then pick whom to trade with. If nobody accepts, try a new offer: a decline tells you what the other players do not want to part with.</li>
        <li>A 1-for-1 trade with a rival is far better than 4-for-1 with the supply. Try the table first, then your ports, then the supply.</li>
        <li>Count what rivals collect (the log shows every roll): before a Monopoly, name the resource the others have been hoarding.</li>
      </ul>`,

    odds: () => {
      let rows = '';
      for (let n = 2; n <= 12; n++) {
        const ways = 6 - Math.abs(7 - n);
        const p = ways / 36;
        const round = 1 - Math.pow(1 - p, 4);
        rows += `<tr class="${n === 6 || n === 8 ? 'hot' : n === 7 ? 'seven' : ''}"><td class="num"><b>${n}</b></td><td class="num">${ways}</td><td class="num">${(p * 100).toFixed(1)}%</td>` +
          `<td>${n === 7 ? 'no disc: the robber' : '<span class="pipdots">' + '●'.repeat(BH.PIPS[n]) + '</span>'}</td><td class="num">${(36 / ways).toFixed(1)}</td><td class="num">${Math.round(round * 100)}%</td></tr>`;
      }
      return `
      <p>Two dice make 36 equally likely combinations. A total's <b>pips</b> (the dots on its disc) are how many of them make it.</p>
      <div class="tablewrap"><table class="rt odds"><thead><tr><th class="num">Total</th><th class="num">Ways</th><th class="num">Chance</th><th>Pips</th><th class="num">Once every … rolls</th><th class="num">In a round of 4 rolls</th></tr></thead><tbody>${rows}</tbody></table></div>
      <h3>Reading the board with pips</h3>
      <ul>
        <li>A settlement collects on average its intersection's pips divided by 36 cards per roll: a 12-pip corner earns about one card every three rolls, a city there twice that.</li>
        <li>With four players, one round is four rolls (six with six players, eight with eight). Across a whole game of 60 to 80 rolls, a 6 shows up about 10 times, a 2 about twice.</li>
        <li>The 7 is the single most common total (1 roll in 6), which is why holding more than 7 cards is risky.</li>
        <li>Luck evens out slowly: the dice tray's histogram shows how this game's rolls compare with the odds.</li>
      </ul>`;
    },
  };

  R.html = (tab) => (PAGES[tab] || PAGES.basics)();
  R.text = () => R.TABS.map((t) => PAGES[t.id]()).join('\n');
})(typeof globalThis !== 'undefined' ? globalThis : window);
