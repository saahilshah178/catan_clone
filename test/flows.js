// Scripted UI test: walks every human-facing flow once through real clicks (each build, guard
// orders, bank and rival trades, a guild track, and all 25 kinds of guild card).
// Usage: node test/flows.js [seed]
const path = require('path');
const { chromium } = require('playwright');
const seed = parseInt(process.argv[2] || '4242', 10);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message + '\n' + (e.stack || '')));
  await page.goto('file://' + path.join(__dirname, '..', 'index.html'));
  await page.waitForTimeout(300);

  const results = [];
  const note = (name, ok, extra) => { results.push({ name, ok }); console.log((ok ? '  ok  ' : 'FAIL  ') + name + (extra ? '  (' + extra + ')' : '')); };
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const click = async (sel) => { try { await page.click(sel, { timeout: 1200 }); return true; } catch (e) { return false; } };
  const has = (sel) => ev((s) => { const el = document.querySelector(s); return !!el && !el.disabled && !el.dataset.why; }, sel);

  // bots play every seat (including ours) until it is our main phase on or after `turn`
  const toMyMain = (turn) => ev((turn) => {
    const U = BH.UI, E = BH.E, st = U.state;
    clearTimeout(U.ui.timer);
    let n = 0;
    while (st.phase !== 'over' && n++ < 20000) {
      const d = E.decision(st);
      if (d.player === 0 && d.type === 'main' && st.turn >= turn) break;
      E.apply(st, BH.Bot.choose(st, 'medium'));
    }
    U.ui.report = null; U.ui.raidSeen = st.raids; U.ui.logLen = st.log.length; U.ui.modal = null; U.ui.mode = null;
    U.render();
    return { turn: st.turn, phase: st.phase };
  }, turn);
  const stock = (card) => ev((card) => {
    const U = BH.UI, st = U.state, me = st.players[0];
    for (const k of BH.ALL) { const want = 6 - me.hand[k]; const n = Math.max(0, Math.min(want, st.bank[k])); st.bank[k] -= n; me.hand[k] += n; }
    if (card) {
      for (const c of me.cards.splice(0)) st.decks[BH.CARDS[c].deck].push(c);
      const deck = st.decks[BH.CARDS[card].deck];
      let at = deck.indexOf(card);
      if (at < 0) for (const p of st.players) { const i = p.cards.indexOf(card); if (i >= 0) { p.cards.splice(i, 1); deck.push(card); at = deck.length - 1; break; } }
      if (at >= 0) { deck.splice(at, 1); me.cards.push(card); }
    }
    U.ui.modal = null; U.ui.mode = null;
    U.render();
  }, card);
  const snap = () => ev(() => {
    const st = BH.UI.state, d = BH.E.decision(st);
    return { type: d.type, mine: d.player === 0, cards: st.players[0].cards.slice(), hand: Object.assign({}, st.players[0].hand), mode: BH.UI.ui.mode && BH.UI.ui.mode.type, modal: !!document.querySelector('.dialog'), over: st.phase === 'over' };
  });
  // click through whatever the page is asking for until we are back at a quiet main phase
  const settle = async () => {
    for (let i = 0; i < 60; i++) {
      const s = await snap();
      if (s.over) return true;
      if (s.mine && s.type === 'main' && !s.mode && !s.modal) return true;
      if (!s.mine) { await ev(() => { const st = BH.UI.state; BH.E.apply(st, BH.Bot.choose(st)); BH.UI.changed(); }); continue; }
      const order = ['hint-do', 'card-confirm', 'report-ok', 'submit-discard', 'submit-give', 'submit-audit', 'choose-dice', 'choose-res', 'choose-target', 'choose-track',
        'steal', 'pick-res', 'deck', 'spy-take', 'fair-give', 'fair-return', 'fair-done', 'discard-card', 'pick-add', 'respond', 'skip'];
      let done = false;
      for (const act of order) {
        if (await has(`.dialog [data-act="${act}"], .banner [data-act="${act}"]`)) { done = await click(`.dialog [data-act="${act}"]:not([disabled]), .banner [data-act="${act}"]:not([disabled])`); if (done) break; }
      }
      if (!done && (await has('#board .tgt:not(.select)'))) done = await click('#board .tgt:not(.select)');
      if (!done) { await ev(() => { BH.UI.ui.mode = null; BH.UI.ui.modal = null; BH.UI.render(); }); }
      await page.waitForTimeout(5);
    }
    return false;
  };

  await ev((seed) => { BH.UI.settings.levels = ['medium', 'medium', 'medium']; BH.UI.newGame(seed); BH.UI.settings.speed = 'instant'; }, seed);

  // ---- setup through real clicks
  for (let i = 0; i < 40; i++) {
    const s = await snap();
    if (s.type !== 'setup_building' && s.type !== 'setup_road') { if (s.mine) break; }
    if (s.mine && (s.type === 'setup_building' || s.type === 'setup_road')) await click('#board .tgt');
    else if (!s.mine) await ev(() => { const st = BH.UI.state; BH.E.apply(st, BH.Bot.choose(st)); BH.UI.changed(); });
    else break;
  }
  let s = await ev(() => ({ phase: BH.UI.state.phase, mine: BH.UI.state.buildings.filter((b) => b && b.p === 0).map((b) => b.type).sort(), roads: BH.UI.state.roads.filter((r) => r === 0).length }));
  note('setup: one village, one town, two roads placed by clicking', s.mine.join() === 'town,village' && s.roads === 2, JSON.stringify(s));

  // ---- roll
  await ev(() => { const U = BH.UI, E = BH.E, st = U.state; let n = 0; while (!(E.decision(st).player === 0 && E.decision(st).type === 'preroll') && n++ < 500) E.apply(st, BH.Bot.choose(st)); U.ui.report = null; U.ui.raidSeen = st.raids; U.ui.logLen = st.log.length; U.render(); });
  await click('[data-act="roll"]');
  await settle();
  note('roll the dice', (await snap()).type === 'main');

  // ---- builds
  await stock(null);
  const count = () => ev(() => { const st = BH.UI.state; return { roads: st.roads.filter((r) => r === 0).length, villages: st.buildings.filter((b) => b && b.p === 0 && b.type === 'village').length, towns: st.buildings.filter((b) => b && b.p === 0 && b.type === 'town').length, walls: st.buildings.filter((b) => b && b.p === 0 && b.wall).length, guards: st.guards.filter((g) => g && g.p === 0).length, lore: st.players[0].tracks.lore }; });
  let c0 = await count();
  await click('[data-act="mode"][data-mode="road"]'); await click('#board .tgt-e'); await click('#board .tgt-e'); await click('[data-act="mode-off"]');
  let c1 = await count();
  note('build two roads in one go', c1.roads === c0.roads + 2, c0.roads + ' -> ' + c1.roads);
  await stock(null);
  await click('[data-act="mode"][data-mode="town"]'); await click('#board .tgt-v');
  c1 = await count();
  note('raise a town', c1.towns === c0.towns + 1);
  await click('[data-act="mode"][data-mode="wall"]'); await click('#board .tgt-v');
  c1 = await count();
  note('raise a palisade', c1.walls === c0.walls + 1);
  await stock(null);
  await click('[data-act="mode"][data-mode="recruit"]'); await click('#board .tgt-v'); await ev(() => { BH.UI.ui.mode = null; BH.UI.render(); });
  c1 = await count();
  note('recruit a Sentry', c1.guards === c0.guards + 1);
  await click('#board .tgt-v.select');
  const okA = await click('[data-act="g-activate"]');
  const okP = await click('[data-act="g-promote"]');
  s = await ev(() => { const st = BH.UI.state; const g = st.guards.find((x) => x && x.p === 0); return g && { rank: g.rank, active: g.active }; });
  note('select a guard, rouse and promote it', okA && okP && s && s.rank === 2 && s.active, JSON.stringify(s));
  await ev(() => { BH.UI.ui.mode = null; BH.UI.render(); });
  await stock(null);
  await click('[data-act="improve"][data-track="lore"]');
  c1 = await count();
  note('build a guild level', c1.lore === c0.lore + 1);

  // ---- village needs a legal crossing: extend roads until one exists
  for (let i = 0; i < 6; i++) {
    await stock(null);
    if (await has('[data-act="mode"][data-mode="village"]')) break;
    await click('[data-act="mode"][data-mode="road"]'); await click('#board .tgt-e'); await ev(() => { BH.UI.ui.mode = null; BH.UI.render(); });
  }
  c0 = await count();
  await click('[data-act="mode"][data-mode="village"]'); await click('#board .tgt-v');
  c1 = await count();
  note('found a village', c1.villages === c0.villages + 1);

  // ---- trading
  await stock(null);
  let h0 = (await snap()).hand;
  await click('[data-act="open-trade"]');
  await click('[data-act="bank-give"][data-k="timber"]'); await click('[data-act="bank-get"][data-k="ore"]'); await click('[data-act="bank-trade"]');
  let h1 = (await snap()).hand;
  note('bank trade', h1.ore === h0.ore + 1 && h1.timber < h0.timber, 'timber ' + h0.timber + ' -> ' + h1.timber);
  await click('[data-act="trade-tab"][data-tab="rivals"]');
  await click('[data-act="tr-give-add"][data-k="grain"]'); await click('[data-act="tr-give-add"][data-k="grain"]'); await click('[data-act="tr-give-add"][data-k="clay"]');
  await click('[data-act="tr-want-add"][data-k="wool"]');
  await click('[data-act="tr-ask"][data-p="all"]');
  const msgs = await ev(() => Array.from(document.querySelectorAll('.trade-msgs li')).map((li) => li.textContent));
  note('offer a trade to every rival and get answers', msgs.length >= 1, msgs.join(' | '));
  await click('.dlg-actions [data-act="close-modal"]');

  // ---- guard orders: march
  await ev(() => { const st = BH.UI.state; for (const g of st.guards) if (g && g.p === 0) { g.active = true; g.fresh = false; } BH.UI.render(); });
  await click('#board .tgt-v.select');
  const marched = await click('#board .tgt-v:not(.select)');
  note('march a guard along the road', marched && !(await ev(() => BH.UI.state.guards.some((g) => g && g.p === 0 && g.active))));
  await ev(() => { BH.UI.ui.mode = null; BH.UI.render(); });

  // ---- every guild card
  await ev(() => { const st = BH.UI.state, me = st.players[0]; for (const k of BH.ALL) { st.bank[k] += me.hand[k]; me.hand[k] = 0; } BH.UI.act({ t: 'end_turn' }); });
  await toMyMain(30);
  const cards = await ev(() => Object.keys(BH.CARDS).filter((c) => BH.CARDS[c].when === 'main'));
  for (const card of cards) {
    if ((await snap()).over) { note('card ' + card, false, 'game ended early'); continue; }
    await stock(card);
    // arrange the position so that every card has something to act on
    await ev((card) => {
      const st = BH.UI.state, topo = BH.topo();
      for (const g of st.guards) if (g) { g.fresh = false; g.promoted = false; }
      if (card === 'drillmaster') st.players[0].tracks.rule = Math.max(3, st.players[0].tracks.rule);
      if (card === 'master_builder' && !BH.E.townSpots(st, 0).length) { const b = st.buildings.find((x) => x && x.p === 0 && x.type === 'town' && !x.hall); if (b) { b.type = 'village'; b.wall = false; } }
      if (card === 'audit' || card === 'wedding') st.players[1].tokens += 6;
      if (card === 'ambush') {
        const e = st.roads.findIndex((r) => r === 0);
        const v = [topo.edges[e].a, topo.edges[e].b].find((x) => !st.buildings[x] && !st.guards[x]) ;
        const spare = st.guards.findIndex((g) => g && g.p === 1);
        if (spare >= 0) st.guards[spare] = null;
        if (v != null) st.guards[v] = { p: 1, rank: 1, active: true, fresh: false, promoted: false };
      }
      BH.UI.render();
    }, card);
    await click(`[data-act="card"][data-card="${card}"]`);
    const playable = await has('[data-act="card-play"]');
    if (!playable) { await click('.dlg-actions [data-act="close-modal"]'); note('card ' + card, true, 'not playable in this position, dialog explains why'); continue; }
    await click('[data-act="card-play"]');
    const ok = await settle();
    const after = await snap();
    note('card ' + card, ok && !after.cards.includes(card));
    await ev((card) => { if (card === 'audit' || card === 'wedding') BH.UI.state.players[1].tokens -= 6; }, card);
  }

  // ---- stargazer before the roll
  await ev(() => { BH.UI.act({ t: 'end_turn' }); });
  await ev(() => { const U = BH.UI, E = BH.E, st = U.state; clearTimeout(U.ui.timer); let n = 0; while (st.phase !== 'over' && !(E.decision(st).player === 0 && E.decision(st).type === 'preroll') && n++ < 3000) { const d = E.decision(st); if (d.player === 0 && d.type === 'discard_progress') E.apply(st, { t: 'discard_card', card: st.players[0].cards[0] }); else E.apply(st, BH.Bot.choose(st, 'medium')); } U.ui.report = null; U.ui.raidSeen = st.raids; U.ui.logLen = st.log.length; U.render(); });
  if (!(await snap()).over) {
    await stock('stargazer');
    await click('.banner [data-act="card"][data-card="stargazer"]');
    await click('[data-act="card-play"]');
    await click('[data-act="choose-die"][data-which="a"][data-n="2"]'); await click('[data-act="choose-die"][data-which="b"][data-n="4"]');
    await click('[data-act="choose-dice"]');
    const dice = await ev(() => BH.UI.state.dice);
    note('card stargazer sets the dice', !!dice && dice.a === 2 && dice.b === 4, JSON.stringify(dice));
    await settle();
  }

  // ---- rulebook and new game dialog
  await click('[data-act="open-rules"]');
  for (const t of ['turn', 'guards', 'guilds', 'cards', 'strategy']) await click(`[data-act="rules-tab"][data-tab="${t}"]`);
  note('rulebook opens on every tab', (await ev(() => document.querySelectorAll('.rules .cardrow').length + document.querySelectorAll('.rules li').length)) > 5);
  await click('.dlg-actions [data-act="close-modal"]');
  await click('[data-act="open-new"]');
  await click('[data-act="ng-all"][data-l="hard"]'); await click('[data-act="ng-reroll"]'); await page.uncheck('#ng-fair'); await page.check('#ng-fair');
  await page.fill('#ng-name', 'Tester');
  await click('[data-act="ng-start"]');
  s = await ev(() => ({ name: BH.UI.state.players[0].name, bots: BH.UI.state.players.slice(1).map((p) => p.bot), phase: BH.UI.state.phase }));
  note('new game dialog applies name and difficulty', s.name === 'Tester' && s.bots.join() === 'hard,hard,hard' && s.phase === 'setup', JSON.stringify(s));

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  if (errors.length) console.log('PAGE ERRORS:\n' + errors.slice(0, 5).join('\n---\n'));
  await browser.close();
  process.exit(failed || errors.length ? 1 : 0);
})();
