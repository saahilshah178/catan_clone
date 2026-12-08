// Oakhaven online play, end to end: real browser pages against the local room server
// (server/dev.js), every move made through the UI. Two people and two bots share one room: the
// lobby, the island, setup and a dozen turns, a trade between the two people and an offer to
// everyone (each person answers from their own page, bots inside the request, the asker chooses),
// the hint, a reload, a lost connection, leaving and rejoining, the end of the game and the rematch.
// Then a room of six (the host picks 6 players in the lobby; the friend joins on a phone): six seats, the big
// island, and the paired players turn through Hint and "Do it" until each person has been player 2.
// Then a room of eight (this game's own 7-8 box): eight seats, the huge island, player 2 four seats on, the end.
// Then the routes between the three games: invites through the main menu, and codes typed into the
// wrong game's page, every way round. Each page is its own browser context, with its own storage.
// Usage: node test/classic/online.js        (SHOT_DIR=some/dir also saves screenshots along the way)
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
const asJoined = (n) => Array.from({ length: n }, (_, i) => i);
const MOVED6 = [2, 3, 1, 5, 0, 4]; // MOVED6[i] is the lobby seat that takes seat i: nobody stays put
const MOVED8 = [3, 6, 0, 7, 1, 2, 5, 4]; // the same for the room of eight
seating.order = asJoined;

const SHOTS = process.env.SHOT_DIR || '';
const DESK = { width: 1360, height: 900 };
const PHONE = { width: 390, height: 844 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const server = await start(0);
  const origin = 'http://127.0.0.1:' + server.address().port;
  const base = origin + '/classic.html';
  const browser = await chromium.launch();
  const errors = [];
  const results = [];
  const note = (name, ok, extra) => { results.push({ name, ok: !!ok }); console.log((ok ? '  ok  ' : 'FAIL  ') + name + (extra ? '  (' + extra + ')' : '')); };
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

  // ------------------------------------------------------------ helpers
  // a person at their own browser
  async function sit(label, viewport, url, scheme) {
    const ctx = await browser.newContext({ viewport: viewport || DESK, colorScheme: scheme || 'light', deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(label + ': PAGEERROR ' + e.message + '\n' + (e.stack || '')));
    // a refused request (wrong code, full room) is logged by the browser itself: that is not a page error
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(label + ': ' + m.text()); });
    const who = { ctx, page, label, ops: {} };
    page.on('request', (req) => {
      if (!/\/api\/room$/.test(req.url())) return;
      let b = null;
      try { b = req.postDataJSON(); } catch (e) { b = null; }
      if (b && b.op) { who.ops[b.op] = (who.ops[b.op] || 0) + 1; if (b.game !== 'classic' && /classic/.test(page.url())) who.ops.untagged = (who.ops.untagged || 0) + 1; }
    });
    await page.goto(url || base);
    await page.waitForFunction(() => window.CL && CL.UI && CL.UI.state);
    return who;
  }
  const shot = async (who, name, full) => { if (SHOTS) await who.page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: !!full }); };
  const click = async (who, sel, ms) => { try { await who.page.click(sel, { timeout: ms || 1500 }); return true; } catch (e) { return false; } };
  const has = (who, sel) => who.page.evaluate((s) => Array.from(document.querySelectorAll(s)).some((el) => !el.disabled && !el.dataset.why && el.getClientRects().length > 0), sel);
  const idle = (who) => who.page.waitForFunction(() => !CL.UI.ui.busy, null, { timeout: 15000 });
  const until = async (who, fn, arg, ms) => { try { await who.page.waitForFunction(fn, arg, { timeout: ms || 8000 }); return true; } catch (e) { return false; } };
  const text = (who, sel) => who.page.evaluate((s) => { const el = document.querySelector(s); return el ? el.textContent : null; }, sel);
  const overflow = (who) => who.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const snap = (who) => who.page.evaluate(() => {
    const U = CL.UI, net = U.net, st = U.state;
    const d = U.decision();
    return {
      on: net.on, code: net.code, v: net.v, phase: net.view ? net.view.phase : null, me: U.me,
      type: d.type, who: d.player, mine: d.player === U.me && st.phase !== 'over', turn: st.turn, over: st.phase === 'over',
      busy: U.ui.busy, dialog: !!document.querySelector('.dialog'),
      human: net.view && net.view.state && d.player >= 0 ? net.view.seats[d.player].kind === 'human' : !net.on,
      pieces: st.buildings.filter(Boolean).length + st.roads.filter((r) => r != null).length,
    };
  });
  // the public position, as this page sees it
  const pub = (who) => who.page.evaluate(() => { const st = CL.UI.state; return JSON.stringify({ buildings: st.buildings, roads: st.roads, robber: st.robber, hexes: st.hexes, ports: st.ports, turn: st.turn, supply: st.supply }); });
  const hand = (who) => who.page.evaluate(() => { const h = Object.assign({}, CL.UI.state.players[CL.UI.me].hand); delete h.hidden; return h; });
  const total = (h) => Object.keys(h).reduce((n, k) => n + h[k], 0);
  // wait until the table is waiting for a person and every page holds the same version of it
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
  // into the Play online dialog, whether the page opened on the welcome dialog or on the table
  async function openOnline(who, name) {
    if (!(await has(who, '#on-name'))) {
      if (await has(who, '.dlg-actions [data-act="open-online"]')) await click(who, '.dlg-actions [data-act="open-online"]');
      else await click(who, '#btn-online');
    }
    await who.page.waitForSelector('#on-name');
    if (name) await who.page.fill('#on-name', name);
  }

  // One step of play by this page, the way a person would do it: when it is this page's decision,
  // ask for a Hint (the server answers it) and press "Do it". If the hint has nothing to press, use
  // the dialog's own buttons or the board.
  const OWN = ['submit-discard', 'steal', 'respond', 'choose-trade', 'pick-add', 'skip', 'roll', 'end'];
  async function move(who) {
    const s = await snap(who);
    if (s.busy || s.over || (s.on && s.phase !== 'playing') || !s.mine) return null;
    if (!(await has(who, '[data-act="hint-do"]'))) {
      const asked = (await has(who, '.dialog [data-act="hint"]')) ? await click(who, '.dialog [data-act="hint"]') : await click(who, '#build [data-act="hint"]');
      if (asked) await idle(who);
    }
    if (await has(who, '[data-act="hint-do"]')) {
      if (await click(who, '[data-act="hint-do"]')) { await idle(who); return 'hint'; }
      return null;
    }
    for (const act of OWN) {
      const sel = `.dialog [data-act="${act}"]:not([disabled]), #banner [data-act="${act}"]:not([disabled])`;
      if ((await has(who, sel)) && (await click(who, sel))) { await idle(who); return act; }
    }
    if ((await has(who, '#board .tgt')) && (await click(who, '#board .tgt'))) { await idle(who); return 'board'; }
    return null;
  }
  // everyone plays until `done(snapshot of the first page)`; fails if the turn number (during
  // setup, the count of pieces) stops advancing for 25 s
  async function play(people, done, before) {
    let mark = '', at = Date.now();
    for (;;) {
      const s = await snap(people[0]);
      const now = s.turn + ':' + (s.turn ? '' : s.pieces);
      if (await done(s)) return { ok: true, turn: s.turn };
      if (now !== mark) { mark = now; at = Date.now(); }
      else if (Date.now() - at > 25000) return { ok: false, why: 'stuck at turn ' + s.turn + ' on ' + s.type + ' by seat ' + s.who + (s.over ? ' (game over)' : '') };
      if (errors.length) return { ok: false, why: 'page error' };
      for (const who of people) {
        if (before && (await before(who))) continue;
        await move(who);
      }
      await sleep(10);
    }
  }
  // play on until the first page is the one being waited for and has no dialog in the way
  const quiet = (people) => play(people, (s) => s.mine && !s.dialog && !s.busy);
  const onBoard = async (who) => until(who, () => CL.UI.net.view && CL.UI.net.view.phase === 'playing' && !document.querySelector('#room-code') && document.querySelectorAll('#board polygon').length > 30);

  // ============================================================ the lobby
  const H = await sit('host', DESK);
  const soloH = await H.page.evaluate(() => CL.UI.state.seed);
  const welcome = await H.page.evaluate(() => /Welcome to Oakhaven/.test(document.querySelector('#dlg-title').textContent) && !!document.querySelector('.dlg-actions [data-act="open-online"]') && !document.querySelector('#btn-online').hidden);
  await openOnline(H, 'Hana');
  await click(H, '[data-act="on-create"]');
  await H.page.waitForSelector('#room-code');
  const code = (await text(H, '#room-code')).trim();
  const lobby0 = await H.page.evaluate(() => ({
    game: CL.UI.net.view.game, island: document.querySelectorAll('#lobby-chart polygon').length, letters: document.querySelectorAll('#lobby-chart .cl-letter').length,
    nums: document.querySelector('#ro-numberMode').value, target: document.querySelector('#ro-target').value, stored: JSON.parse(localStorage.getItem('oakhaven.room') || 'null'),
  }));
  note('the welcome dialog offers online play; the host creates an Oakhaven room with the real island in the lobby',
    welcome && /^[A-Z0-9]{5}$/.test(code) && (await text(H, '#btn-online')) === 'Room ' + code && lobby0.game === 'classic' && lobby0.island > 60 && lobby0.letters === 18 && lobby0.nums === 'spiral' && lobby0.target === '10' && lobby0.stored && lobby0.stored.code === code,
    code + ' ' + JSON.stringify(lobby0));

  // the menu knows about the seat
  const menu = await H.ctx.newPage();
  await menu.goto(origin + '/');
  const menuNote = await menu.evaluate(() => ({ note: document.querySelector('#save-cl').textContent, hidden: document.querySelector('#save-cl').hidden, label: document.querySelector('#go-cl-label').textContent }));
  await menu.close();
  note('the main menu says you have a seat in the Oakhaven room', !menuNote.hidden && menuNote.note.indexOf('online room ' + code) >= 0 && menuNote.label === 'Rejoin room ' + code, JSON.stringify(menuNote));

  // the guest follows an invite link that goes through the main menu
  const G = await sit('guest', PHONE, origin + '/?room=' + code + '&game=classic', 'dark');
  await G.page.waitForSelector('#on-code');
  const via = { url: G.page.url(), code: await G.page.inputValue('#on-code'), title: await text(G, '#dlg-title') };
  const soloG = await G.page.evaluate(() => CL.UI.state.seed);
  note('an invite link through the main menu (?room=CODE&game=classic) opens Oakhaven with the join form filled in',
    /\/classic\.html/.test(via.url) && via.code === code && via.title === 'Play online', JSON.stringify(via));
  await G.page.fill('#on-name', 'Bram');
  await click(G, '[data-act="on-join"]');
  await G.page.waitForSelector('#room-code');
  const namesOn = (who) => who.page.evaluate(() => Array.from(document.querySelectorAll('.seat')).map((li) => { const i = li.querySelector('input'); return i ? i.value : li.querySelector('.seat-name').textContent; }).join('|'));
  const seesBoth = (await until(H, () => /Bram/.test(document.querySelector('.seats').textContent))) && /Hana/.test(await text(G, '.seats'));
  note('the lobby on both pages shows both names, live; the address loses its query', seesBoth && !/room=/.test(G.page.url()), (await namesOn(H)) + ' / ' + (await namesOn(G)));

  await G.page.fill('#lb-name', 'Bramble');
  await G.page.press('#lb-name', 'Enter');
  await click(G, '[data-act="lobby-color"][data-c="onyx"]');
  const renamed = await until(H, () => { const s = CL.UI.net.view.seats[1]; return s.name === 'Bramble' && s.color === 'onyx' && /Bramble/.test(document.querySelector('.seats').textContent); });
  note('renaming and picking a colour reach the other page', renamed);

  // the host picks random discs and the points; the island follows, the same on both pages
  const islandOf = (who) => who.page.evaluate(() => { const el = document.querySelector('#lobby-chart'); return el ? el.innerHTML.length + ':' + CL.UI.net.view.preview.deal : ''; });
  const island1 = await islandOf(H);
  await H.page.selectOption('#ro-numberMode', 'random');
  await H.page.selectOption('#ro-target', '12');
  await click(H, '#ro-strictPhases');
  const optsSeen = await until(G, () => {
    const a = document.querySelector('#ro-numberMode'), b = document.querySelector('#ro-target'), c = document.querySelector('#ro-strictPhases');
    return a && a.value === 'random' && a.disabled && b.value === '12' && b.disabled && c.checked && c.disabled && CL.UI.net.view.preview.numberMode === 'random' && !document.querySelector('#lobby-chart .cl-letter');
  });
  await until(H, () => CL.UI.net.view.preview.numberMode === 'random' && CL.UI.net.view.opts.strictPhases);
  const [island2H, island2G] = [await islandOf(H), await islandOf(G)];
  note('host picks random discs, 12 points and strict turn order; the guest sees them, read-only, with the new island', optsSeen && island2H !== island1 && island2H === island2G && !(await has(G, '[data-act="lobby-start"]')) && !(await has(G, '[data-act="lobby-redeal"]')), island1 + ' -> ' + island2H + ' / ' + island2G);
  await click(H, '#ro-strictPhases'); // back to the usual turn order for the rest
  await until(G, () => !CL.UI.net.view.opts.strictPhases);
  const deal0 = await H.page.evaluate(() => CL.UI.net.view.preview.deal);
  const clicked = await click(H, '[data-act="lobby-redeal"]');
  const dealtH = await until(H, (old) => CL.UI.net.view.preview.deal !== old, deal0);
  const deal1 = await H.page.evaluate(() => CL.UI.net.view.preview.deal);
  const dealtG = await until(G, (id) => CL.UI.net.view.preview.deal === id, deal1);
  note('"Deal again" deals a new island for everyone', clicked && dealtH && dealtG && (await islandOf(H)) === (await islandOf(G)), [clicked, dealtH, dealtG, deal0, deal1].join(' '));

  await click(H, '[data-act="room-copy"]');
  const linked = await until(H, (want) => { const el = document.querySelector('#rc-link'); return (el && el.value === want) || /Link copied/.test(document.querySelector('[data-act="room-copy"]').textContent); }, base + '?room=' + code + '&game=classic', 3000);
  note('copy invite link gives classic.html?room=CODE&game=classic', linked);
  note('lobby at 390x844 has no horizontal overflow', (await overflow(G)) === 0, 'overflow ' + (await overflow(G)));

  // ============================================================ start
  await H.page.selectOption('#seat-sel-2', 'bot:hard');
  await H.page.selectOption('#seat-sel-3', 'bot:easy');
  const seated = await until(G, () => { const s = CL.UI.net.view.seats; return s[2].kind === 'bot' && s[2].level === 'hard' && s[3].kind === 'bot' && s[3].level === 'easy' && /Hard bot/.test(document.querySelector('.seats').textContent); });
  await shot(H, 'online-lobby-host-desktop');
  await shot(G, 'online-lobby-guest-phone-dark');
  const lobbyIsland = await H.page.evaluate(() => JSON.stringify(CL.UI.net.view.preview.hexes));
  await click(H, '[data-act="lobby-start"]');
  note('host seats a hard and an easy bot, starts, and both pages reach the board', seated && (await onBoard(H)) && (await onBoard(G)));
  let both = await settled([H, G]);
  note('the public position is identical on both pages, on the island shown in the lobby', !!both && (await pub(H)) === (await pub(G)) && (await H.page.evaluate(() => JSON.stringify(CL.UI.state.hexes))) === lobbyIsland, both ? 'version ' + both[0].v : 'never settled');
  const priv = (who) => who.page.evaluate(() => {
    const st = CL.UI.state, me = CL.UI.me, other = me === 0 ? 1 : 0, o = st.players[other];
    return {
      me, game: CL.UI.net.view.game, own: 'hidden' in st.players[me].hand, otherHidden: o.hand.hidden, otherSum: CL.RES.reduce((n, k) => n + o.hand[k], 0),
      rng: 'rng' in st, seed: 'seed' in st, deck: st.devDeck.every((c) => c === '?'), cards: o.dev.concat(o.devNew).every((c) => c === '?') && !o.vpCards,
      secret: st.log.some((en) => en.secret), target: st.target, nums: st.numberMode, strict: st.strictPhases, bots: st.players.map((p) => p.bot),
    };
  });
  let pH = await priv(H), pG = await priv(G);
  note('each page has its own seat and hand; the other hand is only a count; no rng, seed, deck order, private lines or rival cards',
    pH.me === 0 && pG.me === 1 && !pH.own && !pG.own && Number.isInteger(pH.otherHidden) && pH.otherSum === 0 && pG.otherSum === 0 &&
    [pH, pG].every((p) => !p.rng && !p.seed && p.deck && p.cards && !p.secret && p.game === 'classic'), JSON.stringify([pH, pG]));
  note('the discs, points and bot levels from the lobby are the ones in play', pH.nums === 'random' && pH.target === 12 && !pH.strict && pH.bots.join() === ',,hard,easy', JSON.stringify(pH));
  const saves = () => Promise.all([H, G].map((who) => who.page.evaluate(() => { const s = JSON.parse(localStorage.getItem('oakhaven.save')); return s && s.seed; })));
  note('the solo games are not overwritten while online', (await saves()).join() === [soloH, soloG].join());

  // ============================================================ setup and play
  let r = await play([H, G], (s) => s.turn >= 1);
  const built = await H.page.evaluate(() => [0, 1, 2, 3].map((p) => { const st = CL.UI.state; return st.buildings.filter((b) => b && b.p === p).length + '/' + st.roads.filter((x) => x === p).length; }).join(' '));
  note('setup: people (through the hint and the board) and paced bots place two settlements and two roads each', r.ok && built === '2/2 2/2 2/2 2/2', r.why || built);
  both = await settled([H, G]);
  pH = await priv(H); pG = await priv(G);
  const [handH, handG] = [await hand(H), await hand(G)];
  note('after setup each page holds real cards and sees the other hand only as hand.hidden', !!both && pH.otherHidden === total(handG) && pG.otherHidden === total(handH) && pH.otherSum === 0 && pG.otherSum === 0,
    'host ' + total(handH) + ' cards, guest ' + total(handG));
  note('the table at 390x844 has no horizontal overflow', (await overflow(G)) === 0);

  // a trade between the two people, then an offer to everyone that the other person accepts
  let trade = null;
  const tryTrade = async (A) => {
    if (trade) return false;
    const B = A === H ? G : H;
    const a = await snap(A);
    if (!a.mine || a.type !== 'main' || a.dialog || a.busy) return false;
    const [ha, hb, b] = [await hand(A), await hand(B), await snap(B)];
    const kinds = Object.keys(ha);
    const x = kinds.find((k) => ha[k] > 1 && kinds.some((y) => y !== k && hb[y] > 1));
    if (!x) return false;
    const y = kinds.find((k) => k !== x && hb[k] > 1);
    const names = await A.page.evaluate(() => CL.UI.state.players.map((p) => p.name));
    trade = { from: A.label, give: x, get: y };
    const offer = async (to) => {
      await click(A, `[data-act="tr-give-add"][data-k="${x}"]`);
      await click(A, `[data-act="tr-want-add"][data-k="${y}"]`);
      await click(A, `[data-act="tr-ask"][data-p="${to}"]`);
    };
    await click(A, '#build [data-act="open-trade"]');
    await click(A, '[data-act="trade-tab"][data-tab="rivals"]');
    await offer(b.me);
    trade.waiting = (await until(A, () => !!document.querySelector('.waitline'))) && (await text(A, '.waitline')) === 'Waiting for ' + names[b.me] + ' to answer...'
      && (await A.page.evaluate(() => Array.from(document.querySelectorAll('[data-act="tr-ask"]')).every((el) => el.disabled)));
    trade.offered = (await until(B, () => !!document.querySelector('.dialog [data-act="respond"][data-ok="1"]:not([disabled])'))) && (await text(B, '#dlg-title')) === names[a.me] + ' offers you a trade'
      && (await B.page.evaluate(() => Array.from(document.querySelectorAll('.dialog .dlg-actions [data-act]')).map((el) => el.dataset.act).join() === 'respond,respond' && !/counter/i.test(document.querySelector('.dialog').textContent)));
    await shot(A, 'online-trade-waiting-' + A.label);
    await shot(B, 'online-trade-offer-' + B.label);
    await click(B, '.dialog [data-act="respond"][data-ok="1"]');
    trade.told = (await until(A, () => !!document.querySelector('.trade-msgs li.done') && !document.querySelector('.waitline'))) && (await text(A, '.trade-msgs li.done')).indexOf('Traded with ' + names[b.me]) === 0;
    await idle(B);
    await settled([H, G]);
    const [ha2, hb2] = [await hand(A), await hand(B)];
    trade.hands = ha2[x] === ha[x] - 1 && ha2[y] === ha[y] + 1 && hb2[x] === hb[x] + 1 && hb2[y] === hb[y] - 1;
    // to everyone: the other person is asked in seat order (bots answer inside the requests) and accepts;
    // if a bot accepts too, the asker chooses the person
    await offer('all');
    const q1 = await until(B, () => !!document.querySelector('.dialog [data-act="respond"][data-ok="1"]:not([disabled])'));
    const many = await B.page.evaluate(() => /asked everyone/.test(document.querySelector('.dialog').textContent));
    await click(B, '.dialog [data-act="respond"][data-ok="1"]');
    await until(A, () => /Answers to your offer/.test((document.querySelector('#dlg-title') || {}).textContent || '') || (CL.UI.ui.trade.told && CL.E.decision(CL.UI.state).type === 'main'));
    trade.chose = /Answers to your offer/.test(await text(A, '#dlg-title'));
    if (trade.chose) {
      await shot(A, 'online-trade-choose-' + A.label);
      await click(A, `.dialog [data-act="choose-trade"][data-i="${await A.page.evaluate((q) => CL.E.decision(CL.UI.state).options.findIndex((o) => o.player === q), b.me)}"]`);
    }
    const q3 = await until(A, () => CL.UI.ui.trade.told && !CL.UI.ui.busy && !document.querySelector('.waitline') && CL.E.decision(CL.UI.state).type === 'main');
    await idle(B);
    await settled([H, G]);
    const [ha3, hb3] = [await hand(A), await hand(B)];
    const msgs = await A.page.evaluate(() => Array.from(document.querySelectorAll('.trade-msgs li')).map((li) => li.className + ': ' + li.textContent));
    trade.all = q1 && many && q3 && ha3[x] === ha2[x] - 1 && ha3[y] === ha2[y] + 1 && hb3[y] === hb2[y] - 1 && msgs.length >= 2 && /^done: Traded with /.test(msgs[msgs.length - 1]);
    trade.msgs = msgs.join(' | ');
    await click(A, '.dlg-actions [data-act="close-modal"]');
    return true;
  };
  await H.page.selectOption('#sel-speed', 'instant'); // the host paces the bots: several moves per tick from here
  const ticks0 = (H.ops.tick || 0) + (G.ops.tick || 0), hints0 = (H.ops.hint || 0) + (G.ops.hint || 0);
  r = await play([H, G], (s) => s.turn >= 12 && !!trade, tryTrade);
  note('both people play a dozen turns through Hint and "Do it" while the bots move on ticks', r.ok, r.ok ? 'reached turn ' + r.turn : r.why);
  both = await settled([H, G]);
  note('no page errors, and both pages end on the same room version and position', !errors.length && !!both && both[0].v === both[1].v && (await pub(H)) === (await pub(G)), both ? 'version ' + both[0].v : 'never settled');
  note('hints and bot moves come from the server, and every request says which game it plays',
    (H.ops.hint || 0) + (G.ops.hint || 0) > hints0 && (H.ops.tick || 0) + (G.ops.tick || 0) > ticks0 && !H.ops.untagged && !G.ops.untagged, JSON.stringify([H.ops, G.ops]));
  note('trade between two people: the asker waits, the other gets an Accept / Decline dialog (no counter-offer)', !!trade && trade.waiting && trade.offered, trade && trade.from + ' offers 1 ' + trade.give + ' for 1 ' + trade.get);
  note('trade between two people: accepting moves one card each way and the asker is told', !!trade && trade.told && trade.hands);
  note('an offer to everyone reaches the other person on their page; when they accept the cards move (the asker chooses if a bot accepts too)', !!trade && trade.all, trade && (trade.chose ? 'chose; ' : '') + trade.msgs);
  const masked = await H.page.evaluate(() => {
    // the standings are in turn order, so find each seat's row by its player
    const row = (p) => document.querySelector('#standings .prow[data-p="' + p + '"]');
    return { seat: /Bramble/.test(row(1).textContent) && !/away/.test(row(1).textContent), bot: /Hard bot/i.test(row(2).textContent), cards: row(1).querySelector('.prow-stats span').textContent.trim() === String(CL.UI.state.players[1].hand.hidden) };
  });
  note('the standings show the other person, the bots with their levels and the hidden hand as a count', masked.seat && masked.bot && masked.cards, JSON.stringify(masked));
  await shot(H, 'online-game-host-desktop');
  await shot(G, 'online-game-guest-phone-dark');

  // ============================================================ reload, lost connection, leaving
  r = await quiet([H, G]);
  both = await settled([H, G]);
  const before = { pub: await pub(H), v: both ? both[0].v : -1, hand: JSON.stringify(await hand(H)) };
  await H.page.reload();
  const back = await until(H, () => window.CL && CL.UI.net.on && CL.UI.net.view && CL.UI.net.view.state && !document.querySelector('.dialog'));
  const after = back ? { pub: await pub(H), s: await snap(H), hand: JSON.stringify(await hand(H)) } : null;
  note('reloading the host page resumes the same room at the same position', back && after.s.code === code && after.s.me === 0 && after.s.v === before.v && after.pub === before.pub && after.hand === before.hand && (await text(H, '#btn-online')) === 'Room ' + code,
    back ? 'version ' + before.v + ' -> ' + after.s.v : 'did not resume');

  await G.ctx.setOffline(true);
  const warned = await until(G, () => { const el = document.querySelector('#netnote'); return el && !el.hidden && /Connection lost/.test(el.textContent); }, null, 25000);
  note('a page that loses the server says so and keeps trying', warned && (await G.page.evaluate(() => CL.UI.net.on)));
  r = await play([H], (s) => s.who === 1);
  const away = r.ok && (await until(H, () => /Bramble is away/.test(document.querySelector('#banner').textContent) && !!document.querySelector('#banner [data-act="room-botify"]'), null, 60000));
  note('the host is told an absent player is away and offered a bot for their seat', away, r.why || (await text(H, '#banner .banner-text')));
  await click(H, '#banner [data-act="room-botify"]');
  const taken = await until(H, () => CL.UI.net.view.seats[1].kind === 'bot' && /Medium bot/i.test(document.querySelector('#standings .prow[data-p="1"]').textContent));
  await G.ctx.setOffline(false);
  const kicked = await until(G, () => !CL.UI.net.on && document.querySelector('#netnote').hidden && /no longer seated/.test(document.querySelector('#toast').textContent), null, 20000);
  const home = await G.page.evaluate(() => ({ seed: CL.UI.state.seed, me: CL.UI.me, room: localStorage.getItem('oakhaven.room'), label: document.querySelector('#btn-online').textContent }));
  note('"Let a bot take over" seats a bot; the removed player is told why and is back in their solo game', taken && kicked && home.seed === soloG && home.me === 0 && home.room === null && home.label === 'Play online', JSON.stringify(home));

  // the host opens the seat and the friend rejoins mid-game from the invite link
  await quiet([H]);
  await click(H, '#btn-online');
  await H.page.waitForSelector('#seat-sel-1');
  await H.page.selectOption('#seat-sel-1', 'open');
  const opened = await until(H, () => CL.UI.net.view.seats[1].kind === 'open' && /Open seat/.test(document.querySelector('.seats').textContent));
  await shot(H, 'online-room-dialog-host-desktop');
  await click(H, '.dlg-actions [data-act="close-modal"]');
  await G.page.goto(base + '?room=' + code + '&game=classic');
  await G.page.waitForSelector('#on-code');
  const prefilled = await G.page.inputValue('#on-code');
  await G.page.fill('#on-name', 'Bramble');
  await click(G, '[data-act="on-join"]');
  const rejoined = await until(G, () => CL.UI.net.on && CL.UI.net.view && CL.UI.net.view.state && CL.UI.me === 1 && !document.querySelector('#on-code'));
  both = await settled([H, G]);
  note('the host opens the seat; the friend rejoins mid-game from the invite link and takes it', opened && prefilled === code && rejoined && !!both && (await pub(H)) === (await pub(G)), prefilled);

  // the guest leaves mid-game (after a confirmation): a bot takes the seat and the game goes on
  await quiet([G, H]);
  await click(G, '#btn-online');
  await G.page.waitForSelector('.dialog [data-act="room-leave"]');
  await click(G, '.dialog [data-act="room-leave"]');
  const asked = await until(G, () => /Leave the room\?/.test(document.querySelector('#dlg-title').textContent));
  await click(G, '[data-act="confirm-yes"]');
  const left = await until(G, () => !CL.UI.net.on && localStorage.getItem('oakhaven.room') === null && CL.UI.state.seed);
  const botNow = await until(H, () => CL.UI.net.view.seats[1].kind === 'bot');
  const t0 = (await snap(H)).turn;
  r = await play([H], (s) => s.turn >= t0 + 2);
  note('the guest leaves after an in-page confirmation; a bot takes the seat and the game keeps moving', asked && left && botNow && r.ok, r.ok ? 'turn ' + t0 + ' -> ' + r.turn : r.why);
  note('back in the solo game after leaving, still saved', (await G.page.evaluate(() => CL.UI.state.seed)) === soloG && (await saves())[1] === soloG);

  // and comes back once more by typing the code
  await quiet([H]);
  await click(H, '#btn-online');
  await H.page.waitForSelector('#seat-sel-1');
  await H.page.selectOption('#seat-sel-1', 'open');
  await until(H, () => CL.UI.net.view.seats[1].kind === 'open');
  await click(H, '.dlg-actions [data-act="close-modal"]');
  await openOnline(G, 'Bramble');
  await G.page.type('#on-code', code.toLowerCase());
  await click(G, '[data-act="on-join"]');
  const again = await until(G, () => CL.UI.net.on && CL.UI.net.view && CL.UI.net.view.state && CL.UI.me === 1);
  note('joining by typing the code (in lower case) takes the reopened seat', again);

  // ============================================================ game over and the rematch
  const store = getStore();
  const room = await store.get(code);
  room.state.players[room.state.cur].vpCards += 20; // the next move of whoever is on turn wins
  await store.put(room, room.v);
  r = await play([H, G], async () => (await Promise.all([H, G].map(snap))).every((x) => x.over));
  const overUi = await Promise.all([H, G].map((who) => who.page.evaluate(() => ({
    title: (document.querySelector('#dlg-title') || {}).textContent, rematch: !!document.querySelector('.dialog [data-act="room-rematch"]'),
    leave: !!document.querySelector('.dialog [data-act="room-leave"]'), fresh: !!document.querySelector('.dialog [data-act="open-new"]'),
    adds: (() => { const st = CL.UI.state; return CL.E.vp(st, st.winner) >= st.target; })(), reveal: Array.from(document.querySelectorAll('.dialog .vpreveal .tag')).reduce((n, x) => n + (parseInt((x.textContent.match(/×\s*(\d+)/) || [])[1], 10) || 1), 0),
  }))));
  await shot(G, 'online-over-guest-phone-dark');
  note('game over: final scores (hidden point cards turned up) offer "Back to lobby" to the host only and "Leave room" to everyone',
    !r.why && overUi.every((u, i) => /win/.test(u.title || '') && u.leave && u.fresh && u.adds && u.reveal >= 20 && u.rematch === (i === 0)), r.why || JSON.stringify(overUi));
  await click(H, '.dialog [data-act="room-rematch"]');
  const lobbyAgain = (await Promise.all([H, G].map((who) => until(who, () => CL.UI.net.view && CL.UI.net.view.phase === 'lobby' && !!document.querySelector('#room-code') && !!document.querySelector('#lobby-chart'))))).every(Boolean);
  note('the host\'s "Back to lobby" returns both to the lobby with a fresh island', lobbyAgain);
  await click(H, '.dialog [data-act="room-leave"]');
  const passed = (await until(G, () => CL.UI.net.view.host === 1 && CL.UI.net.view.seats[0].kind === 'open' && !!document.querySelector('[data-act="lobby-start"]')))
    && (await until(H, () => !CL.UI.net.on && localStorage.getItem('oakhaven.room') === null));
  note('when the host leaves the lobby the other person becomes host and can start', passed);
  await shot(G, 'online-lobby-new-host-phone-dark');

  // ============================================================ the three games' pages
  // a code typed into the wrong game's page sends the player on, code and name filled in; every way round
  const W = await (async () => {
    const ctx = await browser.newContext({ viewport: DESK });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('wrong: PAGEERROR ' + e.message));
    return { ctx, page, label: 'wrong' };
  })();
  const READY = {
    cities: () => /cities\.html/.test(location.pathname) && window.BH && BH.UI && !!document.querySelector('#on-code'),
    seafarers: () => /seafarers\.html/.test(location.pathname) && window.SF && SF.UI && !!document.querySelector('#on-code'),
    classic: () => /classic\.html/.test(location.pathname) && window.CL && CL.UI && !!document.querySelector('#on-code'),
  };
  const codes = {
    classic: code,
    cities: (await handle({ op: 'create', name: 'Kit' }, store)).json.code,
    seafarers: (await handle({ op: 'create', name: 'Sal', game: 'seafarers' }, store)).json.code,
  };
  const ROUTES = [['cities', 'classic'], ['seafarers', 'classic'], ['classic', 'cities'], ['classic', 'seafarers']];
  for (const [from, to] of ROUTES) {
    await W.page.goto(origin + '/' + from + '.html');
    await W.page.waitForFunction(() => (window.BH && BH.UI && BH.UI.state) || (window.SF && SF.UI && SF.UI.state) || (window.CL && CL.UI && CL.UI.state));
    if (await has(W, '.dlg-actions [data-act="open-online"]')) await click(W, '.dlg-actions [data-act="open-online"]');
    else await click(W, '#btn-online');
    await W.page.waitForSelector('#on-code');
    await W.page.fill('#on-name', 'Cyd');
    await W.page.fill('#on-code', codes[to]);
    await click(W, '[data-act="on-join"]');
    const sent = await until(W, READY[to], null, 10000);
    const form = sent ? { code: await W.page.inputValue('#on-code'), name: await W.page.inputValue('#on-name') } : null;
    note('a ' + to + ' code typed on the ' + from + ' page opens it on the ' + to + ' page, code and name filled in', sent && form.code === codes[to] && form.name === 'Cyd', JSON.stringify(form));
  }
  for (const [q, to] of [['&game=classic', 'classic'], ['&game=seafarers', 'seafarers'], ['', 'cities']]) {
    await W.page.goto(origin + '/?room=' + codes[to] + q);
    note('an invite through the menu ' + (q || 'without a game') + ' goes to the ' + to + ' page', await until(W, READY[to], null, 10000));
  }
  // an Oakhaven invite that lands on another game's page goes on to Oakhaven
  for (const from of ['cities', 'seafarers']) {
    await W.page.goto(origin + '/' + from + '.html?room=' + code + '&game=classic');
    note('an Oakhaven invite opened on the ' + from + ' page goes on to Oakhaven', await until(W, READY.classic, null, 10000));
  }
  await W.ctx.close();

  // ============================================================ six seats: the paired players turn, online
  // Two people (the host on a desktop, a friend on a phone) and four bots share a room of six. The host picks 6
  // players in the lobby: the island, the seat list and the colours follow. Then the game is played through
  // Hint and "Do it" until each person has been player 2 and acted in that part; both pages show the same turn.
  const H6 = await sit('host6', DESK);
  const G6 = await sit('guest6', PHONE, undefined, 'dark');
  await openOnline(H6, 'Hana');
  await click(H6, '[data-act="on-create"]');
  await H6.page.waitForSelector('#room-code');
  const code6 = (await text(H6, '#room-code')).trim();
  const lob4 = await H6.page.evaluate(() => ({ sel: document.querySelector('#ro-players').value, seats: document.querySelectorAll('.seat').length, ports: document.querySelectorAll('#lobby-chart .port').length, count: document.querySelector('.lobby-col .dlg-label').textContent }));
  await H6.page.selectOption('#ro-players', '6');
  const six = await until(H6, () => CL.UI.net.view.seats.length === 6 && CL.UI.net.view.opts.players === 6 && document.querySelectorAll('.seat').length === 6 && document.querySelectorAll('#lobby-chart .port').length === 11);
  const lob6 = await H6.page.evaluate(() => ({
    seats: document.querySelectorAll('.seat').length, swatches: document.querySelectorAll('.seat.own .swatch').length, letters: document.querySelectorAll('#lobby-chart .cl-letter').length, discs: document.querySelectorAll('#lobby-chart .cl-disc').length,
    land: CL.UI.net.view.preview.hexes.filter((h) => h.terrain !== 'sea').length, count: document.querySelector('.lobby-col .dlg-label').textContent, colors: new Set(CL.UI.net.view.seats.map((s) => s.color)).size, note: (document.querySelector('.pnote') || {}).textContent || '',
    ctl: Array.from(document.querySelectorAll('.seat')).filter((li) => li.querySelector('select') || li.querySelector('.swatch')).length,
  }));
  await shot(H6, 'online-lobby-six-host-desktop');
  note('the host picks 6 players in the lobby: six seats, the 30-hex island with 11 ports and 28 discs (A to Zc), six colours (eight to pick from), a line on what 5-6 changes',
    lob4.sel === '4' && lob4.seats === 4 && lob4.ports === 9 && /of 4/.test(lob4.count) && six && lob6.seats === 6 && lob6.land === 30 && lob6.letters === 28 && lob6.discs === 28 && lob6.colors === 6 && lob6.swatches === 8 && /of 6/.test(lob6.count) && /second player/.test(lob6.note) && lob6.ctl === 6,
    JSON.stringify([lob4, lob6]));
  // the friend joins on a phone by typing the code; the invite text no longer promises three friends
  await openOnline(G6, 'Bram');
  const invite = await text(G6, '.dialog .dlg-body');
  await G6.page.type('#on-code', code6);
  await click(G6, '[data-act="on-join"]');
  await G6.page.waitForSelector('#room-code');
  const gSix = await until(G6, () => CL.UI.net.view.seats.length === 6 && document.querySelectorAll('.seat').length === 6 && document.querySelectorAll('#lobby-chart .port').length === 11 && /Hana/.test(document.querySelector('.seats').textContent));
  const hSees = await until(H6, () => /Bram/.test(document.querySelector('.seats').textContent));
  const gOpts = await G6.page.evaluate(() => ({ players: document.querySelector('#ro-players').value, locked: document.querySelector('#ro-players').disabled }));
  await shot(G6, 'online-lobby-six-guest-phone-dark');
  note('a friend joins a room of six on a phone: six seats, the host\'s count read-only, no sideways overflow, invite text for four to eight',
    gSix && hSees && gOpts.players === '6' && gOpts.locked && (await overflow(G6)) === 0 && !/three friends/.test(invite) && /four to eight/.test(invite), JSON.stringify([gOpts, await overflow(G6), invite.slice(0, 90)]));
  await H6.page.selectOption('#seat-sel-3', 'bot:hard');
  await until(G6, () => CL.UI.net.view.seats[3].kind === 'bot' && CL.UI.net.view.seats[3].level === 'hard');
  await H6.page.selectOption('#ro-players', '5'); // down to five: the last seat goes, the preview is dealt again
  const five = await until(H6, () => CL.UI.net.view.seats.length === 5 && document.querySelectorAll('.seat').length === 5 && document.querySelectorAll('#lobby-chart .cl-letter').length === 28);
  const fiveG = await until(G6, () => CL.UI.net.view.seats.length === 5 && /Players <b>2<\/b> of 5|Players 2 of 5/.test(document.querySelector('.lobby-col .dlg-label').textContent) && CL.UI.net.view.opts.players === 5);
  await H6.page.selectOption('#ro-players', '6');
  await until(G6, () => CL.UI.net.view.seats.length === 6);
  note('the count can be changed back and forth in the lobby (5 then 6) and both pages follow', five && fiveG && (await until(H6, () => document.querySelectorAll('.seat').length === 6)));
  await H6.page.selectOption('#sel-speed', 'instant');
  // the seating is drawn at the start: MOVED6 moves both people and every bot
  const drawNote6 = [await text(H6, '#lobby-order'), await text(G6, '#lobby-order')];
  note('the lobby tells everyone that the turn order is drawn at random at the start', drawNote6.every((t) => /turn order is drawn at random/.test(t || '')), String(drawNote6[1]));
  const LOBBY6 = ['Hana', 'Bram', 'Osric', 'Maud', 'Tilda', 'Fenn'];
  const lobbyHues6 = await H6.page.evaluate(() => CL.UI.net.view.seats.map((s) => s.color));
  const TABLE6 = MOVED6.map((i) => LOBBY6[i]).join(), HUES6 = MOVED6.map((i) => lobbyHues6[i]).join();
  const SEAT_H6 = MOVED6.indexOf(0), SEAT_G6 = MOVED6.indexOf(1);
  seating.order = () => MOVED6.slice();
  await click(H6, '[data-act="lobby-start"]');
  const started = (await onBoard(H6)) && (await onBoard(G6));
  seating.order = asJoined;
  // each page, from what it shows and holds: its seat, the names and colours round the table, its own hand, the seat it would ask for after a reload
  const drawn6 = await Promise.all([H6, G6].map((who) => who.page.evaluate(() => {
    const U = CL.UI, v = U.net.view, st = U.state, me = U.me;
    return {
      me, you: v.you, host: v.host, name: st.players[me].name,
      table: st.players.map((p) => p.name).join(), hues: st.players.map((p) => p.color).join(), seats: v.seats.map((s) => s.name).join(), seatHues: v.seats.map((s) => s.color).join(),
      rows: Array.from(document.querySelectorAll('#standings .pname')).map((e) => e.textContent).join(),
      inTurnOrder: CL.E.turnOrder(st).map((p) => st.players[p].name).join(),
      own: !('hidden' in st.players[me].hand), others: st.players.every((p, i) => i === me || Number.isInteger(p.hand.hidden)),
      kept: JSON.parse(localStorage.getItem('oakhaven.room')).seat,
    };
  })));
  note('the start draws the seating: both pages find themselves in their new seats, under their own names and colours, holding their own hands',
    started && drawn6[0].me === SEAT_H6 && drawn6[1].me === SEAT_G6 && drawn6[0].name === LOBBY6[0] && drawn6[1].name === LOBBY6[1]
      && drawn6.every((d) => d.you === d.me && d.kept === d.me && d.host === SEAT_H6 && d.table === TABLE6 && d.seats === TABLE6 && d.hues === HUES6 && d.seatHues === HUES6 && d.rows === d.inTurnOrder && d.own && d.others),
    JSON.stringify(drawn6));
  const sixTable = await Promise.all([H6, G6].map((who) => who.page.evaluate(() => {
    const st = CL.UI.state, rows = Array.from(document.querySelectorAll('#standings .prow'));
    return { n: st.players.length, paired: st.paired, ports: document.querySelectorAll('#board .port').length, discs: document.querySelectorAll('#board .cl-disc').length, rows: rows.length, bots: rows.slice(1).map((r) => (r.querySelector('.plevel') || {}).textContent).join(), names: st.players.map((p) => p.name).join(), colors: new Set(st.players.map((p) => p.color)).size, deck: st.devDeck.length };
  })));
  both = await settled([H6, G6]);
  note('the game starts with six seats on the island from the lobby: six standings rows, bots named Osric to Fenn with their levels, 11 ports, 28 discs, identical position on both pages',
    started && !!both && sixTable.every((t) => t.n === 6 && t.paired && t.ports === 11 && t.discs === 28 && t.rows === 6 && t.colors === 6 && t.deck === 34 && t.names === TABLE6) && (await pub(H6)) === (await pub(G6)), JSON.stringify(sixTable));
  await shot(H6, 'online-six-table-host-desktop');
  await shot(G6, 'online-six-table-guest-phone-dark');
  note('the six-seat table at 390x844 has no horizontal overflow', (await overflow(G6)) === 0, 'overflow ' + (await overflow(G6)));

  // play until each person has acted as player 2 (through Hint and "Do it", the server advising)
  const part2 = { H6: null, G6: null, seenByOther: { H6: false, G6: false }, rolls: 0 };
  const watch = async (who) => {
    const f = await who.page.evaluate(() => {
      const st = CL.UI.state, d = CL.E.decision(st), me = CL.UI.me;
      if (st.p2 == null || st.phase === 'over') return null;
      const mark = !!document.querySelector(`#standings .prow[data-p="${st.p2}"] .pmark.p2.now`);
      const p1 = !!document.querySelector(`#standings .prow[data-p="${st.cur}"] .pmark.p1`);
      return {
        me, p2: st.p2, cur: st.cur, mine: d.player === me && d.type === 'main', mark, p1, paired: d.paired === true, dice: st.dice,
        title: (document.querySelector('#banner strong') || {}).textContent || '', detail: (document.querySelector('#banner .banner-text span') || {}).textContent || '',
        end: (document.querySelector('#banner [data-act="end"]') || {}).textContent || '', roll: !!document.querySelector('#banner [data-act="roll"]'),
        why: ((document.querySelector('[data-act="open-trade"]') || {}).dataset || {}).why || '',
      };
    });
    if (!f) return false;
    const key = who === H6 ? 'H6' : 'G6', other = who === H6 ? 'G6' : 'H6';
    if (f.mine && f.paired && f.mark && f.p1 && !part2[key]) part2[key] = f;
    if (f.p2 === (who === H6 ? SEAT_G6 : SEAT_H6) && f.mark && f.p1 && /second part/.test(f.title)) part2.seenByOther[other] = true; // this page watches the other person's part
    return false;
  };
  r = await play([H6, G6], (s) => s.turn >= 3 && !!part2.H6 && !!part2.G6 && part2.seenByOther.H6 && part2.seenByOther.G6, watch);
  note('both people take a part as player 2 through the page: "Your move as player 2", End my part, no roll button, marks on both pages', r.ok && [part2.H6, part2.G6].every((f) => f && /as player 2/.test(f.title) && f.end === 'End my part' && !f.roll && f.dice === null), r.ok ? JSON.stringify([part2.H6, part2.G6]) : r.why);
  note('the other person sees "takes the second part of the turn" with the 1 and 2 markers while it happens', part2.seenByOther.H6 && part2.seenByOther.G6, JSON.stringify(part2.seenByOther));
  both = await settled([H6, G6]);
  note('after the paired turns both pages hold the same version and position, and no page errors', !errors.length && !!both && both[0].v === both[1].v && (await pub(H6)) === (await pub(G6)), both ? 'version ' + both[0].v : 'never settled');
  // someone playing as player 2: the trade dialog has only the supply (when it is their part, offers are refused)
  let lone = null;
  r = await play([H6, G6], async () => {
    for (const who of [H6, G6]) {
      const ok = await who.page.evaluate(() => { const st = CL.UI.state; return st.phase !== 'over' && st.p2 === CL.UI.me && CL.UI.decision().player === CL.UI.me && !document.querySelector('.dialog') && !CL.UI.ui.busy; });
      if (ok) { lone = who; return true; }
    }
    return false;
  });
  if (lone) {
    await click(lone, '#build [data-act="open-trade"]');
    const tabs6 = await lone.page.evaluate(() => { const tab = document.querySelector('.dialog [data-act="trade-tab"][data-tab="rivals"]'); return { why: tab && tab.dataset.why, asks: document.querySelectorAll('.dialog [data-act="tr-ask"]').length }; });
    note('online, as player 2 the Trade dialog has only the supply, with the reason on the greyed tab', /supply only/.test(tabs6.why || '') && tabs6.asks === 0, JSON.stringify(tabs6));
    await click(lone, '.dialog [data-act="close-modal"]');
  }
  // a reload in the middle of the game resumes the six-seat table
  const beforeR = { pub: await pub(G6), v: both ? both[0].v : -1 };
  await G6.page.reload();
  const backG = await until(G6, () => window.CL && CL.UI.net.on && CL.UI.net.view && CL.UI.net.view.state && !document.querySelector('.dialog'));
  const rows6 = backG ? await G6.page.evaluate(() => document.querySelectorAll('#standings .prow').length) : 0;
  note('reloading the guest\'s phone page rejoins the six-seat game at the same position', backG && rows6 === 6 && (await G6.page.evaluate(() => CL.UI.me)) === SEAT_G6 && (await overflow(G6)) === 0, 'rows ' + rows6 + ', seat ' + SEAT_G6);
  await until(G6, () => CL.UI.net.view.v >= 0);

  // the end of the game: the sheet lists six players; the host's rematch returns everyone to a six-seat lobby
  const room6 = await store.get(code6);
  room6.state.players[room6.state.p2 != null ? room6.state.p2 : room6.state.cur].vpCards += 20; // whoever acts next wins
  await store.put(room6, room6.v);
  r = await play([H6, G6], async () => (await Promise.all([H6, G6].map(snap))).every((x) => x.over));
  const over6 = await Promise.all([H6, G6].map((who) => who.page.evaluate(() => { const d = document.querySelector('.dialog').getBoundingClientRect(); return { rows: document.querySelectorAll('.score tbody tr').length, fit: d.left >= -1 && d.right <= window.innerWidth + 1, rematch: !!document.querySelector('.dialog [data-act="room-rematch"]') }; })));
  await shot(G6, 'online-six-over-guest-phone-dark');
  note('game over at a table of six: the sheet lists six players, fits the phone, and only the host can take everyone back to the lobby', !r.why && over6.every((o) => o.rows === 6 && o.fit) && over6[0].rematch && !over6[1].rematch, r.why || JSON.stringify(over6));
  await click(H6, '.dialog [data-act="room-rematch"]');
  const lobby6b = (await Promise.all([H6, G6].map((who) => until(who, () => CL.UI.net.view && CL.UI.net.view.phase === 'lobby' && document.querySelectorAll('.seat').length === 6 && document.querySelectorAll('#lobby-chart .cl-letter').length === 28)))).every(Boolean);
  note('"Back to lobby" keeps six seats, the island for six and the host\'s count', lobby6b);
  await H6.ctx.close();
  await G6.ctx.close();

  // ============================================================ eight seats: the huge island, player 2 four seats on
  // Two people (the host on a desktop, a friend on a phone) and six bots. The host picks 8 players in the lobby
  // (the options offer 4 to 8); the game is played through Hint and "Do it" until each person has been player 2.
  const H8 = await sit('host8', DESK);
  const G8 = await sit('guest8', PHONE);
  await openOnline(H8, 'Hana');
  await click(H8, '[data-act="on-create"]');
  await H8.page.waitForSelector('#room-code');
  const code8 = (await text(H8, '#room-code')).trim();
  const opts8 = await H8.page.evaluate(() => Array.from(document.querySelectorAll('#ro-players option')).map((o) => o.value).join());
  await H8.page.selectOption('#ro-players', '8');
  const eight = await until(H8, () => CL.UI.net.view.seats.length === 8 && CL.UI.net.view.opts.players === 8 && document.querySelectorAll('.seat').length === 8 && document.querySelectorAll('#lobby-chart .port').length === 13);
  const lob8 = await H8.page.evaluate(() => ({
    seats: document.querySelectorAll('.seat').length, swatches: document.querySelectorAll('.seat.own .swatch').length, letters: document.querySelectorAll('#lobby-chart .cl-letter').length, discs: document.querySelectorAll('#lobby-chart .cl-disc').length,
    land: CL.UI.net.view.preview.hexes.filter((h) => h.terrain !== 'sea').length, count: document.querySelector('.lobby-col .dlg-label').textContent, colors: new Set(CL.UI.net.view.seats.map((s) => s.color)).size, note: (document.querySelector('.pnote') || {}).textContent || '',
    spiral: (document.querySelector('#ro-numberMode option[value="spiral"]') || {}).textContent || '',
  }));
  await shot(H8, 'online-lobby-eight-host-desktop');
  note('the host picks 8 players in the lobby (4 to 8 offered): eight seats, the 44-hex island with 13 ports and 42 discs (A to Zq), eight colours, a line on what 7-8 changes',
    opts8 === '4,5,6,7,8' && eight && lob8.seats === 8 && lob8.land === 44 && lob8.letters === 42 && lob8.discs === 42 && lob8.colors === 8 && lob8.swatches === 8 && /of 8/.test(lob8.count) && /fourth after them in turn order/.test(lob8.note) && /A–Zq/.test(lob8.spiral),
    JSON.stringify([opts8, lob8]));
  await openOnline(G8, 'Bram');
  await G8.page.type('#on-code', code8);
  await click(G8, '[data-act="on-join"]');
  await G8.page.waitForSelector('#room-code');
  const gEight = await until(G8, () => CL.UI.net.view.seats.length === 8 && document.querySelectorAll('.seat').length === 8 && document.querySelectorAll('#lobby-chart .port').length === 13 && /Hana/.test(document.querySelector('.seats').textContent));
  await shot(G8, 'online-lobby-eight-guest-phone');
  note('a friend joins a room of eight on a phone: eight seats and the huge island, no sideways overflow', gEight && (await overflow(G8)) === 0, 'overflow ' + (await overflow(G8)));
  await H8.page.selectOption('#ro-players', '7'); // down to seven: still the huge island
  const seven = await until(G8, () => CL.UI.net.view.seats.length === 7 && document.querySelectorAll('#lobby-chart .cl-letter').length === 42);
  await H8.page.selectOption('#ro-players', '8');
  note('the count can go from 8 to 7 and back; seven keep the huge island', seven && (await until(G8, () => CL.UI.net.view.seats.length === 8)));
  await H8.page.selectOption('#sel-speed', 'instant');
  const LOBBY8 = ['Hana', 'Bram', 'Osric', 'Maud', 'Tilda', 'Fenn', 'Gisela', 'Hob'];
  const TABLE8 = MOVED8.map((i) => LOBBY8[i]).join();
  const SEAT_H8 = MOVED8.indexOf(0), SEAT_G8 = MOVED8.indexOf(1);
  seating.order = () => MOVED8.slice();
  await click(H8, '[data-act="lobby-start"]');
  const started8 = (await onBoard(H8)) && (await onBoard(G8));
  seating.order = asJoined;
  const table8 = await Promise.all([H8, G8].map((who) => who.page.evaluate(() => {
    const st = CL.UI.state;
    return { me: CL.UI.me, n: st.players.length, paired: st.paired, huge: st.huge, ports: document.querySelectorAll('#board .port').length, discs: document.querySelectorAll('#board .cl-disc').length, rows: document.querySelectorAll('#standings .prow').length, names: st.players.map((p) => p.name).join(), colors: new Set(st.players.map((p) => p.color)).size, deck: st.devDeck.length, supply: st.supply.wood + st.players.reduce((n, p) => n + (p.hand.wood || 0), 0) };
  })));
  both = await settled([H8, G8]);
  note('the game starts with eight seats on the huge island: eight standings rows, 13 ports, 42 discs, 43 cards, both people in their drawn seats, identical position on both pages',
    started8 && !!both && table8.every((t) => t.n === 8 && t.paired && t.huge && t.ports === 13 && t.discs === 42 && t.rows === 8 && t.colors === 8 && t.deck === 43 && t.names === TABLE8) && table8[0].me === SEAT_H8 && table8[1].me === SEAT_G8 && (await pub(H8)) === (await pub(G8)), JSON.stringify(table8));
  await shot(H8, 'online-eight-table-host-desktop');
  await shot(G8, 'online-eight-table-guest-phone');
  note('the eight-seat table at 390x844 has no horizontal overflow', (await overflow(G8)) === 0, 'overflow ' + (await overflow(G8)));
  // play until each person has acted as player 2, four on from player 1 in turn order
  const part8 = { H8: null, G8: null, off: true };
  const watch8 = async (who) => {
    const f = await who.page.evaluate(() => {
      const st = CL.UI.state, d = CL.E.decision(st), me = CL.UI.me;
      if (st.p2 == null || st.phase === 'over') return null;
      return { me, p2: st.p2, cur: st.cur, fourth: CL.E.orderFrom(st, st.cur)[4], mine: d.player === me && d.type === 'main', paired: d.paired === true, mark: !!document.querySelector(`#standings .prow[data-p="${st.p2}"] .pmark.p2.now`),
        title: (document.querySelector('#banner strong') || {}).textContent || '', end: (document.querySelector('#banner [data-act="end"]') || {}).textContent || '', roll: !!document.querySelector('#banner [data-act="roll"]') };
    });
    if (!f) return false;
    if (f.p2 !== f.fourth) part8.off = false;
    const key = who === H8 ? 'H8' : 'G8';
    if (f.mine && f.paired && f.mark && !part8[key]) part8[key] = f;
    return false;
  };
  r = await play([H8, G8], (s) => s.turn >= 3 && !!part8.H8 && !!part8.G8, watch8);
  note('at a table of eight both people take a part as player 2, four seats on from player 1: "Your move as player 2", End my part, no roll button',
    r.ok && part8.off && [part8.H8, part8.G8].every((f) => f && /as player 2/.test(f.title) && f.end === 'End my part' && !f.roll), r.ok ? JSON.stringify([part8.H8, part8.G8]) : r.why);
  both = await settled([H8, G8]);
  note('after the paired turns at eight both pages hold the same version and position, and no page errors', !errors.length && !!both && both[0].v === both[1].v && (await pub(H8)) === (await pub(G8)), both ? 'version ' + both[0].v : 'never settled');
  // the end: the sheet lists eight players on both pages; the rematch keeps eight seats
  const room8 = await store.get(code8);
  room8.state.players[room8.state.p2 != null ? room8.state.p2 : room8.state.cur].vpCards += 20;
  await store.put(room8, room8.v);
  r = await play([H8, G8], async () => (await Promise.all([H8, G8].map(snap))).every((x) => x.over));
  const over8 = await Promise.all([H8, G8].map((who) => who.page.evaluate(() => { const d = document.querySelector('.dialog').getBoundingClientRect(); return { rows: document.querySelectorAll('.score tbody tr').length, fit: d.left >= -1 && d.right <= window.innerWidth + 1 }; })));
  await shot(G8, 'online-eight-over-guest-phone');
  note('game over at a table of eight: the sheet lists eight players and fits the phone', !r.why && over8.every((o) => o.rows === 8 && o.fit), r.why || JSON.stringify(over8));
  await click(H8, '.dialog [data-act="room-rematch"]');
  const lobby8b = (await Promise.all([H8, G8].map((who) => until(who, () => CL.UI.net.view && CL.UI.net.view.phase === 'lobby' && document.querySelectorAll('.seat').length === 8 && document.querySelectorAll('#lobby-chart .cl-letter').length === 42)))).every(Boolean);
  note('"Back to lobby" keeps eight seats and the huge island', lobby8b);
  await H8.ctx.close();
  await G8.ctx.close();

  // ============================================================ no server, no online play
  const artifact = fs.readFileSync(path.join(__dirname, '..', '..', 'dist', 'classic-artifact.html'), 'utf8');
  const page = fs.readFileSync(path.join(__dirname, '..', '..', 'classic.html'), 'utf8');
  const flagAt = artifact.indexOf('window.BH_NO_ONLINE = true'), codeAt = artifact.indexOf('// ---- src/classic/core/topology.js');
  const offCtx = await browser.newContext({ viewport: DESK });
  await offCtx.addInitScript(() => { window.BH_NO_ONLINE = true; });
  const off = await offCtx.newPage();
  off.on('pageerror', (e) => errors.push('off: PAGEERROR ' + e.message));
  await off.goto(base + '?room=ABCDE');
  await off.waitForFunction(() => window.CL && CL.UI && CL.UI.state);
  const offUi = await off.evaluate(() => ({ btn: document.querySelector('#btn-online').hidden, entry: document.querySelectorAll('.dialog [data-act="open-online"]').length, title: document.querySelector('#dlg-title').textContent }));
  note('only the artifact build switches online play off, and with the switch every entry point is hidden',
    flagAt > 0 && flagAt < codeAt && page.indexOf('BH_NO_ONLINE = true') < 0 && offUi.btn && offUi.entry === 0 && /Welcome/.test(offUi.title), JSON.stringify(offUi));
  await offCtx.close();

  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  if (errors.length) console.log('PAGE ERRORS:\n' + errors.slice(0, 6).join('\n---\n'));
  await browser.close();
  server.close();
  process.exit(failed || errors.length ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
