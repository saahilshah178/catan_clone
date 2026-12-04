/* Traders & Barbarians — bot plug-in for the scenario "Traders & Barbarians" (TB.Bots.scenarios.traders).
 *
 * The scenario is a delivery race: every commodity carried from one commodity hex to the plaza that wants it is
 * a victory point plus gold, so the plug-in plans the wagon first and fits the island game around it.
 *
 * Wagon routes. route(c, q, from, budgets) is a Dijkstra over corners for player q whose labels are
 * (move index, MP used in that move, gold spent): a side costs what the rules module's stepCost says (2, 1 on
 * your own road, 1 + 1 gold on a rival road while you still have the gold, +2 with a barbarian), a move ends
 * when the next side does not fit in its MP, and entering a plaza ends the move (plazas are only targets).
 * budgets lists the MP of the moves still to come (this move, a Swift Journey move, then one move per turn).
 * Routes are cached per context; the costs of a player are computed once per context.
 *   - loaded: go to the one plaza that wants the cargo (sand -> glassworks, tools -> quarry, marble and glass
 *     -> castle); empty: go to the plaza whose pick-up is quickest counting the trip on afterwards (each stack
 *     holds two kinds that go to the two other hexes, so the follow-up trip is the average of the two).
 *   - each wagon decision: try to drive off a barbarian when one stands beside the wagon (free; a success lets
 *     us move it onto a rival's route), feed 1 wheat when the extra 2 MP finish the trip this move or save a
 *     whole turn and the wheat is worth less than that, else take the next side of the route, else stop.
 * Purchases (goals): wagon upgrades priced as deliveries gained over the rest of the game (more MP per turn,
 *   more gold per delivery, the level-5 point), roads on the plaza-to-plaza routes (each own road halves the
 *   MP of that side; interior paths are used on every visit), both traded for like cities.
 * Cards: Swift Journey when the second move finishes a delivery this turn (or saves a turn on a long trip);
 *   Knight for the Largest Army race and to move a barbarian off our route onto a rival's route or road
 *   (stealing from the road's owner). 7s, Knights and drive-offs share the barbarian placement scorer.
 * Gold: worth a little more while low (it pays rival roads), a little less when plentiful (2 gold buy a card).
 * Easy: a stack picked at random (kept for the trip), drive-offs now and then, no wheat or route roads, upgrades
 * now and then. Medium: roughly the nearest stack, routes planned as if no barbarian stood in the way, drive-offs
 * only against a barbarian on the very next side, no wheat, Swift Journey only to finish a delivery, a flat price
 * for every upgrade, no roads just for the wagon, barbarians placed for the steal and its own route only. */
(function (root) {
  'use strict';
  const TB = root.TB;
  const E = TB.E;
  const Bots = TB.Bots;
  if (!Bots || !Bots.H) return;
  const H = Bots.H;
  const W = TB.WAGON;
  const KEYS = ['quarry', 'glassworks', 'ccastle'];
  const PLACE = { quarry: 'quarry', glassworks: 'glassworks', ccastle: 'castle' };
  const cname = (k) => (TB.COMMODITY_LABEL[k] || k).toLowerCase();
  const M = () => TB.SC.traders;
  const INF = 1e9;
  const TUNE = { upg: 1, road: 1, rl: 0.9, dev: 1.8, after: 0.8, rivw: 0.5, myw: 1 };
  // where each commodity goes
  const DEST = {};
  for (const k of KEYS) for (const c of TB.WANTS[k]) DEST[c] = k;
  // what each stack yields (both kinds equally likely: the stacks are hidden)
  const YIELD = {};
  for (const k of KEYS) YIELD[k] = Object.keys(TB.STACKS[k]);

  const lvl = (c) => c.L.id;
  const mpOf = (level) => W.mp[Math.max(0, Math.min(W.mp.length, level) - 1)];
  // the plazas of each kind of commodity hex (one each with 3-4 players; 5-6: three quarries, three glassworks;
  // 7-8: three quarries, three glassworks, two castles)
  const plazasOf = (st, k) => {
    const list = st.layout.commodityList;
    const hexes = list ? list.filter((x) => x.key === k).map((x) => x.hex) : [st.layout.commodity[k]];
    const out = [];
    for (const h of hexes) { const pz = st.layout.plazas.find((x) => x.hex === h); if (pz) out.push(pz.v); }
    return out;
  };
  /* The plaza of kind k nearest by `dist` (the first one on a tie), or -1. */
  const nearestOf = (st, k, dist) => {
    let best = -1;
    for (const v of plazasOf(st, k)) if (best < 0 || dist[v] < dist[best]) best = v;
    return best;
  };
  const stackLeft = (st, k) => (st.stacks && st.stacks[k] ? st.stacks[k].length : 0);

  // ------------------------------------------------------------------ routes
  function costsFor(c, q) {
    c.sc.costs = c.sc.costs || {};
    if (c.sc.costs[q]) return c.sc.costs[q];
    const st = c.state, NE = c.T.edges.length;
    const mp = new Int8Array(NE), gold = new Int8Array(NE);
    for (let e = 0; e < NE; e++) {
      const x = M().stepCost(st, q, e);
      if (!x) { mp[e] = -1; continue; }
      mp[e] = x.mp; gold[e] = x.gold;
      // the medium bot does not plan around barbarians (it finds out when it gets there)
      if (q === c.p && lvl(c) === 'medium' && st.barbarians.includes(e)) mp[e] -= TB.WAGON_MOVE.barbarian;
    }
    return (c.sc.costs[q] = { mp, gold });
  }
  /* Dijkstra with (move, used, gold) labels. budgets: MP of the coming moves; the last entry repeats.
   * extraOwn: an edge counted as q's own road (to price a road before building it). */
  function route(c, q, from, budgets, extraOwn) {
    const key = q + ':' + from + ':' + budgets.join(',') + ':' + (extraOwn == null ? '' : extraOwn);
    c.sc.routes = c.sc.routes || {};
    if (c.sc.routes[key]) return c.sc.routes[key];
    const st = c.state, T = c.T, NV = T.verts.length;
    const cost = costsFor(c, q);
    const goldHave = q < st.players.length ? st.players[q].gold || 0 : 0;
    const B = (t) => budgets[Math.min(t, budgets.length - 1)];
    const tt = new Int32Array(NV).fill(INF), uu = new Int32Array(NV).fill(INF), gg = new Int32Array(NV).fill(INF);
    const prevE = new Int32Array(NV).fill(-1), done = new Uint8Array(NV);
    const better = (t, u, g, v) => t < tt[v] || (t === tt[v] && (u < uu[v] || (u === uu[v] && g < gg[v])));
    if (from < 0) return { tt, uu, gg, prevE, from };
    tt[from] = 0; uu[from] = 0; gg[from] = 0;
    for (;;) {
      let v = -1;
      for (let x = 0; x < NV; x++) if (!done[x] && tt[x] < INF && (v < 0 || better(tt[x], uu[x], gg[x], v))) v = x;
      if (v < 0) break;
      done[v] = 1;
      if (v !== from && T.verts[v].plaza != null) continue; // entering a plaza ends the move
      for (const e of T.verts[v].edges) {
        let m = cost.mp[e];
        if (m < 0) continue;
        let g = cost.gold[e];
        if (e === extraOwn && g === 0 && st.roads[e] == null) m -= 1;
        if (g && gg[v] + g > goldHave) continue;
        const ed = T.edges[e];
        const w = ed.a === v ? ed.b : ed.a;
        if (done[w]) continue;
        let t = tt[v], u = uu[v] + m;
        if (u > B(t)) { t++; u = m; if (u > B(t)) continue; }
        if (better(t, u, gg[v] + g, w)) { tt[w] = t; uu[w] = u; gg[w] = gg[v] + g; prevE[w] = e; }
      }
    }
    const r = { tt, uu, gg, prevE, from };
    c.sc.routes[key] = r;
    return r;
  }
  function pathTo(c, r, to) {
    const T = c.T, out = [];
    let v = to, guard = 0;
    while (v !== r.from && r.prevE[v] >= 0 && guard++ < 200) {
      const e = r.prevE[v];
      out.push(e);
      const ed = T.edges[e];
      v = ed.a === v ? ed.b : ed.a;
    }
    return out.reverse();
  }
  /* Plain MP distance (gold priced at 0.4 MP), for planning beyond the current trip. */
  function mpDist(c, q, from, extraOwn) {
    const key = q + ':' + from + ':' + (extraOwn == null ? '' : extraOwn);
    c.sc.mpd = c.sc.mpd || {};
    if (c.sc.mpd[key]) return c.sc.mpd[key];
    const st = c.state, T = c.T, NV = T.verts.length;
    const cost = costsFor(c, q);
    const dist = new Float64Array(NV).fill(INF), prevE = new Int32Array(NV).fill(-1), done = new Uint8Array(NV);
    dist[from] = 0;
    for (;;) {
      let v = -1;
      for (let x = 0; x < NV; x++) if (!done[x] && dist[x] < INF && (v < 0 || dist[x] < dist[v])) v = x;
      if (v < 0) break;
      done[v] = 1;
      if (v !== from && T.verts[v].plaza != null) continue;
      for (const e of T.verts[v].edges) {
        let m = cost.mp[e];
        if (m < 0) continue;
        if (e === extraOwn && cost.gold[e] === 0 && st.roads[e] == null) m -= 1;
        const ed = T.edges[e];
        const w = ed.a === v ? ed.b : ed.a;
        const d = dist[v] + m + 0.4 * cost.gold[e];
        if (d < dist[w]) { dist[w] = d; prevE[w] = e; }
      }
    }
    return (c.sc.mpd[key] = { dist, prevE, from });
  }
  /* Average MP of a plaza-to-plaza trip for q (each stack sends its goods to the other two hexes). */
  function cycleCost(c, q, extraOwn) {
    const st = c.state;
    let s = 0, n = 0;
    for (const a of KEYS) {
      for (const va of plazasOf(st, a)) {
        const r = mpDist(c, q, va, extraOwn);
        for (const b of KEYS) {
          if (b === a) continue;
          const vb = nearestOf(st, b, r.dist);
          if (vb >= 0 && r.dist[vb] < INF) { s += r.dist[vb]; n++; }
        }
      }
    }
    return n ? s / n : 18;
  }

  /* Budgets of the moves still to come for q: this move (mp0), the rest of this turn's moves, then one per turn. */
  function budgetsFor(c, q, d) {
    const st = c.state, full = mpOf(st.players[q].wagon.level);
    if (d && d.type === 'wagon' && d.player === q) {
      const out = [d.mp];
      for (let i = d.move; i < d.moves; i++) out.push(full);
      out.push(full);
      return { budgets: out, now: d.moves - d.move + 1 };
    }
    // planning on my turn before the end-of-turn move: one move (two with Swift Journey played)
    const moves = q === c.p && st.flags.sc && st.flags.sc.swift ? 2 : 1;
    const out = [];
    for (let i = 0; i < moves; i++) out.push(full);
    out.push(full);
    return { budgets: out, now: moves };
  }

  /* The trip q's wagon is on: {target plaza key, v, path edges, moves (label t), turns, load: 'deliver'|'pickup'}. */
  function trip(c, q, d, opts) {
    opts = opts || {};
    const st = c.state, pl = st.players[q];
    if (!pl || !pl.wagon || pl.wagon.v < 0) return null;
    const bk = opts.budgets ? { budgets: opts.budgets, now: opts.now || 1 } : budgetsFor(c, q, d);
    const r = route(c, q, pl.wagon.v, bk.budgets);
    const turnsOf = (t) => (t < bk.now ? 0 : t - bk.now + 1);
    const full = mpOf(pl.wagon.level);
    const at = pl.wagon.v;
    if (pl.wagon.cargo) {
      const k = DEST[pl.wagon.cargo];
      const v = nearestOf(st, k, r.tt);
      if (v < 0 || r.tt[v] >= INF || v === at) return null;
      return { key: k, v, path: pathTo(c, r, v), t: r.tt[v], u: r.uu[v], turns: turnsOf(r.tt[v]), load: 'deliver', r, bk };
    }
    let best = null;
    for (const k of KEYS) for (const v of plazasOf(st, k)) {
      if (v < 0 || v === at || r.tt[v] >= INF || !stackLeft(st, k)) continue;
      // the trip after the pick-up, in moves of a full wagon
      let after = 0, n = 0;
      for (const cg of YIELD[k]) {
        const dv = mpDist(c, q, v).dist;
        const to = nearestOf(st, DEST[cg], dv);
        if (to < 0) continue;
        after += dv[to]; n++;
      }
      after = n ? after / n / full : 3;
      let s = r.tt[v] + r.uu[v] / (full + 1);
      if (q === c.p && lvl(c) === 'easy') s = 10 * steady(c, k); // the beginner picks a stack and sticks to it
      else if (q === c.p && lvl(c) === 'medium') s += 1.6 * steady(c, k); // the nearest stack, roughly
      else if (!opts.noAfter) s += TUNE.after * after;
      if (!best || s < best.s) best = { key: k, v, path: pathTo(c, r, v), t: r.tt[v], u: r.uu[v], turns: turnsOf(r.tt[v]), load: 'pickup', r, bk, s };
    }
    return best;
  }

  /* A number in [0, 1) that stays the same for the whole trip (per player, delivery count and stack). */
  function steady(c, k) {
    const st = c.state;
    let t = ((c.p + 1) * 73856093) ^ ((st.players[c.p].delivered + 1) * 19349663) ^ ((KEYS.indexOf(k) + 1) * 83492791) ^ ((st.artSeed || 0) * 2654435761);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // ------------------------------------------------------------------ valuations
  /* Rounds the game should still last: the leader's gap at about 0.9 points a round (deliveries make this
   * scenario quicker than the island game). */
  function roundsLeft(c) {
    if (c.sc.rl != null) return c.sc.rl;
    let gap = 99;
    for (let q = 0; q < c.P; q++) gap = Math.min(gap, c.tgt[q] - c.vp[q]);
    return (c.sc.rl = Math.max(1.5, gap / TUNE.rl + 0.5));
  }
  /* Rounds per delivery for me at a wagon level (with my roads now, or with one more road). */
  function roundsPerDelivery(c, level, extraOwn) {
    return cycleCost(c, c.p, extraOwn) / mpOf(level) + 0.6;
  }
  function deliveries(c, level, extraOwn) {
    const left = roundsLeft(c);
    // the current trip is under way: count it from where the wagon stands
    return left / roundsPerDelivery(c, level, extraOwn);
  }
  function upgradeGoal(c) {
    const st = c.state, pl = c.pl, w = pl.wagon;
    if (!w || w.level >= W.mp.length) return null;
    const cost = W.upgrade[w.level - 1];
    const l = w.level;
    const gv = H.goldValue(c);
    const d0 = deliveries(c, l), d1 = deliveries(c, l + 1);
    let value = 10 * (d1 - d0) + 0.8 * gv * (W.value[l] * d1 - W.value[l - 1] * d0);
    value += 1.2 * (W.driveOff[l].length - W.driveOff[l - 1].length);
    if (l + 1 === W.mp.length) value += 10 * W.topVp + H.winBonus(c, W.topVp);
    // the medium bot prices every upgrade the same (and the last one's point)
    if (lvl(c) === 'medium') value = 6 + (l + 1 === W.mp.length ? 10 * W.topVp + H.winBonus(c, W.topVp) : 0);
    if (lvl(c) === 'hard') value *= TUNE.upg;
    const why = l + 1 === W.mp.length
      ? 'Upgrade your wagon to the last column: a victory point, the most gold per delivery and the best chance to drive off barbarians.'
      : 'Upgrade your wagon to level ' + (l + 1) + ': ' + mpOf(l + 1) + ' movement points a turn' + (mpOf(l + 1) > mpOf(l) ? ' instead of ' + mpOf(l) : '')
        + ' and ' + W.value[l] + ' gold per delivery, so commodities arrive sooner and pay more.';
    return { key: 'wagon', kind: 'wagon', cost: Object.assign({}, cost), value, a: { t: 'upgrade_wagon' }, why };
  }

  /* Roads on my wagon routes: [{e, value, why}] for the road spots I can build now (or for free). */
  function routeRoads(c, how) {
    const st = c.state, p = c.p;
    const key = 'rr' + (how || '');
    if (c.sc[key]) return c.sc[key];
    const spots = E.roadSpots(st, p, how);
    const out = [];
    if (!spots.length || !c.pl.wagon || c.pl.wagon.v < 0) return (c.sc[key] = out);
    const on = new Map();
    const tr = trip(c, p, null);
    if (tr) for (const e of tr.path) on.set(e, (on.get(e) || 0) + 1);
    // edges of the plaza-to-plaza routes
    for (const a of KEYS) for (const va of plazasOf(st, a)) {
      const r = mpDist(c, p, va);
      for (const b of KEYS) {
        if (b === a) continue;
        const vb = nearestOf(st, b, r.dist);
        if (vb < 0) continue;
        let v = vb, guard = 0;
        while (v !== va && r.prevE[v] >= 0 && guard++ < 200) {
          const e = r.prevE[v];
          on.set(e, (on.get(e) || 0) + 0.5);
          const ed = c.T.edges[e];
          v = ed.a === v ? ed.b : ed.a;
        }
      }
    }
    const l = c.pl.wagon.level;
    const base = deliveries(c, l);
    const cand = spots.filter((e) => on.has(e) && st.roads[e] == null);
    for (const e of cand) {
      const gain = deliveries(c, l, e) - base;
      let value = 10 * gain * 1.0 + (tr && tr.path.includes(e) ? 1.5 : 0);
      const pz = c.T.edges[e].a >= 0 && (c.T.verts[c.T.edges[e].a].plaza != null || c.T.verts[c.T.edges[e].b].plaza != null);
      if (value <= 0.3) continue;
      out.push({ e, value, why: pz ? 'Build a road on the interior path to the plaza: your wagon will use it on every visit, at half the movement cost.'
        : 'Build a road along your wagon\'s route between the commodity hexes: your wagon moves twice as far on your own roads.' });
    }
    out.sort((a, b) => b.value - a.value);
    return (c.sc[key] = out);
  }

  // ------------------------------------------------------------------ barbarians
  /* Edges rivals' wagons are about to use, weighted by how soon and how dangerous the rival is. */
  function rivalRouteWeights(c) {
    if (c.sc.rivalW) return c.sc.rivalW;
    const st = c.state, m = new Map();
    for (const q of c.rivals) {
      const tr = trip(c, q, null, { budgets: [mpOf(st.players[q].wagon.level)], now: 1, noAfter: true });
      if (!tr) continue;
      const wq = TUNE.rivw * (tr.load === 'deliver' ? 1.2 : 0.7) * (0.5 + 0.3 * c.threat[q]);
      tr.path.forEach((e, i) => { m.set(e, (m.get(e) || 0) + wq * (i < 4 ? 1 : 0.5)); });
    }
    return (c.sc.rivalW = m);
  }
  function myRouteWeights(c) {
    if (c.sc.myW) return c.sc.myW;
    const m = new Map();
    const tr = trip(c, c.p, null);
    if (tr) tr.path.forEach((e, i) => { m.set(e, (m.get(e) || 0) + TUNE.myw * (i < 5 ? 1.2 : 0.6)); });
    return (c.sc.myW = m);
  }
  function stealWorth(c, q) {
    if (q == null || q === c.p || q >= c.P || !(c.sizes[q] > 0)) return 0;
    if (c.state.variants.friendlyRobber && E.publicVp(c.state, q) <= TB.FRIENDLY_VP) return 0;
    return 2.5 + c.threat[q] + 0.1 * Math.min(8, c.sizes[q]);
  }
  /* Best barbarian move for a 7, a Knight or a drive-off: {a, score, why}. */
  function barbarianMove(c, d) {
    const st = c.state;
    const steal = d.reason !== 'drive_off';
    const myW = myRouteWeights(c), rivW = lvl(c) === 'hard' ? rivalRouteWeights(c) : new Map();
    const froms = d.from != null ? [d.from] : st.barbarians.slice();
    const tos = M().freeEdges(st, false);
    if (!tos.length || !froms.length) return null;
    const easy = lvl(c) === 'easy';
    let best = null;
    for (const f of froms) {
      // taking it away: good when it blocks me, bad when it blocks a rival
      const sf = (myW.get(f) || 0) * 2 - (rivW.get(f) || 0) * 2;
      for (const e of tos) {
        const owner = st.roads[e];
        let s = sf - (myW.get(e) || 0) * 2 + (rivW.get(e) || 0) * 2;
        if (steal) s += stealWorth(c, owner);
        if (owner === c.p) s -= 0.5;
        if (easy) s = (steal ? stealWorth(c, owner) : 0) + (rivW.get(e) ? 1 : 0) - (myW.get(e) ? 2 : 0) + 3 * H.rand(c);
        s += 0.001 * ((e * 7 + f) % 13);
        if (!best || s > best.score) best = { a: { t: 'move_barbarian', from: f, to: e }, score: s, owner, f, e };
      }
    }
    if (!best) return null;
    const parts = [];
    if ((myW.get(best.f) || 0) > 0) parts.push('it clears your wagon\'s route');
    if ((rivW.get(best.e) || 0) > 0) parts.push('it slows a rival\'s wagon (+2 movement points on that side)');
    if (steal && stealWorth(c, best.owner) > 0) parts.push('you take a card from ' + st.players[best.owner].name + ', whose road it lands on');
    best.why = 'Move the barbarian: ' + (parts.length ? parts.join(', and ') : 'it is out of your way there') + '.';
    return best;
  }

  // ------------------------------------------------------------------ the wagon decision
  function wagonDecision(c, d) {
    const st = c.state, p = c.p, pl = c.pl, w = pl.wagon;
    const L = lvl(c);
    // drive off a barbarian beside the wagon: free, and a success moves it where it hurts a rival
    const offs = M().driveOffs(st, p);
    let offOk = offs.length > 0 && (L === 'hard' || (L === 'easy' && H.coin(c, 'drive' + st.seq) < 0.4));
    if (offs.length && L === 'medium') {
      // only a barbarian on the very next side of the route
      const t0 = trip(c, p, d);
      offOk = !!(t0 && t0.path.length && offs.includes(t0.path[0]));
      if (offOk) offs.splice(0, offs.length, t0.path[0]);
    }
    if (offOk) {
      const myW = myRouteWeights(c);
      let e = offs[0];
      for (const x of offs) if ((myW.get(x) || 0) > (myW.get(e) || 0)) e = x;
      const range = W.driveOff[w.level - 1];
      return { a: { t: 'drive_off', e }, why: 'Try to drive off the barbarian beside your wagon: on a roll of ' + range.join(' or ') + ' you move it'
        + ((myW.get(e) || 0) > 0 ? ' out of your path' : '') + ', for free.' };
    }
    const tr = trip(c, p, d);
    if (!tr || !tr.path.length) return { a: { t: 'wagon_stop' }, why: w.cargo ? 'Stop: there is no way on from here this turn.' : 'Stop: there is no commodity left to pick up nearby.' };
    const first = tr.path[0];
    const cost = costsFor(c, p).mp[first];
    const where = PLACE[tr.key];
    const goal = tr.load === 'deliver' ? 'deliver your ' + cname(w.cargo) + ' at the ' + where : 'pick up a commodity at the ' + where;
    // wheat: +2 MP once per wagon move
    if (!d.wheat && pl.hand.wheat > 0 && L === 'hard') {
      const bk = tr.bk.budgets.slice();
      bk[0] += TB.WAGON_MOVE.wheatBonus;
      const tw = trip(c, p, d, { budgets: bk, now: tr.bk.now });
      if (tw && tw.key === tr.key && (tw.t < tr.t)) {
        const finishNow = tw.t === 0;
        const saved = tr.turns - tw.turns;
        let gain = 0;
        if (finishNow && tr.load === 'deliver') gain = 6 + (c.myVp + 1 >= c.target ? 1000 : 0);
        else if (finishNow) gain = 3.5;
        else if (saved > 0) gain = 2.5 * saved;
        H.prepare(c);
        const wcost = H.copyValue(c, 'wheat', pl.hand.wheat);
        if (gain > wcost) {
          return { a: { t: 'wagon_wheat' }, why: 'Feed the oxen 1 wheat for 2 more movement points: ' + (finishNow ? 'that is enough to ' + goal + ' this turn.' : 'it saves a turn on the way to the ' + where + '.') };
        }
      }
    }
    if (cost >= 0 && cost <= d.mp && M().wagonSteps(st, d).includes(first)) {
      const fin = tr.t === 0 && tr.path.length === 1;
      return { a: { t: 'wagon_step', e: first }, why: fin ? 'Drive into the plaza to ' + goal + '.'
        : 'Drive on towards the ' + where + ' to ' + goal + (tr.turns > 0 ? ' (about ' + (tr.turns + 1) + ' turns away)' : ' this turn') + '.' };
    }
    return { a: { t: 'wagon_stop' }, why: 'Stop here: the next side costs more movement points than you have left. You will ' + goal + ' later.' };
  }

  // ------------------------------------------------------------------ cards
  function armyGain(c) {
    const st = c.state, p = c.p;
    const mine = c.pl.knights + 1;
    const holder = st.largestArmy;
    if (holder === p) {
      let rival = 0;
      for (const q of c.rivals) rival = Math.max(rival, st.players[q].knights);
      return rival >= mine - 2 ? 4 : 1;
    }
    const need = Math.max(TB.ARMY_MIN, (holder != null ? st.players[holder].knights : 0) + 1);
    if (mine >= need) return 10 * TB.AWARD_VP + H.winBonus(c, TB.AWARD_VP);
    return need - mine <= 1 ? 4 : need - mine === 2 ? 2 : 1;
  }
  function knightCard(c) {
    const b = barbarianMove(c, { reason: 'knight' });
    const army = armyGain(c);
    const s = (b ? Math.max(0, b.score) : 0) * 0.8 + army - 3;
    return { a: { t: 'play', card: 'knight' }, score: s,
      why: army >= 20 ? 'Play a Knight: it gives you the Largest Army (2 points) and moves a barbarian.'
        : 'Play a Knight: ' + (b && b.why ? b.why.replace(/^Move the barbarian: /, 'move a barbarian — ').replace(/\.$/, '') : 'move a barbarian') + ', and it counts towards the Largest Army.' };
  }
  function swiftCard(c) {
    const st = c.state, pl = c.pl;
    if (!pl.wagon || pl.wagon.v < 0 || st.flags.sc.swift) return null;
    const full = mpOf(pl.wagon.level);
    const one = trip(c, c.p, null, { budgets: [full], now: 1 });
    const two = trip(c, c.p, null, { budgets: [full, full], now: 2 });
    if (!one || !two) return null;
    let s = -3;
    let why = '';
    if (two.turns === 0 && one.turns > 0) {
      s = (one.load === 'deliver' ? 9 + H.winBonus(c, 1) : 4) + 2 * (one.turns - 1);
      why = one.load === 'deliver' ? 'Play Swift Journey: with a second move your wagon reaches the ' + PLACE[one.key] + ' and delivers this turn.'
        : 'Play Swift Journey: with a second move your wagon picks up its next commodity this turn.';
    } else if (lvl(c) === 'hard' && one.turns - two.turns >= 1 && one.turns >= 2) {
      s = 2.5 * (one.turns - two.turns) - 1;
      why = 'Play Swift Journey: a second wagon move saves a turn on the long trip to the ' + PLACE[one.key] + '.';
    }
    if (lvl(c) === 'medium' && s < 5) return null;
    return { a: { t: 'play', card: 'swift_journey' }, score: s, why };
  }

  /* Worth of buying a development card (points), by the deck's make-up. */
  function devWorth(c) {
    const vp = 10 + H.winBonus(c, 1);
    const knight = 3 + armyGain(c) * 0.6;
    const road = c.pieces.roads >= 2 ? 6 : 1;
    const n = TB.DEV_DECKS.traders;
    const tot = n.knight + n.road_building + n.swift_journey + n.victory_point;
    const v = (n.victory_point * vp + n.knight * knight + n.road_building * road + n.swift_journey * 4) / tot;
    return v * (lvl(c) === 'hard' ? 1.25 * TUNE.dev : 0.9);
  }

  // ------------------------------------------------------------------ the plug-in
  const plugin = {
    init(c) { c.sc = c.sc || {}; },

    decide(c, d) {
      const st = c.state, L = lvl(c);
      switch (d.type) {
        case 'wagon':
          return wagonDecision(c, d);
        case 'deliver':
          return { a: { t: 'deliver', yes: true }, why: 'Deliver it: 1 victory point and ' + W.value[c.pl.wagon.level - 1] + ' gold.' };
        case 'move_barbarian': {
          const b = barbarianMove(c, d);
          return b ? { a: b.a, why: b.why } : null;
        }
        case 'free_road': {
          if (L !== 'hard') return null;
          const rr = routeRoads(c, 'free');
          if (!rr.length) return null;
          H.prepare(c);
          const core = c.roadGoal && E.roadSpots(st, c.p, 'free').includes(c.roadGoal.a.e) ? c.roadGoal.value : 0;
          if (rr[0].value * 1.2 >= core) return { a: { t: 'place_road', e: rr[0].e }, why: rr[0].why };
          return null;
        }
        case 'main': {
          if (L !== 'easy') return null;
          // the beginner upgrades the wagon now and then when the cards are there
          const g = upgradeGoal(c);
          if (g && E.canAfford(st, c.p, g.cost) && H.coin(c, 'upg') < 0.55 && !(c.mem && c.mem.sc.upg)) {
            if (c.mem) c.mem.sc.upg = 1;
            return { a: g.a, why: 'Upgrade your wagon.' };
          }
          return null;
        }
        default:
          return null;
      }
    },

    goals(c) {
      const out = [];
      const g = upgradeGoal(c);
      if (g && g.value > 0) out.push(g);
      if (lvl(c) === 'hard' && c.pieces.roads > 0) {
        const rr = routeRoads(c);
        if (rr.length) {
          const best = rr[0];
          out.push({ key: 'wagonroad', kind: 'road', cost: E.cost(c.state, c.p, 'road'), value: best.value * TUNE.road, a: { t: 'build_road', e: best.e }, why: best.why });
        }
      }
      if (c.state.devDeck.length) {
        const value = devWorth(c);
        if (value > 0) {
          out.push({ key: 'dev', kind: 'dev', cost: E.cost(c.state, c.p, 'dev'), value, a: { t: 'buy_dev' },
            why: 'Buy a development card: mostly Knights (move a barbarian onto a rival\'s road and rob them, and race for the Largest Army), '
              + 'or a hidden point, free roads or a Swift Journey for your wagon.' });
        }
      }
      return out;
    },

    main() { return []; },

    card(c, card) {
      if (card === 'knight') return knightCard(c);
      if (card === 'swift_journey') return swiftCard(c);
      return null;
    },

    // the development card is offered through goals() (with its own explanation)
    devValue() { return 0; },

    setupValue(c, v, d) {
      if (!d || d.kind !== 'city') return 0;
      // the wagon starts on the city: a corner close to a plaza starts the deliveries sooner
      const st = c.state;
      let best = INF;
      for (const k of KEYS) {
        for (const pv of plazasOf(st, k)) {
          const r = mpDist(c, c.p, v);
          best = Math.min(best, r.dist[pv]);
        }
      }
      return best >= INF ? 0 : Math.max(0, 2.2 - 0.25 * best);
    },

    goldValue(c) {
      const g = c.gold;
      return g <= 2 ? 1.5 : g >= 9 ? 0.9 : 1.2;
    },

    describe(st, a) {
      switch (a.t) {
        case 'wagon_step': return 'Drive your wagon along this side';
        case 'wagon_wheat': return 'Feed the oxen 1 wheat (+2 movement points)';
        case 'wagon_stop': return 'Stop your wagon here';
        case 'drive_off': return 'Try to drive off the barbarian';
        case 'deliver': return a.yes ? 'Deliver your commodity' : 'Keep your commodity';
        case 'upgrade_wagon': return 'Upgrade your wagon';
        case 'move_barbarian': return 'Move the barbarian to this side';
        case 'commodity_barbarian': return 'Give up your commodity to move a barbarian';
        default: return null;
      }
    },
  };
  // exposed for tests and tuning
  plugin._route = route;
  plugin.TUNE = TUNE;
  plugin._trip = trip;
  Bots.scenarios.traders = plugin;
})(typeof globalThis !== 'undefined' ? globalThis : window);
