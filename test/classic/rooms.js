// Server-level tests for Oakhaven online rooms: drives server/rooms.js directly (no HTTP, memory
// store), with "players" who only ever see their own view. Covers the lobby (options, the dealt
// island, permissions), moves and contention, offers to one player and to everyone with people and
// bots answering in turn and the asker choosing among acceptances, codes of the other games, leaving
// and taking over seats, and whole games to the end with every view checked for privacy.
// Usage: node test/classic/rooms.js [games]
const { handle, seating } = require('../../server/rooms.js');
const { memoryStore } = require('../../server/store.js');
const CL = require('../../server/clcore.js');
const BH = globalThis.BH;
const E = CL.E;
const RES = CL.RES;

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
const sum = (h) => RES.reduce((n, k) => n + (h[k] || 0), 0);

// a view must never carry anything its seat may not know
let checked = 0;
const PREVIEW_KEYS = ['grid', 'hexes', 'ports', 'robber', 'numberMode', 'players', 'artSeed', 'deal'].sort().join();
function checkPrivate(view, where) {
  ok(JSON.stringify(view).indexOf('"token"') < 0, where + ': a seat token leaked');
  if (view.game !== 'classic') return; // a room of another game made here on purpose: its own tests check it
  if (view.preview) eq(Object.keys(view.preview).sort().join(), PREVIEW_KEYS, where + ': the lobby island carries more than the island');
  const st = view.state;
  if (!st) return;
  checked++;
  eq(st.paired, st.players.length >= 5, where + ': the paired flag follows the player count');
  eq(st.huge, st.players.length >= 7, where + ': the huge flag follows the player count');
  ok(st.p2 == null || (st.paired && st.p2 === CL.E.orderFrom(st, st.cur)[(st.huge ? 4 : 3) % st.players.length]), where + ': player 2 is out of place');
  eq(view.game, 'classic', where + ': the view names its game');
  eq(st.game, 'classic', where + ': the state names its game');
  ok(!('rng' in st) && !('seed' in st), where + ': the dice generator leaked');
  st.players.forEach((pl, q) => {
    if (q === view.you) {
      ok(!('hidden' in pl.hand), where + ': own hand is masked');
      ok(pl.dev.every((c) => c !== '?') && pl.devNew.every((c) => c !== '?'), where + ': own cards are masked');
      return;
    }
    ok(RES.every((k) => pl.hand[k] === 0) && Number.isInteger(pl.hand.hidden), where + ': seat ' + view.you + ' can see the hand of seat ' + q);
    ok(pl.dev.every((c) => c === '?') && pl.devNew.every((c) => c === '?'), where + ': seat ' + view.you + ' can see the development cards of seat ' + q);
    if (st.phase !== 'over') eq(pl.vpCards, 0, where + ': hidden victory point cards of seat ' + q + ' leaked');
  });
  ok(st.devDeck.every((c) => c === '?'), where + ': deck order leaked');
  ok(st.log.every((en) => !en.secret), where + ': private log text leaked');
  ok(st.log.every((en) => !(en.kind === 'discard' && en.p !== view.you && en.cards)), where + ': another player\'s discard leaked');
  ok(st.log.every((en) => !en.priv || en.p === view.you || en.q === view.you), where + ': a private line for someone else');
}

function client(store) {
  const c = { code: null, token: null, seat: -1, view: null, game: 'classic' };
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
// their own view only), and sometimes an offer to one player or to everyone, answered in turn.
function policy(c, g) {
  const box = { rng: (g * 7919 + c.seat * 104729 + 17) | 0 };
  return async () => {
    const st = c.view.state;
    const d = E.decision(st);
    const roll = BH.rand(box);
    if (d.type === 'main' && roll < 0.05 && E.canOffer(st, c.seat)) {
      const h = st.players[c.seat].hand;
      const give = RES.find((k) => h[k] > 0), get = RES.find((k) => k !== give && !h[k]);
      if (give && get) {
        const to = BH.rand(box) < 0.6 ? 'all' : (c.seat + 1 + Math.floor(BH.rand(box) * (st.players.length - 1))) % st.players.length;
        const r = await c.call('act', { action: { t: 'offer_trade', to, give: { [give]: 1 }, get: { [get]: 1 } } });
        if (r.ok) return to === 'all' ? 'offerAll' : 'offer';
      }
    }
    if (roll > 0.85 && d.type !== 'setup_building' && d.type !== 'setup_road') {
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
    return d.type === 'trade_response' ? 'answer' : d.type === 'trade_choose' ? 'choose' : 'hint';
  };
}

// plays a room to the end: people follow their policy, bots are ticked by whoever is first
async function playOut(humans, g, maxSteps) {
  const lead = humans[0];
  const moves = new Map(humans.map((h) => [h, policy(h, g)]));
  const tally = { hint: 0, random: 0, offer: 0, offerAll: 0, answer: 0, choose: 0, tick: 0 };
  for (const h of humans) await h.poll(); // the start drew the seating: everyone learns their seat
  let steps = 0, lastV = lead.view.v;
  while (lead.view.phase === 'playing' && steps++ < (maxSteps || 9000)) {
    const d = E.decision(lead.view.state);
    const actor = humans.find((h) => h.seat === d.player);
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

// changes the stored game directly (the test's hand of god), then everyone looks again
async function rig(store, code, fn, people) {
  const room = await store.get(code);
  fn(room.state, room);
  ok(await store.put(room, room.v), 'rigging the room was refused');
  for (const p of people || []) await p.poll();
}
const giveCards = (st, p, cards) => { for (const k in cards) { st.players[p].hand[k] += cards[k]; st.supply[k] -= cards[k]; } };

(async () => {
  console.log('lobby');
  await test('create an Oakhaven room: options cleaned, the real island to look at, people join', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    const cr = await a.create('Ann', { numberMode: 'random', target: 12, fair: false, strictPhases: true, junk: 1, scenario: 'mist' });
    ok(cr.ok && /^[A-HJ-NP-Z2-9]{5}$/.test(cr.code), 'code ' + cr.code);
    eq([a.view.game, a.view.phase, a.view.seats.map((s) => s.kind)], ['classic', 'lobby', ['human', 'open', 'open', 'open']]);
    eq(a.view.opts, { players: 4, shuffleTiles: true, numberMode: 'random', shufflePorts: true, fair: false, target: 12, strictPhases: true });
    const pv = a.view.preview;
    ok(pv && pv.hexes.length === 37 && pv.hexes.filter((h) => h.terrain !== 'sea').length === 19 && pv.grid && pv.ports.length === 9 && Number.isInteger(pv.deal), 'the lobby carries the island');
    eq(pv.numberMode, 'random');
    ok((await b.join(cr.code.toLowerCase(), 'Bo')).ok);
    eq([b.seat, b.view.game, b.view.preview.deal], [1, 'classic', pv.deal], 'everyone sees the same island');
    // options: number modes spiral/random, targets 8..15, booleans only
    ok((await a.call('opts', { opts: { numberMode: 'hexagonal', target: 16, fair: 'yes' } })).ok);
    ok((await a.call('opts', { opts: { numberMode: '__proto__', target: 9.5 } })).ok, 'no prototype names');
    eq([a.view.opts.numberMode, a.view.opts.target, a.view.opts.fair], ['random', 12, false], 'unknown values ignored');
    ok((await a.call('opts', { opts: { target: 8, strictPhases: false } })).ok);
    eq([a.view.opts.target, a.view.opts.strictPhases, a.view.preview.deal], [8, false, pv.deal], 'the points to win and the turn order do not deal a new island');
    ok((await a.call('opts', { opts: { numberMode: 'spiral' } })).ok);
    ok(a.view.preview.deal !== pv.deal && a.view.preview.numberMode === 'spiral', 'spiral discs deal a new island');
    ok(a.view.preview.hexes.filter((h) => h.letter).length === 18, 'with the letters A to R');
    const d1 = a.view.preview.deal;
    ok((await a.call('opts', { opts: { shuffleTiles: false } })).ok);
    const d2 = a.view.preview.deal;
    ok(d2 !== d1, 'a fixed terrain deals a new island');
    ok((await a.call('opts', { opts: {}, redeal: true })).ok);
    ok(a.view.preview.deal !== d2, 'the host can deal again');
    eq((await b.call('opts', { opts: {}, redeal: true })).reason, 'host_only');
    eq((await b.call('opts', { opts: { target: 10 } })).reason, 'host_only');
    eq((await b.call('seat', { seat: 2, kind: 'bot' })).reason, 'host_only');
    eq((await b.call('start')).reason, 'host_only');
    ok((await a.call('seat', { seat: 2, kind: 'bot', level: 'hard' })).ok);
    eq(a.view.seats[2], { kind: 'bot', name: 'Osric', color: 'ivory', level: 'hard', online: true });
    ok((await b.call('me', { name: 'Bobby', color: 'ivory' })).ok);
    eq([b.view.seats[1].color, b.view.seats[2].color], ['ivory', 'azure']);
    // the island in the lobby is the island the game is played on
    const island = JSON.stringify([a.view.preview.hexes, a.view.preview.ports, a.view.preview.robber]);
    ok((await a.call('start')).ok);
    ok(!a.view.preview, 'no lobby island once the game is on');
    eq(JSON.stringify([a.view.state.hexes, a.view.state.ports, a.view.state.robber]), island, 'the game is played on the island shown in the lobby');
    eq([a.view.state.target, a.view.state.strictPhases, a.view.state.numberMode], [8, false, 'spiral']);
    eq(a.view.state.players.map((p) => [p.name, p.color, p.bot]), [['Ann', 'crimson', null], ['Bobby', 'ivory', null], ['Osric', 'azure', 'hard'], ['Maud', 'onyx', 'medium']]);
  });

  await test('the art variation of an island says nothing about its seed (and so nothing about the dice or the deck)', async () => {
    const store = memoryStore();
    let derived = 0;
    for (let i = 0; i < 3; i++) {
      const a = client(store);
      await a.create('Ann');
      const art = a.view.preview.artSeed;
      ok((await a.call('start')).ok);
      eq(a.view.state.artSeed, art, 'the game is painted as the lobby island was');
      const room = await store.get(a.code);
      if (art === (Math.imul(room.state.seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) % 9973) derived++;
    }
    ok(derived < 3, 'artSeed is drawn apart from the seed');
  });

  await test('codes of the other games are refused with the game they belong to, both ways, and nobody is seated', async () => {
    const store = memoryStore();
    const a = client(store);
    await a.create('Ann');
    for (const game of [undefined, 'cities', 'seafarers']) {
      const other = client(store);
      other.game = game; // the Cities & Knights page says nothing about its game
      const r = await other.join(a.code, 'Cy');
      eq([r.ok, r.reason, r.game], [false, 'wrong_game', 'classic'], 'joined from ' + game);
      ok(/Oakhaven/.test(r.error), r.error);
    }
    await a.poll();
    eq(a.view.seats.map((s) => s.kind), ['human', 'open', 'open', 'open'], 'the refused joins took no seat');
    for (const game of [undefined, 'seafarers']) {
      const host = client(store);
      host.game = game;
      const made = await host.create('Hal');
      eq(made.view.game, game || 'cities', 'a request that names no game makes a Cities & Knights room');
      const w = await client(store).join(host.code, 'Bo');
      eq([w.reason, w.game], ['wrong_game', game || 'cities']);
      ok(/Cities & Knights|Saltwind Isles/.test(w.error), w.error);
      // a poll for the wrong game says so too (before it looks at the token)
      const p = await handle({ op: 'poll', code: host.code, token: host.token, since: -1, game: 'classic' }, store);
      eq([p.json.reason, p.json.game], ['wrong_game', game || 'cities']);
    }
  });

  await test('removing a player locks them out; leaving reopens the seat and passes the host on', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store), c = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo'); await c.join(a.code, 'Cy');
    ok((await a.call('seat', { seat: 1, kind: 'open' })).ok);
    eq((await b.poll()).reason, 'forbidden');
    eq((await handle({ op: 'act', code: a.code, token: 'nope', game: 'classic', action: { t: 'roll' } }, store)).json.reason, 'forbidden');
    await a.call('leave');
    await c.poll();
    eq([c.view.host, c.view.seats.map((s) => s.kind)], [2, ['open', 'open', 'human', 'open']]);
    ok(c.view.preview, 'the island stays for the new host');
    await c.call('leave');
    eq((await handle({ op: 'poll', code: a.code, token: c.token, since: -1, game: 'classic' }, store)).json.reason, 'not_found', 'an empty room is deleted');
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
    eq((await a.call('opts', { opts: { target: 15 } })).reason, 'bad_request', 'options are fixed once the game starts');
    eq((await a.call('me', { color: 'onyx' })).reason, 'bad_request', 'so are colours');
    await b.poll();
    ok(a.view.state.startRolls.length >= 4, 'the roll for turn order is in the view');
    eq([a.view.state.order.slice().sort(), a.view.state.first, a.view.state.setup.order.slice(0, 4)], [[0, 1, 2, 3], a.view.state.order[0], a.view.state.order], 'so is the turn order it gave, and setup follows it');
    eq(b.view.state.order, a.view.state.order, 'everyone sees the same turn order');
    while (a.view.seats[E.decision(a.view.state).player].kind !== 'human') await a.call('tick', { since: a.view.v });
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
    const base = memoryStore();
    let fail = 0;
    const flaky = Object.assign({}, base, { put: async (room, ver) => (fail-- > 0 && ver != null ? false : base.put(room, ver)) });
    const c = client(flaky);
    await c.create('Cy');
    fail = 1;
    ok((await c.call('opts', { opts: { numberMode: 'random' } })).ok, 'one refused write is retried');
    eq(c.view.opts.numberMode, 'random');
    fail = 99;
    eq((await c.call('seat', { seat: 2, kind: 'bot' })).reason, 'conflict', 'endless contention is reported, not swallowed');
  });

  console.log('trading');
  await test('an offer to one bot is answered inside the request; an offer to one person waits for their answer', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo');
    await a.call('start');
    await playOutUntil(a, (st) => st.phase === 'main' && E.decision(st).type === 'main' && E.decision(st).player === 0, [b]);
    await rig(store, a.code, (st) => { giveCards(st, 0, { wood: 2, ore: 1 }); giveCards(st, 1, { wheat: 2 }); }, [a, b]);
    let r = await a.call('act', { action: { t: 'offer_trade', to: 2, give: { wood: 1 }, get: { brick: 1 } } });
    ok(r.ok, r.error);
    eq(E.decision(a.view.state), { type: 'main', player: 0 }, 'the bot has already answered');
    ok(a.view.state.lastTrade && a.view.state.lastTrade.from === 0 && (a.view.state.lastTrade.to === 2 || a.view.state.lastTrade.to === -1 || a.view.state.lastTrade.to == null), JSON.stringify(a.view.state.lastTrade));
    r = await a.call('act', { action: { t: 'offer_trade', to: 1, give: { ore: 1 }, get: { wheat: 1 } } });
    ok(r.ok, r.error);
    const d = E.decision(a.view.state);
    eq([d.type, d.player, d.from], ['trade_response', 1, 0], 'the person has the offer');
    eq(await a.call('tick', { since: a.view.v }), { ok: true, same: true }, 'nobody can tick a person\'s answer');
    eq((await a.call('act', { action: { t: 'end_turn' } })).reason, 'rule', 'the asker waits for the answer');
    eq((await b.call('act', { action: { t: 'respond', accept: true, counter: { give: { wheat: 1 }, get: { ore: 2 } } } })).reason, 'rule', 'there are no counter-offers');
    await b.poll();
    const before = [a.view.state.players[0].hand.ore, b.view.state.players[1].hand.wheat];
    ok((await b.call('act', { action: { t: 'respond', accept: true } })).ok);
    await a.poll();
    eq([a.view.state.lastTrade.to, a.view.state.lastTrade.accepted], [1, true]);
    eq([a.view.state.players[0].hand.ore, b.view.state.players[1].hand.wheat], [before[0] - 1, before[1] - 1], 'one card each way');
    eq(a.view.state.players[1].hand.hidden, E.handSize(b.view.state, 1), 'the asker sees only a count of the other hand');
  });

  await test('an offer to everyone: people answer from their own seat, bots inside the request, the asker chooses among acceptances', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store), c = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo'); await c.join(a.code, 'Cy');
    await a.call('seat', { seat: 3, kind: 'bot', level: 'hard' });
    await a.call('start');
    await playOutUntil(a, (st) => st.phase === 'main' && E.decision(st).type === 'main' && E.decision(st).player === 0, [b, c]);
    // the roll-off set the turn order; put it back in seat order so who is asked when is known below
    await rig(store, a.code, (st) => { st.order = [0, 1, 2, 3]; giveCards(st, 0, { wool: 3 }); giveCards(st, 1, { ore: 2 }); giveCards(st, 2, { ore: 2 }); }, [a, b, c]);
    const ok0 = await a.call('act', { action: { t: 'offer_trade', to: 'all', give: { wool: 1 }, get: { ore: 1 } } });
    ok(ok0.ok, ok0.error);
    let d = E.decision(a.view.state);
    eq([d.type, d.player, d.to], ['trade_response', 1, [1, 2, 3]], 'the first asked is the next in turn order, a person');
    eq(await a.call('tick', { since: a.view.v }), { ok: true, same: true }, 'a person\'s answer cannot be ticked');
    await b.poll(); await c.poll();
    eq((await c.call('act', { action: { t: 'respond', accept: true } })).reason, 'rule', 'the next person waits for the one before');
    ok((await b.call('act', { action: { t: 'respond', accept: true } })).ok);
    d = E.decision(b.view.state);
    eq([d.type, d.player], ['trade_response', 2], 'then the second person');
    eq(b.view.state.trade.replies, { 1: 'accept' }, 'replies are public');
    await c.poll();
    ok((await c.call('act', { action: { t: 'respond', accept: true } })).ok);
    d = E.decision(c.view.state);
    eq([d.type, d.player], ['trade_choose', 0], 'the bot answered inside the request, and the asker chooses');
    ok(c.view.state.trade.replies[3] === 'accept' || c.view.state.trade.replies[3] === 'decline', 'the bot\'s answer is recorded');
    eq(d.options.map((o) => o.player).filter((q) => q !== 3), [1, 2], 'both people are among the options');
    ok(d.options.every((o) => !('counter' in o) && JSON.stringify(o.give) === '{"wool":1}' && JSON.stringify(o.get) === '{"ore":1}'), 'every option is the offer itself');
    await a.poll(); await b.poll();
    eq(await a.call('tick', { since: a.view.v }), { ok: true, same: true }, 'nobody can tick the asker\'s choice');
    eq((await b.call('act', { action: { t: 'choose_trade', pick: 0 } })).reason, 'rule', 'only the asker chooses');
    const ore = [a.view.state.players[0].hand.ore, c.view.state.players[2].hand.ore];
    const pick = E.decision(a.view.state).options.findIndex((o) => o.player === 2);
    ok((await a.call('act', { action: { t: 'choose_trade', pick } })).ok);
    await c.poll(); await b.poll();
    eq([a.view.state.lastTrade.to, a.view.state.lastTrade.accepted, E.decision(a.view.state).type], [2, true, 'main']);
    eq([a.view.state.players[0].hand.ore, c.view.state.players[2].hand.ore], [ore[0] + 1, ore[1] - 1], 'the trade went to the one chosen');
    ok(b.view.state.log.some((en) => en.kind === 'trade' && en.p === 0 && en.q === 2 && en.accepted), 'and everyone reads it in the log');
  });

  await test('a bot\'s offer to everyone: a bot answers on a tick, the people in turn, and the bot chooses inside the last answer', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo');
    await a.call('seat', { seat: 2, kind: 'bot', level: 'hard' });
    await a.call('seat', { seat: 3, kind: 'bot', level: 'medium' });
    await a.call('start');
    await playOutUntil(a, (st) => st.phase === 'main' && E.decision(st).type === 'main' && E.decision(st).player === 2, [b]);
    // the bot on turn makes an offer to everyone (put on the table directly: when a bot offers is its own business)
    await rig(store, a.code, (st) => {
      st.order = [0, 1, 2, 3]; // the turn order back in seat order, so who is asked when is known below
      giveCards(st, 2, { brick: 2 }); giveCards(st, 0, { wheat: 2 }); giveCards(st, 1, { wheat: 2 });
      E.apply(st, { t: 'offer_trade', to: 'all', give: { brick: 1 }, get: { wheat: 1 } });
    }, [a, b]);
    let d = E.decision(a.view.state);
    eq([d.type, d.player, d.from, d.to], ['trade_response', 3, 2, [3, 0, 1]], 'asked in turn order from the bot');
    const r = await a.call('tick', { since: a.view.v });
    ok(r.ok && r.view, 'the other bot answers on a tick');
    d = E.decision(a.view.state);
    eq([d.type, d.player], ['trade_response', 0], 'then the first person');
    ok((await a.call('act', { action: { t: 'respond', accept: true } })).ok);
    await b.poll();
    d = E.decision(b.view.state);
    eq([d.type, d.player], ['trade_response', 1], 'then the second person');
    ok((await b.call('act', { action: { t: 'respond', accept: true } })).ok);
    d = E.decision(b.view.state);
    ok(d.type !== 'trade_choose' && d.player === 2, 'the bot chose inside the request: ' + JSON.stringify(d));
    const lt = b.view.state.lastTrade;
    ok(lt.from === 2 && (lt.to === 0 || lt.to === 1 || lt.to === 3 || lt.to === -1), 'the bot traded with someone who accepted, or called it off: ' + JSON.stringify(lt));
  });

  console.log('five and six players');
  for (const n of [5, 6]) {
    await test('a room for ' + n + ' players: ' + n + ' seats, the big island to look at, six names for bots, the game paired', async () => {
      const store = memoryStore();
      const a = client(store), b = client(store);
      const cr = await a.create('Ann', { players: n, strictPhases: true });
      ok(cr.ok);
      eq(a.view.seats.length, n);
      eq(a.view.opts.players, n);
      const pv = a.view.preview;
      ok(pv && pv.hexes.length === 52 && pv.hexes.filter((h) => h.terrain !== 'sea').length === 30 && pv.ports.length === 11, 'the lobby shows the 30-hex island');
      ok((await b.join(cr.code, 'Bo')).ok);
      for (let i = 2; i < n; i++) ok((await a.call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][i % 3] })).ok);
      const island = JSON.stringify([pv.hexes, pv.ports, pv.robber]);
      ok((await a.call('start')).ok);
      const st = a.view.state;
      eq([st.players.length, st.paired, st.p2], [n, true, null]);
      eq(JSON.stringify([st.hexes, st.ports, st.robber]), island, 'played on the island that was shown');
      eq(st.supply, { wood: 24, brick: 24, wool: 24, wheat: 24, ore: 24 });
      eq(st.devDeck.length, 34);
      eq(new Set(st.players.map((p) => p.color)).size, n, 'every seat has its own colour');
      eq(st.players.slice(2).map((p) => p.name), ['Osric', 'Maud', 'Tilda', 'Fenn'].slice(0, n - 2));
      // a room for fewer seats goes back to four
      await a.call('rematch');
      ok((await a.call('opts', { opts: { players: 4 } })).ok);
      eq([a.view.seats.length, a.view.preview.hexes.filter((h) => h.terrain !== 'sea').length], [4, 19]);
    });
  }
  await test('in player 2\'s part the room refuses an offer from them, and nobody is asked anything', async () => {
    const store = memoryStore();
    const a = client(store), d = client(store);
    await a.create('Ann', { players: 5 });
    ok((await d.join(a.code, 'Di')).ok);
    eq(d.seat, 1);
    for (const i of [2, 3, 4]) await a.call('seat', { seat: i, kind: 'bot', level: 'medium' });
    ok((await a.call('start')).ok);
    // run the game (hints for both people, ticks for the bots) until seat 1 is player 2
    await playOutUntil(a, (st) => st.p2 === 1, [d]);
    await d.poll();
    const st = d.view.state;
    eq(E.decision(st), { type: 'main', player: 1, paired: true });
    await rig(store, a.code, (s) => { giveCards(s, 1, { wood: 2, brick: 1 }); }, [a, d]);
    for (const to of ['all', 0, 2]) {
      const r = await d.call('act', { action: { t: 'offer_trade', to, give: { wood: 1 }, get: { ore: 1 } } });
      ok(!r.ok && r.reason === 'rule', 'the offer was refused: ' + JSON.stringify(r));
    }
    const r2 = await d.call('act', { action: { t: 'roll' } });
    ok(!r2.ok, 'no roll for player 2');
    const h = await d.call('hint');
    ok(h.ok && h.hint.action.t !== 'offer_trade' && h.hint.action.t !== 'roll', 'the hint for player 2 is a part-two move: ' + JSON.stringify(h.hint));
    ok((await d.call('act', { action: { t: 'end_turn' } })).ok);
    await a.poll();
    eq([a.view.state.p2, a.view.state.cur], [null, E.orderFrom(st, st.cur)[1]], 'the turn passes to the player after player 1 in turn order');
  });

  console.log('seven and eight players');
  for (const n of [7, 8]) {
    await test('a room for ' + n + ' players: ' + n + ' seats, the huge island to look at, eight names for bots, player 2 four seats on', async () => {
      const store = memoryStore();
      const a = client(store), b = client(store);
      const cr = await a.create('Ann', { players: n, numberMode: 'random' });
      ok(cr.ok);
      eq(a.view.seats.length, n);
      eq(a.view.opts.players, n);
      const pv = a.view.preview;
      ok(pv && pv.hexes.length === 70 && pv.hexes.filter((h) => h.terrain !== 'sea').length === 44 && pv.ports.length === 13, 'the lobby shows the 44-hex island');
      ok((await b.join(cr.code, 'Bo')).ok);
      for (let i = 2; i < n; i++) ok((await a.call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][i % 3] })).ok);
      const island = JSON.stringify([pv.hexes, pv.ports, pv.robber]);
      ok((await a.call('start')).ok);
      const st = a.view.state;
      eq([st.players.length, st.paired, st.huge, st.p2], [n, true, true, null]);
      eq(JSON.stringify([st.hexes, st.ports, st.robber]), island, 'played on the island that was shown');
      eq(st.supply, { wood: 30, brick: 30, wool: 30, wheat: 30, ore: 30 });
      eq(st.devDeck.length, 43);
      eq(new Set(st.players.map((p) => p.color)).size, n, 'every seat has its own colour');
      eq(st.players.slice(2).map((p) => p.name), ['Osric', 'Maud', 'Tilda', 'Fenn', 'Gisela', 'Hob'].slice(0, n - 2));
      eq(E.second(st), E.orderFrom(st, st.cur)[4], 'player 2 is four on in turn order');
      // from eight seats down to six: the big island again, and player 2 three seats on
      await a.call('rematch');
      ok((await a.call('opts', { opts: { players: 6 } })).ok);
      eq([a.view.seats.length, a.view.preview.hexes.filter((h) => h.terrain !== 'sea').length], [6, 30]);
      ok((await a.call('opts', { opts: { players: 9 } })).ok);
      eq(a.view.seats.length, 6, 'nine seats are not offered');
    });
  }
  await test('an eight-seat room: player 2 is four seats on, their offers are refused, and the turn passes on', async () => {
    const store = memoryStore();
    const a = client(store), e = client(store);
    await a.create('Ann', { players: 8 });
    for (let i = 1; i < 4; i++) await a.call('seat', { seat: i, kind: 'bot', level: 'medium' });
    ok((await e.join(a.code, 'Ed')).ok);
    eq(e.seat, 4);
    for (const i of [5, 6, 7]) await a.call('seat', { seat: i, kind: 'bot', level: 'medium' });
    ok((await a.call('start')).ok);
    // run the game until seat 4 is player 2: player 1 is four before them in turn order
    await playOutUntil(a, (st) => st.p2 === 4, [e]);
    await e.poll();
    const st = e.view.state;
    eq([E.decision(st), st.cur], [{ type: 'main', player: 4, paired: true }, E.orderFrom(st, 4)[4]]);
    await rig(store, a.code, (s) => { giveCards(s, 4, { wood: 2, brick: 1 }); }, [a, e]);
    for (const to of ['all', 0, 7]) {
      const r = await e.call('act', { action: { t: 'offer_trade', to, give: { wood: 1 }, get: { ore: 1 } } });
      ok(!r.ok && r.reason === 'rule', 'the offer was refused: ' + JSON.stringify(r));
    }
    ok(!(await e.call('act', { action: { t: 'roll' } })).ok, 'no roll for player 2');
    ok((await e.call('act', { action: { t: 'end_turn' } })).ok);
    await a.poll();
    eq([a.view.state.p2, a.view.state.cur], [null, E.orderFrom(st, st.cur)[1]], 'the turn passes to the player after player 1 in turn order');
    eq(E.second(a.view.state), E.orderFrom(st, 4)[1], 'and player 2 moves on with it');
  });

  console.log('seats');
  await test('leaving mid-game hands the seat to a bot; the host can reopen it and a friend takes over', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store), c = client(store);
    await a.create('Ann'); await b.join(a.code, 'Bo');
    await a.call('start');
    await b.call('leave');
    await a.poll();
    eq([a.view.seats[1].kind, a.view.seats[1].name, a.view.state.players[1].bot], ['bot', 'Wren', 'medium']);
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
  const mixes = [[1, 'one person and three bots', {}], [2, 'two people and two bots', { numberMode: 'random' }], [4, 'four people', { strictPhases: true, target: 8 }],
    [2, 'two people and three bots (five players)', { players: 5 }], [3, 'three people and three bots (six players)', { players: 6, strictPhases: true }],
    [6, 'six people', { players: 6, numberMode: 'random' }],
    [3, 'three people and four bots (seven players)', { players: 7 }], [4, 'four people and four bots (eight players)', { players: 8, strictPhases: true }],
    [8, 'eight people', { players: 8, numberMode: 'random' }]];
  for (const [n, label, opts] of mixes) {
    await test(games + ' game' + (games === 1 ? '' : 's') + ' with ' + label + ' ' + JSON.stringify(opts) + ' finish, nothing private leaks, versions agree', async () => {
      realDraw();
      let turns = 0;
      const tally = {};
      for (let g = 0; g < games; g++) {
        const store = memoryStore();
        const humans = [client(store)];
        await humans[0].create('P0', opts);
        for (let i = 1; i < n; i++) { const c = client(store); ok((await c.join(humans[0].code, 'P' + i)).ok); humans.push(c); }
        for (let i = n; i < (opts.players || 4); i++) await humans[0].call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][(g + i) % 3] });
        ok((await humans[0].call('start')).ok);
        const t = await playOut(humans, g + n * 31);
        for (const k in t) tally[k] = (tally[k] || 0) + t[k];
        const v = humans[0].view;
        eq(v.phase, 'over', 'game ' + g + ' did not finish (turn ' + v.state.turn + ')');
        ok(E.vp(v.state, v.state.winner) >= v.state.target, 'the final score as everyone sees it reaches the target (victory point cards turned up)');
        for (const h of humans) eq([h.view.v, h.view.phase, h.view.state.winner], [v.v, 'over', v.state.winner], 'players disagree at the end');
        ok(v.state.log.length <= 160, 'log is trimmed for clients');
        turns += v.state.turn;
        const back = await humans[0].call('rematch');
        eq([back.view.phase, back.view.state, back.view.seats.map((s) => s.kind).join(), !!back.view.preview], ['lobby', null, humans[0].view.seats.map((s) => s.kind).join(), true]);
      }
      console.log('        average ' + Math.round(turns / games) + ' turns; people moved ' + JSON.stringify(tally));
    });
  }

  console.log(`\n${passed} passed, ${failed} failed (${checked} views checked for privacy)`);
  process.exit(failed ? 1 : 0);
})();
