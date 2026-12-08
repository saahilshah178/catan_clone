/* Saltwind Isles — the in-game rulebook, strategy primer and scenario list. */
(function (root) {
  'use strict';
  const BH = root.BH, SF = root.SF;
  const Art = SF.Art;
  const R = (SF.Rules = {});
  const icon = Art.icon;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cost = (c) => {
    let s = '';
    for (const k of SF.RES) for (let i = 0; i < (c[k] || 0); i++) s += icon(k, 'sm');
    return `<span class="cost">${s}</span>`;
  };
  const L = () => SF.LIMITS || { roads: 15, ships: 15, settlements: 5, cities: 4 };

  R.TABS = [
    { id: 'basics', name: 'Basics' },
    { id: 'turn', name: 'Your turn' },
    { id: 'sea', name: 'Ships and the sea' },
    { id: 'cards', name: 'Development cards' },
    { id: 'six', name: 'Five to eight players' },
    { id: 'strategy', name: 'Strategy' },
    { id: 'scenarios', name: 'Scenarios' },
  ];

  const PAGES = {
    basics: () => `
      <h3>The goal</h3>
      <p>Be the first to reach the scenario's target, usually <b>12 to 14 victory points</b>, during your own turn. Points come from:</p>
      <table class="rt"><tbody>
        <tr><td>Settlement</td><td>1 point each (${L().settlements} pieces)</td></tr>
        <tr><td>City</td><td>2 points each (${L().cities} pieces)</td></tr>
        <tr><td>Island bonus</td><td>usually 2 points, each time you settle an island that is new to you</td></tr>
        <tr><td>Longest Route</td><td>2 points for the longest unbroken line of 5 or more roads and ships</td></tr>
        <tr><td>Largest Army</td><td>2 points for the first player to play 3 knights, until someone plays more</td></tr>
        <tr><td>Victory Point cards</td><td>1 point each, kept hidden until the end</td></tr>
      </tbody></table>
      <h3>The chart</h3>
      <p>The isles sit in an open sea. Every land hex carries a number disc; when the two dice add up to that number, each settlement on its corners earns 1 card and each city 2. The bars under a number show how often it comes up: 6 and 8 are best (5 rolls in 36), 2 and 12 worst (1 in 36).</p>
      <table class="rt"><thead><tr><th>Hex</th><th>Produces</th></tr></thead><tbody>
        <tr><td>Forest</td><td>${icon('wood', 'sm')} wood</td></tr>
        <tr><td>Hills</td><td>${icon('brick', 'sm')} brick</td></tr>
        <tr><td>Pasture</td><td>${icon('wool', 'sm')} wool</td></tr>
        <tr><td>Fields</td><td>${icon('wheat', 'sm')} wheat</td></tr>
        <tr><td>Mountains</td><td>${icon('ore', 'sm')} ore</td></tr>
        <tr><td>Gold field</td><td>${icon('gold', 'sm')} any resource you choose, taken from the supply</td></tr>
        <tr><td>Desert</td><td>nothing</td></tr>
        <tr><td>Sea</td><td>nothing, but ships sail along its edges</td></tr>
        <tr><td>Fog</td><td>unknown until someone builds next to it (some scenarios only)</td></tr>
      </tbody></table>
      <h3>Setting up</h3>
      <p>In turn, everyone places a settlement and then a road or a ship touching it. Then, in reverse order, everyone places a second settlement and a second road or ship. Your second settlement pays 1 card for each producing hex around it (a gold field lets you pick). In most scenarios the opening settlements must go on the <b>home island</b>; the islands you start on count as your home islands.</p>
      <p><b>Distance rule:</b> no settlement or city may stand on a corner next to another building, whoever owns it. Buildings go on corners that touch at least one land hex.</p>
      <h3>What things cost</h3>
      <table class="rt"><tbody>
        <tr><td>${icon('road', 'sm')} Road</td><td>${cost(SF.COST.road)}</td><td>Along an edge touching land. ${L().roads} pieces.</td></tr>
        <tr><td>${icon('ship', 'sm')} Ship</td><td>${cost(SF.COST.ship)}</td><td>Along an edge touching sea. ${L().ships} pieces.</td></tr>
        <tr><td>${icon('settlement', 'sm')} Settlement</td><td>${cost(SF.COST.settlement)}</td><td>On a corner your roads or ships reach.</td></tr>
        <tr><td>${icon('city', 'sm')} City</td><td>${cost(SF.COST.city)}</td><td>Replaces one of your settlements; the settlement returns to you.</td></tr>
        <tr><td>${icon('devcard', 'sm')} Development card</td><td>${cost(SF.COST.dev)}</td><td>Drawn from a face-down deck of 25 (34 with five or six players, 43 with seven or eight).</td></tr>
      </tbody></table>`,

    turn: () => `
      <h3>1. Roll</h3>
      <p>You may play one development card before rolling (a Knight, to chase the robber off your hex). Then roll both dice.</p>
      <h3>2. Production</h3>
      <p>Every land hex showing the total pays the buildings on its corners, unless the robber stands on it. A <b>gold field</b> pays any resource you like instead: 1 per settlement, 2 per city, chosen one by one from the supply.</p>
      <p>The supply holds 19 of each resource (24 with five or six players, 30 with seven or eight). If it cannot pay everyone their share of a resource, nobody gets that resource this roll, unless only one player is owed it; then they take what is left.</p>
      <h3>A roll of 7</h3>
      <ul>
        <li>Nothing is produced.</li>
        <li>Everyone holding more than 7 cards returns half of them, rounded down, to the supply.</li>
        <li>You then move <b>either the robber or the pirate</b>. The robber goes to any other land hex: it stops that hex producing, and you take 1 random card from a player with a building on its corners. The pirate goes to any other open sea hex: you take 1 random card from a player with a ship on one of its edges.</li>
      </ul>
      <h3>3. Trade and build</h3>
      <p>In any order, as often as you can pay:</p>
      <ul>
        <li><b>Trade</b> with the supply, with a port or with the other players.</li>
        <li><b>Build</b> roads, ships, settlements and cities, and buy development cards.</li>
        <li><b>Move one ship</b> (see Ships and the sea).</li>
        <li><b>Play one development card</b> if you did not play one before rolling.</li>
      </ul>
      <h3>Trading</h3>
      <p>The supply swaps 4 matching cards for any 1. A settlement or city on a <b>port</b> edge improves your rate: a 3:1 port for any resource, a 2:1 port for the resource shown on its sign. Ports sit on the coast, with a little pier reaching out into the water.</p>
      <p>On your turn you can also offer any trade to another player; they may accept or decline. The computer players sometimes make offers to you on their own turn too.</p>
      <h3>Winning</h3>
      <p>The moment you have the target number of points on your own turn, you win. Points you reach on someone else's turn count once your turn comes round. (With five to eight players you can also win in your part as the second player.)</p>`,

    sea: () => `
      <h3>Roads and ships</h3>
      <p>Roads run along edges that touch land. Ships sail along edges that touch sea, including the edges at the rim of the chart. A coastline edge, with land on one side and sea on the other, can take a road <i>or</i> a ship, never both.</p>
      <p>A new road must join one of your roads or buildings; a new ship must join one of your ships or buildings. Roads and ships only connect through your own settlement or city: to change from land to sea you need a coastal building where the two meet.</p>
      <p>A line of ships is a <b>shipping route</b>. Settlements may be founded at the end of a route on any coast it reaches, which is how you get to other islands.</p>
      <h3>Moving ships</h3>
      <p>Once per turn, after rolling, you may move one ship for free. Only a ship at the <b>open end</b> of a route can move: one of its two ends must have neither your building nor another of your ships. Lift it and place it on any edge where you could build a ship, but not where it just was. You cannot move a ship you built this turn, and a ship that has moved cannot move again the same turn. Ships between two of your buildings are permanent.</p>
      <h3>The pirate</h3>
      <p>The pirate ship sails the open sea. No one may build a ship on, move a ship from, or move a ship to any edge of the pirate's hex. It does not stop production. When you roll a 7 or play a Knight you may send the pirate instead of the robber, and steal from a player whose ship lies along the hex you chose.</p>
      <h3>Islands and the island bonus</h3>
      <p>Each group of touching land hexes is an island. The islands your opening settlements stand on are your home islands. The first time you found a settlement on any other island, you earn the <b>island bonus</b> (usually 2 points). You earn it once per island, but every player can earn it for the same island. A small <b>+2</b> flag on the chart marks the islands that would still pay you, and the build markers show <b>+2</b> where a settlement would claim one.</p>
      <h3>Fog</h3>
      <p>In the Sea of Mist the waters beyond the home island are hidden. A fog hex counts as sea until someone places a road or ship (built, free or moved) on an edge with a corner touching it. Then it is turned over: land, gold or open sea. Whoever reveals land takes 1 matching resource as a finder's reward (a gold field lets them choose); land gets the next number disc from the fog pile. New land joins any island it touches, or becomes an island of its own.</p>
      <h3>Gold fields</h3>
      <p>Gold fields never carry a 6 or an 8 on a fair chart. When one produces, you choose each resource from the supply, so it fills whatever gap your hand has.</p>`,

    cards: () => {
      let s = `<h3>Buying and playing</h3>
      <p>A development card costs ${cost(SF.COST.dev)}. Keep it hidden in your hand. You may play <b>one</b> card per turn, before or after rolling, but never a card you bought this same turn. Victory Point cards are never played: they count for you as soon as you draw them, hidden from the others.</p>
      <table class="rt"><thead><tr><th>Card</th><th>In the deck (5-6 players, 7-8)</th><th>What it does</th></tr></thead><tbody>`;
      for (const id of SF.DEV_IDS) {
        const C = SF.DEV[id];
        s += `<tr><td><b>${esc(C.name)}</b></td><td>${C.n} <span class="muted">(${SF.boxFor ? SF.boxFor(5).dev[id] + ', ' + SF.boxFor(7).dev[id] : C.n})</span></td><td>${esc(C.text)}</td></tr>`;
      }
      s += `</tbody></table>
      <h3>Special cards</h3>
      <div class="rule-track"><div><strong>Largest Army</strong> <span class="muted">2 points</span><p>The first player to have played 3 Knights takes it. Someone else takes it from them only by playing strictly more Knights.</p></div></div>
      <div class="rule-track"><div><strong>Longest Route</strong> <span class="muted">2 points</span><p>The first player with an unbroken line of at least 5 roads and ships takes it. A rival's building on a corner cuts a line there, and a road and a ship only count as one line where your own building joins them. Someone else takes it only with a strictly longer line. If the holder's line is cut and nobody is clearly longest, nobody holds it.</p></div></div>`;
      return s;
    },

    six: () => {
      let s = `<h3>What more players change</h3>
      <p>Choose <b>5 or 6 players</b> in the New game dialog (or in an online room's lobby) and the table plays by the game's 5–6 player extension, which changes it in three ways. <b>7 or 8 players</b> go one step further with a 7–8 box of this site's own design (no 7–8 extension is in print): bigger charts again, a bigger supply and deck, and the same paired turns.</p>
      <ul>
        <li><b>A bigger chart.</b> Every scenario is redrawn wider and deeper, still ringed by open water, with room for more ports (up to 11, or 13 with seven or eight).</li>
        <li><b>More in the box.</b> The supply holds 24 of each resource instead of 19, and the development deck has 34 cards instead of 25: six more Knights and one more each of Road Building, Invention and Monopoly. With seven or eight the supply holds 30 of each and the deck 43 cards: 26 Knights, 5 Victory Points and 4 each of Road Building, Invention and Monopoly. Each player still has the same pieces: ${L().roads} roads, ${L().ships} ships, ${L().settlements} settlements and ${L().cities} cities.</li>
        <li><b>Paired turns.</b> Every turn is shared by two players, as described below. The goal, the points and the scenario's island bonus stay the same.</li>
      </ul>
      <h3>The paired players turn</h3>
      <p>The player whose turn it is, <b>player 1</b>, takes a completely ordinary turn: roll, collect, trade with anyone, build, play a card. If they reach the target, the game ends on the spot.</p>
      <p>When player 1 ends their turn, <b>player 2</b> takes a turn part of their own. Player 2 is the player <b>third to the left</b> of player 1 (the <b>fourth</b> with seven or eight). In the standings a small <b>1</b> and <b>2</b> next to the names show who holds which role, and the banner tells you when the second part begins. Then play passes to the next player on the left, who is the new player 1, with a new player 2 three seats on (four with seven or eight).</p>
      <p>In their part, player 2:</p>
      <ul>
        <li>does <b>not roll</b>: nothing is produced and nothing happens "before the roll";</li>
        <li>may trade with the <b>supply and their ports</b>, but may not offer trades to other players or be offered any;</li>
        <li>may <b>build</b> anything: roads, <b>ships</b>, settlements and cities, and buy development cards, by the usual rules;</li>
        <li>may <b>move one ship</b> by the usual rules (a ship built in this part stays put);</li>
        <li>may play <b>one development card</b>, but not one bought in this same part. A card bought as player 2 can be played in your next turn or part;</li>
        <li><b>can win</b>: reaching the target ends the game at once.</li>
      </ul>
      <p>If you are player 2 the page works as in your own turn, with the roll button gone and the "Other players" trade tab greyed out. The End my part button hands the turn on.</p>
      <h3>How each chart grows</h3>`;
      const grow = {
        outer_isles: ['The home island swells to 30 hexes, with ten outer hexes in small isles across the strait, three of them gold.',
          'The home island is 44 hexes in rows of 4 to 7, with fourteen outer hexes across the strait: two 4-hex isles at one end, three 2-hex isles at the other, four gold fields among them.'],
        scattered: ['Six islands now, in two rows of three with open water between, each with every resource, so there is room for six starting positions. No gold and no desert: the robber starts on a 12.',
          'Eight islands in two rows of four, 44 land hexes, each island with every resource and one red number. Still no gold and no desert.'],
        mist: ['The mist bank is bigger: 25 hidden spaces around a 24-hex home island, with two lone gold fields beyond, more to discover and more reward for the finders.',
          'A 34-hex home island, 35 spaces of mist wrapped round it (half of them land, two of them gold) and the two lone gold fields in the far corners.'],
        random: ['Every game deals a fresh chart, now with 42 land hexes: a large home island and four to six outer isles, four of them with gold.',
          'A fresh chart of 58 land hexes: a home island of 34 to 36 hexes and six to eight outer isles, five of them with gold.'],
      };
      for (const sc of SF.SCENARIOS || []) {
        const g = grow[sc.id] || ['', ''];
        s += `<div class="rule-track"><div><strong>${esc(sc.name)}</strong><p><b>5–6:</b> ${g[0]}</p><p><b>7–8:</b> ${g[1]}</p></div></div>`;
      }
      return s;
    },

    strategy: () => `
      <h3>Opening</h3>
      <ul>
        <li><b>Count pips, then count variety.</b> Good openings total 9 or more pips across the two settlements and touch at least four different resources. Wood is doubly important here: roads <i>and</i> ships both need it.</li>
        <li><b>Point one opening at the sea.</b> A coastal second settlement with an opening ship is a head start towards the outer islands. Wool matters too: every ship costs one.</li>
        <li><b>Mind the ports.</b> A 2:1 port on a resource you will produce a lot of is a second income.</li>
      </ul>
      <h3>Going to sea</h3>
      <ul>
        <li><b>Island bonuses are the cheapest points on the chart.</b> A settlement on a new island is worth 3 points (1 for the settlement, 2 for the bonus). Two or three of them often decide the game.</li>
        <li><b>Plan the crossing.</b> Count the ships you need before you start: a four-ship crossing costs four wood and four wool before the settlement itself. Build ships in a burst once you can finish the route, so rivals cannot cut ahead.</li>
        <li><b>Move ships instead of building new ones.</b> After you settle the far shore, the ships behind you are fixed; but a probe that went the wrong way can be moved one edge a turn for free.</li>
        <li><b>Gold fields are flexible.</b> A gold field on a 5 or 9 is worth as much as two ordinary hexes when you are short of something specific.</li>
        <li><b>Fog is a gamble with a payout.</b> Every land hex you reveal pays you a card, and newly revealed islands are worth the bonus. Reveal in the direction you want to expand anyway.</li>
      </ul>
      <h3>The robber and the pirate</h3>
      <ul>
        <li>Put the robber on the hex that hurts the leader most, ideally one you do not touch.</li>
        <li>Send the pirate to sit across a rival's unfinished crossing: they cannot build or move ships along that hex until it leaves. Use Knights to keep it there.</li>
        <li>Your own long, thin shipping routes are pirate bait. Finish them and settle.</li>
      </ul>
      <h3>Building up</h3>
      <ul>
        <li>Cities double production and need wheat and ore: build them on your best numbers.</li>
        <li>Development cards are good value when you lack a clear build: Knights protect your hexes and build toward Largest Army, and Road Building can lay two ships for free.</li>
        <li>Keep 7 cards or fewer at the end of your turn when you can; a 7 takes half of a big hand.</li>
      </ul>
      <h3>Trading</h3>
      <ul>
        <li>The bots accept trades that help them and refuse to feed a leader. Offer a little more when you are behind.</li>
        <li>Ask the supply last; a 2:1 or 3:1 port is usually the better deal.</li>
      </ul>`,

    scenarios: () => {
      let s = `<p>Every scenario is its own chart. Unless you untick the shuffle options, land hexes, numbers and ports are dealt fresh each game, and "Keep the shuffle fair" keeps the deal balanced.</p>`;
      for (const sc of SF.SCENARIOS || []) {
        s += `<div class="rule-track"><div><strong>${esc(sc.name)}</strong> <span class="muted">${sc.target} points · island bonus +${sc.islandBonus} · ${sc.setup === 'home' ? 'opening settlements on the home island' : 'opening settlements anywhere'}</span><p>${esc(sc.blurb)}</p></div></div>`;
      }
      return s;
    },
  };

  R.html = (tab) => (PAGES[tab] || PAGES.basics)();
})(typeof globalThis !== 'undefined' ? globalThis : window);
