// Corsair Reach online play, end to end: real browser pages against the local room server
// (server/dev.js), every move made through the UI. Two people and two bots share one room: the
// lobby with its live chart, setup and several turns, a trade between the two people, movement-phase
// actions (sailing a ship, the fish roll), the hint, privacy of what reaches each page, a reload, a lost
// connection, leaving and rejoining, a whole game to the end and the rematch. Then the routes between
// the games: invites through the main menu, and a code typed into the wrong game's page.
// Each page is its own browser context, so each has its own storage and its own seat.
// Usage: node test/ep/online.js        (SHOT_DIR=some/dir also saves screenshots along the way)
//        FULL_MS=ms caps the time spent playing the whole game out (default 240000); after that the
//        game is ended through the store so the game-over flow is still checked.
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
const FULL_MS = parseInt(process.env.FULL_MS || '240000', 10);
// SLOW=n stretches the click timeouts n times, for a machine busy with other work
const SLOW = Math.max(1, parseFloat(process.env.SLOW || '1') || 1);
const DESK = { width: 1360, height: 900 };
const PHONE = { width: 390, height: 844 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const server = await start(0);
  const origin = 'http://127.0.0.1:' + server.address().port;
  const base = origin + '/explorers.html';
  const browser = await chromium.launch();
  const errors = [];
  const results = [];
  const leaks = [];
  const note = (name, ok, extra) => { results.push({ name, ok: !!ok }); console.log((ok ? '  ok  ' : 'FAIL  ') + name + (extra ? '  (' + extra + ')' : '')); };
  const gaps = [];
  // a check that depends on another game's page (not this game's sources): reported, never failed
  const gap = (name, ok, extra) => { if (ok) note(name, true, extra); else { gaps.push(name); console.log(' gap  ' + name + (extra ? '  (' + extra + ')' : '')); } };

  // every answer from the room server to a Corsair Reach page: nothing secret may be in it
  function inspect(label, j) {
    if (!j || typeof j !== 'object') return;
    const view = j.view;
    const all = JSON.stringify(j);
    if (/"(seed|rng)":/.test(all)) leaks.push(label + ': seed or dice generator');
    if (/"(tiles|discs)":\[/.test(all)) leaks.push(label + ': a region bag');
    if (!view) return;
    const vj = JSON.stringify(view);
    if (/"token"/.test(vj)) leaks.push(label + ': a seat token inside a view');
    const st = view.state;
    if (st) {
      st.players.forEach((p, q) => {
        if (q === view.you) { if ('hidden' in p.hand) leaks.push(label + ': own hand hidden'); return; }
        const shown = ['wood', 'brick', 'wool', 'wheat', 'ore'].reduce((n, k) => n + (p.hand[k] || 0), 0);
        if (shown || !Number.isInteger(p.hand.hidden)) leaks.push(label + ': a rival hand in a view');
      });
      if (st.hexes.some((h) => h.hidden && (h.terrain != null || h.num))) leaks.push(label + ': an unexplored hex shows what it holds');
      if ((st.log || []).some((en) => en.secret)) leaks.push(label + ': private log lines of others');
      if (typeof st.bags.parrot.tiles !== 'number' || typeof st.bags.lairs !== 'number') leaks.push(label + ': bags are not counts');
    }
    if (view.preview && ('bags' in view.preview || view.preview.hexes.some((h) => h.hidden && (h.terrain != null || h.num)))) leaks.push(label + ': the lobby chart says too much');
  }

  // ------------------------------------------------------------ helpers
  // a person at their own browser
  async function sit(label, viewport, url, scheme) {
    const ctx = await browser.newContext({ viewport: viewport || DESK, colorScheme: scheme || 'light', deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(label + ': PAGEERROR ' + e.message + '\n' + (e.stack || '')));
    // a refused request (wrong code, full room) is logged by the browser itself: that is not a page error
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(label + ': ' + m.text()); });
    const who = { ctx, page, label, ops: {}, acts: {}, answers: 0 };
    page.on('request', (req) => {
      if (!/\/api\/room$/.test(req.url())) return;
      let b = null;
      try { b = req.postDataJSON(); } catch (e) { b = null; }
      if (!b || !b.op) return;
      who.ops[b.op] = (who.ops[b.op] || 0) + 1;
      if (b.game !== 'explorers' && /explorers/.test(page.url())) who.ops.untagged = (who.ops.untagged || 0) + 1;
      if (b.op === 'act' && b.action) { const t = b.action.type || b.action.t; who.acts[t] = (who.acts[t] || 0) + 1; }
    });
    page.on('response', async (res) => {
      if (!/\/api\/room$/.test(res.url()) || !/explorers/.test(page.url())) return;
      try { inspect(label, await res.json()); who.answers++; } catch (e) { /* page went away */ }
    });
    await page.goto(url || base);
    await page.waitForFunction(() => window.EP && EP.UI && EP.UI.state);
    return who;
  }
  const shot = async (who, name, full) => { if (SHOTS) await who.page.screenshot({ path: path.join(SHOTS, 'net-' + name + '.png'), fullPage: !!full }); };
  const click = async (who, sel, ms) => { try { await who.page.click(sel, { timeout: (ms || 1500) * SLOW }); return true; } catch (e) { return false; } };
  const has = (who, sel) => who.page.evaluate((s) => Array.from(document.querySelectorAll(s)).some((el) => !el.disabled && !el.dataset.why && el.getClientRects().length > 0), sel);
  const idle = (who) => who.page.waitForFunction(() => !EP.UI.ui.busy, null, { timeout: 15000 });
  const until = async (who, fn, arg, ms) => { try { await who.page.waitForFunction(fn, arg, { timeout: (ms || 8000) * SLOW }); return true; } catch (e) { return false; } };
  const text = (who, sel) => who.page.evaluate((s) => { const el = document.querySelector(s); return el ? el.textContent : null; }, sel);
  const overflow = (who) => who.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const snap = (who) => who.page.evaluate(() => {
    const U = EP.UI, net = U.net, st = U.state;
    const d = U.decision();
    return {
      on: net.on, code: net.code, v: net.v, phase: net.view ? net.view.phase : null, me: U.me,
      type: d.type, who: d.player, mine: d.player === U.me && st.phase !== 'over', turn: st.turn, over: st.phase === 'over',
      busy: U.ui.busy, dialog: !!document.querySelector('.dialog'), modal: U.ui.modal && U.ui.modal.type,
      human: net.view && net.view.state && d.player >= 0 ? net.view.seats[d.player].kind === 'human' : !net.on,
      pieces: st.buildings.filter(Boolean).length + st.roads.filter((r) => r != null).length + st.ships.length,
    };
  });
  // the public position, as this page sees it
  const pub = (who) => who.page.evaluate(() => { const st = EP.UI.state; return JSON.stringify({ buildings: st.buildings, roads: st.roads, ships: st.ships, pirate: st.pirate, hexes: st.hexes, missions: st.missions, turn: st.turn }); });
  const RESK = ['wood', 'brick', 'wool', 'wheat', 'ore'];
  const hand = (who) => who.page.evaluate(() => { const h = Object.assign({}, EP.UI.state.players[EP.UI.me].hand); delete h.hidden; return h; });
  const total = (h) => Object.keys(h).reduce((n, k) => n + h[k], 0);
  // wait until the table is waiting for a person and every page holds the same version of it
  async function settled(people, ms) {
    const end = Date.now() + (ms || 15000) * SLOW;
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
    for (let i = 0; i < 5 && !(await has(who, '#on-name')); i++) { // a click can time out on a busy machine: try again
      if (await has(who, '.dlg-actions [data-act="open-online"]')) await click(who, '.dlg-actions [data-act="open-online"]');
      else await click(who, '#btn-online');
    }
    await who.page.waitForSelector('#on-name');
    if (name) await who.page.fill('#on-name', name);
  }

  // One step of play by this page, the way a person would do it: when it is this page's decision,
  // ask for a Hint (the server answers it) and press "Do it". If the hint has nothing to press (or
  // its move was just refused), use the dialog's own buttons, the banner or the board.
  const OWN = ['submit-discard', 'steal', 'respond', 'pick-add', 'choose', 'roll', 'end'];
  async function move(who) {
    const s = await snap(who);
    if (s.busy || s.over || (s.on && s.phase !== 'playing')) return null;
    if (s.modal === 'report') { await click(who, '.dialog [data-act="close-modal"]'); return 'report'; } // a lair fell: read and carry on
    if (!s.mine) return null;
    if (who.refusedAt !== s.v) {
      if (!(await has(who, '[data-act="hint-do"]'))) {
        const asked = (await has(who, '.dialog [data-act="hint"]')) ? await click(who, '.dialog [data-act="hint"]') : await click(who, '#build [data-act="hint"]');
        if (asked) await idle(who);
      }
      if (await has(who, '[data-act="hint-do"]')) {
        if (await click(who, '[data-act="hint-do"]')) {
          await idle(who);
          const after = await snap(who);
          // the move did not go through and nothing is out (an offer waits for its answer): do something else here
          if (after.v === s.v && !(await who.page.evaluate(() => !!(EP.UI.ui.trade && EP.UI.ui.trade.waiting)))) who.refusedAt = s.v;
          return 'hint';
        }
        return null;
      }
    }
    for (const act of OWN) {
      const sel = `.dialog [data-act="${act}"]:not([disabled]), #banner [data-act="${act}"]:not([disabled])`;
      if ((await has(who, sel)) && (await click(who, sel))) { await idle(who); return act; }
    }
    if ((await has(who, '#board .tgt')) && (await click(who, '#board .tgt'))) { await idle(who); return 'board'; }
    return null;
  }
  // everyone plays until `done(snapshot of the first page)`; fails if the turn number (during
  // setup, the count of pieces) stops advancing for 30 s
  async function play(people, done, before, capMs) {
    let mark = '', at = Date.now();
    const t0 = Date.now();
    for (;;) {
      const s = await snap(people[0]);
      const now = s.turn + ':' + (s.turn ? '' : s.pieces);
      if (await done(s)) return { ok: true, turn: s.turn };
      if (capMs && Date.now() - t0 > capMs) return { ok: false, cap: true, turn: s.turn, why: 'time cap at turn ' + s.turn };
      if (now !== mark) { mark = now; at = Date.now(); }
      else if (Date.now() - at > 30000) return { ok: false, why: 'stuck at turn ' + s.turn + ' on ' + s.type + ' by seat ' + s.who + (s.over ? ' (game over)' : '') };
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
  const onBoard = async (who) => until(who, () => EP.UI.net.view && EP.UI.net.view.phase === 'playing' && !document.querySelector('#room-code') && document.querySelectorAll('#board .hex, #board polygon').length > 10);

  // ============================================================ the lobby
  const H = await sit('host', DESK);
  const soloH = await H.page.evaluate(() => EP.UI.state.seed);
  const welcome = await H.page.evaluate(() => /Welcome/.test(document.querySelector('#dlg-title').textContent) && !!document.querySelector('.dlg-actions [data-act="open-online"]') && !document.querySelector('#btn-online').hidden);
  await openOnline(H, 'Hana');
  await shot(H, 'play-online-desktop');
  await click(H, '[data-act="on-create"]');
  await H.page.waitForSelector('#room-code');
  const code = (await text(H, '#room-code')).trim();
  const lobby0 = await H.page.evaluate(() => ({
    game: EP.UI.net.view.game, chart: document.querySelectorAll('#lobby-chart .hex, #lobby-chart polygon').length, target: document.querySelector('#ro-target').value,
    opts: EP.UI.net.view.opts, stored: JSON.parse(localStorage.getItem('corsair.room') || 'null'),
  }));
  note('the welcome dialog offers online play; the host creates an explorers room with the real chart in the lobby',
    welcome && /^[A-Z0-9]{5}$/.test(code) && (await text(H, '#btn-online')) === 'Room ' + code && lobby0.game === 'explorers' && lobby0.chart > 20 && lobby0.target === '17' && lobby0.stored && lobby0.stored.code === code,
    code + ' ' + JSON.stringify(lobby0));

  // the guest follows an invite link that goes through the main menu
  const G = await sit('guest', PHONE, origin + '/?room=' + code + '&game=explorers', 'dark');
  await G.page.waitForSelector('#on-code');
  const via = { url: G.page.url(), code: await G.page.inputValue('#on-code'), title: await text(G, '#dlg-title') };
  const soloG = await G.page.evaluate(() => EP.UI.state.seed);
  note('an invite link through the main menu (?room=CODE&game=explorers) opens Corsair Reach with the join form filled in',
    /\/explorers\.html/.test(via.url) && via.code === code && via.title === 'Play online', JSON.stringify(via));
  await G.page.fill('#on-name', 'Bram');
  await click(G, '[data-act="on-join"]');
  await G.page.waitForSelector('#room-code');
  const namesOn = (who) => who.page.evaluate(() => Array.from(document.querySelectorAll('.seat')).map((li) => { const i = li.querySelector('input'); return i ? i.value : li.querySelector('.seat-name').textContent; }).join('|'));
  const seesBoth = (await until(H, () => /Bram/.test(document.querySelector('.seats').textContent))) && /Hana/.test(await text(G, '.seats'));
  note('the lobby on both pages shows both names, live; the address loses its query', seesBoth && !/room=/.test(G.page.url()), (await namesOn(H)) + ' / ' + (await namesOn(G)));

  await G.page.fill('#lb-name', 'Bramble');
  await G.page.press('#lb-name', 'Enter');
  await click(G, '[data-act="lobby-color"][data-c="onyx"]');
  const renamed = await until(H, () => { const s = EP.UI.net.view.seats[1]; return s.name === 'Bramble' && s.color === 'onyx' && /Bramble/.test(document.querySelector('.seats').textContent); });
  note('renaming and picking a colour reach the other page', renamed);

  // the host changes the island options and the points; the chart follows, the same on both pages
  const chartOf = (who) => who.page.evaluate(() => { const el = document.querySelector('#lobby-chart'); return el ? el.innerHTML.length + ':' + EP.UI.net.view.preview.deal : ''; });
  const deal0 = await H.page.evaluate(() => EP.UI.net.view.preview.deal);
  await H.page.click('#ro-shuffleNumbers');
  await H.page.selectOption('#ro-target', '12');
  const optsSeen = await until(G, () => {
    const a = document.querySelector('#ro-shuffleNumbers'), b = document.querySelector('#ro-target');
    return a && a.checked && a.disabled && b.value === '12' && b.disabled && EP.UI.net.view.opts.shuffleNumbers === true && EP.UI.net.view.opts.target === 12;
  });
  const newDeal = await until(H, (old) => EP.UI.net.view.preview.deal !== old, deal0);
  await until(G, () => EP.UI.net.view.opts.target === 12);
  await sleep(300);
  const [chart2H, chart2G] = [await chartOf(H), await chartOf(G)];
  note('host shuffles the numbers and sets 12 points; the guest sees them, read-only, with the new chart',
    optsSeen && newDeal && chart2H === chart2G && !(await has(G, '[data-act="lobby-start"]')) && !(await has(G, '[data-act="lobby-redeal"]')), chart2H + ' / ' + chart2G);
  const deal1 = await H.page.evaluate(() => EP.UI.net.view.preview.deal);
  const clicked = await click(H, '[data-act="lobby-redeal"]');
  const dealtH = await until(H, (old) => EP.UI.net.view.preview.deal !== old, deal1);
  const deal2 = await H.page.evaluate(() => EP.UI.net.view.preview.deal);
  const dealtG = await until(G, (id) => EP.UI.net.view.preview.deal === id && document.querySelector('#lobby-chart').innerHTML.length > 1000, deal2);
  note('"Deal again" deals a new chart for everyone, drawn on both pages', clicked && dealtH && dealtG && (await chartOf(H)) === (await chartOf(G)), [clicked, dealtH, dealtG, deal1, deal2].join(' '));

  await click(H, '[data-act="room-copy"]');
  const linked = await until(H, (want) => { const el = document.querySelector('#rc-link'); return (el && el.value === want) || /Link copied/.test(document.querySelector('[data-act="room-copy"]').textContent); }, base + '?room=' + code + '&game=explorers', 3000);
  note('copy invite link gives explorers.html?room=CODE&game=explorers', linked);
  note('lobby at 390x844 has no horizontal overflow', (await overflow(G)) === 0, 'overflow ' + (await overflow(G)));
  await shot(H, 'lobby-host-desktop');
  await shot(G, 'lobby-guest-phone-dark');

  // ============================================================ start
  await H.page.selectOption('#seat-sel-2', 'bot:hard');
  await H.page.selectOption('#seat-sel-3', 'bot:medium');
  const seated = await until(G, () => { const s = EP.UI.net.view.seats; return s[2].kind === 'bot' && s[2].level === 'hard' && s[3].kind === 'bot' && s[3].level === 'medium' && /Hard bot/.test(document.querySelector('.seats').textContent); });
  const lobbyChart = await H.page.evaluate(() => JSON.stringify(EP.UI.net.view.preview.hexes));
  await click(H, '[data-act="lobby-start"]');
  note('host seats a hard and a medium bot, starts, and both pages reach the board', seated && (await onBoard(H)) && (await onBoard(G)));
  let both = await settled([H, G]);
  note('the public position is identical on both pages, on the chart shown in the lobby',
    !!both && (await pub(H)) === (await pub(G)) && (await H.page.evaluate(() => JSON.stringify(EP.UI.state.hexes))) === lobbyChart, both ? 'version ' + both[0].v : 'never settled');
  const priv = (who) => who.page.evaluate(() => {
    const st = EP.UI.state, me = EP.UI.me, other = me === 0 ? 1 : 0, o = st.players[other];
    return {
      me, game: EP.UI.net.view.game, own: 'hidden' in st.players[me].hand, otherHidden: o.hand.hidden, otherSum: EP.RES.reduce((n, k) => n + o.hand[k], 0),
      rng: 'rng' in st, seed: 'seed' in st, bags: typeof st.bags.parrot.tiles === 'number' && typeof st.bags.goose.discs === 'number' && typeof st.bags.lairs === 'number',
      unknown: st.hexes.filter((h) => h.hidden).length, unknownBare: st.hexes.every((h) => !h.hidden || (h.terrain == null && !h.num)),
      target: st.target, bots: st.players.map((p) => p.bot), secrets: (st.log || []).some((en) => en.secret),
    };
  });
  let pH = await priv(H), pG = await priv(G);
  note('each page has its own seat and hand; the other hand is only a count; no rng, seed, region bags or private log lines',
    pH.me === 0 && pG.me === 1 && !pH.own && !pG.own && Number.isInteger(pH.otherHidden) && pH.otherSum === 0 && pG.otherSum === 0 &&
    [pH, pG].every((p) => !p.rng && !p.seed && p.bags && p.unknown > 0 && p.unknownBare && !p.secrets && p.game === 'explorers'), JSON.stringify([pH, pG]));
  note('the points and bot levels from the lobby are the ones in play', pH.target === 12 && pH.bots.join() === ',,hard,medium', JSON.stringify(pH));
  const saves = () => Promise.all([H, G].map((who) => who.page.evaluate(() => { const s = JSON.parse(localStorage.getItem('corsair.save')); return s && s.seed; })));
  note('the solo games are not overwritten while online', (await saves()).join() === [soloH, soloG].join());

  // ============================================================ setup and play
  let r = await play([H, G], (s) => s.turn >= 1);
  const built = await H.page.evaluate(() => [0, 1, 2, 3].map((p) => { const st = EP.UI.state; return st.buildings.filter((b) => b && b.p === p).length + '/' + (st.roads.filter((x) => x === p).length) + '/' + st.ships.filter((x) => x.p === p).length; }).join(' '));
  note('setup: people (through the hint and the board) and paced bots place a harbor, a settlement, a road and a ship each', r.ok && built === '2/1/1 2/1/1 2/1/1 2/1/1', r.why || built);
  both = await settled([H, G]);
  pH = await priv(H); pG = await priv(G);
  const [handH, handG] = [await hand(H), await hand(G)];
  note('after setup each page holds real cards and sees the other hand only as hand.hidden', !!both && pH.otherHidden === total(handG) && pG.otherHidden === total(handH) && pH.otherSum === 0 && pG.otherSum === 0,
    'host ' + total(handH) + ' cards, guest ' + total(handG));
  note('the table at 390x844 has no horizontal overflow', (await overflow(G)) === 0);
  await shot(G, 'setup-done-guest-phone-dark');

  // a trade between the two people, and "Ask everyone" (the person first, then each bot in turn)
  let trade = null;
  const tryTrade = async (A) => {
    if (trade) return false;
    const B = A === H ? G : H;
    const a = await snap(A);
    if (!a.mine || a.type !== 'action' || a.dialog || a.busy) return false;
    const [ha, hb, b] = [await hand(A), await hand(B), await snap(B)];
    const x = RESK.find((k) => ha[k] > 1 && RESK.some((y) => y !== k && hb[y] > 0));
    if (!x) return false;
    const y = RESK.find((k) => k !== x && hb[k] > 0);
    const names = await A.page.evaluate(() => EP.UI.state.players.map((p) => p.name));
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
    trade.replied = (B.acts.trade_reply || 0) > 0;
    // "Ask everyone": the other person is asked first (they decline), then each bot in turn
    const x2 = RESK.find((k) => ha2[k] > 0);
    if (x2) {
      await click(A, `[data-act="tr-give-add"][data-k="${x2}"]`);
      await click(A, `[data-act="tr-want-add"][data-k="${RESK.find((k) => k !== x2)}"]`);
      await click(A, '[data-act="tr-ask"][data-p="all"]');
      const order = await A.page.evaluate(() => EP.E.orderFrom(EP.UI.state, EP.UI.me).slice(1));
      const first = order[0];
      // whoever comes first clockwise; if it is a bot it answers inside the request
      let q1 = true, q2 = true;
      if (first === b.me) {
        q1 = (await until(A, () => !!document.querySelector('.waitline'))) && (await text(A, '.waitline')) === 'Waiting for ' + names[b.me] + ' to answer...';
        q2 = await until(B, () => !!document.querySelector('.dialog [data-act="respond"][data-ok="0"]'));
        await click(B, '.dialog [data-act="respond"][data-ok="0"]');
      } else {
        // a bot first: when the queue reaches the person, they decline. The asking stops early if a bot
        // accepts, so wait for whichever comes: the person's dialog, or the asker's round being over
        // (looking at the person's page alone would pass before their offer has arrived)
        const asked = '.dialog [data-act="respond"][data-ok="0"]';
        const over = () => A.page.evaluate(() => { const t = EP.UI.ui.trade; return !!t && !t.waiting && !t.queue && !EP.UI.ui.busy && !document.querySelector('.waitline'); });
        q2 = false;
        for (const end = Date.now() + 10000 * SLOW; Date.now() < end && !q2;) {
          if (await has(B, asked)) { q2 = await click(B, asked); break; }
          if (await over()) q2 = true; else await A.page.waitForTimeout(100);
        }
      }
      const q3 = await until(A, () => { const t = EP.UI.ui.trade; return !t.waiting && !t.queue && !EP.UI.ui.busy && !document.querySelector('.waitline') && EP.E.decision(EP.UI.state).player === EP.UI.me; }, null, 15000);
      const msgs = await A.page.evaluate(() => EP.UI.ui.trade.msgs.map((m) => ({ ok: m.ok, text: m.text.replace(/<[^>]+>/g, '') })));
      trade.queue = q1 && q2 && q3 && msgs.length >= 2 && msgs.slice(1).every((m, i) => m.text.indexOf(names[order[i]]) === 0) && (msgs.length === 4 || msgs[msgs.length - 1].ok);
      trade.msgs = msgs.map((m) => m.text).join(' ');
    } else trade.queue = true;
    await idle(B);
    await click(A, '.dlg-actions [data-act="close-modal"]');
    return true;
  };
  // movement phase through the UI: pick a ship in the fleet panel, sail it along a lane on the board, roll for fish
  let sailed = null, fished = null;
  const trySail = async (A) => {
    if (sailed && fished) return false;
    const a = await snap(A);
    if (!a.mine || a.type !== 'movement' || a.dialog || a.busy) return false;
    const plan = await A.page.evaluate(() => {
      const st = EP.UI.state, E = EP.E;
      for (const s of st.ships.filter((x) => x.p === EP.UI.me && !x.done)) {
        const t = E.shipMoveTargets(st, s.id).find((x) => !x.tribute);
        if (t) return { ship: s.id, e: t.e, from: s.e };
      }
      return null;
    });
    let did = false;
    if (!sailed && plan) {
      const v0 = a.v;
      if (await has(A, `#fleet [data-act="sel-ship"][data-id="${plan.ship}"]`)) await click(A, `#fleet [data-act="sel-ship"][data-id="${plan.ship}"]`);
      else await click(A, `#board [data-ship="${plan.ship}"]`);
      const lane = await until(A, (e) => !!document.querySelector(`#board .tgt[data-e="${e}"]`), plan.e, 3000);
      await shot(A, 'movement-' + A.label);
      if (lane && (await click(A, `#board .tgt[data-e="${plan.e}"]`))) {
        await idle(A);
        const at = await A.page.evaluate((id) => { const s = EP.E.ship(EP.UI.state, id); return s ? s.e : null; }, plan.ship);
        const after = await snap(A);
        sailed = { who: A.label, ok: after.v > v0 && at === plan.e, plan, at };
        did = true;
      }
    }
    if (!fished && (await has(A, '#banner [data-act="fish"]'))) {
      const v0 = (await snap(A)).v;
      await click(A, '#banner [data-act="fish"]');
      await idle(A);
      const s2 = await snap(A);
      fished = { who: A.label, ok: s2.v > v0 && (await A.page.evaluate(() => EP.UI.state.flags.fishRolled || EP.E.decision(EP.UI.state).player !== EP.UI.me)) };
      did = true;
    }
    return did;
  };
  await H.page.selectOption('#sel-speed', 'instant'); // the host paces the bots: several moves per tick from here
  const ticks0 = (H.ops.tick || 0) + (G.ops.tick || 0), hints0 = (H.ops.hint || 0) + (G.ops.hint || 0);
  r = await play([H, G], (s) => s.turn >= 10 && !!trade && !!sailed && !!fished, async (who) => (await tryTrade(who)) || (await trySail(who)));
  note('both people play ten turns through Hint and "Do it" while the bots move on ticks', r.ok, r.ok ? 'reached turn ' + r.turn : r.why);
  both = await settled([H, G]);
  note('no page errors, and both pages end on the same room version and position', !errors.length && !!both && both[0].v === both[1].v && (await pub(H)) === (await pub(G)), both ? 'version ' + both[0].v : 'never settled');
  note('hints and bot moves come from the server, and every request says which game it plays',
    (H.ops.hint || 0) + (G.ops.hint || 0) > hints0 && (H.ops.tick || 0) + (G.ops.tick || 0) > ticks0 && !H.ops.untagged && !G.ops.untagged, JSON.stringify([H.ops, G.ops]));
  note('trade between two people: the asker waits, the other gets the offer dialog', !!trade && trade.waiting && trade.offered, trade && trade.from + ' offers 1 ' + trade.give + ' for 1 ' + trade.get);
  note('trade between two people: accepting (a trade_reply act) moves one card each way and the asker is told', !!trade && trade.told && trade.hands && trade.replied);
  note('"Ask everyone" asks round the table, clockwise, each only after the answer before it', !!trade && trade.queue, trade && trade.msgs);
  note('movement phase: a ship picked in the fleet panel sails along a lane clicked on the board', !!sailed && sailed.ok, JSON.stringify(sailed));
  note('movement phase: the fish roll from the banner', !!fished && fished.ok, JSON.stringify(fished));
  const kinds = Object.keys(Object.assign({}, H.acts, G.acts));
  note('the people\'s moves cover rolling, the action and movement phases and ending turns',
    ['place', 'roll', 'end_actions', 'end_turn', 'move_ship', 'offer_trade', 'trade_reply'].every((k) => kinds.includes(k)), kinds.sort().join(','));
  const masked = await H.page.evaluate(() => {
    const rows = document.querySelectorAll('#standings .prow');
    const cards = rows[1].querySelector('.prow-stats span').textContent.trim();
    return { seat: /Bramble/.test(rows[1].textContent) && !/away/.test(rows[1].textContent), bot: /Hard bot/i.test(rows[2].textContent), cards, hidden: EP.UI.state.players[1].hand.hidden };
  });
  note('the standings show the other person, the bots with their levels and the hidden hand as a count', masked.seat && masked.bot && masked.cards === String(masked.hidden), JSON.stringify(masked));
  note('no answer from the server carried a secret (seed, dice, bags, lair stack, rival hands, tokens, unexplored hexes)', !leaks.length && H.answers > 50 && G.answers > 50, leaks.slice(0, 3).join('; ') || H.answers + '+' + G.answers + ' answers');
  await shot(H, 'game-host-desktop');
  await shot(G, 'game-guest-phone-dark');

  // ============================================================ reload, lost connection, leaving
  r = await quiet([H, G]);
  both = await settled([H, G]);
  const before = { pub: await pub(H), v: both ? both[0].v : -1, hand: JSON.stringify(await hand(H)) };
  await H.page.reload();
  const back = await until(H, () => window.EP && EP.UI.net.on && EP.UI.net.view && EP.UI.net.view.state && !document.querySelector('.dialog'));
  const after = back ? { pub: await pub(H), s: await snap(H), hand: JSON.stringify(await hand(H)) } : null;
  note('reloading the host page resumes the same room at the same position', back && after.s.code === code && after.s.me === 0 && after.s.v === before.v && after.pub === before.pub && after.hand === before.hand && (await text(H, '#btn-online')) === 'Room ' + code,
    back ? 'version ' + before.v + ' -> ' + after.s.v : 'did not resume');

  await G.ctx.setOffline(true);
  const warned = await until(G, () => { const el = document.querySelector('#netnote'); return el && !el.hidden && /Connection lost/.test(el.textContent); }, null, 25000);
  note('a page that loses the server says so and keeps trying', warned && (await G.page.evaluate(() => EP.UI.net.on)));
  r = await play([H], (s) => s.who === 1);
  const away = r.ok && (await until(H, () => /Bramble is away/.test(document.querySelector('#banner').textContent) && !!document.querySelector('#banner [data-act="room-botify"]'), null, 60000));
  note('the host is told an absent player is away and offered a bot for their seat', away, r.why || (await text(H, '#banner .banner-text')));
  await shot(H, 'away-host-desktop');
  await click(H, '#banner [data-act="room-botify"]');
  const taken = await until(H, () => EP.UI.net.view.seats[1].kind === 'bot' && /Medium bot/i.test(document.querySelectorAll('#standings .prow')[1].textContent));
  await G.ctx.setOffline(false);
  const kicked = await until(G, () => !EP.UI.net.on && document.querySelector('#netnote').hidden && /no longer seated/.test(document.querySelector('#toast').textContent), null, 20000);
  const home = await G.page.evaluate(() => ({ seed: EP.UI.state.seed, me: EP.UI.me, room: localStorage.getItem('corsair.room'), label: document.querySelector('#btn-online').textContent }));
  note('"Let a bot take over" seats a bot; the removed player is told why and is back in their solo game', taken && kicked && home.seed === soloG && home.me === 0 && home.room === null && home.label === 'Play online', JSON.stringify(home));

  // the host opens the seat and the friend rejoins mid-game from the invite link
  await quiet([H]);
  await click(H, '#btn-online');
  await H.page.waitForSelector('#seat-sel-1');
  await H.page.selectOption('#seat-sel-1', 'open');
  const opened = await until(H, () => EP.UI.net.view.seats[1].kind === 'open' && /Open seat/.test(document.querySelector('.seats').textContent));
  await shot(H, 'room-dialog-host-desktop');
  await click(H, '.dlg-actions [data-act="close-modal"]');
  await G.page.goto(base + '?room=' + code + '&game=explorers');
  await G.page.waitForSelector('#on-code');
  const prefilled = await G.page.inputValue('#on-code');
  await G.page.fill('#on-name', 'Bramble');
  await click(G, '[data-act="on-join"]');
  const rejoined = await until(G, () => EP.UI.net.on && EP.UI.net.view && EP.UI.net.view.state && EP.UI.me === 1 && !document.querySelector('#on-code'));
  both = await settled([H, G]);
  note('the host opens the seat; the friend rejoins mid-game from the invite link and takes it', opened && prefilled === code && rejoined && !!both && (await pub(H)) === (await pub(G)), prefilled);

  // the guest reloads mid-game: the stored seat brings them straight back
  await G.page.reload();
  const gBack = await until(G, () => window.EP && EP.UI.net.on && EP.UI.net.view && EP.UI.net.view.state && EP.UI.me === 1, null, 10000);
  both = await settled([H, G]);
  note('reloading the guest page rejoins the room from corsair.room', gBack && !!both && (await pub(H)) === (await pub(G)));

  // the guest leaves mid-game (after a confirmation): a bot takes the seat and the game goes on
  await quiet([G, H]);
  await click(G, '#btn-online');
  await G.page.waitForSelector('.dialog [data-act="room-leave"]');
  await click(G, '.dialog [data-act="room-leave"]');
  const asked = await until(G, () => /Leave the room\?/.test(document.querySelector('#dlg-title').textContent));
  await click(G, '[data-act="confirm-yes"]');
  const left = await until(G, () => !EP.UI.net.on && localStorage.getItem('corsair.room') === null && EP.UI.state.seed);
  const botNow = await until(H, () => EP.UI.net.view.seats[1].kind === 'bot');
  const t0 = (await snap(H)).turn;
  r = await play([H], (s) => s.turn >= t0 + 2);
  note('the guest leaves after an in-page confirmation; a bot takes the seat and the game keeps moving', asked && left && botNow && r.ok, r.ok ? 'turn ' + t0 + ' -> ' + r.turn : r.why);
  note('back in the solo game after leaving, still saved', (await G.page.evaluate(() => EP.UI.state.seed)) === soloG && (await saves())[1] === soloG);

  // and comes back once more by typing the code
  await quiet([H]);
  await click(H, '#btn-online');
  await H.page.waitForSelector('#seat-sel-1');
  await H.page.selectOption('#seat-sel-1', 'open');
  await until(H, () => EP.UI.net.view.seats[1].kind === 'open');
  await click(H, '.dlg-actions [data-act="close-modal"]');
  await openOnline(G, 'Bramble');
  await G.page.type('#on-code', code.toLowerCase());
  await click(G, '[data-act="on-join"]');
  const again = await until(G, () => EP.UI.net.on && EP.UI.net.view && EP.UI.net.view.state && EP.UI.me === 1);
  note('joining by typing the code (in lower case) takes the reopened seat', again);

  // ============================================================ the whole game, to the end
  const store = getStore();
  const tFull = Date.now();
  r = await play([H, G], async () => (await Promise.all([H, G].map(snap))).every((x) => x.over), null, FULL_MS);
  let forced = false;
  if (!r.ok && r.cap) {
    // out of time: whoever is on turn wins with their next move
    const room = await store.get(code);
    room.state.target = 3;
    await store.put(room, room.v);
    forced = true;
    r = await play([H, G], async () => (await Promise.all([H, G].map(snap))).every((x) => x.over));
  }
  const fin = await H.page.evaluate(() => { const st = EP.UI.state; return { turn: st.turn, winner: st.winner, vp: st.players.map((p) => EP.E.vp(st, p.id)), target: st.target }; });
  note(forced ? 'the game is played on for ' + Math.round(FULL_MS / 1000) + ' s and then ended through the store' : 'the whole game is played to the end through the pages',
    r.ok && fin.winner != null && fin.vp[fin.winner] >= fin.target, (r.why || '') + ' ' + JSON.stringify(fin) + ' in ' + Math.round((Date.now() - tFull) / 1000) + ' s');
  const overUi = await Promise.all([H, G].map((who) => who.page.evaluate(() => ({
    title: (document.querySelector('#dlg-title') || {}).textContent, rematch: !!document.querySelector('.dialog [data-act="room-rematch"]'),
    leave: !!document.querySelector('.dialog [data-act="room-leave"]'), fresh: !!document.querySelector('.dialog [data-act="open-new"]'),
  }))));
  await shot(H, 'over-host-desktop');
  await shot(G, 'over-guest-phone-dark');
  note('game over: final scores offer "Back to lobby" to the host only and "Leave room" to everyone',
    overUi.every((u, i) => /win/i.test(u.title || '') && u.leave && u.fresh && u.rematch === (i === 0)), JSON.stringify(overUi));
  await click(H, '.dialog [data-act="close-over"]');
  const banner = await until(H, () => !!document.querySelector('#banner [data-act="rematch"]'));
  await click(H, '#banner [data-act="rematch"]'); // the banner's Rematch takes the room back to the lobby too
  const lobbyAgain = (await Promise.all([H, G].map((who) => until(who, () => EP.UI.net.view && EP.UI.net.view.phase === 'lobby' && !!document.querySelector('#room-code') && document.querySelectorAll('#lobby-chart .hex, #lobby-chart polygon').length > 20, null, 20000)))).every(Boolean);
  note('the host\'s Rematch returns both to the lobby with a fresh chart and the same options', banner && lobbyAgain && (await G.page.evaluate(() => EP.UI.net.view.opts.target)) === 12);
  await click(H, '.dialog [data-act="room-leave"]');
  const passed = (await until(G, () => EP.UI.net.view.host === 1 && EP.UI.net.view.seats[0].kind === 'open' && !!document.querySelector('[data-act="lobby-start"]'), null, 20000))
    && (await until(H, () => !EP.UI.net.on && localStorage.getItem('corsair.room') === null, null, 20000));
  note('when the host leaves the lobby the other person becomes host and can start', passed);
  await shot(G, 'lobby-new-host-phone-dark');

  // ============================================================ six seats and the paired turn
  // A new room set to 6 players: the lobby grows to six seats on the bigger chart; two people and four
  // bots play until the guest is player 2, and both pages show that part the same way.
  const H6 = await sit('host6', DESK);
  await openOnline(H6, 'Ines');
  await click(H6, '[data-act="on-create"]');
  await H6.page.waitForSelector('#room-code');
  const code6 = (await text(H6, '#room-code')).trim();
  const cells0 = await H6.page.evaluate(() => EP.UI.net.view.preview.grid.length);
  await click(H6, '[data-act="lobby-players"][data-n="6"]');
  const six = await until(H6, () => EP.UI.net.view.seats.length === 6 && EP.UI.net.view.preview.grid.length === 97 && document.querySelectorAll('.seats .seat').length === 6 && /of 6/.test(document.querySelector('.lobby .dlg-label').textContent));
  const G6 = await sit('guest6', PHONE, base + '?room=' + code6 + '&game=explorers', 'dark');
  await G6.page.waitForSelector('#on-code');
  await G6.page.fill('#on-name', 'Joss');
  await click(G6, '[data-act="on-join"]');
  await G6.page.waitForSelector('#room-code');
  const lobby6 = await G6.page.evaluate(() => ({
    seats: document.querySelectorAll('.seats .seat').length, swatches: document.querySelectorAll('.seats [data-act="lobby-color"]').length, me: EP.UI.net.view.you,
    chart: document.querySelectorAll('#lobby-chart .ep-hidden').length, pressed: (document.querySelector('[data-act="lobby-players"][aria-pressed="true"]') || {}).textContent,
    locked: Array.from(document.querySelectorAll('[data-act="lobby-players"]')).every((b) => b.disabled),
  }));
  await shot(H6, 'lobby-6-host-desktop');
  await shot(G6, 'lobby-6-guest-phone-dark', true);
  note('the host sets 6 players: six seats with their controls, the colour swatches (all eight), the 5-6 chart in the lobby, the same on the guest\'s page (read-only)',
    cells0 > 0 && cells0 < 97 && six && lobby6.seats === 6 && lobby6.swatches === 8 && lobby6.chart === 40 && lobby6.pressed === '6' && lobby6.locked && lobby6.me === 1, JSON.stringify({ cells0, six, lobby6 }));
  note('the 6-seat lobby at 390x844 has no horizontal overflow', (await overflow(G6)) === 0, 'overflow ' + (await overflow(G6)));
  await H6.page.selectOption('#sel-speed', 'instant');
  // the seating is drawn at the start: MOVED6 moves both people and every bot
  const drawNote6 = [await text(H6, '#lobby-order'), await text(G6, '#lobby-order')];
  note('the lobby tells everyone that the turn order is drawn at random at the start', drawNote6.every((t) => /turn order is drawn at random/.test(t || '')), String(drawNote6[1]));
  const LOBBY6 = ['Ines', 'Joss', 'Caspian', 'Delphine', 'Emeric', 'Fleur'];
  const lobbyHues6 = await H6.page.evaluate(() => EP.UI.net.view.seats.map((s) => s.color));
  const TABLE6 = MOVED6.map((i) => LOBBY6[i]).join(), HUES6 = MOVED6.map((i) => lobbyHues6[i]).join();
  const SEAT_H6 = MOVED6.indexOf(0), SEAT_G6 = MOVED6.indexOf(1);
  seating.order = () => MOVED6.slice();
  await click(H6, '[data-act="lobby-start"]');
  const started6 = (await onBoard(H6)) && (await onBoard(G6));
  seating.order = asJoined;
  // each page, from what it shows and holds: its seat, the names and colours round the table, its own hand, the seat it would ask for after a reload
  const drawn6 = await Promise.all([H6, G6].map((who) => who.page.evaluate(() => {
    const U = EP.UI, v = U.net.view, st = U.state, me = U.me;
    return {
      me, you: v.you, host: v.host, name: st.players[me].name,
      table: st.players.map((p) => p.name).join(), hues: st.players.map((p) => p.color).join(), seats: v.seats.map((s) => s.name).join(), seatHues: v.seats.map((s) => s.color).join(),
      rows: Array.from(document.querySelectorAll('#standings .pname')).map((e) => e.textContent).join(),
      own: !('hidden' in st.players[me].hand), others: st.players.every((p, i) => i === me || Number.isInteger(p.hand.hidden)),
      kept: JSON.parse(localStorage.getItem('corsair.room')).seat,
    };
  })));
  note('the start draws the seating: both pages find themselves in their new seats, under their own names and colours, holding their own hands',
    started6 && drawn6[0].me === SEAT_H6 && drawn6[1].me === SEAT_G6 && drawn6[0].name === LOBBY6[0] && drawn6[1].name === LOBBY6[1]
      && drawn6.every((d) => d.you === d.me && d.kept === d.me && d.host === SEAT_H6 && d.table === TABLE6 && d.seats === TABLE6 && d.hues === HUES6 && d.seatHues === HUES6 && d.rows === TABLE6 && d.own && d.others),
    JSON.stringify(drawn6));
  const st6 = await H6.page.evaluate(() => ({ n: EP.UI.state.players.length, paired: EP.UI.state.paired, cells: EP.UI.state.grid.length, names: EP.UI.state.players.map((p) => p.name) }));
  note('the 6-player room starts on the 97-cell chart with the paired turn, the bots named by seat', started6 && st6.n === 6 && st6.paired && st6.cells === 97 && st6.names.join() === TABLE6, JSON.stringify(st6));
  // play until the guest is player 2 and it is their move (player 1 then sits three seats before them)
  const CUR_G6 = (SEAT_G6 + 3) % 6;
  const guestP2 = (who) => who.page.evaluate((g) => { const st = EP.UI.state; return !!st && st.phase === 'play' && st.p2 === g && EP.E.decision(st).player === g && EP.E.decision(st).type === 'action' && !EP.UI.ui.busy && !document.querySelector('.dialog'); }, SEAT_G6);
  // (the guest holds still once it is their part: a guest with nothing to do would end their actions before anyone looked)
  r = await play([H6, G6], async () => (await guestP2(G6)) && (await guestP2(H6)), async (who) => who === G6 && (await guestP2(G6)), 300000);
  const seen = async (who) => who.page.evaluate(() => {
    const st = EP.UI.state, rows = Array.from(document.querySelectorAll('#standings .prow'));
    return {
      cur: st.cur, p2: st.p2, banner: document.querySelector('#banner strong').textContent, pair: (document.querySelector('.pair-line') || {}).textContent,
      marks: rows.map((r) => (r.querySelector('.pmark') || {}).textContent || '').join(','), steps: Array.from(document.querySelectorAll('.phasebar li')).map((l) => l.textContent).join(','),
    };
  });
  const [sH6, sG6] = [await seen(H6), await seen(G6)];
  await shot(H6, 'paired-host-desktop');
  await shot(G6, 'paired-guest-phone-dark');
  note('both pages show the paired turn the same way: the guest is player 2 (the 1/2 markers, the pair line, Action and Movement)',
    r.ok && sH6.p2 === SEAT_G6 && sH6.cur === CUR_G6 && sH6.marks === sG6.marks && sH6.pair === sG6.pair && /player 2/.test(sH6.banner) && /Your part as player 2/.test(sG6.banner) && sG6.steps === 'Action,Movement' && sH6.marks.split(',')[SEAT_G6] === '2' && sH6.marks.split(',')[CUR_G6] === '1',
    (r.why || '') + ' ' + JSON.stringify([sH6, sG6]));
  // the guest's trade dialog: the supply only
  await click(G6, '#build [data-act="open-trade"]');
  await click(G6, '.dialog [data-act="trade-tab"][data-tab="rivals"]');
  const gTrade = await G6.page.evaluate(() => ({ tab: EP.UI.ui.trade && EP.UI.ui.trade.tab, asks: document.querySelectorAll('.dialog [data-act="tr-ask"]').length }));
  await click(G6, '.dlg-actions [data-act="close-modal"]');
  note('online, player 2 trades with the supply only', gTrade.tab === 'supply' && gTrade.asks === 0, JSON.stringify(gTrade));
  // the guest plays out their part (Hint and "Do it", the banner, the board) and the turn moves on
  const acts0 = Object.assign({}, G6.acts);
  r = await play([H6, G6], async () => (await H6.page.evaluate((next) => EP.UI.state.cur === next || EP.UI.state.phase === 'over', (CUR_G6 + 1) % 6)), null, 120000);
  const p2acts = Object.keys(G6.acts).filter((k) => (G6.acts[k] || 0) > (acts0[k] || 0));
  note('the guest plays their part as player 2 through the page (action and movement phases, then End your part) and the next turn begins',
    r.ok && p2acts.includes('end_actions') && p2acts.includes('end_turn') && !p2acts.includes('offer_trade') && !p2acts.includes('roll'), (r.why || '') + ' ' + p2acts.join(','));
  note('no page errors in the 6-player room', !errors.length, errors.slice(0, 2).join(' | '));
  await click(H6, '#btn-online');
  await click(H6, '.dialog [data-act="room-leave"]');
  await click(H6, '[data-act="confirm-yes"]');
  await H6.ctx.close();
  await G6.ctx.close();

  // ============================================================ eight seats (this game's own 7-8 box)
  // A room set to 8 players: eight seats on the 7-8 chart, two people and six bots, seated as they joined;
  // play until the guest is player 2 (four seats after player 1) and let them play their part.
  const H8 = await sit('host8', DESK);
  await openOnline(H8, 'Ula');
  await click(H8, '[data-act="on-create"]');
  await H8.page.waitForSelector('#room-code');
  const code8 = (await text(H8, '#room-code')).trim();
  await click(H8, '[data-act="lobby-players"][data-n="8"]');
  const eight = await until(H8, () => EP.UI.net.view.seats.length === 8 && EP.UI.net.view.preview.grid.length === 124 && document.querySelectorAll('.seats .seat').length === 8 && /of 8/.test(document.querySelector('.lobby .dlg-label').textContent));
  const G8 = await sit('guest8', PHONE, base + '?room=' + code8 + '&game=explorers');
  await G8.page.waitForSelector('#on-code');
  await G8.page.fill('#on-name', 'Vik');
  await click(G8, '[data-act="on-join"]');
  await G8.page.waitForSelector('#room-code');
  const lobby8 = await G8.page.evaluate(() => ({
    seats: document.querySelectorAll('.seats .seat').length, swatches: document.querySelectorAll('.seats [data-act="lobby-color"]').length, me: EP.UI.net.view.you,
    chart: document.querySelectorAll('#lobby-chart .ep-hidden').length, pressed: (document.querySelector('[data-act="lobby-players"][aria-pressed="true"]') || {}).textContent,
    note: (document.querySelector('.ng-56') || {}).textContent || '', counts: Array.from(document.querySelectorAll('[data-act="lobby-players"]')).map((b) => b.dataset.n).join(),
  }));
  await shot(H8, 'lobby-8-host-desktop');
  await shot(G8, 'lobby-8-guest-phone', true);
  note('the host sets 8 players: eight seats, eight colour swatches, the 7-8 chart in the lobby, a note that it is this game\'s own box; the same on the guest\'s page',
    eight && lobby8.seats === 8 && lobby8.swatches === 8 && lobby8.chart === 52 && lobby8.pressed === '8' && lobby8.counts === '4,5,6,7,8' && /own bigger chart/.test(lobby8.note) && lobby8.me === 1, JSON.stringify({ eight, lobby8 }));
  note('the 8-seat lobby at 390x844 has no horizontal overflow', (await overflow(G8)) === 0, 'overflow ' + (await overflow(G8)));
  await H8.page.selectOption('#sel-speed', 'instant');
  await click(H8, '[data-act="lobby-start"]');
  const started8 = (await onBoard(H8)) && (await onBoard(G8));
  const st8 = await G8.page.evaluate(() => ({ n: EP.UI.state.players.length, paired: EP.UI.state.paired, huge: EP.UI.state.huge, cells: EP.UI.state.grid.length, me: EP.UI.me, hues: EP.UI.state.players.map((p) => p.color).join(), rows: document.querySelectorAll('#standings .prow').length }));
  note('the 8-player room starts on the 124-cell chart, paired and huge, eight standings rows', started8 && st8.n === 8 && st8.paired && st8.huge && st8.cells === 124 && st8.rows === 8 && new Set(st8.hues.split(',')).size === 8, JSON.stringify(st8));
  const SEAT_G8 = st8.me, CUR_G8 = (st8.me + 4) % 8;
  const guestP2b = (who) => who.page.evaluate((g) => { const st = EP.UI.state; return !!st && st.phase === 'play' && st.p2 === g && EP.E.decision(st).player === g && EP.E.decision(st).type === 'action' && !EP.UI.ui.busy && !document.querySelector('.dialog'); }, SEAT_G8);
  r = await play([H8, G8], async () => (await guestP2b(G8)) && (await guestP2b(H8)), async (who) => who === G8 && (await guestP2b(G8)), 400000);
  const [sH8, sG8] = [await seen(H8), await seen(G8)];
  await shot(H8, 'paired-8-host-desktop');
  await shot(G8, 'paired-8-guest-phone');
  note('with eight, the guest is player 2 four seats after player 1, and both pages show it the same way',
    r.ok && sH8.p2 === SEAT_G8 && sH8.cur === CUR_G8 && sH8.marks === sG8.marks && /Your part as player 2/.test(sG8.banner) && sH8.marks.split(',')[SEAT_G8] === '2' && sH8.marks.split(',')[CUR_G8] === '1',
    (r.why || '') + ' ' + JSON.stringify([sH8, sG8]));
  const acts8 = Object.assign({}, G8.acts);
  // the next seats are bots that move at once, so the host's page may never see seat CUR_G8 + 1 roll: wait for the turn to move on
  r = await play([H8, G8], async () => (await H8.page.evaluate((cur) => EP.UI.state.cur !== cur || EP.UI.state.phase === 'over', CUR_G8)), null, 180000);
  const p2acts8 = Object.keys(G8.acts).filter((k) => (G8.acts[k] || 0) > (acts8[k] || 0));
  note('the guest plays their part as player 2 in the 8-player room and the next turn begins',
    r.ok && p2acts8.includes('end_actions') && p2acts8.includes('end_turn') && !p2acts8.includes('offer_trade') && !p2acts8.includes('roll'), (r.why || '') + ' ' + p2acts8.join(','));
  note('no page errors in the 8-player room', !errors.length, errors.slice(0, 2).join(' | '));
  await click(H8, '#btn-online');
  await click(H8, '.dialog [data-act="room-leave"]');
  await click(H8, '[data-act="confirm-yes"]');
  await H8.ctx.close();
  await G8.ctx.close();

  // ============================================================ the wrong game's page
  const ck = (await handle({ op: 'create', name: 'Kit', game: 'cities' }, store)).json.code;
  const sf = (await handle({ op: 'create', name: 'Sol', game: 'seafarers' }, store)).json.code;
  const ep = (await handle({ op: 'create', name: 'Eda', game: 'explorers' }, store)).json.code;
  const GAMES = {
    cities: { page: 'cities.html', ready: '!!(window.BH && BH.UI && BH.UI.state)' },
    seafarers: { page: 'seafarers.html', ready: '!!(window.SF && SF.UI && SF.UI.state)' },
    explorers: { page: 'explorers.html', ready: '!!(window.EP && EP.UI && EP.UI.state)' },
  };
  const CODES = { cities: ck, seafarers: sf, explorers: ep };
  const W = await (async () => {
    const ctx = await browser.newContext({ viewport: DESK });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('wrong-game: PAGEERROR ' + e.message));
    return { ctx, page, label: 'wrong-game' };
  })();
  // type `to`'s code on `from`'s page: it should land on `to`'s page with the code and name filled in
  async function route(from, to) {
    await W.page.goto(origin + '/' + GAMES[from].page);
    await W.page.waitForFunction(GAMES[from].ready);
    if (!(await has(W, '#on-name'))) {
      if (await has(W, '.dlg-actions [data-act="open-online"]')) await click(W, '.dlg-actions [data-act="open-online"]');
      else await click(W, '#btn-online');
    }
    await W.page.waitForSelector('#on-name');
    await W.page.fill('#on-name', 'Cyd');
    await W.page.fill('#on-code', CODES[to]);
    await W.page.click('[data-act="on-join"]');
    const page = GAMES[to].page.replace('.', '\\.');
    // eslint-disable-next-line no-eval
    const ok = await until(W, ([p, ready]) => new RegExp(p).test(location.pathname) && (0, eval)(ready) && !!document.querySelector('#on-code'), [page, GAMES[to].ready], 8000);
    const form = ok ? { code: await W.page.inputValue('#on-code'), name: await W.page.inputValue('#on-name') } : { at: W.page.url(), err: await text(W, '#on-err') };
    return { ok: ok && form.code === CODES[to] && form.name === 'Cyd', form };
  }
  for (const [from, to] of [['explorers', 'cities'], ['explorers', 'seafarers']]) {
    const x = await route(from, to);
    note(`a ${to} code typed on the ${from} page opens it on the ${to} page, code and name filled in`, x.ok, JSON.stringify(x.form));
  }
  for (const [from, to] of [['cities', 'explorers'], ['seafarers', 'explorers']]) {
    const x = await route(from, to);
    gap(`a Corsair Reach code typed on the ${from} page opens it on the Corsair Reach page (needs PAGES.explorers in that page's net.js)`, x.ok, JSON.stringify(x.form));
  }
  await shot(W, 'wrong-game-landing');
  // invites through the menu, and invites that landed on the wrong page
  await W.page.goto(origin + '/?room=' + ep + '&game=explorers');
  note('an invite through the menu with game=explorers goes to Corsair Reach', await until(W, () => /explorers\.html/.test(location.pathname) && window.EP && EP.UI && !!document.querySelector('#on-code'), null, 10000));
  await W.page.goto(origin + '/explorers.html?room=' + sf + '&game=seafarers');
  note('a Saltwind Isles invite opened on the Corsair Reach page goes on to Saltwind Isles', await until(W, () => /seafarers\.html/.test(location.pathname) && window.SF && SF.UI && !!document.querySelector('#on-code'), null, 10000));
  await W.page.goto(origin + '/explorers.html?room=' + ck + '&game=cities');
  note('a Cities & Knights invite opened on the Corsair Reach page goes on to Cities & Knights', await until(W, () => /cities\.html/.test(location.pathname) && window.BH && BH.UI && !!document.querySelector('#on-code'), null, 10000));
  await W.ctx.close();

  // ============================================================ no server, no online play
  const artifact = fs.readFileSync(path.join(__dirname, '..', '..', 'dist', 'explorers-artifact.html'), 'utf8');
  const pageHtml = fs.readFileSync(path.join(__dirname, '..', '..', 'explorers.html'), 'utf8');
  const flagAt = artifact.indexOf('window.BH_NO_ONLINE = true'), codeAt = artifact.indexOf('// ---- src/ep/core/topology.js');
  const offCtx = await browser.newContext({ viewport: DESK });
  await offCtx.addInitScript(() => { window.BH_NO_ONLINE = true; });
  const off = await offCtx.newPage();
  off.on('pageerror', (e) => errors.push('off: PAGEERROR ' + e.message));
  await off.goto(base + '?room=ABCDE');
  await off.waitForFunction(() => window.EP && EP.UI && EP.UI.state);
  const offUi = await off.evaluate(() => ({ btn: document.querySelector('#btn-online').hidden, entry: document.querySelectorAll('.dialog [data-act="open-online"]').length, title: document.querySelector('#dlg-title').textContent }));
  note('only the artifact build switches online play off, and with the switch every entry point is hidden',
    flagAt > 0 && flagAt < codeAt && pageHtml.indexOf('BH_NO_ONLINE = true') < 0 && offUi.btn && offUi.entry === 0 && /Welcome/.test(offUi.title), JSON.stringify(offUi));
  await offCtx.close();

  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed` + (gaps.length ? `, ${gaps.length} known gap(s) outside this game` : ''));
  if (errors.length) console.log('PAGE ERRORS:\n' + errors.slice(0, 6).join('\n---\n'));
  await browser.close();
  server.close();
  process.exit(failed || errors.length ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
