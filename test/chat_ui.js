// Room chat, end to end, on all five game pages: real browser pages against the local room
// server (server/dev.js). Two people (one at a desk, one on a phone) share a room with two bots:
// they talk in the lobby and at the table, and the bots never say a word.
// Usage: node test/chat_ui.js [game ...]     (SHOT_DIR=some/dir also saves screenshots)
const path = require('path');
const { chromium } = require('playwright');
const { start } = require('../server/dev.js');
const { getStore } = require('../server/store.js');

const PAGES = [
  { game: 'cities', page: 'cities.html', ns: 'BH' },
  { game: 'seafarers', page: 'seafarers.html', ns: 'SF' },
  { game: 'classic', page: 'classic.html', ns: 'CL' },
  { game: 'explorers', page: 'explorers.html', ns: 'EP' },
  { game: 'traders', page: 'traders.html', ns: 'TB' },
];
const only = process.argv.slice(2);
const SHOTS = process.env.SHOT_DIR || '';
const DESK = { width: 1360, height: 900 };
const PHONE = { width: 390, height: 844 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const server = await start(0);
  const origin = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const errors = [];
  const results = [];
  const note = (name, ok, extra) => { results.push({ name, ok: !!ok }); console.log((ok ? '  ok  ' : 'FAIL  ') + name + (extra ? '  (' + extra + ')' : '')); };

  for (const P of PAGES.filter((p) => !only.length || only.includes(p.game))) {
    console.log(P.game);
    const base = origin + P.page;

    // ------------------------------------------------------------ helpers
    async function sit(label, phone, url) {
      const ctx = await browser.newContext(phone ? { viewport: PHONE, hasTouch: true, isMobile: true, colorScheme: 'dark' } : { viewport: DESK, colorScheme: 'light' });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(P.game + ' ' + label + ': PAGEERROR ' + e.message + '\n' + (e.stack || '')));
      page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(P.game + ' ' + label + ': ' + m.text()); });
      await page.goto(url || base);
      await page.waitForFunction((ns) => window[ns] && window[ns].UI && window[ns].UI.state, P.ns);
      return { ctx, page, label };
    }
    const shot = async (who, name) => { if (SHOTS) await who.page.screenshot({ path: path.join(SHOTS, P.game + '-' + name + '.png') }); };
    const until = async (who, fn, arg, ms) => { try { await who.page.waitForFunction(fn, arg, { timeout: ms || 8000 }); return true; } catch (e) { return false; } };
    const has = (who, sel) => who.page.evaluate((s) => Array.from(document.querySelectorAll(s)).some((el) => !el.disabled && el.getClientRects().length > 0), sel);
    // what this page shows of the chat
    const chat = (who) => who.page.evaluate(() => {
      const root = document.getElementById('chat');
      if (!root) return null;
      const S = BH.Chat.state;
      const fab = document.getElementById('chat-fab'), count = root.querySelector('.chat-count');
      const box = document.getElementById('chat-box').getBoundingClientRect();
      return {
        hidden: root.hidden, mode: S.mode, open: S.open, inSlot: !!root.closest('#chat-slot'), docked: root.parentNode === document.body,
        lines: Array.from(root.querySelectorAll('.chat-line:not(.pending)')).map((li) => li.querySelector('.chat-who').textContent + ': ' + li.querySelector('.chat-text').textContent),
        own: Array.from(root.querySelectorAll('.chat-line:not(.pending)')).map((li) => li.classList.contains('chat-own')),
        tags: root.querySelectorAll('.chat-text *').length,
        empty: (root.querySelector('.chat-empty') || {}).textContent || '',
        fab: !fab.hidden && fab.getClientRects().length > 0, isNew: fab.classList.contains('new'), count: count.hidden ? 0 : parseInt(count.textContent, 10),
        boxShown: box.width > 0, boxIn: box.left >= 0 && box.right <= innerWidth + 0.5 && box.top >= 0 && box.bottom <= innerHeight + 0.5,
        value: document.getElementById('chat-in').value, focused: document.activeElement === document.getElementById('chat-in'),
        note: (document.getElementById('chat-note') || {}).hidden ? '' : document.getElementById('chat-note').textContent,
      };
    });
    const said = (who, n) => until(who, (k) => document.querySelectorAll('#chat .chat-line:not(.pending)').length >= k, n);
    const say = async (who, text) => { await who.page.fill('#chat-in', text); await who.page.press('#chat-in', 'Enter'); };
    const toasts = (who) => who.page.evaluate(() => Array.from(document.querySelectorAll('#toast .toast')).map((t) => t.textContent));
    async function openOnline(who, name) {
      if (!(await has(who, '#on-name'))) {
        if (await has(who, '.dlg-actions [data-act="open-online"]')) await who.page.click('.dlg-actions [data-act="open-online"]');
        else await who.page.click('#btn-online');
      }
      await who.page.waitForSelector('#on-name');
      await who.page.fill('#on-name', name);
    }
    // the table waits for a person, and this page holds the latest of it
    const quiet = (who) => until(who, (ns) => {
      const U = window[ns].UI, v = U.net.view;
      if (!v || !v.state || v.phase !== 'playing') return false;
      const d = U.decision();
      return d.player >= 0 && v.seats[d.player].kind === 'human' && !U.ui.busy;
    }, P.ns, 30000);

    try {
      // ------------------------------------------------------------ alone, there is nobody to talk to
      const ada = await sit('Ada', false);
      note('a solo game has no chat', (await chat(ada)) === null);

      // ------------------------------------------------------------ the lobby
      await openOnline(ada, 'Ada');
      await ada.page.click('[data-act="on-create"]');
      await ada.page.waitForSelector('#room-code');
      const code = (await ada.page.textContent('#room-code')).trim();
      await until(ada, () => !!document.querySelector('#chat-slot #chat'));
      let a = await chat(ada);
      note('the lobby has the chat in it', a && !a.hidden && a.inSlot && a.mode === 'slot' && !a.fab && a.boxShown, JSON.stringify(a && { hidden: a.hidden, inSlot: a.inSlot, mode: a.mode, fab: a.fab }));
      note('alone in the room, the chat says so, and that bots do not chat', /Nobody else/.test(a.empty) && /Bots do not chat/.test(a.empty), a.empty);

      const ben = await sit('Ben', true);
      await openOnline(ben, 'Ben');
      await ben.page.fill('#on-code', code);
      await ben.page.click('[data-act="on-join"]');
      await ben.page.waitForSelector('#room-code');
      await until(ada, () => /Nothing said yet/.test((document.querySelector('.chat-empty') || {}).textContent || ''));
      a = await chat(ada);
      note('with a friend in the room the note changes', /Nothing said yet/.test(a.empty) && /Bots do not chat/.test(a.empty), a.empty);

      const first = 'Hello <b>Ben</b> & "all" <img src=x onerror=alert(1)>';
      await say(ada, first);
      await said(ada, 1); await said(ben, 1);
      a = await chat(ada);
      let b = await chat(ben);
      note('a line reaches the other person without a reload', b.lines.length === 1 && b.lines[0] === 'Ada: ' + first, JSON.stringify(b.lines));
      note('a line is shown as text, never as markup', a.tags === 0 && b.tags === 0 && a.lines[0] === 'Ada: ' + first);
      note('each page knows its own lines', a.own[0] === true && b.own[0] === false);
      note('the box is cleared and keeps the cursor after sending', a.value === '' && a.focused);
      await shot(ada, 'chat-lobby');

      // Ben is half way through a line when the lobby is redrawn under him (Ada renames herself)
      await ben.page.evaluate(() => document.getElementById('chat-in').scrollIntoView({ block: 'center' }));
      await ben.page.click('#chat-in');
      await ben.page.keyboard.type('half a li');
      await ada.page.fill('#lb-name', 'Adele');
      await ada.page.press('#lb-name', 'Enter');
      const renamed = await until(ben, () => Array.from(document.querySelectorAll('.seat-name')).some((el) => el.textContent === 'Adele'));
      b = await chat(ben);
      note('a line being typed survives the lobby being redrawn', renamed && b.value === 'half a li' && b.focused && b.inSlot, JSON.stringify({ renamed, value: b.value, focused: b.focused, inSlot: b.inSlot }));
      await ben.page.keyboard.type('ne');
      await ben.page.keyboard.press('Enter');
      await said(ada, 2); await said(ben, 2);
      a = await chat(ada);
      note('and is sent whole', a.lines[1] === 'Ben: half a line', JSON.stringify(a.lines));
      note('a line keeps the name it was said under', a.lines[0].indexOf('Ada: ') === 0);
      await shot(ben, 'chat-lobby-phone');

      // ------------------------------------------------------------ the table
      // Ben is in the middle of another line when Ada starts the game
      await ben.page.keyboard.type('brb');
      await ada.page.click('[data-act="lobby-start"]');
      const atTable = (await until(ada, () => { const r = document.getElementById('chat'); return r && r.parentNode === document.body; }, null, 15000)) &&
        (await until(ben, () => { const r = document.getElementById('chat'); return r && r.parentNode === document.body; }, null, 15000));
      a = await chat(ada); b = await chat(ben);
      note('at the table the chat is docked behind its button, with what was said in the lobby', atTable && a.mode === 'dock' && a.fab && !a.boxShown && a.lines.length === 2 && b.mode === 'dock' && b.lines.length === 2,
        JSON.stringify({ atTable, a: { mode: a.mode, fab: a.fab, box: a.boxShown, n: a.lines.length }, b: { mode: b.mode, n: b.lines.length } }));
      note('nothing that was already said counts as new', a.count === 0 && !a.isNew && b.count === 0);
      note('someone in the middle of a line when the game starts goes on writing at the table', b.open && b.boxShown && b.value === 'brb' && b.focused, JSON.stringify({ open: b.open, value: b.value, focused: b.focused }));
      await ben.page.fill('#chat-in', '');
      await ben.page.keyboard.press('Escape');
      b = await chat(ben);
      note('Escape puts the chat back behind its button', !b.open && !b.boxShown && b.fab);

      // a line said while the chat is closed: the button counts it and a toast names it
      await quiet(ada); await quiet(ben);
      await ada.page.evaluate((ns) => { const U = window[ns].UI; window.__draws = 0; const r = U.render; U.render = function () { window.__draws++; return r.apply(this, arguments); }; }, P.ns);
      await ben.page.click('#chat-fab');
      b = await chat(ben);
      note('the button opens the chat window (phone)', b.open && b.boxShown && b.boxIn && !b.fab, JSON.stringify({ open: b.open, shown: b.boxShown, inside: b.boxIn }));
      note('on a touch screen the box is not focused for you', !b.focused);
      await say(ben, 'gl hf');
      const told = await until(ada, () => document.querySelectorAll('#chat .chat-line:not(.pending)').length >= 3);
      a = await chat(ada);
      const tt = await toasts(ada);
      note('a line said while the chat is closed is counted on the button', told && a.count === 1 && a.isNew && a.fab, JSON.stringify({ told, count: a.count, isNew: a.isNew }));
      note('and a toast names who said what', tt.some((t) => t === 'Ben: gl hf'), JSON.stringify(tt));
      const draws = await ada.page.evaluate(() => window.__draws);
      note('a line of chat does not redraw the table', draws === 0, draws + ' redraws');
      await shot(ada, 'chat-unread');
      await ada.page.click('#chat-fab');
      a = await chat(ada);
      note('opening the chat reads the new lines (desk)', a.open && a.boxShown && a.boxIn && a.count === 0 && a.focused && a.lines[2] === 'Ben: gl hf', JSON.stringify({ open: a.open, count: a.count, focused: a.focused }));

      // typing is not the table's business: no shortcut fires from the chat box
      const before = await ada.page.evaluate((ns) => { const U = window[ns].UI; return { v: U.net.view.v, seq: U.state.seq, hint: !!U.ui.hint, dialog: !!document.querySelector('.dialog') }; }, P.ns);
      await ada.page.keyboard.type('the red road, then build');
      const after = await ada.page.evaluate((ns) => { const U = window[ns].UI; return { v: U.net.view.v, seq: U.state.seq, hint: !!U.ui.hint, dialog: !!document.querySelector('.dialog') }; }, P.ns);
      a = await chat(ada);
      note('letters typed into the chat are not shortcuts (R, E, T, H, D, B...)', a.value === 'the red road, then build' && JSON.stringify(before) === JSON.stringify(after), JSON.stringify({ before, after, value: a.value }));
      await ada.page.keyboard.press('Enter');
      await said(ben, 4);
      b = await chat(ben);
      note('the open chat shows a new line at once, with nothing to count', b.lines[3] === 'Adele: the red road, then build' && b.count === 0, JSON.stringify(b.lines));
      await shot(ada, 'chat-open');
      await shot(ben, 'chat-open-phone');
      const overflow = await ben.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      note('the phone page does not scroll sideways with the chat open', overflow <= 0, overflow + ' px');
      await ada.page.focus('#chat-in');
      await ada.page.keyboard.press('Escape');
      a = await chat(ada);
      note('Escape closes the chat window', !a.open && !a.boxShown && a.fab);

      // ------------------------------------------------------------ the bots play, and say nothing
      const turn0 = await ada.page.evaluate((ns) => window[ns].UI.state.seq, P.ns);
      // Ada lets a bot take over from Ben, so the table keeps moving with nobody typing
      const benSeat = await ada.page.evaluate((ns) => window[ns].UI.net.view.seats.findIndex((s) => s.name === 'Ben'), P.ns);
      const linesBen = (await chat(ben)).lines.length;
      // (Ben reloads first: what was said is still there, and none of it is new)
      await ben.page.reload();
      await ben.page.waitForFunction((ns) => window[ns] && window[ns].UI && window[ns].UI.net.on && window[ns].UI.net.view && window[ns].UI.net.view.state, P.ns, { timeout: 15000 });
      await said(ben, linesBen);
      b = await chat(ben);
      note('after a reload the chat is back, and none of it counts as new', b.lines.length === linesBen && b.count === 0 && b.mode === 'dock' && b.fab, JSON.stringify({ n: b.lines.length, count: b.count }));
      const store = getStore();
      const call = (body) => require('../server/rooms.js').handle(body, store);
      const adaSeat = JSON.parse(await ada.page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/\.room$/.test(k)) return localStorage.getItem(k); return 'null'; }));
      // every person hands their seat to a bot for a while (through the server, as the host may), then the bots play on
      const r1 = await call({ op: 'seat', code, token: adaSeat.token, game: P.game, seat: benSeat, kind: 'bot', level: 'medium' });
      note('the host seats a bot for Ben', r1.json.ok, r1.json.error);
      // Ada's own moves are made for her (the server's hint, as the Hint button would), so the
      // bots get turn after turn
      let moved = 0;
      for (let i = 0; i < 160 && moved < 25; i++) {
        const now = await store.get(code);
        if (!now.state || now.phase !== 'playing') break;
        const t = await call({ op: 'tick', code, token: adaSeat.token, game: P.game, since: now.v, n: 3 });
        if (t.json.ok && !t.json.same) { moved++; continue; }
        const h = await call({ op: 'hint', code, token: adaSeat.token, game: P.game });
        if (!h.json.ok || !h.json.hint || !h.json.hint.action) break;
        const did = await call({ op: 'act', code, token: adaSeat.token, game: P.game, action: h.json.hint.action });
        if (!did.json.ok) break;
      }
      await sleep(600);
      const room = await store.get(code);
      const seq1 = room.state.seq;
      const bots = room.seats.filter((s) => s.kind === 'bot').map((s) => s.name);
      a = await chat(ada);
      note('bots played (' + moved + ' ticks, ' + bots.length + ' bots) and none of them chatted',
        bots.length >= 3 && moved >= 10 && seq1 > turn0 && room.chat.length === 4 && room.chat.every((m) => !bots.includes(m.name)) && a.lines.length === 4 && a.lines.every((l) => !bots.some((n) => l.indexOf(n + ': ') === 0)),
        JSON.stringify({ bots, moved, lines: a.lines.length, stored: room.chat.length }));
      b = await chat(ben);
      const out = await until(ben, (ns) => !window[ns].UI.net.on, P.ns, 12000);
      b = await chat(ben);
      note('someone who is no longer in the room has no chat', out && b.hidden, JSON.stringify({ out, hidden: b && b.hidden }));

      // ------------------------------------------------------------ back to the lobby
      // (asked of the server directly: by now a dialog of the game may cover Ada's Room button)
      const rm = await call({ op: 'rematch', code, token: adaSeat.token, game: P.game });
      const back = rm.json.ok && (await until(ada, () => !!document.querySelector('#chat-slot #chat'), null, 12000));
      a = await chat(ada);
      note('back in the lobby the chat is in the dialog again, with everything said', back && a.mode === 'slot' && a.lines.length === 4 && !a.fab, JSON.stringify({ back, mode: a.mode, n: a.lines.length }));

      // ------------------------------------------------------------ a bad connection
      // `lost` decides what happens to a line on its way: 'request' never reaches the server,
      // 'answer' reaches it but the reply is dropped on the way back
      const marks = [];
      let lost = 'request';
      await ada.page.route('**/api/room', async (route) => {
        let body = null;
        try { body = route.request().postDataJSON(); } catch (e) { body = null; }
        if (!body || body.op !== 'say') return route.continue();
        marks.push(body.id);
        if (lost === 'none') return route.continue();
        if (lost === 'answer') { try { await route.fetch(); } catch (e) { /* the server has it all the same */ } }
        return route.abort();
      });
      await say(ada, 'are we there yet');
      const refused = await until(ada, () => { const n = document.getElementById('chat-note'); return n && !n.hidden; });
      a = await chat(ada);
      note('a line that does not get through goes back into the box, with the reason', refused && a.value === 'are we there yet' && /not sent|connection|reach/i.test(a.note) && a.lines.length === 4, JSON.stringify({ refused, value: a.value, note: a.note, n: a.lines.length }));
      lost = 'none';
      await ada.page.press('#chat-in', 'Enter');
      await said(ada, 5);
      a = await chat(ada);
      note('sent again it is said, under the same mark as before', a.lines[4] === 'Adele: are we there yet' && a.value === '' && a.note === '' && marks.length === 2 && !!marks[0] && marks[0] === marks[1], JSON.stringify({ lines: a.lines.length, marks }));
      lost = 'answer';
      await say(ada, 'testing one two');
      await said(ada, 6);
      await until(ada, () => { const n = document.getElementById('chat-note'); return n && n.hidden && document.getElementById('chat-in').value === ''; });
      a = await chat(ada);
      const kept = (await store.get(code)).chat.filter((m) => m.text === 'testing one two').length;
      note('a line whose answer is lost is said once, and the page finds out', kept === 1 && a.lines.length === 6 && a.lines[5] === 'Adele: testing one two' && a.value === '' && a.note === '', JSON.stringify({ kept, n: a.lines.length, value: a.value, note: a.note }));
      await ada.page.unroute('**/api/room');

      // ------------------------------------------------------------ leaving
      await ada.page.click('[data-act="room-leave"]');
      const left = await until(ada, (ns) => !window[ns].UI.net.on, P.ns, 12000);
      a = await chat(ada);
      note('leaving the room puts the chat away', left && a.hidden && a.lines.length === 0);

      await ada.ctx.close();
      await ben.ctx.close();
    } catch (err) {
      note(P.game + ': the run threw', false, (err.stack || String(err)).split('\n').slice(0, 3).join(' | '));
    }
  }

  await browser.close();
  server.close();
  if (errors.length) { console.log('\npage errors:'); for (const e of errors.slice(0, 20)) console.log('  ' + e); }
  const failed = results.filter((r) => !r.ok).length + (errors.length ? 1 : 0);
  console.log('\n' + results.filter((r) => r.ok).length + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
