// Saltwind Isles online play, end to end: real browser pages against the local room server
// (server/dev.js), every move made through the UI. Two people and two bots share one room: the
// lobby, the chart, setup and a dozen turns, a trade between the two people, the hint, a reload,
// a lost connection, leaving and rejoining, the end of the game and the rematch; then a six-seat and an
// eight-seat room with the paired turn. Then the routes
// between the games: an invite through the main menu, and a code typed into the wrong game's page.
// Each page is its own browser context, so each has its own storage and its own seat.
// Usage: node test/sf/online.js        (SHOT_DIR=some/dir also saves screenshots along the way)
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
seating.order = asJoined;

const SHOTS = process.env.SHOT_DIR || '';
const DESK = { width: 1360, height: 900 };
const PHONE = { width: 390, height: 844 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const server = await start(0);
  const origin = 'http://127.0.0.1:' + server.address().port;
  const base = origin + '/seafarers.html';
  const browser = await chromium.launch();
  const errors = [];
  const results = [];
  const note = (name, ok, extra) => { results.push({ name, ok: !!ok }); console.log((ok ? '  ok  ' : 'FAIL  ') + name + (extra ? '  (' + extra + ')' : '')); };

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
      if (b && b.op) { who.ops[b.op] = (who.ops[b.op] || 0) + 1; if (b.game !== 'seafarers' && /seafarers/.test(page.url())) who.ops.untagged = (who.ops.untagged || 0) + 1; }
    });
    await page.goto(url || base);
    await page.waitForFunction(() => window.SF && SF.UI && SF.UI.state);
    return who;
  }
  const shot = async (who, name, full) => { if (SHOTS) await who.page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: !!full }); };
  const click = async (who, sel, ms) => { try { await who.page.click(sel, { timeout: ms || 8000 }); return true; } catch (e) { return false; } };
  const has = (who, sel) => who.page.evaluate((s) => Array.from(document.querySelectorAll(s)).some((el) => !el.disabled && !el.dataset.why && el.getClientRects().length > 0), sel);
  const idle = (who) => who.page.waitForFunction(() => !SF.UI.ui.busy, null, { timeout: 15000 });
  const until = async (who, fn, arg, ms) => { try { await who.page.waitForFunction(fn, arg, { timeout: ms || 20000 }); return true; } catch (e) { return false; } };
  const text = (who, sel) => who.page.evaluate((s) => { const el = document.querySelector(s); return el ? el.textContent : null; }, sel);
  const overflow = (who) => who.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const snap = (who) => who.page.evaluate(() => {
    const U = SF.UI, net = U.net, st = U.state;
    const d = U.decision();
    return {
      on: net.on, code: net.code, v: net.v, phase: net.view ? net.view.phase : null, me: U.me,
      type: d.type, who: d.player, mine: d.player === U.me && st.phase !== 'over', turn: st.turn, over: st.phase === 'over',
      busy: U.ui.busy, dialog: !!document.querySelector('.dialog'),
      human: net.view && net.view.state && d.player >= 0 ? net.view.seats[d.player].kind === 'human' : !net.on,
      pieces: st.buildings.filter(Boolean).length + st.roads.filter((r) => r != null).length + st.ships.filter((r) => r != null).length,
    };
  });
  // the public position, as this page sees it
  const pub = (who) => who.page.evaluate(() => { const st = SF.UI.state; return JSON.stringify({ buildings: st.buildings, roads: st.roads, ships: st.ships, robber: st.robber, pirate: st.pirate, hexes: st.hexes, turn: st.turn }); });
  const hand = (who) => who.page.evaluate(() => { const h = Object.assign({}, SF.UI.state.players[SF.UI.me].hand); delete h.hidden; return h; });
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
  const OWN = ['submit-discard', 'submit-gold', 'steal', 'respond', 'pick-add', 'skip', 'roll', 'end'];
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
      const sel = `.dialog [data-act="${act}"]:not([disabled]), .banner [data-act="${act}"]:not([disabled])`;
      if ((await has(who, sel)) && (await click(who, sel))) { await idle(who); return act; }
    }
    if ((await has(who, '#board .tgt:not(.select)')) && (await click(who, '#board .tgt:not(.select)'))) { await idle(who); return 'board'; }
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
  const onBoard = async (who) => until(who, () => SF.UI.net.view && SF.UI.net.view.phase === 'playing' && !document.querySelector('#room-code') && document.querySelectorAll('#board .hex, #board polygon').length > 10);

  // ============================================================ the lobby
  const H = await sit('host', DESK);
  const soloH = await H.page.evaluate(() => SF.UI.state.seed);
  const welcome = await H.page.evaluate(() => /Welcome/.test(document.querySelector('#dlg-title').textContent) && !!document.querySelector('.dlg-actions [data-act="open-online"]') && !document.querySelector('#btn-online').hidden);
  await openOnline(H, 'Hana');
  await click(H, '[data-act="on-create"]');
  await H.page.waitForSelector('#room-code');
  const code = (await text(H, '#room-code')).trim();
  const lobby0 = await H.page.evaluate(() => ({ game: SF.UI.net.view.game, chart: document.querySelectorAll('#lobby-chart .hex, #lobby-chart polygon').length, scen: document.querySelector('#ro-scenario').value, stored: JSON.parse(localStorage.getItem('saltwind.room') || 'null') }));
  note('the welcome dialog offers online play; the host creates a seafarers room with the real chart in the lobby',
    welcome && /^[A-Z0-9]{5}$/.test(code) && (await text(H, '#btn-online')) === 'Room ' + code && lobby0.game === 'seafarers' && lobby0.chart > 20 && lobby0.stored && lobby0.stored.code === code,
    code + ' ' + JSON.stringify(lobby0));

  // the guest follows an invite link that goes through the main menu
  const G = await sit('guest', PHONE, origin + '/?room=' + code + '&game=seafarers', 'dark');
  await G.page.waitForSelector('#on-code');
  const via = { url: G.page.url(), code: await G.page.inputValue('#on-code'), title: await text(G, '#dlg-title') };
  const soloG = await G.page.evaluate(() => SF.UI.state.seed);
  note('an invite link through the main menu (?room=CODE&game=seafarers) opens Saltwind Isles with the join form filled in',
    /\/seafarers\.html/.test(via.url) && via.code === code && via.title === 'Play online', JSON.stringify(via));
  await G.page.fill('#on-name', 'Bram');
  await click(G, '[data-act="on-join"]');
  await G.page.waitForSelector('#room-code');
  const namesOn = (who) => who.page.evaluate(() => Array.from(document.querySelectorAll('.seat')).map((li) => { const i = li.querySelector('input'); return i ? i.value : li.querySelector('.seat-name').textContent; }).join('|'));
  const seesBoth = (await until(H, () => /Bram/.test(document.querySelector('.seats').textContent))) && /Hana/.test(await text(G, '.seats'));
  note('the lobby on both pages shows both names, live; the address loses its query', seesBoth && !/room=/.test(G.page.url()), (await namesOn(H)) + ' / ' + (await namesOn(G)));

  await G.page.fill('#lb-name', 'Bramble');
  await G.page.press('#lb-name', 'Enter');
  await click(G, '[data-act="lobby-color"][data-c="onyx"]');
  const renamed = await until(H, () => { const s = SF.UI.net.view.seats[1]; return s.name === 'Bramble' && s.color === 'onyx' && /Bramble/.test(document.querySelector('.seats').textContent); });
  note('renaming and picking a colour reach the other page', renamed);

  // the host picks a scenario and the points; the chart follows, the same on both pages
  const chartOf = (who) => who.page.evaluate(() => { const el = document.querySelector('#lobby-chart'); return el ? el.innerHTML.length + ':' + SF.UI.net.view.preview.deal : ''; });
  const chart1 = await chartOf(H);
  await H.page.selectOption('#ro-scenario', 'scattered');
  await H.page.selectOption('#ro-target', '12');
  const optsSeen = await until(G, () => { const a = document.querySelector('#ro-scenario'), b = document.querySelector('#ro-target'); return a && a.value === 'scattered' && a.disabled && b.value === '12' && b.disabled && SF.UI.net.view.preview.scenario === 'scattered'; });
  await until(H, () => SF.UI.net.view.preview.scenario === 'scattered');
  const [chart2H, chart2G] = [await chartOf(H), await chartOf(G)];
  note('host picks a scenario and the points to win; the guest sees them, read-only, with the new chart', optsSeen && chart2H !== chart1 && chart2H === chart2G && !(await has(G, '[data-act="lobby-start"]')) && !(await has(G, '[data-act="lobby-redeal"]')), chart1 + ' -> ' + chart2H + ' / ' + chart2G);
  const deal0 = await H.page.evaluate(() => SF.UI.net.view.preview.deal);
  const clicked = await click(H, '[data-act="lobby-redeal"]');
  const dealtH = await until(H, (old) => SF.UI.net.view.preview.deal !== old, deal0);
  const deal1 = await H.page.evaluate(() => SF.UI.net.view.preview.deal);
  const dealtG = await until(G, (id) => SF.UI.net.view.preview.deal === id, deal1);
  note('"Deal again" deals a new chart for everyone', clicked && dealtH && dealtG && (await chartOf(H)) === (await chartOf(G)), [clicked, dealtH, dealtG, deal0, deal1].join(' '));

  await click(H, '[data-act="room-copy"]');
  const linked = await until(H, (want) => { const el = document.querySelector('#rc-link'); return (el && el.value === want) || /Link copied/.test(document.querySelector('[data-act="room-copy"]').textContent); }, base + '?room=' + code + '&game=seafarers', 3000);
  note('copy invite link gives seafarers.html?room=CODE&game=seafarers', linked);
  note('lobby at 390x844 has no horizontal overflow', (await overflow(G)) === 0, 'overflow ' + (await overflow(G)));
  await shot(H, 'online-lobby-host-desktop');
  await shot(G, 'online-lobby-guest-phone-dark');

  // ============================================================ start
  await H.page.selectOption('#seat-sel-2', 'bot:hard');
  await H.page.selectOption('#seat-sel-3', 'bot:easy');
  const seated = await until(G, () => { const s = SF.UI.net.view.seats; return s[2].kind === 'bot' && s[2].level === 'hard' && s[3].kind === 'bot' && s[3].level === 'easy' && /Hard bot/.test(document.querySelector('.seats').textContent); });
  const lobbyChart = await H.page.evaluate(() => JSON.stringify(SF.UI.net.view.preview.hexes));
  await click(H, '[data-act="lobby-start"]');
  note('host seats a hard and an easy bot, starts, and both pages reach the board', seated && (await onBoard(H)) && (await onBoard(G)));
  let both = await settled([H, G]);
  note('the public position is identical on both pages, on the chart shown in the lobby', !!both && (await pub(H)) === (await pub(G)) && (await H.page.evaluate(() => JSON.stringify(SF.UI.state.hexes))) === lobbyChart, both ? 'version ' + both[0].v : 'never settled');
  const priv = (who) => who.page.evaluate(() => {
    const st = SF.UI.state, me = SF.UI.me, other = me === 0 ? 1 : 0, o = st.players[other];
    return {
      me, game: SF.UI.net.view.game, own: 'hidden' in st.players[me].hand, otherHidden: o.hand.hidden, otherSum: SF.RES.reduce((n, k) => n + o.hand[k], 0),
      rng: 'rng' in st, seed: 'seed' in st, deck: st.devDeck.every((c) => c === '?'), fog: !st.fog || st.fog.bag.every((c) => c === '?'), cards: o.dev.concat(o.devNew).every((c) => c === '?') && !o.vpCards,
      target: st.target, scenario: st.scenario, bots: st.players.map((p) => p.bot),
    };
  });
  let pH = await priv(H), pG = await priv(G);
  note('each page has its own seat and hand; the other hand is only a count; no rng, seed, deck order, fog bag or rival cards',
    pH.me === 0 && pG.me === 1 && !pH.own && !pG.own && Number.isInteger(pH.otherHidden) && pH.otherSum === 0 && pG.otherSum === 0 &&
    [pH, pG].every((p) => !p.rng && !p.seed && p.deck && p.fog && p.cards && p.game === 'seafarers'), JSON.stringify([pH, pG]));
  note('the scenario, points and bot levels from the lobby are the ones in play', pH.scenario === 'scattered' && pH.target === 12 && pH.bots.join() === ',,hard,easy', JSON.stringify(pH));
  const saves = () => Promise.all([H, G].map((who) => who.page.evaluate(() => { const s = JSON.parse(localStorage.getItem('saltwind.save')); return s && s.seed; })));
  note('the solo games are not overwritten while online', (await saves()).join() === [soloH, soloG].join());

  // ============================================================ setup and play
  let r = await play([H, G], (s) => s.turn >= 1);
  const built = await H.page.evaluate(() => [0, 1, 2, 3].map((p) => { const st = SF.UI.state; return st.buildings.filter((b) => b && b.p === p).length + '/' + (st.roads.filter((x) => x === p).length + st.ships.filter((x) => x === p).length); }).join(' '));
  note('setup: people (through the hint and the board) and paced bots place two settlements and two roads or ships each', r.ok && built === '2/2 2/2 2/2 2/2', r.why || built);
  both = await settled([H, G]);
  pH = await priv(H); pG = await priv(G);
  const [handH, handG] = [await hand(H), await hand(G)];
  note('after setup each page holds real cards and sees the other hand only as hand.hidden', !!both && pH.otherHidden === total(handG) && pG.otherHidden === total(handH) && pH.otherSum === 0 && pG.otherSum === 0,
    'host ' + total(handH) + ' cards, guest ' + total(handG));
  note('the table at 390x844 has no horizontal overflow', (await overflow(G)) === 0);

  // a trade between the two people, and "Ask everyone" (the person first, then each bot in turn)
  let trade = null;
  const tryTrade = async (A) => {
    if (trade) return false;
    const B = A === H ? G : H;
    const a = await snap(A);
    if (!a.mine || a.type !== 'main' || a.dialog || a.busy) return false;
    const [ha, hb, b] = [await hand(A), await hand(B), await snap(B)];
    const kinds = Object.keys(ha);
    const x = kinds.find((k) => ha[k] > 1 && kinds.some((y) => y !== k && hb[y] > 0));
    if (!x) return false;
    const y = kinds.find((k) => k !== x && hb[k] > 0);
    const names = await A.page.evaluate(() => SF.UI.state.players.map((p) => p.name));
    trade = { from: A.label, give: x, get: y };
    await click(A, '#build [data-act="open-trade"]');
    await click(A, '[data-act="trade-tab"][data-tab="rivals"]');
    await click(A, `[data-act="tr-give-add"][data-k="${x}"]`);
    await click(A, `[data-act="tr-want-add"][data-k="${y}"]`);
    await click(A, `[data-act="tr-ask"][data-p="${b.me}"]`);
    trade.waiting = (await until(A, () => !!document.querySelector('.waitline'))) && (await text(A, '.waitline')) === 'Waiting for ' + names[b.me] + ' to answer...'
      && (await A.page.evaluate(() => Array.from(document.querySelectorAll('[data-act="tr-ask"]')).every((el) => el.disabled)));
    trade.offered = (await until(B, () => !!document.querySelector('.dialog [data-act="respond"][data-ok="1"]:not([disabled])'))) && (await text(B, '#dlg-title')) === names[a.me] + ' offers a trade';
    await shot(A, 'online-trade-waiting-' + A.label);
    await shot(B, 'online-trade-offer-' + B.label);
    await click(B, '.dialog [data-act="respond"][data-ok="1"]');
    trade.told = (await until(A, () => !!document.querySelector('.trade-msgs li.yes') && !document.querySelector('.waitline'))) && /accepts\.$/.test(await text(A, '.trade-msgs li.yes'));
    await idle(B);
    await settled([H, G]);
    const [ha2, hb2] = [await hand(A), await hand(B)];
    trade.hands = ha2[x] === ha[x] - 1 && ha2[y] === ha[y] + 1 && hb2[x] === hb[x] + 1 && hb2[y] === hb[y] - 1;
    await click(A, `[data-act="tr-give-add"][data-k="${x}"]`);
    await click(A, `[data-act="tr-want-add"][data-k="${kinds.find((k) => k !== x)}"]`);
    await click(A, '[data-act="tr-ask"][data-p="all"]');
    const q1 = (await until(A, () => !!document.querySelector('.waitline'))) && (await text(A, '.waitline')) === 'Waiting for ' + names[b.me] + ' to answer...';
    const q2 = await until(B, () => !!document.querySelector('.dialog [data-act="respond"][data-ok="0"]'));
    await click(B, '.dialog [data-act="respond"][data-ok="0"]');
    const q3 = await until(A, () => { const t = SF.UI.ui.trade; return !t.waiting && !t.queue && !SF.UI.ui.busy && !document.querySelector('.waitline') && SF.E.decision(SF.UI.state).player === SF.UI.me; });
    const msgs = await A.page.evaluate(() => SF.UI.ui.trade.msgs.map((m) => ({ ok: m.ok, text: m.text.replace(/<[^>]+>/g, '') })));
    trade.queue = q1 && q2 && q3 && msgs[1].text === names[b.me] + ' declines.' && msgs.length >= 3 && (msgs.length === 4 || msgs[msgs.length - 1].ok) && msgs.slice(2).every((m, i) => m.text.indexOf(names[i + 2]) === 0);
    trade.msgs = msgs.map((m) => m.text).join(' ');
    await idle(B);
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
  note('trade between two people: the asker waits, the other gets the offer dialog', !!trade && trade.waiting && trade.offered, trade && trade.from + ' offers 1 ' + trade.give + ' for 1 ' + trade.get);
  note('trade between two people: accepting moves one card each way and the asker is told', !!trade && trade.told && trade.hands);
  note('"Ask everyone" asks the person first and each bot only after the answer before it', !!trade && trade.queue, trade && trade.msgs);
  const masked = await H.page.evaluate(() => {
    const rows = document.querySelectorAll('#standings .prow');
    return { seat: /Bramble/.test(rows[1].textContent) && !/away/.test(rows[1].textContent), bot: /Hard bot/i.test(rows[2].textContent), cards: rows[1].querySelector('.prow-stats span').textContent.trim() === String(SF.UI.state.players[1].hand.hidden) };
  });
  note('the standings show the other person, the bots with their levels and the hidden hand as a count', masked.seat && masked.bot && masked.cards, JSON.stringify(masked));
  await shot(H, 'online-game-host-desktop');
  await shot(G, 'online-game-guest-phone-dark');

  // ============================================================ reload, lost connection, leaving
  r = await quiet([H, G]);
  both = await settled([H, G]);
  const before = { pub: await pub(H), v: both ? both[0].v : -1, hand: JSON.stringify(await hand(H)) };
  await H.page.reload();
  const back = await until(H, () => window.SF && SF.UI.net.on && SF.UI.net.view && SF.UI.net.view.state && !document.querySelector('.dialog'));
  const after = back ? { pub: await pub(H), s: await snap(H), hand: JSON.stringify(await hand(H)) } : null;
  note('reloading the host page resumes the same room at the same position', back && after.s.code === code && after.s.me === 0 && after.s.v === before.v && after.pub === before.pub && after.hand === before.hand && (await text(H, '#btn-online')) === 'Room ' + code,
    back ? 'version ' + before.v + ' -> ' + after.s.v : 'did not resume');

  await G.ctx.setOffline(true);
  const warned = await until(G, () => { const el = document.querySelector('#netnote'); return el && !el.hidden && /Connection lost/.test(el.textContent); }, null, 25000);
  note('a page that loses the server says so and keeps trying', warned && (await G.page.evaluate(() => SF.UI.net.on)));
  r = await play([H], (s) => s.who === 1);
  const away = r.ok && (await until(H, () => /Bramble is away/.test(document.querySelector('#banner').textContent) && !!document.querySelector('#banner [data-act="room-botify"]'), null, 60000));
  note('the host is told an absent player is away and offered a bot for their seat', away, r.why || (await text(H, '#banner .banner-text')));
  await click(H, '#banner [data-act="room-botify"]');
  const taken = await until(H, () => SF.UI.net.view.seats[1].kind === 'bot' && /Medium bot/i.test(document.querySelectorAll('#standings .prow')[1].textContent));
  await G.ctx.setOffline(false);
  const kicked = await until(G, () => !SF.UI.net.on && document.querySelector('#netnote').hidden && /no longer seated/.test(document.querySelector('#toast').textContent), null, 20000);
  const home = await G.page.evaluate(() => ({ seed: SF.UI.state.seed, me: SF.UI.me, room: localStorage.getItem('saltwind.room'), label: document.querySelector('#btn-online').textContent }));
  note('"Let a bot take over" seats a bot; the removed player is told why and is back in their solo game', taken && kicked && home.seed === soloG && home.me === 0 && home.room === null && home.label === 'Play online', JSON.stringify(home));

  // the host opens the seat and the friend rejoins mid-game from the invite link
  await quiet([H]);
  await click(H, '#btn-online');
  await H.page.waitForSelector('#seat-sel-1');
  await H.page.selectOption('#seat-sel-1', 'open');
  const opened = await until(H, () => SF.UI.net.view.seats[1].kind === 'open' && /Open seat/.test(document.querySelector('.seats').textContent));
  await shot(H, 'online-room-dialog-host-desktop');
  await click(H, '.dlg-actions [data-act="close-modal"]');
  await G.page.goto(base + '?room=' + code + '&game=seafarers');
  await G.page.waitForSelector('#on-code');
  const prefilled = await G.page.inputValue('#on-code');
  await G.page.fill('#on-name', 'Bramble');
  await click(G, '[data-act="on-join"]');
  const rejoined = await until(G, () => SF.UI.net.on && SF.UI.net.view && SF.UI.net.view.state && SF.UI.me === 1 && !document.querySelector('#on-code'));
  both = await settled([H, G]);
  note('the host opens the seat; the friend rejoins mid-game from the invite link and takes it', opened && prefilled === code && rejoined && !!both && (await pub(H)) === (await pub(G)), prefilled);

  // the guest leaves mid-game (after a confirmation): a bot takes the seat and the game goes on
  await quiet([G, H]);
  await click(G, '#btn-online');
  await G.page.waitForSelector('.dialog [data-act="room-leave"]');
  await click(G, '.dialog [data-act="room-leave"]');
  const asked = await until(G, () => /Leave the room\?/.test(document.querySelector('#dlg-title').textContent));
  await click(G, '[data-act="confirm-yes"]');
  const left = await until(G, () => !SF.UI.net.on && localStorage.getItem('saltwind.room') === null && SF.UI.state.seed);
  const botNow = await until(H, () => SF.UI.net.view.seats[1].kind === 'bot');
  const t0 = (await snap(H)).turn;
  r = await play([H], (s) => s.turn >= t0 + 2);
  note('the guest leaves after an in-page confirmation; a bot takes the seat and the game keeps moving', asked && left && botNow && r.ok, r.ok ? 'turn ' + t0 + ' -> ' + r.turn : r.why);
  note('back in the solo game after leaving, still saved', (await G.page.evaluate(() => SF.UI.state.seed)) === soloG && (await saves())[1] === soloG);

  // and comes back once more by typing the code
  await quiet([H]);
  await click(H, '#btn-online');
  await H.page.waitForSelector('#seat-sel-1');
  await H.page.selectOption('#seat-sel-1', 'open');
  await until(H, () => SF.UI.net.view.seats[1].kind === 'open');
  await click(H, '.dlg-actions [data-act="close-modal"]');
  await openOnline(G, 'Bramble');
  await G.page.type('#on-code', code.toLowerCase());
  await click(G, '[data-act="on-join"]');
  const again = await until(G, () => SF.UI.net.on && SF.UI.net.view && SF.UI.net.view.state && SF.UI.me === 1);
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
    adds: (() => { const st = SF.UI.state; return SF.E.vp(st, st.winner) >= st.target; })(),
  }))));
  await shot(G, 'online-over-guest-phone-dark');
  note('game over: final scores (hidden point cards turned up) offer "Back to lobby" to the host only and "Leave room" to everyone',
    !r.why && overUi.every((u, i) => /win/.test(u.title || '') && u.leave && u.fresh && u.adds && u.rematch === (i === 0)), r.why || JSON.stringify(overUi));
  await click(H, '.dialog [data-act="room-rematch"]');
  const lobbyAgain = (await Promise.all([H, G].map((who) => until(who, () => SF.UI.net.view && SF.UI.net.view.phase === 'lobby' && !!document.querySelector('#room-code') && !!document.querySelector('#lobby-chart'))))).every(Boolean);
  note('the host\'s "Back to lobby" returns both to the lobby with a fresh chart', lobbyAgain);
  await click(H, '.dialog [data-act="room-leave"]');
  const passed = (await until(G, () => SF.UI.net.view.host === 1 && SF.UI.net.view.seats[0].kind === 'open' && !!document.querySelector('[data-act="lobby-start"]')))
    && (await until(H, () => !SF.UI.net.on && localStorage.getItem('saltwind.room') === null));
  note('when the host leaves the lobby the other person becomes host and can start', passed);
  await shot(G, 'online-lobby-new-host-phone-dark');

  // ============================================================ a six-seat room and the paired turn
  const H6 = await sit('host6', DESK);
  await H6.page.evaluate(() => { SF.UI.settings.players = 6; });
  await openOnline(H6, 'Hana');
  await click(H6, '[data-act="on-create"]');
  await H6.page.waitForSelector('#room-code');
  const code6 = (await text(H6, '#room-code')).trim();
  const lob6 = await H6.page.evaluate(() => ({ seats: document.querySelectorAll('.seat').length, swatches: document.querySelectorAll('.seat.own .swatch').length, players: document.querySelector('#ro-players').value, label: document.querySelector('.lobby-col .dlg-label').textContent, preview: SF.UI.net.view.preview.hexes.length, names: SF.UI.net.view.seats.map((x) => x.name).join(',') }));
  note('a room created with 6 players seats six, offers every colour, shows the 5-6 chart and says "of 6"', lob6.seats === 6 && lob6.swatches === 8 && lob6.players === '6' && /of 6/.test(lob6.label) && lob6.preview > 80 && lob6.names.split(",").length === 6, JSON.stringify(lob6));
  const G6 = await sit('guest6', PHONE, base + '?room=' + code6 + '&game=seafarers', 'dark');
  await G6.page.waitForSelector('#on-code');
  await G6.page.fill('#on-name', 'Bram');
  await click(G6, '[data-act="on-join"]');
  await G6.page.waitForSelector('#room-code');
  await until(H6, () => /Bram/.test(document.querySelector('.seats').textContent));
  // the host trims to five, then back to six: seats follow and the chart is dealt again
  const deal6 = await H6.page.evaluate(() => SF.UI.net.view.preview.deal);
  await H6.page.selectOption('#ro-players', '5');
  const five = await until(G6, () => SF.UI.net.view.seats.length === 5 && document.querySelectorAll('.seat').length === 5 && document.querySelector('#ro-players').value === '5' && document.querySelector('#ro-players').disabled);
  await H6.page.selectOption('#ro-players', '6');
  const six = await until(G6, () => SF.UI.net.view.seats.length === 6 && document.querySelectorAll('.seat').length === 6);
  await until(H6, () => SF.UI.net.view.seats.length === 6);
  note('the host switches between 5 and 6 players: both lobbies follow, the guest read-only', five && six && (await H6.page.evaluate((d) => SF.UI.net.view.preview.deal !== d, deal6)), '');
  note('the six-seat lobby at 390x844 has no horizontal overflow', (await overflow(G6)) === 0, 'overflow ' + (await overflow(G6)));
  await shot(G6, 'online6-lobby-guest-phone-dark');
  await shot(H6, 'online6-lobby-host-desktop');
  await H6.page.selectOption('#sel-speed', 'instant');
  // the seating is drawn at the start: MOVED6 moves both people and every bot
  const drawNote6 = [await text(H6, '#lobby-order'), await text(G6, '#lobby-order')];
  note('the lobby tells everyone that the turn order is drawn at random at the start', drawNote6.every((t) => /turn order is drawn at random/.test(t || '')), String(drawNote6[1]));
  const LOBBY6 = ['Hana', 'Bram', 'Tobin', 'Greer', 'Pike', 'Isla'];
  const lobbyHues6 = await H6.page.evaluate(() => SF.UI.net.view.seats.map((s) => s.color));
  const TABLE6 = MOVED6.map((i) => LOBBY6[i]).join(), HUES6 = MOVED6.map((i) => lobbyHues6[i]).join();
  const SEAT_H6 = MOVED6.indexOf(0), SEAT_G6 = MOVED6.indexOf(1);
  seating.order = () => MOVED6.slice();
  await click(H6, '[data-act="lobby-start"]');
  const started6 = (await onBoard(H6)) && (await onBoard(G6));
  note('the 6-player game starts and both pages reach the 5-6 board', started6 && (await H6.page.evaluate(() => SF.UI.state.paired && SF.UI.state.players.length === 6)));
  seating.order = asJoined;
  // each page, from what it shows and holds: its seat, the names and colours round the table, its own hand, the seat it would ask for after a reload
  const drawn6 = await Promise.all([H6, G6].map((who) => who.page.evaluate(() => {
    const U = SF.UI, v = U.net.view, st = U.state, me = U.me;
    return {
      me, you: v.you, host: v.host, name: st.players[me].name,
      table: st.players.map((p) => p.name).join(), hues: st.players.map((p) => p.color).join(), seats: v.seats.map((s) => s.name).join(), seatHues: v.seats.map((s) => s.color).join(),
      rows: Array.from(document.querySelectorAll('#standings .pname')).map((e) => e.textContent).join(),
      own: !('hidden' in st.players[me].hand), others: st.players.every((p, i) => i === me || Number.isInteger(p.hand.hidden)),
      kept: JSON.parse(localStorage.getItem('saltwind.room')).seat,
    };
  })));
  note('the start draws the seating: both pages find themselves in their new seats, under their own names and colours, holding their own hands',
    started6 && drawn6[0].me === SEAT_H6 && drawn6[1].me === SEAT_G6 && drawn6[0].name === LOBBY6[0] && drawn6[1].name === LOBBY6[1]
      && drawn6.every((d) => d.you === d.me && d.kept === d.me && d.host === SEAT_H6 && d.table === TABLE6 && d.seats === TABLE6 && d.hues === HUES6 && d.seatHues === HUES6 && d.rows === TABLE6 && d.own && d.others),
    JSON.stringify(drawn6));
  let both6 = await settled([H6, G6]);
  note('the public position of the six-seat game is identical on both pages', !!both6 && (await pub(H6)) === (await pub(G6)));
  // play until one of the two people is player 2, then look at both pages
  const p2Person = (who) => who.page.evaluate(() => { const st = SF.UI.state, v = SF.UI.net.view; return st.p2 != null && v.seats[st.p2].kind === 'human' && SF.E.decision(st).type === 'main' && !document.querySelector('.dialog'); });
  let r6 = await play([H6, G6], async () => (await p2Person(H6)) || (await p2Person(G6)));
  both6 = await settled([H6, G6]);
  const p2info = async (who) => who.page.evaluate(() => { const st = SF.UI.state, me = SF.UI.me; return {
    me, p2: st.p2, cur: st.cur, mine: st.p2 === me, banner: document.querySelector('#banner').textContent, marks: Array.from(document.querySelectorAll('#standings .pairno')).map((e) => e.textContent + (e.classList.contains('now') ? '*' : '')).join(','),
    log: st.log.slice(-6).some((e) => e.kind === 'pair'), rows: document.querySelectorAll('#standings .prow').length,
    end: (document.querySelector('#build [data-act="end"]') || {}).textContent, tradeOff: !!document.querySelector('#banner [data-act="roll"]'),
  }; });
  const [iH, iG] = [await p2info(H6), await p2info(G6)];
  const person = iH.mine ? H6 : G6, other = iH.mine ? G6 : H6, [iP, iO] = iH.mine ? [iH, iG] : [iG, iH];
  note('on a paired turn both pages show player 2 acting: the banner, the 1 and 2 marks, the log and six standing rows',
    r6.ok && !!both6 && iH.p2 === iG.p2 && iP.mine && iP.end === 'End my part' && /second player|part/i.test(iP.banner) && /second part/.test(iO.banner) && /1/.test(iH.marks) && /2\*/.test(iH.marks) && iH.log && iG.log && iH.rows === 6 && iG.rows === 6, r6.why || JSON.stringify([iP, iO]).slice(0, 500));
  await shot(person, 'online6-player2-' + person.label);
  await shot(other, 'online6-watching-' + other.label);
  // as player 2 the person trades with the supply only and builds or buys through the board and buttons
  await click(person, '#build [data-act="open-trade"]');
  const lockedTab = await person.page.evaluate(() => { const b = document.querySelector('[data-act="trade-tab"][data-tab="rivals"]'); return b && /supply only/.test(b.dataset.why || ''); });
  await click(person, '.dialog [data-act="close-modal"]');
  const hintOk = (await click(person, '#build [data-act="hint"]')) && (await until(person, () => !!document.querySelector('.hintbox')));
  note('the person who is player 2 online has the rival-trade tab greyed out and gets a hint from the server', lockedTab && hintOk);
  const turnBefore = (await snap(person)).turn;
  r6 = await play([H6, G6], (s) => s.turn >= turnBefore + 2);
  both6 = await settled([H6, G6]);
  note('both people play on through further paired turns (hints, bots on ticks) and stay in step', r6.ok && !!both6 && (await pub(H6)) === (await pub(G6)) && !errors.length, r6.why || ('turn ' + r6.turn));
  // The table can have stopped on a question for one of them (a bot's trade offer, a discard). Its
  // dialog would cover the page for what follows, so they answer until none is open.
  for (let i = 0; i < 24; i++) {
    const asked = [];
    for (const who of [H6, G6]) if (await who.page.evaluate(() => !!document.querySelector('.dialog'))) asked.push(who);
    if (!asked.length) break;
    for (const who of asked) await move(who);
    await settled([H6, G6]);
  }
  // a reload in the middle keeps the seat
  await G6.page.reload();
  const back6 = await until(G6, () => window.SF && SF.UI.net.on && SF.UI.net.view && SF.UI.net.view.state && !document.querySelector('.dialog'));
  note('reloading a page in a six-seat room resumes its seat (the one the draw gave it)', back6 && (await G6.page.evaluate(() => SF.UI.me)) === SEAT_G6 && (await overflow(G6)) === 0, 'seat ' + SEAT_G6);
  await click(G6, '#btn-online');
  await G6.page.waitForSelector('.dialog [data-act="room-leave"]');
  await shot(G6, 'online6-room-dialog-phone-dark');
  await click(G6, '.dialog [data-act="room-leave"]');
  await click(G6, '[data-act="confirm-yes"]');
  // (a bot now plays for the guest and may ask the host something first: the host answers, then opens the room dialog)
  for (let i = 0; i < 24 && !(await has(H6, '.dialog [data-act="room-leave"]')); i++) {
    if (await H6.page.evaluate(() => !!document.querySelector('.dialog'))) await move(H6);
    else await click(H6, '#btn-online');
    await sleep(150);
  }
  await H6.page.waitForSelector('.dialog [data-act="room-leave"]');
  await click(H6, '.dialog [data-act="room-leave"]');
  await click(H6, '[data-act="confirm-yes"]');
  await H6.ctx.close();
  await G6.ctx.close();

  // ============================================================ an eight-seat room (this site's own 7-8 box)
  const H8 = await sit('host8', DESK);
  await H8.page.evaluate(() => { SF.UI.settings.players = 8; });
  await openOnline(H8, 'Hana');
  await click(H8, '[data-act="on-create"]');
  await H8.page.waitForSelector('#room-code');
  const code8 = (await text(H8, '#room-code')).trim();
  const lob8 = await H8.page.evaluate(() => ({
    seats: document.querySelectorAll('.seat').length, swatches: document.querySelectorAll('.seat.own .swatch').length, players: document.querySelector('#ro-players').value,
    choices: Array.from(document.querySelectorAll('#ro-players option')).map((o) => o.value).join(), label: document.querySelector('.lobby-col .dlg-label').textContent,
    preview: SF.UI.net.view.preview.hexes.length, home: SF.UI.net.view.preview.islands.filter((I) => I.home).map((I) => I.hexes.length).join(), names: SF.UI.net.view.seats.map((x) => x.name).join(','),
    line: (document.querySelector('.ng-big') || {}).textContent,
  }));
  note('a room created with 8 players seats eight, offers eight colours and 4 to 8 players, shows the 7-8 chart and says "of 8"',
    lob8.seats === 8 && lob8.swatches === 8 && lob8.players === '8' && lob8.choices === '4,5,6,7,8' && /of 8/.test(lob8.label) && lob8.preview > 120 && lob8.home === '44'
      && lob8.names.split(',').length === 8 && lob8.names.startsWith('Hana,') && /four seats on/.test(lob8.line || ''), JSON.stringify(lob8));
  const G8 = await sit('guest8', PHONE, base + '?room=' + code8 + '&game=seafarers', 'dark');
  await G8.page.waitForSelector('#on-code');
  await G8.page.fill('#on-name', 'Bram');
  await click(G8, '[data-act="on-join"]');
  await G8.page.waitForSelector('#room-code');
  await until(H8, () => /Bram/.test(document.querySelector('.seats').textContent));
  // the host goes down to seven and back up to eight: seats follow, the chart is dealt again
  await H8.page.selectOption('#ro-players', '7');
  const seven = await until(G8, () => SF.UI.net.view.seats.length === 7 && document.querySelectorAll('.seat').length === 7 && document.querySelector('#ro-players').value === '7');
  await H8.page.selectOption('#ro-players', '8');
  const eight = await until(G8, () => SF.UI.net.view.seats.length === 8 && document.querySelectorAll('.seat').length === 8);
  await until(H8, () => SF.UI.net.view.seats.length === 8);
  note('the host switches between 7 and 8 players: both lobbies follow', seven && eight);
  note('the eight-seat lobby at 390x844 has no horizontal overflow', (await overflow(G8)) === 0, 'overflow ' + (await overflow(G8)));
  await shot(G8, 'online8-lobby-guest-phone-dark');
  await shot(H8, 'online8-lobby-host-desktop');
  await H8.page.selectOption('#sel-speed', 'instant');
  const MOVED8 = [3, 2, 7, 0, 6, 1, 5, 4]; // the host ends in seat 3, the guest in seat 5
  const SEAT_H8 = MOVED8.indexOf(0), SEAT_G8 = MOVED8.indexOf(1);
  seating.order = () => MOVED8.slice();
  await click(H8, '[data-act="lobby-start"]');
  const started8 = (await onBoard(H8)) && (await onBoard(G8));
  const st8 = await H8.page.evaluate(() => ({ n: SF.UI.state.players.length, paired: SF.UI.state.paired, huge: SF.UI.state.huge, me: SF.UI.me, deck: SF.UI.state.devDeck.length, colors: new Set(SF.UI.state.players.map((p) => p.color)).size }));
  note('the 8-player game starts, both pages reach the 7-8 chart in the seats the draw gave them', started8 && st8.n === 8 && st8.paired && st8.huge && st8.me === SEAT_H8 && st8.colors === 8
    && (await G8.page.evaluate(() => SF.UI.me)) === SEAT_G8, JSON.stringify(st8));
  seating.order = asJoined;
  let r8 = await play([H8, G8], async () => (await p2Person(H8)) || (await p2Person(G8)));
  const both8 = await settled([H8, G8]);
  const [jH, jG] = [await p2info(H8), await p2info(G8)];
  const [jP, jO] = jH.mine ? [jH, jG] : [jG, jH];
  note('on a paired turn of eight both pages show player 2, four seats on from player 1, with eight standing rows',
    r8.ok && !!both8 && jH.p2 === jG.p2 && jP.mine && jP.p2 === (jP.cur + 4) % 8 && jP.end === 'End my part' && /second part/.test(jO.banner) && /2\*/.test(jH.marks) && jH.rows === 8 && jG.rows === 8,
    r8.why || JSON.stringify([jP, jO]).slice(0, 500));
  const turn8 = (await snap(H8)).turn;
  r8 = await play([H8, G8], (s) => s.turn >= turn8 + 2);
  note('both people play on through further turns of eight and stay in step; the phone page does not overflow',
    r8.ok && !!(await settled([H8, G8])) && (await pub(H8)) === (await pub(G8)) && (await overflow(G8)) === 0 && !errors.length, r8.why || ('turn ' + r8.turn));
  await shot(G8, 'online8-table-phone-dark');
  await H8.ctx.close();
  await G8.ctx.close();

  // ============================================================ the wrong game's page
  // a Cities & Knights page given a Saltwind Isles code sends the player on, code and name filled in
  const C = await (async () => {
    const ctx = await browser.newContext({ viewport: DESK });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('cities: PAGEERROR ' + e.message));
    await page.goto(origin + '/cities.html');
    await page.waitForFunction(() => window.BH && BH.UI && BH.UI.state);
    return { ctx, page, label: 'cities' };
  })();
  await C.page.click('.dlg-actions [data-act="open-online"]');
  await C.page.fill('#on-name', 'Cyd');
  await C.page.fill('#on-code', code);
  await C.page.click('[data-act="on-join"]');
  const sent = await until(C, () => /seafarers\.html/.test(location.pathname) && window.SF && SF.UI && !!document.querySelector('#on-code'), null, 10000);
  const form = sent ? { code: await C.page.inputValue('#on-code'), name: await C.page.inputValue('#on-name') } : null;
  note('a Saltwind Isles code typed on the Cities & Knights page opens it on the Saltwind Isles page, code and name filled in', sent && form.code === code && form.name === 'Cyd', JSON.stringify(form));
  // and the other way round
  const ck = await handle({ op: 'create', name: 'Kit' }, store);
  await C.page.fill('#on-code', ck.json.code);
  await C.page.click('[data-act="on-join"]');
  const sentBack = await until(C, () => /cities\.html/.test(location.pathname) && window.BH && BH.UI && !!document.querySelector('#on-code'), null, 10000);
  const formBack = sentBack ? { code: await C.page.inputValue('#on-code'), name: await C.page.inputValue('#on-name') } : null;
  note('a Cities & Knights code typed on the Saltwind Isles page goes back the other way', sentBack && formBack.code === ck.json.code && formBack.name === 'Cyd', JSON.stringify(formBack));
  await C.page.goto(origin + '/?room=' + ck.json.code);
  const plain = await until(C, () => /cities\.html/.test(location.pathname) && window.BH && BH.UI && !!document.querySelector('#on-code'), null, 10000);
  note('an invite through the menu without game=seafarers still goes to Cities & Knights', plain);
  await C.ctx.close();

  // ============================================================ no server, no online play
  const artifact = fs.readFileSync(path.join(__dirname, '..', '..', 'dist', 'seafarers-artifact.html'), 'utf8');
  const page = fs.readFileSync(path.join(__dirname, '..', '..', 'seafarers.html'), 'utf8');
  const flagAt = artifact.indexOf('window.BH_NO_ONLINE = true'), codeAt = artifact.indexOf('// ---- src/sf/core/topology.js');
  const offCtx = await browser.newContext({ viewport: DESK });
  await offCtx.addInitScript(() => { window.BH_NO_ONLINE = true; });
  const off = await offCtx.newPage();
  off.on('pageerror', (e) => errors.push('off: PAGEERROR ' + e.message));
  await off.goto(base + '?room=ABCDE');
  await off.waitForFunction(() => window.SF && SF.UI && SF.UI.state);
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
