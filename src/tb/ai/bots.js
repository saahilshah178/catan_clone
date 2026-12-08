/* Traders & Barbarians — computer opponents (easy / medium / hard) and the hint adviser.
 * Forked from the classic bots (src/classic/ai/bots.js): the base game without variants plays like them.
 *
 *   TB.Bots.decide(state, p)      one legal action for E.decision(state) (whose player is p)
 *   TB.Bots.hint(state, p)        { action, why } — what the hard bot would do for p, and why, in plain words
 *   TB.Bots.describe(state, a)    short plain-English description of an action
 *   TB.Bots.evaluateOffer(state, p, {from, give, get})   would p (hard logic) accept that trade?
 *   TB.Bots.explain(state)        the hard bot's shopping list for whoever is to act (tests, tuning)
 *   TB.Bots.saveMem / loadMem     carry the per-turn memory between processes (an online server); pass the
 *                                 game state (or at least {artSeed, seed, turn})
 *   TB.Bots.PROFILE, TB.Bots.stats, TB.Bots.H (helpers), TB.Bots.scenarios (plug-ins)
 *
 * The level comes from state.players[p].bot ('easy' | 'medium' | 'hard'; a human seat is advised as hard).
 * The bots read only what a player at the table could know (they play the same on E.viewFor(state, p)):
 * the board, the pieces, everyone's hand SIZE, gold (public), how many development cards each rival holds,
 * the cards played, the dice and their own hand. Rivals are scored with E.publicVp.
 *
 * Variants: Friendly Robber (the engine lists only legal robber hexes; a protected player's hexes are never
 * considered), Ports (Strongest Ports: harbour corners and cities on them are priced as a 2-point race),
 * Event cards (every pick/give/earthquake decision, road repairs as a purchase), Catan for Two (neutral
 * pieces placed to block the opponent and kept off the Longest Route when that would help the opponent,
 * Forced Trade / Move Robber tokens, knights traded for tokens, two rolls a turn), coins (gold buys the
 * missing card, spare cards become gold when a 7 threatens, gold in offers).
 *
 * ============================== SCENARIO PLUG-INS ==============================
 * src/tb/ai/sc_<id>.js registers TB.Bots.scenarios[id] = { ... } (loaded after this file). Every member is
 * optional; each is called inside a try/catch (a throwing plug-in only costs that contribution). Scale:
 * "points" are 10 per victory point; "card scale" is copyValue's (a card needed for the next build ~5,
 * a spare card ~1). Members:
 *   init(ctx)                          after the context is built: add ctx.sc.* fields
 *   decide(ctx, d) -> {a, why} | null  first say on ANY decision (custom decision types, or override core)
 *   preroll(ctx) -> {a, why} | null    before the roll (after the knight / token checks found nothing)
 *   goals(ctx) -> [goal]               extra purchases {key, kind, cost (may hold gold), value (points), a, why};
 *                                      the planner prices, trades for and buys them like cities and roads
 *   main(ctx) -> [{a, score, why}]     other moves on your turn, competing with the goals (taken when best and
 *                                      score > 0.5); return [] when nothing is worth doing
 *   spotValue(ctx, v) -> points        extra worth of a settlement on corner v (used everywhere, incl. setup)
 *   cityValue(ctx, v) -> points        extra worth of a city on v
 *   setupValue(ctx, v, d) -> number    extra setup score for v (pips scale, a good corner is ~12)
 *   robberValue(ctx, h) -> points      extra worth of moving the robber to h
 *   devValue(ctx) -> points | null     worth of buying a development card (null: the default)
 *   card(ctx, card) -> {a, score, why} | null   play a development card this scenario defines
 *   goldValue(ctx) -> number           worth of one gold, card scale (default 1.2)
 *   describe(state, a) -> string|null  words for the scenario's own actions
 * ctx fields: state, p, L (profile; L.id = level), mem (this turn's notes; mem.sc is plug-in scratch), T (topo),
 *   P (seated players), pl, hand, gold, myTurn, canTrade, setup, two, rolls (rolls per turn), sizes[q], vp[q]
 *   (public for rivals), tgt[q], myVp, rivals, maxRival, R (rolls left), pipV (points per pip), threat[q],
 *   prod {rate[q][res], nums}, rate[res] (my cards per round), totalRate, ratio[res], regain[res], pieces,
 *   vport[v], myPorts, w[res] (how much I want each), roadOk[e], spotOk[v], rivalNear[v], box (seeded rng),
 *   sc ({} for the plug-in); after H.prepare(ctx): goals, F1, F2 (what I save for), roadGoal.
 * Helpers TB.Bots.H: prepare, hexPips, hexRes, spotPips, settlementWorth, portBonus, winBonus, reach,
 *   rivalDist, roadPlans, longRoad, copyValue, leastUseful, mostUseful, swapGain, bankPlan, etaRounds,
 *   hexStakes, robberOptions, actions(ctx), lookahead(ctx, a) (one-step simulated gain, points), generic(ctx, d)
 *   (the fallback chooser), have(ctx, k), holds(ctx, cards), goldValue(ctx), coin(ctx, key), rand(ctx).
 * Without a plug-in every scenario action / decision is answered by H.generic: a look-ahead over E.actions on
 * copies of the state (gain in points, cards, gold, pieces placed, numeric progress fields of my player record
 * such as wagon level or deliveries, a cargo picked up; harm to rivals), following the same decision a few steps
 * further when it keeps coming back to me (wagon or knight moves), preferring a move to a pass, and among equal
 * moves the spot picked least often so far (a wandering piece explores). In the action phase a scenario action is
 * taken when it clearly gains something, or when spare cards (a fat hand, nothing left to build) can buy progress.
 * Bots never throw: any error falls back to a legal action (TB.Bots.stats counts errors and fallbacks).
 */
(function (root) {
  'use strict';
  const TB = root.TB;
  const BH = root.BH;
  const E = TB.E;
  const Bots = (TB.Bots = TB.Bots || {});
  Bots.scenarios = Bots.scenarios || {};
  const RES = TB.RES, LABEL = TB.LABEL, TERRAIN = TB.TERRAIN;
  const PIPS = BH.PIPS;

  const PROFILE = {
    easy: {
      id: 'easy',
      refuseGap: 2,
      humanOffers: 1,
    },
    medium: {
      id: 'medium',
      noise: 0.25,
      plan: 0.6,
      maxSupply: 2,
      offers: 2, offer2: 0, perRival: 1, toAll: 0, humanOffers: 1, minHas: 3,
      tradeMargin: 0.8, accept2: 0, refuseGap: 2, helpCost: 0,
      counter: 0.35,
      deep: false,
      handCare: false,
      roadW: 0.85, devW: 0.8, longW: 0.6, race: false,
      setupNoise: 0.25,
      tokens: 1, // Catan for Two token use: 0 never, 1 simple, 2 full
      portsW: 0.7, portsTake: 1, // ports variant: progress towards / taking the Strongest Ports
    },
    hard: {
      id: 'hard',
      noise: 0,
      plan: 1,
      maxSupply: 6,
      offers: 4, offer2: 1, perRival: 2, toAll: 1, humanOffers: 2, minHas: 2,
      tradeMargin: 1.2, accept2: 1, refuseGap: 2, helpCost: 0.35,
      counter: 1,
      deep: true,
      handCare: true,
      roadW: 1, devW: 2.5, longW: 1, race: true,
      horizon: 9,
      setupNoise: 0,
      tokens: 2,
      portsW: 3.5, portsTake: 1.2,
    },
  };
  Bots.PROFILE = PROFILE;
  Bots.stats = { fallbacks: 0, errors: 0, lastError: null, plugErrors: 0, generic: 0 };

  // ---------------------------------------------------------------- small helpers
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const lc = (k) => (LABEL[k] || k).toLowerCase();
  const pname = (state, q) => (state.players[q] ? state.players[q].name : (state.neutrals && state.neutrals[q - state.players.length] || { name: 'Neutral' }).name);
  const count = (o) => { let n = 0; for (const k in o) n += o[k] || 0; return n; };
  const one = (k, n) => { const o = {}; o[k] = n == null ? 1 : n; return o; };
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const isHuman = (state, q) => !!state.players[q] && !state.players[q].bot;
  const scm = (state) => (TB.SC && TB.SC[state.scenario]) || {};
  const cfg = (state, k, d) => { const m = scm(state); return m[k] === undefined ? d : m[k]; };
  const plugOf = (state) => Bots.scenarios[state.scenario] || null;
  const CORE_ACTIONS = new Set(['place_building', 'place_road', 'roll', 'play', 'discard', 'move_robber', 'steal', 'skip', 'respond',
    'choose_trade', 'build_road', 'build_settlement', 'build_city', 'buy_dev', 'supply_trade', 'offer_trade', 'end_turn', 'pick', 'give',
    'damage', 'repair_road', 'spend_tokens', 'knight_tokens', 'buy_gold', 'gold_for_resource']);

  function hash01(a, b, c) {
    let t = (a ^ Math.imul(b + 1, 0x9e3779b1) ^ Math.imul(c + 1, 40503)) | 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function strHash(s) { let h = 7; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return h; }
  const seedOf = (state) => Math.imul((state.artSeed == null ? state.seed || 0 : state.artSeed) + 1, 2654435761) | 0;

  /* Call a plug-in member safely. */
  function plug(c, name, a, b) {
    const pg = c.plug;
    if (!pg || typeof pg[name] !== 'function') return undefined;
    try { return pg[name](c, a, b); } catch (err) {
      Bots.stats.plugErrors++;
      Bots.stats.lastError = err;
      return undefined;
    }
  }
  const plugNum = (c, name, a, b) => { const x = plug(c, name, a, b); return typeof x === 'number' && isFinite(x) ? x : 0; };

  // ---------------------------------------------------------------- per-turn memory
  const MEM = new Map();
  const memKey = (state, p) => seedOf(state) + ':' + state.turn + ':' + p;
  function getMem(state, p, create) {
    const k = memKey(state, p);
    let m = MEM.get(k);
    if (m && state.seq < m.seq) { MEM.delete(k); m = null; }
    if (!m) {
      m = { supply: 0, got: {}, gave: {}, offers: [], acts: 0, plays: 0, seq: state.seq, dec: {}, sc: {} };
      if (create) {
        MEM.set(k, m);
        if (MEM.size > 80) MEM.delete(MEM.keys().next().value);
      }
    }
    if (!m.dec) m.dec = {};
    if (!m.sc) m.sc = {};
    return m;
  }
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
  const targetsOf = (state, p, to) => (to === 'all' ? E.orderFrom(state, p).slice(1) : Array.isArray(to) ? to.slice() : [to]);
  function note(mem, d, a, state) {
    mem.seq = state.seq;
    if (!a) return;
    if (d.type !== 'main' && d.type !== 'preroll') mem.dec[d.type] = (mem.dec[d.type] || 0) + 1;
    if (d.type !== 'main') return;
    mem.acts++;
    if (a.t === 'supply_trade') { mem.supply++; mem.got[a.get] = 1; mem.gave[a.give] = 1; }
    if (a.t === 'gold_for_resource') mem.got[a.get] = 1;
    if (a.t === 'buy_gold') mem.gave[a.give] = 1;
    if (a.t === 'play') mem.plays++;
    if (!CORE_ACTIONS.has(a.t)) mem.scActs = (mem.scActs || 0) + 1;
    if (a.t === 'offer_trade') mem.offers.push({ to: targetsOf(state, d.player, a.to), give: a.give, get: a.get });
  }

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
      if (c.mem && c.mem.offers.length > list.length) list = c.mem.offers;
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
  const hexRes = (state, h) => { const hx = state.hexes[h]; const t = hx && TERRAIN[hx.terrain]; return t ? t.res : null; };
  /* Pips of a hex (all its numbers), 0 when it makes no resource or a module blocks it (conquered). */
  function hexPipsRaw(state, h) {
    const hx = state.hexes[h];
    if (!hx || !hexRes(state, h)) return 0;
    const m = scm(state);
    if (typeof m.hexBlocked === 'function') { try { if (m.hexBlocked(state, h)) return 0; } catch (err) { /* ignore */ } }
    let s = 0;
    for (const n of E.hexNums(hx)) s += PIPS[n] || 0;
    return s;
  }
  function hexPips(c, h) {
    if (!c.hexPipsCache) c.hexPipsCache = {};
    let v = c.hexPipsCache[h];
    if (v == null) v = c.hexPipsCache[h] = hexPipsRaw(c.state, h);
    return v;
  }

  /* Expected cards per roll for every seated player. A hex under the robber counts at robberFactor. */
  function production(c, robberFactor) {
    const state = c.state, T = c.T, P = c.P;
    const rate = state.players.map(() => ({ wood: 0, brick: 0, wool: 0, wheat: 0, ore: 0 }));
    const nums = state.players.map(() => ({}));
    for (let v = 0; v < T.verts.length; v++) {
      const b = state.buildings[v];
      if (!b || b.p >= P) continue;
      const m = b.type === 'city' ? 2 : 1;
      for (const h of T.verts[v].hexes) {
        const res = hexRes(state, h);
        if (!res) continue;
        const pp = hexPips(c, h);
        if (!pp) continue;
        let r = (m * pp) / 36;
        if (h === state.robber) r *= robberFactor; else for (const n of E.hexNums(state.hexes[h])) nums[b.p][n] = true;
        rate[b.p][res] += r;
      }
    }
    return { rate, nums };
  }

  const BASE_W = { wood: 1.1, brick: 1.05, wool: 0.9, wheat: 1.15, ore: 1.05 };

  function makeCtx(state, p, L, mem) {
    const T = E.topo(state);
    const P = state.players.length;
    const c = { state, p, L, mem: mem || getMem(state, p, false), T, P, pl: state.players[p], hand: state.players[p].hand, plug: plugOf(state), sc: {} };
    c.gold = c.pl.gold || 0;
    c.coins = !!state.coins;
    c.two = !!(state.variants && state.variants.two);
    c.rolls = c.two ? 2 : 1;
    c.box = { rng: (seedOf(state) ^ Math.imul(state.turn + 1, 2654435761) ^ Math.imul(state.seq + 1, 97) ^ Math.imul(p + 1, 7919)) | 0 };
    // my turn-part: as player 1, or as player 2 of a paired turn (5-8 players), who may not trade with players
    c.myTurn = state.phase === 'main' && E.actor(state) === p && !state.pending.length;
    c.canTrade = c.myTurn && !(state.strictPhases && state.flags.built);
    c.canOffer = c.canTrade && state.p2 == null;
    c.paired = !!state.paired;
    c.setup = state.phase === 'setup';
    c.sizes = []; c.vp = []; c.rivals = []; c.devCount = []; c.tgt = [];
    for (let q = 0; q < P; q++) {
      const pl = state.players[q];
      c.sizes.push(E.handSize(state, q));
      c.vp.push(q === p ? E.vp(state, q) : E.publicVp(state, q));
      c.tgt.push(E.target(state, q));
      c.devCount.push(pl.dev.length + pl.devNew.length + (q === p ? 0 : pl.vpCards));
      if (q !== p) c.rivals.push(q);
    }
    c.handSize = c.sizes[p];
    c.myVp = c.vp[p];
    c.target = c.tgt[p];
    let mx = 0, gap = 99;
    for (const q of c.rivals) mx = Math.max(mx, c.vp[q]);
    for (let q = 0; q < P; q++) gap = Math.min(gap, c.tgt[q] - c.vp[q]);
    c.maxRival = mx;
    c.maxVp = Math.max(mx, c.myVp);
    c.avgVp = c.vp.reduce((a, b) => a + b, 0) / P;
    c.R = clamp(gap * (L.horizon || 9), 10, 100);
    c.pipV = c.R * 0.061;
    c.threat = c.vp.map((v, q) => (q === p ? 0 : 0.6 + 0.22 * Math.max(0, v - c.avgVp + 1)
      + (v >= c.tgt[q] - 4 ? 0.8 : 0) + (v >= c.tgt[q] - 2 ? 2 : 0)) + 0.15 * c.devCount[q]);
    c.prod = production(c, 0.5);
    const my = c.prod.rate[p];
    c.rate = {}; c.totalRate = 0;
    for (const k of RES) { c.rate[k] = P * c.rolls * my[k]; c.totalRate += c.rate[k]; }
    c.ratio = {};
    for (const k of RES) c.ratio[k] = E.tradeRatio(state, p, k);
    c.regain = {};
    for (const k of RES) {
      const r = c.rate[k];
      c.regain[k] = r >= 0.12 ? Math.min(6, 1 / r) : Math.min(6, 3.5 / Math.max(0.5, c.totalRate));
    }
    c.pieces = E.pieces(state, p);
    c.vport = {};
    for (const port of state.ports) { const e = T.edges[port.edge]; c.vport[e.a] = port.type; c.vport[e.b] = port.type; }
    c.myPorts = E.ports(state, p);
    c.w = {};
    for (const k of RES) c.w[k] = BASE_W[k] * (1 + 0.7 * Math.max(0, 1 - (my[k] * 36) / 5));
    // friendly robber: while my public score is 2 or less my hexes cannot be robbed
    c.shielded = !!(state.variants && state.variants.friendlyRobber) && E.publicVp(state, p) <= TB.FRIENDLY_VP;
    // board facts
    const NE = T.edges.length, NV = T.verts.length;
    const m = scm(state);
    c.edgeOwner = new Array(NE);
    c.roadOk = new Uint8Array(NE);
    for (let e = 0; e < NE; e++) {
      c.edgeOwner[e] = E.roadOwner(state, e);
      if (!E.roadEdgeOk(state, e)) continue;
      let ok = true;
      if (typeof m.canRoad === 'function') { try { ok = m.canRoad(state, e, p, 'build') !== false; } catch (err) { ok = true; } }
      if (ok) c.roadOk[e] = 1;
    }
    c.landV = new Uint8Array(NV); c.spotOk = new Uint8Array(NV); c.dmgV = new Uint8Array(NV);
    for (const e in state.damaged) if (state.damaged[e]) { const ed = T.edges[e]; if (ed) { c.dmgV[ed.a] = 1; c.dmgV[ed.b] = 1; } }
    for (let v = 0; v < NV; v++) if (E.vertexOk(state, v)) c.landV[v] = 1;
    for (let v = 0; v < NV; v++) {
      if (!c.landV[v] || state.buildings[v] || c.dmgV[v]) continue;
      let ok = true;
      for (const u of T.verts[v].adj) if (state.buildings[u]) { ok = false; break; }
      if (ok && typeof m.canSettle === 'function') { try { ok = m.canSettle(state, v, p, 'build') !== false; } catch (err) { ok = true; } }
      if (ok) c.spotOk[v] = 1;
    }
    c.rivalNear = new Uint8Array(NV);
    for (let e = 0; e < NE; e++) {
      const o = c.edgeOwner[e];
      if (o == null || o === p) continue;
      c.rivalNear[T.edges[e].a] = 1; c.rivalNear[T.edges[e].b] = 1;
    }
    plug(c, 'init');
    return c;
  }

  function hexStakes(c) {
    if (c.stakes) return c.stakes;
    const st = c.state, s = [];
    for (let h = 0; h < c.T.hexes.length; h++) {
      const arr = st.players.map(() => 0);
      for (const v of c.T.hexes[h].v) { const b = st.buildings[v]; if (b && b.p < c.P) arr[b.p] += b.type === 'city' ? 2 : 1; }
      s.push(arr);
    }
    return (c.stakes = s);
  }

  function spotPips(c, v) {
    let s = 0;
    for (const h of c.T.verts[v].hexes) {
      const res = hexRes(c.state, h);
      if (!res) continue;
      const pp = hexPips(c, h);
      if (!pp) continue;
      s += pp * c.w[res] * (h === c.state.robber ? 0.7 : 1);
    }
    return s;
  }
  /* Raw pips of a corner (no preferences): how good it looks to anyone. */
  function rawPips(c, v) {
    let s = 0;
    for (const h of c.T.verts[v].hexes) s += hexPips(c, h);
    return s;
  }
  function portBonus(c, v) {
    const t = c.vport[v];
    if (!t || c.myPorts[t]) return 0;
    if (t === 'any') return 2;
    return 1 + Math.min(3, c.prod.rate[c.p][t] * 36 * 0.4);
  }

  // ---------------------------------------------------------------- Strongest Ports (ports variant)
  function portVps(c) {
    if (!c.pvs) c.pvs = c.state.players.map((pl) => E.portBuildings(c.state, pl.id).vp);
    return c.pvs;
  }
  /* Points of gaining k more harbour points (a settlement 1, a city upgrade 1) in the race for the award. */
  function portsGain(c, k) {
    const st = c.state;
    if (!st.variants || !st.variants.ports || k <= 0) return 0;
    const pv = portVps(c), mine = pv[c.p];
    let rmax = 0;
    for (const q of c.rivals) rmax = Math.max(rmax, pv[q]);
    const w = c.L.portsW || 0.5, wt = c.L.portsTake || 1;
    if (st.strongestPorts === c.p) return (rmax >= mine - 1 ? 4 * k : 0.8 * k) * w;
    const need = Math.max(TB.PORTS_MIN, rmax + 1);
    if (mine + k >= need) return TB.PORTS_VP * 10 * wt + winBonus(c, TB.PORTS_VP);
    const gap = need - mine;
    if (gap > 5) return 0;
    return ((20 * k) / gap) * 0.45 * w;
  }

  function settlementWorth(c, v) {
    let s = 10 + (spotPips(c, v) + portBonus(c, v)) * c.pipV;
    if (c.vport[v]) s += portsGain(c, 1);
    s += plugNum(c, 'spotValue', v);
    return s;
  }
  function winBonus(c, vpGain) {
    return E.actor(c.state) === c.p && c.state.phase === 'main' && c.myVp + vpGain >= c.target ? 1000 : 0;
  }
  const have = (c, k) => (k === 'gold' ? c.gold : c.hand[k] || 0);
  const holdsMe = (c, cards) => { for (const k in cards) if (have(c, k) < cards[k]) return false; return true; };
  function goldValue(c) {
    if (c.goldV != null) return c.goldV;
    const x = plug(c, 'goldValue');
    return (c.goldV = typeof x === 'number' && isFinite(x) ? x : 1.2);
  }

  // ---------------------------------------------------------------- roads
  function reach(c, maxD, q) {
    const st = c.state, T = c.T, p = q == null ? c.p : q, NV = T.verts.length;
    const dist = new Int16Array(NV).fill(99), first = new Int32Array(NV).fill(-1);
    const queue = [];
    for (let v = 0; v < NV; v++) {
      const b = st.buildings[v];
      let src = false;
      if (b) src = b.p === p;
      else for (const e of T.verts[v].edges) if (c.edgeOwner[e] === p) { src = true; break; }
      if (src) { dist[v] = 0; queue.push(v); }
    }
    for (let i = 0; i < queue.length; i++) {
      const u = queue[i];
      if (dist[u] >= maxD) continue;
      for (const e of T.verts[u].edges) {
        if (c.edgeOwner[e] != null || !c.roadOk[e]) continue;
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

  function roadPlans(c, minD) {
    const out = [];
    if (c.pieces.roads <= 0 || c.pieces.settlements <= 0) return out;
    const maxD = 4;
    const R = reach(c, maxD);
    const rd = c.L.race ? rivalDist(c) : null;
    for (let v = 0; v < R.dist.length; v++) {
      const d = R.dist[v];
      if (d < (minD == null ? 1 : minD) || d > maxD || !c.spotOk[v] || R.first[v] < 0) continue;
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

  function roadLens(c) {
    const st = c.state;
    return st.roadLen && st.roadLen.length ? st.roadLen : E.seats(st).map((q) => E.roadLength(st, q));
  }
  function longRoad(c, rSpots) {
    const st = c.state, p = c.p;
    if (cfg(st, 'longestRoute', true) === false) return null;
    const lens = roadLens(c);
    const mine = lens[p] || 0;
    let rivalMax = 0;
    for (let q = 0; q < lens.length; q++) if (q !== p) rivalMax = Math.max(rivalMax, lens[q] || 0);
    let value, need;
    if (st.longestRoute === p) {
      const lead = mine - rivalMax;
      if (lead <= 0) value = 12; else if (lead === 1) value = 5; else return null;
      need = mine + 1;
    } else {
      need = Math.max(TB.ROAD_MIN, rivalMax + 1);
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
    return { e: best, value, takes: st.longestRoute !== p && bl >= need };
  }

  function planWhy(pl) {
    return 'Lay a road towards a settlement site' + (pl.d > 1 ? ' ' + plural(pl.d, 'road') + ' away.' : ': one more and you can settle there.');
  }

  // ---------------------------------------------------------------- development cards
  const devAvail = (st) => st.devDeck.length > 0 || (cfg(st, 'devReshuffle', false) && st.devDiscard && st.devDiscard.length > 0);
  const baseDeck = (st) => { const d = scm(st).devDeck; return d == null || d === 'base'; };
  /* A core card behaves as in the classic game (the scenario does not redefine it). */
  const coreCard = (st, card) => { const d = scm(st).dev; return !(d && Object.prototype.hasOwnProperty.call(d, card)); };
  function deckOdds(c) {
    const st = c.state;
    const left = Object.assign({}, TB.DEV_DECKS.base);
    for (const q of st.players) for (const card of q.played) if (left[card] != null) left[card]--;
    for (const card of st.devDiscard || []) if (left[card] != null) left[card]--;
    for (const card of st.devAside || []) if (left[card] != null) left[card]--;
    for (const card of c.pl.dev) if (left[card] != null) left[card]--;
    for (const card of c.pl.devNew) if (left[card] != null) left[card]--;
    left.victory_point -= c.pl.vpCards;
    let tot = 0;
    for (const k in left) { left[k] = Math.max(0, left[k]); tot += left[k]; }
    return { left, tot };
  }
  function armyValue(c, extra) {
    const st = c.state, p = c.p;
    if (cfg(st, 'largestArmy', true) === false) return 0;
    const holder = st.largestArmy;
    const mine = c.pl.knights;
    let rival = 0;
    for (const q of c.rivals) rival = Math.max(rival, st.players[q].knights);
    if (holder === p) return rival >= mine - 1 ? 5 : 1;
    const need = Math.max(TB.ARMY_MIN, (holder != null ? st.players[holder].knights : 0) + 1);
    const inHand = c.pl.dev.filter((x) => x === 'knight').length + c.pl.devNew.filter((x) => x === 'knight').length;
    const gap = need - (mine + inHand + extra);
    if (gap <= 1) return 6;
    if (gap === 2) return 3;
    return 1;
  }
  function devValue(c) {
    const st = c.state;
    if (!devAvail(st)) return 0;
    const x = plug(c, 'devValue');
    if (typeof x === 'number' && isFinite(x)) return x;
    if (!baseDeck(st)) return 5 * (c.L.devW || 1);
    const { left, tot } = deckOdds(c);
    if (!tot) return 2;
    const vpV = winBonus(c, 1) ? 1000 : 10;
    const knightV = (cfg(st, 'robber', true) === false ? 1 : 4) + armyValue(c, 1);
    const v = (left.victory_point * vpV + left.knight * knightV + left.road_building * 8 + left.invention * 6 + left.monopoly * 6) / tot;
    return v * (c.L.devW || 1);
  }

  // ---------------------------------------------------------------- the robber
  function robberBlock(c, h) {
    if (h == null || h < 0 || !c.state.hexes[h]) return 0;
    const stakes = hexStakes(c)[h];
    const pp = hexPips(c, h);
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
      const s = robberBlock(c, h) - cur + stealValue(c, E.robberVictims(st, p, h)) + plugNum(c, 'robberValue', h) + 0.001 * hash01(seedOf(st), st.seq, h + 1);
      out.push({ a: { t: 'move_robber', hex: h }, score: s });
    }
    out.sort((a, b) => b.score - a.score);
    return (c.robOpts = out);
  }
  function hexText(state, h) {
    const hx = state.hexes[h];
    if (!hx) return 'off the board';
    const ns = E.hexNums(hx);
    return (TERRAIN[hx.terrain] ? TERRAIN[hx.terrain].name : hx.terrain).toLowerCase() + (ns.length ? ' (' + ns.join(', ') + ')' : '');
  }
  function moveRobber(c) {
    const st = c.state, p = c.p;
    const opts = E.robberHexes(st);
    if (!opts.length) return null;
    if (c.L.deep) {
      const a = robberOptions(c)[0].a;
      if (a.hex < 0) return { a, why: 'Take the robber off the board: there is nowhere else it may go.' };
      const v = E.robberVictims(st, p, a.hex);
      return { a, why: 'Send the robber to the ' + hexText(st, a.hex) + ': it hurts the strongest player there' + (v.length ? ' and lets you steal a card' : '') + ', and keeps it off your own hexes.' };
    }
    let leader = -1, top = -Infinity;
    for (const q of c.rivals) { const s = c.vp[q] + 0.5 * BH.rand(c.box); if (s > top) { top = s; leader = q; } }
    const stakes = hexStakes(c);
    let bh = opts[0], bs = -Infinity;
    for (const h of opts) {
      if (h < 0) { if (bs < -50) { bs = -50; bh = h; } continue; }
      let s = hexPips(c, h) * (leader >= 0 ? stakes[h][leader] : 0) - 20 * stakes[h][p] + 0.01 * BH.rand(c.box);
      for (const q of c.rivals) if (stakes[h][q] && c.sizes[q]) s += 0.3;
      if (s > bs) { bs = s; bh = h; }
    }
    return { a: { t: 'move_robber', hex: bh }, why: bh < 0 ? 'Take the robber off the board.' : 'Send the robber to the ' + hexText(st, bh) + ': it slows down the leader.' };
  }

  // ---------------------------------------------------------------- goals
  function myDamaged(c) {
    const out = [];
    for (const e in c.state.damaged) if (c.state.damaged[e] && c.state.roads[e] === c.p) out.push(Number(e));
    return out;
  }
  /* Corners next to damaged roads where I could otherwise settle (repairing frees them). */
  function blockedByDamage(c) {
    const st = c.state, T = c.T, out = [];
    for (let v = 0; v < T.verts.length; v++) {
      if (!c.dmgV[v] || !c.landV[v] || st.buildings[v]) continue;
      let ok = true;
      for (const u of T.verts[v].adj) if (st.buildings[u]) { ok = false; break; }
      if (!ok) continue;
      // only damage of mine can be repaired by me: every damaged road at v must be mine
      let mineOnly = true, touches = false;
      for (const e of T.verts[v].edges) {
        if (st.damaged[e] && st.roads[e] !== c.p) mineOnly = false;
        if (c.edgeOwner[e] === c.p) touches = true;
      }
      if (mineOnly && touches) out.push(v);
    }
    return out;
  }

  function genGoals(c) {
    const st = c.state, p = c.p, L = c.L, goals = [];

    // cities
    const tSpots = E.citySpots(st, p);
    if (tSpots.length) {
      let bv = -1, bs = -Infinity;
      for (const v of tSpots) {
        const s = spotPips(c, v) * c.pipV + (c.vport[v] ? portsGain(c, 1) : 0) + plugNum(c, 'cityValue', v);
        if (s > bs) { bs = s; bv = v; }
      }
      const value = 10 + bs + winBonus(c, 1);
      goals.push({ kind: 'city', key: 'city', cost: E.cost(st, p, 'city'), value, a: { t: 'build_city', v: bv },
        why: 'Upgrade this settlement to a city: another point, and the corner produces double' + (c.vport[bv] && st.variants.ports ? ' (and it counts double for the Strongest Ports).' : '.') });
    }

    // settlements
    const vSpots = E.settlementSpots(st, p);
    let bestSite = 0;
    if (vSpots.length) {
      let bv = -1, bs = -Infinity;
      for (const v of vSpots) { const s = settlementWorth(c, v); if (s > bs) { bs = s; bv = v; } }
      bestSite = bs;
      goals.push({ kind: 'settlement', key: 'settlement', cost: E.cost(st, p, 'settlement'), value: bs + winBonus(c, 1),
        a: { t: 'build_settlement', v: bv },
        why: 'Build a settlement here: a point and more income' + (c.vport[bv] ? ', plus a port.' : '.') });
    }

    // roads
    c.roadGoal = null;
    const rSpots = c.pieces.roads > 0 ? E.roadSpots(st, p) : [];
    if (rSpots.length) {
      const per = {}, whyOf = {};
      const pl = plans(c)[0];
      if (pl && rSpots.includes(pl.e)) {
        let v = (L.roadW * pl.val * 2) / (2 * pl.d + 4);
        if (vSpots.length && pl.val < 1.3 * bestSite) v *= 0.35;
        per[pl.e] = v;
        whyOf[pl.e] = planWhy(pl);
      }
      const lr = longRoad(c, rSpots);
      if (lr) {
        per[lr.e] = (per[lr.e] || 0) + lr.value;
        whyOf[lr.e] = st.longestRoute === p ? 'Lengthen your road: a rival is close to taking the Longest Route from you.'
          : lr.takes ? 'This gives you the Longest Route, worth 2 points.' : 'Lengthen your road towards the Longest Route (2 points).';
      }
      let be = -1, bv = 0;
      for (const e in per) if (per[e] > bv) { bv = per[e]; be = +e; }
      if (be >= 0) {
        const g = { kind: 'road', key: 'road', cost: E.cost(st, p, 'road'), value: bv, a: { t: 'build_road', e: be }, why: whyOf[be] };
        c.roadGoal = g;
        goals.push(g);
      }
    }

    // earthquake damage: repairing frees road building and the corners beside the damaged road
    const dmg = myDamaged(c);
    if (dmg.length) {
      let unlock = 0;
      if (c.pieces.roads > 0) {
        const pl = plans(c)[0];
        unlock = Math.max(3, pl ? (L.roadW * pl.val * 2) / (2 * pl.d + 4) : 0);
      }
      let be = dmg[0], bvv = 0;
      if (c.pieces.settlements > 0) {
        for (const v of blockedByDamage(c)) {
          const s = settlementWorth(c, v) * 0.7;
          if (s > bvv) {
            bvv = s;
            for (const e of c.T.verts[v].edges) if (st.damaged[e] && st.roads[e] === p) be = e;
          }
        }
      }
      unlock = Math.max(unlock, bvv);
      goals.push({ kind: 'repair', key: 'repair', cost: E.cost(st, p, 'repair'), value: unlock, a: { t: 'repair_road', e: be },
        why: 'Repair your damaged road: until it is fixed you cannot build roads' + (bvv ? ' or settle beside it.' : '.') });
    }

    // development cards
    if (devAvail(st)) {
      const value = devValue(c);
      if (value > 0) {
        goals.push({ kind: 'dev', key: 'dev', cost: E.cost(st, p, 'dev'), value, a: { t: 'buy_dev' },
          why: baseDeck(st) ? 'Buy a development card: knights for the Largest Army, a chance of a hidden point, or a handy action card.' : 'Buy a development card.' });
      }
    }

    // scenario purchases
    const extra = plug(c, 'goals');
    if (Array.isArray(extra)) {
      for (const g of extra) {
        if (!g || !g.a || !g.cost || !(g.value > 0)) continue;
        goals.push(Object.assign({ kind: g.kind || g.key || 'scenario', key: g.key || g.kind || g.a.t, why: g.why || '' }, g));
      }
    }
    return goals;
  }

  function etaRounds(c, cost) {
    let tProd = 0, tTrade = 0;
    for (const k in cost) {
      if (k === 'gold') { if (c.gold < cost[k]) tTrade += 3; continue; }
      const m = cost[k] - c.hand[k];
      if (m <= 0) continue;
      const r = c.rate[k];
      if (r >= 0.12) tProd = Math.max(tProd, m / r);
      else tTrade += (m * 3.5) / Math.max(0.5, c.totalRate);
    }
    return Math.min(12, tProd + tTrade);
  }

  /* Bank (and gold) trades that would complete `cost` right now: { trades, waste } or null. */
  function bankPlan(c, cost) {
    const st = c.state, hand = c.hand, mem = c.mem || getMem(st, c.p, false);
    if (cost.gold && c.gold < cost.gold) return null;
    const missing = [];
    for (const k in cost) if (k !== 'gold') for (let i = hand[k] || 0; i < cost[k]; i++) missing.push(k);
    if (!missing.length) return { trades: [], waste: 0 };
    if (!c.canTrade) return null;
    const needN = {};
    for (const k of missing) needN[k] = (needN[k] || 0) + 1;
    for (const k in needN) if (!(st.supply[k] >= needN[k]) || mem.gave[k]) return null;
    const sets = [];
    for (const k of RES) {
      if (mem.got[k]) continue;
      const r = c.ratio[k];
      let s = hand[k] - (cost[k] || 0);
      if (s < r) continue;
      let extra = 0;
      while (s >= r) { sets.push({ k, waste: r * 0.8 + extra }); s -= r; extra += 0.3; }
    }
    if (c.coins) {
      let g = c.gold - (cost.gold || 0), n = TB.GOLD_BUYS_PER_TURN - (st.flags.goldBuys || 0), extra = 0;
      const gv = goldValue(c);
      while (g >= TB.GOLD_FOR_RESOURCE && n > 0) { sets.push({ k: 'gold', waste: TB.GOLD_FOR_RESOURCE * gv * 0.8 + extra }); g -= TB.GOLD_FOR_RESOURCE; n--; extra += 0.2; }
    }
    if (sets.length < missing.length) return null;
    sets.sort((a, b) => a.waste - b.waste);
    const trades = [];
    let waste = 0, nBank = 0;
    for (let i = 0; i < missing.length; i++) {
      if (sets[i].k === 'gold') trades.push({ t: 'gold_for_resource', get: missing[i] });
      else { trades.push({ t: 'supply_trade', give: sets[i].k, get: missing[i] }); nBank++; }
      waste += sets[i].waste;
    }
    if (nBank > c.L.maxSupply - mem.supply) return null;
    return { trades, waste };
  }

  function rankGoals(c, goals) {
    const L = c.L, st = c.state;
    for (const g of goals) {
      if (L.noise) g.value *= 1 + L.noise * (2 * hash01(seedOf(st), st.turn * 8 + c.p, strHash(g.key)) - 1);
      g.miss = 0;
      for (const k in g.cost) g.miss += Math.max(0, g.cost[k] - have(c, k));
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
      if (k === 'gold') continue;
      const before = Math.max(0, G.cost[k] - c.hand[k]);
      const aft = Math.max(0, G.cost[k] - after[k]);
      if (aft > before) d += (aft - before) * c.regain[k];
    }
    if (!d) return 0;
    return Math.min(G.value, 400) * Math.min(0.85, ((d * 4) / c.R) * 1.5);
  }

  function sevenRisk(c, n) {
    if (n <= TB.HAND_LIMIT) return 0;
    const pSeven = 1 - Math.pow(5 / 6, c.P * c.rolls);
    return pSeven * Math.floor(n / 2) * 2.4;
  }

  function scoreGoal(c, g) {
    const after = {};
    for (const k of RES) after[k] = c.hand[k];
    let nUse = 0;
    for (const k in g.cost) { if (k === 'gold') continue; after[k] -= g.cost[k]; nUse += g.cost[k]; }
    for (const tr of g.plan.trades) {
      if (tr.t === 'gold_for_resource') { after[tr.get] += 1; nUse -= 1; continue; }
      after[tr.give] -= c.ratio[tr.give]; after[tr.get] += 1; nUse += c.ratio[tr.give] - 1;
    }
    let s = g.value - 0.8 * Math.min(count(g.cost) - (g.cost.gold || 0), 5) - g.plan.waste - 0.3 * goldValue(c) * (g.cost.gold || 0);
    const w = c.L.plan;
    if (c.F1 && c.F1.key !== g.key) s -= w * delayPenalty(c, c.F1, after);
    if (c.F2 && c.F2.key !== g.key) s -= w * 0.45 * delayPenalty(c, c.F2, after);
    if (c.L.handCare) s += sevenRisk(c, c.handSize) - sevenRisk(c, c.handSize - nUse - g.plan.trades.length);
    return s;
  }

  function copyValue(c, k, i) {
    if (k === 'gold') return goldValue(c);
    const n1 = (c.F1 && c.F1.cost[k]) || 0;
    if (i <= n1) return 5;
    const n2 = (c.F2 && c.F2.cost[k]) || 0;
    if (i <= n1 + n2) return 3;
    return 0.4 + 2.4 / c.ratio[k] + (k === 'wheat' || k === 'ore' ? 0.3 : 0) - 0.15 * Math.max(0, i - 3);
  }

  function leastUseful(c, hand, n) {
    const h = Object.assign({}, hand), out = {};
    for (let i = 0; i < n; i++) {
      let bk = null, bv = Infinity;
      for (const k of RES) {
        if (!(h[k] > 0)) continue;
        const v = copyValue(c, k, h[k]) + 0.05 * c.regain[k];
        if (v < bv) { bv = v; bk = k; }
      }
      if (!bk) break;
      out[bk] = (out[bk] || 0) + 1;
      h[bk]--;
    }
    return out;
  }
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
    if (cfg(st, 'robber', true) !== false) {
      if (c.L.deep) { const o = robberOptions(c)[0]; robber = o ? o.score : 0; }
      else {
        const stakes = hexStakes(c);
        robber = st.robber >= 0 && stakes[st.robber] && stakes[st.robber][p] ? 6 : 3;
      }
    }
    let army = 0;
    const k = c.pl.knights + 1;
    const holder = st.largestArmy;
    if (cfg(st, 'largestArmy', true) === false) army = 0;
    else if (holder !== p && k >= TB.ARMY_MIN && (holder == null || k > st.players[holder].knights)) army = 20 + winBonus(c, TB.AWARD_VP);
    else if (holder !== p) army = armyValue(c, 0) * 0.5;
    else army = armyValue(c, 0) * 0.3;
    // Catan for Two: a knight face up can later be traded for tokens
    if (c.two) army += 1;
    return { robber, army, total: Math.max(0, robber) * 0.8 + army };
  }

  function cardCandidates(c) {
    const st = c.state, p = c.p, out = [];
    if (st.flags.devPlayed) return out;
    const cards = E.playableCards(st, p);
    if (!cards.length) return out;
    prepare(c);
    for (const card of cards) {
      if (!coreCard(st, card)) {
        const r = plug(c, 'card', card);
        if (r && r.a) { out.push(r); continue; }
        if (r === null && c.plug && c.plug.card) continue;
        // a scenario card with no plug-in advice: play it now and then (an army card counts for Largest Army)
        const def = E.devDef(st, card) || {};
        const opts = E.playOptions(st, p, card);
        if (!opts.length) continue;
        const army = def.army && cfg(st, 'largestArmy', true) !== false ? armyValue(c, 0) : 0;
        out.push({ a: Object.assign({ t: 'play', card }, opts[0]), score: 1 + army, why: 'Play ' + (def.name || card) + '.' });
        continue;
      }
      if (card === 'knight') {
        if (cfg(st, 'robber', true) === false && cfg(st, 'largestArmy', true) === false) continue;
        const g = knightGain(c);
        out.push({ a: { t: 'play', card }, score: g.total - 3.5,
          why: g.army >= 20 ? 'Play a Knight: it gives you the Largest Army (2 points) and moves the robber.'
            : 'Play a Knight: move the robber onto a rival and steal a card' + (g.army > 1 ? ', and it counts towards the Largest Army.' : '.') });
      } else if (card === 'road_building') {
        const best = c.roadGoal ? c.roadGoal.value : 0;
        if (best <= 0) continue;
        out.push({ a: { t: 'play', card }, score: 1.8 * best + 2 - 6,
          why: 'Play Road Building: two free roads, straight towards your next settlement site.' });
      } else if (card === 'invention') {
        const take = mostUseful(c, st.supply, 2);
        const res = [];
        for (const k in take) for (let i = 0; i < take[k]; i++) res.push(k);
        if (res.length !== 2) continue;
        let s = 0;
        const G = c.F1;
        if (G) {
          let miss = 0, fill = 0;
          for (const k in G.cost) { if (k === 'gold') continue; miss += Math.max(0, G.cost[k] - c.hand[k]); fill += Math.min(take[k] || 0, Math.max(0, G.cost[k] - c.hand[k])); }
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

  // ---------------------------------------------------------------- trading with players
  function goalName(g) {
    return { city: 'a city', settlement: 'a settlement', road: 'a road', dev: 'a development card', repair: 'a road repair' }[g.kind] || 'your next build';
  }
  function missingText(c, g) {
    const m = {};
    for (const k in g.cost) if (have(c, k) < g.cost[k]) m[k] = g.cost[k] - have(c, k);
    return E.listCards(m);
  }
  const jitter = (c) => 0.01 * BH.rand(c.box);
  const listOr = (state, qs) => qs.map((q) => pname(state, q)).join(qs.length > 2 ? ', ' : ' and ');

  function nearWin(c, q) {
    const gap = c.tgt[q] - c.vp[q];
    if (gap <= c.L.refuseGap) return true;
    return !!c.L.deep && gap <= c.L.refuseGap + 1 && c.devCount[q] >= 2;
  }

  function swapGain(c, inn, out) {
    const h = Object.assign({}, c.hand);
    let lossV = 0, gainV = 0;
    for (const k in out) for (let i = 0; i < out[k]; i++) { lossV += copyValue(c, k, h[k]); h[k]--; }
    for (const k in inn) for (let i = 0; i < inn[k]; i++) { h[k]++; gainV += copyValue(c, k, h[k]); }
    return gainV - lossV;
  }
  const shapeOk = (give, get) => {
    if (!count(give) || !count(get)) return false;
    for (const k in give) if (give[k] > 0 && get[k] > 0) return false;
    return true;
  };

  function acceptMargin(c, from, give, get) {
    const L = c.L;
    const sweet = L.accept2 && count(give) > count(get);
    return (sweet ? 0.5 : L.tradeMargin) + (L.helpCost || 0) * Math.max(0, c.threat[from] - 0.8)
      + (L.deep && c.vp[from] > c.myVp + 1 ? 1.3 : 0);
  }
  function offerVerdict(c, from, give, get) {
    if (!holdsMe(c, get)) return false;
    if (nearWin(c, from)) return false;
    return swapGain(c, give, get) >= acceptMargin(c, from, give, get);
  }

  function counterOffer(c, d) {
    const from = d.from;
    if (nearWin(c, from)) return null;
    const nGet = count(d.get);
    const theirRate = c.prod.rate[from];
    const cands = [];
    const add = (give, get, like) => {
      if (!shapeOk(give, get) || !holdsMe(c, get)) return;
      const g = swapGain(c, give, get) - acceptMargin(c, from, give, get);
      if (g < 0) return;
      cands.push({ give, get, score: like * (1 + 0.15 * g) });
    };
    for (const y of RES) {
      if (d.give[y] || d.get[y]) continue;
      for (let n = Math.max(1, nGet - 1); n <= nGet; n++) {
        if (c.hand[y] < n) continue;
        add(Object.assign({}, d.give), one(y, n), (n < nGet ? 0.45 : 0.8) - Math.min(0.5, theirRate[y] * 36 * 0.08));
      }
    }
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
    const short = !holdsMe(c, d.get);
    return { a: { t: 'respond', accept: false }, why: short ? 'Decline: you do not hold the cards asked for.'
      : 'Decline: the cards asked for are worth more to you than the ones offered.' };
  }

  function chooseTrade(c, d) {
    const st = c.state;
    prepare(c);
    let bi = -1, bs = -Infinity;
    d.options.forEach((o, i) => {
      if (nearWin(c, o.player) || !holdsMe(c, o.give)) return;
      let s = swapGain(c, o.get, o.give) - 0.2 * c.threat[o.player];
      if (!o.counter) s += 1;
      if (s > bs) { bs = s; bi = i; }
    });
    const need = c.L.tradeMargin == null ? 0 : c.L.tradeMargin * 0.5;
    if (bi >= 0 && bs >= need) {
      const o = d.options[bi];
      return { a: { t: 'choose_trade', pick: bi }, why: 'Trade with ' + pname(st, o.player) + ': ' + E.listCards(o.give) + ' for ' + E.listCards(o.get) + ' is the best answer.' };
    }
    return { a: { t: 'choose_trade', pick: -1 }, why: 'Call the trade off: none of the answers is worth it.' };
  }

  function makeOffer(c, gets, gives, forWhat) {
    const st = c.state, L = c.L;
    if (!L.offers || !c.canOffer || st.flags.offers >= 20) return null;
    const hist = offerHistory(c);
    if (hist.n >= L.offers) return null;
    let best = null;
    for (const get of gets) {
      for (const give of gives) {
        if (give === get || have(c, give) < 1) continue;
        const ns = [1];
        if (give === 'gold') { if (c.gold >= 2 && goldValue(c) <= 1.5) ns.push(2); }
        else if (L.offer2 && c.ratio[give] >= 3 && c.hand[give] >= 3 && copyValue(c, give, c.hand[give] - 1) <= 2) ns.push(2);
        for (const n of ns) {
          if (have(c, give) < n) continue;
          const gain = swapGain(c, one(get), one(give, n));
          if (gain < 1) continue;
          const who = [];
          for (const q of c.rivals) {
            if (nearWin(c, q) || c.sizes[q] < 2) continue;
            if ((hist.tried[q + ':' + get] || 0) >= n) continue;
            if ((hist.asked[q] || 0) >= (L.perRival || 1) + (n > 1 ? 1 : 0)) continue;
            const has = c.prod.rate[q][get] * 36, makes = give === 'gold' ? 0 : c.prod.rate[q][give] * 36;
            if (isHuman(st, q)) {
              if (hist.human >= (L.humanOffers || 0) || (hist.human && n < 2) || has < 5) continue;
            } else if (has < (L.minHas || 3) && c.sizes[q] < 7) continue;
            who.push({ q, like: has + 0.3 * Math.min(8, c.sizes[q]) - 0.5 * makes - 0.3 * c.threat[q] + jitter(c) });
          }
          if (!who.length) continue;
          who.sort((a, b) => b.like - a.like);
          const to = L.toAll ? who.map((x) => x.q) : [who[0].q];
          const like = who[0].like + (L.toAll ? 0.5 * (who.length - 1) : 0) + gain * 0.3 - (n - 1) * 1.5;
          if (!best || like > best.like) best = { like, to, give, get, n };
        }
      }
    }
    if (!best) return null;
    const to = best.to.length === c.rivals.length && best.to.length > 1 ? 'all' : best.to.length === 1 ? best.to[0] : best.to.slice().sort((a, b) => a - b);
    const whom = to === 'all' ? 'everyone' : listOr(st, best.to);
    return { a: { t: 'offer_trade', to, give: one(best.give, best.n), get: one(best.get) },
      why: 'Offer ' + whom + ' ' + best.n + ' ' + lc(best.give) + ' for 1 ' + lc(best.get) + ': cheaper than the supply, and it gets you closer to ' + forWhat + '.' };
  }

  function spareKinds(c, G) {
    const out = [];
    for (const k of RES) {
      const spare = c.hand[k] - ((G && G.cost[k]) || 0) - ((c.F1 && c.F1 !== G && c.F1.cost[k]) || 0);
      if (spare >= 1 && copyValue(c, k, c.hand[k]) <= 3) out.push(k);
    }
    out.sort((a, b) => copyValue(c, a, c.hand[a]) - copyValue(c, b, c.hand[b]));
    if (c.coins && c.gold - ((G && G.cost.gold) || 0) >= 1 && goldValue(c) <= 2) out.push('gold');
    return out;
  }

  function offerToward(c) {
    for (const G of [c.F1, c.F2]) {
      if (!G || G.plan || G.miss > 2 || G.value < 6) continue;
      const gets = [];
      for (const k in G.cost) if (k !== 'gold' && c.hand[k] < G.cost[k]) gets.push(k);
      if (!gets.length) continue;
      const off = makeOffer(c, gets, spareKinds(c, G), goalName(G));
      if (off) return off;
    }
    return null;
  }

  function progressTrade(c) {
    const st = c.state, mem = c.mem || getMem(st, c.p, false);
    if (!c.canTrade || mem.supply >= c.L.maxSupply) return null;
    const over = c.handSize > TB.HAND_LIMIT;
    const f1 = c.F1, f2 = c.F2;
    const wants = [];
    for (const G of [f1, f2]) {
      if (!G) continue;
      for (const k in G.cost) if (k !== 'gold' && c.hand[k] < G.cost[k] && st.supply[k] > 0 && !mem.gave[k] && wants.indexOf(k) < 0) wants.push(k);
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

  /* Coins: turn spare cards into gold when a 7 threatens a fat hand, or when gold is worth a lot here. */
  function goldTrade(c) {
    const st = c.state, mem = c.mem || getMem(st, c.p, false);
    if (!c.coins || !c.canTrade) return null;
    const over = c.handSize > TB.HAND_LIMIT;
    const gv = goldValue(c);
    if (!over && gv < 2) return null;
    let best = null;
    for (const k of RES) {
      if (mem.got[k]) continue;
      const r = c.ratio[k];
      const keep = ((c.F1 && c.F1.cost[k]) || 0) + ((c.F2 && c.F2.cost[k]) || 0);
      const spare = c.hand[k] - keep;
      if (spare < r) continue;
      let loss = 0;
      for (let i = 0; i < r; i++) loss += copyValue(c, k, c.hand[k] - i);
      const gain = gv + (over ? (sevenRisk(c, c.handSize) - sevenRisk(c, c.handSize - r)) / 2 : 0);
      const s = gain - loss;
      if (s > -0.5 && (!best || s > best.s)) best = { k, s };
    }
    if (!best) return null;
    return { a: { t: 'buy_gold', give: best.k }, why: 'Trade ' + c.ratio[best.k] + ' spare ' + lc(best.k) + ' for 1 gold' + (over ? ': a 7 would cost you half of a big hand, and gold is safe.' : ': gold is worth a lot here.') };
  }

  // ---------------------------------------------------------------- Catan for Two
  const tokensOn = (st) => !!(st.variants && st.variants.two) && cfg(st, 'tradeTokens', true) !== false;
  function forcedTradeGain(c) {
    const st = c.state, p = c.p, q = c.rivals[0];
    if (q == null || c.sizes[q] < 2) return -99;
    const r = c.prod.rate[q];
    let tot = 0;
    for (const k of RES) tot += r[k];
    let ev = 0;
    for (const k of RES) {
      const share = tot > 0 ? 0.7 * (r[k] / tot) + 0.3 / 5 : 0.2;
      ev += share * copyValue(c, k, c.hand[k] + 1);
    }
    // what I give back: the two least useful cards of the hand I end up with (at worst what I just took)
    const back = leastUseful(c, c.hand, 2);
    let loss = 0, nb = 0;
    const h = Object.assign({}, c.hand);
    for (const k in back) for (let i = 0; i < back[k]; i++) { loss += copyValue(c, k, h[k]); h[k]--; nb++; }
    for (; nb < 2; nb++) loss += ev; // short hand: some of the taken cards go back
    return 2 * ev - Math.min(loss, 2 * ev) + 0.4 * c.threat[q] - 0.3 + (c.sizes[q] >= 8 ? 0.5 : 0);
  }
  function tokenMain(c) {
    const st = c.state, p = c.p, L = c.L;
    if (!tokensOn(st) || !L.tokens) return null;
    const pl = c.pl;
    const cost = E.tokenCost(st, p);
    if (!st.flags.tokens && pl.tradeTokens >= cost && E.handSize(st, c.rivals[0]) > 0) {
      const g = forcedTradeGain(c);
      const need = (L.forcedNeed != null ? L.forcedNeed : L.tokens >= 2 ? 1.2 : 2) + (cost - 1) * 1.5;
      if (g >= need && (cost === 1 || pl.tradeTokens >= 3)) {
        return { a: { t: 'spend_tokens', what: 'forced_trade' }, why: 'Spend ' + plural(cost, 'trade token') + ' on a Forced Trade: take 2 cards from ' + pname(st, c.rivals[0]) + ' and give back 2 you need least.' };
      }
    }
    if (L.tokens >= 1 && !st.flags.knightTokens && pl.knights > 0 && st.tokenSupply > 0 && pl.tradeTokens <= 4) {
      const opp = st.players[c.rivals[0]].knights;
      const holder = st.largestArmy;
      let ok = false;
      if (cfg(st, 'largestArmy', true) === false) ok = true;
      else if (holder === p) ok = pl.knights - 1 >= TB.ARMY_MIN && pl.knights - 1 >= opp + (L.tokens >= 2 ? 1 : 2);
      else ok = opp >= pl.knights + 2 || (holder != null && holder !== p && st.players[holder].knights >= pl.knights + 3);
      if (ok) return { a: { t: 'knight_tokens' }, why: 'Trade in a face-up knight for 2 trade tokens: it is not needed for the Largest Army.' };
    }
    return null;
  }
  function tokenPreroll(c) {
    const st = c.state, p = c.p;
    if (!tokensOn(st) || !c.L.tokens || st.flags.tokens) return null;
    const cost = E.tokenCost(st, p);
    if (c.pl.tradeTokens < cost) return null;
    if (cfg(st, 'robber', true) === false || st.robber < 0 || st.robber === E.robberHome(st)) return null;
    const stakes = hexStakes(c)[st.robber];
    const onMe = stakes && stakes[p] ? hexPips(c, st.robber) * stakes[p] : 0;
    if (onMe >= 4 && (cost === 1 || c.pl.tradeTokens >= 4)) {
      return { a: { t: 'spend_tokens', what: 'move_robber' }, why: 'Spend ' + plural(cost, 'trade token') + ' to send the robber back to the desert: it is blocking your ' + hexText(st, st.robber) + '.' };
    }
    return null;
  }

  /* The opponent's (q) worth of a corner, by raw pips, discounted by how many roads away it is. */
  function spotValFor(c, q, R, v) {
    if (!c.spotOk[v]) return 0;
    const d = R.dist[v];
    if (d > 3) return 0;
    let s = rawPips(c, v) + (c.vport[v] ? 1.5 : 0);
    if (q === c.p) s = spotPips(c, v) + portBonus(c, v);
    return s / (1 + 0.5 * Math.max(0, d - 1));
  }
  function holderAfter(c, lens) {
    const st = c.state;
    if (cfg(st, 'longestRoute', true) === false) return null;
    const ids = E.seats(st);
    const holder = st.longestRoute;
    const max = Math.max.apply(null, lens);
    if (max < TB.ROAD_MIN) return null;
    if (holder != null && lens[holder] === max) return holder;
    const leaders = ids.filter((q) => lens[q] === max);
    return leaders.length === 1 ? leaders[0] : null;
  }
  /* Points for me of the Longest Route moving from lens0 to lens1 (neutral pieces). */
  function awardDelta(c, lens0, lens1) {
    const st = c.state;
    if (cfg(st, 'longestRoute', true) === false) return 0;
    const h0 = holderAfter(c, lens0), h1 = holderAfter(c, lens1);
    const val = (h) => (h == null || E.isNeutral(st, h) ? 0 : h === c.p ? 20 : -20 * Math.min(1.5, 0.5 + 0.5 * c.threat[h]));
    let s = val(h1) - val(h0);
    for (const n of st.neutrals || []) {
      if (lens1[n.id] <= lens0[n.id]) continue;
      if (h1 === c.p && lens1[n.id] >= lens1[c.p] - 1) s -= 4; // a neutral closing in on my Longest Route
      else if (h1 != null && h1 !== c.p && !E.isNeutral(st, h1) && lens1[n.id] >= lens1[h1] - 1) s += 2;
    }
    return s;
  }
  function edgesOnPaths(c, q, R, tops) {
    // edges lying on a shortest free path from q's network to one of its top targets, with that target's value
    const T = c.T, out = {};
    for (const t of tops) {
      const dT = new Int16Array(T.verts.length).fill(99);
      dT[t.v] = 0;
      const queue = [t.v];
      for (let i = 0; i < queue.length; i++) {
        const u = queue[i];
        if (dT[u] >= 4) continue;
        for (const e of T.verts[u].edges) {
          if (c.edgeOwner[e] != null || !c.roadOk[e]) continue;
          const ed = T.edges[e];
          const w = ed.a === u ? ed.b : ed.a;
          if (dT[w] <= dT[u] + 1) continue;
          dT[w] = dT[u] + 1;
          queue.push(w);
        }
      }
      const D = R.dist[t.v];
      for (let e = 0; e < T.edges.length; e++) {
        if (c.edgeOwner[e] != null || !c.roadOk[e]) continue;
        const ed = T.edges[e];
        if (R.dist[ed.a] + 1 + dT[ed.b] === D || R.dist[ed.b] + 1 + dT[ed.a] === D) out[e] = (out[e] || 0) + t.val;
      }
    }
    return out;
  }
  function neutralChoice(c, d) {
    const st = c.state, p = c.p;
    const list = E.actions(st);
    if (!list.length) return null;
    if (c.L.neutralRandom) return { a: list[BH.randInt(c.box, list.length)], why: '' };
    const q = c.rivals.slice().sort((a, b) => c.threat[b] - c.threat[a])[0];
    const Ro = reach(c, 4, q), Rm = reach(c, 4, p);
    const deep = c.L.neutralDeep != null ? !!c.L.neutralDeep : c.L.deep;
    const isRoad = d.type === 'neutral_road';
    const lens0 = roadLens(c).slice();
    let onPathO = null, onPathM = null;
    if (isRoad && deep) {
      const topsFor = (who, R) => {
        const arr = [];
        for (let v = 0; v < c.T.verts.length; v++) { const s = spotValFor(c, who, R, v); if (s > 0 && R.dist[v] >= 1) arr.push({ v, val: s }); }
        arr.sort((a, b) => b.val - a.val);
        return arr.slice(0, 4);
      };
      onPathO = edgesOnPaths(c, q, Ro, topsFor(q, Ro));
      onPathM = edgesOnPaths(c, p, Rm, topsFor(p, Rm));
    }
    let best = null;
    for (const a of list.slice(0, 120)) {
      let s = 0;
      if (isRoad && a.t === 'place_road') {
        const ed = c.T.edges[a.e];
        for (const w of [ed.a, ed.b]) s += 0.3 * (spotValFor(c, q, Ro, w) - spotValFor(c, p, Rm, w));
        if (onPathO) s += 0.5 * (onPathO[a.e] || 0) - 0.6 * (onPathM[a.e] || 0);
        else {
          // medium: just keep it out of my way and in theirs
          if (Ro.dist[ed.a] <= 1 || Ro.dist[ed.b] <= 1) s += 1;
          if (Rm.dist[ed.a] <= 1 || Rm.dist[ed.b] <= 1) s -= 1.2;
        }
        if (deep) {
          const old = st.roads[a.e];
          st.roads[a.e] = a.n;
          let ln;
          try { ln = E.roadLength(st, a.n); } finally { st.roads[a.e] = old; }
          const lens1 = lens0.slice();
          lens1[a.n] = ln;
          s += awardDelta(c, lens0, lens1);
        }
      } else if (a.t === 'place_building') {
        const v = a.v;
        s += spotValFor(c, q, Ro, v) - spotValFor(c, p, Rm, v);
        for (const u of c.T.verts[v].adj) s += 0.5 * (spotValFor(c, q, Ro, u) - spotValFor(c, p, Rm, u));
        if (deep) {
          st.buildings[v] = { p: a.n, type: 'settlement' };
          let lens1;
          try { lens1 = E.seats(st).map((x) => E.roadLength(st, x)); } finally { st.buildings[v] = null; }
          s += awardDelta(c, lens0, lens1) + 1.5 * ((lens0[q] - lens1[q]) - (lens0[p] - lens1[p]));
        }
      } else continue;
      s += 0.001 * hash01(seedOf(st), st.seq, (a.e != null ? a.e : a.v) + 1);
      if (!best || s > best.s) best = { a, s };
    }
    if (!best) return null;
    return { a: best.a, why: isRoad ? 'Build the neutral road where it gets in ' + pname(st, q) + '\'s way, not yours.'
      : 'Put the neutral settlement on a corner ' + pname(st, q) + ' would want.' };
  }

  // ---------------------------------------------------------------- event cards
  function giveChoice(c, d, options) {
    const st = c.state;
    prepare(c);
    let best = null;
    for (const to of options) {
      for (const k of RES) {
        if (!(c.hand[k] > 0)) continue;
        // what I lose, plus how much it helps them (they make little of it -> it helps them more)
        let s = copyValue(c, k, c.hand[k]) + 0.05 * c.regain[k];
        if (c.L.deep && to < c.P) {
          const r = c.prod.rate[to][k] * 36;
          s += c.threat[to] * (0.6 - Math.min(0.5, r * 0.08));
        } else if (to < c.P) s += 0.3 * c.threat[to];
        if (!best || s < best.s) best = { to, k, s };
      }
    }
    if (!best) return null;
    const a = d.type === 'helpful_give' ? { t: 'give', res: best.k, to: best.to } : { t: 'give', res: best.k };
    return { a, why: 'Give ' + pname(st, best.to) + ' 1 ' + lc(best.k) + ': the card you need least' + (options.length > 1 ? ', to the player who is least of a threat.' : '.') };
  }
  function damageChoice(c) {
    const st = c.state, p = c.p, T = c.T;
    const list = E.actions(st).filter((a) => a.t === 'damage');
    if (!list.length) return null;
    const Rm = reach(c, 3, p);
    let best = null;
    for (const a of list) {
      const ed = T.edges[a.e];
      let s = 0;
      for (const v of [ed.a, ed.b]) {
        if (!c.landV[v] || st.buildings[v]) continue;
        let ok = true;
        for (const u of T.verts[v].adj) if (st.buildings[u]) ok = false;
        if (!ok) continue;
        // settling here would be blocked: costly when it is my site, useful when it is a rival's
        s -= spotPips(c, v) * (Rm.dist[v] <= 1 ? 1 : 0.3);
        if (c.L.deep) { const rd = rivalDist(c); if (rd[v] <= 1) s += 0.6 * rawPips(c, v); }
      }
      s += 0.001 * hash01(seedOf(st), st.seq, a.e + 1);
      if (!best || s > best.s) best = { a, s };
    }
    return { a: best.a, why: 'Let the earthquake damage this road: it blocks none of the corners you want to settle.' };
  }

  // ---------------------------------------------------------------- generic choice (scenario actions without a plug-in)
  /* Numeric progress fields of a player record (wagon level, deliveries, prisoners, tokens...). */
  const PROGRESS = /level|deliver|prison|knight|token|score|points|captured|fish/i;
  const CARGO = /cargo|load|carry/i;
  function progressOf(o, depth) {
    let s = 0;
    if (!o || typeof o !== 'object' || depth > 2) return 0;
    for (const k in o) {
      const x = o[k];
      if (typeof x === 'number' && PROGRESS.test(k)) s += x;
      else if (typeof x === 'string' && CARGO.test(k)) s += 1;
      else if (x && typeof x === 'object' && !Array.isArray(x) && k !== 'hand') s += progressOf(x, depth + 1);
      else if (Array.isArray(x) && PROGRESS.test(k)) s += x.length;
    }
    return s;
  }
  /* What going from st0 to st1 is worth to me (points): my points, cards, gold, pieces placed and progress,
   * against rivals' public points and cards. */
  function evalChange(c, st0, st1) {
    const p = c.p;
    let s = 0;
    try {
      s += 10 * (E.vp(st1, p) - E.vp(st0, p));
      s += 1.0 * (E.handSize(st1, p) - E.handSize(st0, p));
      s += 0.5 * ((st1.players[p].gold || 0) - (st0.players[p].gold || 0));
      s += 0.8 * (progressOf(st1.players[p], 0) - progressOf(st0.players[p], 0));
      for (const q of c.rivals) {
        s -= 4 * (E.publicVp(st1, q) - E.publicVp(st0, q));
        s -= 0.3 * (E.handSize(st1, q) - E.handSize(st0, q));
      }
      const pc0 = E.pieces(st0, p), pc1 = E.pieces(st1, p);
      for (const k in pc0) if (typeof pc0[k] === 'number' && typeof pc1[k] === 'number') s += 1.2 * (pc0[k] - pc1[k]);
      if (st1.phase === 'over' && st1.winner === p) s += 1000;
    } catch (err) { s -= 5; }
    return s;
  }
  /* One action simulated on a copy (then, while the same decision keeps coming back to me, a few more steps
   * of it, best line kept): its gain in points. A refused action scores -1e6. */
  function lookahead(c, a, deep) {
    const st = c.state, p = c.p;
    const cl = E.clone(st, false);
    cl.log = [];
    try { E.apply(cl, a); } catch (err) { return err && err.rule ? -1e6 : -30; }
    let s = evalChange(c, st, cl);
    if (deep && deep.depth > 0) s = Math.max(s, chain(c, cl, deep.type, deep.depth, deep));
    return s;
  }
  function chain(c, st1, type, depth, budget) {
    if (depth <= 0 || budget.left <= 0 || st1.phase === 'over') return -Infinity;
    let d;
    try { d = E.decision(st1); } catch (err) { return -Infinity; }
    if (d.player !== c.p || d.type !== type) return -Infinity;
    let list = [];
    try { list = E.actions(st1); } catch (err) { return -Infinity; }
    list = list.filter((x) => x && x.t !== 'offer_trade' && !PASSIVE.test(x.t));
    if (list.length > 4) {
      const pick = [];
      const off = Math.floor(hash01(seedOf(st1), st1.seq, depth) * list.length);
      for (let i = 0; i < 4; i++) pick.push(list[(off + Math.floor((i * list.length) / 4)) % list.length]);
      list = pick;
    }
    let best = -Infinity;
    for (const a of list) {
      if (budget.left-- <= 0) break;
      const cl = E.clone(st1, false);
      cl.log = [];
      try { E.apply(cl, a); } catch (err) { continue; }
      let s = evalChange(c, c.state, cl);
      s = Math.max(s, chain(c, cl, type, depth - 1, budget));
      if (s > best) best = s;
    }
    return best * 0.95;
  }
  const PASSIVE = /skip|pass|done|end|stop|finish|none|decline/i;
  /* Across turns: how often each spot was picked by the generic chooser (so a piece wandering with nothing in
   * sight explores instead of pacing back and forth). Per game and player, in this process only. */
  const VISITS = new Map();
  function visitsOf(c) {
    const k = seedOf(c.state) + ':' + c.p;
    let m = VISITS.get(k);
    if (!m) { m = {}; VISITS.set(k, m); if (VISITS.size > 40) VISITS.delete(VISITS.keys().next().value); }
    return m;
  }
  const spotKey = (a) => (a.e != null ? 'e' + a.e : a.v != null ? 'v' + a.v : a.hex != null ? 'h' + a.hex : a.to != null && typeof a.to !== 'object' ? 't' + a.to : null);
  function generic(c, d) {
    const st = c.state;
    Bots.stats.generic++;
    let list = [];
    try { list = E.actions(st); } catch (err) { list = []; }
    list = list.filter((a) => a && a.t !== 'offer_trade');
    if (!list.length) {
      try { const a = E.randomAction(st, { rng: c.box.rng }); if (a) return { a, why: '' }; } catch (err) { /* nothing */ }
      return null;
    }
    if (list.length === 1) return { a: list[0], why: '' };
    // a decision coming back again and again this turn: settle for a passive answer when there is one
    const reps = c.mem && c.mem.dec ? c.mem.dec[d.type] || 0 : 0;
    if (reps > 14) { const pass = list.find((a) => PASSIVE.test(a.t) || PASSIVE.test(a.what || '')); if (pass) return { a: pass, why: '' }; }
    let cands = list;
    if (cands.length > 40) {
      const pick = [];
      const step = cands.length / 40;
      const off = hash01(seedOf(st), st.seq, 3) * step;
      for (let i = 0; i < 40; i++) pick.push(cands[Math.floor(off + i * step)]);
      cands = pick;
    }
    const deep = { type: d.type, depth: 3, left: 60 };
    const visits = visitsOf(c);
    const scored = cands.map((a, i) => {
      const passive = PASSIVE.test(a.t);
      const raw = lookahead(c, a, passive ? null : deep) - (passive ? 0.3 : 0) + 0.05 * hash01(seedOf(st), st.seq, i + 11);
      return { a, raw, passive, key: spotKey(a) };
    });
    let topP = null, topA = null;
    for (const x of scored) {
      if (x.passive) { if (!topP || x.raw > topP.raw) topP = x; } else if (!topA || x.raw > topA.raw) topA = x;
    }
    let best = topP && (!topA || topP.raw > topA.raw) ? topP : topA;
    if (best && !best.passive) {
      // among the moves about as good as the best, explore: prefer spots picked least often so far
      let minVisit = 99;
      const near = scored.filter((x) => !x.passive && x.raw >= topA.raw - 0.6);
      for (const x of near) if (x.key) minVisit = Math.min(minVisit, visits[d.type + x.key] || 0);
      let bs = -Infinity;
      for (const x of near) {
        const sv = x.raw - (x.key ? 0.15 * Math.min(10, (visits[d.type + x.key] || 0) - minVisit) : 0);
        if (sv > bs) { bs = sv; best = x; }
      }
    }
    if (best) { best.s = best.raw; if (best.key) visits[d.type + best.key] = (visits[d.type + best.key] || 0) + 1; }
    return best ? { a: best.a, why: '', score: best.s } : null;
  }
  /* Scenario actions on my own turn (no plug-in): only clear gains. */
  function genericMain(c, phase) {
    const st = c.state, mem = c.mem;
    if ((mem.scActs || 0) >= 10) return null;
    let list = [];
    try { list = E.actions(st); } catch (err) { return null; }
    list = list.filter((a) => a && !CORE_ACTIONS.has(a.t));
    if (!list.length) return null;
    // spare cards (a fat hand, or nothing left to build) may go on a scenario action that gains something else
    prepare(c);
    const surplus = phase === 'main' && (c.handSize > TB.HAND_LIMIT || !c.goals.some((g) => g.kind === 'city' || g.kind === 'settlement' || g.kind === 'road'));
    let best = null;
    for (const a of list.slice(0, 40)) {
      const cl = E.clone(st, false);
      cl.log = [];
      try { E.apply(cl, a); } catch (err) { continue; }
      const sc = evalChange(c, st, cl);
      const cards = 1.0 * (E.handSize(cl, c.p) - c.handSize) + 0.5 * ((cl.players[c.p].gold || 0) - c.gold);
      const ok = sc >= (phase === 'preroll' ? 4 : 2.5) || (surplus && sc - cards >= 0.5 && sc >= -3.5);
      if (ok && (!best || sc > best.s)) best = { a, s: sc };
    }
    return best ? { a: best.a, why: '' } : null;
  }

  // ---------------------------------------------------------------- the action phase
  function mainPhase(c) {
    const L = c.L, mem = c.mem || getMem(c.state, c.p, false);
    if (mem.acts > 60) return { a: { t: 'end_turn' }, why: 'That is enough for one turn.' };
    prepare(c);
    const tok = tokenMain(c);
    if (tok && tok.a.t === 'spend_tokens') return tok;
    const cands = [];
    for (const g of c.goals) {
      if (!g.plan) continue;
      cands.push({ g, score: scoreGoal(c, g) });
    }
    for (const k of cardCandidates(c)) cands.push(k);
    const extra = plug(c, 'main');
    if (Array.isArray(extra)) {
      for (const k of extra) if (k && k.a && typeof k.score === 'number') cands.push(k);
    } else if (extra && extra.a && typeof extra.score === 'number') cands.push(extra);
    let top = null;
    for (const k of cands) if (!top || k.score > top.score) top = k;
    if (top && top.score > 0.5) {
      if (!top.g) return { a: top.a, why: top.why || '' };
      const g = top.g;
      if (g.plan.trades.length) {
        const tr = g.plan.trades[0];
        if (tr.t === 'supply_trade' && L.offers && c.ratio[tr.give] >= 3) {
          const gives = spareKinds(c, g);
          if (gives.indexOf(tr.give) < 0) gives.push(tr.give);
          const off = makeOffer(c, [tr.get], gives, goalName(g));
          if (off) return off;
        }
        const more = g.plan.trades.length > 1 ? ' (' + g.plan.trades.length + ' trades needed)' : '';
        if (tr.t === 'gold_for_resource') return { a: tr, why: 'Pay ' + TB.GOLD_FOR_RESOURCE + ' gold for 1 ' + lc(tr.get) + ': that lets you afford ' + goalName(g) + ' this turn' + more + '.' };
        return { a: tr, why: 'Trade ' + c.ratio[tr.give] + ' ' + lc(tr.give) + ' to the supply for 1 ' + lc(tr.get) + ': that lets you afford ' + goalName(g) + ' this turn' + more + '.' };
      }
      return { a: g.a, why: g.why };
    }
    if (L.offers) { const off = offerToward(c); if (off) return off; }
    if (L.handCare) { const tr = progressTrade(c); if (tr) return tr; }
    if (L.deep || c.handSize > TB.HAND_LIMIT + 2) { const gt = goldTrade(c); if (gt) return gt; }
    if (tok) return tok;
    if (!c.plug || !c.plug.main) { const sa = genericMain(c, 'main'); if (sa) return sa; }
    let why = 'End your turn: nothing worth buying is affordable right now.';
    const G = c.F1;
    if (G && !G.plan && G.miss > 0) why = 'End your turn and keep saving for ' + goalName(G) + ' (still short of ' + missingText(c, G) + ').';
    return { a: { t: 'end_turn' }, why };
  }

  function preroll(c) {
    const st = c.state, p = c.p;
    const pr = plug(c, 'preroll');
    if (pr && pr.a) return pr;
    if (!st.flags.devPlayed && coreCard(st, 'knight') && cfg(st, 'robber', true) !== false && E.canPlay(st, p, 'knight')) {
      const stakes = hexStakes(c);
      const onMe = st.robber >= 0 && stakes[st.robber] && stakes[st.robber][p] ? hexPips(c, st.robber) * stakes[st.robber][p] : 0;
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
    const tk = tokenPreroll(c);
    if (tk) return tk;
    if (!c.plug) { const sa = genericMain(c, 'preroll'); if (sa) return sa; }
    return { a: { t: 'roll' }, why: st.variants.events ? 'Reveal the next event card to start your turn.' : 'Roll the dice to start your turn.' };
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
    if (!spots.length) return null;
    const my = c.prod.rate[c.p];
    const ports = st.variants && st.variants.ports;
    let bv = spots[0], bs = -Infinity;
    for (const v of spots) {
      const types = {};
      let nt = 0;
      for (const h of c.T.verts[v].hexes) {
        if (!hexPips(c, h)) continue;
        const r = hexRes(st, h);
        if (r && !types[r]) { types[r] = 1; nt++; }
      }
      let s = spotPips(c, v) * 1.4 * (d.kind === 'city' ? 1.3 : 1) + 0.6 * nt + 0.6 * portBonus(c, v) + 0.12 * expansionPotential(c, v);
      if (ports && c.vport[v]) s += 0.9 * (L.portsW || 0.5) * (d.kind === 'city' ? 2 : 1);
      if (c.two && tokensOn(st)) {
        const ts = c.T.verts[v].hexes.map((h) => st.hexes[h].terrain);
        s += 0.25 * ((ts.includes('desert') ? 2 : 0) + (ts.includes('sea') ? 1 : 0));
      }
      if (d.round === 2) {
        s += 0.15 * nt;
        if (types.wood && types.brick && !(my.wood && my.brick)) s += 0.8;
        if (types.ore && types.wheat && !(my.ore && my.wheat)) s += 0.5;
      }
      s += plugNum(c, 'setupValue', v, d) + 0.12 * plugNum(c, 'spotValue', v);
      if (L.setupNoise) s *= 1 + L.setupNoise * (2 * BH.rand(c.box) - 1);
      if (s > bs) { bs = s; bv = v; }
    }
    return { a: { t: 'place_building', v: bv }, why: 'Found your ' + (d.kind || 'settlement') + ' here: the best mix of likely numbers and different resources still open'
      + (c.vport[bv] ? ', with a port' : '') + '.' };
  }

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
          if (c.edgeOwner[e2] != null || !c.roadOk[e2] || e2 === e) continue;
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
    const rSpots = E.roadSpots(st, p, 'free');
    const g = c.roadGoal;
    if (g && rSpots.includes(g.a.e)) return { a: { t: 'place_road', e: g.a.e }, why: g.why };
    const pl = plans(c).find((x) => rSpots.includes(x.e));
    if (pl) return { a: { t: 'place_road', e: pl.e }, why: planWhy(pl) };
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
        for (const q of d.options) { const s = (c.threat[q] || 0) + 0.08 * (c.sizes[q] || 0) + jitter(c); if (s > bs) { bs = s; bq = q; } }
        return { a: { t: 'steal', target: bq }, why: 'Rob ' + pname(st, bq) + ': they are the bigger threat' + (c.sizes[bq] > 4 ? ' and hold plenty of cards.' : '.') };
      }
      case 'free_road':
        return freeRoad(c);
      case 'trade_response':
        return respondOffer(c, d);
      case 'trade_choose':
        return chooseTrade(c, d);
      case 'event_pick': {
        prepare(c);
        const take = mostUseful(c, st.supply, 1);
        const k = Object.keys(take)[0];
        if (!k) return null;
        return { a: { t: 'pick', res: k }, why: 'Take 1 ' + lc(k) + ': it is the card your plans need most.' };
      }
      case 'event_give':
        return giveChoice(c, d, [d.to]);
      case 'helpful_give':
        return giveChoice(c, d, d.options);
      case 'damage_road':
        return damageChoice(c);
      case 'neutral_road':
      case 'neutral_settlement':
        return neutralChoice(c, d);
      case 'forced_give':
        prepare(c);
        return { a: { t: 'give', cards: leastUseful(c, c.hand, d.count) }, why: 'Give back the cards you need least.' };
      default:
        return generic(c, d);
    }
  }

  // ---------------------------------------------------------------- the beginner
  function easyDecide(c, d) {
    const st = c.state, p = c.p, box = c.box;
    const coin = (kind) => hash01(seedOf(st), st.turn * 8 + p, strHash(kind));
    const anyOf = (list) => list[BH.randInt(box, list.length)];
    switch (d.type) {
      case 'setup_building': {
        const have0 = {};
        for (const k of RES) if (c.prod.rate[p][k] > 0) have0[k] = 1;
        const spots = E.setupSpots(st).map((v) => {
          let s = 0;
          const seen = {};
          for (const h of c.T.verts[v].hexes) {
            const pp = hexPips(c, h);
            if (!pp) continue;
            s += pp;
            const r = hexRes(st, h);
            if (r && !seen[r] && !have0[r]) { seen[r] = 1; s += 2; }
          }
          return { v, s };
        }).sort((a, b) => b.s - a.s || a.v - b.v);
        if (!spots.length) return null;
        const top = spots.slice(0, Math.min(6, spots.length));
        return { a: { t: 'place_building', v: anyOf(top).v } };
      }
      case 'setup_road': {
        const r = setupRoad(c, d);
        if (r && BH.rand(box) < 0.6) return r;
        const s = E.setupRoadSpots(st);
        if (!s.length) return r;
        return { a: { t: 'place_road', e: anyOf(s) } };
      }
      case 'preroll': {
        if (coreCard(st, 'knight') && E.canPlay(st, p, 'knight') && st.robber >= 0 && hexStakes(c)[st.robber] && hexStakes(c)[st.robber][p] && BH.rand(box) < 0.5) return { a: { t: 'play', card: 'knight' } };
        return { a: { t: 'roll' } };
      }
      case 'trade_response': {
        if (nearWin(c, d.from)) return { a: { t: 'respond', accept: false }, why: 'Decline: ' + pname(st, d.from) + ' is too close to winning.' };
        if (!holdsMe(c, d.get)) return { a: { t: 'respond', accept: false } };
        const ng = count(d.give) - 0.5 * (d.give.gold || 0), nt = count(d.get) - 0.5 * (d.get.gold || 0);
        let last = false;
        for (const k in d.get) if (have(c, k) - d.get[k] < 1) last = true;
        const ok = ng >= nt && !last && BH.rand(box) < (ng > nt ? 0.8 : 0.5);
        return { a: { t: 'respond', accept: ok } };
      }
      case 'trade_choose': {
        let pick = -1;
        d.options.forEach((o, i) => {
          if (pick >= 0 || nearWin(c, o.player) || !holdsMe(c, o.give)) return;
          if (!o.counter || count(o.get) >= count(o.give)) pick = i;
        });
        return { a: { t: 'choose_trade', pick } };
      }
      case 'main':
        return easyMain(c, coin);
      case 'discard':
      case 'forced_give': {
        const h = Object.assign({}, c.hand), out = {};
        for (let i = 0; i < d.count; i++) {
          let bk = null;
          for (const k of RES) if (h[k] > 0 && (bk == null || h[k] > h[bk] || (h[k] === h[bk] && BH.rand(box) < 0.5))) bk = k;
          if (!bk) break;
          out[bk] = (out[bk] || 0) + 1; h[bk]--;
        }
        return { a: { t: d.type === 'discard' ? 'discard' : 'give', cards: out } };
      }
      case 'move_robber': {
        const stakes = hexStakes(c);
        const all = E.robberHexes(st);
        if (!all.length) return null;
        let opts = all.filter((h) => h >= 0 && !stakes[h][p] && hexPips(c, h));
        if (!opts.length) opts = all;
        if (BH.rand(box) < 0.6) {
          const withRival = opts.filter((h) => h >= 0 && c.rivals.some((q) => stakes[h][q]));
          if (withRival.length) opts = withRival;
        }
        return { a: { t: 'move_robber', hex: anyOf(opts) } };
      }
      case 'steal':
        return { a: { t: 'steal', target: anyOf(d.options) } };
      case 'free_road':
        return freeRoad(c);
      case 'event_pick': {
        const need = {};
        for (const k of RES) if (st.supply[k] > 0) need[k] = (c.prod.rate[p][k] > 0 ? 1 : 2) + BH.rand(box);
        const k = Object.keys(need).sort((a, b) => need[b] - need[a])[0];
        return k ? { a: { t: 'pick', res: k } } : null;
      }
      case 'event_give':
      case 'helpful_give': {
        let bk = null;
        for (const k of RES) if (c.hand[k] > 0 && (bk == null || c.hand[k] > c.hand[bk])) bk = k;
        if (!bk) return null;
        return { a: d.type === 'helpful_give' ? { t: 'give', res: bk, to: anyOf(d.options) } : { t: 'give', res: bk } };
      }
      case 'damage_road':
      case 'neutral_road':
      case 'neutral_settlement': {
        const list = E.actions(st);
        return list.length ? { a: anyOf(list) } : null;
      }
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
    const dots = (v) => rawPips(c, v);
    const pickBest = (list) => {
      let top = -1;
      for (const v of list) top = Math.max(top, dots(v));
      const good = list.filter((v) => dots(v) >= top - 1);
      return good[BH.randInt(box, good.length)];
    };
    const pls = plans(c).slice(0, 3);
    const plan = pls.length ? pls[Math.floor(coin('plan') * pls.length)] : null;
    const rSpots = E.roadSpots(st, p);
    const wishes = [];
    if (cSpots.length && coin('city') < 0.95) wishes.push({ t: 'build_city', cost: E.cost(st, p, 'city'), a: () => ({ t: 'build_city', v: pickBest(cSpots) }) });
    if (vSpots.length && coin('settle') < 0.95) wishes.push({ t: 'build_settlement', cost: E.cost(st, p, 'settlement'), a: () => ({ t: 'build_settlement', v: pickBest(vSpots) }) });
    const dmg = myDamaged(c);
    if (dmg.length && coin('repair') < 0.8) wishes.push({ t: 'repair_road', cost: E.cost(st, p, 'repair'), a: () => ({ t: 'repair_road', e: dmg[0] }) });
    if (plan && rSpots.includes(plan.e) && (!vSpots.length || coin('road2') < 0.1) && coin('road') < 0.85) {
      wishes.push({ t: 'build_road', cost: E.cost(st, p, 'road'), a: () => ({ t: 'build_road', e: plan.e }) });
    }
    if (devAvail(st) && coin('dev') < 0.35) wishes.push({ t: 'buy_dev', cost: E.cost(st, p, 'dev'), a: () => ({ t: 'buy_dev' }) });
    if (wishes.length > 1 && coin('muddle') < 0.25) wishes.push(wishes.shift());
    for (const w of wishes) if (E.canAfford(st, p, w.cost)) { const a = w.a(); return { a, why: Bots.describe(st, a) + '.' }; }

    const missingOf = (cost) => { let m = 0; for (const k in cost) m += Math.max(0, cost[k] - have(c, k)); return m; };
    if (c.canTrade) {
      const fat = c.handSize >= 8;
      // gold: buy the one missing card
      if (c.coins && c.gold >= TB.GOLD_FOR_RESOURCE && (st.flags.goldBuys || 0) < TB.GOLD_BUYS_PER_TURN) {
        for (const w of wishes) {
          if (missingOf(w.cost) !== 1) continue;
          let get = null;
          for (const k in w.cost) if (k !== 'gold' && c.hand[k] < w.cost[k]) get = k;
          if (get && st.supply[get] > 0) return { a: { t: 'gold_for_resource', get }, why: 'Buy 1 ' + lc(get) + ' with gold.' };
        }
      }
      if (mem.supply < (fat ? 3 : 2) && coin('bank') < 0.9) {
        const order = wishes.slice().sort((a, b) => missingOf(a.cost) - missingOf(b.cost));
        for (const w of order) {
          const missing = [];
          for (const k in w.cost) if (k !== 'gold') for (let j = c.hand[k]; j < w.cost[k]; j++) missing.push(k);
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
      const hist = offerHistory(c);
      if (c.canOffer && !hist.n && st.flags.offers < 20 && coin('offer') < 0.6) {
        for (const w of wishes) {
          if (missingOf(w.cost) !== 1) continue;
          let get = null;
          for (const k in w.cost) if (k !== 'gold' && c.hand[k] < w.cost[k]) get = k;
          let give = null, pile = 0;
          for (const k of RES) { const spare = c.hand[k] - (w.cost[k] || 0); if (spare > pile && k !== get) { pile = spare; give = k; } }
          const who = c.rivals.filter((q) => c.sizes[q] > 0 && !nearWin(c, q));
          if (!get || !give || !who.length) continue;
          const a = { t: 'offer_trade', to: who[BH.randInt(box, who.length)], give: one(give), get: one(get) };
          return { a, why: Bots.describe(st, a) + '.' };
        }
      }
    }
    // Catan for Two: a forced trade now and then when the tokens pile up
    if (tokensOn(st) && !st.flags.tokens && c.pl.tradeTokens >= Math.max(3, E.tokenCost(st, p)) && E.handSize(st, c.rivals[0]) >= 3 && coin('tokens') < 0.3) {
      return { a: { t: 'spend_tokens', what: 'forced_trade' }, why: 'Spend trade tokens on a Forced Trade.' };
    }
    if (!st.flags.devPlayed && !mem.plays && coin('play') < 0.6) {
      const cards = E.playableCards(st, p);
      if (cards.length) {
        const card = cards[BH.randInt(box, cards.length)];
        const opts = E.playOptions(st, p, card);
        const a = Object.assign({ t: 'play', card }, opts[BH.randInt(box, opts.length)]);
        return { a, why: Bots.describe(st, a) + '.' };
      }
    }
    if (plan && rSpots.includes(plan.e) && coin('impulse') < 0.5 && E.canAfford(st, p, E.cost(st, p, 'road'))) return { a: { t: 'build_road', e: plan.e }, why: 'Build towards a new site.' };
    if (!c.plug || !c.plug.main) { const sa = genericMain(c, 'main'); if (sa) return sa; }
    return end;
  }

  // ---------------------------------------------------------------- dispatch
  function decide(state, d, L, mem) {
    const c = makeCtx(state, d.player, L, mem);
    if (c.plug && typeof c.plug.decide === 'function') {
      const r = plug(c, 'decide', d);
      if (r && r.a) return r;
    }
    if (L.id === 'easy') {
      const r = easyDecide(c, d);
      if (r) return r;
      return generic(c, d);
    }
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
      const d = E.decision(state);
      if (d.type === 'trade_choose' && a.t === 'choose_trade') return Number.isInteger(a.pick) && a.pick >= -1 && a.pick < d.options.length;
      if (d.type === 'trade_response' && a.t === 'respond' && a.counter) {
        if (!a.counter.give || !a.counter.get || !shapeOk(a.counter.give, a.counter.get)) return false;
        const pl = state.players[d.player];
        for (const k in a.counter.get) if ((k === 'gold' ? pl.gold || 0 : pl.hand[k] || 0) < a.counter.get[k]) return false;
        a = { t: 'respond', accept: false };
      }
    }
    const c = E.clone(state, false);
    c.log = [];
    try { E.apply(c, a); return true; } catch (err) {
      return !(err && err.rule) && state.rng == null;
    }
  }

  function fallback(state, d) {
    const tries = [];
    if (d.type === 'main') tries.push({ t: 'end_turn' });
    if (d.type === 'preroll') tries.push({ t: 'roll' });
    if (d.type === 'trade_response') tries.push({ t: 'respond', accept: false });
    if (d.type === 'trade_choose') tries.push({ t: 'choose_trade', pick: -1 });
    if (d.type === 'free_road') tries.push({ t: 'skip' });
    if (d.type === 'discard' && state.players[d.player]) tries.push({ t: 'discard', cards: E.sampleCards(state.players[d.player].hand, d.count, { rng: state.seq | 0 }) });
    if (d.type === 'forced_give' && state.players[d.player]) tries.push({ t: 'give', cards: E.sampleCards(state.players[d.player].hand, d.count, { rng: state.seq | 0 }) });
    for (const a of tries) if (legal(state, a)) return a;
    let list = [];
    try { list = E.actions(state); } catch (err) { list = []; }
    for (const a of list) if (a && a.t !== 'offer_trade' && legal(state, a)) return a;
    try { const a = E.randomAction(state, { rng: (state.seq | 0) + 17 }); if (a) return a; } catch (err) { /* nothing */ }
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
    let ok = false;
    try { ok = !!(r && legal(state, r.a)); } catch (err) { ok = false; }
    if (!ok) {
      Bots.stats.fallbacks++;
      let a = null;
      try { a = fallback(state, d); } catch (err) { Bots.stats.errors++; Bots.stats.lastError = err; a = { t: 'end_turn' }; }
      r = { a, why: '' };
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
      player: d.player, hand: Object.assign({}, c.hand), gold: c.gold, R: c.R,
      goals: c.goals.map((g) => ({ key: g.key, a: g.a, cost: g.cost, value: +g.value.toFixed(1), eta: +g.eta.toFixed(1), prio: +g.prio.toFixed(1),
        trades: g.plan ? g.plan.trades.length : -1, score: g.plan ? +scoreGoal(c, g).toFixed(1) : null })),
      plans: plans(c).slice(0, 5).map((x) => ({ e: x.e, v: x.v, d: x.d, val: +x.val.toFixed(1) })),
      cards: cardCandidates(c).map((k) => ({ a: k.a, score: +k.score.toFixed(1) })),
    };
  };

  Bots.describe = function (state, a) {
    if (!a) return '';
    const st = state;
    let d = null;
    try { d = E.decision(st); } catch (err) { d = null; }
    const me = d ? d.player : st.cur;
    const pg = plugOf(st);
    if (pg && typeof pg.describe === 'function') {
      try { const s = pg.describe(st, a); if (s) return s; } catch (err) { /* ignore */ }
    }
    switch (a.t) {
      case 'place_building':
        if (a.n != null) return 'Build a settlement for ' + pname(st, a.n);
        return 'Found your ' + (d && d.kind ? d.kind : 'settlement') + ' here';
      case 'place_road':
        if (a.n != null) return 'Build a road for ' + pname(st, a.n);
        return d && d.type === 'free_road' ? 'Lay a free road here' : 'Lay a road here';
      case 'roll': return st.variants && st.variants.events ? 'Reveal the next event card' : 'Roll the dice';
      case 'play': {
        const def = E.devDef(st, a.card);
        let s = 'Play ' + (def ? def.name : a.card);
        if (a.card === 'invention' && Array.isArray(a.res)) s += ' (' + a.res.map(lc).join(' and ') + ')';
        else if (a.card === 'monopoly' && a.res) s += ' on ' + lc(a.res);
        return s;
      }
      case 'discard': return 'Discard ' + E.listCards(a.cards || {});
      case 'move_robber': return a.hex < 0 ? 'Take the robber off the board' : 'Send the robber to the ' + hexText(st, a.hex);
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
      case 'supply_trade': return 'Trade ' + E.tradeRatio(st, me, a.give) + ' ' + lc(a.give) + ' to the supply for 1 ' + lc(a.get);
      case 'offer_trade': {
        const whom = a.to === 'all' ? 'everyone' : Array.isArray(a.to) ? listOr(st, a.to) : pname(st, a.to);
        return 'Offer ' + whom + ' ' + E.listCards(a.give || {}) + ' for ' + E.listCards(a.get || {});
      }
      case 'end_turn': return 'End your turn';
      case 'pick': return 'Take 1 ' + lc(a.res) + ' from the supply';
      case 'give':
        if (a.cards) return 'Give back ' + E.listCards(a.cards);
        return 'Give 1 ' + lc(a.res) + (a.to != null ? ' to ' + pname(st, a.to) : d && d.to != null ? ' to ' + pname(st, d.to) : '');
      case 'damage': return 'Let the earthquake damage this road';
      case 'repair_road': return 'Repair your damaged road';
      case 'spend_tokens': return a.what === 'forced_trade' ? 'Spend trade tokens on a Forced Trade' : 'Spend trade tokens to send the robber to the desert';
      case 'knight_tokens': return 'Trade in a knight for 2 trade tokens';
      case 'buy_gold': return 'Trade ' + E.tradeRatio(st, me, a.give) + ' ' + lc(a.give) + ' for 1 gold';
      case 'gold_for_resource': return 'Pay ' + TB.GOLD_FOR_RESOURCE + ' gold for 1 ' + lc(a.get);
      default: return String(a.t || '').replace(/_/g, ' ');
    }
  };

  // ---------------------------------------------------------------- helpers for scenario plug-ins
  Bots.H = {
    makeCtx: (state, p, level) => makeCtx(state, p, PROFILE[levelFor(state, p, level)], getMem(state, p, false)),
    prepare, hexPips, hexRes: (c, h) => hexRes(c.state, h), rawPips, spotPips, settlementWorth, portBonus, portsGain, winBonus,
    reach, rivalDist, roadPlans, plans, longRoad, copyValue, leastUseful, mostUseful, swapGain, bankPlan, etaRounds,
    hexStakes, robberOptions, moveRobber, scoreGoal, sevenRisk, goalName,
    actions: (c) => { try { return E.actions(c.state); } catch (err) { return []; } },
    lookahead, generic, legal, have, holds: holdsMe, goldValue, nearWin, awardDelta, roadLens,
    coin: (c, key) => hash01(seedOf(c.state), c.state.turn * 8 + c.p, strHash(String(key))),
    rand: (c) => BH.rand(c.box),
    cfg, isCore: CORE_ACTIONS,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
