// Server-level tests for Corsair Reach online rooms: drives server/rooms.js directly (no HTTP,
// memory store), with "players" who only ever see their own view. Usage: node test/ep/rooms.js [games]
const { handle, GAMES, seating } = require('../../server/rooms.js');
const { memoryStore } = require('../../server/store.js');
const EP = require('../../server/epcore.js');
const BH = globalThis.BH;
const E = EP.E;
const RES = EP.RES;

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
// every answer, views or not
function checkResponse(j, where) {
  const json = JSON.stringify(j);
  ok(!/"(seed|rng)":/.test(json), where + ': the seed or the dice generator in an answer');
  const bags = json.match(/"bags":[^}]*\}?/g) || [];
  ok(bags.every((m) => /^"bags":\{"parrot":\{"tiles":\d+,"discs":\d+\}$/.test(m)), where + ': a region bag in an answer ' + bags.join(' '));
}
function checkPrivate(view, where) {
  const json = JSON.stringify(view);
  ok(json.indexOf('"token"') < 0, where + ': a seat token leaked');
  ok(!/"(seed|rng)"/.test(json), where + ': the seed or the dice generator leaked');
  ok(!/"(tiles|discs)":\[/.test(json), where + ': a region bag leaked');
  ok(!/"fixed":\[/.test(json), where + ': test dice in a view');
  if (view.preview) {
    const pv = view.preview;
    ok(!('bags' in pv) && !('rng' in pv) && !('seed' in pv), where + ': the lobby chart carries more than the chart');
    ok(pv.hexes.every((h) => !h.hidden || (h.terrain == null && !h.num)), where + ': an unexplored hex on the lobby chart shows what it holds');
  }
  const st = view.state;
  if (!st) return;
  checked++;
  eq(view.game, 'explorers', where + ': the view names its game');
  eq(st.game, 'explorers', where + ': the state names its game');
  ok(!('rng' in st) && !('seed' in st), where + ': the dice generator leaked');
  ok(Number.isInteger(st.bags.parrot.tiles) && Number.isInteger(st.bags.goose.discs) && Number.isInteger(st.bags.lairs), where + ': the bags are not counts');
  st.players.forEach((pl, q) => {
    if (q === view.you) { ok(!('hidden' in pl.hand), where + ': own hand is masked'); return; }
    ok(RES.every((k) => pl.hand[k] === 0) && Number.isInteger(pl.hand.hidden), where + ': seat ' + view.you + ' can see the hand of seat ' + q);
  });
  ok(st.hexes.every((h) => !h.hidden || (h.terrain == null && !h.num)), where + ': an unexplored hex shows what it holds');
  ok(st.log.every((en) => !en.secret), where + ': private log text leaked');
}

function client(store, game) {
  const c = { code: null, token: null, seat: -1, view: null, game: game === undefined ? 'explorers' : game };
  c.call = async (op, args) => {
    const r = await handle(Object.assign({ op, code: c.code, token: c.token, game: c.game }, args || {}), store);
    const j = r.json;
    ok(r.status !== 500, op + ' crashed the server: ' + (r.cause && r.cause.stack));
    if (c.game === 'explorers') checkResponse(j, op);
    if (j.ok && j.view) { c.view = j.view; c.seat = j.view.you; if (c.game === 'explorers') checkPrivate(j.view, op); } // the seat follows the view, as on the page
    if (j.ok && j.hint && c.game === 'explorers') ok(!('fixed' in (j.hint.action || {})), 'a hint names its dice');
    return j;
  };
  c.create = async (name, opts) => { const j = await c.call('create', { name, opts }); c.code = j.code; c.token = j.token; c.seat = j.seat; return j; };
  c.join = async (code, name) => { c.code = code; const j = await c.call('join', { name }); if (j.ok) { c.token = j.token; c.seat = j.seat; } return j; };
  c.poll = () => c.call('poll', { since: c.view ? c.view.v : -1, seat: c.seat });
  return c;
}

// A person: mostly what the hint says, now and then any legal move of their own (worked out from
// their own view only), and sometimes an offer to everyone, which bots and people answer in turn.
function policy(c, g) {
  const box = { rng: (g * 7919 + c.seat * 104729 + 17) | 0 };
  return async () => {
    const st = c.view.state;
    const d = E.decision(st);
    const roll = BH.rand(box);
    if (d.type === 'action' && roll < 0.04 && st.flags.offers < 6) {
      const h = st.players[c.seat].hand;
      const give = RES.find((k) => h[k] > 0), get = RES.find((k) => k !== give);
      if (give) {
        const r = await c.call('act', { action: { t: 'offer_trade', to: 'all', give: { [give]: 1 }, get: { [get]: 1 } } });
        if (r.ok) return 'offer';
      }
    }
    if (roll > 0.9 && !/^setup_/.test(d.type)) {
      const a = E.randomAction(st, box);
      if (a && a.type !== 'offer_trade') {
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
  while (lead.view.phase === 'playing' && steps++ < (maxSteps || 12000)) {
    const d = E.decision(lead.view.state);
    const actor = humans.find((h) => h.seat === d.player);
    if (actor) {
      await actor.poll();
      tally[await moves.get(actor)()]++;
    } else {
      const r = await lead.call('tick', { since: lead.view.v, n: 4 });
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
  for (let i = 0; i < 6000 && lead.view.phase === 'playing'; i++) {
    if (until(lead.view.state)) return;
    const d = E.decision(lead.view.state);
    const actor = people.find((h) => h.seat === d.player);
    if (actor) {
      if (actor !== lead) await actor.poll();
      const h = await actor.call('hint');
      ok(h.hint, 'no hint for ' + d.type);
      const r = await actor.call('act', { action: h.hint.action });
      if (!r.ok) throw new Error('hinted move refused: ' + r.error + ' ' + JSON.stringify(h.hint.action));
      if (actor !== lead) await lead.poll();
    } else {
      await lead.call('tick', { since: lead.view.v });
    }
  }
  throw new Error('condition never reached');
}

(async () => {
  console.log('lobby');
  await test('create a Corsair Reach room: its own options, the starting island to look at, people join', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    const cr = await a.create('Ann', { target: 15, shuffleNumbers: true, fair: false, scenario: 'mist', shufflePorts: false, junk: 1 });
    ok(cr.ok && /^[A-HJ-NP-Z2-9]{5}$/.test(cr.code), 'code ' + cr.code);
    eq([a.view.game, a.view.phase, a.view.seats.map((s) => s.kind)], ['explorers', 'lobby', ['human', 'open', 'open', 'open']]);
    eq(a.view.opts, { players: 4, target: 15, shuffleTiles: true, shuffleNumbers: true, fair: false }, 'only Corsair Reach options are kept');
    const pv = a.view.preview;
    ok(pv && pv.game === 'explorers' && pv.grid && pv.hexes.length === pv.grid.length && Number.isInteger(pv.deal) && Number.isInteger(pv.council), 'the lobby carries the chart');
    eq(pv.hexes.filter((h) => h.region === 'start').length, 15, 'the starting island');
    eq([pv.hexes.filter((h) => h.hidden && h.region === 'parrot').length, pv.hexes.filter((h) => h.hidden && h.region === 'goose').length], [16, 16], 'both regions face down');
    eq(pv.hexes.filter((h) => !h.hidden && h.terrain === 'sea').length, 24, 'the strait');
    eq(pv.hexes[pv.council].terrain, 'council');
    ok(Array.isArray(pv.buildings) && Array.isArray(pv.roads) && pv.ships.length === 0 && pv.pirate === null && pv.players.length === 0, 'an empty board to draw');
    ok((await b.join(cr.code.toLowerCase(), 'Bo')).ok);
    eq([b.seat, b.view.game, b.view.preview.deal], [1, 'explorers', pv.deal], 'everyone sees the same chart');
    // the options: target an integer 12..20, three chart switches
    ok((await a.call('opts', { opts: { target: 11, shuffleTiles: 'yes' } })).ok);
    ok((await a.call('opts', { opts: { target: 21 } })).ok);
    ok((await a.call('opts', { opts: JSON.parse('{"target":16.5,"__proto__":{"fair":true}}') })).ok);
    eq(a.view.opts, { players: 4, target: 15, shuffleTiles: true, shuffleNumbers: true, fair: false }, 'bad options ignored');
    eq(a.view.preview.deal, pv.deal, 'ignored options deal nothing new');
    ok((await a.call('opts', { opts: { target: 17 } })).ok);
    eq([a.view.opts.target, a.view.preview.deal], [17, pv.deal], 'the points to win do not deal a new chart');
    ok((await a.call('opts', { opts: { shuffleNumbers: false, fair: true } })).ok);
    eq(a.view.opts, GAMES.explorers.defaultOpts(), 'back to the defaults');
    ok(a.view.preview.deal !== pv.deal, 'a chart option deals a new chart');
    const d1 = a.view.preview.deal;
    ok((await a.call('opts', { opts: {}, redeal: true })).ok);
    ok(a.view.preview.deal !== d1, 'the host can deal again');
    eq((await b.call('opts', { opts: {}, redeal: true })).reason, 'host_only');
    eq((await b.call('opts', { opts: { target: 12 } })).reason, 'host_only');
    eq((await b.call('seat', { seat: 2, kind: 'bot' })).reason, 'host_only');
    eq((await b.call('start')).reason, 'host_only');
    ok((await a.call('seat', { seat: 2, kind: 'bot', level: 'hard' })).ok);
    eq(a.view.seats[2], { kind: 'bot', name: 'Caspian', color: 'ivory', level: 'hard', online: true });
    ok((await b.call('me', { name: 'Bobby', color: 'ivory' })).ok);
    eq([b.view.seats[1].color, b.view.seats[2].color], ['ivory', 'azure']);
    // the chart in the lobby is the chart the game is played on
    const chart = JSON.stringify(a.view.preview.hexes), art = a.view.preview.artSeed;
    ok((await a.call('opts', { opts: { target: 14 } })).ok);
    ok((await a.call('start')).ok);
    ok(!a.view.preview, 'no lobby chart once the game is on');
    eq(JSON.stringify(a.view.state.hexes), chart, 'the game is played on the chart shown in the lobby');
    eq([a.view.state.artSeed, a.view.state.target, a.view.state.phase], [art, 14, 'setup']);
    eq(a.view.state.players.map((p) => [p.name, p.color, p.bot, p.gold]), [['Ann', 'crimson', null, 2], ['Bobby', 'ivory', null, 2], ['Caspian', 'azure', 'hard', 2], ['Delphine', 'onyx', 'medium', 2]]);
    const room = await store.get(a.code);
    ok(room.state.bags.parrot.tiles.length === 16 && room.state.bags.lairs.length === 6, 'the bags stay on the server');
    ok(!room.deal && !room.preview, 'the lobby deal is spent');
  });

  await test('the art variation of a chart says nothing about its seed (and so nothing about the dice)', async () => {
    const store = memoryStore();
    let derived = 0;
    for (let i = 0; i < 3; i++) {
      const a = client(store);
      await a.create('Ann');
      const art = a.view.preview.artSeed;
      ok((await a.call('start')).ok);
      eq(a.view.state.artSeed, art, 'the game is painted as the lobby chart was');
      const room = await store.get(a.code);
      if (art === (Math.imul(room.state.seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) % 9973) derived++;
    }
    ok(derived < 3, 'artSeed is drawn apart from the seed');
  });

  await test('codes from the other games are refused with the game they belong to, all three ways', async () => {
    const store = memoryStore();
    const hosts = {};
    for (const g of ['cities', 'seafarers', 'explorers']) {
      hosts[g] = client(store, g);
      const made = await hosts[g].create('Hal');
      eq(made.view.game, g, 'a ' + g + ' room');
    }
    const noGame = client(store, undefined);
    noGame.game = undefined;
    const titles = { cities: /Cities & Knights/, seafarers: /Saltwind Isles/, explorers: /Corsair Reach/ };
    for (const room of Object.keys(hosts)) {
      for (const asker of ['cities', 'seafarers', 'explorers', undefined]) {
        if (asker === room || (asker === undefined && room === 'cities')) continue;
        const c = client(store, asker);
        c.game = asker;
        const r = await c.join(hosts[room].code, 'Cy');
        eq([r.ok, r.reason, r.game], [false, 'wrong_game', room], asker + ' page joining a ' + room + ' room');
        ok(titles[room].test(r.error), r.error);
        const p = await handle({ op: 'poll', code: hosts[room].code, token: hosts[room].token, since: -1, game: asker }, store);
        eq([p.json.reason, p.json.game], ['wrong_game', room], 'a poll from the wrong page');
      }
      await hosts[room].poll();
      eq(hosts[room].view.seats.map((s) => s.kind), ['human', 'open', 'open', 'open'], 'the refused joins took no seat');
    }
    // a page that names no game still makes a Cities & Knights room
    const ck = await noGame.create('Old');
    eq(ck.view.game, 'cities');
    // and the right page gets in
    const right = client(store);
    ok((await right.join(hosts.explorers.code, 'Ex')).ok);
  });

  await test('removing a player locks them out; leaving reopens the seat and passes the host on', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store), c = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo'); await c.join(a.code, 'Cy');
    ok((await a.call('seat', { seat: 1, kind: 'open' })).ok);
    eq((await b.poll()).reason, 'forbidden');
    eq((await handle({ op: 'act', code: a.code, token: 'nope', game: 'explorers', action: { t: 'roll' } }, store)).json.reason, 'forbidden');
    await a.call('leave');
    await c.poll();
    eq([c.view.host, c.view.seats.map((s) => s.kind)], [2, ['open', 'open', 'human', 'open']]);
    ok(c.view.preview, 'the chart stays for the new host');
    await c.call('leave');
    eq((await handle({ op: 'poll', code: a.code, token: c.token, since: -1, game: 'explorers' }, store)).json.reason, 'not_found', 'an empty room is deleted');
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
    while (a.view.seats[E.decision(a.view.state).player].kind !== 'human') ok((await a.call('tick', { since: a.view.v })).view, 'a bot placed');
    await b.poll();
    const d = E.decision(a.view.state);
    eq(d.type, 'setup_harbor');
    const actor = [a, b].find((h) => h.seat === d.player), other = [a, b].find((h) => h !== actor);
    const spot = E.setupSpots(actor.view.state)[0];
    eq((await other.call('act', { action: { type: 'place', v: spot } })).reason, 'rule', 'not your move');
    eq((await actor.call('act', { action: { t: 'roll' } })).reason, 'rule', 'wrong kind of move');
    eq((await actor.call('act', { action: { t: 'place', v: 'x' } })).ok, false, 'garbage is refused');
    eq((await actor.call('act', { action: null })).reason, 'bad_request');
    eq((await actor.call('act', { action: [1, 2] })).reason, 'bad_request');
    eq((await actor.call('act', { action: { v: spot } })).reason, 'bad_request', 'a move with no type');
    eq((await actor.call('act', { action: { t: 'place', v: spot, pad: 'x'.repeat(3000) } })).reason, 'bad_request', 'an oversized move is not read');
    eq(await actor.call('tick', { since: actor.view.v }), { ok: true, same: true }, 'a human decision cannot be ticked');
    ok((await actor.call('act', { action: { type: 'place', v: spot } })).ok, 'the engine\'s own action shape ({type}) is accepted');
    eq(actor.view.state.buildings[spot], { p: actor.seat, kind: 'harbor', cargo: [] }, 'the move is in the answer');
    await other.poll();
    eq(other.view.state.buildings[spot], { p: actor.seat, kind: 'harbor', cargo: [] }, 'and in the other person\'s next poll');
    // the stale-tick rule: a tick for an old version does nothing
    await playOutUntil(a, (st) => a.view.seats[E.decision(st).player].kind === 'bot', [b]);
    const v0 = a.view.v;
    const stale = await a.call('tick', { since: v0 - 1 });
    eq([stale.ok, stale.view && stale.view.v], [true, v0], 'a tick for an old version moves nothing (and brings the caller up to date)');
  });

  await test('test dice are stripped: a client can never choose its own roll', async () => {
    const store = memoryStore();
    const a = client(store);
    await a.create('Ann');
    for (let i = 1; i < 4; i++) await a.call('seat', { seat: i, kind: 'bot', level: 'easy' });
    ok((await a.call('start')).ok);
    let tries = 0, differed = 0;
    while (tries < 6) {
      await playOutUntil(a, (st) => E.decision(st).type === 'roll' && E.decision(st).player === 0);
      // what the server's own dice will show
      const room = await store.get(a.code);
      const probe = E.clone(room.state, false);
      E.apply(probe, { type: 'roll' });
      const real = probe.dice;
      const want = real[0] === 1 && real[1] === 1 ? [6, 6] : [1, 1];
      const r = await a.call('act', { action: { t: 'roll', fixed: want } });
      ok(r.ok, r.error);
      eq(a.view.state.dice, real, 'the server rolled its own dice');
      if (JSON.stringify(real) !== JSON.stringify(want)) differed++;
      tries++;
      if (a.view.phase !== 'playing') break;
    }
    ok(differed > 0, 'the asked-for dice never mattered');
    // every action that takes test dice loses them
    for (const t of ['roll', 'chase', 'fish_roll', 'end_turn']) {
      const out = GAMES.explorers.clean({ t, ship: 3, fixed: t === 'roll' ? [3, 4] : t === 'end_turn' ? [6, 6, 6] : 6 });
      ok(!('fixed' in out) && out.t === t && out.type === t, t + ' kept its dice');
    }
    eq(GAMES.explorers.clean({ type: 'chase', ship: 2, fixed: 6 }), { type: 'chase', ship: 2, t: 'chase' });
  });

  await test('version contention: concurrent ticks move one bot once; the same move twice lands once', async () => {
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
    // two copies of one roll sent together: one lands, the other finds the dice already rolled
    await playOutUntil(a, (st) => st.phase === 'play' && E.decision(st).type === 'roll' && E.decision(st).player === 0, [b]);
    const v2 = a.view.v;
    const both = await Promise.all([a.call('act', { action: { t: 'roll' } }), a.call('act', { action: { t: 'roll' } })]);
    eq(both.map((r) => r.ok).sort(), [false, true], 'exactly one roll');
    eq(both.find((r) => !r.ok).reason, 'rule');
    await a.poll();
    eq(a.view.v, v2 + 1, 'one write');
    // and a refused write is retried; endless contention is reported
    const base = memoryStore();
    let fail = 0;
    const flaky = Object.assign({}, base, { put: async (room, ver) => (fail-- > 0 && ver != null ? false : base.put(room, ver)) });
    const c = client(flaky);
    await c.create('Cy');
    fail = 1;
    ok((await c.call('opts', { opts: { target: 20 } })).ok, 'one refused write is retried');
    eq(c.view.opts.target, 20);
    fail = 99;
    eq((await c.call('seat', { seat: 2, kind: 'bot' })).reason, 'conflict', 'endless contention is reported, not swallowed');
  });

  await test('trades: a bot answers inside the request; an offer to a person waits for their answer', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo');
    await a.call('start');
    const holds = (st) => RES.filter((k) => st.players[0].hand[k] > 0).length >= 1;
    await playOutUntil(a, (st) => st.phase === 'play' && E.decision(st).type === 'action' && st.cur === 0 && holds(st), [b]);
    let hand = a.view.state.players[0].hand;
    let give = RES.find((k) => hand[k] > 0), get = RES.find((k) => k !== give);
    let r = await a.call('act', { action: { t: 'offer_trade', to: 2, give: { [give]: 1 }, get: { [get]: 1 } } });
    ok(r.ok, r.error);
    eq([E.decision(a.view.state).type, E.decision(a.view.state).player], ['action', 0], 'the bot has already answered');
    await b.poll();
    hand = a.view.state.players[0].hand;
    give = RES.find((k) => hand[k] > 0) || 'gold';
    const give2 = give === 'gold' ? { gold: 1 } : { [give]: 1 };
    get = 'gold';
    r = await a.call('act', { action: { t: 'offer_trade', to: 1, give: give2, get: { [get]: 1 } } });
    if (!r.ok) { // nothing left to offer but gold
      r = await a.call('act', { action: { t: 'offer_trade', to: 1, give: { gold: 1 }, get: { wood: 1 } } });
    }
    ok(r.ok, r.error);
    const d = E.decision(a.view.state);
    eq([d.type, d.player, d.from], ['trade_response', 1, 0], 'the person has the offer');
    eq(await a.call('tick', { since: a.view.v }), { ok: true, same: true }, 'nobody can tick a person\'s answer');
    eq((await a.call('act', { action: { t: 'end_actions' } })).reason, 'rule', 'the asker waits for the answer');
    await b.poll();
    ok((await b.call('act', { action: { t: 'trade_reply', accept: false } })).ok);
    await a.poll();
    eq([E.decision(a.view.state).type, E.decision(a.view.state).player], ['action', 0]);
    eq(a.view.state.players[1].hand.hidden, E.handSize(b.view.state, 1), 'the asker sees only a count of the other hand');
  });

  await test('leaving mid-game hands the seat to a bot; the host can reopen it and a friend takes over', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store), c = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo');
    await a.call('start');
    await b.call('leave');
    await a.poll();
    eq([a.view.seats[1].kind, a.view.seats[1].name, a.view.state.players[1].bot], ['bot', 'Bram', 'medium']);
    ok((await a.call('seat', { seat: 1, kind: 'open' })).ok);
    eq([a.view.seats[1].kind, a.view.state.players[1].bot], ['open', 'medium'], 'a bot keeps an open seat warm');
    await playOutUntil(a, (st) => st.phase !== 'setup');
    ok((await c.join(a.code, 'Cy')).ok);
    eq([c.seat, c.view.phase, c.view.state.players[1].name, c.view.state.players[1].bot], [1, 'playing', 'Cy', null]);
    eq(c.view.state.players[1].hand.hidden, undefined, 'the newcomer sees the hand they inherited');
    await playOut([a, c], 0, 400);
    ok(a.view.state.turn > 3, 'the game moved on with the new player');
  });

  await test('the bots keep their per-turn notes in the room (a fresh process would forget them)', async () => {
    const store = memoryStore();
    const a = client(store);
    await a.create('Ann');
    for (let i = 1; i < 4; i++) await a.call('seat', { seat: i, kind: 'bot', level: 'hard' });
    await a.call('start');
    let saw = false, any = false;
    for (let i = 0; i < 1500 && !saw && a.view.phase === 'playing'; i++) {
      const d = E.decision(a.view.state);
      if (d.player === 0) { const h = await a.call('hint'); await a.call('act', { action: h.hint.action }); }
      else await a.call('tick', { since: a.view.v });
      const room = await store.get(a.code);
      if (room.mem) any = true;
      saw = !!(room.mem && Object.keys(room.mem.by).length && room.state.phase === 'play');
    }
    ok(any, 'room.mem follows the turn');
    if (!saw) console.log('        (the bots kept no notes in 1500 moves)');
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
  for (const [n, label] of mixes) {
    await test(games + ' game' + (games === 1 ? '' : 's') + ' with ' + label + ' finish, nothing private leaks, versions agree', async () => {
      realDraw();
      let turns = 0;
      const tally = {};
      for (let g = 0; g < games; g++) {
        const store = memoryStore();
        const humans = [client(store)];
        await humans[0].create('P0', { shuffleNumbers: g % 2 === 1 });
        for (let i = 1; i < n; i++) { const c = client(store); ok((await c.join(humans[0].code, 'P' + i)).ok); humans.push(c); }
        for (let i = n; i < 4; i++) await humans[0].call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][(g + i) % 3] });
        ok((await humans[0].call('start')).ok);
        const t = await playOut(humans, g + n * 31);
        for (const k in t) tally[k] = (tally[k] || 0) + t[k];
        const v = humans[0].view;
        eq(v.phase, 'over', 'game ' + g + ' did not finish (turn ' + v.state.turn + ')');
        ok(E.vp(v.state, v.state.winner) >= v.state.target, 'the winner reaches the target');
        for (const h of humans) eq([h.view.v, h.view.phase, h.view.state.winner], [v.v, 'over', v.state.winner], 'players disagree at the end');
        ok(v.state.log.length <= 160, 'log is trimmed for clients');
        eq(await humans[0].call('tick', { since: v.v }), { ok: true, same: true }, 'nothing to tick once the game is over');
        eq((await humans[0].call('hint')).hint, null, 'no hint once the game is over');
        turns += v.state.turn;
        if (n > 1) eq((await humans[1].call('rematch')).reason, 'host_only');
        const back = await humans[0].call('rematch');
        eq([back.view.phase, back.view.state, back.view.seats.map((s) => s.kind).join(), back.view.preview && back.view.preview.game], ['lobby', null, humans[0].view.seats.map((s) => s.kind).join(), 'explorers']);
        ok(back.view.preview.deal, 'a fresh chart for the rematch');
        ok((await humans[0].call('start')).ok, 'and the rematch starts');
        eq(humans[0].view.state.turn, 0);
      }
      console.log('        average ' + Math.round(turns / games) + ' turns; people moved ' + JSON.stringify(tally));
    });
  }

  console.log('five and six players');
  await test('a 5-player room shows the 5-6 chart in the lobby; 6 seats deal it again; the game is paired', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    const cr = await a.create('Ann', { players: 5 });
    ok(cr.ok, cr.error);
    eq([a.view.opts.players, a.view.seats.map((s) => s.kind)], [5, ['human', 'open', 'open', 'open', 'open']]);
    const big = (pv, where) => {
      eq(pv.hexes.length, 97, where + ': the 5-6 chart');
      eq(pv.hexes.filter((h) => h.region === 'start').length, 22, where + ': 21 island hexes and the frame pasture');
      eq([pv.hexes.filter((h) => h.hidden && h.region === 'parrot').length, pv.hexes.filter((h) => h.hidden && h.region === 'goose').length], [20, 20], where + ': both regions face down');
      eq(pv.hexes.filter((h) => !h.hidden && h.terrain === 'sea').length, 34, where + ': 33 sea hexes and the frame one');
      eq(pv.hexes[pv.council].terrain, 'council');
      eq(pv.cargo, { fish: 8, spice: 36 }, where + ': the 5-6 box');
      ok(pv.hexes.every((h) => !h.hidden || (h.terrain == null && !h.num)), where + ': nothing shows through the face-down hexes');
    };
    big(a.view.preview, 'five seats');
    const d5 = a.view.preview.deal;
    ok((await b.join(a.code, 'Bo')).ok);
    eq(b.view.preview.deal, d5, 'everyone sees the same chart');
    ok((await a.call('opts', { opts: { players: 6 } })).ok);
    eq(a.view.seats.length, 6);
    ok(a.view.preview.deal !== d5, 'a new seat count deals a new chart');
    big(a.view.preview, 'six seats');
    ok((await a.call('opts', { opts: { players: 4 } })).ok);
    eq(a.view.preview.hexes.length, 72, 'four seats: the 3-4 chart again');
    ok((await a.call('opts', { opts: { players: 6 } })).ok);
    for (let i = 2; i < 6; i++) ok((await a.call('seat', { seat: i, kind: 'bot', level: 'easy' })).ok);
    eq(a.view.seats.slice(4).map((s) => s.name), ['Emeric', 'Fleur'], 'six bot names');
    const chart = JSON.stringify(a.view.preview.hexes);
    ok((await a.call('start')).ok);
    const st = a.view.state;
    eq(JSON.stringify(st.hexes), chart, 'the game is played on the chart shown in the lobby');
    eq([st.players.length, st.paired, st.p2, st.target], [6, true, null, 17]);
    eq(st.bags, { parrot: { tiles: 20, discs: 9 }, goose: { tiles: 20, discs: 9 }, lairs: 8 }, 'the bags are counts');
    const room = await store.get(a.code);
    ok(room.state.bags.parrot.tiles.length === 20 && room.state.bags.lairs.length === 8, 'the bags stay on the server');
    eq(Object.values(room.state.supply), [24, 24, 24, 24, 24]);
  });

  await test('player 2\'s part online: the right seat acts, may not offer trades, and the turn passes on', async () => {
    const store = memoryStore();
    const people = [];
    const a = client(store);
    await a.create('P0', { players: 5 });
    people.push(a);
    for (let i = 1; i < 5; i++) { const c = client(store); ok((await c.join(a.code, 'P' + i)).ok); people.push(c); }
    ok((await a.call('start')).ok);
    await playOutUntil(a, (st) => st.phase === 'play' && st.p2 != null && E.decision(st).type === 'action', people.slice(1));
    const st = a.view.state;
    const p2 = st.p2;
    eq(p2, (st.cur + 3) % 5, 'three seats to the left of player 1');
    const d = E.decision(st);
    eq([d.type, d.player, d.paired], ['action', p2, true]);
    const who = people.find((c) => c.seat === p2);
    await who.poll();
    const other = people.find((c) => c.seat === st.cur);
    eq((await other.call('act', { action: { t: 'end_actions' } })).reason, 'rule', 'player 1 waits for player 2');
    const r = await who.call('act', { action: { t: 'offer_trade', to: 'all', give: { gold: 1 }, get: { wood: 1 } } });
    eq([r.ok, r.reason], [false, 'rule'], 'player 2 may not trade with other players');
    ok(/supply/.test(r.error), r.error);
    ok((await who.call('act', { action: { t: 'end_actions' } })).ok);
    eq(E.decision(who.view.state), { type: 'movement', p: p2, player: p2, paired: true });
    const cur = who.view.state.cur;
    ok((await who.call('act', { action: { t: 'end_turn' } })).ok);
    eq([who.view.state.cur, who.view.state.p2, who.view.state.step], [(cur + 1) % 5, null, 'roll'], 'the next seat rolls');
  });

  const mixes56 = [[5, 2, 'five seats: two people and three bots'], [6, 6, 'six seats: six people']];
  for (const [seats, n, label] of mixes56) {
    await test(games + ' game' + (games === 1 ? '' : 's') + ' with ' + label + ' finish, every seat\'s view stays private', async () => {
      realDraw();
      for (let g = 0; g < games; g++) {
        const store = memoryStore();
        const humans = [client(store)];
        await humans[0].create('P0', { players: seats, shuffleNumbers: g % 2 === 0 });
        for (let i = 1; i < n; i++) { const c = client(store); ok((await c.join(humans[0].code, 'P' + i)).ok); humans.push(c); }
        for (let i = n; i < seats; i++) await humans[0].call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][(g + i) % 3] });
        ok((await humans[0].call('start')).ok);
        const before = checked;
        await playOut(humans, g + seats * 37, 30000);
        const v = humans[0].view;
        eq(v.phase, 'over', 'game ' + g + ' did not finish (turn ' + v.state.turn + ')');
        ok(E.vp(v.state, v.state.winner) >= v.state.target, 'the winner reaches the target');
        for (const h of humans) eq([h.view.v, h.view.phase, h.view.state.winner], [v.v, 'over', v.state.winner], 'players disagree at the end');
        ok(v.state.log.some((l) => l.kind === 'pair'), 'player 2 took parts');
        ok(checked - before > 100, 'views were checked along the way');
        // the end views of every seat: own hand only, the regions' contents never
        for (const h of humans) checkPrivate(h.view, 'seat ' + h.seat + ' at the end');
        for (let q = 0; q < seats; q++) {
          const pv = E.viewFor((await store.get(humans[0].code)).state, q);
          checkPrivate({ state: pv, you: q, game: 'explorers' }, 'seat ' + q);
        }
      }
    });
  }

  console.log('seven and eight players');
  await test('a 7-player room shows the 7-8 chart in the lobby; 8 seats deal it again; the game is paired four seats on', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    const cr = await a.create('Ann', { players: 7 });
    ok(cr.ok, cr.error);
    eq([a.view.opts.players, a.view.seats.length], [7, 7]);
    const huge = (pv, where) => {
      eq(pv.hexes.length, 124, where + ': the 7-8 chart');
      eq(pv.hexes.filter((h) => h.region === 'start').length, 29, where + ': 28 island hexes and the frame pasture');
      eq([pv.hexes.filter((h) => h.hidden && h.region === 'parrot').length, pv.hexes.filter((h) => h.hidden && h.region === 'goose').length], [26, 26], where + ': both regions face down');
      eq(pv.hexes.filter((h) => !h.hidden && h.terrain === 'sea').length, 42, where + ': 41 sea hexes and the frame one');
      eq(pv.hexes[pv.council].terrain, 'council');
      eq(pv.cargo, { fish: 10, spice: 48 }, where + ': the 7-8 box');
      ok(pv.hexes.every((h) => !h.hidden || (h.terrain == null && !h.num)), where + ': nothing shows through the face-down hexes');
    };
    huge(a.view.preview, 'seven seats');
    const d7 = a.view.preview.deal;
    ok((await b.join(a.code, 'Bo')).ok);
    eq(b.view.preview.deal, d7, 'everyone sees the same chart');
    ok((await a.call('opts', { opts: { players: 8 } })).ok);
    eq(a.view.seats.length, 8);
    ok(a.view.preview.deal !== d7, 'a new seat count deals a new chart');
    huge(a.view.preview, 'eight seats');
    ok((await a.call('opts', { opts: { players: 6 } })).ok);
    eq(a.view.preview.hexes.length, 97, 'six seats: the 5-6 chart again');
    ok((await a.call('opts', { opts: { players: 8 } })).ok);
    for (let i = 2; i < 8; i++) ok((await a.call('seat', { seat: i, kind: 'bot', level: 'easy' })).ok);
    eq(a.view.seats.slice(6).map((s) => s.name), ['Gideon', 'Hester'], 'eight bot names');
    eq(new Set(a.view.seats.map((s) => s.color)).size, 8, 'eight colours');
    const chart = JSON.stringify(a.view.preview.hexes);
    ok((await a.call('start')).ok);
    const st = a.view.state;
    eq(JSON.stringify(st.hexes), chart, 'the game is played on the chart shown in the lobby');
    eq([st.players.length, st.paired, st.huge, st.p2, st.target], [8, true, true, null, 17]);
    eq(E.second(st), (st.cur + 4) % 8);
    eq(st.bags, { parrot: { tiles: 26, discs: 13 }, goose: { tiles: 26, discs: 13 }, lairs: 10 }, 'the bags are counts');
    const room = await store.get(a.code);
    ok(room.state.bags.parrot.tiles.length === 26 && room.state.bags.lairs.length === 10, 'the bags stay on the server');
    eq(Object.values(room.state.supply), [30, 30, 30, 30, 30]);
  });

  await test('player 2\'s part online with seven: four seats to the left, no offers, and the turn passes on', async () => {
    const store = memoryStore();
    const people = [];
    const a = client(store);
    await a.create('P0', { players: 7 });
    people.push(a);
    for (let i = 1; i < 7; i++) { const c = client(store); ok((await c.join(a.code, 'P' + i)).ok); people.push(c); }
    ok((await a.call('start')).ok);
    await playOutUntil(a, (st) => st.phase === 'play' && st.p2 != null && E.decision(st).type === 'action', people.slice(1));
    const st = a.view.state;
    const p2 = st.p2;
    eq(p2, (st.cur + 4) % 7, 'four seats to the left of player 1');
    const who = people.find((c) => c.seat === p2);
    await who.poll();
    const r = await who.call('act', { action: { t: 'offer_trade', to: 'all', give: { gold: 1 }, get: { wood: 1 } } });
    eq([r.ok, r.reason], [false, 'rule'], 'player 2 may not trade with other players');
    ok((await who.call('act', { action: { t: 'end_actions' } })).ok);
    const cur = who.view.state.cur;
    ok((await who.call('act', { action: { t: 'end_turn' } })).ok);
    eq([who.view.state.cur, who.view.state.p2, who.view.state.step], [(cur + 1) % 7, null, 'roll'], 'the next seat rolls');
  });

  const mixes78 = [[7, 3, 'seven seats: three people and four bots'], [8, 8, 'eight seats: eight people']];
  for (const [seats, n, label] of mixes78) {
    await test(games + ' game' + (games === 1 ? '' : 's') + ' with ' + label + ' finish, every seat\'s view stays private', async () => {
      realDraw();
      for (let g = 0; g < games; g++) {
        const store = memoryStore();
        const humans = [client(store)];
        await humans[0].create('P0', { players: seats, shuffleNumbers: g % 2 === 0 });
        for (let i = 1; i < n; i++) { const c = client(store); ok((await c.join(humans[0].code, 'P' + i)).ok); humans.push(c); }
        for (let i = n; i < seats; i++) await humans[0].call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][(g + i) % 3] });
        ok((await humans[0].call('start')).ok);
        const before = checked;
        await playOut(humans, g + seats * 37, 40000);
        const v = humans[0].view;
        eq(v.phase, 'over', 'game ' + g + ' did not finish (turn ' + v.state.turn + ')');
        ok(E.vp(v.state, v.state.winner) >= v.state.target, 'the winner reaches the target');
        for (const h of humans) eq([h.view.v, h.view.phase, h.view.state.winner], [v.v, 'over', v.state.winner], 'players disagree at the end');
        ok(v.state.log.some((l) => l.kind === 'pair'), 'player 2 took parts');
        ok(checked - before > 100, 'views were checked along the way');
        for (const h of humans) checkPrivate(h.view, 'seat ' + h.seat + ' at the end');
        for (let q = 0; q < seats; q++) {
          const pv = E.viewFor((await store.get(humans[0].code)).state, q);
          checkPrivate({ state: pv, you: q, game: 'explorers' }, 'seat ' + q);
        }
      }
    });
  }


  console.log(`\n${passed} passed, ${failed} failed (${checked} views checked for privacy)`);
  process.exit(failed ? 1 : 0);
})();
