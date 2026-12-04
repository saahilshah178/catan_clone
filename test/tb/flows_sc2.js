// Traders & Barbarians UI test for the Barbarian Attack and Traders & Barbarians plug-ins
// (src/tb/ui/sc_barbarians.js, src/tb/ui/sc_traders.js): every scenario move is made on the real page
// (traders.html, headless Chromium) by the clicks a person would use, then one whole game of each scenario is
// played the same way, and the key moments are photographed at 1360×900 and 390×844.
//   Barbarian Attack: a build and the step-by-step attack (dice, landings, a conquest, a tipped building), each
//   development card revealed and played (Knighthood on a castle side, Swift Knight, Capture, Treason twice and
//   from the supply), knight moves at the end of the turn (castle knight must move, distances, the wheat
//   option), the battle report (prisoners, loss die and castle colour, fallen knight and its gold), the 7's
//   steal, and Catan for Two (neutral knight, the token move of a barbarian).
//   Traders & Barbarians: wagon upgrade, the wagon move (wheat, a rival's road and its fee, drive-off and the
//   barbarian's new side, delivery and pickup), Swift Journey's second move, barbarian moves after a 7 (with a
//   steal) and a Knight, and Catan for Two's commodity -> barbarian action.
//   Five and six players: two castles, the 37-hex Traders island with its seven commodity hexes and stacks, the
//   human as player 2 (moving knights, and upgrading and driving the wagon, at the end of their part), the
//   bigger islands on a phone, and a whole 6-player game of each.
//   Seven and eight players (this game's own 7–8 box): three castles on the 44-hex island, the 52-hex Traders
//   island with eight commodity hexes and four barbarians, player 2 four seats on, both on a phone, and a whole
//   game of each for 7 and for 8.
// Usage: node test/tb/flows_sc2.js [seed]      (SHOTS=dir for the screenshots; default: no screenshots)
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const seed0 = parseInt(process.argv[2] || '5', 10);
const PAGE = 'file://' + path.join(__dirname, '..', '..', 'traders.html');
const SHOTS = process.env.SHOTS || '';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message + '\n' + (e.stack || '')));
  await page.goto(PAGE);
  await page.waitForFunction(() => window.TB && TB.UI && TB.UI.state);

  const results = [];
  const note = (name, ok, extra) => { results.push({ name, ok: !!ok }); console.log((ok ? '  ok  ' : 'FAIL  ') + name + (extra && !ok ? '  (' + String(extra).slice(0, 600) + ')' : '')); };
  const ev = (fn, arg) => page.evaluate(fn, arg);
  await ev(() => { window.__norm = (a) => JSON.stringify(a, Object.keys(a).sort()); });
  let forced = 0;
  const go = async (sel) => {
    try { await page.click(sel, { timeout: 2500 }); return true; } catch (e) {
      if (process.env.WHY) console.log(e.message.split('\n').slice(0, 12).join('\n'));
      try { await page.click(sel, { timeout: 800, force: true }); forced++; console.log('    (had to force a click on ' + sel + ')'); return true; } catch (e2) {
        const why = await ev(() => { const st = TB.UI.state, d = TB.E.decision(st); return JSON.stringify({ d, mode: TB.UI.ui.mode, dlg: (document.querySelector('#dlg-title') || {}).textContent, banner: (document.querySelector('#banner strong') || {}).textContent }); });
        throw new Error('could not click ' + sel + ' ' + why);
      }
    }
  };
  const has = (sel) => ev((s) => !!document.querySelector(s), sel);
  const count = (sel) => ev((s) => document.querySelectorAll(s).length, sel);
  const seq = () => ev(() => TB.UI.state.seq);
  const dec = () => ev(() => TB.E.decision(TB.UI.state));
  const bannerTitle = () => ev(() => (document.querySelector('#banner strong') || {}).textContent || '');
  const title = () => ev(() => (document.querySelector('#dlg-title') || {}).textContent || '');
  const modeOn = async (m) => { if ((await ev(() => TB.UI.ui.mode && TB.UI.ui.mode.type)) !== m) await go(`[data-act="mode"][data-mode="${m}"]`); };
  const shot = async (name, full) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: !!full }); };
  const noSideScroll = () => ev(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  const play2 = require('./sc2_ui.js')({ ev, go, has, seq });
  const sum = (h) => ['wood', 'brick', 'wool', 'wheat', 'ore'].reduce((n, k) => n + (h[k] || 0), 0);

  // a fresh game fast-forwarded to the human's main phase (turn >= opts.turn), hand stocked with opts.hand of each
  const toMain = (opts) => ev((opts) => {
    const U = TB.UI, E = TB.E;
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
    for (const k of TB.RES) { const want = (opts.hand == null ? 4 : opts.hand) - me.hand[k]; const m = Math.max(-me.hand[k], Math.min(want, st.supply[k])); st.supply[k] -= m; me.hand[k] += m; }
    U.ui.logN = st.seq; U.ui.mode = null; U.ui.trade = null; U.ui.modalHTML = ''; U.render();
    return E.decision(st).type;
  }, opts);
  // wait for the human's turn (preroll or main), turning down any trade offer on the way
  async function myTurn(types) {
    for (let i = 0; i < 80; i++) {
      await page.waitForFunction(() => TB.E.decision(TB.UI.state).player === 0 || TB.UI.state.phase === 'over', null, { timeout: 30000 });
      const d = await dec();
      if (types.includes(d.type)) return d;
      if (d.type === 'trade_response') await go('.dialog [data-act="respond"][data-ok="0"]');
      else if (d.type === 'main') await go('#banner [data-act="end"]');
      else await ev(() => TB.UI.act(TB.E.randomAction(TB.UI.state, { rng: 99 })));
    }
    return dec();
  }
  const redraw = () => ev(() => { TB.UI.ui.modalHTML = ''; TB.UI.render(); });

  // ================================================================ BARBARIAN ATTACK
  console.log('Barbarian Attack');
  await toMain({ scenario: 'barbarians', seed: seed0 + 1, turn: 2 });
  // a build: rig the three barbarian rolls onto coastal hexes; the last one conquers a hex with a rival building on it
  const setup = await ev(() => {
    const st = TB.UI.state, E = TB.E, T = E.topo(st), L = st.layout;
    const coast = L.coastal.filter((h) => st.hexes[h].num !== 7);
    const byNum = {};
    for (const h of coast) byNum[st.hexes[h].num] = h;
    const nums = Object.keys(byNum).map(Number).filter((n) => n !== 7).slice(0, 3);
    const pair = (n) => (n <= 7 ? [1, n - 1] : [n - 6, 6]);
    for (const h of coast) st.hexes[h].barbarians = 0, st.hexes[h].conquered = false;
    const victim = byNum[nums[2]];
    st.hexes[victim].barbarians = 2;
    // a rival settlement on a corner that touches only the victim hex (and the sea)
    const lone = T.hexes[victim].v.find((v) => T.verts[v].hexes.filter((h) => E.isLand(st, h)).length === 1 && !st.buildings[v]);
    if (lone != null) st.buildings[lone] = { p: 1, type: 'settlement' };
    st.diceQueue = nums.map(pair);
    TB.UI.render();
    return { nums, victim, lone, city: E.citySpots(st, 0)[0] };
  });
  await modeOn('city');
  await go(`#board [data-v="${setup.city}"]`);
  const atk = await ev((s) => {
    const st = TB.UI.state;
    return {
      rows: document.querySelectorAll('#tbb-show .tbb-rolls li').length, dice: document.querySelectorAll('#tbb-show .tbb-die.barb').length,
      head: (document.querySelector('#tbb-show strong') || {}).textContent, conq: !!st.hexes[s.victim].conquered,
      ribbon: document.querySelectorAll('#board .tbb-ribbon').length, tipped: document.querySelectorAll('#board .piece.conquered').length,
      barbs: document.querySelectorAll('#board .tbb-barb').length, total: st.hexes.reduce((n, h) => n + (h.barbarians || 0), 0),
      log: st.log.filter((e) => e.kind === 'attack').length, toast: Array.from(document.querySelectorAll('#toast .toast')).map((t) => t.textContent).join(' | '),
    };
  }, setup);
  note('a city build sets off a barbarian attack shown step by step: three rolls with their own (black) dice, apart from the tray\'s red and yellow, the landings and the conquest',
    atk.rows === 3 && atk.dice === 6 && /Barbarian attack/.test(atk.head) && atk.conq && atk.log === 3 && /conquer/.test(atk.toast), JSON.stringify(atk));
  note('barbarians stand on their coastal hexes (one figure each, count badges); the conquered hex is marked and its lone building tipped over',
    atk.barbs === atk.total && atk.ribbon >= 1 && (setup.lone == null || atk.tipped >= 1), JSON.stringify(atk));
  await page.waitForTimeout(1600);
  await shot('ba-attack-1360');

  // development cards, played the moment they are bought
  const buy = async (card) => {
    await ev((card) => {
      const st = TB.UI.state, me = st.players[0];
      const i = st.devDeck.indexOf(card);
      if (i > 0) { st.devDeck.splice(i, 1); st.devDeck.unshift(card); } else if (i < 0) st.devDeck.unshift(card);
      for (const k of ['wool', 'wheat', 'ore']) if (me.hand[k] < 1) me.hand[k] = 1;
      TB.UI.render();
    }, card);
    await page.waitForSelector('[data-act="buy-dev"]:not([aria-disabled])', { timeout: 5000 }).catch(() => null);
    await go('[data-act="buy-dev"]');
    return ev(() => ({ reveal: (document.querySelector('#tbb-show .tbb-reveal strong') || {}).textContent || '', art: !!document.querySelector('#tbb-show .tbb-cardart svg'), banner: (document.querySelector('#banner strong') || {}).textContent, mini: !!document.querySelector('#banner .tbb-mini svg'), d: TB.E.decision(TB.UI.state) }));
  };
  // Knighthood: castle sides light up
  let r = await buy('knighthood');
  const kh = await ev(() => {
    const st = TB.UI.state, ce = TB.SC.barbarians.castleEdges(st);
    const tg = Array.from(document.querySelectorAll('#board .tgt-e')).map((x) => +x.dataset.e);
    return { tg, castle: tg.every((e) => ce.includes(e)) && tg.length === ce.filter((e) => st.knights[e] == null).length };
  });
  await go(`#board [data-e="${kh.tg[0]}"]`);
  const kh2 = await ev((e) => TB.UI.state.knights[e], kh.tg[0]);
  note('Knighthood: the card is revealed with its art, only the empty castle sides glow, and the click places the knight',
    /Knighthood/.test(r.reveal) && r.art && r.mini && r.d.type === 'place_knight' && kh.castle && kh2 === 0, JSON.stringify([r, kh, kh2]));
  // Swift Knight: any free side
  r = await buy('swift_knight');
  const sk = await ev(() => { const st = TB.UI.state; const tg = Array.from(document.querySelectorAll('#board .tgt-e')).map((x) => +x.dataset.e); return { n: tg.length, free: tg.every((e) => st.knights[e] == null), e: tg.find((e) => TB.E.topo(st).edges[e].hexes.some((h) => st.layout.coastal.includes(h)) && !TB.SC.barbarians.castleEdges(st).includes(e)) }; });
  await go(`#board [data-e="${sk.e}"]`);
  note('Swift Knight: every side without a knight glows; the knight lands where clicked',
    /Swift Knight/.test(r.reveal) && /Swift Knight/.test(r.banner) && sk.n > 40 && sk.free && (await ev((e) => TB.UI.state.knights[e], sk.e)) === 0, JSON.stringify([r, sk]));
  // Capture: hexes with barbarians
  const pr0 = await ev(() => TB.UI.state.players[0].prisoners);
  r = await buy('capture');
  const cap = await ev(() => { const st = TB.UI.state; const tg = Array.from(document.querySelectorAll('#board .tgt-h')).map((x) => +x.dataset.h); return { tg, ok: tg.every((h) => st.hexes[h].barbarians > 0) }; });
  await go(`#board [data-h="${cap.tg[0]}"]`);
  note('Capture: coastal hexes with barbarians glow; the click takes a prisoner', /Capture/.test(r.reveal) && cap.ok && cap.tg.length > 0 && (await ev(() => TB.UI.state.players[0].prisoners)) === pr0 + 1, JSON.stringify([r, cap]));
  // Treason: two moves, from -> to
  await ev(() => { const st = TB.UI.state, c = st.layout.coastal; for (const h of c) { st.hexes[h].barbarians = 0; st.hexes[h].conquered = false; } st.hexes[c[0]].barbarians = 1; st.hexes[c[1]].barbarians = 2; st.hexes[c[2]].barbarians = 1; TB.UI.render(); });
  const g0 = await ev(() => TB.UI.state.players[0].gold);
  r = await buy('treason');
  const tr = { gold: (await ev(() => TB.UI.state.players[0].gold)) - g0, b1: await bannerTitle() };
  const opts1 = await ev(() => TB.E.actions(TB.UI.state));
  const m1 = opts1[0];
  tr.froms = await count('#board .tgt-h');
  await play2(m1, r.d);
  tr.b2 = await bannerTitle();
  const opts2 = await ev(() => TB.E.actions(TB.UI.state));
  const m2 = opts2[0];
  await play2(m2, await dec());
  tr.after = await ev(() => TB.E.decision(TB.UI.state).type);
  note('Treason: 2 gold, then two moves picked on the board (from, then to), counted on the banner',
    /Treason/.test(r.reveal) && tr.gold === 2 && /1 of 2/.test(tr.b1) && /2 of 2/.test(tr.b2) && tr.froms >= 2 && tr.after === 'main', JSON.stringify(tr));
  // Treason with an empty coast: the barbarians come from the supply
  await ev(() => { const st = TB.UI.state; for (const h of st.layout.coastal) { st.hexes[h].barbarians = 0; st.hexes[h].conquered = false; } TB.UI.render(); });
  const sup0 = await ev(() => TB.UI.state.barbSupply);
  r = await buy('treason');
  const sdet = await ev(() => document.querySelector('#banner .banner-text span').textContent);
  for (let i = 0; i < 2; i++) { const a = (await ev(() => TB.E.actions(TB.UI.state)))[0]; await play2(a, await dec()); }
  note('Treason with no barbarian on the coast: the banner says they come from the supply; two land', /supply/.test(sdet) && (await ev(() => TB.UI.state.barbSupply)) === sup0 - 2, sdet);
  await shot('ba-panel-1360');

  // knight moves at the end of the turn, then the battle report
  const kset = await ev(() => {
    const st = TB.UI.state, E = TB.E, T = E.topo(st), M = TB.SC.barbarians;
    st.knights = {};
    for (const h of st.layout.coastal) { st.hexes[h].barbarians = 0; st.hexes[h].conquered = false; }
    const ce = M.castleEdges(st);
    st.knights[ce[0]] = 0; // must move
    // a battle: hex H with 1 barbarian and two of my knights on two sides with different orientations
    const H = st.layout.coastOrder[4];
    st.hexes[H].barbarians = 1;
    const sides = T.hexes[H].e.filter((e) => E.roadEdgeOk(st, e));
    st.knights[sides[0]] = 0;
    const e2 = sides.find((e) => T.edges[e].orient !== T.edges[sides[0]].orient);
    st.knights[e2] = 0;
    // one more knight far away, to move with wheat
    const far = T.edges.find((ed) => E.roadEdgeOk(st, ed.id) && st.knights[ed.id] == null && !ed.hexes.includes(H) && M.knightDests(st, ed.id, 5).some((x) => x.dist >= 4) && !ce.includes(ed.id) && ed.hexes.every((h) => T.hexes[ce[0]] == null || true));
    st.knights[far.id] = 0;
    st.players[0].hand.wheat = 1;
    // loss die: the orientation of the first side of H
    const col = st.layout.castleEdges.find((c) => c.orient === T.edges[sides[0]].orient);
    st.dieQueue = [col.dice[0]];
    st.players[0].gold = 0;
    TB.UI.render();
    return { H, s0: sides[0], s1: e2, far: far.id, castle: ce[0], die: col.dice[0], colour: col.colour };
  });
  await go('#banner [data-act="end"]');
  const k1 = await ev(() => ({ d: TB.E.decision(TB.UI.state), title: document.querySelector('#banner strong').textContent, doneWhy: (document.querySelector('#banner [data-act="tbb-done"]') || {}).dataset ? document.querySelector('#banner [data-act="tbb-done"]').dataset.why || '' : 'none', must: document.querySelectorAll('#board .tbb-badge.must').length }));
  await page.click('#banner [data-act="tbb-done"]', { force: true }); // greyed: the castle knight must move first (a toast says so)
  const still = (await dec()).type;
  // the castle knight: pick it, read the distances, move it 1-3 sides away
  await go(`#board [data-e="${kset.castle}"]`);
  const dist = await ev(() => ({ dot: Math.max(...Array.from(document.querySelectorAll('#board .tbb-dist circle')).map((c) => c.getBoundingClientRect().width)), labels: Array.from(document.querySelectorAll('#board .tbb-dist text')).map((t) => +t.textContent), wheat: document.querySelectorAll('#board .tbb-dist.wheat').length, tg: Array.from(document.querySelectorAll('#board .tgt-e.tbb-go')).map((x) => +x.dataset.e) }));
  await shot('ba-knights-1360');
  // a burst of toasts: at most three on show, at the foot of the screen, clear of the banner
  const tz = await ev(() => {
    for (let i = 0; i < 6; i++) TB.UI.toast('Toast number ' + i + '.', i % 2 ? 'good' : '');
    TB.UI.toast('Toast number 5.', 'good'); // the same words again: no new toast
    const list = Array.from(document.querySelectorAll('#toast .toast:not(.out)'));
    const bn = document.querySelector('#banner').getBoundingClientRect();
    return { n: list.length, last: list.length ? list[list.length - 1].textContent : '', clear: list.every((t) => t.getBoundingClientRect().top > bn.bottom) };
  });
  note('toasts: at most three on show, newest last, a repeat refreshes instead of stacking, none over the banner', tz.n === 3 && /5\./.test(tz.last) && tz.clear, JSON.stringify(tz));
  await ev(() => { document.querySelector('#toast').innerHTML = ''; });
  await page.keyboard.press('Escape');
  const escCleared = await ev(() => TB.UI.ui.tbb.sel == null);
  await go(`#board [data-e="${kset.castle}"]`);
  const castleTo = dist.tg.find((e) => e !== kset.s0 && e !== kset.s1);
  await go(`#board [data-e="${castleTo}"]`);
  const k2 = await ev((k) => ({ moved: TB.UI.state.knights[k.castle] == null, d: TB.E.decision(TB.UI.state).type, must: document.querySelectorAll('#board .tbb-badge.must').length, done: document.querySelectorAll('#board .tbb-badge.done').length }), kset);
  note('end of turn: knights to move glow, the castle knight is flagged and must move (Done refused), distances are shown, Esc drops the choice',
    k1.d.type === 'knights' && /Move your knights/.test(k1.title) && /must move/.test(k1.doneWhy) && k1.must === 1 && still === 'knights' && dist.labels.length > 3 && dist.labels.every((x) => x >= 1 && x <= 5) && dist.wheat > 0 && dist.dot <= 16 && escCleared && k2.moved && k2.must === 0 && k2.done === 1,
    JSON.stringify({ k1, still, dist: { n: dist.labels.length, wheat: dist.wheat, dot: dist.dot }, escCleared, k2 }));
  // the far knight with wheat: a gold (4-5 sides) destination
  await go(`#board [data-e="${kset.far}"]`);
  const wt = await ev(() => +document.querySelector('#board .tgt-e.tbb-wheat').dataset.e);
  const wh0 = await ev(() => TB.UI.state.players[0].hand.wheat);
  await go(`#board [data-e="${wt}"]`);
  const wh1 = await ev((w) => ({ wheat: TB.UI.state.players[0].hand.wheat, at: TB.UI.state.knights[w] }), wt);
  note('a knight rides 4-5 sides for 1 wheat (gold-marked destinations)', wh0 === 1 && wh1.wheat === 0 && wh1.at === 0, JSON.stringify([wh0, wh1]));
  await go('#banner [data-act="tbb-done"]');
  await page.waitForTimeout(300);
  const bat = await ev((k) => {
    const st = TB.UI.state;
    return {
      show: !!document.querySelector('#tbb-show .tbb-battle'), text: (document.querySelector('#tbb-show .tbx-card') || {}).textContent || '',
      die: document.querySelectorAll('#tbb-show .tbb-loss .tbb-die').length, hexIcon: document.querySelectorAll('#tbb-show .tbb-losshex').length,
      panel: !!document.querySelector('#scp-tbb-knights .tbb-battle'), barbs: st.hexes[k.H].barbarians, prisoners: st.players[0].prisoners,
      lost: st.knights[k.s0] == null, kept: st.knights[k.s1] === 0, gold: st.players[0].gold,
    };
  }, kset);
  note('the battle report: victory on the hex, prisoners, the loss die with its castle colour, the fallen knight and its 3 gold (show card and panel)',
    bat.show && bat.panel && bat.barbs === 0 && bat.lost && bat.kept && bat.gold === 3 && bat.die === 1 && bat.hexIcon === 1 && new RegExp(kset.colour).test(bat.text) && /prisoner/i.test(bat.text) && /\+3 gold/.test(bat.text),
    JSON.stringify(Object.assign({}, bat, { text: bat.text.slice(0, 200), colour: kset.colour })));
  await shot('ba-battle-1360');

  // the 7: a dialog to rob any player
  await myTurn(['preroll']);
  await ev(() => { const st = TB.UI.state, me = st.players[0]; for (const k of TB.RES) me.hand[k] = 1; st.diceQueue = [[3, 4]]; for (const p of st.players) if (p.id) p.hand.ore = Math.max(p.hand.ore, 1); TB.UI.render(); });
  if ((await dec()).type === 'preroll') {
    await go('#banner [data-act="roll"]');
    const st7 = await ev(() => ({ d: TB.E.decision(TB.UI.state), title: (document.querySelector('#dlg-title') || {}).textContent, body: (document.querySelector('.dlg-body') || {}).textContent || '', n: document.querySelectorAll('.dialog [data-act="steal"]').length }));
    const h0 = await ev(() => TB.E.handSize(TB.UI.state, 0));
    if (st7.d.type === 'steal') await go(`.dialog [data-act="steal"][data-p="${st7.d.options[0]}"]`);
    note('a 7: a dialog says there is no robber and lists every rival to rob; the click takes a card',
      st7.d.type === 'steal' && st7.n === st7.d.options.length && st7.n === 3 && /no robber/.test(st7.body) && (await ev(() => TB.E.handSize(TB.UI.state, 0))) === h0 + 1, JSON.stringify(st7).slice(0, 300));
  } else note('a 7: reached the roll', false, JSON.stringify(await dec()));

  // phone layout with the knights panel and the coast watch
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  note('390px: no horizontal scroll in Barbarian Attack (panel, coast watch, banner)', await noSideScroll());
  await shot('ba-phone-390', true);
  await page.setViewportSize({ width: 1360, height: 900 });

  // Catan for Two: the neutral knight and the token move of a barbarian
  await toMain({ scenario: 'barbarians', seed: seed0 + 2, turn: 2, variants: { two: true } });
  r = await buy('knighthood');
  await go(`#board .tgt-e`);
  const nk = await ev(() => ({ d: TB.E.decision(TB.UI.state), title: document.querySelector('#banner strong').textContent }));
  await go(`#board .tgt-e`);
  const nk2 = await ev(() => Object.values(TB.UI.state.knights));
  note('Catan for Two: the first knight brings the neutral knight, placed by a click', nk.d.type === 'place_knight' && nk.d.neutral && /neutral knight/.test(nk.title) && nk2.includes(0) && nk2.includes(2), JSON.stringify([nk, nk2]));
  await ev(() => { const st = TB.UI.state; st.players[0].tradeTokens = 3; st.flags.tokens = false; const c = st.layout.coastal; st.hexes[c[0]].barbarians = 1; TB.UI.render(); });
  const tokBtn = await ev(() => (TB.UI.ui.scButtons || []).find((b) => b.act && b.act.t === 'spend_tokens'));
  await play2({ t: 'spend_tokens', what: 'move_robber' }, await dec());
  const tb = await ev(() => ({ d: TB.E.decision(TB.UI.state), title: document.querySelector('#banner strong').textContent }));
  const tmove = (await ev(() => TB.E.actions(TB.UI.state)))[0];
  await play2(tmove, tb.d);
  const tb2 = await ev((a) => ({ from: TB.UI.state.hexes[a.from].barbarians, to: TB.UI.state.hexes[a.to].barbarians, d: TB.E.decision(TB.UI.state).type }), tmove);
  note('Catan for Two: "Move a barbarian" for trade tokens, picked on the board from -> to', !!tokBtn && !tokBtn.why && tb.d.type === 'token_barbarian' && /move a barbarian/i.test(tb.title) && tb2.d === 'main', JSON.stringify([tokBtn, tb, tb2]));
  await go('#banner [data-act="end"]');
  let nm = 0, neutralBanner = '';
  for (let i = 0; i < 12; i++) {
    const d = await dec();
    if (d.type !== 'knights' || d.player !== 0) break;
    if (d.neutral) neutralBanner = await bannerTitle();
    const a = (await ev(() => TB.E.actions(TB.UI.state))).find((x) => x.t === 'knight_move') || { t: 'knights_done' };
    await play2(a, d);
    nm++;
  }
  note('Catan for Two: after your knights, the neutral knight is moved the same way', nm >= 2 && /neutral knight/.test(neutralBanner), neutralBanner);

  // ================================================================ TRADERS & BARBARIANS
  console.log('Traders & Barbarians');
  await toMain({ scenario: 'traders', seed: seed0 + 3, turn: 2 });
  const up0 = await ev(() => ({ lv: TB.UI.state.players[0].wagon.level, board: !!document.querySelector('#scp-tbt-wagon .tb-wagonboard'), cost: document.querySelectorAll('#scp-tbt-wagon [data-act="tbt-upgrade"] .cost .ic').length, stacks: document.querySelectorAll('#board .tbt-stack').length, wagons: document.querySelectorAll('#board .tbt-wagon').length, hexes: document.querySelectorAll('#scp-tbt-commodities .tbt-hexes li').length }));
  await go('#scp-tbt-wagon [data-act="tbt-upgrade"]');
  const up1 = await ev(() => ({ lv: TB.UI.state.players[0].wagon.level, hand: Object.assign({}, TB.UI.state.players[0].hand) }));
  note('wagon panel: the wagon board, an upgrade button with its cost; the board shows 3 commodity stacks and every wagon; upgrading takes 1 wood, wool, ore',
    up0.board && up0.cost === 3 && up0.stacks === 3 && up0.wagons === 4 && up0.hexes === 3 && up1.lv === up0.lv + 1 && up1.hand.wood === 3 && up1.hand.ore === 3, JSON.stringify([up0, up1]));
  // Swift Journey from the development cards
  await ev(() => { const me = TB.UI.state.players[0]; me.dev = ['swift_journey']; TB.UI.render(); });
  await go('[data-act="play-dev"][data-card="swift_journey"]');
  if (await has('.dialog [data-act="gen-pick"]')) await go('.dialog [data-act="gen-pick"]');
  const swift = await ev(() => !!TB.UI.state.flags.sc.swift);
  // the wagon move: put the wagon on a plaza corner, a rival road on one side, a barbarian on the other, cargo wanted here
  const ws = await ev(() => {
    const st = TB.UI.state, E = TB.E, T = E.topo(st), me = st.players[0];
    const pz = st.layout.plazas.find((p) => true);
    const key = ['quarry', 'glassworks', 'ccastle'].find((k) => st.layout.commodity[k] === pz.hex);
    const pathE = pz.paths[0];
    const c = T.edges[pathE].a === pz.v ? T.edges[pathE].b : T.edges[pathE].a;
    const sides = T.verts[c].edges.filter((e) => e !== pathE && E.roadEdgeOk(st, e));
    for (const p of st.players) if (p.wagon.v === c && p.id) p.wagon.v = T.verts[c].adj.find((v) => v !== pz.v);
    me.wagon.v = c; me.wagon.cargo = TB.WANTS[key][0]; me.gold = 5;
    st.barbarians = st.barbarians.filter((e) => !T.verts[c].edges.includes(e));
    while (st.barbarians.length < 3) st.barbarians.push(T.edges.find((ed) => E.roadEdgeOk(st, ed.id) && !st.barbarians.includes(ed.id) && !T.verts[c].edges.includes(ed.id)).id);
    st.roads[sides[0]] = 1; // the rival's road
    st.barbarians[0] = sides[1];
    me.hand.wheat = 2;
    st.dieQueue = [6];
    TB.UI.render();
    return { c, pz: pz.v, rival: sides[0], barb: sides[1], key, n: T.edges[sides[0]].a === c ? T.edges[sides[0]].b : T.edges[sides[0]].a };
  });
  await go('#banner [data-act="end"]');
  const w0 = await ev(() => ({ d: TB.E.decision(TB.UI.state), title: document.querySelector('#banner strong').textContent, tg: Array.from(document.querySelectorAll('#board .tgt-v')).map((x) => ({ v: +x.dataset.v, t: (x.querySelector('text') || {}).textContent })), fee: document.querySelectorAll('#board .tbt-fee').length, drive: document.querySelectorAll('#banner [data-act="tbt-drive"]').length, badge: (document.querySelector('#board .tbt-drive text') || {}).textContent }));
  await shot('tr-wagon-1360');
  await go('#banner [data-act="tbt-wheat"]');
  const w1 = await ev(() => ({ mp: TB.E.decision(TB.UI.state).mp, wheat: TB.UI.state.players[0].hand.wheat, again: (document.querySelector('#banner [data-act="tbt-wheat"]') || { dataset: {} }).dataset.why || '' }));
  note('wagon move: the banner shows the movement points (Swift Journey: first of two moves), corners show their cost, the rival road its fee; wheat gives +2 MP once',
    swift && w0.d.type === 'wagon' && w0.d.moves === 2 && /Swift Journey: first/.test(w0.title) && /5 MP left/.test(w0.title) && w0.tg.length >= 2 && w0.tg.some((x) => x.v === ws.n && x.t === '1') && w0.fee === 1 && w1.mp === w0.d.mp + 2 && w1.wheat === 1 && /already/.test(w1.again),
    JSON.stringify([w0, w1, ws]));
  // drive off the barbarian beside the wagon (rigged die: 6), then move it to a free side
  const dv0 = await ev(() => TB.UI.state.barbarians.slice());
  note('drive-off: the banner offers the barbarian beside you with your level\'s die range', w0.drive === 1 && /6/.test(w0.badge || ''), JSON.stringify(w0));
  await go(`#banner [data-act="tbt-drive"][data-e="${ws.barb}"]`);
  const dv1 = await ev(() => ({ d: TB.E.decision(TB.UI.state), show: (document.querySelector('#tbt-show .tbx-card') || {}).textContent || '', n: document.querySelectorAll('#board .tgt-e').length }));
  const dest = await ev(() => { const st = TB.UI.state; return +Array.from(document.querySelectorAll('#board .tgt-e')).map((x) => x.dataset.e).find((e) => st.roads[e] == null); });
  await go(`#board [data-e="${dest}"]`);
  const dv2 = await ev(() => ({ b: TB.UI.state.barbarians.slice(), d: TB.E.decision(TB.UI.state) }));
  note('drive-off: the roll is shown (6: it flees), free sides glow and the barbarian goes where clicked; the wagon move goes on',
    dv1.d.type === 'move_barbarian' && dv1.d.reason === 'drive_off' && /flees/.test(dv1.show) && dv1.n > 20 && dv2.b.includes(dest) && !dv2.b.includes(ws.barb) && dv2.d.type === 'wagon', JSON.stringify([dv0, dv1.d, dv1.show, dv2]));
  // along the rival's road (1 MP + 1 gold to them) and back
  const g = await ev(() => [TB.UI.state.players[0].gold, TB.UI.state.players[1].gold, TB.E.decision(TB.UI.state).mp]);
  await play2({ t: 'wagon_step', e: ws.rival }, await dec());
  const g2 = await ev(() => [TB.UI.state.players[0].gold, TB.UI.state.players[1].gold, TB.E.decision(TB.UI.state).mp, TB.UI.state.players[0].wagon.v]);
  note('wagon on a rival road: 1 MP and 1 gold to its owner', g2[0] === g[0] - 1 && g2[1] === g[1] + 1 && g2[2] === g[2] - 1 && g2[3] === ws.n, JSON.stringify([g, g2]));
  await play2({ t: 'wagon_step', e: ws.rival }, await dec());
  // into the plaza: the delivery prompt
  const pathE = await ev((ws) => TB.E.topo(TB.UI.state).verts[ws.c].edges.find((e) => TB.E.topo(TB.UI.state).edges[e].a === ws.pz || TB.E.topo(TB.UI.state).edges[e].b === ws.pz), ws);
  await play2({ t: 'wagon_step', e: pathE }, await dec());
  const dl = await ev(() => ({ d: TB.E.decision(TB.UI.state), title: (document.querySelector('#dlg-title') || {}).textContent, btn: (document.querySelector('.dialog [data-act="tbt-deliver"][data-yes="1"]') || {}).textContent, art: !!document.querySelector('.dialog .tbt-deliver svg') }));
  await shot('tr-deliver-1360');
  // Esc steps the delivery question aside to look at the board (the banner names it); the pill brings it back
  await page.keyboard.press('Escape');
  const pk = await ev(() => ({ dialog: !!document.querySelector('.dialog'), pill: (document.querySelector('.peek-pill') || {}).textContent || '', banner: document.querySelector('#banner strong').textContent, d: TB.E.decision(TB.UI.state).type }));
  await go('.peek-pill');
  const back = await ev(() => (document.querySelector('#dlg-title') || {}).textContent || '');
  note('Esc on the delivery question shows the board ("Back to" pill, the banner names the choice); the pill brings it back',
    !pk.dialog && /Back to: Deliver/.test(pk.pill) && /Deliver/.test(pk.banner) && pk.d === 'deliver' && /Deliver/.test(back), JSON.stringify({ pk, back }));
  const before = await ev(() => ({ gold: TB.UI.state.players[0].gold, del: TB.UI.state.players[0].delivered, cargo: TB.UI.state.players[0].wagon.cargo }));
  await go('.dialog [data-act="tbt-deliver"][data-yes="1"]');
  const after = await ev(() => ({ gold: TB.UI.state.players[0].gold, del: TB.UI.state.players[0].delivered, cargo: TB.UI.state.players[0].wagon.cargo, d: TB.E.decision(TB.UI.state), title: document.querySelector('#banner strong').textContent, show: (document.querySelector('#tbt-show .tbx-card') || {}).textContent || '' }));
  note('delivery: entering the plaza asks to deliver (with its value); delivering scores 1 VP and the level\'s gold, then a new token is loaded',
    dl.d.type === 'deliver' && /Deliver/.test(dl.title) && /\+2 gold/.test(dl.btn) && dl.art && after.del === before.del + 1 && after.gold === before.gold + 2 && after.cargo && after.cargo !== null,
    JSON.stringify([dl, before, after]));
  note('Swift Journey: the second wagon move follows, then Stop ends it', after.d.type === 'wagon' && after.d.move === 2 && /second wagon move/.test(after.title), JSON.stringify(after));
  await go('#banner [data-act="tbt-stop"]');

  // a 7: move a barbarian onto a rival's road and rob them
  await myTurn(['preroll']);
  const rob = await ev(() => {
    const st = TB.UI.state, E = TB.E;
    const me = st.players[0];
    for (const k of TB.RES) me.hand[k] = 1;
    const e = st.roads.findIndex((q, i) => q === 2 && !st.barbarians.includes(i));
    st.players[2].hand.ore = Math.max(2, st.players[2].hand.ore);
    st.diceQueue = [[3, 4]];
    TB.UI.render();
    return { e, d: TB.E.decision(st).type };
  });
  if (rob.d === 'preroll') {
    await go('#banner [data-act="roll"]');
    const s7 = await ev(() => ({ d: TB.E.decision(TB.UI.state), title: document.querySelector('#banner strong').textContent, froms: document.querySelectorAll('#board .tgt-e.danger').length }));
    const from = await ev(() => TB.UI.state.barbarians[0]);
    await go(`#board [data-e="${from}"]`);
    const tags = await count('#board .tbt-rob');
    const lab = await ev((e) => (document.querySelector(`#board .tgt-e[data-e="${e}"]`) || { getAttribute: () => '' }).getAttribute('aria-label'), rob.e);
    const h0 = await ev(() => [TB.E.handSize(TB.UI.state, 0), TB.E.handSize(TB.UI.state, 2)]);
    await go(`#board [data-e="${rob.e}"]`);
    const h1 = await ev(() => [TB.E.handSize(TB.UI.state, 0), TB.E.handSize(TB.UI.state, 2)]);
    note('a 7: pick a barbarian, then a free side; rival roads say whom you would rob, and the move robs them',
      s7.d.type === 'move_barbarian' && s7.d.reason === 'seven' && s7.froms === 3 && tags > 0 && /rob Osric/.test(lab) && h1[0] === h0[0] + 1 && h1[1] === h0[1] - 1, JSON.stringify([s7, tags, lab, h0, h1]));
  } else note('a 7 in Traders: reached the roll', false, rob.d);
  // a Knight card moves a barbarian too
  await myTurn(['main']);
  await ev(() => { const me = TB.UI.state.players[0]; me.dev = ['knight']; TB.UI.state.flags.devPlayed = false; TB.UI.render(); });
  await go('[data-act="play-dev"][data-card="knight"]');
  if (await has('.dialog [data-act="gen-pick"]')) await go('.dialog [data-act="gen-pick"]');
  const kn = await ev(() => ({ d: TB.E.decision(TB.UI.state), title: document.querySelector('#banner strong').textContent }));
  const ka = await ev(() => TB.E.actions(TB.UI.state).find((a) => TB.UI.state.roads[a.to] == null));
  if (ka) await play2(ka, kn.d);
  note('a Knight card: "Knight: move a barbarian", picked on the board', kn.d.type === 'move_barbarian' && kn.d.reason === 'knight' && /Knight/.test(kn.title) && ka && (await ev((a) => TB.UI.state.barbarians.includes(a.to), ka)), JSON.stringify(kn));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  note('390px: no horizontal scroll in Traders & Barbarians (wagon board, commodities)', await noSideScroll());
  await shot('tr-phone-390', true);
  // the wagon move on a phone
  await ev(() => { const st = TB.UI.state; st.pending.unshift({ type: 'wagon', player: 0, mp: 5, move: 1, moves: 1, neutralPaid: 0 }); TB.UI.render(); });
  await shot('tr-wagon-390');
  note('390px: the wagon move banner fits', await noSideScroll());
  await ev(() => { TB.UI.state.pending.shift(); TB.UI.render(); });
  await page.setViewportSize({ width: 1360, height: 900 });

  // Catan for Two: spend the commodity to move a barbarian
  await toMain({ scenario: 'traders', seed: seed0 + 4, turn: 2, variants: { two: true } });
  await ev(() => { const st = TB.UI.state; st.players[0].wagon.cargo = 'glass'; st.flags.tokens = false; TB.UI.render(); });
  const ca = await ev(() => TB.E.actions(TB.UI.state).find((a) => a.t === 'commodity_barbarian'));
  if (ca) await play2(ca, await dec());
  const cb = await ev((a) => ({ cargo: TB.UI.state.players[0].wagon.cargo, at: a && TB.UI.state.barbarians.includes(a.to), mode: TB.UI.ui.mode }), ca);
  note('Catan for Two: "Spend commodity: move a barbarian" (pick it, then a side with no road)', ca && cb.cargo === null && cb.at && !cb.mode, JSON.stringify([ca, cb]));


  // ================================================================ FIVE AND SIX PLAYERS
  console.log('Five and six players');
  // Barbarian Attack for six: two castles and two deserts; as player 2 you move your knights at the end of your part
  await toMain({ scenario: 'barbarians', seed: seed0 + 30, turn: 3, players: 6, p2: true, hand: 3 });
  const bb6 = await ev(() => { const st = TB.UI.state, L = st.layout; return { castles: (L.castles || []).length, drawn: document.querySelectorAll('#board .t-castle').length, deserts: (L.deserts || []).length, coastal: L.coastal.length, rows: document.querySelectorAll('#standings .prow').length, coast: document.querySelectorAll('#scp-tbb-knights .tbb-coast li').length }; });
  note('Barbarian Attack for six: two castles drawn, two deserts, twelve coastal hexes in the coast watch, six standings rows', bb6.castles === 2 && bb6.drawn === 2 && bb6.deserts === 2 && bb6.coastal === 12 && bb6.coast === 12 && bb6.rows === 6, JSON.stringify(bb6));
  const kn6 = await ev(() => {
    const st = TB.UI.state, T = TB.topo(st.grid, st.extras), m = TB.SC.barbarians;
    st.knights = st.knights || {};
    const castle = new Set([].concat(...st.layout.castleEdges.map((c) => c.edges)));
    for (let e = 0; e < T.edges.length; e++) {
      if (castle.has(e) || st.knights[e] != null) continue;
      if (!T.edges[e].hexes.some((h) => st.hexes[h].terrain !== 'sea')) continue;
      st.knights[e] = 0;
      if (m.knightDests(st, e, 3).length) { TB.UI.render(); return e; }
      delete st.knights[e];
    }
    return null;
  });
  const p2b = await ev(() => ({ banner: (document.querySelector('#banner strong') || {}).textContent, end: (document.querySelector('#build [data-act="end"]') || {}).textContent, roll: !!document.querySelector('[data-act="roll"]') }));
  await go('#banner [data-act="end"]');
  const kd = await dec();
  let moved = false;
  if (kd.type === 'knights' && kd.player === 0) {
    if (await has(`#board .tgt-e[data-e="${kn6}"]`)) await go(`#board [data-e="${kn6}"]`);
    const to = await ev(() => { const el = document.querySelector('#board .tgt-e.tbb-go'); return el ? +el.dataset.e : null; });
    if (to != null) { await go(`#board [data-e="${to}"]`); moved = await ev((to) => TB.UI.state.knights[to] === 0, to); }
    if ((await dec()).type === 'knights') await go('#banner [data-act="tbb-done"]');
  }
  note('Barbarian Attack as player 2: "Your part as player 2", no roll; ending the part moves your knights on the board', /player 2/.test(p2b.banner) && /End your part/.test(p2b.end) && !p2b.roll && kd.type === 'knights' && kd.player === 0 && moved, JSON.stringify({ p2b, kd, kn6, moved }));
  await shot('ba-56-1360');

  // Traders & Barbarians for six: the 37-hex island, seven commodity hexes, three named stacks in the frame
  await toMain({ scenario: 'traders', seed: seed0 + 31, turn: 3, players: 6, p2: true, hand: 4 });
  const tr6 = await ev(() => {
    const st = TB.UI.state;
    const land = st.hexes.filter((h) => h.terrain !== 'sea').length;
    return { land, com: document.querySelectorAll('#board .t-quarry, #board .t-glassworks, #board .t-ccastle').length, stacks: document.querySelectorAll('#board .tbt-stack').length, tags: document.querySelectorAll('#board .tbt-tag').length, names: Array.from(document.querySelectorAll('#board .tbt-sn')).map((x) => x.textContent), dev: (document.querySelector('[data-act="buy-dev"] em') || {}).textContent };
  });
  note('Traders & Barbarians for six: 37 land hexes, seven commodity hexes with their wants tags, three named stacks, a 37-card deck', tr6.land === 37 && tr6.com === 7 && tr6.tags === 7 && tr6.stacks === 3 && tr6.names.length === 3 && /\/37$/.test(tr6.dev), JSON.stringify(tr6));
  const lv0 = await ev(() => TB.UI.state.players[0].wagon.level);
  await go('#scp-tbt-wagon [data-act="tbt-upgrade"]');
  const lv1 = await ev(() => TB.UI.state.players[0].wagon.level);
  await go('#banner [data-act="end"]');
  const wd = await dec();
  let drove = false;
  if (wd.type === 'wagon' && wd.player === 0) {
    const v0 = await ev(() => TB.UI.state.players[0].wagon.v);
    const tv = await ev(() => { const el = document.querySelector('#board .tgt-v'); return el ? +el.dataset.v : null; });
    if (tv != null) { await go(`#board [data-v="${tv}"]`); drove = (await ev(() => TB.UI.state.players[0].wagon.v)) !== v0; }
    for (let i = 0; i < 4 && (await dec()).type === 'wagon' && (await dec()).player === 0; i++) await go('#banner [data-act="tbt-stop"]');
    if ((await dec()).type === 'deliver') await go('.dialog [data-act="tbt-deliver"][data-yes="1"]');
  }
  note('Traders & Barbarians as player 2: upgrade the wagon from its panel, then drive it at the end of your part', lv1 === lv0 + 1 && wd.type === 'wagon' && wd.player === 0 && drove, JSON.stringify({ lv0, lv1, wd, drove }));
  await shot('tr-56-1360');

  // the bigger islands on a phone
  await page.setViewportSize({ width: 390, height: 844 });
  const ph = [];
  for (const sc of ['barbarians', 'traders']) {
    await toMain({ scenario: sc, seed: seed0 + 32, turn: 2, players: 6 });
    const bb = await ev(() => { const r = document.querySelector('#board').getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth, sw: document.documentElement.scrollWidth }; });
    if (bb.l < 0 || bb.r > bb.w + 0.5 || bb.sw > bb.w + 1) ph.push(sc + JSON.stringify(bb));
    await shot(sc + '-56-390', true);
  }
  note('phone (390px): the 5–6 islands of both scenarios fit, nothing scrolls sideways', !ph.length, ph.join());
  await page.setViewportSize({ width: 1360, height: 900 });

  // ================================================================ SEVEN AND EIGHT PLAYERS
  console.log('Seven and eight players');
  // Barbarian Attack for eight: three castles, one desert, sixteen coastal hexes; as player 2 (four seats on) the knights move at the end of the part
  await toMain({ scenario: 'barbarians', seed: seed0 + 40, turn: 3, players: 8, p2: true, hand: 3 });
  const bb8 = await ev(() => { const st = TB.UI.state, L = st.layout; return { castles: (L.castles || []).length, drawn: document.querySelectorAll('#board .t-castle').length, deserts: st.hexes.filter((h) => h.terrain === 'desert').length, coastal: L.coastal.length, rows: document.querySelectorAll('#standings .prow').length, coast: document.querySelectorAll('#scp-tbb-knights .tbb-coast li').length, cur: st.cur, supply: st.barbSupply }; });
  const p2b8 = await ev(() => ({ banner: (document.querySelector('#banner strong') || {}).textContent, end: (document.querySelector('#build [data-act="end"]') || {}).textContent }));
  await go('#banner [data-act="end"]');
  const kd8 = await dec();
  if (kd8.type === 'knights' && kd8.player === 0) await go('#banner [data-act="tbb-done"]');
  note('Barbarian Attack for eight: three castles drawn, one desert, sixteen coastal hexes in the coast watch, eight rows; player 2 sits four seats on and ends their part',
    bb8.castles === 3 && bb8.drawn === 3 && bb8.deserts === 1 && bb8.coastal === 16 && bb8.coast === 16 && bb8.rows === 8 && (bb8.cur + 4) % 8 === 0 && /player 2/.test(p2b8.banner) && /End your part/.test(p2b8.end) &&
    (await ev(() => TB.UI.state.p2 == null || TB.E.decision(TB.UI.state).player !== 0)), JSON.stringify({ bb8, p2b8, kd8 }));
  await shot('ba-78-1360');
  // Traders & Barbarians for seven: the 52-hex island, eight commodity hexes, three named stacks, four barbarians, a 46-card deck
  await toMain({ scenario: 'traders', seed: seed0 + 41, turn: 3, players: 7, p2: true, hand: 4 });
  const tr7 = await ev(() => {
    const st = TB.UI.state;
    const land = st.hexes.filter((h) => h.terrain !== 'sea').length;
    return { land, com: document.querySelectorAll('#board .t-quarry, #board .t-glassworks, #board .t-ccastle').length, stacks: document.querySelectorAll('#board .tbt-stack').length, tags: document.querySelectorAll('#board .tbt-tag').length, barbs: st.barbarians.length, dev: (document.querySelector('[data-act="buy-dev"] em') || {}).textContent, cur: st.cur };
  });
  note('Traders & Barbarians for seven: 52 land hexes, eight commodity hexes with their wants tags, three named stacks, four barbarians, a 46-card deck',
    tr7.land === 52 && tr7.com === 8 && tr7.tags === 8 && tr7.stacks === 3 && tr7.barbs === 4 && /\/46$/.test(tr7.dev) && (tr7.cur + 4) % 7 === 0, JSON.stringify(tr7));
  const lv7 = await ev(() => TB.UI.state.players[0].wagon.level);
  await go('#scp-tbt-wagon [data-act="tbt-upgrade"]');
  const lv7b = await ev(() => TB.UI.state.players[0].wagon.level);
  await go('#banner [data-act="end"]');
  const wd7 = await dec();
  let drove7 = false;
  if (wd7.type === 'wagon' && wd7.player === 0) {
    const v0 = await ev(() => TB.UI.state.players[0].wagon.v);
    const tv = await ev(() => { const el = document.querySelector('#board .tgt-v'); return el ? +el.dataset.v : null; });
    if (tv != null) { await go(`#board [data-v="${tv}"]`); drove7 = (await ev(() => TB.UI.state.players[0].wagon.v)) !== v0; }
    for (let i = 0; i < 4 && (await dec()).type === 'wagon' && (await dec()).player === 0; i++) await go('#banner [data-act="tbt-stop"]');
    if ((await dec()).type === 'deliver') await go('.dialog [data-act="tbt-deliver"][data-yes="1"]');
  }
  note('Traders & Barbarians for seven as player 2: upgrade the wagon, then drive it at the end of your part', lv7b === lv7 + 1 && wd7.type === 'wagon' && wd7.player === 0 && drove7, JSON.stringify({ lv7, lv7b, wd7, drove7 }));
  await shot('tr-78-1360');
  await page.setViewportSize({ width: 390, height: 844 });
  const ph8 = [];
  for (const sc of ['barbarians', 'traders']) {
    await toMain({ scenario: sc, seed: seed0 + 42, turn: 2, players: 8 });
    const bb = await ev(() => { const r = document.querySelector('#board').getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth, sw: document.documentElement.scrollWidth }; });
    if (bb.l < 0 || bb.r > bb.w + 0.5 || bb.sw > bb.w + 1) ph8.push(sc + JSON.stringify(bb));
    await shot(sc + '-78-390', true);
  }
  note('phone (390px): the 7–8 islands of both scenarios fit, nothing scrolls sideways', !ph8.length, ph8.join());
  await page.setViewportSize({ width: 1360, height: 900 });

  // ================================================================ whole games through the page
  const choose = () => ev(() => {
    const st = TB.UI.state, E = TB.E, d = E.decision(st);
    const box = (window.__box = window.__box || { rng: 4242 });
    const r = () => BH.rand(box);
    const list = E.actions(st);
    const norm = window.__norm;
    const listed = new Set(list.map(norm));
    if (TB.Bots && TB.Bots.hint && r() < 0.6) {
      try {
        const h = TB.Bots.hint(st, 0);
        const a = h && h.action;
        if (a && a.t !== 'offer_trade' && a.t !== 'respond' && !['discard'].includes(d.type) && (listed.has(norm(a)) || a.t === 'play') && E.tryApply(E.clone(st), a).ok) return a;
      } catch (err) { /* fall through */ }
    }
    if (d.type === 'discard') return { t: 'discard', cards: E.sampleCards(st.players[0].hand, d.count, box) };
    if (!list.length) return null;
    if (d.type === 'main') {
      const Wt = { build_city: 60, build_settlement: 60, buy_dev: 14, build_road: 6, play: 6, supply_trade: 1.5, end_turn: 3, upgrade_wagon: 20, buy_gold: 0.5, gold_for_resource: 2 };
      let tot = 0;
      for (const a of list) if (a.t !== 'offer_trade') tot += Wt[a.t] || 4;
      let x = r() * tot;
      for (const a of list) { if (a.t === 'offer_trade') continue; x -= Wt[a.t] || 4; if (x <= 0) return a; }
      return { t: 'end_turn' };
    }
    if (d.type === 'wagon') { const st2 = list.filter((a) => a.t === 'wagon_step'); if (st2.length && r() < 0.8) return st2[Math.floor(r() * st2.length)]; }
    const ok = list.filter((a) => a.t !== 'respond' || !a.accept);
    return ok[Math.floor(r() * ok.length)];
  });
  async function doUI(a, d) {
    const own = await play2(a, d);
    if (own !== undefined) return own;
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
      case 'buy_gold': return go(`#coins [data-act="buy-gold"][data-k="${a.give}"]`);
      case 'gold_for_resource': return go(`#coins [data-act="gold-res"][data-k="${a.get}"]`);
      case 'steal': return go(`.dialog [data-act="steal"][data-p="${a.target}"]`);
      case 'respond': return go(`.dialog [data-act="respond"][data-ok="${a.accept ? 1 : 0}"]`);
      case 'discard':
        for (const k of Object.keys(a.cards)) for (let i = 0; i < a.cards[k]; i++) await go(`.dialog [data-act="pick-add"][data-k="${k}"]`);
        return go('[data-act="submit-discard"]');
      case 'play':
        await go(`[data-act="play-dev"][data-card="${a.card}"]`);
        if (await has('.dialog [data-act="gen-pick"]')) await go('.dialog [data-act="gen-pick"]');
        return true;
      case 'supply_trade':
        await go('[data-act="open-trade"]');
        await go(`.dialog [data-act="supply-give"][data-k="${a.give}"]`);
        await go(`.dialog [data-act="supply-get"][data-k="${a.get}"]`);
        await go('.dialog [data-act="supply-trade"]');
        return go('.dialog [data-act="close-modal"]');
    }
    throw new Error('no UI path for ' + JSON.stringify(a));
  }
  async function playGame(scenario, seed, variants, players) {
    await ev(([scenario, seed, variants, players]) => {
      const U = TB.UI;
      U.ui.modal = null;
      Object.assign(U.settings, { speed: 'instant', players: players || 4, levels: ['medium', 'medium', 'medium', 'medium', 'medium'], scenario, strictPhases: false, target: 0, variants: Object.assign({ friendlyRobber: false, ports: false, events: false, two: false }, variants || {}) });
      window.__box = { rng: seed };
      U.newGame(seed);
    }, [scenario, seed, variants, players]);
    let moves = 0, refused = 0;
    const used = {};
    for (let i = 0; i < 5000; i++) {
      await page.waitForFunction(() => TB.UI.state.phase === 'over' || TB.E.decision(TB.UI.state).player === 0, null, { timeout: 60000 });
      const s = await ev(() => ({ over: TB.UI.state.phase === 'over', seq: TB.UI.state.seq }));
      if (s.over) break;
      const d = await dec();
      const a = await choose();
      if (!a) { await ev(() => TB.UI.act(TB.E.randomAction(TB.UI.state, { rng: 7 }))); continue; }
      used[a.t] = (used[a.t] || 0) + 1;
      try { await doUI(a, d); } catch (err) {
        if (process.env.WHY) console.log('  ', err.message.slice(0, 300));
        refused++;
        if (refused > 40) throw err;
        await ev(() => { TB.UI.ui.modal = null; TB.UI.ui.mode = null; TB.UI.render(); });
        continue;
      }
      moves++;
      if ((await seq()) === s.seq) {
        refused++;
        if (refused > 40) throw new Error('moves keep failing: ' + JSON.stringify(a));
        await ev(() => { TB.UI.ui.modal = null; TB.UI.ui.mode = null; TB.UI.render(); });
      }
    }
    const res = await ev(() => ({ over: TB.UI.state.phase === 'over', winner: TB.UI.state.winner, turn: TB.UI.state.turn, dialog: (document.querySelector('#dlg-title') || {}).textContent, p2parts: TB.UI.state.log.filter((en) => en.kind === 'pair' && en.p === 0).length }));
    return Object.assign(res, { moves, refused, used });
  }
  for (const [sc, v, n] of [['barbarians', {}], ['traders', {}], ['barbarians', {}, 6], ['traders', {}, 6], ['barbarians', {}, 7], ['traders', {}, 8], ['barbarians', {}, 8], ['traders', {}, 7]]) {
    const e0 = errors.length;
    try {
      const g = await playGame(sc, seed0 + 20 + (n || 0), v, n);
      const own = Object.keys(g.used).filter((t) => ({ barbarians: ['place_knight', 'capture', 'treason_move', 'knight_move', 'knights_done'], traders: ['upgrade_wagon', 'wagon_step', 'wagon_stop', 'deliver', 'move_barbarian', 'drive_off', 'wagon_wheat'] })[sc].includes(t));
      note(`a whole ${sc} game${n ? ' for ' + n + ', the human acting as player 2 too,' : ''} played through the page by clicks, with no console errors`, g.over && /wins|You win/.test(g.dialog || '') && errors.length === e0 && g.refused < 10 && (!n || g.p2parts > 0), JSON.stringify(Object.assign({}, g, { own })));
    } catch (err) { note(`a whole ${sc} game`, false, err.message); }
    await shot(`${sc === 'barbarians' ? 'ba' : 'tr'}-end${n ? '-' + n : ''}-1360`);
  }

  note('board targets were clickable without forcing', forced === 0, 'forced ' + forced);
  note('no console errors', !errors.length, errors.join('\n').slice(0, 800));
  const bad = results.filter((x) => !x.ok);
  console.log(`\n${results.length - bad.length}/${results.length} passed`);
  await browser.close();
  process.exit(bad.length ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
