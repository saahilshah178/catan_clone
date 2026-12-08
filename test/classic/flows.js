// Oakhaven UI test: plays whole games on the real page (classic.html) in headless Chromium, making every
// one of the human's moves through the same clicks a person would use (board targets, banner and panel
// buttons, dialogs), then checks the individual flows one by one: the roll-off, each development card,
// robber and stealing, discards, bank trades, offers to everyone with the replies, choosing among several
// acceptances, a rival's offer to you (accept or decline: there are no counter-offers), strict turn order,
// the game-over sheet, the new-game dialog, rules, autosave. Then five and six players: the Players choice
// and its live preview, whole six-player games played by clicks (the human is player 2 now and then), acting as
// player 2 by clicks and keys (build, supply trade, a development card, Hint, end the part, the disabled
// rolling and player trades), the big island without clipping at desktop and phone size, six seats in the
// standings, offers to five rivals, steal and game-over sheets, the rulebook section, old settings and saves.
// Then seven and eight players (this game's own 7-8 box): the choice in the dialog and its huge preview, a whole
// eight-player game by clicks, player 2 four seats on, the huge island at desktop and phone size and zoomed, eight
// seats in the standings, offers to seven rivals, the game-over sheet, the rulebook page, a resumed save.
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
      const Wt = { build_city: 60, build_settlement: 60, buy_dev: 8, build_road: 6, play: 6, supply_trade: 1.2, end_turn: 3 };
      const pl = st.players[0];
      // now and then offer a trade: 1 of my most plentiful for 1 I lack, to one rival or everyone
      if (E.canTrade(st, 0) && st.p2 == null && r() < 0.05) {
        const most = CL.RES.slice().sort((a, b) => pl.hand[b] - pl.hand[a])[0];
        const lack = CL.RES.find((k) => !pl.hand[k] && k !== most);
        if (pl.hand[most] > 0 && lack) return { t: 'offer_trade', to: r() < 0.5 ? 'all' : 1 + Math.floor(r() * (st.players.length - 1)), give: { [most]: 1 }, get: { [lack]: 1 } };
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
    if (await ev(() => CL.UI.state.p2 === 0)) used.asPlayer2 = (used.asPlayer2 || 0) + 1;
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
        if (a.card === 'invention') { const c = {}; for (const k of a.res) c[k] = (c[k] || 0) + 1; await pickCards(c); return go('[data-act="dev-yop"]'); }
        if (a.card === 'monopoly') return go(`[data-act="dev-mono"][data-k="${a.res}"]`);
        return true;
      case 'move_robber': return go(`#board [data-h="${a.hex}"]`);
      case 'steal': return go(`.dialog [data-act="steal"][data-p="${a.target}"]`);
      case 'discard': await pickCards(a.cards); return go('[data-act="submit-discard"]');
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
      return { over: st.phase === 'over', winner: st.winner, turn: st.turn, vp: st.players.map((p) => CL.E.vp(st, p.id)), dialog: document.querySelector('#dlg-title') && document.querySelector('#dlg-title').textContent, reveal: Array.from(document.querySelectorAll('.vpreveal .tag')).reduce((n, x) => n + (parseInt((x.textContent.match(/×\s*(\d+)/) || [])[1], 10) || 1), 0), vpCards: st.players.reduce((n, p) => n + p.vpCards, 0) };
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
    Object.assign(U.settings, { speed: 'instant', strictPhases: !!opts.strict, numberMode: 'spiral', target: 10, players: opts.players || 4 });
    U.newGame(opts.seed || 99);
    clearTimeout(U.ui.timer);
    const st = U.state, box = { rng: 5 };
    let n = 0;
    while (n++ < 3000) {
      const d = E.decision(st);
      const part = opts.part === 2 ? st.p2 === 0 : opts.part === 1 ? st.p2 == null : true; // 2: my part as player 2; 1: my own turn
      if (d.player === 0 && d.type === (opts.stop || 'main') && st.turn >= (opts.turn || 1) && part) break;
      let a = d.type === 'main' ? { t: 'end_turn' } : E.randomAction(st, box);
      if (a.t === 'offer_trade') a = d.type === 'main' ? { t: 'end_turn' } : { t: 'respond', accept: false };
      E.apply(st, a);
    }
    const me = st.players[0];
    for (const k of CL.RES) { const want = (opts.hand == null ? 4 : opts.hand) - me.hand[k]; const m = Math.max(0, Math.min(want, st.supply[k])); st.supply[k] -= m; me.hand[k] += m; }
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
    await ev(() => { const st = CL.UI.state, me = st.players[0]; for (const k of CL.RES) if (me.hand[k] < 2) { me.hand[k] += 2; st.supply[k] -= 2; } CL.UI.render(); });
    await modeOn('settlement');
    const v = await ev(() => { const el = document.querySelector('#board .tgt-v'); return el && +el.dataset.v; });
    await go(`#board [data-v="${v}"]`);
  }
  await ev(() => { const st = CL.UI.state, me = st.players[0]; me.hand.ore += 3; me.hand.wheat += 2; st.supply.ore -= 3; st.supply.wheat -= 2; CL.UI.render(); });
  await page.keyboard.press('c'); // C: the city button
  const vc = await ev(() => { const el = document.querySelector('#board .tgt-v.over'); return el && +el.dataset.v; });
  await go(`#board [data-v="${vc}"]`);
  const pc1 = await ev(() => CL.E.pieces(CL.UI.state, 0));
  const lbl = await ev(() => document.querySelector('[data-mode="road"] em').textContent);
  note('build a road, a settlement and a city from the cost card; pieces left count down (15/5/4)',
    pc1.roads < pc0.roads && (!canSettle || pc1.settlements <= pc0.settlements) && pc1.cities === pc0.cities - 1 && lbl === pc1.roads + '/15', JSON.stringify({ pc0, pc1, lbl, canSettle }));

  // development cards: bought this turn, Invention, one per turn, a Knight before rolling
  await toMain({});
  await give(['monopoly'], true);
  const why = await ev(() => { const b = document.querySelector('[data-act="play-dev"][data-card="monopoly"]'); return b && b.dataset.why; });
  note('a card bought this turn is marked new and explains why it cannot be played', /bought this card this turn/.test(why || '') && (await has('.dv-monopoly .dv-new')), why);
  await give(['invention', 'knight', 'road_building', 'victory_point']);
  const vpc = await ev(() => Array.from(document.querySelectorAll('.dv-victory_point strong')).map((x) => x.textContent));
  note('a Victory Point card shows face up to you, hidden from the others', vpc.length === 1 && vpc[0] === 'Victory Point' && (await ev(() => CL.UI.visibleVP(CL.UI.state, 0) === CL.E.vp(CL.UI.state, 0) && CL.E.publicVp(CL.UI.state, 0) === CL.E.vp(CL.UI.state, 0) - 1)), JSON.stringify(vpc));
  let s0 = await snap();
  await go('[data-act="play-dev"][data-card="invention"]');
  await go('.dialog [data-act="pick-add"][data-k="ore"]');
  await go('.dialog [data-act="pick-add"][data-k="ore"]');
  await go('[data-act="dev-yop"]');
  let s1 = await snap();
  note('Invention: pick two cards from the supply in a dialog', s1.hand.ore === s0.hand.ore + 2, s0.hand.ore + ' -> ' + s1.hand.ore);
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
  await ev(() => { const st = CL.UI.state; st.flags.devPlayed = false; for (const q of [1, 2, 3]) { if (st.supply.wool > 0) { st.players[q].hand.wool++; st.supply.wool--; } } CL.UI.render(); });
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

  // trade: the supply at your best rate
  await toMain({ seed: 12, turn: 2, hand: 5 });
  const tr0 = await snap();
  await doUI({ t: 'supply_trade', give: 'wood', get: 'ore' });
  const tr1 = await snap();
  note('bank trade through the trade dialog at your best ratio', tr1.hand.wood === tr0.hand.wood - (await ev(() => CL.E.tradeRatio(CL.UI.state, 0, 'wood'))) && tr1.hand.ore === tr0.hand.ore + 1, JSON.stringify([tr0.hand, tr1.hand]));

  // an offer to everyone: every rival's reply is listed (and a choice is offered when needed)
  let replies = null;
  for (let sd = 12; sd < 30 && !replies; sd++) {
    await toMain({ seed: sd, turn: 2, hand: 4 });
    await ev(() => { const st = CL.UI.state, me = st.players[0]; me.hand.wool += 4; st.supply.wool -= 4; me.hand.ore = 0; CL.UI.render(); });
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
    for (const q of [1, 2]) { st.players[q].hand.ore += 2; st.supply.ore -= 2; }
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
    for (const k in give) { st.players[1].hand[k] += give[k]; st.supply[k] -= give[k]; }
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
  note('the game-over sheet reveals hidden victory point cards', /wins/.test(over.t) && over.tags.length === 2 && over.tags.every((t) => /Victory Point/.test(t)), JSON.stringify(over));
  await go('.dialog [data-act="close-over"]');

  // rules: every tab
  await go('[data-act="open-rules"]');
  const tabs = await ev(() => Array.from(document.querySelectorAll('[data-act="rules-tab"]')).map((b) => b.dataset.tab));
  const lens = [];
  for (const t of tabs) { await go(`[data-act="rules-tab"][data-tab="${t}"]`); lens.push(await ev(() => document.querySelector('.rules').textContent.length)); }
  await go('[data-act="rules-tab"][data-tab="odds"]');
  const odds = await ev(() => document.querySelectorAll('.rt.odds tbody tr').length);
  await go('.dialog [data-act="close-modal"]');
  note('the rulebook opens on every tab (eleven, with Five or six and Seven or eight players), with an 11-row dice table', tabs.length === 11 && tabs.includes('fivesix') && tabs.includes('seveneight') && lens.every((n) => n > 500) && odds === 11, tabs.join(',') + ' ' + lens.join(','));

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

  // ============================================================ five and six players
  const shotTo = async (name) => { if (process.env.SHOT_DIR) { require('fs').mkdirSync(process.env.SHOT_DIR, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOT_DIR, name + '.png') }); } };
  const LV5 = ['hard', 'medium', 'easy', 'medium', 'hard'];
  const inside = (r, b, tol) => r.left >= b.left - (tol || 1.5) && r.right <= b.right + (tol || 1.5) && r.top >= b.top - (tol || 1.5) && r.bottom <= b.bottom + (tol || 1.5);

  // the New game dialog: the Players choice, up to five rivals, and a preview of the island that will be played
  await ev(() => { CL.UI.ui.modal = null; CL.UI.settings.players = 4; CL.UI.settings.numberMode = 'spiral'; CL.UI.render(); });
  await go('[data-act="open-new"]');
  const dlgFacts = () => ev(() => {
    const vb = (document.querySelector('.cl-preview').getAttribute('viewBox') || '').split(' ').map(Number);
    return {
      selected: Array.from(document.querySelectorAll('[data-act="ng-players"].on')).map((b) => b.dataset.n).join(),
      options: Array.from(document.querySelectorAll('[data-act="ng-players"]')).map((b) => b.dataset.n).join(),
      rivals: document.querySelectorAll('.rivals select').length, ports: document.querySelectorAll('.cl-preview .port').length,
      letters: document.querySelectorAll('.cl-preview .cl-letter').length, discs: document.querySelectorAll('.cl-preview .cl-disc').length,
      twoLetter: Array.from(document.querySelectorAll('.cl-preview .cl-letter text')).filter((t) => t.textContent.length === 2).map((t) => t.textContent).sort().join(),
      w: vb[2], line: (document.querySelector('.pnote') || {}).textContent || '', head: (document.querySelector('.f-players + .field > span') || {}).textContent || '',
    };
  });
  const d4 = await dlgFacts();
  await go('.dialog [data-act="ng-players"][data-n="6"]');
  const d6 = await dlgFacts();
  await go('.dialog [data-act="ng-players"][data-n="5"]');
  const d5 = await dlgFacts();
  note('the New game dialog offers 4 to 8 players (4 by default); the rivals and the island preview follow the count',
    d4.options === '4,5,6,7,8' && d4.selected === '4' && d4.rivals === 3 && d4.ports === 9 && d4.letters === 18 && d4.discs === 18 && d4.head === 'Your three rivals' &&
    d6.selected === '6' && d6.rivals === 5 && d6.ports === 11 && d6.letters === 28 && d6.discs === 28 && d6.twoLetter === 'Za,Zb,Zc' && d6.w > d4.w && /second player/.test(d6.line) &&
    d5.selected === '5' && d5.rivals === 4 && d5.ports === 11 && d5.head === 'Your four rivals', JSON.stringify([d4, d6, d5]));
  await go('.dialog [data-act="ng-players"][data-n="6"]');
  await go('.dialog [data-act="ng-all"][data-l="hard"]');
  await page.selectOption('#ng-l4', 'easy');
  await page.selectOption('#ng-l1', 'medium');
  await page.fill('#ng-name', 'Sixer');
  await ev(() => { CL.UI.settings.speed = 'relaxed'; });
  await go('.dialog [data-act="ng-start"]');
  const g6 = await ev(() => {
    const st = CL.UI.state;
    return { n: st.players.length, names: st.players.map((p) => p.name).join(), colors: st.players.map((p) => p.color).join(), bots: st.players.slice(1).map((p) => p.bot).join(), paired: st.paired, hexes: st.hexes.length, land: st.hexes.filter((h) => h.terrain !== 'sea').length,
      ports: st.ports.length, discs: st.hexes.filter((h) => h.num).length, deck: st.devDeck.length, supply: st.supply.wood, rows: document.querySelectorAll('#standings .prow').length, saved: JSON.parse(localStorage.getItem('oakhaven.settings')).players };
  });
  note('starting from the dialog with 6 players: six seats, the next colours and bot names, the 5-6 island and box',
    g6.n === 6 && g6.names === 'Sixer,Wren,Osric,Maud,Tilda,Fenn' && g6.colors === 'crimson,azure,ivory,onyx,violet,amber' && g6.bots === 'hard,medium,hard,hard,easy' && g6.paired && g6.land === 30 && g6.hexes === 52 &&
    g6.ports === 11 && g6.discs === 28 && g6.deck === 34 && g6.supply === 24 && g6.rows === 6 && g6.saved === 6, JSON.stringify(g6));

  // whole six-player games through the page (the human is player 2 on some turns)
  for (let g = 0; g < 2; g++) {
    const opts = { players: 6, levels: LV5, numberMode: g ? 'random' : 'spiral', strictPhases: g === 1 };
    try {
      const r = await playGame(seed0 + 100 + g, opts);
      note(`a whole six-player game (${g ? 'random discs, strict order' : 'spiral discs'}) played through the page, the human by clicks; the final sheet reveals every VP card`,
        r.over && /wins|You win/.test(r.dialog || '') && r.reveal === r.vpCards && r.vp.length === 6, JSON.stringify(r));
    } catch (err) {
      note('a whole six-player game played through the page', false, err.message);
    }
    if (errors.length) break;
  }
  note('the human acted as player 2 in those games', (used.asPlayer2 || 0) > 10, JSON.stringify(used));

  // acting as player 2 by clicks and keys
  await toMain({ players: 6, seed: 41, turn: 2, part: 2, hand: 5 });
  const p2a = await ev(() => {
    const st = CL.UI.state, d = CL.E.decision(st);
    const mark = (p, c) => !!document.querySelector(`#standings .prow[data-p="${p}"] .pmark.${c}`);
    return {
      d: [d.type, d.player, d.paired, st.p2, st.cur, st.dice], title: document.querySelector('#banner strong').textContent, end1: document.querySelector('#banner [data-act="end"]').textContent, end2: document.querySelector('#build [data-act="end"]').textContent,
      roll: !!document.querySelector('[data-act="roll"]'), me2: mark(0, 'p2') && document.querySelector('#standings .prow[data-p="0"] .pmark.p2').classList.contains('now'), p1: mark(st.cur, 'p1'), marks: document.querySelectorAll('#standings .pmark').length,
      tray: document.querySelector('#tray .tray-cap').textContent, log: st.log.filter((e) => e.kind === 'pair').length, why: (document.querySelector('[data-act="open-trade"]') || {}).dataset.why || '',
    };
  });
  note('as player 2 the banner and end button say so, the standings mark player 1 and 2, there is no roll button',
    p2a.d[0] === 'main' && p2a.d[1] === 0 && p2a.d[2] === true && p2a.d[3] === 0 && p2a.d[5] === null && /player 2/.test(p2a.title) && p2a.end1 === 'End my part' && p2a.end2 === 'End my part' && !p2a.roll &&
    p2a.me2 && p2a.p1 && p2a.marks === 2 && /no roll/.test(p2a.tray) && p2a.log >= 1 && !p2a.why, JSON.stringify(p2a));
  // the trade dialog: only the supply
  await go('[data-act="open-trade"]');
  const t2 = await ev(() => {
    const tab = document.querySelector('.dialog [data-act="trade-tab"][data-tab="rivals"]');
    return { why: tab.dataset.why, aria: tab.getAttribute('aria-disabled'), on: document.querySelector('.dialog .tabs button.on').textContent, ask: document.querySelectorAll('.dialog [data-act="tr-ask"]').length, note: (document.querySelector('.part2note') || {}).textContent || '' };
  });
  await page.click('.dialog [data-act="trade-tab"][data-tab="rivals"]', { force: true }); // greyed out: explains itself, changes nothing
  const t2b = await ev(() => ({ on: document.querySelector('.dialog .tabs button.on').textContent, ask: document.querySelectorAll('.dialog [data-act="tr-ask"]').length, toast: (document.querySelector('#toast') || {}).textContent || '' }));
  const refused = await ev(() => { const st = CL.E.clone(CL.UI.state); return CL.E.tryApply(st, { t: 'offer_trade', to: 'all', give: { wood: 1 }, get: { ore: 1 } }); });
  note('as player 2 the "Other players" tab is greyed out with the reason and the engine refuses offers; only the supply is offered',
    /supply only/.test(t2.why) && t2.aria === 'true' && t2.on === 'Supply and ports' && t2.ask === 0 && /supply only/.test(t2.note) && t2b.on === 'Supply and ports' && t2b.ask === 0 && /supply only/.test(t2b.toast) && !refused.ok, JSON.stringify([t2, t2b, refused]));
  await go('.dialog [data-act="close-modal"]');
  // a supply trade, a road, a development card bought and one played, Hint, and the keys
  let q0 = await snap();
  const ratio2 = await ev(() => CL.E.tradeRatio(CL.UI.state, 0, 'wood'));
  await doUI({ t: 'supply_trade', give: 'wood', get: 'ore' });
  let q1 = await snap();
  note('as player 2 a supply trade works through the dialog (at your best rate)', q1.hand.wood === q0.hand.wood - ratio2 && q1.hand.ore === q0.hand.ore + 1 && q1.mine && q1.type === 'main', JSON.stringify([q0.hand, q1.hand]));
  await ev(() => { const me = CL.UI.state.players[0]; for (const k of CL.RES) { me.hand[k] = Math.max(me.hand[k], 5); } CL.UI.render(); });
  await modeOn('road');
  const e2 = await ev(() => { const el = document.querySelector('#board .tgt-e'); return el && +el.dataset.e; });
  const r0 = (await snap()).roads;
  if (e2 != null) await go(`#board [data-e="${e2}"]`);
  const r1 = (await snap()).roads;
  note('as player 2 a road is built by clicking the board', e2 != null && r1 === r0 + 1, r0 + ' -> ' + r1);
  await give(['monopoly']); // an older card in hand: playable in this part
  await go('[data-act="buy-dev"]');
  const bought = await ev(() => { const pl = CL.UI.state.players[0]; return { fresh: pl.devNew.length, vp: pl.vpCards, flags: CL.UI.state.flags }; });
  await doUI({ t: 'play', card: 'monopoly', res: 'wool' });
  const played = await ev(() => ({ played: CL.UI.state.flags.devPlayed, why: Array.from(document.querySelectorAll('[data-act="play-dev"]')).map((b) => b.dataset.why || '').join(' | '), log: CL.UI.state.log.slice(-3).some((e) => /Monopoly/i.test(e.text)) }));
  note('as player 2 you can play a development card you already held (not one bought now), one per part',
    bought.fresh + bought.vp >= 1 && played.played === true && played.log && (bought.fresh === 0 || /bought this card|already played/.test(played.why)), JSON.stringify([bought, played]));
  await page.keyboard.press('h');
  const hint2 = await ev(() => (document.querySelector('.hintbox p') || {}).textContent || '');
  await page.keyboard.press('r');
  const noRoll = await ev(() => CL.UI.state.dice === null && CL.E.decision(CL.UI.state).type === 'main');
  const before2 = await ev(() => ({ cur: CL.UI.state.cur, turn: CL.UI.state.turn, p2: CL.UI.state.p2, next: CL.E.orderFrom(CL.UI.state, CL.UI.state.cur)[1] }));
  await ev(() => { CL.UI.settings.speed = 'relaxed'; });
  await page.keyboard.press('e'); // E: end my part
  const afterP2 = await ev(() => ({ cur: CL.UI.state.cur, turn: CL.UI.state.turn, p2: CL.UI.state.p2, banner: document.querySelector('#banner strong').textContent, pair: CL.UI.state.log.filter((e) => e.kind === 'pair').length }));
  note('as player 2 Hint (H) advises, R does nothing, and E ends the part: the turn passes to the next player 1',
    hint2.length > 5 && noRoll && before2.p2 === 0 && afterP2.p2 === null && afterP2.cur === before2.next && afterP2.turn === before2.turn + 1, JSON.stringify([hint2.slice(0, 60), before2, afterP2]));
  await ev(() => { CL.UI.settings.speed = 'instant'; });

  // player 1 ends the turn: the player three on in turn order is told, and a bot takes the second part
  await toMain({ players: 6, seed: 41, turn: 2, part: 1, hand: 3 });
  await ev(() => { CL.UI.settings.speed = 'relaxed'; });
  const h1 = await ev(() => ({ text: document.querySelector('#banner .banner-text').textContent, second: CL.E.second(CL.UI.state), name: CL.UI.state.players[CL.E.second(CL.UI.state)].name, marks: Array.from(document.querySelectorAll('#standings .pmark')).map((m) => m.textContent).join() }));
  await go('#banner [data-act="end"]');
  const h2 = await ev(() => { const st = CL.UI.state, d = CL.E.decision(st); return { p2: st.p2, d: [d.type, d.player, d.paired], banner: document.querySelector('#banner strong').textContent, detail: document.querySelector('#banner .banner-text span').textContent, log: st.log[st.log.length - 1].text, kind: st.log[st.log.length - 1].kind, mark: !!document.querySelector(`#standings .prow[data-p="${st.p2}"] .pmark.p2.now`), dice: st.dice }; });
  note('ending your turn at a table of six hands over to player 2 (a bot): the banner, log and standings show it',
    h1.text.includes(h1.name + ' takes the second part') && h1.marks.split(',').sort().join() === '1,2' && h2.p2 === h1.second && h2.d.join() === 'main,' + h1.second + ',true' && /takes the second part/.test(h2.banner) && /player 2/.test(h2.detail) && /second part/.test(h2.log) && h2.kind === 'pair' && h2.mark && h2.dice === null, JSON.stringify([h1, h2]));
  await ev(() => { CL.UI.settings.speed = 'instant'; });
  await waitMine();
  const h3 = await ev(() => ({ p2: CL.UI.state.p2, cur: CL.UI.state.cur, d: CL.E.decision(CL.UI.state).type }));
  note('the bot plays its part and the turn moves on to the next player', h3.p2 !== h2.p2 || h3.cur !== 0, JSON.stringify(h3));

  // the big island: nothing clipped, no overlap with the panels, at desktop and phone size, zoomed too
  await toMain({ players: 6, seed: 52, turn: 2, part: 1, hand: 6 });
  await modeOn('road');
  const bigGeo = () => ev(() => {
    const r = (el) => el.getBoundingClientRect();
    const b = r(document.querySelector('#board')), wrap = r(document.querySelector('#board-wrap'));
    const side = r(document.querySelector('.side')), mine = r(document.querySelector('.mine'));
    const bad = (sel) => Array.from(document.querySelectorAll(sel)).filter((el) => { const q = r(el); return q.left < b.left - 1.5 || q.right > b.right + 1.5 || q.top < b.top - 1.5 || q.bottom > b.bottom + 1.5; }).length;
    return {
      board: [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)], vw: window.innerWidth, ports: document.querySelectorAll('#board .port').length, portsOut: bad('#board .port'), piecesOut: bad('#board .piece'), tgts: document.querySelectorAll('#board .tgt').length, tgtsOut: bad('#board .tgt'),
      discs: document.querySelectorAll('#board .cl-disc').length, discsOut: bad('#board .cl-disc'), inWrap: b.left >= wrap.left - 1 && b.right <= wrap.right + 1, overSide: b.right > side.left + 1 && b.bottom > side.top && b.top < side.bottom && b.left < side.right, overMine: b.left < mine.right - 1 && b.right > mine.left + 1 && b.top < mine.bottom && b.bottom > mine.top && mine.height > 0,
      scrollX: document.documentElement.scrollWidth - window.innerWidth, w: Math.round(b.width), h: Math.round(b.height),
    };
  });
  const bd = await bigGeo();
  await shotTo('classic-six-desktop');
  note('the big island at ' + W + 'x' + H + ': 11 ports, 28 discs, pieces and targets inside the board, clear of the side panels, no sideways scroll',
    bd.ports === 11 && bd.portsOut === 0 && bd.piecesOut === 0 && bd.tgts > 0 && bd.tgtsOut === 0 && bd.discs === 28 && bd.discsOut === 0 && bd.inWrap && !bd.overSide && !bd.overMine && bd.scrollX <= 1 && bd.w > 500, JSON.stringify(bd));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  const bp = await bigGeo();
  await shotTo('classic-six-phone');
  note('the big island at phone size (390x844): inside the screen, 11 ports and 28 discs unclipped, no sideways scroll',
    bp.board[0] >= 0 && bp.board[2] <= bp.vw && bp.ports === 11 && bp.portsOut === 0 && bp.piecesOut === 0 && bp.tgtsOut === 0 && bp.discsOut === 0 && bp.scrollX <= 1 && bp.w >= 300, JSON.stringify(bp));
  for (let i = 0; i < 4; i++) await page.click('[data-act="zoom"][data-z="1"]');
  const zoomed = await ev(() => { const sc = document.querySelector('.board-scroll'), b = document.querySelector('#board').getBoundingClientRect(); return { z: CL.UI.ui.zoom, scrolls: sc.scrollWidth > sc.clientWidth + 50, w: Math.round(b.width), page: document.documentElement.scrollWidth - window.innerWidth }; });
  for (let i = 0; i < 4; i++) await page.click('[data-act="zoom"][data-z="-1"]');
  const unz = await ev(() => CL.UI.ui.zoom);
  note('the big island zooms in (one step further than the small one) and pans inside its frame, then back out', zoomed.z === 3 && zoomed.scrolls && zoomed.page <= 1 && unz === 1, JSON.stringify([zoomed, unz]));
  await page.setViewportSize({ width: W, height: H });
  await ev(() => { CL.UI.ui.mode = null; CL.UI.render(); });

  // six seats at the table: standings in six colours, within the panel; the robber, steal and game-over dialogs
  const tbl = await ev(() => {
    const side = document.querySelector('.side').getBoundingClientRect();
    const rows = Array.from(document.querySelectorAll('#standings .prow'));
    return { n: rows.length, colors: new Set(rows.map((r) => r.style.getPropertyValue('--pc'))).size, inside: rows.every((r) => { const q = r.getBoundingClientRect(); return q.left >= side.left - 1 && q.right <= side.right + 1; }), names: rows.map((r) => r.querySelector('.pname').textContent).join() };
  });
  note('the standings list six players in six colours within the panel', tbl.n === 6 && tbl.colors === 6 && tbl.inside, JSON.stringify(tbl));
  await ev(() => { const st = CL.UI.state; st.pending.unshift({ type: 'move_robber', player: 0, reason: 'knight' }); CL.UI.ui.modalHTML = ''; CL.UI.render(); });
  const rb = await ev(() => { const st = CL.UI.state; const b = document.querySelector('#board').getBoundingClientRect(); const t = Array.from(document.querySelectorAll('#board .tgt-h.danger')); return { n: t.length, want: CL.E.robberHexes(st).length, inside: t.every((el) => { const q = el.getBoundingClientRect(); return q.left >= b.left - 1 && q.right <= b.right + 1 && q.top >= b.top - 1 && q.bottom <= b.bottom + 1; }) }; });
  await ev(() => { const st = CL.UI.state; st.pending.shift(); CL.UI.render(); });
  await ev(() => { const st = CL.UI.state; for (const q of [1, 2, 3, 4, 5]) { st.players[q].hand.wool = Math.max(1, st.players[q].hand.wool); } st.pending.unshift({ type: 'steal', player: 0, options: [1, 2, 3, 4, 5] }); CL.UI.ui.modalHTML = ''; CL.UI.render(); });
  const stl = await ev(() => ({ n: document.querySelectorAll('.dialog [data-act="steal"]').length, fits: (() => { const d = document.querySelector('.dialog').getBoundingClientRect(); return d.bottom <= window.innerHeight + 1 && d.right <= window.innerWidth + 1; })() }));
  const sh0 = await ev(() => CL.UI.handSize(CL.UI.state, 0));
  await go('.dialog [data-act="steal"][data-p="4"]');
  const sh1 = await ev(() => CL.UI.handSize(CL.UI.state, 0));
  note('the robber may go to 29 land hexes of the big island, all clickable; the steal dialog lists five rivals', rb.n === 29 && rb.n === rb.want && rb.inside && stl.n === 5 && stl.fits && sh1 === sh0 + 1, JSON.stringify([rb, stl, sh0, sh1]));

  // trade with five rivals: six ask buttons, five answers to an offer to everyone, and choosing among five acceptances
  await toMain({ players: 6, seed: 61, turn: 2, part: 1, hand: 4 });
  await ev(() => { const st = CL.UI.state, me = st.players[0]; me.hand.wool += 4; st.supply.wool -= 4; me.hand.ore = 0; CL.UI.render(); });
  await go('[data-act="open-trade"]');
  await go('.dialog [data-act="trade-tab"][data-tab="rivals"]');
  const asks = await ev(() => Array.from(document.querySelectorAll('.dialog [data-act="tr-ask"]')).map((b) => b.dataset.p).join());
  for (let i = 0; i < 3; i++) await go('.dialog [data-act="tr-give-add"][data-k="wool"]');
  await go('.dialog [data-act="tr-want-add"][data-k="ore"]');
  await go('.dialog [data-act="tr-ask"][data-p="all"]');
  if (/Answers/.test(await title())) await go('.dialog [data-act="choose-trade"][data-i="0"]');
  const ans = await ev(() => Array.from(document.querySelectorAll('.trade-msgs li')).map((li) => li.className));
  note('trading at a table of six: an ask button for each of five rivals and one for everyone; every rival\'s answer is listed', asks === '1,2,3,4,5,all' && ans.length >= 5, asks + ' / ' + ans.join());
  await go('.dialog [data-act="close-modal"]');
  await toMain({ players: 6, seed: 61, turn: 2, part: 1, hand: 4 });
  await ev(() => {
    const st = CL.UI.state;
    for (const q of [1, 2, 3, 4, 5]) { st.players[q].hand.ore += 2; st.supply.ore -= 2; }
    st.trade = { id: ++st.tradeSeq, from: 0, give: { wool: 1 }, get: { ore: 1 }, to: [1, 2, 3, 4, 5], replies: { 1: 'accept', 2: 'decline', 3: 'accept', 4: 'accept', 5: 'accept' } };
    st.pending.unshift({ type: 'trade_choose', player: 0, offer: st.trade.id, options: [1, 3, 4, 5].map((q) => ({ player: q, give: { wool: 1 }, get: { ore: 1 } })) });
    CL.UI.ui.trade = null; CL.UI.ui.modalHTML = ''; CL.UI.render();
  });
  const chUi6 = await ev(() => ({ n: document.querySelectorAll('.dialog [data-act="choose-trade"]').length, who: Array.from(document.querySelectorAll('.dialog .reply-who')).length, fits: document.querySelector('.dialog').getBoundingClientRect().bottom <= window.innerHeight + 1 }));
  const oreBefore = await ev(() => CL.UI.state.players.map((p) => p.hand.ore));
  await go('.dialog [data-act="choose-trade"][data-i="3"]');
  const oreAfter = await ev(() => CL.UI.state.players.map((p) => p.hand.ore));
  note('several of five rivals accept: pick whom to trade with (here the fifth seat); the others keep their cards',
    chUi6.n === 5 && chUi6.who === 4 && chUi6.fits && oreAfter[5] === oreBefore[5] - 1 && oreAfter[0] === oreBefore[0] + 1 && oreAfter[1] === oreBefore[1] && oreAfter[4] === oreBefore[4], JSON.stringify([chUi6, oreBefore, oreAfter]));

  // game over with six: every row, phone width too
  await ev(() => { const st = CL.UI.state; st.players[5].vpCards = 2; st.phase = 'over'; st.winner = 5; st.pending = []; CL.UI.ui.overSeen = false; CL.UI.ui.modalHTML = ''; CL.UI.render(); });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  const ov6 = await ev(() => { const d = document.querySelector('.dialog').getBoundingClientRect(); return { t: document.querySelector('#dlg-title').textContent, rows: document.querySelectorAll('.score tbody tr').length, win: document.querySelectorAll('.score tr.win').length, tags: document.querySelectorAll('.vpreveal .tag').length, fit: d.left >= -1 && d.right <= window.innerWidth + 1, scrollX: document.documentElement.scrollWidth - window.innerWidth }; });
  await shotTo('classic-six-over-phone');
  await page.setViewportSize({ width: W, height: H });
  note('the game-over sheet lists six players and fits a phone', /Fenn wins/.test(ov6.t) && ov6.rows === 6 && ov6.win === 1 && ov6.tags === 1 && ov6.fit && ov6.scrollX <= 1, JSON.stringify(ov6));
  await go('.dialog [data-act="close-over"]');

  // the rulebook: the five and six section, and no text that still says three rivals
  await go('[data-act="open-rules"]');
  await go('[data-act="rules-tab"][data-tab="fivesix"]');
  const rl = await ev(() => ({ text: document.querySelector('.rules').textContent, all: CL.Rules.text().replace(/<[^>]+>/g, ' ') }));
  await go('.dialog [data-act="close-modal"]');
  note('the rulebook has a Five or six players page (bigger island, box counts, the paired players turn) and no "three rivals" text',
    /30 terrain hexes/.test(rl.text) && /11 ports/.test(rl.text) && /28/.test(rl.text) && /34/.test(rl.text) && /player 2/i.test(rl.text) && /not trade with players/i.test(rl.text) && /End my part/.test(rl.text) && !/three rivals|three friends/i.test(rl.all), rl.text.length + ' chars');

  // old settings (three levels, no player count) load cleanly; an old save (no paired/p2 fields) still resumes
  await ev(() => { localStorage.setItem('oakhaven.settings', JSON.stringify({ name: 'Old', color: 'azure', speed: 'instant', levels: ['easy', 'hard', 'medium'] })); localStorage.removeItem('oakhaven.save'); });
  await page.reload();
  await page.waitForFunction(() => window.CL && CL.UI && CL.UI.state);
  const old = await ev(() => ({ title: (document.querySelector('#dlg-title') || {}).textContent, sel: Array.from(document.querySelectorAll('[data-act="ng-players"].on')).map((b) => b.dataset.n).join(), levels: Array.from(document.querySelectorAll('.rivals select')).map((s) => s.value).join(), settings: CL.UI.settings.levels.join(), name: document.querySelector('#ng-name').value }));
  await go('.dialog [data-act="ng-start"]');
  const oldGame = await ev(() => { const st = CL.UI.state; return { n: st.players.length, bots: st.players.slice(1).map((p) => p.bot).join(), me: st.players[0].color }; });
  note('settings saved before five and six players (three levels) load: 4 players, the same levels, no errors', /Welcome/.test(old.title) && old.sel === '4' && old.levels === 'easy,hard,medium' && old.settings === 'easy,hard,medium,medium,medium,medium,medium' && old.name === 'Old' && oldGame.n === 4 && oldGame.bots === 'easy,hard,medium' && oldGame.me === 'azure', JSON.stringify([old, oldGame]));
  await ev(() => { const st = JSON.parse(localStorage.getItem('oakhaven.save')); delete st.paired; delete st.p2; delete st.huge; localStorage.setItem('oakhaven.save', JSON.stringify(st)); });
  await page.reload();
  await page.waitForFunction(() => window.CL && CL.UI && CL.UI.state);
  const oldSave = await ev(() => ({ n: CL.UI.state.players.length, paired: CL.UI.state.paired, huge: CL.UI.state.huge, p2: CL.UI.state.p2, dialog: !!document.querySelector('.dialog') }));
  note('an older save without the paired and huge fields resumes as a four-player game', oldSave.n === 4 && oldSave.paired === false && oldSave.huge === false && oldSave.p2 === null, JSON.stringify(oldSave));
  // a six-player game in player 2's part resumes after a reload
  await toMain({ players: 6, seed: 41, turn: 2, part: 2, hand: 3 });
  const sv0 = await ev(() => { CL.UI.save(); const st = CL.UI.state; return { seed: st.seed, seq: st.seq, p2: st.p2, cur: st.cur }; });
  await page.reload();
  await page.waitForFunction(() => window.CL && CL.UI && CL.UI.state);
  const sv1 = await ev(() => { const st = CL.UI.state; return { seed: st.seed, seq: st.seq, p2: st.p2, cur: st.cur, n: st.players.length, banner: document.querySelector('#banner strong').textContent, end: document.querySelector('#banner [data-act="end"]').textContent, dialog: !!document.querySelector('.dialog') }; });
  note('a saved six-player game resumes in the middle of player 2\'s part', sv1.seed === sv0.seed && sv1.seq >= sv0.seq && sv1.p2 === 0 && sv1.n === 6 && /player 2/.test(sv1.banner) && sv1.end === 'End my part' && !sv1.dialog, JSON.stringify([sv0, sv1]));
  await ev(() => { CL.UI.settings.players = 4; CL.UI.save(); });

  // ============================================================ seven and eight players (this game's own 7-8 box)
  const LV7 = ['hard', 'medium', 'easy', 'medium', 'hard', 'easy', 'medium'];
  await ev(() => { CL.UI.ui.modal = null; CL.UI.settings.players = 4; CL.UI.settings.numberMode = 'spiral'; CL.UI.render(); });
  await go('[data-act="open-new"]');
  await go('.dialog [data-act="ng-players"][data-n="8"]');
  const n8 = await dlgFacts();
  const n8b = await ev(() => ({ cls: document.querySelector('.cl-preview').getAttribute('class'), fits: (() => { const d = document.querySelector('.dialog').getBoundingClientRect(); return d.bottom <= window.innerHeight + 1 && d.right <= window.innerWidth + 1; })(), spiral: document.querySelector('[data-act="ng-nums"][data-m="spiral"] strong').textContent }));
  await go('.dialog [data-act="ng-players"][data-n="7"]');
  const n7 = await dlgFacts();
  const zq = 'Za,Zb,Zc,Zd,Ze,Zf,Zg,Zh,Zi,Zj,Zk,Zl,Zm,Zn,Zo,Zp,Zq';
  note('the New game dialog with 7 or 8 players: six or seven rivals, the huge island preview (13 ports, 42 discs lettered to Zq), the 7-8 note',
    n8.selected === '8' && n8.rivals === 7 && n8.ports === 13 && n8.letters === 42 && n8.discs === 42 && n8.twoLetter === zq && n8.w > d6.w && n8.head === 'Your seven rivals' && /fourth after them in turn order/.test(n8.line) && /own 7–8 box/.test(n8.line) &&
    /huge/.test(n8b.cls) && n8b.fits && /A–Zq/.test(n8b.spiral) && n7.selected === '7' && n7.rivals === 6 && n7.ports === 13 && n7.head === 'Your six rivals', JSON.stringify([n8, n8b, n7]));
  await go('.dialog [data-act="ng-players"][data-n="8"]');
  await go('.dialog [data-act="ng-all"][data-l="medium"]');
  await page.selectOption('#ng-l6', 'hard');
  await page.selectOption('#ng-l5', 'easy');
  await page.fill('#ng-name', 'Eighter');
  await ev(() => { CL.UI.settings.speed = 'relaxed'; });
  await go('.dialog [data-act="ng-start"]');
  const g8 = await ev(() => {
    const st = CL.UI.state;
    return { n: st.players.length, names: st.players.map((p) => p.name).join(), colors: st.players.map((p) => p.color).join(), bots: st.players.slice(1).map((p) => p.bot).join(), paired: st.paired, huge: st.huge, hexes: st.hexes.length, land: st.hexes.filter((h) => h.terrain !== 'sea').length,
      ports: st.ports.length, discs: st.hexes.filter((h) => h.num).length, deck: st.devDeck.length, supply: st.supply.wood, rows: document.querySelectorAll('#standings .prow').length, saved: JSON.parse(localStorage.getItem('oakhaven.settings')).players,
      tray: Array.from(document.querySelectorAll('#tray .bk')).map((b) => b.getAttribute('title')).join(' | ') };
  });
  note('starting from the dialog with 8 players (your colour kept from the old settings): eight seats, all eight colours and bot names, the 7-8 island and box',
    g8.n === 8 && g8.names === 'Eighter,Wren,Osric,Maud,Tilda,Fenn,Gisela,Hob' && g8.colors === 'azure,crimson,ivory,onyx,violet,amber,teal,rose' && g8.bots === 'medium,medium,medium,medium,medium,easy,hard' && g8.paired && g8.huge &&
    g8.land === 44 && g8.hexes === 70 && g8.ports === 13 && g8.discs === 42 && g8.deck === 43 && g8.supply === 30 && g8.rows === 8 && g8.saved === 8 && /of 30/.test(g8.tray) && /of 43/.test(g8.tray), JSON.stringify(g8));

  // a whole eight-player game and a whole seven-player game through the page
  const asP2 = used.asPlayer2 || 0;
  for (const [n, opts] of [[8, { numberMode: 'spiral' }], [7, { numberMode: 'random', strictPhases: true }]]) {
    try {
      const r = await playGame(seed0 + 200 + n, Object.assign({ players: n, levels: LV7 }, opts));
      note(`a whole ${n === 8 ? 'eight' : 'seven'}-player game (${JSON.stringify(opts)}) played through the page, the human by clicks; the final sheet reveals every VP card`,
        r.over && /wins|You win/.test(r.dialog || '') && r.reveal === r.vpCards && r.vp.length === n, JSON.stringify(r));
    } catch (err) {
      note('a whole ' + n + '-player game played through the page', false, err.message);
    }
    if (errors.length) break;
  }
  note('the human acted as player 2 in those games too', (used.asPlayer2 || 0) > asP2 + 5, JSON.stringify(used));

  // player 1 at a table of eight: player 2 is four on in turn order, and the human as player 2 ends the part with E
  await toMain({ players: 8, seed: 43, turn: 2, part: 1, hand: 3 });
  const pp1 = await ev(() => ({ cur: CL.UI.state.cur, second: CL.E.second(CL.UI.state), fourth: CL.E.orderFrom(CL.UI.state, CL.UI.state.cur)[4], name: CL.UI.state.players[CL.E.second(CL.UI.state)].name, text: document.querySelector('#banner .banner-text').textContent, two: Array.from(document.querySelectorAll('#standings .pmark.p2')).map((m) => m.closest('.prow').dataset.p).join() }));
  note('at a table of eight the banner and the standings name player 2, four on from player 1 in turn order',
    pp1.cur === 0 && pp1.second === pp1.fourth && pp1.two === String(pp1.second) && pp1.text.includes(pp1.name + ' takes the second part'), JSON.stringify(pp1));
  await toMain({ players: 8, seed: 43, turn: 2, part: 2, hand: 3 });
  const e2a = await ev(() => { const st = CL.UI.state, next = CL.E.orderFrom(st, st.cur)[1]; return { p2: st.p2, cur: st.cur, p1: CL.E.orderFrom(st, 0)[4], next, nextSecond: CL.E.orderFrom(st, next)[4], end: document.querySelector('#banner [data-act="end"]').textContent, title: document.querySelector('#banner strong').textContent }; });
  await ev(() => { CL.UI.settings.speed = 'relaxed'; });
  await page.keyboard.press('e');
  const e2b = await ev(() => ({ p2: CL.UI.state.p2, cur: CL.UI.state.cur, second: CL.E.second(CL.UI.state) }));
  await ev(() => { CL.UI.settings.speed = 'instant'; });
  note('as player 2 at a table of eight (player 1 four before in turn order) E ends the part and the next in turn order is player 1',
    e2a.p2 === 0 && e2a.cur === e2a.p1 && e2a.end === 'End my part' && /player 2/.test(e2a.title) && e2b.p2 === null && e2b.cur === e2a.next && e2b.second === e2a.nextSecond, JSON.stringify([e2a, e2b]));

  // the huge island: nothing clipped, clear of the panels, at desktop and phone size, zoomed two steps further
  await toMain({ players: 8, seed: 52, turn: 2, part: 1, hand: 6 });
  await modeOn('road');
  const hd = await bigGeo();
  await shotTo('classic-eight-desktop');
  note('the huge island at ' + W + 'x' + H + ': 13 ports, 42 discs, pieces and targets inside the board, clear of the side panels, no sideways scroll',
    hd.ports === 13 && hd.portsOut === 0 && hd.piecesOut === 0 && hd.tgts > 0 && hd.tgtsOut === 0 && hd.discs === 42 && hd.discsOut === 0 && hd.inWrap && !hd.overSide && !hd.overMine && hd.scrollX <= 1 && hd.w > 500, JSON.stringify(hd));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  const hp = await bigGeo();
  await shotTo('classic-eight-phone');
  note('the huge island at phone size (390x844): inside the screen, 13 ports and 42 discs unclipped, no sideways scroll',
    hp.board[0] >= 0 && hp.board[2] <= hp.vw && hp.ports === 13 && hp.portsOut === 0 && hp.piecesOut === 0 && hp.tgtsOut === 0 && hp.discsOut === 0 && hp.scrollX <= 1 && hp.w >= 300, JSON.stringify(hp));
  for (let i = 0; i < 5; i++) await page.click('[data-act="zoom"][data-z="1"]');
  const hz = await ev(() => { const sc = document.querySelector('.board-scroll'), b = document.querySelector('#board').getBoundingClientRect(); return { z: CL.UI.ui.zoom, scrolls: sc.scrollWidth > sc.clientWidth + 50, w: Math.round(b.width), page: document.documentElement.scrollWidth - window.innerWidth }; });
  for (let i = 0; i < 5; i++) await page.click('[data-act="zoom"][data-z="-1"]');
  const hunz = await ev(() => CL.UI.ui.zoom);
  note('the huge island zooms in two steps further than the small one and pans inside its frame, then back out', hz.z === 3.8 && hz.scrolls && hz.page <= 1 && hunz === 1, JSON.stringify([hz, hunz]));
  await page.setViewportSize({ width: W, height: H });
  await ev(() => { CL.UI.ui.mode = null; CL.UI.render(); });

  // eight seats: the standings within the panel, the robber on the huge island, a steal from seven rivals
  const tbl8 = await ev(() => {
    const side = document.querySelector('.side').getBoundingClientRect();
    const rows = Array.from(document.querySelectorAll('#standings .prow'));
    return { n: rows.length, colors: new Set(rows.map((r) => r.style.getPropertyValue('--pc'))).size, inside: rows.every((r) => { const q = r.getBoundingClientRect(); return q.left >= side.left - 1 && q.right <= side.right + 1; }), names: rows.map((r) => r.querySelector('.pname').textContent).join() };
  });
  note('the standings list eight players in eight colours within the panel', tbl8.n === 8 && tbl8.colors === 8 && tbl8.inside, JSON.stringify(tbl8));
  await ev(() => { const st = CL.UI.state; st.pending.unshift({ type: 'move_robber', player: 0, reason: 'knight' }); CL.UI.ui.modalHTML = ''; CL.UI.render(); });
  const rb8 = await ev(() => { const st = CL.UI.state; const b = document.querySelector('#board').getBoundingClientRect(); const t = Array.from(document.querySelectorAll('#board .tgt-h.danger')); return { n: t.length, want: CL.E.robberHexes(st).length, inside: t.every((el) => { const q = el.getBoundingClientRect(); return q.left >= b.left - 1 && q.right <= b.right + 1 && q.top >= b.top - 1 && q.bottom <= b.bottom + 1; }) }; });
  await ev(() => { const st = CL.UI.state; st.pending.shift(); CL.UI.render(); });
  await ev(() => { const st = CL.UI.state; for (const q of [1, 2, 3, 4, 5, 6, 7]) { st.players[q].hand.wool = Math.max(1, st.players[q].hand.wool); } st.pending.unshift({ type: 'steal', player: 0, options: [1, 2, 3, 4, 5, 6, 7] }); CL.UI.ui.modalHTML = ''; CL.UI.render(); });
  const stl8 = await ev(() => ({ n: document.querySelectorAll('.dialog [data-act="steal"]').length, fits: (() => { const d = document.querySelector('.dialog').getBoundingClientRect(); return d.bottom <= window.innerHeight + 1 && d.right <= window.innerWidth + 1; })() }));
  const s80 = await ev(() => CL.UI.handSize(CL.UI.state, 0));
  await go('.dialog [data-act="steal"][data-p="7"]');
  const s81 = await ev(() => CL.UI.handSize(CL.UI.state, 0));
  note('the robber may go to 43 land hexes of the huge island, all clickable; the steal dialog lists seven rivals', rb8.n === 43 && rb8.n === rb8.want && rb8.inside && stl8.n === 7 && stl8.fits && s81 === s80 + 1, JSON.stringify([rb8, stl8, s80, s81]));

  // trade with seven rivals: eight ask buttons, and every answer to an offer to everyone
  await toMain({ players: 8, seed: 61, turn: 2, part: 1, hand: 4 });
  await ev(() => { const st = CL.UI.state, me = st.players[0]; me.hand.wool += 4; st.supply.wool -= 4; me.hand.ore = 0; CL.UI.render(); });
  await go('[data-act="open-trade"]');
  await go('.dialog [data-act="trade-tab"][data-tab="rivals"]');
  const asks8 = await ev(() => Array.from(document.querySelectorAll('.dialog [data-act="tr-ask"]')).map((b) => b.dataset.p).join());
  for (let i = 0; i < 3; i++) await go('.dialog [data-act="tr-give-add"][data-k="wool"]');
  await go('.dialog [data-act="tr-want-add"][data-k="ore"]');
  await go('.dialog [data-act="tr-ask"][data-p="all"]');
  if (/Answers/.test(await title())) await go('.dialog [data-act="choose-trade"][data-i="0"]');
  const ans8 = await ev(() => Array.from(document.querySelectorAll('.trade-msgs li')).map((li) => li.className));
  const fit8 = await ev(() => { const d = document.querySelector('.dialog').getBoundingClientRect(); return d.bottom <= window.innerHeight + 1 && d.right <= window.innerWidth + 1; });
  note('trading at a table of eight: an ask button for each of seven rivals and one for everyone; every rival\'s answer is listed', asks8 === '1,2,3,4,5,6,7,all' && ans8.length >= 7 && fit8, asks8 + ' / ' + ans8.join());
  await go('.dialog [data-act="close-modal"]');

  // game over with eight: every row, phone width too
  await ev(() => { const st = CL.UI.state; st.players[7].vpCards = 2; st.phase = 'over'; st.winner = 7; st.pending = []; CL.UI.ui.overSeen = false; CL.UI.ui.modalHTML = ''; CL.UI.render(); });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  const ov8 = await ev(() => { const d = document.querySelector('.dialog').getBoundingClientRect(); return { t: document.querySelector('#dlg-title').textContent, rows: document.querySelectorAll('.score tbody tr').length, win: document.querySelectorAll('.score tr.win').length, fit: d.left >= -1 && d.right <= window.innerWidth + 1, scrollX: document.documentElement.scrollWidth - window.innerWidth }; });
  await shotTo('classic-eight-over-phone');
  await page.setViewportSize({ width: W, height: H });
  note('the game-over sheet lists eight players and fits a phone', /Hob wins/.test(ov8.t) && ov8.rows === 8 && ov8.win === 1 && ov8.fit && ov8.scrollX <= 1, JSON.stringify(ov8));
  await go('.dialog [data-act="close-over"]');

  // the rulebook: the seven and eight page says the box is this game's own
  await go('[data-act="open-rules"]');
  await go('[data-act="rules-tab"][data-tab="seveneight"]');
  const rl8 = await ev(() => document.querySelector('.rules').textContent);
  await go('.dialog [data-act="close-modal"]');
  note('the rulebook has a Seven or eight players page: Oakhaven\'s own box, 44 hexes, 13 ports, 42 discs, 30 of each, 43 cards, player 2 the fourth after player 1 in turn order',
    /Oakhaven's own design/.test(rl8) && /44 terrain hexes/.test(rl8) && /13 ports/.test(rl8) && /42, lettered/.test(rl8) && /30 of each/.test(rl8) && /43: 26 Knights/.test(rl8) && /fourth player after player 1 in the turn order/.test(rl8) && !/official/i.test(rl8), rl8.length + ' chars');

  // an eight-player game in player 2's part resumes after a reload
  await toMain({ players: 8, seed: 43, turn: 2, part: 2, hand: 3 });
  const sv80 = await ev(() => { CL.UI.save(); const st = CL.UI.state; return { seed: st.seed, seq: st.seq, p2: st.p2, cur: st.cur }; });
  await page.reload();
  await page.waitForFunction(() => window.CL && CL.UI && CL.UI.state);
  const sv81 = await ev(() => { const st = CL.UI.state; return { seed: st.seed, seq: st.seq, p2: st.p2, cur: st.cur, n: st.players.length, huge: st.huge, end: document.querySelector('#banner [data-act="end"]').textContent, dialog: !!document.querySelector('.dialog') }; });
  note('a saved eight-player game resumes in the middle of player 2\'s part', sv81.seed === sv80.seed && sv81.seq >= sv80.seq && sv81.p2 === 0 && sv81.cur === 4 && sv81.n === 8 && sv81.huge === true && sv81.end === 'End my part' && !sv81.dialog, JSON.stringify([sv80, sv81]));
  await ev(() => { CL.UI.settings.players = 4; CL.UI.save(); });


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
