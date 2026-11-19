// The Explorers & Pirates core for Node: the same browser scripts explorers.html uses, loaded into this
// process beside the Cities & Knights core (whose src/core/boardgen.js supplies BH.rand, BH.randInt
// and BH.shuffle). The paths are literal on purpose so a bundler can trace them.
require('./core.js');
require('../src/ep/core/topology.js');
require('../src/ep/core/cards.js');
require('../src/ep/core/boardgen.js');
require('../src/ep/core/engine.js');
require('../src/ep/ai/bots.js');

module.exports = globalThis.EP;
