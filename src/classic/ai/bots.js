/* Oakhaven (the classic island game) — computer opponents (easy / medium / hard) and the hint adviser.
 *
 *   CL.Bots.decide(state, p)      one legal action for E.decision(state) (whose player is p)
 *   CL.Bots.hint(state, p)        { action, why } — what the hard bot would do for p, and why, in plain words
 *   CL.Bots.describe(state, a)    short plain-English description of an action
 *   CL.Bots.evaluateOffer(state, p, {from, give, get})   would p (hard logic) accept that trade?
 *                                 (`give` is what `from` hands over, `get` what `from` asks of p)
 *   CL.Bots.explain(state)        the hard bot's shopping list for whoever is to act (tests, tuning)
 *   CL.Bots.saveMem / loadMem     carry the per-turn memory between processes (an online server)
 *   CL.Bots.PROFILE, CL.Bots.stats
 *
 * The level comes from state.players[p].bot ('easy' | 'medium' | 'hard'; a human seat is advised as hard).
 *
 * The bots read only what a player at the table could know: the board, the pieces, everyone's hand SIZE,
 * how many development cards each rival holds (never which), the cards played, the dice and their own hand.
 * Rivals' scores are counted with E.publicVp (hidden victory point cards left out). The deck order and the
 * dice generator are never looked at. A counter-offer only asks the proposer for cards out of their own
 * offer, so it never depends on what else they hold.
 *
 * How medium and hard think: every call lists the things worth buying ("goals": a city, a settlement, a
 * road towards a settlement site or the Longest Road, a development card) and prices each in points
 * (10 = one victory point; production is valued by how many rolls the game probably has left). It then
 * works out which are affordable now, possibly after trades, and takes the best one after charging it for
 * any delay it causes to what it is saving for. Development cards and the robber are priced on the same
 * scale. Noise is seeded from the state (seed, turn, sequence number), so a given position always gets the
 * same answer. A small per-turn memory (bank trades and offers already made this turn) lives in a
 * module-level map keyed by seed and turn; the offers are also read back from the game log.
 *
 * Trading at the table: on its own turn a bot may offer a rival (or everyone it is willing to deal with)
 * a card it can spare for one it needs, 1 for 1 first and, at hard, 2 for 1 when a pile is big. Asked for
 * a trade, it accepts when the swap is good enough for it, declines, or (medium sometimes, hard always when
 * one exists) answers with a counter-offer it would take. When several answers come back it picks the best
 * or calls the trade off. Nobody trades with a player close to winning. Offers that involve a human seat
 * are capped per bot turn so a person is not pestered.
 */
(function (root) {
  'use strict';
  const CL = root.CL;
  const BH = root.BH;
  const E = CL.E;
  const Bots = (CL.Bots = {});
  const RES = CL.RES, LABEL = CL.LABEL, TERRAIN = CL.TERRAIN, COST = CL.COST, DEV = CL.DEV;
  const DEV_IDS = CL.DEV_IDS;
  const PIPS = BH.PIPS;

  /* What separates the levels. `easy` has its own simple code further down; `medium` and `hard` share the
   * planner and differ in the switches and weights below (settled by self-play with test/classic/sim.js;
   * try `--set=hard.offers=2` there). */
  const PROFILE = {
    easy: {
      id: 'easy',
      refuseGap: 2, // will not trade with anyone within this many points of winning
      humanOffers: 1, // offers per turn that may involve a human seat
    },
    medium: {
      id: 'medium',
      noise: 0.25, // how much its valuations wobble from turn to turn
      plan: 0.6, // how heavily a purchase is charged for delaying what it is saving for
      maxBank: 2, // bank trades per turn
      offers: 2, offer2: 0, perRival: 1, toAll: 0, humanOffers: 1, minHas: 3, // offers it makes on its own turn
      tradeMargin: 0.8, accept2: 0, refuseGap: 2, helpCost: 0, // answering offers
      counter: 0.35, // chance it answers a refused offer with a counter-offer
      deep: false, // robber: simple "hit the leader"; plain dev-card timing
      handCare: false, // ignores the 7-card limit
      roadW: 0.85, devW: 0.8, longW: 0.6, race: false,
      setupNoise: 0.25,
    },
    hard: {
      id: 'hard',
      noise: 0,
      plan: 1,
      maxBank: 6,
      // up to four offers a turn, to everyone likely to hold the card; a person is asked at most twice (the
      // second time only for a 2-for-1) and only when they make plenty of the card asked for
      offers: 4, offer2: 1, perRival: 2, toAll: 1, humanOffers: 2, minHas: 2,
      tradeMargin: 1.2, accept2: 1, refuseGap: 2, helpCost: 0.35,
      counter: 1,
      deep: true,
      handCare: true,
      // development cards are hard's biggest edge (Largest Army, hidden points); race: discounts sites a rival will reach first
      roadW: 1, devW: 2.5, longW: 1, race: true,
      horizon: 9, // rolls left per victory point still missing (sets how much production is worth)
      setupNoise: 0,
    },
  };
  Bots.PROFILE = PROFILE;
  Bots.stats = { fallbacks: 0, errors: 0, lastError: null };

  // ---------------------------------------------------------------- small helpers
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const lc = (k) => (LABEL[k] || k).toLowerCase();
  const pname = (state, q) => state.players[q].name;
  const count = (o) => { let n = 0; for (const k in o) n += o[k] || 0; return n; };
  const one = (k, n) => { const o = {}; o[k] = n == null ? 1 : n; return o; };
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const isHuman = (state, q) => !state.players[q].bot;

  function hash01(a, b, c) {
    let t = (a ^ Math.imul(b + 1, 0x9e3779b1) ^ Math.imul(c + 1, 40503)) | 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function strHash(s) { let h = 7; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return h; }
  // a player's view of the game (E.viewFor) has no seed, so the noise is keyed on the art seed both carry
  const seedOf = (state) => Math.imul((state.artSeed == null ? state.seed || 0 : state.artSeed) + 1, 2654435761) | 0;

  // ---------------------------------------------------------------- per-turn memory
  const MEM = new Map();
  const memKey = (state, p) => seedOf(state) + ':' + state.turn + ':' + p;
  function getMem(state, p, create) {
    const k = memKey(state, p);
    let m = MEM.get(k);
    if (m && state.seq < m.seq) { MEM.delete(k); m = null; } // the game went back in time: a restart or an undo
    if (!m) {
      m = { bank: 0, got: {}, gave: {}, offers: [], acts: 0, plays: 0, seq: state.seq };
      if (create) {
        MEM.set(k, m);
        if (MEM.size > 60) MEM.delete(MEM.keys().next().value);
      }
    }
    return m;
  }
  /* A server that handles each move in a fresh process has no MEM between moves: it carries the
   * current turn's notes itself with these two (`state` needs only seed and turn). */
  Bots.saveMem = function (state, p) {
    const m = MEM.get(memKey(state, p));
    return m ? JSON.parse(JSON.stringify(m)) : null;
  };
  Bots.loadMem = function (state, p, m) {
    if (m && typeof m === 'object') MEM.set(memKey(state, p), JSON.parse(JSON.stringify(m)));
  };
  const targetsOf = (state, p, to) => (to === 'all' ? E.orderFrom(state, p).slice(1) : Array.isArray(to) ? to.slice() : [to]);
  function note(mem, d, a, state) {
    mem.seq = state.seq;
    if (!a || d.type !== 'main') return;
    mem.acts++;
    if (a.t === 'bank_trade') { mem.bank++; mem.got[a.get] = 1; mem.gave[a.give] = 1; }
    if (a.t === 'play') mem.plays++;
    if (a.t === 'offer_trade') mem.offers.push({ to: targetsOf(state, d.player, a.to), give: a.give, get: a.get });
  }

  /* The offers p has made this turn: from the game log when there is one (so the hint adviser, which keeps
   * no memory, sees them too), else from the bot's own notes. */
  function offerHistory(c) {
    const st = c.state, p = c.p;
    let list = null;
    if (Array.isArray(st.log) && st.log.length) {
      list = [];
      for (let i = st.log.length - 1; i >= 0; i--) {
        const en = st.log[i];
        if (en.turn !== st.turn) break;
        if (en.kind === 'offer' && en.p === p && Array.isArray(en.to)) list.push({ to: en.to, give: en.give || {}, get: en.get || {} });
      }
      if (c.mem && c.mem.offers.length > list.length) list = c.mem.offers; // a log trimmed for display
    } else list = c.mem ? c.mem.offers : [];
    const h = { n: list.length, human: 0, asked: {}, tried: {} };
    for (const o of list) {
      if (o.to.some((q) => isHuman(st, q))) h.human++;
      const n = count(o.give);
      for (const q of o.to) {
        h.asked[q] = (h.asked[q] || 0) + 1;
        for (const k in o.get) h.tried[q + ':' + k] = Math.max(h.tried[q + ':' + k] || 0, n);
      }
    }
    return h;
  }

  // ---------------------------------------------------------------- reading the position
  /* Expected cards per roll for every player. A hex under the robber counts at robberFactor. */
  function production(state, T, robberFactor) {
    const rate = state.players.map(() => ({ wood: 0, brick: 0, wool: 0, wheat: 0, ore: 0 }));
    const nums = state.players.map(() => ({}));
    for (let v = 0; v < T.verts.length; v++) {
      const b = state.buildings[v];
      if (!b) continue;
      const m = b.type === 'city' ? 2 : 1;
      for (const h of T.verts[v].hexes) {
        const hx = state.hexes[h];
        if (!hx.num) continue;
        const res = TERRAIN[hx.terrain].res;
        if (!res) continue;
        let r = (m * PIPS[hx.num]) / 36;
        if (h === state.robber) r *= robberFactor; else nums[b.p][hx.num] = true;
        rate[b.p][res] += r;
      }
    }
    return { rate, nums };
  }

  const BASE_W = { wood: 1.1, brick: 1.05, wool: 0.9, wheat: 1.15, ore: 1.05 };

  function makeCtx(state, p, L, mem) {
    const T = E.topo(state);
    const P = state.players.length;
    const c = { state, p, L, mem, T, P, pl: state.players[p], hand: state.players[p].hand };
    c.box = { rng: (seedOf(state) ^ Math.imul(state.turn + 1, 2654435761) ^ Math.imul(state.seq + 1, 97) ^ Math.imul(p + 1, 7919)) | 0 };
    c.myTurn = state.phase === 'main' && state.cur === p && !state.pending.length;
    c.canTrade = c.myTurn && !(state.strictPhases && state.flags.built);
    c.setup = state.phase === 'setup';
    c.sizes = []; c.vp = []; c.rivals = []; c.devCount = [];
    for (let q = 0; q < P; q++) {
      const pl = state.players[q];
      c.sizes.push(E.handSize(state, q));
      // rivals' victory point cards are secret: count only what is on the table
      c.vp.push(q === p ? E.vp(state, q) : E.publicVp(state, q));
      c.devCount.push(pl.dev.length + pl.devNew.length + (q === p ? 0 : pl.vpCards));
      if (q !== p) c.rivals.push(q);
    }
    c.handSize = c.sizes[p];
    c.myVp = c.vp[p];
    let mx = 0;
    for (const q of c.rivals) mx = Math.max(mx, c.vp[q]);
    c.maxRival = mx;
    c.maxVp = Math.max(mx, c.myVp);
    c.avgVp = c.vp.reduce((a, b) => a + b, 0) / P;
    c.R = clamp((state.target - c.maxVp) * (L.horizon || 9), 10, 100); // rolls the game probably still has in it
    c.pipV = c.R * 0.061; // points for one pip (1/36 card per roll) of production
    c.threat = c.vp.map((v, q) => (q === p ? 0 : 0.6 + 0.22 * Math.max(0, v - c.avgVp + 1)
      + (v >= state.target - 4 ? 0.8 : 0) + (v >= state.target - 2 ? 2 : 0)) + 0.15 * c.devCount[q]);
    c.prod = production(state, T, 0.5);
    const my = c.prod.rate[p];
    c.rate = {}; c.totalRate = 0; // my income per round of the table
    for (const k of RES) { c.rate[k] = P * my[k]; c.totalRate += c.rate[k]; }
    c.ratio = {};
    for (const k of RES) c.ratio[k] = E.tradeRatio(state, p, k);
    c.regain = {}; // rounds it takes to replace one card of each kind
    for (const k of RES) {
      const r = c.rate[k];
      c.regain[k] = r >= 0.12 ? Math.min(6, 1 / r) : Math.min(6, 3.5 / Math.max(0.5, c.totalRate));
    }
    c.pieces = E.pieces(state, p);
    c.vport = {};
    for (const port of state.ports) { const e = T.edges[port.edge]; c.vport[e.a] = port.type; c.vport[e.b] = port.type; }
    c.myPorts = E.ports(state, p);
    // how much I want each kind of card on a hex: things I do not produce yet are worth more
    c.w = {};
    for (const k of RES) c.w[k] = BASE_W[k] * (1 + 0.7 * Math.max(0, 1 - (my[k] * 36) / 5));
    // board facts used all over
    const NE = T.edges.length, NV = T.verts.length;
    c.roadOk = new Uint8Array(NE);
    for (let e = 0; e < NE; e++) if (E.roadEdgeOk(state, e)) c.roadOk[e] = 1;
    c.landV = new Uint8Array(NV); c.spotOk = new Uint8Array(NV);
    for (let v = 0; v < NV; v++) if (E.vertexOk(state, v)) c.landV[v] = 1;
    for (let v = 0; v < NV; v++) {
      if (!c.landV[v] || state.buildings[v]) continue;
      let ok = true;
      for (const u of T.verts[v].adj) if (state.buildings[u]) { ok = false; break; }
      if (ok) c.spotOk[v] = 1;
    }
    // where rivals' roads run: a site they touch may well be gone before I get there
    c.rivalNear = new Uint8Array(NV);
    for (let e = 0; e < NE; e++) {
      const o = state.roads[e];
      if (o == null || o === p) continue;
      c.rivalNear[T.edges[e].a] = 1; c.rivalNear[T.edges[e].b] = 1;
    }
    return c;
  }

  function hexStakes(c) {
    if (c.stakes) return c.stakes;
    const st = c.state, s = [];
    for (let h = 0; h < c.T.hexes.length; h++) {
      const arr = st.players.map(() => 0);
      for (const v of c.T.hexes[h].v) { const b = st.buildings[v]; if (b) arr[b.p] += b.type === 'city' ? 2 : 1; }
      s.push(arr);
    }
    return (c.stakes = s);
  }

  /* Weighted pips of a corner (what one settlement there would make; a city makes it twice). */
  function spotPips(c, v) {
    let s = 0;
    for (const h of c.T.verts[v].hexes) {
      const hx = c.state.hexes[h];
      if (!hx.num) continue;
      const res = TERRAIN[hx.terrain].res;
      if (!res) continue;
      s += PIPS[hx.num] * c.w[res] * (h === c.state.robber ? 0.7 : 1);
    }
    return s;
  }
  function portBonus(c, v) {
    const t = c.vport[v];
    if (!t || c.myPorts[t]) return 0;
    if (t === 'any') return 2;
    return 1 + Math.min(3, c.prod.rate[c.p][t] * 36 * 0.4);
  }
  function settlementWorth(c, v) {
    return 10 + (spotPips(c, v) + portBonus(c, v)) * c.pipV;
  }
  function winBonus(c, vpGain) {
    return c.state.cur === c.p && c.state.phase === 'main' && c.myVp + vpGain >= c.state.target ? 1000 : 0;
  }

  // ---------------------------------------------------------------- roads
  /* Breadth-first search outwards from player q's network along free edges. dist[v] = roads needed to
   * reach corner v, first[v] = the first edge to lay. Rival buildings block the way. */
  function reach(c, maxD, q) {
    const st = c.state, T = c.T, p = q == null ? c.p : q, NV = T.verts.length;
    const dist = new Int16Array(NV).fill(99), first = new Int32Array(NV).fill(-1);
    const queue = [];
    for (let v = 0; v < NV; v++) {
      const b = st.buildings[v];
      let src = false;
      if (b) src = b.p === p;
      else for (const e of T.verts[v].edges) if (st.roads[e] === p) { src = true; break; }
      if (src) { dist[v] = 0; queue.push(v); }
    }
    for (let i = 0; i < queue.length; i++) {
      const u = queue[i];
      if (dist[u] >= maxD) continue;
      for (const e of T.verts[u].edges) {
        if (st.roads[e] != null || !c.roadOk[e]) continue;
        const ed = T.edges[e];
        const w = ed.a === u ? ed.b : ed.a;
        if (dist[w] <= dist[u] + 1) continue;
        dist[w] = dist[u] + 1;
        first[w] = dist[u] === 0 ? e : first[u];
        const b = st.buildings[w];
        if (b && b.p !== p) continue;
        queue.push(w);
      }
    }
    return { dist, first };
  }
  /* For each corner, how few roads the nearest rival needs to reach it. */
  function rivalDist(c) {
    if (c.rdist) return c.rdist;
    const out = new Int16Array(c.T.verts.length).fill(99);
    for (const q of c.rivals) {
      if (E.pieces(c.state, q).settlements <= 0) continue;
      const R = reach(c, 4, q);
      for (let v = 0; v < out.length; v++) if (R.dist[v] < out[v]) out[v] = R.dist[v];
    }
    return (c.rdist = out);
  }

  /* Best road plans towards settlement sites, best first: { e, v, d, val, score }. */
  function roadPlans(c, minD) {
    const out = [];
    if (c.pieces.roads <= 0 || c.pieces.settlements <= 0) return out;
    const maxD = 4;
    const R = reach(c, maxD);
    const rd = c.L.race ? rivalDist(c) : null;
    for (let v = 0; v < R.dist.length; v++) {
      const d = R.dist[v];
      if (d < (minD == null ? 1 : minD) || d > maxD || !c.spotOk[v]) continue;
      let val = settlementWorth(c, v);
      if (rd) val *= rd[v] < d ? 0.45 : rd[v] === d ? 0.75 : 1;
      else if (c.rivalNear[v]) val *= 0.7;
      const score = val / (1 + 0.5 * d);
      out.push({ e: R.first[v], v, d, val, score });
    }
    out.sort((a, b) => b.score - a.score || a.e - b.e);
    return out;
  }
  function plans(c) { if (!c.plans) c.plans = roadPlans(c); return c.plans; }

  /* Longest Road: which free edge lengthens my road most, and what that is worth. */
  function longRoad(c, rSpots) {
    const st = c.state, p = c.p;
    const lens = st.roadLen && st.roadLen.length ? st.roadLen : st.players.map((x) => E.roadLength(st, x.id));
    const mine = lens[p] || 0;
    let rivalMax = 0;
    for (const q of c.rivals) rivalMax = Math.max(rivalMax, lens[q] || 0);
    let value, need;
    if (st.longestRoad === p) {
      const lead = mine - rivalMax;
      if (lead <= 0) value = 12; else if (lead === 1) value = 5; else return null;
      need = mine + 1;
    } else {
      need = Math.max(CL.ROAD_MIN, rivalMax + 1);
      const gap = need - mine;
      if (gap > c.pieces.roads) return null;
      if (gap <= 1) value = 20 + winBonus(c, 2);
      else if (gap === 2) value = 7;
      else if (gap === 3 && mine >= 2) value = 3;
      else return null;
    }
    value *= c.L.longW || 1;
    let best = -1, bl = mine;
    for (const e of rSpots.slice(0, 60)) {
      st.roads[e] = p;
      let len;
      try { len = E.roadLength(st, p); } finally { st.roads[e] = null; }
      if (len > bl) { bl = len; best = e; }
    }
    if (best < 0) return null;
    return { e: best, value, takes: st.longestRoad !== p && bl >= need };
  }

  function planWhy(pl) {
    return 'Lay a road towards a settlement site' + (pl.d > 1 ? ' ' + plural(pl.d, 'road') + ' away.' : ': one more and you can settle there.');
  }

  // ---------------------------------------------------------------- development cards
  function deckOdds(c) {
    const st = c.state;
    const left = {};
    for (const id of DEV_IDS) left[id] = DEV[id].n;
    for (const q of st.players) for (const card of q.played) if (left[card] != null) left[card]--;
    for (const card of c.pl.dev) if (left[card] != null) left[card]--;
    for (const card of c.pl.devNew) if (left[card] != null) left[card]--;
    left.victory_point -= c.pl.vpCards;
    let tot = 0;
    for (const k of DEV_IDS) { left[k] = Math.max(0, left[k]); tot += left[k]; }
    return { left, tot };
  }
  /* What one more knight is worth in the race for Largest Army. */
  function armyValue(c, extra) {
    const st = c.state, p = c.p;
    const holder = st.largestArmy;
    const mine = c.pl.knights;
    let rival = 0;
    for (const q of c.rivals) rival = Math.max(rival, st.players[q].knights);
    if (holder === p) return rival >= mine - 1 ? 5 : 1;
    const need = Math.max(CL.ARMY_MIN, (holder != null ? st.players[holder].knights : 0) + 1);
    const inHand = c.pl.dev.filter((x) => x === 'knight').length + c.pl.devNew.filter((x) => x === 'knight').length;
    const gap = need - (mine + inHand + extra);
    if (gap <= 1) return 6;
    if (gap === 2) return 3;
    return 1;
  }
  function devValue(c) {
    const st = c.state;
    if (!st.devDeck.length) return 0;
    const { left, tot } = deckOdds(c);
    if (!tot) return 2;
    const vpV = winBonus(c, 1) ? 1000 : 10;
    const knightV = 4 + armyValue(c, 1);
    const v = (left.victory_point * vpV + left.knight * knightV + left.road_building * 8 + left.year_of_plenty * 6 + left.monopoly * 6) / tot;
    return v * (c.L.devW || 1);
  }

  // ---------------------------------------------------------------- the robber
  /* Points a robber on hex h is worth to me: harm to rivals by threat, minus my own loss (no steal). */
  function robberBlock(c, h) {
    if (h < 0) return 0;
    const stakes = hexStakes(c)[h];
    const hx = c.state.hexes[h];
    const pp = hx.num ? PIPS[hx.num] : 0;
    let s = 0;
    for (let q = 0; q < stakes.length; q++) {
      if (!stakes[q]) continue;
      if (q === c.p) s -= pp * stakes[q] * 2.5 + 3;
      else s += pp * stakes[q] * c.threat[q];
    }
    return s;
  }
  function stealValue(c, victims) {
    let s = 0;
    for (const q of victims) if (c.sizes[q] > 0) s = Math.max(s, 2.5 + c.threat[q] + 0.1 * Math.min(8, c.sizes[q]));
    return s;
  }
  function robberOptions(c) {
    if (c.robOpts) return c.robOpts;
    const st = c.state, p = c.p;
    const out = [];
    const cur = robberBlock(c, st.robber);
    for (const h of E.robberHexes(st)) {
      const s = robberBlock(c, h) - cur + stealValue(c, E.robberVictims(st, p, h)) + 0.001 * hash01(seedOf(st), st.seq, h);
      out.push({ a: { t: 'move_robber', hex: h }, score: s });
    }
    out.sort((a, b) => b.score - a.score);
    return (c.robOpts = out);
  }
  function hexText(state, h) {
    const hx = state.hexes[h];
    return TERRAIN[hx.terrain].name.toLowerCase() + (hx.num ? ' (' + hx.num + ')' : '');
  }
  function moveRobber(c) {
    const st = c.state, p = c.p;
    if (c.L.deep) {
      const a = robberOptions(c)[0].a;
      const v = E.robberVictims(st, p, a.hex);
      return { a, why: 'Send the robber to the ' + hexText(st, a.hex) + ': it hurts the strongest player there' + (v.length ? ' and lets you steal a card' : '') + ', and keeps it off your own hexes.' };
    }
    // medium: the leader's best hex that I am not on
    let leader = -1, top = -Infinity;
    for (const q of c.rivals) { const s = c.vp[q] + 0.5 * BH.rand(c.box); if (s > top) { top = s; leader = q; } }
    const stakes = hexStakes(c);
    let bh = -1, bs = -Infinity;
    for (const h of E.robberHexes(st)) {
      const hx = st.hexes[h];
      let s = (hx.num ? PIPS[hx.num] : 0) * stakes[h][leader] - 20 * stakes[h][p] + 0.01 * BH.rand(c.box);
      for (const q of c.rivals) if (stakes[h][q] && c.sizes[q]) s += 0.3;
      if (s > bs) { bs = s; bh = h; }
    }
    return { a: { t: 'move_robber', hex: bh }, why: 'Send the robber to the ' + hexText(st, bh) + ': it slows down the leader.' };
  }

  // ---------------------------------------------------------------- goals
  function genGoals(c) {
    const st = c.state, p = c.p, L = c.L, goals = [];

    // cities
    const tSpots = E.citySpots(st, p);
    if (tSpots.length) {
      let bv = -1, bs = -1;
      for (const v of tSpots) { const s = spotPips(c, v); if (s > bs) { bs = s; bv = v; } }
      const value = 10 + bs * c.pipV + winBonus(c, 1);
      goals.push({ kind: 'city', key: 'city', cost: COST.city, value, a: { t: 'build_city', v: bv },
        why: 'Upgrade this settlement to a city: another point, and the corner produces double.' });
    }

    // settlements
    const vSpots = E.settlementSpots(st, p);
    let bestSite = 0;
    if (vSpots.length) {
      let bv = -1, bs = -1;
      for (const v of vSpots) { const s = settlementWorth(c, v); if (s > bs) { bs = s; bv = v; } }
      bestSite = bs;
      goals.push({ kind: 'settlement', key: 'settlement', cost: COST.settlement, value: bs + winBonus(c, 1),
        a: { t: 'build_settlement', v: bv },
        why: 'Build a settlement here: a point and more income' + (c.vport[bv] ? ', plus a harbor.' : '.') });
    }

    // roads
    c.roadGoal = null;
    const rSpots = c.pieces.roads > 0 ? E.roadSpots(st, p) : [];
    if (rSpots.length) {
      const per = {}, whyOf = {};
      const pl = plans(c)[0];
      if (pl) {
        let v = (L.roadW * pl.val * 2) / (2 * pl.d + 4);
        if (vSpots.length && pl.val < 1.3 * bestSite) v *= 0.35;
        per[pl.e] = v;
        whyOf[pl.e] = planWhy(pl);
      }
      const lr = longRoad(c, rSpots);
      if (lr) {
        per[lr.e] = (per[lr.e] || 0) + lr.value;
        whyOf[lr.e] = st.longestRoad === p ? 'Lengthen your road: a rival is close to taking the Longest Road from you.'
          : lr.takes ? 'This gives you the Longest Road, worth 2 points.' : 'Lengthen your road towards the Longest Road (2 points).';
      }
      let be = -1, bv = 0;
      for (const e in per) if (per[e] > bv) { bv = per[e]; be = +e; }
      if (be >= 0) {
        const g = { kind: 'road', key: 'road', cost: COST.road, value: bv, a: { t: 'build_road', e: be }, why: whyOf[be] };
        c.roadGoal = g;
        goals.push(g);
      }
    }

    // development cards
    if (st.devDeck.length) {
      const value = devValue(c);
      if (value > 0) {
        goals.push({ kind: 'dev', key: 'dev', cost: COST.dev, value, a: { t: 'buy_dev' },
          why: 'Buy a development card: knights for the Largest Army, a chance of a hidden point, or a handy action card.' });
      }
    }
    return goals;
  }

  function etaRounds(c, cost) {
    let tProd = 0, tTrade = 0;
    for (const k in cost) {
      const m = cost[k] - c.hand[k];
      if (m <= 0) continue;
      const r = c.rate[k];
      if (r >= 0.12) tProd = Math.max(tProd, m / r);
      else tTrade += (m * 3.5) / Math.max(0.5, c.totalRate);
    }
    return Math.min(12, tProd + tTrade);
  }

  /* Bank trades that would complete `cost` right now: { trades, waste } or null. */
  function bankPlan(c, cost) {
    const st = c.state, hand = c.hand, mem = c.mem || getMem(st, c.p, false);
    const missing = [];
    for (const k in cost) for (let i = hand[k]; i < cost[k]; i++) missing.push(k);
    if (!missing.length) return { trades: [], waste: 0 };
    if (!c.canTrade) return null;
    if (missing.length > c.L.maxBank - mem.bank) return null;
    const needN = {};
    for (const k of missing) needN[k] = (needN[k] || 0) + 1;
    for (const k in needN) if (st.bank[k] < needN[k] || mem.gave[k]) return null;
    const sets = [];
    for (const k of RES) {
      if (mem.got[k]) continue;
      const r = c.ratio[k];
      let s = hand[k] - (cost[k] || 0);
      if (s < r) continue;
      let extra = 0;
      while (s >= r) { sets.push({ k, waste: r * 0.8 + extra }); s -= r; extra += 0.3; }
    }
    if (sets.length < missing.length) return null;
    sets.sort((a, b) => a.waste - b.waste);
    const trades = [];
    let waste = 0;
    for (let i = 0; i < missing.length; i++) {
      trades.push({ t: 'bank_trade', give: sets[i].k, get: missing[i] });
      waste += sets[i].waste;
    }
    return { trades, waste };
  }

  function rankGoals(c, goals) {
    const L = c.L, st = c.state;
    for (const g of goals) {
      if (L.noise) g.value *= 1 + L.noise * (2 * hash01(seedOf(st), st.turn * 8 + c.p, strHash(g.key)) - 1);
      g.miss = 0;
      for (const k in g.cost) g.miss += Math.max(0, g.cost[k] - c.hand[k]);
      if (g.miss === 0) g.plan = { trades: [], waste: 0 };
      else if (!c.myTurn) g.plan = null;
      else g.plan = bankPlan(c, g.cost);
      g.eta = g.plan ? 0 : etaRounds(c, g.cost);
      g.prio = g.value / (1 + 0.3 * g.eta);
    }
    goals.sort((a, b) => b.prio - a.prio);
    c.F1 = goals[0] || null;
    c.F2 = null;
    if (c.F1) for (let i = 1; i < goals.length; i++) if (goals[i].key !== c.F1.key) { c.F2 = goals[i]; break; }
  }

  function prepare(c) {
    if (c.goals) return;
    const goals = genGoals(c);
    rankGoals(c, goals);
    c.goals = goals;
  }

  function delayPenalty(c, G, after) {
    let d = 0;
    for (const k in G.cost) {
      const before = Math.max(0, G.cost[k] - c.hand[k]);
      const aft = Math.max(0, G.cost[k] - after[k]);
      if (aft > before) d += (aft - before) * c.regain[k];
    }
    if (!d) return 0;
    return Math.min(G.value, 400) * Math.min(0.85, ((d * 4) / c.R) * 1.5);
  }

  /* Expected points lost to a 7 before my next turn while holding n cards. */
  function sevenRisk(c, n) {
    if (n <= CL.HAND_LIMIT) return 0;
    const pSeven = 1 - Math.pow(5 / 6, c.P);
    return pSeven * Math.floor(n / 2) * 2.4;
  }

  function scoreGoal(c, g) {
    const after = {};
    for (const k of RES) after[k] = c.hand[k];
    let nUse = 0;
    for (const k in g.cost) { after[k] -= g.cost[k]; nUse += g.cost[k]; }
    for (const tr of g.plan.trades) { after[tr.give] -= c.ratio[tr.give]; after[tr.get] += 1; nUse += c.ratio[tr.give] - 1; }
    let s = g.value - 0.8 * Math.min(count(g.cost), 5) - g.plan.waste;
    const w = c.L.plan;
    if (c.F1 && c.F1.key !== g.key) s -= w * delayPenalty(c, c.F1, after);
    if (c.F2 && c.F2.key !== g.key) s -= w * 0.45 * delayPenalty(c, c.F2, after);
    if (c.L.handCare) s += sevenRisk(c, c.handSize) - sevenRisk(c, c.handSize - nUse - g.plan.trades.length);
    return s;
  }

  /* Worth of holding the i-th copy of card k, given what I am saving for. */
  function copyValue(c, k, i) {
    const n1 = (c.F1 && c.F1.cost[k]) || 0;
    if (i <= n1) return 5;
    const n2 = (c.F2 && c.F2.cost[k]) || 0;
    if (i <= n1 + n2) return 3;
    return 0.4 + 2.4 / c.ratio[k] + (k === 'wheat' || k === 'ore' ? 0.3 : 0) - 0.15 * Math.max(0, i - 3);
  }

  /* The `n` cards of `hand` I would miss least (as { kind: count }). */
  function leastUseful(c, hand, n) {
    const h = Object.assign({}, hand), out = {};
    for (let i = 0; i < n; i++) {
      let bk = null, bv = Infinity;
      for (const k of RES) {
        if (h[k] <= 0) continue;
        const v = copyValue(c, k, h[k]) + 0.05 * c.regain[k];
        if (v < bv) { bv = v; bk = k; }
      }
      if (!bk) break;
      out[bk] = (out[bk] || 0) + 1;
      h[bk]--;
    }
    return out;
  }
  /* `n` cards to take from `pool` (the bank) that help me most. */
  function mostUseful(c, pool, n) {
    const h = Object.assign({}, c.hand), lim = Object.assign({}, pool), out = {};
    for (let i = 0; i < n; i++) {
      let bk = null, bv = -Infinity;
      for (const k of RES) {
        if ((lim[k] || 0) <= 0) continue;
        const v = copyValue(c, k, h[k] + 1) + 0.1 * c.regain[k];
        if (v > bv) { bv = v; bk = k; }
      }
      if (!bk) break;
      out[bk] = (out[bk] || 0) + 1;
      h[bk]++; lim[bk]--;
    }
    return out;
  }

  // ---------------------------------------------------------------- playing development cards
  function knightGain(c) {
    const st = c.state, p = c.p;
    let robber = 0;
    if (c.L.deep) { const o = robberOptions(c)[0]; robber = o ? o.score : 0; }
    else {
      const stakes = hexStakes(c);
      robber = st.robber >= 0 && stakes[st.robber][p] ? 6 : 3;
    }
    let army = 0;
    const k = c.pl.knights + 1;
    const holder = st.largestArmy;
    if (holder !== p && k >= CL.ARMY_MIN && (holder == null || k > st.players[holder].knights)) army = 20 + winBonus(c, CL.AWARD_VP);
    else if (holder !== p) army = armyValue(c, 0) * 0.5;
    else army = armyValue(c, 0) * 0.3;
    return { robber, army, total: Math.max(0, robber) * 0.8 + army };
  }

  function cardCandidates(c) {
    const st = c.state, p = c.p, out = [];
    if (st.flags.devPlayed) return out;
    const cards = E.playableCards(st, p);
    if (!cards.length) return out;
    prepare(c);
    for (const card of cards) {
      if (card === 'knight') {
        const g = knightGain(c);
        out.push({ a: { t: 'play', card }, score: g.total - 3.5,
          why: g.army >= 20 ? 'Play a Knight: it gives you the Largest Army (2 points) and moves the robber.'
            : 'Play a Knight: move the robber onto a rival and steal a card' + (g.army > 1 ? ', and it counts towards the Largest Army.' : '.') });
      } else if (card === 'road_building') {
        const best = c.roadGoal ? c.roadGoal.value : 0;
        if (best <= 0) continue;
        out.push({ a: { t: 'play', card }, score: 1.8 * best + 2 - 6,
          why: 'Play Road Building: two free roads, straight towards your next settlement site.' });
      } else if (card === 'year_of_plenty') {
        const take = mostUseful(c, st.bank, 2);
        const res = [];
        for (const k in take) for (let i = 0; i < take[k]; i++) res.push(k);
        if (res.length !== 2) continue;
        let s = 0;
        const G = c.F1;
        if (G) {
          let miss = 0, fill = 0;
          for (const k in G.cost) miss += Math.max(0, G.cost[k] - c.hand[k]);
          for (const k in G.cost) fill += Math.min(take[k] || 0, Math.max(0, G.cost[k] - c.hand[k]));
          if (miss > 0 && fill >= miss) s = Math.min(G.value, 300) * 0.5;
          else s = fill * 2.5;
        }
        s = Math.max(s, 4) - 5;
        out.push({ a: { t: 'play', card, res }, score: s,
          why: 'Play Year of Plenty for ' + E.listCards(take) + (G ? ': it gets you closer to ' + goalName(G) + '.' : '.') });
      } else if (card === 'monopoly') {
        let bk = null, bv = -Infinity, best = 0;
        for (const k of RES) {
          let est = 0;
          for (const q of c.rivals) {
            const r = c.prod.rate[q];
            let tot = 0;
            for (const x of RES) tot += r[x];
            const share = tot > 0 ? 0.6 * (r[k] / tot) + 0.4 / 5 : 0.2;
            est += c.sizes[q] * share;
          }
          const v = est * (copyValue(c, k, c.hand[k] + 1) * 0.6 + 1);
          if (v > bv) { bv = v; bk = k; best = est; }
        }
        if (best < (c.L.deep ? 3 : 4)) continue;
        out.push({ a: { t: 'play', card, res: bk }, score: bv - 7,
          why: 'Play Monopoly on ' + lc(bk) + ': the other players should be holding about ' + Math.round(best) + ' between them.' });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- trading with players
  function goalName(g) {
    return { city: 'a city', settlement: 'a settlement', road: 'a road', dev: 'a development card' }[g.kind] || 'your next build';
  }
  function missingText(c, g) {
    const m = {};
    for (const k in g.cost) if (c.hand[k] < g.cost[k]) m[k] = g.cost[k] - c.hand[k];
    return E.listCards(m);
  }
  const jitter = (c) => 0.01 * BH.rand(c.box);
  const listOr = (state, qs) => qs.map((q) => pname(state, q)).join(qs.length > 2 ? ', ' : ' and ');

  /* Is q too close to winning to be traded with? Only the points on the table count; at hard a rival
   * one short of that line who holds development cards (perhaps hidden points) counts as close too. */
  function nearWin(c, q) {
    const gap = c.state.target - c.vp[q];
    if (gap <= c.L.refuseGap) return true;
    return !!c.L.deep && gap <= c.L.refuseGap + 1 && c.devCount[q] >= 2;
  }

  /* What a swap is worth to me (copyValue scale): I receive `inn` and hand over `out`. */
  function swapGain(c, inn, out) {
    const h = Object.assign({}, c.hand);
    let lossV = 0, gainV = 0;
    for (const k in out) for (let i = 0; i < out[k]; i++) { lossV += copyValue(c, k, h[k]); h[k]--; }
    for (const k in inn) for (let i = 0; i < inn[k]; i++) { h[k]++; gainV += copyValue(c, k, h[k]); }
    return gainV - lossV;
  }
  const holds = (hand, cards) => { for (const k in cards) if ((hand[k] || 0) < cards[k]) return false; return true; };
  const shapeOk = (give, get) => {
    if (!count(give) || !count(get)) return false;
    for (const k in give) if (give[k] > 0 && get[k] > 0) return false;
    return true;
  };

  /* How good must an offer from `from` be before I take it? */
  function acceptMargin(c, from, give, get) {
    const L = c.L;
    const sweet = L.accept2 && count(give) > count(get);
    return (sweet ? 0.5 : L.tradeMargin) + (L.helpCost || 0) * Math.max(0, c.threat[from] - 0.8)
      + (L.deep && c.vp[from] > c.myVp + 1 ? 1.3 : 0);
  }
  /* Would I take `give` (from `from`) for my `get`? */
  function offerVerdict(c, from, give, get) {
    if (!holds(c.hand, get)) return false;
    if (nearWin(c, from)) return false;
    return swapGain(c, give, get) >= acceptMargin(c, from, give, get);
  }

  /* A counter-offer to `from`'s offer that I would take, written from the proposer's side
   * ({give: what they hand me, get: what they receive}), or null. A counter only ever asks the proposer
   * for cards out of what they offered (which they are known to hold), so it never depends on their
   * hidden hand: what changes is what I hand over — a different card, or fewer of them. */
  function counterOffer(c, d) {
    const from = d.from;
    if (nearWin(c, from)) return null;
    const nGet = count(d.get);
    const theirRate = c.prod.rate[from];
    const cands = [];
    const add = (give, get, like) => {
      if (!shapeOk(give, get) || !holds(c.hand, get)) return;
      const g = swapGain(c, give, get) - acceptMargin(c, from, give, get);
      if (g < 0) return;
      cands.push({ give, get, score: like * (1 + 0.15 * g) });
    };
    // a) their cards as offered, but a different card from me: one I can spare and they make little of
    for (const y of RES) {
      if (d.give[y] || d.get[y]) continue;
      for (let n = Math.max(1, nGet - 1); n <= nGet; n++) {
        if (c.hand[y] < n) continue;
        add(Object.assign({}, d.give), one(y, n), (n < nGet ? 0.45 : 0.8) - Math.min(0.5, theirRate[y] * 36 * 0.08));
      }
    }
    // b) what they asked for, but one card fewer of it
    if (nGet >= 2) {
      for (const k in d.get) {
        if (!d.get[k]) continue;
        const get = Object.assign({}, d.get);
        get[k]--;
        add(Object.assign({}, d.give), get, 0.6);
      }
    }
    cands.sort((x, y) => y.score - x.score);
    return cands.length ? { give: cands[0].give, get: cands[0].get } : null;
  }

  function respondOffer(c, d) {
    const st = c.state, L = c.L;
    prepare(c);
    if (nearWin(c, d.from)) {
      return { a: { t: 'respond', accept: false }, why: 'Decline: ' + pname(st, d.from) + ' is too close to winning to be helped.' };
    }
    if (offerVerdict(c, d.from, d.give, d.get)) {
      return { a: { t: 'respond', accept: true }, why: 'Accept: you get ' + E.listCards(d.give) + ', which your plans need, for cards you can spare.' };
    }
    if (L.counter && hash01(seedOf(st), st.seq * 4 + c.p, 77) < L.counter) {
      const k = counterOffer(c, d);
      if (k) {
        return { a: { t: 'respond', accept: false, counter: k },
          why: 'Counter: offer ' + E.listCards(k.get) + ' for ' + pname(st, d.from) + '\'s ' + E.listCards(k.give) + ', a swap that suits you better.' };
      }
    }
    const short = !holds(c.hand, d.get);
    return { a: { t: 'respond', accept: false }, why: short ? 'Decline: you do not hold the cards asked for.'
      : 'Decline: the cards asked for are worth more to you than the ones offered.' };
  }

  /* As proposer: pick among the answers, or call the trade off. */
  function chooseTrade(c, d) {
    const st = c.state;
    prepare(c);
    let bi = -1, bs = -Infinity;
    d.options.forEach((o, i) => {
      if (nearWin(c, o.player) || !holds(c.hand, o.give)) return; // the engine has checked their side
      // I hand over o.give and receive o.get
      let s = swapGain(c, o.get, o.give) - 0.2 * c.threat[o.player];
      if (!o.counter) s += 1; // what I asked for in the first place
      if (s > bs) { bs = s; bi = i; }
    });
    const need = c.L.tradeMargin == null ? 0 : c.L.tradeMargin * 0.5;
    if (bi >= 0 && bs >= need) {
      const o = d.options[bi];
      return { a: { t: 'choose_trade', pick: bi }, why: 'Trade with ' + pname(st, o.player) + ': ' + E.listCards(o.give) + ' for ' + E.listCards(o.get) + ' is the best answer.' };
    }
    return { a: { t: 'choose_trade', pick: -1 }, why: 'Call the trade off: none of the answers is worth it.' };
  }

  /* An offer on my own turn: one of `gives` (cards I can spare) for one of `gets` (cards I need). */
  function makeOffer(c, gets, gives, forWhat) {
    const st = c.state, L = c.L;
    if (!L.offers || !c.canTrade || st.flags.offers >= 20) return null;
    const hist = offerHistory(c);
    if (hist.n >= L.offers) return null;
    let best = null;
    for (const get of gets) {
      for (const give of gives) {
        if (give === get || c.hand[give] < 1) continue;
        const ns = [1];
        if (L.offer2 && c.ratio[give] >= 3 && c.hand[give] >= 3 && copyValue(c, give, c.hand[give] - 1) <= 2) ns.push(2);
        for (const n of ns) {
          const gain = swapGain(c, one(get), one(give, n));
          if (gain < 1) continue;
          const who = [];
          for (const q of c.rivals) {
            if (nearWin(c, q) || c.sizes[q] < 2) continue;
            if ((hist.tried[q + ':' + get] || 0) >= n) continue; // asked already at this price
            if ((hist.asked[q] || 0) >= (L.perRival || 1) + (n > 1 ? 1 : 0)) continue;
            const has = c.prod.rate[q][get] * 36, makes = c.prod.rate[q][give] * 36;
            if (isHuman(st, q)) {
              // a person is asked only now and then, and only when they very likely hold the card
              if (hist.human >= (L.humanOffers || 0) || (hist.human && n < 2) || has < 5) continue;
            } else if (has < (L.minHas || 3) && c.sizes[q] < 7) continue;
            who.push({ q, like: has + 0.3 * Math.min(8, c.sizes[q]) - 0.5 * makes - 0.3 * c.threat[q] + jitter(c) });
          }
          if (!who.length) continue;
          who.sort((a, b) => b.like - a.like);
          // a 1-for-1 is tried before a 2-for-1; a wider audience gets more answers to choose from
          const to = L.toAll ? who.map((x) => x.q) : [who[0].q];
          const like = who[0].like + (L.toAll ? 0.5 * (who.length - 1) : 0) + gain * 0.3 - (n - 1) * 1.5;
          if (!best || like > best.like) best = { like, to, give, get, n };
        }
      }
    }
    if (!best) return null;
    const to = best.to.length === c.rivals.length ? 'all' : best.to.length === 1 ? best.to[0] : best.to.slice().sort((a, b) => a - b);
    const whom = to === 'all' ? 'everyone' : listOr(st, best.to);
    return { a: { t: 'offer_trade', to, give: one(best.give, best.n), get: one(best.get) },
      why: 'Offer ' + whom + ' ' + best.n + ' ' + lc(best.give) + ' for 1 ' + lc(best.get) + ': cheaper than the bank, and it gets you closer to ' + forWhat + '.' };
  }

  function spareKinds(c, G) {
    const out = [];
    for (const k of RES) {
      const spare = c.hand[k] - ((G && G.cost[k]) || 0) - ((c.F1 && c.F1 !== G && c.F1.cost[k]) || 0);
      if (spare >= 1 && copyValue(c, k, c.hand[k]) <= 3) out.push(k);
    }
    out.sort((a, b) => copyValue(c, a, c.hand[a]) - copyValue(c, b, c.hand[b]));
    return out;
  }

  function offerToward(c) {
    for (const G of [c.F1, c.F2]) {
      if (!G || G.plan || G.miss > 2 || G.value < 6) continue;
      const gets = [];
      for (const k in G.cost) if (c.hand[k] < G.cost[k]) gets.push(k);
      const off = makeOffer(c, gets, spareKinds(c, G), goalName(G));
      if (off) return off;
    }
    return null;
  }

  /* Bank trades that only make progress (or shrink a hand that a 7 would halve). */
  function progressTrade(c) {
    const st = c.state, mem = c.mem || getMem(st, c.p, false);
    if (!c.canTrade || mem.bank >= c.L.maxBank) return null;
    const over = c.handSize > CL.HAND_LIMIT;
    const f1 = c.F1, f2 = c.F2;
    const wants = [];
    for (const G of [f1, f2]) {
      if (!G) continue;
      for (const k in G.cost) if (c.hand[k] < G.cost[k] && st.bank[k] > 0 && !mem.gave[k] && wants.indexOf(k) < 0) wants.push(k);
    }
    if (!wants.length) {
      if (!over) return null;
      let lk = null;
      for (const k of RES) if (st.bank[k] > 0 && !mem.gave[k] && (lk == null || c.rate[k] < c.rate[lk])) lk = k;
      if (lk) wants.push(lk);
    }
    let best = null;
    for (const k of RES) {
      if (mem.got[k]) continue;
      const r = c.ratio[k];
      const quick = over && c.regain[k] <= 1.3;
      const spare = c.hand[k] - (quick ? 0 : ((f1 && f1.cost[k]) || 0) + ((f2 && f2.cost[k]) || 0));
      if (spare < r) continue;
      const ok = over || (r <= 2 && spare >= 2) || spare >= r + 2 || (r <= 3 && c.handSize >= 6);
      if (!ok) continue;
      const sc = spare / r;
      if (!best || sc > best.sc) best = { k, sc };
    }
    if (!best) return null;
    const get = wants.find((k) => k !== best.k);
    if (!get) return null;
    const G = f1 && f1.cost[get] ? f1 : f2;
    return { a: { t: 'bank_trade', give: best.k, get },
      why: 'Trade ' + c.ratio[best.k] + ' spare ' + lc(best.k) + ' for 1 ' + lc(get) + (over ? ': you hold more than 7 cards, so a 7 would cost you half' : '') + (G ? ', and it moves you towards ' + goalName(G) + '.' : '.') };
  }

  // ---------------------------------------------------------------- the action phase
  function mainPhase(c) {
    const L = c.L, mem = c.mem || getMem(c.state, c.p, false);
    if (mem.acts > 60) return { a: { t: 'end_turn' }, why: 'That is enough for one turn.' };
    prepare(c);
    const cands = [];
    for (const g of c.goals) {
      if (!g.plan) continue;
      cands.push({ g, score: scoreGoal(c, g) });
    }
    for (const k of cardCandidates(c)) cands.push(k);
    let top = null;
    for (const k of cands) if (!top || k.score > top.score) top = k;
    if (top && top.score > 0.5) {
      if (!top.g) return { a: top.a, why: top.why };
      const g = top.g;
      if (g.plan.trades.length) {
        const tr = g.plan.trades[0];
        if (L.offers && c.ratio[tr.give] >= 3) {
          const gives = spareKinds(c, g);
          if (gives.indexOf(tr.give) < 0) gives.push(tr.give);
          const off = makeOffer(c, [tr.get], gives, goalName(g));
          if (off) return off;
        }
        const more = g.plan.trades.length > 1 ? ' (' + g.plan.trades.length + ' trades needed)' : '';
        return { a: tr, why: 'Trade ' + c.ratio[tr.give] + ' ' + lc(tr.give) + ' to the bank for 1 ' + lc(tr.get) + ': that lets you afford ' + goalName(g) + ' this turn' + more + '.' };
      }
      return { a: g.a, why: g.why };
    }
    if (L.offers) { const off = offerToward(c); if (off) return off; }
    if (L.handCare) { const tr = progressTrade(c); if (tr) return tr; }
    let why = 'End your turn: nothing worth buying is affordable right now.';
    const G = c.F1;
    if (G && !G.plan && G.miss > 0) why = 'End your turn and keep saving for ' + goalName(G) + ' (still short of ' + missingText(c, G) + ').';
    return { a: { t: 'end_turn' }, why };
  }

  function preroll(c) {
    const st = c.state, p = c.p;
    if (!st.flags.devPlayed && E.canPlay(st, p, 'knight')) {
      const stakes = hexStakes(c);
      const onMe = st.robber >= 0 && stakes[st.robber][p] && st.hexes[st.robber].num ? PIPS[st.hexes[st.robber].num] * stakes[st.robber][p] : 0;
      if (c.L.deep) {
        const g = knightGain(c);
        if (onMe >= 3 || g.army >= 20) {
          return { a: { t: 'play', card: 'knight' }, why: g.army >= 20 ? 'Play your Knight before rolling: it gives you the Largest Army.'
            : 'Play your Knight before rolling: the robber is sitting on your ' + hexText(st, st.robber) + ', and it would block your income on this roll.' };
        }
      } else if (onMe >= 4) {
        return { a: { t: 'play', card: 'knight' }, why: 'Play your Knight to chase the robber off your hex before rolling.' };
      }
    }
    return { a: { t: 'roll' }, why: 'Roll the dice to start your turn.' };
  }

  // ---------------------------------------------------------------- setup
  function expansionPotential(c, v) {
    const st = c.state, T = c.T;
    let best = 0;
    for (const w of T.verts[v].adj) {
      for (const u of T.verts[w].adj) {
        if (u === v || !c.spotOk[u]) continue;
        let ok = true;
        for (const x of T.verts[u].adj) if (x === v || st.buildings[x]) ok = false;
        if (!ok) continue;
        const s = spotPips(c, u);
        if (s > best) best = s;
      }
    }
    return best;
  }

  function setupBuilding(c, d) {
    const st = c.state, L = c.L;
    const spots = E.setupSpots(st);
    const my = c.prod.rate[c.p];
    let bv = spots[0], bs = -Infinity;
    for (const v of spots) {
      const types = {};
      let nt = 0;
      for (const h of c.T.verts[v].hexes) {
        const hx = st.hexes[h];
        if (!hx.num) continue;
        const r = TERRAIN[hx.terrain].res;
        if (r && !types[r]) { types[r] = 1; nt++; }
      }
      let s = spotPips(c, v) * 1.4 + 0.6 * nt + 0.6 * portBonus(c, v) + 0.12 * expansionPotential(c, v);
      if (d.round === 2) {
        // the second settlement brings its cards straight away, and should fill the gaps of the first
        s += 0.15 * nt;
        if (types.wood && types.brick && !(my.wood && my.brick)) s += 0.8;
        if (types.ore && types.wheat && !(my.ore && my.wheat)) s += 0.5;
      }
      if (L.setupNoise) s *= 1 + L.setupNoise * (2 * BH.rand(c.box) - 1);
      if (s > bs) { bs = s; bv = v; }
    }
    return { a: { t: 'place_building', v: bv }, why: 'Found your settlement here: the best mix of likely numbers and different resources still open'
      + (c.vport[bv] ? ', with a harbor' : '') + '.' };
  }

  /* Point the opening road at the best site it leads to (searching on from its far end only). */
  function setupRoad(c, d) {
    const st = c.state, T = c.T, v0 = d.v;
    const spots = E.setupRoadSpots(st);
    let best = null;
    for (const e of spots) {
      const ed = T.edges[e];
      const w = ed.a === v0 ? ed.b : ed.a;
      const dist = new Map([[w, 1], [v0, 0]]);
      const q = [w];
      const vals = [];
      for (let i = 0; i < q.length; i++) {
        const u = q[i], du = dist.get(u);
        if (c.spotOk[u] && u !== v0) {
          let ok = true;
          for (const x of T.verts[u].adj) if (x === v0) ok = false;
          if (ok) vals.push((spotPips(c, u) + portBonus(c, u)) / (1 + 0.5 * du));
        }
        if (du >= 3 || (st.buildings[u] && u !== v0)) continue;
        for (const e2 of T.verts[u].edges) {
          if (st.roads[e2] != null || !c.roadOk[e2] || e2 === e) continue;
          const e2d = T.edges[e2];
          const x = e2d.a === u ? e2d.b : e2d.a;
          if (dist.has(x)) continue;
          dist.set(x, du + 1);
          q.push(x);
        }
      }
      vals.sort((a, b) => b - a);
      let s = (vals[0] || 0) + 0.25 * (vals[1] || 0);
      s += 0.01 * BH.rand(c.box);
      if (c.L.setupNoise) s *= 1 + 0.5 * c.L.setupNoise * (2 * BH.rand(c.box) - 1);
      if (!best || s > best.s) best = { s, e };
    }
    if (!best) return null;
    return { a: { t: 'place_road', e: best.e }, why: 'Point your road at the best corner you could settle later.' };
  }

  // ---------------------------------------------------------------- forced decisions
  function freeRoad(c) {
    const st = c.state, p = c.p;
    prepare(c);
    const rSpots = E.roadSpots(st, p);
    const g = c.roadGoal;
    if (g && rSpots.includes(g.a.e)) return { a: { t: 'place_road', e: g.a.e }, why: g.why };
    const lr = longRoad(c, rSpots);
    if (lr) return { a: { t: 'place_road', e: lr.e }, why: 'Lengthen your road.' };
    if (rSpots.length) return { a: { t: 'place_road', e: rSpots[0] }, why: 'Lay the free road.' };
    return { a: { t: 'skip' }, why: 'There is nowhere to place it.' };
  }

  function forced(c, d) {
    const st = c.state;
    switch (d.type) {
      case 'discard':
        prepare(c);
        return { a: { t: 'discard', cards: leastUseful(c, c.hand, d.count) }, why: 'Discard the cards your plans need least.' };
      case 'move_robber':
        return moveRobber(c);
      case 'steal': {
        let bq = d.options[0], bs = -Infinity;
        for (const q of d.options) { const s = c.threat[q] + 0.08 * c.sizes[q] + jitter(c); if (s > bs) { bs = s; bq = q; } }
        return { a: { t: 'steal', target: bq }, why: 'Rob ' + pname(st, bq) + ': they are the bigger threat' + (c.sizes[bq] > 4 ? ' and hold plenty of cards.' : '.') };
      }
      case 'free_road':
        return freeRoad(c);
      case 'trade_response':
        return respondOffer(c, d);
      case 'trade_choose':
        return chooseTrade(c, d);
      default:
        return null;
    }
  }

  // ---------------------------------------------------------------- the beginner
  /* Easy: counts the dots (with a little thought for variety), builds whatever it can afford in a sensible
   * order, heads for one of the nearer good sites, buys a development card now and then, plays cards when it
   * has them, sends the robber anywhere off its own hexes, swaps its biggest pile at the bank when a card or
   * two short and now and then asks a rival for a straight swap. Asked for a trade, it takes a fair-looking
   * one that does not cost its last card of a kind; it never counters. */
  function easyDecide(c, d) {
    const st = c.state, p = c.p, box = c.box;
    const coin = (kind) => hash01(seedOf(st), st.turn * 8 + p, strHash(kind));
    switch (d.type) {
      case 'setup_building': {
        const have = {};
        for (const k of RES) if (c.prod.rate[p][k] > 0) have[k] = 1;
        const spots = E.setupSpots(st).map((v) => {
          let s = 0;
          const seen = {};
          for (const h of c.T.verts[v].hexes) {
            const hx = st.hexes[h];
            if (!hx.num) continue;
            s += PIPS[hx.num];
            const r = TERRAIN[hx.terrain].res;
            if (r && !seen[r] && !have[r]) { seen[r] = 1; s += 2; }
          }
          return { v, s };
        }).sort((a, b) => b.s - a.s || a.v - b.v);
        const top = spots.slice(0, Math.min(6, spots.length));
        return { a: { t: 'place_building', v: top[BH.randInt(box, top.length)].v } };
      }
      case 'setup_road': {
        const r = setupRoad(c, d);
        if (r && BH.rand(box) < 0.6) return r;
        const s = E.setupRoadSpots(st);
        if (!s.length) return r;
        return { a: { t: 'place_road', e: s[BH.randInt(box, s.length)] } };
      }
      case 'preroll': {
        if (E.canPlay(st, p, 'knight') && st.robber >= 0 && hexStakes(c)[st.robber][p] && BH.rand(box) < 0.5) return { a: { t: 'play', card: 'knight' } };
        return { a: { t: 'roll' } };
      }
      case 'trade_response': {
        if (nearWin(c, d.from)) return { a: { t: 'respond', accept: false }, why: 'Decline: ' + pname(st, d.from) + ' is too close to winning.' };
        if (!holds(c.hand, d.get)) return { a: { t: 'respond', accept: false } };
        const ng = count(d.give), nt = count(d.get);
        let last = false;
        for (const k in d.get) if (c.hand[k] - d.get[k] < 1) last = true;
        const ok = ng >= nt && !last && BH.rand(box) < (ng > nt ? 0.8 : 0.5);
        return { a: { t: 'respond', accept: ok } };
      }
      case 'trade_choose': {
        let pick = -1;
        d.options.forEach((o, i) => {
          if (pick >= 0 || nearWin(c, o.player)) return;
          if (!o.counter || count(o.get) >= count(o.give)) pick = i;
        });
        return { a: { t: 'choose_trade', pick } };
      }
      case 'main':
        return easyMain(c, coin);
      case 'discard': {
        const h = Object.assign({}, c.hand), out = {};
        for (let i = 0; i < d.count; i++) {
          let bk = null;
          for (const k of RES) if (h[k] > 0 && (bk == null || h[k] > h[bk] || (h[k] === h[bk] && BH.rand(box) < 0.5))) bk = k;
          if (!bk) break;
          out[bk] = (out[bk] || 0) + 1; h[bk]--;
        }
        return { a: { t: 'discard', cards: out } };
      }
      case 'move_robber': {
        const stakes = hexStakes(c);
        let opts = E.robberHexes(st).filter((h) => !stakes[h][p] && st.hexes[h].num);
        if (!opts.length) opts = E.robberHexes(st);
        if (BH.rand(box) < 0.6) {
          const withRival = opts.filter((h) => c.rivals.some((q) => stakes[h][q]));
          if (withRival.length) opts = withRival;
        }
        return { a: { t: 'move_robber', hex: opts[BH.randInt(box, opts.length)] } };
      }
      case 'steal':
        return { a: { t: 'steal', target: d.options[BH.randInt(box, d.options.length)] } };
      case 'free_road':
        return freeRoad(c);
      default:
        return null;
    }
  }

  function easyMain(c, coin) {
    const st = c.state, p = c.p, box = c.box, mem = c.mem || getMem(st, p, false);
    const end = { a: { t: 'end_turn' }, why: 'End your turn.' };
    if (mem.acts > 25) return end;
    const vSpots = E.settlementSpots(st, p);
    const cSpots = E.citySpots(st, p);
    const dots = (v) => { let n = 0; for (const h of c.T.verts[v].hexes) n += PIPS[st.hexes[h].num] || 0; return n; };
    const pickBest = (list) => {
      let top = -1;
      for (const v of list) top = Math.max(top, dots(v));
      const good = list.filter((v) => dots(v) >= top - 1);
      return good[BH.randInt(box, good.length)];
    };
    // a road plan: one of the three nearest-and-best, the same one all turn
    const pls = plans(c).slice(0, 3);
    const plan = pls.length ? pls[Math.floor(coin('plan') * pls.length)] : null;
    const wishes = [];
    if (cSpots.length && coin('city') < 0.95) wishes.push({ t: 'build_city', cost: COST.city, a: () => ({ t: 'build_city', v: pickBest(cSpots) }) });
    if (vSpots.length && coin('settle') < 0.95) wishes.push({ t: 'build_settlement', cost: COST.settlement, a: () => ({ t: 'build_settlement', v: pickBest(vSpots) }) });
    if (plan && (!vSpots.length || coin('road2') < 0.1) && coin('road') < 0.85) {
      wishes.push({ t: 'build_road', cost: COST.road, a: () => ({ t: 'build_road', e: plan.e }) });
    }
    if (st.devDeck.length && coin('dev') < 0.35) wishes.push({ t: 'buy_dev', cost: COST.dev, a: () => ({ t: 'buy_dev' }) });
    if (wishes.length > 1 && coin('muddle') < 0.25) wishes.push(wishes.shift());
    for (const w of wishes) if (E.canAfford(st, p, w.cost)) { const a = w.a(); return { a, why: Bots.describe(st, a) + '.' }; }

    const missingOf = (cost) => { let m = 0; for (const k in cost) m += Math.max(0, cost[k] - c.hand[k]); return m; };
    if (c.canTrade) {
      // a card or two short: swap the biggest spare pile at the bank (only when that finishes the job, or the hand is fat)
      const fat = c.handSize >= 8;
      if (mem.bank < (fat ? 3 : 2) && coin('bank') < 0.9) {
        const order = wishes.slice().sort((a, b) => missingOf(a.cost) - missingOf(b.cost));
        for (const w of order) {
          const missing = [];
          for (const k in w.cost) for (let j = c.hand[k]; j < w.cost[k]; j++) missing.push(k);
          if (!missing.length || st.bank[missing[0]] <= 0 || mem.gave[missing[0]]) continue;
          if (!fat && missing.length > 2 - mem.bank) continue;
          let give = null, pile = 0, sets = 0;
          for (const k of RES) {
            if (mem.got[k]) continue;
            const spare = c.hand[k] - (w.cost[k] || 0);
            sets += Math.floor(Math.max(0, spare) / c.ratio[k]);
            if (spare >= c.ratio[k] && spare > pile) { pile = spare; give = k; }
          }
          if (give && (fat || sets >= missing.length)) {
            const a = { t: 'bank_trade', give, get: missing[0] };
            return { a, why: Bots.describe(st, a) + '.' };
          }
        }
      }
      // one card short: ask a rival for a straight swap (once a turn at most)
      const hist = offerHistory(c);
      if (!hist.n && st.flags.offers < 20 && coin('offer') < 0.6) {
        for (const w of wishes) {
          if (missingOf(w.cost) !== 1) continue;
          let get = null;
          for (const k in w.cost) if (c.hand[k] < w.cost[k]) get = k;
          let give = null, pile = 0;
          for (const k of RES) { const spare = c.hand[k] - (w.cost[k] || 0); if (spare > pile && k !== get) { pile = spare; give = k; } }
          const who = c.rivals.filter((q) => c.sizes[q] > 0 && !nearWin(c, q));
          if (!get || !give || !who.length) continue;
          const a = { t: 'offer_trade', to: who[BH.randInt(box, who.length)], give: one(give), get: one(get) };
          return { a, why: Bots.describe(st, a) + '.' };
        }
      }
    }
    // cards: plays one now and then
    if (!st.flags.devPlayed && !mem.plays && coin('play') < 0.6) {
      const cards = E.playableCards(st, p);
      if (cards.length) {
        const card = cards[BH.randInt(box, cards.length)];
        const opts = E.playOptions(st, p, card);
        const a = Object.assign({ t: 'play', card }, opts[BH.randInt(box, opts.length)]);
        return { a, why: Bots.describe(st, a) + '.' };
      }
    }
    // impulse: a road with leftover cards
    if (plan && coin('impulse') < 0.5 && E.canAfford(st, p, COST.road)) return { a: { t: 'build_road', e: plan.e }, why: 'Build towards a new site.' };
    return end;
  }

  // ---------------------------------------------------------------- dispatch
  function decide(state, d, L, mem) {
    const c = makeCtx(state, d.player, L, mem);
    if (L.id === 'easy') return easyDecide(c, d);
    switch (d.type) {
      case 'setup_building': return setupBuilding(c, d);
      case 'setup_road': return setupRoad(c, d);
      case 'preroll': return preroll(c);
      case 'main': return mainPhase(c);
      default: return forced(c, d);
    }
  }

  function legal(state, a) {
    if (!a || typeof a !== 'object') return false;
    if (state.rng == null) {
      // a player's view: rivals' hands are hidden, so trade answers are checked on my side only
      const d = E.decision(state);
      if (d.type === 'trade_choose' && a.t === 'choose_trade') return Number.isInteger(a.pick) && a.pick >= -1 && a.pick < d.options.length;
      if (d.type === 'trade_response' && a.t === 'respond' && a.counter) {
        if (!a.counter.give || !a.counter.get || !shapeOk(a.counter.give, a.counter.get) || !holds(state.players[d.player].hand, a.counter.get)) return false;
        a = { t: 'respond', accept: false };
      }
    }
    const c = E.clone(state, false);
    c.log = null;
    try { E.apply(c, a); return true; } catch (err) {
      // on a player's view (no dice generator, the deck face down) only a rules refusal means illegal
      return !err.rule && state.rng == null;
    }
  }

  function fallback(state, d) {
    const tries = [];
    if (d.type === 'main') tries.push({ t: 'end_turn' });
    if (d.type === 'preroll') tries.push({ t: 'roll' });
    if (d.type === 'trade_response') tries.push({ t: 'respond', accept: false });
    if (d.type === 'trade_choose') tries.push({ t: 'choose_trade', pick: -1 });
    if (d.type === 'free_road') tries.push({ t: 'skip' });
    if (d.type === 'discard') tries.push({ t: 'discard', cards: E.sampleCards(state.players[d.player].hand, d.count, { rng: state.seq | 0 }) });
    for (const a of tries) if (legal(state, a)) return a;
    let list = [];
    try { list = E.actions(state); } catch (err) { list = []; }
    for (const a of list) if (a.t !== 'offer_trade' && legal(state, a)) return a;
    return list[0] || tries[0] || { t: 'end_turn' };
  }

  function levelFor(state, p, level) {
    if (level && PROFILE[level]) return level;
    const b = state.players[p] && state.players[p].bot;
    return b && PROFILE[b] ? b : 'hard';
  }

  function think(state, level, mem) {
    const d = E.decision(state);
    if (!d || d.type === 'over') return null;
    let r = null;
    try {
      r = decide(state, d, PROFILE[levelFor(state, d.player, level)], mem || getMem(state, d.player, false));
    } catch (err) {
      Bots.stats.errors++;
      Bots.stats.lastError = err;
      r = null;
    }
    if (!r || !legal(state, r.a)) {
      Bots.stats.fallbacks++;
      r = { a: fallback(state, d), why: '' };
    }
    return { d, a: r.a, why: r.why || '' };
  }

  // ---------------------------------------------------------------- public API
  Bots.decide = function (state, p) {
    const d = E.decision(state);
    if (!d || d.type === 'over') return null;
    const mem = getMem(state, d.player, true);
    const r = think(state, null, mem);
    if (!r) return null;
    note(mem, d, r.a, state);
    return r.a;
  };

  Bots.hint = function (state, p) {
    const d = E.decision(state);
    if (!d || d.type === 'over' || (p != null && d.player !== p)) return null;
    // the hint reads the same per-turn notes the player's own actions left (none for a human), but never adds to them
    const r = think(state, 'hard', null);
    if (!r) return null;
    const what = Bots.describe(state, r.a);
    const why = r.why || (what ? what + '.' : 'This is what the strongest bot would do.');
    return { action: r.a, why, text: why };
  };

  Bots.evaluateOffer = function (state, p, offer) {
    try {
      const c = makeCtx(state, p, PROFILE.hard, getMem(state, p, false));
      prepare(c);
      return offerVerdict(c, offer.from, offer.give || {}, offer.get || {});
    } catch (err) {
      return false;
    }
  };

  Bots.explain = function (state, level) {
    const d = E.decision(state);
    if (!d || d.type === 'over') return null;
    const c = makeCtx(state, d.player, PROFILE[levelFor(state, d.player, level)], getMem(state, d.player, false));
    prepare(c);
    return {
      player: d.player, hand: Object.assign({}, c.hand), R: c.R,
      goals: c.goals.map((g) => ({ key: g.key, a: g.a, cost: g.cost, value: +g.value.toFixed(1), eta: +g.eta.toFixed(1), prio: +g.prio.toFixed(1),
        trades: g.plan ? g.plan.trades.length : -1, score: g.plan ? +scoreGoal(c, g).toFixed(1) : null })),
      plans: plans(c).slice(0, 5).map((x) => ({ e: x.e, v: x.v, d: x.d, val: +x.val.toFixed(1) })),
      cards: cardCandidates(c).map((k) => ({ a: k.a, score: +k.score.toFixed(1) })),
    };
  };

  Bots.describe = function (state, a) {
    if (!a) return '';
    const st = state;
    const d = E.decision(st);
    const me = d ? d.player : st.cur;
    switch (a.t) {
      case 'place_building': return 'Found your settlement here';
      case 'place_road': return d && d.type === 'free_road' ? 'Lay a free road here' : 'Lay a road here';
      case 'roll': return 'Roll the dice';
      case 'play': {
        const nm = DEV[a.card] ? DEV[a.card].name : a.card;
        let s = 'Play ' + nm;
        if (a.card === 'year_of_plenty' && a.res) s += ' (' + a.res.map(lc).join(' and ') + ')';
        else if (a.card === 'monopoly' && a.res) s += ' on ' + lc(a.res);
        return s;
      }
      case 'discard': return 'Discard ' + E.listCards(a.cards);
      case 'move_robber': return 'Send the robber to the ' + hexText(st, a.hex);
      case 'steal': return 'Rob ' + pname(st, a.target);
      case 'respond':
        if (a.counter && d && d.from != null) return 'Counter-offer: your ' + E.listCards(a.counter.get) + ' for ' + pname(st, d.from) + '\'s ' + E.listCards(a.counter.give);
        return a.accept ? 'Accept the trade' : 'Decline the trade';
      case 'choose_trade': {
        if (a.pick == null || a.pick < 0 || !d || !d.options || !d.options[a.pick]) return 'Call the trade off';
        const o = d.options[a.pick];
        return 'Trade with ' + pname(st, o.player) + ': ' + E.listCards(o.give) + ' for ' + E.listCards(o.get);
      }
      case 'skip': return 'Pass';
      case 'build_road': return 'Build a road';
      case 'build_settlement': return 'Build a settlement';
      case 'build_city': return 'Upgrade a settlement to a city';
      case 'buy_dev': return 'Buy a development card';
      case 'bank_trade': return 'Trade ' + E.tradeRatio(st, me, a.give) + ' ' + lc(a.give) + ' to the bank for 1 ' + lc(a.get);
      case 'offer_trade': {
        const whom = a.to === 'all' ? 'everyone' : Array.isArray(a.to) ? listOr(st, a.to) : pname(st, a.to);
        return 'Offer ' + whom + ' ' + E.listCards(a.give) + ' for ' + E.listCards(a.get);
      }
      case 'end_turn': return 'End your turn';
      default: return String(a.t || '');
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
