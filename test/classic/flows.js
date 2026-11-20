// Oakhaven UI test: plays whole games on the real page (classic.html) in headless Chromium, making every
// one of the human's moves through the same clicks a person would use (board targets, banner and panel
// buttons, dialogs), then checks the individual flows one by one: the roll-off, each development card,
// robber and stealing, discards, bank trades, offers to everyone with the replies, choosing among several
// acceptances, a rival's offer to you (accept or decline: there are no counter-offers), strict turn order,
// the game-over sheet, the new-game dialog, rules, autosave.
// Usage: node test/classic/flows.js [games] [seed] [width] [height]
const path = require('path');
const { chromium } = require('playwright');
const games = parseInt(process.argv[2] || '2', 10);
const seed0 = parseInt(process.argv[3] || '7', 10);
const W = parseInt(process.argv[4] || '1360', 10), H = parseInt(process.argv[5] || '900', 10);
const PAGE = 'file://' + path.join(__dirname, '..', '..', 'classic.html');

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message + '\n' + (e.stack || '')));
  await page.goto(PAGE);
  await page.waitForFunction(() => window.CL && CL.UI && CL.UI.state);

  const results = [];
  const note = (name, ok, extra) => { results.push({ name, ok }); console.log((ok ? '  ok  ' : 'FAIL  ') + name + (extra ? '  (' + extra + ')' : '')); };
  const ev = (fn, arg) => page.evaluate(fn, arg);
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
      const why = await ev(() => { const st = CL.UI.state, d = CL.E.decision(st); return JSON.stringify({ d, mode: CL.UI.ui.mode, modal: CL.UI.ui.modal && CL.UI.ui.modal.type, dlg: (document.querySelector('#dlg-title') || {}).textContent, hand: st.players[0].hand }); });
      throw new Error('could not click ' + sel + ' ' + why);
    }
  };
  const has = (sel) => ev((s) => !!document.querySelector(s), sel);
  const title = () => ev(() => (document.querySelector('#dlg-title') || {}).textContent || '');
  // a build button toggles its mode: press it only when that mode is not already on
  const modeOn = async (m) => { if ((await ev(() => CL.UI.ui.mode && CL.UI.ui.mode.type)) !== m) await go(`[data-act="mode"][data-mode="${m}"]`); };

  // ------------------------------------------------------------ first visit
  const first = await ev(() => ({
    title: document.querySelector('#dlg-title') && document.querySelector('#dlg-title').textContent,
    modes: document.querySelectorAll('[data-act="ng-nums"]').length, letters: document.querySelectorAll('.cl-preview .cl-letter').length,
    menu: !!document.querySelector('a.menu-link[href="index.html"]'), online: Array.from(document.querySelectorAll('[data-act="open-online"]')).some((el) => el.getClientRects().length > 0),
    brand: document.querySelector('.brand h1').textContent,
  }));
  note('first visit opens the welcome dialog: spiral/random discs, lettered preview, a Menu link, no online play from a file', /Welcome to Oakhaven/.test(first.title) && first.modes === 2 && first.letters === 18 && first.menu && !first.online && first.brand === 'Oakhaven', JSON.stringify(first));

  // the human's policy: mostly what the hint advises, otherwise a weighted pick among legal moves
  const choose = () => ev(() => {
    const st = CL.UI.state, E = CL.E, d = E.decision(st);
    const box = (window.__box = window.__box || { rng: 4242 });
    const r = () => BH.rand(box);
    if (CL.Bots && CL.Bots.hint && r() < 0.75) {
      try {
        const h = CL.Bots.hint(st, 0);
        const a = h && h.action;
        if (a && E.tryApply(E.clone(st), a).ok) return a;
      } catch (err) { /* fall through */ }
    }
    if (d.type === 'discard') return { t: 'discard', cards: E.sampleCards(st.players[0].hand, d.count, box) };
    const list = E.actions(st);
    if (d.type === 'main') {
      const Wt = { build_city: 60, build_settlement: 60, buy_dev: 8, build_road: 6, play: 6, bank_trade: 1.2, end_turn: 3 };
      const pl = st.players[0];
      // now and then offer a trade: 1 of my most plentiful for 1 I lack, to one rival or everyone
      if (E.canTrade(st, 0) && r() < 0.05) {
        const most = CL.RES.slice().sort((a, b) => pl.hand[b] - pl.hand[a])[0];
        const lack = CL.RES.find((k) => !pl.hand[k] && k !== most);
        if (pl.hand[most] > 0 && lack) return { t: 'offer_trade', to: r() < 0.5 ? 'all' : 1 + Math.floor(r() * 3), give: { [most]: 1 }, get: { [lack]: 1 } };
      }
      let tot = 0;
      for (const a of list) tot += Wt[a.t] || 1;
      let x = r() * tot;
      for (const a of list) { x -= Wt[a.t] || 1; if (x <= 0) return a; }
      return { t: 'end_turn' };
    }
    if (d.type === 'free_road' && list.length > 1) return list[Math.floor(r() * (list.length - 1))];
    // E.actions lists both answers to an offer: only one the human can afford is a real choice
    const pays = () => Object.keys(d.get || {}).every((k) => st.players[0].hand[k] >= d.get[k]);
    const ok = list.filter((a) => d.type !== 'trade_response' || (!a.accept || pays()));
    return ok[Math.floor(r() * ok.length)];
  });

  const pickCards = async (cards) => { for (const k of Object.keys(cards)) for (let i = 0; i < cards[k]; i++) await go(`.dialog [data-act="pick-add"][data-k="${k}"]`); };
  async function doUI(a) {
    const key = a.t + (a.card ? ':' + a.card : '') + (a.t === 'offer_trade' ? ':' + (a.to === 'all' || Array.isArray(a.to) ? 'all' : 'one') : '');
    used[key] = (used[key] || 0) + 1;
    // the trade dialog stays open after an offer: close it before doing anything else
    if (a.t !== 'choose_trade' && (await ev(() => !!CL.UI.ui.modal && CL.UI.ui.modal.type === 'trade' && CL.E.decision(CL.UI.state).type === 'main'))) await go('.dialog [data-act="close-modal"]');
    switch (a.t) {
      case 'place_building': return go(`#board [data-v="${a.v}"]`);
      case 'place_road': return go(`#board [data-e="${a.e}"]`);
      case 'roll': return go('#banner [data-act="roll"]');
      case 'end_turn': return go('#banner [data-act="end"]');
      case 'skip': return go('#banner [data-act="skip"]');
      case 'build_road': await modeOn('road'); return go(`#board [data-e="${a.e}"]`);
      case 'build_settlement': await modeOn('settlement'); return go(`#board [data-v="${a.v}"]`);
      case 'build_city': await modeOn('city'); return go(`#board [data-v="${a.v}"]`);
      case 'buy_dev': return go('[data-act="buy-dev"]');
      case 'play':
        await go(`[data-act="play-dev"][data-card="${a.card}"]`);
        if (a.card === 'year_of_plenty') { const c = {}; for (const k of a.res) c[k] = (c[k] || 0) + 1; await pickCards(c); return go('[data-act="dev-yop"]'); }
        if (a.card === 'monopoly') return go(`[data-act="dev-mono"][data-k="${a.res}"]`);
        return true;
      case 'move_robber': return go(`#board [data-h="${a.hex}"]`);
      case 'steal': return go(`.dialog [data-act="steal"][data-p="${a.target}"]`);
      case 'discard': await pickCards(a.cards); return go('[data-act="submit-discard"]');
      case 'respond': return go(`.dialog [data-act="respond"][data-ok="${a.accept ? 1 : 0}"]`);
      case 'choose_trade': return go(`.dialog [data-act="choose-trade"][data-i="${a.pick}"]`);
      case 'bank_trade':
        await go('[data-act="open-trade"]');
        await go('.dialog [data-act="trade-tab"][data-tab="bank"]');
        await go(`.dialog [data-act="bank-give"][data-k="${a.give}"]`);
        await go(`.dialog [data-act="bank-get"][data-k="${a.get}"]`);
        await go('.dialog [data-act="bank-trade"]');
        return go('.dialog [data-act="close-modal"]');
      case 'offer_trade': {
        await go('[data-act="open-trade"]');
        await go('.dialog [data-act="trade-tab"][data-tab="rivals"]');
        for (const k in a.give) for (let i = 0; i < a.give[k]; i++) await go(`.dialog [data-act="tr-give-add"][data-k="${k}"]`);
        for (const k in a.get) for (let i = 0; i < a.get[k]; i++) await go(`.dialog [data-act="tr-want-add"][data-k="${k}"]`);
        const to = a.to === 'all' || (Array.isArray(a.to) && a.to.length > 1) ? 'all' : Array.isArray(a.to) ? a.to[0] : a.to;
        await go(`.dialog [data-act="tr-ask"][data-p="${to}"]`);
        // either the answers are in (and the dialog shows them) or you now choose among them
        if (await ev(() => CL.E.decision(CL.UI.state).type === 'main')) return go('.dialog [data-act="close-modal"]');
        return true;
      }
    }
    throw new Error('no UI for ' + a.t);
  }

  // waits for the bots (running at "instant" pace) until the human has something to do
  const waitMine = () => page.waitForFunction(() => {
    const st = CL.UI.state;
    return st.phase === 'over' || CL.E.decision(st).player === 0;
  }, null, { timeout: 30000 });

  async function playGame(seed, opts) {
    await ev(([seed, opts]) => {
      const U = CL.UI;
      U.ui.modal = null;
      Object.assign(U.settings, { speed: 'instant', levels: ['hard', 'medium', 'easy'], numberMode: 'spiral', strictPhases: false, target: 10 }, opts);
      window.__box = { rng: seed };
      U.newGame(seed);
    }, [seed, opts || {}]);
    let moves = 0, refused = 0;
    for (let i = 0; i < 5000; i++) {
      await waitMine();
      const s = await ev(() => { const st = CL.UI.state; return { over: st.phase === 'over', seq: st.seq }; });
      if (s.over) break;
      const a = await choose();
      await doUI(a);
      moves++;
      const after = await ev(() => CL.UI.state.seq);
      if (after === s.seq) {
        refused++;
        if (refused > 30) throw new Error('moves keep failing: ' + JSON.stringify(a));
        await ev(() => { CL.UI.ui.modal = null; CL.UI.ui.mode = null; CL.UI.render(); });
      }
    }
    return ev(() => {
      const st = CL.UI.state;
      return { over: st.phase === 'over', winner: st.winner, turn: st.turn, vp: st.players.map((p) => CL.E.vp(st, p.id)), dialog: document.querySelector('#dlg-title') && document.querySelector('#dlg-title').textContent, reveal: document.querySelectorAll('.vpreveal .tag').length, vpCards: st.players.reduce((n, p) => n + p.vpCards, 0) };
    }).then((r) => Object.assign(r, { moves }));
  }

  for (let g = 0; g < games; g++) {
    const opts = [{}, { numberMode: 'random' }, { strictPhases: true }][g % 3];
    try {
      const r = await playGame(seed0 + g, opts);
      note(`a whole game (${JSON.stringify(opts)}) played through the page, the human by clicks; the final sheet reveals every VP card`, r.over && /wins|You win/.test(r.dialog || '') && r.reveal === r.vpCards, JSON.stringify(r));
    } catch (err) {
      note('a whole game played through the page', false, err.message);
    }
    if (errors.length) break;
  }
  if (games >= 2) {
    note('the human used every kind of move', ['place_building', 'place_road', 'roll', 'end_turn', 'build_road', 'build_settlement', 'build_city', 'buy_dev', 'move_robber']
      .every((k) => used[k]), JSON.stringify(used));
  }
  note('board targets were clickable without forcing', forced === 0, 'forced ' + forced);

  // ------------------------------------------------------------ individual flows
  // a fresh game, fast-forwarded to the human's decision `stop` (default main) with a stocked hand
  const toMain = (opts) => ev((opts) => {
    const U = CL.UI, E = CL.E;
    U.ui.modal = null;
    Object.assign(U.settings, { speed: 'instant', strictPhases: !!opts.strict, numberMode: 'spiral', target: 10 });
    U.newGame(opts.seed || 99);
    clearTimeout(U.ui.timer);
    const st = U.state, box = { rng: 5 };
    let n = 0;
    while (n++ < 3000) {
      const d = E.decision(st);
      if (d.player === 0 && d.type === (opts.stop || 'main') && st.turn >= (opts.turn || 1)) break;
      let a = d.type === 'main' ? { t: 'end_turn' } : E.randomAction(st, box);
      if (a.t === 'offer_trade') a = d.type === 'main' ? { t: 'end_turn' } : { t: 'respond', accept: false };
      E.apply(st, a);
    }
    const me = st.players[0];
    for (const k of CL.RES) { const want = (opts.hand == null ? 4 : opts.hand) - me.hand[k]; const m = Math.max(0, Math.min(want, st.bank[k])); st.bank[k] -= m; me.hand[k] += m; }
    U.ui.logN = st.seq; U.ui.mode = null; U.ui.trade = null; U.render();
    return E.decision(st).type;
  }, opts);
  const give = (cards, fresh) => ev(([cards, fresh]) => {
    const st = CL.UI.state, me = st.players[0];
    for (const c of cards) { const i = st.devDeck.indexOf(c); if (i >= 0) st.devDeck.splice(i, 1); if (c === 'victory_point') me.vpCards++; else (fresh ? me.devNew : me.dev).push(c); }
    CL.UI.render();
  }, [cards, fresh]);
  const snap = () => ev(() => {
    const st = CL.UI.state, d = CL.E.decision(st);
    return { seq: st.seq, type: d.type, mine: d.player === 0, hand: Object.assign({}, st.players[0].hand), knights: st.players[0].knights, flags: st.flags, robber: st.robber, roads: st.roads.filter((x) => x === 0).length, modal: (document.querySelector('#dlg-title') || {}).textContent || '' };
  });
  const sum = (h) => CL_sum(h);

  // the roll-off for turn order, shown on the banner while setting up; the standings list the players in that order
  await ev(() => { CL.UI.ui.modal = null; CL.UI.settings.speed = 'relaxed'; CL.UI.newGame(4321); });
  const ro = await ev(() => {
    const st = CL.UI.state;
    return {
      text: (document.querySelector('.rolloff') || {}).textContent || '', rolls: st.startRolls.length, order: st.order.slice(),
      names: st.order.map((p) => st.players[p].name), setup: st.setup.order.slice(0, 4),
      rows: Array.from(document.querySelectorAll('#standings .prow')).map((el) => +el.dataset.p),
      log: st.log.some((en) => /^Turn order: /.test(en.text)),
    };
  });
  note('the roll for turn order is shown on the banner (and in the log), highest roller first',
    ro.rolls >= 4 && /Roll for turn order/.test(ro.text) && ro.text.includes('Highest goes first: ' + ro.names.join(', ') + '.') && ro.log, ro.text);
  note('the rolled order is the order of play, and the standings list the players in it',
    JSON.stringify(ro.setup) === JSON.stringify(ro.order) && JSON.stringify(ro.rows) === JSON.stringify(ro.order) && ro.order.slice().sort().join() === '0,1,2,3', JSON.stringify([ro.order, ro.rows]));

  // build each piece with the cost card and the board
  await toMain({ seed: 21, turn: 2, hand: 6 });
  const pc0 = await ev(() => CL.E.pieces(CL.UI.state, 0));
  await modeOn('road');
  let e1 = await ev(() => { const el = document.querySelector('#board .tgt-e'); return el && +el.dataset.e; });
  await go(`#board [data-e="${e1}"]`);
  // a second road, then a settlement if a corner opened up
  for (let i = 0; i < 3 && !(await ev(() => CL.E.settlementSpots(CL.UI.state, 0).length)); i++) {
    await modeOn('road');
    e1 = await ev(() => { const el = document.querySelector('#board .tgt-e'); return el && +el.dataset.e; });
    await go(`#board [data-e="${e1}"]`);
  }
  const canSettle = await ev(() => CL.E.settlementSpots(CL.UI.state, 0).length > 0);
  if (canSettle) {
    await ev(() => { const st = CL.UI.state, me = st.players[0]; for (const k of CL.RES) if (me.hand[k] < 2) { me.hand[k] += 2; st.bank[k] -= 2; } CL.UI.render(); });
    await modeOn('settlement');
    const v = await ev(() => { const el = document.querySelector('#board .tgt-v'); return el && +el.dataset.v; });
    await go(`#board [data-v="${v}"]`);
  }
  await ev(() => { const st = CL.UI.state, me = st.players[0]; me.hand.ore += 3; me.hand.wheat += 2; st.bank.ore -= 3; st.bank.wheat -= 2; CL.UI.render(); });
  await page.keyboard.press('c'); // C: the city button
  const vc = await ev(() => { const el = document.querySelector('#board .tgt-v.over'); return el && +el.dataset.v; });
  await go(`#board [data-v="${vc}"]`);
  const pc1 = await ev(() => CL.E.pieces(CL.UI.state, 0));
  const lbl = await ev(() => document.querySelector('[data-mode="road"] em').textContent);
  note('build a road, a settlement and a city from the cost card; pieces left count down (15/5/4)',
    pc1.roads < pc0.roads && (!canSettle || pc1.settlements <= pc0.settlements) && pc1.cities === pc0.cities - 1 && lbl === pc1.roads + '/15', JSON.stringify({ pc0, pc1, lbl, canSettle }));

  // development cards: bought this turn, Year of Plenty, one per turn, a Knight before rolling
  await toMain({});
  await give(['monopoly'], true);
  const why = await ev(() => { const b = document.querySelector('[data-act="play-dev"][data-card="monopoly"]'); return b && b.dataset.why; });
  note('a card bought this turn is marked new and explains why it cannot be played', /bought this card this turn/.test(why || '') && (await has('.dv-monopoly .dv-new')), why);
  await give(['year_of_plenty', 'knight', 'road_building', 'victory_point']);
  const vpc = await ev(() => Array.from(document.querySelectorAll('.dv-victory_point strong')).map((x) => x.textContent));
  note('a Victory Point card shows face up to you with its building name, hidden from the others', vpc.length === 1 && (await ev((n) => CL.VP_NAMES.includes(n), vpc[0])) && (await ev(() => CL.UI.visibleVP(CL.UI.state, 0) === CL.E.vp(CL.UI.state, 0) && CL.E.publicVp(CL.UI.state, 0) === CL.E.vp(CL.UI.state, 0) - 1)), JSON.stringify(vpc));
  let s0 = await snap();
  await go('[data-act="play-dev"][data-card="year_of_plenty"]');
  await go('.dialog [data-act="pick-add"][data-k="ore"]');
  await go('.dialog [data-act="pick-add"][data-k="ore"]');
  await go('[data-act="dev-yop"]');
  let s1 = await snap();
  note('Year of Plenty: pick two cards from the bank in a dialog', s1.hand.ore === s0.hand.ore + 2, s0.hand.ore + ' -> ' + s1.hand.ore);
  const why2 = await ev(() => { const b = document.querySelector('[data-act="play-dev"][data-card="knight"]'); return b && b.dataset.why; });
  note('only one development card per turn, and the button says so', /already played/.test(why2 || ''), why2);
  await go('#banner [data-act="end"]');
  for (let i = 0; i < 20; i++) {
    await waitMine();
    s0 = await snap();
    if (s0.type === 'preroll') break;
    if (s0.type === 'trade_response') await go('.dialog [data-act="respond"][data-ok="0"]'); // a rival's offer on their turn
    else if (s0.mine) await doUI(await choose());
  }
  if (s0.type === 'preroll') {
    await go('[data-act="play-dev"][data-card="knight"]');
    s1 = await snap();
    const tg = await ev(() => document.querySelectorAll('#board .tgt-h.danger').length);
    note('a Knight before rolling asks to move the robber: every land hex but its own', s1.type === 'move_robber' && tg === 18, 'targets ' + tg);
    const hex = await ev(() => { const st = CL.UI.state; return CL.E.robberHexes(st).find((h) => CL.E.robberVictims(st, 0, h).length) ?? CL.E.robberHexes(st)[0]; });
    await go(`#board [data-h="${hex}"]`);
    let s2 = await snap();
    if (s2.type === 'steal' && s2.mine) { await go('.dialog [data-act="steal"]'); s2 = await snap(); }
    const stole = await ev(() => CL.UI.state.log.slice(-4).some((en) => en.kind === 'steal'));
    note('the robber moves where you click, the knight counts and you rob a neighbour', s2.robber === hex && s2.knights === s0.knights + 1 && s2.type === 'preroll' && stole, JSON.stringify({ robber: s2.robber, hex, k: s2.knights, stole }));
  } else note('a Knight before rolling', false, 'not at preroll: ' + s0.type);

  // keyboard: R rolls
  await page.keyboard.press('r');
  await page.waitForTimeout(50);
  for (let i = 0; i < 20; i++) {
    const s = await snap();
    if (s.type === 'main' && s.mine) break;
    if (!s.mine) { await waitMine(); continue; }
    await doUI(await choose());
  }
  s1 = await snap();
  note('R rolls the dice', s1.type === 'main' && s1.mine, s1.type);

  // the steal dialog when two players sit by the robber
  await ev(() => { const st = CL.UI.state; st.pending.unshift({ type: 'steal', player: 0, options: [1, 2].filter((q) => CL.UI.handSize(st, q) > 0) }); if (st.pending[0].options.length < 1) st.pending.shift(); CL.UI.ui.modalHTML = ''; CL.UI.render(); });
  const stT = await title();
  if (/rob/.test(stT)) {
    const h0 = await ev(() => CL.UI.handSize(CL.UI.state, 0));
    await go('.dialog [data-act="steal"]');
    const h1 = await ev(() => CL.UI.handSize(CL.UI.state, 0));
    note('choose whom to rob in a dialog; you take one card', h1 === h0 + 1, stT);
  } else note('steal dialog', false, 'no dialog: ' + stT);

  // Monopoly
  await give(['monopoly']);
  await ev(() => { const st = CL.UI.state; st.flags.devPlayed = false; for (const q of [1, 2, 3]) { if (st.bank.wool > 0) { st.players[q].hand.wool++; st.bank.wool--; } } CL.UI.render(); });
  const others = await ev(() => [1, 2, 3].reduce((n, q) => n + CL.UI.state.players[q].hand.wool, 0));
  s0 = await snap();
  await doUI({ t: 'play', card: 'monopoly', res: 'wool' });
  s1 = await snap();
  note('Monopoly: name a resource in a dialog and collect every card of it', s1.hand.wool === s0.hand.wool + others && others > 0, s0.hand.wool + ' + ' + others + ' -> ' + s1.hand.wool);

  // Road Building: two free roads
  await toMain({ seed: 31, turn: 3 });
  await give(['road_building']);
  s0 = await snap();
  await go('[data-act="play-dev"][data-card="road_building"]');
  const rbT = await ev(() => document.querySelector('#banner strong').textContent);
  for (let i = 0; i < 2; i++) {
    const t = await ev(() => { const el = document.querySelector('#board .tgt-e'); return el && el.dataset.e; });
    if (t == null) break;
    await go(`#board [data-e="${t}"]`);
  }
  s1 = await snap();
  note('Road Building places two free roads, the banner counting them down', /Road Building/.test(rbT) && s1.roads === s0.roads + 2 && s1.type === 'main' && sum(s1.hand) === sum(s0.hand), rbT);

  // a 7 with a big hand: the discard dialog
  await toMain({ seed: 77, turn: 2, hand: 4 });
  await ev(() => { const st = CL.UI.state; st.pending.unshift({ type: 'discard', player: 0, count: Math.floor(CL.UI.handSize(st, 0) / 2) }); CL.UI.render(); });
  const d7 = await snap();
  const needD = await ev(() => CL.E.decision(CL.UI.state).count);
  const dlg = await title();
  await doUI({ t: 'discard', cards: await ev((n) => CL.E.sampleCards(CL.UI.state.players[0].hand, n, { rng: 3 }), needD) });
  const d8 = await snap();
  note('a 7 with more than 7 cards opens the discard dialog and takes half', /Discard/.test(dlg) && sum(d8.hand) === sum(d7.hand) - needD, dlg + ' ' + sum(d7.hand) + ' -> ' + sum(d8.hand));

  // trade: the bank at your best rate
  await toMain({ seed: 12, turn: 2, hand: 5 });
  const tr0 = await snap();
  await doUI({ t: 'bank_trade', give: 'wood', get: 'ore' });
  const tr1 = await snap();
  note('bank trade through the trade dialog at your best ratio', tr1.hand.wood === tr0.hand.wood - (await ev(() => CL.E.tradeRatio(CL.UI.state, 0, 'wood'))) && tr1.hand.ore === tr0.hand.ore + 1, JSON.stringify([tr0.hand, tr1.hand]));

  // an offer to everyone: every rival's reply is listed (and a choice is offered when needed)
  let replies = null;
  for (let sd = 12; sd < 30 && !replies; sd++) {
    await toMain({ seed: sd, turn: 2, hand: 4 });
    await ev(() => { const st = CL.UI.state, me = st.players[0]; me.hand.wool += 4; st.bank.wool -= 4; me.hand.ore = 0; CL.UI.render(); });
    await go('[data-act="open-trade"]');
    await go('.dialog [data-act="trade-tab"][data-tab="rivals"]');
    for (let i = 0; i < 3; i++) await go('.dialog [data-act="tr-give-add"][data-k="wool"]');
    await go('.dialog [data-act="tr-want-add"][data-k="ore"]');
    const h0 = await ev(() => Object.assign({}, CL.UI.state.players[0].hand));
    await go('.dialog [data-act="tr-ask"][data-p="all"]');
    let t = await title();
    let chose = false;
    if (/Answers/.test(t)) { await go('.dialog [data-act="choose-trade"][data-i="0"]'); chose = true; }
    const msgs = await ev(() => Array.from(document.querySelectorAll('.trade-msgs li')).map((li) => li.className + ': ' + li.textContent));
    const h1 = await ev(() => Object.assign({}, CL.UI.state.players[0].hand));
    const traded = h1.ore === h0.ore + 1 && h1.wool === h0.wool - 3;
    if (msgs.length >= 3 || traded) replies = { msgs, chose, traded, sd };
    await go('.dialog [data-act="close-modal"]');
  }
  note('an offer to everyone lists each rival\'s reply (accept / decline) and the outcome', !!replies && replies.msgs.length >= 1 && (replies.traded || replies.msgs.length >= 3), JSON.stringify(replies));

  // several rivals accept: you choose whom to trade with
  await toMain({ seed: 14, turn: 2, hand: 4 });
  const otherOre = () => ev(() => CL.UI.state.players.map((p) => p.hand.ore));
  await ev(() => {
    const st = CL.UI.state;
    for (const q of [1, 2]) { st.players[q].hand.ore += 2; st.bank.ore -= 2; }
    st.trade = { id: ++st.tradeSeq, from: 0, give: { wool: 1 }, get: { ore: 1 }, to: [1, 2, 3], replies: { 1: 'accept', 2: 'accept', 3: 'decline' } };
    st.pending.unshift({ type: 'trade_choose', player: 0, offer: st.trade.id, options: [
      { player: 1, give: { wool: 1 }, get: { ore: 1 } },
      { player: 2, give: { wool: 1 }, get: { ore: 1 } },
    ] });
    CL.UI.ui.trade = null; CL.UI.ui.modalHTML = ''; CL.UI.render();
  });
  const chT = await title();
  const chUi = await ev(() => ({ n: document.querySelectorAll('.dialog [data-act="choose-trade"]').length, text: document.querySelector('.dialog').textContent }));
  const c0 = await snap(), o0 = await otherOre();
  await go('.dialog [data-act="choose-trade"][data-i="1"]');
  const c1 = await snap(), o1 = await otherOre();
  note('answers to your offer: several accept, you choose whom to trade with (or call it off)',
    /Answers/.test(chT) && chUi.n === 3 && !/counter/i.test(chUi.text) && c1.hand.ore === c0.hand.ore + 1 && c1.hand.wool === c0.hand.wool - 1 && o1[2] === o0[2] - 1 && o1[1] === o0[1], chT + ' ' + chUi.n + ' ' + JSON.stringify([o0, o1]));

  // a rival offers you a trade: accept
  const offer = (give, get) => ev(([give, get]) => {
    const st = CL.UI.state;
    for (const k in give) { st.players[1].hand[k] += give[k]; st.bank[k] -= give[k]; }
    st.trade = { id: ++st.tradeSeq, from: 1, give, get, to: [0], replies: {} };
    st.pending.unshift({ type: 'trade_response', player: 0, from: 1, give, get, offer: st.trade.id, to: [0] });
    CL.UI.ui.modalHTML = ''; CL.UI.render();
  }, [give, get]);
  await offer({ ore: 1 }, { wood: 1 });
  const offT = await title();
  const offUi = await ev(() => ({ acts: Array.from(document.querySelectorAll('.dialog .dlg-actions [data-act]')).map((b) => b.dataset.act + ':' + (b.dataset.ok || '')).join(' '), text: document.querySelector('.dialog').textContent }));
  const a0 = await snap();
  await go('.dialog [data-act="respond"][data-ok="1"]');
  const a1 = await snap();
  note('a rival\'s offer opens a dialog with only Accept and Decline; accepting swaps the cards',
    /offers you a trade/.test(offT) && offUi.acts === 'respond:0 respond:1' && !/counter/i.test(offUi.text) && a1.hand.ore === a0.hand.ore + 1 && a1.hand.wood === a0.hand.wood - 1, offT + ' ' + offUi.acts);
  // decline
  await offer({ ore: 1 }, { wood: 1 });
  const b0 = await snap();
  await go('.dialog [data-act="respond"][data-ok="0"]');
  const b1 = await snap();
  note('declining a rival\'s offer keeps your cards', b1.type === 'main' && sum(b1.hand) === sum(b0.hand), b1.type);

  // strict turn order: once you build, trading is over
  await toMain({ seed: 21, turn: 2, hand: 5, strict: true });
  const strict0 = await ev(() => document.querySelector('#banner .banner-text span').textContent);
  await modeOn('road');
  const er = await ev(() => { const el = document.querySelector('#board .tgt-e'); return el && +el.dataset.e; });
  await go(`#board [data-e="${er}"]`);
  await page.keyboard.press('Escape');
  const strict1 = await ev(() => ({ why: (document.querySelector('[data-act="open-trade"]') || {}).dataset.why || '', banner: document.querySelector('#banner .banner-text span').textContent }));
  note('strict turn order: trade first; after building the Trade button explains trading is over', /Trade phase/.test(strict0) && /Trading is over/.test(strict1.why) && /Build phase/.test(strict1.banner), JSON.stringify(strict1));

  // hint
  await toMain({ seed: 12, turn: 2, hand: 4 });
  await page.keyboard.press('h');
  const hint = await ev(() => (document.querySelector('.hintbox p') || {}).textContent || '');
  note('Hint (H) shows the strongest bot\'s advice in the banner', hint.length > 5, hint.slice(0, 90));

  // game over: the sheet turns every hidden VP card face up
  await ev(() => {
    const st = CL.UI.state;
    st.players[2].vpCards = 2; st.players[0].vpCards = 1;
    st.phase = 'over'; st.winner = 2; st.pending = [];
    CL.UI.ui.overSeen = false; CL.UI.ui.modalHTML = ''; CL.UI.render();
  });
  const over = await ev(() => ({ t: document.querySelector('#dlg-title').textContent, tags: Array.from(document.querySelectorAll('.vpreveal .tag')).map((x) => x.textContent.trim()) }));
  note('the game-over sheet reveals every victory point card by name', /wins/.test(over.t) && over.tags.length === 3 && new Set(over.tags).size === 3, JSON.stringify(over));
  await go('.dialog [data-act="close-over"]');

  // rules: every tab
  await go('[data-act="open-rules"]');
  const tabs = await ev(() => Array.from(document.querySelectorAll('[data-act="rules-tab"]')).map((b) => b.dataset.tab));
  const lens = [];
  for (const t of tabs) { await go(`[data-act="rules-tab"][data-tab="${t}"]`); lens.push(await ev(() => document.querySelector('.rules').textContent.length)); }
  await go('[data-act="rules-tab"][data-tab="odds"]');
  const odds = await ev(() => document.querySelectorAll('.rt.odds tbody tr').length);
  await go('.dialog [data-act="close-modal"]');
  note('the rulebook opens on every tab, with an 11-row dice table', tabs.length === 9 && lens.every((n) => n > 500) && odds === 11, tabs.join(',') + ' ' + lens.join(','));

  // new game dialog: random discs redraw the preview without letters; the options reach the game
  await go('[data-act="open-new"]');
  const pv0 = await ev(() => document.querySelectorAll('.cl-preview .cl-letter').length);
  await go('.dialog [data-act="ng-nums"][data-m="random"]');
  const pv1 = await ev(() => document.querySelectorAll('.cl-preview .cl-letter').length);
  await go('.dialog [data-act="ng-reroll"]');
  await page.selectOption('#ng-l0', 'easy');
  await go('.dialog [data-act="ng-all"][data-l="hard"]');
  await page.selectOption('#ng-l2', 'easy');
  await page.selectOption('#ng-target', '12');
  await page.check('#ng-strictPhases');
  await page.fill('#ng-name', 'Tester');
  await go('.dialog [data-act="ng-start"]');
  const ng = await ev(() => { const st = CL.UI.state; return { mode: st.numberMode, name: st.players[0].name, bots: st.players.slice(1).map((p) => p.bot), target: st.target, strict: st.strictPhases, letters: st.hexes.filter((h) => h.letter).length }; });
  note('the new-game dialog previews spiral or random discs and starts with the chosen options', pv0 === 18 && pv1 === 0 && ng.mode === 'random' && ng.name === 'Tester' && ng.bots.join() === 'hard,hard,easy' && ng.target === 12 && ng.strict && ng.letters === 0, JSON.stringify(ng));

  // autosave: a reload resumes the same game
  await page.waitForTimeout(300);
  const before = await ev(() => ({ seq: CL.UI.state.seq, seed: CL.UI.state.seed }));
  await page.reload();
  await page.waitForFunction(() => window.CL && CL.UI && CL.UI.state);
  const after2 = await ev(() => ({ seq: CL.UI.state.seq, seed: CL.UI.state.seed, dialog: !!document.querySelector('.dialog'), saved: !!localStorage.getItem('oakhaven.save') }));
  note('the game saves itself (oakhaven.save) and a reload resumes it', after2.saved && after2.seed === before.seed && after2.seq >= before.seq && !after2.dialog, JSON.stringify([before, after2]));

  // nothing spills sideways
  const wide = await ev(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  note('no horizontal scrolling at ' + W + 'px', wide);

  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  if (errors.length) console.log('PAGE ERRORS:\n' + errors.slice(0, 6).join('\n---\n'));
  await browser.close();
  process.exit(failed || errors.length ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });

function CL_sum(h) { return ['wood', 'brick', 'wool', 'wheat', 'ore'].reduce((n, k) => n + (h[k] || 0), 0); }
