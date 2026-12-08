// Where rooms live. Two interchangeable stores:
//   memory  — one process, for local play and tests
//   upstash — Redis over HTTPS (Upstash REST), for the deployed site, where every request
//             may land in a different process
// Every write is compare-and-set on the room's version, so two moves arriving together
// can never overwrite each other.
'use strict';

const TTL = 60 * 60 * 24; // a room lives one day past its last change
const BEAT = 25;          // seconds one heartbeat keeps a seat "online"
const SEATS = [0, 1, 2, 3, 4, 5, 6, 7]; // a room has at most eight seats

function memoryStore() {
  const rooms = new Map();
  const beats = new Map();
  const waiters = new Map(); // code -> Set of wake functions
  const wake = (code) => { const set = waiters.get(code); if (set) { waiters.delete(code); for (const fn of set) fn(); } };
  return {
    kind: 'memory',
    // Waits for the room's next change. `ready` runs once listening has begun; if it returns true
    // the wait ends at once. Resolves 'ready', 'message' or 'timeout'.
    async wait(code, ms, ready) {
      let set = waiters.get(code);
      if (!set) waiters.set(code, (set = new Set()));
      let wake;
      const changed = new Promise((resolve) => { wake = () => resolve('message'); });
      set.add(wake);
      let timer;
      try {
        if (ready && (await ready())) return 'ready';
        return await Promise.race([changed, new Promise((resolve) => { timer = setTimeout(() => resolve('timeout'), ms); })]);
      } finally {
        clearTimeout(timer);
        set.delete(wake);
      }
    },
    async get(code) { const r = rooms.get(code); return r ? JSON.parse(r.json) : null; },
    async ver(code) { const r = rooms.get(code); return r ? r.v : null; },
    async put(room, expectV) {
      const cur = rooms.get(room.code);
      if (expectV == null ? !!cur : !cur || cur.v !== expectV) return false;
      room.v = (expectV || 0) + 1;
      rooms.set(room.code, { v: room.v, json: JSON.stringify(room) });
      wake(room.code);
      return true;
    },
    async del(code) { rooms.delete(code); wake(code); },
    async beat(code, seat) { beats.set(code + ':' + seat, Date.now()); },
    async online(code) { return SEATS.map((s) => Date.now() - (beats.get(code + ':' + s) || 0) < BEAT * 1000); },
  };
}

// Writes the room and its version together, but only if the stored version is the one we read.
const CAS = [
  "local cur = redis.call('GET', KEYS[2])",
  "if (ARGV[1] == '' and not cur) or (cur == ARGV[1]) then",
  "  redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[4])",
  "  redis.call('SET', KEYS[2], ARGV[3], 'EX', ARGV[4])",
  "  redis.call('PUBLISH', KEYS[3], ARGV[3])",
  '  return 1',
  'end',
  'return 0',
].join('\n');

function upstashStore(url, token) {
  const base = url.replace(/\/+$/, '');
  async function cmd() {
    const res = await fetch(base, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(Array.prototype.slice.call(arguments)),
    });
    let j = null;
    try { j = await res.json(); } catch (e) { /* fall through to the status check */ }
    if (!res.ok || !j || j.error) throw new Error('store: ' + ((j && j.error) || 'HTTP ' + res.status));
    return j.result;
  }
  const rk = (code) => 'bh:room:' + code;
  const vk = (code) => 'bh:ver:' + code;
  const ck = (code) => 'bh:ch:' + code;
  return {
    kind: 'upstash',
    // Holds one streaming subscription to the room's channel until the first message or `ms`.
    // `ready` runs once the subscription is live, closing the gap between looking and listening;
    // if it returns true the wait ends at once. Resolves 'ready', 'message', 'timeout' or 'failed'.
    async wait(code, ms, ready) {
      const ctl = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, ms);
      try {
        const res = await fetch(base + '/subscribe/' + encodeURIComponent(ck(code)), {
          headers: { Authorization: 'Bearer ' + token, Accept: 'text/event-stream' }, signal: ctl.signal,
        });
        if (!res.ok || !res.body) return 'failed';
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '', live = false;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return 'failed';
          buf += dec.decode(value, { stream: true });
          let nl;
          while ((nl = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (line.indexOf('data:') !== 0) continue;
            const data = line.slice(5).trim();
            if (data.indexOf('message') === 0) return 'message';
            if (!live && data.indexOf('subscribe') === 0) {
              live = true;
              if (ready && (await ready())) return 'ready';
            }
          }
        }
      } catch (err) {
        return timedOut ? 'timeout' : 'failed';
      } finally {
        clearTimeout(timer);
        ctl.abort();
      }
    },
    async get(code) { const s = await cmd('GET', rk(code)); return s == null ? null : typeof s === 'string' ? JSON.parse(s) : s; },
    async ver(code) { const s = await cmd('GET', vk(code)); return s == null ? null : Number(s); },
    async put(room, expectV) {
      room.v = (expectV || 0) + 1;
      const ok = await cmd('EVAL', CAS, '3', rk(room.code), vk(room.code), ck(room.code), expectV == null ? '' : String(expectV), JSON.stringify(room), String(room.v), String(TTL));
      return Number(ok) === 1;
    },
    async del(code) { await cmd('DEL', rk(code), vk(code)); await cmd('PUBLISH', ck(code), 'gone'); },
    async beat(code, seat) { await cmd('SET', 'bh:on:' + code + ':' + seat, '1', 'EX', String(BEAT)); },
    async online(code) {
      const r = await cmd.apply(null, ['MGET'].concat(SEATS.map((s) => 'bh:on:' + code + ':' + s)));
      return (r || []).map((x) => x != null);
    },
  };
}

// On the hosted site with no database attached there is nowhere shared to keep a room.
function missingStore() {
  const no = async () => { const e = new Error('Online play is not set up on this server yet.'); e.reason = 'not_configured'; e.status = 503; throw e; };
  return { kind: 'none', get: no, ver: no, put: no, del: no, beat: no, online: no };
}

let shared = null;
function getStore() {
  if (shared) return shared;
  const env = process.env;
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) shared = upstashStore(url, token);
  else if (env.VERCEL) shared = missingStore();
  else shared = memoryStore();
  return shared;
}

module.exports = { memoryStore, upstashStore, missingStore, getStore, TTL, BEAT };
