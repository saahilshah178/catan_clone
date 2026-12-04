/* Corsair Reach — computer opponents (easy / medium / hard) and the hint adviser.
 *
 *   EP.Bots.decide(state, p, level?)   one legal action for E.decision(state) (whose player is p)
 *   EP.Bots.hint(state, p)             { action, why, text } — what the hard bot would do for p, and why
 *   EP.Bots.respondTrade(state, p)     { accept, why } for a waiting trade_response decision of p
 *   EP.Bots.evaluateOffer(state, p, {from, give, get})   would p (hard logic) accept that trade?
 *   EP.Bots.describe(state, a)         short plain-English description of an action
 *   EP.Bots.saveMem(key, p) / loadMem(state, p, mem)
 *                                      carry the per-turn notes (offers and bank trades made this turn)
 *                                      between processes; `key` is the state or {seed, turn} (or {artSeed, turn})
 *   EP.Bots.PROFILE, EP.Bots.stats, EP.Bots._internals (planner pieces, for tests and tuning)
 *
 * Levels:
 *   easy    picks at random among its few best ideas, buys only what it can pay for with at most one
 *           conversion, sometimes ends a phase early, nnow and then offers a trade that completes a build, rarely accepts one, settles on
 *           any spot, places the pirate at random beside a victim.
 *   medium  the full planner with a little noise and a cautious card valuation.
 *   Offers (all levels): at most one a turn, only when that one card completes a build this turn (no gold buy
 *   or 3:1 can supply it), never repeating an offer made in the last three rounds (easy: 15% of those times).
 *   hard    the planner without noise: its one offer a turn may be sweetened (2:1, card+gold, gold) and never
 *           goes to a player about to win; turns spare piles into missing cards; values mission progress
 *           between VP thresholds and the bonus tiles (taking one from a leader counts extra); pirate and
 *           steals weighted by each rival's threat; refuses trades that feed the leader.
 *
 * The level comes from state.players[p].bot ('easy' | 'medium' | 'hard'; anything else plays as hard).
 *
 * The bots read only what a player at the table can see: the chart as explored, buildings, ships and
 * their cargo, the pirate, the mission tracks, everyone's gold and hand SIZE, the supply, and their own hand.
 * They never look at the region bags, the lair stack, the dice generator, the seed or the log, so they
 * play the same on E.viewFor(state, p) as on the full state. Noise is seeded from (artSeed, turn, seq, p).
 *
 * How they think (medium and hard share the planner; easy uses it with noise and fewer tools):
 *  - Action phase: list everything worth buying ("goals": harbor upgrade, settlement, a road towards a
 *    settlement site, a ship, a crew or settler for a known target), price each on one scale
 *    (10 points = 1 victory point), find how to pay for it now (gold buys, Fast Gold, 3:1, player offers)
 *    and take the best, unless saving for something clearly better.
 *  - Movement phase: roll for fish, chase a rival pirate when battle-ready, then give each ship a job
 *    (deliver goods, settle, land crews on a farm or lair, pick up a spice sack or fish haul, take crews
 *    back, fetch cargo at home, explore) by value discounted for the turns it takes (breadth-first search
 *    over sea edges), sail it there (paying a wool for 2 more edges when that reaches the goal) and do
 *    the job on arrival.
 */
(function (root) {
  'use strict';
  const EP = root.EP;
  const BH = root.BH;
  const E = EP.E;
  const Bots = (EP.Bots = {});
  const { RES, LABEL, TERRAIN, COST, MISSIONS, MISSION_IDS, SPICE, SIZE } = EP;
  const PIPS = BH.PIPS;

  /* What separates the levels (tuned with test/ep/sim.js; try --set=hard.key=value there). */
  const PROFILE = {
    easy: {
      id: 'easy', easy: true,
      noise: 0.6, pick: 3, // picks at random among its top `pick` ideas
      pipV: 0.9, cardV: 2.2, disc: 0.7, smooth: 3, exploreV: 6, plan: 0, idle: 0.3,
      offers: 1, offerP: 0.15, accept: 0.1, tradeMargin: 0, refuseGap: 0, deepPirate: false, buyMove: false,
      supplyOk: false, goldSave: 99, chase: 0.5, settleAccept: 0.5, coastSetup: 0, setupNoise: 6,
      ship2: 11, ship3: 5, crewFarm: 9, crewLair: 6, settlerF: 0.75, port: 5,
    },
    medium: {
      id: 'medium',
      noise: 0.15, pick: 1,
      pipV: 1.2, cardV: 2.75, disc: 0.75, smooth: 4, exploreV: 7, plan: 0.5, idle: 0,
      offers: 1, accept: 1, tradeMargin: 0.5, refuseGap: 2, deepPirate: false, buyMove: true,
      supplyOk: true, goldSave: 4, chase: 1, settleAccept: 0.75, coastSetup: 2, setupNoise: 1.5,
      ship2: 11, ship3: 5, crewFarm: 9, crewLair: 6, settlerF: 0.75, port: 5,
    },
    hard: {
      id: 'hard',
      noise: 0, pick: 1,
      pipV: 1.4, cardV: 2.2, disc: 0.8, smooth: 6, exploreV: 7, plan: 1, idle: 0,
      offers: 1, accept: 1, tradeMargin: 0.3, refuseGap: 3, deepPirate: true, buyMove: true,
      supplyOk: true, goldSave: 3, chase: 1, settleAccept: 0.85, coastSetup: 3, setupNoise: 0,
      ship2: 11, ship3: 10, crewFarm: 9, crewLair: 9, settlerF: 0.9, port: 5,
      tileW: 1, defend: 1, progress: true, setupW: false, race: false, smartOffer: false,
    },
  };
  Bots.PROFILE = PROFILE;
  Bots.stats = { fallbacks: 0, errors: 0, lastError: null };

  // ---------------------------------------------------------------- small helpers
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const lc = (k) => (LABEL[k] || k).toLowerCase();
  const pname = (state, q) => state.players[q].name;
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const cnt = (arr, x) => { let n = 0; for (const y of arr) if (y === x) n++; return n; };
  const cardsText = (o) => E.listCards(o);

  function hash(a, b, c, d) {
    let t = (a ^ Math.imul(b + 1, 0x9e3779b1) ^ Math.imul(c + 1, 40503) ^ Math.imul(d + 7, 0x85ebca6b)) | 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) | 0;
  }

  // ---------------------------------------------------------------- per-turn memory
  const MEM = new Map();
  const memKey = (state, p) => (state.seed != null ? 's' + (state.seed >>> 0) : 'a' + (state.artSeed | 0)) + ':' + state.turn + ':' + p;
  // offers made in earlier turns of this game (so a declined offer is not repeated for a few rounds)
  const RECENT = new Map();
  const gameKey = (state, p) => (state.seed != null ? 's' + (state.seed >>> 0) : 'a' + (state.artSeed | 0)) + ':' + p;
  function getMem(state, p, create) {
    const k = memKey(state, p);
    let m = MEM.get(k);
    if (m && state.seq != null && state.seq < m.seq) { MEM.delete(k); m = null; }
    if (!m) {
      const prev = RECENT.get(gameKey(state, p)) || [];
      m = { offers: [], gave: {}, got: {}, seq: state.seq || 0, recent: prev.filter((x) => x[1] <= state.turn && x[1] > state.turn - 3 * state.players.length) };
      if (create) {
        MEM.set(k, m);
        if (MEM.size > 80) MEM.delete(MEM.keys().next().value);
      }
    }
    if (!m.recent) m.recent = [];
    return m;
  }
  /* The notes for p's current turn (offers and bank trades made, and the offers of the last few rounds).
   * `key` is the state or {seed, turn} / {artSeed, turn}. */
  Bots.saveMem = function (key, p) {
    const m = MEM.get(memKey(key, p));
    return m ? JSON.parse(JSON.stringify(m)) : null;
  };
  Bots.loadMem = function (state, p, m) {
    if (!m || typeof m !== 'object') return;
    const c = JSON.parse(JSON.stringify(m));
    MEM.set(memKey(state, p), c);
    if (Array.isArray(c.recent)) RECENT.set(gameKey(state, p), c.recent.slice());
  };
  function note(mem, d, a, state) {
    mem.seq = state.seq || 0;
    if (!a || d.type !== 'action') return;
    if (a.type === 'offer_trade') {
      mem.offers.push(JSON.stringify([a.give, a.get, a.to]));
      mem.recent.push([JSON.stringify([a.give, a.get]), state.turn]);
      const gk = gameKey(state, d.p);
      RECENT.set(gk, mem.recent.slice());
      if (RECENT.size > 200) RECENT.delete(RECENT.keys().next().value);
    }
    if (a.type === 'supply_trade') { mem.gave[a.give] = 1; mem.got[a.get] = 1; }
  }

  // ---------------------------------------------------------------- topology extras
  const XCACHE = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function extras(T) {
    let x = XCACHE && XCACHE.get(T);
    if (x) return x;
    const enb = T.edges.map((ed) => {
      const out = [];
      for (const v of [ed.a, ed.b]) for (const e2 of T.verts[v].edges) if (e2 !== ed.id && !out.includes(e2)) out.push(e2);
      return out;
    });
    x = { enb };
    if (XCACHE) XCACHE.set(T, x);
    return x;
  }

  // ---------------------------------------------------------------- context
  const BASE_W = { wood: 1.0, brick: 0.85, wool: 1.15, wheat: 1.1, ore: 1.15 };
  // what each card is worth at the start: wheat is scarce on the starting island (two fields) and harbor
  // settlements, settlers and settlements all need it; ore and wool make crews
  const SETUP_W = { wood: 0.8, brick: 0.75, wool: 1.1, wheat: 1.45, ore: 1.3 };

  function makeCtx(state, p, L, mem) {
    const T = E.topo(state);
    const c = { state, p, L, mem, T, X: extras(T), P: state.players.length };
    c.pl = state.players[p];
    c.hand = c.pl.hand;
    c.gold = c.pl.gold;
    c.box = { rng: hash(state.artSeed | 0, state.turn | 0, state.seq | 0, p) };
    // the turn-part is ours: as player 1, or as player 2 in a game of 5 to 8 players
    c.myTurn = state.phase === 'play' && E.actor(state) === p && !state.pending.length;
    c.inMove = c.myTurn && state.step === 'movement';
    c.pieces = E.pieces(state, p);
    c.abil = E.abilities(state, p);
    c.baseMP = EP.SHIP_MP + c.abil.swift;
    c.vp = state.players.map((_, q) => E.vp(state, q));
    c.myVp = c.vp[p];
    c.target = state.target || EP.TARGET;
    let lead = -1, lv = -1;
    for (let q = 0; q < c.P; q++) if (q !== p && c.vp[q] > lv) { lv = c.vp[q]; lead = q; }
    c.leader = lead;
    c.leaderVp = lv;
    c.maxVp = Math.max(lv, c.myVp);
    c.left = c.target - c.maxVp;
    c.pipV = L.pipV * clamp(c.left / 12, 0.25, 1.1);
    c.cardV = L.cardV;
    const pips = E.pips(state, p);
    c.rate = pips;
    c.resW = {};
    const sc = L.scarce == null ? 0.5 : L.scarce;
    for (const r of RES) c.resW[r] = BASE_W[r] * (1 + sc * clamp(1 - pips[r] / 5, 0, 1)) / (1 + sc / 2);
    c.goldV = 0.42 * c.cardV;
    c.handSize = E.handSize(state, p);
    // threat: how dangerous each rival is (used by the pirate, trades and tile races)
    c.threat = c.vp.map((v, q) => (q === p ? 0 : 1 + 0.25 * Math.max(0, v - c.myVp) + (v >= c.target - 4 ? 1 : 0) + (v >= c.target - 2 ? 2 : 0)));
    c.myShips = state.ships.filter((s) => s.p === p);
    c.myHarbors = [];
    state.buildings.forEach((b, v) => { if (b && b.p === p && b.kind === 'harbor') c.myHarbors.push(v); });
    // sea edges and edges that explore (computed once)
    const n = T.edges.length;
    c.sea = new Uint8Array(n);
    c.expl = new Uint8Array(n);
    let hiddenN = 0, regionN = 0;
    state.hexes.forEach((x) => { if (x.region === 'parrot' || x.region === 'goose') { regionN++; if (x.hidden) hiddenN++; } });
    c.hiddenFrac = regionN ? hiddenN / regionN : 0;
    for (let e = 0; e < n; e++) {
      if (E.shipEdgeOk(state, e)) { c.sea[e] = 1; if (hiddenN && E.explores(state, e)) c.expl[e] = 1; }
    }
    c.anchors = E.anchors(state);
    return c;
  }
  const noise = (c, amp) => (amp ? (BH.rand(c.box) - 0.5) * 2 * amp : 0);

  // ---------------------------------------------------------------- sea distances
  /* Forward distances (edges) from a ship's edge; a path never continues from an edge that explores. */
  function bfsFrom(c, start) {
    const n = c.T.edges.length;
    const dist = new Int16Array(n).fill(-1);
    dist[start] = 0;
    const q = [start];
    for (let i = 0; i < q.length; i++) {
      const e = q[i];
      if (e !== start && c.expl[e]) continue;
      for (const e2 of c.X.enb[e]) {
        if (!c.sea[e2] || dist[e2] >= 0) continue;
        dist[e2] = dist[e] + 1;
        q.push(e2);
      }
    }
    return dist;
  }
  /* Distances to the nearest goal edge (reverse search: an exploring edge can only be the last one). */
  function bfsTo(c, goals) {
    const n = c.T.edges.length;
    const dist = new Int16Array(n).fill(-1);
    const q = [];
    for (const g of goals) if (dist[g] < 0) { dist[g] = 0; q.push(g); }
    for (let i = 0; i < q.length; i++) {
      const e = q[i];
      for (const e2 of c.X.enb[e]) {
        if (!c.sea[e2] || dist[e2] >= 0 || c.expl[e2]) continue;
        dist[e2] = dist[e] + 1;
        q.push(e2);
      }
    }
    return dist;
  }
  function seaEdgesAtVerts(c, vs) {
    const out = [];
    for (const v of vs) for (const e of c.T.verts[v].edges) if (c.sea[e] && !out.includes(e)) out.push(e);
    return out;
  }
  const seaEdgesAtHex = (c, h) => seaEdgesAtVerts(c, c.T.hexes[h].v);
  function frontier(c) {
    if (c._front) return c._front;
    const out = [];
    for (let e = 0; e < c.expl.length; e++) if (c.expl[e]) out.push(e);
    return (c._front = out);
  }

  // ---------------------------------------------------------------- valuations
  /* Points for player q moving k spaces along mission track m (10 = one victory point). */
  function trackGain(c, q, m, k) {
    const st = c.state;
    const vps = MISSIONS[m].vp;
    const max = vps.length - 1;
    const pos = st.missions[m][q];
    const np = Math.min(max, pos + k);
    if (np <= pos) return 0;
    let g = 10 * (vps[np] - vps[pos]) + c.L.smooth * (np - pos);
    const holder = E.missionHolder(st, m);
    if (holder !== q) {
      const hp = holder == null ? 0 : st.missions[m][holder];
      if (np > hp) {
        g += 10;
        if (holder != null && c.L.tileW) g += 3 * c.L.tileW * (c.threat[holder] - 1 + 0.5);
      }
    } else if (c.L.tileW) {
      // I hold it: moving further ahead protects it from the nearest chaser
      let chase = 0;
      st.missions[m].forEach((x, r) => { if (r !== q && x > chase) chase = x; });
      if (chase >= pos - 1) g += 2 * c.L.tileW;
    }
    return g;
  }
  const marginal = (c, m, have, k) => trackGain(c, c.p, m, have + k) - trackGain(c, c.p, m, have);

  function goodsAboard(c) {
    let fish = 0, spice = 0;
    for (const s of c.myShips) for (const x of s.cargo) { if (x === 'fish') fish++; else if (x === 'spice') spice++; }
    return { fish, spice };
  }

  /* Points a settlement on vertex v is worth to me (VP + production + harbor potential). */
  function vertexValue(c, v, setup) {
    const st = c.state;
    let prod = 0, gold = 0;
    const kinds = {};
    for (const h of c.T.verts[v].hexes) {
      const x = st.hexes[h];
      if (x.hidden) continue;
      const res = TERRAIN[x.terrain] && TERRAIN[x.terrain].res;
      if (res && x.num) { prod += PIPS[x.num] * c.resW[res]; kinds[res] = 1; }
      if (x.terrain === 'gold' && x.lair && x.lair.captured && x.num) gold += PIPS[x.num];
    }
    const div = Object.keys(kinds).length;
    let val = (setup ? 0 : 10) + c.pipV * (prod + 0.9 * gold) + 0.8 * div;
    if (E.isCoastal(st, v) && c.pieces.harbors > 0) val += c.L.coastSetup ? 2 + c.L.coastSetup * 0.5 : 1;
    return val;
  }

  /* Vertices where a settler could found a settlement now (legal spot reachable from the sea). */
  function settleSpots(c) {
    if (c._settle) return c._settle;
    const st = c.state, T = c.T;
    const out = [];
    if (c.pieces.settlements > 0) {
      for (const vt of T.verts) {
        const v = vt.id;
        if (st.buildings[v] || vt.adj.some((u) => st.buildings[u])) continue;
        if (!vt.edges.some((e) => c.sea[e])) continue;
        if (!E.vertexBuildable(st, v, c.p)) continue;
        out.push({ v, value: vertexValue(c, v) });
      }
    }
    out.sort((a, b) => b.value - a.value);
    return (c._settle = out);
  }

  function lairValue(c, h, k) {
    const x = c.state.hexes[h];
    if (!x.lair || x.lair.captured) return 0;
    const have = x.lair.crews.length;
    const room = EP.LAIR_CREWS - have;
    const land = Math.min(k, room);
    if (land <= 0) return 0;
    const mine = cnt(x.lair.crews, c.p);
    const total = have + land;
    const others = new Set(x.lair.crews.filter((q) => q !== c.p)).size;
    let base = mine ? 0 : trackGain(c, c.p, 'lairs', 1) + 2 * c.goldV;
    const myCrews = mine + land;
    const heroP = clamp((myCrews + 0.5) / (total + 0.5 * (others + 1)), 0.15, 1);
    base += heroP * (trackGain(c, c.p, 'lairs', mine ? 1 : 2) - trackGain(c, c.p, 'lairs', mine ? 0 : 1)) + 2;
    if (total >= EP.LAIR_CREWS) return base;
    // someone has to bring the rest: likelier when others are already investing
    const pDone = have >= 1 ? 0.55 : 0.3;
    return base * pDone - 1.5 * land;
  }

  function farmValue(c, h) {
    const x = c.state.hexes[h];
    let v = 0;
    if (x.spice === 'swift') v += c.abil.swift ? 3 : 7;
    else if (x.spice === 'fastgold') v += c.abil.fastgold ? 2 : 4;
    else v += c.abil.pirate.length ? 1.5 : 3;
    if (x.sacks > 0 && !x.taken.includes(c.p)) v += 0.8 * marginal(c, 'spice', goodsAboard(c).spice, 1);
    return v;
  }

  // ---------------------------------------------------------------- ship jobs
  /* Every job ship s could take: {kind, goals:[edges], value, key, hex?, v?, why}. */
  function shipJobs(c, s) {
    const st = c.state;
    const jobs = [];
    const used = E.cargoUsed(s.cargo);
    const free = EP.SHIP_SLOTS - used;
    const crews = cnt(s.cargo, 'crew');
    const fish = cnt(s.cargo, 'fish'), spice = cnt(s.cargo, 'spice');
    const aboard = goodsAboard(c);
    if (fish + spice) {
      const v = marginal(c, 'fish', 0, fish) + marginal(c, 'spice', 0, spice);
      jobs.push({ kind: 'deliver', goals: seaEdgesAtVerts(c, c.anchors), value: v + 4, key: 'deliver' + s.id });
    }
    if (s.cargo.includes('settler')) {
      for (const sp of settleSpots(c).slice(0, 12)) jobs.push({ kind: 'settle', goals: seaEdgesAtVerts(c, [sp.v]), value: sp.value, key: 'v' + sp.v, v: sp.v });
    }
    st.hexes.forEach((x, h) => {
      if (x.hidden) return;
      if (crews && x.terrain === 'spice' && !x.crews.includes(c.p)) jobs.push({ kind: 'farm', goals: seaEdgesAtHex(c, h), value: farmValue(c, h), key: 'f' + h, hex: h });
      if (crews && x.terrain === 'gold' && x.lair && !x.lair.captured && x.lair.crews.length < EP.LAIR_CREWS) {
        const v = lairValue(c, h, crews);
        if (v > 0) jobs.push({ kind: 'lair', goals: seaEdgesAtHex(c, h), value: v, key: 'l' + h, hex: h });
      }
      if (free >= 1 && x.terrain === 'spice' && x.crews.includes(c.p) && !x.taken.includes(c.p) && x.sacks > 0) {
        jobs.push({ kind: 'sack', goals: seaEdgesAtHex(c, h), value: 0.8 * marginal(c, 'spice', aboard.spice, 1), key: 's' + h, hex: h });
      }
      if (free >= 2 && x.terrain === 'fish' && x.fish && !(st.pirate && st.pirate.hex === h)) {
        jobs.push({ kind: 'fish', goals: seaEdgesAtHex(c, h), value: 0.8 * marginal(c, 'fish', aboard.fish, 1), key: 'h' + h, hex: h });
      }
      if (free >= 1 && x.terrain === 'gold' && x.lair && x.lair.captured && x.lair.crews.includes(c.p)) {
        jobs.push({ kind: 'recover', goals: seaEdgesAtHex(c, h), value: 3 + (crewDemand(c) > 0 ? 3 : 0), key: 'r' + h, hex: h });
      }
    });
    // fetch cargo waiting at home, or go home to be loaded
    if (c.myHarbors.length && !(fish + spice)) {
      let v = 0, why = '';
      const at = [];
      const demand = crewDemand(c);
      for (const hv of c.myHarbors) {
        const hc = st.buildings[hv].cargo;
        if (hc.includes('settler') && used === 0 && settleSpots(c).length) { v = Math.max(v, 0.7 * settleSpots(c)[0].value); why = 'settler'; at.push(hv); }
        else if (hc.includes('crew') && free >= 1 && !s.cargo.includes('settler') && demand + crews > 0) { v = Math.max(v, 6); why = why || 'crew'; at.push(hv); }
        else if (used === 0 && hc.some((x) => x === 'fish' || x === 'spice')) {
          const g = marginal(c, 'fish', 0, cnt(hc, 'fish')) + marginal(c, 'spice', 0, cnt(hc, 'spice'));
          if (g > 0) { v = Math.max(v, g + 2); why = why || 'goods'; at.push(hv); }
        }
      }
      if (!v && !s.cargo.includes('settler') && demand > crews && c.pieces.crews > 0) { v = 3.5; why = 'reload'; }
      if (!v && !s.cargo.length && c.pieces.settlers > 0 && settleSpots(c).length && settleSpots(c)[0].value > 14) { v = 3; why = 'reload'; }
      if (v) jobs.push({ kind: 'home', goals: seaEdgesAtVerts(c, at.length ? at : c.myHarbors), value: v, key: 'home' + s.id, what: why });
    }
    // explore: reveals hexes (a card or 2 gold each) and finds new targets
    if (c.hiddenFrac > 0 && !(fish + spice)) {
      let v = c.L.exploreV * (0.45 + 0.55 * c.hiddenFrac);
      if (s.cargo.includes('settler') && !settleSpots(c).length) v += 4;
      if (crews && !jobs.some((j) => j.kind === 'farm' || j.kind === 'lair')) v += 3;
      jobs.push({ kind: 'explore', goals: frontier(c), value: v, key: 'x' + s.id });
    }
    return jobs;
  }

  // how many more crews I could use (open farms + lair room) beyond the ones already travelling
  function crewDemand(c) {
    if (c._crewDemand != null) return c._crewDemand;
    const st = c.state;
    let farms = 0, lairs = 0;
    st.hexes.forEach((x) => {
      if (x.hidden) return;
      if (x.terrain === 'spice' && !x.crews.includes(c.p)) farms++;
      if (x.terrain === 'gold' && x.lair && !x.lair.captured) {
        const room = EP.LAIR_CREWS - x.lair.crews.length;
        if (room > 0) lairs += x.lair.crews.length ? Math.min(room, 2) : 1;
      }
    });
    let travelling = 0;
    for (const s of c.myShips) travelling += cnt(s.cargo, 'crew');
    for (const v of c.myHarbors) travelling += cnt(c.state.buildings[v].cargo, 'crew');
    c._crewDemand = Math.max(0, Math.min(farms + lairs, 4) - travelling);
    c._crewFarms = farms;
    return c._crewDemand;
  }

  function etaOf(c, s, d) {
    if (d < 0) return Infinity;
    if (d === 0) return 0;
    let avail;
    if (c.inMove) avail = s.done ? 0 : s.mp;
    else if (c.myTurn) avail = c.baseMP;
    else avail = 0;
    if (d <= avail) return 0;
    return 1 + Math.ceil((d - avail) / c.baseMP);
  }

  // fewest edges any rival's empty ship needs to reach one of the goal edges
  function rivalReach(c, goals) {
    if (!c._rivalDist) {
      c._rivalDist = [];
      for (const s of c.state.ships) if (s.p !== c.p && !s.cargo.length) c._rivalDist.push(bfsFrom(c, s.e));
    }
    let m = Infinity;
    for (const d of c._rivalDist) for (const g of goals) if (d[g] >= 0 && d[g] < m) m = d[g];
    return m;
  }

  /* The best job for each of my ships (greedy assignment, one ship per target). */
  function assignJobs(c) {
    if (c._assign) return c._assign;
    const L = c.L;
    const cand = [];
    for (const s of c.myShips) {
      const dist = bfsFrom(c, s.e);
      for (const j of shipJobs(c, s)) {
        let best = -1;
        for (const g of j.goals) if (dist[g] >= 0 && (best < 0 || dist[g] < best)) best = dist[g];
        if (best < 0) continue;
        const eta = etaOf(c, s, best);
        let score = j.value * Math.pow(L.disc, eta) - 0.15 * best + noise(c, L.noise * 3);
        // a haul a rival's empty ship reaches first is not worth the trip
        if (L.race && j.kind === 'fish' && rivalReach(c, j.goals) < best) score *= 0.3;
        cand.push({ s, j, d: best, eta, score });
      }
    }
    cand.sort((a, b) => b.score - a.score);
    const out = new Map();
    const taken = new Set();
    for (const x of cand) {
      if (out.has(x.s.id)) continue;
      if (x.j.kind !== 'explore' && x.j.kind !== 'deliver' && x.j.kind !== 'home' && taken.has(x.j.key)) continue;
      if (x.score <= 0) continue;
      out.set(x.s.id, x);
      taken.add(x.j.key);
    }
    return (c._assign = out);
  }

  // ---------------------------------------------------------------- paying for things
  /* How to afford `cost` now: {steps:[actions], penalty} or null. Uses gold buys, Fast Gold and 3:1. */
  function payPlan(c, cost, allowBank) {
    const st = c.state;
    const hand = Object.assign({}, c.hand);
    let gold = c.gold;
    let buys = EP.MAX_GOLD_BUYS - st.flags.goldBuys;
    let fg = Math.max(0, c.abil.fastgold - st.flags.fastGold);
    const bank = Object.assign({}, st.supply);
    const steps = [];
    let penalty = 0;
    const missing = [];
    for (const r of RES) for (let i = hand[r] || 0; i < (cost[r] || 0); i++) missing.push(r);
    if (!missing.length) return { steps, penalty: 0 };
    if (!c.myTurn || st.step !== 'action') return null;
    missing.sort((a, b) => c.resW[b] - c.resW[a]);
    for (const r of missing) {
      if (bank[r] <= 0) return null;
      const spare = (k) => (hand[k] || 0) - (cost[k] || 0);
      if (buys > 0 && gold >= 2) {
        steps.push({ type: 'gold_buy', get: r });
        gold -= 2; buys--; hand[r]++; bank[r]--; penalty += 2 * c.goldV;
        continue;
      }
      if (buys > 0 && gold === 1 && fg > 0) {
        let t = null;
        for (const k of RES) if (spare(k) >= 1 && (!t || c.resW[k] * 1 / spare(k) < c.resW[t] / spare(t))) t = k;
        if (t) {
          steps.push({ type: 'fast_gold', give: t });
          steps.push({ type: 'gold_buy', get: r });
          hand[t]--; fg--; gold -= 1; buys--; hand[r]++; bank[r]--; penalty += c.goldV + c.resW[t] * c.cardV;
          continue;
        }
      }
      if (allowBank) {
        let t = null;
        for (const k of RES) {
          if (k === r || spare(k) < 3 || (c.mem && c.mem.got[k])) continue;
          if (!t || c.resW[k] < c.resW[t]) t = k;
        }
        if (t) {
          steps.push({ type: 'supply_trade', give: t, get: r });
          hand[t] -= 3; hand[r]++; bank[r]--; penalty += 2 * c.resW[t] * c.cardV;
          continue;
        }
      }
      return null;
    }
    return { steps, penalty };
  }
  function costPts(c, cost) {
    let n = 0;
    for (const k in cost) n += (k === 'gold' ? c.goldV : c.resW[k] * c.cardV) * cost[k];
    return n;
  }
  function missingCount(c, cost) {
    let n = 0;
    for (const r of RES) n += Math.max(0, (cost[r] || 0) - (c.hand[r] || 0));
    return n;
  }

  // ---------------------------------------------------------------- action-phase goals
  function roadPlans(c) {
    const st = c.state, T = c.T, p = c.p;
    if (c.pieces.roads <= 0) return [];
    const nv = T.verts.length;
    const dist = new Int8Array(nv).fill(-1);
    const first = new Int32Array(nv).fill(-1);
    const dq = [];
    const net = (v) => { const b = st.buildings[v]; if (b && b.p === p) return true; if (b) return false; return T.verts[v].edges.some((e) => st.roads[e] === p); };
    for (let v = 0; v < nv; v++) if (net(v)) { dist[v] = 0; dq.push(v); }
    for (let i = 0; i < dq.length; i++) {
      const u = dq[i];
      if (dist[u] >= 3) continue;
      const b = st.buildings[u];
      if (b && b.p !== p) continue;
      for (const e of T.verts[u].edges) {
        if (st.roads[e] != null) continue;
        if (!E.edgeBuildable(st, e, p)) continue;
        const ed = T.edges[e];
        const w = ed.a === u ? ed.b : ed.a;
        if (dist[w] >= 0) continue;
        dist[w] = dist[u] + 1;
        first[w] = dist[u] === 0 ? e : first[u];
        dq.push(w);
      }
    }
    const out = [];
    for (let v = 0; v < nv; v++) {
      if (dist[v] < 1 || first[v] < 0) continue;
      if (st.buildings[v] || T.verts[v].adj.some((u) => st.buildings[u])) continue;
      if (!E.vertexBuildable(st, v, p)) continue;
      out.push({ v, d: dist[v], e: first[v], value: vertexValue(c, v) });
    }
    return out;
  }

  function bestShipEdge(c, opts) {
    let best = null, bs = -Infinity;
    const fd = frontier(c).length ? bfsTo(c, frontier(c)) : null;
    for (const o of opts) {
      if (o.scrap != null) continue;
      let s = 0;
      if (c.expl[o.e]) s += 6;
      if (fd && fd[o.e] >= 0) s -= 0.3 * fd[o.e];
      s -= 2 * E.shipsOn(c.state, o.e).length;
      if (s > bs) { bs = s; best = o; }
    }
    return best;
  }

  /* A good place for a new crew or settler: a ship by a harbor with room (ready to sail) or a harbor. */
  function bestPlace(c, opts, piece) {
    let best = null, bs = -Infinity;
    const st = c.state;
    for (const o of opts) {
      if (o.evict) continue;
      let s = 0;
      if (o.to.ship != null) {
        const sh = E.ship(st, o.to.ship);
        s += 3;
        if (piece === 'crew' && sh.cargo.includes('crew')) s += 1;
        if (piece === 'crew' && sh.cargo.includes('settler')) s -= 5;
      }
      if (s > bs) { bs = s; best = o; }
    }
    return best;
  }

  function actionGoals(c) {
    if (c._goals) return c._goals;
    const st = c.state, p = c.p, L = c.L;
    const goals = [];
    const pc = c.pieces;
    // harbor upgrades: +1 VP net, plus a new port
    for (const v of E.harborUpgradeSpots(st, p)) {
      const port = c.myHarbors.length < 2 ? L.port : 2;
      goals.push({ key: 'harbor', a: { type: 'build_harbor', v }, cost: COST.harbor, value: 10 + port + 0.3 * vertexValue(c, v, true),
        why: 'Upgrade a coastal settlement to a harbor settlement: +1 victory point (2 instead of 1)' + (c.myHarbors.length < 2 ? ' and a second port for building ships, crews and settlers' : '') + '.' });
    }
    for (const v of E.settlementSpots(st, p)) {
      goals.push({ key: 'settlement', a: { type: 'build_settlement', v }, cost: COST.settlement, value: vertexValue(c, v),
        why: 'Build a settlement at the end of your road: +1 victory point and more production.' });
    }
    if (pc.settlements > 0) {
      const plans = roadPlans(c).sort((a, b) => (b.value / b.d) - (a.value / a.d));
      if (plans.length) {
        const r = plans[0];
        const v = (r.value - costPts(c, COST.settlement)) * Math.pow(0.6, r.d) - (r.d - 1) * costPts(c, COST.road) * 0.5;
        goals.push({ key: 'road', a: { type: 'build_road', e: r.e }, cost: COST.road, value: v + costPts(c, COST.road) * 0.4,
          why: 'Build a road toward a free settlement spot ' + plural(r.d, 'road') + ' away.' });
      }
    }
    // ships: nothing moves without them
    const nShips = c.myShips.length;
    if (pc.ships > 0) {
      const opts = E.shipBuildOptions(st, p);
      const e = opts.length ? bestShipEdge(c, opts) : null;
      if (e) {
        let v = nShips === 0 ? 22 : nShips === 1 ? L.ship2 : L.ship3;
        if (c.myShips.every((s) => s.cargo.includes('settler') || s.cargo.includes('fish'))) v += 4;
        if (c.myHarbors.some((hv) => st.buildings[hv].cargo.length)) v += 4;
        if (c.hiddenFrac < 0.15 && nShips >= 2) v -= 3;
        if (c.expl[e.e]) v += 4;
        goals.push({ key: 'ship', a: { type: 'build_ship', e: e.e }, cost: COST.ship, value: v,
          why: nShips === 0 ? 'Build a ship: you have none at sea, and every mission needs one.' : c.expl[e.e] ? 'Build a ship on an edge that explores new waters at once (explorer\'s reward).' : 'Build another ship to carry more crews, settlers and goods.' });
      }
    }
    // crews for open farms and lairs
    if (pc.crews > 0 && crewDemand(c) > 0) {
      const o = bestPlace(c, E.crewTargets(st, p), 'crew');
      if (o) {
        const farms = c._crewFarms;
        let v = farms ? L.crewFarm : L.crewLair;
        if (nShips === 0) v -= 3;
        goals.push({ key: 'crew', a: Object.assign({ type: 'build_crew' }, o), cost: COST.crew, value: v, why: crewWhy(c, o) });      }
    }
    // settlers for good settle spots
    if (pc.settlers > 0 && pc.settlements > 0) {
      let travelling = 0;
      for (const s of c.myShips) if (s.cargo.includes('settler')) travelling++;
      for (const hv of c.myHarbors) if (st.buildings[hv].cargo.includes('settler')) travelling++;
      const spots = settleSpots(c);
      if (!travelling && spots.length) {
        const o = bestPlace(c, E.settlerTargets(st, p), 'settler');
        if (o) {
          const v = spots[0].value * L.settlerF - (nShips === 0 ? 4 : 0) - (o.to.ship == null ? 2 : 0);
          goals.push({ key: 'settler', a: Object.assign({ type: 'build_settler' }, o), cost: COST.settler, value: v,
            why: 'Build a settler: a ship can carry it to a free spot on new land and found a settlement there.' });
        }
      }
    }
    for (const g of goals) g.score = g.value - costPts(c, g.cost) + noise(c, L.noise * 4);
    goals.sort((a, b) => b.score - a.score);
    return (c._goals = goals);
  }

  function crewWhy(c, o) {
    const st = c.state;
    let lair = -1, most = 0;
    st.hexes.forEach((x, h) => { if (!x.hidden && x.lair && !x.lair.captured && x.lair.crews.length > most && x.lair.crews.length < EP.LAIR_CREWS) { most = x.lair.crews.length; lair = h; } });
    let crewsAboard = 0;
    if (o.to.ship != null) crewsAboard = cnt(E.ship(st, o.to.ship).cargo, 'crew');
    const where = o.to.ship != null ? 'on your ship' : 'at your harbor settlement';
    if (c._crewFarms) {
      return 'Build a crew ' + where + ': landed on a spice farm it gives you the farm\'s ability for the rest of the game and lets you load a spice sack to deliver.';
    }
    if (lair >= 0) {
      const need = EP.LAIR_CREWS - most;
      const mine = crewsAboard + 1;
      return 'Build a crew ' + where + ': a pirate lair already holds ' + plural(most, 'crew') + ', and ' + (mine >= need ? (need === 1 ? 'one more' : 'your ' + mine + ' crews') + ' will capture it' : 'every crew there brings it closer to capture') + ' (gold and a step on the Pirate Lairs track for everyone with a crew there).';
    }
    return 'Build a crew ' + where + ': three crews landed on a pirate lair capture it, and each player with a crew there moves up the Pirate Lairs track.';
  }

  /* Card wishes: how much I want one more / one fewer card of each kind. */
  function cardWorth(c) {
    if (c._worth) return c._worth;
    const need = {};
    for (const r of RES) need[r] = 0;
    const gl = actionGoals(c).filter((g) => g.score > 0).slice(0, 2);
    for (const g of gl) for (const r in g.cost) if (r !== 'gold') need[r] = Math.max(need[r], g.cost[r]);
    const w = {};
    for (const r of RES) {
      const have = c.hand[r] || 0;
      const base = c.resW[r] * c.cardV;
      w[r] = {
        gain: base * (have < need[r] ? 1.6 : have > need[r] + 1 ? 0.7 : 1),
        loss: base * (have <= need[r] ? 1.6 : have > need[r] + 2 ? 0.6 : 0.9),
      };
    }
    return (c._worth = { w, need });
  }

  // ---------------------------------------------------------------- decisions: setup
  function setupHarbor(c) {
    const st = c.state;
    const spots = E.setupSpots(st);
    const fr = frontier(c);
    const fd = fr.length ? bfsTo(c, fr) : null;
    const ad = bfsTo(c, seaEdgesAtVerts(c, c.anchors));
    let best = null, bs = -Infinity;
    const scored = [];
    for (const v of spots) {
      let s = setupProd(c, v, {}) + (c.L.partner ? c.L.partner * bestPartner(c, v) : 0);
      let df = 99, da = 99;
      for (const e of c.T.verts[v].edges) {
        if (!c.sea[e]) continue;
        if (fd && fd[e] >= 0) df = Math.min(df, fd[e]);
        if (ad[e] >= 0) da = Math.min(da, ad[e]);
      }
      s -= 0.6 * Math.min(df, 10) + 0.4 * Math.min(da, 10);
      s += noise(c, c.L.setupNoise);
      scored.push({ v, s });
      if (s > bs) { bs = s; best = v; }
    }
    if (c.L.easy) { scored.sort((a, b) => b.s - a.s); best = scored[BH.randInt(c.box, Math.min(4, scored.length))].v; }
    return { a: { type: 'place', v: best }, why: 'Found your harbor settlement here: ' + hexList(c, best) + ', and your ships launch close to the Council Isle and the unexplored waters.' };
  }
  function setupSettlement(c) {
    const st = c.state;
    const spots = E.setupSpots(st);
    const hv = st.setup.harbor[c.p];
    const have = {};
    if (hv != null) for (const h of c.T.verts[hv].hexes) { const r = TERRAIN[st.hexes[h].terrain] && TERRAIN[st.hexes[h].terrain].res; if (r) have[r] = 1; }
    const scored = [];
    for (const v of spots) {
      let s = setupProd(c, v, have);
      if (E.isCoastal(st, v)) s += c.L.coastSetup;
      s += noise(c, c.L.setupNoise);
      scored.push({ v, s });
    }
    scored.sort((a, b) => b.s - a.s);
    const pick = c.L.easy ? scored[BH.randInt(c.box, Math.min(4, scored.length))] : scored[0];
    const coast = E.isCoastal(st, pick.v);
    return { a: { type: 'place', v: pick.v }, why: 'Found your settlement here: ' + hexList(c, pick.v) + (coast && !c.L.easy ? '; it is on the coast, so it can later become a second harbor settlement' : '') + '.' };
  }
  function setupRoad(c, d) {
    const st = c.state, T = c.T;
    let best = null, bs = -Infinity;
    for (const e of E.setupSpots(st)) {
      const ed = T.edges[e];
      const u = ed.a === d.v ? ed.b : ed.a;
      let s = 0;
      for (const e2 of T.verts[u].edges) {
        if (e2 === e) continue;
        const ed2 = T.edges[e2];
        const w = ed2.a === u ? ed2.b : ed2.a;
        if (st.buildings[w] || T.verts[w].adj.some((x) => st.buildings[x]) || !E.vertexBuildable(st, w, c.p)) continue;
        s = Math.max(s, vertexValue(c, w, true));
      }
      s += noise(c, c.L.setupNoise * 0.5);
      if (s > bs) { bs = s; best = e; }
    }
    return { a: { type: 'place', e: best }, why: 'Lay your road toward a free spot where a second settlement can go.' };
  }
  function setupShip(c) {
    const fr = frontier(c);
    const fd = fr.length ? bfsTo(c, fr) : null;
    let best = null, bs = Infinity;
    for (const e of E.setupSpots(c.state)) {
      let s = fd && fd[e] >= 0 ? fd[e] : 50;
      if (c.expl[e]) s -= 5;
      s += noise(c, c.L.easy ? 3 : 0);
      if (s < bs) { bs = s; best = e; }
    }
    return { a: { type: 'place', e: best }, why: 'Launch your ship (with its settler) on the side facing the unexplored waters.' };
  }
  // production of a starting spot, in weighted pips; resources the player already has count less
  function setupProd(c, v, have) {
    const st = c.state, L = c.L;
    let s = 0;
    const kinds = {};
    for (const h of c.T.verts[v].hexes) {
      const x = st.hexes[h];
      const r = TERRAIN[x.terrain] && TERRAIN[x.terrain].res;
      if (!r || !x.num) continue;
      s += PIPS[x.num] * (L.setupW ? SETUP_W[r] : L.flatW ? 1 : BASE_W[r]) * (have[r] ? (L.setupDup || 0.85) : 1.2);
      if (!have[r]) kinds[r] = 1;
    }
    return s + (L.setupDiv == null ? 0.5 : L.setupDiv) * Object.keys(kinds).length;
  }
  // the best settlement spot left on the starting island to go with a harbor at v (hard looks ahead)
  function bestPartner(c, v) {
    const st = c.state;
    const have = {};
    for (const h of c.T.verts[v].hexes) { const r = TERRAIN[st.hexes[h].terrain] && TERRAIN[st.hexes[h].terrain].res; if (r) have[r] = 1; }
    const scores = [];
    for (const u of E.startVerts(st)) {
      if (u === v || st.buildings[u] || c.T.verts[u].adj.some((w) => st.buildings[w] || w === v)) continue;
      if (!E.vertexBuildable(st, u, c.p)) continue;
      scores.push(setupProd(c, u, have) + (E.isCoastal(st, u) ? c.L.coastSetup : 0));
    }
    scores.sort((a, b) => b - a);
    // rivals pick before my settlement: expect roughly the (players)th best spot to be left
    return scores.length ? scores[Math.min(scores.length - 1, Math.max(0, c.P - 2))] : 0;
  }
  function hexList(c, v) {
    const parts = [];
    for (const h of c.T.verts[v].hexes) {
      const x = c.state.hexes[h];
      const r = TERRAIN[x.terrain] && TERRAIN[x.terrain].res;
      if (r && x.num) parts.push(lc(r) + ' on ' + x.num);
    }
    return parts.length ? 'it collects ' + parts.join(', ') : 'it is on the coast';
  }

  // ---------------------------------------------------------------- decisions: forced
  function discard(c, d) {
    const hand = Object.assign({}, c.hand);
    const out = {};
    if (c.L.easy) {
      const cards = E.sampleCards(hand, d.count, c.box);
      return { a: { type: 'discard', cards }, why: 'Discard ' + cardsText(cards) + '.' };
    }
    const { need } = cardWorth(c);
    for (let i = 0; i < d.count; i++) {
      let best = null, bv = Infinity;
      for (const r of RES) {
        if (!hand[r]) continue;
        const extra = hand[r] - need[r];
        const v = c.resW[r] * (extra > 0 ? 1 / (1 + 0.5 * extra) : 2.5);
        if (v < bv) { bv = v; best = r; }
      }
      hand[best]--;
      out[best] = (out[best] || 0) + 1;
    }
    return { a: { type: 'discard', cards: out }, why: 'Discard ' + cardsText(out) + ' and keep the cards you need for your next build.' };
  }

  function pirateScore(c, h) {
    const st = c.state, T = c.T, L = c.L;
    let s = 0;
    const victims = E.pirateVictims(st, c.p, h);
    let steal = 0, victim = -1;
    for (const q of victims) {
      const n = E.handSize(st, q);
      const v = (n > 0 ? 2.5 : 1) * (L.deepPirate ? c.threat[q] : (q === c.leader ? 1.5 : 1));
      if (v > steal) { steal = v; victim = q; }
    }
    s += steal;
    const es = T.hexes[h].e;
    for (const sh of st.ships) {
      if (sh.p === c.p || !es.includes(sh.e)) continue;
      const goods = sh.cargo.some((x) => x === 'fish' || x === 'spice') ? 1.5 : 1;
      s += 0.8 * goods * (L.deepPirate ? c.threat[sh.p] : 1);
    }
    const x = st.hexes[h];
    if (x.terrain === 'fish' && x.fish) {
      // scatters the haul: good unless my ship is about to take it
      const mine = c.myShips.some((sh) => es.includes(sh.e) || T.hexes[h].v.some((v) => T.edges[sh.e].a === v || T.edges[sh.e].b === v));
      s += mine ? -3 : 1.5;
    }
    if (L.deepPirate) {
      // sitting beside an anchor taxes every delivery of the rivals
      if (T.hexes[h].v.some((v) => c.anchors.includes(v))) s += 1.2;
      // a shoal under the pirate cannot gather fish
      if (x.terrain === 'fish') s += 0.4;
      // keep my own routes free: rivals' pirates are gone while mine is out, but my ships near it gain nothing
    }
    return { s, victim };
  }
  function placePirate(c, d) {
    const st = c.state;
    const hexes = E.pirateHexes(st);
    let best = null;
    const scored = hexes.map((h) => Object.assign({ h }, pirateScore(c, h)));
    if (c.L.easy) {
      const withV = scored.filter((x) => x.victim >= 0);
      const pool = withV.length ? withV : scored;
      best = pool[BH.randInt(c.box, pool.length)];
    } else {
      for (const x of scored) { x.s += noise(c, c.L.noise); if (!best || x.s > best.s) best = x; }
    }
    const who = best.victim >= 0 ? ' and rob ' + pname(st, best.victim) : '';
    return { a: { type: 'pirate', hex: best.h }, why: 'Sail your pirate ship to these waters' + who + (c.L.easy ? '' : ': rival ships beside it pay you no gold, but must pay the supply tribute to move on') + '.' };
  }
  function stealDecision(c, d) {
    const st = c.state;
    let best = d.options[0], bv = -Infinity;
    for (const q of d.options) {
      const n = E.handSize(st, q);
      let v = (n > 0 ? 2 + 0.1 * n : 0.8) * (c.L.deepPirate ? c.threat[q] : 1);
      if (c.L.easy) v = BH.rand(c.box);
      if (v > bv) { bv = v; best = q; }
    }
    return { a: { type: 'steal', victim: best }, why: 'Rob ' + pname(st, best) + (best === c.leader ? ', who leads' : '') + '.' };
  }

  function offerGain(c, from, give, get) {
    // give = what `from` hands me; get = what I hand over
    const { w } = cardWorth(c);
    let g = 0;
    for (const k in give) g += k === 'gold' ? c.goldV * give[k] : w[k].gain * give[k];
    for (const k in get) g -= k === 'gold' ? c.goldV * get[k] : w[k].loss * get[k];
    return g;
  }
  function tradeVerdict(c, from, give, get) {
    const st = c.state, L = c.L;
    if (!E.canAfford(st, c.p, get)) return { accept: false, why: 'Decline: you do not have what ' + pname(st, from) + ' asks for.' };
    if (L.easy) {
      const ok = BH.rand(c.box) < L.accept && offerGain(c, from, give, get) >= 0;
      return { accept: ok, why: ok ? 'Accept the trade.' : 'Decline the trade.' };
    }
    if (c.vp[from] >= c.target - L.refuseGap) return { accept: false, why: 'Decline: ' + pname(st, from) + ' has ' + c.vp[from] + ' points and is close to winning.' };
    let g = offerGain(c, from, give, get);
    if (L.defend && from === c.leader && c.vp[from] > c.myVp) g -= 1.5 * (c.vp[from] - c.myVp);
    const ok = g > L.tradeMargin;
    return { accept: ok, why: ok ? 'Accept: you get ' + cardsText(give) + ', which you need more than the ' + cardsText(get) + ' you give.' : 'Decline: the trade helps ' + pname(st, from) + ' more than you.' };
  }

  // ---------------------------------------------------------------- decisions: action phase
  function actionPhase(c) {
    const st = c.state, L = c.L, p = c.p;
    const end = { a: { type: 'end_actions' }, why: 'Nothing worth buying now: set sail.' };
    const goals = actionGoals(c);
    // feasible now (possibly after conversions)
    const feas = [];
    for (const g of goals) {
      if (g.score <= 0 && !(L.easy && g.value > 0)) continue;
      const plan = payPlan(c, g.cost, L.supplyOk);
      if (!plan) continue;
      if (L.easy && plan.steps.length > 1) continue;
      feas.push({ g, plan, s: g.score - plan.penalty });
    }
    feas.sort((a, b) => b.s - a.s);
    if (L.easy) {
      if (BH.rand(c.box) < L.idle) return end;
      const pool = feas.filter((x) => x.s > -2).slice(0, L.pick);
      if (pool.length) {
        const x = pool[BH.randInt(c.box, pool.length)];
        return x.plan.steps.length ? { a: x.plan.steps[0], why: convWhy(c, x.plan.steps[0], x.g) } : { a: x.g.a, why: x.g.why };
      }
      const o = goals.length && goals[0].value > 0 ? makeOffer(c, goals[0]) : null;
      return o || handCare(c) || end;
    }
    // the best goal overall, charging the not-yet-affordable for the cards still missing
    let top = null, ts = -Infinity;
    for (const g of goals) {
      const s = g.score - missingCount(c, g.cost) * 2.2;
      if (s > ts) { ts = s; top = g; }
    }
    for (const x of feas) {
      if (x.s <= 0) continue;
      if (top && x.g !== top && L.plan && ts > x.s + 3) {
        // would buying this delay the top goal? (it uses cards the top goal needs)
        let clash = false;
        for (const r in x.g.cost) if ((top.cost[r] || 0) > 0 && (c.hand[r] || 0) - x.g.cost[r] < (top.cost[r] || 0)) clash = true;
        if (clash && ts - x.s > 6 * L.plan) continue;
      }
      if (x.plan.steps.length) return { a: x.plan.steps[0], why: convWhy(c, x.plan.steps[0], x.g) };
      return { a: x.g.a, why: x.g.why };
    }
    // nothing buyable: try a player trade toward the top goal, then spend spare gold on it
    if (top && top.score > 0) {
      let o = makeOffer(c, top);
      if (!o && L.smartOffer) {
        for (const g of goals.slice(0, 4)) if (g !== top && g.score > 0 && (o = makeOffer(c, g))) break;
      }
      if (o) return o;
      if (L.progress && missingCount(c, top.cost) <= 2) {
        // turn a pile of spare cards into what the top goal lacks
        const { need } = cardWorth(c);
        let spare = null;
        for (const r of RES) if ((top.cost[r] || 0) === 0 && (c.hand[r] || 0) - need[r] >= 3 && !(c.mem && c.mem.got[r]) && (!spare || c.hand[r] > c.hand[spare])) spare = r;
        if (spare) {
          for (const r of RES) {
            if ((top.cost[r] || 0) > (c.hand[r] || 0) && st.supply[r] > 0 && !(c.mem && c.mem.gave[r])) return { a: { type: 'supply_trade', give: spare, get: r }, why: 'Trade 3 spare ' + lc(spare) + ' to the supply for 1 ' + lc(r) + ' toward ' + goalName(top) + '.' };
          }
        }
      }
      if (c.gold >= L.goldSave && st.flags.goldBuys < EP.MAX_GOLD_BUYS && c.handSize < 7) {
        for (const r of RES) {
          if ((top.cost[r] || 0) > (c.hand[r] || 0) && st.supply[r] > 0) return { a: { type: 'gold_buy', get: r }, why: 'Buy 1 ' + lc(r) + ' with 2 gold toward ' + goalName(top) + '.' };
        }
      }
    }
    return handCare(c) || end;
  }
  function goalName(g) {
    return { harbor: 'a harbor settlement', settlement: 'a settlement', road: 'a road', ship: 'a ship', crew: 'a crew', settler: 'a settler' }[g.key] || 'your next build';
  }
  function convWhy(c, a, g) {
    const toward = goalName(g);
    if (a.type === 'gold_buy') return 'Buy 1 ' + lc(a.get) + ' with 2 gold, so you can afford ' + toward + '. ' + g.why;
    if (a.type === 'supply_trade') return 'Trade 3 ' + lc(a.give) + ' to the supply for 1 ' + lc(a.get) + ', so you can afford ' + toward + '. ' + g.why;
    if (a.type === 'fast_gold') return 'Sell 1 ' + lc(a.give) + ' for 1 gold (Fast Gold) to make up 2 gold for a purchase toward ' + toward + '.';
    return g.why;
  }
  // too many cards when a 7 comes means losing half: turn spares into gold or something useful
  function handCare(c) {
    const st = c.state, L = c.L;
    if (L.easy || c.handSize <= 7) return null;
    const { need } = cardWorth(c);
    let spare = null;
    for (const r of RES) if ((c.hand[r] || 0) - need[r] >= 3 && (!spare || c.hand[r] > c.hand[spare])) spare = r;
    if (spare && !(c.mem && c.mem.got[spare])) {
      let want = null;
      for (const r of RES) if (r !== spare && st.supply[r] > 0 && (c.hand[r] || 0) < need[r] && (!want || c.resW[r] > c.resW[want])) want = r;
      return { a: { type: 'supply_trade', give: spare, get: want || 'gold' }, why: 'You hold ' + c.handSize + ' cards: trade 3 ' + lc(spare) + ' for 1 ' + (want ? lc(want) : 'gold') + ' so a 7 costs you less.' };
    }
    if (st.flags.fastGold < c.abil.fastgold) {
      let r = null;
      for (const k of RES) if ((c.hand[k] || 0) > need[k] && (!r || c.hand[k] > c.hand[r])) r = k;
      if (r) return { a: { type: 'fast_gold', give: r }, why: 'Sell a spare ' + lc(r) + ' for 1 gold (Fast Gold): fewer cards at risk on a 7.' };
    }
    return null;
  }
  /* At most one offer a turn, and only one that completes `goal` right now (it lacks exactly one card that
   * no gold buy or 3:1 trade can supply). An offer made in the last three rounds is not repeated. */
  function makeOffer(c, goal) {
    const st = c.state, L = c.L;
    if (st.p2 != null) return null;   // player 2 (5 to 8 players) trades only with the supply
    if (!L.offers || st.flags.offers >= L.offers || (c.mem && c.mem.offers.length >= L.offers)) return null;
    if (!c.mem && st.flags.offers) return null;
    if (missingCount(c, goal.cost) !== 1) return null;
    if (L.offerP != null && BH.rand(c.box) >= L.offerP) return null;
    const r = RES.find((k) => (goal.cost[k] || 0) > (c.hand[k] || 0));
    const { need } = cardWorth(c);
    const room = (k) => (c.hand[k] || 0) - (goal.cost[k] || 0); // cards of k the goal leaves over
    const spare = RES.filter((k) => k !== r && room(k) >= 1).sort((a, b) => (room(b) - need[b]) - (room(a) - need[a]) || c.resW[a] - c.resW[b]);
    const tries = [];
    for (const g of spare) tries.push({ give: { [g]: 1 }, get: { [r]: 1 } });
    if (L.id === 'hard') {
      // sweeten: two spare cards, or a spare card and a gold, or gold alone
      for (const g of spare) if (room(g) >= 2) tries.push({ give: { [g]: 2 }, get: { [r]: 1 } });
      if (c.gold >= 1) for (const g of spare) tries.push({ give: { [g]: 1, gold: 1 }, get: { [r]: 1 } });
      if (c.gold >= 2) tries.push({ give: { gold: 2 }, get: { [r]: 1 } });
      if (c.gold >= 3) tries.push({ give: { gold: 3 }, get: { [r]: 1 } });
    }
    // nobody about to win gets a card from me: then ask the likeliest other player alone
    const danger = c.vp.some((v, q) => q !== c.p && v >= c.target - L.refuseGap);
    let to = 'all';
    if (danger) {
      let best = -1, bp = -1;
      for (let q = 0; q < c.P; q++) {
        if (q === c.p || c.vp[q] >= c.target - L.refuseGap || E.handSize(st, q) === 0) continue;
        const pp = E.pips(st, q)[r];
        if (pp > bp) { bp = pp; best = q; }
      }
      if (best < 0) return null;
      to = best;
    }
    const recent = c.mem ? c.mem.recent.map((x) => x[0]) : [];
    for (const t of tries) {
      if (recent.includes(JSON.stringify([t.give, t.get]))) continue;
      return { a: { type: 'offer_trade', to, give: t.give, get: t.get }, why: 'Offer ' + cardsText(t.give) + ' for ' + cardsText(t.get) + (to === 'all' ? '' : ' to ' + pname(st, to)) + ': that one card completes ' + goalName(goal) + ' this turn.' };
    }
    return null;
  }

  // ---------------------------------------------------------------- decisions: movement phase
  function loadChoice(c) {
    const st = c.state, L = c.L;
    const assign = assignJobs(c);
    for (const s of c.myShips) {
      const opts = E.loadOptions(st, s.id);
      if (!opts.length) continue;
      const job = assign.get(s.id);
      const by = (t) => opts.filter((a) => a.type === t);
      const dl = by('deliver');
      if (dl.length) {
        const f = cnt(s.cargo, 'fish'), k = cnt(s.cargo, 'spice');
        return { a: dl[0], why: 'Deliver ' + [f ? plural(f, 'fish haul') : '', k ? plural(k, 'spice sack') : ''].filter(Boolean).join(' and ') + ' to the Council: ' + (f ? 'Fish for the Council' : 'Spices for the Council') + ' track moves up.' };
      }
      const se = by('settle');
      if (se.length) {
        const spots = settleSpots(c);
        const best = spots.length ? spots[0].value : 0;
        let pick = null, pv = -Infinity;
        for (const a of se) { const v = vertexValue(c, a.v); if (v > pv) { pv = v; pick = a; } }
        const target = job && job.j.kind === 'settle' && se.some((a) => a.v === job.j.v);
        const accept = L.easy ? BH.rand(c.box) < 0.7 : (target || pv >= L.settleAccept * best || c.myVp + 1 >= c.target);
        if (pick && accept) return { a: target ? se.find((a) => a.v === job.j.v) : pick, why: 'Put your settler ashore here: a new settlement (+1 victory point)' + (/collects/.test(hexList(c, pick.v)) ? ' collecting ' + hexList(c, pick.v).replace('it collects ', '') : ' on the coast') + '.' };
      }
      const cf = by('crew_to_farm');
      if (cf.length) {
        const h = cf[0].hex;
        return { a: cf[0], why: 'Land a crew on this spice farm: you gain ' + SPICE[st.hexes[h].spice].name + ' and may load its spice sack.' };
      }
      const ls = by('load_spice');
      if (ls.length) return { a: ls[0], why: 'Load your spice sack from this farm; deliver it to the Council Isle for the spice track.' };
      const cl = by('crew_to_lair');
      for (const a of cl) {
        const x = st.hexes[a.hex];
        const crews = cnt(s.cargo, 'crew');
        const completes = x.lair.crews.length + crews >= EP.LAIR_CREWS;
        const isJob = job && job.j.kind === 'lair' && job.j.hex === a.hex;
        const easyGo = L.easy && BH.rand(c.box) < 0.6;
        if (completes || isJob || easyGo) {
          const n = x.lair.crews.length + 1;
          return { a, why: 'Land a crew on the pirate lair (' + n + ' of 3)' + (n >= 3 ? ': the third crew captures it at the end of your turn, worth gold and a step on the Pirate Lairs track.' : ': when three crews are there the lair falls and everyone with a crew there moves up the Pirate Lairs track.') };
        }
      }
      const lf = by('load_fish');
      if (lf.length && !s.cargo.length) return { a: lf[0], why: 'Load the fish haul: deliver it to the Council Isle for the fish track.' };
      const lcw = by('load_crew');
      if (lcw.length) return { a: lcw[0], why: 'Take your crew back aboard from the captured lair, ready for the next farm or lair.' };
      // harbor exchanges: pick up what is waiting at home
      const ex = by('exchange').filter((a) => !a.toHarbor.length && a.toShip.length);
      if (ex.length) {
        const used = E.cargoUsed(s.cargo);
        let pick = null;
        for (const a of ex) {
          if (a.toShip.includes('settler') && used === 0 && settleSpots(c).length) { pick = a; break; }
          if (!a.toShip.includes('settler') && a.toShip.every((x) => x === 'crew') && crewDemand(c) + cnt(s.cargo, 'crew') > 0 && !s.cargo.includes('fish')) {
            if (!pick || a.toShip.length > pick.toShip.length) pick = a;
          }
        }
        // fish hauls and spice sacks left on the quay: take them aboard for delivery
        if (!pick) {
          for (const a of ex) {
            if (!a.toShip.every((x) => x === 'fish' || x === 'spice')) continue;
            if (!pick || a.toShip.length > pick.toShip.length) pick = a;
          }
        }
        const word = (x) => (x === 'settler' ? 'the settler' : x === 'crew' ? 'a crew' : x === 'fish' ? 'the fish haul' : 'a spice sack');
        if (pick) return { a: pick, why: 'Load ' + pick.toShip.map(word).join(' and ') + ' from your harbor settlement onto the ship.' };
      }
    }
    return null;
  }

  function moveChoice(c) {
    const st = c.state, L = c.L;
    const assign = assignJobs(c);
    const ordered = [];
    for (const s of c.myShips) {
      if (s.done || s.mp <= 0) continue;
      const x = assign.get(s.id);
      if (!x) continue;
      ordered.push(x);
    }
    const act = st.flags.activeShip;
    ordered.sort((a, b) => (b.s.id === act) - (a.s.id === act) || b.score - a.score);
    for (const x of ordered) {
      const s = x.s, j = x.j;
      if (act != null && s.id !== act && s.moved) continue;
      const gd = bfsTo(c, j.goals);
      const here = gd[s.e];
      if (here === 0) continue; // at the goal: loads handle it
      const targets = E.shipMoveTargets(st, s.id);
      let best = null, bs = Infinity;
      for (const t of targets) {
        const g = gd[t.e];
        if (g < 0) continue;
        let sc = g + (t.tribute ? 0.7 : 0) + 0.01 * t.cost + noise(c, L.easy ? 1.5 : 0);
        if (t.explores && g > 0) sc -= 0.4;
        if (sc < bs) { bs = sc; best = t; }
      }
      const herev = here < 0 ? Infinity : here;
      if (!best || gd[best.e] >= herev) continue;
      // a wool buys two more edges: worth it when that reaches the goal this turn
      if (L.buyMove && !s.extra && (c.hand.wool || 0) > 0 && gd[best.e] > 0 && j.value >= (L.id === 'hard' ? 6 : 8)) {
        const more = bfsFrom(c, s.e);
        let reach = false;
        for (const g of j.goals) if (more[g] > s.mp && more[g] <= s.mp + EP.SHIP_MP_PAID - EP.SHIP_MP) { reach = true; break; }
        const woolSpare = (c.hand.wool || 0) > (L.id === 'hard' ? 0 : 1) || j.value >= 14;
        if (reach && woolSpare && !targets.some((t) => gd[t.e] === 0)) {
          return { a: { type: 'buy_move', ship: s.id }, why: 'Pay 1 wool so this ship sails 6 edges instead of 4 and reaches ' + jobText(c, j) + ' this turn.' };
        }
      }
      return { a: { type: 'move_ship', ship: s.id, e: best.e }, why: 'Sail ' + (gd[best.e] === 0 ? 'to ' : 'toward ') + jobText(c, j) + (best.tribute ? ' (paying 1 gold tribute at the pirate)' : '') + (best.explores ? '; the voyage explores new waters' : '') + '.' };
    }
    return null;
  }
  function jobText(c, j) {
    switch (j.kind) {
      case 'deliver': return 'an anchor of the Council Isle to deliver your goods';
      case 'settle': return 'a free spot where your settler can found a settlement';
      case 'farm': return 'the ' + SPICE[c.state.hexes[j.hex].spice].name + ' spice farm to land a crew';
      case 'lair': return 'the pirate lair to land your crew' + (c.state.hexes[j.hex].lair.crews.length ? ' beside the crews already there' : '');
      case 'sack': return 'your spice farm to load a spice sack';
      case 'fish': return 'the fish haul on shoal ' + c.state.hexes[j.hex].shoal;
      case 'recover': return 'the captured lair to take your crew back';
      case 'home': return 'your harbor settlement to ' + (j.what === 'settler' ? 'pick up the settler' : j.what === 'crew' ? 'pick up the crews' : j.what === 'goods' ? 'pick up the goods waiting on the quay' : 'take on new crews or a settler');
      case 'explore': return 'the unexplored waters (each hex you discover pays a card or 2 gold)';
      default: return 'its goal';
    }
  }

  function movementPhase(c) {
    const st = c.state, L = c.L, p = c.p;
    const end = { a: { type: 'end_turn' }, why: 'Your ships are where they should be: end your turn.' };
    // the fish roll comes before or after a ship's move, never in the middle (it would end that ship's
    // movement): roll first, or between ships, never while a ship is under way
    const act = st.flags.activeShip != null ? E.ship(st, st.flags.activeShip) : null;
    const underWay = !!(act && act.moved && !act.done);
    if (!st.flags.fishRolled && !underWay && (!L.easy || BH.rand(c.box) < 0.8)) {
      const shoals = st.hexes.filter((x) => !x.hidden && x.terrain === 'fish' && !x.fish).length;
      if (shoals) return { a: { type: 'fish_roll' }, why: 'Roll for fish first (free): a haul may gather on a shoal your ships can reach.' };
    }
    const ready = E.battleReady(st, p);
    if (ready.length && (L.chase >= 1 || BH.rand(c.box) < L.chase)) {
      const wins = [6].concat(c.abil.pirate);
      return { a: { type: 'chase', ship: ready[0] }, why: 'Try to chase off ' + pname(st, st.pirate.p) + '\'s pirate (free): a ' + wins.join(' or ') + ' drives it away, lets you place yours and rob a ship\'s owner.' };
    }
    const ld = loadChoice(c);
    if (ld) return ld;
    if (L.easy && BH.rand(c.box) < 0.08) return end;
    const mv = moveChoice(c);
    if (mv) return mv;
    if (!st.flags.fishRolled) {
      const shoals = st.hexes.filter((x) => !x.hidden && x.terrain === 'fish' && !x.fish).length;
      if (shoals) return { a: { type: 'fish_roll' }, why: 'Roll for fish (free).' };
    }
    return end;
  }

  // ---------------------------------------------------------------- dispatch
  function decideFor(state, d, L, mem) {
    const c = makeCtx(state, d.p, L, mem);
    switch (d.type) {
      case 'setup_harbor': return setupHarbor(c);
      case 'setup_settlement': return setupSettlement(c);
      case 'setup_road': return setupRoad(c, d);
      case 'setup_ship': return setupShip(c);
      case 'roll': return { a: { type: 'roll' }, why: 'Roll the dice for production.' };
      case 'discard': return discard(c, d);
      case 'place_pirate': return placePirate(c, d);
      case 'steal': return stealDecision(c, d);
      case 'trade_response': {
        const v = tradeVerdict(c, d.from, d.give || {}, d.get || {});
        return { a: { type: 'trade_reply', accept: v.accept }, why: v.why };
      }
      case 'action': return actionPhase(c);
      case 'movement': return movementPhase(c);
      default: return null;
    }
  }

  // validation on a scratch copy (works on a view too: the bags there are only counts)
  function legal(state, a) {
    if (!a || typeof a !== 'object') return false;
    const c = E.clone(state, false);
    c.log = null;
    if (typeof c.rng !== 'number') c.rng = (state.seq | 0) + 1;
    const b = c.bags;
    if (b && typeof b.parrot.tiles === 'number') {
      const fake = (n) => { const out = []; for (let i = 0; i < n; i++) out.push({ terrain: 'sea' }); return out; };
      c.bags = { parrot: { tiles: fake(b.parrot.tiles), discs: [] }, goose: { tiles: fake(b.goose.tiles), discs: [] }, lairs: new Array(b.lairs | 0).fill(5) };
    }
    // on a view a rival's hand is only a count: an offer was paid-for when made, so trust it
    const d = E.decision(c);
    if (d && d.type === 'trade_response' && c.players[d.from].hand.hidden != null) {
      const h = c.players[d.from].hand;
      for (const k in d.give) if (k !== 'gold') h[k] = Math.max(h[k] || 0, d.give[k]);
    }
    try { E.apply(c, a); return true; } catch (err) { return false; }
  }

  function fallback(state, d) {
    const tries = [];
    if (d.type === 'action') tries.push({ type: 'end_actions' });
    if (d.type === 'movement') tries.push({ type: 'end_turn' });
    if (d.type === 'roll') tries.push({ type: 'roll' });
    if (d.type === 'trade_response') tries.push({ type: 'trade_reply', accept: false });
    if (d.type === 'discard') tries.push({ type: 'discard', cards: E.sampleCards(state.players[d.p].hand, d.count, { rng: state.seq | 0 }) });
    for (const a of tries) if (legal(state, a)) return a;
    let list = [];
    try { list = E.actions(state); } catch (err) { list = []; }
    for (const a of list) if (legal(state, a)) return a;
    return list[0] || tries[0] || null;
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
      r = decideFor(state, d, PROFILE[levelFor(state, d.p, level)], mem);
    } catch (err) {
      Bots.stats.errors++;
      Bots.stats.lastError = err;
      r = null;
    }
    if (!r || !legal(state, r.a)) {
      Bots.stats.fallbacks++;
      if (r && r.a) Bots.stats.lastIllegal = { d, a: r.a };
      r = { a: fallback(state, d), why: '' };
    }
    return { d, a: r.a, why: r.why || '' };
  }

  // ---------------------------------------------------------------- public API
  // internals, for tests and tuning
  Bots._internals = { makeCtx, assignJobs, shipJobs, actionGoals, bfsFrom, PROFILE };
  Bots.decide = function (state, p, level) {
    const d = E.decision(state);
    if (!d || d.type === 'over') return null;
    const mem = getMem(state, d.p, true);
    const r = think(state, level, mem);
    if (!r) return null;
    note(mem, d, r.a, state);
    return r.a;
  };

  Bots.hint = function (state, p) {
    const d = E.decision(state);
    if (!d || d.type === 'over' || (p != null && d.p !== p)) return null;
    const r = think(state, 'hard', getMem(state, d.p, false));
    if (!r || !r.a) return null;
    const why = r.why || (Bots.describe(state, r.a) + '.');
    return { action: r.a, why, text: why };
  };

  Bots.respondTrade = function (state, p) {
    const d = E.decision(state);
    if (!d || d.type !== 'trade_response' || (p != null && d.p !== p)) return null;
    try {
      const c = makeCtx(state, d.p, PROFILE[levelFor(state, d.p)], getMem(state, d.p, false));
      return tradeVerdict(c, d.from, d.give || {}, d.get || {});
    } catch (err) {
      return { accept: false, why: 'Decline the trade.' };
    }
  };

  Bots.evaluateOffer = function (state, p, offer) {
    try {
      const c = makeCtx(state, p, PROFILE.hard, getMem(state, p, false));
      return tradeVerdict(c, offer.from, offer.give || {}, offer.get || {}).accept;
    } catch (err) {
      return false;
    }
  };

  Bots.describe = function (state, a) {
    if (!a) return '';
    const t = a.type || a.t;
    switch (t) {
      case 'place': return a.v != null ? 'Place here' : 'Place it on this edge';
      case 'roll': return 'Roll the dice';
      case 'discard': return 'Discard ' + cardsText(a.cards);
      case 'pirate': return 'Move your pirate ship';
      case 'steal': return 'Rob ' + pname(state, a.victim);
      case 'trade_reply': return a.accept ? 'Accept the trade' : 'Decline the trade';
      case 'build_road': return 'Build a road';
      case 'build_settlement': return 'Build a settlement';
      case 'build_harbor': return 'Upgrade to a harbor settlement';
      case 'build_ship': return 'Build a ship';
      case 'build_settler': return 'Build a settler';
      case 'build_crew': return 'Build a crew';
      case 'supply_trade': return 'Trade 3 ' + lc(a.give) + ' for 1 ' + lc(a.get);
      case 'gold_buy': return 'Buy 1 ' + lc(a.get) + ' for 2 gold';
      case 'fast_gold': return 'Sell 1 ' + lc(a.give) + ' for 1 gold';
      case 'offer_trade': return 'Offer ' + cardsText(a.give) + ' for ' + cardsText(a.get);
      case 'end_actions': return 'Set sail (movement phase)';
      case 'buy_move': return 'Pay 1 wool for 2 extra moves';
      case 'move_ship': return 'Sail a ship';
      case 'chase': return 'Chase the pirate';
      case 'fish_roll': return 'Roll for fish';
      case 'exchange': return 'Load or unload at your harbor';
      case 'crew_to_lair': return 'Land a crew on the pirate lair';
      case 'crew_to_farm': return 'Land a crew on the spice farm';
      case 'load_spice': return 'Load a spice sack';
      case 'load_fish': return 'Load the fish haul';
      case 'load_crew': return 'Take a crew back aboard';
      case 'deliver': return 'Deliver goods to the Council';
      case 'settle': return 'Found a settlement with your settler';
      case 'end_turn': return 'End your turn';
      default: return String(t || '');
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
