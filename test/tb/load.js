// Loads the Traders & Barbarians rules engine (and any scenario modules / bots present) into Node's global
// scope and returns the TB namespace. The classic core is loaded first: the board generator reuses it.
const path = require('path');
const fs = require('fs');
const src = (f) => path.join(__dirname, '..', '..', 'src', f);
const files = [
  'core/boardgen.js', // shared: BH.rand, BH.randInt, BH.shuffle, BH.PIPS
  'core/recap.js', // shared: BH.Recap, the recap of a finished game
  'classic/core/topology.js', 'classic/core/cards.js', 'classic/core/boardgen.js',
  'tb/core/topology.js', 'tb/core/cards.js', 'tb/core/boardgen.js', 'tb/core/engine.js',
];
for (const f of files) require(src(f));
// scenario modules (src/tb/core/sc_*.js), in name order, when present (set globalThis.TB_CORE_ONLY first to skip)
const scDir = src('tb/core');
if (!globalThis.TB_CORE_ONLY) for (const f of fs.readdirSync(scDir).filter((n) => /^sc_.*\.js$/.test(n)).sort()) require(path.join(scDir, f));
if (process.env.TB_BOTS && fs.existsSync(src('tb/ai/bots.js'))) require(src('tb/ai/bots.js'));
// scenario plug-ins for the bots (src/tb/ai/sc_*.js), in name order, after the bots
if (process.env.TB_BOTS && globalThis.TB && globalThis.TB.Bots && fs.existsSync(src('tb/ai'))) {
  for (const f of fs.readdirSync(src('tb/ai')).filter((n) => /^sc_.*\.js$/.test(n)).sort()) require(path.join(src('tb/ai'), f));
}
module.exports = globalThis.TB;
