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

## Deploy

The game is one static file, so any static host works. The repository is set up for Vercel:
`vercel.json` runs `node build.mjs` and serves the `public/` folder it produces. Import the
repository at vercel.com/new and every push to `main` redeploys.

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
| `src/ui/` | Artwork (procedural SVG), board renderer, dice tray and guild board (`table.js`), panels, dialogs, rulebook, styles |
| `test/rules.js` | Scenario tests for individual rules |
| `test/fuzz.js` | Random-play fuzzing with invariant checks after every action |
| `test/sim.js` | Bot-versus-bot tournaments |
| `test/flows.js` | Scripted click-through of every build, guard order, trade and guild card in headless Chromium (needs Playwright) |
| `test/monkey.js` | Random clicking on the real page; `--advisor` plays the human seat from the Hint button |
