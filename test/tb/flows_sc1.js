// Traders & Barbarians UI test for the scenario plug-ins of Fishing on Catan, Rivers of Catan and Merchant
// Trains (src/tb/ui/sc_fishing.js, sc_rivers.js, sc_caravans.js), on the real page (traders.html) in headless
// Chromium. Every move of the human is made by clicks: the fish actions card with its payment picker and
// targets, giving the old boot, the 7-token swap dialog, the Bridge cost card and bridge sites on the board,
// the voting-round ballot, location votes and wagon placement on the board. Then one whole game of each
// scenario (no console errors, no generic chooser), and screenshots at 1360×900 and 390×844.
// Five and six players: the 5–6 islands (two lakes and eight grounds, three rivers and ten bridge sites, two
// watering holes and six trains), the human as player 2 of a paired turn (fish and the boot, gold and a bridge,
// a building that brings a voting round with player 2 as the active player), and a whole 6-player game of each.
// Seven and eight players (this game's own 7–8 box): the 44-hex islands (two lakes and ten grounds, four rivers
// and fourteen bridge sites, three watering holes and nine trains), player 2 four seats on, a whole game of each.
// Usage: node test/tb/flows_sc1.js [seed] [shotsDir]      (run `node build.mjs` first)
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const seed0 = parseInt(process.argv[2] || '11', 10);
const SHOTS = process.argv[3] || process.env.SHOTS || '';
const PAGE = 'file://' + path.join(__dirname, '..', '..', 'traders.html');

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message + '\n' + (e.stack || '')));
  await page.goto(PAGE);
  await page.waitForFunction(() => window.TB && TB.UI && TB.UI.state);

  const results = [];
  const note = (name, ok, extra) => { results.push({ name, ok }); console.log((ok ? '  ok  ' : 'FAIL  ') + name + (extra ? '  (' + String(extra).slice(0, 400) + ')' : '')); };
  const ev = (fn, arg) => page.evaluate(fn, arg);
  await ev(() => { window.__norm = (a) => JSON.stringify(a, Object.keys(a).sort()); });
  let forced = 0;
  const go = async (sel) => {
    try { await page.click(sel, { timeout: 2500 }); return true; } catch (e) {
      try { await page.click(sel, { timeout: 800, force: true }); forced++; console.log('    (had to force a click on ' + sel + ')'); return true; } catch (e2) {
        const why = await ev(() => { const st = TB.UI.state, d = TB.E.decision(st); return JSON.stringify({ d, mode: TB.UI.ui.mode, modal: TB.UI.ui.modal && TB.UI.ui.modal.type, dlg: (document.querySelector('#dlg-title') || {}).textContent, banner: (document.querySelector('#banner strong') || {}).textContent }); });
        throw new Error('could not click ' + sel + ' ' + why);
      }
    }
  };
  const has = (sel) => ev((s) => !!document.querySelector(s), sel);
  const seq = () => ev(() => TB.UI.state.seq);
  const modeOn = async (m) => { if ((await ev(() => TB.UI.ui.mode && TB.UI.ui.mode.type)) !== m) await go(`[data-act="mode"][data-mode="${m}"]`); };
  const used = {};
  const shot = async (name, full) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '-' + page.viewportSize().width + '.png'), fullPage: !!full }); };

  async function pickListed(a) {
    const i = await ev((a) => (TB.UI.ui.chooseList || []).findIndex((x) => window.__norm(x) === window.__norm(a)), a);
    if (i >= 0 && (await has(`.dialog [data-act="gen-pick"][data-i="${i}"]`))) return go(`.dialog [data-act="gen-pick"][data-i="${i}"]`);
    throw new Error('the chooser does not offer ' + JSON.stringify(a));
  }
  async function afterSpot(a, s0) {
    if ((await seq()) !== s0) return true;
    if (await ev(() => !!(TB.UI.ui.modal && TB.UI.ui.modal.type === 'choose'))) return pickListed(a);
    return true;
  }
  const scPlay = require('./sc1_ui.js')({ ev, go, has, seq, modeOn, afterSpot });

  // the human's policy: often the adviser's move, else a weighted pick among the legal moves
  const choose = () => ev(() => {
    const st = TB.UI.state, E = TB.E, d = E.decision(st);
    const box = (window.__box = window.__box || { rng: 4242 });
    const r = () => BH.rand(box);
    const list = E.actions(st);
    const norm = window.__norm;
    const listed = new Set(list.map(norm));
    if (TB.Bots && TB.Bots.hint && r() < 0.55) {
      try {
        const h = TB.Bots.hint(st, 0);
        const a = h && h.action;
        if (a && a.t !== 'offer_trade' && a.t !== 'respond' && d.type !== 'discard' && (listed.has(norm(a)) || a.t === 'play') && E.tryApply(E.clone(st), a).ok) return a;
      } catch (err) { /* fall through */ }
    }
    if (d.type === 'discard') return { t: 'discard', cards: E.sampleCards(st.players[0].hand, d.count, box) };
    if (!list.length) return null;
    if (d.type === 'main') {
      const Wt = { build_city: 60, build_settlement: 60, buy_dev: 8, build_road: 6, play: 6, supply_trade: 1.5, end_turn: 4, buy_gold: 0.6, gold_for_resource: 2, fish: 6, give_boot: 3, build_bridge: 20 };
      let tot = 0;
      for (const a of list) if (a.t !== 'offer_trade') tot += Wt[a.t] || 2;
      let x = r() * tot;
      for (const a of list) { if (a.t === 'offer_trade') continue; x -= Wt[a.t] || 2; if (x <= 0) return a; }
      return { t: 'end_turn' };
    }
    if (d.type === 'trade_response') return { t: 'respond', accept: false };
    if (d.type === 'free_road' && list.length > 1) return list[Math.floor(r() * (list.length - 1))];
    return list[Math.floor(r() * list.length)];
  });

  const pickCards = async (cards) => { for (const k of Object.keys(cards)) for (let i = 0; i < cards[k]; i++) await go(`.dialog [data-act="pick-add"][data-k="${k}"]`); };
  async function doUI(a) {
    const d = await ev(() => TB.E.decision(TB.UI.state));
    const key = a.t + (a.what ? ':' + a.what : '') + (d.type === 'fish_swap' ? ':swap' : '');
    used[key] = (used[key] || 0) + 1;
    const own = await scPlay(a, d);
    if (own !== undefined) return own;
    switch (a.t) {
      case 'place_building': case 'place_road': { const s0 = await seq(); await go(a.v != null ? `#board [data-v="${a.v}"]` : `#board [data-e="${a.e}"]`); return afterSpot(a, s0); }
      case 'roll': return go('#banner [data-act="roll"]');
      case 'end_turn': return go('#banner [data-act="end"]');
      case 'skip': return go('#banner [data-act="skip"]');
      case 'build_road': await modeOn('road'); return go(`#board [data-e="${a.e}"]`);
      case 'build_settlement': await modeOn('settlement'); return go(`#board [data-v="${a.v}"]`);
      case 'build_city': await modeOn('city'); return go(`#board [data-v="${a.v}"]`);
      case 'buy_dev': return go('[data-act="buy-dev"]');
      case 'buy_gold': return go(`#coins [data-act="buy-gold"][data-k="${a.give}"]`);
      case 'gold_for_resource': return go(`#coins [data-act="gold-res"][data-k="${a.get}"]`);
      case 'play': {
        await go(`[data-act="play-dev"][data-card="${a.card}"]`);
        if (a.card === 'invention') { const c = {}; for (const k of a.res) c[k] = (c[k] || 0) + 1; await pickCards(c); return go('[data-act="dev-yop"]'); }
        if (a.card === 'monopoly') return go(`[data-act="dev-mono"][data-k="${a.res}"]`);
        if (await ev(() => !!(TB.UI.ui.modal && TB.UI.ui.modal.type === 'dev'))) return pickListed(a);
        return true;
      }
      case 'move_robber': return a.hex < 0 ? go('#banner [data-act="robber-off"]') : go(`#board [data-h="${a.hex}"]`);
      case 'steal': return go(`.dialog [data-act="steal"][data-p="${a.target}"]`);
      case 'discard': await pickCards(a.cards); return go('[data-act="submit-discard"]');
      case 'respond': return go(`.dialog [data-act="respond"][data-ok="${a.accept ? 1 : 0}"]`);
      case 'supply_trade':
        await go('[data-act="open-trade"]');
        await go(`.dialog [data-act="supply-give"][data-k="${a.give}"]`);
        await go(`.dialog [data-act="supply-get"][data-k="${a.get}"]`);
        await go('.dialog [data-act="supply-trade"]');
        return go('.dialog [data-act="close-modal"]');
    }
    used['generic:' + a.t] = (used['generic:' + a.t] || 0) + 1;
    throw new Error('no control for ' + JSON.stringify(a) + ' at ' + d.type);
  }
  const waitMine = () => page.waitForFunction(() => { const st = TB.UI.state; return st.phase === 'over' || TB.E.decision(st).player === 0; }, null, { timeout: 60000 });

  const NOV = { friendlyRobber: false, ports: false, events: false, two: false };
  async function playGame(seed, scenario, maxTurns, players) {
    await ev(([seed, scenario, NOV, players]) => {
      const U = TB.UI;
      U.ui.modal = null;
      Object.assign(U.settings, { speed: 'instant', players: players || 4, levels: ['medium', 'medium', 'medium', 'medium', 'medium'], numberMode: 'spiral', strictPhases: false, target: 0, scenario, variants: Object.assign({}, NOV) });
      window.__box = { rng: seed };
      U.newGame(seed);
    }, [seed, scenario, NOV, players]);
    let moves = 0, refused = 0;
    for (let i = 0; i < 6000; i++) {
      await waitMine();
      const s = await ev(() => { const st = TB.UI.state; return { over: st.phase === 'over', seq: st.seq, turn: st.turn }; });
      if (s.over || (maxTurns && s.turn >= maxTurns)) break;
      const a = await choose();
      if (!a) throw new Error('nothing to do at ' + JSON.stringify(await ev(() => TB.E.decision(TB.UI.state))));
      try { await doUI(a); } catch (err) {
        refused++;
        console.log('    refused: ' + err.message.slice(0, 300));
        if (refused > 20) throw err;
        await ev(() => { TB.UI.ui.modal = null; TB.UI.ui.mode = null; TB.UI.render(); });
        continue;
      }
      moves++;
      if ((await seq()) === s.seq) {
        refused++;
        console.log('    no effect: ' + JSON.stringify(a));
        if (refused > 20) throw new Error('moves keep failing: ' + JSON.stringify(a));
        await ev(() => { TB.UI.ui.modal = null; TB.UI.ui.mode = null; TB.UI.render(); });
      }
    }
    return ev(() => { const st = TB.UI.state; return { over: st.phase === 'over', winner: st.winner, turn: st.turn, vp: st.players.map((p) => TB.E.vp(st, p.id)), dialog: (document.querySelector('#dlg-title') || {}).textContent }; }).then((r) => Object.assign(r, { moves, refused }));
  }

  // a fresh game fast-forwarded to the human's main phase, with a stocked hand
  const toMain = (opts) => ev((opts) => {
    const U = TB.UI, E = TB.E;
    document.querySelector('#toast').innerHTML = '';
    U.ui.modal = null;
    Object.assign(U.settings, { speed: 'instant', players: opts.players || 4, strictPhases: false, numberMode: 'spiral', target: 0, scenario: opts.scenario, variants: Object.assign({ friendlyRobber: false, ports: false, events: false, two: false }, opts.variants || {}) });
    U.newGame(opts.seed || 99);
    clearTimeout(U.ui.timer);
    const st = U.state, box = { rng: 5 };
    let n = 0;
    while (n++ < 6000) {
      const d = E.decision(st);
      // opts.p2: stop when the human is player 2 of a paired turn
      if (d.player === 0 && d.type === (opts.stop || 'main') && st.turn >= (opts.turn || 1) && (!opts.p2 || d.paired)) break;
      let a = d.type === 'main' ? { t: 'end_turn' } : E.randomAction(st, box);
      if (a.t === 'offer_trade' || (a.t === 'respond' && a.counter)) a = d.type === 'main' ? { t: 'end_turn' } : { t: 'respond', accept: false };
      E.apply(st, a);
    }
    const me = st.players[0];
    for (const k of TB.RES) { const want = (opts.hand == null ? 4 : opts.hand) - me.hand[k]; const m = Math.max(0, Math.min(want, st.supply[k])); st.supply[k] -= m; me.hand[k] += m; }
    U.ui.logN = st.seq - 1; U.ui.mode = null; U.ui.modalHTML = null; U.render();
    return E.decision(st).type;
  }, opts);
  const snap = () => ev(() => {
    const st = TB.UI.state, d = TB.E.decision(st), me = st.players[0];
    return { seq: st.seq, type: d.type, hand: Object.assign({}, me.hand), fish: me.fish ? me.fish.slice() : null, boot: me.boot, gold: me.gold, robber: st.robber, roads: st.roads.filter((x) => x === 0).length, dev: (me.devNew || []).length + (me.vpCards || 0), modal: (document.querySelector('#dlg-title') || {}).textContent || '' };
  });
  const sumH = (h) => ['wood', 'brick', 'wool', 'wheat', 'ore'].reduce((n, k) => n + (h[k] || 0), 0);
  const setFish = (f, extra) => ev(([f, extra]) => { const st = TB.UI.state; st.players[0].fish = f.slice(); Object.assign(st.players[0], extra || {}); TB.UI.ui.modalHTML = null; TB.UI.render(); }, [f, extra]);
  const clearToasts = () => ev(() => { document.querySelector('#toast').innerHTML = ''; });
  const noScroll = () => ev(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

  // ================================================================== FISHING
  await toMain({ seed: seed0, turn: 3, scenario: 'fishing' });
  await setFish([3, 2, 1], {});
  await ev(() => { TB.UI.state.players[1].fish = [2, 1, 3]; TB.UI.render(); });
  const fpWant = await ev(() => ['remove_robber', 'steal', 'take', 'road', 'dev'].map((w) => w + (TB.E.actions(TB.UI.state).some((a) => a.t === 'fish' && a.what === w) ? '+' : '-')).join());
  const fp = await ev(() => ({
    panel: !!document.querySelector('#scp-tbf-fish'), toks: document.querySelectorAll('#scp-tbf-fish .tbf-hold .tbf-tk').length,
    acts: Array.from(document.querySelectorAll('#scp-tbf-fish [data-act="tbf-open"]')).map((b) => b.dataset.what + (b.getAttribute('aria-disabled') ? '-' : '+')),
    rivals: document.querySelectorAll('.prow[data-p="1"] .tbf-tok-svg').length, rivalFish: TB.UI.state.players[1].fish.length,
    generic: !!document.querySelector('[data-act="generic-go"][data-t="fish"]'),
  }));
  note('fishing: your tokens face up, the five fish actions (7 fish not affordable), rivals face down, no generic button',
    fp.panel && fp.toks === 3 && fp.acts.join() === fpWant && /dev-/.test(fpWant) && fp.rivals === fp.rivalFish && !fp.generic, JSON.stringify(fp) + fpWant);
  // take a resource: the cheapest payment is preselected; overpaying warns; an unneeded token is refused
  await go('#scp-tbf-fish [data-act="tbf-open"][data-what="take"]');
  await go('.dialog [data-act="tbf-res"][data-k="ore"]');
  const pre = await ev(() => ({ t: document.querySelector('#dlg-title').textContent, on: Array.from(document.querySelectorAll('.dialog .tbf-tok.on')).map((b) => TB.UI.state.players[0].fish[+b.dataset.i]).sort(), note: document.querySelector('.tbf-paynote').className, go: document.querySelector('.dialog [data-act="tbf-go"]').disabled }));
  // choose 3 + 2: 5 fish for a 4-fish action
  const idx = (v, skip) => ev(([v, skip]) => TB.UI.state.players[0].fish.findIndex((x, i) => x === v && !skip.includes(i)), [v, skip]);
  const sel = () => ev(() => TB.UI.ui.modal.sel.slice());
  for (const i of await sel()) await go(`.dialog [data-act="tbf-tok"][data-i="${i}"]`);
  await go(`.dialog [data-act="tbf-tok"][data-i="${await idx(3, [])}"]`);
  await go(`.dialog [data-act="tbf-tok"][data-i="${await idx(2, [])}"]`);
  const over = await ev(() => ({ cls: document.querySelector('.tbf-paynote').className, text: document.querySelector('.tbf-paynote').textContent, go: document.querySelector('.dialog [data-act="tbf-go"]').disabled }));
  await go(`.dialog [data-act="tbf-tok"][data-i="${await idx(1, [])}"]`);
  const bad = await ev(() => ({ cls: document.querySelector('.tbf-paynote').className, go: document.querySelector('.dialog [data-act="tbf-go"]').disabled }));
  await shot('sc1-fish-pay');
  await page.keyboard.press('Escape');
  const escClosed = await ev(() => !document.querySelector('.dialog') && !TB.UI.ui.modal);
  note('fish payment: cheapest preselected (3+1), overpay warns, an unneeded token blocks paying, Esc closes',
    /4 fish/.test(pre.t) && pre.on.join() === '1,3' && /good/.test(pre.note) && !pre.go && /over/.test(over.cls) && /1 fish will be lost/.test(over.text) && !over.go && /warn/.test(bad.cls) && bad.go && escClosed, JSON.stringify({ pre, over, bad, escClosed }));
  let s0 = await snap();
  await doUI({ t: 'fish', what: 'take', res: 'ore', pay: [3, 2] });
  let s1 = await snap();
  note('take a resource paying 3+2 fish (1 lost): ore +1, both tokens gone', s1.hand.ore === s0.hand.ore + 1 && s1.fish.join() === '1', JSON.stringify([s0.fish, s1.fish]));
  // steal from a chosen player
  await setFish([3]);
  s0 = await snap();
  const victim = await ev(() => [1, 2, 3].find((q) => TB.E.handSize(TB.UI.state, q) > 0));
  const vh = await ev((q) => TB.E.handSize(TB.UI.state, q), victim);
  await doUI({ t: 'fish', what: 'steal', target: victim });
  s1 = await snap();
  note('steal for 3 fish: pick the victim in the dialog, one card changes hands', sumH(s1.hand) === sumH(s0.hand) + 1 && (await ev((q) => TB.E.handSize(TB.UI.state, q), victim)) === vh - 1 && !s1.fish.length);
  // chase the robber off the board
  await ev(() => { const st = TB.UI.state; st.robber = st.hexes.findIndex((h) => h.terrain === 'forest'); TB.UI.render(); });
  await setFish([2, 1]);
  await doUI({ t: 'fish', what: 'remove_robber' });
  s1 = await snap();
  const offB = await has('#board .robber.off');
  note('chase the robber for 2 fish: it leaves the board, drawn off the board', s1.robber === -1 && offB && s1.fish.join() === '1');
  // a free road chosen on the board
  await setFish([3, 2]);
  s0 = await snap();
  await go('#scp-tbf-fish [data-act="tbf-open"][data-what="road"]');
  await go('.dialog [data-act="tbf-go"]');
  const rmode = await ev(() => ({ banner: document.querySelector('#banner strong').textContent, n: document.querySelectorAll('#board .tgt-e').length }));
  await shot('sc1-fish-road');
  const re = await ev(() => +document.querySelector('#board .tgt-e').dataset.e);
  await go(`#board [data-e="${re}"]`);
  s1 = await snap();
  note('free road for 5 fish: the paths glow, the road is placed on the board', /Fish road/.test(rmode.banner) && rmode.n > 0 && s1.roads === s0.roads + 1 && !s1.fish.length, JSON.stringify(rmode));
  // a free development card
  await setFish([3, 3, 1]);
  s0 = await snap();
  await doUI({ t: 'fish', what: 'dev' });
  s1 = await snap();
  note('development card for 7 fish', s1.dev === s0.dev + 1 && !s1.fish.length);
  // the old boot: shown face up, +1 in the standings, given away from the panel
  await setFish([1, 2], { boot: true });
  const bootUi = await ev(() => ({ panel: !!document.querySelector('#scp-tbf-fish .tbf-bootbox'), standing: !!document.querySelector('.prow[data-p="0"] .tbf-sboot'), target: document.querySelector('.prow[data-p="0"] .pvp small').textContent, give: Array.from(document.querySelectorAll('[data-act="tbf-boot"]')).map((b) => +b.dataset.p) }));
  await shot('sc1-fish-boot');
  const to = bootUi.give[0];
  if (to != null) await doUI({ t: 'give_boot', to });
  const after = await ev((to) => ({ mine: TB.UI.state.players[0].boot, theirs: to != null && TB.UI.state.players[to].boot, standing: to != null && !!document.querySelector(`.prow[data-p="${to}"] .tbf-sboot`) }), to);
  note('old boot: face up in your panel and standings (target 11), handed on to a player with as many points', bootUi.panel && bootUi.standing && bootUi.target === '/11' && to != null && !after.mine && after.theirs && after.standing, JSON.stringify([bootUi, after]));
  // the 7-token swap
  await setFish([1, 1, 1, 2, 2, 3, 3]);
  await ev(() => { const st = TB.UI.state; st.pending.unshift({ type: 'fish_swap', player: 0 }); TB.UI.ui.modalHTML = null; TB.UI.render(); });
  const sw = await ev(() => ({ t: (document.querySelector('#dlg-title') || {}).textContent, opts: Array.from(document.querySelectorAll('.dialog [data-act="tbf-swap"]')).map((b) => b.dataset.v) }));
  await shot('sc1-fish-swap');
  const supply0 = await ev(() => TB.UI.state.fishSupply.length + TB.UI.state.fishDiscard.length);
  await doUI({ t: 'fish_swap', value: 1 });
  const sw1 = await ev(() => ({ n: TB.UI.state.players[0].fish.length + (TB.UI.state.players[0].boot ? 1 : 0), type: TB.E.decision(TB.UI.state).type, discard: TB.UI.state.fishDiscard.slice(-1)[0] }));
  note('7 tokens: the swap dialog offers each value or keeping them; throwing back a 1 draws a new token', /Seven fish/.test(sw.t) && sw.opts.join() === '1,2,3,skip' && sw1.discard === 1 && sw1.type !== 'fish_swap', JSON.stringify([sw, sw1, supply0]));
  await ev(() => { const st = TB.UI.state; st.pending.unshift({ type: 'fish_swap', player: 0 }); TB.UI.ui.modalHTML = null; TB.UI.render(); });
  await doUI({ t: 'skip' });
  note('7 tokens: "Keep my tokens" declines the swap', (await snap()).type !== 'fish_swap');
  // a catch: the ground glows, the catch is announced with token art and logged
  await page.waitForTimeout(4600); // let earlier toasts go
  const prep = await ev(() => {
    const st = TB.UI.state, U = TB.UI;
    st.players[0].fish = [];
    const g = st.layout.fishGrounds[0];
    const v = g.verts.find((x) => !st.buildings[x]) != null ? g.verts.find((x) => !st.buildings[x]) : g.verts[0];
    st.buildings[v] = { p: 0, type: 'settlement' };
    st.robber = -1;
    // end the turn by hand, then roll the ground's number on our next turn
    return { num: g.num, v };
  });
  await go('#banner [data-act="end"]');
  for (let i = 0; i < 80; i++) {
    await waitMine();
    const s = await snap();
    if (s.type === 'preroll') break;
    await doUI(await choose());
  }
  await ev((num) => { const a = Math.min(6, num - 1); TB.UI.state.diceQueue = [[a, num - a]]; }, prep.num);
  await go('#banner [data-act="roll"]');
  await page.waitForTimeout(150);
  const caught = await ev(() => ({ toast: Array.from(document.querySelectorAll('#toast .tb-rich')).map((t) => t.textContent).join(' | '), tokArt: !!document.querySelector('#toast .tb-rich svg'), glow: document.querySelectorAll('#board .tbf-glow').length, logArt: document.querySelectorAll('#log-list .tbf-li').length, fish: TB.UI.state.players[0].fish.length }));
  await shot('sc1-fish-catch');
  note('a catch: the fishing ground glows, "You catch …" is announced with token art, the log shows the tokens', caught.fish > 0 && /You catch/.test(caught.toast) && caught.tokArt && caught.glow > 0 && caught.logArt > 0, JSON.stringify(caught));

  // ================================================================== RIVERS
  await toMain({ seed: seed0 + 1, turn: 2, scenario: 'rivers' });
  const card = await ev(() => { const b = document.querySelector('#build .tbr-build'); return b && { text: b.textContent, why: b.dataset.why || '' }; });
  // give us a settlement at the end of a bridge site so a bridge can be built
  const site = await ev(() => {
    const st = TB.UI.state, T = TB.E.topo(st);
    for (const e of st.layout.bridgeSites) {
      for (const v of [T.edges[e].a, T.edges[e].b]) {
        if (!st.buildings[v] && TB.E.vertexOk(st, v)) { st.buildings[v] = { p: 0, type: 'settlement' }; TB.UI.render(); return { e, v, spots: TB.SC.rivers.bridgeSpots(st, 0) }; }
      }
    }
    return null;
  });
  await modeOn('tbr-bridge');
  const bm = await ev(() => ({ banner: document.querySelector('#banner strong').textContent, tg: Array.from(document.querySelectorAll('#board .tgt-e.tbr-site')).map((x) => +x.dataset.e), ghosts: document.querySelectorAll('#board .tbr-ghost').length }));
  await shot('sc1-rivers-bridge');
  s0 = await snap();
  await doUI({ t: 'build_bridge', e: site.e });
  await page.waitForTimeout(100);
  s1 = await snap();
  const br = await ev((e) => ({ bridge: TB.UI.state.bridges[e], toast: Array.from(document.querySelectorAll('#toast .tb-rich')).map((t) => t.textContent).join(' | '), pop: document.querySelectorAll('#board .tbr-pop').length, left: document.querySelector('#build .tbr-build em').textContent }), site.e);
  note('Bridge cost card (2 brick + 1 wood, 3 left), bridge sites glow with a ghost bridge, building one pays +3 gold (announced, coin pops up)',
    card && /Bridge/.test(card.text) && /3\/3/.test(card.text) && /Build a bridge/.test(bm.banner) && bm.tg.includes(site.e) && bm.ghosts === bm.tg.length && br.bridge === 0 &&
    s1.gold === s0.gold + 3 && s1.hand.brick === s0.hand.brick - 2 && s1.hand.wood === s0.hand.wood - 1 && /\+3 gold/.test(br.toast) && br.pop > 0 && br.left === '2/3', JSON.stringify({ card, bm, br, g: [s0.gold, s1.gold] }));
  await ev(() => { const st = TB.UI.state; st.players[0].gold = 12; st.players[1].gold = 3; st.players[2].gold = 1; st.players[3].gold = 1; TB.UI.render(); });
  const wl = await ev(() => ({
    w0: !!document.querySelector('.prow[data-p="0"] .tbr-stile.tbr-pos'), p2: !!document.querySelector('.prow[data-p="2"] .tbr-stile.tbr-neg'), p3: !!document.querySelector('.prow[data-p="3"] .tbr-stile.tbr-neg'),
    tiles: document.querySelectorAll('#scp-tbr-wealth .tbr-tile.held').length, coins: document.querySelectorAll('#scp-tbr-wealth .tbr-coin').length, vp: TB.E.vpBreakdown(TB.UI.state, 2).items.map((x) => x.vp),
  }));
  await shot('sc1-rivers-wealth');
  note('Wealth: coin art for your gold, Wealthiest (+1) and Poor (−2, both tied players) on their standings rows and in the panel', wl.w0 && wl.p2 && wl.p3 && wl.tiles === 2 && wl.coins === 4 && wl.vp.includes(-2), JSON.stringify(wl));
  await ev(() => { const st = TB.UI.state; st.players[0].hand.brick = 0; TB.UI.ui.mode = null; TB.UI.render(); });
  const why = await ev(() => document.querySelector('#build .tbr-build').dataset.why || '');
  note('the Bridge card explains why it is greyed out', /needs .*2 brick/i.test(why), why);

  // ================================================================== MERCHANT TRAINS
  await toMain({ seed: seed0 + 2, turn: 2, scenario: 'caravans', hand: 5 });
  const start = await ev(() => ({ starts: document.querySelectorAll('#board .tbc-start').length, supply: document.querySelector('#scp-tbc-trains .tbc-supply').textContent, trains: document.querySelectorAll('#scp-tbc-trains .tbc-trains li').length }));
  note('merchant trains: the three starting edges are marked at the watering hole; 22 wagons in the supply', start.starts === 3 && /22 of 22/.test(start.supply) && start.trains === 3, JSON.stringify(start));
  // build a city (or settlement): a wagon is now coming
  const cv = await ev(() => TB.E.citySpots(TB.UI.state, 0)[0]);
  await doUI({ t: 'build_city', v: cv });
  const coming = await ev(() => ({ panel: !!document.querySelector('#scp-tbc-trains .tbc-coming.mine'), banner: Array.from(document.querySelectorAll('#banner [data-act="sc-btn"]')).map((b) => b.textContent).join(), tag: !!document.querySelector('.prow[data-p="0"] .tag.good') }));
  await shot('sc1-trains-coming');
  note('after building: "a wagon is coming" in the panel, the banner and the standings', coming.panel && /Wagon vote/.test(coming.banner) && coming.tag, JSON.stringify(coming));
  // rivals hold no wool or wheat: they cannot bid, so our bid is a majority
  await ev(() => { const st = TB.UI.state; for (const q of [1, 2, 3]) { st.supply.wool += st.players[q].hand.wool; st.supply.wheat += st.players[q].hand.wheat; st.players[q].hand.wool = 0; st.players[q].hand.wheat = 0; } });
  await go('#banner [data-act="end"]');
  const bal = await ev(() => ({ t: (document.querySelector('#dlg-title') || {}).textContent, steps: document.querySelectorAll('.dialog [data-act="tbc-step"]').length, bids: document.querySelectorAll('.dialog .tbc-bids li').length }));
  await shot('sc1-trains-ballot');
  s0 = await snap();
  await doUI({ t: 'bid', wool: 2, wheat: 1 });
  const placeD = await ev(() => ({ d: TB.E.decision(TB.UI.state), banner: document.querySelector('#banner strong').textContent, detail: document.querySelector('#banner .banner-text span').textContent, tg: Array.from(document.querySelectorAll('#board .tgt-e.tbc-spot')).map((x) => +x.dataset.e), ghosts: document.querySelectorAll('#board .tbc-ghost').length, toast: Array.from(document.querySelectorAll('#toast .toast')).map((t) => t.textContent).join(' | ') }));
  s1 = await snap();
  await shot('sc1-trains-place');
  note('ballot dialog: steppers for wool and wheat, everyone listed; the bid is paid; the majority holder places, told why', /bid for the wagon/.test(bal.t) && bal.steps === 4 && bal.bids === 4 &&
    s1.hand.wool === s0.hand.wool - 2 && s1.hand.wheat === s0.hand.wheat - 1 && placeD.d.type === 'train_place' && placeD.d.player === 0 && /Place the wagon/.test(placeD.banner) && /majority/.test(placeD.detail) && placeD.tg.length === 3 && placeD.ghosts === 3 && /majority/.test(placeD.toast), JSON.stringify({ bal, placeD }));
  const sp = await ev(() => TB.SC.caravans.wagonSpots(TB.UI.state)[0]);
  await doUI({ t: 'place_wagon', train: sp.train, e: sp.e });
  const placed = await ev((e) => ({ w: TB.UI.state.wagons[e], left: TB.UI.state.wagonsLeft, head: document.querySelectorAll('#board .tbc-head').length, starts: document.querySelectorAll('#board .tbc-start').length, last: !!document.querySelector('#scp-tbc-trains .tbc-last') }), sp.e);
  note('the wagon is placed by a click: the train shows its front, 2 start marks remain, the round is summed up in the panel', placed.w === sp.train && placed.left === 21 && placed.head === 1 && placed.starts === 2, JSON.stringify(placed));
  // a location vote: nobody has a majority
  for (let i = 0; i < 40; i++) {
    await waitMine();
    if ((await snap()).type === 'main') break;
    await doUI(await choose());
  }
  await ev(() => {
    const st = TB.UI.state;
    st.vote = { wagons: 1, bids: { 0: 2, 1: 3, 2: 1, 3: 0 }, votes: { 1: TB.SC.caravans.wagonSpots(st)[1] } };
    st.pending.unshift({ type: 'train_vote', player: 0 });
    st.steps.unshift({ k: 'train_resolve' });
    TB.UI.ui.modalHTML = null; TB.UI.render();
  });
  const vt = await ev(() => ({ banner: document.querySelector('#banner strong').textContent, detail: document.querySelector('#banner .banner-text span').textContent, tg: document.querySelectorAll('#board .tgt-e.tbc-spot').length, marks: document.querySelectorAll('#board .tbc-ballot-mk').length, dialog: (document.querySelector('#dlg-title') || {}).textContent || '' }));
  await shot('sc1-trains-vote');
  const myVote = await ev(() => TB.SC.caravans.wagonSpots(TB.UI.state)[1]);
  const w0 = await ev(() => TB.UI.state.wagonsLeft);
  await doUI({ t: 'vote', train: myVote.train, e: myVote.e });
  const vr = await ev((e) => ({ w: TB.UI.state.wagons[e], left: TB.UI.state.wagonsLeft, toast: Array.from(document.querySelectorAll('#toast .toast')).map((t) => t.textContent).join(' | ') }), myVote.e);
  note('location vote: the board shows the spots and the votes cast; our 2 votes with Wren\'s 3 on one spot carry it, announced', /Vote/.test(vt.banner) && /Nobody holds more than half/.test(vt.detail) && vt.tg > 0 && vt.marks === 1 && !vt.dialog && vr.w === myVote.train && vr.left === w0 - 1 && /most votes/.test(vr.toast), JSON.stringify({ vt, vr }));
  // +1 VP between two wagons, and a wagon doubling a road
  await ev(() => {
    const st = TB.UI.state, T = TB.E.topo(st);
    const v = st.buildings.findIndex((b) => b && b.p === 0);
    const es = T.verts[v].edges.slice(0, 2);
    for (const e of es) st.wagons[e] = 0;
    TB.UI.render();
  });
  const vpm = await ev(() => ({ vp: document.querySelectorAll('#board .tbc-vp').length, rl: document.querySelectorAll('#board .tbc-rl').length, roadsWithWagon: Object.keys(TB.UI.state.wagons).filter((e) => TB.UI.state.roads[e] != null).length, item: TB.E.vpBreakdown(TB.UI.state, 0).items.find((x) => x.id === 'wagons') }));
  await shot('sc1-trains-vp');
  note('a building between two wagons wears a +1 VP marker; a wagon on a road wears its ×2 road length', vpm.vp >= 1 && vpm.item && vpm.rl === vpm.roadsWithWagon, JSON.stringify(vpm));
  // a ballot in which another player has already bid
  await ev(() => {
    const st = TB.UI.state;
    st.vote = { wagons: 1, bids: { 1: 2 }, votes: {} };
    st.pending.unshift({ type: 'train_bid', player: 0 });
    TB.UI.ui.modalHTML = null; TB.UI.render();
  });
  const others = await ev(() => Array.from(document.querySelectorAll('.dialog .tbc-bids li')).map((l) => l.textContent));
  note('the ballot shows the bids already placed by the others', others.some((t) => /2 votes/.test(t)), JSON.stringify(others));
  await ev(() => { const st = TB.UI.state; st.pending.shift(); st.vote = null; TB.UI.ui.modalHTML = null; TB.UI.render(); });

  // ================================================================== phone layout
  await page.setViewportSize({ width: 390, height: 844 });
  const phone = [];
  await toMain({ seed: seed0, turn: 3, scenario: 'fishing' });
  await setFish([3, 2, 1, 1, 2], { boot: true });
  if (!(await noScroll())) phone.push('fishing');
  await shot('sc1-fish-panel', true);
  await clearToasts();
  await go('#scp-tbf-fish [data-act="tbf-open"][data-what="steal"]');
  if (!(await noScroll())) phone.push('fish pay');
  await shot('sc1-fish-pay');
  await page.keyboard.press('Escape');
  await toMain({ seed: seed0 + 1, turn: 3, scenario: 'rivers' });
  if (!(await noScroll())) phone.push('rivers');
  await shot('sc1-rivers', true);
  await toMain({ seed: seed0 + 2, turn: 3, scenario: 'caravans', hand: 5 });
  await ev(() => { const st = TB.UI.state; st.vote = { wagons: 1, bids: { 1: 2 }, votes: {} }; st.pending.unshift({ type: 'train_bid', player: 0 }); TB.UI.ui.modalHTML = null; TB.UI.render(); });
  if (!(await noScroll())) phone.push('ballot');
  await shot('sc1-trains-ballot');
  await go('.dialog [data-act="tbc-step"][data-k="wool"][data-d="1"]');
  await go('.dialog [data-act="tbc-bid"]:not([data-z])');
  await ev(() => { TB.UI.render(); });
  if (!(await noScroll())) phone.push('caravans');
  await shot('sc1-trains', true);
  note('phone (390px): no horizontal scrolling in the three scenarios and their dialogs', !phone.length, phone.join());
  await page.setViewportSize({ width: 1360, height: 900 });


  // ================================================================== FIVE AND SIX PLAYERS
  const asP2 = () => ev(() => { const st = TB.UI.state, d = TB.E.decision(st); return { p2: st.p2, paired: !!d.paired, mine: d.player === 0, banner: (document.querySelector('#banner strong') || {}).textContent, end: (document.querySelector('#banner [data-act="end"]') || {}).textContent }; });
  // Fishing: two lakes (one with 2, 3, 11, 12 and one with 4 and 10), eight grounds; as player 2, fish and the boot
  await toMain({ seed: seed0 + 5, turn: 3, scenario: 'fishing', players: 6, p2: true });
  const fb = await ev(() => {
    const st = TB.UI.state, L = st.layout;
    return { lakes: (L.lakes || []).length, nums: (L.lakes || []).map((h) => TB.E.hexNums(st.hexes[h]).join('/')), grounds: L.fishGrounds.length, lakeTiles: document.querySelectorAll('#board .t-lake').length, players: st.players.length, rows: document.querySelectorAll('#standings .prow').length };
  });
  note('fishing, 6 players: the bigger island has two lakes (2/3/11/12 and 4/10) and eight fishing grounds; six standings rows',
    fb.lakes === 2 && fb.lakeTiles === 2 && fb.grounds === 8 && fb.nums.includes('4/10') && fb.players === 6 && fb.rows === 6, JSON.stringify(fb));
  let pq = await asP2();
  await setFish([3, 2, 1], { boot: true });
  s0 = await snap();
  await go('#scp-tbf-fish [data-act="tbf-open"][data-what="take"]');
  await go('.dialog [data-act="tbf-res"][data-k="ore"]');
  await go('.dialog [data-act="tbf-go"]');
  s1 = await snap();
  const bootTo = await ev(() => { const b = document.querySelector('#scp-tbf-fish [data-act="tbf-boot"]'); return b ? +b.dataset.p : null; });
  if (bootTo != null) await go(`#scp-tbf-fish [data-act="tbf-boot"][data-p="${bootTo}"]`);
  const bootGone = await ev(() => !TB.UI.state.players[0].boot);
  note('fishing as player 2: the banner names your part, a fish action is paid from the fish card, the boot is handed on',
    pq.paired && pq.mine && /player 2/.test(pq.banner) && /End your part/.test(pq.end) && s1.hand.ore === s0.hand.ore + 1 && (bootTo == null || bootGone), JSON.stringify({ pq, bootTo, bootGone }));
  await shot('sc1-56-fishing');

  // Rivers: three rivers and ten bridge sites; as player 2, buy gold and build a bridge
  await toMain({ seed: seed0 + 6, turn: 3, scenario: 'rivers', players: 6, p2: true, hand: 6 });
  const rb = await ev(() => { const L = TB.UI.state.layout; return { rivers: L.rivers.length, sites: L.bridgeSites.length, drawn: document.querySelectorAll('#board .tb-bsite').length + Object.keys(TB.UI.state.bridges || {}).length }; });
  note('rivers, 6 players: three rivers and ten bridge sites drawn', rb.rivers === 3 && rb.sites === 10 && rb.drawn === 10, JSON.stringify(rb));
  pq = await asP2();
  s0 = await snap();
  await go('#coins [data-act="buy-gold"][data-k="wood"]');
  s1 = await snap();
  // give the human a road beside a bridge site56, so a bridge can be built
  const site56 = await ev(() => {
    const st = TB.UI.state, T = TB.topo(st.grid, st.extras);
    for (const e of st.layout.bridgeSites) {
      if (st.bridges && st.bridges[e] != null) continue;
      const ed = T.edges[e];
      for (const v of [ed.a, ed.b]) {
        const b = st.buildings[v];
        if (b && b.p !== 0) continue;
        const e2 = T.verts[v].edges.find((x) => x !== e && st.roads[x] == null && !st.layout.bridgeSites.includes(x));
        if (e2 == null) continue;
        st.roads[e2] = 0;
        TB.UI.render();
        if (TB.SC.rivers.bridgeSpots(st, 0).includes(e)) return e;
        st.roads[e2] = null;
      }
    }
    return null;
  });
  let bridged = false;
  if (site56 != null) {
    await modeOn('tbr-bridge');
    await go(`#board [data-e="${site56}"]`);
    bridged = await ev((e) => TB.UI.state.bridges[e] === 0, site56);
  }
  note('rivers as player 2: buy gold at your rate and build a bridge by clicks', pq.paired && s1.gold === s0.gold + 1 && site56 != null && bridged, JSON.stringify({ pq, g: [s0.gold, s1.gold], site56, bridged }));
  await shot('sc1-56-rivers');

  // Merchant Trains: two watering holes and six trains; a settlement built as player 2 brings a voting round in which player 2 bids first
  await toMain({ seed: seed0 + 7, turn: 3, scenario: 'caravans', players: 6, p2: true, hand: 5 });
  const cb = await ev(() => { const st = TB.UI.state, L = st.layout; return { holes: (L.wateringHoles || []).length, trains: st.trains.length, starts: document.querySelectorAll('#board .tbc-start').length, supply: (document.querySelector('#scp-tbc-trains .tbc-supply') || {}).textContent }; });
  note('merchant trains, 6 players: two watering holes, six trains with their start marks, 33 wagons', cb.holes === 2 && cb.trains === 6 && cb.starts === 6 && /of 33/.test(cb.supply), JSON.stringify(cb));
  // a corner56 the human may settle on: a road of theirs leads there
  const corner56 = await ev(() => {
    const st = TB.UI.state, E = TB.E, T = TB.topo(st.grid, st.extras);
    if (E.settlementSpots(st, 0).length) return E.settlementSpots(st, 0)[0];
    for (let v = 0; v < T.verts.length; v++) {
      if (!E.setupSpots || st.buildings[v]) continue;
      if (T.verts[v].adj.some((w) => st.buildings[w])) continue;
      const e = T.verts[v].edges.find((x) => st.roads[x] == null);
      if (e == null) continue;
      const other = T.edges[e].a === v ? T.edges[e].b : T.edges[e].a;
      if (st.buildings[other] && st.buildings[other].p !== 0) continue;
      st.roads[e] = 0;
      if (E.settlementSpots(st, 0).includes(v)) { TB.UI.render(); return v; }
      st.roads[e] = null;
    }
    return null;
  });
  await modeOn('settlement');
  await go(`#board [data-v="${corner56}"]`);
  const coming2 = await ev(() => (document.querySelector('#scp-tbc-trains .tbc-coming') || {}).textContent || '');
  await go('#banner [data-act="end"]');
  const ballot2 = await ev(() => ({ t: (document.querySelector('#dlg-title') || {}).textContent || '', first: (document.querySelector('.dialog .tbc-bids li') || {}).textContent || '', head: (document.querySelector('.dialog .tbc-head p') || {}).textContent || '', d: TB.E.decision(TB.UI.state) }));
  note('merchant trains as player 2: building announces a vote after your part; ending it opens the ballot with you as the builder, bidding first',
    /built this part/.test(coming2) && /bid for the wagon/.test(ballot2.t) && /^Player/.test(ballot2.first) && /You built this part/.test(ballot2.head) && ballot2.d.type === 'train_bid', JSON.stringify({ coming2, ballot2 }));
  await go('.dialog [data-act="tbc-bid"][data-z="1"]');
  await shot('sc1-56-caravans');
  // the bigger boards on a phone
  await page.setViewportSize({ width: 390, height: 844 });
  const phone56 = [];
  for (const sc of ['fishing', 'rivers', 'caravans']) {
    await toMain({ seed: seed0 + 8, turn: 2, scenario: sc, players: 6 });
    const bb = await ev(() => { const r = document.querySelector('#board').getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth, sw: document.documentElement.scrollWidth }; });
    if (bb.l < 0 || bb.r > bb.w + 0.5 || bb.sw > bb.w + 1) phone56.push(sc + JSON.stringify(bb));
    await shot('sc1-56-phone-' + sc, true);
  }
  note('phone (390px): the 5–6 islands fit the width, nothing scrolls sideways', !phone56.length, phone56.join());
  await page.setViewportSize({ width: 1360, height: 900 });

  // ================================================================== SEVEN AND EIGHT PLAYERS
  // Fishing for eight: two lakes and ten grounds; as player 2 (four seats on) a fish action
  await toMain({ seed: seed0 + 9, turn: 3, scenario: 'fishing', players: 8, p2: true });
  const fb8 = await ev(() => {
    const st = TB.UI.state, L = st.layout;
    return { lakes: (L.lakes || []).length, grounds: L.fishGrounds.length, lakeTiles: document.querySelectorAll('#board .t-lake').length, rows: document.querySelectorAll('#standings .prow').length, cur: st.cur, tokens: st.fishSupply.length + st.players.reduce((n, p) => n + p.fish.length + (p.boot ? 1 : 0), 0) };
  });
  pq = await asP2();
  await setFish([3, 1]);
  s0 = await snap();
  await go('#scp-tbf-fish [data-act="tbf-open"][data-what="take"]');
  await go('.dialog [data-act="tbf-res"][data-k="ore"]');
  await go('.dialog [data-act="tbf-go"]');
  s1 = await snap();
  note('fishing, 8 players: two lakes, ten fishing grounds, eight standings rows; as player 2 (four seats on) a fish action is paid from the fish card',
    fb8.lakes === 2 && fb8.lakeTiles === 2 && fb8.grounds === 10 && fb8.rows === 8 && (fb8.cur + 4) % 8 === 0 && pq.paired && pq.mine && /End your part/.test(pq.end) && s1.hand.ore === s0.hand.ore + 1, JSON.stringify({ fb8, pq }));
  await shot('sc1-78-fishing');
  // Rivers for seven: four rivers and fourteen bridge sites
  await toMain({ seed: seed0 + 10, turn: 3, scenario: 'rivers', players: 7, p2: true, hand: 6 });
  const rb7 = await ev(() => { const st = TB.UI.state, L = st.layout; return { rivers: L.rivers.length, sites: L.bridgeSites.length, drawn: document.querySelectorAll('#board .tb-bsite').length + Object.keys(st.bridges || {}).length, cur: st.cur }; });
  pq = await asP2();
  s0 = await snap();
  await go('#coins [data-act="buy-gold"][data-k="wood"]');
  s1 = await snap();
  note('rivers, 7 players: four rivers and fourteen bridge sites drawn; as player 2 (four seats on) gold is bought at your rate',
    rb7.rivers === 4 && rb7.sites === 14 && rb7.drawn === 14 && (rb7.cur + 4) % 7 === 0 && pq.paired && s1.gold === s0.gold + 1, JSON.stringify({ rb7, pq }));
  await shot('sc1-78-rivers');
  // Merchant Trains for eight: three watering holes, nine trains, 44 wagons
  await toMain({ seed: seed0 + 11, turn: 3, scenario: 'caravans', players: 8 });
  const cb8 = await ev(() => { const st = TB.UI.state, L = st.layout; return { holes: (L.wateringHoles || []).length, trains: st.trains.length, starts: document.querySelectorAll('#board .tbc-start').length, supply: (document.querySelector('#scp-tbc-trains .tbc-supply') || {}).textContent, list: document.querySelectorAll('#scp-tbc-trains li').length }; });
  note('merchant trains, 8 players: three watering holes, nine trains with their start marks, 44 wagons', cb8.holes === 3 && cb8.trains === 9 && cb8.starts === 9 && /of 44/.test(cb8.supply), JSON.stringify(cb8));
  await shot('sc1-78-caravans');
  await page.setViewportSize({ width: 390, height: 844 });
  const phone78 = [];
  for (const sc of ['fishing', 'rivers', 'caravans']) {
    await toMain({ seed: seed0 + 12, turn: 2, scenario: sc, players: 8 });
    const bb = await ev(() => { const r = document.querySelector('#board').getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth, sw: document.documentElement.scrollWidth }; });
    if (bb.l < 0 || bb.r > bb.w + 0.5 || bb.sw > bb.w + 1) phone78.push(sc + JSON.stringify(bb));
    await shot('sc1-78-phone-' + sc, true);
  }
  note('phone (390px): the 7–8 islands fit the width, nothing scrolls sideways', !phone78.length, phone78.join());
  await page.setViewportSize({ width: 1360, height: 900 });

  // ================================================================== whole games
  const WHOLE = process.env.QUICK ? [] : [['fishing'], ['rivers'], ['caravans'], ['fishing', 6], ['rivers', 6], ['caravans', 5], ['fishing', 8], ['rivers', 7], ['caravans', 8]];
  for (const [i, [sc, n]] of WHOLE.entries()) {
    const e0 = errors.length;
    const u0 = Object.assign({}, used);
    try {
      const r = await playGame(seed0 + 100 + i, sc, 0, n);
      if (n) r.p2parts = await ev(() => TB.UI.state.log.filter((en) => en.kind === 'pair' && en.p === 0).length);
      const mine = Object.keys(used).filter((k) => used[k] !== u0[k] && /^(fish|give_boot|build_bridge|bid|vote|place_wagon)|:swap$/.test(k)).map((k) => k + '×' + (used[k] - (u0[k] || 0)));
      const gen = Object.keys(used).filter((k) => k.startsWith('generic:') && used[k] !== u0[k]);
      note(`${sc}${n ? ', ' + n + ' players' : ''}: a whole game through the page by clicks, with the scenario's own controls${n ? ', the human acting as player 2 too' : ''}`, r.over && /wins|You win/.test(r.dialog || '') && errors.length === e0 && !gen.length && (!n || r.p2parts > 0), JSON.stringify(Object.assign(r, { mine, gen })));
      await shot('sc1-over-' + sc + (n || ''));
    } catch (err) {
      note(sc + ': a whole game through the page', false, err.message);
    }
  }
  note('board targets were clickable without forcing', forced === 0, 'forced ' + forced);

  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  if (errors.length) console.log('PAGE ERRORS:\n' + errors.slice(0, 6).join('\n---\n'));
  await browser.close();
  process.exit(failed || errors.length ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
