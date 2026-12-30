// Loads the Saltwind Isles browser scripts into Node's global scope and returns the SF namespace.
const path = require('path');
const files = [
  'core/boardgen.js', // shared: BH.rand, BH.randInt, BH.shuffle, BH.PIPS
  'core/recap.js', // shared: BH.Recap, the recap of a finished game
  'sf/core/topology.js', 'sf/core/cards.js', 'sf/core/scenarios.js', 'sf/core/boardgen.js', 'sf/core/engine.js',
  'sf/ai/bots.js',
];
for (const f of files) {
  try {
    require(path.join(__dirname, '..', '..', 'src', f));
  } catch (err) {
    if (err.code !== 'MODULE_NOT_FOUND') throw err;
  }
}
module.exports = globalThis.SF;
