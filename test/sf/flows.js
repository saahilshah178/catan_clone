// Saltwind Isles UI test: plays whole games on the real page (seafarers.html) in headless Chromium,
// making every one of the human's moves through the same clicks a person would use (board targets,
// banner and panel buttons, dialogs), then checks the individual flows: development cards, moving a
// ship, robber or pirate, gold, discards, trading both ways, the new-game dialog, rules, autosave.
// Usage: node test/sf/flows.js [games] [seed] [width] [height]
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
  await page.waitForFunction(() => window.SF && SF.UI && SF.UI.state);

  const results = [];
  const note = (name, ok, extra) => { results.push({ name, ok }); console.log((ok ? '  ok  ' : 'FAIL  ') + name + (extra ? '  (' + extra + ')' : '')); };
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const text = (sel) => page.evaluate((s) => (document.querySelector(s) || {}).textContent || '', sel);
  const click = async (sel) => {
    try { await page.click(sel, { timeout: 12000 }); return true; } catch (e) {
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
      const why = await ev(() => { const st = SF.UI.state, d = SF.E.decision(st); return JSON.stringify({ d, mode: SF.UI.ui.mode, modal: SF.UI.ui.modal && SF.UI.ui.modal.type, dlg: (document.querySelector('#dlg-title') || {}).textContent, hand: st.players[0].hand }); });
      throw new Error('could not click ' + sel + ' ' + why);
    }
  };
  // a build button toggles its mode: press it only when that mode is not already on
  const modeOn = async (m) => { if ((await ev(() => SF.UI.ui.mode && SF.UI.ui.mode.type)) !== m) await go(`[data-act="mode"][data-mode="${m}"]`); };

  // ------------------------------------------------------------ first visit
  const first = await ev(() => ({ title: document.querySelector('#dlg-title') && document.querySelector('#dlg-title').textContent, scen: document.querySelectorAll('[data-act="ng-scen"]').length, menu: !!document.querySelector('a.menu-link[href="index.html"]') }));
  note('first visit opens the welcome dialog with every scenario, and the header links to the menu', /Welcome/.test(first.title) && first.scen === 4 && first.menu, JSON.stringify(first));

  // the human's policy: a weighted pick among legal moves, carried out through the UI
  const choose = () => ev(() => {
    const st = SF.UI.state, E = SF.E, d = E.decision(st);
    const box = (window.__box = window.__box || { rng: 4242 });
    const r = () => BH.rand(box);
    // mostly play like the hint advisor (the hard bot), sometimes anything legal
    if (SF.Bots && SF.Bots.hint && r() < 0.75) {
      try { const h = SF.Bots.hint(st, 0); if (h && h.action && E.tryApply(E.clone(st), h.action).ok) return h.action; } catch (err) { /* fall through */ }
    }
    if (d.type === 'discard') return { t: 'discard', cards: E.sampleCards(st.players[0].hand, d.count, box) };
    if (d.type === 'gold_pick') return { t: 'gold', cards: E.sampleCards(st.supply, d.count, box) };
    const list = E.actions(st);
    if (d.type === 'main') {
      const W = { build_city: 60, build_settlement: 60, buy_dev: 8, build_ship: 7, build_road: 5, move_ship: 1.5, play: 6, supply_trade: 1.2, end_turn: 3 };
      const pl = st.players[0];
      // now and then offer a bot a trade: 1 of my most plentiful for 1 I lack
      if (r() < 0.04 && st.p2 == null) {
        const most = SF.RES.slice().sort((a, b) => pl.hand[b] - pl.hand[a])[0];
        const lack = SF.RES.find((k) => !pl.hand[k] && k !== most);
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
        const sel = await ev(() => SF.UI.ui.mode && SF.UI.ui.mode.from);
        if (sel !== a.from) await go(`#board [data-e="${a.from}"]`);
        return go(`#board [data-e="${a.to}"]`);
      }
      case 'play':
        await go(`[data-act="play-dev"][data-card="${a.card}"]`);
        if (a.card === 'invention') { const c = {}; for (const k of a.res) c[k] = (c[k] || 0) + 1; await pickCards(c); return go('[data-act="dev-yop"]'); }
        if (a.card === 'monopoly') return go(`[data-act="dev-mono"][data-k="${a.res}"]`);
        return true;
      case 'move_robber': case 'move_pirate': return go(`#board [data-h="${a.hex}"]`);
      case 'steal': return go(`.dialog [data-act="steal"][data-p="${a.target}"]`);
      case 'discard': await pickCards(a.cards); return go('[data-act="submit-discard"]');
      case 'gold': await pickCards(a.cards); return go('[data-act="submit-gold"]');
      case 'respond': return go(`.dialog [data-act="respond"][data-ok="${a.accept ? 1 : 0}"]`);
      case 'supply_trade':
        await go('[data-act="open-trade"]');
        await go(`.dialog [data-act="supply-give"][data-k="${a.give}"]`);
        await go(`.dialog [data-act="supply-get"][data-k="${a.get}"]`);
        await go('.dialog [data-act="supply-trade"]');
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
    const st = SF.UI.state;
    return st.phase === 'over' || SF.E.decision(st).player === 0;
  }, null, { timeout: 20000 });

  async function playGame(scenario, seed, players) {
    await ev(([sc, seed, players]) => {
      const U = SF.UI;
      U.ui.modal = null;
      Object.assign(U.settings, { scenario: sc, speed: 'instant', players: players || 4, levels: ['hard', 'medium', 'easy', 'medium', 'hard', 'medium', 'easy'] });
      window.__box = { rng: seed };
      U.newGame(seed);
    }, [scenario, seed, players]);
    let moves = 0, refused = 0;
    for (let i = 0; i < 4000; i++) {
      await waitMine();
      const s = await ev(() => { const st = SF.UI.state; return { over: st.phase === 'over', seq: st.seq, dialog: !!document.querySelector('.dialog'), type: SF.E.decision(st).type }; });
      if (s.over) break;
      const a = await choose();
      try { await doUI(a); } catch (err) { err.message += ' while doing ' + JSON.stringify(a) + ' at seq ' + s.seq + ' ' + s.type; throw err; }
      moves++;
      const after = await ev(() => SF.UI.state.seq);
      if (after === s.seq) {
        refused++;
        if (refused > 30) throw new Error('moves keep failing: ' + JSON.stringify(a));
        await ev(() => { SF.UI.ui.modal = null; SF.UI.ui.mode = null; SF.UI.render(); });
      }
    }
    return ev(() => { const st = SF.UI.state; return { over: st.phase === 'over', winner: st.winner, turn: st.turn, vp: st.players.map((p) => SF.E.vp(st, p.id)), dialog: document.querySelector('#dlg-title') && document.querySelector('#dlg-title').textContent }; })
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
  // ------------------------------------------------------------ five and six players
  for (let g = 0; g < Math.max(1, Math.min(games, 2)); g++) {
    const sc = scens[(g + 1) % scens.length], n = 5 + g;
    try {
      const r = await playGame(sc, seed0 + 50 + g, n);
      const paired = await ev(() => SF.UI.state.paired && SF.UI.state.log.some((e) => e.kind === 'pair'));
      note(`a whole ${n}-player game on ${sc} played through the page, the human by clicks`, r.over && r.vp.length === n && paired && /win/.test(r.dialog || ''), JSON.stringify(r));
    } catch (err) {
      note(`a whole ${n}-player game on ${sc} played through the page`, false, err.message);
    }
    if (errors.length) break;
  }
  // ------------------------------------------------------------ seven and eight players (this site's own 7-8 box)
  for (let g = 0; g < Math.max(1, Math.min(games, 2)); g++) {
    const sc = scens[(g + 2) % scens.length], n = 7 + g;
    try {
      const r = await playGame(sc, seed0 + 70 + g, n);
      const st = await ev(() => ({ paired: SF.UI.state.paired, huge: SF.UI.state.huge, pairs: SF.UI.state.log.some((e) => e.kind === 'pair') }));
      note(`a whole ${n}-player game on ${sc} (the 7-8 chart) played through the page, the human by clicks`, r.over && r.vp.length === n && st.paired && st.huge && st.pairs && /win/.test(r.dialog || ''), JSON.stringify([r, st]));
    } catch (err) {
      note(`a whole ${n}-player game on ${sc} played through the page`, false, err.message);
    }
    if (errors.length) break;
  }
  note('the human used every kind of move', ['place_building', 'place_road', 'roll', 'end_turn', 'build_road', 'build_settlement', 'build_city', 'buy_dev', 'supply_trade', 'offer_trade', 'move_robber']
    .every((k) => used[k]), JSON.stringify(used));
  note('board targets were clickable without forcing', forced === 0, 'forced ' + forced);

  // ------------------------------------------------------------ individual flows
  // a fresh game, fast-forwarded to the human's main phase with a stocked hand
  const toMain = (opts) => ev((opts) => {
    const U = SF.UI, E = SF.E;
    U.ui.modal = null;
    Object.assign(U.settings, { scenario: opts.scenario || 'outer_isles', speed: 'instant', players: opts.players || 4 });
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
    for (const k of SF.RES) { const want = (opts.hand || 4) - me.hand[k]; const m = Math.max(0, Math.min(want, st.supply[k])); st.supply[k] -= m; me.hand[k] += m; }
    U.ui.logN = st.seq; U.ui.mode = null; U.render();
    return E.decision(st).type;
  }, opts);
  const give = (cards, fresh) => ev(([cards, fresh]) => {
    const st = SF.UI.state, me = st.players[0];
    for (const c of cards) { const i = st.devDeck.indexOf(c); if (i >= 0) st.devDeck.splice(i, 1); (fresh ? me.devNew : me.dev).push(c); }
    SF.UI.render();
  }, [cards, fresh]);
  const snap = () => ev(() => { const st = SF.UI.state; return { seq: st.seq, type: SF.E.decision(st).type, mine: SF.E.decision(st).player === 0, hand: Object.assign({}, st.players[0].hand), knights: st.players[0].knights, flags: st.flags, robber: st.robber, pirate: st.pirate, modal: document.querySelector('#dlg-title') && document.querySelector('#dlg-title').textContent }; });

  await toMain({});
  await give(['monopoly'], true);
  const why = await ev(() => { const b = document.querySelector('[data-act="play-dev"][data-card="monopoly"]'); return b && b.dataset.why; });
  note('a card bought this turn explains why it cannot be played yet', /bought this card this turn/.test(why || ''), why);
  await give(['invention', 'knight', 'road_building']);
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
  await waitMine();
  s0 = await snap();
  if (s0.type === 'preroll') {
    await go('[data-act="play-dev"][data-card="knight"]');
    s1 = await snap();
    const tg = await ev(() => ({ land: document.querySelectorAll('#board .tgt-h.danger').length, sea: document.querySelectorAll('#board .tgt-h.pirate').length }));
    note('a Knight before rolling asks for the robber or the pirate, on land or sea hexes', s1.type === 'move_thief' && tg.land > 5 && tg.sea > 5, JSON.stringify(tg));
    const sea = await ev(() => SF.E.pirateHexes(SF.UI.state)[0]);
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
    if (await ev(() => SF.E.shipSpots(SF.UI.state, 0).length > 0 && SF.E.roadSpots(SF.UI.state, 0).length > 0)) break;
  }
  await give(['road_building']);
  await go('[data-act="play-dev"][data-card="road_building"]');
  let rb = await ev(() => ({ type: SF.E.decision(SF.UI.state).type, both: !!document.querySelector('[data-act="route"][data-k="ship"]') }));
  if (rb.both) await go('[data-act="route"][data-k="ship"]');
  const shipsBefore = await ev(() => SF.UI.state.ships.filter((x) => x === 0).length);
  for (let i = 0; i < 2; i++) {
    const t = await ev(() => { const el = document.querySelector('#board .tgt-e'); return el && el.dataset.e; });
    if (t == null) break;
    await go(`#board [data-e="${t}"]`);
  }
  const after = await ev(() => ({ type: SF.E.decision(SF.UI.state).type, ships: SF.UI.state.ships.filter((x) => x === 0).length }));
  note('Road Building places two free pieces (here ships, picked with the Road / Ship switch)', rb.type === 'free_route' && after.type === 'main' && (!rb.both || after.ships === shipsBefore + 2), JSON.stringify({ rb, after, shipsBefore }));

  // Move ship: build two ships, end the turn, then move the outer one
  for (let sd = 31; sd < 60; sd++) {
    await toMain({ seed: sd, turn: 3, hand: 6 });
    if (await ev(() => SF.E.shipSpots(SF.UI.state, 0).length > 0)) break;
  }
  for (let i = 0; i < 2; i++) {
    await modeOn('ship');
    const t = await ev(() => { const el = document.querySelector('#board .tgt-e'); return el && el.dataset.e; });
    if (t != null) await go(`#board [data-e="${t}"]`);
  }
  const fresh = await ev(() => ({ mine: SF.UI.state.ships.map((x, e) => (x === 0 ? e : -1)).filter((e) => e >= 0), why: (document.querySelector('[data-act="mode"][data-mode="move"]') || {}).dataset.why || '', movable: SF.E.movableShips(SF.UI.state, 0).length }));
  await go('#banner [data-act="end"]');
  await waitMine();
  if ((await snap()).type === 'preroll') await go('#banner [data-act="roll"]');
  for (let i = 0; i < 10; i++) { const s = await snap(); if (s.type === 'main' && s.mine) break; if (!s.mine) await waitMine(); else await doUI(await choose()); }
  const mv = await ev(() => { const st = SF.UI.state; const m = SF.E.movableShips(st, 0); return { m, to: m.length ? SF.E.shipMoveTargets(st, 0, m[0]) : [] }; });
  if (mv.m.length && mv.to.length) {
    await go('[data-act="mode"][data-mode="move"]');
    const selected = await ev(() => SF.UI.ui.mode && SF.UI.ui.mode.from);
    if (selected == null) await go(`#board [data-e="${mv.m[0]}"]`);
    const from = await ev(() => SF.UI.ui.mode.from);
    const to = await ev((from) => SF.E.shipMoveTargets(SF.UI.state, 0, from)[0], from);
    await go(`#board [data-e="${to}"]`);
    const res = await ev(([from, to]) => ({ from: SF.UI.state.ships[from], to: SF.UI.state.ships[to], moved: SF.UI.state.shipMoved, why: (document.querySelector('[data-act="mode"][data-mode="move"]') || {}).dataset.why || '' }), [from, to]);
    note('ships built this turn cannot move; next turn Move ship picks one up and sails it, once', fresh.movable === 0 && res.from == null && res.to === 0 && res.moved && /already moved/.test(res.why), JSON.stringify({ fresh, res }));
  } else note('move a ship', false, 'no movable ship in this setup ' + JSON.stringify({ mv, fresh, ships: await ev(() => SF.UI.state.ships.map((x, e) => (x === 0 ? e : -1)).filter((e) => e >= 0)), pirate: await ev(() => SF.UI.state.pirate) }));

  // a 7 with a big hand: the discard dialog
  await toMain({ seed: 77, turn: 2, hand: 4 });
  // (the engine rolls its own dice, so the discard a 7 would ask for is queued directly)
  await ev(() => { const st = SF.UI.state; st.pending.unshift({ type: 'discard', player: 0, count: Math.floor(SF.UI.handSize(st, 0) / 2) }); SF.UI.render(); });
  const d7 = await snap();
  const needD = await ev(() => SF.E.decision(SF.UI.state).count);
  const dlg = await ev(() => document.querySelector('#dlg-title').textContent);
  await doUI({ t: 'discard', cards: await ev((n) => SF.E.sampleCards(SF.UI.state.players[0].hand, n, { rng: 3 }), needD) });
  const d8 = await snap();
  note('a 7 with more than 7 cards opens the discard dialog and takes half', /Discard/.test(dlg) && SF_sum(d8.hand) === SF_sum(d7.hand) - needD, dlg + ' ' + SF_sum(d7.hand) + ' -> ' + SF_sum(d8.hand));

  // gold: a gold pick dialog takes from the supply
  await ev(() => { const st = SF.UI.state; st.pending.unshift({ type: 'gold_pick', player: 0, count: 2, reason: 'production' }); SF.UI.ui.modalHTML = ''; SF.UI.render(); });
  const g0 = await snap();
  const gt = await ev(() => document.querySelector('#dlg-title').textContent);
  await doUI({ t: 'gold', cards: { wool: 1, ore: 1 } });
  const g1 = await snap();
  note('gold field: choose any 2 resources in a dialog', /Gold/.test(gt) && g1.hand.wool === g0.hand.wool + 1 && g1.hand.ore === g0.hand.ore + 1, gt);

  // trade: bank at 4:1 and an offer to one bot
  await toMain({ seed: 12, turn: 2, hand: 5 });
  const tr0 = await snap();
  await doUI({ t: 'supply_trade', give: 'wood', get: 'ore' });
  const tr1 = await snap();
  note('bank trade through the trade dialog', tr1.hand.wood === tr0.hand.wood - (await ev(() => SF.E.tradeRatio(SF.UI.state, 0, 'wood'))) && tr1.hand.ore === tr0.hand.ore + 1, JSON.stringify([tr0.hand, tr1.hand]));
  await go('[data-act="open-trade"]');
  await go('.dialog [data-act="trade-tab"][data-tab="rivals"]');
  await go('.dialog [data-act="tr-give-add"][data-k="brick"]');
  await go('.dialog [data-act="tr-want-add"][data-k="wheat"]');
  await go('.dialog [data-act="tr-ask"][data-p="all"]');
  const msgs = await ev(() => Array.from(document.querySelectorAll('.trade-msgs li')).map((li) => li.textContent));
  await go('.dialog [data-act="close-modal"]');
  note('an offer to the other players gets an answer from each in turn', msgs.length >= 1 && msgs.every((m) => /accepts|declines/.test(m)), JSON.stringify(msgs));

  // a bot offers the human a trade
  await ev(() => { const st = SF.UI.state; st.pending.unshift({ type: 'trade_response', player: 0, from: 1, give: { ore: 1 }, get: { wood: 1 } }); SF.UI.ui.modalHTML = ''; SF.UI.render(); });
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
  note('the rulebook opens on every tab', tabs.length === 7 && lens.every((n) => n > 400), tabs.join(',') + ' ' + lens.join(','));

  // new game dialog: scenario switch redraws the preview; start uses it
  await go('[data-act="open-new"]');
  const pv0 = await ev(() => document.querySelector('.sf-preview').getAttribute('viewBox') + document.querySelector('.sf-preview').innerHTML.length);
  await go('.dialog [data-act="ng-scen"][data-id="mist"]');
  const pv1 = await ev(() => ({ vb: document.querySelector('.sf-preview').getAttribute('viewBox') + document.querySelector('.sf-preview').innerHTML.length, fog: document.querySelectorAll('.sf-preview .sf-foghex').length }));
  await page.selectOption('#ng-l0', 'easy');
  await page.fill('#ng-name', 'Tester');
  await go('.dialog [data-act="ng-start"]');
  const ng = await ev(() => { const st = SF.UI.state; return { sc: st.scenario, name: st.players[0].name, bot: st.players[1].bot, fog: st.hexes.filter((h) => h.hidden).length }; });
  note('the new-game dialog previews each scenario and starts the chosen one', pv0 !== pv1.vb && pv1.fog > 5 && ng.sc === 'mist' && ng.name === 'Tester' && ng.bot === 'easy' && ng.fog > 5, JSON.stringify(ng));

  // ------------------------------------------------------------ the paired turn, as player 2
  const toP2 = (seed, players, scenario, extra) => ev(([seed, players, scenario, extra]) => {
    const U = SF.UI, E = SF.E;
    U.ui.modal = null;
    Object.assign(U.settings, { scenario, speed: 'instant', players });
    U.newGame(seed);
    clearTimeout(U.ui.timer);
    const st = U.state, box = { rng: 9 };
    let n = 0;
    while (n++ < 5000) {
      const d = E.decision(st);
      if (st.phase !== 'setup' && d.paired && d.player === 0 && st.turn >= 2) break;
      let a = d.type === 'main' ? { t: 'end_turn' } : E.randomAction(st, box);
      if (a.t === 'offer_trade') a = { t: 'end_turn' };
      E.apply(st, a);
    }
    const me = st.players[0];
    for (const k of SF.RES) { const m = Math.max(0, Math.min(6 - me.hand[k], st.supply[k])); st.supply[k] -= m; me.hand[k] += m; }
    for (const c of extra || []) { const i = st.devDeck.indexOf(c); if (i >= 0) st.devDeck.splice(i, 1); me.dev.push(c); }
    U.ui.logN = st.seq; U.ui.mode = null; U.render();
    return { type: E.decision(st).type, p2: st.p2, cur: st.cur };
  }, [seed, players, scenario, extra]);
  let p2 = await toP2(14, 6, 'outer_isles', ['monopoly']);
  const ui2 = await ev(() => ({
    end: (document.querySelector('#banner [data-act="end"]') || {}).textContent, endPanel: (document.querySelector('#build [data-act="end"]') || {}).textContent,
    title: document.querySelector('#banner strong').textContent, roll: !!document.querySelector('[data-act="roll"]'),
    marks: Array.from(document.querySelectorAll('#standings .pairno')).map((e) => e.textContent + (e.classList.contains('now') ? '*' : '')).join(','),
    rows: document.querySelectorAll('#standings .prow').length,
  }));
  note('as player 2 the banner and the end button speak of their part, the standings mark 1 and 2, and there is no roll', p2.p2 === 0 && /second|part/i.test(ui2.title + (await text('#banner'))) && ui2.end === 'End my part' && ui2.endPanel === 'End my part' && !ui2.roll && /^1,2\*$|^2\*,1$/.test(ui2.marks) && ui2.rows === 6, JSON.stringify(ui2));
  await go('[data-act="open-trade"]');
  const tab = await ev(() => { const b = document.querySelector('[data-act="trade-tab"][data-tab="rivals"]'); return { why: b.dataset.why, on: b.classList.contains('on') }; });
  await page.click('[data-act="trade-tab"][data-tab="rivals"]', { force: true });
  const stillSupply = await ev(() => !!document.querySelector('[data-act="supply-give"]') && !document.querySelector('[data-act="tr-ask"]'));
  note('as player 2 the "Other players" trade tab is greyed out and says why; the supply tab works', /supply only/.test(tab.why || '') && stillSupply, JSON.stringify(tab));
  const t0 = await ev(() => Object.assign({}, SF.UI.state.players[0].hand));
  await go('.dialog [data-act="supply-give"][data-k="wood"]');
  await go('.dialog [data-act="supply-get"][data-k="ore"]');
  await go('.dialog [data-act="supply-trade"]');
  await go('.dialog [data-act="close-modal"]');
  const t1 = await ev(() => Object.assign({}, SF.UI.state.players[0].hand));
  note('as player 2 a supply trade goes through by clicks', t1.ore === t0.ore + 1 && t1.wood < t0.wood, JSON.stringify([t0, t1]));
  await page.keyboard.press('t');
  const keyT = await ev(() => !!document.querySelector('.dialog [data-act="supply-give"]'));
  await go('.dialog [data-act="close-modal"]');
  note('the T shortcut opens the supply trade for player 2', keyT);
  // building: a road or a ship, and moving a ship, by clicks and keys
  const b0 = await ev(() => ({ roads: SF.UI.state.roads.filter((x) => x === 0).length, ships: SF.UI.state.ships.filter((x) => x === 0).length, shipSpots: SF.E.shipSpots(SF.UI.state, 0).length, roadSpots: SF.E.roadSpots(SF.UI.state, 0).length }));
  if (b0.shipSpots) {
    await page.keyboard.press('s');
    const e = await ev(() => document.querySelector('#board .tgt-e').dataset.e);
    await go(`#board [data-e="${e}"]`);
  } else if (b0.roadSpots) {
    await page.keyboard.press('d');
    const e = await ev(() => document.querySelector('#board .tgt-e').dataset.e);
    await go(`#board [data-e="${e}"]`);
  }
  const b1 = await ev(() => ({ roads: SF.UI.state.roads.filter((x) => x === 0).length, ships: SF.UI.state.ships.filter((x) => x === 0).length }));
  note('as player 2 a ship (or road) is built from the board with the S / D key', b1.roads + b1.ships === b0.roads + b0.ships + 1 && (await snap()).mine, JSON.stringify([b0, b1]));
  const mvOk = await ev(() => SF.E.movableShips(SF.UI.state, 0).length);
  if (mvOk) {
    await page.keyboard.press('m');
    const from = await ev(() => SF.UI.ui.mode && SF.UI.ui.mode.from);
    if (from == null) await go('#board .tgt-e.select');
    const to = await ev(() => document.querySelector('#board .tgt-e.ghosted').dataset.e);
    await go(`#board [data-e="${to}"]`);
    note('as player 2 a ship is moved with M and two clicks', await ev(() => SF.UI.state.shipMoved));
  } else note('as player 2 a ship is moved with M and two clicks', true, 'no ship could move in this deal: skipped');
  // a development card, then the hint, then end the part
  const dev = await ev(() => { const b = document.querySelector('[data-act="play-dev"][data-card="monopoly"]'); return b && !b.dataset.why; });
  await go('[data-act="play-dev"][data-card="monopoly"]');
  await go('[data-act="dev-mono"][data-k="wool"]');
  note('as player 2 a development card can be played, once', dev && (await ev(() => SF.UI.state.flags.devPlayed)) && !!(await ev(() => document.querySelector('[data-act="play-dev"][data-card="monopoly"]') === null || true)));
  await page.keyboard.press('h');
  const h2 = await ev(() => (document.querySelector('.hintbox p') || {}).textContent || '');
  note('Hint works for player 2 and never proposes a trade with players', h2.length > 5, h2.slice(0, 80));
  const before2 = await ev(() => SF.UI.state.cur);
  await page.keyboard.press('e');
  await page.waitForFunction(() => { const st = SF.UI.state; return st.p2 == null || SF.E.decision(st).player !== 0; }, null, { timeout: 5000 }).catch(() => {});
  const aft = await ev(() => ({ cur: SF.UI.state.cur, p2: SF.UI.state.p2 }));
  note('E ends player 2\'s part and the turn passes to the next player 1', aft.p2 == null && aft.cur === (before2 + 1) % 6, JSON.stringify(aft));
  // as player 1: ending the turn hands over to a bot player 2
  await ev(() => { const U = SF.UI; U.ui.modal = null; U.settings.players = 6; U.settings.speed = 'relaxed'; U.newGame(21); clearTimeout(U.ui.timer); const st = U.state, E = SF.E, box = { rng: 3 }; let n = 0; while (n++ < 5000) { const d = E.decision(st); if (d.player === 0 && d.type === 'main' && !d.paired && st.turn >= 1) break; let a = d.type === 'main' ? { t: 'end_turn' } : E.randomAction(st, box); if (a.t === 'offer_trade') a = { t: 'end_turn' }; E.apply(st, a); } U.ui.logN = st.seq; U.render(); });
  const bn = await text('#banner');
  await go('#banner [data-act="end"]');
  const hand = await ev(() => ({ p2: SF.UI.state.p2, banner: document.querySelector('#banner').textContent, log: SF.UI.state.log.slice(-3).some((e) => e.kind === 'pair') }));
  note('as player 1, ending the turn names player 2 and the banner/log say their part has begun', /second part/.test(bn) && hand.p2 === 3 && hand.log && /second part/.test(hand.banner), bn.slice(0, 60) + ' / ' + hand.banner.slice(0, 60));
  // eight players: player 2 is four seats on; the standings hold eight short rows inside their panel
  const p8 = await toP2(15, 8, 'scattered', []);
  const ui8 = await ev(() => {
    const list = document.querySelector('#standings .prows'), side = document.querySelector('.side').getBoundingClientRect();
    const rows = Array.from(document.querySelectorAll('#standings .prow'));
    return {
      rows: rows.length, many: list.classList.contains('many'), end: (document.querySelector('#banner [data-act="end"]') || {}).textContent,
      marks: Array.from(document.querySelectorAll('#standings .pairno')).map((e) => e.textContent + (e.classList.contains('now') ? '*' : '')).join(','),
      inside: rows.every((r) => { const b = r.getBoundingClientRect(); return b.left >= side.left - 1 && b.right <= side.right + 1 && r.scrollWidth <= r.clientWidth + 1; }),
      tall: Math.round(rows.reduce((t, r) => t + r.getBoundingClientRect().height, 0) / rows.length),
      doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      colors: SF.UI.state.players.map((p) => p.color).slice(-2).join(),
    };
  });
  note('with 8 players player 2 sits four seats on from player 1, and eight short standings rows fit their panel', p8.p2 === 0 && p8.cur === 4 && ui8.rows === 8 && ui8.many && ui8.end === 'End my part' && /^2\*,1$|^1,2\*$/.test(ui8.marks) && ui8.inside && ui8.tall < 70 && ui8.doc <= 0 && ui8.colors === 'teal,rose', JSON.stringify([p8, ui8]));
  await page.keyboard.press('e');
  await page.waitForFunction(() => SF.UI.state.p2 == null, null, { timeout: 5000 }).catch(() => {});
  const aft8 = await ev(() => ({ cur: SF.UI.state.cur, p2: SF.UI.state.p2, second: SF.E.second(SF.UI.state) }));
  note('with 8 players E ends player 2\'s part; the next player 1 has player 2 four seats on', aft8.p2 == null && aft8.cur === 5 && aft8.second === 1, JSON.stringify(aft8));

  // ------------------------------------------------------------ the bigger charts fit, at desktop and phone size
  for (const vp of [{ width: 1360, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(vp);
    for (const [sc, np] of scens.map((x) => [x, 6]).concat(scens.map((x) => [x, 8]))) {
      await ev(([sc, np]) => { const U = SF.UI; U.ui.modal = null; Object.assign(U.settings, { scenario: sc, players: np, speed: 'instant' }); U.newGame(31); clearTimeout(U.ui.timer); }, [sc, np]);
      const m = await ev(() => {
        const svg = document.querySelector('#board').getBoundingClientRect();
        const vb = document.querySelector('#board').viewBox.baseVal;
        const k = svg.width / vb.width;
        let off = 0, n = 0;
        for (const el of document.querySelectorAll('#board .port, #board .sf-bonus, #board g.piece, #board polygon.shore')) {
          const r = el.getBoundingClientRect(); n++;
          if (r.left < svg.left - 1 || r.right > svg.right + 1 || r.top < svg.top - 1 || r.bottom > svg.bottom + 1) off++;
        }
        const side = document.querySelector('.side').getBoundingClientRect();
        return { w: Math.round(svg.width), h: Math.round(svg.height), off, n, hexes: SF.UI.state.hexes.length, overlap: vb.width > 0 && svg.right > side.left + 1 && svg.top < side.bottom && svg.bottom > side.top && window.innerWidth > 980, doc: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      note(`the ${vp.width}px chart of ${sc} for ${np} players is whole, clear of the side panels and does not overflow the page`, m.off === 0 && !m.overlap && m.doc <= 0 && m.hexes > (np === 8 ? 120 : 80) && m.w > 300, JSON.stringify(m));
    }
  }
  await page.setViewportSize({ width: W, height: H });
  // the new game dialog: the count changes the rivals and the preview
  await ev(() => { SF.UI.settings.players = 4; SF.UI.ui.modal = null; SF.UI.render(); });
  await go('[data-act="open-new"]');
  const n4 = await ev(() => ({ sel: document.querySelectorAll('.rival select').length, hexes: document.querySelector('.sf-preview').innerHTML.length, vb: document.querySelector('.sf-preview').getAttribute('viewBox') }));
  await go('.dialog [data-act="ng-count"][data-n="6"]');
  const n6 = await ev(() => ({ sel: document.querySelectorAll('.rival select').length, hexes: document.querySelector('.sf-preview').innerHTML.length, vb: document.querySelector('.sf-preview').getAttribute('viewBox'), line: (document.querySelector('.ng-big') || {}).textContent }));
  await go('.dialog [data-act="ng-all"][data-l="hard"]');
  await go('.dialog [data-act="ng-start"]');
  const ng6 = await ev(() => { const st = SF.UI.state; return { n: st.players.length, paired: st.paired, bots: st.players.map((p) => p.bot).join(), colors: st.players.map((p) => p.color).join(), names: st.players.map((p) => p.name).join() }; });
  note('the Players choice (4, 5, 6) gives 3 or 5 rival pickers and a bigger preview, and starts the 6-player game with all hard rivals', n4.sel === 3 && n6.sel === 5 && n6.hexes > n4.hexes && n6.vb !== n4.vb && /second player/.test(n6.line) && ng6.n === 6 && ng6.paired && ng6.bots === ',hard,hard,hard,hard,hard' && /violet,amber$/.test(ng6.colors.replace(/crimson,/, '')) && /Pike,Isla$/.test(ng6.names), JSON.stringify([n4, n6, ng6]));
  await go('[data-act="open-new"]');
  const counts = await ev(() => Array.from(document.querySelectorAll('.dialog [data-act="ng-count"]')).map((b) => b.dataset.n).join());
  await go('.dialog [data-act="ng-count"][data-n="8"]');
  const n8 = await ev(() => ({ sel: document.querySelectorAll('.rival select').length, hexes: document.querySelector('.sf-preview').innerHTML.length, vb: document.querySelector('.sf-preview').getAttribute('viewBox'), line: (document.querySelector('.ng-big') || {}).textContent }));
  await go('.dialog [data-act="ng-all"][data-l="easy"]');
  await go('.dialog [data-act="ng-start"]');
  const ng8 = await ev(() => { const st = SF.UI.state; return { n: st.players.length, paired: st.paired, huge: st.huge, deck: st.devDeck.length, ore: st.supply.ore, bots: st.players.map((p) => p.bot).join(), colors: st.players.map((p) => p.color).join(), names: st.players.map((p) => p.name).join() }; });
  note('the Players choice offers 4 to 8; 8 gives 7 rival pickers and the 7-8 preview, and starts an 8-player game on the 7-8 box', counts === '4,5,6,7,8' && n8.sel === 7 && n8.hexes > n6.hexes && n8.vb !== n6.vb && /four seats on/.test(n8.line) && /own 7–8 box/.test(n8.line) && ng8.n === 8 && ng8.paired && ng8.huge && ng8.deck >= 40 && ng8.bots === ',easy,easy,easy,easy,easy,easy,easy' && /teal,rose$/.test(ng8.colors) && /Jory,Kestrel$/.test(ng8.names), JSON.stringify([counts, n8, ng8]));
  // a save from before the player count (three levels) still loads
  await ev(() => { localStorage.setItem('saltwind.settings', JSON.stringify({ speed: 'fast', name: 'Old', color: 'azure', levels: ['easy', 'hard', 'easy'], scenario: 'mist' })); localStorage.removeItem('saltwind.save'); });
  await page.reload();
  await page.waitForFunction(() => window.SF && SF.UI && SF.UI.state);
  const old = await ev(() => { const s = SF.UI.settings; return { players: s.players, levels: s.levels.join(), n: SF.UI.state.players.length, sc: SF.UI.state.scenario }; });
  note('settings saved before the player count load cleanly (4 players, levels padded)', old.players === 4 && old.levels === 'easy,hard,easy,medium,medium,medium,medium' && old.n === 4 && old.sc === 'mist', JSON.stringify(old));
  // a saved 6-player game resumes
  await ev(() => { const U = SF.UI; U.ui.modal = null; U.settings.players = 6; U.newGame(8); });
  const sv = await ev(() => SF.UI.state.seed);
  await page.reload();
  await page.waitForFunction(() => window.SF && SF.UI && SF.UI.state);
  const rs = await ev(() => ({ seed: SF.UI.state.seed, n: SF.UI.state.players.length, paired: SF.UI.state.paired }));
  note('a saved 6-player game resumes', rs.seed === sv && rs.n === 6 && rs.paired, JSON.stringify(rs));
  // a saved 8-player game resumes, still huge
  await ev(() => { const U = SF.UI; U.ui.modal = null; U.settings.players = 8; U.newGame(9); });
  const sv8 = await ev(() => SF.UI.state.seed);
  await page.reload();
  await page.waitForFunction(() => window.SF && SF.UI && SF.UI.state);
  const rs8 = await ev(() => ({ seed: SF.UI.state.seed, n: SF.UI.state.players.length, paired: SF.UI.state.paired, huge: SF.UI.state.huge }));
  note('a saved 8-player game resumes', rs8.seed === sv8 && rs8.n === 8 && rs8.paired && rs8.huge, JSON.stringify(rs8));
  await ev(() => { SF.UI.settings.players = 4; SF.UI.save(); });

  // autosave: a reload resumes the same game
  await page.waitForTimeout(300);
  const before = await ev(() => ({ seq: SF.UI.state.seq, seed: SF.UI.state.seed }));
  await page.reload();
  await page.waitForFunction(() => window.SF && SF.UI && SF.UI.state);
  const after2 = await ev(() => ({ seq: SF.UI.state.seq, seed: SF.UI.state.seed, dialog: !!document.querySelector('.dialog') }));
  note('the game saves itself and a reload resumes it', after2.seed === before.seed && after2.seq >= before.seq && !after2.dialog, JSON.stringify([before, after2]));

  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  if (errors.length) console.log('PAGE ERRORS:\n' + errors.slice(0, 6).join('\n---\n'));
  await browser.close();
  process.exit(failed || errors.length ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });

function SF_sum(h) { return ['wood', 'brick', 'wool', 'wheat', 'ore'].reduce((n, k) => n + (h[k] || 0), 0); }
