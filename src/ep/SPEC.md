# Corsair Reach — design spec (the explorers & pirates game)

Corsair Reach is this repo's fourth game: the rules of the *Explorers & Pirates* expansion (final
scenario, from the 2025 rulebook), 3–6 players (5–6 with the extension's chart, box and paired-players turn:
see "Five and six players" at the end), first to **17 VP on their own turn** (or their own part of one) wins. Like the
other games it has original art and original names for proper nouns. Resource and piece names follow the
rest of the repo: wood, brick, wool, wheat, ore, gold; road, settlement, harbor settlement, ship,
settler, crew, pirate ship, fish haul, spice sack.

Namespace `EP` (like `SF` for Saltwind Isles). Game id `explorers`. Page `explorers.html`.

| File | Holds |
|---|---|
| `src/ep/core/topology.js` | `EP.topo(grid)` — same geometry as `src/sf/core/topology.js` |
| `src/ep/core/cards.js` | constants: terrains, costs, limits, regions, spice abilities, mission tracks |
| `src/ep/core/boardgen.js` | `EP.generateBoard(box, opts)` — the chart, the island shuffle, the region bags |
| `src/ep/core/engine.js` | `EP.E` — the rules |
| `src/ep/ai/bots.js` | `EP.Bots` — easy/medium/hard bots and the hint advisor |
| `src/ep/ui/*` | art, board renderer, app, dialogs, rulebook text, online client, styles, page |

Scripts load in this order (browser and Node): `src/core/boardgen.js` (BH.rand, BH.randInt, BH.shuffle,
BH.PIPS), `src/ui/art.js` (BH.Art — UI only), then the `src/ep/...` files.

## The chart (boardgen.js — already written)

Pointy-top hexes, 7 rows. `state.grid[i] = {q, r}` (axial), `state.hexes[i]`:

```
{ terrain, num, region, hidden, fixed?, frame? }      // as dealt
fixed: the pasture printed on the frame (west tip); frame: the sea hex printed on the frame (east tip,
row 4 doubled column 22 — the box has 23 sea hexes plus this one). No pirate ship may be placed on the frame.
terrain: forest | hills | pasture | fields | mountains | gold | spice | fish | sea | council | null (hidden)
region:  'start' | 'parrot' | 'goose' | null   (null = open sea and the council isle)
hidden:  true until explored (terrain null, num 0)
```

Fields the engine adds to a hex when it is explored:

```
fish hex:   shoal: 1..6, fish: false        // fish = a fish haul lies on the shoal
spice hex:  spice: 'swift'|'pirate'|'fastgold', bonus: 5|4 (pirate kind only: parrot 5, goose 4),
            sacks: n (sacks still on the farm), crews: [p...] (players with their crew here, max 1 each),
            taken: [p...] (players who already loaded their one sack from this farm)
gold hex:   lair: { crews: [p, p, ...] (one entry per crew piece, in the order placed), captured: false }
            num: 0 until captured, then the number from the lair token
land hex:   num from the region's disc stack
```

`state.bags` (secret; `E.viewFor` replaces it with counts): `{ parrot: {tiles, discs}, goose: {tiles, discs},
lairs: [numbers] }`. Exploring a hidden hex pops the next tile from its region's bag (a land hex then pops a
disc); capturing a lair pops a lair number. This is the same randomness as face-down hexes, and keeps all
hidden information out of the board.

Derived places (compute from topology, cache per state if useful):

- **Starting harbor spots**: vertices touching ≥1 `region:'start'` hex and ≥1 sea/council hex (14 of them,
  the east coast — the west coast touches only the frame).
- **Anchors**: the council hex's top and bottom corners (min and max y).
- **No-pirate hexes**: sea/fish hexes adjacent to a `region:'start'` hex, and the frame sea hex (`frame: true`;
  ships still sail its edges).
- **Coastal vertex**: touches an explored `sea` or `fish` hex.

## Rules, decided

Where the rulebook is silent the choice below is the rule; keep it consistent everywhere (engine, bots,
rulebook text).

### Setup
1. Each player gets 2 gold. Player order is random (`opts.first` overrides); the log says who starts.
2. Round 1, clockwise from the first player: place a **harbor settlement** on a starting harbor spot
   (distance rule applies to everything).
3. Round 2, counter-clockwise (last player first): place a **settlement** on any vertex of the starting island.
4. Round 3, clockwise: place a **road** touching that settlement, then a **ship carrying a settler** on a
   sea edge touching the harbor settlement.
5. Each player takes 1 resource for each hex touching their settlement (not the harbor settlement).
6. The first player starts.

### Turn: production → action → movement
**Production.** Roll 2 dice (`roll` action, optional `fixed` for tests like SF).
- Not 7: every hex with that number produces. A standard land hex gives 1 resource card per settlement *or*
  harbor settlement on it (harbor settlements are not doubled). A captured gold field gives 2 gold per
  building. Bank shortage as in the base game (if the bank can't pay everyone a resource, nobody gets it,
  unless only one player is owed — they get what is left). Then every player who received **nothing from a
  producing hex** this roll (no resource cards and no gold from a captured gold field) takes 1 gold.
- 7: no production and no compensation gold. Every player with more than 7 resource cards discards half
  (rounded down; gold is not a card). Then the roller **activates their pirate ship**:
  remove any opponent's pirate from the board (back to its owner), then place/move your own pirate ship to a
  different explored sea or fish hex that is not adjacent to the starting island (and not the hex it just
  left; never the frame sea hex). Placing it on a shoal with a fish haul returns the haul to the supply.
  Then steal 1 random resource card from one opponent with a ship on an edge of that hex (you choose if
  several); if that player has no resource cards you take 1 gold from them instead (if they have none,
  nothing).
- Only one pirate ship is ever on the board. Its owner never pays tribute to it.

**Action phase** (any order, any number of times unless stated):
- *Trade with players*: the active player offers any mix of resources and gold to one or all opponents
  (like Saltwind Isles' offers; replies accept/decline). Opponents cannot trade with each other.
- *Supply 3:1*: give 3 of one resource, take 1 other resource **or** 1 gold.
- *Buy with gold*: 2 gold → 1 resource of your choice, **at most twice per turn**.
- *Fast Gold* (spice ability): 1 resource → 1 gold, once per turn (twice with crew on both Fast Gold farms).
- *Build*:
  - road (wood, brick): on explored land, touching your road/settlement/harbor; not through an opponent's building.
  - settlement (wood, brick, wool, wheat): end of your road, distance rule. 1 VP.
  - harbor settlement (2 wheat, 2 ore): replaces one of your **coastal** settlements (the settlement goes
    back to your supply; max 4 harbor settlements). 2 VP. Holds any pieces within 1 large piece (settler, fish
    haul) or 2 small (crews, spice sacks); fish hauls and spice sacks get there only by unloading a ship.
  - ship (wood, wool): on an **empty** sea edge (no ship on it) touching one of your harbor settlements. Max 3
    ships; with none left you may name one of your ships on the board to scrap (it and its cargo go back to the
    supply) and build the new one (the scrapped ship's edge counts as empty once it is gone). Building is free
    of tribute. A ship whose edge explores when it is built does not sail in the coming movement phase.
  - settler (wood, brick, wool, wheat): put onto an empty slot pair of one of your harbor settlements or of one of
    your ships touching one of your harbor settlements. Max 2.
  - crew (wool, ore): onto a free slot of one of your harbor settlements or of your ships touching one of your
    harbor settlements. Max 9 (crews on lairs and farms still count against the 9 until they return).
  - Settler/crew with no room anywhere: you may name one piece in one of those places to send back to your
    supply first (allowed only when no slot is free). A fish haul or spice sack sent back goes to the general
    supply (a sack does not go back to its farm, and you still may not take another from that farm).
- Edges/vertices shared between an explored and an unexplored hex can't take roads or settlements.
  Nothing may be built on a gold field before its lair is captured, nor on a spice farm until **you** have a
  crew on it (for a vertex/edge: every hex it touches must be explored, at least one must be land, and none
  may be an uncaptured gold field or a spice farm without your crew).
- `end_actions` → movement phase.

**Movement phase.**
- *Movement points*: each ship 4 MP; paying 1 wool for a ship (`buy_move`, before or during that ship's
  movement) makes it 6. Swift Voyage adds +1 (+2 with both farms) on top. A spice farm's ability works the
  moment your crew lands there: landing a crew on a Swift Voyage farm gives each of your ships that may still
  move this turn (not `done`) +1 MP at once.
- Ships move edge by edge along edges that touch at least one explored sea/fish hex (a board-boundary edge of
  a sea hex counts; the council isle's edges touch sea, except the one it shares with the starting island's
  middle hex: that edge lies between the council isle and land and is not sailable). They may pass any number
  of ships but must stop on an edge holding at most 1 other ship.
- One ship at a time: once you move a different ship, earlier ships may not move again this turn.
- *Exploring*: whenever a ship's edge has an endpoint that is a corner of an unexplored hex, every unexplored
  hex at those endpoints is explored at once and that ship's movement ends (its MP drop to 0). This also
  happens when a ship is built or placed there: a ship that explores when built does not move in that
  turn's movement phase (setup ships explore too, but setup is not a turn, so they sail normally later).
  For each hex explored, the explorer takes 1 matching resource card, or 2 gold if it has none (gold field,
  spice farm, fish shoal, sea) or the bank is out. A land hex takes a number disc from its region's stack; a
  gold field gets a pirate lair (face down); a spice farm gets 1 spice sack per player in the game.
- *Tribute*: a ship that moves onto, off, or along any edge of the hex holding an opponent's pirate ship pays
  that pirate 1 gold to the supply, once per ship per turn. Without the gold that move is not allowed.
- *Chase the pirate*: a battle-ready ship (has not moved this turn, has not tried yet this turn, and has an
  endpoint on a corner of the hex of an opponent's pirate ship) may roll 1 die: a 6 chases it away — or the
  Pirate Bonus number(s): +5 for crew on the parrot farm, +4 for crew on the goose farm. On success you
  activate your pirate ship as on a 7 (remove theirs, place yours on another legal hex, steal). The ship may
  still move afterwards (paying tribute as normal if the pirate stayed).
- *Load / unload* (free, any time in the movement phase, also mid-move): between one of your harbor
  settlements and your ship whose edge touches it (any pieces, any exchange that fits both after the swap;
  fish hauls and spice sacks may wait on a harbor, but are delivered only from a ship at an anchor); and
  between a ship and an explored hex at one of its endpoints:
  - crew → uncaptured pirate lair (until it holds 3 crews in total, any players);
  - crew → spice farm, once per player per farm (it stays for the rest of the game; you gain its ability);
  - spice sack ← spice farm (needs your crew there; 1 sack per player per farm);
  - fish haul ← a shoal with a fish haul (large piece);
  - crews ← a captured lair (your own crews left there);
  - deliver: when an endpoint is an anchor of the council isle, unload fish hauls and spice sacks: each one
    returns to the supply and moves you 1 space on its mission track.
  - settle: a ship with a settler and an endpoint on a legal settlement vertex (explored land rules above,
    distance rule; no road needed) — the ship and settler return to your supply and a settlement is placed.
- *Fish roll*: once per movement phase, before or after moving a ship (not in the middle: if the ship you are
  moving has moved and is not done, the roll ends its movement and it becomes `done`), roll 1 die: if an
  explored shoal shows that number, has no fish haul, no pirate, and the supply has a haul, a fish haul is placed there.
- `end_turn`: then each pirate lair captured this turn (its 3rd crew arrived) is resolved: going clockwise from
  the active player, each player with a crew there takes 2 gold and moves 1 space on the lairs track; then each
  of them rolls 1 die + their crews there; highest is the hero (tie: more crews there; still tied: those players
  roll again). The hero moves 1 more space and sends 1 of their crews there back to their supply. The lair
  token flips: the gold field gets its number and now produces; building there is allowed. Then play passes left.

### Missions and score
- Tracks: lairs 7 spaces (VP 1,1,2,2,2,3,3), fish 7 (1,1,2,2,2,3,3), spice 6 (1,1,2,2,3,3). Advancing past
  the last space keeps you on it. Your VP from a track = the number by your space.
- Each track's bonus tile (1 VP) belongs to whoever is furthest along (at least space 1). On a tie the player
  who reached that space first keeps it.
- VP = settlements ×1 + harbor settlements ×2 + track VP + bonus tiles. Everything is public.
- Win: whenever the **active** player has ≥17 VP (checked after every action of theirs and at the start of
  their turn), they win.

## Engine API (`EP.E`, mirror SF.E)

`newGame(opts)`: `{seed, players:[{name,color,bot}] (3 to 6; 5-6 get the extension), first, target (default 17), board:{shuffleTiles,
shuffleNumbers, fair}}`. `decision(state)`, `apply(state, a)` (throws Error with `.rule = true` when illegal),
`tryApply`, `actions(state)` (every legal action for the decider, with large spaces sensibly enumerated),
`randomAction(state, box)`, `clone(state, keepLog)`, `viewFor(state, p)` (hide bags, rng, other hands as counts?
— resource hands of rivals become `{hidden: n}` as in SF; gold is public), plus queries the UI and bots need:
`topo, vp, vpBreakdown, handSize, discardCount, canAfford, pieces(state,p)` (supply counts per piece),
`harborSpots, setupSpots, roadSpots, settlementSpots, harborUpgradeSpots, shipSpots, settlerTargets,
crewTargets, shipMP, shipMoveTargets(state, shipId) -> [{e, cost, tribute, explores}]`, `battleReady(state,p)`,
`loadOptions(state, shipId)` (every load/unload/deliver/settle action for that ship), `pirateHexes(state)`,
`onFrame(state, h)` (the frame sea hex),
`pirateVictims(state, p, hex)`, `missionHolder(state, m)`, `abilities(state,p) -> {swift, pirate:[5,4], fastgold}`,
`production(state, sum)`, `pips(state,p)`.

State (beyond the chart):

```
version, game:'explorers', seed, rng, artSeed, target,
grid, hexes, bags, council (hex id),
buildings: per vertex null | {p, kind:'settlement'|'harbor', cargo:[...]}   cargo pieces: 'settler'|'crew'|'fish'|'spice'
roads:     per edge null | p
ships:     [{id, p, e, cargo:[...], moved:false, mp:0, extra:false, tribute:false, tried:false, done:false,
            explored:false (built this turn on an edge that explored: starts the movement phase done)}]
           cargo pieces: 'settler' | 'crew' | 'fish' | 'spice'
pirate:    null | {p, hex}
supply:    {fish: 6, spice: 24}   (sacks on farms are not in the supply)
bank:      {wood..ore: 19}         gold is unlimited
missions:  {lairs:[pos per p], fish:[...], spice:[...]}, missionAt: {lairs:[seq...],...} (when each reached it)
players:   [{id, name, color, bot, hand:{wood..ore}, gold, farms:[hexIds with their crew], sacks:[farm hexIds taken]}]
phase:     'setup' | 'play' | 'over'
step:      'roll' | 'action' | 'movement'      (inside 'play')
turn, cur, first, paired, p2 (5-6 players: see the end), dice, rolls[13], flags: {goldBuys, fastGold, fishRolled, activeShip, offers}, captured:[hexIds],
pending: [], winner, log, seq
```

Decisions: `setup_harbor`, `setup_settlement`, `setup_road`, `setup_ship`, `roll`, `discard {count}`,
`place_pirate {reason:'seven'|'chase'}`, `steal {options, hex}`, `action`, `movement`, `trade_response {from,
give, get}`, `over`. Each decision names the player who must act (`decision.p`).

Actions (`type` plus fields): `place {v}` / `place {e}` (setup), `roll {fixed?}`, `discard {cards}`,
`pirate {hex}`, `steal {victim}`, `build_road {e}`, `build_settlement {v}`, `build_harbor {v}`,
`build_ship {e, scrap?}`, `build_settler {to:{v}|{ship}, evict?}`, `build_crew {to, evict?}`,
`bank_trade {give:res, get:res|'gold'}`, `gold_buy {get}`, `fast_gold {give}`,
`offer_trade {to: p|'all', give:{...,gold}, get:{...,gold}}`, `trade_reply {accept}`, `end_actions`,
`buy_move {ship}`, `move_ship {ship, e}` (engine finds the cheapest legal path: fewest MP, then no tribute),
`chase {ship}`, `fish_roll`, `exchange {ship, v, toShip:[...], toHarbor:[...]}`, `crew_to_lair {ship, hex}`,
`crew_to_farm {ship, hex}`, `load_spice {ship, hex}`, `load_fish {ship, hex}`, `load_crew {ship, hex}`,
`deliver {ship}`, `settle {ship, v}`, `end_turn`.

Log entries `{n, turn, text, kind?}` in plain English, like SF.

## Engine decisions (as implemented in `engine.js`)

Small points the rules above leave open, settled in the engine:

- **Pirate destination**: always a hex other than the one the pirate ship (anyone's) stands on when it is
  activated, so `pirateHexes(state)` needs no player. A chased pirate can't be replaced on its own hex.
  The frame sea hex (`frame: true`) is never a destination.
- **Steal victims**: only opponents with a ship on the hex who have a resource card or gold are offered;
  one such victim is robbed at once, several give a `steal` decision.
- **Harbor cargo**: harbor settlements take any pieces that fit (1 large or 2 small). Fish hauls and spice
  sacks reach a harbor only by an `exchange` with a ship, and take up room there like any piece.
- **Evicting** (`build_settler`/`build_crew` with `evict: piece`): offered only when no harbor settlement or
  eligible ship has room for the new piece; `evict` names one piece kind in the target, and after removing
  one of those the new piece must fit. `settlerTargets`/`crewTargets` return `[{to, evict?}]`, ready to merge
  into the action. Evicted fish/spice go to the supply.
- **Ship building**: `shipBuildOptions(state,p)` → `[{e}]`, or `[{e, scrap}]` when all 3 ships are out;
  `shipSpots` is the set of those edges (each one empty). A ship built on an edge that explores gets
  `explored: true` and starts the movement phase `done` with 0 MP (exploring ends that ship's movement for
  the turn); `shipMP` reports 0 for it.
- **Movement points**: set when the movement phase starts (`end_actions`): 4 + Swift Voyage; `buy_move` adds 2;
  a crew landing on a Swift Voyage farm adds 1 at once to each of that player's ships not yet `done`.
  A ship that explores, that was moved before another ship moved, or that was under way when its owner made
  the fish roll, is `done`. Loading is allowed for any of
  your ships, done or not. Paths never continue from an exploring edge. If the cheapest path needs tribute and
  you have no gold, a longer tribute-free path is used when one exists.
- **Player trades**: an offer `to: 'all'` asks the opponents one at a time, clockwise; the first to accept
  trades and the rest are not asked. At most 24 offers per turn.
- **Starting resources** are paid as the round-2 settlement is placed (same result as paying after round 3).
- **Decisions** carry the player as `p` and also as `player` (the other games' name). Actions may use `t` for
  `type`. Buildings are `{p, kind, cargo}` for settlements too (always `[]`). Ships have unique `id`s
  (`state.nextShip`); `state.arrivals` orders mission-track arrivals for the bonus-tile tie rule.
- **Test dice**: `roll {fixed:[a,b]}`, `chase {fixed:n}`, `fish_roll {fixed:n}` and `end_turn {fixed:[...]}`
  (lair hero dice, in order) take fixed dice for tests; an online server must strip `fixed`.

## Five and six players (the 5–6 extension)

Source: the extension's 2025 rulebook (newest; its last scenario, "Explorers & Pirates", with all three
mission tracks, is the one this game plays), the 2022 rulebook for what it leaves out, and the 2021
paired-players sheet. A game with 5 or 6 entries in `opts.players` uses all of this automatically
(`EP.boxFor(n)`, `EP.chartFor(n)`); 3 and 4 players are unchanged (same seed and actions, same game).

### What we took from the rulebook

- **Component list** (2025, page 1): 4 parrot hexes (forest, mountains, fields, gold field), 4 goose hexes
  (hills, pasture, mountains, gold field), 3 parrot and 3 goose number discs, 2 pirate lair tokens, 2 fish
  hauls, 12 spice sacks, and for the two new colours 4 harbor settlements, 9 crews, 3 ships, 2 settlers and
  1 pirate ship each; the 2020 list adds 25 resource cards (5 of each). So: **pieces per player as with 3–4**
  (15 roads, 5 settlements, 4 harbor settlements, 3 ships, 2 settlers, 9 crews), **24 of each resource**.
- **Hex table** (final scenario): face up 33 sea, 3 hills, 5 forest, 5 pasture, 3 fields, 5 mountains;
  Parrot stack 1 sea, 1 hills, 2 forest, 1 pasture, 2 fields, 3 mountains, 4 gold fields, 3 fish shoals,
  3 spice farms (20); Goose stack 1 sea, 2 hills, 1 forest, 2 pasture, 2 fields, 2 mountains, 4 gold fields,
  3 fish shoals, 3 spice farms (20). (The book's footnote: one of the region sea hexes serves as the 33rd
  face-up sea hex because of the box — a component note; each stack still holds its sea hex.)
- **Disc table**: face up 2, 3×2, 4×3, 5×2, 6×3, 8×3, 9×2, 10×3, 11×2, 12 (22: the 21 island hexes plus the
  pasture printed on the frame); Parrot 2, 3, 4, 5, 5, 6, 9, 9, 10; Goose 3, 4, 4, 5, 8, 9, 10, 10, 11.
- **Additional components**: 8 pirate lair tokens, 8 fish hauls, 36 spice sacks (one per player on each of
  the six farms), 3 bonus tiles (Greatest Pirate Scourge, Best Fisher, Greatest Spice Merchant), the Council
  Isle. The 2022 book agrees (40 unexplored hexes, 8 lair tokens).
- **The diagram**, read hex by hex at 300 dpi (`EP.CHART_BIG`, 9 rows, doubled columns as in `EP.CHART`):
  the starting island in rows 1–9 on the west (2-2-2-3-3+frame-3-2-2-2 hexes) with the printed numbers
  (row 1: 2, 9; row 2: 11, 8; row 3: 4, 10; row 4: 10, 3, 8; row 5: frame pasture 6, 5, 4, 5; row 6: 3, 10,
  6; row 7: 8, 4; row 8: 11, 6; row 9: 12, 9); the Council Isle east of the island's middle (row 5); the
  Parrot region in the north-east (rows 1–4: 3, 6, 7, 4 hexes) and the Goose region in the south-east, its
  mirror image (rows 6–9: 4, 7, 6, 3); sea in the strait, between the regions' teeth and along the channel
  of row 5. Counting the sea cells gives exactly 33, plus the hex at the channel's eastern tip, which sits
  on the frame as on the 3–4 chart (`frame: true`: ships sail it, no pirate ship). 18 starting harbor spots
  (the 18 flags on the diagram), 8 no-pirate sea hexes beside the island. 97 cells in all.
- **Mission tracks, bonus tiles, starting gold (2), costs, ship movement and 17 points to win**: the books
  change none of them for 5–6, so they are as with 3–4. With 6 players every track simply has 6 markers.
- **The paired-players turn** (2025 page 3, 2022 page 1): every turn has player 1 (whose turn it is) and
  player 2, the third player to their left, for both 5 and 6 players. Player 1: production, action,
  movement, exactly as usual; if they win the game ends before player 2 acts. Then player 2: an **action
  phase** (trade with the supply only, build) and a **movement phase** (ship movement and actions). Player 2
  can win during their part. Then both markers pass left.

### What we designed ourselves

- **Lair numbers**: the books show no faces for the eight tokens; the six of the 3–4 game (3, 4, 5, 9, 10,
  11) plus a 4 and a 10 (`EP.BIG.LAIR_NUMBERS`), still never 6 or 8.
- **Fish shoals and spice farms**: the three shoals of each stack keep the 3–4 numbers (parrot 1–3, goose
  4–6), and each stack keeps one farm of each kind (Swift Voyage, Fast Gold, Pirate Bonus +5 parrot / +4
  goose), so each kind of farm now holds up to six crews (one per player).
- **Fair island**: the shuffle checks scale with the island: at most two touching pairs of one terrain and
  five in all (one and two on the 15-hex island), at most three 6/8 discs per resource (two). With
  shuffled numbers the terrain is dealt first and then numbers for it (the 21-hex island rarely passes both
  checks in one draw). The 3–4 deal is drawn exactly as before.
- Nothing else scales: there is still one pirate ship on the board at a time (each player owns one), the
  compensation gold and robbing work per player as before, and seat colours come from the room (six in
  `BH.Art.COLORS`).

### Rules for player 2, as built

- `state.paired` is true with 5–6 players; `state.cur` stays player 1 for the whole turn; `state.p2` is
  player 2's seat while their part is under way, else `null`. `E.second(state)` = `(cur + 3) % n` (−1 with
  3–4 players), `E.actor(state)` = `p2 ?? cur`.
- Player 1's `end_turn` (lairs captured in their part are resolved first, clockwise from player 1) starts
  player 2's part unless player 1 won: `p2` is set, `step` becomes `'action'` (no roll, no production, no 7,
  no compensation gold), ship and turn flags are reset, and the log says `{kind: 'pair', p}`.
- During player 2's part `E.decision` is `{type: 'action' | 'movement', p: p2, player: p2, paired: true}`.
  Allowed: supply 3:1 (also for gold), buying with gold (twice per part), Fast Gold (per farm, per part),
  every build, `end_actions`; then the movement phase with all their ships and everything ships do
  (explore, load/unload, crews to lairs and farms, spice and fish, deliver, settle, chase a rival pirate
  and place their own, tribute, buy a faster voyage, their own fish roll). Refused: `offer_trade` ("As
  player 2 you may trade only with the supply, not with other players."), never listed by `E.actions`;
  `roll` is not a decision in their part.
- Per-part limits: gold buys, Fast Gold, the fish roll, offers, the one-ship-at-a-time rule, tribute,
  chase tries and "a ship that explored when built does not sail" all start fresh for player 2, as for
  player 1 at the start of a turn.
- Winning: only the actor can win (`checkWin` checks `E.actor`), after each of their actions and when
  their part starts. Lairs captured in player 2's part are resolved at their `end_turn`, clockwise from
  player 2, and can win it for them. A player 1 who reaches 17 during player 2's part waits for their own
  next turn.
- Player 2's `end_turn` clears `p2`, passes `cur` to the next seat and starts its production phase;
  `state.turn` counts player-1 turns only.
- `E.viewFor` passes `paired` and `p2` through; privacy per seat is unchanged (6 seats). `E.migrate` adds
  `paired: false, p2: null` to older saves (`E.actor` and `E.second` also work without them).
- Bots: as player 2 they plan the action phase without player trades (no offers) and then sail as usual.
