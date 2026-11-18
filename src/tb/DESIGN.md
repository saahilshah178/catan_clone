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
  seed, players: [{name, color, bot}],         // 4 players normally; 2 when variants.two (you + 1 bot)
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
