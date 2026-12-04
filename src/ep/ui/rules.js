/* Corsair Reach — the in-game rulebook, strategy primer and almanac.
 * EP.Rules.TABS: [{id, name}]; EP.Rules.html(tabId) -> HTML for that page (the app shows it in a dialog,
 * the same way Saltwind Isles shows SF.Rules). Every rule here follows src/ep/SPEC.md. */
(function (root) {
  'use strict';
  const EP = root.EP;
  const Art = EP.Art;
  const R = (EP.Rules = {});
  const icon = Art.icon;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cost = (c) => {
    let s = '';
    for (const k of EP.RES) for (let i = 0; i < (c[k] || 0); i++) s += icon(k, 'sm');
    return `<span class="cost">${s}</span>`;
  };
  const L = () => EP.LIMITS;
  const C = () => EP.COST;
  const T = () => EP.TARGET || 17;
  const vpList = (m) => EP.MISSIONS[m].vp.slice(1).join(', ');
  const count = (list) => {
    const n = {};
    for (const t of list) n[t] = (n[t] || 0) + 1;
    return n;
  };
  const TNAME = {
    hills: ['hills', 'hills'], forest: ['forest', 'forests'], pasture: ['pasture', 'pastures'], fields: ['fields', 'fields'],
    mountains: ['mountains', 'mountains'], sea: ['open sea', 'open sea'], gold: ['gold field', 'gold fields'],
    fish: ['fish shoal', 'fish shoals'], spice: ['spice farm', 'spice farms'],
  };
  const regionList = (id) => {
    const n = count(EP.REGIONS[id].tiles);
    return Object.keys(n).map((t) => n[t] + ' ' + (TNAME[t] ? TNAME[t][n[t] > 1 ? 1 : 0] : t)).join(', ');
  };

  R.TABS = [
    { id: 'basics', name: 'The game' },
    { id: 'setup', name: 'Setting up' },
    { id: 'turn', name: 'Your turn' },
    { id: 'sea', name: 'Ships and the sea' },
    { id: 'missions', name: 'Missions' },
    { id: 'farms', name: 'Spice farms' },
    { id: 'five', name: 'Five or six' },
    { id: 'seven', name: 'Seven or eight' },
    { id: 'strategy', name: 'Strategy' },
    { id: 'almanac', name: 'Almanac' },
  ];
  // the extension's box (5-6 players), with the 3-4 box as a fallback; this game's own 7-8 box
  const BIG = () => (EP.boxFor ? EP.boxFor(6) : null);
  const HUGE = () => (EP.boxFor && EP.HUGE ? EP.boxFor(8) : null);
  const tileList = (tiles) => {
    const n = count(tiles);
    return Object.keys(n).map((t) => n[t] + ' ' + (TNAME[t] ? TNAME[t][n[t] > 1 ? 1 : 0] : t)).join(', ');
  };

  const PAGES = {
    basics: () => `
      <h3>The goal</h3>
      <p>Explore the unknown waters east of your island, fish for the Council, bring it spices and drive the pirates out of their lairs. The first player to have <b>${T()} victory points during their own turn</b> wins. Points come from:</p>
      <table class="rt"><tbody>
        <tr><td>${icon('settlement', 'sm')} Settlement</td><td>1 point each</td></tr>
        <tr><td>${icon('harbor', 'sm')} Harbor settlement</td><td>2 points each</td></tr>
        <tr><td>${icon('lair', 'sm')} Pirate Lairs track</td><td>up to 3 points, by the space your marker stands on</td></tr>
        <tr><td>${icon('fish', 'sm')} Fish for the Council track</td><td>up to 3 points</td></tr>
        <tr><td>${icon('spice', 'sm')} Spices for the Council track</td><td>up to 3 points</td></tr>
        <tr><td>${icon('star', 'sm')} Bonus tiles</td><td>1 point each: Greatest Pirate Scourge, Best Fisher and Greatest Spice Merchant go to whoever is furthest along each track</td></tr>
      </tbody></table>
      <p>Everything is public: there are no hidden cards that score. There are no cities, no development cards and no robber in this game.</p>
      <h3>The chart</h3>
      <p>With three or four players the chart is seven rows of hexes inside a sea frame (with five or six it grows to nine rows, with seven or eight to eleven: see <b>Five or six</b> and <b>Seven or eight</b>). In the west lies the <b>starting island</b>, 15 land hexes with their number discs (the pasture at its western tip is printed on the frame and always carries a 6). Just east of it is the <b>Council Isle</b>, where fish and spices are delivered at its two anchors, on its top and bottom corners. Beyond a strait of open sea lie two unexplored regions: <b>Parrot hexes</b> in the north-east (green outline) and <b>Goose hexes</b> in the south-east (orange outline), separated by a channel of open sea. Their hexes are face down until a ship discovers them. The channel's last sea hex, at the chart's eastern tip, is printed on the frame: ships sail its edges, but no pirate ship may be placed on the frame.</p>
      <p>The three mission tracks are printed on the frame, each with its bonus tile beside the last space.</p>
      <table class="rt"><thead><tr><th>Hex</th><th>What it does</th></tr></thead><tbody>
        <tr><td>Forest, hills, pasture, fields, mountains</td><td>${icon('wood', 'sm')}${icon('brick', 'sm')}${icon('wool', 'sm')}${icon('wheat', 'sm')}${icon('ore', 'sm')} 1 card per settlement or harbor settlement beside it when its number is rolled (harbor settlements are not doubled)</td></tr>
        <tr><td>Gold field</td><td>${icon('lair', 'sm')} holds a pirate lair when discovered. Once 3 crews capture it, it gets a number and pays ${icon('gold', 'sm')} 2 gold per building beside it</td></tr>
        <tr><td>Spice farm</td><td>${icon('spice', 'sm')} holds spice sacks for the Council, and gives a special ability to every player who lands a crew there</td></tr>
        <tr><td>Fish shoal</td><td>${icon('fish', 'sm')} sea with a die number: a fish haul appears on it when the fish roll matches</td></tr>
        <tr><td>Open sea</td><td>ships sail along its edges; the pirate ship anchors on it (but never on the sea printed on the frame)</td></tr>
        <tr><td>Council Isle</td><td>${icon('council', 'sm')} neither land nor sea: no buildings, no production. Deliveries only, at its anchors</td></tr>
      </tbody></table>
      <h3>Components (three or four players)</h3>
      <table class="rt"><tbody>
        <tr><td>Starting island</td><td>14 land hexes (2 hills, 4 forests, 3 pastures, 2 fields, 3 mountains) plus the frame pasture, and their 15 number discs</td></tr>
        <tr><td>Open sea</td><td>23 sea hexes, 1 more printed on the frame at the eastern tip, and the Council Isle</td></tr>
        <tr><td>Parrot hexes</td><td>16 face-down hexes: ${esc(regionList('parrot'))}; number discs ${EP.REGIONS.parrot.discs.join(', ')}; shoals ${EP.REGIONS.parrot.shoals.join(', ')}</td></tr>
        <tr><td>Goose hexes</td><td>16 face-down hexes: ${esc(regionList('goose'))}; number discs ${EP.REGIONS.goose.discs.join(', ')}; shoals ${EP.REGIONS.goose.shoals.join(', ')}</td></tr>
        <tr><td>Pirate lairs</td><td>${EP.LAIR_NUMBERS.length} lair tokens, each hiding a number for its gold field</td></tr>
        <tr><td>Supply</td><td>19 cards of each resource, ${EP.FISH_HAULS} fish hauls, ${EP.SPICE_SACKS} spice sacks, gold coins (worth 1 and 3; the gold never runs out), 3 bonus tiles, 2 dice</td></tr>
        <tr><td>Each player</td><td>${L().roads} roads, ${L().settlements} settlements, ${L().harbors} harbor settlements, ${L().ships} ships, ${L().settlers} settlers, ${L().crews} crews, 1 pirate ship and 3 mission markers</td></tr>
      </tbody></table>
      <p><b>Gold</b> is money, not a resource card: it never counts towards your hand size, it can't be stolen while you hold resource cards, and it is never discarded.</p>`,

    setup: () => `
      <h3>Before the first turn</h3>
      <ol>
        <li>Everyone takes <b>${EP.START_GOLD} gold</b>. The seating order is random; the log says who starts.</li>
        <li><b>Round 1</b>, in turn order: place a <b>harbor settlement</b> on a <b>starting harbor spot</b>. These are the corners of the starting island that touch the strait: its east coast (the west coast touches only the frame). The chart marks them with little anchors while you set up.</li>
        <li><b>Round 2</b>, in reverse order (the last player first): place a <b>settlement</b> on any corner of the starting island.</li>
        <li><b>Round 3</b>, in turn order: place a <b>road</b> touching that settlement, then a <b>ship carrying a settler</b> on an empty sea edge touching your harbor settlement.</li>
        <li>Everyone takes 1 resource card for each hex touching their settlement (the harbor settlement pays nothing now).</li>
        <li>The first player starts the game.</li>
      </ol>
      <p><b>Distance rule:</b> no settlement or harbor settlement may stand on a corner next to another building, whoever owns it. It applies in setup and all game long.</p>`,

    turn: () => `
      <p>Each turn has three phases, in this order: <b>production</b>, <b>action</b>, <b>movement</b>.</p>
      <h3>1. Production</h3>
      <p>Roll both dice.</p>
      <ul>
        <li>Every hex with that number produces: 1 resource card for each settlement <i>or</i> harbor settlement beside it. A captured gold field pays 2 gold for each building beside it instead.</li>
        <li>The supply holds 19 of each resource (24 with five or six players, 30 with seven or eight). If it cannot pay everyone their share of a resource, nobody gets that resource this roll, unless only one player is owed it; they take what is left.</li>
        <li><b>Gold for the unlucky:</b> then every player who received nothing from a producing hex this roll takes 1 gold. A captured gold field is a producing hex: a player who took gold from one gets no extra gold.</li>
      </ul>
      <h3>A roll of 7</h3>
      <ul>
        <li>Nothing is produced, and nobody takes the 1 gold.</li>
        <li>Everyone with more than 7 resource cards discards half of them, rounded down. Gold is never discarded.</li>
        <li>Then you <b>activate your pirate ship</b>. If another player's pirate ship is on the chart, it goes back to its owner. Place your pirate ship on any explored sea or fish hex that is not next to the starting island, not printed on the frame, and not the hex where the pirate ship stood. If it lands on a shoal with a fish haul, the haul goes back to the supply.</li>
        <li>Steal 1 random resource card from an opponent with a ship on an edge of that hex (you choose if there are several). If they have no resource cards, take 1 gold from them instead. Players with neither can't be chosen.</li>
        <li>Only one pirate ship is ever on the chart, and its owner never pays it tribute.</li>
      </ul>
      <h3>2. Action</h3>
      <p>In any order and as often as you can pay (unless a limit is given):</p>
      <ul>
        <li><b>Trade with players.</b> Offer any mix of resource cards and gold to one opponent or to everyone; they may accept or decline. An offer to everyone goes round the table clockwise, and the first player to accept makes the trade. Only the active player trades: opponents never trade with each other.</li>
        <li><b>Trade with the supply, 3:1.</b> Give 3 cards of one resource, take 1 card of another resource <i>or</i> 1 gold.</li>
        <li><b>Buy with gold.</b> Pay 2 gold for 1 resource card of your choice, at most <b>twice</b> per turn.</li>
        <li><b>Fast Gold</b> (only with your crew on a Fast Gold spice farm): trade 1 resource card for 1 gold, once per turn (twice with crews on both Fast Gold farms).</li>
        <li><b>Build</b> (see below).</li>
      </ul>
      <p>When you are done, end the action phase and go on to movement. You can't go back.</p>
      <h3>Building</h3>
      <table class="rt"><thead><tr><th>Piece</th><th>Cost</th><th>Where</th></tr></thead><tbody>
        <tr><td>${icon('road', 'sm')} Road</td><td>${cost(C().road)}</td><td>On an edge of explored land touching your road, settlement or harbor settlement, not through an opponent's building. ${L().roads} pieces.</td></tr>
        <tr><td>${icon('settlement', 'sm')} Settlement</td><td>${cost(C().settlement)}</td><td>At the end of your road, keeping the distance rule. 1 point. ${L().settlements} pieces.</td></tr>
        <tr><td>${icon('harbor', 'sm')} Harbor settlement</td><td>${cost(C().harbor)}</td><td>Replaces one of your <b>coastal</b> settlements (one touching explored sea or a fish shoal); the settlement goes back to your supply. 2 points. ${L().harbors} pieces. Its quay holds 1 large piece (settler, fish haul) or 2 small ones (crews, spice sacks).</td></tr>
        <tr><td>${icon('ship', 'sm')} Ship</td><td>${cost(C().ship)}</td><td>On an <b>empty</b> sea edge (no ship on it) touching one of your harbor settlements. ${L().ships} pieces: with none left, you may scrap one of your ships on the chart (it and its cargo go back to the supply) and build the new one. Building a ship never costs tribute. A ship built on an edge that discovers new waters does not sail this turn.</td></tr>
        <tr><td>${icon('settler', 'sm')} Settler</td><td>${cost(C().settler)}</td><td>Onto an empty harbor settlement of yours, or onto an empty ship of yours touching one of your harbor settlements. ${L().settlers} pieces.</td></tr>
        <tr><td>${icon('crew', 'sm')} Crew</td><td>${cost(C().crew)}</td><td>Onto a free slot of one of your harbor settlements, or of one of your ships touching one of your harbor settlements. ${L().crews} pieces; crews on lairs and farms still count against the ${L().crews} until they come back.</td></tr>
      </tbody></table>
      <p><b>Holds.</b> A ship has room for <b>1 large piece</b> (a settler or a fish haul) <b>or 2 small pieces</b> (crews, spice sacks). A harbor settlement holds the same: new settlers and crews arrive there, and ships may unload any piece onto it. If there is no room anywhere for a new settler or crew, you may first send one piece in such a place back to your supply (a fish haul or spice sack goes back to the general supply, not to its shoal or farm).</p>
      <p><b>Where you can't build.</b> A road or settlement needs every hex at its edge or corner explored, at least one of them land, and none of them a gold field whose lair is not yet captured or a spice farm without your crew on it. Edges and corners on the border of unexplored waters stay empty until it is explored.</p>
      <h3>3. Movement</h3>
      <p>Sail your ships, explore, load and unload, chase the pirate and roll for fish: see <b>Ships and the sea</b>. Then end your turn. Lairs captured during your turn are resolved (see <b>Missions</b>), and play passes to the left. With five or more players, the third player to your left (the fourth with seven or eight) first takes their part as player 2 (see <b>Five or six</b>).</p>
      <h3>Winning</h3>
      <p>You win the moment you have ${T()} or more points during your own turn (or, with five to eight players, during your part as player 2): this is checked after everything you do, and at the start of your turn or part. Points reached on someone else's turn count once your turn comes round.</p>`,

    sea: () => `
      <h3>Movement points</h3>
      <p>In the movement phase each of your ships has <b>${EP.SHIP_MP} movement points</b>. Pay ${cost(C().extra_move)} for a ship, before or while it moves, and it has <b>${EP.SHIP_MP_PAID}</b> this turn. Each Swift Voyage farm with your crew on it adds 1 more to every ship (+2 with both). A farm's ability works the moment your crew lands there: land a crew on a Swift Voyage farm and every one of your ships that may still move this turn gets its extra point at once.</p>
      <h3>Sailing</h3>
      <ul>
        <li>A ship moves from edge to edge; each step to a neighbouring edge costs 1 point. It may only use edges that touch at least one explored sea hex or fish shoal (the edges at the rim of the chart count, and so do the Council Isle's edges, except the one it shares with the starting island, which touches no sea).</li>
        <li>Ships may sail past any number of ships, but may only <b>stop</b> on an edge holding at most 1 other ship: two ships share an edge side by side. (New ships are always built on an empty edge.)</li>
        <li>Move one ship at a time. Once you start moving a different ship, the earlier ones may not move again this turn.</li>
      </ul>
      <h3>Exploring</h3>
      <p>Whenever one of your ships reaches an edge with an end on a corner of an unexplored hex, <b>every</b> unexplored hex at its two ends is turned over at once, and that ship's movement ends for this turn. A ship built on such an edge explores too, and so it does not sail in this turn's movement phase (a ship placed while setting up explores as well, and sails normally from your first turn). For each hex you discover:</p>
      <ul>
        <li>You take 1 matching resource card, or <b>2 gold</b> if it produces no resource (gold field, spice farm, fish shoal, open sea) or the supply has run out of that resource.</li>
        <li>A land hex takes the next number disc from its region's stack.</li>
        <li>A gold field gets a face-down <b>pirate lair</b>: nothing may be built there until it is captured.</li>
        <li>A spice farm gets 1 spice sack for each player in the game.</li>
        <li>A fish shoal shows its die number; a haul only arrives with a fish roll.</li>
      </ul>
      <h3>Tribute</h3>
      <p>Another player's pirate ship demands tribute: whenever one of your ships moves onto, off or along any edge of the hex where it lies, that ship pays <b>1 gold</b> to the supply, once per ship per turn. Without the gold, that move is not allowed. You never pay tribute to your own pirate ship.</p>
      <h3>Chasing the pirate</h3>
      <p>A <b>battle-ready</b> ship (it has not moved and has not tried yet this turn, and one of its ends is on a corner of the pirate's hex) may attack an opponent's pirate ship: roll 1 die. A <b>6</b> chases it away, and so does the number of each Pirate Bonus farm where you have a crew (5 in Parrot hexes, 4 in Goose hexes). If you succeed, activate your pirate ship as on a 7: theirs goes home, yours is placed on another legal hex, and you steal. The ship may still move afterwards (paying tribute as usual if the pirate stayed).</p>
      <h3>Loading and unloading</h3>
      <p>Free, at any time in your movement phase, even halfway through a ship's move:</p>
      <ul>
        <li><b>Harbor ↔ ship:</b> load, unload or swap pieces between one of your harbor settlements and your ship on an edge touching it, any way that fits both holds. Fish hauls and spice sacks may wait on a harbor settlement, but they are only delivered from a ship at an anchor.</li>
        <li><b>Crew → pirate lair:</b> land a crew on an uncaptured lair at an end of the ship's edge, until the lair holds 3 crews in all (anyone's).</li>
        <li><b>Crew → spice farm:</b> land one crew on a spice farm, once per player per farm. It stays for the rest of the game: you gain the farm's ability, and you may now build roads and settlements touching it.</li>
        <li><b>Spice sack ← spice farm:</b> load 1 sack from a farm where your crew stands, once per farm.</li>
        <li><b>Fish haul ← fish shoal:</b> load a haul lying on a shoal at an end of the ship's edge (a large piece).</li>
        <li><b>Crews ← captured lair:</b> take your own crews back on board from a captured lair.</li>
        <li><b>Deliver:</b> when one end of the ship's edge is an anchor of the Council Isle, unload fish hauls and spice sacks. Each goes back to the supply and moves your marker 1 space on its track.</li>
        <li><b>Settle:</b> a ship carrying a settler, with an end on a corner where a settlement could stand (explored land, the distance rule; no road needed), founds a settlement there. The ship and the settler go back to your supply.</li>
      </ul>
      <h3>The fish roll</h3>
      <p>Once per movement phase, before or after moving a ship (not in the middle of its move: rolling while a ship is under way ends that ship's movement for the turn), you may roll 1 die. If an explored shoal shows that number, has no fish haul and no pirate, and the supply still has a haul, a fish haul is placed there (with seven or eight players two shoals can show the same number: each of them gets a haul, while the supply lasts).</p>`,

    missions: () => `
      <p>Three tracks run round the frame. Every marker starts on the anchor space before space 1. Moving past the last space keeps you on it. The number by your space is what that track is worth to you; a 1 VP bonus tile sits beside the last space of each.</p>
      <div class="rule-track" style="--tc:#8a2b3a">${icon('lair', '')}<div><strong>Pirate Lairs</strong> <span class="muted">7 spaces: ${vpList('lairs')} points · bonus tile: Greatest Pirate Scourge</span>
        <p>Every gold field you discover holds a lair. Ferry crews to it: when the <b>third</b> crew lands (any mix of players), the lair is captured. At the end of that turn, going clockwise from the active player, each player with a crew there takes <b>2 gold</b> and moves <b>1 space</b>. Then each of them rolls 1 die and adds their number of crews there: the highest is the <b>hero of the battle</b> (a tie goes to whoever has more crews there; if still tied, they roll again). The hero moves 1 more space and sends 1 of their crews there back to their supply. The lair token is turned over: the gold field gets its number, produces from now on, and may be built on. Crews left on a captured lair can be taken back aboard by their owner's ships.</p></div></div>
      <div class="rule-track" style="--tc:#1d4e63">${icon('fish', '')}<div><strong>Fish for the Council</strong> <span class="muted">7 spaces: ${vpList('fish')} points · bonus tile: Best Fisher</span>
        <p>Roll for fish in your movement phase to fill the shoals, load a haul onto a ship beside its shoal (it fills the whole hold), and sail it to an anchor of the Council Isle. Each haul delivered moves you 1 space.</p></div></div>
      <div class="rule-track" style="--tc:#7a3b1c">${icon('spice', '')}<div><strong>Spices for the Council</strong> <span class="muted">6 spaces: ${vpList('spice')} points · bonus tile: Greatest Spice Merchant</span>
        <p>Land a crew on a spice farm, then load the one sack that farm gives you, and deliver it at an anchor of the Council Isle. Each sack delivered moves you 1 space. A ship carries 2 sacks, or a sack and a crew.</p></div></div>
      <h3>Bonus tiles</h3>
      <p>Each track's bonus tile, worth 1 point, belongs to the player furthest along it (at least on space 1). On a tie, whoever reached that space first keeps it. It moves at once when someone pulls ahead.</p>
      <h3>Adding it up</h3>
      <p>Points = settlements × 1 + harbor settlements × 2 + your three track values + bonus tiles. Everything is on the table for everyone to see. First to ${T()} on their own turn wins.</p>`,

    farms: () => {
      let s = `<p>Each region holds three spice farms, one of each kind. Land a crew on a farm (once per player per farm) and you gain its ability at once, for the rest of the game, along with one spice sack to load and the right to build roads and settlements touching the farm. Having crews on <b>both</b> farms of a kind (one in each region) doubles the ability.</p>`;
      const ic = { swift: 'swift', pirate: 'pirate', fastgold: 'fastgold' };
      const tc = { swift: '#2a7f86', pirate: '#3a3d44', fastgold: '#8f6200' };
      for (const id of ['swift', 'pirate', 'fastgold']) {
        const S = EP.SPICE[id];
        s += `<div class="rule-track" style="--tc:${tc[id]}">${icon(ic[id], '')}<div><strong>${esc(S.name)}</strong><p>${esc(S.text)}</p></div></div>`;
      }
      s += `<p class="muted">The Pirate Bonus farm in Parrot hexes shows a 5; the one in Goose hexes shows a 4. A Swift Voyage bonus counts for every ship, every turn, on top of the extra wool move, starting at once: the turn your crew lands, each of your ships still able to move gets 1 more point straight away.</p>`;
      return s;
    },

    five: () => {
      const B = BIG();
      if (!B) return '<p>Five and six players need the extension\'s box, which this build does not have.</p>';
      const R = B.regions;
      return `
      <p>Choose 5 or 6 players in the New game dialog (or in a room's lobby) and Corsair Reach brings out the extension: a bigger chart, more pieces in the supply, and the <b>paired turn</b>, so nobody waits too long for their next move. Everything else (costs, the pieces each player owns, starting gold, ship movement, the three mission tracks and ${T()} points to win) is the same as with three or four.</p>
      <h3>The bigger chart</h3>
      <p>The chart has <b>nine rows</b> instead of seven. The starting island in the west has <b>${B.startTiles.length} land hexes</b> (${esc(tileList(B.startTiles))}) plus the pasture printed on the frame, so ${B.startDiscs.length} number discs. The Council Isle lies off the island's middle, east of a strait of 33 open sea hexes. North-east are the <b>Parrot hexes</b> and south-east the <b>Goose hexes</b>, ${R.parrot.tiles.length} face-down hexes each, with the channel of open sea between them; the channel's eastern tip is printed on the frame as before. There are 18 starting harbor spots on the island's east coast.</p>
      <table class="rt"><thead><tr><th>Region</th><th>Face-down hexes</th><th>Discs</th><th>Shoals</th></tr></thead><tbody>
        <tr><td>Parrot hexes</td><td>${esc(tileList(R.parrot.tiles))}</td><td>${R.parrot.discs.join(', ')}</td><td>${R.parrot.shoals.join(', ')}</td></tr>
        <tr><td>Goose hexes</td><td>${esc(tileList(R.goose.tiles))}</td><td>${R.goose.discs.join(', ')}</td><td>${R.goose.shoals.join(', ')}</td></tr>
      </tbody></table>
      <h3>What the extension adds</h3>
      <table class="rt"><tbody>
        <tr><td>Resource cards</td><td>${B.supply.wood} of each resource instead of 19</td></tr>
        <tr><td>Pirate lairs</td><td>${B.lairNumbers.length} lair tokens (numbers ${B.lairNumbers.join(', ')}), one for each gold field</td></tr>
        <tr><td>Fish hauls</td><td>${B.fishHauls}</td></tr>
        <tr><td>Spice sacks</td><td>${B.spiceSacks}: each spice farm gets one sack per player when it is discovered</td></tr>
        <tr><td>Two new colours</td><td>violet and amber, each with the full set of pieces and a pirate ship</td></tr>
      </tbody></table>
      <p>Each of the six spice farms (three per region, one of each kind) takes one crew from every player, so up to six crews can share a farm. Every mission track simply holds a marker for each player; when a space gets crowded the markers stand in two stacks. There is still only one pirate ship on the chart at a time.</p>
      <h3>The paired turn</h3>
      <p>Every turn now has two players. <b>Player 1</b> is the player whose turn it is. <b>Player 2</b> is the third player to their left (with five players as with six; the fourth with seven or eight). The chart's banner and the standings mark them with a small ${'<b>1</b>'} and ${'<b>2</b>'}.</p>
      <ol>
        <li><b>Player 1</b> plays a whole turn as usual: production (the roll, and a 7 with its pirate), action phase, movement phase. If they reach ${T()} points, they win at once and player 2 does not play.</li>
        <li>Then <b>player 2</b> takes an <b>action phase</b> and a <b>movement phase</b> of their own:
          <ul>
            <li>No production roll, and nothing that comes with one: no 7, no gold for the unlucky.</li>
            <li>Trade with the <b>supply only</b>: 3 for 1 (for a resource or a gold coin), buying with gold (2 gold for a resource, twice in their part), and Fast Gold if they have it. They may not offer trades to the other players, and nobody offers to them.</li>
            <li>Build anything they can pay for, by the usual rules: roads, settlements, harbor settlements, ships (scrapping one when all three are out), settlers and crews.</li>
            <li>Then sail <b>all their ships</b> with their usual movement points, and do everything ships do: explore (and collect the reward), pay tribute, buy an extra move with wool, chase a rival pirate and sail their own, roll for fish, load and unload, land crews on lairs and spice farms, take spice sacks and fish hauls, deliver at the Council Isle, and settle.</li>
            <li>The limits that count "per turn" start fresh for player 2's part: two gold buys, Fast Gold, one fish roll, one ship at a time, tribute once per ship, one chase try per ship.</li>
            <li>Pirate lairs captured during player 2's part fall when they end it, going clockwise from player 2.</li>
            <li>Player 2 <b>can win</b>: reaching ${T()} points during their part ends the game at once.</li>
          </ul></li>
        <li>When player 2 ends their part, the turn passes to the left: the next player becomes player 1 and rolls, and the third player to their left (the fourth with seven or eight) is the new player 2.</li>
      </ol>
      <p class="muted">Playing player 2 here: the banner says "Your part as player 2". The Trade dialog opens on the supply (the other players' tab is closed), and the last button reads "End your part". Hint and the keyboard shortcuts work as in your own turn.</p>`;
    },

    seven: () => {
      const B = HUGE();
      if (!B) return '<p>Seven and eight players need this game\'s 7-8 box, which this build does not have.</p>';
      const R = B.regions;
      return `
      <p>Choose 7 or 8 players in the New game dialog (or in a room's lobby) for an even bigger Reach. <b>No seven-and-eight box has been published for this game</b>: this one is Corsair Reach's own design. It takes the five-and-six extension and grows it again by about the same step, and keeps every rule of <b>Five or six</b>, the paired turn above all. Costs, the pieces each player owns, starting gold, ship movement, the three mission tracks and ${T()} points to win stay the same.</p>
      <h3>The chart</h3>
      <p>The chart has <b>eleven rows</b>. The starting island has <b>${B.startTiles.length} land hexes</b> (${esc(tileList(B.startTiles))}) plus the pasture printed on the frame, so ${B.startDiscs.length} number discs; its middle row reaches east as a cape, and the Council Isle lies off the cape's tip with open sea all round it. A strait of open sea two hexes wide follows the island's east coast (41 open sea hexes in all, plus the one printed on the frame at the eastern tip). The <b>Parrot hexes</b> and the <b>Goose hexes</b> hold ${R.parrot.tiles.length} face-down hexes each and mirror each other across the channel, so neither side is closer. There are 26 starting harbor spots.</p>
      <table class="rt"><thead><tr><th>Region</th><th>Face-down hexes</th><th>Discs</th><th>Shoals</th></tr></thead><tbody>
        <tr><td>Parrot hexes</td><td>${esc(tileList(R.parrot.tiles))}</td><td>${R.parrot.discs.join(', ')}</td><td>${R.parrot.shoals.join(', ')}</td></tr>
        <tr><td>Goose hexes</td><td>${esc(tileList(R.goose.tiles))}</td><td>${R.goose.discs.join(', ')}</td><td>${R.goose.shoals.join(', ')}</td></tr>
      </tbody></table>
      <h3>What the box holds</h3>
      <table class="rt"><tbody>
        <tr><td>Resource cards</td><td>${B.supply.wood} of each resource</td></tr>
        <tr><td>Pirate lairs</td><td>${B.lairNumbers.length} lair tokens (numbers ${B.lairNumbers.join(', ')}), one for each gold field</td></tr>
        <tr><td>Fish hauls</td><td>${B.fishHauls}</td></tr>
        <tr><td>Spice sacks</td><td>${B.spiceSacks}: each spice farm gets one sack per player when it is discovered</td></tr>
        <tr><td>Two more colours</td><td>teal and rose, each with the full set of pieces and a pirate ship</td></tr>
      </tbody></table>
      <p>There are still six spice farms, one of each kind in each region, so "both farms" means the same as before; up to eight crews can share a farm. Each region now has four fish shoals, and eight shoals share the six faces of the die: there is a 3 and a 4 in each region. <b>A fish roll fills every explored shoal that shows the number</b> and has no haul and no pirate on it, as long as the supply has hauls (with fewer players every number is on one shoal only, so nothing changes there).</p>
      <h3>The paired turn</h3>
      <p>As with five or six, every turn has a player 1 and a player 2, but <b>player 2 is the fourth player to player 1's left</b>, so with eight at the table the two halves of the table take turns together. Player 2 still takes an action phase and a movement phase of their own, trades with the supply only, and can win in their part.</p>`;
    },

    strategy: () => `
      <h3>Opening</h3>
      <ul>
        <li><b>Your harbor settlement is your port of departure.</b> Every ship, settler and crew you build starts there, so pick a starting harbor spot on good numbers (it produces like a settlement) and close to where you want to sail: the north end faces Parrot hexes, the south end Goose hexes.</li>
        <li><b>Your inland settlement is your income.</b> It pays your starting cards. Wool, wheat and ore matter more than in the base game: crews cost wool and ore, settlers need wheat, harbor settlements wheat and ore.</li>
      </ul>
      <h3>Exploring</h3>
      <ul>
        <li><b>Exploring pays.</b> Every hex you turn over earns you a card or 2 gold, and an edge can turn over two or three hexes at once. A ship parked at the edge of the unknown is a cheap way to make money while you wait.</li>
        <li><b>Settle what you find.</b> Your opening ship already carries a settler. Land it on a good corner of new land (no road needed): a settlement for the price of the settler you already paid for.</li>
        <li><b>Spend the extra wool.</b> Six movement points instead of four often means reaching the next coast this turn instead of next.</li>
      </ul>
      <h3>The missions</h3>
      <ul>
        <li><b>Spread across tracks.</b> The first steps on each track are worth the most per delivery: the first space is a whole point. Being first on a track also earns its bonus tile.</li>
        <li><b>Spice farms come first.</b> A crew on a farm is permanent: it gives an ability, a sack to deliver, and building rights there. Swift Voyage early speeds up everything else you do.</li>
        <li><b>Lairs are shared.</b> Two of your crews plus one rival's still captures a lair, and everyone with a crew gets 2 gold and a step; the hero roll favours whoever brought more crews. A captured gold field is a fine spot for a settlement.</li>
        <li><b>Fish need patience.</b> Roll for fish every turn (it is free), and keep an eye on shoals near your ships and near the Council Isle.</li>
      </ul>
      <h3>Pirates and gold</h3>
      <ul>
        <li>Park your pirate across a rival's route to the Council Isle: every one of their ships that passes pays you nothing, but costs them gold, and a stuck rival is a slow rival.</li>
        <li>Keep a little gold for tribute and for buying the card you are missing (2 gold each, twice a turn). Gold is never lost on a 7.</li>
        <li>A Pirate Bonus farm turns the pirate chase from a long shot (1 in 6) into a fair bet (2 or 3 in 6).</li>
      </ul>
      <h3>Building up</h3>
      <ul>
        <li>Harbor settlements are worth 2 points and are the only places you can build ships and load from. Upgrade coastal settlements that face where you sail.</li>
        <li>Keep 7 resource cards or fewer at the end of your turn when you can; gold is safe.</li>
      </ul>`,

    almanac: () => {
      const row = (n, c, note) => `<tr><td>${n}</td><td>${c}</td><td>${note}</td></tr>`;
      let s = `<h3>Costs and limits</h3><table class="rt"><thead><tr><th>Piece</th><th>Cost</th><th>Each player has</th></tr></thead><tbody>` +
        row(icon('road', 'sm') + ' Road', cost(C().road), L().roads) +
        row(icon('settlement', 'sm') + ' Settlement', cost(C().settlement), L().settlements + ' (1 point each)') +
        row(icon('harbor', 'sm') + ' Harbor settlement', cost(C().harbor), L().harbors + ' (2 points each)') +
        row(icon('ship', 'sm') + ' Ship', cost(C().ship), L().ships) +
        row(icon('settler', 'sm') + ' Settler', cost(C().settler), L().settlers) +
        row(icon('crew', 'sm') + ' Crew', cost(C().crew), L().crews) +
        row(icon('move', 'sm') + ' Extra movement', cost(C().extra_move), 'one ship sails ' + EP.SHIP_MP_PAID + ' instead of ' + EP.SHIP_MP) +
        `</tbody></table>
        <h3>Trades</h3><table class="rt"><tbody>
          <tr><td>Supply</td><td>3 cards of one resource → 1 card of another, or 1 gold</td></tr>
          <tr><td>Gold</td><td>2 gold → 1 card of your choice, twice per turn</td></tr>
          <tr><td>Fast Gold</td><td>1 card → 1 gold, once per turn per Fast Gold farm with your crew</td></tr>
          <tr><td>Players</td><td>anything for anything, cards and gold, only with the active player</td></tr>
        </tbody></table>
        <h3>Gold</h3><table class="rt"><tbody>
          <tr><td>Start</td><td>${EP.START_GOLD} gold each</td></tr>
          <tr><td>Nothing from a producing hex on a roll (not a 7)</td><td>+1 gold</td></tr>
          <tr><td>Captured gold field rolls</td><td>+2 gold per building beside it</td></tr>
          <tr><td>Discovering a hex with no resource, or when the supply is out</td><td>+2 gold</td></tr>
          <tr><td>Capturing a lair (each player with a crew there)</td><td>+2 gold</td></tr>
          <tr><td>Tribute to another player's pirate</td><td>−1 gold per ship per turn</td></tr>
        </tbody></table>
        <h3>Holds and ships</h3><table class="rt"><tbody>
          <tr><td>Ship</td><td>1 large piece (settler, fish haul) or 2 small (crews, spice sacks)</td></tr>
          <tr><td>Harbor settlement</td><td>the same: 1 large piece or 2 small</td></tr>
          <tr><td>Ships on one edge</td><td>at most 2</td></tr>
          <tr><td>Movement</td><td>${EP.SHIP_MP} points, ${EP.SHIP_MP_PAID} with 1 wool, +1 per Swift Voyage farm</td></tr>
          <tr><td>Crews to capture a lair</td><td>${EP.LAIR_CREWS}</td></tr>
        </tbody></table>
        <h3>Tracks</h3><table class="rt"><thead><tr><th>Track</th><th>Points by space</th><th>Bonus tile</th></tr></thead><tbody>`;
      for (const m of EP.MISSION_IDS) s += `<tr><td>${esc(EP.MISSIONS[m].name)}</td><td>${vpList(m)}</td><td>${esc(EP.MISSIONS[m].tile)} (1 point)</td></tr>`;
      s += `</tbody></table>
        <h3>The unknown waters</h3><table class="rt"><thead><tr><th>Region</th><th>Hexes</th><th>Discs</th><th>Shoals</th><th>Pirate Bonus</th></tr></thead><tbody>`;
      for (const id of ['parrot', 'goose']) {
        const G = EP.REGIONS[id];
        s += `<tr><td>${esc(G.name)}</td><td>${esc(regionList(id))}</td><td>${G.discs.join(', ')}</td><td>${G.shoals.join(', ')}</td><td>${G.pirateBonus}</td></tr>`;
      }
      s += `</tbody></table>
        <h3>Pieces in the supply</h3><table class="rt"><tbody>
          <tr><td>Fish hauls</td><td>${EP.FISH_HAULS}</td></tr>
          <tr><td>Spice sacks</td><td>${EP.SPICE_SACKS} (1 per player on each farm when it is discovered)</td></tr>
          <tr><td>Resource cards</td><td>19 of each</td></tr>
        </tbody></table>
        <h3>With five or six players</h3><table class="rt"><tbody>
          <tr><td>Chart</td><td>9 rows: a ${BIG() ? BIG().startTiles.length : 21}-hex starting island plus the frame pasture, 20 face-down hexes in each region</td></tr>
          <tr><td>Supply</td><td>${BIG() ? BIG().supply.wood : 24} of each resource, ${BIG() ? BIG().fishHauls : 8} fish hauls, ${BIG() ? BIG().spiceSacks : 36} spice sacks, ${BIG() ? BIG().lairNumbers.length : 8} lair tokens</td></tr>
          <tr><td>Each turn</td><td>player 1: production, action, movement; then player 2 (third to the left): action and movement, supply trades only</td></tr>
        </tbody></table>` + (HUGE() ? `
        <h3>With seven or eight players (this game's own box)</h3><table class="rt"><tbody>
          <tr><td>Chart</td><td>11 rows: a ${HUGE().startTiles.length}-hex starting island plus the frame pasture, ${HUGE().regions.parrot.tiles.length} face-down hexes in each region</td></tr>
          <tr><td>Supply</td><td>${HUGE().supply.wood} of each resource, ${HUGE().fishHauls} fish hauls, ${HUGE().spiceSacks} spice sacks, ${HUGE().lairNumbers.length} lair tokens</td></tr>
          <tr><td>Each turn</td><td>as with five or six, but player 2 is the fourth to the left</td></tr>
        </tbody></table>` : '');
      return s;
    },
  };

  R.html = (tab) => (PAGES[tab] || PAGES.basics)();
})(typeof globalThis !== 'undefined' ? globalThis : window);
