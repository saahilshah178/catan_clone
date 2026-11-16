// The Saltwind Isles core for Node: the same browser scripts seafarers.html uses, loaded into this
// process beside the Cities & Knights core (whose src/core/boardgen.js supplies BH.rand and
// BH.shuffle). The paths are literal on purpose so a bundler can trace them.
require('./core.js');
require('../src/sf/core/topology.js');
require('../src/sf/core/cards.js');
require('../src/sf/core/scenarios.js');
require('../src/sf/core/boardgen.js');
require('../src/sf/core/engine.js');
require('../src/sf/ai/bots.js');

module.exports = globalThis.SF;
