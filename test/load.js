// Loads the browser scripts into Node's global scope and returns the BH namespace.
const path = require('path');
const files = ['core/topology.js', 'core/cards.js', 'core/boardgen.js', 'core/recap.js', 'core/engine.js', 'ai/bots.js'];
for (const f of files) {
  try {
    require(path.join(__dirname, '..', 'src', f));
  } catch (err) {
    if (err.code !== 'MODULE_NOT_FOUND') throw err;
  }
}
module.exports = globalThis.BH;
