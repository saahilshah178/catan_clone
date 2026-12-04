// Corsair Reach UI test: plays whole games on the real page (explorers.html) in headless Chromium,
// making every one of the human's moves through the clicks a person would use (board targets, banner,
// ship bar and panel buttons, dialogs), then checks the individual flows one by one: the new-game
// dialog, setup, rolling, discards, the pirate, stealing, every kind of trade, every build (with ship
// scrapping and evicting), movement (costs, exploring, tribute, extra moves, chasing the pirate, the fish
// roll), loading and delivering, settling, a pirate lair falling, hints, the rulebook, keyboard
// shortcuts, autosave and the final scores.
// Usage: node test/ep/flows.js [games] [seed] [width] [height]   (screenshots: SHOTS=dir)
const path = require('path');
const { chromium } = require('playwright');
const games = parseInt(process.argv[2] || '2', 10);
const seed0 = parseInt(process.argv[3] || '7', 10);
const W = parseInt(process.argv[4] || '1360', 10), H = parseInt(process.argv[5] || '900', 10);
const PAGE = 'file://' + path.join(__dirname, '..', '..', 'explorers.html');
const SHOTS = process.env.SHOTS || '';
// SLOW=n stretches the click timeouts n times, for a machine busy with other work
const SLOW = Math.max(1, parseFloat(process.env.SLOW || '1') || 1);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message + '\n' + (e.stack || '')));
  await page.goto(PAGE);
  await page.waitForFunction(() => window.EP && EP.UI && EP.UI.state);

  const results = [];
  const note = (name, ok, extra) => { results.push({ name, ok }); console.log((ok ? '  ok  ' : 'FAIL  ') + name + (extra ? '  (' + extra + ')' : '')); };
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'ui-' + name + '.png') }); };
  const click = async (sel) => {
    try { await page.click(sel, { timeout: 2500 * SLOW }); return true; } catch (e) {
      if (process.env.WHY) console.log(e.message.split('\n').slice(0, 14).join('\n'));
      try { await page.click(sel, { timeout: 800 * SLOW, force: true }); return 'forced'; } catch (e2) { return false; }
    }
  };
  const used = {};
  let forced = 0;
  const go = async (sel) => {
    const r = await click(sel);
    if (r === 'forced') {
      forced++;
      // what lay on top of the target's middle
      const top = await ev((sel) => {
        const el = document.querySelector(sel);
        if (!el) return 'gone';
        const b = el.getBoundingClientRect();
        const at = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        const g = at && at.closest('[class]');
        return g ? (g.closest('.tgt') ? g.closest('.tgt').outerHTML.slice(0, 120) : g.className.baseVal != null ? g.className.baseVal : g.className) : String(at && at.tagName);
      }, sel).catch(() => '?');
      console.log('    (had to force a click on ' + sel + '; on top: ' + top + ')');
    }
    if (!r) {
      const why = await ev(() => { const U = EP.UI, st = U.state, d = EP.E.decision(st); return JSON.stringify({ d, mode: U.ui.mode, sel: U.ui.sel, modal: U.ui.modal && U.ui.modal.type, dlg: (document.querySelector('#dlg-title') || {}).textContent, hand: st.players[0].hand, gold: st.players[0].gold }); });
      throw new Error('could not click ' + sel + ' ' + why);
    }
  };
  // a build button toggles its mode: press it only when that mode is not already on
  const modeOn = async (m) => { if ((await ev(() => EP.UI.ui.mode && EP.UI.ui.mode.type)) !== m) await go(`[data-act="mode"][data-mode="${m}"]`); };
  const selectShip = async (id) => {
    if ((await ev(() => EP.UI.selShip() && EP.UI.selShip().id)) === id) return;
    if (await ev((id) => !!document.querySelector(`#board [data-ship="${id}"]`), id)) await go(`#board [data-ship="${id}"]`);
    else await go(`#fleet [data-act="sel-ship"][data-id="${id}"]`);
  };
  const same = (a, b) => JSON.stringify(normal(a)) === JSON.stringify(normal(b));
  function normal(a) {
    const o = {};
    for (const k of Object.keys(a).sort()) o[k] = Array.isArray(a[k]) ? a[k].slice().sort() : a[k];
    if (o.t && !o.type) o.type = o.t;
    delete o.t;
    return o;
  }

  // ------------------------------------------------------------ first visit
  const first = await ev(() => ({
    title: document.querySelector('#dlg-title') && document.querySelector('#dlg-title').textContent,
    menu: !!document.querySelector('a.menu-link[href="index.html"]'),
    preview: !!document.querySelector('.ep-preview .ep-track'),
    online: (document.querySelector('#btn-online') || {}).hidden,
  }));
  note('first visit opens the welcome dialog with a chart preview; the header links to the menu; online is hidden', /Welcome/.test(first.title) && first.menu && first.preview && first.online === true, JSON.stringify(first));
  await shot('welcome-' + W);
  await go('.dialog [data-act="ng-start"]');

  // the human's policy: mostly what the hint advisor suggests, sometimes anything legal
  const choose = () => ev(() => {
    const st = EP.UI.state, E = EP.E, d = E.decision(st);
    const box = (window.__box = window.__box || { rng: 4242 });
    const r = () => BH.rand(box);
    if (EP.Bots && EP.Bots.hint && r() < 0.8) {
      try { const h = EP.Bots.hint(st, 0); if (h && h.action && E.tryApply(E.clone(st), h.action).ok) return h.action; } catch (err) { /* fall through */ }
    }
    if (d.type === 'discard') return { type: 'discard', cards: E.sampleCards(st.players[0].hand, d.count, box) };
    const list = E.actions(st).filter((a) => !(d.type === 'trade_response' && a.accept && !E.canAfford(st, 0, d.get)));
    if (d.type === 'action' || d.type === 'movement') {
      const W = {
        build_settlement: 60, build_harbor: 60, build_ship: 8, build_road: 6, build_crew: 10, build_settler: 8, supply_trade: 2, gold_buy: 4, fast_gold: 2, offer_trade: 0.6, end_actions: 4,
        move_ship: 20, buy_move: 2, chase: 6, fish_roll: 6, exchange: 6, crew_to_lair: 40, crew_to_farm: 40, load_spice: 40, load_fish: 40, load_crew: 10, deliver: 100, settle: 100, end_turn: 3,
      };
      let tot = 0;
      for (const a of list) tot += W[a.type] || 1;
      let x = r() * tot;
      for (const a of list) { x -= W[a.type] || 1; if (x <= 0) return a; }
      return d.type === 'action' ? { type: 'end_actions' } : { type: 'end_turn' };
    }
    return list[Math.floor(r() * list.length)];
  });

  const pickCards = async (cards) => { for (const k of Object.keys(cards)) for (let i = 0; i < cards[k]; i++) await go(`.dialog [data-act="pick-add"][data-k="${k}"]`); };
  async function clickLoad(a) {
    await selectShip(a.ship);
    const i = await ev((a) => {
      const norm = (x) => { const o = {}; for (const k of Object.keys(x).sort()) o[k] = Array.isArray(x[k]) ? x[k].slice().sort() : x[k]; return JSON.stringify(o); };
      const btns = Array.from(document.querySelectorAll('#banner [data-act="load"]'));
      return btns.findIndex((b) => norm(JSON.parse(b.dataset.a)) === norm(a));
    }, a);
    if (i < 0) throw new Error('no ship-bar button for ' + JSON.stringify(a));
    return go(`#banner [data-act="load"] >> nth=${i}`);
  }
  async function doUI(a) {
    const t = a.type || a.t;
    used[t] = (used[t] || 0) + 1;
    switch (t) {
      case 'place': return a.v != null ? go(`#board [data-v="${a.v}"]`) : go(`#board [data-e="${a.e}"]`);
      case 'roll': return go('#banner [data-act="roll"]');
      case 'end_actions': case 'end_turn':
        // a build mode stays on while another of that piece can be paid for: Cancel it first, as a person would
        if (await ev(() => !!EP.UI.ui.mode)) await go('#banner [data-act="mode-off"]');
        return go('#banner [data-act="end"]');
      case 'build_road': await modeOn('road'); return go(`#board [data-e="${a.e}"]`);
      case 'build_settlement': await modeOn('settlement'); return go(`#board [data-v="${a.v}"]`);
      case 'build_harbor': await modeOn('harbor'); return go(`#board [data-v="${a.v}"]`);
      case 'build_ship':
        await modeOn('ship');
        if (a.scrap != null) { used.scrap = (used.scrap || 0) + 1; await go(`#banner [data-act="pick-scrap"][data-id="${a.scrap}"]`); }
        return go(`#board [data-e="${a.e}"]`);
      case 'build_settler': case 'build_crew': {
        await modeOn(t === 'build_settler' ? 'settler' : 'crew');
        await go(`#banner [data-act="place-piece"][data-key="${a.to.v != null ? 'v' + a.to.v : 's' + a.to.ship}"]`);
        if (a.evict) {
          used.evict = (used.evict || 0) + 1;
          const i = await ev((ev_) => EP.UI.ui.modal.options.findIndex((o) => o.a.evict === ev_), a.evict);
          return go(`.dialog [data-act="choose"][data-i="${i}"]`);
        }
        return true;
      }
      case 'supply_trade':
        await go('[data-act="open-trade"]');
        await go(`.dialog [data-act="supply-give"][data-k="${a.give}"]`);
        await go(`.dialog [data-act="supply-get"][data-k="${a.get}"]`);
        await go('.dialog [data-act="supply-trade"]');
        return go('.dialog [data-act="close-modal"]');
      case 'gold_buy':
        await go('[data-act="open-trade"]');
        await go(`.dialog [data-act="gold-buy"][data-k="${a.get}"]`);
        return go('.dialog [data-act="close-modal"]');
      case 'fast_gold':
        await go('[data-act="open-trade"]');
        await go(`.dialog [data-act="fast-gold"][data-k="${a.give}"]`);
        return go('.dialog [data-act="close-modal"]');
      case 'offer_trade':
        await go('[data-act="open-trade"]');
        await go('.dialog [data-act="trade-tab"][data-tab="rivals"]');
        for (const k in a.give) for (let i = 0; i < a.give[k]; i++) await go(`.dialog [data-act="tr-give-add"][data-k="${k}"]`);
        for (const k in a.get) for (let i = 0; i < a.get[k]; i++) await go(`.dialog [data-act="tr-want-add"][data-k="${k}"]`);
        await go(`.dialog [data-act="tr-ask"][data-p="${a.to}"]`);
        return go('.dialog [data-act="close-modal"]');
      case 'buy_move': await selectShip(a.ship); return go('#banner [data-act="buy-move"]');
      case 'move_ship': await selectShip(a.ship); return go(`#board [data-e="${a.e}"]`);
      case 'chase': await selectShip(a.ship); return go('#banner [data-act="chase"]');
      case 'fish_roll': return go('#banner [data-act="fish"]');
      case 'settle': await selectShip(a.ship); return go(`#board [data-v="${a.v}"]`);
      case 'exchange': case 'crew_to_lair': case 'crew_to_farm': case 'load_spice': case 'load_fish': case 'load_crew': case 'deliver':
        return clickLoad(a);
      case 'pirate': return go(`#board [data-h="${a.hex}"]`);
      case 'steal': return go(`.dialog [data-act="steal"][data-p="${a.victim}"]`);
      case 'discard': await pickCards(a.cards); return go('[data-act="submit-discard"]');
      case 'trade_reply': return go(`.dialog [data-act="respond"][data-ok="${a.accept ? 1 : 0}"]`);
    }
    throw new Error('no UI for ' + t);
  }

  // waits for the bots (running at "instant" pace) until the human has something to do
  const waitMine = () => page.waitForFunction(() => {
    const U = EP.UI, st = U.state;
    return st.phase === 'over' || EP.E.decision(st).p === 0 || (U.ui.modal && U.ui.modal.type === 'report');
  }, null, { timeout: 30000 });
  const closeReport = async () => {
    if (await ev(() => !!(EP.UI.ui.modal && EP.UI.ui.modal.type === 'report'))) { used.report = (used.report || 0) + 1; await go('.dialog [data-act="close-modal"]'); return true; }
    return false;
  };

  async function playGame(seed, levels, n) {
    await ev(([seed, levels, n]) => {
      const U = EP.UI;
      U.ui.modal = null;
      Object.assign(U.settings, { speed: 'instant', levels, players: n });
      window.__box = { rng: seed };
      U.newGame(seed);
    }, [seed, levels, n]);
    let moves = 0, refused = 0, shotMove = false, shotAct = false;
    for (let i = 0; i < 6000; i++) {
      await waitMine();
      if (await closeReport()) continue;
      const s = await ev(() => { const st = EP.UI.state; return { over: st.phase === 'over', seq: st.seq, type: EP.E.decision(st).type, turn: st.turn, p2: st.p2 === 0 }; });
      if (s.over) break;
      if (s.p2) used.p2 = (used.p2 || 0) + 1;
      const a = await choose();
      if (!shotMove && s.type === 'movement' && s.turn > 12 && (a.type === 'move_ship')) {
        await selectShip(a.ship);
        await shot('movement-' + W); shotMove = true;
      }
      if (!shotAct && s.type === 'action' && s.turn > 16) { await shot('action-' + W); shotAct = true; }
      await doUI(a);
      moves++;
      const after = await ev(() => EP.UI.state.seq);
      if (after === s.seq) {
        refused++;
        if (refused > 30) throw new Error('moves keep failing: ' + JSON.stringify(a));
        await ev(() => { EP.UI.ui.modal = null; EP.UI.ui.mode = null; EP.UI.render(); });
      }
    }
    return ev(() => { const st = EP.UI.state; return { over: st.phase === 'over', winner: st.winner, turn: st.turn, vp: st.players.map((p) => EP.E.vp(st, p.id)), dialog: document.querySelector('#dlg-title') && document.querySelector('#dlg-title').textContent }; })
      .then((r) => Object.assign(r, { moves, refused }));
  }

  const LEVELS = [['hard', 'medium', 'easy'], ['easy', 'easy', 'easy'], ['hard', 'hard', 'hard'], ['medium', 'medium', 'medium']];
  for (let g = 0; g < games; g++) {
    const n = g % 2 ? 3 : 4;
    const lv = LEVELS[g % LEVELS.length];
    const t0 = Date.now();
    try {
      const r = await playGame(seed0 + g, lv, n);
      note(`a whole ${n}-player game (rivals ${lv.slice(0, n - 1).join('/')}) played through the page, the human by clicks`, r.over && /wins|You win/.test(r.dialog || ''), JSON.stringify(r) + ' ' + Math.round((Date.now() - t0) / 1000) + 's');
      if (g === 0) await shot('gameover-' + W);
    } catch (err) {
      note(`a whole ${n}-player game played through the page`, false, err.message);
    }
    if (errors.length) break;
  }
  if (games) {
    note('the human used the main kinds of move', ['place', 'roll', 'end_actions', 'end_turn', 'build_road', 'build_harbor', 'build_ship', 'build_crew', 'move_ship', 'fish_roll', 'exchange', 'trade_reply']
      .every((k) => used[k]) && (used.build_settlement || used.settle) && (used.crew_to_lair || used.crew_to_farm), JSON.stringify(used));
    note('board targets were clickable without forcing', forced === 0, 'forced ' + forced);
  }

  // ------------------------------------------------------------ individual flows
  // A fresh game played on by the engine (random moves, no trades) until the human's decision `stop`
  // on turn >= `turn`; then the human's hand is filled to `hand` of each and their gold set.
  const toStep = (opts) => ev((opts) => {
    const U = EP.UI, E = EP.E;
    U.ui.modal = null;
    Object.assign(U.settings, { speed: 'instant', players: opts.players || 4 });
    U.newGame(opts.seed || 99);
    clearTimeout(U.ui.timer);
    const st = U.state, box = { rng: 5 };
    let n = 0;
    while (n++ < 5000 && st.phase !== 'over') {
      const d = E.decision(st);
      if (d.p === 0 && d.type === (opts.stop || 'action') && st.turn >= (opts.turn || 1) && (!opts.p2 || st.p2 === 0) && (!opts.p1 || st.p2 == null)) break;
      let a = E.randomAction(st, box);
      if (a.type === 'offer_trade') a = { type: 'end_actions' };
      if (d.type === 'trade_response') a = { type: 'trade_reply', accept: false };
      E.apply(st, a);
    }
    const me = st.players[0];
    if (opts.hand != null) for (const k of EP.RES) { const want = opts.hand - me.hand[k]; const m = Math.max(-me.hand[k], Math.min(want, st.supply[k])); st.supply[k] -= m; me.hand[k] += m; }
    if (opts.gold != null) me.gold = opts.gold;
    U.ui.logN = st.log.length ? st.log[st.log.length - 1].n : st.seq; U.ui.mode = null; U.ui.sel = null; U.render();
    return E.decision(st).type;
  }, opts);
  const snap = () => ev(() => {
    const st = EP.UI.state, d = EP.E.decision(st);
    return { seq: st.seq, type: d.type, mine: d.p === 0, hand: Object.assign({}, st.players[0].hand), gold: st.players[0].gold, flags: st.flags, pirate: st.pirate, pieces: EP.E.pieces(st, 0), ships: st.ships.filter((s) => s.p === 0).map((s) => ({ id: s.id, e: s.e, cargo: s.cargo.slice(), mp: s.mp, extra: s.extra, done: s.done })), modal: document.querySelector('#dlg-title') && document.querySelector('#dlg-title').textContent };
  });
  const sumH = (h) => ['wood', 'brick', 'wool', 'wheat', 'ore'].reduce((n, k) => n + (h[k] || 0), 0);

  // in the page: the human's first ship, launched beside their harbor settlement if they have none
  const ensureShip = `window.__myShip = function () {
    const st = EP.UI.state, E = EP.E, T = E.topo(st);
    let s = st.ships.find((x) => x.p === 0);
    if (s) return s;
    const hv = st.buildings.findIndex((b) => b && b.p === 0 && b.kind === 'harbor');
    const e = T.verts[hv].edges.find((x) => E.shipEdgeOk(st, x) && st.ships.filter((y) => y.e === x).length < 2);
    s = { id: st.nextShip++, p: 0, e, cargo: [], moved: false, mp: 4, extra: false, tribute: false, tried: false, done: false };
    st.ships.push(s);
    return s;
  };`;
  await page.addInitScript(ensureShip);
  await ev(ensureShip);

  // -- the new-game dialog: 3 players, a name, a level, the island options change the preview
  await go(await ev(() => (document.querySelector('.dialog [data-act="open-new"]') ? '.dialog [data-act="open-new"]' : '[data-act="open-new"]')));
  const pv0 = await ev(() => document.querySelector('.ep-preview').innerHTML.length + ':' + document.querySelectorAll('.ep-preview .ep-track .ep-space').length);
  await go('.dialog [data-act="ng-players"][data-n="3"]');
  const rivals3 = await ev(() => document.querySelectorAll('.dialog select[data-bind="level"]').length);
  const html0 = await ev(() => document.querySelector('.ep-preview').innerHTML);
  await page.check('#ng-shuffleNumbers');
  const html1 = await ev(() => document.querySelector('.ep-preview').innerHTML);
  await page.uncheck('#ng-shuffleNumbers');
  await page.selectOption('#ng-l0', 'easy');
  await page.selectOption('#ng-l1', 'hard');
  await page.fill('#ng-name', 'Tester');
  await go('.dialog [data-act="ng-color"][data-c="azure"]');
  await shot('newgame-' + W);
  await go('.dialog [data-act="ng-start"]');
  const ng = await ev(() => { const st = EP.UI.state; return { n: st.players.length, name: st.players[0].name, color: st.players[0].color, bots: st.players.slice(1).map((p) => p.bot), rolls: (st.startRolls || []).length, first: st.first, log0: st.log[0].text, banner: document.querySelector('#banner').textContent }; });
  note('the new-game dialog: 3 players, name, colour and levels; the island-number option redraws the preview', rivals3 === 2 && html0 !== html1 && ng.n === 3 && ng.name === 'Tester' && ng.color === 'azure' && ng.bots.join() === 'easy,hard' && +pv0.split(':')[1] > 10, JSON.stringify(Object.assign({}, ng, { banner: undefined, log0: undefined })));
  note('the roll-off for the first player is rolled, logged and shown', ng.rolls >= 3 && /Roll for first player/.test(ng.log0) && new RegExp(ng.first === 0 ? 'Tester' : 'Wren|Osric').test(ng.log0), ng.log0);
  await ev(() => { Object.assign(EP.UI.settings, { players: 4, name: 'Player', color: 'crimson', levels: ['medium', 'medium', 'medium'] }); });

  // -- setup through the board: harbor spots, settlement, road, ship with a settler
  await ev(() => { EP.UI.settings.speed = 'instant'; EP.UI.schedule(); });
  const setupSeen = {};
  for (let i = 0; i < 40; i++) {
    await waitMine();
    const s = await ev(() => { const st = EP.UI.state, d = EP.E.decision(st); return { type: d.type, phase: st.phase, targets: { v: document.querySelectorAll('#board .tgt-v').length, e: document.querySelectorAll('#board .tgt-e').length, ship: document.querySelectorAll('#board .tgt-ship').length }, title: (document.querySelector('#banner strong') || {}).textContent }; });
    if (s.phase !== 'setup') break;
    setupSeen[s.type] = s;
    if (s.type === 'setup_harbor') await shot('setup-' + W);
    await doUI(await choose());
  }
  note('setup: harbor spots, island corners, a road and a ship lane are offered on the board in turn',
    setupSeen.setup_harbor && setupSeen.setup_harbor.targets.v >= 4 && setupSeen.setup_settlement.targets.v > 4 && setupSeen.setup_road.targets.e >= 1 && setupSeen.setup_ship.targets.ship >= 1,
    JSON.stringify(Object.keys(setupSeen).map((k) => k + ':' + JSON.stringify(setupSeen[k].targets))));
  const afterSetup = await ev(() => { const st = EP.UI.state; return { ships: st.ships.filter((s) => s.p === 0).map((s) => s.cargo), b: st.buildings.filter((b) => b && b.p === 0).map((b) => b.kind).sort() }; });
  note('after setup you hold a harbor settlement, a settlement and a ship carrying a settler', afterSetup.b.join() === 'harbor,settlement' && afterSetup.ships.length === 1 && afterSetup.ships[0][0] === 'settler', JSON.stringify(afterSetup));

  // -- rolling: R rolls; the phase bar moves on to Action; the dice tray shows who got what
  await waitMine();
  for (let i = 0; i < 10 && (await snap()).type !== 'roll'; i++) { await waitMine(); if (!(await closeReport())) { const s = await snap(); if (s.mine) await doUI(await choose()); } }
  const pb0 = await ev(() => (document.querySelector('.phasebar li.on') || {}).textContent);
  await page.keyboard.press('r');
  await page.waitForTimeout(80);
  for (let i = 0; i < 12; i++) { const s = await snap(); if (s.type === 'action' && s.mine) break; if (!s.mine) { await waitMine(); await closeReport(); continue; } await doUI(await choose()); }
  const rolled = await ev(() => ({ on: (document.querySelector('.phasebar li.on') || {}).textContent, dice: !!EP.UI.state.dice, prod: document.querySelectorAll('#tray .prod li').length, seven: EP.UI.state.dice && EP.UI.state.dice.a + EP.UI.state.dice.b === 7, hist: document.querySelectorAll('#tray .hbar').length, n: EP.UI.state.players.length }));
  note('R rolls the dice: the phase bar goes from Production to Action, the tray shows the dice, a histogram and each player\'s take', pb0 === 'Production' && rolled.on === 'Action' && rolled.dice && rolled.hist === 11 && (rolled.seven || rolled.prod === rolled.n), JSON.stringify(rolled));
  await shot('rolled-' + W);

  // -- the hint explains itself, and Do it plays the move
  await go('#build [data-act="hint"]');
  const hint = await ev(() => ({ text: (document.querySelector('#banner .hintbox p') || {}).textContent || '', act: !!document.querySelector('#banner [data-act="hint-do"]') }));
  note('Hint shows the advisor\'s move and why', hint.text.length > 10, hint.text.slice(0, 100));
  if (hint.act) {
    const h0 = (await snap()).seq;
    await go('#banner [data-act="hint-do"]');
    await page.waitForTimeout(50);
    const h1 = await snap();
    note('the hint\'s "Do it" makes the move', h1.seq !== h0, h1.type);
  }

  // -- every build in the action phase
  for (let sd = 31; sd < 80; sd++) {
    await toStep({ seed: sd, turn: 4, hand: 6, gold: 6 });
    if (await ev(() => EP.E.roadSpots(EP.UI.state, 0).length && EP.E.harborUpgradeSpots(EP.UI.state, 0).length + EP.E.settlementSpots(EP.UI.state, 0).length && EP.E.shipBuildOptions(EP.UI.state, 0).length)) break;
  }
  const builds = {};
  for (const kind of ['road', 'ship', 'crew', 'settler', 'harbor', 'settlement']) {
    const b0 = await snap();
    if (!(await ev((k) => EP.UI.buildWhy(k).ok, kind))) { builds[kind] = 'not possible here'; continue; }
    await modeOn(kind);
    const tg = await ev((k) => {
      const q = (s) => Array.from(document.querySelectorAll('#board ' + s));
      const v = q('.tgt-v').map((x) => +x.dataset.v), e = q('.tgt-e').map((x) => +x.dataset.e), s = q('.tgt-s').map((x) => +x.dataset.ship);
      return { v, e, s };
    }, kind);
    // a crew goes aboard a ship by its ring on the chart; a settler by the banner's button
    const sel = kind === 'crew' && tg.s.length ? `#board [data-ship="${tg.s[0]}"]` : kind === 'settler' ? '#banner [data-act="place-piece"]' :
      tg.e.length ? `#board [data-e="${tg.e[0]}"]` : tg.v.length ? `#board [data-v="${tg.v[0]}"]` : tg.s.length ? `#board [data-ship="${tg.s[0]}"]` : null;
    if (!sel) { builds[kind] = 'no targets'; await ev(() => { EP.UI.ui.mode = null; EP.UI.render(); }); continue; }
    if (kind === 'road') await shot('build-road-' + W);
    await go(sel);
    if (await ev(() => !!(EP.UI.ui.modal && EP.UI.ui.modal.type === 'choose'))) await go('.dialog [data-act="choose"][data-i="0"]');
    const b1 = await snap();
    const key = { road: 'roads', ship: 'ships', crew: 'crews', settler: 'settlers', harbor: 'harbors', settlement: 'settlements' }[kind];
    builds[kind] = b1.pieces[key] === b0.pieces[key] - 1 || (kind === 'settlement' && b1.pieces.settlements < b0.pieces.settlements) ? 'ok' : JSON.stringify([b0.pieces, b1.pieces]);
  }
  note('each build button highlights its spots on the chart and a click builds there (road, ship, crew, settler, harbor, settlement)', Object.values(builds).filter((x) => x === 'ok').length >= 5, JSON.stringify(builds));
  const why = await ev(() => { const b = document.querySelector('[data-act="mode"][aria-disabled="true"]'); return b ? b.dataset.why : 'none disabled'; });
  note('a greyed-out build button says why', /: /.test(why), why);

  // -- scrap a ship when all three are out; evict a piece when no room is left
  const scrap = await ev(() => {
    const U = EP.UI, st = U.state, E = EP.E;
    // put three ships beside a harbor of ours
    const T = E.topo(st);
    const hv = st.buildings.findIndex((b) => b && b.p === 0 && b.kind === 'harbor');
    st.ships = st.ships.filter((s) => s.p !== 0);
    const lanes = T.verts[hv].edges.filter((e) => E.shipEdgeOk(st, e));
    for (let i = 0; i < 3; i++) st.ships.push({ id: st.nextShip++, p: 0, e: lanes[i % lanes.length], cargo: i === 0 ? ['crew', 'crew'] : i === 1 ? ['settler'] : [], moved: false, mp: 0, extra: false, tribute: false, tried: false, done: false });
    st.buildings[hv].cargo = ['crew', 'crew'];
    st.ships = st.ships.filter((s, i, arr) => arr.filter((x) => x.e === s.e).indexOf(s) < 2);
    U.render();
    return { left: E.pieces(st, 0).ships, opts: E.shipBuildOptions(st, 0).length, mine: st.ships.filter((s) => s.p === 0).length };
  });
  if (scrap.left === 0 && scrap.opts) {
    await modeOn('ship');
    const t1 = await ev(() => ({ banner: document.querySelector('#banner strong').textContent, ships: Array.from(document.querySelectorAll('#board .tgt-s.danger')).map((x) => +x.dataset.ship) }));
    await go(`#board [data-ship="${t1.ships[t1.ships.length - 1]}"]`);
    const e = await ev(() => +document.querySelector('#board .tgt-e').dataset.e);
    const n0 = await ev(() => EP.UI.state.ships.length);
    await go(`#board [data-e="${e}"]`);
    const s1 = await ev((id) => ({ gone: !EP.E.ship(EP.UI.state, id), n: EP.UI.state.ships.length }), t1.ships[t1.ships.length - 1]);
    note('with all three ships out, Ship asks which ship to scrap, then where the new one goes', /three ships/.test(t1.banner) && s1.gone && s1.n === n0, JSON.stringify({ t1, s1 }));
  } else note('scrapping a ship', false, JSON.stringify(scrap));
  // every harbor and every ship beside one is full: a new crew asks which piece goes back
  const full = await ev(() => {
    const U = EP.UI, st = U.state, E = EP.E;
    st.buildings.forEach((b) => { if (b && b.p === 0 && b.kind === 'harbor') b.cargo = ['crew', 'crew']; });
    for (const s of st.ships) if (s.p === 0) s.cargo = ['settler'];
    st.players[0].hand.wool += 2; st.players[0].hand.ore += 2;
    U.render();
    return E.crewTargets(st, 0);
  });
  await modeOn('crew');
  const tgt = full[0].to;
  await shot('evict-' + W);
  await go(`#banner [data-act="place-piece"][data-key="${tgt.v != null ? 'v' + tgt.v : 's' + tgt.ship}"]`);
  const evictDlg = await ev(() => ({ title: (document.querySelector('#dlg-title') || {}).textContent, n: document.querySelectorAll('.dialog [data-act="choose"]').length }));
  const c0 = await snap();
  await go('.dialog [data-act="choose"][data-i="0"]');
  const c1 = await snap();
  note('no room for a new crew: a dialog asks which piece to send back, then recruits it', /No room/.test(evictDlg.title || '') && evictDlg.n >= 1 && c1.seq !== c0.seq, JSON.stringify(evictDlg));

  // -- trading with the supply: 3:1 for gold, gold buys (twice), Fast Gold
  await toStep({ seed: 12, turn: 3, hand: 5, gold: 7 });
  const tr0 = await snap();
  await go('[data-act="open-trade"]');
  await shot('trade-supply-' + W);
  await go('.dialog [data-act="supply-give"][data-k="wood"]');
  await go('.dialog [data-act="supply-get"][data-k="gold"]');
  await go('.dialog [data-act="supply-trade"]');
  const tr1 = await snap();
  note('supply trade: 3 wood for 1 gold', tr1.hand.wood === tr0.hand.wood - 3 && tr1.gold === tr0.gold + 1, JSON.stringify([tr0.hand.wood, tr1.hand.wood, tr0.gold, tr1.gold]));
  await go('.dialog [data-act="gold-buy"][data-k="ore"]');
  await go('.dialog [data-act="gold-buy"][data-k="ore"]');
  const tr2 = await snap();
  const third = await ev(() => document.querySelector('.dialog [data-act="gold-buy"][data-k="wool"]').disabled);
  const usesTxt = await ev(() => Array.from(document.querySelectorAll('.dialog .tsec p.muted')).map((p) => p.textContent).join(' '));
  note('buy with gold: 2 gold for 1 resource, twice per turn, then the buttons grey out', tr2.hand.ore === tr1.hand.ore + 2 && tr2.gold === tr1.gold - 4 && third && /0 of 2 buys left/.test(usesTxt), usesTxt);
  await go('.dialog [data-act="close-modal"]');
  // Fast Gold: put our crew on an explored Fast Gold farm
  await ev(() => {
    const st = EP.UI.state;
    const h = st.hexes.findIndex((x) => x.hidden && x.region);
    Object.assign(st.hexes[h], { hidden: false, terrain: 'spice', spice: 'fastgold', sacks: 3, crews: [0], taken: [] });
    st.players[0].farms.push(h);
    EP.UI.render();
  });
  await go('[data-act="open-trade"]');
  const fg0 = await snap();
  await go('.dialog [data-act="fast-gold"][data-k="brick"]');
  const fg1 = await snap();
  const fgOff = await ev(() => document.querySelector('.dialog [data-act="fast-gold"][data-k="wool"]').disabled);
  note('Fast Gold (with a crew on the farm): 1 resource for 1 gold, once per turn', fg1.hand.brick === fg0.hand.brick - 1 && fg1.gold === fg0.gold + 1 && fgOff, JSON.stringify([fg0.gold, fg1.gold]));
  // -- offers to the other players, gold on both sides
  await go('.dialog [data-act="trade-tab"][data-tab="rivals"]');
  await go('.dialog [data-act="tr-give-add"][data-k="gold"]');
  await go('.dialog [data-act="tr-give-add"][data-k="brick"]');
  await go('.dialog [data-act="tr-want-add"][data-k="wheat"]');
  await shot('trade-offer-' + W);
  await go('.dialog [data-act="tr-ask"][data-p="all"]');
  await page.waitForTimeout(100);
  const msgs = await ev(() => Array.from(document.querySelectorAll('.trade-msgs li')).map((li) => li.textContent));
  await go('.dialog [data-act="close-modal"]');
  note('an offer with gold to everyone is put to each rival in turn until one accepts', msgs.length >= 1 && msgs.every((m) => /accepts|declines/.test(m)) && (msgs.length === 3 || /accepts/.test(msgs[msgs.length - 1])), JSON.stringify(msgs));
  // a bot offers the human a trade
  await ev(() => { const st = EP.UI.state; st.pending.unshift({ type: 'trade_response', p: 0, player: 0, from: 1, give: { ore: 1, gold: 1 }, get: { wood: 1 }, offer: 999 }); st.players[0].hand.wood = Math.max(1, st.players[0].hand.wood); EP.UI.ui.modalHTML = ''; EP.UI.render(); });
  const offT = await ev(() => ({ title: document.querySelector('#dlg-title').textContent, gold: !!document.querySelector('.dialog .chip.gold') }));
  await shot('bot-offer-' + W);
  const o0 = await snap();
  await go('.dialog [data-act="respond"][data-ok="1"]');
  const o1 = await snap();
  note('a rival\'s offer (with gold) opens a dialog; accepting swaps the goods', /offers a trade/.test(offT.title) && offT.gold && o1.hand.ore === o0.hand.ore + 1 && o1.gold === o0.gold + 1 && o1.hand.wood === o0.hand.wood - 1, JSON.stringify(offT));
  await ev(() => { const st = EP.UI.state; st.pending.unshift({ type: 'trade_response', p: 0, player: 0, from: 2, give: { ore: 1 }, get: { wool: 1 }, offer: 998 }); EP.UI.ui.modalHTML = ''; EP.UI.render(); });
  await go('.dialog [data-act="respond"][data-ok="0"]');
  note('declining a rival\'s offer closes the dialog', (await snap()).type === 'action', '');

  // -- T opens the trade dialog; E moves on to the movement phase
  await page.keyboard.press('t');
  const tOpen = await ev(() => (document.querySelector('#dlg-title') || {}).textContent);
  await page.keyboard.press('Escape');
  await page.keyboard.press('e');
  const mv = await snap();
  const pbM = await ev(() => (document.querySelector('.phasebar li.on') || {}).textContent);
  note('T opens Trade, Escape closes it, E sails into the movement phase', tOpen === 'Trade' && mv.type === 'movement' && pbM === 'Movement', tOpen + ' ' + mv.type);

  // -- movement: cost badges, exploring, extra move, one ship at a time, fish roll
  for (let sd = 40; sd < 90; sd++) {
    await toStep({ seed: sd, turn: 3, stop: 'movement', hand: 3, gold: 4 });
    if (await ev(() => { const st = EP.UI.state; return st.ships.some((s) => s.p === 0 && EP.E.shipMoveTargets(st, s.id).some((m) => m.explores)); })) break;
  }
  const ship = await ev(() => { const st = EP.UI.state; return st.ships.find((s) => s.p === 0 && EP.E.shipMoveTargets(st, s.id).length).id; });
  await selectShip(ship);
  const lanes = await ev(() => Array.from(document.querySelectorAll('#board .tgt-e.tgt-ship')).map((g) => ({ e: +g.dataset.e, text: (g.querySelector('.tgt-text') || {}).textContent, q: g.querySelectorAll('.tgt-badge.explore').length })));
  const sb = await ev(() => ({ bar: !!document.querySelector('#banner .shipbar'), mp: (document.querySelector('#banner .sb-mp') || {}).textContent }));
  note('selecting a ship shows its lanes with movement-point badges and "?" where it would explore; the ship bar shows its MP', lanes.length > 3 && lanes.every((l) => /^\d$/.test(l.text)) && lanes.some((l) => l.q) && sb.bar && /MP/.test(sb.mp), JSON.stringify({ n: lanes.length, q: lanes.filter((l) => l.q).length, sb }));
  await shot('movement-lanes-' + W);
  const m0 = await snap();
  await go('#banner [data-act="buy-move"]');
  const m1 = await snap();
  const sh1 = m1.ships.find((s) => s.id === ship);
  note('Extra move: 1 wool for 2 more movement points', m1.hand.wool === m0.hand.wool - 1 && sh1.mp === m0.ships.find((s) => s.id === ship).mp + 2 && sh1.extra, JSON.stringify(sh1));
  const exploreLane = await ev((id) => EP.E.shipMoveTargets(EP.UI.state, id).find((m) => m.explores), ship);
  const hidden0 = await ev(() => EP.UI.state.hexes.filter((h) => h.hidden).length);
  await go(`#board [data-e="${exploreLane.e}"]`);
  const m2 = await ev((id) => ({ s: EP.E.ship(EP.UI.state, id), hidden: EP.UI.state.hexes.filter((h) => h.hidden).length, log: EP.UI.state.log.slice(-6).map((l) => l.text).join(' | '), toast: Array.from(document.querySelectorAll('#toast .toast')).map((t) => t.textContent).join(' | ') }), ship);
  note('sailing onto a "?" lane explores: hexes are revealed, the explorer is rewarded and announced, the ship stops', m2.hidden < hidden0 && m2.s.done && m2.s.mp === 0 && /explores/.test(m2.log) && /explores/.test(m2.toast), m2.toast.slice(0, 160));
  await shot('explored-' + W);
  const f0 = await snap();
  await go('#banner [data-act="fish"]');
  const f1 = await snap();
  const fishGone = await ev(() => !document.querySelector('#banner [data-act="fish"]'));
  note('the fish roll is made once per movement phase', f1.flags.fishRolled && !f0.flags.fishRolled && fishGone, '');
  await go('#banner [data-act="end"]');
  note('End turn passes play on', (await ev(() => EP.UI.state.cur)) !== 0 || (await snap()).type === 'roll', '');

  // -- tribute and chasing the pirate; loads, deliveries and settling, set up on a fresh chart
  await toStep({ seed: 61, turn: 3, stop: 'movement', hand: 3, gold: 5 });
  const pir = await ev(() => {
    const U = EP.UI, st = U.state, E = EP.E, T = E.topo(st);
    const s = window.__myShip();
    // the rival pirate goes on an explored sea hex at one end of our ship
    const ends = [T.edges[s.e].a, T.edges[s.e].b];
    const hs = [];
    for (const v of ends) for (const h of T.verts[v].hexes) if (E.isSea(st, h)) hs.push(h);
    st.pirate = { p: 1, hex: hs[0] };
    U.render();
    return { ready: E.battleReady(st, 0), ship: s.id, tribute: document.querySelectorAll('#board .tgt-e g[transform*="scale(.9)"]').length };
  });
  const tribLanes = await ev(() => EP.E.shipMoveTargets(EP.UI.state, EP.UI.selShip().id).filter((m) => m.tribute).length);
  note('lanes past a rival pirate are marked with a tribute coin', tribLanes > 0 && pir.tribute > 0, JSON.stringify({ tribLanes, marks: pir.tribute }));
  if (pir.ready.length) {
    await shot('chase-' + W);
    const c0_ = await snap();
    await go('#banner [data-act="chase"]');
    const c1_ = await ev(() => ({ log: EP.UI.state.log.slice(-3).map((l) => l.text).join(' | '), type: EP.E.decision(EP.UI.state).type, tried: EP.UI.state.ships.find((s) => s.p === 0).tried }));
    note('Chase the pirate (battle-ready ship): a die is rolled and shown; a 6 lets you place your own pirate', c1_.tried && /chase off the pirate and rolls \d/.test(c1_.log) && (c1_.type === 'place_pirate' || /escapes/.test(c1_.log)), c1_.log.slice(-120));
    if (c1_.type === 'place_pirate') { const h = await ev(() => EP.E.pirateHexes(EP.UI.state)[0]); await go(`#board [data-h="${h}"]`); }
  } else note('chase the pirate', false, 'ship not battle-ready ' + JSON.stringify(pir));

  // loads: crew to a lair (and the lair falls at the end of the turn with a battle report), deliveries, settling
  await toStep({ seed: 63, turn: 3, stop: 'movement', hand: 3, gold: 5 });
  const lairSet = await ev(() => {
    const U = EP.UI, st = U.state, E = EP.E, T = E.topo(st);
    const s = window.__myShip();
    s.cargo = ['crew', 'crew'];
    // a gold field with a lair holding two rival crews, at one end of our ship's edge
    // a sea edge with an unexplored hex at one end (not one of the edge's own hexes): the lair goes there
    let h = -1;
    for (const ed of T.edges) {
      if (h >= 0 || !E.shipEdgeOk(st, ed.id) || st.ships.some((x) => x.e === ed.id)) continue;
      for (const v of [ed.a, ed.b]) for (const x of T.verts[v].hexes) if (h < 0 && st.hexes[x].hidden && !ed.hexes.includes(x)) { h = x; s.e = ed.id; }
    }
    Object.assign(st.hexes[h], { hidden: false, terrain: 'gold', num: 0, lair: { crews: [1, 2], captured: false } });
    U.render();
    return { h, ship: s.id, opts: E.loadOptions(st, s.id).map((a) => a.type) };
  });
  await selectShip(lairSet.ship);
  await shot('ship-loads-' + W);
  const lairBtn = await ev(() => Array.from(document.querySelectorAll('#banner [data-act="load"]')).map((b) => b.textContent));
  await go(`#board [data-h="${lairSet.h}"]`); // the lair hex is a target too
  const l1 = await ev((h) => EP.UI.state.hexes[h].lair, lairSet.h);
  note('the ship bar lists the loads (crew to a lair), and the lair hex on the chart lands the crew', lairBtn.some((t) => /pirate lair/.test(t)) && l1.crews.length === 3 && l1.crews[2] === 0, JSON.stringify({ lairBtn, l1 }));
  await go('#banner [data-act="end"]');
  await page.waitForFunction(() => EP.UI.ui.modal && EP.UI.ui.modal.type === 'report', null, { timeout: 5000 }).catch(() => {});
  const rep = await ev(() => ({ title: (document.querySelector('#dlg-title') || {}).textContent, lines: Array.from(document.querySelectorAll('.dialog .report li')).map((l) => l.textContent) }));
  await shot('lair-report-' + W);
  note('end turn: the captured lair is resolved in a battle report (gold, track moves, hero rolls)', /lair falls/.test(rep.title || '') && rep.lines.some((l) => /rolls \d/.test(l)) && rep.lines.some((l) => /hero/.test(l)) && rep.lines.some((l) => /2 gold/.test(l)), JSON.stringify(rep).slice(0, 300));
  await closeReport();

  await toStep({ seed: 64, turn: 3, stop: 'movement', hand: 3, gold: 5 });
  const del = await ev(() => {
    const U = EP.UI, st = U.state, E = EP.E, T = E.topo(st);
    const s = window.__myShip();
    const anchor = E.anchors(st)[0];
    const e = T.verts[anchor].edges.find((x) => E.shipEdgeOk(st, x) && st.ships.filter((y) => y.e === x).length < 2);
    s.e = e; s.cargo = ['fish'];
    U.ui.sel = s.id;
    U.render();
    return { ship: s.id, fish: st.missions.fish[0] };
  });
  const delBtn = await ev(() => Array.from(document.querySelectorAll('#banner [data-act="load"]')).map((b) => b.textContent));
  await go('#banner [data-act="load"]');
  const del1 = await ev(() => ({ fish: EP.UI.state.missions.fish[0], mis: document.querySelector('#missions').textContent, toast: Array.from(document.querySelectorAll('#toast .toast')).map((t) => t.textContent).join(' | ') }));
  note('at an anchor of the Council Isle, Deliver moves you up the fish track (missions panel, toast)', delBtn.some((t) => /Deliver/.test(t)) && del1.fish === del.fish + 1 && /Fish for the Council/.test(del1.toast + del1.mis), JSON.stringify(delBtn) + ' ' + del1.toast.slice(0, 120));

  await toStep({ seed: 65, turn: 3, stop: 'movement', hand: 3, gold: 5 });
  const settle = await ev(() => {
    const U = EP.UI, st = U.state, E = EP.E, T = E.topo(st);
    const s = window.__myShip();
    s.cargo = ['settler'];
    // a sea edge at the edge of the unknown: the land beside one of its corners is found to be forest
    for (const ed of T.edges) {
      if (!E.shipEdgeOk(st, ed.id) || st.ships.some((x) => x.e === ed.id)) continue;
      for (const v of [ed.a, ed.b]) {
        if (st.buildings[v] || T.verts[v].adj.some((u) => st.buildings[u])) continue;
        const hid = T.verts[v].hexes.filter((h) => st.hexes[h].hidden);
        if (!hid.length) continue;
        for (const h of hid) Object.assign(st.hexes[h], { hidden: false, terrain: 'forest', num: 5 });
        s.e = ed.id;
        const o = E.loadOptions(st, s.id).find((a) => a.type === 'settle');
        if (o) { U.ui.sel = s.id; U.render(); return o; }
      }
    }
    return null;
  });
  if (settle) {
    const sv = await ev(() => document.querySelectorAll('#board .tgt-v').length);
    const n0 = await ev(() => EP.UI.state.buildings.filter((b) => b && b.p === 0).length);
    await go(`#board [data-v="${settle.v}"]`);
    const s1 = await ev((sh) => ({ n: EP.UI.state.buildings.filter((b) => b && b.p === 0).length, gone: !EP.E.ship(EP.UI.state, sh) }), settle.ship);
    note('a ship with a settler shows its settle corners on the chart; a click founds the settlement and the ship returns', sv >= 1 && s1.n === n0 + 1 && s1.gone, JSON.stringify({ sv, s1 }));
  } else note('settle from a ship', false, 'no settle spot found');

  // -- a 7: discard dialog, pirate placement on the chart, steal choice
  await toStep({ seed: 77, turn: 3, stop: 'roll', hand: 3 });
  await ev(() => { const st = EP.UI.state; st.pending.unshift({ type: 'discard', p: 0, player: 0, count: Math.floor(EP.UI.handSize(st, 0) / 2) }); EP.UI.render(); });
  const d7 = await snap();
  const needD = await ev(() => EP.E.decision(EP.UI.state).count);
  const dlg = await ev(() => document.querySelector('#dlg-title').textContent);
  await shot('discard-' + W);
  await doUI({ type: 'discard', cards: await ev((n) => EP.E.sampleCards(EP.UI.state.players[0].hand, n, { rng: 3 }), needD) });
  const d8 = await snap();
  note('more than 7 cards on a 7: the discard dialog takes half', /Discard/.test(dlg) && sumH(d8.hand) === sumH(d7.hand) - needD, dlg + ' ' + sumH(d7.hand) + ' -> ' + sumH(d8.hand));
  const pp = await ev(() => {
    const U = EP.UI, st = U.state, E = EP.E, T = E.topo(st);
    // two rivals with ships on one explored sea hex the pirate may go to
    const h = E.pirateHexes(st).find((x) => T.hexes[x].e.filter((e) => E.shipEdgeOk(st, e)).length >= 2);
    const es = T.hexes[h].e.filter((e) => E.shipEdgeOk(st, e) && !st.ships.some((s) => s.e === e));
    st.ships.push({ id: st.nextShip++, p: 1, e: es[0], cargo: [], moved: false, mp: 0, extra: false, tribute: false, tried: false, done: false });
    st.ships.push({ id: st.nextShip++, p: 2, e: es[1], cargo: [], moved: false, mp: 0, extra: false, tribute: false, tried: false, done: false });
    st.players[1].hand.wood += 1; st.players[2].hand.ore += 1;
    st.pending.unshift({ type: 'place_pirate', p: 0, player: 0, reason: 'seven' });
    U.render();
    return { h, n: document.querySelectorAll('#board .tgt-h.pirate').length, legal: E.pirateHexes(st).length, title: document.querySelector('#banner strong').textContent };
  });
  await shot('pirate-' + W);
  await go(`#board [data-h="${pp.h}"]`);
  const st1 = await ev(() => ({ type: EP.E.decision(EP.UI.state).type, title: (document.querySelector('#dlg-title') || {}).textContent, n: document.querySelectorAll('.dialog [data-act="steal"]').length, pirate: EP.UI.state.pirate }));
  note('pirate placement: every legal sea hex is highlighted, and a click sails your pirate there', pp.n === pp.legal && pp.n > 3 && st1.pirate.hex === pp.h && st1.pirate.p === 0 && /pirate/.test(pp.title), JSON.stringify(pp));
  const h0 = await snap();
  await go('.dialog [data-act="steal"]');
  const h1 = await snap();
  note('two rivals beside the pirate: a dialog asks whom to rob, and you take a card', st1.type === 'steal' && st1.n === 2 && sumH(h1.hand) + h1.gold === sumH(h0.hand) + h0.gold + 1, JSON.stringify(st1));

  // -- the rulebook, every tab
  await go('[data-act="open-rules"]');
  const tabs = await ev(() => Array.from(document.querySelectorAll('[data-act="rules-tab"]')).map((b) => b.dataset.tab));
  const lens = [];
  for (const t of tabs) { await go(`[data-act="rules-tab"][data-tab="${t}"]`); lens.push(await ev(() => document.querySelector('.rules').textContent.length)); }
  await shot('rules-' + W);
  await go('.dialog [data-act="close-modal"]');
  // eight tabs of rules, plus the pages for five or six and for seven or eight players
  note('the rulebook opens on every tab', tabs.length === 10 && tabs.includes('five') && tabs.includes('seven') && lens.every((n) => n > 300), tabs.join(',') + ' ' + lens.join(','));
  await go('[data-act="open-rules"]');
  await go('[data-act="rules-tab"][data-tab="five"]');
  const five = await ev(() => document.querySelector('.rules').textContent);
  await shot('rules-five-' + W);
  await go('.dialog [data-act="close-modal"]');
  note('the rulebook explains five or six players: the bigger chart, the extension\'s counts and the paired turn with player 2\'s action and movement phases',
    /nine rows/.test(five) && /21 land hexes/.test(five) && /24 of each/.test(five) && /36/.test(five) && /third player to their left/.test(five) && /action phase/.test(five) && /movement phase/.test(five) && /supply only/.test(five) && /can win/.test(five), five.length + ' chars');
  await go('[data-act="open-rules"]');
  await go('[data-act="rules-tab"][data-tab="seven"]');
  const seven = await ev(() => document.querySelector('.rules').textContent);
  await shot('rules-seven-' + W);
  await go('.dialog [data-act="close-modal"]');
  note('the rulebook explains seven or eight players: the game\'s own box (said plainly), eleven rows, its counts, player 2 four seats to the left, the fish roll on twin shoals',
    /No seven-and-eight box has been published/.test(seven) && /own design/.test(seven) && /eleven rows/.test(seven) && /28 land hexes/.test(seven) && /30 of each/.test(seven) && /48/.test(seven) && /fourth player/.test(seven) && /every explored shoal/.test(seven), seven.length + ' chars');

  // -- rival pace: the speed selector is saved
  await page.selectOption('#sel-speed', 'fast');
  note('the rival pace selector changes and saves the speed', await ev(() => EP.UI.settings.speed === 'fast' && JSON.parse(localStorage.getItem('corsair.settings')).speed === 'fast'), '');
  await page.selectOption('#sel-speed', 'instant');

  // -- autosave: a reload resumes the same game
  await page.waitForTimeout(200);
  const before = await ev(() => ({ seq: EP.UI.state.seq, seed: EP.UI.state.seed }));
  await page.reload();
  await page.waitForFunction(() => window.EP && EP.UI && EP.UI.state);
  const after2 = await ev(() => ({ seq: EP.UI.state.seq, seed: EP.UI.state.seed, dialog: !!document.querySelector('.dialog'), key: !!localStorage.getItem('corsair.save') }));
  note('every move is saved to corsair.save and a reload resumes the game', after2.key && after2.seed === before.seed && after2.seq >= before.seq, JSON.stringify([before, after2]));

  // -- game over: the final scores and a rematch
  await toStep({ seed: 88, turn: 3, hand: 4 });
  await ev(() => {
    const st = EP.UI.state;
    st.missions.fish[0] = 7; st.missions.spice[0] = 6; st.missions.lairs[0] = 7; st.missionAt.fish[0] = 1; st.missionAt.spice[0] = 1; st.missionAt.lairs[0] = 1;
    // two more harbor settlements on free corners
    const T = EP.E.topo(st);
    let added = 0;
    for (const v of T.verts) {
      if (added >= 2 || st.buildings[v.id] || v.adj.some((u) => st.buildings[u]) || !EP.E.vertexBuildable(st, v.id, 0)) continue;
      st.buildings[v.id] = { p: 0, kind: 'harbor', cargo: [] }; added++;
    }
    EP.UI.render();
  });
  const sp = await ev(() => EP.E.vpBreakdown(EP.UI.state, 0));
  await go('#banner [data-act="end"]'); // the win is checked after every action of the active player
  await page.waitForTimeout(80);
  const over = await ev(() => ({ phase: EP.UI.state.phase, title: (document.querySelector('#dlg-title') || {}).textContent, rows: document.querySelectorAll('.dialog .score tbody tr').length, rematch: !!document.querySelector('.dialog [data-act="rematch"]') }));
  await shot('final-' + W);
  note('reaching 17 points on your turn ends the game with the final scores (breakdown by source) and a rematch', over.phase === 'over' && /You win/.test(over.title) && over.rows === 4 && over.rematch, JSON.stringify(Object.assign(over, { vp: sp.total })));
  const seedA = await ev(() => EP.UI.state.seed);
  await go('.dialog [data-act="rematch"]');
  const re = await ev(() => ({ phase: EP.UI.state.phase, seed: EP.UI.state.seed, n: EP.UI.state.players.length }));
  note('Rematch deals a new game with the same table', re.phase === 'setup' && re.seed !== seedA, JSON.stringify(re));

  // ============================================================ five and six players
  // -- the New game dialog: the Players choice grows the rivals and the preview
  await ev(() => { EP.UI.ui.modal = null; EP.UI.render(); });
  await go('[data-act="open-new"]');
  const vb4 = await ev(() => document.querySelector('.ep-preview').getAttribute('viewBox'));
  const counts = await ev(() => Array.from(document.querySelectorAll('.dialog [data-act="ng-players"]')).map((b) => +b.dataset.n));
  await go('.dialog [data-act="ng-players"][data-n="5"]');
  const r5 = await ev(() => ({ rivals: document.querySelectorAll('.dialog select[data-bind="level"]').length, vb: document.querySelector('.ep-preview').getAttribute('viewBox'), note: (document.querySelector('.dialog .ng-56') || {}).textContent || '' }));
  await go('.dialog [data-act="ng-players"][data-n="6"]');
  await go('.dialog [data-act="ng-all"][data-l="hard"]');
  await page.selectOption('#ng-l4', 'easy');
  const r6 = await ev(() => ({ rivals: Array.from(document.querySelectorAll('.dialog select[data-bind="level"]')).map((s) => s.value), names: Array.from(document.querySelectorAll('.dialog .rival span')).map((s) => s.textContent), hexes: document.querySelectorAll('.ep-preview .ep-hidden').length }));
  await shot('newgame-6-' + W);
  await go('.dialog [data-act="ng-start"]');
  const g6 = await ev(() => { const st = EP.UI.state; return { n: st.players.length, paired: st.paired, colors: st.players.map((p) => p.color), names: st.players.map((p) => p.name), bots: st.players.slice(1).map((p) => p.bot), cells: st.grid.length, hidden: st.hexes.filter((h) => h.hidden).length }; });
  note('New game offers 3 to 8 players; the rivals and the live preview follow the count, with a line on what 5-6 changes',
    counts.join() === '3,4,5,6,7,8' && r5.rivals === 4 && r5.vb !== vb4 && /paired turn/.test(r5.note) && r6.rivals.join() === 'hard,hard,hard,hard,easy' && r6.names.join() === 'Wren,Osric,Maud,Emeric,Fleur' && r6.hexes === 40, JSON.stringify({ counts, r5, r6 }));
  note('a 6-player game starts on the 97-cell chart, paired, the new rivals in violet and amber with the room\'s fifth and sixth names',
    g6.n === 6 && g6.paired && g6.cells === 97 && g6.hidden === 40 && g6.colors.slice(4).join() === 'violet,amber' && g6.names.slice(4).join() === 'Emeric,Fleur' && g6.bots.join() === 'hard,hard,hard,hard,easy', JSON.stringify(g6));

  // -- settings saved by an older version (three levels, no player count) load cleanly
  await ev(() => localStorage.setItem('corsair.settings', JSON.stringify({ speed: 'instant', name: 'Old', color: 'azure', levels: ['easy', 'hard', 'medium'] })));
  await page.reload();
  await page.waitForFunction(() => window.EP && EP.UI && EP.UI.state);
  const oldSet = await ev(() => ({ levels: EP.UI.settings.levels, players: EP.UI.settings.players, resumed: EP.UI.state.players.length, opts: EP.UI.newGameOptions(5).players.length }));
  note('old settings (three rival levels, no player count) load as 4 players with seven levels; the saved 6-player game resumes',
    oldSet.levels.join() === 'easy,hard,medium,medium,medium,medium,medium' && oldSet.players === 4 && oldSet.opts === 4 && oldSet.resumed === 6, JSON.stringify(oldSet));

  // -- the bigger chart: nothing clipped, nothing under the side panels, at desktop and phone size
  async function chartFits(label) {
    return ev(() => {
      const svg = document.querySelector('#board');
      const vb = svg.viewBox.baseVal, bb = svg.getBBox();
      const inside = bb.x >= vb.x - 1 && bb.y >= vb.y - 1 && bb.x + bb.width <= vb.x + vb.width + 1 && bb.y + bb.height <= vb.y + vb.height + 1;
      const wrap = document.querySelector('#board-wrap').getBoundingClientRect(), side = document.querySelector('.side').getBoundingClientRect();
      const r = svg.getBoundingClientRect();
      const stacked = side.top >= wrap.bottom - 1;
      return { inside, apart: stacked || side.left >= wrap.right - 1, ratio: +(r.width / r.height).toFixed(3), ar: +(vb.width / vb.height).toFixed(3), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, tracks: document.querySelectorAll('#board .ep-track').length };
    });
  }
  await toStep({ seed: 5, turn: 6, players: 6 });
  const fitD = await chartFits();
  await shot('table-6-' + W);
  await page.setViewportSize({ width: 390, height: 844 });
  await ev(() => EP.UI.render());
  const fitP = await chartFits();
  await ev(() => { const sc = document.querySelector('.board-scroll'); sc.scrollLeft = sc.scrollWidth; });
  await shot('table-6-phone');
  await page.setViewportSize({ width: W, height: H });
  await ev(() => EP.UI.render());
  note('the 5-6 chart is drawn whole (every piece inside the frame), beside the side panels, at its own proportions; no page overflow on a phone',
    [fitD, fitP].every((f) => f.inside && f.apart && Math.abs(f.ratio - f.ar) < 0.02 && f.tracks === 3) && fitP.overflow === 0, JSON.stringify([fitD, fitP]));
  // six markers on one mission space stay on the space
  const marks = await ev(() => {
    const st = EP.UI.state;
    for (const m of ['lairs', 'fish', 'spice']) st.missions[m] = [2, 2, 2, 2, 2, 2];
    EP.UI.render();
    const sp = document.querySelectorAll('#board .ep-track-fish .ep-space')[2].getBoundingClientRect();
    const g = document.querySelectorAll('#board .ep-track-fish .ep-space')[2].parentNode;
    const mk = Array.from(g.children).filter((c) => c.tagName === 'g').map((c) => c.getBoundingClientRect());
    return { n: mk.length, inside: mk.every((r) => r.left >= sp.left - 1 && r.right <= sp.right + 1 && r.top >= sp.top - 1 && r.bottom <= sp.bottom + 1) };
  });
  note('six mission markers on one space stand in two stacks inside it', marks.n === 6 && marks.inside, JSON.stringify(marks));

  // ============================================================ seven and eight players
  // -- New game with 8: seven rivals, the 11-row chart in the preview, a note that says it is the game's own box
  await ev(() => { EP.UI.ui.modal = null; EP.UI.render(); });
  await go('[data-act="open-new"]');
  await go('.dialog [data-act="ng-players"][data-n="7"]');
  const r7 = await ev(() => ({ rivals: document.querySelectorAll('.dialog select[data-bind="level"]').length, hexes: document.querySelectorAll('.ep-preview .ep-hidden').length, note: (document.querySelector('.dialog .ng-56') || {}).textContent || '', line: document.querySelector('.dialog .seg').getBoundingClientRect().height }));
  await go('.dialog [data-act="ng-players"][data-n="8"]');
  await go('.dialog [data-act="ng-all"][data-l="easy"]');
  await page.selectOption('#ng-l6', 'hard');
  const r8 = await ev(() => ({ rivals: Array.from(document.querySelectorAll('.dialog select[data-bind="level"]')).map((s) => s.value), names: Array.from(document.querySelectorAll('.dialog .rival span')).map((s) => s.textContent), hexes: document.querySelectorAll('.ep-preview .ep-hidden').length, scen: (document.querySelector('.dialog .scen-now') || {}).textContent }));
  await shot('newgame-8-' + W);
  await go('.dialog [data-act="ng-start"]');
  const g8 = await ev(() => { const st = EP.UI.state; return { n: st.players.length, paired: st.paired, huge: st.huge, colors: st.players.map((p) => p.color), names: st.players.map((p) => p.name), bots: st.players.slice(1).map((p) => p.bot), cells: st.grid.length, hidden: st.hexes.filter((h) => h.hidden).length }; });
  note('New game with 7 and 8: six and seven rivals, the 7-8 chart (26 + 26 face down) in the preview, a note that it is this game\'s own chart with player 2 four seats on; the buttons fit on one line',
    r7.rivals === 6 && r7.hexes === 52 && /own bigger chart/.test(r7.note) && /four seats/.test(r7.note) && r7.line < 40 && r8.rivals.join() === 'easy,easy,easy,easy,easy,easy,hard' && r8.names.join() === 'Wren,Osric,Maud,Emeric,Fleur,Gideon,Hester' && r8.hexes === 52 && /seven-and-eight chart: 8 players/.test(r8.scen), JSON.stringify({ r7, r8 }));
  note('an 8-player game starts on the 124-cell chart, paired and huge, the new rivals in teal and rose with the room\'s seventh and eighth names',
    g8.n === 8 && g8.paired && g8.huge && g8.cells === 124 && g8.hidden === 52 && g8.colors.slice(6).join() === 'teal,rose' && g8.names.slice(6).join() === 'Gideon,Hester' && g8.bots.join() === 'easy,easy,easy,easy,easy,easy,hard', JSON.stringify(g8));
  // -- the 7-8 chart fits at desktop and phone size; eight standings rows; eight markers on a space
  await toStep({ seed: 6, turn: 6, players: 8 });
  const fit8D = await chartFits();
  const rows8 = await ev(() => ({ n: document.querySelectorAll('#standings .prow').length, lots: !!document.querySelector('#standings .prows.lots'), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
  await shot('table-8-' + W);
  await page.setViewportSize({ width: 390, height: 844 });
  await ev(() => EP.UI.render());
  const fit8P = await chartFits();
  await shot('table-8-phone');
  await page.setViewportSize({ width: W, height: H });
  await ev(() => EP.UI.render());
  note('the 7-8 chart is drawn whole, beside the side panels, at its own proportions; eight standings rows; no page overflow on a phone',
    [fit8D, fit8P].every((f) => f.inside && f.apart && Math.abs(f.ratio - f.ar) < 0.02 && f.tracks === 3) && fit8P.overflow === 0 && rows8.n === 8 && rows8.lots && rows8.overflow === 0, JSON.stringify([fit8D, fit8P, rows8]));
  const marks8 = await ev(() => {
    const st = EP.UI.state;
    for (const m of ['lairs', 'fish', 'spice']) st.missions[m] = [2, 2, 2, 2, 2, 2, 2, 2];
    EP.UI.render();
    const sp = document.querySelectorAll('#board .ep-track-spice .ep-space')[2].getBoundingClientRect();
    const g = document.querySelectorAll('#board .ep-track-spice .ep-space')[2].parentNode;
    const mk = Array.from(g.children).filter((c) => c.tagName === 'g').map((c) => c.getBoundingClientRect());
    const vp = g.querySelector('.ep-space-vp').getBoundingClientRect();
    return { n: mk.length, inside: mk.every((r) => r.left >= sp.left - 1 && r.right <= sp.right + 1 && r.top >= sp.top - 1 && r.bottom <= sp.bottom + 1), clear: mk.every((r) => r.top >= vp.bottom - 1) };
  });
  note('eight mission markers on one space stand in three stacks inside it, below its number', marks8.n === 8 && marks8.inside && marks8.clear, JSON.stringify(marks8));
  // -- as player 1 with eight, End turn hands over to player 2 four seats to the left
  await toStep({ seed: 24, turn: 2, players: 8, stop: 'movement', p1: true });
  await ev(() => { EP.UI.settings.speed = 'relaxed'; });
  await go('#banner [data-act="end"]');
  const hand8 = await ev(() => { const st = EP.UI.state; return { p2: st.p2, d: EP.E.decision(st), title: document.querySelector('#banner strong').textContent, marks: Array.from(document.querySelectorAll('#standings .prow')).map((r) => (r.querySelector('.pmark') || {}).textContent || '').join(',') }; });
  await shot('player1-handover-8-' + W);
  await ev(() => { EP.UI.settings.speed = 'instant'; EP.UI.schedule(); });
  note('with eight, End turn hands over to player 2 four seats to the left, marked 2 in the standings', hand8.p2 === 4 && hand8.d.p === 4 && hand8.d.paired && /player 2/.test(hand8.title) && hand8.marks.split(',')[4] === '2' && hand8.marks.split(',')[0] === '1', JSON.stringify(hand8));

  // -- the paired turn as player 2, by clicks
  await toStep({ seed: 21, turn: 2, players: 6, p2: true, hand: 5, gold: 6 });
  const p2a = await ev(() => {
    const st = EP.UI.state, rows = Array.from(document.querySelectorAll('#standings .prow'));
    return {
      d: EP.E.decision(st), cur: st.cur, p2: st.p2, banner: document.querySelector('#banner strong').textContent,
      steps: Array.from(document.querySelectorAll('.phasebar li')).map((l) => l.textContent).join(','), on: (document.querySelector('.phasebar li.on') || {}).textContent,
      pair: (document.querySelector('.pair-line') || {}).textContent, mark2: (rows[0].querySelector('.pmark') || {}).textContent, mark1: (rows[st.cur].querySelector('.pmark') || {}).textContent,
      log: st.log.filter((l) => l.kind === 'pair').slice(-1).map((l) => l.text)[0] || '',
    };
  });
  await shot('player2-action-' + W);
  note('as player 2 the banner, the phase bar (Action, Movement), the 1/2 markers in the standings and the log say whose part it is',
    p2a.d.paired && p2a.p2 === 0 && p2a.cur === 3 && /player 2/.test(p2a.banner) && p2a.steps === 'Action,Movement' && p2a.on === 'Action' && p2a.mark2 === '2' && p2a.mark1 === '1' && /player 2/.test(p2a.log) && /2/.test(p2a.pair), JSON.stringify(p2a));
  // trading: the other players' tab is closed with a reason; the supply works
  await page.keyboard.press('t');
  await go('.dialog [data-act="trade-tab"][data-tab="rivals"]');
  const tabs2 = await ev(() => ({ tab: EP.UI.ui.trade.tab, why: document.querySelector('.dialog [data-tab="rivals"]').dataset.why || '', asks: document.querySelectorAll('.dialog [data-act="tr-ask"]').length, toast: Array.from(document.querySelectorAll('#toast .toast')).map((t) => t.textContent).join(' | ') }));
  const q0 = await snap();
  await go('.dialog [data-act="supply-give"][data-k="wood"]');
  await go('.dialog [data-act="supply-get"][data-k="ore"]');
  await go('.dialog [data-act="supply-trade"]');
  await go('.dialog [data-act="gold-buy"][data-k="wheat"]');
  const q1 = await snap();
  const partTxt = await ev(() => document.querySelector('.dialog .tsec p.muted').textContent);
  await go('.dialog [data-act="close-modal"]');
  note('player 2 trades with the supply (3:1, gold buys) and the other players\' tab says why it is closed',
    tabs2.tab === 'supply' && /supply only/.test(tabs2.why) && tabs2.asks === 0 && /supply only/.test(tabs2.toast) && q1.hand.wood === q0.hand.wood - 3 && q1.hand.ore === q0.hand.ore + 1 && q1.hand.wheat === q0.hand.wheat + 1 && q1.gold === q0.gold - 2 && /this part/.test(partTxt), JSON.stringify(tabs2));
  const refusedOffer = await ev(() => EP.E.tryApply(EP.E.clone(EP.UI.state), { type: 'offer_trade', to: 1, give: { wood: 1 }, get: { ore: 1 } }));
  note('no offer to other players can be started as player 2', !refusedOffer.ok && !(await ev(() => EP.E.actions(EP.UI.state).some((a) => a.type === 'offer_trade'))), refusedOffer.error);
  // building by clicks
  const built2 = {};
  for (const kind of ['road', 'crew', 'ship']) {
    if (!(await ev((k) => EP.UI.buildWhy(k).ok, kind))) { built2[kind] = await ev((k) => EP.UI.buildWhy(k).why, kind); continue; }
    const b0 = await snap();
    await modeOn(kind);
    const sel = await ev(() => { const t = document.querySelector('#board .tgt-e, #board .tgt-s, #board .tgt-v'); return t ? (t.dataset.e != null ? `#board [data-e="${t.dataset.e}"]` : t.dataset.ship != null ? `#board [data-ship="${t.dataset.ship}"]` : `#board [data-v="${t.dataset.v}"]`) : null; });
    if (!sel) { built2[kind] = 'no target'; continue; }
    await go(sel);
    if (await ev(() => !!(EP.UI.ui.modal && EP.UI.ui.modal.type === 'choose'))) await go('.dialog [data-act="choose"][data-i="0"]');
    const b1 = await snap();
    built2[kind] = b1.seq !== b0.seq ? 'ok' : 'nothing happened';
  }
  note('player 2 builds by clicks (road, crew, ship)', Object.values(built2).filter((x) => x === 'ok').length >= 2, JSON.stringify(built2));
  // the hint works, and E goes on to player 2's movement phase
  await page.keyboard.press('h');
  const hint2 = await ev(() => (document.querySelector('#banner .hintbox p') || {}).textContent || '');
  await ev(() => { EP.UI.ui.hint = null; EP.UI.ui.mode = null; EP.UI.render(); });
  await page.keyboard.press('e');
  const mv2 = await ev(() => ({ d: EP.E.decision(EP.UI.state), on: (document.querySelector('.phasebar li.on') || {}).textContent, end: (document.querySelector('#banner [data-act="end"]') || {}).textContent, side: (document.querySelector('#build [data-act="end"]') || {}).textContent, title: document.querySelector('#banner strong').textContent }));
  note('Hint (H) advises player 2; E moves on to their movement phase, whose button ends their part',
    hint2.length > 10 && mv2.d.type === 'movement' && mv2.d.p === 0 && mv2.d.paired && mv2.on === 'Movement' && /End your part/.test(mv2.end) && /End your part/.test(mv2.side) && /player 2/.test(mv2.title), JSON.stringify(mv2) + ' ' + hint2.slice(0, 60));
  // sail a ship
  const sail2 = await ev(() => { const st = EP.UI.state; for (const s of st.ships.filter((x) => x.p === 0)) { const t = EP.E.shipMoveTargets(st, s.id).find((m) => !m.tribute); if (t) return { ship: s.id, e: t.e }; } return null; });
  if (sail2) {
    await selectShip(sail2.ship);
    await go(`#board [data-e="${sail2.e}"]`);
  }
  const sailed2 = sail2 ? await ev((id) => { const s = EP.E.ship(EP.UI.state, id); return !s || s.moved || s.done; }, sail2.ship) : false;
  await shot('player2-movement-' + W);
  const fish0 = await snap();
  if (await ev(() => !!document.querySelector('#banner [data-act="fish"]'))) await go('#banner [data-act="fish"]');
  const fish1 = await snap();
  note('player 2 sails a ship by clicks and makes their own fish roll', sailed2 && fish1.flags.fishRolled && !fish0.flags.fishRolled, JSON.stringify(sail2));
  const cur0 = await ev(() => { EP.UI.settings.speed = 'relaxed'; return EP.UI.state.cur; }); // the bots wait, so the hand-over can be seen
  await go('#banner [data-act="end"]');
  const after2p = await ev(() => ({ cur: EP.UI.state.cur, p2: EP.UI.state.p2, d: EP.E.decision(EP.UI.state).type, marks: Array.from(document.querySelectorAll('#standings .pmark')).map((m) => m.textContent).join('') }));
  await ev(() => { EP.UI.settings.speed = 'instant'; EP.UI.schedule(); });
  note('ending the part passes the turn to the next player 1, who rolls', after2p.cur === (cur0 + 1) % 6 && after2p.p2 == null && after2p.d === 'roll' && after2p.marks.length === 2, JSON.stringify(after2p));

  // -- the human as player 1: ending the turn hands over to player 2 (a bot), shown in the banner
  await toStep({ seed: 23, turn: 2, players: 6, stop: 'movement', p1: true });
  await ev(() => { EP.UI.settings.speed = 'relaxed'; });
  await go('#banner [data-act="end"]');
  const hand1 = await ev(() => { const st = EP.UI.state; return { p2: st.p2, d: EP.E.decision(st), title: document.querySelector('#banner strong').textContent, detail: (document.querySelector('#banner .banner-text span') || {}).textContent }; });
  await shot('player1-handover-' + W);
  await ev(() => { EP.UI.settings.speed = 'instant'; EP.UI.schedule(); });
  note('as player 1, End turn hands over to player 2 (3 seats to the left); the banner says so', hand1.p2 === 3 && hand1.d.p === 3 && hand1.d.paired && /player 2/.test(hand1.title) && /Your turn is over/.test(hand1.detail), JSON.stringify(hand1));

  // -- whole 5- and 6-player games through the page, the human by clicks
  for (const [n, sd] of [[6, seed0 + 40], [5, seed0 + 41], [8, seed0 + 42]].slice(0, games ? 3 : 0)) {
    const t0 = Date.now();
    try {
      const r = await playGame(sd, ['hard', 'medium', 'easy', 'medium', 'hard', 'easy', 'medium'], n);
      const rows = await ev(() => document.querySelectorAll('.dialog .score tbody tr').length);
      note(`a whole ${n}-player game (paired turns) played through the page, the human by clicks, ending on the final scores for ${n}`, r.over && /wins|You win/.test(r.dialog || '') && rows === n, JSON.stringify(r) + ' ' + Math.round((Date.now() - t0) / 1000) + 's');
      if (n === 6) await shot('gameover-6-' + W);
    } catch (err) {
      note(`a whole ${n}-player game played through the page`, false, err.message);
    }
  }
  note('the human acted as player 2 in the whole games (5, 6 and 8 players)', !games || (used.p2 || 0) > 0, 'player-2 moves ' + (used.p2 || 0));

  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  if (errors.length) console.log('PAGE ERRORS:\n' + errors.slice(0, 6).join('\n---\n'));
  await browser.close();
  process.exit(failed || errors.length ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
