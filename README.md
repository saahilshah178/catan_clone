# Brackenhold: Guilds & Guardians

A single-player hex-island strategy game for the browser. You settle an island against three
computer rivals, trade, raise towns, climb three guild tracks, and keep guards on watch
against a raider fleet that lands every few rounds. First to 13 points wins.

Brackenhold is an original game. Its name, artwork, card names and card text are its own. It
belongs to the same family as the well-known settle-trade-build board games with a
cities-and-defence expansion, and its mechanics are deliberately similar, so strategy you
practise here carries over. It is not affiliated with, endorsed by, or a reproduction of any
published game.

## Play

Open `index.html` in a browser. Everything is in that one file; there is nothing to install.

- **New game** lets you set each rival to Easy, Medium or Hard, shuffle tiles, number plaques
  and harbours (with an optional fairness check), and preview the island before you start.
- **How to play** is the full rulebook plus a strategy primer and the list of all 54 guild cards.
- **Hint** shows what the strongest bot would do in your position and why.
- The **dice tray** rolls a red die, a yellow die and the event die; the red die also decides
  who draws guild cards. The **guild board** under the island shows every level's cost and
  draw range, with a cube for you and pegs for your rivals.
- **How to play → Name guide** lists every Brackenhold term next to the name the tabletop
  game uses for the same thing.
- The game saves itself in the browser after every move.

## What is in the box

| | |
|---|---|
| Island | 19 tiles (4 woodland, 4 meadow, 4 farmland, 3 clay pits, 3 crags, 1 barrens), 18 number plaques, 9 harbours |
| Bank | 19 each of timber, clay, wool, grain, ore; 12 each of scrolls, textiles, silver |
| Each player | 15 roads, 5 villages, 4 towns, 3 palisades, 6 guards (2 per rank) |
| Guild cards | 54: Lore, Trade and Rule decks of 18 |
| Dice | two production dice (one amber) and an event die (3 raider sails, 3 guild crests) |

## Play online

On the hosted site, **Play online** creates a room with a five-character code. Friends open the
site on their own devices, enter the code and take a seat. The host fills the remaining seats
with bots (easy, medium or hard) or leaves them open, so any mix of people and bots up to four
works. If someone drops out the host can hand their seat to a bot, or reopen it for a friend.

How it works:

- The server owns the game. Browsers send one request per move to `POST /api/room` and poll
  for changes. Each browser receives only what its player may see: rival hands and guild cards
  arrive as counts, and the dice generator never leaves the server.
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

Plain JavaScript, no dependencies, no bundler. Sources live in `src/`; `index.html` is generated.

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

| Path | What it holds |
|---|---|
| `src/core/topology.js` | Hex geometry: tiles, crossings, lanes, coast, harbour slots |
| `src/core/cards.js` | Constants, costs, guild tracks and the 54 guild cards |
| `src/core/boardgen.js` | Seeded RNG and fair island generation |
| `src/core/engine.js` | The rules: one JSON state, `E.decision(state)` and `E.apply(state, action)` |
| `src/ai/bots.js` | Easy, medium and hard bots, and the hint advisor |
| `server/rooms.js` | Online rooms: create, join, seats, moves, bot turns, per-player views |
| `server/store.js` | Room storage: memory for local play, Upstash Redis when deployed |
| `api/room.js` | The Vercel function that exposes the room server |
| `server/dev.js` | Local server: the page plus the room endpoint in one process |
| `src/ui/` | Artwork (procedural SVG), board renderer, dice tray and guild board (`table.js`), panels, dialogs, rulebook, styles |
| `test/rules.js` | Scenario tests for individual rules |
| `test/fuzz.js` | Random-play fuzzing with invariant checks after every action |
| `test/rooms.js` | Room server tests: permissions, contention, whole online games with privacy checks |
| `test/online.js` | Several browsers in one room, played through the real page (needs Playwright) |
| `test/sim.js` | Bot-versus-bot tournaments |
| `test/flows.js` | Scripted click-through of every build, guard order, trade and guild card in headless Chromium (needs Playwright) |
| `test/monkey.js` | Random clicking on the real page; `--advisor` plays the human seat from the Hint button |
