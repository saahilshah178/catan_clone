// Online rooms. The server owns the game: clients send one request per move to a single
// endpoint and poll for changes. Each client only ever receives E.viewFor(state, its seat).
//
//   handle(body, store) -> { status, json }      body = { op, code, token, ... }
//
// ops: health, create, join, poll, seat, me, opts, start, act, tick, hint, leave, rematch
'use strict';

const crypto = require('crypto');
const BH = require('./core.js');
const E = BH.E;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I: codes get read out loud
const COLORS = ['crimson', 'azure', 'ivory', 'onyx'];
const BOT_NAMES = ['Ivo', 'Wren', 'Osric', 'Maud'];
const LEVELS = ['easy', 'medium', 'hard'];
const LOG_KEEP = 200;
const MAX_WAIT = 20; // seconds a poll may be held open

class Fail extends Error {
  constructor(reason, message, status) { super(message); this.reason = reason; this.status = status || 400; }
}
const need = (cond, reason, message, status) => { if (!cond) throw new Fail(reason, message, status); };

const newCode = () => Array.from(crypto.randomBytes(5), (b) => ALPHABET[b % 32]).join('');
const newToken = () => crypto.randomBytes(16).toString('hex');
const cleanName = (s) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>&"]/g, '').trim().slice(0, 14) || 'Player';
const cleanCode = (s) => String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const isBot = (seat) => seat.kind !== 'human';

function defaultOpts() { return { shuffleTiles: true, shuffleNumbers: true, shufflePorts: true, fair: true, target: 13 }; }
function cleanOpts(o, base) {
  const out = Object.assign({}, base);
  if (o && typeof o === 'object') {
    for (const k of ['shuffleTiles', 'shuffleNumbers', 'shufflePorts', 'fair']) if (typeof o[k] === 'boolean') out[k] = o[k];
    if ([10, 13, 16].includes(o.target)) out.target = o.target;
  }
  return out;
}
const openSeat = (i) => ({ kind: 'open', name: '', color: COLORS[i], level: null, token: null });
const botSeat = (i, level, color) => ({ kind: 'bot', name: BOT_NAMES[i], color: color || COLORS[i], level: LEVELS.includes(level) ? level : 'medium', token: null });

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

// the engine's player records mirror the seats, so labels and bot levels follow seat changes
function syncPlayers(room) {
  if (!room.state) return;
  room.seats.forEach((s, i) => {
    const pl = room.state.players[i];
    pl.name = s.name || BOT_NAMES[i];
    pl.color = s.color;
    pl.bot = isBot(s) ? s.level || 'medium' : null;
  });
}

function viewOf(room, seat, online) {
  return {
    code: room.code, v: room.v, phase: room.phase, host: room.host, you: seat,
    // presence is only looked up when asked for (it costs a read); without it a human seat carries
    // no `online` field and the client keeps what it last knew
    seats: room.seats.map((s, i) => {
      const o = { kind: s.kind, name: s.name, color: s.color, level: s.level || null };
      if (s.kind !== 'human') o.online = true; else if (online) o.online = !!online[i];
      return o;
    }),
    opts: room.opts,
    state: room.state ? E.viewFor(room.state, seat) : null,
  };
}

// load -> change -> compare-and-set, retried if someone else got in first
async function mutate(store, code, fn) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const room = await store.get(code);
    need(room, 'not_found', 'That room does not exist any more.', 404);
    const v = room.v;
    const migrated = !!(room.state && E.migrate(room.state));
    const out = fn(room) || {};
    if (out.unchanged && !migrated) return { room, out };
    if (out.remove) { await store.del(code); return { room: null, out }; }
    room.touched = Date.now();
    if (room.state && room.state.log && room.state.log.length > LOG_KEEP) room.state.log.splice(0, room.state.log.length - LOG_KEEP);
    if (await store.put(room, v)) return { room, out };
  }
  throw new Fail('conflict', 'The table is busy. Try that again.', 409);
}

function applyChecked(state, action) {
  need(action && typeof action === 'object' && typeof action.t === 'string' && JSON.stringify(action).length < 2000, 'bad_request', 'That move could not be read.');
  let r;
  try { r = E.tryApply(state, action); } catch (err) { throw new Fail('bad_request', 'That move could not be applied.'); }
  need(r.ok, 'rule', r.error);
}

// one move for whichever bot-run seat is waiting; its notes for the turn travel with the room
function botStep(room) {
  const st = room.state;
  const d = E.decision(st);
  const p = d.player;
  const level = room.seats[p].level || 'medium';
  const turn = st.turn;
  if (room.mem && room.mem.turn === turn && room.mem.by[p]) BH.Bot.loadMem(st, p, room.mem.by[p]);
  let a = null;
  try { a = BH.Bot.choose(st, level); } catch (err) { a = null; }
  let ok = false;
  if (a) { try { ok = E.tryApply(st, a).ok; } catch (err) { ok = false; } }
  if (!ok) {
    const box = { rng: (st.seq * 7919 + 13) | 0 };
    const safe = d.type === 'main' ? { t: 'end_turn' } : d.type === 'preroll' ? { t: 'roll' } : E.randomAction(st, box);
    let r = { ok: false };
    try { r = E.tryApply(st, safe); } catch (err) { /* fall through */ }
    if (!r.ok) E.apply(st, E.randomAction(st, box));
  }
  const m = BH.Bot.saveMem({ seed: st.seed, turn }, p);
  if (!room.mem || room.mem.turn !== turn) room.mem = { turn, by: {} };
  if (m) room.mem.by[p] = m;
}
const botWaiting = (room) => room.phase === 'playing' && room.state.phase !== 'over' && isBot(room.seats[E.decision(room.state).player]);
function settle(room) {
  // a bot answers a trade offer at once, so the reply comes back with the offer
  let n = 0;
  while (botWaiting(room) && E.decision(room.state).type === 'trade_response' && n++ < 8) botStep(room);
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
    for (let attempt = 0; attempt < 6; attempt++) {
      const room = {
        code: newCode(), v: 0, phase: 'lobby', host: 0,
        seats: [{ kind: 'human', name: cleanName(b.name), color: COLORS[0], level: null, token }, openSeat(1), openSeat(2), openSeat(3)],
        opts: cleanOpts(b.opts, defaultOpts()), state: null, mem: null, created: Date.now(), touched: Date.now(),
      };
      if (await store.put(room, null)) {
        await store.beat(room.code, 0);
        return { ok: true, code: room.code, token, seat: 0, view: viewOf(room, 0, await store.online(room.code)) };
      }
    }
    throw new Fail('conflict', 'Could not find a free room code. Try again.', 503);
  },

  async join(b, store) {
    const code = cleanCode(b.code);
    const token = newToken();
    const { room, out } = await mutate(store, code, (room) => {
      const i = room.seats.findIndex((s) => s.kind === 'open');
      need(i >= 0, 'full', room.phase === 'lobby' ? 'That room is full.' : 'That game has no open seat. Ask the host to open one.', 409);
      const s = room.seats[i];
      s.kind = 'human'; s.name = cleanName(b.name); s.token = token; s.level = null;
      syncPlayers(room);
      return { seat: i };
    });
    await store.beat(code, out.seat);
    return { ok: true, code, token, seat: out.seat, view: viewOf(room, out.seat, await store.online(code)) };
  },

  async poll(b, store) {
    const code = cleanCode(b.code);
    const beat = b.beat && Number.isInteger(b.seat) && b.seat >= 0 && b.seat < 4;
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
    if (room.state && E.migrate(room.state)) await store.put(room, room.v);
    const seat = seatOf(room, b.token);
    need(seat >= 0, 'forbidden', 'You are no longer seated in this room.', 403);
    const first = !(Number.isInteger(b.since) && b.since >= 0);
    return { ok: true, view: viewOf(room, seat, beat || first ? await store.online(code) : null) };
  },

  // the host turns another seat into an open seat or a bot (which also removes a player)
  async seat(b, store) {
    const code = cleanCode(b.code);
    let me = -1;
    const { room } = await mutate(store, code, (room) => {
      me = mustSit(room, b.token);
      need(me === room.host, 'host_only', 'Only the host can change seats.', 403);
      const i = b.seat;
      need(Number.isInteger(i) && i >= 0 && i < 4 && i !== me, 'bad_request', 'Pick another seat.');
      need(b.kind === 'open' || b.kind === 'bot', 'bad_request', 'A seat can be opened or given to a bot.');
      const color = room.seats[i].color;
      if (b.kind === 'bot') room.seats[i] = botSeat(i, b.level, color);
      else if (room.phase === 'lobby') room.seats[i] = Object.assign(openSeat(i), { color });
      else room.seats[i] = Object.assign(botSeat(i, b.level || room.seats[i].level, color), { kind: 'open' }); // a bot keeps the seat warm until someone joins
      syncPlayers(room);
    });
    return { ok: true, view: viewOf(room, me, await store.online(code)) };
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
    return { ok: true, view: viewOf(room, me, await store.online(code)) };
  },

  async opts(b, store) {
    const code = cleanCode(b.code);
    let me = -1;
    const { room } = await mutate(store, code, (room) => {
      me = mustSit(room, b.token);
      need(me === room.host, 'host_only', 'Only the host can change the game options.', 403);
      need(room.phase === 'lobby', 'bad_request', 'Options are fixed once the game starts.');
      room.opts = cleanOpts(b.opts, room.opts);
    });
    return { ok: true, view: viewOf(room, me, await store.online(code)) };
  },

  async start(b, store) {
    const code = cleanCode(b.code);
    let me = -1;
    const { room } = await mutate(store, code, (room) => {
      me = mustSit(room, b.token);
      need(me === room.host, 'host_only', 'Only the host can start the game.', 403);
      need(room.phase === 'lobby', 'bad_request', 'The game has already started.');
      room.seats.forEach((s, i) => { if (s.kind === 'open') room.seats[i] = botSeat(i, 'medium', s.color); });
      const o = room.opts;
      room.state = E.newGame({
        seed: crypto.randomBytes(4).readUInt32LE(0),
        players: room.seats.map((s, i) => ({ name: s.name || BOT_NAMES[i], color: s.color, bot: isBot(s) ? s.level || 'medium' : null })),
        target: o.target,
        board: { shuffleTiles: o.shuffleTiles, shuffleNumbers: o.shuffleNumbers, shufflePorts: o.shufflePorts, fair: o.fair },
      });
      room.phase = 'playing';
      room.mem = null;
    });
    return { ok: true, view: viewOf(room, me, await store.online(code)) };
  },

  async act(b, store) {
    const code = cleanCode(b.code);
    let me = -1;
    const { room } = await mutate(store, code, (room) => {
      me = mustSit(room, b.token);
      need(room.phase === 'playing' && room.state, 'rule', 'The game is not in progress.');
      need(E.decision(room.state).player === me, 'rule', 'It is not your move.');
      applyChecked(room.state, b.action);
      settle(room);
    });
    return { ok: true, view: viewOf(room, me, null) };
  },

  // any seated player may nudge the bots along: one bot move per call (up to `n`), and only
  // if the caller is looking at the current position
  async tick(b, store) {
    const code = cleanCode(b.code);
    let me = -1;
    const { room, out } = await mutate(store, code, (room) => {
      me = mustSit(room, b.token);
      if (room.v !== b.since || !botWaiting(room)) return { unchanged: true };
      let n = Math.max(1, Math.min(6, Number.isInteger(b.n) ? b.n : 1));
      while (n-- > 0 && botWaiting(room)) botStep(room);
      if (room.state.phase === 'over') room.phase = 'over';
    });
    if (out.unchanged && room.v === b.since) return { ok: true, same: true };
    return { ok: true, view: viewOf(room, me, null) };
  },

  async hint(b, store) {
    const code = cleanCode(b.code);
    const room = await store.get(code);
    need(room, 'not_found', 'That room does not exist any more.', 404);
    if (room.state && E.migrate(room.state)) await store.put(room, room.v);
    const me = mustSit(room, b.token);
    if (room.phase !== 'playing' || E.decision(room.state).player !== me) return { ok: true, hint: null };
    let hint = null;
    try { hint = BH.Bot.advise(room.state); } catch (err) { hint = null; }
    return { ok: true, hint: hint ? { action: hint.action, text: hint.text } : null };
  },

  async leave(b, store) {
    const code = cleanCode(b.code);
    await mutate(store, code, (room) => {
      const me = mustSit(room, b.token);
      const color = room.seats[me].color;
      room.seats[me] = room.phase === 'lobby' ? Object.assign(openSeat(me), { color }) : botSeat(me, 'medium', color);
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
    });
    return { ok: true, view: viewOf(room, me, await store.online(code)) };
  },
};

async function handle(body, store) {
  const b = body && typeof body === 'object' ? body : {};
  const op = OPS[b.op];
  if (!op) return { status: 400, json: { ok: false, reason: 'bad_request', error: 'Unknown request.' } };
  try {
    return { status: 200, json: await op(b, store) };
  } catch (err) {
    if (err instanceof Fail || err.reason) return { status: err.status || 400, json: { ok: false, reason: err.reason, error: err.message } };
    return { status: 500, json: { ok: false, reason: 'server', error: 'The server hit a problem. Try again.' }, cause: err };
  }
}

module.exports = { handle, Fail, COLORS, BOT_NAMES, LEVELS };
