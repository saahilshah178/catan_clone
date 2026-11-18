/* Traders & Barbarians — the in-game rulebook, in our own words: a recap of the base game, the three
 * variants, the two-player game, the five scenarios, every card list with its counts, a strategy primer
 * per scenario and the dice odds. */
(function (root) {
  'use strict';
  const BH = root.BH, TB = root.TB;
  const Art = TB.Art;
  const R = (TB.Rules = {});
  const icon = Art.icon;
  const cost = (c) => {
    let s = '';
    for (const k of TB.RES) for (let i = 0; i < (c[k] || 0); i++) s += icon(k, 'sm');
    return `<span class="cost">${s}</span>`;
  };
  const L = TB.LIMITS, C = TB.COST, T = TB.TARGETS;
  const name = (id) => TB.SCENARIO_NAMES[id];
  const sa = (inner, box, w) => Art.standalone(inner, box, w, w);

  R.TABS = [
    { id: 'basics', name: 'The base game' },
    { id: 'variants', name: 'Variants' },
    { id: 'two', name: 'Two players' },
    { id: 'fishing', name: 'Fishing' },
    { id: 'rivers', name: 'Rivers' },
    { id: 'caravans', name: 'Merchant Trains' },
    { id: 'barbarians', name: 'Barbarian Attack' },
    { id: 'traders', name: 'Traders & Barbarians' },
    { id: 'cards', name: 'Card lists' },
    { id: 'strategy', name: 'Strategy' },
    { id: 'odds', name: 'Dice odds' },
  ];
  /* The tab that fits a game best: its scenario, else the variants page when any is on. */
  R.tabFor = function (st) {
    if (!st) return 'basics';
    if (st.scenario && st.scenario !== 'base' && R.TABS.some((t) => t.id === st.scenario)) return st.scenario;
    const v = st.variants || {};
    if (v.two) return 'two';
    if (v.friendlyRobber || v.harbors || v.events) return 'variants';
    return 'basics';
  };

  const devRow = (deck) => {
    const d = TB.DEV_DECKS[deck];
    return Object.keys(d).map((id) => `<tr><td>${TB.DEV[id].name}</td><td class="num">${d[id]}</td><td>${(TB.devInfo(deck, id) || TB.DEV[id]).text}</td></tr>`).join('');
  };

  const PAGES = {
    basics: () => `
      <p class="lede"><b>Traders &amp; Barbarians</b> adds five scenarios and four ways to vary the classic island game. Every one of them is built on the same base rules, recapped here. Pick a scenario in <i>New game</i>; the tabs above explain each.</p>
      <h3>The island</h3>
      <p>Nineteen land hexes sit inside a frame of 18 sea hexes with 9 harbors: 4 forest (${icon('wood', 'sm')} wood), 3 hills (${icon('brick', 'sm')} brick), 4 pasture (${icon('wool', 'sm')} wool), 4 fields (${icon('wheat', 'sm')} wheat), 3 mountains (${icon('ore', 'sm')} ore) and 1 desert. Each producing hex carries a number disc from 2 to 12 (no 7). The scenarios swap some of these hexes for new ones.</p>
      <h3>Setting up</h3>
      <ol class="rsteps">
        <li>Everyone rolls; the highest roll places first.</li>
        <li>Round one goes round the table: each player places a settlement on a free corner and a road touching it.</li>
        <li>Round two goes back the other way: a second building and road. The second building pays 1 card for each producing hex around it.</li>
        <li>The <b>distance rule</b> always applies: no building may stand on a corner next to another building.</li>
      </ol>
      <h3>Your turn</h3>
      <ol class="rsteps">
        <li><b>Roll</b> (or, with the event cards, reveal a card). Every hex showing that number pays: 1 card per settlement on its corners, 2 per city. A hex with the robber on it pays nothing.</li>
        <li><b>Trade</b> with the other players (any deal both sides agree to) or with the bank at 4:1, 3:1 at a general harbor, 2:1 at a harbor of that resource.</li>
        <li><b>Build</b> as much as you can pay for, then end your turn.</li>
      </ol>
      <table class="rt"><thead><tr><th>Build</th><th>Cost</th><th>Notes</th></tr></thead><tbody>
        <tr><td>${icon('road', 'sm')} Road</td><td>${cost(C.road)}</td><td>Joins your road or building. ${L.roads} each.</td></tr>
        <tr><td>${icon('settlement', 'sm')} Settlement</td><td>${cost(C.settlement)}</td><td>1 point. On a corner your road reaches. ${L.settlements} each.</td></tr>
        <tr><td>${icon('city', 'sm')} City</td><td>${cost(C.city)}</td><td>2 points, produces double. Replaces a settlement. ${L.cities} each.</td></tr>
        <tr><td>${icon('devcard', 'sm')} Development card</td><td>${cost(C.dev)}</td><td>A Knight, a hidden point, or a one-off bonus. One played per turn, never on the turn you bought it.</td></tr>
      </tbody></table>
      <h3>A 7, the robber and knights</h3>
      <p>On a 7 nobody produces. Anyone holding more than ${TB.HAND_LIMIT} cards gives back half (rounded down). Then the roller moves the robber to another land hex and takes a random card from a player with a building beside it. A Knight card does the same without the discards and counts toward the <b>Largest Army</b> (3 knights or more, and more than anyone: 2 points). The <b>Longest Road</b> (5 or more in one line, the longest on the island) is also worth 2 points.</p>
      <h3>Winning</h3>
      <p>Reach the target on your own turn: ${T.base} points in the base game. Each scenario sets its own target (shown in <i>New game</i>), and the harbors variant adds 1.</p>
      <table class="rt"><thead><tr><th>Scenario</th><th class="num">Points to win</th><th>No longer used</th></tr></thead><tbody>
        <tr><td>${name('base')}</td><td class="num">${T.base}</td><td>–</td></tr>
        <tr><td>${name('fishing')}</td><td class="num">${T.fishing}</td><td>the desert (replaced by the lake); the holder of the old boot needs 1 more</td></tr>
        <tr><td>${name('rivers')}</td><td class="num">${T.rivers}</td><td>the desert (the two swamps produce nothing instead)</td></tr>
        <tr><td>${name('caravans')}</td><td class="num">${T.caravans}</td><td>the desert (replaced by the watering hole)</td></tr>
        <tr><td>${name('barbarians')}</td><td class="num">${T.barbarians}</td><td>the robber, the base development cards, Largest Army</td></tr>
        <tr><td>${name('traders')}</td><td class="num">${T.traders}</td><td>the robber, the base development cards, Longest Road, the 2 and 12 discs</td></tr>
      </tbody></table>`,

    variants: () => `
      <p class="lede">Three variants that go with any scenario (tick them in <i>New game</i>). Two players is its own page.</p>
      <h3>Friendly robber</h3>
      <p>The robber leaves the small fry alone. It may not be moved to a hex that touches a building of anyone with <b>2 points or fewer</b> (points everyone can see; hidden victory point cards do not count), and those players cannot be robbed. If no hex is left, the robber goes back to the desert, and you may rob someone there who has more than 2 points. On the board, the protected hexes show a blue shield while you move the robber.</p>
      <h3>Harbors (Strongest Ports)</h3>
      <p>Buildings on harbors earn a special card. Each settlement on a harbor corner counts 1 and each city 2. The first player to reach <b>3</b> takes the <b>Strongest Ports</b> card, worth <b>2 points</b>; anyone who later has strictly more takes it over. You play to <b>1 point more</b> than usual.</p>
      <div class="tokrow"><figure>${Art.awardSvg('strongestPorts', 64)}<figcaption>Strongest Ports</figcaption></figure></div>
      <h3>Event cards</h3>
      <p>The dice are put away. Each turn you reveal the top card of the event deck: its <b>number</b> is the roll, and its <b>event</b> happens first. The 36 cards follow the dice odds exactly (one 2, two 3s, … six 7s, … one 12), so over a deck every number turns up as often as it should, but no more.</p>
      <ul>
        <li><b>Building the deck:</b> shuffle the 36, deal 5 face down, put the <b>New Year</b> card on them and the other 31 on top. When New Year comes up the whole deck is reshuffled and rebuilt the same way, so the last few cards stay a surprise.</li>
        <li><b>A 7</b> is always <i>Robber Attacks</i>: the usual discards and robber.</li>
      </ul>
      <table class="rt cardlist"><thead><tr><th>Event</th><th>What happens</th></tr></thead><tbody>
        ${Object.keys(TB.EVENTS).map((id) => `<tr><td>${TB.EVENTS[id].name}</td><td>${TB.EVENTS[id].text}</td></tr>`).join('')}
      </tbody></table>
      <p>Earthquake damage: tip the road over. A damaged road still counts for Longest Road but blocks your road building until repaired, and nobody may settle at its ends. With the earthquake and the other decisions, the table asks you in a dialog or lights up the board. The full deck by number is in <i>Card lists</i>. With Barbarian Attack and Traders &amp; Barbarians, which have no robber, the robber events do the scenario's version of a 7 or nothing.</p>`,

    two: () => `
      <p class="lede"><b>Catan for Two</b>: you against one rival, with two imaginary <b>neutral</b> players whose pieces you both build. It works with every scenario.</p>
      <h3>Neutral players</h3>
      <ul>
        <li>Each neutral player starts with one settlement on a fixed corner (bottom of the top-row centre hex and top of the bottom-row centre hex).</li>
        <li><b>Every road you build</b> (bought or free) lets you build one free road for a neutral player of your choice, joined to that neutral's network. <b>Every settlement you build</b> gives a free neutral settlement; if no neutral has a legal corner, a road instead. Use them to wall your rival off.</li>
        <li>Neutral settlements never produce. A neutral road can hold the Longest Road (and take it from you).</li>
      </ul>
      <h3>Two productions a turn</h3>
      <p>Roll twice each turn and produce for both totals. If the second roll equals the first, roll it again. With the event cards, simply reveal two cards.</p>
      <h3>Trade tokens</h3>
      <p>You start with <b>${TB.TWO.tokensEach}</b> trade tokens (the supply holds ${TB.TWO.tokenSupply}). You earn more for a settlement next to the desert (<b>${TB.TWO.desertTokens}</b>) or on the coast (<b>${TB.TWO.coastTokens}</b>), and once a turn you may turn a played Knight face down for <b>${TB.TWO.knightTokens}</b>.</p>
      <p>Once per turn (before or after rolling) you may spend tokens: <b>1</b> if you do not have more points than your rival, otherwise <b>2</b>.</p>
      <ul>
        <li><b>Forced Trade:</b> take 2 random cards from your rival, then give back 2 cards of your choice.</li>
        <li><b>Move Robber:</b> put the robber back on the desert (without robbing anyone).</li>
      </ul>
      <p>The trade tokens panel under your hand shows your count and the buttons. Players may still trade cards with each other as normal.</p>
      <div class="tokrow"><figure>${sa(Art.tradeToken(), 16, 44)}<figcaption>trade token</figcaption></figure></div>`,

    fishing: () => `
      <div class="scen-head">${sa(Art.fishToken(2), 17, 48)}<p class="lede">${name('fishing')}: a lake in the middle of the island and six fishing grounds off its coast. Fish are a currency of their own. First to <b>${T.fishing}</b> points.</p></div>
      <h3>The island</h3>
      <ul>
        <li>The <b>lake</b> takes the desert's place, somewhere in the inner ring. It has its own numbers printed on it: <b>2, 3, 11 and 12</b>. The other 18 discs skip it.</li>
        <li>Six <b>fishing grounds</b> lie in the frame where two coastal hexes meet in a V. Each has a number (4, 5, 6, 8, 9 or 10) and touches three coastal corners: the point of the V and one corner on each side.</li>
        <li>The robber starts <b>off the board</b>. It may go onto the lake (blocking all four numbers) but never onto a fishing ground.</li>
      </ul>
      <h3>Catching fish</h3>
      <p>When a fishing ground's number comes up, every settlement on one of its three corners draws 1 fish token and every city 2. The lake does the same for every building on its shore. Tokens are drawn face down, one at a time, starting with the player whose turn it is. Each token shows 1, 2 or 3 fish. A building next to a ground or the lake also takes 1 token at the start if it is your second setup settlement.</p>
      <p>You may hold at most <b>7</b> tokens. Once per turn, when you would take more, you may swap one of yours for the new one instead. When the pile runs out, the spent tokens are shuffled into a new one. Fish are not resources: they do not count for the hand limit and cannot be robbed, traded or taken by Monopoly.</p>
      <h3>The old boot</h3>
      <p>One token is an <b>old boot</b>. Whoever draws it shows it and keeps it: its holder needs <b>1 more point</b> to win. On your turn you may hand it to a player who has at least as many points as you.</p>
      <h3>Spending fish</h3>
      <table class="rt"><thead><tr><th class="num">Fish</th><th>Buys</th></tr></thead><tbody>
        <tr><td class="num">${TB.FISH_COST.remove_robber}</td><td>Take the robber off the board.</td></tr>
        <tr><td class="num">${TB.FISH_COST.steal}</td><td>Take 1 random resource from a player of your choice.</td></tr>
        <tr><td class="num">${TB.FISH_COST.take}</td><td>Take 1 resource of your choice from the bank.</td></tr>
        <tr><td class="num">${TB.FISH_COST.road}</td><td>Build a road for free.</td></tr>
        <tr><td class="num">${TB.FISH_COST.dev}</td><td>Draw a development card for free.</td></tr>
      </tbody></table>
      <p>Spend on your own turn, any number of times; pay each purchase separately with tokens adding up to at least the price. No change is given.</p>
      <div class="tokrow"><figure>${sa(Art.fishToken(1), 17, 44)}<figcaption>1 fish ×${TB.FISH_TOKENS[1]}</figcaption></figure><figure>${sa(Art.fishToken(2), 17, 44)}<figcaption>2 fish ×${TB.FISH_TOKENS[2]}</figcaption></figure><figure>${sa(Art.fishToken(3), 17, 44)}<figcaption>3 fish ×${TB.FISH_TOKENS[3]}</figcaption></figure><figure>${sa(Art.boot(), 17, 44)}<figcaption>old boot ×1</figcaption></figure></div>`,

    rivers: () => `
      <div class="scen-head">${sa(Art.goldStack(5), 15, 44)}<p class="lede">${name('rivers')}: two rivers cross the island. Build along them and over them to earn gold, and do not end up the poorest. First to <b>${T.rivers}</b> points.</p></div>
      <h3>The island</h3>
      <ul>
        <li>A long river flows down the left of the island through mountains, hills and pasture into a <b>swamp</b>; a short one on the right through mountains and hills into a second swamp. The swamps produce nothing (the desert is out).</li>
        <li>The <b>2</b> disc is set aside and the other 17 laid out skipping the swamps. Then the 2 joins the 12: that hex produces on both.</li>
        <li>Seven <b>bridge sites</b> cross the rivers: the five places where the river passes from one hex to the next, and the two river mouths. Ordinary roads may not be built there.</li>
        <li>The robber starts on a swamp.</li>
      </ul>
      <h3>Bridges and gold</h3>
      <ul>
        <li>A <b>bridge</b> costs ${cost(C.bridge)}, is worth no points, and works like a road for connecting and for the Longest Road. You have 3. It must join your own road or building, and Road Building cannot place one.</li>
        <li>You earn gold when you build by the rivers: <b>1</b> for a settlement on a corner of a river hex, <b>1</b> for a road along a river hex (in the setup too), <b>3</b> for a bridge.</li>
      </ul>
      <h3>Using gold</h3>
      <ul>
        <li>Buy 1 gold for the cards you would pay the bank for one card (4, or your harbor rate).</li>
        <li>Pay <b>2 gold</b> for any 1 resource, up to <b>twice</b> a turn.</li>
        <li>Offer gold in trades with other players.</li>
        <li>Gold is not a card: it does not count for the hand limit and cannot be robbed or taken by Monopoly.</li>
      </ul>
      <h3>Richest and poorest</h3>
      <p>Whoever alone has the most gold holds the <b>Wealthiest</b> card (+1 point). Everyone tied for the least gold holds a <b>Poor</b> card (−2 points). Both change hands as soon as the gold does.</p>
      <div class="tokrow"><figure>${Art.awardSvg('wealthiest', 60)}<figcaption>+1 VP</figcaption></figure><figure>${Art.awardSvg('poor', 60)}<figcaption>−2 VP</figcaption></figure><figure>${sa(Art.bridge(Art.COLORS.crimson), 26, 70)}<figcaption>bridge ×3 each</figcaption></figure></div>`,

    caravans: () => `
      <div class="scen-head">${sa(Art.tradeWagon(0), 24, 48)}<p class="lede">${name('caravans')}: merchant trains set out from the watering hole in the middle of the island. A building between two of their wagons earns a point. First to <b>${T.caravans}</b> points.</p></div>
      <h3>The island</h3>
      <ul>
        <li>The <b>watering hole</b> sits in the centre instead of the desert: no number, no production. The robber starts off the board.</li>
        <li>Three trains start from it, on the outward path from every second corner of the watering hole.</li>
      </ul>
      <h3>Placing wagons</h3>
      <ul>
        <li>If you built at least one settlement or city in your turn, a <b>vote</b> is held at its end. Everyone secretly bids any number of wool and wheat cards and names where the next wagon should go.</li>
        <li>The player who bid more than all the others together chooses. Otherwise the place named most often wins; on a tie, the biggest bidder's choice; then yours. The bid cards are paid to the bank.</li>
        <li>A wagon may only extend a train at its head: trains never branch. When a train reaches another, they merge and that train ends. There are ${TB.CARAVAN_WAGONS} wagons.</li>
      </ul>
      <h3>What wagons do</h3>
      <ul>
        <li>A wagon on one of your roads makes that road count <b>1 longer</b> for the Longest Road.</li>
        <li>Each of your settlements or cities with wagons on at least <b>2</b> of the paths at its corner earns <b>1 point</b>.</li>
      </ul>`,

    barbarians: () => `
      <div class="scen-head">${sa(Art.barbarian(), 18, 48)}<p class="lede">${name('barbarians')}: raiders land on the coast and take whole hexes. Knights from the castle drive them out and take prisoners. First to <b>${T.barbarians}</b> points.</p></div>
      <h3>The island</h3>
      <ul>
        <li>The <b>castle</b> stands in the bottom-left corner and the desert in the top-right; the other hexes are split into <b>coastal</b> and <b>inner</b> ones with fixed numbers (the board options can shuffle them). One forest and one 11 are left out.</li>
        <li>No robber, no base development cards and no Largest Army. A barbarian starts on the coastal 12 hex and another on the coastal 2.</li>
        <li>Your <b>second</b> setup building is a <b>city</b>; it pays 1 card per hex around it.</li>
      </ul>
      <h3>Barbarian attacks</h3>
      <ul>
        <li>Each time you build a settlement or city on your turn, the barbarians attack: roll the dice three times, re-rolling 7s and numbers already rolled. A barbarian lands on the coastal hex of each number (at most 3 per hex).</li>
        <li>A hex with <b>3</b> barbarians is <b>conquered</b>: its disc turns face down, it stops producing, and nothing may be built on its sides or corners. A building that touches only conquered hexes (and the sea) is conquered too: it scores nothing and loses its harbor.</li>
        <li>On a <b>7</b> the usual discards happen, but instead of the robber you take 1 random card from a player of your choice.</li>
      </ul>
      <h3>Knights</h3>
      <p>Each player has 6 knights. The development deck here is all about them, and every card is played the moment it is bought (any number a turn):</p>
      <table class="rt cardlist"><tbody>${devRow('barbarians')}</tbody></table>
      <p>At the end of your turn you may move each of your knights up to <b>3</b> paths (pay 1 wheat to move one of them up to 5). Knights on the castle sides must leave. No knight may end on a castle side or on another knight.</p>
      <h3>Expelling the barbarians</h3>
      <ol class="rsteps">
        <li>Go round the coastal hexes clockwise from the one beside the castle. Where the knights on a hex's sides outnumber its barbarians (at least 1), they win.</li>
        <li>The barbarians become <b>prisoners</b>, shared out among the knights' owners: a sole owner takes them all; otherwise 1 each, with any leftover to whoever has most knights there. A player who gets none takes 3 gold instead. Every <b>2 prisoners</b> are worth <b>1 point</b>.</li>
        <li>The hex is liberated (conquered buildings count again). Then one die picks a side colour on the castle (1/6, 2/5, 3/4): every knight that fought on a side of that orientation goes home, and its owner takes 3 gold.</li>
      </ol>
      <p>Gold works as in Rivers (buy at your rate, 2 gold for a resource twice a turn), without the Wealthiest or Poor cards.</p>
      <div class="tokrow"><figure>${sa(Art.knight(Art.COLORS.azure), 22, 52)}<figcaption>knight ×6 each</figcaption></figure><figure>${sa(Art.prisoner(), 15, 44)}<figcaption>prisoner</figcaption></figure></div>`,

    traders: () => `
      <div class="scen-head">${sa(Art.wagon(Art.COLORS.crimson), 20, 48)}<p class="lede">${name('traders')}: drive your wagon between the quarry, the glassworks and the castle, carrying goods for gold and points while barbarians lurk on the roads. First to <b>${T.traders}</b> points.</p></div>
      <h3>The island</h3>
      <ul>
        <li>Three <b>commodity hexes</b> take corners of the island: the <b>quarry</b> (top right), the <b>castle</b> (left) and the <b>glassworks</b> (bottom). Each has paths from four of its corners to a <b>plaza</b> in its centre, and red X markers on its coast where no road may go. Nobody may settle on a plaza.</li>
        <li>No robber and no Longest Road; 2s and 12s are re-rolled, and the 2 and 12 discs are out. Three <b>barbarians</b> stand on paths in the middle of the island.</li>
        <li>Everyone starts with <b>5 gold</b>. Your <b>second</b> setup building is a <b>city</b>, and your wagon starts on its corner.</li>
      </ul>
      <h3>Goods</h3>
      <table class="rt"><thead><tr><th>Hex</th><th>Hands out (12 tokens)</th><th>Wants</th></tr></thead><tbody>
        <tr><td>Quarry</td><td>6 sand, 6 marble</td><td>tools</td></tr>
        <tr><td>Glassworks</td><td>6 glass, 6 tools</td><td>sand</td></tr>
        <tr><td>Castle</td><td>6 tools, 6 sand</td><td>marble, glass</td></tr>
      </tbody></table>
      <p>Driving into a plaza ends your move. If you carry what that hex wants, you <b>deliver</b> it: the token goes to your victory pile (<b>1 point</b>) and you take gold equal to your wagon's level. With your wagon empty, you then draw the top token of that hex's stack.</p>
      <h3>Moving your wagon</h3>
      <p>At the end of your turn you may move your wagon along paths, whole paths at a time, spending movement points (4 to 7 by level):</p>
      <table class="rt"><tbody>
        <tr><td>An empty path</td><td class="num">2</td></tr>
        <tr><td>Your own road</td><td class="num">1</td></tr>
        <tr><td>A rival's road</td><td class="num">1, and 1 gold to its owner</td></tr>
        <tr><td>A path with a barbarian</td><td class="num">+2</td></tr>
        <tr><td>1 wheat (once a move)</td><td class="num">+2 points to spend</td></tr>
      </tbody></table>
      <p><b>Drive-off:</b> stop on a corner beside a barbarian and roll a die. If it lands in your wagon's range the barbarian flees to any free path you choose (no robbing). Once per barbarian per turn.</p>
      <h3>Upgrading the wagon</h3>
      <div class="wagonboard">${Art.wagonBoard(1, { width: 560 })}</div>
      <table class="rt"><thead><tr><th>Level</th><th class="num">Moves</th><th>Drive-off on</th><th class="num">Gold per delivery</th><th>Upgrade to next</th></tr></thead><tbody>
        ${TB.WAGON.mp.map((mp, i) => `<tr><td>${i + 1}</td><td class="num">${mp}</td><td>${TB.WAGON.driveOff[i].length ? TB.WAGON.driveOff[i].join(', ') : '–'}</td><td class="num">${TB.WAGON.value[i]}</td><td>${TB.WAGON.upgrade[i] ? cost(TB.WAGON.upgrade[i]) : '1 point for reaching it'}</td></tr>`).join('')}
      </tbody></table>
      <h3>Barbarians and the 7</h3>
      <p>On a 7, after the discards, move one barbarian to a path without one. If one of your rivals has a road there, take 1 random card from that player. The Knight cards of this scenario do the same and count toward the Largest Army.</p>
      <table class="rt cardlist"><tbody>${devRow('traders')}</tbody></table>
      <p>The victory point cards are named ${TB.VP_NAMES_TRADERS.join(', ')}. Gold works as in Rivers (without Wealthiest or Poor).</p>
      <div class="tokrow">${['sand', 'marble', 'glass', 'tools'].map((k) => `<figure>${sa(Art.commodity(k), 17, 44)}<figcaption>${TB.COMMODITY_LABEL[k]}</figcaption></figure>`).join('')}</div>`,

    cards: () => {
      const byNum = {};
      for (const c of TB.EVENT_CARDS) (byNum[c.num] = byNum[c.num] || []).push(c.ev);
      const evRows = Object.keys(byNum).sort((a, b) => a - b).map((n) => {
        const cnt = {};
        for (const e of byNum[n]) cnt[e] = (cnt[e] || 0) + 1;
        return `<tr><td class="num"><b>${n}</b></td><td class="num">${byNum[n].length}</td><td>${Object.keys(cnt).map((e) => TB.EVENTS[e].name + (cnt[e] > 1 ? ' ×' + cnt[e] : '')).join(', ')}</td></tr>`;
      }).join('');
      return `
      <h3>Event deck (36 cards + New Year)</h3>
      <table class="rt"><thead><tr><th class="num">Number</th><th class="num">Cards</th><th>Events</th></tr></thead><tbody>${evRows}</tbody></table>
      <p class="muted">Some of the less common events (Conflict on 3, Tournament on 5, Good Neighbors on 6, Helpful Neighbor on 10 and 11) are placed by our best reconstruction.</p>
      <h3>Development decks</h3>
      <p><b>Base game, Fishing, Rivers, Merchant Trains</b> (25 cards):</p>
      <table class="rt cardlist"><tbody>${devRow('base')}</tbody></table>
      <p><b>Barbarian Attack</b> (26 cards, each played the moment it is bought):</p>
      <table class="rt cardlist"><tbody>${devRow('barbarians')}</tbody></table>
      <p><b>Traders &amp; Barbarians</b> (25 cards):</p>
      <table class="rt cardlist"><tbody>${devRow('traders')}</tbody></table>
      <h3>Fish tokens (30)</h3>
      <table class="rt"><tbody><tr><td>1 fish</td><td class="num">${TB.FISH_TOKENS[1]}</td></tr><tr><td>2 fish</td><td class="num">${TB.FISH_TOKENS[2]}</td></tr><tr><td>3 fish</td><td class="num">${TB.FISH_TOKENS[3]}</td></tr><tr><td>Old boot</td><td class="num">1</td></tr></tbody></table>
      <h3>Commodity tokens (36)</h3>
      <table class="rt"><tbody>${Object.keys(TB.STACKS).map((h) => `<tr><td>${h === 'ccastle' ? 'Castle' : h.charAt(0).toUpperCase() + h.slice(1)}</td><td>${Object.keys(TB.STACKS[h]).map((k) => TB.STACKS[h][k] + ' ' + k).join(', ')}</td><td>wants ${TB.WANTS[h].join(' and ')}</td></tr>`).join('')}</tbody></table>
      <h3>Wagon board</h3>
      <table class="rt"><thead><tr><th>Level</th><th class="num">Moves</th><th>Drive-off on</th><th class="num">Delivery gold</th></tr></thead><tbody>
        ${TB.WAGON.mp.map((mp, i) => `<tr><td>${i + 1}</td><td class="num">${mp}</td><td>${TB.WAGON.driveOff[i].join(', ') || '–'}</td><td class="num">${TB.WAGON.value[i]}</td></tr>`).join('')}
      </tbody></table>
      <h3>Other pieces</h3>
      <table class="rt"><tbody>
        <tr><td>Gold</td><td>100 in coins (15 fives, 25 ones); in practice it never runs out.</td></tr>
        <tr><td>Bridges</td><td>3 per player (Rivers)</td></tr>
        <tr><td>Merchant train wagons</td><td>${TB.CARAVAN_WAGONS}</td></tr>
        <tr><td>Barbarians</td><td>${TB.BARBARIANS.barbarians} (Barbarian Attack), ${TB.BARBARIANS.traders} (Traders &amp; Barbarians)</td></tr>
        <tr><td>Knights</td><td>6 per player (Barbarian Attack)</td></tr>
        <tr><td>Trade tokens</td><td>20: 5 each and 10 in the supply (two players)</td></tr>
      </tbody></table>`;
    },

    strategy: () => `
      <h3>Every game</h3>
      <ul>
        <li>Count pips when you place: the number by each free corner is how many of the 36 rolls pay there. Spread your numbers and get brick and wood early.</li>
        <li>Keep your hand at 7 or fewer between turns, and trade with whoever is behind rather than the leader.</li>
      </ul>
      <h3>Variants</h3>
      <ul>
        <li><b>Friendly robber:</b> a slow start is protected, so a strong economy in the first turns matters a little less; once you pass 2 points, you are fair game.</li>
        <li><b>Harbors:</b> two harbor cities give Strongest Ports on their own. A 2:1 harbor next to your best producer pays twice.</li>
        <li><b>Event cards:</b> the deck remembers. After two 6s have gone, count on them less until New Year.</li>
        <li><b>Two players:</b> use neutral roads and settlements to cut your rival off; save tokens for a Forced Trade when they hoard what you need.</li>
      </ul>
      <h3>${name('fishing')}</h3>
      <ul><li>A corner on the lake or a fishing ground is worth more than its pips: fish buy roads and cards. Aim for 5 or 7 fish at once rather than spending in dribs.</li><li>Pass the old boot to the leader the moment you draw it.</li></ul>
      <h3>${name('rivers')}</h3>
      <ul><li>Roads and settlements along the rivers pay gold straight away; a bridge pays 3. Being poorest costs 2 points, so never let your gold run dry.</li><li>Gold buys exactly what you lack, twice a turn: it is a flexible second hand that cannot be robbed.</li></ul>
      <h3>${name('caravans')}</h3>
      <ul><li>Build where the trains will go: settlements beside two wagon paths score an extra point. Bid in the vote when the train's next wagon decides your point.</li><li>Wagons lengthen roads they sit on: they swing the Longest Road.</li></ul>
      <h3>${name('barbarians')}</h3>
      <ul><li>Every building invites an attack, possibly on your own coast. Inner hexes are safe from conquest.</li><li>Buy knights early, gather them on threatened coasts and strike together: prisoners are points, and losses pay gold.</li></ul>
      <h3>${name('traders')}</h3>
      <ul><li>Deliveries are points and gold. Plan a loop between two hexes that want each other's goods (quarry and castle, for instance).</li><li>Your roads make driving cheap; rivals' roads pay you. Upgrade the wagon early to move further and earn more per load.</li></ul>`,

    odds: () => {
      let rows = '';
      for (let n = 2; n <= 12; n++) {
        const ways = 6 - Math.abs(7 - n);
        const p = ways / 36;
        rows += `<tr class="${n === 6 || n === 8 ? 'hot' : n === 7 ? 'seven' : ''}"><td class="num"><b>${n}</b></td><td class="num">${ways}</td><td class="num">${(p * 100).toFixed(1)}%</td>` +
          `<td>${n === 7 ? 'no disc' : '<span class="pipdots">' + '●'.repeat(BH.PIPS[n]) + '</span>'}</td><td class="num">${(36 / ways).toFixed(1)}</td></tr>`;
      }
      return `
      <p>Two dice make 36 equally likely combinations; a total's <b>pips</b> (the dots on its disc) are how many make it. The event deck holds exactly one card per combination.</p>
      <div class="tablewrap"><table class="rt odds"><thead><tr><th class="num">Total</th><th class="num">Ways</th><th class="num">Chance</th><th>Pips</th><th class="num">Once every … rolls</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p>In Traders &amp; Barbarians 2 and 12 are re-rolled, so every other total comes up a little more often. With two players, two totals are produced each turn.</p>`;
    },
  };

  R.html = (tab) => (PAGES[tab] || PAGES.basics)();
  R.text = () => R.TABS.map((t) => PAGES[t.id]()).join('\n');
})(typeof globalThis !== 'undefined' ? globalThis : window);
