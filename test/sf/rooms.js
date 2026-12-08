// Server-level tests for Saltwind Isles online rooms: drives server/rooms.js directly (no HTTP,
// memory store), with "players" who only ever see their own view. Usage: node test/sf/rooms.js [games]
const { handle, seating } = require('../../server/rooms.js');
const { memoryStore } = require('../../server/store.js');
const SF = require('../../server/sfcore.js');
const E = SF.E;
const RES = SF.RES;

const games = parseInt(process.argv[2] || '1', 10);
let passed = 0, failed = 0;
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || 'expected') + ': ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); };
const ok = (c, msg) => { if (!c) throw new Error(msg || 'assertion failed'); };
// The seating is drawn when a game starts (the order of play owes nothing to who joined when).
// Most tests here name seats by number, so `test` keeps everyone where they joined; a test that
// calls realDraw() gets the seating as the site draws it, and seated(order) one it chose itself
// (order[i] is the lobby seat that takes seat i).
const drawSeating = seating.order;
const asJoined = (n) => Array.from({ length: n }, (_, i) => i);
const realDraw = () => { seating.order = drawSeating; };
const seated = (order) => { seating.order = () => order.slice(); };
async function test(name, fn) {
  seating.order = asJoined;
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { failed++; console.log('FAIL  ' + name + '\n      ' + (err.stack || err).split('\n').slice(0, 4).join('\n      ')); }
}

// a view must never carry anything its seat may not know
let checked = 0;
function checkPrivate(view, where) {
  ok(JSON.stringify(view).indexOf('"token"') < 0, where + ': a seat token leaked');
  if (view.preview) {
    const pv = view.preview;
    ok(!('rng' in pv) && !('seed' in pv) && !('fog' in pv) && !('devDeck' in pv), where + ': the lobby chart carries more than the chart');
    ok(pv.hexes.every((h) => !h.hidden || (h.terrain === 'sea' && !h.num)), where + ': a hidden hex on the lobby chart shows what it holds');
  }
  const st = view.state;
  if (!st) return;
  checked++;
  eq(view.game, 'seafarers', where + ': the view names its game');
  ok(!('rng' in st) && !('seed' in st), where + ': the dice generator leaked');
  st.players.forEach((pl, q) => {
    if (q === view.you) {
      ok(!('hidden' in pl.hand), where + ': own hand is masked');
      ok(pl.dev.every((c) => c !== '?'), where + ': own cards are masked');
      return;
    }
    ok(RES.every((k) => pl.hand[k] === 0) && Number.isInteger(pl.hand.hidden), where + ': seat ' + view.you + ' can see the hand of seat ' + q);
    ok(pl.dev.every((c) => c === '?') && pl.devNew.every((c) => c === '?'), where + ': seat ' + view.you + ' can see the development cards of seat ' + q);
    if (st.phase !== 'over') eq(pl.vpCards, 0, where + ': hidden victory point cards of seat ' + q + ' leaked');
  });
  ok(st.devDeck.every((c) => c === '?'), where + ': deck order leaked');
  if (st.fog) ok(st.fog.bag.every((c) => c === '?') && st.fog.nums.every((c) => c === '?'), where + ': the fog bag leaked');
  ok(st.hexes.every((h) => !h.hidden || (h.terrain === 'sea' && !h.num)), where + ': a hidden hex shows what it holds');
  ok(st.log.every((en) => !en.secret), where + ': private log text leaked');
}

function client(store) {
  const c = { code: null, token: null, seat: -1, view: null, game: 'seafarers' };
  c.call = async (op, args) => {
    const r = await handle(Object.assign({ op, code: c.code, token: c.token, game: c.game }, args || {}), store);
    const j = r.json;
    if (j.ok && j.view) { c.view = j.view; c.seat = j.view.you; checkPrivate(j.view, op); } // the seat follows the view, as on the page
    return j;
  };
  c.create = async (name, opts) => { const j = await c.call('create', { name, opts }); c.code = j.code; c.token = j.token; c.seat = j.seat; return j; };
  c.join = async (code, name) => { c.code = code; const j = await c.call('join', { name }); if (j.ok) { c.token = j.token; c.seat = j.seat; } return j; };
  c.poll = () => c.call('poll', { since: c.view ? c.view.v : -1, seat: c.seat });
  return c;
}

// A person: mostly what the hint says, now and then any legal move of their own (worked out from
// their own view only), and sometimes an offer to another person, who answers it in turn.
function policy(c, g) {
  const box = { rng: (g * 7919 + c.seat * 104729 + 17) | 0 };
  return async () => {
    const st = c.view.state;
    const d = E.decision(st);
    const roll = SF.rand01(box);
    if (d.type === 'main' && roll < 0.04) {
      const n = st.players.length;
      const h = st.players[c.seat].hand, other = st.players.find((p) => p.id !== c.seat && p.id === (c.seat + 1 + Math.floor(SF.rand01(box) * (n - 1))) % n);
      const give = RES.find((k) => h[k] > 0), get = RES.find((k) => k !== give);
      if (give && other) {
        const r = await c.call('act', { action: { t: 'offer_trade', to: other.id, give: { [give]: 1 }, get: { [get]: 1 } } });
        if (r.ok) return 'offer';
        // as player 2 of a paired turn the offer is refused, with the reason in plain words
        if (d.paired) ok(r.reason === 'rule' && /only with the supply/.test(r.error), 'player 2 offer: ' + r.error);
      }
    }
    if (roll > 0.85 && d.type !== 'setup_building' && d.type !== 'setup_route') {
      const a = E.randomAction(st, box);
      if (a && a.t !== 'offer_trade') {
        const r = await c.call('act', { action: a });
        if (r.ok) return 'random';
      }
    }
    const h = await c.call('hint');
    ok(h.ok && h.hint && h.hint.action, 'no hint for seat ' + c.seat + ' on ' + d.type);
    const r = await c.call('act', { action: h.hint.action });
    ok(r.ok, 'hinted move refused: ' + r.error + ' ' + JSON.stringify(h.hint.action));
    return 'hint';
  };
}

// plays a room to the end: people follow their policy, bots are ticked by whoever is first
async function playOut(humans, g, maxSteps) {
  const lead = humans[0];
  const moves = new Map(humans.map((h) => [h, policy(h, g)]));
  const tally = { hint: 0, random: 0, offer: 0, tick: 0 };
  for (const h of humans) await h.poll(); // the start drew the seating: everyone learns their seat
  let steps = 0, lastV = lead.view.v;
  while (lead.view.phase === 'playing' && steps++ < (maxSteps || 8000)) {
    const d = E.decision(lead.view.state);
    const actor = humans.find((h) => h.seat === d.player);
    if (actor && d.paired) tally.p2 = (tally.p2 || 0) + 1; // a person's move as player 2 of a paired turn
    if (actor) {
      await actor.poll();
      tally[await moves.get(actor)()]++;
    } else {
      const r = await lead.call('tick', { since: lead.view.v, n: 3 });
      ok(r.ok, 'tick failed: ' + r.error);
      tally.tick++;
    }
    await lead.poll();
    ok(lead.view.v > lastV, 'the room did not advance at step ' + steps + ' (' + d.type + ' for seat ' + d.player + ')');
    lastV = lead.view.v;
  }
  for (const h of humans) await h.poll();
  return tally;
}

// advance (hints for the people given, ticks for bots) until the lead player's view satisfies `until`
async function playOutUntil(lead, until, others) {
  const people = [lead].concat(others || []);
  for (let i = 0; i < 4000 && lead.view.phase === 'playing'; i++) {
    if (until(lead.view.state)) return;
    const d = E.decision(lead.view.state);
    const actor = people.find((h) => h.seat === d.player);
    if (actor) {
      if (actor !== lead) await actor.poll();
      const h = await actor.call('hint');
      const r = await actor.call('act', { action: h.hint.action });
      if (!r.ok) throw new Error('hinted move refused: ' + r.error);
      if (actor !== lead) await lead.poll();
    } else {
      await lead.call('tick', { since: lead.view.v });
    }
  }
  throw new Error('condition never reached');
}

(async () => {
  console.log('lobby');
  await test('create a seafarers room: options per scenario, a real chart to look at, people join', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    const cr = await a.create('Ann', { scenario: 'mist', target: 12, fair: false, junk: 1 });
    ok(cr.ok && /^[A-HJ-NP-Z2-9]{5}$/.test(cr.code), 'code ' + cr.code);
    eq([a.view.game, a.view.phase, a.view.seats.map((s) => s.kind)], ['seafarers', 'lobby', ['human', 'open', 'open', 'open']]);
    eq(a.view.opts, { players: 4, scenario: 'mist', target: 12, shuffleTiles: true, shuffleNumbers: true, shufflePorts: true, fair: false });
    const pv = a.view.preview;
    ok(pv && pv.scenario === 'mist' && pv.hexes.length > 20 && pv.grid && Number.isInteger(pv.deal), 'the lobby carries the chart');
    ok(pv.hexes.some((h) => h.hidden), 'the mist is still hidden on the lobby chart');
    ok((await b.join(cr.code.toLowerCase(), 'Bo')).ok);
    eq([b.seat, b.view.game, b.view.preview.deal], [1, 'seafarers', pv.deal], 'everyone sees the same chart');
    // the options: scenario ids are checked against SF.SCENARIOS, targets 0 (scenario default) or 10..16
    ok((await a.call('opts', { opts: { scenario: 'atlantis', target: 9 } })).ok);
    ok((await a.call('opts', { opts: { scenario: '__proto__', target: 12.5 } })).ok, 'no prototype names');
    eq([a.view.opts.scenario, a.view.opts.target], ['mist', 12], 'unknown scenario and target ignored');
    ok((await a.call('opts', { opts: { target: 0 } })).ok);
    eq([a.view.opts.target, a.view.preview.deal], [0, pv.deal], 'the points to win do not deal a new chart');
    ok((await a.call('opts', { opts: { scenario: 'scattered' } })).ok);
    ok(a.view.preview.deal !== pv.deal && a.view.preview.scenario === 'scattered', 'a new scenario deals a new chart');
    const d1 = a.view.preview.deal;
    ok((await a.call('opts', { opts: {}, redeal: true })).ok);
    ok(a.view.preview.deal !== d1, 'the host can deal again');
    eq((await b.call('opts', { opts: {}, redeal: true })).reason, 'host_only');
    eq((await b.call('opts', { opts: { scenario: 'random' } })).reason, 'host_only');
    eq((await b.call('seat', { seat: 2, kind: 'bot' })).reason, 'host_only');
    eq((await b.call('start')).reason, 'host_only');
    ok((await a.call('seat', { seat: 2, kind: 'bot', level: 'hard' })).ok);
    eq(a.view.seats[2], { kind: 'bot', name: 'Tobin', color: 'ivory', level: 'hard', online: true });
    ok((await b.call('me', { name: 'Bobby', color: 'ivory' })).ok);
    eq([b.view.seats[1].color, b.view.seats[2].color], ['ivory', 'azure']);
    // the chart in the lobby is the chart the game is played on
    const chart = JSON.stringify(a.view.preview.hexes);
    ok((await a.call('start')).ok);
    ok(!a.view.preview, 'no lobby chart once the game is on');
    eq(JSON.stringify(a.view.state.hexes), chart, 'the game is played on the chart shown in the lobby');
    eq([a.view.state.scenario, a.view.state.target], ['scattered', SF.scenario('scattered').target], 'target 0 is the scenario default');
    eq(a.view.state.players.map((p) => [p.name, p.color, p.bot]), [['Ann', 'crimson', null], ['Bobby', 'ivory', null], ['Tobin', 'azure', 'hard'], ['Greer', 'onyx', 'medium']]);
  });

  await test('the art variation of a chart says nothing about its seed (and so nothing about the dice)', async () => {
    const store = memoryStore();
    let derived = 0;
    for (let i = 0; i < 3; i++) {
      const a = client(store);
      await a.create('Ann', { scenario: 'random' });
      const art = a.view.preview.artSeed;
      ok((await a.call('start')).ok);
      eq(a.view.state.artSeed, art, 'the game is painted as the lobby chart was');
      const room = await store.get(a.code);
      if (art === (Math.imul(room.state.seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) % 9973) derived++;
    }
    ok(derived < 3, 'artSeed is drawn apart from the seed');
  });

  await test('a code from the other game is refused with the game it belongs to, and nobody is seated', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    await a.create('Ann');
    const ck = client(store);
    ck.game = undefined; // a Cities & Knights page says nothing about its game
    const r = await ck.join(a.code, 'Cy');
    eq([r.ok, r.reason, r.game], [false, 'wrong_game', 'seafarers']);
    ok(/Saltwind Isles/.test(r.error), r.error);
    ck.game = 'cities';
    eq((await ck.join(a.code, 'Cy')).game, 'seafarers');
    // and the other way round
    const host = client(store);
    host.game = undefined;
    const made = await host.create('Hal');
    eq(made.view.game, 'cities', 'a request that names no game makes a Cities & Knights room');
    ok(!made.view.preview && !('scenario' in made.view.opts), 'with its own options');
    const w = await b.join(host.code, 'Bo');
    eq([w.reason, w.game], ['wrong_game', 'cities']);
    await host.poll();
    eq(host.view.seats.map((s) => s.kind), ['human', 'open', 'open', 'open'], 'the refused joins took no seat');
    // a poll for the wrong game says so too (before it looks at the token)
    const p = await handle({ op: 'poll', code: host.code, token: host.token, since: -1, game: 'seafarers' }, store);
    eq([p.json.reason, p.json.game], ['wrong_game', 'cities']);
  });

  await test('removing a player locks them out; leaving reopens the seat and passes the host on', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store), c = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo'); await c.join(a.code, 'Cy');
    ok((await a.call('seat', { seat: 1, kind: 'open' })).ok);
    eq((await b.poll()).reason, 'forbidden');
    eq((await handle({ op: 'act', code: a.code, token: 'nope', game: 'seafarers', action: { t: 'roll' } }, store)).json.reason, 'forbidden');
    await a.call('leave');
    await c.poll();
    eq([c.view.host, c.view.seats.map((s) => s.kind)], [2, ['open', 'open', 'human', 'open']]);
    ok(c.view.preview, 'the chart stays for the new host');
    await c.call('leave');
    eq((await handle({ op: 'poll', code: a.code, token: c.token, since: -1, game: 'seafarers' }, store)).json.reason, 'not_found', 'an empty room is deleted');
  });

  console.log('playing');
  await test('moves: only the seat whose decision it is, illegal moves refused, stale ticks ignored', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo');
    await a.call('seat', { seat: 2, kind: 'bot', level: 'easy' });
    ok((await a.call('start')).ok);
    eq([a.view.phase, a.view.seats.map((s) => s.kind), a.view.state.players.map((p) => p.bot)], ['playing', ['human', 'human', 'bot', 'bot'], [null, null, 'easy', 'medium']]);
    eq((await a.call('start')).reason, 'bad_request');
    eq((await a.call('opts', { opts: { target: 16 } })).reason, 'bad_request', 'options are fixed once the game starts');
    eq((await a.call('me', { color: 'onyx' })).reason, 'bad_request', 'so are colours');
    await b.poll();
    // bots first, until a person is to place
    while (!['human'].includes(a.view.seats[E.decision(a.view.state).player].kind)) await a.call('tick', { since: a.view.v });
    await b.poll();
    const d = E.decision(a.view.state);
    const actor = [a, b].find((h) => h.seat === d.player), other = [a, b].find((h) => h !== actor);
    const spot = E.setupSpots(actor.view.state)[0];
    eq((await other.call('act', { action: { t: 'place_building', v: spot } })).reason, 'rule', 'not your move');
    eq((await actor.call('act', { action: { t: 'roll' } })).reason, 'rule', 'wrong kind of move');
    eq((await actor.call('act', { action: { t: 'place_building', v: 'x' } })).ok, false, 'garbage is refused');
    eq((await actor.call('act', { action: null })).reason, 'bad_request');
    eq((await actor.call('act', { action: { t: 'place_building', v: spot, pad: 'x'.repeat(3000) } })).reason, 'bad_request', 'an oversized move is not read');
    eq(await actor.call('tick', { since: actor.view.v }), { ok: true, same: true }, 'a human decision cannot be ticked');
    ok((await actor.call('act', { action: { t: 'place_building', v: spot } })).ok);
    eq(actor.view.state.buildings[spot], { p: actor.seat, type: 'settlement' }, 'the move is in the answer');
    await other.poll();
    eq(other.view.state.buildings[spot], { p: actor.seat, type: 'settlement' }, 'and in the other person\'s next poll');
  });

  await test('version contention: concurrent ticks move one bot once; a refused write is retried, endless contention reported', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo');
    ok((await a.call('start')).ok);
    await playOutUntil(a, (st) => a.view.seats[E.decision(st).player].kind === 'bot', [b]);
    await b.poll();
    const v = a.view.v;
    const [ra, rb] = await Promise.all([a.call('tick', { since: v }), b.call('tick', { since: v })]);
    ok(ra.ok && rb.ok, 'both ticks answered');
    eq([ra.view && ra.view.v, rb.view && rb.view.v], [v + 1, v + 1], 'one bot move between them, both see it');
    // a write that loses the race is retried on the fresh room
    const base = memoryStore();
    let fail = 0;
    const flaky = Object.assign({}, base, { put: async (room, ver) => (fail-- > 0 && ver != null ? false : base.put(room, ver)) });
    const c = client(flaky);
    await c.create('Cy');
    fail = 1;
    ok((await c.call('opts', { opts: { scenario: 'random' } })).ok, 'one refused write is retried');
    eq(c.view.opts.scenario, 'random');
    fail = 99;
    eq((await c.call('seat', { seat: 2, kind: 'bot' })).reason, 'conflict', 'endless contention is reported, not swallowed');
  });

  await test('trades: a bot answers inside the request; an offer to a person waits for their answer', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo');
    await a.call('start');
    await playOutUntil(a, (st) => st.phase === 'main' && st.cur === 0 && E.decision(st).type === 'main' && RES.filter((k) => st.players[0].hand[k] > 0).length >= 2, [b]);
    let hand = a.view.state.players[0].hand;
    let give = RES.find((k) => hand[k] > 0), get = RES.find((k) => k !== give);
    let r = await a.call('act', { action: { t: 'offer_trade', to: 2, give: { [give]: 1 }, get: { [get]: 1 } } });
    ok(r.ok, r.error);
    eq(E.decision(a.view.state), { type: 'main', player: 0 }, 'the bot has already answered');
    ok(a.view.state.lastTrade && a.view.state.lastTrade.from === 0 && a.view.state.lastTrade.to === 2);
    await b.poll();
    hand = a.view.state.players[0].hand;
    give = RES.find((k) => hand[k] > 0); get = RES.find((k) => k !== give);
    const theirs = b.view.state.players[1].hand;
    get = RES.find((k) => k !== give && theirs[k] > 0) || get;
    r = await a.call('act', { action: { t: 'offer_trade', to: 1, give: { [give]: 1 }, get: { [get]: 1 } } });
    ok(r.ok, r.error);
    const d = E.decision(a.view.state);
    eq([d.type, d.player, d.from], ['trade_response', 1, 0], 'the person has the offer');
    eq(await a.call('tick', { since: a.view.v }), { ok: true, same: true }, 'nobody can tick a person\'s answer');
    eq((await a.call('act', { action: { t: 'end_turn' } })).reason, 'rule', 'the asker waits for the answer');
    await b.poll();
    const before = [a.view.state.players[0].hand[give], b.view.state.players[1].hand[get]];
    const can = b.view.state.players[1].hand[get] >= 1;
    ok((await b.call('act', { action: { t: 'respond', accept: true } })).ok);
    await a.poll();
    eq([a.view.state.lastTrade.to, a.view.state.lastTrade.accepted], [1, can]);
    if (can) eq([a.view.state.players[0].hand[give], b.view.state.players[1].hand[get]], [before[0] - 1, before[1] - 1], 'one card each way');
    eq(a.view.state.players[1].hand.hidden, E.handSize(b.view.state, 1), 'the asker sees only a count of the other hand');
  });

  await test('leaving mid-game hands the seat to a bot; the host can reopen it and a friend takes over', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store), c = client(store);
    await a.create('Ann', { scenario: 'outer_isles' }); await b.join(a.code, 'Bo');
    await a.call('start');
    await b.call('leave');
    await a.poll();
    eq([a.view.seats[1].kind, a.view.seats[1].name, a.view.state.players[1].bot], ['bot', 'Marina', 'medium']);
    ok((await a.call('seat', { seat: 1, kind: 'open' })).ok);
    eq([a.view.seats[1].kind, a.view.state.players[1].bot], ['open', 'medium'], 'a bot keeps an open seat warm');
    await playOutUntil(a, (st) => st.phase !== 'setup');
    ok((await c.join(a.code, 'Cy')).ok);
    eq([c.seat, c.view.phase, c.view.state.players[1].name, c.view.state.players[1].bot], [1, 'playing', 'Cy', null]);
    eq(c.view.state.players[1].hand.hidden, undefined, 'the newcomer sees the hand they inherited');
    await playOut([a, c], 0, 500);
    ok(a.view.state.turn > 4, 'the game moved on with the new player');
  });

  await test('the bots keep their per-turn notes in the room (a fresh process would forget them)', async () => {
    const store = memoryStore();
    const a = client(store);
    await a.create('Ann');
    for (let i = 1; i < 4; i++) await a.call('seat', { seat: i, kind: 'bot', level: 'hard' });
    await a.call('start');
    let saw = false;
    for (let i = 0; i < 1500 && !saw && a.view.phase === 'playing'; i++) {
      const d = E.decision(a.view.state);
      if (d.player === 0) { const h = await a.call('hint'); await a.call('act', { action: h.hint.action }); }
      else await a.call('tick', { since: a.view.v });
      const room = await store.get(a.code);
      saw = !!(room.mem && Object.keys(room.mem.by).length && room.state.phase === 'main');
    }
    ok(saw, 'room.mem holds the bots\' notes for the turn');
  });

  console.log('seating (the order of play)');
  await test('start draws the seating: everyone keeps their name and colour, the host their chair, and each page learns its new seat', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store), c = client(store);
    await a.create('Ann', { fair: false }); await b.join(a.code, 'Bo'); await c.join(a.code, 'Cy');
    ok((await a.call('seat', { seat: 3, kind: 'bot', level: 'hard' })).ok);
    const lobby = a.view.seats.map((s) => [s.name, s.color, s.kind, s.level].join());
    seated([3, 2, 0, 1]); // seat 0 goes to the bot, 1 to Cy, 2 to Ann, 3 to Bo
    ok((await a.call('start')).ok);
    eq(a.view.seats.map((s) => [s.name, s.color, s.kind, s.level].join()), [lobby[3], lobby[2], lobby[0], lobby[1]]);
    eq([a.view.you, a.view.host, a.seat], [2, 2, 2], 'the host is told their new seat in the answer, and still hosts');
    eq(a.view.state.players.map((p) => p.name + ',' + p.color), a.view.seats.map((s) => s.name + ',' + s.color), 'the players are the seats');
    eq(a.view.state.players.map((p) => p.bot || null), ['hard', null, null, null]);
    eq(a.view.seats.map((s) => s.online), [true, true, true, true], 'nobody drops offline for having moved');
    eq(b.seat, 1, 'Bo\'s page still believes in seat 1 until its next poll');
    await b.poll(); await c.poll();
    eq([b.seat, b.view.you, c.seat, c.view.you, b.view.host, c.view.host], [3, 3, 1, 1, 2, 2]);
    const d = E.decision(a.view.state);
    for (const h of [a, b, c]) eq(!!(await h.call('hint')).hint, h.seat === d.player, 'a hint only for the seat to move');
    eq((await b.call('seat', { seat: 0, kind: 'bot' })).reason, 'host_only', 'the host is still the host, and only the host');
    ok((await a.call('seat', { seat: 0, kind: 'bot', level: 'easy' })).ok);
  });
  await test('the order of play is drawn afresh for every game: all 24 orders of four people turn up, and nobody starts more than their share', async () => {
    realDraw();
    const store = memoryStore();
    const names = ['Ann', 'Bo', 'Cy', 'Di'];
    const people = names.map(() => client(store));
    const host = people[0];
    await host.create(names[0], { fair: false }); // a quicker deal: this test is about seats
    for (let i = 1; i < 4; i++) ok((await people[i].join(host.code, names[i])).ok);
    const N = 480, orders = new Map(), starts = {}, hostSeats = [0, 0, 0, 0];
    let joinOrder = 0;
    for (let g = 0; g < N; g++) {
      ok((await host.call('start')).ok);
      const v = host.view, first = E.decision(v.state).player; // whoever places first starts
      eq([v.host, v.seats[v.you].name], [v.you, 'Ann'], 'the host stays the host');
      const order = v.seats.map((s, i) => v.seats[(first + i) % 4].name); // who plays after whom
      eq(order.slice().sort(), names, 'the same four people');
      orders.set(order.join(), (orders.get(order.join()) || 0) + 1);
      starts[order[0]] = (starts[order[0]] || 0) + 1;
      hostSeats[v.you]++;
      if (order.join() === names.join()) joinOrder++;
      ok((await host.call('rematch')).ok);
    }
    eq(orders.size, 24, 'orders of play seen in ' + N + ' games');
    // each has an expected share of N/4 = 120; a fair draw strays this far about once in ten million runs
    for (const n of names) ok(starts[n] > 68 && starts[n] < 172, n + ' started ' + starts[n] + ' of ' + N + ' games');
    for (const k of hostSeats) ok(k > 68 && k < 172, 'the host sat in one seat ' + k + ' times of ' + N);
    ok(joinOrder < 50, 'the order people joined in came up ' + joinOrder + ' times of ' + N + ' (expected about 20)');
    console.log('        ' + N + ' games: 24 orders, each between ' + Math.min(...orders.values()) + ' and ' + Math.max(...orders.values()) + ' times; starts ' + names.map((n) => n + ' ' + starts[n]).join(', '));
  });

  console.log('whole games (a policy for people, ticks for bots)');
  const mixes = [[1, 'one person and three bots'], [2, 'two people and two bots'], [4, 'four people']];
  for (const sc of SF.SCENARIOS) {
    for (const [n, label] of mixes) {
      await test(sc.id + ': ' + games + ' game' + (games === 1 ? '' : 's') + ' with ' + label + ' finish, nothing private leaks, versions agree', async () => {
        realDraw();
        let turns = 0;
        const tally = {};
        for (let g = 0; g < games; g++) {
          const store = memoryStore();
          const humans = [client(store)];
          await humans[0].create('P0', { scenario: sc.id });
          for (let i = 1; i < n; i++) { const c = client(store); ok((await c.join(humans[0].code, 'P' + i)).ok); humans.push(c); }
          for (let i = n; i < 4; i++) await humans[0].call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][(g + i) % 3] });
          ok((await humans[0].call('start')).ok);
          eq(humans[0].view.state.scenario, sc.id);
          const t = await playOut(humans, g + n * 31);
          for (const k in t) tally[k] = (tally[k] || 0) + t[k];
          const v = humans[0].view;
          eq(v.phase, 'over', 'game ' + g + ' did not finish (turn ' + v.state.turn + ')');
          ok(E.vp(v.state, v.state.winner) >= v.state.target, 'the final score as everyone sees it reaches the target (victory point cards turned up)');
          for (const h of humans) eq([h.view.v, h.view.phase, h.view.state.winner], [v.v, 'over', v.state.winner], 'players disagree at the end');
          ok(v.state.log.length <= 160, 'log is trimmed for clients');
          turns += v.state.turn;
          const back = await humans[0].call('rematch');
          eq([back.view.phase, back.view.state, back.view.seats.map((s) => s.kind).join(), back.view.preview && back.view.preview.scenario], ['lobby', null, humans[0].view.seats.map((s) => s.kind).join(), sc.id]);
        }
        console.log('        average ' + Math.round(turns / games) + ' turns; people moved ' + JSON.stringify(tally));
      });
    }
  }

  console.log('five and six players');
  await test('a room for 5 or 6: that many seats, the 5–6 chart in the lobby (the mist still hidden), a paired game', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    await a.create('Ann', { players: 5, scenario: 'outer_isles' });
    eq([a.view.opts.players, a.view.seats.length], [5, 5]);
    const small = SF.E.newGame({ seed: 1, scenario: 'outer_isles' }).grid.length;
    const big5 = SF.E.newGame({ seed: 1, scenario: 'outer_isles', players: Array.from({ length: 5 }, (_, i) => ({ name: 'x' + i })) });
    eq(a.view.preview.grid.length, big5.grid.length, 'the lobby shows the 5–6 chart');
    ok(big5.grid.length !== small);
    eq(a.view.preview.islands.find((I) => I.home).hexes.length, 30, 'the 30-hex island');
    const d1 = a.view.preview.deal;
    ok((await a.call('opts', { opts: { players: 6, scenario: 'mist' } })).ok);
    eq(a.view.seats.length, 6);
    ok(a.view.preview.deal !== d1, 'six seats and a new scenario deal a new chart');
    ok(a.view.preview.hexes.filter((h) => h.hidden).length === 25, 'the 25 spaces of mist are hidden in the lobby');
    ok((await b.join(a.code, 'Bo')).ok);
    for (let i = 2; i < 6; i++) ok((await a.call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][i % 3] })).ok);
    eq(a.view.seats.map((s) => s.kind), ['human', 'human', 'bot', 'bot', 'bot', 'bot']);
    eq(a.view.seats.map((s) => s.name), ['Ann', 'Bo', 'Tobin', 'Greer', 'Pike', 'Isla']);
    ok((await a.call('start')).ok);
    const st = a.view.state;
    eq([st.players.length, st.paired, st.p2, st.supply.ore, st.devDeck.length], [6, true, null, 24, 34]);
    ok(st.hexes.filter((h) => h.hidden).length === 25 && st.fog.bag.every((x) => x === '?'), 'the fog stays hidden once the game is on');
    // play until some person is player 2, and check what they may and may not do
    await playOutUntil(a, (s) => s.p2 != null && [0, 1].includes(s.p2) && !s.pending.length, [b]);
    const who = [a, b].find((c) => c.seat === a.view.state.p2);
    await who.poll();
    const d = E.decision(who.view.state);
    eq([d.type, d.player, d.paired], ['main', who.seat, true]);
    const r1 = await who.call('act', { action: { t: 'roll' } });
    eq(r1.reason, 'rule', 'player 2 does not roll');
    const r2 = await who.call('act', { action: { t: 'offer_trade', to: (who.seat + 1) % 6, give: { wood: 1 }, get: { ore: 1 } } });
    eq(r2.reason, 'rule', 'player 2 does not trade with players');
    const h = await who.call('hint');
    ok(h.ok && h.hint.action && h.hint.action.t !== 'offer_trade' && h.hint.action.t !== 'roll', 'the hint suits player 2');
    const cur = who.view.state.cur;
    ok((await who.call('act', { action: { t: 'end_turn' } })).ok);
    if (who.view.state.phase !== 'over') eq([who.view.state.cur, who.view.state.p2], [(cur + 1) % 6, null], 'the turn passes on');
  });
  for (const n of [5, 6]) {
    for (const sc of SF.SCENARIOS) {
      const people = n === 6 && sc.id === 'mist' ? 6 : 2;
      await test(sc.id + ' with ' + n + ' seats: a whole game with ' + people + ' people and ' + (n - people) + ' bots finishes, nothing private leaks to any seat', async () => {
        realDraw();
        const store = memoryStore();
        const humans = [client(store)];
        await humans[0].create('P0', { scenario: sc.id, players: n });
        for (let i = 1; i < people; i++) { const c = client(store); ok((await c.join(humans[0].code, 'P' + i)).ok); humans.push(c); }
        for (let i = people; i < n; i++) await humans[0].call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][i % 3] });
        ok((await humans[0].call('start')).ok);
        eq([humans[0].view.state.players.length, humans[0].view.state.paired], [n, true]);
        const t = await playOut(humans, n * 17 + sc.id.length, 20000);
        const v = humans[0].view;
        eq(v.phase, 'over', 'the game did not finish (turn ' + v.state.turn + ')');
        ok(E.vp(v.state, v.state.winner) >= v.state.target, 'the winner reaches the target');
        for (const h of humans) eq([h.view.v, h.view.state.winner], [v.v, v.state.winner], 'players disagree at the end');
        ok((t.p2 || 0) > 0, 'people took player-2 parts');
        console.log('        ' + v.state.turn + ' turns; people moved ' + JSON.stringify(t));
      });
    }
  }

  console.log('seven and eight players');
  await test('a room for 7 or 8: that many seats, the 7–8 chart in the lobby (the mist still hidden), a paired game with player 2 four seats on', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    await a.create('Ann', { players: 7, scenario: 'outer_isles' });
    eq([a.view.opts.players, a.view.seats.length], [7, 7]);
    eq(a.view.preview.islands.find((I) => I.home).hexes.length, 44, 'the lobby shows the 44-hex island');
    const d1 = a.view.preview.deal;
    ok((await a.call('opts', { opts: { players: 8, scenario: 'mist' } })).ok);
    eq(a.view.seats.length, 8);
    ok(a.view.preview.deal !== d1, 'eight seats and a new scenario deal a new chart');
    eq(a.view.preview.hexes.filter((h) => h.hidden).length, 35, 'the 35 spaces of mist are hidden in the lobby');
    ok((await b.join(a.code, 'Bo')).ok);
    for (let i = 2; i < 8; i++) ok((await a.call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][i % 3] })).ok);
    eq(a.view.seats.map((s) => s.kind), ['human', 'human', 'bot', 'bot', 'bot', 'bot', 'bot', 'bot']);
    eq(a.view.seats.map((s) => s.name), ['Ann', 'Bo', 'Tobin', 'Greer', 'Pike', 'Isla', 'Jory', 'Kestrel']);
    eq(new Set(a.view.seats.map((s) => s.color)).size, 8, 'eight colours');
    ok((await a.call('opts', { opts: { players: 9 } })).ok);
    eq(a.view.seats.length, 8, 'nine is not a choice');
    ok((await a.call('start')).ok);
    const st = a.view.state;
    eq([st.players.length, st.paired, st.huge, st.p2, st.supply.ore, st.devDeck.length], [8, true, true, null, 30, 43]);
    ok(st.hexes.filter((h) => h.hidden).length === 35 && st.fog.bag.every((x) => x === '?'), 'the fog stays hidden once the game is on');
    await playOutUntil(a, (s) => s.p2 != null && [0, 1].includes(s.p2) && !s.pending.length, [b]);
    const who = [a, b].find((c) => c.seat === a.view.state.p2);
    await who.poll();
    eq(who.view.state.p2, (who.view.state.cur + 4) % 8, 'player 2 is four seats on');
    const d = E.decision(who.view.state);
    eq([d.type, d.player, d.paired], ['main', who.seat, true]);
    eq((await who.call('act', { action: { t: 'roll' } })).reason, 'rule', 'player 2 does not roll');
    eq((await who.call('act', { action: { t: 'offer_trade', to: (who.seat + 1) % 8, give: { wood: 1 }, get: { ore: 1 } } })).reason, 'rule', 'player 2 does not trade with players');
    const h = await who.call('hint');
    ok(h.ok && h.hint.action && h.hint.action.t !== 'offer_trade' && h.hint.action.t !== 'roll', 'the hint suits player 2');
    const cur = who.view.state.cur;
    ok((await who.call('act', { action: { t: 'end_turn' } })).ok);
    if (who.view.state.phase !== 'over') eq([who.view.state.cur, who.view.state.p2], [(cur + 1) % 8, null], 'the turn passes on');
  });
  for (const n of [7, 8]) {
    for (const sc of SF.SCENARIOS) {
      const people = n === 8 && sc.id === 'random' ? 8 : 3;
      await test(sc.id + ' with ' + n + ' seats: a whole game with ' + people + ' people and ' + (n - people) + ' bots finishes, nothing private leaks to any seat', async () => {
        realDraw();
        const store = memoryStore();
        const humans = [client(store)];
        await humans[0].create('P0', { scenario: sc.id, players: n });
        for (let i = 1; i < people; i++) { const c = client(store); ok((await c.join(humans[0].code, 'P' + i)).ok); humans.push(c); }
        for (let i = people; i < n; i++) await humans[0].call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][i % 3] });
        ok((await humans[0].call('start')).ok);
        eq([humans[0].view.state.players.length, humans[0].view.state.paired, humans[0].view.state.huge], [n, true, true]);
        const t = await playOut(humans, n * 17 + sc.id.length, 30000);
        const v = humans[0].view;
        eq(v.phase, 'over', 'the game did not finish (turn ' + v.state.turn + ')');
        ok(E.vp(v.state, v.state.winner) >= v.state.target, 'the winner reaches the target');
        for (const h of humans) eq([h.view.v, h.view.state.winner], [v.v, v.state.winner], 'players disagree at the end');
        ok((t.p2 || 0) > 0, 'people took player-2 parts');
        console.log('        ' + v.state.turn + ' turns; people moved ' + JSON.stringify(t));
      });
    }
  }

  console.log(`\n${passed} passed, ${failed} failed (${checked} views checked for privacy)`);
  process.exit(failed ? 1 : 0);
})();
