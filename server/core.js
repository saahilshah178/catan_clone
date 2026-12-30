// The game core for Node: the same browser scripts the page uses, loaded into this process.
// The paths are literal on purpose so a bundler can trace them.
require('../src/core/topology.js');
require('../src/core/cards.js');
require('../src/core/boardgen.js');
require('../src/core/recap.js');
require('../src/core/engine.js');
require('../src/ai/bots.js');

module.exports = globalThis.BH;
