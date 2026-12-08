/* Catan — computer opponents (easy / medium / hard) and the hint adviser.
 *
 *   BH.Bot.choose(state, level)        one legal action for whoever E.decision(state) is waiting on
 *   BH.Bot.advise(state)               { action, text } — what the hard bot would do, and why
 *   BH.Bot.describe(state, action)     short plain-English description of an action
 *   BH.Bot.evaluateOffer(state, p, o)  would player p (hard logic) accept { from, give, get }?
 *
 * The bots only read public information: the board, pieces, tracks, hand SIZES, guild-card COUNTS,
 * the supply and the dice. The two exceptions are decisions where the rules show a rival's cards to
 * the player (Guild Dues, Espionage).
 *
 * How the stronger levels think: every call lists the things worth buying ("goals": a city, a
 * settlement, a road towards a spot, a knight, a track level...), prices each in points (10 = one
 * victory point, production is valued by how many rolls are probably left), works out which are
 * affordable now, possibly after bank trades, and takes the best one after charging it for any
 * delay it causes to the plan it is saving for. Nothing is stored on the state; per-turn memory
 * (bank trades done, offers made) lives in a small module-level map.
 */
(function (root) {
  'use strict';
  const BH = root.BH;
  const E = BH.E;
  const Bot = (BH.Bot = {});
  const RES = BH.RES, GOODS = BH.GOODS, ALL = BH.ALL, TERRAIN = BH.TERRAIN, TRACKS = BH.TRACKS;
  const TRACK_IDS = BH.TRACK_IDS, COST = BH.COST, LIMITS = BH.LIMITS, CARDS = BH.CARDS, LABEL = BH.LABEL, PIPS = BH.PIPS;
  /* The island being played: the 19-hex one, the 30-hex one with five or six players, or the 44-hex
   * one with seven or eight. Every public
   * entry point below sets it from the state it is given (BH.topoFor), and everything inside works on
   * that one state (or copies of it), so the helpers can share it. */
  let topo = BH.topo();
  let NV = topo.verts.length;
  let NH = topo.hexes.length;
  function use(state) {
    const t = BH.topoFor(state);
    if (t !== topo) { topo = t; NV = t.verts.length; NH = t.hexes.length; }
  }
  const GOOD_TRACK = { paper: 'science', cloth: 'trade', coin: 'politics' };
  const IS_GOOD = { paper: true, cloth: true, coin: true };
  const MB_COST = { ore: 2, wheat: 1 };

  /* What separates the levels. `easy` has its own simple code further down; `medium` and `hard` share
   * the planner and differ in the switches and weights below (the weights were settled by self-play
   * with test/sim.js; most of them matter little, the switches matter a lot). */
  const PROFILE = {
    easy: { id: 'easy' },
    medium: {
      id: 'medium',
      noise: 0.22, // how much its valuations wobble from turn to turn
      plan: 0.6, // how heavily a purchase is charged for delaying what it is saving for
      maxSupply: 2, trackTrade: false, // bank trades per turn; never buys commodities from the supply
      offers: 0, offer2: 0, // never proposes a trade
      tradeMargin: 0.8, accept2: 0, refuseVp: 11, // how good an incoming offer must be; who is too close to winning
      deep: false, firstKnight: 0, reserve: 0, knightW: 1, // raids: one knight, activated when the fleet is 3 steps out
      smartCards: false, // plays the obvious progress cards only
      handCare: false, dump: 0, // ignores the discard limit
      kitW: 2, wallW: 0.5, pipW: 1, cardW: 1, perkW: 1, roadW: 1, cityW: 1, settlementW: 1, wasteW: 0,
    },
    hard: {
      id: 'hard',
      noise: 0,
      plan: 1,
      maxSupply: 6, trackTrade: true,
      offers: 2, offer2: 1, // up to two offers a turn, 2-for-1 when it has cards to burn
      tradeMargin: 1.2, accept2: 1, refuseVp: 10,
      deep: true, firstKnight: 1, reserve: 1, knightW: 0.8, // raids: models who gets pillaged and who wins the token
      smartCards: true,
      handCare: true, dump: 1,
      kitW: 5, wallW: 1.3, pipW: 1, cardW: 1.4, perkW: 1, roadW: 1, cityW: 1, settlementW: 1, wasteW: 0,
    },
  };
  Bot.PROFILE = PROFILE;
  Bot.stats = { fallbacks: 0, errors: 0, lastError: null };

  // ---------------------------------------------------------------- small helpers
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const other = (e, v) => (topo.edges[e].a === v ? topo.edges[e].b : topo.edges[e].a);
  const lc = (k) => LABEL[k].toLowerCase();
  const pname = (state, q) => state.players[q].name;
  const count = (o) => { let n = 0; for (const k in o) n += o[k]; return n; };
  const one = (k, n) => { const o = {}; o[k] = n == null ? 1 : n; return o; };

  function hash01(a, b, c) {
    let t = (a ^ Math.imul(b + 1, 0x9e3779b1) ^ Math.imul(c + 1, 40503)) | 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  // The seeded noise below is keyed on goal and action names. Hash the names these keys had before the
  // vocabulary change, so a given seed still plays out exactly as it did (the sim and replays stay comparable).
  const HASH_AS = {
    city: 'town', settlement: 'village', build_city: 'build_town', build_settlement: 'build_village',
    keepwheat: 'keepgrain', 'improve:science': 'improve:lore', 'improve:politics': 'improve:rule',
  };
  function strHash(s) { s = HASH_AS[s] || s; let h = 7; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return h; }

  function distanceOk(st, v) {
    if (st.buildings[v]) return false;
    const adj = topo.verts[v].adj;
    for (let i = 0; i < adj.length; i++) if (st.buildings[adj[i]]) return false;
    return true;
  }
  function touchesRoadOf(st, v, p) {
    const es = topo.verts[v].edges;
    for (let i = 0; i < es.length; i++) if (st.roads[es[i]] === p) return true;
    return false;
  }

  // ---------------------------------------------------------------- per-turn memory
  const MEM = new Map();
  function getMem(state, p, create) {
    const k = state.seed + ':' + state.turn + ':' + p;
    let m = MEM.get(k);
    if (m && state.seq < m.seq) { MEM.delete(k); m = null; } // the game went back in time: a restart or an undo
    if (!m) {
      m = { supply: 0, got: {}, gave: {}, tries: {}, asked: {}, nOffers: 0, acts: 0, plays: 0, seq: state.seq };
      if (create) {
        MEM.set(k, m);
        if (MEM.size > 40) MEM.delete(MEM.keys().next().value);
      }
    }
    return m;
  }
  /* A server that handles each move in a fresh process has no MEM between moves: it carries the
   * current turn's notes itself with these two. */
  Bot.saveMem = function (state, p) {
    const m = MEM.get(state.seed + ':' + state.turn + ':' + p);
    return m ? JSON.parse(JSON.stringify(m)) : null;
  };
  Bot.loadMem = function (state, p, m) {
    if (!m || typeof m !== 'object') return;
    const c = JSON.parse(JSON.stringify(m));
    if (c.supply == null && c.bank != null) { c.supply = c.bank; delete c.bank; } // notes taken before the bank became the supply
    MEM.set(state.seed + ':' + state.turn + ':' + p, c);
  };

  function note(mem, d, a, state) {
    mem.seq = state.seq;
    if (!a || d.type !== 'main') return;
    mem.acts++;
    if (a.t === 'supply_trade') { mem.supply++; mem.got[a.get] = 1; mem.gave[a.give] = 1; }
    if (a.t === 'play') mem.plays++;
    if (a.t === 'offer_trade') {
      mem.nOffers++;
      mem.asked[a.to] = (mem.asked[a.to] || 0) + 1;
      for (const w in a.get) mem.tries[a.to + ':' + w] = (mem.tries[a.to + ':' + w] || 0) + 1;
    }
  }

  // ---------------------------------------------------------------- reading the position
  /* Expected cards per roll for every player. A tile under the robber counts at `robberFactor`. */
  function production(state, robberFactor) {
    const rate = state.players.map(() => E.emptyHand());
    const nums = state.players.map(() => ({}));
    for (let v = 0; v < NV; v++) {
      const b = state.buildings[v];
      if (!b) continue;
      const hs = topo.verts[v].hexes;
      for (let i = 0; i < hs.length; i++) {
        const hx = state.hexes[hs[i]];
        if (!hx.num) continue;
        const T = TERRAIN[hx.terrain];
        let r = PIPS[hx.num] / 36;
        if (hs[i] === state.robber) r *= robberFactor; else nums[b.p][hx.num] = true;
        if (b.type === 'settlement') rate[b.p][T.res] += r;
        else if (T.goods) { rate[b.p][T.res] += r; rate[b.p][T.goods] += r; }
        else rate[b.p][T.res] += 2 * r;
      }
    }
    return { rate, nums };
  }

  // PSOON[k]: the chance the barbarian ship moves at least k more steps in one round of the table
  // (one roll per player, each a ship with odds 1/2): four players below, other tables worked out on demand
  const PSOON = [1, 0.9375, 0.6875, 0.3125, 0.0625, 0, 0, 0, 0];
  const PSOON_BY = { 4: PSOON };
  function psoonFor(n) {
    if (PSOON_BY[n]) return PSOON_BY[n];
    const out = [];
    for (let k = 0; k <= 8; k++) {
      let s = 0;
      for (let j = k; j <= n; j++) { let c = 1; for (let i = 0; i < j; i++) c = (c * (n - i)) / (i + 1); s += c / Math.pow(2, n); }
      out.push(s);
    }
    return (PSOON_BY[n] = out);
  }
  const BASE_W = { wood: 1.0, brick: 1.0, wool: 0.9, wheat: 1.15, ore: 1.15 };
  const GOODS_W = { paper: 1.3, cloth: 1.1, coin: 1.0 };

  function makeCtx(state, p, L, mem) {
    const P = state.players.length;
    const c = { state, p, L, mem, pl: state.players[p], hand: state.players[p].hand };
    c.box = { rng: (state.seed ^ Math.imul(state.turn + 1, 2654435761) ^ Math.imul(state.seq + 1, 97) ^ Math.imul(p + 1, 7919)) | 0 };
    c.P = Math.max(4, P); // rolls in a round of the table, as the bots have always counted it for three or four
    // my own action phase: as player 1, or as player 2 in a game of five or more
    c.myTurn = state.phase === 'main' && E.actor(state) === p && !state.pending.length;
    c.paired = state.p2 != null && state.p2 === p; // player 2: no roll before, no trading with other players
    c.sizes = []; c.vp = []; c.rivals = [];
    for (let q = 0; q < P; q++) { c.sizes.push(E.handSize(state, q)); c.vp.push(E.vp(state, q)); if (q !== p) c.rivals.push(q); }
    c.handSize = c.sizes[p];
    c.myVp = c.vp[p];
    c.maxVp = Math.max.apply(null, c.vp);
    c.avgVp = c.vp.reduce((a, b) => a + b, 0) / P;
    c.R = clamp((state.target - c.maxVp) * 10, 10, 100); // rolls the game probably still has in it
    c.pipV = c.R * 0.061 * (L.pipW || 1); // points for one pip (1/36 card per roll) of production
    c.threat = c.vp.map((v, q) => (q === p ? 0 : 0.6 + 0.22 * Math.max(0, v - c.avgVp + 1) + (v >= state.target - 3 ? 1.2 : 0) + (v >= state.target - 1 ? 2 : 0)));
    c.prod = production(state, 0.5);
    c.totalOf = c.prod.rate.map((r) => { let n = 0; for (const k of ALL) n += r[k]; return n; });
    let pn = 0;
    for (let n = 2; n <= 12; n++) if (n !== 7 && !c.prod.nums[p][n]) pn += PIPS[n] / 36;
    c.pNothing = pn;
    c.rate = {}; c.totalRate = 0; // my income per round of the table (one roll per player)
    const alm = c.pl.tracks.science >= 3 ? c.P * pn * 0.4 : 0;
    for (const k of ALL) {
      c.rate[k] = c.P * c.prod.rate[p][k] + (IS_GOOD[k] ? 0 : alm);
      if (!IS_GOOD[k]) c.totalRate += c.rate[k];
    }
    c.ratio = {};
    for (const k of ALL) c.ratio[k] = E.tradeRatio(state, p, k);
    c.regain = {}; // rounds it takes to replace one card of each kind
    for (const k of ALL) c.regain[k] = c.rate[k] >= 0.12 ? Math.min(6, 1 / c.rate[k]) : Math.min(6, 3.5 / Math.max(0.5, c.totalRate));
    c.pieces = E.pieces(state, p);
    c.limit = E.discardLimit(state, p);
    c.fleetLeft = BH.FLEET_STEPS - state.fleet;
    c.S = 0;
    c.cities = state.players.map(() => 0);
    c.sackable = state.players.map(() => false);
    c.mine = []; c.myCities = [];
    for (let v = 0; v < NV; v++) {
      const b = state.buildings[v];
      if (!b) continue;
      if (b.p === p) c.mine.push(v);
      if (b.type === 'city') {
        c.S++; c.cities[b.p]++;
        if (!b.hall) c.sackable[b.p] = true;
        if (b.p === p) c.myCities.push(v);
      }
    }
    c.g = state.players.map(() => ({ act: 0, tot: 0, n: 0, inactive: [], all: [] }));
    for (let v = 0; v < NV; v++) {
      const g = state.knights[v];
      if (!g) continue;
      const o = c.g[g.p];
      o.tot += g.rank; o.n++; o.all.push(v);
      if (g.active) o.act += g.rank; else o.inactive.push(v);
    }
    c.actArr = c.g.map((o) => o.act);
    c.totArr = c.g.map((o) => o.tot);
    c.halfArr = c.g.map((o) => Math.ceil(o.tot / 2));
    c.psoon = psoonFor(c.P);
    c.pEff = Math.min(1, (c.psoon[c.fleetLeft] || 0) + (c.fleetLeft <= 5 ? 0.1 : c.g[p].act === 0 ? 0.08 : 0.02));
    c.vport = {};
    for (const port of state.ports) { const e = topo.edges[port.edge]; c.vport[e.a] = port.type; c.vport[e.b] = port.type; }
    c.myPorts = E.ports(state, p);
    // how much I want each kind of card on a tile: things I do not produce yet are worth more
    c.w = {};
    for (const k of RES) c.w[k] = BASE_W[k] * (1 + 0.7 * Math.max(0, 1 - (c.prod.rate[p][k] * 36) / 5));
    for (const k of GOODS) {
      const lvl = c.pl.tracks[GOOD_TRACK[k]];
      c.w[k] = lvl >= 5 ? 0.45 : GOODS_W[k] * (1 + 0.5 * Math.max(0, 1 - (c.prod.rate[p][k] * 36) / 4));
    }
    // victory point tokens are a limited supply: once they are gone an outright defence earns nothing
    let tokensOut = 0;
    for (const q of state.players) tokensOut += q.tokens || 0;
    c.tokensLeft = E.defenderTokens(state) - tokensOut;
    c.tokenV = c.tokensLeft <= 0 ? 0 : c.myVp + 1 >= state.target ? 40 : 10;
    // what losing my cheapest sackable city would cost
    let loss = 0;
    if (c.sackable[p]) {
      let low = Infinity;
      for (const v of c.myCities) {
        const b = state.buildings[v];
        if (b.hall) continue;
        const x = spotPips(c, v, 'upgrade') * c.pipV + (b.wall ? 3 : 0);
        if (x < low) low = x;
      }
      loss = 10 + low + (c.myCities.length === 1 ? 12 : 0);
    }
    c.cityLoss = loss;
    return c;
  }

  function hexStakes(c) {
    if (c.stakes) return c.stakes;
    const st = c.state, s = [];
    for (let h = 0; h < NH; h++) {
      const arr = st.players.map(() => 0);
      for (const v of topo.hexes[h].v) { const b = st.buildings[v]; if (b) arr[b.p] += b.type === 'city' ? 2 : 1; }
      s.push(arr);
    }
    return (c.stakes = s);
  }

  /* Weighted pips of a crossing. kind: 'settlement', 'city', or 'upgrade' (city minus settlement). */
  function spotPips(c, v, kind) {
    let s = 0;
    const hs = topo.verts[v].hexes;
    for (let i = 0; i < hs.length; i++) {
      const hx = c.state.hexes[hs[i]];
      if (!hx.num) continue;
      const pp = PIPS[hx.num];
      const T = TERRAIN[hx.terrain];
      const wr = c.w[T.res];
      if (kind === 'settlement') s += pp * wr;
      else {
        const extra = T.goods ? c.w[T.goods] : wr;
        s += pp * (kind === 'city' ? wr + extra : extra);
      }
    }
    return s;
  }
  function portBonus(c, v) {
    const t = c.vport[v];
    if (!t || c.myPorts[t]) return 0;
    if (t === 'any') return 2;
    return 1 + Math.min(3, c.prod.rate[c.p][t] * 36 * 0.4);
  }
  const settlementWorth = (c, v) => 10 + (spotPips(c, v, 'settlement') + portBonus(c, v)) * c.pipV;

  function winBonus(c, vpGain) {
    return E.actor(c.state) === c.p && c.state.phase !== 'setup' && c.myVp + vpGain >= c.state.target ? 1000 : 0;
  }

  // ---------------------------------------------------------------- raids and knights
  /* Points for me if a raid resolved with my active strength x and rivals contributing `contrib`. */
  function raidOutcome(c, x, contrib, S) {
    let D = x, maxO = 0, minCan = Infinity;
    for (const q of c.rivals) {
      const k = contrib[q];
      D += k;
      if (k > maxO) maxO = k;
      if (c.sackable[q] && k < minCan) minCan = k;
    }
    if (D >= S) {
      if (x > maxO) return c.tokenV;
      if (x === maxO && x > 0) return 4.5;
      return 0;
    }
    if (!c.sackable[c.p]) return 0;
    if (x <= minCan) return -c.cityLoss;
    return 3;
  }

  /* How many inactive knights to activate now (strongest first). */
  function activationPlan(c, pEff) {
    const me = c.g[c.p];
    if (!me.inactive.length) return null;
    const st = c.state;
    const inact = me.inactive.slice().sort((a, b) => st.knights[b].rank - st.knights[a].rank);
    if (!c.L.deep) {
      if (c.fleetLeft > 3) return null;
      return { n: inact.length, per: me.act === 0 ? 40 : 14, v: inact[0] };
    }
    const S = c.S + (c.fleetLeft >= 4 ? 1 : 0);
    const ev = (x) => 0.5 * raidOutcome(c, x, c.actArr, S) + 0.5 * raidOutcome(c, x, c.totArr, S);
    const base = ev(me.act);
    let best = null, x = me.act;
    for (let n = 1; n <= inact.length; n++) {
      x += st.knights[inact[n - 1]].rank;
      const gain = pEff * (ev(x) - base);
      const net = gain - n * 1.5;
      if (net > (best ? best.net : 0)) best = { n, per: gain / n, net, v: inact[0] };
    }
    return best;
  }

  /* Long-run worth of one more point of knight strength (dn = 1 if it also means one more knight to feed). */
  function knightStepValue(c, dx, dn) {
    const me = c.g[c.p];
    const Nr = Math.max(0.6, c.R / 14) * 0.75;
    const SL = c.S + 1;
    const V = (X, n) => Nr * (0.55 * raidOutcome(c, X, c.totArr, SL) + 0.45 * raidOutcome(c, X, c.halfArr, SL) - n * 1.8);
    const v0 = V(me.tot, me.n);
    const d1 = V(me.tot + dx, me.n + dn) - v0;
    const d2 = V(me.tot + 2 * dx, me.n + 2 * dn) - v0;
    const val = Math.min(60, Math.max(d1, 0.45 * d2));
    if (c.L.firstKnight && me.n === 0 && dn === 1 && c.sackable[c.p]) return val; // nothing matters more than a first knight
    const u = c.fleetLeft <= 2 ? 1 : c.fleetLeft <= 4 ? 0.85 : 0.65;
    return val * u * c.L.knightW;
  }

  function knightSpotScore(c, v) {
    const st = c.state, p = c.p;
    let s = 0;
    const free = distanceOk(st, v);
    if (free && touchesRoadOf(st, v, p)) s -= 6 + spotPips(c, v, 'settlement'); // keep my own settlement sites clear
    let rival = false;
    for (const e of topo.verts[v].edges) { const o = st.roads[e]; if (o != null && o !== p) rival = true; }
    if (rival) s += 2.5 + (free ? 2 : 0); // stands in a rival's way
    const stakes = hexStakes(c);
    for (const h of topo.verts[v].hexes) { const hx = st.hexes[h]; if (hx.num) s += 0.12 * PIPS[hx.num] * stakes[h][p]; }
    if (c.roadTarget === v) s -= 10;
    return s;
  }
  function bestKnightSpot(c, spots) {
    let bv = -1, bs = -Infinity;
    for (const v of spots) { const s = knightSpotScore(c, v); if (s > bs) { bs = s; bv = v; } }
    return bv;
  }

  // ---------------------------------------------------------------- roads
  /* Nearest worthwhile settlement site my roads could reach: { e: first road to lay, v, d, val }. */
  function roadPlan(c) {
    const st = c.state, p = c.p;
    const dist = new Array(NV).fill(99), first = new Array(NV).fill(-1);
    const q = [];
    for (let v = 0; v < NV; v++) {
      const b = st.buildings[v], g = st.knights[v];
      let ok;
      if (b) ok = b.p === p; else if (g && g.p !== p) ok = false; else ok = touchesRoadOf(st, v, p);
      if (ok) { dist[v] = 0; q.push(v); }
    }
    for (let i = 0; i < q.length; i++) {
      const u = q[i];
      if (dist[u] >= 3) continue;
      for (const e of topo.verts[u].edges) {
        if (st.roads[e] != null) continue;
        const w = other(e, u);
        if (dist[w] <= dist[u] + 1) continue;
        dist[w] = dist[u] + 1;
        first[w] = dist[u] === 0 ? e : first[u];
        const b = st.buildings[w], g = st.knights[w];
        if ((b && b.p !== p) || (g && g.p !== p)) continue;
        q.push(w);
      }
    }
    let best = null;
    for (let v = 0; v < NV; v++) {
      const d = dist[v];
      if (d < 1 || d > 3 || st.knights[v] || !distanceOk(st, v)) continue;
      let val = settlementWorth(c, v);
      for (const e of topo.verts[v].edges) { const o = st.roads[e]; if (o != null && o !== p) { val *= 0.75; break; } }
      const score = val / (1 + 0.5 * d);
      if (!best || score > best.score) best = { e: first[v], v, d, val, score };
    }
    return best;
  }

  function longestRoute(c, spots) {
    const st = c.state, p = c.p;
    const lens = st.roadLen && st.roadLen.length ? st.roadLen : [];
    const mine = lens[p] || 0;
    let rivalMax = 0;
    for (const q of c.rivals) rivalMax = Math.max(rivalMax, lens[q] || 0);
    let value, need;
    if (st.longestRoute === p) {
      const lead = mine - rivalMax;
      if (lead <= 0) value = 12; else if (lead === 1) value = 5; else return null;
      need = mine + 1;
    } else {
      need = Math.max(5, rivalMax + 1);
      const gap = need - mine;
      if (gap > c.pieces.roads) return null;
      if (gap <= 1) value = 20 + winBonus(c, 2);
      else if (gap === 2) value = 7;
      else if (gap === 3 && mine >= 2) value = 3;
      else return null;
    }
    let best = -1, bl = mine;
    for (const e of spots) {
      st.roads[e] = p;
      let len;
      try { len = E.roadLength(st, p); } finally { st.roads[e] = null; }
      if (len > bl) { bl = len; best = e; }
    }
    if (best < 0) return null;
    return { e: best, value, takes: st.longestRoute !== p && bl >= need };
  }

  // ---------------------------------------------------------------- city improvement tracks
  const CARD_PTS = { science: 5.5, trade: 5.5, politics: 4 };
  function trackValue(c, t, next) {
    const st = c.state, p = c.p;
    let v = c.R * (next === 1 ? 2 / 36 : 1 / 36) * CARD_PTS[t] * c.L.cardW;
    if (next === 3) {
      if (t === 'science') v += c.pNothing * c.R * 1.9 * c.L.perkW;
      else if (t === 'trade') v += 5 + (c.prod.rate[p].paper + c.prod.rate[p].cloth + c.prod.rate[p].coin) * c.R * 0.6;
      else v += 3 + (c.g[p].n >= 2 ? 4 : 0);
    }
    const hall = st.halls[t];
    let rivalTop = 0;
    for (const q of c.rivals) rivalTop = Math.max(rivalTop, st.players[q].tracks[t]);
    if (next === 4) {
      if (!hall) v += 23 + winBonus(c, 2);
      else if (hall.p !== p) v += 2;
    } else if (next === 5) {
      if (hall && hall.p !== p) v += 27 + winBonus(c, 2);
      else if (hall && hall.p === p) v += 5 + (rivalTop >= 4 ? 12 : 0);
    } else if (!hall) {
      v += rivalTop >= 3 ? 1 : 2.5;
    }
    return v;
  }

  // ---------------------------------------------------------------- goals
  function genGoals(c) {
    const st = c.state, p = c.p, goals = [];
    const cards = c.myTurn ? c.pl.cards : [];

    // cities
    const tSpots = E.citySpots(st, p);
    if (tSpots.length) {
      let bv = -1, bs = -1;
      for (const v of tSpots) { const s = spotPips(c, v, 'upgrade'); if (s > bs) { bs = s; bv = v; } }
      const ruin = st.buildings[bv].ruin;
      const value = (10 + bs * c.pipV) * c.L.cityW + (c.cities[p] === 0 ? 14 : 0) + winBonus(c, 1);
      const why = ruin ? 'Rebuild your pillaged city: it is a point back and restores its double production.'
        : 'Upgrade this settlement to a city: it is worth another point and doubles what the intersection produces' + (c.cities[p] === 0 ? ', and you need a city to make city improvements.' : '.');
      goals.push({ kind: 'city', key: 'city', cost: COST.city, value, a: { t: 'build_city', v: bv }, why });
      if (cards.includes('medicine')) {
        goals.push({ kind: 'city', key: 'city', cost: MB_COST, value: value + 1, a: { t: 'play', card: 'medicine', v: bv }, why: 'Play Medicine: a city for only 2 ore and 1 wheat.' });
      }
    }

    // settlements
    const vSpots = c.pieces.settlements > 0 ? E.settlementSpots(st, p) : [];
    if (vSpots.length) {
      let bv = -1, bs = -1;
      for (const v of vSpots) { const s = settlementWorth(c, v); if (s > bs) { bs = s; bv = v; } }
      goals.push({ kind: 'settlement', key: 'settlement', cost: COST.settlement, value: bs * c.L.settlementW + winBonus(c, 1), a: { t: 'build_settlement', v: bv },
        why: 'Found a settlement here: a point and more income' + (c.vport[bv] ? ', plus a port.' : '.') });
    }

    // roads
    c.roadGoal = null; c.roadTarget = -1;
    if (c.pieces.roads > 0) {
      const rSpots = E.roadSpots(st, p);
      if (rSpots.length) {
        const per = {}, whyOf = {};
        const plan = roadPlan(c);
        if (plan) {
          let v = (c.L.roadW * plan.val * 2) / (2 * plan.d + 4);
          if (vSpots.length) v *= 0.3;
          if (c.pieces.settlements <= 0) v *= tSpots.length ? 0.4 : 0.05;
          per[plan.e] = v;
          whyOf[plan.e] = 'Lay a road towards a good settlement site' + (plan.d > 1 ? ' (' + plan.d + ' roads away).' : '.');
          c.roadTarget = plan.v;
        }
        const gr = longestRoute(c, rSpots);
        if (gr) {
          per[gr.e] = (per[gr.e] || 0) + gr.value;
          whyOf[gr.e] = st.longestRoute === p ? 'Lengthen your route: a rival is close to taking the Longest Route from you.'
            : gr.takes ? 'This road gives you the Longest Route, worth 2 points.' : 'Lengthen your route towards the Longest Route (2 points).';
        }
        let be = -1, bv = 0;
        for (const e in per) if (per[e] > bv) { bv = per[e]; be = +e; }
        if (be >= 0) {
          c.roadGoal = { kind: 'road', key: 'road', cost: COST.road, value: bv, a: { t: 'build_road', e: be }, why: whyOf[be] };
          goals.push(c.roadGoal);
        }
      }
    }

    // knights
    const me = c.g[p];
    const act = activationPlan(c, c.pEff);
    c.actPlan = act;
    // cards kept back for defence: a first Basic and the wheat to activate knights before the raid
    c.reserve = {}; c.reserveW = {};
    if (c.L.reserve && c.sackable[p]) {
      if (me.n === 0) {
        if (c.pieces.knights[1] > 0) {
          const w = c.L.reserve * Math.min(40, 0.7 * c.cityLoss);
          c.reserve = { wool: 1, ore: 1, wheat: 1 };
          c.reserveW = { wool: w, ore: w, wheat: w };
        }
      } else if (me.inactive.length) {
        const full = activationPlan(c, 1);
        const n = !full ? 0 : c.fleetLeft <= 5 ? Math.min(2, full.n) : me.act === 0 ? 1 : 0;
        if (n > 0) {
          c.reserve.wheat = n;
          c.reserveW.wheat = c.L.reserve * Math.min(45, full.per * Math.max(c.psoon[c.fleetLeft] || 0, 0.25));
        }
      }
    }
    c.needWheat = Math.max(act ? Math.min(2, act.n) : 0, c.reserve.wheat || 0);
    if (act) {
      const rank = BH.RANK[st.knights[act.v].rank];
      goals.push({ kind: 'activate', key: 'activate', cost: COST.activate, value: act.per, a: { t: 'activate', v: act.v }, why: activateWhy(c, rank) });
    }
    if (c.pieces.knights[1] > 0) {
      const spots = E.recruitSpots(st, p);
      if (spots.length) {
        let value;
        if (c.L.deep) value = knightStepValue(c, 1, 1);
        else if (me.n === 0) value = c.fleetLeft <= 5 ? 36 : 20;
        else if (me.n === 1) value = 7 + (st.lastRaid && st.lastRaid.razed.indexOf(p) >= 0 ? 16 : 0);
        else value = 3;
        if (value > 0) {
          goals.push({ kind: 'recruit', key: 'recruit', cost: COST.recruit, value, a: { t: 'recruit', v: bestKnightSpot(c, spots) },
            why: me.n === 0 ? 'Recruit a basic knight: with no knights your city is first in line when the barbarians attack.'
              : 'Recruit another knight: more strength keeps your cities safe' + (c.tokenV > 0 ? ' and can win you the victory point token.' : '.') });
        }
      }
    }
    const prom = E.promotable(st, p);
    if (prom.length) {
      let bv = prom[0];
      for (const v of prom) { const g = st.knights[v], b = st.knights[bv]; if ((g.active ? 10 : 0) + g.rank > (b.active ? 10 : 0) + b.rank) bv = v; }
      let value = c.L.deep ? knightStepValue(c, 1, 0) : 6;
      if (c.L.deep && st.knights[bv].active) {
        const S = c.S + (c.fleetLeft >= 4 ? 1 : 0);
        const ev = (x) => 0.5 * raidOutcome(c, x, c.actArr, S) + 0.5 * raidOutcome(c, x, c.totArr, S);
        value += Math.max(0, c.pEff * (ev(me.act + 1) - ev(me.act)) * 0.5);
      }
      if (value > 0) {
        goals.push({ kind: 'promote', key: 'promote', cost: COST.promote, value, a: { t: 'promote', v: bv },
          why: 'Promote your ' + BH.RANK[st.knights[bv].rank] + ': one more point of strength without another knight to feed.' });
      }
    }

    // city walls
    const wSpots = E.wallSpots(st, p);
    if (wSpots.length) {
      let bv = -1, bs = -Infinity;
      for (const v of wSpots) { const s = (st.buildings[v].hall ? 100 : 0) + spotPips(c, v, 'upgrade'); if (s > bs) { bs = s; bv = v; } }
      // a city wall saves the cards a 7 would otherwise take: more income and a longer game make it worth more
      const nWalls = LIMITS.walls - c.pieces.walls;
      const safe = st.buildings[bv].hall || me.act > 0 ? 1 : 0.6;
      const value = c.L.wallW * ((c.R / 100) * 12 * Math.min(1.5, c.totalRate / 3.5) * [1, 0.45, 0.2][Math.min(2, nWalls)] * safe + (c.handSize > c.limit ? 4 : 0));
      const why = 'Put up a city wall: you may hold 2 more cards before a 7 makes you discard.';
      goals.push({ kind: 'wall', key: 'wall', cost: COST.wall, value, a: { t: 'build_wall', v: bv }, why });
      if (cards.includes('engineering')) goals.push({ kind: 'wall', key: 'wall', cost: {}, value: value + 1.5, a: { t: 'play', card: 'engineering', v: bv }, why: 'Play Engineering for a free city wall.' });
    }

    // city improvement tracks
    if (c.cities[p] > 0) {
      for (const t of TRACK_IDS) {
        const info = E.improveInfo(st, p, t, 0);
        if (info.level >= 5) continue;
        if (info.hall && !(info.spots && info.spots.length)) continue;
        const good = TRACKS[t].goods;
        const value = trackValue(c, t, info.next);
        const lvlName = TRACKS[t].levels[info.next - 1];
        let why = 'Build the ' + lvlName + ' (' + TRACKS[t].name + ' ' + info.next + ')';
        if (info.hall === 'claim') why += ': it claims the Metropolis of ' + TRACKS[t].name + ', worth 2 points.';
        else if (info.hall === 'seize') why += ': it seizes the Metropolis of ' + TRACKS[t].name + ' (2 points) from ' + pname(st, st.halls[t].p) + '.';
        else if (info.next === 3) why += ': ' + TRACKS[t].perk;
        else why += ': better odds of drawing ' + TRACKS[t].name + ' cards.';
        goals.push({ kind: 'improve', key: 'improve:' + t, track: t, cost: one(good, info.cost), value, a: { t: 'improve', track: t }, why });
        if (cards.includes('crane')) {
          goals.push({ kind: 'improve', key: 'improve:' + t, track: t, cost: info.cost > 1 ? one(good, info.cost - 1) : {}, value: value + 0.5,
            a: { t: 'play', card: 'crane', track: t }, why: 'Play Crane to ' + why.charAt(0).toLowerCase() + why.slice(1) });
        }
      }
    }
    return goals;
  }

  function activateWhy(c, rank) {
    const me = c.g[c.p];
    const left = c.fleetLeft;
    let s = 'Activate your ' + rank + ': the fleet is ' + left + ' step' + (left === 1 ? '' : 's') + ' away';
    if (me.act === 0 && c.sackable[c.p]) s += ' and with no knight on duty your city would be among the first pillaged.';
    else s += ' and more active strength keeps your cities safe' + (c.tokenV > 0 ? ' and can win the victory point token.' : '.');
    return s;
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

  function goodsUseful(c, k) {
    return c.pl.tracks[GOOD_TRACK[k]] < 5 && c.cities[c.p] > 0;
  }

  /* The cards held back for defence, as far as goal g is concerned (a knight goal may use its own share). */
  function reserveFor(c, g) {
    const own = g && (g.kind === 'recruit' || g.kind === 'activate');
    const r = {};
    for (const k in c.reserve) { const n = c.reserve[k] - (own ? g.cost[k] || 0 : 0); if (n > 0) r[k] = n; }
    return r;
  }

  /* Reserved cards that are important enough never to be traded away. */
  function hardKeep(c, g) {
    const r = reserveFor(c, g);
    for (const k in r) if (!(c.reserveW[k] >= 8)) delete r[k];
    return r;
  }

  /* Bank trades that would complete `cost` right now without touching `keep`: { trades, waste } or null. */
  function bankPlan(c, cost, keep) {
    const st = c.state, hand = c.hand, mem = c.mem;
    const missing = [];
    for (const k in cost) for (let i = hand[k]; i < cost[k]; i++) missing.push(k);
    if (!missing.length) return { trades: [], waste: 0 };
    if (missing.length > c.L.maxSupply - mem.supply) return null;
    const needN = {};
    for (const k of missing) needN[k] = (needN[k] || 0) + 1;
    for (const k in needN) if (st.supply[k] < needN[k] || mem.gave[k]) return null;
    const sets = [];
    for (const k of ALL) {
      if (mem.got[k]) continue;
      const r = c.ratio[k];
      let s = hand[k] - (cost[k] || 0) - ((keep && keep[k]) || 0);
      if (s < r) continue;
      const per = IS_GOOD[k] ? (goodsUseful(c, k) ? 4.5 : 0.8) : 0.8 + c.L.wasteW * Math.min(3, c.regain[k]);
      let extra = 0;
      while (s >= r) { sets.push({ k, waste: r * per + extra }); s -= r; extra += 0.3; }
    }
    if (sets.length < missing.length) return null;
    sets.sort((a, b) => a.waste - b.waste);
    const trades = [];
    let waste = 0;
    for (let i = 0; i < missing.length; i++) {
      trades.push({ t: 'supply_trade', give: sets[i].k, get: missing[i] });
      waste += sets[i].waste;
    }
    return { trades, waste };
  }

  function rankGoals(c, goals) {
    const L = c.L, st = c.state;
    for (const g of goals) {
      if (L.noise) g.value *= 1 + L.noise * (2 * hash01(st.seed, st.turn * 8 + c.p, strHash(g.key)) - 1);
      g.miss = 0;
      for (const k in g.cost) g.miss += Math.max(0, g.cost[k] - c.hand[k]);
      if (g.miss === 0) g.plan = { trades: [], waste: 0 };
      else if (!c.myTurn || (g.kind === 'improve' && !L.trackTrade)) g.plan = null;
      else g.plan = bankPlan(c, g.cost, hardKeep(c, g));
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
    return Math.min(G.value, 400) * Math.min(0.85, ((d * c.P) / c.R) * 1.5);
  }

  function scoreGoal(c, g) {
    const after = {};
    for (const k of ALL) after[k] = c.hand[k];
    let nUse = 0;
    for (const k in g.cost) { after[k] -= g.cost[k]; nUse += g.cost[k]; }
    for (const tr of g.plan.trades) { after[tr.give] -= c.ratio[tr.give]; after[tr.get] += 1; }
    let s = g.value - 0.8 * Math.min(nUse, 5) - g.plan.waste;
    if (c.L.reserve && g.value < 500) {
      const keep = reserveFor(c, g);
      for (const k in keep) {
        const dip = Math.max(0, keep[k] - after[k]) - Math.max(0, keep[k] - c.hand[k]);
        if (dip > 0) s -= c.reserveW[k] * dip;
      }
    }
    const w = c.L.plan;
    if (c.F1 && c.F1.key !== g.key) s -= w * delayPenalty(c, c.F1, after);
    if (c.F2 && c.F2.key !== g.key) s -= w * 0.45 * delayPenalty(c, c.F2, after);
    return s;
  }

  /* A hair of seeded noise, so that ties between rivals are never settled by who sits in the lower seat. */
  const jitter = (c) => 0.01 * BH.rand(c.box);

  /* Worth of holding the i-th copy of card k, given what I am saving for. */
  function copyValue(c, k, i) {
    const n1 = (c.F1 && c.F1.cost[k]) || 0;
    if (i <= n1) return 5;
    const n2 = (c.F2 && c.F2.cost[k]) || 0;
    let base = i <= n1 + n2 ? 3 : 0.4 + 2.4 / c.ratio[k];
    if (IS_GOOD[k]) {
      if (goodsUseful(c, k)) {
        const next = c.pl.tracks[GOOD_TRACK[k]] + 1;
        if (i <= next) base = Math.max(base, 4.5);
        else if (i <= 2 * next + 1) base = Math.max(base, 2.6);
      }
    } else if (k === 'wheat' && c.needWheat && i <= n1 + c.needWheat) base = Math.max(base, 4.5);
    else if (c.reserve && c.reserve[k] && c.reserveW[k] >= 8 && i <= n1 + c.reserve[k]) base = Math.max(base, 4.5);
    return base;
  }

  /* The `n` cards of `hand` I would miss least (as { kind: count }). */
  function leastUseful(c, hand, n) {
    const h = Object.assign({}, hand), out = {};
    for (let i = 0; i < n; i++) {
      let bk = null, bv = Infinity;
      for (const k of ALL) {
        if (h[k] <= 0) continue;
        const v = copyValue(c, k, h[k]);
        if (v < bv) { bv = v; bk = k; }
      }
      if (!bk) break;
      out[bk] = (out[bk] || 0) + 1;
      h[bk]--;
    }
    return out;
  }

  // ---------------------------------------------------------------- progress cards
  const CARD_BASE = {
    merchant: 9, mining: 7, irrigation: 6.5, resource_monopoly: 6.5, alchemy: 6, medicine: 6, road_building: 6,
    treason: 6, smithing: 5, crane: 5, guild_dues: 5, wedding: 5, espionage: 5, trade_monopoly: 5, encouragement: 4, taxation: 4, merchant_fleet: 4,
    engineering: 4, commercial_harbor: 3.5, sabotage: 3.5, invention: 3.5, intrigue: 2.5, diplomacy: 2.5,
  };
  const SMART_ONLY = { invention: 1, diplomacy: 1, intrigue: 1, merchant_fleet: 1 };

  function tilesOf(c, terrain) {
    const st = c.state, set = {};
    let n = 0;
    for (const v of c.mine) for (const h of topo.verts[v].hexes) if (st.hexes[h].terrain === terrain && !set[h]) { set[h] = 1; n++; }
    return n;
  }

  /* How much I would like to keep (or take) a progress card, whoever holds it. */
  function cardKeepValue(c, card, copies) {
    const st = c.state, p = c.p;
    let v = CARD_BASE[card] || 3;
    if (card === 'merchant' && st.caravan && st.caravan.p === p) v = 4.5;
    else if (card === 'mining') v = tilesOf(c, 'mountains') ? 4 + 2.5 * tilesOf(c, 'mountains') : 0.5;
    else if (card === 'irrigation') v = tilesOf(c, 'fields') ? 3.5 + 2.5 * tilesOf(c, 'fields') : 0.5;
    else if (card === 'smithing' || card === 'encouragement') v = c.g[p].n ? v : 1.5;
    else if (card === 'taxation' && st.robber < 0) v = 1.5;
    else if (card === 'wedding' || card === 'guild_dues') v = c.myVp < c.maxVp ? v : 1.5;
    else if (card === 'engineering') v = c.myCities.length ? v : 1;
    else if (card === 'road_building') v = c.pieces.roads >= 2 ? v : 0.5;
    return v - 1.2 * (copies || 0);
  }

  function evalCard(c, card, opts) {
    const st = c.state, p = c.p, L = c.L;
    const nm = CARDS[card].name;
    const full = c.pl.cards.length > LIMITS.cards; // must shed a card this turn anyway
    const play = (o) => Object.assign({ t: 'play', card }, o || {});
    switch (card) {
      case 'irrigation': case 'mining': {
        const terr = card === 'irrigation' ? 'fields' : 'mountains';
        const res = TERRAIN[terr].res;
        const got = Math.min(2 * tilesOf(c, terr), st.supply[res]);
        if (got <= 0) return null;
        return { a: play(), score: got * 2.4 + 1, why: 'Play ' + nm + ': it brings in ' + got + ' ' + lc(res) + ' at once.' };
      }
      case 'road_building': {
        const rg = c.roadGoal;
        if (!rg) return full ? { a: play(), score: 1, why: 'Play Road Building rather than discard it.' } : null;
        if (rg.value < 3 && !full) return null;
        return { a: play(), score: rg.value * 1.5 + 2, why: 'Play Road Building: two free roads. ' + rg.why };
      }
      case 'smithing': {
        let best = opts[0];
        for (const o of opts) if (o.knights.length > best.knights.length) best = o;
        return { a: play(best), score: 4.4 * best.knights.length + 1, why: 'Play Smithing: free promotions make your knights stronger at no cost.' };
      }
      case 'merchant': {
        if (st.caravan && st.caravan.p === p) return null;
        let bh = -1, bs = -Infinity;
        for (const o of opts) {
          // a tile with no resource (the desert) still earns the point but no 2:1 trade: last choice only
          const r = TERRAIN[st.hexes[o.hex].terrain].res;
          const s = r ? c.hand[r] + c.rate[r] * 2 + (c.ratio[r] > 2 ? 1 : 0) : -1;
          if (s > bs) { bs = s; bh = o.hex; }
        }
        if (bh < 0) return null;
        const cres = TERRAIN[st.hexes[bh].terrain].res;
        return { a: play({ hex: bh }), score: 11 + winBonus(c, 1) + (st.caravan ? 3 : 0),
          why: 'Play Merchant: the merchant is worth a point' + (cres ? ' and lets you trade ' + lc(cres) + ' 2:1.' : '.') };
      }
      case 'resource_monopoly': case 'trade_monopoly': {
        const cap = card === 'resource_monopoly' ? 2 : 1;
        let best = null;
        for (const o of opts) {
          const k = o.res;
          let exp = 0;
          for (const q of c.rivals) {
            if (!c.sizes[q]) continue;
            const share = c.totalOf[q] > 0 ? c.prod.rate[q][k] / c.totalOf[q] : 0.1;
            exp += Math.min(cap, c.sizes[q] * share * 1.3);
          }
          const worth = Math.max(1.8, 0.6 * copyValue(c, k, c.hand[k] + 1) + 0.4 * copyValue(c, k, c.hand[k] + 2));
          const s = exp * worth;
          if (!best || s > best.s) best = { s, k, exp };
        }
        if (!best || (best.s < 3.5 && !full)) return null;
        return { a: play({ res: best.k }), score: best.s + 0.5, why: 'Play ' + nm + ' on ' + lc(best.k) + ': you need it and the other players probably hold some.' };
      }
      case 'commercial_harbor': {
        let spare = false;
        for (const k of RES) if (c.hand[k] > 0 && copyValue(c, k, c.hand[k]) <= 3) spare = true;
        let targets = 0;
        for (const q of c.rivals) if (c.sizes[q] > 0 && c.prod.rate[q].paper + c.prod.rate[q].cloth + c.prod.rate[q].coin > 0) targets++;
        if (!spare || !targets) return null;
        return { a: play(), score: 2.5 + targets, why: 'Play Commercial Harbor: swap spare resources for commodities.' };
      }
      case 'guild_dues': {
        let best = null;
        for (const o of opts) { const s = (c.sizes[o.target] >= 2 ? 6 : 3) + c.threat[o.target] + jitter(c); if (!best || s > best.s) best = { s, q: o.target }; }
        return { a: play({ target: best.q }), score: best.s, why: 'Play Guild Dues on ' + pname(st, best.q) + ': take the 2 cards you need most from a leader.' };
      }
      case 'merchant_fleet': {
        const G = c.F1;
        if (!G || G.plan || !G.miss) return null;
        let best = null;
        for (const o of opts) {
          const k = o.res, r = c.ratio[k];
          if (r <= 2) continue;
          const spare = c.hand[k] - (G.cost[k] || 0);
          const extra = Math.min(G.miss, Math.floor(spare / 2)) - Math.min(G.miss, Math.floor(spare / r));
          if (extra > 0 && (!best || extra > best.extra)) best = { extra, k };
        }
        if (!best) return null;
        return { a: play({ res: best.k }), score: best.extra * 4, why: 'Play Merchant Fleet on ' + lc(best.k) + ': 2:1 bank trades this turn get you to ' + goalName(G) + '.' };
      }
      case 'diplomacy': {
        const holder = st.longestRoute;
        if (holder == null || holder === p) return null;
        const cur = st.roadLen[holder];
        let best = null;
        for (const o of opts) {
          if (st.roads[o.e] !== holder) continue;
          st.roads[o.e] = null;
          let len;
          try { len = E.roadLength(st, holder); } finally { st.roads[o.e] = holder; }
          if (len < cur && (!best || len < best.len)) best = { len, e: o.e };
        }
        if (!best) return null;
        let second = 0;
        for (let q = 0; q < st.players.length; q++) if (q !== holder) second = Math.max(second, st.roadLen[q]);
        if (best.len >= 5 && best.len > second) return null; // they would keep it
        return { a: play({ e: best.e }), score: 12 + 3 * c.threat[holder], why: 'Play Diplomacy on ' + pname(st, holder) + '\'s route: it costs them the Longest Route.' };
      }
      case 'encouragement': {
        const plan = c.actPlan;
        if (!plan) return null;
        if (plan.n >= 2 || c.hand.wheat < 1) return { a: play(), score: plan.per * plan.n + 1.5, why: 'Sound the Encouragement: all your knights activate without spending wheat.' };
        return null;
      }
      case 'espionage': {
        let best = null;
        for (const o of opts) { const s = st.players[o.target].cards.length + c.threat[o.target] + jitter(c); if (!best || s > best.s) best = { s, q: o.target }; }
        return { a: play({ target: best.q }), score: 4.5, why: 'Play Espionage on ' + pname(st, best.q) + ': look at their progress cards and take the best.' };
      }
      case 'intrigue': {
        let best = null;
        for (const o of opts) {
          const g = st.knights[o.v];
          let s = 0;
          if (!canRetreat(st, g.p, o.v)) s = 6 + 3 * g.rank + c.threat[g.p];
          else if (distanceOk(st, o.v) && c.pieces.settlements > 0) s = 0.3 * settlementWorth(c, o.v);
          else if (full) s = 1;
          if (s > 0 && (!best || s > best.s)) best = { s, v: o.v };
        }
        if (!best || (best.s < 4 && !full)) return null;
        return { a: play({ v: best.v }), score: best.s, why: 'Play Intrigue to displace another player\'s knight from this intersection.' };
      }
      case 'sabotage': {
        let n = 0;
        for (const q of c.rivals) if (c.vp[q] >= c.myVp) n += Math.floor(c.sizes[q] / 2) * (0.7 + 0.3 * c.threat[q]);
        if (n < (L.smartCards ? 3 : 2) && !full) return null;
        if (n <= 0) return null;
        return { a: play(), score: n * 1.5, why: 'Play Sabotage: players level with you or ahead discard half their hands.' };
      }
      case 'taxation': {
        const stakes = hexStakes(c);
        let best = null;
        for (const o of opts) {
          let victims = 0;
          for (const q of c.rivals) if (stakes[o.hex][q] && c.sizes[q] > 0) victims++;
          if (!victims) continue;
          const s = victims * 3 + 0.4 * robberScore(c, o.hex);
          if (!best || s > best.s) best = { s, hex: o.hex, victims };
        }
        if (!best) return null;
        const mineBlocked = stakes[st.robber][p] > 0;
        if (best.victims < 2 && !mineBlocked && !full && L.smartCards) return null;
        return { a: play({ hex: best.hex }), score: best.s + (mineBlocked ? 3 : 0), why: 'Play Taxation: move the robber and steal a card from everyone on that hex.' };
      }
      case 'treason': {
        let best = null;
        const canPost = E.recruitSpots(st, p).length > 0 || postSpotExists(st, p);
        for (const o of opts) {
          const q = o.target, gs = c.g[q];
          let minRank = 3;
          for (const v of gs.all) minRank = Math.min(minRank, st.knights[v].rank);
          let mine = false;
          for (let r = 1; r <= minRank; r++) if (c.pieces.knights[r] > 0) mine = true;
          const s = 2 + 2 * minRank * c.threat[q] + (mine && canPost ? 6 : 0) + (gs.n === 1 ? 3 : 0) + (gs.tot >= c.g[p].tot ? 2 : 0) + jitter(c);
          if (!best || s > best.s) best = { s, q };
        }
        return { a: play({ target: best.q }), score: best.s, why: 'Play Treason on ' + pname(st, best.q) + ': they lose a knight and you may post one of your own.' };
      }
      case 'wedding': {
        let n = 0;
        for (const q of c.rivals) if (c.vp[q] > c.myVp && c.sizes[q] > 0) n += Math.min(2, c.sizes[q]);
        if (!n) return null;
        return { a: play(), score: n * 2.2 + 0.5, why: 'Play Wedding: every player ahead of you must give you 2 cards.' };
      }
      case 'invention': {
        const stakes = hexStakes(c);
        let best = null;
        for (const o of opts) {
          const pa = PIPS[st.hexes[o.a].num], pb = PIPS[st.hexes[o.b].num];
          if (pa === pb) continue;
          const wa = c.w[TERRAIN[st.hexes[o.a].terrain].res], wb = c.w[TERRAIN[st.hexes[o.b].terrain].res];
          if (!wa || !wb) continue;
          const dMe = (stakes[o.a][p] * wa - stakes[o.b][p] * wb) * (pb - pa);
          let dR = 0;
          for (const q of c.rivals) dR += c.threat[q] * (stakes[o.a][q] - stakes[o.b][q]) * (pb - pa);
          const s = (dMe - 0.4 * dR) * c.pipV * 0.8;
          if (!best || s > best.s) best = { s, o };
        }
        if (!best || best.s < 5) return null;
        return { a: play(best.o), score: best.s, why: 'Play Invention: swapping these two number discs improves your income and hurts the other players.' };
      }
      default:
        return null;
    }
  }

  function postSpotExists(st, p) {
    for (let v = 0; v < NV; v++) if (!st.buildings[v] && !st.knights[v] && touchesRoadOf(st, v, p)) return true;
    return false;
  }
  /* Could a knight of `owner` driven off crossing v retreat anywhere along its owner's roads? */
  function canRetreat(st, owner, v) {
    const seen = new Set([v]);
    const stack = [v];
    while (stack.length) {
      const u = stack.pop();
      for (const e of topo.verts[u].edges) {
        if (st.roads[e] !== owner) continue;
        const w = other(e, u);
        if (seen.has(w)) continue;
        seen.add(w);
        const b = st.buildings[w], g = st.knights[w];
        if (b) { if (b.p === owner) stack.push(w); continue; }
        if (g) { if (g.p === owner) stack.push(w); continue; }
        return true;
      }
    }
    return false;
  }

  function cardCandidates(c) {
    const out = [];
    if (!c.myTurn) return out;
    const st = c.state, p = c.p;
    const seen = {};
    for (const card of c.pl.cards) {
      if (seen[card]) continue;
      seen[card] = 1;
      if (card === 'crane' || card === 'medicine' || card === 'engineering' || card === 'alchemy') continue;
      if (!c.L.smartCards && SMART_ONLY[card]) continue;
      const opts = E.playOptions(st, p, card);
      if (!opts.length) continue;
      const r = evalCard(c, card, opts);
      if (r && r.score > 0) out.push(r);
    }
    return out;
  }

  // ---------------------------------------------------------------- robber
  function robberScore(c, h) {
    const st = c.state, p = c.p;
    const stakes = hexStakes(c)[h];
    const hx = st.hexes[h];
    const pp = hx.num ? PIPS[hx.num] : 0;
    let s = 0, steal = 0;
    for (let q = 0; q < stakes.length; q++) {
      if (!stakes[q]) continue;
      if (q === p) s -= pp * stakes[q] * 2.5 + 4;
      else {
        s += pp * stakes[q] * c.threat[q];
        if (c.sizes[q] > 0) steal = Math.max(steal, 2.5 + c.threat[q]);
      }
    }
    return s + steal;
  }

  function moveRobber(c) {
    const st = c.state, p = c.p;
    let bh = -1, bs = -Infinity;
    if (c.L.deep) {
      for (let h = 0; h < NH; h++) {
        if (h === st.robber) continue;
        const s = robberScore(c, h) + 0.01 * BH.rand(c.box);
        if (s > bs) { bs = s; bh = h; }
      }
    } else {
      // the leader's best tile that I am not on
      let leader = -1, top = -Infinity;
      for (const q of c.rivals) { const s = c.vp[q] + 0.5 * BH.rand(c.box); if (s > top) { top = s; leader = q; } }
      const stakes = hexStakes(c);
      for (let h = 0; h < NH; h++) {
        if (h === st.robber) continue;
        const hx = st.hexes[h];
        let s = (hx.num ? PIPS[hx.num] : 0) * stakes[h][leader] - 20 * stakes[h][p] + 0.01 * BH.rand(c.box);
        for (const q of c.rivals) if (stakes[h][q]) s += 0.3;
        if (s > bs) { bs = s; bh = h; }
      }
    }
    const hx = st.hexes[bh];
    return { a: { t: 'move_robber', hex: bh }, why: 'Send the robber to the ' + TERRAIN[hx.terrain].name.toLowerCase() + (hx.num ? ' (' + hx.num + ')' : '') + ': it hurts the strongest player there and keeps it off your own hexes.' };
  }

  function chaseCandidate(c) {
    const st = c.state, p = c.p;
    if (st.robber < 0 || !c.myTurn) return null;
    let from = -1;
    for (const v of c.g[p].all) {
      if (!E.canChase(st, p, v)) continue;
      if (from < 0 || st.knights[v].rank < st.knights[from].rank) from = v;
    }
    if (from < 0) return null;
    const hx = st.hexes[st.robber];
    const myStake = hexStakes(c)[st.robber][p] * (hx.num ? PIPS[hx.num] : 0);
    if (!c.L.deep && !myStake) return null;
    let bs = 0;
    for (let h = 0; h < NH; h++) if (h !== st.robber) bs = Math.max(bs, robberScore(c, h));
    let score = myStake * 0.6 + bs * 0.3 + 1.5;
    if (c.fleetLeft <= 4) score -= c.hand.wheat >= 1 ? 3 : 30 * (c.psoon[c.fleetLeft] || 0) + 3;
    else score -= 1;
    return { a: { t: 'knight_chase', from }, score, why: 'Have your knight chase away the robber' + (myStake ? ' from your hex' : '') + ': you then move it and steal a card.' };
  }

  // ---------------------------------------------------------------- trading with players
  /* One offer to one rival for a card a plan is short of. With cards to burn it offers 2 for 1 straight
   * away (still twice as good as the supply and far likelier to be taken), otherwise 1 for 1. At most one
   * offer per rival per turn, and only to someone who probably holds the card. */
  function tryOffer(c, gets, gives, forWhat) {
    const mem = c.mem, st = c.state;
    // the engine's own count of this turn's offers also covers a human following hints, who has no memory here
    if (!c.L.offers || c.paired || Math.max(mem.nOffers, st.flags.offers) >= c.L.offers) return null;
    const lt = st.lastTrade;
    const justDeclined = st.flags.offers > 0 && lt && lt.from === c.p && !lt.accepted ? lt.to : -1;
    let best = null;
    for (const get of gets) {
      if (IS_GOOD[get]) continue; // nobody parts with commodities
      for (const give of gives) {
        if (give === get || c.hand[give] < 1) continue;
        const two = c.L.offer2 && c.ratio[give] >= 3 && c.hand[give] >= 2 && copyValue(c, give, c.hand[give] - 1) <= 2;
        for (const q of c.rivals) {
          if (c.vp[q] >= c.L.refuseVp || q === justDeclined || mem.asked[q] || mem.tries[q + ':' + get]) continue;
          const has = c.prod.rate[q][get] * 36, makes = c.prod.rate[q][give] * 36;
          if (c.sizes[q] < 3 || has < 3) continue;
          const like = has + 0.3 * c.sizes[q] - 0.5 * makes - 0.3 * c.threat[q] + (two ? 2 : 0) + jitter(c);
          if (!best || like > best.like) best = { like, q, give, get, n: two ? 2 : 1 };
        }
      }
    }
    if (!best) return null;
    return { a: { t: 'offer_trade', to: best.q, give: one(best.give, best.n), get: one(best.get) },
      why: 'Offer ' + pname(st, best.q) + ' ' + best.n + ' ' + lc(best.give) + ' for 1 ' + lc(best.get) + ': far cheaper than the supply, and it gets you closer to ' + forWhat + '.' };
  }

  function spareKinds(c, G) {
    const out = [];
    for (const k of ALL) {
      const kept = c.reserveW[k] >= 8 ? c.reserve[k] : 0;
      const spare = c.hand[k] - ((G && G.cost[k]) || 0) - ((c.F1 && c.F1 !== G && c.F1.cost[k]) || 0) - kept;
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
      const off = tryOffer(c, gets, spareKinds(c, G), goalName(G));
      if (off) return off;
    }
    return null;
  }

  function offerVerdict(c, from, give, get) {
    for (const k in get) if ((c.hand[k] || 0) < get[k]) return false;
    const L = c.L;
    if (c.vp[from] >= L.refuseVp) return false;
    const h = Object.assign({}, c.hand);
    let lossV = 0, gainV = 0;
    for (const k in get) for (let i = 0; i < get[k]; i++) { lossV += copyValue(c, k, h[k]); h[k]--; }
    for (const k in give) for (let i = 0; i < give[k]; i++) { h[k]++; gainV += copyValue(c, k, h[k]); }
    // being handed more cards than I give is a good deal even when none of them is urgent
    const sweet = L.accept2 && count(give) > count(get);
    const margin = (sweet ? 0.5 : L.tradeMargin) + (L.deep && c.vp[from] > c.myVp + 1 ? 1.3 : 0);
    return gainV - lossV >= margin;
  }

  /* Bank trades that only make progress (or shrink a hand that a 7 would halve). */
  function progressTrade(c) {
    const mem = c.mem, st = c.state;
    if (mem.supply >= c.L.maxSupply) return null;
    const over = c.handSize > c.limit;
    const f1 = c.F1, f2 = c.F2;
    const wants = [];
    for (const G of [f1, f2]) {
      if (!G) continue;
      for (const k in G.cost) if (c.hand[k] < G.cost[k] && st.supply[k] > 0 && !mem.gave[k] && wants.indexOf(k) < 0) wants.push(k);
    }
    if (!wants.length) {
      if (!over) return null;
      let lk = null;
      for (const k of RES) if (st.supply[k] > 0 && !mem.gave[k] && (lk == null || c.rate[k] < c.rate[lk])) lk = k;
      if (lk) wants.push(lk);
    }
    let best = null;
    for (const k of ALL) {
      if (mem.got[k]) continue;
      const r = c.ratio[k];
      const kept = c.reserveW[k] >= 8 ? c.reserve[k] : 0;
      // over the limit, cards I make plenty of are fair game even if a plan wants one of them
      const quick = c.L.dump && over && c.regain[k] <= 1.3;
      const spare = c.hand[k] - kept - (quick ? 0 : ((f1 && f1.cost[k]) || 0) + ((f2 && f2.cost[k]) || 0));
      if (spare < r) continue;
      if (IS_GOOD[k] && goodsUseful(c, k) && !(over && spare >= r + 2)) continue;
      const ok = over || (r <= 2 && spare >= 2) || spare >= r + 2 || (r <= 3 && c.handSize >= c.limit - 1);
      if (!ok) continue;
      const sc = spare / r - (IS_GOOD[k] ? 2 : 0);
      if (!best || sc > best.sc) best = { k, sc };
    }
    if (!best) return null;
    const get = wants.find((k) => k !== best.k);
    if (!get) return null;
    const G = f1 && f1.cost[get] ? f1 : f2;
    return { a: { t: 'supply_trade', give: best.k, get },
      why: 'Trade ' + c.ratio[best.k] + ' spare ' + lc(best.k) + ' for 1 ' + lc(get) + (over ? ': you hold more cards than a 7 would let you keep' : '') + (G ? ', and it moves you towards ' + goalName(G) + '.' : '.') };
  }

  const GOAL_NAME = { city: 'a city', settlement: 'a settlement', road: 'a road', recruit: 'a Basic', promote: 'a promotion', activate: 'rousing a knight', wall: 'a city wall' };
  function goalName(g) {
    if (g.kind === 'improve') return 'the next ' + TRACKS[g.track].name + ' level';
    return GOAL_NAME[g.kind] || 'your next build';
  }
  function missingText(c, g) {
    const m = {};
    for (const k in g.cost) if (c.hand[k] < g.cost[k]) m[k] = g.cost[k] - c.hand[k];
    return E.listCards(m);
  }

  // ---------------------------------------------------------------- the action phase
  function mainPhase(c) {
    const L = c.L, mem = c.mem;
    if (mem.acts > 70) return { a: { t: 'end_turn' }, why: 'That is enough for one turn.' };
    prepare(c);
    const cands = [];
    for (const g of c.goals) {
      if (!g.plan) continue;
      cands.push({ g, score: scoreGoal(c, g) });
    }
    for (const k of cardCandidates(c)) cands.push(k);
    const ch = chaseCandidate(c);
    if (ch) cands.push(ch);
    let top = null;
    for (const k of cands) if (!top || k.score > top.score) top = k;
    if (top && top.score > 0.5) {
      if (!top.g) return { a: top.a, why: top.why };
      const g = top.g;
      if (g.plan.trades.length) {
        const tr = g.plan.trades[0];
        if (L.offers && c.ratio[tr.give] >= 3) {
          const off = tryOffer(c, [tr.get], [tr.give], goalName(g));
          if (off) return off;
        }
        const more = g.plan.trades.length > 1 ? ' (' + g.plan.trades.length + ' trades needed)' : '';
        return { a: tr, why: 'Trade ' + c.ratio[tr.give] + ' ' + lc(tr.give) + ' to the supply for 1 ' + lc(tr.get) + ': that lets you afford ' + goalName(g) + ' this turn' + more + '.' };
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

  // ---------------------------------------------------------------- setup
  function expansionPotential(c, v) {
    const st = c.state;
    let best = 0;
    for (const w of topo.verts[v].adj) {
      for (const u of topo.verts[w].adj) {
        if (u === v || st.buildings[u]) continue;
        let ok = true;
        for (const x of topo.verts[u].adj) if (st.buildings[x]) ok = false;
        if (!ok) continue;
        const s = spotPips(c, u, 'settlement');
        if (s > best) best = s;
      }
    }
    return best;
  }

  function setupBuilding(c, d) {
    const st = c.state;
    const city = d.kind === 'city';
    let bv = -1, bs = -Infinity;
    for (const v of E.setupSpots(st)) {
      const types = {};
      let nt = 0, tiles = 0;
      for (const h of topo.verts[v].hexes) {
        const hx = st.hexes[h];
        if (!hx.num) continue;
        tiles++;
        const r = TERRAIN[hx.terrain].res;
        if (!types[r]) { types[r] = 1; nt++; }
      }
      let s;
      if (city) {
        s = spotPips(c, v, 'city') + 0.8 * tiles + 0.8 * nt;
        // the cards this city starts with: wool + ore + wheat is a activated Basic before the first raid
        const kit = (types.wool ? 1 : 0) + (types.ore ? 1 : 0) + (types.wheat ? 1 : 0);
        let lackPips = 0;
        for (const k of ['wool', 'ore', 'wheat']) if (!types[k]) lackPips += Math.min(4, c.prod.rate[c.p][k] * 36);
        s += c.L.kitW * (kit === 3 ? 1 : kit === 2 ? 0.4 + 0.06 * lackPips : kit === 1 ? 0.1 + 0.03 * lackPips : 0);
      } else s = spotPips(c, v, 'settlement') + 0.4 * spotPips(c, v, 'upgrade') + 0.6 * nt;
      s += 0.6 * portBonus(c, v) + 0.12 * expansionPotential(c, v);
      if (c.L.noise) s *= 1 + 0.5 * c.L.noise * (2 * BH.rand(c.box) - 1);
      if (s > bs) { bs = s; bv = v; }
    }
    return { a: { t: 'place_building', v: bv }, why: city
      ? 'Found your city here: cities produce double, plus commodities on forest, pasture and mountains, and you start with a card from each hex adjacent to it.'
      : 'Found your settlement here: the best mix of likely numbers and different resources still open.' };
  }

  function setupRoad(c, d) {
    const st = c.state, v0 = d.v;
    let be = -1, bs = -Infinity;
    for (const e of topo.verts[v0].edges) {
      if (st.roads[e] != null) continue;
      const w = other(e, v0);
      let s = 0;
      for (const e2 of topo.verts[w].edges) {
        if (e2 === e || st.roads[e2] != null) continue;
        const u = other(e2, w);
        if (!st.knights[u] && distanceOk(st, u)) s = Math.max(s, spotPips(c, u, 'settlement') + portBonus(c, u));
        else if (!st.buildings[u]) {
          for (const e3 of topo.verts[u].edges) {
            const x = other(e3, u);
            if (x !== w && st.roads[e3] == null && distanceOk(st, x)) s = Math.max(s, 0.55 * (spotPips(c, x, 'settlement') + portBonus(c, x)));
          }
        }
      }
      s += 0.01 * BH.rand(c.box);
      if (s > bs) { bs = s; be = e; }
    }
    return { a: { t: 'place_road', e: be }, why: 'Point your road at the best intersection you could found a settlement on later.' };
  }

  // ---------------------------------------------------------------- dice
  function alchemyPick(c) {
    const st = c.state, p = c.p;
    prepare(c);
    const my = new Array(13).fill(0), riv = new Array(13).fill(0);
    const miss = {};
    if (c.F1) for (const k in c.F1.cost) if (c.hand[k] < c.F1.cost[k]) miss[k] = 1;
    for (let v = 0; v < NV; v++) {
      const b = st.buildings[v];
      if (!b) continue;
      for (const h of topo.verts[v].hexes) {
        const hx = st.hexes[h];
        if (!hx.num || h === st.robber) continue;
        const T = TERRAIN[hx.terrain];
        const mult = b.type === 'city' ? 2 : 1;
        if (b.p === p) my[hx.num] += mult * (miss[T.res] ? 1.6 : 1);
        else riv[hx.num] += mult * c.threat[b.p];
      }
    }
    let bn = -1, bs = -Infinity;
    for (let n = 2; n <= 12; n++) {
      if (n === 7) continue;
      const mineN = my[n] || (c.pl.tracks.science >= 3 ? 1 : 0);
      const s = mineN * 2.2 - 0.45 * riv[n];
      if (s > bs) { bs = s; bn = n; }
    }
    if (bn < 0 || (my[bn] < 2 && c.pl.cards.length < LIMITS.cards)) return null;
    let ba = -1, bd = -Infinity;
    for (let a = 1; a <= 6; a++) {
      const b = bn - a;
      if (b < 1 || b > 6) continue;
      let s = 0;
      for (const t of TRACK_IDS) {
        const lv = c.pl.tracks[t];
        if (lv >= 1 && a <= lv + 1) s += 1;
        for (const q of c.rivals) { const lq = st.players[q].tracks[t]; if (lq >= 1 && a <= lq + 1) s -= 0.4; }
      }
      s -= 0.001 * a;
      if (s > bd) { bd = s; ba = a; }
    }
    return { a: { t: 'play', card: 'alchemy', dice: [ba, bn - ba] }, why: 'Play Alchemy and set the dice to ' + bn + ': it is your best-paying number.' };
  }

  function preroll(c) {
    if (c.pl.cards.indexOf('alchemy') >= 0) {
      const pick = alchemyPick(c);
      if (pick) return pick;
    }
    return { a: { t: 'roll' }, why: 'Roll the dice to start your turn.' };
  }

  // ---------------------------------------------------------------- forced decisions
  function forced(c, d) {
    const st = c.state, p = c.p;
    switch (d.type) {
      case 'discard': {
        prepare(c);
        return { a: { t: 'discard', cards: leastUseful(c, c.hand, d.count) }, why: 'Discard the cards your current plans need least.' };
      }
      case 'give_cards': {
        prepare(c);
        return { a: { t: 'give', cards: leastUseful(c, c.hand, d.count) }, why: 'Hand over the cards you need least.' };
      }
      case 'audit_pick': {
        prepare(c);
        const th = Object.assign({}, st.players[d.target].hand), mine = Object.assign({}, c.hand), out = {};
        for (let i = 0; i < d.count; i++) {
          let bk = null, bv = -Infinity;
          for (const k of ALL) {
            if (th[k] <= 0) continue;
            const v = copyValue(c, k, mine[k] + 1);
            if (v > bv) { bv = v; bk = k; }
          }
          if (!bk) break;
          out[bk] = (out[bk] || 0) + 1; th[bk]--; mine[bk]++;
        }
        return { a: { t: 'audit_take', cards: out }, why: 'Take the cards that help your plans most.' };
      }
      case 'move_robber':
        return moveRobber(c);
      case 'steal': {
        let bq = d.options[0], bs = -Infinity;
        for (const q of d.options) { const s = c.threat[q] + 0.05 * c.sizes[q] + jitter(c); if (s > bs) { bs = s; bq = q; } }
        return { a: { t: 'steal', target: bq }, why: 'Rob ' + pname(st, bq) + ': they are the bigger threat.' };
      }
      case 'pick_resource': {
        prepare(c);
        let bk = null, bv = -Infinity;
        for (const k of RES) {
          if (st.supply[k] <= 0) continue;
          const v = copyValue(c, k, c.hand[k] + 1) + 0.1 * c.regain[k];
          if (v > bv) { bv = v; bk = k; }
        }
        return { a: { t: 'pick', res: bk }, why: 'Take ' + lc(bk) + ': it is the resource your plans need most.' };
      }
      case 'raze_choice': {
        let bv = d.options[0], bs = Infinity;
        for (const v of d.options) { const s = spotPips(c, v, 'upgrade') + (st.buildings[v].wall ? 3 : 0); if (s < bs) { bs = s; bv = v; } }
        return { a: { t: 'raze', v: bv }, why: 'Give up the city that produces least' + (st.buildings[bv].wall ? '.' : ' and has no city wall.') };
      }
      case 'deck_choice': {
        let bt = null, bs = -Infinity;
        for (const t of TRACK_IDS) {
          if (!st.decks[t].length) continue;
          let s = CARD_PTS[t];
          if (t === 'trade') s += st.caravan && st.caravan.p === p ? -1.5 : 2.5;
          if (t === 'science') s += 0.5;
          if (!c.L.deep) s += 2 * BH.rand(c.box);
          if (s > bs) { bs = s; bt = t; }
        }
        return { a: { t: 'choose_deck', deck: bt }, why: 'Draw from the ' + TRACKS[bt].name + ' deck: it has the cards most useful to you now.' };
      }
      case 'discard_progress': {
        const cnt = {};
        let bc = null, bs = Infinity;
        for (const card of c.pl.cards) {
          cnt[card] = (cnt[card] || 0) + 1;
          const s = cardKeepValue(c, card, cnt[card] - 1);
          if (s < bs) { bs = s; bc = card; }
        }
        return { a: { t: 'discard_card', card: bc }, why: 'Discard ' + CARDS[bc].name + ': it is the progress card you are least likely to use.' };
      }
      case 'relocate_knight': {
        return { a: { t: 'relocate', v: bestKnightSpot(c, d.options) }, why: 'Move to an intersection that does not block your own settlement sites.' };
      }
      case 'place_hall': {
        let bv = d.options[0], bs = -Infinity;
        for (const v of d.options) { const s = spotPips(c, v, 'upgrade') + (st.buildings[v].wall ? 3 : 0); if (s > bs) { bs = s; bv = v; } }
        return { a: { t: 'place_hall', v: bv }, why: 'Place the metropolis on your most productive city: a city with a metropolis cannot be pillaged.' };
      }
      case 'trade_response': {
        prepare(c);
        const ok = offerVerdict(c, d.from, d.give, d.get);
        return { a: { t: 'respond', accept: ok }, why: ok ? 'Accept: you get something your plans need for cards you can spare.'
          : (c.vp[d.from] >= c.L.refuseVp ? 'Decline: ' + pname(st, d.from) + ' is too close to winning to be helped.' : 'Decline: the cards asked for are worth more to you than the ones offered.') };
      }
      case 'free_road': {
        prepare(c);
        let e = c.roadGoal ? c.roadGoal.a.e : -1;
        const spots = E.roadSpots(st, p);
        if (spots.indexOf(e) < 0) {
          let bl = -1;
          e = -1;
          for (const x of spots) {
            st.roads[x] = p;
            let len;
            try { len = E.roadLength(st, p); } finally { st.roads[x] = null; }
            if (len > bl) { bl = len; e = x; }
          }
        }
        if (e < 0) return { a: { t: 'skip' }, why: 'There is nowhere useful to lay it.' };
        return { a: { t: 'place_road', e }, why: c.roadGoal ? c.roadGoal.why : 'Lay the free road where it lengthens your route.' };
      }
      case 'espionage_pick': {
        const cnt = {};
        for (const card of c.pl.cards) cnt[card] = (cnt[card] || 0) + 1;
        let bc = null, bs = 1.5;
        for (const card of st.players[d.target].cards) { const s = cardKeepValue(c, card, cnt[card] || 0); if (s > bs) { bs = s; bc = card; } }
        if (!bc) return { a: { t: 'skip' }, why: 'None of their cards is worth taking.' };
        return { a: { t: 'espionage_take', card: bc }, why: 'Take ' + CARDS[bc].name + ': it is the most useful card they hold.' };
      }
      case 'fair_offer': {
        prepare(c);
        let give = null, gv = 3.2;
        for (const k of RES) { if (c.hand[k] <= 0) continue; const v = copyValue(c, k, c.hand[k]); if (v < gv) { gv = v; give = k; } }
        let target = -1, ts = -Infinity;
        for (const q of d.remaining) {
          if (c.sizes[q] < 1 || c.vp[q] >= st.target - 1) continue;
          const s = c.prod.rate[q].paper + c.prod.rate[q].cloth + c.prod.rate[q].coin + 0.01 * c.sizes[q] + 0.001 * BH.rand(c.box);
          if (s > ts) { ts = s; target = q; }
        }
        if (!give || target < 0) return { a: { t: 'fair_done' }, why: 'Finish the fair: no further swap is worth it.' };
        return { a: { t: 'fair_give', target, res: give }, why: 'Swap a spare ' + lc(give) + ' with ' + pname(st, target) + ' for a commodity.' };
      }
      case 'fair_return': {
        prepare(c);
        let bk = null, bv = Infinity;
        for (const k of GOODS) { if (c.hand[k] <= 0) continue; const v = copyValue(c, k, c.hand[k]); if (v < bv) { bv = v; bk = k; } }
        return { a: { t: 'fair_return', goods: bk }, why: 'Hand over the commodity you need least.' };
      }
      case 'treason_remove': {
        let bv = d.options[0], bs = Infinity;
        for (const v of d.options) { const g = st.knights[v]; const s = g.rank * 2 + (g.active ? 1 : 0); if (s < bs) { bs = s; bv = v; } }
        return { a: { t: 'remove_knight', v: bv }, why: 'Let your weakest knight go.' };
      }
      case 'treason_place': {
        prepare(c);
        const acts = E.actions(st).filter((a) => a.t === 'post_knight');
        if (!acts.length) return { a: { t: 'skip' }, why: 'You have nowhere to place a knight.' };
        let rank = 0;
        for (const a of acts) if (a.rank > rank) rank = a.rank;
        const spots = acts.filter((a) => a.rank === rank).map((a) => a.v);
        return { a: { t: 'post_knight', v: bestKnightSpot(c, spots), rank }, why: 'Place the strongest knight you are allowed.' };
      }
      default:
        return null;
    }
  }

  // ---------------------------------------------------------------- the beginner
  function easyDecide(c, d) {
    const st = c.state, p = c.p, box = c.box;
    switch (d.type) {
      case 'setup_building': {
        // counts the dots and likes a bit of variety; no thought for harbors, commodities or what it will need
        const have = {};
        for (const k of RES) if (c.prod.rate[p][k] > 0) have[k] = 1;
        const spots = E.setupSpots(st).map((v) => {
          let s = 0;
          const seen = {};
          for (const h of topo.verts[v].hexes) {
            const hx = st.hexes[h];
            if (!hx.num) continue;
            s += PIPS[hx.num];
            const r = TERRAIN[hx.terrain].res;
            if (!seen[r] && !have[r]) { seen[r] = 1; s += 3; }
          }
          return { v, s };
        }).sort((a, b) => b.s - a.s);
        const top = spots.slice(0, Math.min(5, spots.length));
        return { a: { t: 'place_building', v: top[BH.randInt(box, top.length)].v } };
      }
      case 'preroll': {
        if (c.pl.cards.indexOf('alchemy') >= 0 && BH.rand(box) < 0.3) {
          const a = 1 + BH.randInt(box, 6), b = 1 + BH.randInt(box, 6);
          return { a: { t: 'play', card: 'alchemy', dice: [a, b] } };
        }
        return { a: { t: 'roll' } };
      }
      case 'trade_response': {
        for (const k in d.get) if (c.hand[k] < d.get[k]) return { a: { t: 'respond', accept: false } };
        // roughly even swaps are fine by it, about half the time, as long as it is not asked for its last card of a kind
        const ng = count(d.give), nt = count(d.get);
        let last = false;
        for (const k in d.get) if (c.hand[k] - d.get[k] < 1) last = true;
        const ok = ng >= nt && !last && BH.rand(box) < (ng > nt ? 0.8 : 0.55);
        return { a: { t: 'respond', accept: ok } };
      }
      case 'main':
        return easyMain(c);
      case 'discard': case 'give_cards': {
        // thins out whatever it holds most of
        const h = Object.assign({}, c.hand), out = {};
        for (let i = 0; i < d.count; i++) {
          let bk = null;
          for (const k of ALL) if (h[k] > 0 && (bk == null || h[k] > h[bk] || (h[k] === h[bk] && BH.rand(box) < 0.5))) bk = k;
          if (!bk) break;
          out[bk] = (out[bk] || 0) + 1; h[bk]--;
        }
        return { a: { t: d.type === 'discard' ? 'discard' : 'give', cards: out } };
      }
      case 'move_robber': {
        const stakes = hexStakes(c);
        let opts = [];
        for (let h = 0; h < NH; h++) if (h !== st.robber && !stakes[h][p]) opts.push(h);
        if (!opts.length) for (let h = 0; h < NH; h++) if (h !== st.robber) opts.push(h);
        return { a: { t: 'move_robber', hex: opts[BH.randInt(box, opts.length)] } };
      }
      case 'espionage_pick': {
        const cards = st.players[d.target].cards;
        if (!cards.length) return { a: { t: 'skip' } };
        return { a: { t: 'espionage_take', card: cards[BH.randInt(box, cards.length)] } };
      }
      case 'free_road': {
        const spots = E.roadSpots(st, p);
        if (!spots.length) return { a: { t: 'skip' } };
        return { a: { t: 'place_road', e: spots[BH.randInt(box, spots.length)] } };
      }
      case 'treason_place': {
        const acts = E.actions(st).filter((a) => a.t === 'post_knight');
        if (!acts.length) return { a: { t: 'skip' } };
        return { a: acts[BH.randInt(box, acts.length)] };
      }
      default:
        return { a: E.randomAction(st, box) };
    }
  }

  /* The beginner's action phase. It knows the basics — cities and settlements are good, and a knight should
   * be active when the barbarians are close — and each turn it has a short wish list, with one coin
   * flipped per wish per turn so it does not always think of everything. It buys the first wish it can
   * afford, makes impulse buys with what is left, and when it is a card or two short (or its hand has
   * grown fat) it swaps its biggest pile at the supply, or asks one rival at random for a straight swap.
   * It never weighs one build against another, counts dots but never looks at which resources, harbors
   * or commodities a crossing brings, never chases a Metropolis, plays progress cards at random and sends
   * the robber anywhere that is not its own tile. */
  function easyMain(c) {
    const st = c.state, p = c.p, box = c.box, mem = c.mem;
    const end = { a: { t: 'end_turn' }, why: 'End your turn.' };
    if (mem.acts > 25) return end;
    const acts = E.actions(st);
    const groups = {};
    for (const a of acts) (groups[a.t] = groups[a.t] || []).push(a);
    const coin = (kind) => hash01(st.seed, st.turn * 8 + p, strHash(kind)); // the same answer all turn
    const me = c.g[p];
    const left = c.fleetLeft;
    const threatened = c.sackable[p]; // it thinks of the barbarians only while it has a city to lose
    let roads = 0;
    for (const r of st.roads) if (r === p) roads++;
    const vSpots = c.pieces.settlements > 0 ? E.settlementSpots(st, p) : [];
    // roads that reach a crossing where a settlement could go, or at least get a step nearer to one
    const usefulRoads = (list) => {
      const far = (a) => { const e = topo.edges[a.e]; return touchesRoadOf(st, e.a, p) || (st.buildings[e.a] && st.buildings[e.a].p === p) ? e.b : e.a; };
      let out = list.filter((a) => { const w = far(a); return !st.knights[w] && !touchesRoadOf(st, w, p) && distanceOk(st, w); });
      if (!out.length) {
        out = list.filter((a) => {
          const w = far(a);
          if (st.buildings[w] || st.knights[w] || touchesRoadOf(st, w, p)) return false;
          return topo.verts[w].adj.some((u) => !st.knights[u] && !touchesRoadOf(st, u, p) && distanceOk(st, u));
        });
      }
      return out;
    };
    const dots = (v) => { let n = 0; for (const h of topo.verts[v].hexes) n += PIPS[st.hexes[h].num] || 0; return n; };
    const pick = (t) => {
      let list = groups[t];
      if (t === 'build_road') { const out = usefulRoads(list); if (out.length) list = out; }
      if (t === 'build_settlement' || t === 'build_city') {
        // it counts the dots, as it did when it first settled, and nothing else
        let top = -1;
        for (const a of list) top = Math.max(top, dots(a.v));
        list = list.filter((a) => dots(a.v) >= top - 1);
      }
      const a = list[BH.randInt(box, list.length)];
      return { a, why: Bot.describe(st, a) + '.' };
    };

    // this turn's wishes, most pressing first
    const wishes = [];
    if (threatened && me.inactive.length && coin('activate') < (left <= 2 ? 0.7 : left <= 4 ? 0.65 : 0.5)) wishes.push({ t: 'activate', cost: COST.activate });
    if (threatened && me.n === 0 && c.pieces.knights[1] > 0 && coin('recruit') < 0.8 && E.recruitSpots(st, p).length) wishes.push({ t: 'recruit', cost: COST.recruit });
    if (coin('build_city') < 0.95 && E.citySpots(st, p).length) wishes.push({ t: 'build_city', cost: COST.city });
    if (coin('build_settlement') < 0.95 && vSpots.length) wishes.push({ t: 'build_settlement', cost: COST.settlement });
    if (roads <= 3 + 2 * c.mine.length && coin('build_road') < (vSpots.length ? 0.08 : 0.85)) {
      const rs = E.roadSpots(st, p).map((e) => ({ e }));
      // with nowhere left to head for it mostly stops laying roads
      if (rs.length && (usefulRoads(rs).length || coin('wander') < 0.15)) wishes.push({ t: 'build_road', cost: COST.road });
    }
    if (wishes.length > 1 && coin('muddle') < 0.25) wishes.push(wishes.shift()); // sometimes it gets its priorities wrong
    // more often than not it keeps a wheat back to activate a inactive knight
    const keepWheat = threatened && me.inactive.length && coin('keepwheat') < 0.8 ? 1 : 0;
    // When it is being careful (most turns) it will not raid the cards it has put by for a more pressing
    // wish that is only a card or two from done.
    const careful = coin('careful') < 0.8;
    const missingOf = (cost) => { let m = 0; for (const k in cost) m += Math.max(0, cost[k] - c.hand[k]); return m; };
    const robs = (cost, upTo) => {
      if (!careful) return false;
      for (let i = 0; i < upTo; i++) {
        const w = wishes[i];
        const m = missingOf(w.cost);
        if (m < 1 || m > 2) continue;
        for (const k in cost) if (w.cost[k] && c.hand[k] - cost[k] < Math.min(c.hand[k], w.cost[k])) return true;
      }
      return false;
    };
    for (let i = 0; i < wishes.length; i++) {
      const w = wishes[i];
      if (!groups[w.t]) continue;
      if (keepWheat && w.t !== 'activate' && w.cost.wheat && c.hand.wheat - w.cost.wheat < keepWheat) continue;
      if (robs(w.cost, i)) continue;
      return pick(w.t);
    }

    // impulse buys with whatever is not spoken for; keener when a 7 would halve its hand
    const bulging = c.handSize >= c.limit;
    const impulse = bulging
      ? { improve: 1, promote: 0.5, build_wall: 0.5, recruit: 0.5 }
      : { improve: 0.9, promote: 0.15, build_wall: 0.1, recruit: me.n === 1 ? 0.2 : me.n === 0 ? 0.25 : 0.05 };
    const extras = [];
    for (const t in impulse) {
      if (!groups[t] || coin('x' + t) >= impulse[t]) continue;
      const cost = t === 'improve' ? {} : t === 'build_wall' ? COST.wall : COST.recruit;
      if (robs(cost, wishes.length)) continue;
      extras.push(t);
    }
    if (extras.length) return pick(extras[BH.randInt(box, extras.length)]);

    // short of a wish: swap its biggest spare pile at the supply for a missing card, nearest wish first. It
    // only bothers when that finishes the job, or when its hand has grown so big that a 7 would hurt.
    const fat = c.handSize >= 7;
    if (mem.supply < (fat ? 3 : 2) && coin('bank') < 0.9) {
      const order = wishes.slice().sort((a, b) => missingOf(a.cost) - missingOf(b.cost));
      for (const w of order) {
        const cost = w.cost;
        const missing = [];
        for (const k in cost) for (let j = c.hand[k]; j < cost[k]; j++) missing.push(k);
        if (missing.length < 1 || st.supply[missing[0]] <= 0) continue;
        if (!fat && missing.length > 2 - mem.supply) continue;
        let give = null, sets = 0, pile = 0;
        for (const k of ALL) {
          const spare = c.hand[k] - (cost[k] || 0);
          sets += Math.floor(spare / c.ratio[k]);
          const size = spare - (IS_GOOD[k] ? 2.5 : 0); // it parts with commodities last
          if (spare >= c.ratio[k] && size > pile) { pile = size; give = k; }
        }
        if (give && (fat || sets >= missing.length)) {
          const a = { t: 'supply_trade', give, get: missing[0] };
          return { a, why: Bot.describe(st, a) + '.' };
        }
      }
    }
    // one card short of something: ask a rival, any rival, for a straight swap (once a turn at most)
    if (!mem.nOffers && !c.paired && st.flags.offers < 20 && coin('offer') < 0.75) {
      for (const w of wishes) {
        if (missingOf(w.cost) !== 1) continue;
        let get = null;
        for (const k in w.cost) if (c.hand[k] < w.cost[k]) get = k;
        let give = null, pile = 0;
        for (const k of RES) { const spare = c.hand[k] - (w.cost[k] || 0); if (spare > pile) { pile = spare; give = k; } }
        const who = c.rivals.filter((q) => c.sizes[q] > 0);
        if (!get || !give || !who.length) continue;
        const a = { t: 'offer_trade', to: who[BH.randInt(box, who.length)], give: one(give), get: one(get) };
        return { a, why: Bot.describe(st, a) + '.' };
      }
    }
    if (groups.play && !mem.plays && coin('play') < 0.65) return pick('play');
    return end;
  }

  // ---------------------------------------------------------------- dispatch
  function decide(state, d, L, mem) {
    use(state);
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
    const c = E.clone(state, false);
    try { E.apply(c, a); return true; } catch (err) { return false; }
  }

  function fallback(state, d) {
    const tries = [];
    if (d.type === 'main') tries.push({ t: 'end_turn' });
    if (d.type === 'preroll') tries.push({ t: 'roll' });
    if (d.type === 'trade_response') tries.push({ t: 'respond', accept: false });
    for (const a of tries) if (legal(state, a)) return a;
    const box = { rng: (state.seed ^ Math.imul(state.seq + 3, 40503)) | 0 };
    for (let i = 0; i < 12; i++) {
      let a = null;
      try { a = E.randomAction(state, box); } catch (err) { a = null; }
      if (a && legal(state, a)) return a;
    }
    let list = [];
    try { list = E.actions(state); } catch (err) { list = []; }
    for (const a of list) if (legal(state, a)) return a;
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
      Bot.stats.errors++;
      Bot.stats.lastError = err;
      r = null;
    }
    if (!r || !legal(state, r.a)) {
      Bot.stats.fallbacks++;
      r = { a: fallback(state, d), why: '' };
    }
    return { d, a: r.a, why: r.why || '' };
  }

  /* For tests and tuning: the hard bot's shopping list for whoever is to act. */
  Bot.explain = function (state, level) {
    use(state);
    const d = E.decision(state);
    if (!d || d.type === 'over') return null;
    const c = makeCtx(state, d.player, PROFILE[levelFor(state, d.player, level)], getMem(state, d.player, false));
    prepare(c);
    return {
      player: d.player, hand: Object.assign({}, c.hand), reserve: c.reserve, R: c.R,
      goals: c.goals.map((g) => ({ key: g.key, a: g.a, cost: g.cost, value: +g.value.toFixed(1), eta: +g.eta.toFixed(1), prio: +g.prio.toFixed(1),
        trades: g.plan ? g.plan.trades.length : -1, score: g.plan ? +scoreGoal(c, g).toFixed(1) : null })),
      cards: cardCandidates(c).map((k) => ({ a: k.a, score: +k.score.toFixed(1) })),
    };
  };

  // ---------------------------------------------------------------- public API
  Bot.choose = function (state, level) {
    const d = E.decision(state);
    if (!d || d.type === 'over') return null;
    const mem = getMem(state, d.player, true);
    const r = think(state, level, mem);
    if (!r) return null;
    note(mem, d, r.a, state);
    return r.a;
  };

  Bot.advise = function (state) {
    const r = think(state, 'hard', null);
    if (!r) return null;
    const what = Bot.describe(state, r.a);
    let text = r.why || what;
    if (text.indexOf(':') < 0 && what && text.toLowerCase().indexOf(what.toLowerCase().slice(0, 12)) < 0) text = what + '. ' + text;
    return { action: r.a, text };
  };

  Bot.evaluateOffer = function (state, p, offer) {
    try {
      use(state);
      const c = makeCtx(state, p, PROFILE.hard, getMem(state, p, false));
      prepare(c);
      return offerVerdict(c, offer.from, offer.give || {}, offer.get || {});
    } catch (err) {
      return false;
    }
  };

  Bot.describe = function (state, a) {
    if (!a) return '';
    const st = state;
    const hexText = (h) => { const hx = st.hexes[h]; return TERRAIN[hx.terrain].name.toLowerCase() + (hx.num ? ' (' + hx.num + ')' : ''); };
    const knightName = (v) => (st.knights[v] ? BH.RANK[st.knights[v].rank] : 'knight');
    switch (a.t) {
      case 'place_building': { const d = E.decision(st); return 'Found your ' + ((d && d.kind) || 'settlement') + ' here'; }
      case 'place_road': return 'Lay a road here';
      case 'roll': return 'Roll the dice';
      case 'play': {
        const nm = CARDS[a.card] ? CARDS[a.card].name : a.card;
        let s = 'Play ' + nm;
        if (a.card === 'alchemy' && a.dice) s += ' (red die ' + a.dice[0] + ', yellow die ' + a.dice[1] + ')';
        else if (a.res) s += ' on ' + lc(a.res);
        else if (a.track) s += ' on the ' + TRACKS[a.track].name + ' track';
        else if (a.target != null) s += ' on ' + pname(st, a.target);
        else if (a.hex != null) s += ' on the ' + hexText(a.hex);
        else if (a.a != null && a.b != null) s += ' (swap the ' + st.hexes[a.a].num + ' and the ' + st.hexes[a.b].num + ')';
        return s;
      }
      case 'discard': return 'Discard ' + E.listCards(a.cards);
      case 'move_robber': return 'Send the robber to the ' + hexText(a.hex);
      case 'steal': return 'Rob ' + pname(st, a.target);
      case 'pick': return 'Take 1 ' + lc(a.res);
      case 'raze': return 'Let the barbarians pillage this city';
      case 'choose_deck': return 'Draw a ' + TRACKS[a.deck].name + ' card';
      case 'discard_card': return 'Discard ' + (CARDS[a.card] ? CARDS[a.card].name : 'a progress card');
      case 'relocate': return 'Retreat your knight here';
      case 'place_hall': return 'Raise the Metropolis in this city';
      case 'respond': return a.accept ? 'Accept the trade' : 'Decline the trade';
      case 'skip': return 'Pass';
      case 'espionage_take': return 'Take ' + (CARDS[a.card] ? CARDS[a.card].name : 'a progress card');
      case 'audit_take': return 'Take ' + E.listCards(a.cards);
      case 'give': return 'Hand over ' + E.listCards(a.cards);
      case 'fair_give': return 'Offer 1 ' + lc(a.res) + ' to ' + pname(st, a.target);
      case 'fair_done': return 'Finish the Commercial Harbor';
      case 'fair_return': return 'Hand over 1 ' + lc(a.goods);
      case 'remove_knight': return 'Remove this ' + knightName(a.v);
      case 'post_knight': return 'Place a ' + BH.RANK[a.rank] + ' here';
      case 'build_road': return 'Build a road';
      case 'build_settlement': return 'Build a settlement';
      case 'build_city': return st.buildings[a.v] && st.buildings[a.v].ruin ? 'Rebuild your pillaged city' : 'Raise a settlement into a city';
      case 'build_wall': return 'Build a city wall';
      case 'recruit': return 'Recruit a basic knight';
      case 'promote': { const g = st.knights[a.v]; return g ? 'Promote your ' + BH.RANK[g.rank] + ' to ' + BH.RANK[g.rank + 1] : 'Promote a knight'; }
      case 'activate': return 'Activate your ' + knightName(a.v);
      case 'knight_move': return 'Move your ' + knightName(a.from) + ' to a new post';
      case 'knight_displace': return 'Displace another player\'s knight with your ' + knightName(a.from);
      case 'knight_chase': return 'Chase away the robber with your ' + knightName(a.from);
      case 'improve': {
        const d = E.decision(st);
        const lvl = d && st.players[d.player] ? st.players[d.player].tracks[a.track] + 1 : 0;
        const nm = lvl >= 1 && lvl <= 5 ? TRACKS[a.track].levels[lvl - 1] : null;
        return 'Improve ' + TRACKS[a.track].name + (nm ? ' to level ' + lvl + ' (' + nm + ')' : '');
      }
      case 'supply_trade': {
        const d = E.decision(st);
        const r = d ? E.tradeRatio(st, d.player, a.give) : 4;
        return 'Trade ' + r + ' ' + lc(a.give) + ' to the supply for 1 ' + lc(a.get);
      }
      case 'offer_trade': return 'Offer ' + pname(st, a.to) + ' ' + E.listCards(a.give) + ' for ' + E.listCards(a.get);
      case 'end_turn': return 'End your turn';
      default: return String(a.t || '');
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
