// The Oakhaven (classic island game) core for Node: the same browser scripts classic.html uses,
// loaded into this process beside the other two games. src/core/boardgen.js supplies BH.rand,
// BH.randInt, BH.shuffle and BH.PIPS (it is the same module the Cities & Knights core loads, so it
// is only read once). The paths are literal on purpose so a bundler can trace them.
require('../src/core/boardgen.js');
require('../src/core/recap.js');
require('../src/classic/core/topology.js');
require('../src/classic/core/cards.js');
require('../src/classic/core/boardgen.js');
require('../src/classic/core/engine.js');
require('../src/classic/ai/bots.js');

module.exports = globalThis.CL;
