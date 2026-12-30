// Loads the Corsair Reach (explorers & pirates) browser scripts into Node's global scope and returns
// the EP namespace.
const path = require('path');
const files = [
  'core/boardgen.js', // shared: BH.rand, BH.randInt, BH.shuffle, BH.PIPS
  'core/recap.js', // shared: BH.Recap, the recap of a finished game
  'ep/core/topology.js', 'ep/core/cards.js', 'ep/core/boardgen.js', 'ep/core/engine.js',
  'ep/ai/bots.js',
];
for (const f of files) {
  try {
    require(path.join(__dirname, '..', '..', 'src', f));
  } catch (err) {
    if (err.code !== 'MODULE_NOT_FOUND') throw err;
  }
}
module.exports = globalThis.EP;
