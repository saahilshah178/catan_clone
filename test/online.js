// Online play, end to end: real browser pages against the local room server (server/dev.js),
// every move made through the UI. Room A seats two people and two bots and is played for a
// dozen turns; room B seats four people. Each page is its own browser context, so each has its
// own storage and its own seat.
// Usage: node test/online.js        (SHOT_DIR=some/dir also saves screenshots along the way)
const path = require('path');
const { chromium } = require('playwright');
const { start } = require('../server/dev.js');
const { getStore } = require('../server/store.js');
const { seating } = require('../server/rooms.js');

// The seating is drawn when a game starts, so the order of play owes nothing to who joined when.
// Room A's long scenario names seats by number and keeps everyone where they joined. Room B is
// dealt an order in which every one of its four people moves, so each page has to find its new
// seat. Everything after that (the sync room, the six-seat and eight-seat rooms) takes the real draw.
const drawSeating = seating.order;
const asJoined = (n) => Array.from({ length: n }, (_, i) => i);
const MOVED = [2, 3, 1, 0]; // MOVED[i] is the lobby seat that takes seat i: nobody stays put
seating.order = asJoined;

const SHOTS = process.env.SHOT_DIR || '';
const DESK = { width: 1360, height: 900 };
const PHONE = { width: 390, height: 844 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const server = await start(0);
  const base = 'http://127.0.0.1:' + server.address().port + '/cities.html';
  const browser = await chromium.launch();
  const errors = [];
  const results = [];
  const note = (name, ok, extra) => { results.push({ name, ok: !!ok }); console.log((ok ? '  ok  ' : 'FAIL  ') + name + (extra ? '  (' + extra + ')' : '')); };

  // ------------------------------------------------------------ helpers
  // a person at their own browser
  async function sit(label, viewport, url, scheme) {
    const ctx = await browser.newContext({ viewport: viewport || DESK, colorScheme: scheme || 'light' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(label + ': PAGEERROR ' + e.message + '\n' + (e.stack || '')));
    // a refused request (wrong code, full room) is logged by the browser itself: that is not a page error
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(label + ': ' + m.text()); });
    await page.goto(url || base);
    await page.waitForFunction(() => window.BH && BH.UI && BH.UI.state);
    return { ctx, page, label };
  }
  const shot = async (who, name, full) => { if (SHOTS) await who.page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: !!full }); };
  const click = async (who, sel, ms) => { try { await who.page.click(sel, { timeout: ms || 1500 }); return true; } catch (e) { return false; } };
  const has = (who, sel) => who.page.evaluate((s) => Array.from(document.querySelectorAll(s)).some((el) => !el.disabled && !el.dataset.why && el.getClientRects().length > 0), sel);
  const idle = (who) => who.page.waitForFunction(() => !BH.UI.ui.busy, null, { timeout: 15000 });
  const until = async (who, fn, arg, ms) => { try { await who.page.waitForFunction(fn, arg, { timeout: ms || 8000 }); return true; } catch (e) { return false; } };
  const text = (who, sel) => who.page.evaluate((s) => { const el = document.querySelector(s); return el ? el.textContent : null; }, sel);
  const overflow = (who) => who.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const snap = (who) => who.page.evaluate(() => {
    const U = BH.UI, net = U.net, st = U.state;
    const d = U.decision();
    return {
      on: net.on, code: net.code, v: net.v, phase: net.view ? net.view.phase : null, me: U.me,
      type: d.type, who: d.player, mine: d.player === U.me && st.phase !== 'over', turn: st.turn, over: st.phase === 'over',
      busy: U.ui.busy, report: !!U.ui.report, dialog: !!document.querySelector('.dialog'),
      human: net.view && net.view.state && d.player >= 0 ? net.view.seats[d.player].kind === 'human' : !net.on,
      pieces: st.buildings.filter(Boolean).length + st.roads.filter((r) => r != null).length,
    };
  });
  // the public position, as this page sees it
  const pub = (who) => who.page.evaluate(() => { const st = BH.UI.state; return JSON.stringify({ buildings: st.buildings, roads: st.roads, knights: st.knights, turn: st.turn }); });
  const hand = (who) => who.page.evaluate(() => Object.assign({}, BH.UI.state.players[BH.UI.me].hand));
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
  async function join(who, name, code) {
    await openOnline(who, name);
    await who.page.fill('#on-code', '');
    await who.page.type('#on-code', code);
    await click(who, '[data-act="on-join"]');
  }

  // One step of play by this page, the way a person would do it: close a raid report, or when
  // it is this page's decision ask for a Hint and press "Do it". If the hint has nothing to
  // press, use the dialog's own buttons or the board.
  const OWN = ['submit-discard', 'submit-give', 'submit-guild_dues', 'steal', 'pick-res', 'deck', 'espionage-take', 'fair-return', 'fair-done', 'discard-card', 'respond', 'pick-add', 'skip', 'roll', 'end'];
  async function move(who) {
    const s = await snap(who);
    if (s.busy || s.over || (s.on && s.phase !== 'playing')) return null;
    if (s.report) { await click(who, '.dialog [data-act="report-ok"]'); return 'report'; }
    if (!s.mine) return null;
    if (!(await has(who, '[data-act="hint-do"]'))) {
      const asked = (await has(who, '.dialog [data-act="hint"]')) ? await click(who, '.dialog [data-act="hint"]') : await click(who, '#build [data-act="hint"]');
      if (asked) await idle(who);
    }
    if (await has(who, '[data-act="hint-do"]')) {
      if (await click(who, '[data-act="hint-do"]')) { await idle(who); return 'hint'; }
      return null;
    }
    for (const act of OWN) {
      const sel = `.dialog [data-act="${act}"]:not([disabled]), .banner [data-act="${act}"]:not([disabled])`;
      if ((await has(who, sel)) && (await click(who, sel))) { await idle(who); return act; }
    }
    if ((await has(who, '#board .tgt:not(.select)')) && (await click(who, '#board .tgt:not(.select)'))) { await idle(who); return 'board'; }
    return null;
  }
  // everyone plays until `done(snapshot of the first page)`; fails if the turn number (during
  // setup, the count of pieces) stops advancing for 20 s
  async function play(people, done, before) {
    let mark = '', at = Date.now();
    for (;;) {
      const s = await snap(people[0]);
      const now = s.turn + ':' + (s.turn ? '' : s.pieces);
      if (await done(s)) return { ok: true, turn: s.turn };
      if (now !== mark) { mark = now; at = Date.now(); }
      else if (Date.now() - at > 20000) return { ok: false, why: 'stuck at turn ' + s.turn + ' on ' + s.type + ' by seat ' + s.who + (s.over ? ' (game over)' : '') };
      if (errors.length) return { ok: false, why: 'page error' };
      for (const who of people) {
        if (before && (await before(who))) continue;
        await move(who);
      }
      await sleep(10);
    }
  }
  // play on until the first page is the one being waited for and has no dialog in the way:
  // nothing on the table can change under it then
  const quiet = (people) => play(people, (s) => s.mine && !s.report && !s.dialog && !s.busy);

  // ============================================================ room A: two people, two bots
  const H = await sit('host', DESK);
  const G = await sit('guest', PHONE, base, 'dark');
  const soloSeed = await G.page.evaluate(() => BH.UI.state.seed);

  // ---- 1. create, join by typing the code, a live lobby
  await openOnline(H, 'Hana');
  await shot(H, 'online-dialog-desktop');
  await click(H, '[data-act="on-create"]');
  await H.page.waitForSelector('#room-code');
  const code = (await text(H, '#room-code')).trim();
  note('host creates a room and lands in its lobby', /^[A-Z0-9]{5}$/.test(code) && (await text(H, '#btn-online')) === 'Room ' + code, code);

  await openOnline(G, 'Bram');
  await G.page.type('#on-code', ' ' + code.slice(0, 2).toLowerCase() + ' ' + code.slice(2).toLowerCase());
  const typed = await G.page.inputValue('#on-code');
  await shot(G, 'online-dialog-phone-dark');
  await click(G, '[data-act="on-join"]');
  await G.page.waitForSelector('#room-code');
  note('guest joins by typing the code (capitals as typed, spaces ignored)', typed === code && (await text(G, '#room-code')).trim() === code, typed);

  const namesOn = (who) => who.page.evaluate(() => Array.from(document.querySelectorAll('.seat')).map((li) => { const i = li.querySelector('input'); return i ? i.value : li.querySelector('.seat-name').textContent; }).join('|'));
  const seesBoth = (await until(H, () => /Bram/.test(document.querySelector('.seats').textContent))) && /Hana/.test(await text(G, '.seats'));
  note('the lobby on both pages shows both names, live', seesBoth, (await namesOn(H)) + ' / ' + (await namesOn(G)));

  await G.page.fill('#lb-name', 'Bramble');
  await G.page.press('#lb-name', 'Enter');
  await click(G, '[data-act="lobby-color"][data-c="onyx"]');
  const renamed = await until(H, () => { const s = BH.UI.net.view.seats[1]; return s.name === 'Bramble' && s.color === 'onyx' && /Bramble/.test(document.querySelector('.seats').textContent); });
  const swatch = await G.page.evaluate(() => ({ taken: document.querySelector('[data-act="lobby-color"][data-c="crimson"]').disabled, mine: document.querySelector('[data-act="lobby-color"][data-c="onyx"]').classList.contains('on') }));
  note('renaming and picking a colour reach the other page; a colour held by a person is not offered', renamed && swatch.taken && swatch.mine, JSON.stringify(swatch));

  await H.page.uncheck('#ro-shufflePorts');
  await H.page.selectOption('#ro-target', '16');
  const optsSeen = await until(G, () => { const a = document.querySelector('#ro-shufflePorts'), b = document.querySelector('#ro-target'); return a && !a.checked && a.disabled && b.value === '16' && b.disabled; });
  note('host edits the game options; the guest sees them change, read-only', optsSeen && !(await has(G, '[data-act="lobby-start"]')) && /Waiting for Hana to start/.test(await text(G, '#lobby-note')));

  await click(H, '[data-act="room-copy"]');
  const linked = await until(H, (want) => { const el = document.querySelector('#rc-link'); return (el && el.value === want) || /Link copied/.test(document.querySelector('[data-act="room-copy"]').textContent); }, base + '?room=' + code, 3000);
  note('copy invite link copies it, or shows it selected when the clipboard is not available', linked);

  const drawNote = [await text(H, '#lobby-order'), await text(G, '#lobby-order')];
  note('the lobby tells everyone that the turn order is drawn at random at the start', drawNote.every((t) => /turn order is drawn at random/.test(t || '')), String(drawNote[1]));
  note('lobby at 390x844 has no horizontal overflow', (await overflow(G)) === 0, 'overflow ' + (await overflow(G)));
  await shot(H, 'lobby-host-desktop');
  await shot(G, 'lobby-guest-phone-dark');

  // ---- 2. bots in the other seats, start, the same table on both pages
  await H.page.selectOption('#seat-sel-2', 'bot:hard');
  await H.page.selectOption('#seat-sel-3', 'bot:easy');
  const seated = await until(G, () => { const s = BH.UI.net.view.seats; return s[2].kind === 'bot' && s[2].level === 'hard' && s[3].kind === 'bot' && s[3].level === 'easy' && /Hard bot/.test(document.querySelector('.seats').textContent); });
  note('host seats a hard bot and an easy bot; the guest sees them', seated);
  await click(H, '[data-act="lobby-start"]');
  const onBoard = async (who) => until(who, () => BH.UI.net.view && BH.UI.net.view.phase === 'playing' && !document.querySelector('#room-code') && document.querySelectorAll('#board .hex, #board polygon').length > 10);
  note('both pages reach the board', (await onBoard(H)) && (await onBoard(G)));

  let both = await settled([H, G]);
  const [pubH, pubG] = [await pub(H), await pub(G)];
  note('the public position is identical on both pages', !!both && pubH === pubG, both ? 'version ' + both[0].v : 'never settled');
  const priv = (who) => who.page.evaluate(() => {
    const st = BH.UI.state, me = BH.UI.me, other = me === 0 ? 1 : 0;
    return { me, own: 'hidden' in st.players[me].hand, otherHidden: st.players[other].hand.hidden, otherSum: BH.ALL.reduce((n, k) => n + st.players[other].hand[k], 0), rng: 'rng' in st, seed: 'seed' in st, target: st.target, bots: st.players.map((p) => p.bot) };
  });
  let pH = await priv(H), pG = await priv(G);
  note('each page has its own seat and hand; the other player is only a count; no rng or seed on either page',
    pH.me === 0 && pG.me === 1 && !pH.own && !pG.own && Number.isInteger(pH.otherHidden) && Number.isInteger(pG.otherHidden) && pH.otherSum === 0 && pG.otherSum === 0 && !pH.rng && !pH.seed && !pG.rng && !pG.seed,
    JSON.stringify([pH, pG]));
  note('the options and bot levels from the lobby are the ones in play', pH.target === 16 && pH.bots.join() === ',,hard,easy', JSON.stringify(pH.bots) + ' target ' + pH.target);
  note('the solo game is not overwritten while online', (await G.page.evaluate(() => { const s = JSON.parse(localStorage.getItem('brackenhold.save')); return s && s.seed; })) === soloSeed);

  // ---- 3 and 4. both people play by Hint and "Do it"; one trades with the other on the way
  let trade = null;
  const tryTrade = async (A) => {
    if (trade) return false;
    const B = A === H ? G : H;
    const a = await snap(A);
    if (!a.mine || a.type !== 'main' || a.report || a.dialog || a.busy) return false;
    if (await B.page.evaluate(() => !!BH.UI.ui.report)) { await click(B, '.dialog [data-act="report-ok"]'); return true; }
    const [ha, hb, b] = [await hand(A), await hand(B), await snap(B)];
    const kinds = Object.keys(ha);
    const x = kinds.find((k) => ha[k] > 0 && kinds.some((y) => y !== k && hb[y] > 0));
    if (!x) return false;
    const y = kinds.find((k) => k !== x && hb[k] > 0);
    const names = await A.page.evaluate(() => BH.UI.state.players.map((p) => p.name));
    trade = { from: A.label, give: x, get: y };
    await click(A, '#build [data-act="open-trade"]');
    await click(A, '[data-act="trade-tab"][data-tab="rivals"]');
    await click(A, `[data-act="tr-give-add"][data-k="${x}"]`);
    await click(A, `[data-act="tr-want-add"][data-k="${y}"]`);
    await click(A, `[data-act="tr-ask"][data-p="${b.me}"]`);
    trade.waiting = (await until(A, () => !!document.querySelector('.waitline'))) && (await text(A, '.waitline')) === 'Waiting for ' + names[b.me] + ' to answer...'
      && (await A.page.evaluate(() => Array.from(document.querySelectorAll('[data-act="tr-ask"]')).every((el) => el.disabled)));
    trade.offered = (await until(B, () => !!document.querySelector('.dialog [data-act="respond"][data-ok="1"]:not([disabled])'))) && (await text(B, '#dlg-title')) === names[a.me] + ' offers a trade';
    await shot(A, 'trade-waiting-' + A.label);
    await shot(B, 'trade-offer-' + B.label);
    await click(B, '.dialog [data-act="respond"][data-ok="1"]');
    trade.told = (await until(A, () => !!document.querySelector('.trade-msgs li.yes') && !document.querySelector('.waitline'))) && /accepts\.$/.test(await text(A, '.trade-msgs li.yes'));
    await idle(B);
    await settled([H, G]);
    const [ha2, hb2] = [await hand(A), await hand(B)];
    trade.hands = ha2[x] === ha[x] - 1 && ha2[y] === ha[y] + 1 && hb2[x] === hb[x] + 1 && hb2[y] === hb[y] - 1;
    trade.again = await A.page.evaluate(() => Array.from(document.querySelectorAll('[data-act="tr-give-add"]')).some((el) => !el.disabled));
    // "Ask everyone" is a queue: the person is asked first, and each bot only after the answer before it
    await click(A, `[data-act="tr-give-add"][data-k="${y}"]`);
    await click(A, `[data-act="tr-want-add"][data-k="${x}"]`);
    await click(A, '[data-act="tr-ask"][data-p="all"]');
    const q1 = (await until(A, () => !!document.querySelector('.waitline'))) && (await text(A, '.waitline')) === 'Waiting for ' + names[b.me] + ' to answer...';
    const q2 = await until(B, () => !!document.querySelector('.dialog [data-act="respond"][data-ok="0"]'));
    const mid = await A.page.evaluate(() => ({ msgs: BH.UI.ui.trade.msgs.length, left: BH.UI.ui.trade.queue.length, with: BH.E.decision(BH.UI.state).player }));
    await click(B, '.dialog [data-act="respond"][data-ok="0"]');
    const q3 = await until(A, () => { const t = BH.UI.ui.trade; return !t.waiting && !t.queue && !BH.UI.ui.busy && !document.querySelector('.waitline') && BH.E.decision(BH.UI.state).player === BH.UI.me; });
    const msgs = await A.page.evaluate(() => BH.UI.ui.trade.msgs.map((m) => ({ ok: m.ok, text: m.text.replace(/<[^>]+>/g, '') })));
    trade.queue = q1 && q2 && q3 && mid.msgs === 1 && mid.left === 2 && mid.with === b.me && msgs[1].text === names[b.me] + ' declines.'
      && msgs.length >= 3 && (msgs.length === 4 || msgs[msgs.length - 1].ok) && msgs.slice(2).every((m, i) => m.text.indexOf(names[i + 2]) === 0);
    trade.msgs = msgs.map((m) => m.text).join(' ');
    await idle(B);
    await click(A, '.dlg-actions [data-act="close-modal"]');
    return true;
  };

  let r = await play([H, G], (s) => s.turn >= 1);
  const built = await H.page.evaluate(() => [0, 1, 2, 3].map((p) => BH.UI.state.buildings.filter((b) => b && b.p === p).length + '/' + BH.UI.state.roads.filter((x) => x === p).length).join(' '));
  note('setup: people and paced bots place two buildings and two roads each', r.ok && built === '2/2 2/2 2/2 2/2', r.why || built);
  both = await settled([H, G]);
  pH = await priv(H); pG = await priv(G);
  const [handH, handG] = [await hand(H), await hand(G)];
  const total = (h) => Object.keys(h).reduce((n, k) => n + h[k], 0);
  note('after setup each page holds real cards and sees the other hand only as hand.hidden', !!both && total(handH) > 0 && total(handG) > 0 && pH.otherHidden === total(handG) && pG.otherHidden === total(handH) && pH.otherSum === 0 && pG.otherSum === 0,
    'host ' + total(handH) + ' cards, guest ' + total(handG));
  note('table at 390x844 has no horizontal overflow', (await overflow(G)) === 0);

  await H.page.selectOption('#sel-speed', 'instant'); // the host paces the bots: several moves per tick from here
  r = await play([H, G], (s) => s.turn >= 13 && !!trade, tryTrade);
  note('both people play 12 full turns through Hint and "Do it" while bots move on ticks', r.ok, r.ok ? 'reached turn ' + r.turn : r.why);
  both = await settled([H, G]);
  note('no page errors, and both pages end on the same room version and position', !errors.length && !!both && both[0].v === both[1].v && (await pub(H)) === (await pub(G)), both ? 'version ' + both[0].v : 'never settled');
  note('trade between two people: the asker waits, the other gets the offer dialog', !!trade && trade.waiting && trade.offered, trade && trade.from + ' offers 1 ' + trade.give + ' for 1 ' + trade.get);
  note('trade between two people: accepting moves one card each way and the asker is told', !!trade && trade.told && trade.hands && trade.again);
  note('"Ask everyone" asks the person first and each bot only after the answer before it', !!trade && trade.queue, trade && trade.msgs);
  await shot(H, 'table-host-desktop');
  await shot(G, 'table-guest-phone-dark', true);

  // ---- 6. a reload resumes the same seat at the same position
  r = await quiet([H, G]);
  both = await settled([H, G]);
  const before = { pub: await pub(H), v: both ? both[0].v : -1, hand: JSON.stringify(await hand(H)) };
  await H.page.reload();
  const back = await until(H, () => window.BH && BH.UI.net.on && BH.UI.net.view && BH.UI.net.view.state && !document.querySelector('.dialog'));
  const after = back ? { pub: await pub(H), s: await snap(H), hand: JSON.stringify(await hand(H)) } : null;
  note('reloading the host page resumes the same room at the same position', back && after.s.code === code && after.s.me === 0 && after.s.v === before.v && after.pub === before.pub && after.hand === before.hand && (await text(H, '#btn-online')) === 'Room ' + code,
    back ? 'version ' + before.v + ' -> ' + after.s.v : 'did not resume');
  await H.page.goto(base + '?room=' + code);
  const direct = await until(H, () => window.BH && BH.UI.net.on && BH.UI.net.view && BH.UI.net.view.state && !document.querySelector('.dialog') && !/room=/.test(location.search));
  note('an invite link for the room this browser already sits in resumes it directly', direct && (await snap(H)).v === before.v && (await pub(H)) === before.pub);

  // ---- a lost connection, an absent player, and a seat handed to a bot
  await G.ctx.setOffline(true);
  const warned = await until(G, () => { const el = document.querySelector('#netnote'); return el && !el.hidden && /Connection lost\. Retrying/.test(el.textContent); }, null, 25000);
  note('a page that loses the server says so once and keeps trying', warned && (await G.page.evaluate(() => document.querySelectorAll('#netnote').length === 1 && BH.UI.net.on)));
  r = await play([H], (s) => s.who === 1);
  const away = r.ok && (await until(H, () => /Bramble is away/.test(document.querySelector('#banner').textContent) && !!document.querySelector('#banner [data-act="room-botify"]'), null, 60000));
  await shot(H, 'banner-away-host');
  note('the host is told an absent player is away and offered a bot for their seat', away, r.why || (await text(H, '#banner .banner-text')));
  const awayTag = await H.page.evaluate(() => /away/.test(document.querySelectorAll('#standings .prow')[1].textContent));
  await click(H, '#banner [data-act="room-botify"]');
  const taken = await until(H, () => BH.UI.net.view.seats[1].kind === 'bot' && /Medium bot/i.test(document.querySelectorAll('#standings .prow')[1].textContent));
  note('"Let a bot take over" seats a medium bot there, shown in the standings', awayTag && taken);
  await G.ctx.setOffline(false);
  const kicked = await until(G, () => !BH.UI.net.on && document.querySelector('#netnote').hidden && /no longer seated/.test(document.querySelector('#toast').textContent), null, 20000);
  const home = await G.page.evaluate(() => ({ seed: BH.UI.state.seed, me: BH.UI.me, room: localStorage.getItem('brackenhold.room'), label: document.querySelector('#btn-online').textContent }));
  note('the removed player is told why and is back in their solo game', kicked && home.seed === soloSeed && home.me === 0 && home.room === null && home.label === 'Play online', JSON.stringify(home));

  // ---- the host opens the seat again and the friend rejoins mid-game from the invite link
  await quiet([H]);
  await click(H, '#btn-online');
  await H.page.waitForSelector('#seat-sel-1');
  await shot(H, 'room-dialog-host-desktop');
  await H.page.selectOption('#seat-sel-1', 'open');
  const opened = await until(H, () => BH.UI.net.view.seats[1].kind === 'open' && /Open seat/.test(document.querySelector('.seats').textContent));
  await click(H, '.dlg-actions [data-act="close-modal"]');
  await G.page.goto(base + '?room=' + code);
  await G.page.waitForSelector('#on-code');
  const prefilled = await G.page.inputValue('#on-code');
  await G.page.fill('#on-name', 'Bramble');
  await click(G, '[data-act="on-join"]');
  const rejoined = await until(G, () => BH.UI.net.on && BH.UI.net.view && BH.UI.net.view.state && BH.UI.me === 1 && !document.querySelector('#on-code'));
  both = await settled([H, G]);
  note('an invite link opens the join dialog with the code filled in; joining mid-game takes the open seat', opened && prefilled === code && rejoined && !!both && (await pub(H)) === (await pub(G)) && !/room=/.test(G.page.url()), prefilled);

  // ---- 5. the guest leaves; a bot takes the seat and the game goes on
  await quiet([G, H]);
  await click(G, '#btn-online');
  await G.page.waitForSelector('.dialog [data-act="room-leave"]');
  await shot(G, 'room-dialog-guest-phone-dark');
  await click(G, '.dialog [data-act="room-leave"]');
  const asked = await until(G, () => /Leave the room\?/.test(document.querySelector('#dlg-title').textContent));
  await click(G, '[data-act="confirm-yes"]');
  const left = await until(G, () => !BH.UI.net.on && localStorage.getItem('brackenhold.room') === null);
  const botNow = await until(H, () => BH.UI.net.view.seats[1].kind === 'bot');
  const t0 = (await snap(H)).turn;
  r = await play([H], (s) => s.turn >= t0 + 3);
  note('guest leaves (after an in-page confirmation); the host sees a bot in that seat and the game keeps moving', asked && left && botNow && r.ok, r.ok ? 'turn ' + t0 + ' -> ' + r.turn : r.why);

  // ---- 9. solo play still works after leaving a room
  await G.page.selectOption('#sel-speed', 'instant');
  const solo0 = await snap(G);
  r = await play([G], (s) => s.mine && s.type === 'preroll');
  const rolled = r.ok && (await click(G, '#banner [data-act="roll"]')) && (await G.page.evaluate(() => !!BH.UI.state.dice && document.querySelectorAll('.die3d').length === 3));
  r = await play([G], (s) => s.mine && s.type === 'main' && !s.dialog);
  const turnWas = (await snap(G)).turn;
  const ended = r.ok && (await click(G, '#banner [data-act="end"]'));
  const solo1 = await G.page.evaluate(() => ({ turn: BH.UI.state.turn, seed: BH.UI.state.seed, on: BH.UI.net.on, saved: JSON.parse(localStorage.getItem('brackenhold.save')).turn }));
  note('solo play still works after leaving: back in the saved solo game, roll and end a turn locally',
    !solo0.on && rolled && ended && solo1.seed === soloSeed && solo1.turn > turnWas && solo1.saved === solo1.turn && !solo1.on, 'turn ' + turnWas + ' -> ' + solo1.turn);
  await G.ctx.close();

  // ---- "Back to lobby" from the room dialog asks first
  await quiet([H]);
  await click(H, '#btn-online');
  await H.page.waitForSelector('.dialog [data-act="room-rematch"]');
  await click(H, '.dialog [data-act="room-rematch"]');
  const confirmShown = await until(H, () => /End this game\?/.test(document.querySelector('#dlg-title').textContent));
  await click(H, '.dlg-actions [data-act="close-modal"]');
  const kept = (await until(H, () => /^Room /.test(document.querySelector('#dlg-title').textContent))) && (await snap(H)).phase === 'playing';
  await click(H, '.dlg-actions [data-act="close-modal"]');
  note('"Back to lobby" mid-game asks in the page first, and "Keep playing" keeps the game', confirmShown && kept);

  // ============================================================ room B: four people
  const P = [H];
  // the host of room A leaves it from the header "New game" (which asks first) and starts room B
  await click(H, '[data-act="open-new"]');
  const leaveAsk = await until(H, () => /Leave the room first\?/.test(document.querySelector('#dlg-title').textContent));
  await click(H, '[data-act="confirm-yes"]');
  const soloAgain = await until(H, () => !BH.UI.net.on && /New game/.test((document.querySelector('#dlg-title') || {}).textContent || ''));
  note('"New game" while in a room asks to leave first, then opens the solo New game dialog', leaveAsk && soloAgain);
  await click(H, '.dlg-actions [data-act="open-online"]');
  await H.page.waitForSelector('#on-name');
  await click(H, '[data-act="on-create"]');
  await until(H, (old) => { const el = document.querySelector('#room-code'); return el && el.textContent.trim() !== old; }, code);
  const codeB = (await text(H, '#room-code')).trim();
  for (const [i, name] of ['Ines', 'Jo', 'Kit'].entries()) {
    const who = await sit(name, i === 2 ? PHONE : DESK, base + '?room=' + codeB);
    await who.page.waitForSelector('#on-code');
    await who.page.fill('#on-name', name);
    await click(who, '[data-act="on-join"]');
    await who.page.waitForSelector('#room-code');
    P.push(who);
  }
  const full = await until(H, () => BH.UI.net.view.seats.every((s) => s.kind === 'human') && /Every seat is taken/.test(document.querySelector('#lobby-note').textContent));
  const lobbies = await Promise.all(P.map(namesOn));
  note('four people (three by invite link) share one lobby', full && lobbies.every((t) => t === 'Hana|Ines|Jo|Kit') && codeB !== code, codeB + ' ' + lobbies[3]);
  await shot(P[3], 'lobby-four-phone');

  // ---- 7. a wrong code and a full room are refused in the dialog
  const L = await sit('late', DESK);
  await join(L, 'Late', 'AB');
  const short = (await until(L, () => !!document.querySelector('#on-err'))) && (await text(L, '#on-err'));
  await join(L, 'Late', '00000');
  const wrong = (await until(L, () => /No room has that code/.test((document.querySelector('#on-err') || {}).textContent || ''))) && (await text(L, '#on-err'));
  note('joining with a wrong code shows an inline error', /5 letters or digits/.test(short || '') && /No room has that code/.test(wrong || '') && !(await snap(L)).on, short + ' / ' + wrong);
  await join(L, 'Late', codeB);
  const fullMsg = (await until(L, () => /full/.test((document.querySelector('#on-err') || {}).textContent || ''))) && (await text(L, '#on-err'));
  note('joining a full room shows an inline error', /That room is full/.test(fullMsg || '') && !(await snap(L)).on && (await has(L, '#on-code')), String(fullMsg));
  await shot(L, 'online-dialog-error');
  await L.ctx.close();

  // ---- 8. start: the seating is drawn, and all four finish their setup placements on the board
  seating.order = () => MOVED.slice();
  await click(H, '[data-act="lobby-start"]');
  seating.order = drawSeating; // every later game takes the real draw
  const allIn = (await Promise.all(P.map(onBoard))).every(Boolean);
  // each page, from what it shows and holds: its seat, the name and colour there, its own hand, the seat it would ask for after a reload
  const NAMES = ['Hana', 'Ines', 'Jo', 'Kit'], HUES = ['crimson', 'azure', 'ivory', 'onyx'];
  const drawn = await Promise.all(P.map((who) => who.page.evaluate(() => {
    const U = BH.UI, v = U.net.view, st = U.state, me = U.me;
    return {
      me, you: v.you, host: v.host, name: st.players[me].name, color: st.players[me].color,
      table: st.players.map((p) => p.name).join(), rows: Array.from(document.querySelectorAll('#standings .pname')).map((e) => e.textContent).join(),
      own: !('hidden' in st.players[me].hand), others: st.players.every((p, i) => i === me || Number.isInteger(p.hand.hidden)),
      kept: JSON.parse(localStorage.getItem('brackenhold.room')).seat,
    };
  })));
  const table = MOVED.map((i) => NAMES[i]).join();
  note('the start draws the seating: each of the four pages finds itself in its new seat, under its own name and colour, holding its own hand',
    allIn && drawn.every((d, i) => d.me === MOVED.indexOf(i) && d.you === d.me && d.kept === d.me && d.name === NAMES[i] && d.color === HUES[i] && d.own && d.others && d.table === table && d.rows === table && d.host === MOVED.indexOf(0)),
    drawn.map((d, i) => NAMES[i] + ' seat ' + d.me).join(', ') + '; table ' + drawn[0].rows);
  let stuckAt = Date.now(), last = -1, placed = 0;
  for (;;) {
    const s = await Promise.all(P.map(snap));
    if (s.every((x) => x.type !== 'setup_building' && x.type !== 'setup_road')) break;
    const who = P.find((_, i) => s[i].mine && !s[i].busy);
    if (who && (await click(who, '#board .tgt'))) { await idle(who); placed++; }
    const n = Math.max.apply(null, s.map((x) => x.pieces));
    if (n !== last) { last = n; stuckAt = Date.now(); } else if (Date.now() - stuckAt > 20000) break;
    await sleep(15);
  }
  const all = await settled(P);
  const pubs = await Promise.all(P.map(pub));
  const mineB = await Promise.all(P.map((who) => who.page.evaluate(() => { const st = BH.UI.state, me = BH.UI.me; return st.buildings.filter((b) => b && b.p === me).length + '/' + st.roads.filter((x) => x === me).length + (st.phase !== 'setup' ? '' : ' setup'); })));
  note('four people start and all four finish their setup placements through the UI', allIn && placed >= 16 && mineB.every((m) => m === '2/2') && !!all && pubs.every((p) => p === pubs[0]) && all.every((x, i) => x.me === MOVED.indexOf(i)),
    mineB.join(' ') + ', ' + placed + ' clicks');
  note('four-player table at 390x844 has no horizontal overflow', (await overflow(P[3])) === 0);

  // ---- game over: the host may deal again, anyone may leave (the win is put in on the server side)
  const store = getStore();
  const room = await store.get(codeB);
  const cur = room.state.cur;
  room.state.players[cur].tokens = 30;
  await store.put(room, room.v);
  r = await play(P, async () => (await Promise.all(P.map(snap))).every((x) => x.over));
  const overUi = await Promise.all(P.map((who) => who.page.evaluate(() => ({
    title: (document.querySelector('#dlg-title') || {}).textContent, rematch: !!document.querySelector('.dialog [data-act="room-rematch"]'),
    leave: !!document.querySelector('.dialog [data-act="room-leave"]'), fresh: !!document.querySelector('.dialog [data-act="open-new"]'),
  }))));
  await shot(P[1], 'game-over-guest');
  note('game over: final scores offer "Back to lobby" to the host only and "Leave room" to everyone',
    !r.why && overUi.every((u, i) => /win/.test(u.title || '') && u.leave && u.fresh && u.rematch === (i === 0)), r.why || JSON.stringify(overUi.map((u) => [u.title, u.rematch, u.leave])));
  await click(P[1], '.dialog [data-act="open-new"]');
  const mustLeave = await until(P[1], () => /Leave the room first\?/.test(document.querySelector('#dlg-title').textContent));
  await click(P[1], '.dlg-actions [data-act="close-modal"]');
  await click(H, '.dialog [data-act="room-rematch"]');
  const lobbyAgain = (await Promise.all(P.map((who) => until(who, () => BH.UI.net.view && BH.UI.net.view.phase === 'lobby' && !!document.querySelector('#room-code'))))).every(Boolean);
  note('"New game" there asks to leave the room first; the host\'s "Back to lobby" returns all four to the lobby', mustLeave && lobbyAgain && (await P[1].page.evaluate(() => BH.UI.net.on)));

  // ---- the host leaves from the lobby: the room passes to the next person (the first seat still
  // held by a person: the lobby keeps the seating the last game drew, so that is Jo in seat 0)
  const hostWas = MOVED.indexOf(0), heir = MOVED.findIndex((i) => i !== 0);
  await click(H, '.dialog [data-act="room-leave"]');
  const passed = (await until(P[MOVED[heir]], (a) => BH.UI.net.view.host === a[1] && BH.UI.net.view.you === a[1] && BH.UI.net.view.seats[a[0]].kind === 'open' && !!document.querySelector('[data-act="lobby-start"]'), [hostWas, heir]))
    && (await until(H, () => !BH.UI.net.on && localStorage.getItem('brackenhold.room') === null));
  const others = await Promise.all(P.slice(1).filter((who) => who !== P[MOVED[heir]]).map((who) => who.page.evaluate(() => !!document.querySelector('[data-act="lobby-start"]'))));
  note('when the host leaves the lobby the next person becomes host and can start', passed && others.every((x) => !x), NAMES[MOVED[heir]] + ' hosts from seat ' + heir);

  // ============================================================ the sync loop itself
  const S = await sit('sync', DESK);
  const polls = [];
  S.page.on('request', (req) => {
    if (!/\/api\/room$/.test(req.url())) return;
    let b = null;
    try { b = req.postDataJSON(); } catch (e) { b = null; }
    if (b && b.op === 'poll') polls.push({ at: Date.now(), wait: b.wait, beat: b.beat, since: b.since });
  });
  await openOnline(S, 'Sol');
  await click(S, '[data-act="on-create"]');
  await S.page.waitForSelector('#room-code');
  await sleep(1300);
  const heldOne = polls.length === 1 && polls[0].wait === 15; // creating the room counted as the heartbeat, so this one carries none
  await S.page.uncheck('#ro-fair');
  await sleep(700);
  note('in the foreground one poll is held open (wait 15) and a change starts the next at once',
    heldOne && polls.length === 2 && polls[1].wait === 15 && polls[1].since === polls[0].since + 1, JSON.stringify(polls.map((p) => [p.wait, p.since])));
  // a background tab asks on a timer instead of holding a connection
  const setHidden = (on) => S.page.evaluate((on) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => on }); document.dispatchEvent(new Event('visibilitychange')); }, on);
  await setHidden(true);
  await sleep(900);
  const bg = polls.slice(2);
  await setHidden(false);
  await sleep(500);
  const fg = polls.slice(2 + bg.length);
  note('a hidden tab drops the held poll for plain ones; coming back holds again', bg.length === 1 && bg[0].wait === undefined && fg.length === 1 && fg[0].wait === 15 && !(await S.page.evaluate(() => BH.UI.net.lost)),
    JSON.stringify({ bg: bg.map((p) => p.wait), fg: fg.map((p) => p.wait) }));
  // a server that answers held polls at once (an old deployment): the page falls back to intervals
  await S.page.route('**/api/room', async (route) => {
    let b = null;
    try { b = route.request().postDataJSON(); } catch (e) { b = null; }
    if (b && b.op === 'poll' && b.wait) { delete b.wait; await route.continue({ postData: JSON.stringify(b) }); } else await route.continue();
  });
  await S.page.check('#ro-fair'); // wakes the poll that is still held by the real server
  const fell = await until(S, () => BH.UI.net.plain, null, 6000);
  let n0 = polls.length;
  await sleep(3400);
  const slow = polls.slice(n0);
  const gaps = slow.slice(1).map((p, i) => p.at - slow[i].at);
  note('three quick "nothing new" answers switch to plain polls, about every second while waiting for others', fell && slow.length >= 3 && slow.length <= 4 && slow.every((p) => p.wait === undefined) && gaps.every((g) => g > 800 && g < 1500), 'gaps ' + gaps.join(' '));
  await click(S, '[data-act="lobby-start"]');
  r = await play([S], (s) => s.mine && !s.busy);
  await sleep(300);
  n0 = polls.length;
  await sleep(5400);
  const mineGaps = polls.slice(n0).slice(1).map((p, i) => p.at - polls[n0 + i].at);
  note('and about every 2.5 s while it is this page\'s own decision', r.ok && mineGaps.length >= 1 && mineGaps.length <= 2 && mineGaps.every((g) => g > 2200 && g < 3000), 'gaps ' + mineGaps.join(' '));
  await S.ctx.close();

  // ============================================================ room C: six seats, two people, a paired turn
  const X = await sit('host6', DESK);
  const Y = await sit('guest6', PHONE, base, 'dark');
  await openOnline(X, 'Hana');
  await click(X, '[data-act="on-create"]');
  await X.page.waitForSelector('#room-code');
  const code6 = (await text(X, '#room-code')).trim();
  await click(X, '[data-act="lobby-players"][data-n="6"]');
  const six = await until(X, () => BH.UI.net.view.seats.length === 6 && document.querySelectorAll('.seats .seat').length === 6 && BH.UI.net.view.opts.players === 6);
  const sw = await X.page.evaluate(() => ({ swatches: document.querySelectorAll('[data-act="lobby-color"]').length, on: document.querySelector('.cnt-btn.on').textContent, label: document.querySelector('.lobby-col .dlg-label').textContent }));
  // every colour is on offer whatever the count (eight since seven and eight players came in)
  note('the host picks 6 players: six seats, every colour swatch, the count shown', six && sw.swatches === 8 && sw.on === '6' && /of 6/.test(sw.label), JSON.stringify(sw));
  await openOnline(Y, 'Bram');
  await Y.page.type('#on-code', code6);
  await click(Y, '[data-act="on-join"]');
  await Y.page.waitForSelector('#room-code');
  const guest6 = await until(Y, () => BH.UI.net.view.seats.length === 6 && document.querySelectorAll('.seats .seat').length === 6 && /Hana/.test(document.querySelector('.seats').textContent));
  const guestCnt = await Y.page.evaluate(() => ({ disabled: Array.from(document.querySelectorAll('.cnt-btn')).every((b) => b.disabled), invite: document.querySelector('.dialog').textContent }));
  note('the guest sees six seats and the player count, read-only', guest6 && guestCnt.disabled && (await overflow(Y)) === 0);
  await shot(X, 'lobby-six-desktop');
  await shot(Y, 'lobby-six-phone-dark', true);
  await X.page.evaluate(() => { document.querySelector('.dlg-body').scrollTop = 0; });
  await click(X, '[data-act="lobby-start"]');
  const on6 = (await onBoard(X)) && (await onBoard(Y));
  const big = await X.page.evaluate(() => ({ n: BH.UI.state.players.length, hexes: BH.UI.state.hexes.length, big: BH.UI.state.big, paired: BH.UI.state.paired, cls: document.querySelector('#board').classList.contains('big'), names: BH.UI.state.players.map((p) => p.name).join() }));
  note('the six-seat table starts on the bigger island with the paired turn on both pages', on6 && big.n === 6 && big.hexes === 30 && big.big && big.paired && big.cls && /Fenn/.test(big.names), JSON.stringify(big));
  // play (setup, then turns by Hint) until the host is player 2
  const isP2 = (who) => who.page.evaluate(() => { const st = BH.UI.state; const d = BH.UI.decision(); return st.p2 === BH.UI.me && d.player === BH.UI.me && d.type === 'main' && !document.querySelector('.dialog') && !BH.UI.ui.busy; });
  const r6 = await play([X, Y], async () => isP2(X));
  note('six-seat game plays through setup and turns to a paired turn where the host is player 2', r6.ok, r6.ok ? 'turn ' + r6.turn : r6.why);
  if (r6.ok) {
    await settled([X, Y]);
    const ui2 = await X.page.evaluate(() => ({
      banner: document.querySelector('#banner').innerText, roll: !!document.querySelector('[data-act="roll"]'),
      end: document.querySelector('#build [data-act="end"]').textContent.trim(), marks: Array.from(document.querySelectorAll('#standings .seatno')).map((e) => e.textContent).join(''),
      trade: document.querySelector('[data-act="open-trade"]').getAttribute('aria-disabled'),
    }));
    note('as player 2 online: the banner says so, no roll button, "End my part", markers 1 and 2 in the standings', /Your part as player 2/.test(ui2.banner) && !ui2.roll && ui2.end === 'End my part' && /1/.test(ui2.marks) && /2/.test(ui2.marks), JSON.stringify(ui2));
    await shot(X, 'six-player-p2-desktop');
    await click(X, '[data-act="open-trade"]');
    await X.page.waitForSelector('.dialog');
    const rv = await X.page.evaluate(() => { const b = document.querySelector('[data-act="trade-tab"][data-tab="rivals"]'); return { dis: b.getAttribute('aria-disabled'), why: b.dataset.why }; });
    await X.page.click('[data-act="trade-tab"][data-tab="rivals"]', { force: true }); // greyed out: it explains itself
    const stay = await X.page.evaluate(() => ({ tab: BH.UI.ui.trade.tab, toast: document.querySelector('#toast').textContent }));
    note('as player 2 the Players tab is disabled with a reason, and the dialog stays on supply trading', rv.dis === 'true' && /supply only/.test(rv.why) && stay.tab === 'supply' && /supply only/.test(stay.toast), JSON.stringify([rv, stay]));
    await click(X, '.dlg-actions [data-act="close-modal"]');
    const seenY = await Y.page.evaluate(() => ({ p2: BH.UI.state.p2, banner: document.querySelector('#banner').innerText }));
    const seatX = await X.page.evaluate(() => BH.UI.me); // wherever the draw seated the host
    note('the other person sees who is player 2 and what they are doing', seenY.p2 === seatX && /Hana takes their action phase as player 2/.test(seenY.banner), JSON.stringify(seenY));
    // the engine refuses what player 2 may not do, and the page only asks for what is legal: use Hint, then end the part
    const turnWas = await X.page.evaluate(() => BH.UI.state.turn);
    await click(X, '#build [data-act="hint"]');
    await idle(X);
    if (await has(X, '[data-act="hint-do"]')) { await click(X, '[data-act="hint-do"]'); await idle(X); }
    const still = (await snap(X)).mine || true;
    await click(X, '.banner [data-act="end"]');
    const passed = await until(X, (t) => BH.UI.state.p2 !== BH.UI.me && BH.UI.state.turn >= t, turnWas);
    const both6 = await settled([X, Y]);
    note('player 2 ends their part: the turn passes to the next player 1 on both pages', still && passed && !!both6 && both6[0].v === both6[1].v, both6 ? 'turn ' + both6[0].turn : 'never settled');
    const r7 = await play([X, Y], (s) => s.turn >= turnWas + 4);
    note('six seats keep playing through further paired turns without page errors', r7.ok && !errors.length, r7.ok ? 'turn ' + r7.turn : r7.why);
  }
  await X.ctx.close();
  await Y.ctx.close();

  // ============================================================ room D: eight seats, two people, player 2 four seats on
  const P8 = await sit('host8', DESK);
  const Q8 = await sit('guest8', PHONE);
  await openOnline(P8, 'Hana');
  await click(P8, '[data-act="on-create"]');
  await P8.page.waitForSelector('#room-code');
  const code8 = (await text(P8, '#room-code')).trim();
  await click(P8, '[data-act="lobby-players"][data-n="8"]');
  const eightSeats = await until(P8, () => BH.UI.net.view.seats.length === 8 && document.querySelectorAll('.seats .seat').length === 8 && BH.UI.net.view.opts.players === 8);
  const sw8 = await P8.page.evaluate(() => ({ swatches: document.querySelectorAll('[data-act="lobby-color"]').length, counts: Array.from(document.querySelectorAll('.cnt-btn')).map((b) => b.textContent).join(), on: document.querySelector('.cnt-btn.on').textContent, label: document.querySelector('.lobby-col .dlg-label').textContent, note: document.querySelector('.ng-note').textContent }));
  note('the host picks 8 players: eight seats, eight colour swatches, the count and the huge island named', eightSeats && sw8.swatches === 8 && sw8.counts === '4,5,6,7,8' && sw8.on === '8' && /of 8/.test(sw8.label) && /huge island/.test(sw8.note), JSON.stringify(sw8));
  await join(Q8, 'Bram', code8);
  await Q8.page.waitForSelector('#room-code');
  const guest8 = await until(Q8, () => BH.UI.net.view.seats.length === 8 && document.querySelectorAll('.seats .seat').length === 8 && /Hana/.test(document.querySelector('.seats').textContent));
  note('the guest on a phone sees eight seats, read-only, nothing wider than the screen', guest8 && (await Q8.page.evaluate(() => Array.from(document.querySelectorAll('.cnt-btn')).every((b) => b.disabled))) && (await overflow(Q8)) === 0);
  await shot(P8, 'lobby-eight-desktop');
  await shot(Q8, 'lobby-eight-phone', true);
  await P8.page.evaluate(() => { document.querySelector('.dlg-body').scrollTop = 0; });
  await click(P8, '[data-act="lobby-start"]');
  const on8 = (await onBoard(P8)) && (await onBoard(Q8));
  const huge = await Promise.all([P8, Q8].map((who) => who.page.evaluate(() => ({ n: BH.UI.state.players.length, hexes: BH.UI.state.hexes.length, huge: BH.UI.state.huge, paired: BH.UI.state.paired, cls: document.querySelector('#board').classList.contains('ck-huge'), ports: document.querySelectorAll('#board .port').length, colors: new Set(BH.UI.state.players.map((p) => p.color)).size, names: BH.UI.state.players.map((p) => p.name).join() }))));
  note('the eight-seat table starts on the huge island on both pages: 44 hexes, 13 ports, eight colours, bots up to Hob',
    on8 && huge.every((h) => h.n === 8 && h.hexes === 44 && h.huge && h.paired && h.cls && h.ports === 13 && h.colors === 8 && /Hob/.test(h.names)), JSON.stringify(huge));
  const isP2of8 = (who) => who.page.evaluate(() => { const st = BH.UI.state; const d = BH.UI.decision(); return st.p2 === BH.UI.me && d.player === BH.UI.me && d.type === 'main' && !document.querySelector('.dialog') && !BH.UI.ui.busy; });
  const r8 = await play([P8, Q8], async () => isP2of8(P8));
  note('eight-seat game plays through setup and turns to a paired turn where the host is player 2', r8.ok, r8.ok ? 'turn ' + r8.turn : r8.why);
  if (r8.ok) {
    await settled([P8, Q8]);
    const at8 = await Promise.all([P8, Q8].map((who) => who.page.evaluate(() => ({ me: BH.UI.me, cur: BH.UI.state.cur, p2: BH.UI.state.p2, rows: document.querySelectorAll('#standings .prow').length, banner: document.querySelector('#banner').innerText }))));
    note('player 2 is the fourth seat after player 1 on both pages, the guest is told, eight rows in the standings',
      at8[0].p2 === (at8[0].cur + 4) % 8 && at8[0].p2 === at8[0].me && at8[1].p2 === at8[0].p2 && at8[0].rows === 8 && at8[1].rows === 8 && /Your part as player 2/.test(at8[0].banner) && /Hana takes their action phase as player 2/.test(at8[1].banner) && (await overflow(Q8)) === 0, JSON.stringify(at8));
    await shot(P8, 'eight-player-p2-desktop');
    await shot(Q8, 'eight-player-p2-phone', true);
    const turn8 = await P8.page.evaluate(() => BH.UI.state.turn);
    await click(P8, '.banner [data-act="end"]');
    const passed8 = await until(P8, (t) => BH.UI.state.p2 !== BH.UI.me && BH.UI.state.turn > t, turn8);
    note('player 2 ends their part with eight: the turn passes on', passed8);
    const r9 = await play([P8, Q8], (s) => s.turn >= turn8 + 3);
    note('eight seats keep playing through further paired turns without page errors', r9.ok && !errors.length, r9.ok ? 'turn ' + r9.turn : r9.why);
  }
  await P8.ctx.close();
  await Q8.ctx.close();

  // ============================================================ no server, no online play
  const fs = require('fs');
  const artifact = fs.readFileSync(path.join(__dirname, '..', 'dist', 'artifact.html'), 'utf8');
  const index = fs.readFileSync(path.join(__dirname, '..', 'cities.html'), 'utf8');
  const flagAt = artifact.indexOf('window.BH_NO_ONLINE = true'), codeAt = artifact.indexOf('// ---- src/core/topology.js');
  const offCtx = await browser.newContext({ viewport: DESK });
  await offCtx.addInitScript(() => { window.BH_NO_ONLINE = true; });
  const off = { page: await offCtx.newPage(), label: 'off' };
  off.page.on('pageerror', (e) => errors.push('off: PAGEERROR ' + e.message));
  await off.page.goto(base + '?room=ABCDE');
  await off.page.waitForFunction(() => window.BH && BH.UI && BH.UI.state);
  const offUi = await off.page.evaluate(() => ({ btn: document.querySelector('#btn-online').hidden, entry: document.querySelectorAll('.dialog [data-act="open-online"]').length, title: document.querySelector('#dlg-title').textContent }));
  note('only the artifact build switches online play off, and with the switch every entry point is hidden',
    flagAt > 0 && flagAt < codeAt && index.indexOf('BH_NO_ONLINE = true') < 0 && offUi.btn && offUi.entry === 0 && /Welcome/.test(offUi.title), JSON.stringify(offUi));
  await offCtx.close();

  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  if (errors.length) console.log('PAGE ERRORS:\n' + errors.slice(0, 6).join('\n---\n'));
  await browser.close();
  server.close();
  process.exit(failed || errors.length ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
