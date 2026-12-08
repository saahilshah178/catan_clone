// Server-level tests for Traders & Barbarians online rooms: drives server/rooms.js directly (no HTTP,
// memory store), with "players" who only ever see their own view. Every view is checked against the
// room's real state for anything its seat may not know. Usage: node test/tb/rooms.js [games]
const { handle, seating } = require('../../server/rooms.js');
const { memoryStore } = require('../../server/store.js');
const TB = require('../../server/tbcore.js');
const E = TB.E;
const RES = TB.RES;

const games = parseInt(process.argv[2] || '1', 10);
const SCENARIOS = ['base'].concat(Object.keys(TB.SC).sort());
const VARIANTS = ['friendlyRobber', 'ports', 'events', 'two'];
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
const allHidden = (list) => Array.isArray(list) && list.every((x) => x === '?');

// ------------------------------------------------------------ privacy
// keys that must never reach a browser, at any depth (the dice generator, the deal's seed, queued dice,
// another seat's private log text)
const NEVER = new Set(['rng', 'seed', 'diceQueue', 'dieQueue', 'secret']);
function scanKeys(o, path, where) {
  if (!o || typeof o !== 'object') return;
  for (const k of Object.keys(o)) {
    ok(!NEVER.has(k), where + ': ' + path + '.' + k + ' reached a browser');
    scanKeys(o[k], path + '.' + k, where);
  }
}
const PREVIEW_KEYS = ['players', 'artSeed', 'deal', 'scenario', 'variants', 'target', 'grid', 'extras', 'hexes', 'ports', 'robber', 'layout', 'numberMode', 'spiralStart', 'buildings', 'roads', 'neutrals', 'barbarians', 'trains'];
const tokens = new Set(); // every seat token handed out: none may appear in any answer
let checked = 0;

// a view must never carry anything its seat may not know; `room` is the stored room at the view's version
function checkPrivate(json, where, room) {
  const text = JSON.stringify(json);
  for (const t of tokens) ok(text.indexOf(t) < 0 || json.token === t, where + ': a seat token leaked');
  scanKeys(json, 'answer', where);
  const view = json.view;
  if (!view) return;
  eq(view.game, 'traders', where + ': the view names its game');
  ok(view.seats.length === (view.opts.variants.two ? 2 : view.opts.players || 4), where + ': ' + view.seats.length + ' seats for ' + JSON.stringify(view.opts));
  if (view.preview) {
    const pv = view.preview;
    ok(Object.keys(pv).every((k) => PREVIEW_KEYS.includes(k)), where + ': the lobby island carries more than the island: ' + Object.keys(pv).join());
    eq(pv.players, [], where + ': players on the lobby island');
    ok(pv.buildings.every((b) => b == null || b.p >= view.seats.length), where + ': a building other than a neutral one on the lobby island');
    if (room && room.deal) {
      ok(pv.deal !== room.deal.seed && pv.artSeed === room.deal.art, where + ': the lobby shows the deal id and art, never the seed');
      ok(pv.artSeed !== (Math.imul(room.deal.seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) % 9973 || pv.artSeed === room.deal.art, where);
    }
  }
  const st = view.state;
  if (!st) return;
  checked++;
  const me = view.you, over = st.phase === 'over';
  if (st.stacks) for (const k in st.stacks) ok(allHidden(st.stacks[k]), where + ': the ' + k + ' commodity stack leaked');
  ok(allHidden(st.devDeck), where + ': development deck order leaked');
  ok(allHidden(st.eventDeck), where + ': event deck order leaked');
  if (st.fishSupply) ok(allHidden(st.fishSupply), where + ': fish supply order leaked');
  ok(st.log.every((en) => !en.secret), where + ': private log text leaked');
  if (st.gifts) ok(st.gifts.every((g) => g.from === me || g.res === '?'), where + ': a gift leaked');
  st.players.forEach((pl, q) => {
    if (q === me) {
      ok(!('hidden' in pl.hand), where + ': own hand is masked');
      ok(pl.dev.every((c) => c !== '?') && pl.devNew.every((c) => c !== '?'), where + ': own cards are masked');
      if (pl.fish) ok(pl.fish.every((x) => x !== '?'), where + ': own fish are masked');
      return;
    }
    ok(RES.every((k) => pl.hand[k] === 0) && Number.isInteger(pl.hand.hidden), where + ': seat ' + me + ' can see the hand of seat ' + q);
    ok(allHidden(pl.dev) && allHidden(pl.devNew), where + ': seat ' + me + ' can see the development cards of seat ' + q);
    if (!over) eq(pl.vpCards, 0, where + ': hidden victory point cards of seat ' + q + ' leaked');
    if (pl.fish) ok(allHidden(pl.fish), where + ': seat ' + me + ' can see the fish values of seat ' + q);
  });
  if (!room || room.v !== view.v || !room.state) return;
  // the masks hide values, not amounts: compare with the real game
  const real = room.state;
  eq(st.artSeed, real.artSeed, where + ': art seed');
  eq([st.devDeck.length, st.eventDeck.length, st.fishSupply ? st.fishSupply.length : -1], [real.devDeck.length, real.eventDeck.length, real.fishSupply ? real.fishSupply.length : -1], where + ': deck sizes');
  if (st.stacks) for (const k in st.stacks) eq(st.stacks[k].length, real.stacks[k].length, where + ': stack size');
  st.players.forEach((pl, q) => {
    const rp = real.players[q];
    eq(pl.gold, rp.gold, where + ': gold is public');
    if (q === me) {
      eq([pl.hand, pl.dev, pl.vpCards, pl.fish], [rp.hand, rp.dev, rp.vpCards, rp.fish], where + ': own seat as it really is');
      return;
    }
    eq(pl.hand.hidden, sum(rp.hand), where + ': hand count of seat ' + q);
    eq(pl.dev.length + pl.vpCards, rp.dev.length + rp.vpCards, where + ': card count of seat ' + q);
    if (rp.fish) eq(pl.fish.length, rp.fish.length, where + ': fish count of seat ' + q);
  });
}

function client(store) {
  const c = { code: null, token: null, seat: -1, view: null, game: 'traders' };
  c.call = async (op, args) => {
    const r = await handle(Object.assign({ op, code: c.code, token: c.token, game: c.game }, args || {}), store);
    const j = r.json;
    if (j.token) tokens.add(j.token);
    if (j.ok && j.same) ok(Object.keys(j).every((k) => ['ok', 'same', 'online'].includes(k)), op + ': an unchanged poll says more than that');
    if (j.ok && j.view && c.game === 'traders') {
      c.view = j.view;
      if (Number.isInteger(j.view.you)) c.seat = j.view.you;
      checkPrivate(j, op, await store.get(j.view.code));
    } else if (j.ok && j.view) { c.view = j.view; if (Number.isInteger(j.view.you)) c.seat = j.view.you; }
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
    const roll = BH.rand(box);
    const n = st.players.length;
    if (d.type === 'main' && roll < 0.04) {
      const h = st.players[c.seat].hand, other = (c.seat + 1 + Math.floor(BH.rand(box) * (n - 1))) % n;
      const give = RES.find((k) => h[k] > 0), get = RES.find((k) => k !== give);
      if (give) {
        const r = await c.call('act', { action: { t: 'offer_trade', to: other, give: { [give]: 1 }, get: { [get]: 1 } } });
        if (r.ok) return 'offer';
      }
    }
    if (roll > 0.85 && d.type !== 'setup_building' && d.type !== 'setup_road') {
      let a = null;
      try { a = E.randomAction(st, box); } catch (err) { a = null; }
      if (a && a.t !== 'offer_trade') {
        const r = await c.call('act', { action: a });
        if (r.ok) return 'random';
      }
    }
    const h = await c.call('hint');
    ok(h.ok && h.hint && h.hint.action, 'no hint for seat ' + c.seat + ' on ' + d.type);
    const r = await c.call('act', { action: h.hint.action });
    if (r.ok) return 'hint';
    // the hint is worked out on the seat's view: a move it cannot see is refused; anything legal will do
    const a = E.randomAction(c.view.state, box);
    const r2 = await c.call('act', { action: a });
    ok(r2.ok, 'hinted move refused: ' + r.error + ' ' + JSON.stringify(h.hint.action) + '; and a random one: ' + r2.error);
    if (process.env.TB_ROOMS_VERBOSE) console.log('        hint refused (' + d.type + '): ' + r.error + ' ' + JSON.stringify(h.hint.action));
    return 'refused';
  };
}
const BH = globalThis.BH;

// plays a room to the end: people follow their policy, bots are ticked by whoever is first
async function playOut(humans, g, maxSteps) {
  const lead = humans[0];
  const moves = new Map(humans.map((h) => [h, policy(h, g)]));
  const tally = { hint: 0, random: 0, offer: 0, tick: 0, refused: 0 };
  for (const h of humans) await h.poll(); // the start drew the seating: everyone learns their seat
  let steps = 0, lastV = lead.view.v;
  while (lead.view.phase === 'playing' && steps++ < (maxSteps || 12000)) {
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
const variantsOf = (bits) => { const v = {}; VARIANTS.forEach((k, i) => { v[k] = !!(bits & (1 << i)); }); return v; };
const defaultTarget = (sc, v) => (TB.SC[sc] && TB.SC[sc].target || TB.TARGETS[sc]) + (v.ports ? 1 : 0);

(async () => {
  console.log('lobby');
  await test('create a traders room: cleaned options, the real island to look at, people join', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    const cr = await a.create('Ann', { scenario: 'traders', variants: { events: true, ports: 'yes', junk: true }, numberMode: 'random', target: 14, fair: false, junk: 1 });
    ok(cr.ok && /^[A-HJ-NP-Z2-9]{5}$/.test(cr.code), 'code ' + cr.code);
    eq([a.view.game, a.view.phase, a.view.seats.map((s) => s.kind)], ['traders', 'lobby', ['human', 'open', 'open', 'open']]);
    eq(a.view.opts, { players: 4, scenario: 'traders', variants: { friendlyRobber: false, ports: false, events: true, two: false }, target: 14, shuffleTiles: true, shuffleNumbers: true, numberMode: 'random', shufflePorts: true, fair: false });
    const pv = a.view.preview;
    ok(pv && pv.scenario === 'traders' && pv.hexes.length >= 37 && pv.grid && Number.isInteger(pv.deal), 'the lobby carries the island');
    ok(pv.extras.plazas.length === 3 && pv.barbarians.length === 3 && pv.layout.commodity, 'with its plazas, commodity hexes and barbarians');
    ok((await b.join(cr.code.toLowerCase(), 'Bo')).ok);
    eq([b.seat, b.view.game, b.view.preview.deal], [1, 'traders', pv.deal], 'everyone sees the same island');
    // the options: scenario ids from TB.SC (and base), variants and board switches booleans, targets 0 or 8..18
    for (const junk of [{ scenario: 'atlantis' }, { scenario: '__proto__' }, { scenario: 'toString' }, { target: 7 }, { target: 19 }, { target: 12.5 }, { target: '12' },
      { numberMode: 'fixed' }, { variants: { two: 1 } }, { variants: 'two' }, { fair: 'no' }]) {
      ok((await a.call('opts', { opts: junk })).ok);
    }
    eq(a.view.opts, { players: 4, scenario: 'traders', variants: { friendlyRobber: false, ports: false, events: true, two: false }, target: 14, shuffleTiles: true, shuffleNumbers: true, numberMode: 'random', shufflePorts: true, fair: false }, 'nothing junk got in');
    eq(a.view.preview.deal, pv.deal, 'and nothing junk dealt a new island');
    ok((await a.call('opts', { opts: { target: 0 } })).ok);
    eq([a.view.opts.target, a.view.preview.deal], [0, pv.deal], 'the points to win do not deal a new island');
    ok((await a.call('opts', { opts: { scenario: 'fishing' } })).ok);
    ok(a.view.preview.deal !== pv.deal && a.view.preview.scenario === 'fishing' && a.view.preview.layout.fishGrounds, 'a new scenario deals a new island');
    let d1 = a.view.preview.deal;
    ok((await a.call('opts', { opts: { numberMode: 'spiral' } })).ok);
    ok(a.view.preview.deal !== d1 && a.view.preview.numberMode === 'spiral', 'so does a board switch');
    d1 = a.view.preview.deal;
    ok((await a.call('opts', { opts: { variants: { ports: true } } })).ok);
    eq([a.view.opts.variants, a.view.preview.variants.ports], [{ friendlyRobber: false, ports: true, events: true, two: false }, true], 'variants merge');
    d1 = a.view.preview.deal;
    ok((await a.call('opts', { opts: {}, redeal: true })).ok);
    ok(a.view.preview.deal !== d1, 'the host can deal again');
    eq((await b.call('opts', { opts: {}, redeal: true })).reason, 'host_only');
    eq((await b.call('opts', { opts: { scenario: 'rivers' } })).reason, 'host_only');
    eq((await b.call('seat', { seat: 2, kind: 'bot' })).reason, 'host_only');
    eq((await b.call('start')).reason, 'host_only');
    ok((await a.call('seat', { seat: 2, kind: 'bot', level: 'hard' })).ok);
    eq(a.view.seats[2], { kind: 'bot', name: 'Odile', color: 'ivory', level: 'hard', online: true });
    ok((await b.call('me', { name: 'Bobby', color: 'ivory' })).ok);
    eq([b.view.seats[1].color, b.view.seats[2].color], ['ivory', 'azure']);
    // the island in the lobby is the island the game is played on
    const island = JSON.stringify([a.view.preview.hexes, a.view.preview.ports, a.view.preview.layout]);
    ok((await a.call('start')).ok);
    ok(!a.view.preview, 'no lobby island once the game is on');
    eq(JSON.stringify([a.view.state.hexes, a.view.state.ports, a.view.state.layout]), island, 'the game is played on the island shown in the lobby');
    eq([a.view.state.scenario, a.view.state.target, a.view.state.variants], ['fishing', defaultTarget('fishing', { ports: true }), { friendlyRobber: false, ports: true, events: true, two: false }], 'target 0 is the scenario default (+1 with ports)');
    eq(a.view.state.players.map((p) => [p.name, p.color, p.bot]), [['Ann', 'crimson', null], ['Bobby', 'ivory', null], ['Odile', 'azure', 'hard'], ['Pell', 'onyx', 'medium']]);
  });

  await test('every scenario with every combination of variants creates, joins, starts and plays its first moves', async () => {
    const store = memoryStore();
    let n = 0;
    for (const sc of SCENARIOS) {
      for (let bits = 0; bits < 16; bits++) {
        const v = variantsOf(bits);
        const a = client(store), b = client(store);
        const target = bits % 3 === 0 ? 0 : 9 + bits % 6;
        ok((await a.create('Ann', { scenario: sc, variants: v, target, numberMode: bits & 1 ? 'random' : 'spiral', shuffleTiles: bits !== 5 })).ok, sc + ' ' + bits);
        eq([a.view.opts.scenario, a.view.opts.variants, a.view.seats.length], [sc, v, v.two ? 2 : 4], sc + ' ' + bits);
        ok((await b.join(a.code, 'Bo')).ok);
        if (!v.two) ok((await a.call('seat', { seat: 3, kind: 'bot', level: 'easy' })).ok);
        const pv = a.view.preview;
        ok((await a.call('start')).ok, sc + ' ' + bits);
        const st = a.view.state;
        eq([st.scenario, st.variants, st.players.length, st.neutrals.length, st.target], [sc, v, v.two ? 2 : 4, v.two ? 2 : 0, target || defaultTarget(sc, v)], sc + ' ' + bits);
        eq(JSON.stringify([st.hexes, st.ports, st.buildings, st.barbarians, st.artSeed]), JSON.stringify([pv.hexes, pv.ports, pv.buildings, pv.barbarians, pv.artSeed]), sc + ' ' + bits + ': the lobby island is the game\'s');
        await b.poll();
        // the first few placements: people by hint, bots by tick
        for (let i = 0; i < 6 && a.view.phase === 'playing'; i++) {
          const d = E.decision(a.view.state);
          const who = [a, b].find((c) => c.seat === d.player);
          if (who) { if (who === b) await b.poll(); const h = await who.call('hint'); ok((await who.call('act', { action: h.hint.action })).ok); }
          else ok((await a.call('tick', { since: a.view.v })).ok);
          await a.poll();
        }
        n++;
      }
    }
    eq(n, SCENARIOS.length * 16);
  });

  await test('the art variation of an island says nothing about its seed (and so nothing about the dice)', async () => {
    const store = memoryStore();
    let derived = 0;
    for (let i = 0; i < 3; i++) {
      const a = client(store);
      await a.create('Ann', { scenario: SCENARIOS[i + 1] });
      const art = a.view.preview.artSeed;
      ok((await a.call('start')).ok);
      eq(a.view.state.artSeed, art, 'the game is painted as the lobby island was');
      const room = await store.get(a.code);
      if (art === (Math.imul(room.state.seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) % 9973) derived++;
    }
    ok(derived < 3, 'artSeed is drawn apart from the seed');
  });

  await test('Catan for Two: a room of 2 seats; switching it on and off in the lobby adds and removes seats', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store), c = client(store), d = client(store);
    await a.create('Ann', { variants: { two: true } });
    eq(a.view.seats.map((s) => [s.kind, s.color]), [['human', 'crimson'], ['open', 'azure']]);
    eq(a.view.preview.buildings.filter((x) => x).map((x) => x.p), [2, 3], 'the neutral settlements are on the lobby island');
    ok((await b.join(a.code, 'Bo')).ok);
    eq(b.seat, 1);
    eq((await c.join(a.code, 'Cy')).reason, 'full', 'a third person finds no seat');
    eq((await a.call('seat', { seat: 2, kind: 'bot' })).reason, 'bad_request', 'there is no third seat to fill');
    // off: two open seats come back, in colours nobody has
    ok((await b.call('me', { color: 'ivory' })).ok);
    ok((await a.call('opts', { opts: { variants: { two: false } } })).ok);
    eq(a.view.seats.map((s) => [s.kind, s.color]), [['human', 'crimson'], ['human', 'ivory'], ['open', 'azure'], ['open', 'onyx']]);
    ok((await c.join(a.code, 'Cy')).ok);
    eq(c.seat, 2);
    // on again with three people: refused, nothing changes
    const r = await a.call('opts', { opts: { variants: { two: true }, scenario: 'rivers' } });
    eq([r.ok, r.reason], [false, 'bad_request']);
    ok(/Remove the extra players/.test(r.error), r.error);
    await a.poll();
    eq([a.view.opts.variants.two, a.view.opts.scenario, a.view.seats.length], [false, 'base', 4], 'the refused change left the room alone');
    // the host makes room: Bo is removed; Cy (seat 2) moves into the freed seat 1 with their colour
    ok((await a.call('seat', { seat: 1, kind: 'bot' })).ok);
    eq((await b.poll()).reason, 'forbidden');
    ok((await a.call('opts', { opts: { variants: { two: true } } })).ok);
    eq(a.view.seats.map((s) => [s.kind, s.name, s.color]), [['human', 'Ann', 'crimson'], ['human', 'Cy', 'azure']]);
    await c.poll();
    eq([c.view.you, c.seat], [1, 1], 'the moved person learns their new seat from the next poll');
    // a host in a dropped seat moves too and stays host
    const e = client(store), f = client(store), g = client(store);
    await e.create('Eve'); await f.join(e.code, 'Fay'); await g.join(e.code, 'Gil');
    ok((await e.call('seat', { seat: 1, kind: 'open' })).ok);
    await e.call('leave');
    await g.poll();
    eq([g.view.host, g.seat], [2, 2]);
    ok((await g.call('opts', { opts: { variants: { two: true } } })).ok);
    eq([g.view.host, g.view.you, g.view.seats.map((s) => s.kind)], [0, 0, ['human', 'open']], 'the host takes the first free seat');
    ok((await d.join(g.code, 'Dee')).ok);
    eq(d.seat, 1);
    // a two-player game: 2 players and 2 neutrals; the bot seat plays through the neutral moves
    ok((await g.call('seat', { seat: 1, kind: 'bot' })).ok);
    eq((await d.poll()).reason, 'forbidden');
    ok((await g.call('start')).ok);
    eq([g.view.state.players.length, g.view.state.neutrals.length, g.view.seats.length], [2, 2, 2]);
    eq((await g.call('seat', { seat: 2, kind: 'bot' })).reason, 'bad_request');
    eq((await g.call('opts', { opts: { variants: { two: false } } })).reason, 'bad_request', 'options are fixed once the game starts');
    await playOut([g], 3, 4000);
    eq(g.view.phase, 'over', 'the two-player game finished');
    ok((await g.call('rematch')).ok);
    eq([g.view.phase, g.view.seats.length, g.view.preview.variants.two], ['lobby', 2, true]);
  });

  await test('a code from another game is refused with the game it belongs to, and nobody is seated', async () => {
    const store = memoryStore();
    const a = client(store);
    await a.create('Ann');
    for (const game of [undefined, 'cities', 'seafarers', 'bogus']) {
      const o = client(store);
      o.game = game;
      const r = await o.join(a.code, 'Ox');
      eq([r.ok, r.reason, r.game], [false, 'wrong_game', 'traders'], 'a ' + game + ' page');
      ok(/Traders & Barbarians/.test(r.error), r.error);
      const p = await handle({ op: 'poll', code: a.code, token: a.token, since: -1, game }, store);
      eq([p.json.reason, p.json.game], ['wrong_game', 'traders']);
    }
    await a.poll();
    eq(a.view.seats.map((s) => s.kind), ['human', 'open', 'open', 'open'], 'the refused joins took no seat');
    // and the other way round: a traders page holding a Cities & Knights or Saltwind Isles code
    for (const game of [undefined, 'cities', 'seafarers']) {
      const host = client(store);
      host.game = game;
      const made = await host.create('Hal');
      eq(made.view.game, game || 'cities', 'a request that names no game makes a Cities & Knights room');
      const t = client(store);
      const w = await t.join(host.code, 'Tia');
      eq([w.reason, w.game], ['wrong_game', game || 'cities']);
      const p = await handle({ op: 'poll', code: host.code, token: host.token, since: -1, game: 'traders' }, store);
      eq([p.json.reason, p.json.game], ['wrong_game', game || 'cities']);
      await host.poll();
      eq(host.view.seats.map((s) => s.kind), ['human', 'open', 'open', 'open']);
    }
  });

  await test('removing a player locks them out; leaving reopens the seat and passes the host on', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store), c = client(store);
    await a.create('Ann', { scenario: 'caravans' }); await b.join(a.code, 'Bo'); await c.join(a.code, 'Cy');
    ok((await a.call('seat', { seat: 1, kind: 'open' })).ok);
    eq((await b.poll()).reason, 'forbidden');
    eq((await handle({ op: 'act', code: a.code, token: 'nope', game: 'traders', action: { t: 'roll' } }, store)).json.reason, 'forbidden');
    eq((await handle({ op: 'hint', code: a.code, token: b.token, game: 'traders' }, store)).json.reason, 'forbidden');
    await a.call('leave');
    await c.poll();
    eq([c.view.host, c.view.seats.map((s) => s.kind)], [2, ['open', 'open', 'human', 'open']]);
    ok(c.view.preview && c.view.preview.scenario === 'caravans', 'the island stays for the new host');
    await c.call('leave');
    eq((await handle({ op: 'poll', code: a.code, token: c.token, since: -1, game: 'traders' }, store)).json.reason, 'not_found', 'an empty room is deleted');
  });

  console.log('playing');
  await test('moves: only the seat whose decision it is, illegal moves refused, stale ticks ignored', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    await a.create('Ann', { scenario: 'traders' }); await b.join(a.code, 'Bo');
    await a.call('seat', { seat: 2, kind: 'bot', level: 'easy' });
    ok((await a.call('start')).ok);
    eq([a.view.phase, a.view.seats.map((s) => s.kind), a.view.state.players.map((p) => p.bot)], ['playing', ['human', 'human', 'bot', 'bot'], [null, null, 'easy', 'medium']]);
    eq((await a.call('start')).reason, 'bad_request');
    eq((await a.call('opts', { opts: { target: 16 } })).reason, 'bad_request', 'options are fixed once the game starts');
    eq((await a.call('me', { color: 'onyx' })).reason, 'bad_request', 'so are colours');
    await b.poll();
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
    eq((await other.call('hint')).hint, null, 'no hint for a seat that is not to move');
    ok((await actor.call('act', { action: { t: 'place_building', v: spot } })).ok);
    eq(actor.view.state.buildings[spot], { p: actor.seat, type: 'settlement' }, 'the move is in the answer');
    await other.poll();
    eq(other.view.state.buildings[spot], { p: actor.seat, type: 'settlement' }, 'and in the other person\'s next poll');
  });

  await test('version contention: concurrent ticks move one bot once; a refused write is retried, endless contention reported', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store);
    await a.create('Ann', { scenario: 'barbarians' }); await b.join(a.code, 'Bo');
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
    ok((await c.call('opts', { opts: { scenario: 'rivers', variants: { two: true } } })).ok, 'one refused write is retried');
    eq([c.view.opts.scenario, c.view.seats.length], ['rivers', 2]);
    fail = 99;
    eq((await c.call('seat', { seat: 1, kind: 'bot' })).reason, 'conflict', 'endless contention is reported, not swallowed');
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
    eq(E.decision(a.view.state).type, 'main', 'the bot has already answered');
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
    ok((await b.call('act', { action: { t: 'respond', accept: true } })).ok);
    await a.poll();
    eq(a.view.state.lastTrade.to, 1);
    eq(a.view.state.players[1].hand.hidden, E.handSize(b.view.state, 1), 'the asker sees only a count of the other hand');
  });

  await test('leaving mid-game hands the seat to a bot; the host can reopen it and a friend takes over', async () => {
    const store = memoryStore();
    const a = client(store), b = client(store), c = client(store);
    await a.create('Ann', { scenario: 'rivers' }); await b.join(a.code, 'Bo');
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
    await playOut([a, c], 0, 500);
    ok(a.view.state.turn > 4, 'the game moved on with the new player');
  });

  await test('the bots keep their per-turn notes in the room (a fresh process would forget them)', async () => {
    const store = memoryStore();
    const a = client(store);
    await a.create('Ann', { scenario: 'traders' });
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

  console.log('whole games (a policy for people, ticks for bots; every view checked against the real game)');
  const mixes = [
    [1, {}, 'one person and three bots'],
    [2, { friendlyRobber: true, ports: true, events: true }, 'two people and two bots, friendly robber + ports + events'],
    [4, { ports: true }, 'four people, ports'],
    [1, { two: true }, 'Catan for Two: one person and a bot'],
    [2, { two: true, events: true }, 'Catan for Two: two people, events'],
  ];
  for (const sc of SCENARIOS) {
    for (const [n, variants, label] of mixes) {
      await test(sc + ': ' + games + ' game' + (games === 1 ? '' : 's') + ' with ' + label + ' finish, nothing private leaks, versions agree', async () => {
        realDraw();
        let turns = 0;
        const tally = {};
        for (let g = 0; g < games; g++) {
          const store = memoryStore();
          const humans = [client(store)];
          await humans[0].create('P0', { scenario: sc, variants });
          const seats = humans[0].view.seats.length;
          for (let i = 1; i < n; i++) { const c = client(store); ok((await c.join(humans[0].code, 'P' + i)).ok); humans.push(c); }
          for (let i = n; i < seats; i++) await humans[0].call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][(g + i) % 3] });
          ok((await humans[0].call('start')).ok);
          eq([humans[0].view.state.scenario, humans[0].view.state.players.length], [sc, seats]);
          const t = await playOut(humans, g + n * 31);
          for (const k in t) tally[k] = (tally[k] || 0) + t[k];
          const v = humans[0].view;
          eq(v.phase, 'over', 'game ' + g + ' did not finish (turn ' + v.state.turn + ')');
          ok(E.vp(v.state, v.state.winner) >= E.target(v.state, v.state.winner), 'the final score as everyone sees it reaches the target (victory point cards turned up)');
          for (const h of humans) eq([h.view.v, h.view.phase, h.view.state.winner], [v.v, 'over', v.state.winner], 'players disagree at the end');
          ok(v.state.log.length <= 160, 'log is trimmed for clients');
          turns += v.state.turn;
          const back = await humans[0].call('rematch');
          eq([back.view.phase, back.view.state, back.view.seats.map((s) => s.kind).join(), back.view.preview && back.view.preview.scenario], ['lobby', null, v.seats.map((s) => s.kind).join(), sc]);
        }
        console.log('        average ' + Math.round(turns / games) + ' turns; people moved ' + JSON.stringify(tally));
      });
    }
  }

  console.log('five and six players');
  await test('every scenario in a room of 5 and of 6: the lobby shows the 5-6 island, the game starts paired and plays its first moves', async () => {
    const store = memoryStore();
    for (const sc of SCENARIOS) {
      for (const n of [5, 6]) {
        const a = client(store), b = client(store);
        ok((await a.create('Ann', { scenario: sc, players: n, variants: { events: n === 6, friendlyRobber: n === 5 } })).ok);
        eq([a.view.opts.players, a.view.seats.length], [n, n], sc + ' ' + n);
        const pv = a.view.preview;
        eq(pv.hexes.filter((h) => h.terrain !== 'sea').length, sc === 'traders' ? 37 : 30, sc + ': the 5-6 island in the lobby');
        eq(pv.ports.length, 11);
        ok((await b.join(a.code, 'Bo')).ok);
        for (let i = 2; i < n; i++) ok((await a.call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][i % 3] })).ok);
        ok((await a.call('start')).ok, sc + ' ' + n);
        const st = a.view.state;
        eq([st.players.length, st.paired, st.p2], [n, true, null], sc + ' ' + n);
        eq(JSON.stringify([st.hexes, st.ports, st.barbarians, st.artSeed]), JSON.stringify([pv.hexes, pv.ports, pv.barbarians, pv.artSeed]), sc + ': the lobby island is the game\'s');
        await b.poll();
        for (let i = 0; i < 14 && a.view.phase === 'playing'; i++) {
          const d = E.decision(a.view.state);
          const who = [a, b].find((c) => c.seat === d.player);
          if (who) { if (who === b) await b.poll(); const h = await who.call('hint'); ok((await who.call('act', { action: h.hint.action })).ok); }
          else ok((await a.call('tick', { since: a.view.v })).ok);
          await a.poll();
        }
      }
    }
  });
  await test('5 and 6 seats in the lobby: growing and shrinking the table; Catan for Two still makes a two-seat room', async () => {
    const store = memoryStore();
    const a = client(store);
    await a.create('Ann', { players: 6 });
    eq(a.view.seats.length, 6);
    eq(new Set(a.view.seats.map((s) => s.color)).size, 6, 'six different colours');
    ok((await a.call('opts', { opts: { variants: { two: true } } })).ok);
    eq([a.view.seats.length, a.view.opts.players, a.view.preview.hexes.filter((h) => h.terrain !== 'sea').length], [2, 6, 19], 'Catan for Two: two seats on the 19-hex island');
    ok((await a.call('opts', { opts: { variants: { two: false } } })).ok);
    eq([a.view.seats.length, a.view.preview.hexes.filter((h) => h.terrain !== 'sea').length], [6, 30], 'back to six seats and the big island');
    ok((await a.call('opts', { opts: { players: 5 } })).ok);
    eq(a.view.seats.length, 5);
    ok((await a.call('opts', { opts: { players: 4 } })).ok);
    eq([a.view.seats.length, a.view.preview.hexes.filter((h) => h.terrain !== 'sea').length], [4, 19]);
    ok((await a.call('opts', { opts: { players: 5, variants: { two: true } } })).ok);
    ok((await a.call('start')).ok);
    eq([a.view.state.players.length, a.view.state.paired, a.view.state.neutrals.length], [2, false, 2]);
  });
  for (const [n, people, sc, variants] of [[6, 6, 'base', {}], [5, 2, 'base', { ports: true, events: true }], [6, 1, 'barbarians', {}]]) {
    await test(sc + ' with ' + n + ' seats (' + people + (people === 1 ? ' person' : ' people') + '): a whole game finishes, every seat\'s view stays private, player 2 plays their part', async () => {
      realDraw();
      const store = memoryStore();
      const humans = [client(store)];
      await humans[0].create('P0', { scenario: sc, players: n, variants });
      for (let i = 1; i < people; i++) { const c = client(store); ok((await c.join(humans[0].code, 'P' + i)).ok); humans.push(c); }
      for (let i = people; i < n; i++) await humans[0].call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][i % 3] });
      ok((await humans[0].call('start')).ok);
      const before = checked;
      const t = await playOut(humans, n * 7 + people, 30000);
      const v = humans[0].view;
      eq(v.phase, 'over', 'the game did not finish (turn ' + v.state.turn + ')');
      ok(v.state.log.some((l) => l.kind === 'pair'), 'player 2 took their parts');
      ok(E.vp(v.state, v.state.winner) >= E.target(v.state, v.state.winner));
      for (const h of humans) eq([h.view.v, h.view.state.winner], [v.v, v.state.winner], 'players disagree at the end');
      const seen = new Set(humans.map((h) => h.view.you));
      eq(seen.size, people);
      ok(checked > before, 'views were checked');
      console.log('        ' + v.state.turn + ' turns; people moved ' + JSON.stringify(t));
    });
  }

  console.log('seven and eight players');
  await test('every scenario in a room of 7 and of 8: the lobby shows the 7-8 island, the game starts paired four seats on and plays its first moves', async () => {
    const store = memoryStore();
    for (const sc of SCENARIOS) {
      for (const n of [7, 8]) {
        const a = client(store), b = client(store);
        ok((await a.create('Ann', { scenario: sc, players: n, variants: { events: n === 8, ports: n === 7 } })).ok);
        eq([a.view.opts.players, a.view.seats.length], [n, n], sc + ' ' + n);
        eq(new Set(a.view.seats.map((s) => s.color)).size, n, n + ' different colours');
        const pv = a.view.preview;
        eq(pv.hexes.filter((h) => h.terrain !== 'sea').length, sc === 'traders' ? 52 : 44, sc + ': the 7-8 island in the lobby');
        eq(pv.ports.length, 13);
        ok((await b.join(a.code, 'Bo')).ok);
        for (let i = 2; i < n; i++) ok((await a.call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][i % 3] })).ok);
        ok((await a.call('start')).ok, sc + ' ' + n);
        const st = a.view.state;
        eq([st.players.length, st.paired, st.huge, st.p2], [n, true, true, null], sc + ' ' + n);
        eq(JSON.stringify([st.hexes, st.ports, st.barbarians, st.artSeed]), JSON.stringify([pv.hexes, pv.ports, pv.barbarians, pv.artSeed]), sc + ': the lobby island is the game\'s');
        await b.poll();
        for (let i = 0; i < 14 && a.view.phase === 'playing'; i++) {
          const d = E.decision(a.view.state);
          const who = [a, b].find((c) => c.seat === d.player);
          if (who) { if (who === b) await b.poll(); const h = await who.call('hint'); ok((await who.call('act', { action: h.hint.action })).ok); }
          else ok((await a.call('tick', { since: a.view.v })).ok);
          await a.poll();
        }
      }
    }
  });
  await test('7 and 8 seats in the lobby: growing and shrinking the table; Catan for Two still makes a two-seat room', async () => {
    const store = memoryStore();
    const a = client(store);
    await a.create('Ann', { players: 8 });
    eq(a.view.seats.length, 8);
    eq(new Set(a.view.seats.map((s) => s.color)).size, 8, 'eight different colours');
    eq(a.view.preview.hexes.filter((h) => h.terrain !== 'sea').length, 44);
    ok((await a.call('opts', { opts: { variants: { two: true } } })).ok);
    eq([a.view.seats.length, a.view.opts.players, a.view.preview.hexes.filter((h) => h.terrain !== 'sea').length], [2, 8, 19], 'Catan for Two: two seats on the 19-hex island');
    ok((await a.call('opts', { opts: { variants: { two: false } } })).ok);
    eq([a.view.seats.length, a.view.preview.hexes.filter((h) => h.terrain !== 'sea').length], [8, 44], 'back to eight seats and the 7-8 island');
    ok((await a.call('opts', { opts: { players: 7, scenario: 'traders' } })).ok);
    eq([a.view.seats.length, a.view.preview.hexes.filter((h) => h.terrain !== 'sea').length], [7, 52]);
    ok((await a.call('opts', { opts: { players: 6 } })).ok);
    eq([a.view.seats.length, a.view.preview.hexes.filter((h) => h.terrain !== 'sea').length], [6, 37], 'back to the 5-6 Traders & Barbarians island');
    ok((await a.call('opts', { opts: { players: 8, scenario: 'base' } })).ok);
    eq([a.view.seats.length, a.view.preview.hexes.filter((h) => h.terrain !== 'sea').length], [8, 44]);
    ok((await a.call('opts', { opts: { players: 4 } })).ok);
    eq([a.view.seats.length, a.view.preview.hexes.filter((h) => h.terrain !== 'sea').length], [4, 19]);
    ok((await a.call('opts', { opts: { players: 7, variants: { two: true } } })).ok);
    ok((await a.call('start')).ok);
    eq([a.view.state.players.length, a.view.state.paired, a.view.state.huge, a.view.state.neutrals.length], [2, false, false, 2]);
  });
  for (const [n, people, sc, variants] of [[8, 8, 'base', {}], [7, 2, 'base', { ports: true, events: true }], [8, 1, 'traders', {}], [7, 1, 'fishing', { friendlyRobber: true }]]) {
    await test(sc + ' with ' + n + ' seats (' + people + (people === 1 ? ' person' : ' people') + '): a whole game finishes, every seat\'s view stays private, player 2 plays their part', async () => {
      realDraw();
      const store = memoryStore();
      const humans = [client(store)];
      await humans[0].create('P0', { scenario: sc, players: n, variants });
      for (let i = 1; i < people; i++) { const c = client(store); ok((await c.join(humans[0].code, 'P' + i)).ok); humans.push(c); }
      for (let i = people; i < n; i++) await humans[0].call('seat', { seat: i, kind: 'bot', level: ['easy', 'medium', 'hard'][i % 3] });
      ok((await humans[0].call('start')).ok);
      const before = checked;
      const t = await playOut(humans, n * 7 + people, 30000);
      const v = humans[0].view;
      eq(v.phase, 'over', 'the game did not finish (turn ' + v.state.turn + ')');
      ok(v.state.huge, 'the 7-8 box');
      ok(v.state.log.some((l) => l.kind === 'pair'), 'player 2 took their parts');
      ok(E.vp(v.state, v.state.winner) >= E.target(v.state, v.state.winner));
      for (const h of humans) eq([h.view.v, h.view.state.winner], [v.v, v.state.winner], 'players disagree at the end');
      const seen = new Set(humans.map((h) => h.view.you));
      eq(seen.size, people);
      ok(checked > before, 'views were checked');
      console.log('        ' + v.state.turn + ' turns; people moved ' + JSON.stringify(t));
    });
  }

  console.log('bots: ' + JSON.stringify(Object.assign({}, TB.Bots.stats, { lastError: TB.Bots.stats.lastError ? String(TB.Bots.stats.lastError) : null })));
  console.log(`\n${passed} passed, ${failed} failed (${checked} views checked for privacy)`);
  process.exit(failed ? 1 : 0);
})();
