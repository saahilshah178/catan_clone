// Online rooms. The server owns the game: clients send one request per move to a single
// endpoint and poll for changes. Each client only ever receives E.viewFor(state, its seat).
//
//   handle(body, store) -> { status, json }      body = { op, code, token, ... }
//
// ops: health, create, join, poll, seat, me, opts, start, act, tick, hint, say, leave, rematch
//
// A room plays one of five games, fixed when it is created: `cities` (Cities & Knights, the
// default, and what every room stored before there was a choice plays), `seafarers` (Saltwind
// `classic` (Oakhaven, the classic island game), `explorers` (Corsair Reach) or `traders`
// (Traders & Barbarians). Everything that differs between them goes through GAMES below. A room has
// 4 seats, or 5 to 8 when the host sets `players` in the options (every game then plays its 5–6
// player rules, the bigger board and the paired players turn, or with 7 or 8 its 7–8 rules, a bigger
// board still), except a Traders & Barbarians room
// set for two players, which has 2. The host's options add and remove the last seats in the lobby.
//
// A seat's number is its place in the turn order: every game goes round by seat from whoever
// starts. In the lobby the seats fill in the order people arrive, so `start` draws the seating
// afresh (people and bots alike) and the order of play owes nothing to who joined when.
//
// The people in a room can talk: `say` adds a line to the room's chat. Only a seated person can
// (a seat run by a bot holds no token, and nothing here ever speaks for one), so a bot never
// chats. The chat travels with the room but is not part of the game: `room.v` counts every write,
// `room.gv` is the version of the last write that changed anything else, and a poll that has
// seen that much of the table is answered with the new lines alone.
'use strict';

const crypto = require('crypto');
const BH = require('./core.js');
const SF = require('./sfcore.js');
const CL = require('./clcore.js');
const EP = require('./epcore.js');
const TB = require('./tbcore.js');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I: codes get read out loud
const COLORS = ['crimson', 'azure', 'ivory', 'onyx', 'violet', 'amber', 'teal', 'rose'];
const BOT_NAMES = ['Ivo', 'Wren', 'Osric', 'Maud', 'Tilda', 'Fenn', 'Gisela', 'Hob'];
const MAX_SEATS = 8;
const SEAT_COUNTS = [4, 5, 6, 7, 8]; // what the host may set `players` to
const LEVELS = ['easy', 'medium', 'hard'];
const LOG_KEEP = 200;
const MAX_WAIT = 20; // seconds a poll may be held open
const CHAT_KEEP = 80;       // lines of chat a room remembers
const CHAT_MAX = 240;       // characters in one line
const CHAT_BURST = 5;       // lines one person may send ...
const CHAT_BURST_MS = 10000; // ... within this long
const TITLE = { cities: 'Cities & Knights', seafarers: 'Saltwind Isles', classic: 'Oakhaven', explorers: 'Corsair Reach', traders: 'Traders & Barbarians' };

class Fail extends Error {
  constructor(reason, message, status, extra) { super(message); this.reason = reason; this.status = status || 400; this.extra = extra || null; }
}
const need = (cond, reason, message, status, extra) => { if (!cond) throw new Fail(reason, message, status, extra); };
const randomU32 = () => crypto.randomBytes(4).readUInt32LE(0);
const bool = (o, out, keys) => { for (const k of keys) if (typeof o[k] === 'boolean') out[k] = o[k]; };
const BOARD_KEYS = ['shuffleTiles', 'shuffleNumbers', 'shufflePorts', 'fair'];
// the number of seats the host asked for (rooms stored before there was a choice have four)
const seatsAsked = (o) => (o && SEAT_COUNTS.includes(o.players) ? o.players : 4);
const setSeats = (o, out) => { if (SEAT_COUNTS.includes(o.players)) out.players = o.players; };

// ------------------------------------------------------------ the games
const GAMES = {
  cities: {
    id: 'cities',
    E: BH.E,
    botNames: BOT_NAMES,
    defaultOpts: () => ({ players: 4, shuffleTiles: true, shuffleNumbers: true, shufflePorts: true, fair: true, target: 13 }),
    cleanOpts(o, base) {
      const out = Object.assign({}, base);
      if (o && typeof o === 'object') {
        bool(o, out, BOARD_KEYS);
        setSeats(o, out);
        if ([10, 13, 16].includes(o.target)) out.target = o.target;
      }
      return out;
    },
    seatCount: seatsAsked,
    newGame(room, players) {
      const o = room.opts;
      return BH.E.newGame({
        seed: randomU32(), players, target: o.target,
        board: { shuffleTiles: o.shuffleTiles, shuffleNumbers: o.shuffleNumbers, shufflePorts: o.shufflePorts, fair: o.fair },
      });
    },
    choose: (st, p, level) => BH.Bot.choose(st, level),
    saveMem: (st, p, turn) => BH.Bot.saveMem({ seed: st.seed, turn }, p),
    loadMem: (st, p, m) => BH.Bot.loadMem(st, p, m),
    advise(st) { const h = BH.Bot.advise(st); return h ? { action: h.action, text: h.text } : null; },
    migrate: (st) => BH.E.migrate(st),
  },

  // Saltwind Isles deals its chart in the lobby, so the host sees the real map before starting.
  // The deal's seed stays on the server (it also drives the dice, the deck and the fog); the
  // lobby gets the chart as an onlooker would see it.
  seafarers: {
    id: 'seafarers',
    E: SF.E,
    botNames: ['Cora', 'Marina', 'Tobin', 'Greer', 'Pike', 'Isla', 'Jory', 'Kestrel'],
    defaultOpts: () => ({ players: 4, scenario: 'outer_isles', target: 0, shuffleTiles: true, shuffleNumbers: true, shufflePorts: true, fair: true }),
    cleanOpts(o, base) {
      const out = Object.assign({}, base);
      if (o && typeof o === 'object') {
        bool(o, out, BOARD_KEYS);
        setSeats(o, out);
        if (SF.SCENARIOS.some((sc) => sc.id === o.scenario)) out.scenario = o.scenario;
        if (o.target === 0 || (Number.isInteger(o.target) && o.target >= 10 && o.target <= 16)) out.target = o.target;
      }
      return out;
    },
    seatCount: seatsAsked,
    // a fresh chart for the lobby; `before` (the options it was dealt for) skips a deal that would not change it
    deal(room, before, again) {
      const o = room.opts;
      if (!again && room.deal && before && seatsAsked(before) === seatsAsked(o) && ['scenario'].concat(BOARD_KEYS).every((k) => before[k] === o[k])) return;
      const seed = randomU32();
      const st = sfGame(o, seed, room.seats.map((s, i) => ({ name: s.name || this.botNames[i], color: s.color, bot: null })));
      const preview = SF.E.viewFor(st, -1);
      // the art variation is drawn apart from the seed, so the picture says nothing about the dice
      const art = randomU32() % 9973;
      room.deal = { seed, art, id: randomU32() };
      room.preview = { layout: preview.layout, grid: preview.grid, hexes: preview.hexes, islands: preview.islands, ports: preview.ports, robber: preview.robber, pirate: preview.pirate, scenario: preview.scenario, players: [], artSeed: art, deal: room.deal.id };
    },
    newGame(room, players) {
      if (!room.deal) this.deal(room, null, true);
      const st = sfGame(room.opts, room.deal.seed, players);
      st.artSeed = room.deal.art;
      room.deal = null;
      room.preview = null;
      return st;
    },
    choose: (st, p) => SF.Bots.decide(st, p),
    saveMem: (st, p, turn) => SF.Bots.saveMem({ seed: st.seed, scenario: st.scenario, turn }, p),
    loadMem: (st, p, m) => SF.Bots.loadMem(st, p, m),
    advise(st, p) { const h = SF.Bots.hint(st, p); return h ? { action: h.action, text: h.why || h.text } : null; },
    migrate: (st) => SF.E.migrate(st),
  },

  // Oakhaven deals its island in the lobby too, so the host sees it (and can deal again) before
  // starting; as above the seed stays here and the art variation is drawn apart from it. Several
  // people can be asked one offer: each answers in turn (a bot inside the request, a person from
  // their own page), then the one who asked chooses when more than one accepts.
  classic: {
    id: 'classic',
    E: CL.E,
    botNames: ['Alder', 'Wren', 'Osric', 'Maud', 'Tilda', 'Fenn', 'Gisela', 'Hob'],
    defaultOpts: () => ({ players: 4, shuffleTiles: true, numberMode: 'spiral', shufflePorts: true, fair: true, target: 10, strictPhases: false }),
    cleanOpts(o, base) {
      const out = Object.assign({}, base);
      if (o && typeof o === 'object') {
        bool(o, out, ['shuffleTiles', 'shufflePorts', 'fair', 'strictPhases']);
        setSeats(o, out);
        if (o.numberMode === 'spiral' || o.numberMode === 'random') out.numberMode = o.numberMode;
        if (Number.isInteger(o.target) && o.target >= 8 && o.target <= 15) out.target = o.target;
      }
      return out;
    },
    seatCount: seatsAsked,
    deal(room, before, again) {
      const o = room.opts;
      if (!again && room.deal && before && seatsAsked(before) === seatsAsked(o) && ['shuffleTiles', 'numberMode', 'shufflePorts', 'fair'].every((k) => before[k] === o[k])) return;
      const seed = randomU32();
      const st = clGame(o, seed, room.seats.map((s, i) => ({ name: s.name || this.botNames[i], color: s.color, bot: null })));
      const preview = CL.E.viewFor(st, -1);
      const art = randomU32() % 9973;
      room.deal = { seed, art, id: randomU32() };
      room.preview = { grid: preview.grid, hexes: preview.hexes, ports: preview.ports, robber: preview.robber, numberMode: preview.numberMode, players: [], artSeed: art, deal: room.deal.id };
    },
    newGame(room, players) {
      if (!room.deal) this.deal(room, null, true);
      const st = clGame(room.opts, room.deal.seed, players);
      st.artSeed = room.deal.art;
      room.deal = null;
      room.preview = null;
      return st;
    },
    // the bot who made an offer chooses among the acceptances inside the request too
    quick: ['trade_response', 'trade_choose'],
    // a discard is told to the one who made it; the cards stay off everyone else's log
    view(st, seat) {
      const v = CL.E.viewFor(st, seat);
      for (const en of v.log) if (en.kind === 'discard' && en.p !== seat) delete en.cards;
      return v;
    },
    choose: (st, p) => CL.Bots.decide(st, p),
    // the bots key their notes by the art seed (a view has no seed) and the turn
    saveMem: (st, p, turn) => CL.Bots.saveMem({ artSeed: st.artSeed, seed: st.seed, turn }, p),
    loadMem: (st, p, m) => CL.Bots.loadMem(st, p, m),
    advise(st, p) { const h = CL.Bots.hint(st, p); return h ? { action: h.action, text: h.why || h.text } : null; },
    migrate: (st) => CL.E.migrate(st),
  },
  // Corsair Reach also deals in the lobby. Its unexplored hexes hold nothing in the state (what
  // lies under them is drawn from the region bags when a ship gets there), and the lobby gets only
  // the chart from E.viewFor(state, -1): never the bags, the lair stack, the seed or the dice.
  explorers: {
    id: 'explorers',
    E: EP.E,
    botNames: ['Anouk', 'Bram', 'Caspian', 'Delphine', 'Emeric', 'Fleur', 'Gideon', 'Hester'],
    defaultOpts: () => ({ players: 4, target: 17, shuffleTiles: true, shuffleNumbers: false, fair: true }),
    cleanOpts(o, base) {
      const out = Object.assign({}, base);
      if (o && typeof o === 'object') {
        bool(o, out, EP_BOARD_KEYS);
        setSeats(o, out);
        if (Number.isInteger(o.target) && o.target >= 12 && o.target <= 20) out.target = o.target;
      }
      return out;
    },
    seatCount: seatsAsked,
    deal(room, before, again) {
      const o = room.opts;
      if (!again && room.deal && before && seatsAsked(before) === seatsAsked(o) && EP_BOARD_KEYS.every((k) => before[k] === o[k])) return;
      const seed = randomU32();
      const st = epGame(o, seed, room.seats.map((s, i) => ({ name: s.name || this.botNames[i], color: s.color, bot: null })));
      const v = EP.E.viewFor(st, -1);
      const art = randomU32() % 9973;
      room.deal = { seed, art, id: randomU32() };
      const none = () => ({ lairs: [], fish: [], spice: [] });
      room.preview = {
        game: 'explorers', grid: v.grid, hexes: v.hexes, council: v.council, target: v.target,
        buildings: v.buildings, roads: v.roads, ships: [], pirate: null, cargo: v.cargo,
        missions: none(), missionAt: none(), phase: 'setup', players: [], artSeed: art, deal: room.deal.id,
      };
    },
    newGame(room, players) {
      if (!room.deal) this.deal(room, null, true);
      const st = epGame(room.opts, room.deal.seed, players);
      st.artSeed = room.deal.art;
      room.deal = null;
      room.preview = null;
      return st;
    },
    // `fixed` dice are honoured by the engine (for tests): a client may never choose its own dice
    clean(a) {
      if (!a || typeof a !== 'object' || Array.isArray(a)) return a;
      const out = Object.assign({}, a);
      delete out.fixed;
      if (typeof out.t !== 'string' && typeof out.type === 'string') out.t = out.type;
      if (typeof out.type !== 'string' && typeof out.t === 'string') out.type = out.t;
      return out;
    },
    // what a bot does when its own choice fails: finish the step it is in
    safe: (d) => (d.type === 'roll' ? { t: 'roll' } : d.type === 'action' ? { t: 'end_actions' } : d.type === 'movement' ? { t: 'end_turn' } : null),
    choose: (st, p, level) => EP.Bots.decide(st, p, level),
    saveMem: (st, p, turn) => EP.Bots.saveMem({ seed: st.seed, turn }, p),
    loadMem: (st, p, m) => EP.Bots.loadMem(st, p, m),
    advise(st, p) { const h = EP.Bots.hint(st, p); return h ? { action: h.action, text: h.why || h.text } : null; },
    migrate: (st) => EP.E.migrate(st),
  },
  // Traders & Barbarians: one of six scenarios plus four variants. Like Saltwind Isles it deals the
  // island in the lobby (the seed stays here; the lobby gets the board as an onlooker sees it, with
  // an art variation drawn apart from the seed). Catan for Two (variants.two) is a 2-seat room.
  // The bots decide on the view of their own seat, so they play on what that player may know.
  traders: {
    id: 'traders',
    E: TB.E,
    botNames: ['Tamsin', 'Bram', 'Odile', 'Pell', 'Quill', 'Rosa', 'Silas', 'Thea'],
    defaultOpts: () => ({
      players: 4, scenario: 'base', variants: { friendlyRobber: false, ports: false, events: false, two: false },
      target: 0, shuffleTiles: true, shuffleNumbers: true, numberMode: 'spiral', shufflePorts: true, fair: true,
    }),
    cleanOpts(o, base) {
      const out = Object.assign({}, base, { variants: Object.assign({}, base.variants) });
      if (o && typeof o === 'object') {
        bool(o, out, BOARD_KEYS);
        setSeats(o, out);
        if (o.numberMode === 'spiral' || o.numberMode === 'random') out.numberMode = o.numberMode;
        if (typeof o.scenario === 'string' && (o.scenario === 'base' || Object.prototype.hasOwnProperty.call(TB.SC, o.scenario))) out.scenario = o.scenario;
        if (o.variants && typeof o.variants === 'object') bool(o.variants, out.variants, TB_VARIANTS);
        if (o.target === 0 || (Number.isInteger(o.target) && o.target >= 8 && o.target <= 18)) out.target = o.target;
      }
      return out;
    },
    // Catan for Two is its own two-seat game, whatever `players` says
    seatCount: (o) => (o.variants && o.variants.two ? 2 : seatsAsked(o)),
    // a fresh island for the lobby; `before` (the options it was dealt for) skips a deal that would not change it
    deal(room, before, again) {
      const o = room.opts;
      const board = (x) => JSON.stringify([x.scenario, x.variants, this.seatCount(x)].concat(BOARD_KEYS.map((k) => x[k]), x.numberMode));
      if (!again && room.deal && before && board(before) === board(o)) return;
      const seed = randomU32();
      const st = tbGame(o, seed, room.seats.map((s, i) => ({ name: s.name || this.botNames[i], color: s.color, bot: null })));
      const pv = TB.E.viewFor(st, -1);
      const art = randomU32() % 9973;
      room.deal = { seed, art, id: randomU32() };
      room.preview = { players: [], artSeed: art, deal: room.deal.id };
      for (const k of TB_PREVIEW) if (pv[k] !== undefined) room.preview[k] = pv[k];
    },
    newGame(room, players) {
      if (!room.deal) this.deal(room, null, true);
      const st = tbGame(room.opts, room.deal.seed, players);
      st.artSeed = room.deal.art;
      room.deal = null;
      room.preview = null;
      return st;
    },
    choose: (st, p) => TB.Bots.decide(TB.E.viewFor(st, p), p),
    saveMem: (st, p, turn) => TB.Bots.saveMem({ artSeed: st.artSeed, seed: st.seed, turn }, p),
    loadMem: (st, p, m) => TB.Bots.loadMem(st, p, m),
    advise(st, p) { const h = TB.Bots.hint(TB.E.viewFor(st, p), p); return h ? { action: h.action, text: h.why || h.text } : null; },
    migrate: (st) => TB.E.migrate(st),
  },
};
const TB_VARIANTS = ['friendlyRobber', 'ports', 'events', 'two'];
// what the lobby shows of a fresh Traders & Barbarians deal: the board and the pieces already on it
// (Catan for Two's neutral settlements, the barbarians of Traders & Barbarians), nothing about the game
const TB_PREVIEW = ['scenario', 'variants', 'target', 'grid', 'extras', 'hexes', 'ports', 'robber', 'layout', 'numberMode', 'spiralStart', 'buildings', 'roads', 'neutrals', 'barbarians', 'trains'];
function tbGame(o, seed, players) {
  return TB.E.newGame({
    seed, players, scenario: o.scenario, target: o.target || undefined,
    variants: Object.assign({}, o.variants),
    board: { shuffleTiles: o.shuffleTiles, shuffleNumbers: o.shuffleNumbers, numberMode: o.numberMode, shufflePorts: o.shufflePorts, fair: o.fair },
  });
}
function sfGame(o, seed, players) {
  const sc = SF.scenario(o.scenario);
  return SF.E.newGame({
    seed, players, scenario: sc.id, target: o.target || sc.target,
    board: { shuffleTiles: o.shuffleTiles, shuffleNumbers: o.shuffleNumbers, shufflePorts: o.shufflePorts, fair: o.fair },
  });
}
function clGame(o, seed, players) {
  return CL.E.newGame({
    seed, players, target: o.target || CL.TARGET, strictPhases: !!o.strictPhases,
    board: { shuffleTiles: o.shuffleTiles, shuffleNumbers: true, numberMode: o.numberMode === 'random' ? 'random' : 'spiral', shufflePorts: o.shufflePorts, fair: o.fair },
  });
}
const EP_BOARD_KEYS = ['shuffleTiles', 'shuffleNumbers', 'fair'];
function epGame(o, seed, players) {
  return EP.E.newGame({
    seed, players, target: o.target,
    board: { shuffleTiles: o.shuffleTiles, shuffleNumbers: o.shuffleNumbers, fair: o.fair },
  });
}
const gameOf = (room) => GAMES[room && room.game] || GAMES.cities;
// A room stored before a rename is rewritten in place: the game state by its engine, and the two
// lobby fields that changed name (the Traders & Barbarians `harbors` variant is `ports`; the fish
// and spice stock on a Corsair Reach preview is `cargo`). Returns true if anything changed.
function upgrade(room) {
  let dirty = !!(room.state && gameOf(room).migrate(room.state));
  const vr = room.opts && room.opts.variants;
  if (room.game === 'traders' && vr && vr.harbors != null) {
    if (vr.ports == null) vr.ports = !!vr.harbors;
    delete vr.harbors; dirty = true;
  }
  const pv = room.preview;
  if (room.game === 'explorers' && pv && pv.supply && !pv.cargo) { pv.cargo = pv.supply; delete pv.supply; dirty = true; }
  return dirty;
}
// what a request says it plays (old clients, and the Cities & Knights page, say nothing)
const asked = (g) => (g === 'seafarers' || g === 'classic' || g === 'explorers' || g === 'traders' ? g : 'cities');
// a code that belongs to another game: say which, so the page can send the player there
function sameGame(room, b) {
  const G = gameOf(room);
  need(asked(b.game) === G.id, 'wrong_game', 'Room ' + room.code + ' is a ' + TITLE[G.id] + ' game.', 409, { game: G.id });
}

const newCode = () => Array.from(crypto.randomBytes(5), (b) => ALPHABET[b % 32]).join('');
const newToken = () => crypto.randomBytes(16).toString('hex');
const cleanName = (s) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>&"]/g, '').trim().slice(0, 14) || 'Player';
const cleanCode = (s) => String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const isBot = (seat) => seat.kind !== 'human';

// ------------------------------------------------------------ chat
// One line of chat as typed: control characters and line breaks become spaces, runs of spaces
// close up, and it is cut to length by whole characters (never through the middle of an emoji).
// (Only the start of an enormous string is looked at at all.)
const cleanText = (s) => Array.from(String(s == null ? '' : s).slice(0, CHAT_MAX * 16).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, CHAT_MAX).join('').trim();
// Who wrote a line, kept on the server only. It follows the person through the draw of seats
// and is never the token itself.
const writer = (token) => crypto.createHash('sha256').update('chat:' + token).digest('hex').slice(0, 16);
// the last line a page says it holds (a page that knows nothing of chat says nothing)
const heard = (b) => (Number.isInteger(b.chat) && b.chat > 0 ? b.chat : 0);
const talks = (b) => b.chat !== undefined;
// the lines after `after`, as the person in `seat` sees them: their own are marked
function chatFor(room, seat, after) {
  const s = room.seats[seat];
  const me = s && s.kind === 'human' && s.token ? writer(s.token) : null;
  return (room.chat || []).filter((m) => m.n > after).map((m) => {
    const o = { n: m.n, name: m.name, color: m.color, text: m.text, t: m.t };
    if (me && m.by === me) o.mine = true;
    return o;
  });
}
// true if a page holding version `since` has seen everything but the chat
const seenTable = (room, since) => Number.isInteger(since) && room.gv != null && since >= room.gv && since <= room.v;

const openSeat = (i) => ({ kind: 'open', name: '', color: COLORS[i], level: null, token: null });
// A bot is named after its seat. Once the seating has been drawn a bot may sit away from the seat
// that named it, so a bot taking seat `i` of `room` keeps the name of the bot already there, or
// else gets the first name no other seat is using.
function botName(G, i, room) {
  const was = room && room.seats[i];
  if (was && was.kind !== 'human' && was.name) return was.name;
  const used = room ? room.seats.filter((s, j) => j !== i).map((s) => s.name) : [];
  return [G.botNames[i]].concat(G.botNames).find((n) => !used.includes(n)) || G.botNames[i];
}
const botSeat = (G, i, level, color, room) => ({ kind: 'bot', name: botName(G, i, room), color: color || COLORS[i], level: LEVELS.includes(level) ? level : 'medium', token: null });

// Every order of n seats, each as likely as any other: order[i] is the lobby seat that takes seat i.
// (Fisher-Yates; the draw for each place rejects the few values that would favour the low seats.)
function randomBelow(n) {
  const limit = 4294967296 - (4294967296 % n);
  let x;
  do { x = randomU32(); } while (x >= limit);
  return x % n;
}
function randomOrder(n) {
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = randomBelow(i + 1);
    const t = order[i]; order[i] = order[j]; order[j] = t;
  }
  return order;
}
// Tests that need to know who sits where replace `seating.order` (n -> an order as above).
const seating = { order: randomOrder };
// Seats everyone afresh, each keeping their name, colour, level and token, and the host their chair.
// Returns the order used, so presence (kept by seat number) can follow.
function drawSeats(room) {
  const n = room.seats.length;
  const order = seating.order(n);
  const ok = Array.isArray(order) && order.length === n && order.slice().sort((a, b) => a - b).every((x, i) => x === i);
  if (!ok) throw new Error('seating.order must return each seat once');
  const was = room.seats;
  room.seats = order.map((i) => was[i]);
  room.host = order.indexOf(room.host);
  return order;
}

function seatOf(room, token) {
  if (typeof token !== 'string' || !token) return -1;
  return room.seats.findIndex((s) => s.kind === 'human' && s.token === token);
}
function mustSit(room, token) {
  const i = seatOf(room, token);
  need(i >= 0, 'forbidden', 'You are not seated in this room.', 403);
  return i;
}
// keeps the host if they are still seated, otherwise hands the room to the first player left
function nextHost(room) {
  if (room.seats[room.host] && room.seats[room.host].kind === 'human') return room.host;
  const i = room.seats.findIndex((s) => s.kind === 'human');
  if (i >= 0) room.host = i;
  return i;
}

// The number of seats follows the options (4 to 8; Catan for Two has 2) and is only changed in the lobby.
// Shrinking drops the last seats; a person sitting there moves into a kept seat that has no person
// (keeping their colour and, if they host, the host's chair). With more people than seats, refused.
function fitSeats(room, G) {
  const n = G.seatCount ? G.seatCount(room.opts) : 4;
  if (room.seats.length > n) {
    const people = room.seats.filter((s) => s.kind === 'human').length;
    need(people <= n, 'bad_request', 'A ' + TITLE[G.id] + ' game for ' + n + ' has ' + n + ' seats. Remove the extra players first.');
    const keep = room.seats.slice(0, n);
    room.seats.slice(n).forEach((s, j) => {
      if (s.kind !== 'human') return;
      const i = keep.findIndex((k) => k.kind !== 'human');
      if (room.host === n + j) room.host = i;
      keep[i] = s;
    });
    room.seats = keep;
  }
  while (room.seats.length < n) {
    const i = room.seats.length;
    room.seats.push(Object.assign(openSeat(i), { color: COLORS.find((c) => !room.seats.some((s) => s.color === c)) }));
  }
}

// the engine's player records mirror the seats, so labels and bot levels follow seat changes
function syncPlayers(room) {
  if (!room.state) return;
  const G = gameOf(room);
  room.seats.forEach((s, i) => {
    const pl = room.state.players[i];
    pl.name = s.name || G.botNames[i];
    pl.color = s.color;
    pl.bot = isBot(s) ? s.level || 'medium' : null;
  });
}

// `b` is the request being answered: a page that keeps a chat says which line it has (`b.chat`)
// and gets the ones after it
function viewOf(room, seat, online, b) {
  const G = gameOf(room);
  const view = {
    code: room.code, game: G.id, v: room.v, phase: room.phase, host: room.host, you: seat,
    // presence is only looked up when asked for (it costs a read); without it a human seat carries
    // no `online` field and the client keeps what it last knew
    seats: room.seats.map((s, i) => {
      const o = { kind: s.kind, name: s.name, color: s.color, level: s.level || null };
      if (s.kind !== 'human') o.online = true; else if (online) o.online = !!online[i];
      return o;
    }),
    opts: room.opts,
    state: room.state ? (G.view ? G.view(room.state, seat) : G.E.viewFor(room.state, seat)) : null,
  };
  if (room.phase === 'lobby' && room.preview) view.preview = room.preview;
  if (b && talks(b)) view.chat = chatFor(room, seat, heard(b));
  return view;
}

// load -> change -> compare-and-set, retried if someone else got in first
async function mutate(store, code, fn) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const room = await store.get(code);
    need(room, 'not_found', 'That room does not exist any more.', 404);
    const v = room.v;
    const migrated = upgrade(room);
    const out = fn(room) || {};
    if (out.unchanged && !migrated) return { room, out };
    if (out.remove) { await store.del(code); return { room: null, out }; }
    if (!out.chat || migrated || room.gv == null) room.gv = v + 1; // the table itself changed (a line of chat leaves it be)
    room.touched = Date.now();
    if (room.state && room.state.log && room.state.log.length > LOG_KEEP) room.state.log.splice(0, room.state.log.length - LOG_KEEP);
    if (await store.put(room, v)) return { room, out };
  }
  throw new Fail('conflict', 'The table is busy. Try that again.', 409);
}

function applyChecked(E, state, action) {
  need(action && typeof action === 'object' && typeof action.t === 'string' && JSON.stringify(action).length < 2000, 'bad_request', 'That move could not be read.');
  let r;
  try { r = E.tryApply(state, action); } catch (err) { throw new Fail('bad_request', 'That move could not be applied.'); }
  need(r.ok, 'rule', r.error);
}

// one move for whichever bot-run seat is waiting; its notes for the turn travel with the room
function botStep(room) {
  const G = gameOf(room), E = G.E;
  const st = room.state;
  const d = E.decision(st);
  const p = d.player;
  const level = room.seats[p].level || 'medium';
  const turn = st.turn;
  if (room.mem && room.mem.turn === turn && room.mem.by[p]) G.loadMem(st, p, room.mem.by[p]);
  let a = null;
  try { a = G.choose(st, p, level); } catch (err) { a = null; }
  if (a && G.clean) a = G.clean(a);
  let ok = false;
  if (a) { try { ok = E.tryApply(st, a).ok; } catch (err) { ok = false; } }
  if (!ok) {
    const box = { rng: (st.seq * 7919 + 13) | 0 };
    const safe = (G.safe && G.safe(d)) || (d.type === 'main' ? { t: 'end_turn' } : d.type === 'preroll' ? { t: 'roll' } : E.randomAction(st, box));
    let r = { ok: false };
    try { r = E.tryApply(st, safe); } catch (err) { /* fall through */ }
    if (!r.ok) E.apply(st, E.randomAction(st, box));
  }
  const m = G.saveMem(st, p, turn);
  if (!room.mem || room.mem.turn !== turn) room.mem = { turn, by: {} };
  if (m) room.mem.by[p] = m;
}
const botWaiting = (room) => room.phase === 'playing' && room.state.phase !== 'over' && isBot(room.seats[gameOf(room).E.decision(room.state).player]);
function settle(room) {
  // a bot answers a trade offer at once, so the reply comes back with the offer
  const G = gameOf(room), E = G.E;
  const quick = G.quick || ['trade_response'];
  let n = 0;
  while (botWaiting(room) && quick.includes(E.decision(room.state).type) && n++ < 8) botStep(room);
  if (room.state.phase === 'over') room.phase = 'over';
}

const OPS = {
  async health(b, store) {
    const out = { ok: true, store: store.kind, configured: store.kind !== 'none' };
    if (b.deep && store.kind !== 'none') {
      // a real round trip: create, refuse a stale write, accept a fresh one, read back, delete
      const code = '_T' + newCode();
      const room = { code, v: 0, probe: 1 };
      const a = await store.put(room, null);
      const stale = await store.put({ code, v: 0, probe: 2 }, 7);
      const fresh = await store.put({ code, v: 0, probe: 3 }, 1);
      const back = await store.get(code);
      const ver = await store.ver(code);
      await store.beat(code, 2);
      const on = await store.online(code);
      if (store.wait) {
        // a held poll must wake when the room changes, well before its timeout
        const t0 = Date.now();
        const held = store.wait(code, 6000, null);
        setTimeout(() => { store.put({ code, v: 0, probe: 4 }, 2).catch(() => {}); }, 400);
        const how = await held;
        out.pushMs = Date.now() - t0;
        out.push = how === 'message' && out.pushMs < 4000 ? 'pass' : how;
      }
      await store.del(code);
      const gone = await store.get(code);
      out.selftest = a === true && stale === false && fresh === true && back && back.probe === 3 && ver === 2 && on[2] === true && on[0] === false && gone === null ? 'pass' : 'fail';
      out.detail = { a, stale, fresh, probe: back && back.probe, ver, on, gone: gone === null };
    }
    return out;
  },

  async create(b, store) {
    const token = newToken();
    const G = GAMES[asked(b.game)];
    for (let attempt = 0; attempt < 6; attempt++) {
      const room = {
        code: newCode(), game: G.id, v: 0, phase: 'lobby', host: 0,
        seats: [{ kind: 'human', name: cleanName(b.name), color: COLORS[0], level: null, token }],
        opts: G.cleanOpts(b.opts, G.defaultOpts()), state: null, mem: null, chat: [], chatN: 0, gv: 1, created: Date.now(), touched: Date.now(),
      };
      fitSeats(room, G);
      if (G.deal) G.deal(room, null, true);
      if (await store.put(room, null)) {
        await store.beat(room.code, 0);
        return { ok: true, code: room.code, token, seat: 0, view: viewOf(room, 0, await store.online(room.code), b) };
      }
    }
    throw new Fail('conflict', 'Could not find a free room code. Try again.', 503);
  },

  async join(b, store) {
    const code = cleanCode(b.code);
    const token = newToken();
    const { room, out } = await mutate(store, code, (room) => {
      sameGame(room, b);
      const i = room.seats.findIndex((s) => s.kind === 'open');
      need(i >= 0, 'full', room.phase === 'lobby' ? 'That room is full.' : 'That game has no open seat. Ask the host to open one.', 409);
      const s = room.seats[i];
      s.kind = 'human'; s.name = cleanName(b.name); s.token = token; s.level = null;
      syncPlayers(room);
      return { seat: i };
    });
    await store.beat(code, out.seat);
    return { ok: true, code, token, seat: out.seat, view: viewOf(room, out.seat, await store.online(code), b) };
  },

  async poll(b, store) {
    const code = cleanCode(b.code);
    const beat = b.beat && Number.isInteger(b.seat) && b.seat >= 0 && b.seat < MAX_SEATS;
    if (beat) await store.beat(code, b.seat);
    // `wait` (seconds) holds the request open until the room changes, so news arrives at once.
    // Listen first, then look: nothing can slip between the two.
    const wait = Math.max(0, Math.min(MAX_WAIT, Number(b.wait) || 0));
    let ver, looked = false, changed = false;
    if (wait > 0 && store.wait) {
      const how = await store.wait(code, wait * 1000, async () => { ver = await store.ver(code); looked = true; return ver !== b.since; });
      changed = how === 'message';
      if (how === 'failed') looked = false; // could not listen: fall back to one plain look
    }
    if (!changed) {
      if (!looked) ver = await store.ver(code);
      need(ver != null, 'not_found', 'That room does not exist any more.', 404);
      if (ver === b.since) return beat ? { ok: true, same: true, online: await store.online(code) } : { ok: true, same: true };
    }
    const room = await store.get(code);
    need(room, 'not_found', 'That room does not exist any more.', 404);
    sameGame(room, b);
    if (upgrade(room)) { room.gv = room.v + 1; await store.put(room, room.v); }
    const seat = seatOf(room, b.token);
    need(seat >= 0, 'forbidden', 'You are no longer seated in this room.', 403);
    // a page that has not heard yet that its seat moved (the seating is drawn at the start): the
    // heartbeat belongs to where it sits now
    if (beat && seat !== b.seat) await store.beat(code, seat);
    // only the chat moved: the table this page shows is still the latest, so it gets the new
    // lines and the version to wait on, and redraws nothing
    if (talks(b) && seenTable(room, b.since)) {
      const out = { ok: true, v: room.v, chat: chatFor(room, seat, heard(b)) };
      if (beat) out.online = await store.online(code);
      return out;
    }
    const first = !(Number.isInteger(b.since) && b.since >= 0);
    return { ok: true, view: viewOf(room, seat, beat || first ? await store.online(code) : null, b) };
  },

  // the host turns another seat into an open seat or a bot (which also removes a player)
  async seat(b, store) {
    const code = cleanCode(b.code);
    let me = -1;
    const { room } = await mutate(store, code, (room) => {
      me = mustSit(room, b.token);
      need(me === room.host, 'host_only', 'Only the host can change seats.', 403);
      const i = b.seat;
      need(Number.isInteger(i) && i >= 0 && i < room.seats.length && i !== me, 'bad_request', 'Pick another seat.');
      need(b.kind === 'open' || b.kind === 'bot', 'bad_request', 'A seat can be opened or given to a bot.');
      const color = room.seats[i].color;
      const G = gameOf(room);
      if (b.kind === 'bot') room.seats[i] = botSeat(G, i, b.level, color, room);
      else if (room.phase === 'lobby') room.seats[i] = Object.assign(openSeat(i), { color });
      else room.seats[i] = Object.assign(botSeat(G, i, b.level || room.seats[i].level, color, room), { kind: 'open' }); // a bot keeps the seat warm until someone joins
      syncPlayers(room);
    });
    return { ok: true, view: viewOf(room, me, await store.online(code), b) };
  },

  async me(b, store) {
    const code = cleanCode(b.code);
    let me = -1;
    const { room } = await mutate(store, code, (room) => {
      me = mustSit(room, b.token);
      if (b.name != null) room.seats[me].name = cleanName(b.name);
      if (b.color != null) {
        need(room.phase === 'lobby', 'bad_request', 'Colours are fixed once the game starts.');
        need(COLORS.includes(b.color), 'bad_request', 'Unknown colour.');
        const j = room.seats.findIndex((s) => s.color === b.color);
        if (j !== me) {
          need(j < 0 || room.seats[j].kind !== 'human', 'bad_request', 'Another player already has that colour.');
          if (j >= 0) room.seats[j].color = room.seats[me].color;
          room.seats[me].color = b.color;
        }
      }
      syncPlayers(room);
    });
    return { ok: true, view: viewOf(room, me, await store.online(code), b) };
  },

  async opts(b, store) {
    const code = cleanCode(b.code);
    let me = -1;
    const { room } = await mutate(store, code, (room) => {
      me = mustSit(room, b.token);
      need(me === room.host, 'host_only', 'Only the host can change the game options.', 403);
      need(room.phase === 'lobby', 'bad_request', 'Options are fixed once the game starts.');
      const G = gameOf(room), before = room.opts;
      room.opts = G.cleanOpts(b.opts, room.opts);
      fitSeats(room, G); // more or fewer players, Catan for Two on or off
      me = seatOf(room, b.token); // a person in a dropped seat has moved
      if (G.deal) G.deal(room, before, b.redeal === true); // a new chart when the options change it, or when asked
    });
    return { ok: true, view: viewOf(room, me, await store.online(code), b) };
  },

  async start(b, store) {
    const code = cleanCode(b.code);
    let me = -1;
    const { room, out } = await mutate(store, code, (room) => {
      me = mustSit(room, b.token);
      need(me === room.host, 'host_only', 'Only the host can start the game.', 403);
      need(room.phase === 'lobby', 'bad_request', 'The game has already started.');
      const G = gameOf(room);
      room.seats.forEach((s, i) => { if (s.kind === 'open') room.seats[i] = botSeat(G, i, 'medium', s.color, room); });
      // the order of play is drawn here: nobody's place follows from when they joined
      const order = drawSeats(room);
      me = room.host;
      room.state = G.newGame(room, room.seats.map((s, i) => ({ name: s.name || G.botNames[i], color: s.color, bot: isBot(s) ? s.level || 'medium' : null })));
      room.phase = 'playing';
      room.mem = null;
      return { order };
    });
    // presence is kept by seat number: whoever was online before the draw is online in their new seat
    const was = await store.online(code);
    await Promise.all(out.order.map((from, to) => (from !== to && was[from] && room.seats[to].kind === 'human' ? store.beat(code, to) : null)));
    return { ok: true, view: viewOf(room, me, await store.online(code), b) };
  },

  async act(b, store) {
    const code = cleanCode(b.code);
    let me = -1;
    const { room } = await mutate(store, code, (room) => {
      me = mustSit(room, b.token);
      need(room.phase === 'playing' && room.state, 'rule', 'The game is not in progress.');
      const G = gameOf(room), E = G.E;
      need(E.decision(room.state).player === me, 'rule', 'It is not your move.');
      applyChecked(E, room.state, G.clean ? G.clean(b.action) : b.action);
      settle(room);
    });
    return { ok: true, view: viewOf(room, me, null, b) };
  },

  // any seated player may nudge the bots along: one bot move per call (up to `n`), and only
  // if the caller is looking at the current position
  async tick(b, store) {
    const code = cleanCode(b.code);
    let me = -1;
    const { room, out } = await mutate(store, code, (room) => {
      me = mustSit(room, b.token);
      if (!(room.v === b.since || seenTable(room, b.since)) || !botWaiting(room)) return { unchanged: true };
      let n = Math.max(1, Math.min(6, Number.isInteger(b.n) ? b.n : 1));
      while (n-- > 0 && botWaiting(room)) botStep(room);
      if (room.state.phase === 'over') room.phase = 'over';
    });
    if (out.unchanged && (room.v === b.since || seenTable(room, b.since))) return { ok: true, same: true };
    return { ok: true, view: viewOf(room, me, null, b) };
  },

  async hint(b, store) {
    const code = cleanCode(b.code);
    const room = await store.get(code);
    need(room, 'not_found', 'That room does not exist any more.', 404);
    const G = gameOf(room);
    if (upgrade(room)) { room.gv = room.v + 1; await store.put(room, room.v); }
    const me = mustSit(room, b.token);
    if (room.phase !== 'playing' || G.E.decision(room.state).player !== me) return { ok: true, hint: null };
    let hint = null;
    try { hint = G.advise(room.state, me); } catch (err) { hint = null; }
    if (hint && hint.action && G.clean) hint.action = G.clean(hint.action);
    return { ok: true, hint: hint ? { action: hint.action, text: hint.text } : null };
  },

  // One line of chat from a seated person, in the lobby, during the game or after it. The reply
  // carries the lines this page has not seen (its own among them); everyone else hears through
  // their poll. `id` is the page's own mark for the line, so a request sent twice says it once.
  async say(b, store) {
    const code = cleanCode(b.code);
    const text = typeof b.text === 'string' ? cleanText(b.text) : '';
    const id = typeof b.id === 'string' ? b.id.slice(0, 24) : '';
    let me = -1;
    const { room } = await mutate(store, code, (room) => {
      me = mustSit(room, b.token); // a person's token: a seat a bot plays has none, so no bot can speak
      need(text, 'bad_request', 'Type a message first.');
      const s = room.seats[me];
      const by = writer(s.token), now = Date.now();
      const chat = Array.isArray(room.chat) ? room.chat : (room.chat = []);
      if (id && chat.some((m) => m.by === by && m.id === id)) return { unchanged: true }; // already said
      need(chat.filter((m) => m.by === by && now - m.t < CHAT_BURST_MS).length < CHAT_BURST, 'slow', 'You are sending messages very fast. Wait a moment.', 429);
      room.chatN = Math.max(room.chatN || 0, chat.length ? chat[chat.length - 1].n : 0) + 1;
      const line = { n: room.chatN, by, name: s.name, color: s.color, text, t: now };
      if (id) line.id = id;
      chat.push(line);
      if (chat.length > CHAT_KEEP) chat.splice(0, chat.length - CHAT_KEEP);
      return { chat: true };
    });
    return { ok: true, chat: chatFor(room, me, heard(b)) };
  },

  async leave(b, store) {
    const code = cleanCode(b.code);
    await mutate(store, code, (room) => {
      const me = mustSit(room, b.token);
      const color = room.seats[me].color;
      room.seats[me] = room.phase === 'lobby' ? Object.assign(openSeat(me), { color }) : botSeat(gameOf(room), me, 'medium', color, room);
      if (nextHost(room) < 0) return { remove: true }; // nobody left at the table
      syncPlayers(room);
    });
    return { ok: true, left: true };
  },

  // back to the lobby with the same people
  async rematch(b, store) {
    const code = cleanCode(b.code);
    let me = -1;
    const { room } = await mutate(store, code, (room) => {
      me = mustSit(room, b.token);
      need(me === room.host, 'host_only', 'Only the host can restart.', 403);
      need(room.phase !== 'lobby', 'bad_request', 'You are already in the lobby.');
      room.phase = 'lobby';
      room.state = null;
      room.mem = null;
      room.seats.forEach((s, i) => { if (s.kind === 'open') room.seats[i] = Object.assign(openSeat(i), { color: s.color }); });
      const G = gameOf(room);
      if (G.deal) G.deal(room, null, true);
    });
    return { ok: true, view: viewOf(room, me, await store.online(code), b) };
  },
};

async function handle(body, store) {
  const b = body && typeof body === 'object' ? body : {};
  const op = OPS[b.op];
  if (!op) return { status: 400, json: { ok: false, reason: 'bad_request', error: 'Unknown request.' } };
  try {
    return { status: 200, json: await op(b, store) };
  } catch (err) {
    if (err instanceof Fail || err.reason) return { status: err.status || 400, json: Object.assign({ ok: false, reason: err.reason, error: err.message }, err.extra || {}) };
    return { status: 500, json: { ok: false, reason: 'server', error: 'The server hit a problem. Try again.' }, cause: err };
  }
}

module.exports = { handle, Fail, COLORS, BOT_NAMES, LEVELS, GAMES, MAX_SEATS, SEAT_COUNTS, CHAT_KEEP, CHAT_MAX, CHAT_BURST, seating, randomOrder };
