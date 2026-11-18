/* Traders & Barbarians — bot plug-in for "Rivers of Catan" (TB.Bots.scenarios.rivers).
 *
 * What it adds to the generic planner (src/tb/ai/bots.js):
 * - Gold standing: Wealthiest Catanian (+1, the one player with the most gold) and Poor Catanian (-2, everyone
 *   tied for the least) are priced into every gold change, weighted more as the game nears its end. Gold is
 *   worth more when spending it would make you Poor or cost you Wealthiest, so the planner then stops paying
 *   gold for cards (and offering it in trades); otherwise 2 gold for the missing card is a cheap trade.
 * - Buying gold: spare cards become gold when that lifts you out of Poor or makes you Wealthiest at a fair
 *   price (or wins the game on the spot).
 * - Bridges: a purchase worth its 3 gold, the settlement sites it brings closer than any road could (the river
 *   is otherwise a wall), and its length for the Longest Road (a bridge counts as a road).
 * - River gold: corners on river tiles (+1 gold) in setup and settling, and roads along river tiles (+1 gold)
 *   in setup and when such a road is as short a way to the next site as the planner's own.
 * Easy plays simply: a bridge now and then when it can afford one.
 */
(function (root) {
  'use strict';
  const TB = root.TB;
  const E = TB.E;
  const Bots = TB.Bots;
  if (!Bots || !Bots.H) return;
  const H = Bots.H;
  const mod = () => TB.SC.rivers;
  const G = TB.RIVER_GOLD;
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const lc = (k) => (TB.LABEL[k] || k).toLowerCase();
  const TUNE = (root.process && root.process.env && root.process.env.TBTUNE) || ''; // TEMP
  const off = (c, k) => c.L.id === 'hard' && TUNE.includes(k); // TEMP

  // ---------------------------------------------------------------- gold standing
  /* Wealthiest / Poor points of every seat for a gold list. */
  function standOf(golds) {
    const max = Math.max.apply(null, golds), min = Math.min.apply(null, golds);
    let top = 0;
    for (const g of golds) if (g === max) top++;
    return golds.map((g) => (g === max && top === 1 ? 10 * G.wealthiest : 0) + (g === min ? 10 * G.poor : 0));
  }
  /* Points for me (rivals' changes weighted by threat) of my gold going from its current amount to g. */
  function standDelta(c, g) {
    const st = c.state;
    const golds0 = st.players.map((pl) => pl.gold || 0);
    if (golds0.length < 2) return 0;
    const golds1 = golds0.slice();
    golds1[c.p] = Math.max(0, g);
    const s0 = standOf(golds0), s1 = standOf(golds1);
    let d = s1[c.p] - s0[c.p];
    for (const q of c.rivals) d -= 0.25 * (c.threat[q] || 0) * (s1[q] - s0[q]);
    return d;
  }
  /* How much the standing counts now: it keeps changing, but it decides the final score. */
  function urgency(c) {
    const lo = TUNE.includes('ulo') ? 0.15 : TUNE.includes('uhi') ? 0.8 : 0.4;
    if (c.sc.urg == null) c.sc.urg = lo + (1 - lo) * clamp((c.maxVp - 4) / Math.max(1, c.target - 6), 0, 1);
    return c.sc.urg;
  }
  /* Points of gaining n gold now. */
  function goldPts(c, n) {
    return 0.8 * n + urgency(c) * standDelta(c, c.gold + n);
  }

  function goldValue(c) {
    const base = c.L.id === 'easy' ? 1.2 : 1.1;
    if (c.L.id === 'easy' || off(c, 'nogv')) return base;
    const lose2 = -standDelta(c, c.gold - TB.GOLD_FOR_RESOURCE);
    const extra = Math.max(0, lose2) / TB.GOLD_FOR_RESOURCE * urgency(c) * (c.L.id === 'hard' ? 1 : 0.6);
    return base + Math.min(4, extra);
  }

  /* Spare cards into gold when that changes the standing (hard / medium). */
  function standingBuys(c) {
    const st = c.state;
    if (!c.myTurn || !c.coins || off(c, 'nobuy')) return null;
    H.prepare(c);
    const h = Object.assign({}, c.hand);
    const got = (c.mem && c.mem.got) || {};
    let loss = 0, first = null, best = null;
    const maxK = c.L.id === 'hard' ? 3 : 2;
    for (let k = 1; k <= maxK; k++) {
      let bk = null, bl = Infinity;
      for (const r of TB.RES) {
        if (got[r]) continue;
        const ratio = c.ratio[r];
        if ((h[r] || 0) < ratio) continue;
        let l = 0;
        for (let i = 0; i < ratio; i++) l += H.copyValue(c, r, h[r] - i);
        if (l < bl) { bl = l; bk = r; }
      }
      if (!bk) break;
      if (!first) first = bk;
      h[bk] -= c.ratio[bk];
      loss += bl;
      const sd = standDelta(c, c.gold + k);
      if (sd <= 0) continue;
      const myVp1 = c.myVp + (standOf(st.players.map((pl, q) => (q === c.p ? c.gold + k : pl.gold || 0)))[c.p] - standOf(st.players.map((pl) => pl.gold || 0))[c.p]) / 10;
      const wins = c.myTurn && myVp1 >= c.target;
      const score = wins ? 1000 : urgency(c) * sd + 0.8 * k - 0.75 * loss - (k - 1) * 0.5;
      if (score > 1.5 && (!best || score > best.score)) best = { k, score, wins };
    }
    if (!best) return null;
    const what = best.wins ? 'that wins the game' : standDelta(c, c.gold + best.k) >= 15 ? 'it lifts you out of the Poor Catanian spot' : 'it makes you the Wealthiest Catanian';
    return { a: { t: 'buy_gold', give: first }, score: best.score,
      why: 'Trade ' + c.ratio[first] + ' ' + lc(first) + ' for 1 gold' + (best.k > 1 ? ' (' + best.k + ' gold in all)' : '') + ': ' + what + '.' };
  }

  // ---------------------------------------------------------------- bridges
  /* Distances from v over free road edges (bridge sites excluded), up to maxD. */
  function bfsFrom(c, v, maxD) {
    const T = c.T, st = c.state;
    const dist = new Map([[v, 0]]);
    const q = [v];
    for (let i = 0; i < q.length; i++) {
      const u = q[i], du = dist.get(u);
      if (du >= maxD) continue;
      const b = st.buildings[u];
      if (b && b.p !== c.p && u !== v) continue;
      for (const e of T.verts[u].edges) {
        if (c.edgeOwner[e] != null || !c.roadOk[e]) continue;
        const ed = T.edges[e];
        const w = ed.a === u ? ed.b : ed.a;
        if (dist.has(w)) continue;
        dist.set(w, du + 1);
        q.push(w);
      }
    }
    return dist;
  }
  function myReach(c) {
    if (!c.sc.R) c.sc.R = H.reach(c, 4);
    return c.sc.R;
  }
  /* Settlement sites a bridge on e brings closer, in the road planner's points. */
  function bridgeReach(c, e) {
    if (c.pieces.settlements <= 0) return { val: 0 };
    const st = c.state, T = c.T, ed = T.edges[e];
    const R = myReach(c);
    let far = null;
    if (R.dist[ed.a] === 0 && R.dist[ed.b] !== 0) far = ed.b;
    else if (R.dist[ed.b] === 0 && R.dist[ed.a] !== 0) far = ed.a;
    if (far == null) return { val: 0 };
    const fb = st.buildings[far];
    if (fb && fb.p !== c.p) return { val: 0 };
    const D = bfsFrom(c, far, 3);
    const rd = c.L.id === 'hard' ? H.rivalDist(c) : null;
    let best = { val: 0 };
    const rw = c.L.id === 'hard' ? 1 : 0.85;
    for (const [u, du] of D) {
      if (!c.spotOk[u]) continue;
      const d = 1 + du;
      const old = R.dist[u];
      if (d >= old) continue;
      let w = H.settlementWorth(c, u);
      if (rd) w *= rd[u] < d ? 0.45 : rd[u] === d ? 0.75 : 1;
      const now = (rw * w * 2) / (2 * d + 4);
      const before = old > 4 ? 0 : (rw * w * 2) / (2 * old + 4);
      const val = now - before;
      if (val > best.val) best = { val, v: u, d };
    }
    return best;
  }
  function bridgeRoad(c, e) {
    const st = c.state;
    if (H.cfg(st, 'longestRoad', true) === false) return 0;
    const lens0 = H.roadLens(c).slice();
    const old = st.bridges[e];
    st.bridges[e] = c.p;
    let len;
    try { len = E.roadLength(st, c.p); } finally { if (old == null) delete st.bridges[e]; else st.bridges[e] = old; }
    if (len <= lens0[c.p]) return 0;
    const lens1 = lens0.slice();
    lens1[c.p] = len;
    let v = H.awardDelta(c, lens0, lens1);
    if (v === 0) {
      let rmax = 0;
      for (let q = 0; q < lens0.length; q++) if (q !== c.p) rmax = Math.max(rmax, lens0[q] || 0);
      if (len >= rmax - 1 && len >= 3) v = 3;
    }
    if (v > 0 && st.longestRoad !== c.p && v >= 15) v += H.winBonus(c, TB.AWARD_VP);
    return v;
  }
  function bridgeGoals(c) {
    const st = c.state;
    const spots = mod().bridgeSpots(st, c.p);
    if (!spots.length || off(c, 'nobridge')) return [];
    let best = null;
    for (const e of spots) {
      const br = bridgeReach(c, e);
      const lr = bridgeRoad(c, e);
      const gold = goldPts(c, G.bridge);
      const value = br.val + lr + gold;
      if (!best || value > best.value) best = { e, value, br, lr, gold };
    }
    if (!best || best.value <= 0) return [];
    const why = best.br.val > Math.max(best.lr, best.gold) ? 'Build a bridge: it crosses the river towards a good settlement site and earns ' + G.bridge + ' gold.'
      : best.lr > best.gold ? 'Build a bridge: it lengthens your road towards the Longest Road and earns ' + G.bridge + ' gold.'
        : 'Build a bridge for the ' + G.bridge + ' gold it earns' + (standDelta(c, c.gold + G.bridge) > 0 ? ': that improves your gold standing.' : '.');
    return [{ key: 'bridge', kind: 'bridge', cost: E.cost(st, c.p, 'bridge'), value: best.value, a: { t: 'build_bridge', e: best.e }, why }];
  }

  /* A road along a river tile that is as short a way to the planner's site as its own choice (+1 gold). */
  function riverRoadGoal(c) {
    const st = c.state;
    const g = c.roadGoal;
    if (!g || mod().riverEdge(st, g.a.e) || off(c, 'noriverroad')) return [];
    const pl = H.plans(c)[0];
    if (!pl || pl.e !== g.a.e) return [];
    const spots = E.roadSpots(st, c.p).filter((e) => e !== g.a.e && mod().riverEdge(st, e));
    if (!spots.length) return [];
    const D = bfsFrom(c, pl.v, pl.d);
    const R = myReach(c);
    for (const e of spots) {
      const ed = c.T.edges[e];
      const near = R.dist[ed.a] === 0 ? ed.b : R.dist[ed.b] === 0 ? ed.a : null;
      if (near == null || !D.has(near) || 1 + D.get(near) !== pl.d) continue;
      return [{ key: 'road', kind: 'road', cost: g.cost, value: g.value + goldPts(c, G.road), a: { t: 'build_road', e },
        why: 'Lay a road along the river towards your next site: just as short, and it earns ' + G.road + ' gold.' }];
    }
    return [];
  }

  // ---------------------------------------------------------------- setup roads
  function setupRoad(c, d) {
    const st = c.state, T = c.T, v0 = d.v;
    const spots = E.setupRoadSpots(st);
    if (!spots.length) return null;
    let best = null;
    for (const e of spots) {
      const ed = T.edges[e];
      const w = ed.a === v0 ? ed.b : ed.a;
      const dist = new Map([[w, 1], [v0, 0]]);
      const q = [w];
      const vals = [];
      for (let i = 0; i < q.length; i++) {
        const u = q[i], du = dist.get(u);
        if (c.spotOk[u] && u !== v0 && !T.verts[u].adj.includes(v0)) {
          vals.push((H.spotPips(c, u) + H.portBonus(c, u) + (mod().riverVertex(st, u) ? 1 : 0)) / (1 + 0.5 * du));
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
      const river = mod().riverEdge(st, e);
      if (river) s += c.L.id === 'hard' ? 1.6 : 1.2;
      // a bridge site at the far end: the road leads to a crossing
      if (T.verts[w].edges.some((x) => st.layout.bridgeSites.includes(x))) s += 0.4;
      s += 0.01 * H.rand(c);
      if (!best || s > best.s) best = { s, e, river };
    }
    return { a: { t: 'place_road', e: best.e }, why: 'Point your road at the best corner you could settle later' + (best.river ? ', along the river for 1 gold.' : '.') };
  }

  // ---------------------------------------------------------------- easy
  function easyMain(c) {
    const st = c.state;
    if (H.coin(c, 'bridge') > 0.5 || !E.canAfford(st, c.p, E.cost(st, c.p, 'bridge'))) return null;
    const spots = mod().bridgeSpots(st, c.p);
    if (!spots.length) return null;
    return { a: { t: 'build_bridge', e: spots[Math.floor(H.coin(c, 'where') * spots.length)] }, why: 'Build a bridge for the gold.' };
  }

  Bots.scenarios.rivers = {
    decide(c, d) {
      if (c.L.id === 'easy') {
        if (d.type === 'main' && !(c.mem.scActs > 0)) return easyMain(c);
        return null;
      }
      if (d.type === 'setup_road' && !off(c, 'nosetup')) return setupRoad(c, d);
      return null;
    },
    goals(c) {
      return bridgeGoals(c).concat(riverRoadGoal(c));
    },
    main(c) {
      const out = [];
      const b = standingBuys(c);
      if (b) out.push(b);
      return out;
    },
    goldValue,
    spotValue: (c, v) => (!off(c, 'nospot') && mod().riverVertex(c.state, v) ? goldPts(c, G.settlement) : 0),
    setupValue: (c, v) => (mod().riverVertex(c.state, v) ? (c.L.id === 'hard' ? 1.5 : 1) : 0),
    describe(state, a) {
      if (a.t === 'build_bridge') return 'Build a bridge (' + G.bridge + ' gold)';
      return null;
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
