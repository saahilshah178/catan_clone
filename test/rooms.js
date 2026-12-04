// Server-level tests for online rooms: drives server/rooms.js directly (no HTTP, memory store),
// with "players" who only ever see their own view. Usage: node test/rooms.js [games]
const { handle, seating } = require('../server/rooms.js');
const { memoryStore } = require('../server/store.js');
const BH = require('../server/core.js');
const E = BH.E;

const games = parseInt(process.argv[2] || '12', 10);
let passed = 0, failed = 0;
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || 'expected') + ': ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); };
const ok = (c, msg) => { if (!c) throw new Error(msg || 'assertion failed'); };
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { failed++; console.log('FAIL  ' + name + '\n      ' + (err.stack || err).split('\n').slice(0, 4).join('\n      ')); }
}

// a view must never carry anything its seat may not know
function checkPrivate(view, where) {
  const st = view.state;
  if (!st) return;
  ok(!('rng' in st) && !('seed' in st), where + ': the dice generator leaked');
  st.players.forEach((pl, q) => {
    if (q === view.you) return;
    const d = st.pending[0];
    const opened = d && d.player === view.you && d.target === q && (d.type === 'audit_pick' || d.type === 'espionage_pick');
    if (!(opened && d.type === 'audit_pick')) ok(BH.ALL.every((k) => pl.hand[k] === 0), where + ': seat ' + view.you + ' can see the hand of seat ' + q);
    if (!(opened && d.type === 'espionage_pick')) ok(pl.cards.every((c) => c === '?'), where + ': seat ' + view.you + ' can see the cards of seat ' + q);
  });
  for (const t of BH.TRACK_IDS) ok(st.decks[t].every((c) => c === '?'), where + ': deck order leaked');
  ok(st.log.every((en) => !en.secret), where + ': private log text leaked');
  ok(JSON.stringify(view).indexOf('"token"') < 0, where + ': a seat token leaked');
}

function client(store) {
  const c = { code: null, token: null, seat: -1, view: null };
  c.call = async (op, args) => {
    const r = await handle(Object.assign({ op, code: c.code, token: c.token }, args || {}), store);
    const j = r.json;
    if (j.ok && j.view) { c.view = j.view; c.seat = j.view.you; checkPrivate(j.view, op); } // the seat follows the view, as on the page
    return j;
  };
  c.create = async (name) => { const j = await c.call('create', { name }); c.code = j.code; c.token = j.token; c.seat = j.seat; return j; };
  c.join = async (code, name) => { c.code = code; const j = await c.call('join', { name }); if (j.ok) { c.token = j.token; c.seat = j.seat; } return j; };
  c.poll = () => c.call('poll', { since: c.view ? c.view.v : -1, seat: c.seat });
  return c;
}

// The seating is drawn when the game starts. A test that names seats by number keeps everyone
// where they joined (or puts them where it says: order[i] is the lobby seat that takes seat i).
const asJoined = (n) => Array.from({ length: n }, (_, i) => i);
async function seated(order, fn) {
  const real = seating.order;
  seating.order = order;
  try { return await fn(); } finally { seating.order = real; }
}
const seatNamed = (view, name) => view.seats.findIndex((s) => s.name === name);
// who plays after whom, by name, from whoever starts
const orderOfPlay = (view) => view.seats.map((s, i) => view.seats[(view.state.first + i) % view.seats.length].name);

// plays a room to the end: humans follow the server's hint, bots are ticked by whoever is first
// (`onStep(d, actor)`, if given, looks at each waiting decision before it is answered)
async function playOut(humans, maxSteps, onStep) {
  const lead = humans[0];
  for (const h of humans) await h.poll(); // the start drew the seating: everyone learns their seat
  let steps = 0, lastV = lead.view.v;
  while (lead.view.phase === 'playing' && steps++ < (maxSteps || 6000)) {
    const d = E.decision(lead.view.state);
    const actor = humans.find((h) => h.seat === d.player);
    if (actor) {
      await actor.poll();
      if (onStep) await onStep(d, actor);
      const h = await actor.call('hint');
      ok(h.ok && h.hint && h.hint.action, 'no hint for seat ' + actor.seat + ' on ' + d.type);
      const r = await actor.call('act', { action: h.hint.action });
      ok(r.ok, 'hinted move refused: ' + r.error + ' ' + JSON.stringify(h.hint.action));
    } else {
      const r = await lead.call('tick', { since: lead.view.v });
      ok(r.ok, 'tick failed: ' + r.error);
    }
    await lead.poll();
    ok(lead.view.v > lastV, 'the room did not advance at step ' + steps + ' (' + d.type + ' for seat ' + d.player + ')');
    lastV = lead.view.v;
  }
  for (const h of humans) await h.poll();
  return steps;
}

(async () => {
  console.log('lobby');
  await test('create, join by code in any letter case, seats and permissions', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store), c = client(store);
    const cr = await a.create('  Ann <b> ');
    ok(cr.ok && /^[A-HJ-NP-Z2-9]{5}$/.test(cr.code), 'code ' + cr.code);
    eq([a.view.phase, a.view.you, a.view.host, a.view.seats.map((s) => s.kind)], ['lobby', 0, 0, ['human', 'open', 'open', 'open']]);
    eq(a.view.seats[0].name, 'Ann b', 'names are cleaned');
    ok((await b.join(cr.code.toLowerCase(), 'Bo')).ok);
    eq(b.seat, 1);
    eq((await b.call('seat', { seat: 2, kind: 'bot' })).reason, 'host_only', 'only the host seats people');
    eq((await b.call('start')).reason, 'host_only');
    eq((await a.call('seat', { seat: 0, kind: 'bot' })).reason, 'bad_request', 'the host cannot unseat themselves');
    ok((await a.call('seat', { seat: 2, kind: 'bot', level: 'hard' })).ok);
    eq(a.view.seats[2], { kind: 'bot', name: 'Osric', color: 'ivory', level: 'hard', online: true });
    ok((await b.call('me', { name: 'Bobby', color: 'ivory' })).ok, 'a player may take a bot\'s colour');
    eq([b.view.seats[1].color, b.view.seats[2].color], ['ivory', 'azure']);
    eq((await b.call('me', { color: 'crimson' })).reason, 'bad_request', 'not a colour another player holds');
    eq((await b.call('opts', { opts: { target: 10 } })).reason, 'host_only');
    ok((await a.call('opts', { opts: { target: 10, fair: false, junk: 1 } })).ok);
    eq(a.view.opts, { players: 4, shuffleTiles: true, shuffleNumbers: true, shufflePorts: true, fair: false, target: 10 });
    eq((await c.join('ZZZZZ', 'Cy')).reason, 'not_found');
    ok((await c.join(cr.code, 'Cy')).ok);
    eq(c.seat, 3);
    eq((await client(store).join(cr.code, 'Di')).reason, 'full');
    await b.poll();
    eq(b.view.seats.map((s) => s.name), ['Ann b', 'Bobby', 'Osric', 'Cy'], 'everyone sees the same lobby');
  });
  await test('poll: unchanged rooms answer "same", presence follows heartbeats', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    await a.create('Ann');
    await b.join(a.code, 'Bo');
    await a.poll();
    eq(await a.call('poll', { since: a.view.v, seat: 0 }), { ok: true, same: true });
    const beat = await a.call('poll', { since: a.view.v, seat: 0, beat: true });
    eq([beat.same, beat.online[0], beat.online[1]], [true, true, true]);
    const fresh = await a.call('poll', { since: -1, seat: 0 });
    ok(fresh.view && fresh.view.seats[1].online === true && fresh.view.seats[2].online === true, 'empty seats never show as away');
    eq((await handle({ op: 'poll', code: a.code, token: 'nope', since: -1 }, store)).json.reason, 'forbidden');
    // presence costs a read, so only a first look or a heartbeat carries it
    await b.call('me', { name: 'Bo2' });
    const plain = await a.call('poll', { since: a.view.v, seat: 0 });
    ok(plain.view && !('online' in plain.view.seats[1]) && plain.view.seats[2].online === true, 'a plain changed poll leaves human presence out');
    await b.call('me', { name: 'Bo3' });
    const withBeat = await a.call('poll', { since: a.view.v, seat: 0, beat: true });
    ok(withBeat.view && withBeat.view.seats[1].online === true, 'a heartbeat poll carries it');
    eq((await handle({ op: 'nonsense' }, store)).json.reason, 'bad_request');
  });
  await test('a held poll wakes the moment the room changes, and gives up quietly otherwise', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo'); await a.poll();
    let t = Date.now();
    const held = a.call('poll', { since: a.view.v, seat: 0, wait: 10 });
    setTimeout(() => b.call('me', { name: 'Bobby' }), 150);
    const woke = await held;
    ok(woke.view && woke.view.seats[1].name === 'Bobby', 'the held poll returns the change');
    ok(Date.now() - t < 2000, 'it did not wait for the timeout (' + (Date.now() - t) + ' ms)');
    t = Date.now();
    eq(await a.call('poll', { since: a.view.v, seat: 0, wait: 1 }), { ok: true, same: true });
    ok(Date.now() - t >= 900 && Date.now() - t < 2500, 'an idle held poll lasts about its wait');
  });
  await test('removing a player locks them out; leaving reopens the seat and passes the host on', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store), c = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo'); await c.join(a.code, 'Cy');
    ok((await a.call('seat', { seat: 1, kind: 'open' })).ok);
    eq((await b.poll()).reason, 'forbidden');
    await a.call('leave');
    await c.poll();
    eq([c.view.host, c.view.seats.map((s) => s.kind)], [2, ['open', 'open', 'human', 'open']]);
    await c.call('leave');
    eq((await handle({ op: 'poll', code: a.code, token: c.token, since: -1 }, store)).json.reason, 'not_found', 'an empty room is deleted');
  });

  console.log('seating (the order of play)');
  await test('start draws the seating: everyone keeps their name, colour and seat token, the host their chair, and learns the new seat', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store), c = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo'); await c.join(a.code, 'Cy');
    await a.call('seat', { seat: 3, kind: 'bot', level: 'hard' });
    await b.call('me', { color: 'violet' });
    await a.poll();
    const lobby = a.view.seats.map((s) => [s.name, s.color, s.kind, s.level].join());
    // seat 0 goes to the bot, 1 to Cy, 2 to Ann, 3 to Bo
    await seated(() => [3, 2, 0, 1], async () => { ok((await a.call('start')).ok); });
    eq(a.view.seats.map((s) => [s.name, s.color, s.kind, s.level].join()), [lobby[3], lobby[2], lobby[0], lobby[1]]);
    eq([a.view.you, a.view.host, a.seat], [2, 2, 2], 'the host is told their new seat in the answer, and still hosts');
    eq(a.view.state.players.map((p) => [p.name, p.color, p.bot].join()), ['Maud,onyx,hard', 'Cy,ivory,', 'Ann,crimson,', 'Bo,violet,'], 'the players are the seats');
    eq(a.view.seats.map((s) => s.online), [true, true, true, true], 'nobody drops offline for having moved');
    // Bo's page still believes it sits in seat 1 until its next poll, which also carries the heartbeat
    eq(b.seat, 1);
    await b.poll();
    eq([b.seat, b.view.you, b.view.host, b.view.state.players[3].hand.hidden], [3, 3, 2, undefined], 'Bo holds the hand of the seat they were drawn into');
    ok(b.view.state.players[1].hand.hidden !== undefined || BH.ALL.every((k) => b.view.state.players[1].hand[k] === 0), 'and not the one they left');
    await c.poll();
    eq([c.seat, c.view.you], [1, 1]);
    // each acts only as the seat they now hold
    const d = E.decision(a.view.state);
    const people = [a, b, c];
    for (const h of people) {
      const r = await h.call('hint');
      eq(!!r.hint, h.seat === d.player, 'a hint only for the seat to move');
    }
    eq((await b.call('seat', { seat: 0, kind: 'bot' })).reason, 'host_only', 'the host is still the host, and only the host');
    ok((await a.call('seat', { seat: 0, kind: 'bot', level: 'easy' })).ok);
  });
  await test('a stale seat number in a heartbeat is put right, and a seat a bot takes over mid-game gets a name of its own', async () => {
    const base = memoryStore();
    const beats = [];
    const store = Object.assign({}, base, { beat: async (code, seat) => { beats.push(seat); return base.beat(code, seat); } });
    const a = client(store), b = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo');
    // Ann to seat 1, Bo to seat 3; the bots named for seats 2 and 3 (Osric, Maud) take seats 0 and 2
    await seated(() => [2, 0, 3, 1], async () => { ok((await a.call('start')).ok); });
    eq(a.view.seats.map((s) => s.name), ['Osric', 'Ann', 'Maud', 'Bo']);
    beats.length = 0;
    ok((await b.call('poll', { since: -1, seat: 1, beat: true })).ok);
    ok(beats.includes(3), 'the heartbeat reached the seat Bo holds now (beats: ' + beats + ')');
    eq(b.seat, 3);
    // Bo leaves seat 3: the bot named for seat 3 (Maud) already sits in seat 2
    await b.call('leave');
    await a.poll();
    eq([a.view.seats[3].kind, a.view.seats[3].name === 'Maud'], ['bot', false]);
    eq(new Set(a.view.seats.map((s) => s.name)).size, 4, 'four different names: ' + a.view.seats.map((s) => s.name));
    eq(a.view.state.players.map((p) => p.name), a.view.seats.map((s) => s.name));
    const named = a.view.seats.map((s) => s.name);
    ok((await a.call('seat', { seat: 0, kind: 'bot', level: 'hard' })).ok);
    ok((await a.call('seat', { seat: 3, kind: 'open' })).ok);
    ok((await a.call('seat', { seat: 3, kind: 'bot', level: 'easy' })).ok);
    eq([a.view.seats.map((s) => s.name), a.view.seats[0].level, a.view.seats[3].level], [named, 'hard', 'easy'], 'a bot keeps its name when the host changes its level or opens and closes its seat');
  });
  await test('the order of play is drawn afresh for every game: all 24 orders of four people turn up, and nobody starts more than their share', async () => {
    const store = memoryStore();
    const people = [client(store), client(store), client(store), client(store)];
    const names = ['Ann', 'Bo', 'Cy', 'Di'];
    await people[0].create(names[0]);
    for (let i = 1; i < 4; i++) ok((await people[i].join(people[0].code, names[i])).ok);
    await people[0].call('opts', { opts: { fair: false } }); // a quicker deal: this test is about seats
    const host = people[0];
    const N = 720, orders = new Map(), starts = {}, seatsOfHost = [0, 0, 0, 0], after = {};
    let joinOrder = 0;
    for (let g = 0; g < N; g++) {
      ok((await host.call('start')).ok);
      const v = host.view;
      eq(v.seats.map((s) => s.name).sort(), names, 'the same four people');
      eq([v.host, v.seats[v.you].name], [v.you, 'Ann'], 'the host stays the host');
      const order = orderOfPlay(v);
      orders.set(order.join(), (orders.get(order.join()) || 0) + 1);
      starts[order[0]] = (starts[order[0]] || 0) + 1;
      seatsOfHost[v.you]++;
      const next = order[(order.indexOf('Ann') + 1) % 4];
      after[next] = (after[next] || 0) + 1;
      if (order.join() === names.join()) joinOrder++;
      ok((await host.call('rematch')).ok);
    }
    eq(orders.size, 24, 'orders of play seen in ' + N + ' games');
    // each of these has an expected share of N/4 = 180 or N/3 = 240; a fair draw strays this far about once in a million runs
    for (const n of names) ok(starts[n] > 120 && starts[n] < 245, n + ' started ' + starts[n] + ' of ' + N + ' games');
    for (const k of seatsOfHost) ok(k > 120 && k < 245, 'the host sat in one seat ' + k + ' times of ' + N);
    for (const n of names.slice(1)) ok(after[n] > 170 && after[n] < 315, n + ' played straight after the host in ' + after[n] + ' of ' + N + ' games');
    ok(joinOrder < 70, 'the order people joined in came up ' + joinOrder + ' times of ' + N + ' (expected about 30)');
    console.log('        ' + N + ' games: 24 orders, each between ' + Math.min(...orders.values()) + ' and ' + Math.max(...orders.values()) + ' times; starts ' + names.map((n) => n + ' ' + starts[n]).join(', '));
  });
  await test('five and six seats, bots and open seats are drawn too', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    await a.create('Ann');
    ok((await a.call('opts', { opts: { players: 6, fair: false } })).ok);
    ok((await b.join(a.code, 'Bo')).ok);
    await a.call('seat', { seat: 2, kind: 'bot', level: 'hard' });
    const seen = new Set(), annSeats = new Set();
    for (let g = 0; g < 60; g++) {
      ok((await a.call('start')).ok);
      const v = a.view;
      eq(v.seats.length, 6);
      eq(v.seats.filter((s) => s.kind === 'human').map((s) => s.name).sort(), ['Ann', 'Bo']);
      eq(new Set(v.seats.map((s) => s.name)).size, 6, 'six different names: ' + v.seats.map((s) => s.name));
      eq(new Set(v.seats.map((s) => s.color)).size, 6, 'six different colours');
      eq(v.state.players.map((p) => p.name + p.color), v.seats.map((s) => s.name + s.color));
      seen.add(v.seats.map((s) => s.kind[0]).join(''));
      annSeats.add(v.you);
      ok((await a.call('rematch')).ok);
    }
    eq(annSeats.size, 6, 'the host was drawn into every seat over 60 games');
    ok(seen.size > 8, 'people and bots mix: ' + seen.size + ' patterns');
  });
  await test('seven and eight seats: the lobby grows and shrinks, eight names and colours, the huge island', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    await a.create('Ann');
    ok((await a.call('opts', { opts: { players: 8 } })).ok);
    eq([a.view.opts.players, a.view.seats.length], [8, 8]);
    ok((await b.join(a.code, 'Bo')).ok);
    for (let i = 2; i < 7; i++) ok((await client(store).join(a.code, 'P' + i)).ok, 'person ' + i + ' joins');
    eq(a.view.seats.filter((s) => s.kind === 'human').length, 1, 'the host has not polled yet');
    await a.poll();
    eq(a.view.seats.filter((s) => s.kind === 'human').length, 7);
    eq((await a.call('opts', { opts: { players: 6 } })).reason, 'bad_request', 'seven people do not fit six seats');
    ok((await a.call('opts', { opts: { players: 7 } })).ok, 'seven people fit seven seats');
    eq(a.view.seats.length, 7);
    eq((await client(store).join(a.code, 'Late')).reason, 'full');
    ok((await a.call('opts', { opts: { players: 8 } })).ok);
    const annSeats = new Set();
    for (let g = 0; g < 40; g++) {
      ok((await a.call('start')).ok);
      const v = a.view;
      eq([v.seats.length, v.state.players.length, v.state.big, v.state.huge, v.state.paired, v.state.hexes.length], [8, 8, true, true, true, 44]);
      eq(new Set(v.seats.map((s) => s.name)).size, 8, 'eight different names: ' + v.seats.map((s) => s.name));
      eq(new Set(v.seats.map((s) => s.color)).size, 8, 'eight different colours');
      eq(v.state.players.map((p) => p.name + p.color), v.seats.map((s) => s.name + s.color));
      eq(v.state.supply.wood + v.state.supply.coin, 54, '30 wood and 24 coin in the supply');
      annSeats.add(v.you);
      ok((await a.call('rematch')).ok);
    }
    ok(annSeats.size >= 7, 'the host was drawn into nearly every seat over 40 games: ' + annSeats.size);
  });

  console.log('playing');
  await test('moves: only the seat whose decision it is, illegal moves refused, stale ticks ignored', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo');
    await a.call('seat', { seat: 2, kind: 'bot', level: 'easy' });
    ok((await a.call('start')).ok);
    eq(a.view.phase, 'playing');
    eq(a.view.seats.map((s) => s.kind + ':' + s.name + ':' + (s.level || '')).sort(), ['bot:Maud:medium', 'bot:Osric:easy', 'human:Ann:', 'human:Bo:'], 'the same four sit down, wherever the draw put them');
    eq(a.view.state.players.map((p) => p.name + ':' + p.bot), a.view.seats.map((s) => s.name + ':' + (s.kind === 'human' ? null : s.level)), 'the players mirror the seats');
    eq((await a.call('start')).reason, 'bad_request');
    await b.poll();
    const d = E.decision(a.view.state);
    const humans = [a, b];
    const actor = humans.find((h) => h.seat === d.player), other = humans.find((h) => h !== actor) || a;
    if (actor) {
      eq((await other.call('act', { action: { t: 'place_building', v: 0 } })).reason, 'rule', 'not your move');
      eq((await actor.call('act', { action: { t: 'roll' } })).reason, 'rule', 'wrong kind of move');
      eq((await actor.call('act', { action: { t: 'place_building', v: 'x' } })).ok, false, 'garbage is refused');
      eq((await actor.call('act', { action: null })).reason, 'bad_request');
      const v = actor.view.v;
      eq(await actor.call('tick', { since: v }), { ok: true, same: true }, 'a human decision cannot be ticked');
    } else {
      const v = a.view.v;
      ok((await a.call('tick', { since: v })).ok);
      ok(a.view.v === v + 1);
      const again = await b.call('tick', { since: v });
      ok(again.ok && again.view && again.view.v === v + 1, 'a second tick for the old position changes nothing and returns the current view');
    }
  });
  await test('a bot answers a trade offer inside the same request', async () => {
    const store = memoryStore();
    const a = client(store);
    await a.create('Ann');
    await a.call('start');
    const me = a.seat, to = (me + 1) % 4;
    await playOutUntil(a, (st) => st.phase === 'main' && st.cur === me && E.decision(st).type === 'main' && E.handSize(st, me) > 0);
    const hand = a.view.state.players[me].hand;
    const give = BH.ALL.find((k) => hand[k] > 0), get = BH.ALL.find((k) => k !== give);
    const r = await a.call('act', { action: { t: 'offer_trade', to, give: { [give]: 1 }, get: { [get]: 1 } } });
    ok(r.ok, r.error);
    eq(E.decision(a.view.state), { type: 'main', player: me }, 'the offer is already answered');
    ok(a.view.state.lastTrade && a.view.state.lastTrade.from === me && a.view.state.lastTrade.to === to);
  });
  await test('leaving mid-game hands the seat to a bot; the host can reopen it and a friend takes over', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store), c = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo');
    await a.call('start');
    const bo = seatNamed(a.view, 'Bo'); // wherever the draw seated them
    await b.call('leave');
    await a.poll();
    eq([a.view.seats[bo].kind, a.view.state.players[bo].bot], ['bot', 'medium']);
    eq(new Set(a.view.seats.map((s) => s.name)).size, 4, 'the bot that takes over has a name of its own');
    ok((await a.call('seat', { seat: bo, kind: 'open' })).ok);
    eq([a.view.seats[bo].kind, a.view.state.players[bo].bot], ['open', 'medium'], 'a bot keeps an open seat warm');
    ok((await c.join(a.code, 'Cy')).ok);
    eq([c.seat, c.view.phase, c.view.state.players[bo].name, c.view.state.players[bo].bot], [bo, 'playing', 'Cy', null]);
    eq(c.view.state.players[bo].hand.hidden, undefined, 'the newcomer sees the hand they inherited');
    await playOut([a, c], 400);
    ok(a.view.state.turn > 3, 'the game moved on with the new player');
  });
  await test('two moves landing together: the store refuses the stale write and the retry succeeds', async () => {
    const base = memoryStore();
    let fail = 1;
    const flaky = Object.assign({}, base, { put: async (room, v) => (fail-- > 0 && v != null ? false : base.put(room, v)) });
    const a = client(flaky);
    await a.create('Ann');
    fail = 1;
    ok((await a.call('seat', { seat: 1, kind: 'bot' })).ok, 'one refused write is retried');
    fail = 99;
    eq((await a.call('seat', { seat: 2, kind: 'bot' })).reason, 'conflict', 'endless contention is reported, not swallowed');
  });
  await test('the hosted site without a database says so instead of pretending', async () => {
    const { missingStore } = require('../server/store.js');
    const none = missingStore();
    eq((await handle({ op: 'health' }, none)).json, { ok: true, store: 'none', configured: false });
    const r = await handle({ op: 'create', name: 'Ann' }, none);
    eq([r.status, r.json.reason], [503, 'not_configured']);
  });

  console.log('whole games (hints for people, ticks for bots)');
  const mixes = [[1, 'one person and three bots'], [2, 'two people and two bots'], [4, 'four people']];
  for (const [n, label] of mixes) {
    await test(games + ' games with ' + label + ' finish, nothing private leaks, versions agree', async () => {
      let turns = 0;
      for (let g = 0; g < games; g++) {
        const store = memoryStore();
        const humans = [client(store)];
        await humans[0].create('P0');
        for (let i = 1; i < n; i++) { const c = client(store); ok((await c.join(humans[0].code, 'P' + i)).ok); humans.push(c); }
        for (let i = n; i < 4; i++) await humans[0].call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][(g + i) % 3] });
        ok((await humans[0].call('start')).ok);
        await playOut(humans);
        const v = humans[0].view;
        eq(v.phase, 'over', 'game ' + g + ' did not finish (turn ' + v.state.turn + ')');
        ok(E.vp(v.state, v.state.winner) >= 13, 'winner below 13');
        for (const h of humans) eq([h.view.v, h.view.phase, h.view.state.winner], [v.v, 'over', v.state.winner], 'players disagree at the end');
        ok(v.state.log.length <= 160, 'log is trimmed for clients');
        turns += v.state.turn;
        const back = await humans[0].call('rematch');
        eq([back.view.phase, back.view.state, back.view.seats.map((s) => s.kind).join()], ['lobby', null, humans[0].view.seats.map((s) => s.kind).join()]);
      }
      console.log('        average ' + Math.round(turns / games) + ' turns');
    });
  }

  console.log('five to eight players (the big and huge islands, the paired players turn)');
  for (const [n, people] of [[5, 2], [6, 3], [7, 3], [8, 4]]) {
    const count = Math.max(1, Math.ceil(games / 2));
    await test(count + ' games with ' + n + ' players (' + people + ' people) finish, nothing private leaks, player 2 cannot trade with players', async () => {
      let turns = 0, refused = 0, p2wins = 0;
      for (let g = 0; g < count; g++) {
        const store = memoryStore();
        const humans = [client(store)];
        await humans[0].create('P0');
        ok((await humans[0].call('opts', { opts: { players: n } })).ok);
        eq(humans[0].view.seats.length, n, 'the lobby has ' + n + ' seats');
        for (let i = 1; i < people; i++) { const c = client(store); ok((await c.join(humans[0].code, 'P' + i)).ok); humans.push(c); }
        for (let i = people; i < n; i++) await humans[0].call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][(g + i) % 3] });
        ok((await humans[0].call('start')).ok);
        const st0 = humans[0].view.state;
        eq([st0.players.length, st0.big, st0.paired, !!st0.huge, st0.hexes.length], [n, true, true, n >= 7, n >= 7 ? 44 : 30]);
        let tried = false;
        await playOut(humans, 12000, async (d, actor) => {
          if (!d.paired) return;
          eq([d.player, d.type], [actor.view.state.p2, 'main'], 'the paired decision belongs to player 2');
          eq(d.player, (actor.view.state.cur + (n >= 7 ? 4 : 3)) % n, 'player 2 sits three seats on (four with seven or eight)');
          if (tried) return;
          tried = true;
          const hand = actor.view.state.players[actor.seat].hand;
          const give = BH.ALL.find((k) => hand[k] > 0);
          if (!give) return;
          const v = actor.view.v;
          const r = await actor.call('act', { action: { t: 'offer_trade', to: actor.view.state.cur, give: { [give]: 1 }, get: { [give === 'ore' ? 'wool' : 'ore']: 1 } } });
          eq([r.ok, r.reason], [false, 'rule'], 'player 2 offered a trade');
          await actor.poll();
          eq(actor.view.v, v, 'a refused offer changes nothing');
          refused++;
        });
        const v = humans[0].view;
        eq(v.phase, 'over', 'game ' + g + ' did not finish (turn ' + v.state.turn + ')');
        ok(E.vp(v.state, v.state.winner) >= 13, 'winner below 13');
        for (const h of humans) eq([h.view.v, h.view.phase, h.view.state.winner], [v.v, 'over', v.state.winner], 'players disagree at the end');
        if (v.state.p2 === v.state.winner) p2wins++;
        turns += v.state.turn;
      }
      ok(refused > 0, 'a person never got to act as player 2');
      console.log('        average ' + Math.round(turns / count) + ' turns, ' + refused + ' player-2 offers refused, ' + p2wins + ' won by player 2');
    });
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();

// advance (hints and ticks) until the lead player's view satisfies `until`
async function playOutUntil(lead, until) {
  for (let i = 0; i < 3000 && lead.view.phase === 'playing'; i++) {
    if (until(lead.view.state)) return;
    const d = E.decision(lead.view.state);
    if (d.player === lead.seat) {
      const h = await lead.call('hint');
      const r = await lead.call('act', { action: h.hint.action });
      if (!r.ok) throw new Error('hinted move refused: ' + r.error);
    } else {
      await lead.call('tick', { since: lead.view.v });
    }
  }
  throw new Error('condition never reached');
}
