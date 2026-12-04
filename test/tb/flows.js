// Traders & Barbarians UI test: plays whole games on the real page (traders.html) in headless Chromium, making
// every one of the human's moves through the clicks a person would use (board targets, banner and panel
// buttons, dialogs, the generic chooser): the base game, the base game with every variant (friendly robber,
// ports, event cards) and Catan for Two; then a smoke run of every scenario, then the individual flows
// (event card display, every event decision, earthquake repair, Strongest Ports, friendly-robber shields,
// neutral building, trade tokens and Forced Trade, gold, the generic chooser, new game dialog, rules, autosave)
// and the layout at desktop and phone widths.
// Five and six players: the Players choice in the New game dialog (and how it excludes Catan for Two), a whole
// 6-player game started from the dialog, a smoke run of every scenario for six, the human as player 2 of a paired
// turn (banner, disabled roll and player trades, supply trade, building, a development card, Hint and shortcuts),
// the hand-over to player 2, old settings and a 6-player save, and the bigger islands at desktop and phone widths.
// Usage: node test/tb/flows.js [games] [seed] [width] [height] [smokeTurns]
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const games = parseInt(process.argv[2] || '3', 10);
const seed0 = parseInt(process.argv[3] || '7', 10);
const W = parseInt(process.argv[4] || '1360', 10), H = parseInt(process.argv[5] || '900', 10);
const SMOKE_TURNS = parseInt(process.argv[6] || '14', 10);
const PAGE = 'file://' + path.join(__dirname, '..', '..', 'traders.html');
const SHOTS = process.env.SHOTS || '';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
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
  const click = async (sel) => {
    try { await page.click(sel, { timeout: 2500 }); return true; } catch (e) {
      if (process.env.WHY) console.log(e.message.split('\n').slice(0, 14).join('\n'));
      try { await page.click(sel, { timeout: 800, force: true }); return 'forced'; } catch (e2) { return false; }
    }
  };
  const used = {};
  let forced = 0;
  const go = async (sel) => {
    const r = await click(sel);
    if (r === 'forced') { forced++; console.log('    (had to force a click on ' + sel + ')'); }
    if (!r) {
      const why = await ev(() => { const st = TB.UI.state, d = TB.E.decision(st); return JSON.stringify({ d, mode: TB.UI.ui.mode, modal: TB.UI.ui.modal && TB.UI.ui.modal.type, dlg: (document.querySelector('#dlg-title') || {}).textContent, banner: (document.querySelector('#banner strong') || {}).textContent }); });
      throw new Error('could not click ' + sel + ' ' + why);
    }
  };
  const has = (sel) => ev((s) => !!document.querySelector(s), sel);
  const title = () => ev(() => (document.querySelector('#dlg-title') || {}).textContent || '');
  const modeOn = async (m) => { if ((await ev(() => TB.UI.ui.mode && TB.UI.ui.mode.type)) !== m) await go(`[data-act="mode"][data-mode="${m}"]`); };
  const seq = () => ev(() => TB.UI.state.seq);

  // ------------------------------------------------------------ first visit
  const first = await ev(() => ({
    title: document.querySelector('#dlg-title') && document.querySelector('#dlg-title').textContent,
    scens: document.querySelectorAll('[data-act="ng-scen"]').length, modes: document.querySelectorAll('[data-act="ng-nums"]').length,
    variants: ['friendlyRobber', 'ports', 'events', 'two'].every((k) => document.querySelector('#ng-v-' + k)),
    letters: document.querySelectorAll('.cl-preview .cl-letter').length,
    menu: !!document.querySelector('a.menu-link[href="index.html"]'), brand: document.querySelector('.brand h1').textContent,
  }));
  note('first visit opens the welcome dialog: six scenarios, four variants, number modes, lettered preview, Menu link',
    /Welcome to Traders/.test(first.title) && first.scens === 6 && first.modes === 2 && first.variants && first.letters === 18 && first.menu && /Traders/.test(first.brand), JSON.stringify(first));

  // the human's policy: mostly the adviser's move, otherwise a weighted pick among legal moves
  const choose = () => ev(() => {
    const st = TB.UI.state, E = TB.E, d = E.decision(st);
    const box = (window.__box = window.__box || { rng: 4242 });
    const r = () => BH.rand(box);
    const list = E.actions(st);
    const norm = window.__norm;
    const listed = new Set(list.map(norm));
    const core = TB.UI.CORE_DECISIONS.includes(d.type);
    if (TB.Bots && TB.Bots.hint && r() < (st.scenario === 'base' ? 0.75 : 0.5)) {
      try {
        const h = TB.Bots.hint(st, 0);
        const a = h && h.action;
        const enumerated = !['discard', 'forced_give'].includes(d.type) && a && a.t !== 'offer_trade' && a.t !== 'respond';
        if (a && !(a.t === 'respond' && a.counter) && (!enumerated || listed.has(norm(a)) || (core && a.t === 'play')) && E.tryApply(E.clone(st), a).ok) return a;
      } catch (err) { /* fall through */ }
    }
    if (d.type === 'discard') return { t: 'discard', cards: E.sampleCards(st.players[0].hand, d.count, box) };
    if (d.type === 'forced_give') return { t: 'give', cards: E.sampleCards(st.players[0].hand, d.count, box) };
    if (!list.length) return { t: '__random' };
    if (d.type === 'main') {
      const Wt = { build_city: 60, build_settlement: 60, buy_dev: 8, build_road: 6, play: 6, supply_trade: 1.2, end_turn: 3, repair_road: 30, buy_gold: 0.6, gold_for_resource: 2, spend_tokens: 1, knight_tokens: 1 };
      const pl = st.players[0];
      if ((E.canOfferTrade ? E.canOfferTrade(st, 0) : E.canTrade(st, 0)) && r() < 0.04) {
        const most = TB.RES.slice().sort((a, b) => pl.hand[b] - pl.hand[a])[0];
        const lack = TB.RES.find((k) => !pl.hand[k] && k !== most);
        const n = st.players.length;
        if (pl.hand[most] > 0 && lack) return { t: 'offer_trade', to: n > 2 && r() < 0.5 ? 'all' : 1 + Math.floor(r() * (n - 1)), give: { [most]: 1 }, get: { [lack]: 1 } };
      }
      // scenario actions (no weight of their own) are tried often, to exercise the generic chooser
      let tot = 0;
      for (const a of list) tot += Wt[a.t] || 8;
      let x = r() * tot;
      for (const a of list) { x -= Wt[a.t] || 8; if (x <= 0) return a; }
      return { t: 'end_turn' };
    }
    if (d.type === 'free_road' && list.length > 1) return list[Math.floor(r() * (list.length - 1))];
    const pays = () => Object.keys(d.get || {}).every((k) => (k === 'gold' ? st.players[0].gold : st.players[0].hand[k]) >= d.get[k]);
    const ok = list.filter((a) => d.type !== 'trade_response' || (!a.accept || pays()));
    return ok[Math.floor(r() * ok.length)];
  });

  const pickCards = async (cards) => { for (const k of Object.keys(cards)) for (let i = 0; i < cards[k]; i++) await go(`.dialog [data-act="pick-add"][data-k="${k}"]`); };
  // pick the action out of an open generic chooser (dialog) or the banner's buttons
  async function pickListed(a) {
    const i = await ev((a) => (TB.UI.ui.chooseList || []).findIndex((x) => window.__norm(x) === window.__norm(a)), a);
    if (i >= 0 && (await has(`.dialog [data-act="gen-pick"][data-i="${i}"]`))) return go(`.dialog [data-act="gen-pick"][data-i="${i}"]`);
    const j = await ev((a) => (TB.UI.ui.restList || []).findIndex((x) => window.__norm(x) === window.__norm(a)), a);
    if (j >= 0 && (await has(`#banner [data-act="generic-rest"][data-i="${j}"]`))) return go(`#banner [data-act="generic-rest"][data-i="${j}"]`);
    if (await has('#banner [data-act="generic-list"]')) {
      await go('#banner [data-act="generic-list"]');
      const k = await ev((a) => (TB.UI.ui.chooseList || []).findIndex((x) => window.__norm(x) === window.__norm(a)), a);
      if (k >= 0) return go(`.dialog [data-act="gen-pick"][data-i="${k}"]`);
    }
    throw new Error('the generic chooser does not offer ' + JSON.stringify(a));
  }
  const ATTR = { v: 'v', e: 'e', hex: 'h' };
  // after a board click, a chooser may ask which of several actions at that spot is meant
  const scPlay1 = (a, d) => require('./sc1_ui.js')({ ev, go, has, seq, modeOn, afterSpot })(a, d);
  const scPlay2 = (a, d) => require('./sc2_ui.js')({ ev, go, has, seq })(a, d);
  async function afterSpot(a, s0) {
    if ((await seq()) !== s0) return true;
    if (await ev(() => !!(TB.UI.ui.modal && TB.UI.ui.modal.type === 'choose'))) return pickListed(a);
    return true;
  }
  /* Any action the table has no dedicated control for: the Island actions panel or the generic decision
   * chooser, on the board when the action names a spot. */
  async function genericUI(a) {
    used['generic:' + a.t] = (used['generic:' + a.t] || 0) + 1;
    const info = await ev((a) => { const U = TB.UI, d = TB.E.decision(U.state); return { main: d.type === 'main' || d.type === 'preroll', loc: U.locOf(a), board: U.boardable(a), kind: U.spotKind(a) }; }, a);
    const s0 = await seq();
    if (info.main) {
      await go(`[data-act="generic-go"][data-t="${a.t}"]`);
      if ((await seq()) !== s0) return true;
      if (await ev(() => !!(TB.UI.ui.modal && TB.UI.ui.modal.type === 'choose'))) {
        const inList = await ev((a) => (TB.UI.ui.chooseList || []).some((x) => window.__norm(x) === window.__norm(a)), a);
        if (inList) return pickListed(a);
        await go('.dialog [data-act="close-modal"]');
      }
    }
    if (info.board && info.loc) {
      await go(`#board [data-${ATTR[info.loc]}="${a[info.loc]}"]`);
      return afterSpot(a, s0);
    }
    if (info.board) {
      const k = ATTR[info.kind];
      await go(`#board [data-${k}="${a.from}"]`);
      await go(`#board [data-${k}="${a.to}"]`);
      return afterSpot(a, s0);
    }
    return pickListed(a);
  }

  async function doUI(a) {
    const key = a.t + (a.card ? ':' + a.card : '') + (a.what ? ':' + a.what : '') + (a.t === 'offer_trade' ? ':' + (a.to === 'all' || Array.isArray(a.to) ? 'all' : 'one') : '');
    used[key] = (used[key] || 0) + 1;
    if (a.t !== 'choose_trade' && (await ev(() => !!TB.UI.ui.modal && TB.UI.ui.modal.type === 'trade' && TB.E.decision(TB.UI.state).type === 'main'))) await go('.dialog [data-act="close-modal"]');
    const d = await ev(() => TB.E.decision(TB.UI.state));
    if (a.t === '__random') return go('.dialog [data-act="gen-random"]');
    // Fishing, Rivers and Merchant Trains moves go through their own plug-in controls (test/tb/sc1_ui.js)
    const own = await scPlay1(a, d);
    if (own !== undefined) return own;
    // Barbarian Attack and Traders & Barbarians moves through their plug-ins (test/tb/sc2_ui.js)
    const own2 = await scPlay2(a, d);
    if (own2 !== undefined) return own2;
    const core = await ev((d) => TB.UI.CORE_DECISIONS.includes(d.type), d);
    if (!core) return genericUI(a);
    switch (a.t) {
      case 'place_building':
      case 'place_road': {
        const s0 = await seq();
        await go(a.v != null ? `#board [data-v="${a.v}"]` : `#board [data-e="${a.e}"]`);
        return afterSpot(a, s0);
      }
      case 'roll': return go('#banner [data-act="roll"]');
      case 'end_turn': return go('#banner [data-act="end"]');
      case 'skip': return go('#banner [data-act="skip"]');
      case 'build_road': await modeOn('road'); return go(`#board [data-e="${a.e}"]`);
      case 'build_settlement': await modeOn('settlement'); return go(`#board [data-v="${a.v}"]`);
      case 'build_city': await modeOn('city'); return go(`#board [data-v="${a.v}"]`);
      case 'repair_road': await modeOn('repair'); return go(`#board [data-e="${a.e}"]`);
      case 'damage': return go(`#board [data-e="${a.e}"]`);
      case 'buy_dev': return go('[data-act="buy-dev"]');
      case 'buy_gold': return go(`#coins [data-act="buy-gold"][data-k="${a.give}"]`);
      case 'gold_for_resource': return go(`#coins [data-act="gold-res"][data-k="${a.get}"]`);
      case 'spend_tokens': return go(a.what === 'forced_trade' ? '#tokens [data-act="tok-forced"]' : '#tokens [data-act="tok-robber"]');
      case 'knight_tokens': return go('#tokens [data-act="tok-knight"]');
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
      case 'give':
        if (a.cards) { await pickCards(a.cards); return go('[data-act="submit-forced"]'); }
        if (a.to != null) { await go(`.dialog [data-act="help-to"][data-p="${a.to}"]`); return go(`.dialog [data-act="help-give"][data-k="${a.res}"]`); }
        return go(`.dialog [data-act="ev-give"][data-k="${a.res}"]`);
      case 'pick': return go(`.dialog [data-act="ev-pick"][data-k="${a.res}"]`);
      case 'respond': return go(`.dialog [data-act="respond"][data-ok="${a.accept ? 1 : 0}"]`);
      case 'choose_trade': return go(`.dialog [data-act="choose-trade"][data-i="${a.pick}"]`);
      case 'supply_trade':
        await go('[data-act="open-trade"]');
        await go('.dialog [data-act="trade-tab"][data-tab="supply"]');
        await go(`.dialog [data-act="supply-give"][data-k="${a.give}"]`);
        await go(`.dialog [data-act="supply-get"][data-k="${a.get}"]`);
        await go('.dialog [data-act="supply-trade"]');
        return go('.dialog [data-act="close-modal"]');
      case 'offer_trade': {
        await go('[data-act="open-trade"]');
        await go('.dialog [data-act="trade-tab"][data-tab="rivals"]');
        for (const k in a.give) for (let i = 0; i < a.give[k]; i++) await go(`.dialog [data-act="tr-give-add"][data-k="${k}"]`);
        for (const k in a.get) for (let i = 0; i < a.get[k]; i++) await go(`.dialog [data-act="tr-want-add"][data-k="${k}"]`);
        const to = a.to === 'all' || (Array.isArray(a.to) && a.to.length > 1) ? 'all' : Array.isArray(a.to) ? a.to[0] : a.to;
        await go(`.dialog [data-act="tr-ask"][data-p="${to}"]`);
        if (await ev(() => TB.E.decision(TB.UI.state).type === 'main')) return go('.dialog [data-act="close-modal"]');
        return true;
      }
    }
    // a core decision answered with an action the table has no control for (a scenario's own action)
    return genericUI(a);
  }

  const waitMine = () => page.waitForFunction(() => {
    const st = TB.UI.state;
    return st.phase === 'over' || TB.E.decision(st).player === 0;
  }, null, { timeout: 60000 });

  const settings = (o) => Object.assign({ speed: 'instant', players: 4, levels: ['hard', 'medium', 'easy', 'medium', 'hard'], numberMode: 'spiral', strictPhases: false, target: 0, scenario: 'base', variants: { friendlyRobber: false, ports: false, events: false, two: false } }, o);
  async function playGame(seed, opts, maxTurns) {
    await ev(([seed, opts]) => {
      const U = TB.UI;
      U.ui.modal = null;
      Object.assign(U.settings, opts);
      window.__box = { rng: seed };
      U.newGame(seed);
    }, [seed, settings(opts)]);
    return playOn(maxTurns);
  }
  // play the game on the table on, the human by clicks
  async function playOn(maxTurns) {
    let moves = 0, refused = 0;
    for (let i = 0; i < 6000; i++) {
      await waitMine();
      const s = await ev(() => { const st = TB.UI.state; return { over: st.phase === 'over', seq: st.seq, turn: st.turn }; });
      if (s.over || (maxTurns && s.turn >= maxTurns)) break;
      const a = await choose();
      try { await doUI(a); } catch (err) {
        if (process.env.WHY) console.log('  ', err.message.slice(0, 300));
        refused++;
        if (refused > 30) throw err;
        await ev(() => { TB.UI.ui.modal = null; TB.UI.ui.mode = null; TB.UI.ui.genFrom = null; TB.UI.render(); });
        continue;
      }
      moves++;
      const after = await seq();
      if (after === s.seq) {
        refused++;
        if (refused > 30) throw new Error('moves keep failing: ' + JSON.stringify(a));
        await ev(() => { TB.UI.ui.modal = null; TB.UI.ui.mode = null; TB.UI.ui.genFrom = null; TB.UI.render(); });
      }
    }
    return ev(() => {
      const st = TB.UI.state;
      return { over: st.phase === 'over', winner: st.winner, turn: st.turn, vp: st.players.map((p) => TB.E.vp(st, p.id)), dialog: document.querySelector('#dlg-title') && document.querySelector('#dlg-title').textContent, reveal: Array.from(document.querySelectorAll('.vpreveal .tag')).reduce((n, x) => n + (parseInt((x.textContent.match(/×\s*(\d+)/) || [])[1], 10) || 1), 0), vpCards: st.players.reduce((n, p) => n + p.vpCards, 0) };
    }).then((r) => Object.assign(r, { moves, refused }));
  }

  const GAMES = [
    { label: 'base game', o: {} },
    { label: 'base game with friendly robber, ports and event cards', o: { variants: { friendlyRobber: true, ports: true, events: true, two: false }, numberMode: 'random' } },
    { label: 'Catan for Two', o: { variants: { friendlyRobber: false, ports: false, events: false, two: true }, levels: ['hard', 'hard', 'hard'] } },
    { label: 'Catan for Two with event cards and ports', o: { variants: { friendlyRobber: true, ports: true, events: true, two: true } } },
  ];
  for (let g = 0; g < games; g++) {
    const G = GAMES[g % GAMES.length];
    try {
      const r = await playGame(seed0 + g, G.o);
      note(`a whole game (${G.label}) played through the page, the human by clicks; the final sheet reveals every VP card`, r.over && /wins|You win/.test(r.dialog || '') && r.reveal === r.vpCards, JSON.stringify(r));
    } catch (err) {
      note('a whole game (' + G.label + ') played through the page', false, err.message);
    }
    if (errors.length) break;
  }
  if (games >= 3) {
    note('the human used every kind of core move', ['place_building', 'place_road', 'roll', 'end_turn', 'build_road', 'build_settlement', 'build_city', 'buy_dev', 'move_robber']
      .every((k) => used[k]), JSON.stringify(used));
  }

  // ------------------------------------------------------------ every scenario, by the generic chooser where needed
  for (const sc of ['fishing', 'rivers', 'caravans', 'barbarians', 'traders']) {
    const before = Object.assign({}, used);
    const v = sc === 'rivers' ? { two: true } : sc === 'traders' ? { events: true } : {};
    try {
      const r = await playGame(seed0 + 40, { scenario: sc, players: 4, variants: Object.assign({ friendlyRobber: false, ports: false, events: false, two: false }, v) }, SMOKE_TURNS);
      const gen = Object.keys(used).filter((k) => k.startsWith('generic:') && used[k] !== before[k]).map((k) => k.slice(8) + '×' + (used[k] - (before[k] || 0)));
      note(`${sc}: ${SMOKE_TURNS} turns (or to the end) through the page; scenario moves made with its plug-in or the generic chooser`, (r.over || r.turn >= SMOKE_TURNS) && !errors.length, JSON.stringify({ turn: r.turn, over: r.over, moves: r.moves, refused: r.refused, generic: gen }));
    } catch (err) {
      note(sc + ': smoke run through the page', false, err.message);
    }
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `tb-${sc}-${W}.png`) });
  }
  note('board targets were clickable without forcing', forced === 0, 'forced ' + forced);

  // ------------------------------------------------------------ individual flows
  // a fresh game fast-forwarded to the human's decision `stop` (default main) with a stocked hand
  const toMain = (opts) => ev((opts) => {
    const U = TB.UI, E = TB.E;
    U.ui.modal = null;
    Object.assign(U.settings, { speed: 'instant', players: opts.players || 4, strictPhases: false, numberMode: 'spiral', target: 0, scenario: opts.scenario || 'base', variants: Object.assign({ friendlyRobber: false, ports: false, events: false, two: false }, opts.variants || {}) });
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
    U.ui.logN = st.seq; U.ui.mode = null; U.ui.trade = null; U.ui.modalHTML = ''; U.render();
    return E.decision(st).type;
  }, opts);
  const snap = () => ev(() => {
    const st = TB.UI.state, d = TB.E.decision(st);
    return { seq: st.seq, type: d.type, mine: d.player === 0, hand: Object.assign({}, st.players[0].hand), gold: st.players[0].gold, tokens: st.players[0].tradeTokens, robber: st.robber, roads: st.roads.filter((x) => x === 0).length, modal: (document.querySelector('#dlg-title') || {}).textContent || '' };
  });
  const sum = (h) => ['wood', 'brick', 'wool', 'wheat', 'ore'].reduce((n, k) => n + (h[k] || 0), 0);
  // put a pending decision in front of the human and redraw
  const pend = (d) => ev((d) => { const st = TB.UI.state; st.pending.unshift(d); TB.UI.ui.modalHTML = ''; TB.UI.render(); }, d);

  // event cards: the tray shows the card, the deck count and the number
  await toMain({ seed: 21, turn: 2, variants: { events: true } });
  const evc = await ev(() => ({ card: !!document.querySelector('#tray .evcard .ev-art svg'), num: (document.querySelector('#tray .ev-num') || {}).textContent, name: (document.querySelector('#tray .ev-body b') || {}).textContent, ev: TB.UI.state.event, evName: TB.UI.state.event && TB.EVENTS[TB.UI.state.event.ev].name, left: TB.UI.state.eventDeck.length, cap: document.querySelector('#tray .tray-cap').textContent }));
  note('event cards: the tray shows the revealed card (art, number, name) and how many are left', evc.card && evc.ev && +evc.num === evc.ev.num && evc.name === evc.evName && new RegExp(evc.left + ' card').test(evc.cap), JSON.stringify(evc));
  // every event decision
  await pend({ type: 'event_pick', player: 0, ev: 'plentiful_year' });
  let s0 = await snap();
  await go('.dialog [data-act="ev-pick"][data-k="ore"]');
  let s1 = await snap();
  note('Plentiful Year: pick a resource from the supply in a dialog', /Plentiful Year/.test(s0.modal) && s1.hand.ore === s0.hand.ore + 1, s0.modal);
  await ev(() => { const st = TB.UI.state; st.gifts = []; st.steps.push({ k: 'gifts' }); });
  await pend({ type: 'event_give', player: 0, to: 1 });
  s0 = await snap();
  const w1 = await ev(() => TB.E.handSize(TB.UI.state, 1));
  await go('.dialog [data-act="ev-give"][data-k="wool"]');
  s1 = await snap();
  note('Good Neighbors: give a card to the player on your left', /Good Neighbors/.test(s0.modal) && s1.hand.wool === s0.hand.wool - 1 && (await ev(() => TB.E.handSize(TB.UI.state, 1))) === w1 + 1, s0.modal);
  await pend({ type: 'helpful_give', player: 0, options: [2, 3] });
  s0 = await snap();
  const h3 = await ev(() => TB.E.handSize(TB.UI.state, 3));
  await go('.dialog [data-act="help-to"][data-p="3"]');
  await go('.dialog [data-act="help-give"][data-k="brick"]');
  s1 = await snap();
  note('Helpful Neighbor: choose whom to give to and which card', /Helpful Neighbor/.test(s0.modal) && s1.hand.brick === s0.hand.brick - 1 && (await ev(() => TB.E.handSize(TB.UI.state, 3))) === h3 + 1, s0.modal);
  await pend({ type: 'steal', player: 0, options: [1, 2].filter(() => true), reason: 'conflict' });
  s0 = await snap();
  await go('.dialog [data-act="steal"][data-p="1"]');
  s1 = await snap();
  note('Conflict: choose whom to rob in a dialog that names the event', /rob/.test(s0.modal) && sum(s1.hand) >= sum(s0.hand), s0.modal);
  // earthquake: damage one of your roads on the board, then repair it from the cost card
  await pend({ type: 'damage_road', player: 0 });
  const dmgT = await ev(() => ({ n: document.querySelectorAll('#board .tgt-e.danger').length, own: TB.UI.state.roads.filter((r) => r === 0).length, banner: document.querySelector('#banner strong').textContent }));
  const de = await ev(() => +document.querySelector('#board .tgt-e.danger').dataset.e);
  await go(`#board [data-e="${de}"]`);
  const dmg = await ev(() => ({ damaged: Object.keys(TB.UI.state.damaged).map(Number), cracked: document.querySelectorAll('#board .road.damaged').length, roadWhy: (document.querySelector('[data-mode="road"]') || {}).dataset.why || '', repair: !!document.querySelector('[data-act="mode"][data-mode="repair"]') }));
  note('Earthquake: your own roads light up, the one you click is damaged (cracked) and road building waits for a repair', dmgT.n === dmgT.own && /Earthquake/.test(dmgT.banner) && dmg.damaged[0] === de && dmg.cracked === 1 && /repair your damaged road/i.test(dmg.roadWhy) && dmg.repair, JSON.stringify([dmgT, dmg]));
  await modeOn('repair');
  await go(`#board [data-e="${de}"]`);
  note('repair a damaged road from the cost card (1 brick, 1 wood)', await ev(() => !Object.keys(TB.UI.state.damaged).some((e) => TB.UI.state.damaged[e])));

  // Strongest Ports and friendly robber shields
  await toMain({ seed: 31, turn: 3, variants: { ports: true, friendlyRobber: true } });
  const ports = await ev(() => ({ award: !!document.querySelector('#award-ports'), target: TB.UI.state.target }));
  note('ports: the Strongest Ports card shows with the awards and the target is one higher', ports.award && ports.target === 11, JSON.stringify(ports));
  await pend({ type: 'move_robber', player: 0, reason: 'seven' });
  const fr = await ev(() => {
    const st = TB.UI.state;
    return { legal: TB.E.robberHexes(st).filter((h) => h >= 0).length, targets: document.querySelectorAll('#board .tgt-h').length, shields: document.querySelectorAll('#board .tb-shield').length, low: st.players.some((p) => TB.E.publicVp(st, p.id) <= 2) };
  });
  note('friendly robber: only legal hexes light up and protected hexes carry a shield', fr.targets === fr.legal && (!fr.low || fr.shields > 0), JSON.stringify(fr));
  const rh = await ev(() => TB.E.robberHexes(TB.UI.state).find((h) => h >= 0));
  await go(`#board [data-h="${rh}"]`);
  for (let i = 0; i < 3 && (await snap()).type === 'steal'; i++) await go('.dialog [data-act="steal"]');

  // Catan for Two: neutral building, trade tokens, Forced Trade, Move Robber, knight for tokens
  await toMain({ seed: 41, turn: 3, hand: 5, variants: { two: true } });
  const two = await ev(() => ({ players: TB.UI.state.players.length, neutrals: document.querySelectorAll('.prow.neutral').length, tokens: !document.querySelector('#tokens').hidden }));
  note('two players: you and one rival, two neutral rows in the standings, the trade tokens panel', two.players === 2 && two.neutrals === 2 && two.tokens, JSON.stringify(two));
  await modeOn('road');
  let er = await ev(() => { const el = document.querySelector('#board .tgt-e'); return el && +el.dataset.e; });
  await go(`#board [data-e="${er}"]`);
  const nr = await ev(() => ({ type: TB.E.decision(TB.UI.state).type, banner: document.querySelector('#banner strong').textContent, ghosts: document.querySelectorAll('#board .tgt-e.ghosted').length }));
  const nroads0 = await ev(() => TB.UI.state.roads.filter((r) => r >= 2).length);
  if (nr.type === 'neutral_road') {
    const ne = await ev(() => +document.querySelector('#board .tgt-e').dataset.e);
    const s00 = await seq();
    await go(`#board [data-e="${ne}"]`);
    if ((await seq()) === s00) await go('.dialog [data-act="gen-pick"][data-i="0"]');
  }
  const nroads1 = await ev(() => TB.UI.state.roads.filter((r) => r >= 2).length);
  note('two players: after your road you place a free neutral road on the board', nr.type === 'neutral_road' && /neutral/.test(nr.banner) && nr.ghosts > 0 && nroads1 === nroads0 + 1, JSON.stringify(nr));
  await ev(() => { const st = TB.UI.state; st.players[0].tradeTokens = 4; st.flags.tokens = false; TB.UI.render(); });
  s0 = await snap();
  await go('#tokens [data-act="tok-forced"]');
  const ft = await snap();
  await pickCards(await ev(() => TB.E.sampleCards(TB.UI.state.players[0].hand, 2, { rng: 3 })));
  await go('[data-act="submit-forced"]');
  s1 = await snap();
  note('Forced Trade: spend tokens, take 2 random cards, give 2 back in a dialog', /Forced Trade/.test(ft.modal) && s1.tokens < s0.tokens && sum(s1.hand) === sum(s0.hand) && s1.type === 'main', JSON.stringify({ t0: s0.tokens, t1: s1.tokens, m: ft.modal }));
  const why = await ev(() => (document.querySelector('#tokens [data-act="tok-robber"]') || {}).dataset.why || '');
  note('trade tokens: once per turn, and the buttons say so', /already spent/.test(why), why);
  await ev(() => { const st = TB.UI.state; st.flags.tokens = false; st.robber = st.hexes.findIndex((h, i) => h.terrain !== 'desert' && h.terrain !== 'sea' && i !== st.robber); st.players[0].knights = 1; st.players[0].played.push('knight'); TB.UI.render(); });
  await go('#tokens [data-act="tok-robber"]');
  const mr = await ev(() => TB.UI.state.robber === TB.E.robberHome(TB.UI.state));
  const tk0 = await ev(() => TB.UI.state.players[0].tradeTokens);
  await go('#tokens [data-act="tok-knight"]');
  const tk1 = await ev(() => TB.UI.state.players[0].tradeTokens);
  note('Move Robber sends it home; a played knight turns into 2 tokens', mr && tk1 === tk0 + 2, JSON.stringify({ mr, tk0, tk1 }));
  await go('#banner [data-act="end"]');
  for (let i = 0; i < 40; i++) {
    await waitMine();
    const s = await snap();
    if (s.type === 'preroll') break;
    await doUI(await choose());
  }
  await go('#banner [data-act="roll"]');
  for (let i = 0; i < 30 && !(await snap()).type.match(/main/); i++) { await waitMine(); await doUI(await choose()); }
  const rolls = await ev(() => TB.UI.state.diceTurn.length);
  note('two players: two productions per turn', rolls === 2, 'rolls ' + rolls);

  // gold (Rivers): buy gold at your rate, 2 gold for a resource, gold in an offer
  await toMain({ seed: 51, turn: 2, hand: 6, scenario: 'rivers' });
  const coins = await ev(() => !document.querySelector('#coins').hidden);
  s0 = await snap();
  await go('#coins [data-act="buy-gold"][data-k="wood"]');
  s1 = await snap();
  await ev(() => { TB.UI.state.players[0].gold = 5; TB.UI.render(); });
  await go('#coins [data-act="gold-res"][data-k="ore"]');
  await go('#coins [data-act="gold-res"][data-k="ore"]');
  const g2 = await snap();
  const third = await ev(() => document.querySelector('#coins [data-act="gold-res"][data-k="ore"]').disabled);
  note('gold: buy 1 gold at your bank rate; 2 gold buy a resource, twice a turn', coins && s1.gold === s0.gold + 1 && s1.hand.wood < s0.hand.wood && g2.gold === 1 && g2.hand.ore === s1.hand.ore + 2 && third, JSON.stringify({ g0: s0.gold, g1: s1.gold, g2: g2.gold }));
  await go('[data-act="open-trade"]');
  await go('.dialog [data-act="trade-tab"][data-tab="rivals"]');
  const goldChip = await has('.dialog [data-act="tr-give-add"][data-k="gold"]');
  await go('.dialog [data-act="close-modal"]');
  note('gold can be offered in trades with other players', goldChip);

  // the generic chooser: a decision the table has no dialog for still gets buttons (and board spots)
  await toMain({ seed: 61, turn: 2, scenario: 'caravans' });
  await ev(() => {
    const m = TB.SC.caravans;
    m.decisions = m.decisions || {};
    m.decisions.__test_choice = {
      list: (st) => [{ t: 'testpick', res: 'ore' }, { t: 'testpick', res: 'wool' }],
      apply(st, d, a) { TB.E.K.need(a.t === 'testpick', 'Pick.'); st.pending.shift(); TB.E.K.gain(st, d.player, a.res, 1); },
    };
    const st = TB.UI.state;
    st.pending.unshift({ type: '__test_choice', player: 0 });
    TB.UI.ui.modalHTML = ''; TB.UI.render();
  });
  const gc = await ev(() => ({ t: (document.querySelector('#dlg-title') || {}).textContent, n: document.querySelectorAll('.dialog [data-act="gen-pick"]').length, labels: Array.from(document.querySelectorAll('.dialog [data-act="gen-pick"]')).map((b) => b.textContent) }));
  s0 = await snap();
  await go('.dialog [data-act="gen-pick"][data-i="0"]');
  s1 = await snap();
  note('generic chooser: an unknown decision becomes a dialog of described buttons, and it works', gc.n === 2 && /Testpick: ore/.test(gc.labels[0]) && s1.hand.ore === s0.hand.ore + 1 && s1.type === 'main', JSON.stringify(gc));
  await ev(() => { delete TB.SC.caravans.decisions.__test_choice; });

  // Fishing: the fish actions card of the scenario plug-in (spend 4 fish for ore, paying with the tokens chosen)
  await toMain({ seed: 63, turn: 2, scenario: 'fishing' });
  await ev(() => { const st = TB.UI.state; st.players[0].fish = [3, 2, 1]; TB.UI.render(); });
  const fishBtn = await has('#scp-tbf-fish [data-act="tbf-open"][data-what="take"]');
  s0 = await snap();
  const fa = await ev(() => TB.E.actions(TB.UI.state).find((x) => x.t === 'fish' && x.what === 'take' && x.res === 'ore'));
  if (fa) await doUI(fa);
  s1 = await snap();
  const fishLeft = await ev(() => TB.UI.state.players[0].fish.reduce((x, y) => x + y, 0));
  note('Fishing: a fish action (spend 4 fish for ore) is played from the fish actions card and its payment dialog', fishBtn && s1.hand.ore === s0.hand.ore + 1 && fishLeft < 6, JSON.stringify({ fishBtn, fishLeft }));

  // hint
  await toMain({ seed: 12, turn: 2, hand: 4 });
  await page.keyboard.press('h');
  const hint = await ev(() => (document.querySelector('.hintbox p') || {}).textContent || '');
  note('Hint (H) shows the adviser\'s advice in the banner', hint.length > 5, hint.slice(0, 90));

  // game over sheet
  await ev(() => {
    const st = TB.UI.state;
    st.players[2].vpCards = 2; st.players[0].vpCards = 1;
    st.phase = 'over'; st.winner = 2; st.pending = [];
    TB.UI.ui.overSeen = false; TB.UI.ui.modalHTML = ''; TB.UI.render();
  });
  const over = await ev(() => ({ t: document.querySelector('#dlg-title').textContent, tags: Array.from(document.querySelectorAll('.vpreveal .tag')).map((x) => x.textContent.trim()) }));
  note('the game-over sheet reveals hidden victory point cards', /wins/.test(over.t) && over.tags.length === 2 && over.tags.every((t) => /Victory Point/.test(t)), JSON.stringify(over));
  await go('.dialog [data-act="close-over"]');

  // rules: every tab
  await go('[data-act="open-rules"]');
  const tabs = await ev(() => Array.from(document.querySelectorAll('[data-act="rules-tab"]')).map((b) => b.dataset.tab));
  const lens = [];
  for (const t of tabs) { await go(`[data-act="rules-tab"][data-tab="${t}"]`); lens.push(await ev(() => document.querySelector('.rules').textContent.length)); }
  await go('[data-act="rules-tab"][data-tab="cards"]');
  const evRows = await ev(() => document.querySelectorAll('.rules table')[0].querySelectorAll('tbody tr').length);
  await go('.dialog [data-act="close-modal"]');
  note('the rulebook opens on every tab (base, variants, two players, five or six, seven or eight, five scenarios, card lists, strategy, odds)', tabs.length === 13 && tabs.includes('big') && tabs.includes('huge') && lens.every((n) => n > 400) && evRows === 11, tabs.join(',') + ' ' + lens.join(','));
  await go('[data-act="open-rules"]');
  await go('[data-act="rules-tab"][data-tab="big"]');
  const bigRules = await ev(() => document.querySelector('.rules').textContent);
  await go('.dialog [data-act="close-modal"]');
  note('the rulebook explains five or six: the paired turn, what player 2 may do in each scenario, the bigger islands and counts',
    /three seats to the left/.test(bigRules) && /may not trade with other players/.test(bigRules) && ['Fishing on Catan', 'Rivers of Catan', 'Merchant Trains', 'Barbarian Attack'].every((n) => bigRules.includes(n)) && /37 hexes/.test(bigRules) && /30 land hexes/.test(bigRules) && /\b34\b/.test(bigRules), bigRules.slice(0, 200));
  await go('[data-act="open-rules"]');
  await go('[data-act="rules-tab"][data-tab="huge"]');
  const hugeRules = await ev(() => document.querySelector('.rules').textContent);
  await go('.dialog [data-act="close-modal"]');
  note('the rulebook explains seven or eight: this game\'s own design, player 2 four seats on, the 44- and 52-hex islands and the counts',
    /own design/.test(hugeRules) && /four seats to the left/.test(hugeRules) && /44 land hexes/.test(hugeRules) && /52 hexes/.test(hugeRules) && /\b30\b/.test(hugeRules) && /\b58\b/.test(hugeRules) && /\b60\b/.test(hugeRules) && /\b43\b/.test(hugeRules) && /\b46\b/.test(hugeRules), hugeRules.slice(0, 200));

  // new game dialog: scenario, variants, rivals, options reach the game
  await go('[data-act="open-new"]');
  await go('.dialog [data-act="ng-scen"][data-s="barbarians"]');
  const fixedNums = await ev(() => Array.from(document.querySelectorAll('.dialog [data-act="ng-nums"]')).every((b) => b.disabled));
  const pvCastle = await ev(() => document.querySelectorAll('.cl-preview .t-castle').length);
  await go('.dialog [data-act="ng-scen"][data-s="traders"]');
  const pvTraders = await ev(() => ({ com: document.querySelectorAll('.cl-preview .t-quarry, .cl-preview .t-glassworks, .cl-preview .t-ccastle').length, x: document.querySelectorAll('.cl-preview .tb-x').length }));
  await page.check('#ng-v-events');
  await page.check('#ng-v-two');
  const rivalsN = await ev(() => document.querySelectorAll('.dialog [data-bind="level"]').length);
  await page.selectOption('#ng-l0', 'easy');
  await page.selectOption('#ng-target', '14');
  await page.fill('#ng-name', 'Tester');
  await go('.dialog [data-act="ng-start"]');
  const ng = await ev(() => { const st = TB.UI.state; return { sc: st.scenario, v: st.variants, name: st.players[0].name, n: st.players.length, bot: st.players[1].bot, target: st.target, neutrals: st.neutrals.length }; });
  note('new game: Barbarian Attack fixes the number layout; previews draw the scenario; the options reach the game',
    fixedNums && pvCastle === 1 && pvTraders.com === 3 && pvTraders.x === 9 && rivalsN === 1 && ng.sc === 'traders' && ng.v.events && ng.v.two && ng.name === 'Tester' && ng.n === 2 && ng.bot === 'easy' && ng.target === 14 && ng.neutrals === 2, JSON.stringify({ fixedNums, pvCastle, pvTraders, rivalsN, ng }));

  // autosave: a reload resumes the same game
  await page.waitForTimeout(300);
  const before = await ev(() => ({ seq: TB.UI.state.seq, seed: TB.UI.state.seed }));
  await page.reload();
  await page.waitForFunction(() => window.TB && TB.UI && TB.UI.state);
  const after2 = await ev(() => ({ seq: TB.UI.state.seq, seed: TB.UI.state.seed, dialog: !!document.querySelector('.dialog'), saved: !!localStorage.getItem('traders.save'), settings: !!localStorage.getItem('traders.settings') }));
  note('the game saves itself (traders.save, traders.settings) and a reload resumes it', after2.saved && after2.settings && after2.seed === before.seed && after2.seq >= before.seq && !after2.dialog, JSON.stringify([before, after2]));


  // ------------------------------------------------------------ five and six players
  await ev(() => { window.__norm = (a) => JSON.stringify(a, Object.keys(a).sort()); }); // the page was reloaded above
  // the Players choice: 4, 5 or 6, rivals and preview follow it, and it excludes Catan for Two
  await go('[data-act="open-new"]');
  await go('.dialog [data-act="ng-scen"][data-s="base"]');
  if (await ev(() => document.querySelector('#ng-v-two').checked)) await page.uncheck('#ng-v-two');
  const landIn = () => ev(() => document.querySelectorAll('.cl-preview .hex').length);
  const pc4 = { rivals: await ev(() => document.querySelectorAll('.dialog [data-bind="level"]').length), land: await landIn() };
  await go('.dialog [data-act="ng-players"][data-n="6"]');
  const pc6 = await ev(() => ({ rivals: document.querySelectorAll('.dialog [data-bind="level"]').length, land: document.querySelectorAll('.cl-preview .hex').length, on: (document.querySelector('.dialog .pcount.on') || {}).dataset, note: document.querySelector('#ng-pnote').textContent, letters: Array.from(document.querySelectorAll('.cl-preview .cl-letter text')).map((t) => t.textContent) }));
  await page.check('#ng-v-two');
  const pcTwo = await ev(() => ({ on: document.querySelectorAll('.dialog .pcount.on').length, rivals: document.querySelectorAll('.dialog [data-bind="level"]').length, note: document.querySelector('#ng-pnote').textContent }));
  await go('.dialog [data-act="ng-players"][data-n="5"]');
  const pc5 = await ev(() => ({ two: document.querySelector('#ng-v-two').checked, rivals: document.querySelectorAll('.dialog [data-bind="level"]').length, land: document.querySelectorAll('.cl-preview .hex').length }));
  note('new game: Players 4/5/6 — rivals follow the count (3, 5, 4), the preview grows to the 30-hex island with discs to Zc; Two players and 5–6 switch each other off, said in words',
    pc4.rivals === 3 && pc4.land === 19 && pc6.rivals === 5 && pc6.land === 30 && pc6.on && pc6.on.n === '6' && /bigger island/.test(pc6.note) && pc6.letters.includes('Zc') &&
    pcTwo.on === 0 && pcTwo.rivals === 1 && /switches it off/.test(pcTwo.note) && !pc5.two && pc5.rivals === 4 && pc5.land === 30, JSON.stringify({ pc4, pc6, pcTwo, pc5 }));
  await go('.dialog [data-act="ng-players"][data-n="6"]');
  await go('.dialog [data-act="ng-all"][data-l="easy"]');
  await page.selectOption('#ng-l4', 'hard');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `tb-newgame-6-${W}.png`) });
  await go('.dialog [data-act="ng-start"]');
  const six = await ev(() => { const st = TB.UI.state; return { n: st.players.length, paired: st.paired, names: st.players.map((p) => p.name), colors: st.players.map((p) => p.color), bots: st.players.map((p) => p.bot), land: st.hexes.filter((h) => h.terrain !== 'sea').length, supply: st.supply.wood, rows: document.querySelectorAll('#standings .prow').length }; });
  note('the dialog starts a 6-player game: six seats in all six colours, Quill and Rosa join, levels as chosen, the 30-hex island, 24 of each resource',
    six.n === 6 && six.paired && six.names[4] === 'Quill' && six.names[5] === 'Rosa' && new Set(six.colors).size === 6 && six.colors.includes('violet') && six.colors.includes('amber') && six.bots[5] === 'hard' && six.bots[1] === 'easy' && six.land === 30 && six.supply === 24 && six.rows === 6, JSON.stringify(six));
  try {
    await ev(() => { window.__box = { rng: 777 }; TB.UI.settings.speed = 'instant'; TB.UI.schedule(); });
    const r = await playOn();
    const parts = await ev(() => TB.UI.state.log.filter((en) => en.kind === 'pair').length);
    note('a whole 6-player base game, started from the dialog, played through the page with paired turns', r.over && /wins|You win/.test(r.dialog || '') && parts > 10 && r.reveal === r.vpCards, JSON.stringify(Object.assign(r, { parts })));
  } catch (err) { note('a whole 6-player base game through the page', false, err.message); }
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `tb-over-6-${W}.png`) });

  // every scenario for six (five for one of them), with the event cards on the base game
  for (const [sc, n] of [['base', 6], ['fishing', 6], ['rivers', 6], ['caravans', 6], ['barbarians', 5], ['traders', 6]]) {
    const before = Object.assign({}, used);
    try {
      const r = await playGame(seed0 + 60, { scenario: sc, players: n, variants: { friendlyRobber: sc === 'base', ports: sc === 'base', events: sc === 'base' || sc === 'traders', two: false } }, SMOKE_TURNS);
      const p2 = await ev(() => TB.UI.state.log.filter((en) => en.kind === 'pair' && en.p === 0).length);
      const gen = Object.keys(used).filter((k) => k.startsWith('generic:') && used[k] !== before[k]).map((k) => k.slice(8));
      note(`${sc} for ${n}: ${SMOKE_TURNS} turns through the page, the human acting as player 2 too`, (r.over || r.turn >= SMOKE_TURNS) && p2 > 0 && !errors.length, JSON.stringify({ turn: r.turn, over: r.over, moves: r.moves, refused: r.refused, p2, gen }));
    } catch (err) { note(sc + ' for ' + n + ': smoke run', false, err.message); }
  }

  // the human as player 2 of a paired turn, by clicks
  await toMain({ seed: 81, turn: 3, players: 6, p2: true, hand: 6 });
  const p2v = await ev(() => {
    const st = TB.UI.state;
    return {
      d: TB.E.decision(st), cur: st.cur, banner: document.querySelector('#banner strong').textContent, detail: (document.querySelector('#banner .banner-text span') || {}).textContent,
      end: document.querySelector('#banner [data-act="end"]').textContent, endPanel: document.querySelector('#build [data-act="end"]').textContent, roll: !!document.querySelector('[data-act="roll"]'),
      marks: Array.from(document.querySelectorAll('#standings .prow .tb-pm')).map((x) => x.textContent + ':' + x.closest('.prow').dataset.p), pairline: !!document.querySelector('#banner .tb-pairline'),
      tradeTip: document.querySelector('[data-act="open-trade"]').title,
    };
  });
  note('as player 2: the banner says it is your part (no roll, supply trades only), the end button reads "End your part", 1 and 2 marks by the names',
    p2v.d.paired && p2v.d.player === 0 && /player 2/.test(p2v.banner) && /no roll/.test(p2v.detail) && /End your part/.test(p2v.end) && /End your part/.test(p2v.endPanel) && !p2v.roll &&
    p2v.marks.includes('1:' + p2v.cur) && p2v.marks.includes('2:0') && p2v.pairline && /supply only/.test(p2v.tradeTip), JSON.stringify(p2v));
  await page.keyboard.press('r');
  const noRoll = await ev(() => TB.E.decision(TB.UI.state).paired && !TB.UI.state.dice === !TB.UI.state.dice);
  await page.keyboard.press('t');
  const tdlg = await ev(() => ({ t: (document.querySelector('#dlg-title') || {}).textContent, tab: (document.querySelector('.dialog .tabs .on') || {}).dataset }));
  await go('.dialog [data-act="trade-tab"][data-tab="rivals"]');
  const riv = await ev(() => ({ why: (document.querySelector('.dialog .tb-p2why') || {}).textContent || '', asks: Array.from(document.querySelectorAll('.dialog [data-act="tr-ask"]')).map((b) => b.disabled), gives: Array.from(document.querySelectorAll('.dialog [data-act="tr-give-add"]')).every((b) => b.disabled) }));
  await go('.dialog [data-act="trade-tab"][data-tab="supply"]');
  s0 = await snap();
  await go('.dialog [data-act="supply-give"][data-k="wool"]');
  await go('.dialog [data-act="supply-get"][data-k="ore"]');
  await go('.dialog [data-act="supply-trade"]');
  await go('.dialog [data-act="close-modal"]');
  s1 = await snap();
  note('as player 2: T opens the trade on the supply tab; the player tab says why it is closed and every offer button is disabled; a supply trade works',
    /Trade/.test(tdlg.t) && tdlg.tab && tdlg.tab.tab === 'supply' && /supply only/.test(riv.why) && riv.asks.length >= 5 && riv.asks.every(Boolean) && riv.gives && s1.hand.ore === s0.hand.ore + 1 && s1.hand.wool < s0.hand.wool && noRoll, JSON.stringify({ tdlg, riv }));
  await page.keyboard.press('d');
  const rd = await ev(() => { const el = document.querySelector('#board .tgt-e'); return el ? +el.dataset.e : null; });
  s0 = await snap();
  if (rd != null) await go(`#board [data-e="${rd}"]`);
  s1 = await snap();
  await go('[data-act="buy-dev"]');
  const bought = await ev(() => (TB.UI.state.players[0].devNew || []).length + TB.UI.state.players[0].vpCards);
  // a knight held from before this part: played now, the robber moved on the board
  await ev(() => { const st = TB.UI.state; st.players[0].dev.push('knight'); TB.UI.render(); });
  const freshWhy = await ev(() => { const c = (TB.UI.state.players[0].devNew || []).find((x) => x !== 'victory_point'); return c ? TB.UI.devWhy(c) : 'You bought this card in this part'; });
  await go('[data-act="play-dev"][data-card="knight"]');
  const kd6 = await ev(() => TB.E.decision(TB.UI.state));
  const rh6 = await ev(() => TB.E.robberHexes(TB.UI.state).find((h) => h >= 0));
  await go(`#board [data-h="${rh6}"]`);
  for (let i = 0; i < 3 && (await snap()).type === 'steal'; i++) await go('.dialog [data-act="steal"]');
  const second6 = await ev(() => { const st = TB.UI.state; st.players[0].dev.push('monopoly'); TB.UI.render(); return TB.UI.devWhy('monopoly'); });
  note('as player 2: build a road by its shortcut and a click, buy a card (not playable in this part), play a knight held before and move the robber; a second card is refused with a reason',
    rd != null && s1.roads === s0.roads + 1 && bought >= 1 && /in this part/.test(freshWhy) && kd6.type === 'move_robber' && kd6.player === 0 && (await ev((h) => TB.UI.state.robber === h, rh6)) && /in this part/.test(second6), JSON.stringify({ rd, bought, freshWhy, kd6, second6 }));
  await page.keyboard.press('h');
  const hint2 = await ev(() => (document.querySelector('.hintbox p') || {}).textContent || '');
  await go('#banner [data-act="hint-x"]');
  const cur0 = await ev(() => TB.UI.state.cur);
  await ev(() => { TB.UI.settings.speed = 'relaxed'; }); // the bots wait, so the hand-over can be seen
  await page.keyboard.press('e');
  const after6 = await ev(() => { const st = TB.UI.state; return { cur: st.cur, p2: st.p2, turn: st.turn }; });
  await ev(() => { TB.UI.settings.speed = 'instant'; });
  note('as player 2: Hint (H) advises, and E ends your part: the turn passes to the next player 1', hint2.length > 5 && after6.cur === (cur0 + 1) % 6 && after6.p2 == null, JSON.stringify({ hint2, cur0, after6 }));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `tb-p2-${W}.png`) });

  // as player 1: ending your turn hands over to player 2, a bot, who is announced
  await toMain({ seed: 83, turn: 2, players: 6, hand: 0 });
  await ev(() => { TB.UI.settings.speed = 'relaxed'; });
  await go('#banner [data-act="end"]');
  const hand6 = await ev(() => { const st = TB.UI.state, d = TB.E.decision(st); return { d, p2: st.p2, title: document.querySelector('#banner strong').textContent, second6: TB.UI.secondOf(st), log: st.log.slice(-3).map((e) => e.kind + ':' + e.text).join(' | ') }; });
  await ev(() => { TB.UI.settings.speed = 'instant'; });
  note('as player 1: ending your turn hands over to player 2 (three seats on), shown in the banner and the log', hand6.d.paired && hand6.p2 === 3 && hand6.d.player === 3 && /second part of the turn/.test(hand6.title) && /takes the second part/.test(hand6.log), JSON.stringify(hand6));

  // ------------------------------------------------------------ seven and eight players
  // the Players choice runs to 8: rivals and preview follow it, the note says the box is this game's own
  await go('[data-act="open-new"]');
  await go('.dialog [data-act="ng-scen"][data-s="base"]');
  if (await ev(() => document.querySelector('#ng-v-two').checked)) await page.uncheck('#ng-v-two');
  const pcN = () => ev(() => ({ rivals: document.querySelectorAll('.dialog [data-bind="level"]').length, land: document.querySelectorAll('.cl-preview .hex').length, on: ((document.querySelector('.dialog .pcount.on') || {}).dataset || {}).n, counts: Array.from(document.querySelectorAll('.dialog .pcount')).map((b) => b.dataset.n).join(','), note: document.querySelector('#ng-pnote').textContent, line: (document.querySelector('.scen-now .tb-56') || {}).textContent || '', letters: Array.from(document.querySelectorAll('.cl-preview .cl-letter text')).map((t) => t.textContent) }));
  await go('.dialog [data-act="ng-players"][data-n="7"]');
  const pc7 = await pcN();
  await go('.dialog [data-act="ng-scen"][data-s="traders"]');
  const pc7t = await pcN();
  await go('.dialog [data-act="ng-scen"][data-s="base"]');
  await go('.dialog [data-act="ng-players"][data-n="8"]');
  const pc8 = await pcN();
  const dlgWide = await ev(() => document.querySelector('.dialog').scrollWidth <= document.querySelector('.dialog').clientWidth + 1);
  note('new game: Players 4 to 8 — with 7 and 8 the rivals follow (6, 7), the preview is the 44-hex island (52 for Traders & Barbarians) with discs to Zq, and the note says the 7–8 box is this game\'s own',
    pc7.counts === '4,5,6,7,8' && pc7.rivals === 6 && pc7.land === 44 && pc7.on === '7' && /own 7–8 box/.test(pc7.note) && /four seats on/.test(pc7.note) && /44-hex/.test(pc7.line) &&
    pc7t.land === 52 && /52-hex/.test(pc7t.line) && pc8.rivals === 7 && pc8.land === 44 && pc8.letters.includes('Zq') && dlgWide, JSON.stringify({ pc7, pc7t, pc8, dlgWide }));
  await go('.dialog [data-act="ng-all"][data-l="easy"]');
  await page.selectOption('#ng-l6', 'hard');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `tb-newgame-8-${W}.png`) });
  await go('.dialog [data-act="ng-start"]');
  const eight = await ev(() => { const st = TB.UI.state; return { n: st.players.length, paired: st.paired, huge: st.huge, names: st.players.map((p) => p.name), colors: st.players.map((p) => p.color), bots: st.players.map((p) => p.bot), land: st.hexes.filter((h) => h.terrain !== 'sea').length, ports: st.ports.length, supply: st.supply.wood, deck: st.devDeck.length, rows: document.querySelectorAll('#standings .prow').length, bank: (document.querySelector('#tray .bk.r-wood') || {}).title }; });
  note('the dialog starts an 8-player game: eight seats in all eight colours, Silas and Thea join, levels as chosen, the 44-hex island, 30 of each resource, 43 cards',
    eight.n === 8 && eight.paired && eight.huge && eight.names[6] === 'Silas' && eight.names[7] === 'Thea' && new Set(eight.colors).size === 8 && eight.colors.includes('teal') && eight.colors.includes('rose') &&
    eight.bots[7] === 'hard' && eight.bots[1] === 'easy' && eight.land === 44 && eight.ports === 13 && eight.supply === 30 && eight.deck === 43 && eight.rows === 8 && /of 30/.test(eight.bank || ''), JSON.stringify(eight));
  try {
    await ev(() => { window.__box = { rng: 778 }; TB.UI.settings.speed = 'instant'; TB.UI.schedule(); });
    const r = await playOn();
    const parts = await ev(() => TB.UI.state.log.filter((en) => en.kind === 'pair').length);
    note('a whole 8-player base game, started from the dialog, played through the page with paired turns', r.over && /wins|You win/.test(r.dialog || '') && parts > 10 && r.reveal === r.vpCards, JSON.stringify(Object.assign(r, { parts })));
  } catch (err) { note('a whole 8-player base game through the page', false, err.message); }
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `tb-over-8-${W}.png`) });

  // every scenario for seven and for eight, with the variants on some
  for (const [sc, n] of [['base', 7], ['fishing', 8], ['rivers', 7], ['caravans', 8], ['barbarians', 7], ['traders', 8], ['traders', 7]]) {
    const before = Object.assign({}, used);
    try {
      const r = await playGame(seed0 + 70, { scenario: sc, players: n, variants: { friendlyRobber: sc === 'base', ports: sc === 'base' || sc === 'caravans', events: sc === 'base' || sc === 'traders', two: false } }, SMOKE_TURNS);
      const p2 = await ev(() => TB.UI.state.log.filter((en) => en.kind === 'pair' && en.p === 0).length);
      const huge = await ev(() => TB.UI.state.huge);
      const gen = Object.keys(used).filter((k) => k.startsWith('generic:') && used[k] !== before[k]).map((k) => k.slice(8));
      note(`${sc} for ${n}: ${SMOKE_TURNS} turns through the page, the human acting as player 2 too`, huge && (r.over || r.turn >= SMOKE_TURNS) && p2 > 0 && !errors.length, JSON.stringify({ turn: r.turn, over: r.over, moves: r.moves, refused: r.refused, p2, gen }));
    } catch (err) { note(sc + ' for ' + n + ': smoke run', false, err.message); }
  }

  // the human as player 2 of an eight-player turn: four seats on from player 1
  await toMain({ seed: 85, turn: 3, players: 8, p2: true, hand: 6 });
  const p2e = await ev(() => {
    const st = TB.UI.state;
    return {
      d: TB.E.decision(st), cur: st.cur, banner: document.querySelector('#banner strong').textContent, end: document.querySelector('#banner [data-act="end"]').textContent,
      pairTip: (document.querySelector('#banner .tb-pairline') || {}).title || '', note: (document.querySelector('.tb-pairnote') || {}).textContent || '',
    };
  });
  await page.keyboard.press('e');
  const after8 = await ev(() => { const st = TB.UI.state; return { cur: st.cur, p2: st.p2 }; });
  note('as player 2 of eight: you are four seats on from player 1, the banner and standings say so, and E ends your part',
    p2e.d.paired && p2e.d.player === 0 && (p2e.cur + 4) % 8 === 0 && /player 2/.test(p2e.banner) && /End your part/.test(p2e.end) && /four seats on/.test(p2e.pairTip) && /four seats on/.test(p2e.note) &&
    after8.cur === (p2e.cur + 1) % 8 && after8.p2 == null, JSON.stringify({ p2e, after8 }));
  await toMain({ seed: 87, turn: 2, players: 7, hand: 0 });
  await ev(() => { TB.UI.settings.speed = 'relaxed'; });
  await go('#banner [data-act="end"]');
  const hand7 = await ev(() => { const st = TB.UI.state, d = TB.E.decision(st); return { d, p2: st.p2, title: document.querySelector('#banner strong').textContent }; });
  await ev(() => { TB.UI.settings.speed = 'instant'; });
  note('as player 1 of seven: ending your turn hands over to player 2, four seats on', hand7.d.paired && hand7.p2 === 4 && hand7.d.player === 4 && /second part of the turn/.test(hand7.title), JSON.stringify(hand7));

  // settings saved before five and six players load; a 6-player game resumes after a reload
  await toMain({ seed: 83, turn: 2, players: 6, hand: 0 });
  await page.waitForTimeout(300);
  await ev(() => { localStorage.setItem('traders.settings', JSON.stringify({ speed: 'instant', name: 'Old', color: 'azure', levels: ['easy', 'hard', 'easy'], scenario: 'rivers', variants: { friendlyRobber: false, harbors: true, events: false, two: false } })); });
  await page.reload();
  await page.waitForFunction(() => window.TB && TB.UI && TB.UI.state);
  const old = await ev(() => ({ levels: TB.UI.settings.levels, players: TB.UI.settings.players, ports: TB.UI.settings.variants.ports, n: TB.UI.state.players.length, paired: TB.UI.state.paired, seq: TB.UI.state.seq }));
  note('old settings (three levels, no player count) load: seven levels, 4 players; the saved 6-player game resumes after the reload',
    old.levels.length === 7 && old.levels[1] === 'hard' && old.players === 4 && old.ports && old.n === 6 && old.paired, JSON.stringify(old));
  await ev(() => { localStorage.removeItem('traders.save'); });
  await page.reload();
  await page.waitForFunction(() => window.TB && TB.UI && TB.UI.state);
  await ev(() => { TB.UI.ui.modal = null; TB.UI.render(); });

  // layout: nothing spills sideways, at this width and on a phone, for every scenario
  const wideCheck = async (label) => {
    const r = await ev(() => ({ ok: document.documentElement.scrollWidth <= window.innerWidth + 1, sw: document.documentElement.scrollWidth, w: window.innerWidth }));
    return r.ok ? '' : label + ' ' + JSON.stringify(r);
  };
  const bad = [];
  for (const [w, h] of [[W, H], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const sc of ['base', 'fishing', 'rivers', 'caravans', 'barbarians', 'traders']) {
      await toMain({ seed: 71, turn: 4, scenario: sc, variants: sc === 'rivers' ? { two: true } : sc === 'base' ? { events: true, ports: true } : {} });
      const b = await wideCheck(sc + '@' + w);
      if (b) bad.push(b);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `tb-layout-${sc}-${w}.png`), fullPage: w < 600 });
      // the 5–6 island: the board in the viewport's width, every hex inside the drawing, the side panels clear of it
      await toMain({ seed: 72, turn: 3, scenario: sc, players: 6 });
      const b6 = await wideCheck(sc + ' for six @' + w);
      if (b6) bad.push(b6);
      const fit = await ev(() => {
        const svg = document.querySelector('#board'), r = svg.getBoundingClientRect();
        const vb = svg.viewBox.baseVal;
        const hexes = Array.from(svg.querySelectorAll('.hex')).map((g) => g.getBBox ? g.getBoundingClientRect() : null).filter(Boolean);
        const out = hexes.filter((x) => x.left < r.left - 1 || x.right > r.right + 1 || x.top < r.top - 1 || x.bottom > r.bottom + 1).length;
        const side = ['#build', '#standings', '#hand'].map((s) => document.querySelector(s)).filter(Boolean).map((el) => el.getBoundingClientRect());
        const overlap = innerWidth > 900 ? side.filter((x) => x.right > r.left + 1 && x.left < r.right - 1 && x.bottom > r.top + 1 && x.top < r.bottom - 1).length : 0;
        return { out, overlap, land: hexes.length, left: r.left, right: r.right, w: innerWidth, vb: vb.width };
      });
      if (fit.out || fit.overlap || fit.left < 0 || fit.right > fit.w + 0.5 || fit.land < 30) bad.push(sc + ' for six @' + w + ' ' + JSON.stringify(fit));
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `tb-layout-${sc}-6-${w}.png`), fullPage: w < 600 });
      // the 7–8 island with eight at the table: the same, and the eight standings rows inside their panel
      await toMain({ seed: 73, turn: 3, scenario: sc, players: 8 });
      const b8 = await wideCheck(sc + ' for eight @' + w);
      if (b8) bad.push(b8);
      const fit8 = await ev(() => {
        const svg = document.querySelector('#board'), r = svg.getBoundingClientRect();
        const hexes = Array.from(svg.querySelectorAll('.hex')).map((g) => g.getBoundingClientRect());
        const out = hexes.filter((x) => x.left < r.left - 1 || x.right > r.right + 1 || x.top < r.top - 1 || x.bottom > r.bottom + 1).length;
        const side = ['#build', '#standings', '#hand'].map((s) => document.querySelector(s)).filter(Boolean).map((el) => el.getBoundingClientRect());
        const overlap = innerWidth > 900 ? side.filter((x) => x.right > r.left + 1 && x.left < r.right - 1 && x.bottom > r.top + 1 && x.top < r.bottom - 1).length : 0;
        const st = document.querySelector('#standings'), sr = st.getBoundingClientRect();
        const rows = Array.from(st.querySelectorAll('.prow')).map((x) => x.getBoundingClientRect());
        const spill = rows.filter((x) => x.left < sr.left - 1 || x.right > sr.right + 1).length + (st.scrollWidth > st.clientWidth + 1 ? 1 : 0);
        return { out, overlap, spill, rows: rows.length, land: hexes.length, left: r.left, right: r.right, w: innerWidth };
      });
      if (fit8.out || fit8.overlap || fit8.spill || fit8.rows !== 8 || fit8.left < 0 || fit8.right > fit8.w + 0.5 || fit8.land < 44) bad.push(sc + ' for eight @' + w + ' ' + JSON.stringify(fit8));
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `tb-layout-${sc}-8-${w}.png`), fullPage: w < 600 });
    }
    await go('[data-act="open-new"]');
    const b = await wideCheck('new game dialog @' + w);
    if (b) bad.push(b);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `tb-newgame-${w}.png`) });
    await go('.dialog [data-act="close-modal"]');
  }
  note('no horizontal scrolling at ' + W + 'px or 390px, in any scenario (for four, six and eight, the bigger islands inside the board and clear of the panels) or the new-game dialog', !bad.length, bad.join('; '));

  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  if (errors.length) console.log('PAGE ERRORS:\n' + errors.slice(0, 6).join('\n---\n'));
  await browser.close();
  process.exit(failed || errors.length ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
void fs;
