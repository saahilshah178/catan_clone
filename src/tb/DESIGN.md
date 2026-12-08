# Traders & Barbarians — design spec (shared by everyone building it)

The fourth game in this repository: the *Traders & Barbarians* expansion for the classic island game,
built on top of **Oakhaven** (`src/classic/`, the exact base-game rules). Everything here is new code in
`src/tb/` (namespace `TB`), forked from `src/classic/` where useful. **Nothing in `src/classic/`, `src/core/`,
`src/ui/`, `src/sf/` or their tests may change behaviour** — the three existing games must stay intact.
(Read-only reuse of shared helpers such as `BH.rand/BH.shuffle/BH.randInt/BH.PIPS` from
`src/core/boardgen.js` and `BH.Art` from `src/ui/art.js` is expected, exactly like the classic page does.)

The rulebook is `/root/.claude/uploads/5b9daa3d-5e1f-54b4-a067-6b7cf6f82f19/d28afb87-CN3089_CATAN___TB_Rulebook.pdf`
(24 pages; read with the Read tool, `pages: "4-8"` etc.). Rendered crops of its diagrams are in
`/tmp/claude-0/-home-user-catan-citiesknights-sim/5b9daa3d-5e1f-54b4-a067-6b7cf6f82f19/scratchpad/pdf/`.
Where this spec and the rulebook disagree, the rulebook wins — tell the orchestrator.

Wording: resources are **wood, brick, wool, wheat, ore** (terrain forest, hills, pasture, fields, mountains,
desert), exactly as in `src/classic/core/cards.js`. Player-facing text is our own plain-words paraphrase of the
rules (never paste rulebook prose verbatim); card and event *names* may match the rulebook. Artwork is original
procedural SVG (like the other games), drawn to evoke the real tiles.

Files / names
- Page `traders.html` (built by `build.mjs`), title "Traders & Barbarians", menu card in `src/menu/`.
- localStorage keys: `traders.save`, `traders.settings`, `traders.room`.
- Online room game id: `traders` (adapter in `server/rooms.js`, core loader `server/tbcore.js`).
- `src/tb/core/topology.js` `TB.topo`, `src/tb/core/cards.js` constants, `src/tb/core/boardgen.js`,
  `src/tb/core/engine.js` `TB.E`, `src/tb/core/sc_*.js` scenario modules, `src/tb/ai/bots.js` `TB.Bots`,
  `src/tb/ui/*` (`TB.Art`, `TB.Board`, `TB.UI`, dialogs, rules, net), tests in `test/tb/`.

## 1. Game setup options (the "New game" dialog and online lobby)

```
opts = {
  seed, players: [{name, color, bot}],         // 4 players normally (3 to 8; 5-8: sections 9 and 10); 2 when variants.two
  scenario: 'base' | 'fishing' | 'rivers' | 'caravans' | 'barbarians' | 'traders',
  variants: { friendlyRobber, harbors, events, two },   // booleans, freely combinable (see 7)
  target,                                       // optional override; default from scenario (+1 if harbors)
  board: { shuffleTiles, shuffleNumbers, numberMode: 'spiral'|'random', shufflePorts, fair },
}
```
Scenario names shown to people: Base game (variants only) · Fishing on Catan · Rivers of Catan ·
Merchant Trains · Barbarian Attack · Traders & Barbarians. Only one scenario at a time.

Default victory targets: base 10, fishing 10 (old-boot holder needs +1), rivers 10, caravans 12,
barbarians 12, traders 13. Harbors variant adds +1. Win is checked on your own turn ("at any point during your
turn"), as in classic.

## 2. Board geometry (all scenarios use the classic 19-hex island in its 18-hex sea frame)

Axial coordinates as `CL.GRID` (pointy-top, `x = √3(q + r/2)`, `y = 1.5r`, screen y down; land = ring ≤ 2).
Rows top→bottom are r = −2..2; the k-th hex (1-based, left→right) of row r has
`q = max(−2, −2−r) + k − 1`. Vertex k of a hex (as built by `CL.topo`) sits at angle `60k − 30`° with y down:
k0 upper-right, k1 lower-right, k2 bottom, k3 lower-left, k4 upper-left, k5 top. Edge k joins vertex k and k+1:
e0 right (vertical), e1 lower-right, e2 lower-left, e3 left (vertical), e4 upper-left, e5 upper-right.
Edge orientation classes (needed by Barbarian Attack): vertical {e0,e3}; "\"-slope {e1,e4}; "/"-slope {e2,e5}.

`TB.topo(grid, extras)` = the classic topology plus optional **plazas**: for a hex h and a list of corner
indices, add one extra vertex at the hex centre (`plaza: h`) and one edge from it to each listed corner
(`path: true, hexes: [h]`). Ids of ordinary vertices/edges must not depend on extras being present (append the
extras after all ordinary ones).

### Layouts per scenario (fixed parts; everything else shuffled per board options)
- **base**: classic tiles (4 forest, 4 pasture, 4 fields, 3 hills, 3 mountains, 1 desert), 18 discs (spiral A–R or
  random with red numbers apart), 9 harbours — exactly `CL.generateBoard`.
- **fishing**: the desert is replaced by the **lake** hex, placed at random in the inner 7 (ring ≤ 1); the
  other 18 tiles fill the rest at random. The 18 discs skip the lake (spiral or random). The lake has its own
  printed numbers **2, 3, 11, 12**. Six **fishing grounds** sit on the frame at coastal "V" notches; each is
  numbered (4, 5, 6, 8, 9, 10, shuffled) and serves 3 vertices: the notch vertex plus its two coastal
  neighbours along the two coast edges of the notch. Notches (shared edge between two outer hexes; the end of
  that edge touching the sea): (0,−2)|(1,−2) top; (0,−2)|(−1,−1); (2,−1)|(2,0); (2,0)|(1,1); (−2,1)|(−2,2);
  (−2,2)|(−1,2). The robber starts **off the board** (`robber: -1`).
- **rivers**: 4-hex river (−1,−1) mountains → (−1,0) hills → (−1,1) pasture → (−1,2) swamp; 3-hex river
  (1,−1) mountains → (1,0) hills → (1,1) swamp. Remaining 12 tiles: 4 forest, 2 pasture, 4 fields, 1 hills,
  1 mountains, shuffled. **Swamps** produce nothing (desert-like). Discs: set the 2 aside, lay the other 17
  skipping swamps (spiral from a corner, or random fair), then the 2 goes on the hex that has the 12 (that hex
  produces on 2 and 12; store as `nums: [12, 2]` or `num2`). **Bridge sites** (7): the 5 edges shared by
  consecutive river hexes and the 2 river-mouth coast edges ((−1,2)→(−1,3) and (1,1)→(1,2) direction, i.e. edge
  e1/e2 below each swamp toward the sea — use the edge between the swamp and the sea hex at r+1, same q).
  No roads on bridge sites. Robber starts on a swamp (either; pick the first).
- **caravans** (Merchant Trains): desert removed; the **watering hole** at the centre (0,0) (no number, no
  production); other 18 tiles shuffled on the rest; 18 discs skip the centre. Robber starts **off the board**.
  Train starting edges: the outward edge (the one not on the watering-hole boundary) from watering-hole
  vertices k0, k2, k4.
- **barbarians** (Barbarian Attack): fixed positions (shown "coastal C" / "inner I", with printed numbers):
  r=−2: (0,−2) C3, (1,−2) C8, (2,−2) **desert**; r=−1: (−1,−1) C9, (0,−1) I4, (1,−1) I5, (2,−1) C10;
  r=0: (−2,0) C12, (−1,0) I6, (0,0) I10, (1,0) I8, (2,0) C11; r=1: (−2,1) C4, (−1,1) I9, (0,1) I3, (1,1) C5;
  r=2: (−2,2) **castle**, (−1,2) C6, (0,2) C2.
  Coastal terrain (10): 2 hills, 2 forest, 3 pasture, 2 fields, 1 mountains, shuffled over the C spots;
  inner (7): 1 hills, 1 forest, 1 pasture, 2 fields, 2 mountains, shuffled over the I spots (one forest and
  one 11 disc are out of the game). Numbers as shown; with "shuffle numbers" on, deal {2,3,4,5,6,8,9,10,11,12}
  (one each) to the coastal hexes and {3,4,5,6,8,9,10} to the inner ones, red numbers never touching.
  1 barbarian starts on the 12 coastal hex and 1 on the 2 coastal hex (wherever those numbers are). No robber,
  no development deck of the base game, no Largest Army. The castle hex: no number. Its six edges are colour
  pairs for knight losses: die 1/6 = purple = "\" edges {e1,e4}… **use: 1/6 → orientation {e4,e1}, 2/5 →
  {e5,e2}, 3/4 → {e0,e3}** (draw the castle art with matching coloured dots). Coastal order for expelling:
  start at the coastal hex next to the castle on the left side ((−2,1)) and go clockwise:
  (−2,1) → (−2,0) → (−1,−1) → (0,−2) → (1,−2) → (2,−1) → (2,0) → (1,1) → (0,2) → (−1,2).
- **traders** (Traders & Barbarians): one pasture, one fields and the desert are out; the 3 **commodity
  hexes** at corners: **quarry** (2,−2), **castle** (−2,0), **glassworks** (0,2). Each has 4 interior paths
  from its 4 non-pure-coastal corners to a centre **plaza** (the two corners that touch only this hex and the
  sea get none). Its 3 coast edges carry **X markers**: no roads there. No settlement on the plaza. The other 16
  tiles (4 forest, 3 pasture, 3 fields, 3 hills, 3 mountains) shuffled; 16 discs (no 2, no 12) spiral/random,
  skipping commodity hexes. 3 barbarians start on edges: between (1,−2) and (1,−1); between (−1,0) and (−2,1);
  between (0,1) and (1,1). No robber, no base development deck, no Longest Road; Largest Army is used (knights
  from this scenario's deck).
- **two-player neutral spots** (Catan for Two, any scenario): the bottom vertex (k2) of hex (1,−2) and the top
  vertex (k5) of hex (−1,2).

Harbours: the 9 classic slots and bag for every scenario. "Fair" generation reuses the classic checks.

## 3. Constants (src/tb/core/cards.js)
- `COST.road {wood, brick}`, `settlement {wood, brick, wool, wheat}`, `city {wheat:2, ore:3}`,
  `dev {wool, wheat, ore}`, `bridge {brick:2, wood:1}`, `repair {brick:1, wood:1}`.
- Pieces: 15 roads, 5 settlements, 4 cities; rivers +3 bridges; barbarians +6 knights; traders 1 wagon.
- Bank 19 of each resource. Gold: 100 in coins (15×5 + 25×1), treat the supply as 100 (never runs out in play).
- Development decks: **base/fishing/rivers/caravans** use the classic 25 (14 knight, 5 VP, 2 road building,
  2 year of plenty, 2 monopoly). **barbarians**: 26 = 4 Capture, 14 Knighthood, 4 Swift Knight, 4 Treason.
  **traders**: 25 = 16 Knight, 3 Road Building, 3 Swift Journey, 3 Victory Point (three different names, e.g.
  Stonecutting, Glassblowing, Toolmaking).
- Fish tokens: 11 × one fish, 10 × two fish, 8 × three fish, 1 old boot (30, shuffled face down).
- Commodity tokens (traders): quarry stack 12 = 6 sand + 6 marble; glassworks stack 12 = 6 glass + 6 tools;
  castle stack 12 = 6 tools + 6 sand. Wanted: quarry wants **tools**; glassworks wants **sand**; castle wants
  **marble** and **glass**.
- Wagon board (traders), 5 columns (level 1..5):
  movement points 4, 5, 6, 7, 7; drive-off die range none, {6}, {5,6}, {4,5,6}, {3,4,5,6};
  commodity value (gold on delivery) 1, 2, 3, 4, 5; upgrade costs 1→2 {wood, wool, ore}, 2→3 {wood, wool, ore},
  3→4 {wood:2, wool, ore}, 4→5 {wood:2, wool, ore}; reaching level 5 = **1 VP**.
- Event deck: 36 cards (number + event) + New Year, in `TB.EVENT_CARDS`. Numbers follow the dice (one 2, two
  3s, … six 7s, … one 12). Sourced: all six 7s are Robber Attacks; 16 cards are A Beautiful Day; Plentiful Year 2;
  Robber Flees 4, 4; Trade Advantage 5; Epidemic 6, 8; Earthquake 6; Calm Seas 9, 12. Reconstructed (not verifiable
  from here; say so in a code comment): Conflict 3; Tournament 5; Good Neighbors 6; Helpful Neighbor 10, 11.
  So per number: 2 PY · 3 Conflict, BD · 4 RF, RF, BD · 5 TA, Tournament, BD, BD · 6 Epidemic, Earthquake, Good
  Neighbors, BD, BD · 7 RA×6 · 8 Epidemic, BD×4 · 9 Calm Seas, BD×3 · 10 Helpful, BD, BD · 11 Helpful, BD · 12 Calm Seas.
- Merchant Trains: 22 wagons. Barbarian Attack: 36 barbarians. Traders: 3 barbarians.
- Two-player: 20 trade tokens (5 each, 10 in the supply).

## 4. State (one JSON-serialisable object, as in classic)
Everything classic has, plus:
```
game: 'traders', scenario, variants: {friendlyRobber, harbors, events, two}, target,
extras: {plazas:[...]},       // whatever TB.topo needs to rebuild the topology from the state
hexes[h]: {terrain, num, num2?, letter?, conquered?, barbarians?}  // terrain may be lake|swamp|watering|castle|quarry|glassworks|ccastle|sea|...
robber: hex id or -1 (off board)
players[p]: classic fields + gold, fish: [values] (1|2|3), boot: bool, tradeTokens, bridges..., knightsLeft,
            prisoners, wagon: {v, level, cargo: null|'sand'|..., moved...}, delivered: n, neutral: bool
neutrals (two-player): two extra entries with neutral:true at the end of players? — NO: keep players = real
            seats only; neutral pieces are owned by p = 'n0' | 'n1'? Use numeric ids players.length+0/1 and a
            state.neutral = [{color}, {color}] list; E.pieces etc. accept them. (Engine author decides; document it.)
eventDeck: [...], event: current card, damaged: {edgeId: true}
fishSupply: [...], fishDiscard: [...]
bridges: edge -> player, wagons (caravans): edge -> {train}, trains: [{start, edges, head, ended}]
knights (barbarians): edge -> player, barbarians: hex -> count (barbarians scenario) | edge list (traders)
stacks (traders): {quarry:[...], glassworks:[...], ccastle:[...]}
awards: {longestRoad, largestArmy, strongestPorts, wealthiest}
```
`E.viewFor(state, p)` hides: rival hands (count only), rival dev cards, rival fish token values (count only),
the deck orders (dev deck, event deck, fish supply, commodity stacks), the rng/seed. Everything else is public
(gold, trade tokens, prisoners, cargo on wagons, delivered count).

## 5. Engine shape
Same API as `CL.E` (newGame, decision, apply, tryApply, actions, randomAction, clone, viewFor, …) so bots/UI
port easily. Phases: `setup` → `preroll` → `main` → `endturn` (scenario end-of-turn steps as pending
decisions) → next player's `preroll`; `over`. Scenario modules register in `TB.SC[id]` with hooks the core calls
(layout, setup tweaks such as "second placement is a city", production, seven, placement legality, extra
actions in main, end-of-turn steps, VP extras, road-length edge weight, viewFor hiding, enumeration for
`E.actions`). Every scenario action must be enumerable by `E.actions` (bots and fuzz depend on it) and every
pending decision must be answerable by `E.randomAction`.

## 6. Rules per module (summary; the rulebook has the detail)
**Friendly robber**: may not move the robber to a hex touching a building of a player with ≤ 2 VP (public VP,
hidden VP cards excluded). If no hex is valid, robber goes to the desert, and you steal from a player with a
building next to it with > 2 VP. **Harbors**: Strongest Ports (2 VP) to the first player with 3 VP of
buildings on harbour corners (settlement 1, city 2); passes to anyone with strictly more. **Events**: replace
the dice with the event deck (rebuild rules: 36 shuffled; 5 face down; New Year on them; the other 31 on top);
resolve the event, then produce/resolve 7 by the card's number. With barbarians/traders the C&K-less special
cases from the rulebook apply (Conflict, Robber Attacks, Robber Flees, Earthquake). **Two players**: neutral
settlements at the two spots, trade tokens (+2 settlement next to the desert, +1 coastal settlement, discard a
face-up knight for 2 once per turn), once per turn spend 1 (if your public VP ≤ opponent's) or 2 tokens for
Forced Trade (take 2 random cards, give back 2 of your choice) or Move Robber (to the desert, no steal); two
production phases per turn with different totals (re-roll if equal; with events always use the card); every
road you build makes you build a free neutral road, every settlement a free neutral settlement (or a road when no
spot); neutrals can hold Longest Road; neutral settlements never produce.
**Fishing**: grounds/lake produce on their numbers (settlement 1 token, city 2, drawn one at a time from the
active player clockwise; old boot revealed and kept face up). Max 7 fish tokens (boot not counted): once per turn
when you would take more, you may swap one. Supply empty → reshuffle discards. Robber may go on the lake (blocks all
four numbers), never on grounds. Spend on your turn (each action paid separately, overpay lost): 2 remove robber
from board; 3 steal 1 random resource; 4 take 1 resource of choice; 5 free road; 7 free development card. Boot:
give it on your turn to a player with ≥ your public VP; holder needs +1 VP to win. Fish are not resources (no hand
limit, can't be stolen or traded). Second setup settlement next to a ground or the lake: 1 random fish.
**Rivers**: bridges (2 brick + 1 wood, 0 VP, 3 per player, count as roads for Longest Road, must connect to own
road/building, not past an opponent's building, not via Road Building). Gold: +1 per settlement on a river-hex
corner, +1 per road on a river-hex edge (also in setup), +3 per bridge. Coins: trade resources→1 gold at your
bank rate; 2 gold → 1 resource of choice, max twice per turn; gold usable in player trades; not in hand size, not
stealable, not monopolisable. Wealthiest (+1 VP, unique most gold) and Poor (−2 VP, everyone tied for least gold).
**Merchant trains**: build ≥1 settlement/city in your action phase → at end of turn a voting round places one
wagon (bids of wool/wheat, everyone names a location; majority holder chooses; else most-voted location; else
most votes; else active player). Trains start at the 3 watering-hole edges, extend only at their head, never
branch, merge (and end) on meeting another train. Wagon on a road edge: +1 to that road's Longest Road length.
Building between 2 wagons (≥ 2 wagon edges at its corner): +1 VP.
**Barbarian attack**: every settlement/city built in the action phase triggers an attack (3 rolls, non-7,
distinct numbers, +1 barbarian on that coastal hex if < 3; 3 = conquered). Conquered hex: no production, nothing
built on its edges/corners. A building touching only conquered hexes (and the frame) is conquered: no VP, no
harbour. 7: discard, no robber, steal 1 random resource from a player of your choice. Development cards are
played the moment they are bought (any number per turn): Capture, Knighthood (knight on an empty castle edge),
Swift Knight (knight on any edge without a knight), Treason (2 gold, move 2 barbarians from 2 different coastal
hexes to 2 other unconquered coastal hexes, from the supply if short). End of turn: move knights (up to 3 edges
each, 1 wheat → 5; knights on castle edges must move; can't end on a castle edge or on another knight), then
expel: coastal hexes clockwise from (−2,1); victory when knights on its edges > barbarians (≥1); prisoners shared
(sole → all; else 1 each, a leftover to most knights there — dice on a tie — the other gets 3 gold; too few →
dice order, those without get 3 gold); hex liberated; then one die picks an edge orientation and every involved
knight on that orientation of that hex is removed (+3 gold each). 2 prisoners = 1 VP. Second setup placement is a
city (1 resource per adjacent hex). Coins as in rivers (no Wealthiest/Poor).
**Traders**: re-roll 2 and 12. 7: discard, then move 1 barbarian to an edge without one; if it has a road,
steal from that road's owner. Coins as in rivers; each player starts with 5 gold. Roads may go on interior paths
and on barbarian edges, never on X edges; no settlement on a plaza. Wagon upgrade (action phase, costs above).
End of turn: move your wagon (MP per level; edge cost 2, 1 on your road, 1 + 1 gold to the owner on a rival road,
+2 if a barbarian is on it; whole edges only; once per wagon move 1 wheat → +2 MP; entering a plaza ends movement:
deliver if wanted (token to your VP pile + gold = column value), then draw from that hex's stack if empty-handed).
Drive off: stop on a corner touching a barbarian edge, roll a die; in range → move it to any free edge (no steal);
once per barbarian per turn. Dev cards: Knight (move a barbarian to a free edge; on a road → steal from its
owner), Road Building (2 free roads), Swift Journey (a second wagon move this turn), Victory Point. Second setup
placement is a city (1 card per hex); your wagon starts on its corner.

## 7. Core engine and scenario hooks (as built; engine.js has the full reference in its top comment)

Load order: `src/core/boardgen.js`, `src/classic/core/{topology,cards,boardgen}.js` (the board generator reuses
`CL.GRID`, `CL.boardInfo`, `CL.spiralOrder` and the fairness checks), then `src/tb/core/{topology,cards,boardgen,engine}.js`,
then the `src/tb/core/sc_*.js` modules. Tests: `test/tb/load.js` loads all of that (set `globalThis.TB_CORE_ONLY` to skip
the modules); `node test/tb/rules.js`, `node test/tb/fuzz.js [games] [maxActions] [filter] [only]`.

**Board** — `TB.generateBoard(box, scenario, opts)`; the state keeps `grid`, `extras` ({plazas}), `hexes`, `ports`,
`robber`, `layout` (all static scenario geometry: see the top of boardgen.js — fish grounds with vertices, lake,
rivers/riverFlow/bridgeSites/swamps/twelve, wateringHole/trainStarts, castle/coastal/inner/coastOrder/castleEdges/
barbarianStart, commodity/plazas/xEdges/barbarianStarts, neutralSpots, coast). `hexes[h].nums` lists every number a hex
produces on (lake, the rivers 12+2 hex); always read numbers with `E.hexNums(hx)`. Barbarian Attack starts with
`hexes[h].barbarians = 1` on the 12 and 2 hexes; Traders' barbarian edges are only in `layout.barbarianStarts` (the
module copies them into its own state). Edge orientation: every edge has `orient` 0 (e0/e3), 1 (e1/e4), 2 (e2/e5).
Note: on screen (y down) e1/e4 slope like "/" and e2/e5 like "\" — §2 has the glyphs swapped; the classes are right.

**State additions** — `variants`, `layout`, `extras`, `devDiscard`, `neutrals`, `strongestPorts`, `coins`,
`diceTurn` (this turn's rolls/cards), `steps` (automatic step queue), `eventDeck` (top first), `event`, `damaged`
({edge: true}), `tokenSupply`, `gifts` (Good Neighbors, transient), `diceQueue`/`dieQueue` (fixed dice for tests);
players get `gold` (always) and `tradeTokens` (two players). Awards stay classic-shaped: `largestArmy`,
`longestRoad`, `strongestPorts` (`E.awards(state)` returns all three). `flags.sc` is a per-turn scratch object for
modules (reset every turn), `flags.goldBuys`, `flags.tokens`, `flags.knightTokens`.

**Neutrals (Catan for Two)** — `players` holds only the 2 seats; neutrals are ids 2 and 3 (`players.length + i`),
described by `state.neutrals = [{id, name, color}]`. Their pieces use those ids in `buildings`/`roads`;
`E.seats(state)` = [0,1,2,3]; `roadLen` has one entry per seat; `E.isNeutral(state, p)`.

**Module API** (`TB.SC[id]`, every member optional; helpers in `TB.E.K`): config `target, devDeck, dev, devImmediate,
devReshuffle, robber, largestArmy, longestRoad, gold, startGold, tradeTokens, limits`; hooks `layout, init, setupKind,
canSettle, canCity, canRoad, edgePiece, roadWeight, roadSig, cost, onBuild, hexBlocked, production, afterProduce,
reroll, seven, robberOk, desertHex, onRobber, eventEffect, tokenRobber, tradeTokens, buildingActive, vp, targetFor,
pieces, turnStart, endTurn, viewFor`; tables `actions {t: {phases, apply, list, random?}}`, `decisions {type: {apply,
list, random?, auto?}}`, `steps {k: fn}`. Handlers must validate (K.need) before changing anything: a refused action
must leave the state untouched. Every module action must be listed by `list` and every module decision must have a
`list` (or `random`) so bots and the fuzz test can always answer. Development cards removed from play for good go
to `state.devAside` (the fuzz test counts deck + hands + played + devDiscard + devAside).

## 8. The table (src/tb/ui) and scenario UI plug-ins (as built)

`traders.html` = `src/ui/styles.css` + `src/tb/ui/styles.css`, and the scripts of §7 followed by `src/tb/ai/bots.js`,
`src/tb/ai/sc_*.js`, `src/classic/ui/art.js`, `src/tb/ui/{art,board,rules,app,net?,dialogs}.js`, then `src/tb/ui/sc_*.js`
(any present, name order; build.mjs picks them up). `TB.Board.render(state, view)` draws every island from
`state.layout` plus the scenario pieces in the module state (bridges, trains/wagons, knights, barbarians on hexes or
edges, players' wagons). A plug-in registers
```
TB.UI.scenarios[id] = {
  claims: [types],                           action/decision types it handles (kept out of the generic chooser)
  layers(ctx, state) -> {tiles, marks, edges, pieces, top, hide: ['knights'|'barbarians'|'wagons'|'trains'|
                         'bridges'|'robber'|'grounds'|'bridgeSites'|'xEdges']}
  panels(state, me, d) -> [{id, title, html, note?}]        panels under the hand
  actions(state, me, d) -> [{label, act? | run?, why?, primary?, icon?, banner?}]   buttons in the build panel
  decisions: {type(d, state, me) -> {title, body, actions, cls?, peekable?} | null} dialogs for its decisions
  targets(state, d, me, ui) -> {verts, edges, hexes, onV, onE, onH} | null           board click targets
  banner(state, d, me) -> {title, detail, btns} | null
  standings(state, p) -> html,  ACT: {name(ds, el, ev)}       (data-act handlers for its own html)
}
```
Until a type is claimed, the generic chooser plays it: decisions with no dialog list `E.actions` as described buttons
(or board targets when actions carry v / e / hex, two clicks for {from, to} spots, see `TB.UI.SPOT_KIND`), and main /
preroll actions with no control appear under "Island actions". `test/tb/flows.js` plays every scenario this way.

## 9. Five and six players (the 5–6 player extension)

Sources: the Traders & Barbarians 5–6 rulebook (2025 edition; the 2020/2023 edition for counts the newer one
leaves out) and the publisher's paired-players sheet. A game with 5 or 6 entries in `opts.players` is a 5–6
player game; there is no separate option. 3–4 player games and Catan for Two are untouched (same seed, same
actions, same game). Catan for Two with 5 or 6 players is refused by `newGame` ("Catan for Two is a two-player
game: it cannot be played with 5 players."); more than 8 players is refused too (7 and 8: section 10).
`TB.supportsBig(id)` says whether a scenario can be played with 5–8 (all six can; `TB.BIG_READY` lists them; a
module may set `big: false`).

### The paired turn (engine)
- `state.paired` (true with 5–6), `state.p2` (player 2's seat while their part is under way, else null),
  `state.cur` stays player 1 for the whole turn, `state.turn` counts player-1 turns only.
- `E.second(state)` = `(cur + 3) % n` when paired, else -1; `E.actor(state)` = `p2 ?? cur`.
- Player 1 plays a normal turn, end of turn included (scenario end-of-turn decisions: voting round, knight moves
  and expelling, wagon move). When everything has settled the engine starts player 2's part: player 1's new
  development cards become playable, the per-turn flags (`state.flags`, including `flags.sc`) are fresh, `p2` is
  set, the phase is `main`, and a log entry `{kind: 'pair', p}` is written (hook `pairStart(state, p2)` for
  modules). `E.decision` is then `{type: 'main', player: p2, paired: true}`.
- Player 2 may trade with the supply (ports, coins), build, buy, play one development card (not one bought in
  this part), and take the scenario's own actions. They never roll and never trade with players:
  `offer_trade` is refused ("As player 2 you may trade only with the supply, not with other players.") and never
  listed; `E.canOfferTrade(state, p)` is false for them (`E.canTrade` still answers "may trade with the
  supply"). Their `end_turn` runs the scenario's `endTurn(state, p2)` hook as for player 1, then the turn passes
  to `cur + 1`.
- Winning: checked for the acting seat only (`E.actor`). Player 1 winning ends the game before player 2 acts;
  player 2 reaching the target during their part wins at once; a seat that reaches the target on someone else's
  part wins when its own next part begins.
- `E.viewFor` passes `paired`/`p2` through; `E.migrate` gives older saves `paired: false, p2: null`.

### Components (cards.js)
- Supply 24 of each resource (`TB.BIG.supply`). Development decks: `base_big` 34 (20 knight, 5 VP, 3 road
  building, 3 invention, 3 monopoly) for base, fishing, rivers and merchant trains; `traders_big` 37 (+6 knight,
  +3 road building, +3 swift journey: 22/6/6/3); Barbarian Attack keeps its 26. The engine picks
  `TB.DEV_DECKS[deck + '_big']` when it exists.
- Fishing: 44 tokens (`TB.FISH_TOKENS_BIG` 15 x 1, 15 x 2, 13 x 3, boot), lakes `[[2,3,11,12],[4,10]]`,
  grounds `[4,5,5,6,8,9,9,10]`. Merchant Trains: 33 wagons. Barbarian Attack: 48 barbarians, 6 knights each.
  Traders: stacks of 18 (`TB.STACKS_BIG`, 9 of each kind), still 3 barbarians, 5 gold each. Rivers: 3 bridges
  each, 20 more coins (the supply is treated as unlimited anyway).
- Variants: the 5–6 rulebooks change nothing: Friendly Robber keeps its 2-point shield, Strongest Ports its 3 points
  (+1 to win), the event deck its 36 cards (revealed by player 1 only). Targets do not change.

### Islands (boardgen.js; axial {q, r}, the k-th hex of a row is the k-th q present in it)
`TB.generateBoard(box, scenario, {players: n, ...board})` with n >= 5 lays the 5–6 island (`TB.LAYOUTS_BIG`).
The 30-hex island is `CL.GRID_BIG` (rows r = -3..3 of 3-4-5-6-5-4-3 hexes; row r runs q = max(-3, -3-r) ..
min(2, 2-r)). Traders uses `TB.GRID_TB`: every hex within 3 of the centre is land (rows of 4-5-6-7-6-5-4), ringed
by 24 sea hexes. `TB.boardInfo(grid)` describes either. Ports: base uses the Oakhaven 5–6 slots and bag
(`CL.generateBoard`); fishing, rivers, merchant trains and barbarian attack use the eleven harbours every T&B
5–6 diagram shows, as [q, r, side]: (1,-3,e4) (2,-3,e5) (2,-2,e0) (1,1,e0) (-1,3,e0) (-2,3,e1) (-3,3,e2)
(-3,2,e3) (-3,0,e3) (-1,-2,e3) (0,-3,e3); traders its own eleven (below). The port bag is `CL.BIG.PORT_BAG`.
Fair checks use the loosened `CL.BIG_CLUMPS`; random numbers on the big islands are settled by pairwise swaps.
- **base**: exactly `CL.generateBoard(box, {players: 5, ...})` (two deserts, 28 lettered discs, robber on the
  first desert).
- **fishing** (diagram p.5): both deserts become lakes, placed at random among the 14 inner hexes (layer >= 2);
  `layout.lakes = [a, b]` (`layout.lake` = a) with numbers [2,3,11,12] and [4,10]; 28 discs elsewhere (spiral
  skipping the lakes, or random). Eight fishing grounds on the frame pieces without a harbour, at the notches
  between (1,-3)|(2,-3), (2,-3)|(2,-2), (2,-1)|(2,0), (1,1)|(0,2), (-3,3)|(-2,3), (-3,2)|(-3,3), (-3,0)|(-3,1),
  (-2,-1)|(-3,0); numbers shuffled. Robber off the board.
- **rivers** (diagram p.6): `layout.rivers` = [(-2,0) mountains → (-2,1) hills → (-2,2) pasture → (-2,3)
  swamp, mouth toward (-2,4)], [(-1,-1) mountains → (0,-2) hills → (1,-3) swamp, mouth toward (1,-4)], and the
  new river [(0,0) mountains → (1,0) pasture → (2,0) pasture, mouth toward (3,0)] which has no swamp. 10 bridge
  sites (each crossing and each mouth), `riverFlow` from the shared sides. The other 20 hexes: 6 forest, 3
  pasture, 6 fields, 3 hills, 2 mountains (`TB.RIVER_TILES_BIG`); 28 discs skipping the swamps; the 2 is NOT moved
  onto the 12's hex (`twelve: -1`). Robber on the swamp (-2,3).
- **caravans** (diagram p.7): watering holes at (-1,-1) and (0,1) (`layout.wateringHoles`, `wateringHole` = the
  first); six train starts, three per hole (`trainStarts[i] = {k, v, e, hole, holeIndex}`), so `state.trains` has
  six trains. 28 discs on the 28 other hexes.
- **barbarians** (diagram p.8, printed): castles at (-3,0) and (2,0) turned the same way (`layout.castles`,
  `castle` = the first; `castleEdges` lists the sides of both), deserts at (2,-1) and (-3,1). Coastal (C) and
  inner (I) hexes with their printed numbers:
  r=-3: C12 C9 C3 · r=-2: C4 I5 I10 C8 · r=-1: C5 I11 I6 I3 desert · r=0: castle I8 I10 I4 I6 castle ·
  r=1: desert I3 I8 I11 C9 · r=2: C6 I4 I9 C10 · r=3: C2 C5 C11.
  Coastal terrain 3 hills, 3 forest, 2 pasture, 2 fields, 2 mountains; inner 2 hills, 2 forest, 3 pasture, 4
  fields, 3 mountains. Barbarians start on the 12 and the 2. Expelling starts at the 5 beside the left castle,
  (-2,-1), and goes clockwise round the twelve coastal hexes. An attack roll of 5 or 9 lands a barbarian on both
  hexes with that number.
- **traders** (diagram p.11, printed): 37 land hexes. Commodity hexes `layout.commodityList [{hex, key, old}]`:
  quarry (0,-3) old, glassworks (3,-3), glassworks (-3,0), castle (0,0), quarry (3,0), quarry (-3,3), glassworks
  (0,3) old (`layout.commodity` keeps the first hex of each kind). Old (3–4 player) hexes: interior paths to the 4
  corners that touch other land, their 3 coast sides are X sides; new hexes: six paths, coast sides take roads,
  all six corners take buildings. Deserts (0,-2) and (0,2). Printed discs:
  r=-3: Q 6 10 G · r=-2: 4 D 3 12 8 · r=-1: 3 5 10 5 9 11 · r=0: G 8 12 castle 2 6 Q · r=1: 11 9 4 9 5 3 ·
  r=2: 6 2 11 D 4 · r=3: Q 10 8 G. The 28 terrain hexes of both boxes are shuffled onto the numbered spots.
  Barbarians on the sides (2,-3)|(2,-2), (-2,0)|(-3,1), (0,2)|(1,2). Ports [q, r, side]: (1,-3,e4) (0,-3,e3)
  (-1,-2,e3) (-3,0,e3) (-3,2,e3) (-3,3,e2) (-1,3,e1) (0,3,e0) (2,1,e0) (3,-2,e0) (3,-3,e5). 2 and 12 are not
  rolled again with 5–6 players. Every hex of a kind draws from that kind's one stack.

### Reconstructions (not exactly readable from the rulebook; our own layout of the same size and counts)
- Fishing: the exact notches of the eight grounds and the ports of the frame were read off a small diagram; the
  two lakes' positions are random inside the inner area, as the rulebook says. Which lake gets which numbers is
  ours (the first one drawn gets the 3–4 player lake's numbers).
- Rivers: river mouths (the side each river leaves by) follow the art as closely as it can be read.
- Traders: port sides and the three barbarian sides are read from the diagram; the board's port types follow the
  shuffled bag, as for every other island here.
- Merchant Trains: the resolution of a vote is the existing 3–4 player rule (majority first), which the 5–6
  rulebook says applies "as normal"; player 2's own voting round has player 2 as the active player (bids from
  player 2 round the table; player 2 places when nobody bids or votes are tied).
- Barbarian Attack: player 2's buildings set off attacks as player 1's do; the expel at the end of player 2's
  part resolves prisoners in table order from player 2.

## 10. Seven and eight players (this project's own 7–8 box)

There is no 7–8 player extension in print for this game. This box is our own design, made in the spirit of the
5–6 extension: it keeps every 5–6 rule (section 9) and grows the islands, the supply, the decks and each
scenario's pieces again by about as much as the 5–6 box grew the 3–4 game. It shares its 44-hex island, tiles,
discs and ports with the 7–8 box of the classic game (`CL.GRID_HUGE`, `CL.HUGE`). A game with 7 or 8 entries in
`opts.players` is a 7–8 game (`TB.isHuge(n)`); 3–6 player games are untouched (same seed, same actions, same
game), Catan for Two with 7 or 8 is refused as with 5 or 6, and more than `TB.MAX_PLAYERS` (8) is refused.

### Rules
- `state.huge` (true with 7–8; such a game is also `paired`, so every 5–6 rule and every `paired` branch
  applies). `E.migrate` gives older saves `huge: false`.
- Player 2 is **four** seats to the left of player 1 (`TB.HUGE.pairOffset`; with eight, the one opposite):
  `E.second(state)` = `(cur + 4) % n`. Everything else about the paired turn is section 9's.
- Targets, points, building costs and pieces per player do not change; the variants work unchanged.

### Components (cards.js, "seven and eight players")
- Supply 30 of each resource (`TB.HUGE.supply`). Development decks: `base_huge` 43 (26 knight, 5 VP, 4 road
  building, 4 invention, 4 monopoly) for base, fishing, rivers and merchant trains; `traders_huge` 46 (27/8/8/3);
  Barbarian Attack keeps its 26. The engine picks `TB.DEV_DECKS[deck + '_huge']` first, then `_big`.
- Fishing: 58 tokens (`TB.FISH_TOKENS_HUGE` 19 x 1, 20 x 2, 18 x 3, boot), the two lakes keep the 5–6 numbers,
  ten grounds `[4,4,5,5,6,8,9,9,10,10]`. Merchant Trains: 44 wagons. Barbarian Attack: 60 barbarians
  (`TB.BARB_HUGE`), 6 knights each. Traders: stacks of 24 (`TB.STACKS_HUGE`, 12 of each kind), 4 barbarians
  (`TB.TRADERS_BARBARIANS_HUGE`), 5 gold each. Rivers: 3 bridges each.

### Islands (boardgen.js: `HUGE_KIT`, `TB.LAYOUTS_HUGE`; axial {q, r} as in section 9)
`TB.generateBoard(box, scenario, {players: n})` with n >= 7 lays the 7–8 island. Every scenario but Traders &
Barbarians uses `CL.GRID_HUGE`: land q in [-3, 3], r in [-4, 3], q + r in [-4, 3] (rows of 4-5-6-7-7-6-5-4 = 44
hexes) in a frame of 26 sea hexes; its 13 port slots are `CL.boardInfo(CL.GRID_HUGE).portSlots`, the port bag
`CL.HUGE.PORT_BAG`, fair checks `CL.HUGE_CLUMPS`. The 5–6 layout code (`LB.*`) is shared: each layout takes a kit
(`BIG_KIT` for 5–6, unchanged; `HUGE_KIT` for 7–8).
- **base**: exactly `CL.generateBoard(box, {players: 7, ...})` (two deserts, 42 discs lettered A..Y, Za..Zq,
  robber on the first desert).
- **fishing**: both deserts become lakes at random among the inner hexes (layer >= 2), numbered [2,3,11,12] and
  [4,10]; 42 discs elsewhere. Ten fishing grounds, one at every notch of the frame without a port, between
  (1,-4)|(2,-4), (3,-3)|(3,-2), (3,-1)|(3,0), (3,0)|(2,1), (1,2)|(0,3), (-1,3)|(0,3), (-3,3)|(-2,3),
  (-3,2)|(-3,3), (-3,0)|(-3,1), (-1,-3)|(-2,-2); numbers shuffled. Robber off the board.
- **rivers**: four rivers. [(-2,0) mountains → (-2,1) hills → (-2,2) pasture → (-2,3) swamp, mouth toward
  (-2,4)], [(-1,-2) mountains → (0,-3) hills → (1,-4) swamp, mouth toward (2,-5)], [(1,-2) mountains → (2,-2)
  pasture → (3,-2) pasture, mouth toward (4,-3)] and the new [(0,0) mountains → (0,1) hills → (0,2) fields →
  (0,3) pasture, mouth toward (-1,4)], the last two without a swamp. 14 bridge sites (10 crossings, 4 mouths).
  The other 30 hexes: `TB.RIVER_TILES_HUGE` (9 forest, 5 pasture, 7 fields, 5 hills, 4 mountains); 42 discs
  skipping the swamps; the 2 stays where it falls. Robber on a swamp.
- **caravans**: three watering holes in a triangle round the middle, (-1,-2), (2,-2) and (-1,1); nine train
  starts, three per hole. The two deserts and one forest stay in the box, and so does the last disc of the
  spiral (Zq, a 10): 41 discs on the 41 other hexes.
- **barbarians** (printed, all ours): castles at (3,-1) (right), (-1,3) (bottom) and (-3,0) (left), turned the
  same way; a desert at (1,-4) (top). Coastal (C) and inner (I) hexes with their printed numbers:
  r=-4: C6 desert C3 C9 · r=-3: C2 I3 I9 I5 C4 · r=-2: C11 I5 I6 I2 I9 C10 · r=-1: C5 I8 I12 I11 I4 I5 castle ·
  r=0: castle I10 I4 I6 I10 I4 C9 · r=1: C3 I6 I10 I3 I8 C12 · r=2: C4 I11 I8 I9 C11 · r=3: C8 C5 castle C10.
  16 coastal hexes (4 hills, 4 forest, 3 pasture, 3 fields, 2 mountains) and 24 inner ones (4 hills, 5 forest,
  5 pasture, 5 fields, 5 mountains). Every coastal number but 2, 6, 8 and 12 is on two coastal hexes, so an
  attack lands a barbarian on each. Barbarians start on the coastal 2 (-1,-3) and 12 (2,1). Expelling starts
  at (-3,-1), beside the left castle at its upper left, and goes clockwise round the 16 coastal hexes.
- **traders**: its own 52-hex island `TB.GRID_TBH`: land q in [-3, 4], r in [-4, 3], q + r in [-4, 4] (rows of
  5-6-7-8-8-7-6-5) ringed by sea. Commodity hexes: quarry (0,-4) old, glassworks (4,-4), glassworks (-3,-1),
  castle (-1,0), castle (2,-1), quarry (4,0), quarry (-3,3), glassworks (1,3) old (the six corners of the
  island, as on the 37-hex island, and two castles left and right of the middle). Deserts (1,-3) and (0,2).
  Printed discs (the 42 of the 7–8 bag):
  r=-4: Q 8 5 12 G · r=-3: 6 4 D 3 6 2 · r=-2: 9 3 5 6 11 4 8 · r=-1: G 5 10 2 4 castle 12 9 ·
  r=0: 9 11 castle 11 10 6 10 Q · r=1: 5 10 12 8 3 11 5 · r=2: 9 3 9 D 8 4 · r=3: Q 10 4 2 G.
  Ports [q, r, side]: (1,-4,e4) (2,-4,e5) (3,-4,e5) (4,-3,e5) (4,-2,e0) (3,1,e0) (2,2,e1) (0,3,e1) (-1,3,e2)
  (-3,2,e2) (-3,1,e3) (-2,-2,e3) (-1,-3,e4). Four barbarians on the sides (2,-3)|(2,-2), (2,0)|(2,1),
  (-1,2)|(-1,1), (-1,-2)|(-1,-1). 2 and 12 are not rolled again (as with 5–6). Every hex of a kind draws from
  that kind's one stack (both castles from the castle stack).
- The printed discs of Barbarian Attack and Traders & Barbarians were chosen with a search so that no 6 and 8
  touch and no two equal numbers are neighbours; every layout was checked over many seeds in the fuzzer
  (`node test/tb/fuzz.js 30 30000 huge`) and in bot games at 7 and 8 (`node test/tb/sim.js`).

### The table and the room
- New game and the lobby offer 4 to 8 players (`U.PLAYER_COUNTS`); the 7th and 8th solo rivals are Silas and
  Thea; the note under the count says the 7–8 box is this game's own. `U.HUGE_NOTES` says what each 7–8 island
  holds. The standings get a tighter layout (`.prows.crowd`) for 7–8 rows; the board's viewBox fits the bigger
  islands as it does the 5–6 ones. The rulebook has a "Seven or eight" tab.
- Rooms: `server/rooms.js` takes 4 to 8 seats for every game already; nothing in the traders entry changes.
