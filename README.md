# Oakhaven, Cities & Knights, and Saltwind Isles

Three hex-island strategy games for the browser, each against three computer rivals or, online,
with friends.

- **Oakhaven**, the classic island game: the base game's rules, complete and exact (the 2020 fifth
  edition), on an original island with original art. Settle, trade and build to 10 points. Made for
  learning: a full rulebook in plain words, an almanac, a strategy primer, dice odds and a Hint button.
- **Cities & Knights**: settle an island, trade, raise cities, climb three city improvement tracks,
  and keep knights active against a barbarian ship that lands every few rounds. First to 13 points wins.
- **Saltwind Isles** (Ships & Shoals), the seafaring game: build roads on land and ships at sea,
  settle distant islands for bonus points, pan gold fields, push into the mist and dodge the pirate.
  Four scenarios, including a fresh random archipelago every game.

The artwork is original. None of the games is affiliated with, endorsed by, or a reproduction of any
published game.

## Play

Open `index.html` in a browser: it is the main menu, and shows when a saved game of any of the three is
waiting. Each game is also a single file you can open directly: `classic.html` for Oakhaven,
`cities.html` for Cities & Knights, `seafarers.html` for Saltwind Isles. There is nothing to install. An invite link to an online room
(`?room=CODE`) on the menu goes straight on to its game: Saltwind Isles invites carry `&game=seafarers`,
Oakhaven invites `&game=classic`, anything else opens Cities & Knights.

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
  reply shown (accept or decline) and a choice of whom to trade with when several accept; when a
  rival offers you a trade you accept or decline. There are no counter-offers: to haggle, the
  player whose turn it is makes a new offer.
- Shortcuts: R roll, E end turn, T trade, H hint, D road, B settlement, C city, V buy a development
  card. The game saves itself after every move. **Play online** plays it with friends (see below).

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

All three games have online rooms. On the hosted site, **Play online** creates a room with a
five-character code. Friends open the invite link, or the game on their own devices and enter the
code, and take a seat. The host fills the remaining seats with bots (easy, medium or hard) or leaves
them open, so any mix of people and bots up to four works, and picks the options: in Saltwind Isles
the scenario too, with the real chart shown in the lobby; in Oakhaven the island (terrain and
harbor shuffles, spiral or random discs, fairness), the points to win and strict turn order, with
the real island shown in the lobby. In both, Deal again deals another. If someone drops out the host
can hand their seat to a bot, or reopen it for a friend.

A room plays the game it was created in, and its invite link says which (`&game=seafarers`,
`&game=classic`; Cities & Knights links say nothing). A code typed into another game's page sends
you on to the right page with the code filled in.

In Oakhaven an offer to everyone is answered seat by seat: each person from their own browser, each
bot inside the request; the table waits for every answer, and when several accept, the player who
asked chooses whom to trade with.

How it works:

- The server owns the game. Browsers send one request per move to `POST /api/room` and poll
  for changes. Each browser receives only what its player may see: rival hands and progress or
  development cards arrive as counts (hidden victory point cards too, until the game ends), and
  the dice generator, deck order and the fog of the Sea of Mist never leave the server.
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
`index.html` (the menu), `classic.html`, `cities.html`, `seafarers.html`, copies of all four in `public/`, and
`dist/artifact.html`, `dist/seafarers-artifact.html` plus `dist/classic-artifact.html` for hosts that add their own page shell.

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
node test/classic/rooms.js 3
```

```bash
node test/classic/online.js
```

| Path | What it holds |
|---|---|
| `src/core/topology.js` | Hex geometry: hexes, intersections, edges, coast, port slots |
| `src/core/cards.js` | Constants, costs, city improvement tracks and the 54 progress cards |
| `src/core/boardgen.js` | Seeded RNG and fair island generation |
| `src/core/engine.js` | The rules: one JSON state, `E.decision(state)` and `E.apply(state, action)` |
| `src/ai/bots.js` | Easy, medium and hard bots, and the hint advisor |
| `server/rooms.js` | Online rooms for all three games: create, join, seats, moves, bot turns, per-player views (one adapter per game) |
| `server/core.js`, `server/sfcore.js`, `server/clcore.js` | The three game cores loaded into Node for the room server |
| `server/store.js` | Room storage: memory for local play, Upstash Redis when deployed |
| `api/room.js` | The Vercel function that exposes the room server |
| `server/dev.js` | Local server: the three pages plus the room endpoint in one process |
| `src/menu/` | The main menu page (`index.html`): a painted card per game and any saved game |
| `src/classic/core/` | Oakhaven rules: hex geometry, constants and the 25-card deck (`cards.js`), the island in its sea frame with spiral or random discs (`boardgen.js`), the engine `CL.E` |
| `src/classic/ai/bots.js` | Oakhaven bots (easy, medium, hard) and the hint advisor |
| `src/classic/ui/` | Oakhaven artwork (sea frame, number discs, harbors), board renderer, table, dialogs (trading both ways), rulebook with almanac, strategy and odds (`rules.js`), online play (`net.js`), styles |
| `test/classic/rules.js`, `test/classic/fuzz.js` | Oakhaven rule scenarios and random-play fuzzing |
| `test/classic/sim.js` | Oakhaven bot-versus-bot tournaments |
| `test/classic/flows.js` | Whole Oakhaven games played through the page by clicks, plus every dialog: roll-off, building, each development card, robber, discards, bank trades, offers to everyone, choosing among acceptances, a rival's offer to you, game over (needs Playwright) |
| `test/classic/rooms.js` | Oakhaven room server tests: options and the lobby island, permissions, contention, offers to everyone with people and bots, privacy of every view, wrong-game codes, whole games |
| `test/classic/online.js` | Oakhaven in several browsers in one room, plus invites and codes across all three games (needs Playwright) |
| `src/sf/core/` | Saltwind Isles rules: hex geometry for any chart, cards, scenarios, chart generation, the engine `SF.E` |
| `src/sf/ai/bots.js` | Saltwind Isles bots and hint advisor |
| `src/sf/ui/` | Saltwind Isles artwork (sea, gold, fog, ships, pirate), chart renderer, table, dialogs, rulebook, online play (`net.js`), styles |
| `test/sf/flows.js` | Whole Saltwind Isles games played through the page by clicks, plus every dialog and card flow (needs Playwright) |
| `test/sf/rooms.js` | Saltwind Isles room server tests: every scenario, permissions, contention, privacy, wrong-game codes |
| `test/sf/online.js` | Saltwind Isles in several browsers in one room, plus invites between it and Cities & Knights (needs Playwright) |
| `src/ui/` | Artwork (procedural SVG), board renderer, dice tray and city improvement board (`table.js`), panels, dialogs, rulebook, styles |
| `test/rules.js` | Scenario tests for individual rules |
| `test/fuzz.js` | Random-play fuzzing with invariant checks after every action |
| `test/rooms.js` | Room server tests: permissions, contention, whole online games with privacy checks |
| `test/online.js` | Several browsers in one room, played through the real page (needs Playwright) |
| `test/sim.js` | Bot-versus-bot tournaments |
| `test/flows.js` | Scripted click-through of every build, knight order, trade and progress card in headless Chromium (needs Playwright) |
| `test/monkey.js` | Random clicking on the real page; `--advisor` plays the human seat from the Hint button |
