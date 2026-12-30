// Loads the Oakhaven (classic island game) scripts into Node's global scope and returns the CL namespace.
const path = require('path');
const files = [
  'core/boardgen.js', // shared: BH.rand, BH.randInt, BH.shuffle, BH.PIPS
  'core/recap.js', // shared: BH.Recap, the recap of a finished game
  'classic/core/topology.js', 'classic/core/cards.js', 'classic/core/boardgen.js', 'classic/core/engine.js',
  'classic/ai/bots.js',
];
for (const f of files) {
  try {
    require(path.join(__dirname, '..', '..', 'src', f));
  } catch (err) {
    if (err.code !== 'MODULE_NOT_FOUND') throw err;
  }
}
module.exports = globalThis.CL;
