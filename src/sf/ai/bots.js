/* Saltwind Isles — computer opponents (easy / medium / hard) and the hint adviser.
 *
 *   SF.Bots.decide(state, p)      one legal action for E.decision(state) (whose player is p)
 *   SF.Bots.hint(state, p)        { action, why } — what the hard bot would do for p, and why, in plain words
 *   SF.Bots.describe(state, a)    short plain-English description of an action
 *   SF.Bots.evaluateOffer(state, p, {from, give, get})   would p (hard logic) accept that trade?
 *   SF.Bots.explain(state)        the hard bot's shopping list for whoever is to act (tests, tuning)
 *   SF.Bots.saveMem / loadMem     carry the per-turn memory between processes (the online server)
 *   SF.Bots.PROFILE, SF.Bots.stats
 *
 * The level comes from state.players[p].bot ('easy' | 'medium' | 'hard'; a human seat is advised as hard).
 *
 * With 5 to 8 players a bot that is player 2 of someone's turn (three seats on, four with 7 or 8) plays its
 * part with the same planner as its own turn (building, supply trades, one card, one ship move) but makes
 * no offers to other players; the deck odds count the 34-card deck, or the 43-card one with 7 or 8.
 *
 * The bots read only what a player at the table could know: the board, the pieces, everyone's hand SIZE,
 * how many development cards each rival holds (never which), the cards played, the dice and their own hand.
 * Rivals' scores are counted without their hidden victory point cards. The fog bag and the deck order are
 * never looked at.
 *
 * How medium and hard think: every call lists the things worth buying ("goals": a city, a settlement, a
 * road or ship towards a settlement site — on a new island that also pays the island bonus — or into the
 * mist, a development card) and prices each in points (10 = one victory point; production is valued by
 * how many rolls the game probably has left). It then works out which are affordable now, possibly after
 * bank trades, and takes the best one after charging it for any delay it causes to what it is saving for.
 * Development cards, a ship move and the robber/pirate are priced on the same scale. Noise is seeded from
 * the state (seed, turn, sequence number), so a given position always gets the same answer. A small per-turn
 * memory (bank trades and offers already made this turn) lives in a module-level map keyed by seed and turn.
 */
(function (root) {
  'use strict';
  const SF = root.SF;
  const BH = root.BH;
  const E = SF.E;
  const Bots = (SF.Bots = {});
  const RES = SF.RES, LABEL = SF.LABEL, TERRAIN = SF.TERRAIN, COST = SF.COST, DEV = SF.DEV;
  const DEV_IDS = SF.DEV_IDS;
  const PIPS = BH.PIPS;

  /* What separates the levels. `easy` has its own simple code further down; `medium` and `hard` share the
   * planner and differ in the switches and weights below (settled by self-play with test/sf/sim.js; try
   * `--set=hard.seaBoost=3` there). Trading is the strongest lever in this game: a table of bots that offer
   * each other trades finishes ~10 turns sooner, and hard's edge comes largely from trading more and better. */
  const PROFILE = {
    easy: { id: 'easy' },
    medium: {
      id: 'medium',
      noise: 0.25, // how much its valuations wobble from turn to turn
      plan: 0.6, // how heavily a purchase is charged for delaying what it is saving for
      maxSupply: 2, // bank trades per turn
      offers: 1, offer2: 0, // one plain 1-for-1 offer a turn at most
      tradeMargin: 0.8, accept2: 0, refuseGap: 1, // incoming offers: how good they must be; refuses who is within refuseGap of winning
      deep: false, // robber/pirate: simple "hit the leader"; no ship moves; plain dev-card timing
      handCare: false, // ignores the 7-card limit
      routeW: 0.85, devW: 0.8, exploreW: 1, seaW: 0.7, longW: 0.6, bonusW: 0.9,
      seaBoost: 2, seaSetup: 0.5, accessW: 0, // voyages to new islands and the mist; coastal openings; no eye for sea-access sites
      setupNoise: 0.25,
    },
    hard: {
      id: 'hard',
      noise: 0,
      plan: 1,
      maxSupply: 6,
      offers: 4, offer2: 1, perRival: 2, // up to four offers a turn (two per bot, one to a human), 2-for-1 when it has cards to burn
      tradeMargin: 1.2, accept2: 1, refuseGap: 2,
      deep: true,
      handCare: true,
      routeW: 1, devW: 1, exploreW: 1, seaW: 1, longW: 1, bonusW: 1,
      seaBoost: 2.2, seaSetup: 0.5, // how much more a voyage to a new island or the mist counts; coastal openings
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

  function hash01(a, b, c) {
    let t = (a ^ Math.imul(b + 1, 0x9e3779b1) ^ Math.imul(c + 1, 40503)) | 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function strHash(s) { let h = 7; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return h; }
  const seedOf = (state) => (state.seed == null ? 0 : state.seed) | 0;

  // ---------------------------------------------------------------- per-turn memory
  const MEM = new Map();
  const memKey = (state, p) => seedOf(state) + ':' + state.scenario + ':' + state.turn + ':' + p;
  function getMem(state, p, create) {
    const k = memKey(state, p);
    let m = MEM.get(k);
    if (m && state.seq < m.seq) { MEM.delete(k); m = null; } // the game went back in time: a restart or an undo
    if (!m) {
      m = { supply: 0, got: {}, gave: {}, tries: {}, asked: {}, nOffers: 0, acts: 0, plays: 0, moved: 0, seq: state.seq };
      if (create) {
        MEM.set(k, m);
        if (MEM.size > 60) MEM.delete(MEM.keys().next().value);
      }
    }
    return m;
  }
  /* A server that handles each move in a fresh process has no MEM between moves: it carries the
   * current turn's notes itself with these two (`state` needs only seed, scenario and turn). */
  Bots.saveMem = function (state, p) {
    const m = MEM.get(memKey(state, p));
    return m ? JSON.parse(JSON.stringify(m)) : null;
  };
  Bots.loadMem = function (state, p, m) {
    if (!m || typeof m !== 'object') return;
    const c = JSON.parse(JSON.stringify(m));
    if (c.supply == null && c.bank != null) { c.supply = c.bank; delete c.bank; } // notes taken before the bank became the supply
    MEM.set(memKey(state, p), c);
  };
  function note(mem, d, a, state) {
    mem.seq = state.seq;
    if (!a || d.type !== 'main') return;
    mem.acts++;
    if (a.t === 'supply_trade') { mem.supply++; mem.got[a.get] = 1; mem.gave[a.give] = 1; }
    if (a.t === 'play') mem.plays++;
    if (a.t === 'move_ship') mem.moved++;
    if (a.t === 'offer_trade') {
      mem.nOffers++;
      mem.asked[a.to] = (mem.asked[a.to] || 0) + 1;
      for (const w in a.get) mem.tries[a.to + ':' + w] = (mem.tries[a.to + ':' + w] || 0) + 1;
    }
  }

  // ---------------------------------------------------------------- reading the position
  /* Expected cards per roll for every player (gold counted under 'gold'). A hex under the robber counts at robberFactor. */
  function production(state, T, robberFactor) {
    const rate = state.players.map(() => ({ wood: 0, brick: 0, wool: 0, wheat: 0, ore: 0, gold: 0 }));
    const nums = state.players.map(() => ({}));
    for (let v = 0; v < T.verts.length; v++) {
      const b = state.buildings[v];
      if (!b) continue;
      const m = b.type === 'city' ? 2 : 1;
      for (const h of T.verts[v].hexes) {
        const hx = state.hexes[h];
        if (hx.hidden || !hx.num) continue;
        const res = TERRAIN[hx.terrain].res;
        if (!res) continue;
        let r = (m * PIPS[hx.num]) / 36;
        if (h === state.robber) r *= robberFactor; else nums[b.p][hx.num] = true;
        rate[b.p][res] += r;
      }
    }
    return { rate, nums };
  }

  const BASE_W = { wood: 1.1, brick: 1.0, wool: 0.95, wheat: 1.1, ore: 1.05 };

  function makeCtx(state, p, L, mem) {
    const T = E.topo(state);
    const P = state.players.length;
    const c = { state, p, L, mem, T, P, pl: state.players[p], hand: state.players[p].hand };
    c.box = { rng: (seedOf(state) ^ Math.imul(state.turn + 1, 2654435761) ^ Math.imul(state.seq + 1, 97) ^ Math.imul(p + 1, 7919)) | 0 };
    // my own action phase: my turn, or (with 5 to 8 players) my part as the second player of someone's turn
    c.myTurn = state.phase === 'main' && E.actor(state) === p && !state.pending.length;
    c.second = state.p2 === p; // as player 2: no trades with other players
    c.setup = state.phase === 'setup';
    c.sizes = []; c.vp = []; c.rivals = []; c.devCount = [];
    for (let q = 0; q < P; q++) {
      const pl = state.players[q];
      c.sizes.push(E.handSize(state, q));
      // rivals' victory point cards are secret: count only what is on the table
      c.vp.push(E.vp(state, q) - (q === p ? 0 : pl.vpCards));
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
    let pn = 0;
    for (let n = 2; n <= 12; n++) if (n !== 7 && !c.prod.nums[p][n]) pn += PIPS[n] / 36;
    c.pNothing = pn;
    const my = c.prod.rate[p];
    c.goldRate = my.gold * P;
    c.rate = {}; c.totalRate = c.goldRate; // my income per round of the table
    for (const k of RES) { c.rate[k] = P * my[k]; c.totalRate += c.rate[k]; }
    c.ratio = {};
    for (const k of RES) c.ratio[k] = E.tradeRatio(state, p, k);
    c.regain = {}; // rounds it takes to replace one card of each kind
    for (const k of RES) {
      const r = c.rate[k] + 0.5 * c.goldRate;
      c.regain[k] = r >= 0.12 ? Math.min(6, 1 / r) : Math.min(6, 3.5 / Math.max(0.5, c.totalRate));
    }
    c.pieces = E.pieces(state, p);
    c.vport = {};
    for (const port of state.ports) { const e = T.edges[port.edge]; c.vport[e.a] = port.type; c.vport[e.b] = port.type; }
    c.myPorts = E.ports(state, p);
    // how much I want each kind of card on a hex: things I do not produce yet are worth more
    c.w = {};
    let wmax = 0;
    for (const k of RES) {
      c.w[k] = BASE_W[k] * (1 + 0.7 * Math.max(0, 1 - ((my[k] + 0.3 * my.gold) * 36) / 5));
      wmax = Math.max(wmax, c.w[k]);
    }
    c.w.gold = wmax * 1.08;
    // board facts used all over
    const NE = T.edges.length, NV = T.verts.length;
    c.roadOk = new Uint8Array(NE); c.shipOk = new Uint8Array(NE); c.onPirate = new Uint8Array(NE);
    if (state.pirate >= 0) for (const e of T.hexes[state.pirate].e) c.onPirate[e] = 1;
    for (let e = 0; e < NE; e++) {
      if (E.roadEdgeOk(state, e)) c.roadOk[e] = 1;
      if (E.shipEdgeOk(state, e)) c.shipOk[e] = 1;
    }
    c.landV = new Uint8Array(NV); c.hiddenV = new Uint8Array(NV); c.spotOk = new Uint8Array(NV);
    for (let v = 0; v < NV; v++) {
      for (const h of T.verts[v].hexes) {
        const hx = state.hexes[h];
        if (hx.hidden) c.hiddenV[v]++;
        else if (hx.terrain !== 'sea') c.landV[v] = 1;
      }
    }
    for (let v = 0; v < NV; v++) {
      if (!c.landV[v] || state.buildings[v]) continue;
      let ok = true;
      for (const u of T.verts[v].adj) if (state.buildings[u]) { ok = false; break; }
      if (ok) c.spotOk[v] = 1;
    }
    // where rivals' lines run: a site they touch may well be gone before I get there
    c.rivalNear = new Uint8Array(NV);
    for (let e = 0; e < NE; e++) {
      const o = state.roads[e] != null ? state.roads[e] : state.ships[e];
      if (o == null || o === p) continue;
      c.rivalNear[T.edges[e].a] = 1; c.rivalNear[T.edges[e].b] = 1;
    }
    c.home = {};
    for (const id of c.pl.homeIslands) c.home[id] = 1;
    // during the opening every home island counts as home (the bonus is for islands beyond them)
    if (c.setup && state.setupRule === 'home') for (const I of state.islands) if (I.home) c.home[I.id] = 1;
    for (const id of c.pl.bonusIslands) c.home[id] = 1;
    // can I launch ships yet, and is there anything over the water worth sailing for?
    c.coastal = false;
    for (let v = 0; v < NV; v++) {
      const b = state.buildings[v];
      if (b && b.p === p && T.verts[v].edges.some((e) => c.shipOk[e])) { c.coastal = true; break; }
    }
    c.seaGoals = state.islands.some((I) => !c.home[I.id]) || state.hexes.some((h) => h.hidden);
    c.bonusV = state.islandBonus * 10 * (L.bonusW || 1) * (c.setup ? 0.5 : 1);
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
      if (hx.hidden || !hx.num) continue;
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
  /* Islands a settlement at v would earn the bonus for. */
  function newIslands(c, v) {
    let n = 0;
    for (const id of E.vertexIslands(c.state, v)) if (!c.home[id]) n++;
    return n;
  }
  function settlementWorth(c, v) {
    let s = 10 + (spotPips(c, v) + portBonus(c, v)) * c.pipV + newIslands(c, v) * c.bonusV;
    // a corner that opens the way to the mist or a new island, while my ships cannot reach either yet
    if (c.seaGoals && !seaAccess(c) && c.T.verts[v].edges.some((e) => c.shipOk[e])) {
      if (!c.seaPot) c.seaPot = {};
      if (c.seaPot[v] == null) c.seaPot[v] = seaPotential(c, v, c.home);
      s += (c.L.seaW || 1) * (c.L.accessW == null ? 1 : c.L.accessW) * Math.min(25, 4 + c.seaPot[v] * c.pipV * 0.5);
    }
    return s;
  }
  /* Can my ships (from my coastal buildings and ship lines) reach the mist or a site on a new island? */
  function seaAccess(c) {
    if (c.access != null) return c.access;
    c.access = false;
    if (c.pieces.ships <= 0) return c.access;
    const R = reach(c, 'ship', 7);
    for (let v = 0; v < R.dist.length && !c.access; v++) {
      if (R.dist[v] < 1 || R.dist[v] > 7) continue;
      if (c.hiddenV[v] || (c.spotOk[v] && newIslands(c, v) > 0)) c.access = true;
    }
    return c.access;
  }
  function winBonus(c, vpGain) {
    return E.actor(c.state) === c.p && c.state.phase === 'main' && c.myVp + vpGain >= c.state.target ? 1000 : 0;
  }

  // ---------------------------------------------------------------- routes: roads, ships, the mist
  /* Breadth-first search outwards from my network along free edges of one kind. dist[v] = pieces needed to
   * reach corner v, first[v] = the first edge to lay. Rival buildings block the way; pirate edges are closed. */
  function reach(c, mode, maxD, st) {
    st = st || c.state;
    const T = c.T, p = c.p, NV = T.verts.length;
    const dist = new Int16Array(NV).fill(99), first = new Int32Array(NV).fill(-1);
    const arr = mode === 'road' ? st.roads : st.ships;
    const ok = mode === 'road' ? c.roadOk : c.shipOk;
    const q = [];
    for (let v = 0; v < NV; v++) {
      const b = st.buildings[v];
      let src = false;
      if (b) src = b.p === p;
      else for (const e of T.verts[v].edges) if (arr[e] === p) { src = true; break; }
      if (src) { dist[v] = 0; q.push(v); }
    }
    for (let i = 0; i < q.length; i++) {
      const u = q[i];
      if (dist[u] >= maxD) continue;
      for (const e of T.verts[u].edges) {
        if (st.roads[e] != null || st.ships[e] != null || !ok[e]) continue;
        if (mode === 'ship' && c.onPirate[e]) continue;
        const ed = T.edges[e];
        const w = ed.a === u ? ed.b : ed.a;
        if (dist[w] <= dist[u] + 1) continue;
        dist[w] = dist[u] + 1;
        first[w] = dist[u] === 0 ? e : first[u];
        const b = st.buildings[w];
        if (b && b.p !== p) continue;
        q.push(w);
      }
    }
    return { dist, first };
  }

  /* What reaching corner v is worth: a settlement site (with any island bonus), or a look into the mist. */
  function exploreValue(c, v) {
    const n = c.hiddenV[v];
    if (!n) return 0;
    // about two thirds of the mist is land: a finder's card for each hex now, and a fair chance of a new
    // island to settle (production plus the island bonus) a piece or two further on
    const prospect = 0.5 * (c.bonusV + 10 + 6 * c.pipV);
    return 2 * (Math.min(3, n) * 1.8 + prospect) * (c.L.exploreW || 1);
  }
  function targetValue(c, v) {
    let val = 0, kind = null;
    if (c.spotOk[v] && c.pieces.settlements > 0) {
      val = settlementWorth(c, v) * (c.rivalNear[v] ? 0.7 : 1);
      kind = 'site';
    }
    const ex = exploreValue(c, v);
    if (ex > val) { val = ex; kind = 'mist'; }
    return { val, kind };
  }

  /* Best route plans, both kinds, best first: { mode, e, v, d, val, kind, isl, score }. */
  function routePlans(c, minD) {
    const out = [];
    for (const mode of ['road', 'ship']) {
      if (c.pieces[mode + 's'] <= 0) continue;
      const maxD = mode === 'road' ? 4 : 7;
      const R = reach(c, mode, maxD);
      for (let v = 0; v < R.dist.length; v++) {
        const d = R.dist[v];
        if (d < (minD == null ? 1 : minD) || d > maxD) continue;
        const t = targetValue(c, v);
        if (!t.val) continue;
        const far = t.kind === 'mist' || (t.kind === 'site' && newIslands(c, v) > 0);
        const score = (t.val * (far ? c.L.seaBoost || 1 : 1)) / (1 + 0.5 * d);
        out.push({ mode, e: R.first[v], v, d, val: t.val, kind: t.kind, isl: t.kind === 'site' ? newIslands(c, v) : 0, score });
      }
    }
    out.sort((a, b) => b.score - a.score || a.e - b.e);
    return out;
  }
  function plans(c) { if (!c.plans) c.plans = routePlans(c); return c.plans; }

  /* Longest Route: which free edge (road or ship) lengthens my route most, and what that is worth. */
  function longRoute(c, rSpots, sSpots) {
    const st = c.state, p = c.p;
    const lens = st.routeLen && st.routeLen.length ? st.routeLen : st.players.map((x) => E.routeLength(st, x.id));
    const mine = lens[p] || 0;
    let rivalMax = 0;
    for (const q of c.rivals) rivalMax = Math.max(rivalMax, lens[q] || 0);
    let value, need;
    if (st.longestRoute === p) {
      const lead = mine - rivalMax;
      if (lead <= 0) value = 12; else if (lead === 1) value = 5; else return null;
      need = mine + 1;
    } else {
      need = Math.max(SF.ROUTE_MIN, rivalMax + 1);
      const gap = need - mine;
      if (gap > c.pieces.roads + c.pieces.ships) return null;
      if (gap <= 1) value = 20 + winBonus(c, 2);
      else if (gap === 2) value = 7;
      else if (gap === 3 && mine >= 2) value = 3;
      else return null;
    }
    value *= c.L.longW || 1;
    let best = null, bl = mine;
    const tryEdge = (e, mode) => {
      const arr = mode === 'road' ? st.roads : st.ships;
      arr[e] = p;
      let len;
      try { len = E.routeLength(st, p); } finally { arr[e] = null; }
      if (len > bl) { bl = len; best = { e, mode }; }
    };
    for (const e of rSpots.slice(0, 40)) tryEdge(e, 'road');
    for (const e of sSpots.slice(0, 40)) tryEdge(e, 'ship');
    if (!best) return null;
    return { e: best.e, mode: best.mode, value, takes: st.longestRoute !== p && bl >= need };
  }

  function planWhy(c, pl) {
    const pieces = pl.mode === 'road' ? 'road' : 'ship';
    if (pl.kind === 'mist') return 'Push a ' + pieces + ' into the mist: whatever is found there pays you a card, and new land can be settled for the island bonus.';
    let s = (pl.mode === 'road' ? 'Lay a road' : 'Build a ship') + ' towards a settlement site';
    if (pl.isl) s += ' on a new island (+' + c.state.islandBonus * pl.isl + ' points for being the first of your people there)';
    s += pl.d > 1 ? ' ' + plural(pl.d, pieces) + ' away.' : ': one more and you can settle there.';
    return s;
  }

  // ---------------------------------------------------------------- development cards
  function deckOdds(c) {
    const st = c.state;
    const left = {};
    const n = SF.boxFor(st.players.length).dev; // 25 cards, 34 with the 5-6 box, 43 with the 7-8 one
    for (const id of DEV_IDS) left[id] = n[id];
    for (const q of st.players) for (const card of q.played) left[card]--;
    for (const card of c.pl.dev) left[card]--;
    for (const card of c.pl.devNew) left[card]--;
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
    const need = Math.max(SF.ARMY_MIN, (holder != null ? st.players[holder].knights : 0) + 1);
    const inHand = c.pl.dev.filter((x) => x === 'knight').length + c.pl.devNew.filter((x) => x === 'knight').length;
    const gap = need - (mine + inHand + extra);
    if (gap <= 0) return 6;
    if (gap === 1) return 6;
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
    const v = (left.victory_point * vpV + left.knight * knightV + left.road_building * 8 + left.invention * 6 + left.monopoly * 6) / tot;
    return v * (c.L.devW || 1);
  }

  // ---------------------------------------------------------------- the robber and the pirate
  /* Points a robber on hex h is worth to me: harm to rivals by threat, minus my own loss (no steal). */
  function robberBlock(c, h) {
    if (h < 0) return 0;
    const stakes = hexStakes(c)[h];
    const hx = c.state.hexes[h];
    const pp = hx.num && !hx.hidden ? PIPS[hx.num] * (hx.terrain === 'gold' ? 1.2 : 1) : 0;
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
  function pirateBlock(c, h, mySpots, rivalSpots, myPlanE) {
    if (h < 0) return 0;
    let s = 0;
    for (const e of c.T.hexes[h].e) {
      if (mySpots[e]) s -= e === myPlanE ? 9 : 2.5;
      for (const q of c.rivals) if (rivalSpots[q][e]) s += 1.2 * c.threat[q];
      const o = c.state.ships[e];
      if (o === c.p) s -= 0.5;
    }
    return s;
  }
  function thiefOptions(c) {
    const st = c.state, p = c.p;
    const out = [];
    const cur = robberBlock(c, st.robber);
    for (const h of E.robberHexes(st)) {
      const s = robberBlock(c, h) - cur + stealValue(c, E.robberVictims(st, p, h));
      out.push({ a: { t: 'move_robber', hex: h }, score: s });
    }
    if (c.L.deep) {
      // pirate: blocks ship building on its six edges and robs a ship owner beside it
      const mine = {}, riv = {};
      const sp = E.shipSpots(st, p);
      for (const e of sp) mine[e] = 1;
      for (const q of c.rivals) { riv[q] = {}; for (const e of E.shipSpots(st, q)) riv[q][e] = 1; }
      // the pirate's own edges are not ship spots now; count what moving it away would open
      const pE = st.pirate >= 0 ? c.T.hexes[st.pirate].e : [];
      const openMine = {};
      for (const e of pE) if (st.roads[e] == null && st.ships[e] == null && c.shipOk[e]) openMine[e] = 1;
      const pl = plans(c).find((x) => x.mode === 'ship');
      const planE = pl ? pl.e : -1;
      let curBlock = 0;
      for (const e in openMine) {
        // an edge next to my line that the pirate now closes
        const ed = c.T.edges[e];
        const touch = [ed.a, ed.b].some((v) => (st.buildings[v] && st.buildings[v].p === p) || c.T.verts[v].edges.some((x) => st.ships[x] === p));
        if (touch) curBlock += 2.5;
      }
      for (const h of E.pirateHexes(st)) {
        const s = pirateBlock(c, h, mine, riv, planE) + curBlock + stealValue(c, E.pirateVictims(st, p, h)) - 0.5;
        out.push({ a: { t: 'move_pirate', hex: h }, score: s });
      }
    }
    for (const o of out) o.score += 0.001 * hash01(seedOf(st), st.seq, o.a.hex + (o.a.t === 'move_pirate' ? 1000 : 0));
    out.sort((a, b) => b.score - a.score);
    return out;
  }
  function hexText(state, h) {
    const hx = state.hexes[h];
    if (hx.hidden) return 'hex in the mist';
    return TERRAIN[hx.terrain].name.toLowerCase() + (hx.num ? ' (' + hx.num + ')' : '');
  }
  function moveThief(c) {
    const st = c.state, p = c.p;
    if (c.L.deep) {
      const best = thiefOptions(c)[0];
      const a = best.a;
      if (a.t === 'move_pirate') {
        const v = E.pirateVictims(st, p, a.hex);
        return { a, why: 'Send the pirate here' + (v.length ? ': you rob ' + v.map((q) => pname(st, q)).join(' or ') + ', and it' : ': it') + ' blocks ship building on these waters' + '.' };
      }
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
    return { a: { t: 'move_robber', hex: bh }, why: 'Send the robber to the ' + hexText(st, bh) + '.' };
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
        why: 'Raise this settlement into a city: another point, and the corner produces double.' });
    }

    // settlements
    const vSpots = E.settlementSpots(st, p);
    let bestSite = 0;
    if (vSpots.length) {
      let bv = -1, bs = -1;
      for (const v of vSpots) { const s = settlementWorth(c, v); if (s > bs) { bs = s; bv = v; } }
      bestSite = bs;
      const isl = newIslands(c, bv);
      goals.push({ kind: 'settlement', key: 'settlement', cost: COST.settlement, value: bs + winBonus(c, 1 + isl * st.islandBonus),
        a: { t: 'build_settlement', v: bv },
        why: isl ? 'Settle on this new island: a point, more income and +' + st.islandBonus * isl + ' island bonus points.'
          : 'Found a settlement here: a point and more income' + (c.vport[bv] ? ', plus a port.' : '.') });
    }

    // roads and ships
    c.routeGoal = {};
    const rSpots = c.pieces.roads > 0 ? E.roadSpots(st, p) : [];
    const sSpots = c.pieces.ships > 0 ? E.shipSpots(st, p) : [];
    if (rSpots.length || sSpots.length) {
      const per = { road: {}, ship: {} }, whyOf = { road: {}, ship: {} };
      const pls = plans(c);
      for (const mode of ['road', 'ship']) {
        const pl = pls.find((x) => x.mode === mode);
        if (!pl) continue;
        let v = (L.routeW * pl.val * 2) / (2 * pl.d + 4);
        // a voyage to a new island or into the mist: the bonus points are what end the game
        if (pl.isl || pl.kind === 'mist') v *= L.seaBoost || 1;
        if (vSpots.length && pl.val < 1.3 * bestSite) v *= 0.35;
        if (c.pieces.settlements <= 0 && pl.kind === 'site') v *= tSpots.length ? 0.3 : 0.05;
        per[mode][pl.e] = v;
        whyOf[mode][pl.e] = planWhy(c, pl);
      }
      const lr = longRoute(c, rSpots, sSpots);
      if (lr) {
        per[lr.mode][lr.e] = (per[lr.mode][lr.e] || 0) + lr.value;
        whyOf[lr.mode][lr.e] = st.longestRoute === p ? 'Lengthen your trade route: a rival is close to taking the Longest Route from you.'
          : lr.takes ? 'This gives you the Longest Route, worth 2 points.' : 'Lengthen your line of roads and ships towards the Longest Route (2 points).';
      }
      for (const mode of ['road', 'ship']) {
        let be = -1, bv = 0;
        for (const e in per[mode]) if (per[mode][e] > bv) { bv = per[mode][e]; be = +e; }
        if (be < 0) continue;
        const g = { kind: mode, key: mode, cost: COST[mode], value: bv, a: { t: 'build_' + mode, e: be }, why: whyOf[mode][be] };
        c.routeGoal[mode] = g;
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
      const r = c.rate[k] + 0.4 * c.goldRate;
      if (r >= 0.12) tProd = Math.max(tProd, m / r);
      else tTrade += (m * 3.5) / Math.max(0.5, c.totalRate);
    }
    return Math.min(12, tProd + tTrade);
  }

  /* Bank trades that would complete `cost` right now: { trades, waste } or null. */
  function bankPlan(c, cost) {
    const st = c.state, hand = c.hand, mem = c.mem;
    const missing = [];
    for (const k in cost) for (let i = hand[k]; i < cost[k]; i++) missing.push(k);
    if (!missing.length) return { trades: [], waste: 0 };
    if (missing.length > c.L.maxSupply - mem.supply) return null;
    const needN = {};
    for (const k of missing) needN[k] = (needN[k] || 0) + 1;
    for (const k in needN) if (st.supply[k] < needN[k] || mem.gave[k]) return null;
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
      trades.push({ t: 'supply_trade', give: sets[i].k, get: missing[i] });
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
    if (n <= 7) return 0;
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
    // wood is in every route piece; wool and ore go into ships and cities
    return 0.4 + 2.4 / c.ratio[k] + (k === 'wood' ? 0.3 : 0) - 0.15 * Math.max(0, i - 3);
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
  /* `n` cards to take from `pool` (the supply) that help me most. */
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
    let thief = 0;
    if (c.L.deep) { const o = thiefOptions(c)[0]; thief = o ? o.score : 0; }
    else {
      const stakes = hexStakes(c);
      thief = st.robber >= 0 && stakes[st.robber][p] ? 6 : 3;
    }
    let army = 0;
    const k = c.pl.knights + 1;
    const holder = st.largestArmy;
    if (holder !== p && k >= SF.ARMY_MIN && (holder == null || k > st.players[holder].knights)) army = 20 + winBonus(c, SF.AWARD_VP);
    else if (holder !== p) army = armyValue(c, 0) * 0.5;
    else army = armyValue(c, 0) * 0.3;
    return { thief, army, total: Math.max(0, thief) * 0.8 + army };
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
        const s = g.total - 3.5;
        out.push({ a: { t: 'play', card }, score: s,
          why: g.army >= 20 ? 'Play a Knight: it gives you the Largest Army (2 points) and moves the robber or pirate.'
            : 'Play a Knight: move the robber or pirate onto a rival and steal a card' + (g.army > 1 ? ', and it counts towards the Largest Army.' : '.') });
      } else if (card === 'road_building') {
        const rg = c.routeGoal || {};
        let best = 0;
        for (const m of ['road', 'ship']) if (rg[m]) best = Math.max(best, rg[m].value);
        if (best <= 0) continue;
        out.push({ a: { t: 'play', card }, score: 1.8 * best + 2 - 6,
          why: 'Play Road Building: two free roads or ships, straight towards your next settlement site.' });
      } else if (card === 'invention') {
        const take = mostUseful(c, st.supply, 2);
        const res = [];
        for (const k in take) for (let i = 0; i < take[k]; i++) res.push(k);
        if (res.length !== 2) continue;
        let s = 0;
        const G = c.F1;
        if (G) {
          let miss = 0;
          for (const k in G.cost) miss += Math.max(0, G.cost[k] - c.hand[k]);
          let fill = 0;
          for (const k in G.cost) fill += Math.min(take[k] || 0, Math.max(0, G.cost[k] - c.hand[k]));
          if (miss > 0 && fill >= miss) s = Math.min(G.value, 300) * 0.5;
          else s = fill * 2.5;
        }
        s = Math.max(s, 4) - 5;
        out.push({ a: { t: 'play', card, res }, score: s,
          why: 'Play Invention for ' + E.listCards(take) + (G ? ': it gets you closer to ' + goalName(G) + '.' : '.') });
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

  // ---------------------------------------------------------------- moving a ship
  function shipMoveCandidate(c) {
    const st = c.state, p = c.p;
    if (!c.myTurn || st.shipMoved) return null;
    const movable = E.movableShips(st, p);
    if (!movable.length) return null;
    const base = plans(c).find((x) => x.mode === 'ship');
    const baseScore = base ? base.score : 0;
    const myLen = st.routeLen[p] || 0;
    let best = null;
    for (const from of movable) {
      // a ship at an open end only leads somewhere if the best ship plan does not start from its tip
      st.ships[from] = null;
      let after;
      try {
        const sub = makeSubCtx(c);
        const pls = routePlans(sub).filter((x) => x.mode === 'ship');
        after = pls[0] || null;
        if (after && after.e !== from) {
          // where would that leave me after the move?
          st.ships[after.e] = p;
          try {
            const sub2 = makeSubCtx(c);
            const pl2 = routePlans(sub2).filter((x) => x.mode === 'ship')[0];
            const len = E.routeLength(st, p);
            const gain = (pl2 ? Math.max(pl2.score, after.val / (1 + 0.5 * Math.max(0, after.d - 1))) : after.val) - baseScore;
            let s = gain * 0.6;
            if (st.longestRoute === p && len < myLen) s -= 15;
            if (!best || s > best.score) best = { a: { t: 'move_ship', from, to: after.e }, score: s - 3, pl: after };
          } finally { st.ships[after.e] = null; }
        }
      } finally { st.ships[from] = p; }
    }
    if (!best || best.score <= 0) return null;
    if (!E.shipMoveTargets(st, p, best.a.from).includes(best.a.to)) return null;
    return { a: best.a, score: best.score, why: 'Sail a ship from the end of a line that leads nowhere to ' + (best.pl.kind === 'mist' ? 'the edge of the mist' : 'a course towards a better settlement site') + ': moving it costs nothing.' };
  }
  /* A context for the same player after a hypothetical change to the pieces (keeps hand and weights). */
  function makeSubCtx(c) {
    const s = Object.assign({}, c);
    s.plans = null; s.goals = null; s.stakes = null; s.access = null; s.seaPot = null;
    const st = c.state, T = c.T;
    s.spotOk = new Uint8Array(c.spotOk.length);
    for (let v = 0; v < T.verts.length; v++) {
      if (!c.landV[v] || st.buildings[v]) continue;
      let ok = true;
      for (const u of T.verts[v].adj) if (st.buildings[u]) { ok = false; break; }
      if (ok) s.spotOk[v] = 1;
    }
    s.pieces = E.pieces(st, c.p);
    return s;
  }

  // ---------------------------------------------------------------- trading with players
  function goalName(g) {
    return { city: 'a city', settlement: 'a settlement', road: 'a road', ship: 'a ship', dev: 'a development card' }[g.kind] || 'your next build';
  }
  function missingText(c, g) {
    const m = {};
    for (const k in g.cost) if (c.hand[k] < g.cost[k]) m[k] = g.cost[k] - c.hand[k];
    return E.listCards(m);
  }
  const jitter = (c) => 0.01 * BH.rand(c.box);

  function tryOffer(c, gets, gives, forWhat) {
    const mem = c.mem, st = c.state;
    if (c.second || !c.L.offers || Math.max(mem.nOffers, st.flags.offers) >= c.L.offers || st.flags.offers >= 20) return null;
    const lt = st.lastTrade;
    const justDeclined = st.flags.offers > 0 && lt && lt.from === c.p && !lt.accepted ? lt.to : -1;
    let best = null;
    for (const get of gets) {
      for (const give of gives) {
        if (give === get || c.hand[give] < 1) continue;
        const two = c.L.offer2 && c.ratio[give] >= 3 && c.hand[give] >= 3 && copyValue(c, give, c.hand[give] - 1) <= 2;
        for (const q of c.rivals) {
          if (c.vp[q] >= st.target - c.L.refuseGap || q === justDeclined || (mem.asked[q] || 0) >= (st.players[q].bot ? c.L.perRival || 1 : 1) || mem.tries[q + ':' + get]) continue;
          const has = c.prod.rate[q][get] * 36, makes = c.prod.rate[q][give] * 36;
          if (c.sizes[q] < 3 || has < (c.L.minHas || 3)) continue;
          const like = has + 0.3 * c.sizes[q] - 0.5 * makes - 0.3 * c.threat[q] + (two ? 2 : 0) + jitter(c);
          if (!best || like > best.like) best = { like, q, give, get, n: two ? 2 : 1 };
        }
      }
    }
    if (!best) return null;
    return { a: { t: 'offer_trade', to: best.q, give: one(best.give, best.n), get: one(best.get) },
      why: 'Offer ' + pname(st, best.q) + ' ' + best.n + ' ' + lc(best.give) + ' for 1 ' + lc(best.get) + ': cheaper than the supply, and it gets you closer to ' + forWhat + '.' };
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
      const off = tryOffer(c, gets, spareKinds(c, G), goalName(G));
      if (off) return off;
    }
    return null;
  }

  function offerVerdict(c, from, give, get) {
    for (const k in get) if ((c.hand[k] || 0) < get[k]) return false;
    const L = c.L;
    if (c.vp[from] >= c.state.target - L.refuseGap) return false;
    const h = Object.assign({}, c.hand);
    let lossV = 0, gainV = 0;
    for (const k in get) for (let i = 0; i < get[k]; i++) { lossV += copyValue(c, k, h[k]); h[k]--; }
    for (const k in give) for (let i = 0; i < give[k]; i++) { h[k]++; gainV += copyValue(c, k, h[k]); }
    const sweet = L.accept2 && count(give) > count(get);
    const margin = (sweet ? 0.5 : L.tradeMargin) + (L.deep && c.vp[from] > c.myVp + 1 ? 1.3 : 0);
    return gainV - lossV >= margin;
  }

  /* Bank trades that only make progress (or shrink a hand that a 7 would halve). */
  function progressTrade(c) {
    const mem = c.mem, st = c.state;
    if (mem.supply >= c.L.maxSupply) return null;
    const over = c.handSize > 7;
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
    return { a: { t: 'supply_trade', give: best.k, get },
      why: 'Trade ' + c.ratio[best.k] + ' spare ' + lc(best.k) + ' for 1 ' + lc(get) + (over ? ': you hold more than 7 cards, so a 7 would cost you half' : '') + (G ? ', and it moves you towards ' + goalName(G) + '.' : '.') };
  }

  // ---------------------------------------------------------------- the action phase
  function mainPhase(c) {
    const L = c.L, mem = c.mem;
    if (mem.acts > 60) return { a: { t: 'end_turn' }, why: 'That is enough for one turn.' };
    prepare(c);
    const cands = [];
    for (const g of c.goals) {
      if (!g.plan) continue;
      cands.push({ g, score: scoreGoal(c, g) });
    }
    for (const k of cardCandidates(c)) cands.push(k);
    if (L.deep) { const mv = shipMoveCandidate(c); if (mv) cands.push(mv); }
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

  function preroll(c) {
    const st = c.state, p = c.p;
    if (!st.flags.devPlayed && c.pl.dev.includes('knight') && E.canPlay(st, p, 'knight')) {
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

  /* From a corner, how good is the best site on another island a few ships away (in pips, discounted by distance)? */
  function seaPotential(c, v, homeSet) {
    const st = c.state, T = c.T;
    if (!T.verts[v].edges.some((e) => c.shipOk[e])) return 0;
    const NV = T.verts.length;
    const dist = new Int16Array(NV).fill(99);
    dist[v] = 0;
    const q = [v];
    let best = 0;
    for (let i = 0; i < q.length; i++) {
      const u = q[i];
      if (dist[u] >= 6) continue;
      for (const e of T.verts[u].edges) {
        if (!c.shipOk[e] || st.ships[e] != null || st.roads[e] != null) continue;
        const ed = T.edges[e];
        const w = ed.a === u ? ed.b : ed.a;
        if (dist[w] <= dist[u] + 1) continue;
        dist[w] = dist[u] + 1;
        if (st.buildings[w]) continue;
        q.push(w);
        if (c.hiddenV[w]) best = Math.max(best, (6 + c.hiddenV[w] * 1.5) / (1 + 0.5 * dist[w]));
        if (!c.spotOk[w]) continue;
        const isl = E.vertexIslands(st, w);
        if (!isl.length || isl.every((id) => homeSet[id])) continue;
        const val = spotPips(c, w) + 3.5 * isl.filter((id) => !homeSet[id]).length;
        best = Math.max(best, val / (1 + 0.5 * dist[w]));
      }
    }
    return best;
  }

  function setupBuilding(c, d) {
    const st = c.state, L = c.L;
    const spots = E.setupSpots(st);
    const homeSet = {};
    for (const I of st.islands) if (I.home) homeSet[I.id] = 1;
    // with free placement, my first settlement's island becomes home
    const firstIsl = d.round === 2 ? c.pl.homeIslands.slice() : [];
    if (st.setupRule !== 'home') for (const id of firstIsl) homeSet[id] = 1;
    let bv = spots[0], bs = -Infinity;
    for (const v of spots) {
      const types = {};
      let nt = 0, gold = 0;
      for (const h of c.T.verts[v].hexes) {
        const hx = st.hexes[h];
        if (hx.hidden || !hx.num) continue;
        const r = TERRAIN[hx.terrain].res;
        if (r === 'gold') gold++;
        if (r && !types[r]) { types[r] = 1; nt++; }
      }
      let s = spotPips(c, v) * 1.4 + 0.6 * nt + 0.6 * portBonus(c, v) + 0.12 * expansionPotential(c, v);
      let hs = homeSet;
      if (st.setupRule !== 'home') {
        hs = Object.assign({}, homeSet);
        for (const id of E.vertexIslands(st, v)) hs[id] = 1;
        // a second island at the start is one island bonus fewer later
        if (d.round === 2 && firstIsl.length && !E.vertexIslands(st, v).some((id) => firstIsl.includes(id))) s -= 1.6 * L.seaW;
      }
      s += (L.seaSetup || 0.22) * L.seaW * seaPotential(c, v, hs);
      // a round-two settlement brings its cards straight away
      if (d.round === 2) s += 0.15 * nt + 0.4 * gold;
      if (L.setupNoise) s *= 1 + L.setupNoise * (2 * BH.rand(c.box) - 1);
      if (s > bs) { bs = s; bv = v; }
    }
    return { a: { t: 'place_building', v: bv }, why: 'Found your settlement here: the best mix of likely numbers and different resources still open'
      + (c.vport[bv] ? ', with a port' : '') + '.' };
  }

  function setupRoute(c, d) {
    const st = c.state, p = c.p;
    const spots = E.setupRouteSpots(st);
    let best = null;
    const opts = spots.roads.map((e) => ({ t: 'place_road', e, mode: 'road' })).concat(spots.ships.map((e) => ({ t: 'place_ship', e, mode: 'ship' })));
    for (const o of opts) {
      const arr = o.mode === 'road' ? st.roads : st.ships;
      arr[o.e] = p;
      let s = 0, kind = null;
      try {
        const sub = makeSubCtx(c);
        const pls = routePlans(sub, 0);
        // the best plan along this piece, and a little for the second best
        const along = pls.filter((x) => x.mode === o.mode);
        if (along[0]) { s = along[0].score; kind = along[0]; }
        if (along[1]) s += 0.15 * along[1].score;
      } finally { arr[o.e] = null; }
      if (o.mode === 'ship') s *= 0.92; // a road on the home island is the safer opening
      s += 0.01 * BH.rand(c.box);
      if (c.L.setupNoise) s *= 1 + 0.5 * c.L.setupNoise * (2 * BH.rand(c.box) - 1);
      if (!best || s > best.s) best = { s, o, kind };
    }
    if (!best) return null;
    const why = best.o.mode === 'ship'
      ? 'Launch a ship from your settlement: it heads for ' + (best.kind && best.kind.kind === 'mist' ? 'the mist.' : 'a settlement site across the water.')
      : 'Point your road at the best corner you could settle later.';
    return { a: { t: best.o.t, e: best.o.e }, why };
  }

  // ---------------------------------------------------------------- forced decisions
  function freeRoute(c) {
    const st = c.state, p = c.p;
    prepare(c);
    const rg = c.routeGoal || {};
    let g = null;
    for (const m of ['road', 'ship']) if (rg[m] && (!g || rg[m].value > g.value)) g = rg[m];
    const rSpots = E.roadSpots(st, p), sSpots = E.shipSpots(st, p);
    if (g) {
      const ok = g.kind === 'road' ? rSpots.includes(g.a.e) : sSpots.includes(g.a.e);
      if (ok) return { a: { t: g.kind === 'road' ? 'place_road' : 'place_ship', e: g.a.e }, why: g.why };
    }
    const lr = longRoute(c, rSpots, sSpots);
    if (lr) return { a: { t: lr.mode === 'road' ? 'place_road' : 'place_ship', e: lr.e }, why: 'Lengthen your trade route.' };
    if (rSpots.length) return { a: { t: 'place_road', e: rSpots[0] }, why: 'Lay the free road.' };
    if (sSpots.length) return { a: { t: 'place_ship', e: sSpots[0] }, why: 'Launch the free ship.' };
    return { a: { t: 'skip' }, why: 'There is nowhere to place it.' };
  }

  function forced(c, d) {
    const st = c.state;
    switch (d.type) {
      case 'discard':
        prepare(c);
        return { a: { t: 'discard', cards: leastUseful(c, c.hand, d.count) }, why: 'Discard the cards your plans need least.' };
      case 'gold_pick': {
        prepare(c);
        const cards = mostUseful(c, st.supply, d.count);
        return { a: { t: 'gold', cards }, why: 'Take ' + E.listCards(cards) + ': ' + (c.F1 ? 'it brings ' + goalName(c.F1) + ' closer.' : 'the cards you are shortest of.') };
      }
      case 'move_thief':
        return moveThief(c);
      case 'steal': {
        let bq = d.options[0], bs = -Infinity;
        for (const q of d.options) { const s = c.threat[q] + 0.08 * c.sizes[q] + jitter(c); if (s > bs) { bs = s; bq = q; } }
        return { a: { t: 'steal', target: bq }, why: 'Rob ' + pname(st, bq) + ': they are the bigger threat' + (c.sizes[bq] > 4 ? ' and hold plenty of cards.' : '.') };
      }
      case 'free_route':
        return freeRoute(c);
      case 'trade_response': {
        prepare(c);
        const ok = offerVerdict(c, d.from, d.give, d.get);
        return { a: { t: 'respond', accept: ok }, why: ok ? 'Accept: you get something your plans need for cards you can spare.'
          : (c.vp[d.from] >= st.target - c.L.refuseGap ? 'Decline: ' + pname(st, d.from) + ' is too close to winning to be helped.' : 'Decline: the cards asked for are worth more to you than the ones offered.') };
      }
      default:
        return null;
    }
  }

  // ---------------------------------------------------------------- the beginner
  /* Easy: counts the dots (with a little thought for variety), builds whatever it can afford in a sensible
   * order, heads for the nearest site by road or ship (picking among the closer ones at random), buys a
   * development card now and then, plays cards when it has them, sends the robber anywhere off its own
   * hexes, swaps its biggest pile at the supply when a card or two short and asks a rival for a straight swap. */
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
            if (hx.hidden || !hx.num) continue;
            s += PIPS[hx.num];
            const r = TERRAIN[hx.terrain].res;
            if (r && !seen[r] && !have[r]) { seen[r] = 1; s += 2; }
          }
          return { v, s };
        }).sort((a, b) => b.s - a.s || a.v - b.v);
        const top = spots.slice(0, Math.min(6, spots.length));
        return { a: { t: 'place_building', v: top[BH.randInt(box, top.length)].v } };
      }
      case 'setup_route': {
        const r = setupRoute(c, d);
        const s = E.setupRouteSpots(st);
        if (r && BH.rand(box) < 0.6) return r;
        const list = s.roads.map((e) => ({ t: 'place_road', e })).concat(BH.rand(box) < 0.3 ? s.ships.map((e) => ({ t: 'place_ship', e })) : []);
        if (!list.length) return r;
        return { a: list[BH.randInt(box, list.length)] };
      }
      case 'preroll': {
        if (c.pl.dev.includes('knight') && !st.flags.devPlayed && st.robber >= 0 && hexStakes(c)[st.robber][p] && BH.rand(box) < 0.5) return { a: { t: 'play', card: 'knight' } };
        return { a: { t: 'roll' } };
      }
      case 'trade_response': {
        for (const k in d.get) if (c.hand[k] < d.get[k]) return { a: { t: 'respond', accept: false } };
        const ng = count(d.give), nt = count(d.get);
        let last = false;
        for (const k in d.get) if (c.hand[k] - d.get[k] < 1) last = true;
        const ok = ng >= nt && !last && BH.rand(box) < (ng > nt ? 0.8 : 0.5);
        return { a: { t: 'respond', accept: ok } };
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
      case 'gold_pick': {
        // whatever it has least of
        const h = Object.assign({}, c.hand), lim = Object.assign({}, st.supply), out = {};
        for (let i = 0; i < d.count; i++) {
          let bk = null;
          for (const k of RES) if (lim[k] > 0 && (bk == null || h[k] < h[bk] || (h[k] === h[bk] && BH.rand(box) < 0.4))) bk = k;
          if (!bk) break;
          out[bk] = (out[bk] || 0) + 1; h[bk]++; lim[bk]--;
        }
        return { a: { t: 'gold', cards: out } };
      }
      case 'move_thief': {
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
      case 'free_route': {
        const r = freeRoute(c);
        return r;
      }
      default:
        return null;
    }
  }

  function easyMain(c, coin) {
    const st = c.state, p = c.p, box = c.box, mem = c.mem;
    const end = { a: { t: 'end_turn' }, why: 'End your turn.' };
    if (mem.acts > 25) return end;
    const vSpots = E.settlementSpots(st, p);
    const cSpots = E.citySpots(st, p);
    const dots = (v) => { let n = 0; for (const h of c.T.verts[v].hexes) if (!st.hexes[h].hidden) n += PIPS[st.hexes[h].num] || 0; return n; };
    const pickBest = (list) => {
      let top = -1;
      for (const v of list) top = Math.max(top, dots(v));
      const good = list.filter((v) => dots(v) >= top - 1);
      return good[BH.randInt(box, good.length)];
    };
    // a route plan: one of the three nearest-and-best, the same one all turn
    const pls = plans(c).slice(0, 3);
    const plan = pls.length ? pls[Math.floor(coin('plan') * pls.length)] : null;
    const wishes = [];
    if (cSpots.length && coin('city') < 0.95) wishes.push({ t: 'build_city', cost: COST.city, a: () => ({ t: 'build_city', v: pickBest(cSpots) }) });
    if (vSpots.length && coin('settle') < 0.95) wishes.push({ t: 'build_settlement', cost: COST.settlement, a: () => ({ t: 'build_settlement', v: pickBest(vSpots) }) });
    if (plan && (!vSpots.length || coin('road2') < 0.1) && coin('route') < 0.85) {
      const t = plan.mode === 'road' ? 'build_road' : 'build_ship';
      wishes.push({ t, cost: COST[plan.mode], a: () => ({ t, e: plan.e }) });
    }
    if (st.devDeck.length && coin('dev') < 0.35) wishes.push({ t: 'buy_dev', cost: COST.dev, a: () => ({ t: 'buy_dev' }) });
    if (wishes.length > 1 && coin('muddle') < 0.25) wishes.push(wishes.shift());
    for (const w of wishes) if (E.canAfford(st, p, w.cost)) { const a = w.a(); return { a, why: Bots.describe(st, a) + '.' }; }

    // a card or two short: swap the biggest spare pile at the supply (only when that finishes the job, or the hand is fat)
    const fat = c.handSize >= 8;
    const missingOf = (cost) => { let m = 0; for (const k in cost) m += Math.max(0, cost[k] - c.hand[k]); return m; };
    if (mem.supply < (fat ? 3 : 2) && coin('bank') < 0.9) {
      const order = wishes.slice().sort((a, b) => missingOf(a.cost) - missingOf(b.cost));
      for (const w of order) {
        const missing = [];
        for (const k in w.cost) for (let j = c.hand[k]; j < w.cost[k]; j++) missing.push(k);
        if (!missing.length || st.supply[missing[0]] <= 0 || mem.gave[missing[0]]) continue;
        if (!fat && missing.length > 2 - mem.supply) continue;
        let give = null, pile = 0, sets = 0;
        for (const k of RES) {
          if (mem.got[k]) continue;
          const spare = c.hand[k] - (w.cost[k] || 0);
          sets += Math.floor(Math.max(0, spare) / c.ratio[k]);
          if (spare >= c.ratio[k] && spare > pile) { pile = spare; give = k; }
        }
        if (give && (fat || sets >= missing.length)) {
          const a = { t: 'supply_trade', give, get: missing[0] };
          return { a, why: Bots.describe(st, a) + '.' };
        }
      }
    }
    // one card short: ask a rival, any rival, for a straight swap (once a turn at most)
    if (!c.second && !mem.nOffers && st.flags.offers < 20 && coin('offer') < 0.6) {
      for (const w of wishes) {
        if (missingOf(w.cost) !== 1) continue;
        let get = null;
        for (const k in w.cost) if (c.hand[k] < w.cost[k]) get = k;
        let give = null, pile = 0;
        for (const k of RES) { const spare = c.hand[k] - (w.cost[k] || 0); if (spare > pile && k !== get) { pile = spare; give = k; } }
        const who = c.rivals.filter((q) => c.sizes[q] > 0);
        if (!get || !give || !who.length) continue;
        const a = { t: 'offer_trade', to: who[BH.randInt(box, who.length)], give: one(give), get: one(get) };
        return { a, why: Bots.describe(st, a) + '.' };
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
    // impulse: a route piece with leftover cards
    if (plan && coin('impulse') < 0.5) {
      const t = plan.mode === 'road' ? 'build_road' : 'build_ship';
      if (E.canAfford(st, p, COST[plan.mode])) return { a: { t, e: plan.e }, why: 'Build towards a new site.' };
    }
    return end;
  }

  // ---------------------------------------------------------------- dispatch
  function decide(state, d, L, mem) {
    const c = makeCtx(state, d.player, L, mem);
    if (L.id === 'easy') return easyDecide(c, d);
    switch (d.type) {
      case 'setup_building': return setupBuilding(c, d);
      case 'setup_route': return setupRoute(c, d);
      case 'preroll': return preroll(c);
      case 'main': return mainPhase(c);
      default: return forced(c, d);
    }
  }

  function legal(state, a) {
    if (!a || typeof a !== 'object') return false;
    const c = E.clone(state, false);
    c.log = null;
    try { E.apply(c, a); return true; } catch (err) { return false; }
  }

  function fallback(state, d) {
    const tries = [];
    if (d.type === 'main') tries.push({ t: 'end_turn' });
    if (d.type === 'preroll') tries.push({ t: 'roll' });
    if (d.type === 'trade_response') tries.push({ t: 'respond', accept: false });
    if (d.type === 'free_route') tries.push({ t: 'skip' });
    if (d.type === 'discard') tries.push({ t: 'discard', cards: E.sampleCards(state.players[d.player].hand, d.count, { rng: state.seq | 0 }) });
    if (d.type === 'gold_pick') tries.push({ t: 'gold', cards: E.sampleCards(state.supply, d.count, { rng: state.seq | 0 }) });
    for (const a of tries) if (legal(state, a)) return a;
    const box = { rng: (seedOf(state) ^ Math.imul(state.seq + 3, 40503)) | 0 };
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
    if (p == null) p = d.player;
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
      plans: plans(c).slice(0, 5).map((x) => ({ mode: x.mode, e: x.e, v: x.v, d: x.d, kind: x.kind, isl: x.isl, val: +x.val.toFixed(1) })),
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
      case 'place_road': return d && d.type === 'free_route' ? 'Lay a free road here' : 'Lay a road here';
      case 'place_ship': return d && d.type === 'free_route' ? 'Launch a free ship here' : 'Launch a ship here';
      case 'roll': return 'Roll the dice';
      case 'play': {
        const nm = DEV[a.card] ? DEV[a.card].name : a.card;
        let s = 'Play ' + nm;
        if (a.card === 'invention' && a.res) s += ' (' + a.res.map(lc).join(' and ') + ')';
        else if (a.card === 'monopoly' && a.res) s += ' on ' + lc(a.res);
        return s;
      }
      case 'discard': return 'Discard ' + E.listCards(a.cards);
      case 'gold': return 'Take ' + E.listCards(a.cards) + ' from the supply';
      case 'move_robber': return 'Send the robber to the ' + hexText(st, a.hex);
      case 'move_pirate': return 'Send the pirate to these waters';
      case 'steal': return 'Rob ' + pname(st, a.target);
      case 'respond': return a.accept ? 'Accept the trade' : 'Decline the trade';
      case 'skip': return 'Pass';
      case 'build_road': return 'Build a road';
      case 'build_ship': return 'Build a ship';
      case 'build_settlement': return 'Build a settlement';
      case 'build_city': return 'Raise a settlement into a city';
      case 'buy_dev': return 'Buy a development card';
      case 'move_ship': return 'Move a ship';
      case 'supply_trade': return 'Trade ' + E.tradeRatio(st, me, a.give) + ' ' + lc(a.give) + ' to the supply for 1 ' + lc(a.get);
      case 'offer_trade': return 'Offer ' + pname(st, a.to) + ' ' + E.listCards(a.give) + ' for ' + E.listCards(a.get);
      case 'end_turn': return 'End your turn';
      default: return String(a.t || '');
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
