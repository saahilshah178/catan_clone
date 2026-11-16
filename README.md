# Catan: Cities & Knights, and Saltwind Isles

Two single-player hex-island strategy games for the browser, each against three computer rivals.

- **Cities & Knights**: settle an island, trade, raise cities, climb three city improvement tracks,
  and keep knights active against a barbarian ship that lands every few rounds. First to 13 points wins.
- **Saltwind Isles** (Ships & Shoals), the seafaring game: build roads on land and ships at sea,
  settle distant islands for bonus points, pan gold fields, push into the mist and dodge the pirate.
  Four scenarios, including a fresh random archipelago every game.

The artwork is original. The game is not affiliated with, endorsed by, or a reproduction of any
published game.

## Play

Open `index.html` in a browser: it is the main menu, and shows when a saved game of either is
waiting. Each game is also a single file you can open directly: `cities.html` for Cities & Knights,
`seafarers.html` for Saltwind Isles. There is nothing to install. An invite link to an online room
(`?room=CODE`) on the menu goes straight on to its game: Saltwind Isles invites carry `&game=seafarers`,
anything else opens Cities & Knights.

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

## What is in the box (Cities & Knights)

| | |
|---|---|
| Island | 19 hexes (4 forest, 4 pasture, 4 fields, 3 hills, 3 mountains, 1 desert), 18 number discs, 9 ports |
| Supply | 19 each of wood, brick, wool, wheat, ore; 12 each of paper, cloth, coin |
| Each player | 15 roads, 5 settlements, 4 cities, 3 city walls, 6 knights (2 per rank) |
| Progress cards | 54: Science, Trade and Politics decks of 18 |
| Dice | two production dice (one red) and an event die (3 ship icons, 3 city improvement icons) |

## Play online

Both games have online rooms. On the hosted site, **Play online** creates a room with a
five-character code. Friends open the invite link, or the game on their own devices and enter the
code, and take a seat. The host fills the remaining seats with bots (easy, medium or hard) or leaves
them open, so any mix of people and bots up to four works, and picks the options: in Saltwind Isles
the scenario too, with the real chart shown in the lobby (Deal again for another). If someone drops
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
`index.html` (the menu), `cities.html`, `seafarers.html`, copies of all three in `public/`, and
`dist/artifact.html` plus `dist/seafarers-artifact.html` for hosts that add their own page shell.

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
| `server/dev.js` | Local server: the three pages plus the room endpoint in one process |
| `src/menu/` | The main menu page (`index.html`): a painted card per game and any saved game |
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
