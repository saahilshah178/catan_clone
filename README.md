# Oakhaven, Cities & Knights, Saltwind Isles, and Traders & Barbarians

Four single-player hex-island strategy games for the browser, each against computer rivals.

- **Oakhaven**, the classic island game: the base game's rules, complete and exact (the 2020 fifth
  edition), on an original island with original art. Settle, trade and build to 10 points. Made for
  learning: a full rulebook in plain words, an almanac, a strategy primer, dice odds and a Hint button.
- **Cities & Knights**: settle an island, trade, raise cities, climb three city improvement tracks,
  and keep knights active against a barbarian ship that lands every few rounds. First to 13 points wins.
- **Saltwind Isles** (Ships & Shoals), the seafaring game: build roads on land and ships at sea,
  settle distant islands for bonus points, pan gold fields, push into the mist and dodge the pirate.
  Four scenarios, including a fresh random archipelago every game.
- **Traders & Barbarians**: the expansion of that name for the classic game (2025 edition), complete.
  Four variants that mix freely with everything (Friendly Robber, Harbors with the Strongest Ports
  tile, the 37-card event deck in place of the dice, and Catan for Two with neutral players and trade
  tokens) and five scenarios: Fishing on Catan, Rivers of Catan, Merchant Trains, Barbarian Attack and
  Traders & Barbarians itself. Play against three bots (one with two players).

The artwork is original. None of the games is affiliated with, endorsed by, or a reproduction of any
published game.

## Play

Open `index.html` in a browser: it is the main menu, and shows when a saved game of any of the four is
waiting. Each game is also a single file you can open directly: `classic.html` for Oakhaven,
`cities.html` for Cities & Knights, `seafarers.html` for Saltwind Isles, `traders.html` for Traders &
Barbarians. There is nothing to install. An invite link to an online room
(`?room=CODE`) on the menu goes straight on to its game: Saltwind Isles invites carry `&game=seafarers`,
Traders & Barbarians invites `&game=traders`, anything else opens Cities & Knights.

Oakhaven:

- **New game**: your name and colour, each of the three rivals Easy, Medium or Hard, and the island:
  shuffle the terrain, lay the number discs in the rulebook spiral (A to R) or at random (red numbers
  never touching), shuffle the harbors, keep the shuffle fair, points to win (10 by default) and an
  optional strict turn order (trade, then build). A live preview shows the island; everyone rolls for
  who starts, and the roll-off is shown on the banner and in the log.
- The table: a dice tray with a histogram of this game's rolls against the odds, the bank (19 of
  each resource) and the development deck (25), your hand, the building costs card with pieces left
  (15 roads, 5 settlements, 4 cities), your development cards (new ones marked, Victory Point cards
  face up to you by name), the Longest Road and Largest Army cards, standings with the points
  everyone can see, and the log.
- Trading: the bank and your harbors at your best rate; offers to one rival or to everyone, with each
  reply shown (accept, decline or a counter-offer) and a choice when several answer; when a rival
  offers you a trade you can accept, decline or counter.
- Shortcuts: R roll, E end turn, T trade, H hint, D road, B settlement, C city, V buy a development
  card. The game saves itself after every move. There is no online play for Oakhaven.

Cities & Knights:

- **New game** lets you set each other player to Easy, Medium or Hard, shuffle hexes, number discs
  and ports (with an optional fairness check), and preview the island before you start.
- **How to play** is the full rulebook plus a strategy primer and the list of all 54 progress cards.
- **Hint** shows what the strongest bot would do in your position and why.
- The **dice tray** rolls a red die, a yellow die and the event die; the red die also decides
  who draws progress cards. The **city improvement board** under the island shows every level's cost and
  draw range, with a cube for you and pegs for the other players.
- The game saves itself in the browser after every move.

Saltwind Isles:

- **New game** picks the scenario (The Outer Isles, Scattered Isles, Sea of Mist, Random
  Archipelago) with a live preview of the chart, each rival's difficulty, shuffles and the points to win.
- Build roads and ships from the cost card, move one ship a turn, buy and play development cards,
  trade with the bank, harbors or a chosen rival. Small **+2** flags mark islands that still pay you
  the island bonus.
- **How to play** holds the full rules, a strategy primer for the seafaring rules and the scenario list.
- Shortcuts: R roll, E end turn, T trade, H hint, D road, S ship, B settlement, C city, V buy a
  development card, M move a ship. The game saves itself after every move.

Traders & Barbarians:

- **New game**: the scenario (Base game, Fishing on Catan, Rivers of Catan, Merchant Trains,
  Barbarian Attack, Traders & Barbarians), any mix of the variants (Friendly Robber, Harbors, Event
  cards, Two players), each rival Easy, Medium or Hard, the island (shuffle terrain, number discs in
  the spiral or at random, harbors, keep it fair; whatever a scenario fixes in place stays fixed),
  points to win (the scenario's own target by default, +1 with Harbors) and a live preview.
- The table has everything the box has: the event card with its picture and the deck count, fish
  tokens and the fish actions card, coins with the Wealthiest and Poor tiles, bridges, the merchant
  train ballot, knights, barbarians and the battle report, the wagon board with its cube, commodity
  stacks and deliveries, neutral pieces and trade tokens with two players.
- **How to play** covers the base game, every variant and scenario in plain words, the card lists with
  their counts (event deck by number, each development deck, fish and commodity tokens, the wagon
  board) and a strategy primer per scenario. **Hint** asks the hard bot what it would do and why.
- The game saves itself after every move, and it has online rooms like the others.

## What is in the box (Traders & Barbarians)

| | |
|---|---|
| Variants | Friendly Robber; Harbors (Strongest Ports, 2 VP); event deck (36 numbered cards + New Year); Catan for Two (2 neutral colours, 20 trade tokens) |
| Fishing on Catan | lake hex (2, 3, 11, 12), 6 fishing grounds (4, 5, 6, 8, 9, 10), 30 tokens: 11 one-fish, 10 two-fish, 8 three-fish, 1 old boot |
| Rivers of Catan | a 3-hex and a 4-hex river with swamps, 7 bridge sites, 3 bridges each, 100 gold in coins, Wealthiest (+1) and Poor (−2) tiles |
| Merchant Trains | watering hole, 22 wagons, 3 train starts |
| Barbarian Attack | castle hex, 36 barbarians, 6 knights each, 26 cards (4 Capture, 14 Knighthood, 4 Swift Knight, 4 Treason) |
| Traders & Barbarians | quarry, glassworks and castle commodity hexes, 36 commodity tokens, a wagon and wagon board each, 3 barbarians, 25 cards (16 Knight, 3 Road Building, 3 Swift Journey, 3 Victory Point) |

The event deck's production numbers follow the dice. The numbers carried by Conflict, Tournament, Good
Neighbors and Helpful Neighbor could not be confirmed from a source and are a best reconstruction
(see `src/tb/core/cards.js`); every other card is as printed.

## What is in the box (Oakhaven)

| | |
|---|---|
| Island | 19 terrain hexes (4 forest, 4 pasture, 4 fields, 3 hills, 3 mountains, 1 desert) in a frame of 18 sea hexes with 9 harbors (4 at 3:1, one 2:1 per resource) |
| Number discs | 18, lettered A to R: one 2, one 12, two each of 3 to 6 and 8 to 11 |
| Supply | 95 resource cards, 19 each of wood, brick, wool, wheat, ore |
| Development cards | 25: 14 Knights, 5 Victory Points, 2 Road Building, 2 Year of Plenty, 2 Monopoly |
| Special cards | Longest Road and Largest Army, 2 points each |
| Each player | 15 roads, 5 settlements, 4 cities |
| Dice | two six-sided dice (one red, one yellow) and the robber |

## What is in the box (Cities & Knights)

| | |
|---|---|
| Island | 19 hexes (4 forest, 4 pasture, 4 fields, 3 hills, 3 mountains, 1 desert), 18 number discs, 9 ports |
| Supply | 19 each of wood, brick, wool, wheat, ore; 12 each of paper, cloth, coin |
| Each player | 15 roads, 5 settlements, 4 cities, 3 city walls, 6 knights (2 per rank) |
| Progress cards | 54: Science, Trade and Politics decks of 18 |
| Dice | two production dice (one red) and an event die (3 ship icons, 3 city improvement icons) |

## Play online

Cities & Knights, Saltwind Isles and Traders & Barbarians have online rooms. On the hosted site, **Play online** creates a room with a
five-character code. Friends open the invite link, or the game on their own devices and enter the
code, and take a seat. The host fills the remaining seats with bots (easy, medium or hard) or leaves
them open, so any mix of people and bots up to four works, and picks the options: in Saltwind Isles
the scenario too, with the real chart shown in the lobby (Deal again for another); in Traders &
Barbarians the scenario and variants, with the dealt island shown (two seats with Catan for Two). If someone drops
out the host can hand their seat to a bot, or reopen it for a friend.

A room plays the game it was created in. A code typed into the other game's page sends you on to
the right page with the code filled in.

How it works:

- The server owns the game. Browsers send one request per move to `POST /api/room` and poll
  for changes. Each browser receives only what its player may see: rival hands and progress or
  development cards arrive as counts, and the dice generator, deck order and the fog of the
  Sea of Mist never leave the server.
- Rooms live in a small Redis database (Upstash, reached over HTTPS). Every write is
  compare-and-set on the room's version, so two moves arriving together cannot overwrite each
  other. A room is deleted when the last person leaves, or a day after its last move.
- Bots run on the server. Whoever is connected nudges them along one move at a time, so
  everyone watches the same paced turn.

Run it locally with rooms kept in memory:

```bash
npm run serve
```

## Deploy

Solo play is one static file, so any static host serves it. The repository is set up for
Vercel: `vercel.json` runs `node build.mjs`, serves the `public/` folder it produces, and
deploys `api/room.js` as the online endpoint. Every push to `main` redeploys.

Online play needs a Redis database attached to the Vercel project (Storage, Upstash for
Redis, free plan). The server reads `KV_REST_API_URL` and `KV_REST_API_TOKEN`, which the
integration sets. Without them the site still works and Play online says it is not set up.

## Develop

Plain JavaScript, no dependencies, no bundler. Sources live in `src/`; `build.mjs` generates
`index.html` (the menu), `classic.html`, `cities.html`, `seafarers.html`, `traders.html`, copies of all five in
`public/`, and `dist/artifact.html`, `dist/seafarers-artifact.html`, `dist/classic-artifact.html` plus
`dist/traders-artifact.html` for hosts that add their own page shell.

```bash
node build.mjs
```

```bash
node test/rules.js
```

```bash
node test/fuzz.js 200
```

```bash
node test/sim.js 100 hard,medium,medium,medium
```

```bash
node test/flows.js
```

```bash
node test/monkey.js 2000
```

```bash
node test/sf/flows.js 4
```

```bash
node test/classic/rules.js
```

```bash
node test/classic/fuzz.js 200
```

```bash
node test/classic/sim.js 100 hard,medium,medium,easy
```

```bash
node test/classic/flows.js 3
```

```bash
node test/tb/rules.js
```

```bash
node test/tb/fuzz.js 60
```

```bash
node test/tb/sim.js 40 hard,medium,medium,easy traders all
```

```bash
node test/tb/flows.js
```

| Path | What it holds |
|---|---|
| `src/core/topology.js` | Hex geometry: hexes, intersections, edges, coast, port slots |
| `src/core/cards.js` | Constants, costs, city improvement tracks and the 54 progress cards |
| `src/core/boardgen.js` | Seeded RNG and fair island generation |
| `src/core/engine.js` | The rules: one JSON state, `E.decision(state)` and `E.apply(state, action)` |
| `src/ai/bots.js` | Easy, medium and hard bots, and the hint advisor |
| `server/rooms.js` | Online rooms for both games: create, join, seats, moves, bot turns, per-player views (one adapter per game) |
| `server/core.js`, `server/sfcore.js` | The two game cores loaded into Node for the room server |
| `server/store.js` | Room storage: memory for local play, Upstash Redis when deployed |
| `api/room.js` | The Vercel function that exposes the room server |
| `server/dev.js` | Local server: the game pages plus the room endpoint in one process |
| `src/menu/` | The main menu page (`index.html`): a painted card per game and any saved game |
| `src/classic/core/` | Oakhaven rules: hex geometry, constants and the 25-card deck (`cards.js`), the island in its sea frame with spiral or random discs (`boardgen.js`), the engine `CL.E` |
| `src/classic/ai/bots.js` | Oakhaven bots (easy, medium, hard) and the hint advisor |
| `src/classic/ui/` | Oakhaven artwork (sea frame, number discs, harbors), board renderer, table, dialogs (trading both ways), rulebook with almanac, strategy and odds (`rules.js`), styles |
| `test/classic/rules.js`, `test/classic/fuzz.js` | Oakhaven rule scenarios and random-play fuzzing |
| `test/classic/sim.js` | Oakhaven bot-versus-bot tournaments |
| `test/classic/flows.js` | Whole Oakhaven games played through the page by clicks, plus every dialog: roll-off, building, each development card, robber, discards, bank trades, offers to everyone, counter-offers both ways, game over (needs Playwright) |
| `src/sf/core/` | Saltwind Isles rules: hex geometry for any chart, cards, scenarios, chart generation, the engine `SF.E` |
| `src/sf/ai/bots.js` | Saltwind Isles bots and hint advisor |
| `src/sf/ui/` | Saltwind Isles artwork (sea, gold, fog, ships, pirate), chart renderer, table, dialogs, rulebook, online play (`net.js`), styles |
| `test/sf/flows.js` | Whole Saltwind Isles games played through the page by clicks, plus every dialog and card flow (needs Playwright) |
| `test/sf/rooms.js` | Saltwind Isles room server tests: every scenario, permissions, contention, privacy, wrong-game codes |
| `test/sf/online.js` | Saltwind Isles in several browsers in one room, plus invites across the two games (needs Playwright) |
| `src/ui/` | Artwork (procedural SVG), board renderer, dice tray and city improvement board (`table.js`), panels, dialogs, rulebook, styles |
| `test/rules.js` | Scenario tests for individual rules |
| `test/fuzz.js` | Random-play fuzzing with invariant checks after every action |
| `test/rooms.js` | Room server tests: permissions, contention, whole online games with privacy checks |
| `test/online.js` | Several browsers in one room, played through the real page (needs Playwright) |
| `test/sim.js` | Bot-versus-bot tournaments |
| `test/flows.js` | Scripted click-through of every build, knight order, trade and progress card in headless Chromium (needs Playwright) |
| `test/monkey.js` | Random clicking on the real page; `--advisor` plays the human seat from the Hint button |
| `src/tb/DESIGN.md` | Traders & Barbarians design notes: layouts in board coordinates, state, scenario hooks, UI plug-ins |
| `src/tb/core/` | Traders & Barbarians rules: geometry with commodity-hex plazas, constants and decks, the six islands, the engine `TB.E` with every variant, and one module per scenario (`sc_fishing.js`, `sc_rivers.js`, `sc_caravans.js`, `sc_barbarians.js`, `sc_traders.js`) |
| `src/tb/ai/` | Traders & Barbarians bots (easy, medium, hard) and hint advisor, with a plug-in per scenario |
| `src/tb/ui/` | Traders & Barbarians artwork, board, table, dialogs, rulebook, online play (`net.js`) and a UI plug-in per scenario |
| `server/tbcore.js` | The Traders & Barbarians core loaded into Node for the room server |
| `test/tb/rules.js`, `test/tb/sc_*.js`, `test/tb/fuzz.js` | Rule scenarios for the core, variants and each scenario, and random-play fuzzing of every combination |
| `test/tb/sim.js` | Traders & Barbarians bot tournaments for any scenario and variants |
| `test/tb/rooms.js`, `test/tb/online.js` | Room server tests (every scenario and variant, two-seat rooms, privacy) and several browsers in one room |
| `test/tb/flows.js`, `test/tb/flows_sc1.js`, `test/tb/flows_sc2.js` | Whole games and every scenario's actions played through the page by clicks (needs Playwright) |
