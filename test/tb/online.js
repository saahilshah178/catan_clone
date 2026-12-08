// Traders & Barbarians online play, end to end: real browser pages against the local room server
// (server/dev.js), every move made through the UI. Modelled on test/sf/online.js.
//   Room 1: two people and two bots, the base game with event cards: the lobby (options, the real island,
//           seats, bots per seat), setup and many turns through Hint / "Do it", privacy of the hands in the
//           page, a reload, handing a person's seat to a bot and reopening it, leaving, game over, the rematch.
//   Room 2: Catan for Two with the Traders & Barbarians scenario: two seats, a third person is refused.
//   Room 3: Merchant Trains (caravans): one person and three bots play on with the scenario plug-in.
//   Room 4: six seats (the host picks 6 players; Catan for Two and a seat count exclude each other), two people
//           and four bots on the bigger island, through paired turns with each person acting as player 2.
//   Room 5: eight seats (this game's own 7–8 box), two people and six bots on the 52-hex Traders & Barbarians
//           island, player 2 four seats on, each person acting as player 2.
//   Then the routes between the games (menu invite, codes typed into the wrong game's page, both ways),
//   the artifact switch, and the layout at 1360x900 and 390x844.
// Run `node build.mjs` first. Usage: node test/tb/online.js   (SHOT_DIR=some/dir also saves screenshots)
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const { start } = require('../../server/dev.js');
const { getStore } = require('../../server/store.js');
const { handle, seating } = require('../../server/rooms.js');

// The seating is drawn when a game starts, so the order of play owes nothing to who joined when.
// The first room's long scenario names seats by number and keeps everyone where they joined. The
// six-seat room is dealt an order in which both people (and every bot) move, so each page has to
// find its new seat, play from it and come back to it after a reload.
// The rooms in between (Catan for Two, one person with three bots) take the real draw.
const drawSeating = seating.order;
const asJoined = (n) => Array.from({ length: n }, (_, i) => i);
const MOVED6 = [2, 3, 1, 5, 0, 4]; // MOVED6[i] is the lobby seat that takes seat i: nobody stays put
const MOVED8 = [3, 6, 1, 7, 0, 5, 2, 4]; // and for eight
seating.order = asJoined;

const SHOTS = process.env.SHOT_DIR || '';
const DESK = { width: 1360, height: 900 };
const PHONE = { width: 390, height: 844 };
const TURNS = parseInt(process.env.TURNS || '10', 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const server = await start(0);
  const origin = 'http://127.0.0.1:' + server.address().port;
  const base = origin + '/traders.html';
  const browser = await chromium.launch();
  const errors = [];
  const results = [];
  const note = (name, ok, extra) => { results.push({ name, ok: !!ok }); console.log((ok ? '  ok  ' : 'FAIL  ') + name + (extra ? '  (' + String(extra).slice(0, 500) + ')' : '')); };
  const store = getStore();

  // ------------------------------------------------------------ helpers
  async function sit(label, viewport, url, scheme) {
    const ctx = await browser.newContext({ viewport: viewport || DESK, colorScheme: scheme || 'light', deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(label + ': PAGEERROR ' + e.message + '\n' + (e.stack || '')));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(label + ': ' + m.text()); });
    const who = { ctx, page, label, ops: {} };
    page.on('request', (req) => {
      if (!/\/api\/room$/.test(req.url())) return;
      let b = null;
      try { b = req.postDataJSON(); } catch (e) { b = null; }
      if (b && b.op) { who.ops[b.op] = (who.ops[b.op] || 0) + 1; if (b.game !== 'traders' && /traders/.test(page.url())) who.ops.untagged = (who.ops.untagged || 0) + 1; }
    });
    await page.goto(url || base);
    await page.waitForFunction(() => window.TB && TB.UI && TB.UI.state);
    return who;
  }
  const shot = async (who, name, full) => { if (SHOTS) await who.page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: !!full }); };
  const click = async (who, sel, ms) => { try { await who.page.click(sel, { timeout: ms || 1500 }); return true; } catch (e) { return false; } };
  const has = (who, sel) => who.page.evaluate((s) => Array.from(document.querySelectorAll(s)).some((el) => !el.disabled && !el.dataset.why && el.getClientRects().length > 0), sel);
  const idle = (who) => who.page.waitForFunction(() => !TB.UI.ui.busy, null, { timeout: 15000 }).catch(() => {});
  const until = async (who, fn, arg, ms) => { try { await who.page.waitForFunction(fn, arg, { timeout: ms || 15000 }); return true; } catch (e) { return false; } };
  const text = (who, sel) => who.page.evaluate((s) => { const el = document.querySelector(s); return el ? el.textContent : null; }, sel);
  const overflow = (who) => who.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const snap = (who) => who.page.evaluate(() => {
    const U = TB.UI, net = U.net, st = U.state;
    const d = U.decision();
    return {
      on: net.on, code: net.code, v: net.v, phase: net.view ? net.view.phase : null, me: U.me,
      type: d.type, who: d.player, mine: d.player === U.me && st.phase !== 'over', turn: st.turn, over: st.phase === 'over',
      busy: U.ui.busy, dialog: !!document.querySelector('.dialog'), paired: !!d.paired,
      human: net.view && net.view.state && d.player >= 0 ? net.view.seats[d.player].kind === 'human' : !net.on,
      pieces: st.buildings.filter(Boolean).length + st.roads.filter((r) => r != null).length,
    };
  });
  const pub = (who) => who.page.evaluate(() => { const st = TB.UI.state; return JSON.stringify({ buildings: st.buildings, roads: st.roads, robber: st.robber, hexes: st.hexes, turn: st.turn, seq: st.seq }); });
  const hand = (who) => who.page.evaluate(() => { const h = Object.assign({}, TB.UI.state.players[TB.UI.me].hand); delete h.hidden; return h; });
  const total = (h) => Object.keys(h).reduce((n, k) => n + h[k], 0);
  async function settled(people, ms) {
    const end = Date.now() + (ms || 15000);
    let s = [];
    while (Date.now() < end) {
      s = await Promise.all(people.map(snap));
      if (s.every((x) => x.v === s[0].v && !x.busy) && (s[0].human || s[0].over || s[0].phase !== 'playing')) return s;
      await sleep(60);
    }
    return null;
  }
  async function waitSel(who, sel) {
    try { await who.page.waitForSelector(sel, { timeout: 10000 }); } catch (e) {
      if (SHOTS) await who.page.screenshot({ path: path.join(SHOTS, 'fail-' + who.label + '.png') });
      throw new Error('no ' + sel + ' on ' + who.label + ': ' + JSON.stringify(await who.page.evaluate(() => ({ url: location.href, on: TB.UI.net.on, busy: TB.UI.ui.busy, modal: TB.UI.ui.modal, title: (document.querySelector('#dlg-title') || {}).textContent, err: (document.querySelector('#on-err') || {}).textContent, toast: document.querySelector('#toast').textContent }))));
    }
  }
  // out of the room through its dialog, whatever is on screen (a decision dialog is first set aside)
  async function leaveRoom(who) {
    for (let i = 0; i < 4 && (await who.page.evaluate(() => TB.UI.net.on)); i++) {
      await idle(who);
      if (await has(who, '[data-act="peek"]')) await click(who, '[data-act="peek"]');
      else if ((await who.page.evaluate(() => !!document.querySelector('.scrim[data-locked="1"]') && !document.querySelector('[data-act="room-leave"]'))) && (await snap(who)).mine) { await move(who); continue; }
      if (!(await has(who, '.dialog [data-act="room-leave"]'))) await click(who, '#btn-online');
      await click(who, '.dialog [data-act="room-leave"]');
      await click(who, '[data-act="confirm-yes"]');
      await until(who, () => !TB.UI.net.on, null, 4000);
    }
    await until(who, () => !document.querySelector('.dialog'), null, 1500);
  }
  async function openOnline(who, name) {
    if (!(await has(who, '#on-name'))) {
      if (await has(who, '.dlg-actions [data-act="open-online"]')) await click(who, '.dlg-actions [data-act="open-online"]');
      else await click(who, '#btn-online');
    }
    try { await who.page.waitForSelector('#on-name', { timeout: 8000 }); } catch (e) {
      throw new Error('no Play online dialog on ' + who.label + ': ' + JSON.stringify(await who.page.evaluate(() => ({ url: location.href, on: TB.UI.net.on, modal: TB.UI.ui.modal, title: (document.querySelector('#dlg-title') || {}).textContent, btn: document.querySelector('#btn-online').outerHTML }))));
    }
    if (name) await who.page.fill('#on-name', name);
  }

  // One step of play by this page, as a person would: Hint (answered by the server), then "Do it"; if the
  // hint has nothing to press, or its move was refused, the dialog's own buttons, the board, or a random choice.
  const OWN = ['submit-discard', 'submit-forced', 'steal', 'respond', 'ev-pick', 'ev-give', 'help-give', 'choose-trade', 'gen-pick', 'tbc-bid', 'skip', 'roll', 'end'];
  async function move(who) {
    const s = await snap(who);
    if (s.busy || s.over || (s.on && s.phase !== 'playing') || !s.mine) return null;
    if (who.badV !== s.v) {
      if (!(await has(who, '[data-act="hint-do"]'))) {
        const asked = (await has(who, '.dialog [data-act="hint"]')) ? await click(who, '.dialog [data-act="hint"]') : await click(who, '#build [data-act="hint"]');
        if (asked) await idle(who);
      }
      if (await has(who, '[data-act="hint-do"]')) {
        if (await click(who, '[data-act="hint-do"]')) {
          await idle(who);
          if ((await snap(who)).v === s.v) who.badV = s.v; // refused, or only opened a dialog: try something else next time
          return 'hint';
        }
        return null;
      }
    }
    if (await has(who, '.dialog [data-act="pick-add"]')) {
      // discards and gifts: pick cards until the submit button wakes up
      for (let i = 0; i < 12 && !(await has(who, '.dialog [data-act="submit-discard"], .dialog [data-act="submit-forced"]')); i++) {
        if (!(await click(who, '.dialog [data-act="pick-add"]:not([disabled])', 600))) break;
      }
    }
    for (const act of OWN) {
      const sel = `.dialog [data-act="${act}"]:not([disabled]), .banner [data-act="${act}"]:not([disabled])`;
      if ((await has(who, sel)) && (await click(who, sel))) { await idle(who); return act; }
    }
    if ((await has(who, '.dialog [data-act="gen-random"]')) && (await click(who, '.dialog [data-act="gen-random"]'))) { await idle(who); return 'random'; }
    // a scenario dialog of its own: its main button
    if ((await has(who, '.dialog .dlg-actions .btn.primary')) && (await click(who, '.dialog .dlg-actions .btn.primary'))) { await idle(who); return 'primary'; }
    if ((await has(who, '#board .tgt')) && (await click(who, '#board .tgt'))) { await idle(who); if (await has(who, '.dialog [data-act="gen-pick"]')) await click(who, '.dialog [data-act="gen-pick"]'); await idle(who); return 'board'; }
    // last resort: the server's own idea of a legal move, sent through the page's U.act
    await who.page.evaluate(() => { const st = TB.UI.state; const a = TB.E.randomAction(st, { rng: (Date.now() >>> 0) || 1 }); if (a) TB.UI.act(a); });
    await idle(who);
    return 'act';
  }
  async function play(people, done, before) {
    let mark = '', at = Date.now();
    for (;;) {
      const s = await snap(people[0]);
      const now = s.turn + ':' + (s.turn ? '' : s.pieces) + ':' + s.v;
      if (await done(s)) return { ok: true, turn: s.turn };
      if (now !== mark) { mark = now; at = Date.now(); }
      else if (Date.now() - at > 25000) {
        const look = await people[0].page.evaluate(() => JSON.stringify({ hint: TB.UI.ui.hint, title: (document.querySelector('#dlg-title') || {}).textContent, toast: document.querySelector('#toast').textContent, banner: document.querySelector('#banner').textContent.slice(0, 200) }));
        return { ok: false, why: 'stuck at turn ' + s.turn + ' on ' + s.type + ' by seat ' + s.who + (s.over ? ' (game over)' : '') + ' ' + look };
      }
      if (errors.length) return { ok: false, why: 'page error' };
      for (const who of people) {
        if (before && (await before(who))) continue;
        await move(who);
      }
      await sleep(10);
    }
  }
  const quiet = (people) => play(people, (s) => s.mine && !s.dialog && !s.busy);
  const onBoard = async (who) => until(who, () => TB.UI.net.view && TB.UI.net.view.phase === 'playing' && !document.querySelector('#room-code') && document.querySelectorAll('#board .hex, #board polygon').length > 10, null, 10000);
  const islandOf = (who) => who.page.evaluate(() => { const el = document.querySelector('#lobby-chart'); return el ? { n: el.querySelectorAll('polygon, path, circle').length, deal: TB.UI.net.view.preview.deal, len: el.innerHTML.length } : null; });
  // what a page may know of the others: counts only, in the state and in the DOM
  const priv = (who) => who.page.evaluate(() => {
    const st = TB.UI.state, me = TB.UI.me;
    const others = st.players.filter((p) => p.id !== me);
    const rows = Array.from(document.querySelectorAll('#standings .prow[data-p]'));
    const handChips = Array.from(document.querySelectorAll('#hand .chip b')).reduce((n, b) => n + parseInt(b.textContent, 10), 0);
    const mine = st.players[me].hand;
    return {
      me, game: TB.UI.net.view.game, own: 'hidden' in mine, mineSum: TB.RES.reduce((n, k) => n + mine[k], 0), handChips,
      otherSum: others.reduce((n, o) => n + TB.RES.reduce((m, k) => m + o.hand[k], 0), 0),
      hiddenOk: others.every((o) => Number.isInteger(o.hand.hidden)),
      rowCounts: others.every((o) => { const r = rows.find((x) => x.dataset.p === String(o.id)); return r && r.querySelector('.prow-stats span').textContent.trim() === String(o.hand.hidden); }),
      cards: others.every((o) => o.dev.concat(o.devNew).every((c) => c === '?') && !o.vpCards),
      rng: 'rng' in st, seed: 'seed' in st, deck: st.devDeck.every((c) => c === '?'), events: (st.eventDeck || []).every((c) => c === '?'),
      // no element shows a rival's cards one kind at a time: a resource chip only lives in your own hand panel
      chipsElsewhere: Array.from(document.querySelectorAll('.chip.r-wood, .chip.r-brick, .chip.r-wool, .chip.r-wheat, .chip.r-ore')).filter((el) => !el.closest('#hand') && !el.closest('.dialog') && !el.closest('#coins') && !el.closest('#tokens')).length,
      scenario: st.scenario, variants: st.variants, target: st.target, bots: st.players.map((p) => p.bot),
    };
  });

  // ============================================================ room 1: the lobby
  const H = await sit('host', DESK);
  const soloH = await H.page.evaluate(() => TB.UI.state.seed);
  const welcome = await H.page.evaluate(() => /Welcome/.test(document.querySelector('#dlg-title').textContent) && !!document.querySelector('.dlg-actions [data-act="open-online"]') && !document.querySelector('#btn-online').hidden);
  await openOnline(H, 'Hana');
  await click(H, '[data-act="on-create"]');
  await waitSel(H, '#room-code');
  const code = (await text(H, '#room-code')).trim();
  const lobby0 = await H.page.evaluate(() => ({
    game: TB.UI.net.view.game, seats: TB.UI.net.view.seats.length, scens: document.querySelectorAll('[data-act="tbn-scen"]').length,
    variants: ['friendlyRobber', 'ports', 'events', 'two'].every((k) => document.querySelector('#ro-' + k)), modes: document.querySelectorAll('[data-act="tbn-nums"]').length,
    stored: JSON.parse(localStorage.getItem('traders.room') || 'null'), banner: document.querySelector('#banner').textContent,
  }));
  const isl0 = await islandOf(H);
  note('the welcome dialog offers online play; the host creates a traders room: 4 seats, the solo options, the real island in the lobby',
    welcome && /^[A-Z0-9]{5}$/.test(code) && (await text(H, '#btn-online')) === 'Room ' + code && lobby0.game === 'traders' && lobby0.seats === 4 && lobby0.scens === 6 && lobby0.variants && lobby0.modes === 2 &&
    isl0 && isl0.n > 60 && lobby0.stored && lobby0.stored.code === code && /In the lobby/.test(lobby0.banner), code + ' ' + JSON.stringify([lobby0, isl0]));

  // the guest follows an invite link that goes through the main menu
  const G = await sit('guest', PHONE, origin + '/?room=' + code + '&game=traders', 'dark');
  await G.page.waitForSelector('#on-code');
  const via = { url: G.page.url(), code: await G.page.inputValue('#on-code'), title: await text(G, '#dlg-title') };
  const soloG = await G.page.evaluate(() => TB.UI.state.seed);
  note('an invite link through the main menu (?room=CODE&game=traders) opens traders.html with the join form filled in',
    /\/traders\.html/.test(via.url) && via.code === code && via.title === 'Play online', JSON.stringify(via));
  await G.page.fill('#on-name', 'Bram');
  await click(G, '[data-act="on-join"]');
  await waitSel(G, '#room-code');
  const seesBoth = (await until(H, () => /Bram/.test(document.querySelector('.seats').textContent))) && /Hana/.test(await text(G, '.seats'));
  note('the lobby on both pages shows both names, live; the address loses its query', seesBoth && !/room=/.test(G.page.url()));
  await G.page.fill('#lb-name', 'Bramble');
  await G.page.press('#lb-name', 'Enter');
  await click(G, '[data-act="lobby-color"][data-c="onyx"]');
  note('renaming and picking a colour reach the other page', await until(H, () => { const s = TB.UI.net.view.seats[1]; return s.name === 'Bramble' && s.color === 'onyx' && /Bramble/.test(document.querySelector('.seats').textContent); }));

  // the host picks a scenario and a variant; the island follows, the same on both pages
  await click(H, '[data-act="tbn-scen"][data-s="caravans"]');
  const toCaravans = await until(G, () => TB.UI.net.view.opts.scenario === 'caravans' && TB.UI.net.view.preview.scenario === 'caravans' && /Merchant/.test(document.querySelector('.scens').textContent));
  await until(H, () => TB.UI.net.view.preview.scenario === 'caravans');
  const islC = await islandOf(H);
  await click(H, '[data-act="tbn-scen"][data-s="base"]');
  await H.page.check('#ro-events');
  await H.page.selectOption('#ro-target', '9');
  const optsSeen = await until(G, () => {
    const v = TB.UI.net.view, ev = document.querySelector('#ro-events'), t = document.querySelector('#ro-target');
    return v.opts.scenario === 'base' && v.opts.variants.events && v.opts.target === 9 && ev.checked && ev.disabled && t.value === '9' && t.disabled && !document.querySelector('[data-act="tbn-scen"]:not([disabled])') && v.preview.variants.events;
  });
  await until(H, () => TB.UI.net.view.opts.target === 9 && TB.UI.net.view.preview.variants.events);
  const [islH, islG] = [await islandOf(H), await islandOf(G)];
  note('host picks Merchant Trains, then the base game with event cards and 9 points; the guest sees each, read-only, with the new island',
    toCaravans && optsSeen && islC.deal !== isl0.deal && islH.deal === islG.deal && islH.len === islG.len && !(await has(G, '[data-act="lobby-start"]')) && !(await has(G, '[data-act="lobby-redeal"]')), JSON.stringify([islC, islH, islG]));
  const deal0 = islH.deal;
  const clicked = await click(H, '[data-act="lobby-redeal"]', 5000);
  const dealt = (await until(H, (old) => TB.UI.net.view.preview.deal !== old, deal0)) && (await until(G, (old) => TB.UI.net.view.preview.deal !== old, deal0));
  const [dH, dG] = [await islandOf(H), await islandOf(G)];
  note('"Deal again" deals a new island for everyone', clicked && dealt && dH.deal === dG.deal, JSON.stringify([clicked, dealt, deal0, dH, dG]));

  await click(H, '[data-act="room-copy"]');
  const linked = await until(H, (want) => { const el = document.querySelector('#rc-link'); return (el && el.value === want) || /Link copied/.test(document.querySelector('[data-act="room-copy"]').textContent); }, base + '?room=' + code + '&game=traders', 3000);
  note('copy invite link gives traders.html?room=CODE&game=traders', linked);
  note('lobby at 390x844 has no horizontal overflow', (await overflow(G)) === 0, 'overflow ' + (await overflow(G)));
  await shot(H, 'tb-online-lobby-host-desktop');
  await shot(G, 'tb-online-lobby-guest-phone-dark');
  await G.page.evaluate(() => { const b = document.querySelector('.dlg-body'); if (b) b.scrollTop = b.scrollHeight; });
  await shot(G, 'tb-online-lobby-guest-phone-dark-end');

  // ============================================================ start
  await H.page.selectOption('#seat-sel-2', 'bot:hard');
  await H.page.selectOption('#seat-sel-3', 'bot:easy');
  const seated = await until(G, () => { const s = TB.UI.net.view.seats; return s[2].kind === 'bot' && s[2].level === 'hard' && s[3].kind === 'bot' && s[3].level === 'easy' && /Hard bot/.test(document.querySelector('.seats').textContent); });
  const lobbyHexes = await H.page.evaluate(() => JSON.stringify(TB.UI.net.view.preview.hexes));
  await click(H, '[data-act="lobby-start"]');
  note('host seats a hard and an easy bot, starts, and both pages reach the board', seated && (await onBoard(H)) && (await onBoard(G)));
  let both = await settled([H, G]);
  note('the public position is identical on both pages, on the island shown in the lobby', !!both && (await pub(H)) === (await pub(G)) && (await H.page.evaluate(() => JSON.stringify(TB.UI.state.hexes))) === lobbyHexes, both ? 'version ' + both[0].v : 'never settled');
  let pH = await priv(H), pG = await priv(G);
  note('the scenario, variants, points and bot levels from the lobby are the ones in play',
    pH.scenario === 'base' && pH.variants.events && !pH.variants.two && pH.target === 9 && pH.bots.join() === ',,hard,easy', JSON.stringify(pH));
  const saves = () => Promise.all([H, G].map((who) => who.page.evaluate(() => { const s = JSON.parse(localStorage.getItem('traders.save')); return s && s.seed; })));
  note('the solo games are not overwritten while online', (await saves()).join() === [soloH, soloG].join());

  // ============================================================ setup and play
  let r = await play([H, G], (s) => s.turn >= 1);
  const built = await H.page.evaluate(() => [0, 1, 2, 3].map((p) => { const st = TB.UI.state; return st.buildings.filter((b) => b && b.p === p).length + '/' + st.roads.filter((x) => x === p).length; }).join(' '));
  note('setup: people (through the hint and the board) and paced bots place two buildings and two roads each', r.ok && built === '2/2 2/2 2/2 2/2', r.why || built);
  both = await settled([H, G]);
  pH = await priv(H); pG = await priv(G);
  const privOk = (p) => p.game === 'traders' && !p.own && p.otherSum === 0 && p.hiddenOk && p.rowCounts && p.cards && !p.rng && !p.seed && p.deck && p.events && p.chipsElsewhere === 0 && p.handChips === p.mineSum;
  const [handH, handG] = [await hand(H), await hand(G)];
  note('privacy: each page has its own seat and hand; rivals are only counts, in the state and in the DOM; no rng, seed, deck or event order',
    !!both && pH.me === 0 && pG.me === 1 && privOk(pH) && privOk(pG) && total(handH) === pH.mineSum && total(handG) === pG.mineSum, JSON.stringify([pH, pG]));
  note('the table at 390x844 has no horizontal overflow', (await overflow(G)) === 0, 'overflow ' + (await overflow(G)));

  // a trade between the two people: the asker is told they wait, the other gets the offer, accepting swaps the cards
  let trade = null;
  const tryTrade = async (A) => {
    if (trade) return false;
    const B = A === H ? G : H;
    const a = await snap(A);
    if (!a.mine || a.type !== 'main' || a.dialog || a.busy) return false;
    const [ha, hb, b] = [await hand(A), await hand(B), await snap(B)];
    const kinds = Object.keys(ha);
    const x = kinds.find((k) => ha[k] > 0 && kinds.some((y) => y !== k && hb[y] > 0));
    if (!x) return false;
    const y = kinds.find((k) => k !== x && hb[k] > 0);
    const names = await A.page.evaluate(() => TB.UI.state.players.map((p) => p.name));
    trade = { from: A.label, give: x, get: y };
    await click(A, '#build [data-act="open-trade"]');
    await click(A, '[data-act="trade-tab"][data-tab="rivals"]');
    await click(A, `[data-act="tr-give-add"][data-k="${x}"]`);
    await click(A, `[data-act="tr-want-add"][data-k="${y}"]`);
    await click(A, `[data-act="tr-ask"][data-p="${b.me}"]`);
    trade.waiting = (await until(A, () => !!document.querySelector('.dialog .waitline'))) && (await text(A, '.dialog .waitline')) === 'Waiting for ' + names[b.me] + ' to answer...';
    trade.offered = (await until(B, () => !!document.querySelector('.dialog [data-act="respond"][data-ok="1"]:not([disabled])'))) && (await text(B, '#dlg-title')) === names[a.me] + ' offers you a trade';
    await shot(A, 'tb-online-trade-waiting-' + A.label);
    await shot(B, 'tb-online-trade-offer-' + B.label);
    await click(B, '.dialog [data-act="respond"][data-ok="1"]');
    trade.told = await until(A, () => !!document.querySelector('.trade-msgs li.done') && !document.querySelector('.dialog .waitline'));
    await idle(B);
    await settled([H, G]);
    const [ha2, hb2] = [await hand(A), await hand(B)];
    trade.hands = ha2[x] === ha[x] - 1 && ha2[y] === ha[y] + 1 && hb2[x] === hb[x] + 1 && hb2[y] === hb[y] - 1;
    await click(A, '.dlg-actions [data-act="close-modal"]');
    return true;
  };
  await H.page.selectOption('#sel-speed', 'instant'); // the host paces the bots: several moves per tick from here
  const ticks0 = (H.ops.tick || 0) + (G.ops.tick || 0), hints0 = (H.ops.hint || 0) + (G.ops.hint || 0);
  r = await play([H, G], (s) => s.turn >= TURNS && !!trade, tryTrade);
  note('both people play ' + TURNS + ' turns (event cards) through Hint and "Do it" while the bots move on ticks', r.ok, r.ok ? 'reached turn ' + r.turn : r.why);
  both = await settled([H, G]);
  note('no page errors, and both pages end on the same room version and position', !errors.length && !!both && both[0].v === both[1].v && (await pub(H)) === (await pub(G)), both ? 'version ' + both[0].v : 'never settled');
  note('hints and bot moves come from the server, and every request says it plays traders',
    (H.ops.hint || 0) + (G.ops.hint || 0) > hints0 && (H.ops.tick || 0) + (G.ops.tick || 0) > ticks0 && !H.ops.untagged && !G.ops.untagged, JSON.stringify([H.ops, G.ops]));
  note('trade between two people: the asker sees whom they wait for, the other gets the offer dialog', !!trade && trade.waiting && trade.offered, trade && JSON.stringify(trade));
  note('trade between two people: accepting moves one card each way and the asker is told', !!trade && trade.told && trade.hands);
  pH = await priv(H); pG = await priv(G);
  note('privacy holds after the turns too', privOk(pH) && privOk(pG), JSON.stringify([pH, pG]));
  const masked = await H.page.evaluate(() => {
    const rows = document.querySelectorAll('#standings .prow');
    return { seat: /Bramble/.test(rows[1].textContent) && !/away/.test(rows[1].textContent) && !!rows[1].querySelector('.pres.on'), bot: /Hard bot/i.test(rows[2].textContent), host: /host/.test(rows[0].textContent) && /you/.test(rows[0].textContent) };
  });
  note('the standings show the other person as connected, the bots with their levels, you as host', masked.seat && masked.bot && masked.host, JSON.stringify(masked));
  await shot(H, 'tb-online-game-host-desktop');
  await shot(G, 'tb-online-game-guest-phone-dark');

  // ============================================================ reload, seats, leaving
  await quiet([H, G]);
  both = await settled([H, G]);
  const before = { pub: await pub(H), v: both ? both[0].v : -1, hand: JSON.stringify(await hand(H)) };
  await H.page.reload();
  const back = await until(H, () => window.TB && TB.UI.net.on && TB.UI.net.view && TB.UI.net.view.state && !document.querySelector('#room-code'), null, 10000);
  const after = back ? { pub: await pub(H), s: await snap(H), hand: JSON.stringify(await hand(H)) } : null;
  note('reloading the host page rejoins the same room at the same position', back && after.s.code === code && after.s.me === 0 && after.s.v === before.v && after.pub === before.pub && after.hand === before.hand && (await text(H, '#btn-online')) === 'Room ' + code,
    back ? 'version ' + before.v + ' -> ' + after.s.v : 'did not resume');

  // the host hands the guest's seat to a bot from the room dialog
  await quiet([H, G]);
  await click(H, '#btn-online');
  await H.page.waitForSelector('#seat-sel-1');
  await shot(H, 'tb-online-room-dialog-host-desktop');
  await H.page.selectOption('#seat-sel-1', 'bot:medium');
  const taken = await until(H, () => TB.UI.net.view.seats[1].kind === 'bot' && /Medium bot/i.test(document.querySelectorAll('#standings .prow')[1].textContent));
  const kicked = await until(G, () => !TB.UI.net.on && /no longer seated/.test(document.querySelector('#toast').textContent), null, 20000);
  const home = await G.page.evaluate(() => ({ seed: TB.UI.state.seed, me: TB.UI.me, room: localStorage.getItem('traders.room'), label: document.querySelector('#btn-online').textContent }));
  note('the host hands a person\'s seat to a bot; that person is told and is back in their solo game', taken && kicked && home.seed === soloG && home.me === 0 && home.room === null && home.label === 'Play online', JSON.stringify(home));

  // the host reopens the seat and the friend rejoins mid-game from the invite link
  await H.page.selectOption('#seat-sel-1', 'open');
  const opened = await until(H, () => TB.UI.net.view.seats[1].kind === 'open' && /Open seat/.test(document.querySelector('.seats').textContent));
  await click(H, '.dlg-actions [data-act="close-modal"]');
  await G.page.goto(base + '?room=' + code + '&game=traders');
  await G.page.waitForSelector('#on-code');
  const prefilled = await G.page.inputValue('#on-code');
  await G.page.fill('#on-name', 'Bramble');
  await click(G, '[data-act="on-join"]');
  const rejoined = await until(G, () => TB.UI.net.on && TB.UI.net.view && TB.UI.net.view.state && TB.UI.me === 1 && !document.querySelector('#on-code'));
  both = await settled([H, G]);
  note('the host reopens the seat; the friend rejoins mid-game from the invite link and takes it', opened && prefilled === code && rejoined && !!both && (await pub(H)) === (await pub(G)), prefilled);
  r = await play([H, G], (s) => s.turn >= TURNS + 2);
  note('the game goes on with both people after the rejoin', r.ok, r.why || 'turn ' + r.turn);

  // the guest leaves mid-game (after a confirmation): a bot takes the seat and the game goes on
  await quiet([G, H]);
  await click(G, '#btn-online');
  await G.page.waitForSelector('.dialog [data-act="room-leave"]');
  await shot(G, 'tb-online-room-dialog-guest-phone-dark');
  await click(G, '.dialog [data-act="room-leave"]');
  const asked = await until(G, () => /Leave the room\?/.test(document.querySelector('#dlg-title').textContent));
  await click(G, '[data-act="confirm-yes"]');
  const left = await until(G, () => !TB.UI.net.on && localStorage.getItem('traders.room') === null && TB.UI.state.seed);
  const botNow = await until(H, () => TB.UI.net.view.seats[1].kind === 'bot');
  const t0 = (await snap(H)).turn;
  r = await play([H], (s) => s.turn >= t0 + 2);
  note('the guest leaves after an in-page confirmation; a bot takes the seat and the game keeps moving', asked && left && botNow && r.ok, r.ok ? 'turn ' + t0 + ' -> ' + r.turn : r.why);
  note('back in the solo game after leaving, still saved', (await G.page.evaluate(() => TB.UI.state.seed)) === soloG && (await saves())[1] === soloG);

  // and comes back once more by typing the code
  await quiet([H]);
  await click(H, '#btn-online');
  await H.page.waitForSelector('#seat-sel-1');
  await H.page.selectOption('#seat-sel-1', 'open');
  await until(H, () => TB.UI.net.view.seats[1].kind === 'open');
  await click(H, '.dlg-actions [data-act="close-modal"]');
  await openOnline(G, 'Bramble');
  await G.page.type('#on-code', code.toLowerCase());
  await click(G, '[data-act="on-join"]');
  note('joining by typing the code (in lower case) takes the reopened seat', await until(G, () => TB.UI.net.on && TB.UI.net.view && TB.UI.net.view.state && TB.UI.me === 1));

  // ============================================================ game over and the rematch
  const room = await store.get(code);
  room.state.players[room.state.cur].vpCards += 20; // the next move of whoever is on turn wins
  await store.put(room, room.v);
  r = await play([H, G], async () => (await Promise.all([H, G].map(snap))).every((x) => x.over));
  await until(G, () => !!document.querySelector('.dialog [data-act="room-leave"]'));
  const overUi = await Promise.all([H, G].map((who) => who.page.evaluate(() => ({
    title: (document.querySelector('#dlg-title') || {}).textContent, rematch: !!document.querySelector('.dialog [data-act="room-rematch"]'),
    leave: !!document.querySelector('.dialog [data-act="room-leave"]'), fresh: !!document.querySelector('.dialog [data-act="open-new"]'),
  }))));
  await shot(G, 'tb-online-over-guest-phone-dark');
  await shot(H, 'tb-online-over-host-desktop');
  note('game over: final scores offer "Back to lobby" to the host only and "Leave room" to everyone',
    !r.why && overUi.every((u, i) => /win/.test(u.title || '') && u.leave && u.fresh && u.rematch === (i === 0)), r.why || JSON.stringify(overUi));
  await click(H, '.dialog [data-act="room-rematch"]');
  const lobbyAgain = (await Promise.all([H, G].map((who) => until(who, () => TB.UI.net.view && TB.UI.net.view.phase === 'lobby' && !!document.querySelector('#room-code') && !!document.querySelector('#lobby-chart'))))).every(Boolean);
  note('the host\'s "Back to lobby" returns both to the lobby with a fresh island', lobbyAgain);
  // three people cannot switch to the two-player variant
  await H.page.selectOption('#seat-sel-2', 'open');
  await until(H, () => TB.UI.net.view.seats[2].kind === 'open');
  const third = await sit('third', DESK);
  await openOnline(third, 'Tess');
  await third.page.fill('#on-code', code);
  await click(third, '[data-act="on-join"]');
  await third.page.waitForSelector('#room-code');
  await H.page.click('#ro-two');
  const refusedTwo = (await until(H, () => /Remove the extra players/.test(document.querySelector('#toast').textContent))) && (await H.page.evaluate(() => TB.UI.net.view.seats.length === 4 && !document.querySelector('#ro-two').checked));
  note('with three people seated the host cannot switch to two players: told why, the box stays off', refusedTwo);
  await click(third, '.dialog [data-act="room-leave"]');
  await until(third, () => !TB.UI.net.on);
  await third.ctx.close();
  await click(H, '.dialog [data-act="room-leave"]');
  const passed = (await until(G, () => TB.UI.net.view.host === 1 && TB.UI.net.view.seats[0].kind === 'open' && !!document.querySelector('[data-act="lobby-start"]')))
    && (await until(H, () => !TB.UI.net.on && localStorage.getItem('traders.room') === null));
  note('when the host leaves the lobby the other person becomes host and can start', passed);
  await click(G, '.dialog [data-act="room-leave"]');
  await until(G, () => !TB.UI.net.on);

  // ============================================================ room 2: Catan for Two, the Traders & Barbarians scenario
  seating.order = drawSeating; // rooms 2 and 3: whoever the draw seats where
  await openOnline(H, 'Hana');
  await click(H, '[data-act="on-create"]');
  await waitSel(H, '#room-code');
  const code2 = (await text(H, '#room-code')).trim();
  await click(H, '[data-act="tbn-scen"][data-s="traders"]');
  await until(H, () => TB.UI.net.view.opts.scenario === 'traders');
  await H.page.check('#ro-two');
  const two = await until(H, () => TB.UI.net.view.seats.length === 2 && TB.UI.net.view.preview.variants.two && /of 2/.test(document.querySelector('.lobby .dlg-label').textContent) && document.querySelectorAll('.seats .seat').length === 2);
  const neutralsShown = await H.page.evaluate(() => (TB.UI.net.view.preview.neutrals || []).length === 2 && TB.UI.net.view.preview.buildings.filter(Boolean).length > 0);
  await openOnline(G, 'Bram');
  await G.page.fill('#on-code', code2);
  await click(G, '[data-act="on-join"]');
  await waitSel(G, '#room-code');
  const g2 = await G.page.evaluate(() => ({ you: TB.UI.me, seat: TB.UI.net.seat, view: TB.UI.net.view.you, n: TB.UI.net.view.seats.length }));
  const T3 = await sit('third', PHONE);
  await openOnline(T3, 'Tess');
  await T3.page.fill('#on-code', code2);
  await click(T3, '[data-act="on-join"]');
  const full = await until(T3, () => /full/.test((document.querySelector('#on-err') || {}).textContent || ''));
  await T3.ctx.close();
  note('a two-player room: 2 seats, the neutral settlements on the lobby island, the guest takes seat 1, a third person is told it is full',
    two && neutralsShown && g2.view === 1 && g2.n === 2 && full, JSON.stringify(g2));
  await shot(G, 'tb-online-lobby-two-phone-dark');
  await click(H, '[data-act="lobby-start"]');
  const on2 = (await onBoard(H)) && (await onBoard(G));
  const p2 = await priv(G);
  r = on2 ? await play([H, G], (s) => s.turn >= 6) : { ok: false, why: 'never on the board' };
  note('Catan for Two, Traders & Barbarians: both people play turns with the scenario\'s own panels; rivals stay hidden',
    on2 && r.ok && p2.scenario === 'traders' && p2.variants.two && privOk(p2) && !errors.length, r.why || 'turn ' + r.turn);
  pH = await priv(H);
  note('privacy in the two-player game after the turns', privOk(pH) && privOk(await priv(G)), JSON.stringify(pH));
  note('the two-player table at 390x844 has no horizontal overflow', (await overflow(G)) === 0, 'overflow ' + (await overflow(G)));
  await shot(H, 'tb-online-two-traders-host-desktop');
  await shot(G, 'tb-online-two-traders-guest-phone-dark');
  for (const who of [H, G]) await leaveRoom(who);

  // ============================================================ room 3: Merchant Trains, one person and three bots
  await openOnline(G, 'Bram');
  await click(G, '[data-act="on-create"]');
  await waitSel(G, '#room-code');
  await click(G, '[data-act="tbn-scen"][data-s="caravans"]');
  await until(G, () => TB.UI.net.view.preview.scenario === 'caravans');
  await G.page.selectOption('#sel-speed', 'instant').catch(() => {});
  await G.page.evaluate(() => { TB.UI.settings.speed = 'instant'; });
  await click(G, '[data-act="lobby-start"]');
  const on3 = await onBoard(G);
  r = on3 ? await play([G], (s) => s.turn >= 6) : { ok: false, why: 'never on the board' };
  const p3 = await priv(G);
  note('Merchant Trains with three bots: the plug-in draws the trains and the game moves on', on3 && r.ok && p3.scenario === 'caravans' && privOk(p3) && !errors.length && (await G.page.evaluate(() => document.querySelectorAll('#board .tbc-start, #board .tbc-head, #board .tbc-end').length > 0)), r.why || 'turn ' + r.turn);
  await shot(G, 'tb-online-caravans-phone-dark');
  // a reload resumes here too, and the menu card says so
  await G.page.goto(origin + '/');
  const menuRejoin = await until(G, () => /Rejoin room/.test(document.body.textContent));
  await G.page.goto(base);
  const resumed = await until(G, () => window.TB && TB.UI.net.on && TB.UI.net.view && TB.UI.net.view.state && TB.UI.state.scenario === 'caravans', null, 10000);
  note('the main menu offers "Rejoin room", and opening the page resumes the seat', menuRejoin && resumed);
  await leaveRoom(G);

  // ============================================================ room 4: six seats, two people and four bots, paired turns
  await openOnline(H, 'Hana');
  const inviteText = await text(H, '.dialog .dlg-body p');
  await click(H, '[data-act="on-create"]');
  await waitSel(H, '#room-code');
  const code4 = (await text(H, '#room-code')).trim();
  await click(H, '[data-act="tbn-scen"][data-s="fishing"]');
  await until(H, () => TB.UI.net.view.opts.scenario === 'fishing');
  await H.page.check('#ro-two');
  await until(H, () => TB.UI.net.view.seats.length === 2);
  await click(H, '[data-act="tbn-players"][data-n="6"]');
  const six = await until(H, () => { const v = TB.UI.net.view; return v.seats.length === 6 && v.opts.players === 6 && !v.opts.variants.two && !document.querySelector('#ro-two').checked && document.querySelectorAll('.seats .seat').length === 6 && /of 6/.test(document.querySelector('.lobby .dlg-label').textContent) && v.preview.hexes.filter((h) => h.terrain !== 'sea').length === 30; });
  const lob6 = await H.page.evaluate(() => ({ sw: document.querySelectorAll('.seats .swatch').length, on: (document.querySelector('[data-act="tbn-players"].on') || {}).dataset, note: (document.querySelector('#ro-pnote') || {}).textContent, lakes: (TB.UI.net.view.preview.layout.lakes || []).length }));
  note('room for six: "up to seven friends"; Two players then 6 players: two switches off, six seats, a swatch for each of the eight colours, the 30-hex fishing island with two lakes in the lobby',
    /up to seven friends/.test(inviteText) && six && lob6.sw === 8 && lob6.on && lob6.on.n === '6' && /second player/.test(lob6.note) && lob6.lakes === 2, JSON.stringify([inviteText, lob6]));
  await openOnline(G, 'Bram');
  await G.page.fill('#on-code', code4);
  await click(G, '[data-act="on-join"]');
  await waitSel(G, '#room-code');
  const g6 = await until(G, () => TB.UI.net.view.seats.length === 6 && TB.UI.net.view.you === 1 && document.querySelectorAll('.seats .seat').length === 6 && !!document.querySelector('[data-act="tbn-players"][disabled]'));
  note('the guest sees all six seats, the count read-only', g6);
  await shot(H, 'tb-online-lobby-six-desktop');
  await shot(G, 'tb-online-lobby-six-phone-dark', true);
  note('the six-seat lobby at 390x844 has no horizontal overflow', (await overflow(G)) === 0, 'overflow ' + (await overflow(G)));
  await H.page.evaluate(() => { TB.UI.settings.speed = 'instant'; });
  // the seating is drawn at the start: MOVED6 moves both people and every bot
  const drawNote6 = [await text(H, '#lobby-order'), await text(G, '#lobby-order')];
  note('the lobby tells everyone that the turn order is drawn at random at the start', drawNote6.every((t) => /turn order is drawn at random/.test(t || '')), String(drawNote6[1]));
  const LOBBY6 = ['Hana', 'Bram', 'Odile', 'Pell', 'Quill', 'Rosa'];
  const lobbyHues6 = await H.page.evaluate(() => TB.UI.net.view.seats.map((s) => s.color));
  const TABLE6 = MOVED6.map((i) => LOBBY6[i]).join(), HUES6 = MOVED6.map((i) => lobbyHues6[i]).join();
  const SEAT_H6 = MOVED6.indexOf(0), SEAT_G6 = MOVED6.indexOf(1);
  seating.order = () => MOVED6.slice();
  await click(H, '[data-act="lobby-start"]');
  const on4 = (await onBoard(H)) && (await onBoard(G));
  seating.order = drawSeating;
  // each page, from what it shows and holds: its seat, the names and colours round the table, its own hand, the seat it would ask for after a reload
  const drawn6 = await Promise.all([H, G].map((who) => who.page.evaluate(() => {
    const U = TB.UI, v = U.net.view, st = U.state, me = U.me;
    return {
      me, you: v.you, host: v.host, name: st.players[me].name,
      table: st.players.map((p) => p.name).join(), hues: st.players.map((p) => p.color).join(), seats: v.seats.map((s) => s.name).join(), seatHues: v.seats.map((s) => s.color).join(),
      rows: Array.from(document.querySelectorAll('#standings .pname')).map((e) => e.textContent).join(),
      own: !('hidden' in st.players[me].hand), others: st.players.every((p, i) => i === me || Number.isInteger(p.hand.hidden)),
      kept: JSON.parse(localStorage.getItem('traders.room')).seat,
    };
  })));
  note('the start draws the seating: both pages find themselves in their new seats, under their own names and colours, holding their own hands',
    on4 && drawn6[0].me === SEAT_H6 && drawn6[1].me === SEAT_G6 && drawn6[0].name === LOBBY6[0] && drawn6[1].name === LOBBY6[1]
      && drawn6.every((d) => d.you === d.me && d.kept === d.me && d.host === SEAT_H6 && d.table === TABLE6 && d.seats === TABLE6 && d.hues === HUES6 && d.seatHues === HUES6 && d.rows === TABLE6 && d.own && d.others),
    JSON.stringify(drawn6));
  const seen = { p2: {}, other: {} };
  // while a person is player 2: their banner names their part; the other page names the second part too
  const watch = async (who) => {
    const sNow = await snap(who);
    if (!sNow.paired || sNow.over) return false;
    const look = await Promise.all([H, G].map((x) => x.page.evaluate(() => ({ title: (document.querySelector('#banner strong') || {}).textContent || '', pair: !!document.querySelector('#banner .tb-pairline'), marks: document.querySelectorAll('#standings .prow .tb-pm').length }))));
    if (sNow.mine) seen.p2[who.label] = look[who === H ? 0 : 1];
    else if (sNow.who === (who === H ? SEAT_G6 : SEAT_H6)) seen.other[who.label] = look[who === H ? 0 : 1];
    return false;
  };
  r = on4 ? await play([H, G], async () => {
    const st = await H.page.evaluate(() => TB.UI.state.log.filter((en) => en.kind === 'pair').map((en) => en.p));
    return st.includes(SEAT_H6) && st.includes(SEAT_G6) && Object.keys(seen.p2).length === 2;
  }, watch) : { ok: false, why: 'never on the board' };
  const p6 = await priv(G);
  note('six seats online: both people play through paired turns, each acting as player 2 (banner "Your part as player 2"); the other page shows it as the second part; 1/2 marks on both',
    on4 && r.ok && p6.scenario === 'fishing' && p6.bots.length === 6 && privOk(p6) && !errors.length &&
    Object.values(seen.p2).every((l) => /player 2/.test(l.title) && l.pair && l.marks === 2) && Object.values(seen.other).every((l) => /second part/.test(l.title)), r.why || JSON.stringify(seen));
  both = await settled([H, G]);
  note('the six-seat game: both pages on the same position', !!both && (await pub(H)) === (await pub(G)));
  note('the six-player table at 390x844 has no horizontal overflow', (await overflow(G)) === 0, 'overflow ' + (await overflow(G)));
  await shot(H, 'tb-online-six-desktop');
  await shot(G, 'tb-online-six-phone-dark', true);
  for (const who of [H, G]) await leaveRoom(who);

  // ============================================================ room 5: eight seats, two people and six bots, Traders & Barbarians
  await openOnline(H, 'Hana');
  await click(H, '[data-act="on-create"]');
  await waitSel(H, '#room-code');
  const code5 = (await text(H, '#room-code')).trim();
  await click(H, '[data-act="tbn-scen"][data-s="traders"]');
  await until(H, () => TB.UI.net.view.opts.scenario === 'traders');
  await click(H, '[data-act="tbn-players"][data-n="8"]');
  const eight = await until(H, () => { const v = TB.UI.net.view; return v.seats.length === 8 && v.opts.players === 8 && document.querySelectorAll('.seats .seat').length === 8 && /of 8/.test(document.querySelector('.lobby .dlg-label').textContent) && v.preview.hexes.filter((h) => h.terrain !== 'sea').length === 52; });
  const lob8 = await H.page.evaluate(() => ({ sw: document.querySelectorAll('.seats .seat:first-child .swatch').length, on: ((document.querySelector('[data-act="tbn-players"].on') || {}).dataset || {}).n, counts: Array.from(document.querySelectorAll('[data-act="tbn-players"]')).map((b) => b.dataset.n).join(','), note: (document.querySelector('#ro-pnote') || {}).textContent, hues: new Set(TB.UI.net.view.seats.map((s) => s.color)).size, barbs: (TB.UI.net.view.preview.barbarians || []).length }));
  note('room for eight: the count runs 4 to 8; eight seats in eight colours, the 52-hex Traders & Barbarians island with four barbarians in the lobby; the note says the 7–8 box is this game\'s own',
    eight && lob8.counts === '4,5,6,7,8' && lob8.on === '8' && lob8.hues === 8 && lob8.sw === 8 && lob8.barbs === 4 && /own 7–8 box/.test(lob8.note) && /four seats on/.test(lob8.note), JSON.stringify(lob8));
  await openOnline(G, 'Bram');
  await G.page.fill('#on-code', code5);
  await click(G, '[data-act="on-join"]');
  await waitSel(G, '#room-code');
  const g8 = await until(G, () => TB.UI.net.view.seats.length === 8 && TB.UI.net.view.you === 1 && document.querySelectorAll('.seats .seat').length === 8);
  note('the guest sees all eight seats', g8);
  await shot(H, 'tb-online-lobby-eight-desktop');
  await shot(G, 'tb-online-lobby-eight-phone-dark', true);
  note('the eight-seat lobby at 390x844 has no horizontal overflow', (await overflow(G)) === 0, 'overflow ' + (await overflow(G)));
  await H.page.evaluate(() => { TB.UI.settings.speed = 'instant'; });
  const LOBBY8 = ['Hana', 'Bram', 'Odile', 'Pell', 'Quill', 'Rosa', 'Silas', 'Thea'];
  const SEAT_H8 = MOVED8.indexOf(0), SEAT_G8 = MOVED8.indexOf(1);
  seating.order = () => MOVED8.slice();
  await click(H, '[data-act="lobby-start"]');
  const on5 = (await onBoard(H)) && (await onBoard(G));
  seating.order = drawSeating;
  const drawn8 = await Promise.all([H, G].map((who) => who.page.evaluate(() => {
    const U = TB.UI, st = U.state;
    return { me: U.me, name: st.players[U.me].name, table: st.players.map((p) => p.name).join(), huge: st.huge, land: st.hexes.filter((h) => h.terrain !== 'sea').length, rows: document.querySelectorAll('#standings .prow[data-p]').length };
  })));
  note('the eight-seat game starts on the 52-hex island with the drawn seating on both pages, eight rows in the standings',
    on5 && drawn8[0].me === SEAT_H8 && drawn8[1].me === SEAT_G8 && drawn8[0].name === 'Hana' && drawn8[1].name === 'Bram' && drawn8.every((d) => d.huge && d.land === 52 && d.rows === 8 && d.table === MOVED8.map((i) => LOBBY8[i]).join()), JSON.stringify(drawn8));
  const seen8 = { p2: {}, other: {} };
  const watch8 = async (who) => {
    const sNow = await snap(who);
    if (!sNow.paired || sNow.over) return false;
    const look = await Promise.all([H, G].map((x) => x.page.evaluate(() => ({ title: (document.querySelector('#banner strong') || {}).textContent || '', tip: (document.querySelector('#banner .tb-pairline') || {}).title || '', cur: TB.UI.state.cur, p2: TB.UI.state.p2 }))));
    if (sNow.mine) seen8.p2[who.label] = look[who === H ? 0 : 1];
    else if (sNow.who === (who === H ? SEAT_G8 : SEAT_H8)) seen8.other[who.label] = look[who === H ? 0 : 1];
    return false;
  };
  r = on5 ? await play([H, G], async () => {
    const st = await H.page.evaluate(() => TB.UI.state.log.filter((en) => en.kind === 'pair').map((en) => en.p));
    return st.includes(SEAT_H8) && st.includes(SEAT_G8) && Object.keys(seen8.p2).length === 2;
  }, watch8) : { ok: false, why: 'never on the board' };
  const p8 = await priv(G);
  note('eight seats online: both people play through paired turns, each acting as player 2 four seats on from player 1; rivals stay hidden',
    on5 && r.ok && p8.scenario === 'traders' && p8.bots.length === 8 && privOk(p8) && privOk(await priv(H)) && !errors.length &&
    Object.values(seen8.p2).every((l) => /player 2/.test(l.title) && /four seats on/.test(l.tip) && (l.cur + 4) % 8 === l.p2) && Object.values(seen8.other).every((l) => /second part/.test(l.title)), r.why || JSON.stringify(seen8));
  both = await settled([H, G]);
  note('the eight-seat game: both pages on the same position', !!both && (await pub(H)) === (await pub(G)));
  note('the eight-player table at 390x844 has no horizontal overflow', (await overflow(G)) === 0, 'overflow ' + (await overflow(G)));
  await shot(H, 'tb-online-eight-desktop');
  await shot(G, 'tb-online-eight-phone-dark', true);
  for (const who of [H, G]) await leaveRoom(who);

  // ============================================================ the wrong game's page
  const cities = await handle({ op: 'create', name: 'Kit' }, store);
  const sea = await handle({ op: 'create', name: 'Sal', game: 'seafarers' }, store);
  const trad = await handle({ op: 'create', name: 'Tam', game: 'traders' }, store);
  await openOnline(G, 'Cyd');
  await G.page.fill('#on-code', sea.json.code);
  await click(G, '[data-act="on-join"]');
  const toSea = await until(G, () => /seafarers\.html/.test(location.pathname) && window.SF && SF.UI && !!document.querySelector('#on-code'), null, 10000);
  const f1 = toSea ? { code: await G.page.inputValue('#on-code'), name: await G.page.inputValue('#on-name') } : null;
  note('a Saltwind Isles code typed on the traders page opens it on seafarers.html, code and name filled in', toSea && f1.code === sea.json.code && f1.name === 'Cyd', JSON.stringify(f1));
  await G.page.fill('#on-code', trad.json.code);
  await click(G, '[data-act="on-join"]');
  const fromSea = await until(G, () => /traders\.html/.test(location.pathname) && window.TB && TB.UI && !!document.querySelector('#on-code'), null, 10000);
  const f2 = fromSea ? { code: await G.page.inputValue('#on-code'), name: await G.page.inputValue('#on-name') } : null;
  note('a traders code typed on the Saltwind Isles page comes to traders.html, code and name filled in', fromSea && f2.code === trad.json.code && f2.name === 'Cyd', JSON.stringify(f2));
  await G.page.fill('#on-code', cities.json.code);
  await click(G, '[data-act="on-join"]');
  const toCities = await until(G, () => /cities\.html/.test(location.pathname) && window.BH && BH.UI && !!document.querySelector('#on-code'), null, 10000);
  note('a Cities & Knights code typed on the traders page goes to cities.html', toCities && (await G.page.inputValue('#on-code')) === cities.json.code);
  if (toCities) {
    await G.page.fill('#on-code', trad.json.code);
    await G.page.fill('#on-name', 'Cyd');
    await click(G, '[data-act="on-join"]');
  }
  const fromCities = await until(G, () => /traders\.html/.test(location.pathname) && window.TB && TB.UI && !!document.querySelector('#on-code'), null, 10000);
  note('a traders code typed on the Cities & Knights page comes to traders.html', fromCities && (await G.page.inputValue('#on-code')) === trad.json.code);
  await G.page.goto(origin + '/?room=' + sea.json.code + '&game=seafarers');
  const menuSea = await until(G, () => /seafarers\.html/.test(location.pathname) && !!document.querySelector('#on-code'), null, 10000);
  await G.page.goto(base + '?room=' + sea.json.code + '&game=seafarers');
  const pageSea = await until(G, () => /seafarers\.html/.test(location.pathname) && !!document.querySelector('#on-code'), null, 10000);
  note('invites of another game sent to the menu or to traders.html land on that game\'s page', menuSea && pageSea);

  // ============================================================ no server, no online play
  const artifact = fs.readFileSync(path.join(__dirname, '..', '..', 'dist', 'traders-artifact.html'), 'utf8');
  const pageSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'traders.html'), 'utf8');
  const flagAt = artifact.indexOf('window.BH_NO_ONLINE = true'), codeAt = artifact.indexOf('// ---- src/tb/core/topology.js');
  const offCtx = await browser.newContext({ viewport: DESK });
  await offCtx.addInitScript(() => { window.BH_NO_ONLINE = true; });
  const off = await offCtx.newPage();
  off.on('pageerror', (e) => errors.push('off: PAGEERROR ' + e.message));
  await off.goto(base + '?room=ABCDE');
  await off.waitForFunction(() => window.TB && TB.UI && TB.UI.state);
  const offUi = await off.evaluate(() => ({ btn: document.querySelector('#btn-online').hidden, entry: document.querySelectorAll('.dialog [data-act="open-online"]').length, title: document.querySelector('#dlg-title').textContent }));
  note('only the artifact build switches online play off, and with the switch every entry point is hidden',
    flagAt > 0 && flagAt < codeAt && pageSrc.indexOf('BH_NO_ONLINE = true') < 0 && offUi.btn && offUi.entry === 0 && /Welcome/.test(offUi.title), JSON.stringify(offUi));
  await offCtx.close();

  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  if (errors.length) console.log('PAGE ERRORS:\n' + errors.slice(0, 6).join('\n---\n'));
  await browser.close();
  server.close();
  process.exit(failed || errors.length ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
