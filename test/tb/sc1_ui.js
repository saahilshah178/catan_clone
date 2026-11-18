// Traders & Barbarians UI tests: how a person makes the moves of Fishing on Catan, Rivers of Catan and Merchant
// Trains through their table plug-ins (src/tb/ui/sc_fishing.js, sc_rivers.js, sc_caravans.js). Shared by
// test/tb/flows.js and test/tb/flows_sc1.js.
//   const play = require('./sc1_ui.js')({ ev, go, has, seq, modeOn, afterSpot });
//   await play(a, d)   -> undefined when the action is not one of these scenarios' own (the caller handles it)
module.exports = function makeScUI(h) {
  const { ev, has, seq, modeOn, afterSpot } = h;
  const go = async (sel) => { await h.go(sel); return true; }; // always a defined result: "handled"
  const OWN = { fish: 1, give_boot: 1, fish_swap: 1, build_bridge: 1, bid: 1, vote: 1, place_wagon: 1 };

  // the fish payment picker: make the chosen tokens match `pay` (token values), clicking tokens on and off
  async function choosePay(pay) {
    const plan = await ev((pay) => {
      const m = TB.UI.ui.modal, fish = TB.UI.state.players[TB.UI.me].fish;
      const want = [];
      const used = {};
      for (const v of pay) { const i = fish.findIndex((x, j) => x === v && !used[j]); if (i >= 0) { used[i] = 1; want.push(i); } }
      return fish.map((x, i) => i).filter((i) => want.includes(i) !== m.sel.includes(i));
    }, pay);
    for (const i of plan) await go(`.dialog [data-act="tbf-tok"][data-i="${i}"]`);
  }

  return async function play(a, d) {
    const swap = d && d.type === 'fish_swap';
    if (!OWN[a.t] && !swap) return undefined;
    if (swap) return go(`.dialog [data-act="tbf-swap"][data-v="${a.t === 'skip' ? 'skip' : a.value}"]`);
    switch (a.t) {
      case 'fish': {
        await go(`#scp-tbf-fish [data-act="tbf-open"][data-what="${a.what}"]`);
        if (a.pay) await choosePay(a.pay);
        if (a.what === 'steal') await go(`.dialog [data-act="tbf-target"][data-p="${a.target}"]`);
        if (a.what === 'take') await go(`.dialog [data-act="tbf-res"][data-k="${a.res}"]`);
        await go('.dialog [data-act="tbf-go"]');
        if (a.what === 'road') return go(`#board [data-e="${a.e}"]`);
        return true;
      }
      case 'give_boot': return go(`#scp-tbf-fish [data-act="tbf-boot"][data-p="${a.to}"]`);
      case 'build_bridge': await modeOn('tbr-bridge'); return go(`#board [data-e="${a.e}"]`);
      case 'bid': {
        for (const k of ['wool', 'wheat']) for (let i = 0; i < (a[k] || 0); i++) await go(`.dialog [data-act="tbc-step"][data-k="${k}"][data-d="1"]`);
        if (!(a.wool || 0) && !(a.wheat || 0)) return go('.dialog [data-act="tbc-bid"][data-z="1"]');
        return go('.dialog [data-act="tbc-bid"]:not([data-z])');
      }
      case 'vote':
      case 'place_wagon': {
        const s0 = await seq();
        if (await ev(() => !!(TB.UI.ui.modal && TB.UI.ui.modal.type === 'tbc-ballot'))) await go('.dialog [data-act="close-modal"]');
        await go(`#board [data-e="${a.e}"]`);
        await afterSpot(a, s0);
        return true;
      }
    }
    return undefined;
  };
};
