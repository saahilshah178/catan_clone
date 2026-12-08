// Server-level tests for room chat, in all five games: drives server/rooms.js directly (no HTTP,
// memory store). People talk in the lobby, during the game and after it; a bot never does.
// Usage: node test/chat.js
const { handle, seating, CHAT_KEEP, CHAT_MAX, CHAT_BURST } = require('../server/rooms.js');
const { memoryStore } = require('../server/store.js');

const GAMES = ['cities', 'seafarers', 'classic', 'explorers', 'traders'];
let passed = 0, failed = 0;
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || 'expected') + ': ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); };
const ok = (c, msg) => { if (!c) throw new Error(msg || 'assertion failed'); };
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { failed++; console.log('FAIL  ' + name + '\n      ' + (err.stack || err).split('\n').slice(0, 4).join('\n      ')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A page: it keeps its view, the version it waits on and the chat it has heard, as net.js does.
function client(store, game, quiet) {
  const c = { code: null, token: null, seat: -1, view: null, v: -1, chat: [], redraws: 0 };
  const hear = (list) => { for (const m of list || []) if (!c.chat.some((x) => x.n === m.n)) c.chat.push(m); c.chat.sort((a, b) => a.n - b.n); };
  c.last = () => (c.chat.length ? c.chat[c.chat.length - 1].n : 0);
  c.call = async (op, args) => {
    const body = Object.assign({ op, code: c.code, token: c.token, game }, quiet ? {} : { chat: c.last() }, args || {});
    const j = (await handle(body, store)).json;
    ok(JSON.stringify(j).indexOf('"token"') < 0 || op === 'create' || op === 'join', op + ': a seat token leaked');
    // who wrote a line stays on the server: neither the field nor its value is in any reply
    // (a game's own state may have a `by` of its own, so only the chat is searched for the field)
    const said = j.view ? j.view.chat : j.chat;
    ok(JSON.stringify(said || '').indexOf('"by"') < 0 && JSON.stringify(said || '').indexOf('"id"') < 0, op + ': who wrote a line leaked');
    const kept = store && c.code ? await store.get(c.code) : null;
    for (const m of (kept && kept.chat) || []) ok(JSON.stringify(j).indexOf(m.by) < 0, op + ': the writer of a line leaked');
    if (j.ok && j.view) {
      if (!c.view || j.view.v > c.v) { c.view = j.view; c.v = j.view.v; c.seat = j.view.you; c.redraws++; }
      hear(j.view.chat);
    } else if (j.ok && j.chat) {
      hear(j.chat);
      if (op === 'poll' && j.v > c.v) c.v = j.v; // only the chat moved
    }
    return j;
  };
  c.create = async (name, opts) => { const j = await c.call('create', { name, opts }); c.code = j.code; c.token = j.token; return j; };
  c.join = async (code, name) => { c.code = code; const j = await c.call('join', { name }); if (j.ok) c.token = j.token; return j; };
  c.poll = (args) => c.call('poll', Object.assign({ since: c.v, seat: c.seat }, args || {}));
  c.say = (text, args) => c.call('say', Object.assign({ text }, args || {}));
  c.texts = () => c.chat.map((m) => m.name + ': ' + m.text);
  return c;
}
const asJoined = (n) => Array.from({ length: n }, (_, i) => i);
async function seated(order, fn) {
  const real = seating.order;
  seating.order = order;
  try { return await fn(); } finally { seating.order = real; }
}
// a room with two people in it, still in the lobby
async function pair(game, store) {
  store = store || memoryStore();
  const a = client(store, game), b = client(store, game);
  await a.create('Ada');
  ok((await b.join(a.code, 'Ben')).ok, 'Ben could not join');
  await a.poll();
  return { store, a, b };
}

(async () => {
  for (const game of GAMES) {
    console.log(game);

    await test('people talk in the lobby; each hears the other and knows their own lines', async () => {
      const { a, b } = await pair(game);
      eq(a.view.chat, [], 'a new room has no chat');
      const r = await a.say('Hello there');
      ok(r.ok && !r.view, 'saying something answers with the chat alone');
      eq(a.texts(), ['Ada: Hello there']);
      ok(a.chat[0].mine === true, 'Ada does not know her own line');
      const before = b.redraws;
      const p = await b.poll();
      ok(p.ok && !p.view && p.chat.length === 1, 'the poll after a line of chat carries the line and no view');
      eq(b.redraws, before, 'a line of chat redrew the table');
      eq(b.texts(), ['Ada: Hello there']);
      ok(!b.chat[0].mine, 'Ben thinks he wrote Ada\'s line');
      eq(b.chat[0].color, a.view.seats[a.seat].color, 'the line does not carry the colour of who wrote it');
      ok(Math.abs(b.chat[0].t - Date.now()) < 5000, 'the line has no time');
      await b.say('Hi Ada');
      await a.poll();
      eq(a.texts(), ['Ada: Hello there', 'Ben: Hi Ada']);
      eq(a.chat.map((m) => !!m.mine), [true, false]);
      // Ben's own line moved the room on: his next poll learns the version, with nothing to redraw
      const mine = await b.poll();
      ok(mine.ok && !mine.view && mine.chat.length === 0, 'a poll after one\'s own line carries nothing new');
      eq((await b.poll()).same, true, 'then the room is quiet');
    });

    await test('only a seated person can speak; a bot never does', async () => {
      const { store, a, b } = await pair(game);
      const stranger = client(store, game);
      stranger.code = a.code; stranger.token = 'not-a-token';
      eq((await stranger.say('let me in')).reason, 'forbidden');
      stranger.token = null;
      eq((await stranger.say('let me in')).reason, 'forbidden', 'a bot seat has no token: no token must never speak');
      stranger.token = '';
      eq((await stranger.say('let me in')).reason, 'forbidden');
      await a.say('gl hf');
      // the bots play a long stretch: not a word from them
      await seated(asJoined, async () => {
        ok((await a.call('seat', { seat: b.seat, kind: 'bot', level: 'hard' })).ok, 'could not seat a bot');
        eq((await b.say('still here?')).reason, 'forbidden', 'a person replaced by a bot can still speak');
        ok((await a.call('start')).ok, 'could not start');
      });
      // Ada follows the server's hint on her own moves, so the bots get turn after turn
      let ticks = 0;
      for (let i = 0; i < 600 && ticks < 60 && a.view.phase === 'playing'; i++) {
        const r = await a.call('tick', { since: a.v, n: 3 });
        ok(r.ok, 'tick failed: ' + r.error);
        if (!r.same) { ticks++; continue; }
        const h = await a.call('hint');
        ok(h.ok && h.hint && h.hint.action, 'the table waits and there is no hint for Ada');
        const m = await a.call('act', { action: h.hint.action });
        ok(m.ok, 'hinted move refused: ' + m.error);
      }
      await a.poll();
      ok(ticks >= 30 || a.view.phase !== 'playing', 'the bots hardly moved (' + ticks + ' ticks)');
      eq(a.texts(), ['Ada: gl hf'], 'a bot spoke');
      const raw = await store.get(a.code);
      eq(raw.chat.length, 1, 'the room holds lines nobody typed');
      ok(raw.seats.some((s) => s.kind === 'bot'), 'no bot was seated');
    });

    await test('the table is not redrawn for chat, and moves on as before', async () => {
      const { a, b } = await pair(game);
      await seated(asJoined, async () => { ok((await a.call('start')).ok, 'could not start'); });
      await b.poll();
      ok(b.view.state && b.view.phase === 'playing', 'Ben is not at the table');
      const v0 = b.v, drawn = b.redraws;
      await a.say('good luck');
      await a.say('have fun');
      const p = await b.poll();
      ok(p.ok && !p.view && p.v > v0, 'a poll after chat should carry the new version and no view');
      eq(b.redraws, drawn);
      eq(b.texts(), ['Ada: good luck', 'Ada: have fun']);
      // a page that has seen the table but not the last line may still nudge the bots along
      await a.say('one more');
      const t = await b.call('tick', { since: b.v, n: 1 });
      ok(t.ok, 'tick refused after chat: ' + t.error);
      ok(t.same || t.view, 'tick gave neither news nor "same"');
      // a real change of the table still arrives whole, with the chat it has not heard
      const m = await a.call('me', { name: 'Adele' });
      ok(m.ok && m.view, 'renaming gives a view');
      const q = await b.poll();
      ok(q.ok && q.view && q.view.seats.some((s) => s.name === 'Adele'), 'the change of name did not arrive');
      eq(b.texts(), ['Ada: good luck', 'Ada: have fun', 'Ada: one more'], 'lines keep the name they were said under');
    });

    await test('lines follow their writer through the draw of seats and a rematch', async () => {
      const { a, b } = await pair(game);
      await a.say('before the draw');
      await b.say('me too');
      // Ada and Ben swap chairs when the game starts
      await seated((n) => [1, 0].concat(asJoined(n).slice(2)), async () => { ok((await a.call('start')).ok, 'could not start'); });
      await b.poll();
      eq([a.seat, b.seat], [1, 0], 'the draw did not move them');
      // a reload: the same seat asks for everything again
      a.chat.length = 0;
      await a.poll({ since: -1 });
      eq(a.chat.map((m) => [m.text, !!m.mine]), [['before the draw', true], ['me too', false]], 'after the draw Ada no longer knows her own line');
      b.chat.length = 0;
      await b.poll({ since: -1 });
      eq(b.chat.map((m) => [m.text, !!m.mine]), [['before the draw', false], ['me too', true]]);
      ok((await a.call('rematch')).ok, 'no rematch');
      await a.say('again?');
      await b.poll();
      eq(b.texts(), ['Ada: before the draw', 'Ben: me too', 'Ada: again?'], 'the rematch lost the chat');
    });
  }

  console.log('rules of the chat');
  const game = 'classic';

  await test('a line is one line of plain text, cut to length', async () => {
    const { a, b } = await pair(game);
    eq((await a.say('')).reason, 'bad_request');
    eq((await a.say('   \n\t ')).reason, 'bad_request');
    eq((await a.say(null)).reason, 'bad_request');
    eq((await a.say({ text: 'x' })).reason, 'bad_request', 'only a string is a line');
    eq((await a.say(['x'])).reason, 'bad_request');
    ok((await a.say('  two\nlines\u0000 and   <b>tags</b> & "quotes"  ')).ok);
    eq(a.chat[0].text, 'two lines and <b>tags</b> & "quotes"', 'the text is kept as typed (the page escapes it), on one line');
    const long = '🙂'.repeat(CHAT_MAX + 30);
    ok((await a.say(long)).ok);
    eq(Array.from(a.chat[1].text).length, CHAT_MAX, 'a long line is cut to ' + CHAT_MAX + ' characters');
    ok(Array.from(a.chat[1].text).every((ch) => ch === '🙂'), 'the cut went through the middle of a character');
    await b.poll();
    eq(b.chat.length, 2);
  });

  await test('nobody floods the room', async () => {
    const { a, b } = await pair(game);
    for (let i = 0; i < CHAT_BURST; i++) ok((await a.say('line ' + i)).ok, 'line ' + i + ' refused');
    const r = await a.say('one too many');
    eq(r.reason, 'slow');
    ok(/fast/.test(r.error), 'the refusal says why');
    ok((await b.say('I can still talk')).ok, 'one person\'s burst silenced another');
    await a.poll();
    eq(a.chat.length, CHAT_BURST + 1);
  });

  await test('a request sent twice is said once', async () => {
    const { a, b } = await pair(game);
    ok((await a.say('hello', { id: 'k1' })).ok);
    const again = await a.say('hello', { id: 'k1' });
    ok(again.ok, 'the repeat is answered, not refused');
    ok((await a.say('hello', { id: 'k2' })).ok, 'the same words under a new mark are a new line');
    ok((await b.say('hello', { id: 'k1' })).ok, 'another person\'s mark is their own');
    await a.poll();
    eq(a.texts(), ['Ada: hello', 'Ada: hello', 'Ben: hello']);
  });

  await test('the room remembers the last ' + CHAT_KEEP + ' lines, numbered in order', async () => {
    const { store, a, b } = await pair(game);
    const room = await store.get(a.code);
    const by = 'w0forged0writer0';
    for (let i = 1; i <= CHAT_KEEP + 5; i++) room.chat.push({ n: i, by, name: 'Old', color: 'ivory', text: 'old ' + i, t: Date.now() - 600000 });
    room.chatN = CHAT_KEEP + 5;
    ok(await store.put(room, room.v), 'could not write the room');
    await a.say('newest');
    const now = await store.get(a.code);
    eq(now.chat.length, CHAT_KEEP);
    eq(now.chat[now.chat.length - 1].n, CHAT_KEEP + 6);
    eq(now.chat[0].n, 7, 'the oldest lines go first');
    b.chat.length = 0;
    await b.poll({ since: -1 });
    eq(b.chat.length, CHAT_KEEP);
    ok(b.chat.every((m, i) => i === 0 || m.n === b.chat[i - 1].n + 1), 'lines out of order');
    // a page that already holds some asks only for what is new
    const some = await b.call('poll', { since: -1, seat: b.seat, chat: CHAT_KEEP + 4 });
    eq(some.view.chat.map((m) => m.n), [CHAT_KEEP + 5, CHAT_KEEP + 6]);
  });

  await test('someone who joins later reads what was said; someone who left is not heard', async () => {
    const { store, a, b } = await pair(game);
    await a.say('we start at nine');
    await b.say('ok');
    const c = client(store, game);
    ok((await c.join(a.code, 'Cy')).ok);
    eq(c.texts(), ['Ada: we start at nine', 'Ben: ok']);
    ok(c.chat.every((m) => !m.mine), 'the newcomer owns lines they did not write');
    ok((await b.call('leave')).ok);
    eq((await b.say('bye')).reason, 'forbidden');
    await c.say('hi');
    await a.poll();
    eq(a.texts(), ['Ada: we start at nine', 'Ben: ok', 'Cy: hi'], 'the lines of someone who left stay');
  });

  await test('a held poll wakes for a line of chat', async () => {
    const { a, b } = await pair(game);
    await b.poll();
    const t0 = Date.now();
    const held = b.poll({ wait: 5 });
    await sleep(120);
    await a.say('wake up');
    const r = await held;
    ok(Date.now() - t0 < 2500, 'the poll was not woken (' + (Date.now() - t0) + ' ms)');
    ok(r.ok && !r.view && r.chat.length === 1 && r.chat[0].text === 'wake up', 'the woken poll did not carry the line');
  });

  await test('a page that knows nothing of chat is served as before', async () => {
    const store = memoryStore();
    const a = client(store, game), old = client(store, game, true);
    await a.create('Ada');
    const j = await old.join(a.code, 'Olde');
    ok(j.ok && !('chat' in j.view), 'a page that did not ask got the chat');
    await a.say('hello');
    const p = await old.poll();
    ok(p.ok && p.view && !('chat' in p.view), 'an old page must get a whole view, or it would poll for ever');
    eq(old.v, p.view.v);
    eq((await old.poll()).same, true);
  });

  await test('a room stored before there was chat takes it up', async () => {
    const { store, a, b } = await pair(game);
    const room = await store.get(a.code);
    delete room.chat; delete room.chatN; delete room.gv;
    ok(await store.put(room, room.v));
    await a.poll(); await b.poll();
    ok((await a.say('first words')).ok);
    const p = await b.poll();
    ok(p.ok, 'poll failed');
    eq(b.texts(), ['Ada: first words']);
    const drawn = b.redraws;
    await a.say('second');
    const q = await b.poll();
    ok(q.ok && !q.view, 'from the second line on, chat alone');
    eq(b.redraws, drawn);
    eq((await store.get(a.code)).chatN, 2);
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
