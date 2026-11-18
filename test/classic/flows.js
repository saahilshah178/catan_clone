// Saltwind Isles UI test: plays whole games on the real page (seafarers.html) in headless Chromium,
// making every one of the human's moves through the same clicks a person would use (board targets,
// banner and panel buttons, dialogs), then checks the individual flows: development cards, moving a
// ship, robber or pirate, gold, discards, trading both ways, the new-game dialog, rules, autosave.
// Usage: node test/classic/flows.js [games] [seed] [width] [height]
const path = require('path');
const { chromium } = require('playwright');
const games = parseInt(process.argv[2] || '2', 10);
const seed0 = parseInt(process.argv[3] || '7', 10);
const W = parseInt(process.argv[4] || '1360', 10), H = parseInt(process.argv[5] || '900', 10);
const PAGE = 'file://' + path.join(__dirname, '..', '..', 'seafarers.html');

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
      if (process.env.WHY) console.log(e.message.split("\n").slice(0, 14).join("\n"));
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
  // a build button toggles its mode: press it only when that mode is not already on
  const modeOn = async (m) => { if ((await ev(() => CL.UI.ui.mode && CL.UI.ui.mode.type)) !== m) await go(`[data-act="mode"][data-mode="${m}"]`); };

  // ------------------------------------------------------------ first visit
  const first = await ev(() => ({ title: document.querySelector('#dlg-title') && document.querySelector('#dlg-title').textContent, scen: document.querySelectorAll('[data-act="ng-scen"]').length, menu: !!document.querySelector('a.menu-link[href="index.html"]') }));
  note('first visit opens the welcome dialog with every scenario, and the header links to the menu', /Welcome/.test(first.title) && first.scen === 4 && first.menu, JSON.stringify(first));

  // the human's policy: a weighted pick among legal moves, carried out through the UI
  const choose = () => ev(() => {
    const st = CL.UI.state, E = CL.E, d = E.decision(st);
    const box = (window.__box = window.__box || { rng: 4242 });
    const r = () => BH.rand(box);
    // mostly play like the hint advisor (the hard bot), sometimes anything legal
    if (CL.Bots && CL.Bots.hint && r() < 0.75) {
      try { const h = CL.Bots.hint(st, 0); if (h && h.action && E.tryApply(E.clone(st), h.action).ok) return h.action; } catch (err) { /* fall through */ }
    }
    if (d.type === 'discard') return { t: 'discard', cards: E.sampleCards(st.players[0].hand, d.count, box) };
    if (d.type === 'gold_pick') return { t: 'gold', cards: E.sampleCards(st.bank, d.count, box) };
    const list = E.actions(st);
    if (d.type === 'main') {
      const W = { build_city: 60, build_settlement: 60, buy_dev: 8, build_ship: 7, build_road: 5, move_ship: 1.5, play: 6, bank_trade: 1.2, end_turn: 3 };
      const pl = st.players[0];
      // now and then offer a bot a trade: 1 of my most plentiful for 1 I lack
      if (r() < 0.04) {
        const most = CL.RES.slice().sort((a, b) => pl.hand[b] - pl.hand[a])[0];
        const lack = CL.RES.find((k) => !pl.hand[k] && k !== most);
        if (pl.hand[most] > 0 && lack) return { t: 'offer_trade', to: 1 + Math.floor(r() * 3), give: { [most]: 1 }, get: { [lack]: 1 } };
      }
      let tot = 0;
      for (const a of list) tot += W[a.t] || 1;
      let x = r() * tot;
      for (const a of list) { x -= W[a.t] || 1; if (x <= 0) return a; }
      return { t: 'end_turn' };
    }
    if (d.type === 'free_route' && list.length > 1) return list[Math.floor(r() * (list.length - 1))];
    // E.actions lists both answers to an offer: only one the human can afford is a real choice
    const pays = () => Object.keys(d.get || {}).every((k) => st.players[0].hand[k] >= d.get[k]);
    const ok = list.filter((a) => d.type !== 'trade_response' || (!a.accept || pays()));
    return ok[Math.floor(r() * ok.length)];
  });

  const pickCards = async (cards) => { for (const k of Object.keys(cards)) for (let i = 0; i < cards[k]; i++) await go(`.dialog [data-act="pick-add"][data-k="${k}"]`); };
  async function doUI(a) {
    used[a.t + (a.card ? ':' + a.card : '')] = (used[a.t + (a.card ? ':' + a.card : '')] || 0) + 1;
    const route = async (kind) => { if (await ev((k) => !!document.querySelector(`[data-act="route"][data-k="${k}"]`), kind)) await go(`[data-act="route"][data-k="${kind}"]`); };
    switch (a.t) {
      case 'place_building': return go(`#board [data-v="${a.v}"]`);
      case 'place_road': await route('road'); return go(`#board [data-e="${a.e}"]`);
      case 'place_ship': await route('ship'); return go(`#board [data-e="${a.e}"]`);
      case 'roll': return go('#banner [data-act="roll"]');
      case 'end_turn': return go('#banner [data-act="end"]');
      case 'skip': return go('#banner [data-act="skip"]');
      case 'build_road': await modeOn('road'); return go(`#board [data-e="${a.e}"]`);
      case 'build_ship': await modeOn('ship'); return go(`#board [data-e="${a.e}"]`);
      case 'build_settlement': await modeOn('settlement'); return go(`#board [data-v="${a.v}"]`);
      case 'build_city': await modeOn('city'); return go(`#board [data-v="${a.v}"]`);
      case 'buy_dev': return go('[data-act="buy-dev"]');
      case 'move_ship': {
        await go('[data-act="mode"][data-mode="move"]');
        const sel = await ev(() => CL.UI.ui.mode && CL.UI.ui.mode.from);
        if (sel !== a.from) await go(`#board [data-e="${a.from}"]`);
        return go(`#board [data-e="${a.to}"]`);
      }
      case 'play':
        await go(`[data-act="play-dev"][data-card="${a.card}"]`);
        if (a.card === 'year_of_plenty') { const c = {}; for (const k of a.res) c[k] = (c[k] || 0) + 1; await pickCards(c); return go('[data-act="dev-yop"]'); }
        if (a.card === 'monopoly') return go(`[data-act="dev-mono"][data-k="${a.res}"]`);
        return true;
      case 'move_robber': case 'move_pirate': return go(`#board [data-h="${a.hex}"]`);
      case 'steal': return go(`.dialog [data-act="steal"][data-p="${a.target}"]`);
      case 'discard': await pickCards(a.cards); return go('[data-act="submit-discard"]');
      case 'gold': await pickCards(a.cards); return go('[data-act="submit-gold"]');
      case 'respond': return go(`.dialog [data-act="respond"][data-ok="${a.accept ? 1 : 0}"]`);
      case 'bank_trade':
        await go('[data-act="open-trade"]');
        await go(`.dialog [data-act="bank-give"][data-k="${a.give}"]`);
        await go(`.dialog [data-act="bank-get"][data-k="${a.get}"]`);
        await go('.dialog [data-act="bank-trade"]');
        return go('.dialog [data-act="close-modal"]');
      case 'offer_trade':
        await go('[data-act="open-trade"]');
        await go('.dialog [data-act="trade-tab"][data-tab="rivals"]');
        for (const k in a.give) await go(`.dialog [data-act="tr-give-add"][data-k="${k}"]`);
        for (const k in a.get) await go(`.dialog [data-act="tr-want-add"][data-k="${k}"]`);
        await go(`.dialog [data-act="tr-ask"][data-p="${a.to}"]`);
        return go('.dialog [data-act="close-modal"]');
    }
    throw new Error('no UI for ' + a.t);
  }

  // waits for the bots (running at "instant" pace) until the human has something to do
  const waitMine = () => page.waitForFunction(() => {
    const st = CL.UI.state;
    return st.phase === 'over' || CL.E.decision(st).player === 0;
  }, null, { timeout: 20000 });

  async function playGame(scenario, seed) {
    await ev(([sc, seed]) => {
      const U = CL.UI;
      U.ui.modal = null;
      Object.assign(U.settings, { scenario: sc, speed: 'instant', levels: ['hard', 'medium', 'easy'] });
      window.__box = { rng: seed };
      U.newGame(seed);
    }, [scenario, seed]);
    let moves = 0, refused = 0;
    for (let i = 0; i < 4000; i++) {
      await waitMine();
      const s = await ev(() => { const st = CL.UI.state; return { over: st.phase === 'over', seq: st.seq, dialog: !!document.querySelector('.dialog'), type: CL.E.decision(st).type }; });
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
    return ev(() => { const st = CL.UI.state; return { over: st.phase === 'over', winner: st.winner, turn: st.turn, vp: st.players.map((p) => CL.E.vp(st, p.id)), dialog: document.querySelector('#dlg-title') && document.querySelector('#dlg-title').textContent }; })
      .then((r) => Object.assign(r, { moves }));
  }

  const scens = ['outer_isles', 'mist', 'scattered', 'random'];
  for (let g = 0; g < games; g++) {
    const sc = scens[g % scens.length];
    try {
      const r = await playGame(sc, seed0 + g);
      note(`a whole game on ${sc} played through the page, the human by clicks`, r.over && /wins|You win/.test(r.dialog || ''), JSON.stringify(r));
    } catch (err) {
      note(`a whole game on ${sc} played through the page`, false, err.message);
    }
    if (errors.length) break;
  }
  note('the human used every kind of move', ['place_building', 'place_road', 'roll', 'end_turn', 'build_road', 'build_settlement', 'build_city', 'buy_dev', 'bank_trade', 'offer_trade', 'move_robber']
    .every((k) => used[k]), JSON.stringify(used));
  note('board targets were clickable without forcing', forced === 0, 'forced ' + forced);

  // ------------------------------------------------------------ individual flows
  // a fresh game, fast-forwarded to the human's main phase with a stocked hand
  const toMain = (opts) => ev((opts) => {
    const U = CL.UI, E = CL.E;
    U.ui.modal = null;
    Object.assign(U.settings, { scenario: opts.scenario || 'outer_isles', speed: 'instant' });
    U.newGame(opts.seed || 99);
    clearTimeout(U.ui.timer);
    const st = U.state, box = { rng: 5 };
    let n = 0;
    while (n++ < 3000) {
      const d = E.decision(st);
      if (d.player === 0 && d.type === (opts.stop || 'main') && st.turn >= (opts.turn || 1)) break;
      let a = d.type === 'main' ? { t: 'end_turn' } : E.randomAction(st, box);
      if (a.t === 'offer_trade') a = { t: 'end_turn' };
      E.apply(st, a);
    }
    const me = st.players[0];
    for (const k of CL.RES) { const want = (opts.hand || 4) - me.hand[k]; const m = Math.max(0, Math.min(want, st.bank[k])); st.bank[k] -= m; me.hand[k] += m; }
    U.ui.logN = st.seq; U.ui.mode = null; U.render();
    return E.decision(st).type;
  }, opts);
  const give = (cards, fresh) => ev(([cards, fresh]) => {
    const st = CL.UI.state, me = st.players[0];
    for (const c of cards) { const i = st.devDeck.indexOf(c); if (i >= 0) st.devDeck.splice(i, 1); (fresh ? me.devNew : me.dev).push(c); }
    CL.UI.render();
  }, [cards, fresh]);
  const snap = () => ev(() => { const st = CL.UI.state; return { seq: st.seq, type: CL.E.decision(st).type, mine: CL.E.decision(st).player === 0, hand: Object.assign({}, st.players[0].hand), knights: st.players[0].knights, flags: st.flags, robber: st.robber, pirate: st.pirate, modal: document.querySelector('#dlg-title') && document.querySelector('#dlg-title').textContent }; });

  await toMain({});
  await give(['monopoly'], true);
  const why = await ev(() => { const b = document.querySelector('[data-act="play-dev"][data-card="monopoly"]'); return b && b.dataset.why; });
  note('a card bought this turn explains why it cannot be played yet', /bought this card this turn/.test(why || ''), why);
  await give(['year_of_plenty', 'knight', 'road_building']);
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
  await waitMine();
  s0 = await snap();
  if (s0.type === 'preroll') {
    await go('[data-act="play-dev"][data-card="knight"]');
    s1 = await snap();
    const tg = await ev(() => ({ land: document.querySelectorAll('#board .tgt-h.danger').length, sea: document.querySelectorAll('#board .tgt-h.pirate').length }));
    note('a Knight before rolling asks for the robber or the pirate, on land or sea hexes', s1.type === 'move_thief' && tg.land > 5 && tg.sea > 5, JSON.stringify(tg));
    const sea = await ev(() => CL.E.pirateHexes(CL.UI.state)[0]);
    await go(`#board [data-h="${sea}"]`);
    let s2 = await snap();
    if (s2.type === 'steal' && s2.mine) { await go('.dialog [data-act="steal"]'); s2 = await snap(); }
    note('clicking a sea hex sails the pirate there and counts the knight', s2.pirate === sea && s2.knights === s0.knights + 1, JSON.stringify({ pirate: s2.pirate, sea, k: s2.knights }));
  } else note('a Knight before rolling', false, 'not at preroll: ' + s0.type);

  // keyboard: R rolls, then the discard / gold / main flows that follow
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

  // Road Building: two free pieces, switching between road and ship
  for (let sd = 31; sd < 60; sd++) {
    await toMain({ seed: sd, turn: 3 });
    if (await ev(() => CL.E.shipSpots(CL.UI.state, 0).length > 0 && CL.E.roadSpots(CL.UI.state, 0).length > 0)) break;
  }
  await give(['road_building']);
  await go('[data-act="play-dev"][data-card="road_building"]');
  let rb = await ev(() => ({ type: CL.E.decision(CL.UI.state).type, both: !!document.querySelector('[data-act="route"][data-k="ship"]') }));
  if (rb.both) await go('[data-act="route"][data-k="ship"]');
  const shipsBefore = await ev(() => CL.UI.state.ships.filter((x) => x === 0).length);
  for (let i = 0; i < 2; i++) {
    const t = await ev(() => { const el = document.querySelector('#board .tgt-e'); return el && el.dataset.e; });
    if (t == null) break;
    await go(`#board [data-e="${t}"]`);
  }
  const after = await ev(() => ({ type: CL.E.decision(CL.UI.state).type, ships: CL.UI.state.ships.filter((x) => x === 0).length }));
  note('Road Building places two free pieces (here ships, picked with the Road / Ship switch)', rb.type === 'free_route' && after.type === 'main' && (!rb.both || after.ships === shipsBefore + 2), JSON.stringify({ rb, after, shipsBefore }));

  // Move ship: build two ships, end the turn, then move the outer one
  for (let sd = 31; sd < 60; sd++) {
    await toMain({ seed: sd, turn: 3, hand: 6 });
    if (await ev(() => CL.E.shipSpots(CL.UI.state, 0).length > 0)) break;
  }
  for (let i = 0; i < 2; i++) {
    await modeOn('ship');
    const t = await ev(() => { const el = document.querySelector('#board .tgt-e'); return el && el.dataset.e; });
    if (t != null) await go(`#board [data-e="${t}"]`);
  }
  const fresh = await ev(() => ({ mine: CL.UI.state.ships.map((x, e) => (x === 0 ? e : -1)).filter((e) => e >= 0), why: (document.querySelector('[data-act="mode"][data-mode="move"]') || {}).dataset.why || '', movable: CL.E.movableShips(CL.UI.state, 0).length }));
  await go('#banner [data-act="end"]');
  await waitMine();
  if ((await snap()).type === 'preroll') await go('#banner [data-act="roll"]');
  for (let i = 0; i < 10; i++) { const s = await snap(); if (s.type === 'main' && s.mine) break; if (!s.mine) await waitMine(); else await doUI(await choose()); }
  const mv = await ev(() => { const st = CL.UI.state; const m = CL.E.movableShips(st, 0); return { m, to: m.length ? CL.E.shipMoveTargets(st, 0, m[0]) : [] }; });
  if (mv.m.length && mv.to.length) {
    await go('[data-act="mode"][data-mode="move"]');
    const selected = await ev(() => CL.UI.ui.mode && CL.UI.ui.mode.from);
    if (selected == null) await go(`#board [data-e="${mv.m[0]}"]`);
    const from = await ev(() => CL.UI.ui.mode.from);
    const to = await ev((from) => CL.E.shipMoveTargets(CL.UI.state, 0, from)[0], from);
    await go(`#board [data-e="${to}"]`);
    const res = await ev(([from, to]) => ({ from: CL.UI.state.ships[from], to: CL.UI.state.ships[to], moved: CL.UI.state.shipMoved, why: (document.querySelector('[data-act="mode"][data-mode="move"]') || {}).dataset.why || '' }), [from, to]);
    note('ships built this turn cannot move; next turn Move ship picks one up and sails it, once', fresh.movable === 0 && res.from == null && res.to === 0 && res.moved && /already moved/.test(res.why), JSON.stringify({ fresh, res }));
  } else note('move a ship', false, 'no movable ship in this setup ' + JSON.stringify({ mv, fresh, ships: await ev(() => CL.UI.state.ships.map((x, e) => (x === 0 ? e : -1)).filter((e) => e >= 0)), pirate: await ev(() => CL.UI.state.pirate) }));

  // a 7 with a big hand: the discard dialog
  await toMain({ seed: 77, turn: 2, hand: 4 });
  // (the engine rolls its own dice, so the discard a 7 would ask for is queued directly)
  await ev(() => { const st = CL.UI.state; st.pending.unshift({ type: 'discard', player: 0, count: Math.floor(CL.UI.handSize(st, 0) / 2) }); CL.UI.render(); });
  const d7 = await snap();
  const needD = await ev(() => CL.E.decision(CL.UI.state).count);
  const dlg = await ev(() => document.querySelector('#dlg-title').textContent);
  await doUI({ t: 'discard', cards: await ev((n) => CL.E.sampleCards(CL.UI.state.players[0].hand, n, { rng: 3 }), needD) });
  const d8 = await snap();
  note('a 7 with more than 7 cards opens the discard dialog and takes half', /Discard/.test(dlg) && SF_sum(d8.hand) === SF_sum(d7.hand) - needD, dlg + ' ' + SF_sum(d7.hand) + ' -> ' + SF_sum(d8.hand));

  // gold: a gold pick dialog takes from the bank
  await ev(() => { const st = CL.UI.state; st.pending.unshift({ type: 'gold_pick', player: 0, count: 2, reason: 'production' }); CL.UI.ui.modalHTML = ''; CL.UI.render(); });
  const g0 = await snap();
  const gt = await ev(() => document.querySelector('#dlg-title').textContent);
  await doUI({ t: 'gold', cards: { wool: 1, ore: 1 } });
  const g1 = await snap();
  note('gold field: choose any 2 resources in a dialog', /Gold/.test(gt) && g1.hand.wool === g0.hand.wool + 1 && g1.hand.ore === g0.hand.ore + 1, gt);

  // trade: bank at 4:1 and an offer to one bot
  await toMain({ seed: 12, turn: 2, hand: 5 });
  const tr0 = await snap();
  await doUI({ t: 'bank_trade', give: 'wood', get: 'ore' });
  const tr1 = await snap();
  note('bank trade through the trade dialog', tr1.hand.wood === tr0.hand.wood - (await ev(() => CL.E.tradeRatio(CL.UI.state, 0, 'wood'))) && tr1.hand.ore === tr0.hand.ore + 1, JSON.stringify([tr0.hand, tr1.hand]));
  await go('[data-act="open-trade"]');
  await go('.dialog [data-act="trade-tab"][data-tab="rivals"]');
  await go('.dialog [data-act="tr-give-add"][data-k="brick"]');
  await go('.dialog [data-act="tr-want-add"][data-k="wheat"]');
  await go('.dialog [data-act="tr-ask"][data-p="all"]');
  const msgs = await ev(() => Array.from(document.querySelectorAll('.trade-msgs li')).map((li) => li.textContent));
  await go('.dialog [data-act="close-modal"]');
  note('an offer to the other players gets an answer from each in turn', msgs.length >= 1 && msgs.every((m) => /accepts|declines/.test(m)), JSON.stringify(msgs));

  // a bot offers the human a trade
  await ev(() => { const st = CL.UI.state; st.pending.unshift({ type: 'trade_response', player: 0, from: 1, give: { ore: 1 }, get: { wood: 1 } }); CL.UI.ui.modalHTML = ''; CL.UI.render(); });
  const offT = await ev(() => document.querySelector('#dlg-title').textContent);
  await go('.dialog [data-act="respond"][data-ok="0"]');
  note('an offer from a bot opens a dialog the human can decline', /offers a trade/.test(offT) && (await snap()).type === 'main', offT);

  // hint
  await go('[data-act="hint"]');
  const hint = await ev(() => (document.querySelector('.hintbox p') || {}).textContent || '');
  note('Hint shows advice in the banner', hint.length > 5, hint.slice(0, 80));

  // rules: every tab
  await go('[data-act="open-rules"]');
  const tabs = await ev(() => Array.from(document.querySelectorAll('[data-act="rules-tab"]')).map((b) => b.dataset.tab));
  let lens = [];
  for (const t of tabs) { await go(`[data-act="rules-tab"][data-tab="${t}"]`); lens.push(await ev(() => document.querySelector('.rules').textContent.length)); }
  await go('.dialog [data-act="close-modal"]');
  note('the rulebook opens on every tab', tabs.length === 6 && lens.every((n) => n > 400), tabs.join(',') + ' ' + lens.join(','));

  // new game dialog: scenario switch redraws the preview; start uses it
  await go('[data-act="open-new"]');
  const pv0 = await ev(() => document.querySelector('.cl-preview').getAttribute('viewBox') + document.querySelector('.cl-preview').innerHTML.length);
  await go('.dialog [data-act="ng-scen"][data-id="mist"]');
  const pv1 = await ev(() => ({ vb: document.querySelector('.cl-preview').getAttribute('viewBox') + document.querySelector('.cl-preview').innerHTML.length, fog: document.querySelectorAll('.cl-preview .cl-foghex').length }));
  await page.selectOption('#ng-l0', 'easy');
  await page.fill('#ng-name', 'Tester');
  await go('.dialog [data-act="ng-start"]');
  const ng = await ev(() => { const st = CL.UI.state; return { sc: st.scenario, name: st.players[0].name, bot: st.players[1].bot, fog: st.hexes.filter((h) => h.hidden).length }; });
  note('the new-game dialog previews each scenario and starts the chosen one', pv0 !== pv1.vb && pv1.fog > 5 && ng.sc === 'mist' && ng.name === 'Tester' && ng.bot === 'easy' && ng.fog > 5, JSON.stringify(ng));

  // autosave: a reload resumes the same game
  await page.waitForTimeout(300);
  const before = await ev(() => ({ seq: CL.UI.state.seq, seed: CL.UI.state.seed }));
  await page.reload();
  await page.waitForFunction(() => window.CL && CL.UI && CL.UI.state);
  const after2 = await ev(() => ({ seq: CL.UI.state.seq, seed: CL.UI.state.seed, dialog: !!document.querySelector('.dialog') }));
  note('the game saves itself and a reload resumes it', after2.seed === before.seed && after2.seq >= before.seq && !after2.dialog, JSON.stringify([before, after2]));

  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  if (errors.length) console.log('PAGE ERRORS:\n' + errors.slice(0, 6).join('\n---\n'));
  await browser.close();
  process.exit(failed || errors.length ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });

function SF_sum(h) { return ['wood', 'brick', 'wool', 'wheat', 'ore'].reduce((n, k) => n + (h[k] || 0), 0); }
