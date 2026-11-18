// Traders & Barbarians UI tests: how a person makes the moves of Barbarian Attack and Traders & Barbarians
// through their table plug-ins (src/tb/ui/sc_barbarians.js, sc_traders.js). Shared by test/tb/flows.js and
// test/tb/flows_sc2.js.
//   const play = require('./sc2_ui.js')({ ev, go, has, seq });
//   await play(a, d)   -> undefined when the action is not one of these scenarios' own (the caller handles it)
module.exports = function makeSc2UI(h) {
  const { ev } = h;
  const go = async (sel) => { await h.go(sel); return true; }; // always a defined result: "handled"
  const BA = { place_knight: 1, capture: 1, treason_move: 1, knight_move: 1, knights_done: 1, move_barbarian: 1 };
  const TR = { upgrade_wagon: 1, commodity_barbarian: 1, wagon_step: 1, wagon_wheat: 1, drive_off: 1, wagon_stop: 1, deliver: 1, move_barbarian: 1 };
  const scBtn = async (pred) => {
    const i = await ev((src) => (TB.UI.ui.scButtons || []).findIndex(new Function('b', 'return ' + src)), pred);
    if (i < 0) throw new Error('no plug-in button for ' + pred);
    return go(`#build [data-act="sc-btn"][data-i="${i}"]`);
  };
  // click a "from" spot unless the plug-in already has it chosen (or only one source exists)
  async function pickFrom(kind, from, stateKey) {
    const cur = await ev((k) => (TB.UI.ui[k] || {}).from, stateKey);
    if (cur === from) return;
    await go(`#board [data-${kind}="${from}"]`);
  }

  return async function play(a, d) {
    const sc = await ev(() => TB.UI.state.scenario);
    if (sc === 'barbarians') {
      if (a.t === 'spend_tokens' && a.what === 'move_robber') return scBtn("b.act && b.act.t === 'spend_tokens'");
      if (!BA[a.t]) return undefined;
      switch (a.t) {
        case 'place_knight': return go(`#board [data-e="${a.e}"]`);
        case 'capture': return go(`#board [data-h="${a.hex}"]`);
        case 'treason_move':
        case 'move_barbarian':
          if (a.from >= 0) await pickFrom('h', a.from, 'tbb');
          return go(`#board [data-h="${a.to}"]`);
        case 'knight_move': {
          const sel = await ev(() => TB.UI.ui.tbb.sel);
          if (sel !== a.from) await go(`#board [data-e="${a.from}"]`);
          return go(`#board [data-e="${a.to}"]`);
        }
        case 'knights_done': return go('#banner [data-act="tbb-done"]');
      }
    }
    if (sc === 'traders') {
      if (!TR[a.t]) return undefined;
      switch (a.t) {
        case 'upgrade_wagon': return go('#scp-tbt-wagon [data-act="tbt-upgrade"]');
        case 'commodity_barbarian':
          if (!(await ev(() => TB.UI.ui.mode && TB.UI.ui.mode.type === 'commodity_barbarian'))) await scBtn("/Spend commodity/.test(b.label)");
          await pickFrom('e', a.from, 'tbt');
          return go(`#board [data-e="${a.to}"]`);
        case 'move_barbarian':
          if (d.from == null) await pickFrom('e', a.from, 'tbt');
          return go(`#board [data-e="${a.to}"]`);
        case 'wagon_step': {
          const v = await ev((e) => { const st = TB.UI.state, T = TB.UI.topo(), w = st.players[TB.UI.me].wagon, ed = T.edges[e]; return ed.a === w.v ? ed.b : ed.a; }, a.e);
          return go(`#board [data-v="${v}"]`);
        }
        case 'wagon_wheat': return go('#banner [data-act="tbt-wheat"]');
        case 'drive_off': return go(`#banner [data-act="tbt-drive"][data-e="${a.e}"]`);
        case 'wagon_stop': return go('#banner [data-act="tbt-stop"]');
        case 'deliver': return go(`.dialog [data-act="tbt-deliver"][data-yes="${a.yes ? 1 : 0}"]`);
      }
    }
    return undefined;
  };
};
