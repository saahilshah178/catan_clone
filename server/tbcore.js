// The Traders & Barbarians core for Node: the same browser scripts traders.html uses, loaded into
// this process beside the Cities & Knights core (whose src/core/boardgen.js supplies BH.rand and
// BH.shuffle). The board generator reuses the classic core (CL.GRID, CL.boardInfo, the fairness checks).
// The paths are literal on purpose so a bundler can trace them: add a new scenario module or bot
// plug-in to the lists below.
require('./core.js');
require('../src/classic/core/topology.js');
require('../src/classic/core/cards.js');
require('../src/classic/core/boardgen.js');
require('../src/tb/core/topology.js');
require('../src/tb/core/cards.js');
require('../src/tb/core/boardgen.js');
require('../src/tb/core/engine.js');
// scenario modules (TB.SC[id])
require('../src/tb/core/sc_barbarians.js');
require('../src/tb/core/sc_caravans.js');
require('../src/tb/core/sc_fishing.js');
require('../src/tb/core/sc_rivers.js');
require('../src/tb/core/sc_traders.js');
// the bots, then their scenario plug-ins (TB.Bots.scenarios[id])
require('../src/tb/ai/bots.js');
require('../src/tb/ai/sc_barbarians.js');
require('../src/tb/ai/sc_caravans.js');
require('../src/tb/ai/sc_fishing.js');
require('../src/tb/ai/sc_rivers.js');
require('../src/tb/ai/sc_traders.js');

// Bot plug-ins (src/tb/ai/sc_*.js) are still being written, so none is listed literally yet: load
// whatever is in the folder, in name order, after any listed above. vercel.json ships src/tb/** with
// the function, so these files are there even though the bundler cannot trace them. Once the plug-ins
// exist, list each one above as require('../src/tb/ai/sc_<id>.js') (a second require is a no-op).
(function loadBotPlugins() {
  const fs = require('fs');
  const path = require('path');
  const dir = path.join(__dirname, '..', 'src', 'tb', 'ai');
  let names = [];
  try { names = fs.readdirSync(dir); } catch (err) { return; }
  for (const n of names.filter((f) => /^sc_[a-z0-9_]+\.js$/.test(f)).sort()) require(path.join(dir, n));
})();

module.exports = globalThis.TB;
