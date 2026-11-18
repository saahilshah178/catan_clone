/* Traders & Barbarians — bot plug-in for "Merchant Trains" (TB.Bots.scenarios.caravans).
 *
 * A wagon location {train, e} is valued for every seat (W, points): +1 VP now for a building whose corner gets
 * its second wagon edge, a likely +1 later for a building on the new head of the train (the next wagon of that
 * train starts there), a little for buildings one step further, settlement sites between two wagons that the
 * seat can reach, and the Longest Road (a wagon on a road adds 1 to its length). My utility of a location is my
 * W minus the rivals' W weighted by how dangerous they are (a rival reaching the target is a loss), plus the
 * Longest Road change.
 * - Placing (train_place): the location with the best utility.
 * - Bidding (train_bid): what controlling the wagon is worth to me (best location vs the one the likely
 *   controller would pick), against the wool/wheat it costs; the bids already made are public, later bids are
 *   estimated from each rival's interest and likely wool/wheat; a majority (or the most votes) is needed.
 *   The active player who sees no competition bids nothing and chooses for free.
 * - Voting (train_vote): the location whose final tally (later voters vote their favourite) ends best for me.
 * - Settling: a corner between two wagons (or at a train's head) is worth the extra point; any settlement or
 *   city also earns a voting round.
 * Easy plays simply: no bids unless a point is at stake, its own point first when placing.
 */
(function (root) {
  'use strict';
  const TB = root.TB;
  const E = TB.E;
  const Bots = TB.Bots;
  if (!Bots || !Bots.H) return;
  const H = Bots.H;
  const mod = () => TB.SC.caravans;
  const VR = TB.VOTE_RES || ['wool', 'wheat'];
  const TUNE = (root.process && root.process.env && root.process.env.TBTUNE) || ''; // TEMP
  const off = (c, k) => c.L.id === 'hard' && TUNE.includes(k); // TEMP
  const pname = (st, q) => (st.players[q] ? st.players[q].name : 'a neutral player');
  const isSeat = (c, q) => q != null && q >= 0 && q < c.P;

  const otherEnd = (c, e, v) => { const ed = c.T.edges[e]; return ed.a === v ? ed.b : ed.a; };
  function wagonCount(c) {
    if (c.sc.cnt) return c.sc.cnt;
    const cnt = new Int8Array(c.T.verts.length);
    for (const e in c.state.wagons || {}) { const ed = c.T.edges[e]; cnt[ed.a]++; cnt[ed.b]++; }
    return (c.sc.cnt = cnt);
  }
  function reachOf(c, q) {
    if (!c.sc.reach) c.sc.reach = {};
    if (!c.sc.reach[q]) c.sc.reach[q] = H.reach(c, 3, q);
    return c.sc.reach[q];
  }
  const live = (c) => (c.state.wagonsLeft || 0) > 0;

  /* Effects of a wagon at spot {train, e}: per-seat points W, plus my Longest Road change. */
  function effects(c, spot) {
    if (!c.sc.eff) c.sc.eff = {};
    const key = spot.train + ':' + spot.e;
    if (c.sc.eff[key]) return c.sc.eff[key];
    const st = c.state, T = c.T, P = c.P;
    const cnt = wagonCount(c);
    const t = st.trains[spot.train];
    const from = t.head; // an empty train's head is its origin
    const to = otherEnd(c, spot.e, from);
    const merge = cnt[to] > 0;
    const W = new Array(P).fill(0);
    const vp = new Array(P).fill(0);
    const add = (v, pts, isVp) => {
      const b = st.buildings[v];
      if (!b || !isSeat(c, b.p)) return;
      W[b.p] += pts;
      if (isVp) vp[b.p] += 1;
    };
    for (const x of [from, to]) if (cnt[x] < 2 && cnt[x] + 1 >= 2) add(x, 10, true);
    const goesOn = !merge && (st.wagonsLeft || 0) > 1;
    if (goesOn) {
      if (cnt[to] === 0) add(to, TUNE.includes('fut3') ? 3 : TUNE.includes('fut8') ? 8 : 5.5, false);
      for (const e2 of T.verts[to].edges) {
        if (e2 === spot.e || st.wagons[e2] != null) continue;
        const y = otherEnd(c, e2, to);
        if (cnt[y] === 0) add(y, 1, false);
      }
    }
    // settlement sites between wagons that a seat can reach soon
    if (c.L.id !== 'easy') {
      for (const [x, pts] of [[from, cnt[from] + 1 >= 2 ? 10 : 0], [to, merge ? 10 : goesOn ? 5 : 0]]) {
        if (!pts || !c.spotOk[x]) continue;
        for (let q = 0; q < P; q++) {
          if (E.pieces(st, q).settlements <= 0) continue;
          const d = reachOf(c, q).dist[x];
          if (d > 3) continue;
          W[q] += (pts * 0.45) / (1 + d);
        }
      }
    }
    // Longest Road: a wagon on a road edge adds 1 to that road
    let lr = 0;
    const o = c.edgeOwner[spot.e];
    if (o != null && H.cfg(st, 'longestRoad', true) !== false) {
      const lens0 = H.roadLens(c).slice();
      const had = st.wagons[spot.e];
      st.wagons[spot.e] = spot.train;
      let len;
      try { len = E.roadLength(st, o); } finally { if (had == null) delete st.wagons[spot.e]; else st.wagons[spot.e] = had; }
      if (len > lens0[o]) {
        const lens1 = lens0.slice();
        lens1[o] = len;
        lr = H.awardDelta(c, lens0, lens1);
        if (o === c.p && lr === 0) {
          let rmax = 0;
          for (let q = 0; q < lens0.length; q++) if (q !== c.p) rmax = Math.max(rmax, lens0[q] || 0);
          if (len >= rmax - 1) lr = 1.5;
        }
      }
    }
    const r = { W, vp, lr, from, to, merge };
    c.sc.eff[key] = r;
    return r;
  }

  /* My utility of a spot (points). */
  function util(c, spot) {
    const ef = effects(c, spot);
    const st = c.state, p = c.p;
    const k = c.L.id === 'hard' ? (TUNE.includes('k0') ? 0 : TUNE.includes('k7') ? 0.7 : 0.35) : c.L.id === 'medium' ? 0.2 : 0;
    let u = ef.W[p] + ef.lr;
    if (ef.vp[p] && c.myVp + ef.vp[p] >= c.target) u += st.cur === p ? 1000 : 200;
    for (const q of c.rivals) {
      u -= k * (c.threat[q] || 0) * ef.W[q];
      if (ef.vp[q] && c.vp[q] + ef.vp[q] >= c.tgt[q]) u -= c.L.id === 'easy' ? 0 : 300;
    }
    return u;
  }
  /* What seat q would pick (its own W; me: my utility). */
  function pickFor(c, q, spots) {
    let best = null, bs = -Infinity;
    for (const s of spots) {
      const v = q === c.p ? util(c, s) : effects(c, s).W[q] + (q === c.state.cur ? 0 : 0);
      if (v > bs) { bs = v; best = s; }
    }
    return best;
  }
  function bestSpot(c, spots) {
    let best = null, bs = -Infinity;
    spots.forEach((s, i) => {
      const v = util(c, s) + 0.001 * i;
      if (v > bs) { bs = v; best = s; }
    });
    return best ? { s: best, u: bs } : null;
  }

  function spotWhy(c, s, verb) {
    const ef = effects(c, s);
    const p = c.p;
    if (ef.vp[p]) return verb + ': one of your buildings ends up between two wagons, worth a point.';
    if (ef.lr > 2) return verb + ': the wagon lengthens your road towards the Longest Road.';
    if (ef.W[p] > 3) return verb + ': the train heads towards your buildings, so they can earn a point later.';
    return verb + ': it gives your rivals the least.';
  }

  // ---------------------------------------------------------------- bidding
  function wwHolding(c, q) {
    const r = c.prod.rate[q];
    let tot = 0;
    for (const k of TB.RES) tot += r[k];
    const share = tot > 0 ? 0.6 * ((r.wool + r.wheat) / tot) + 0.4 * 0.4 : 0.4;
    return Math.round((c.sizes[q] || 0) * share);
  }
  function bidChoice(c, d) {
    const st = c.state, p = c.p, v = st.vote;
    const spots = mod().wagonSpots(st);
    const zero = { a: { t: 'bid', wool: 0, wheat: 0 }, why: 'Bid nothing: the wagon is not worth your wool and wheat.' };
    if (!spots.length || !v || off(c, 'nobid')) return zero;
    const order = E.orderFrom(st, st.cur).filter((q) => isSeat(c, q));
    const idx = order.indexOf(p);
    const prevQ = order.slice(0, idx), later = order.slice(idx + 1);
    let prev = 0, maxPrev = 0, maxPrevQ = -1;
    for (const q of prevQ) { const b = v.bids[q] || 0; prev += b; if (b > maxPrev) { maxPrev = b; maxPrevQ = q; } }
    const best = bestSpot(c, spots);
    const hard = c.L.id === 'hard';
    // later rivals: interest and likely bids
    let F = 0, maxLater = 0, laterQ = -1, laterI = 0;
    for (const q of later) {
      let mx = -Infinity, mn = Infinity;
      for (const s of spots) { const w = effects(c, s).W[q]; mx = Math.max(mx, w); mn = Math.min(mn, w); }
      const I = mx - Math.max(0, mn);
      const est = Math.min(wwHolding(c, q), I >= 14 ? 3 : I >= 8 ? 2 : I >= 4 ? 1 : 0);
      F += est;
      if (est > maxLater) maxLater = est;
      if (I > laterI) { laterI = I; laterQ = q; }
    }
    // who places if I stay out
    let ctrl = st.cur;
    if (maxPrev > 0) ctrl = maxPrevQ;
    else if (laterQ >= 0 && laterI >= 4 && (hard ? maxLater > 0 : true)) ctrl = laterQ;
    const other = ctrl === p ? best.s : pickFor(c, ctrl, spots);
    const gain = best.u - util(c, other);
    // cards: cheapest wool/wheat first
    const h = { wool: c.hand.wool || 0, wheat: c.hand.wheat || 0 };
    const cap = Math.min(h.wool + h.wheat, hard ? 5 : 2);
    const picks = [];
    let cost = 0;
    const costs = [0];
    const hh = Object.assign({}, h);
    for (let i = 0; i < cap; i++) {
      let bk = null, bv = Infinity;
      for (const k of VR) if (hh[k] > 0) { const x = H.copyValue(c, k, hh[k]); if (x < bv) { bv = x; bk = k; } }
      if (!bk) break;
      hh[bk]--; picks.push(bk);
      cost += off(c, 'bidhi') ? 0.8 * bv + 1.5 : off(c, 'bidlo') ? 0.4 * bv + 0.5 : 0.55 * bv + 0.9;
      costs.push(cost);
    }
    const lastBidder = !later.length;
    let bn = 0, bev = -Infinity;
    for (let n = 0; n < costs.length; n++) {
      let P;
      const others = prev + F;
      if (n === 0) P = ctrl === p && prev === 0 && F === 0 ? 1 : 0;
      else if (n > others) P = lastBidder ? 1 : hard ? 0.85 : 0.7;
      else if (n > Math.max(maxPrev, maxLater)) P = lastBidder ? 0.75 : 0.5;
      else P = 0;
      const ev = P * gain - costs[n] - (!hard && n > 0 && gain < 6 ? 99 : 0);
      if (ev > bev + 0.01) { bev = ev; bn = n; }
    }
    if (bn === 0) {
      return { a: { t: 'bid', wool: 0, wheat: 0 }, why: ctrl === p && prev === 0 ? 'Bid nothing: nobody else seems keen, and if nobody bids you place the wagon yourself.'
        : gain < 3 ? 'Bid nothing: where the wagon goes hardly matters to you.' : 'Bid nothing: winning the vote would cost more than it is worth.' };
    }
    const bid = { wool: 0, wheat: 0 };
    for (let i = 0; i < bn; i++) bid[picks[i]]++;
    return { a: { t: 'bid', wool: bid.wool, wheat: bid.wheat },
      why: 'Bid ' + E.listCards(bid) + ': controlling where the wagon goes is worth it to you' + (best.u - util(c, other) > 8 ? ' (a point or a rival\'s point is at stake)' : '') + '.' };
  }

  // ---------------------------------------------------------------- voting
  function voteChoice(c, d) {
    const st = c.state, p = c.p, v = st.vote;
    const spots = mod().wagonSpots(st);
    if (!spots.length) return null;
    const order = E.orderFrom(st, st.cur).filter((q) => isSeat(c, q));
    const idx = order.indexOf(p);
    const later = order.slice(idx + 1).filter((q) => (v.bids[q] || 0) > 0 && !v.votes[q]);
    const keyOf = (s) => s.train + ':' + s.e;
    const bids = order.map((q) => v.bids[q] || 0);
    const mb = Math.max.apply(null, bids);
    const lead = order.filter((q, i) => bids[i] === mb);
    const chooser = lead.length === 1 ? lead[0] : st.cur;
    let best = null;
    for (const s of spots) {
      const tally = new Map();
      const put = (sp, n) => { const k = keyOf(sp); const o = tally.get(k) || { s: sp, n: 0 }; o.n += n; tally.set(k, o); };
      for (const q of order) if (v.votes[q]) put(v.votes[q], v.bids[q] || 0);
      put(s, v.bids[p] || 0);
      if (c.L.id === 'hard') for (const q of later) put(pickFor(c, q, spots), v.bids[q] || 0);
      const arr = Array.from(tally.values());
      const top = Math.max.apply(null, arr.map((o) => o.n));
      const tops = arr.filter((o) => o.n === top);
      const out = tops.length === 1 ? tops[0].s : chooser === p ? bestSpot(c, spots).s : pickFor(c, chooser, spots);
      const u = util(c, out) + 0.1 * util(c, s);
      if (!best || u > best.u) best = { s, u };
    }
    return { a: { t: 'vote', train: best.s.train, e: best.s.e }, why: spotWhy(c, best.s, 'Vote for this spot') };
  }

  function placeChoice(c, d) {
    const spots = mod().wagonSpots(c.state, d.exclude || undefined);
    if (!spots.length) return null;
    if (c.L.id === 'easy') {
      const mine = spots.filter((s) => effects(c, s).vp[c.p] > 0);
      const pool = mine.length ? mine : spots;
      const s = pool[Math.floor(H.coin(c, 'wagon' + c.state.seq) * pool.length)];
      return { a: { t: 'place_wagon', train: s.train, e: s.e }, why: 'Place the wagon.' };
    }
    const b = bestSpot(c, spots);
    return { a: { t: 'place_wagon', train: b.s.train, e: b.s.e }, why: spotWhy(c, b.s, 'Place the wagon here') };
  }

  function easyBid(c) {
    const st = c.state, spots = mod().wagonSpots(st);
    const mine = spots.some((s) => effects(c, s).vp[c.p] > 0);
    const h = c.hand;
    if (mine && (h.wool + h.wheat) > 0 && H.coin(c, 'bid' + st.seq) < 0.6) {
      const k = h.wool >= h.wheat ? 'wool' : 'wheat';
      return { a: { t: 'bid', wool: k === 'wool' ? 1 : 0, wheat: k === 'wheat' ? 1 : 0 }, why: 'Bid a card: a point is at stake.' };
    }
    return { a: { t: 'bid', wool: 0, wheat: 0 }, why: 'Bid nothing.' };
  }

  // ---------------------------------------------------------------- settling
  function heads(c) {
    if (c.sc.heads) return c.sc.heads;
    const out = new Set();
    if (live(c)) for (const t of c.state.trains || []) if (!t.ended && t.edges.length) out.add(t.head);
    return (c.sc.heads = out);
  }
  /* Worth of a voting round to me (a settlement or a city earns one). */
  function voteBonus(c) {
    if (c.sc.vb != null) return c.sc.vb;
    let vb = 0;
    const spots = live(c) ? mod().wagonSpots(c.state) : [];
    if (spots.length) {
      let mx = 0;
      for (const s of spots) mx = Math.max(mx, effects(c, s).W[c.p]);
      vb = Math.min(6, 0.4 * mx + 0.5);
    }
    return (c.sc.vb = vb);
  }
  function spotValue(c, v) {
    if (c.L.id === 'easy') return 0;
    const cnt = wagonCount(c);
    let s = 0;
    if (cnt[v] >= 2) s += 10;
    else if (cnt[v] === 1 && heads(c).has(v)) s += 5;
    else if (cnt[v] === 0) {
      for (const h of heads(c)) if (c.T.verts[v].adj.includes(h)) { s += 1.2; break; }
    }
    if (!c.setup) s += voteBonus(c);
    return c.L.id === 'hard' ? s : 0.7 * s;
  }
  function setupValue(c, v) {
    if (c.L.id === 'easy') return 0;
    const st = c.state;
    let s = 0;
    for (const ts of st.layout.trainStarts || []) {
      const s1 = otherEnd(c, ts.e, ts.v);
      if (v === s1) s += 2.2;
      else if (v !== ts.v && c.T.verts[s1].adj.includes(v)) s += 0.7;
    }
    return c.L.id === 'hard' ? s : 0.6 * s;
  }

  Bots.scenarios.caravans = {
    decide(c, d) {
      switch (d.type) {
        case 'train_bid': return c.L.id === 'easy' ? easyBid(c) : bidChoice(c, d);
        case 'train_vote': {
          if (c.L.id !== 'easy') return voteChoice(c, d);
          const r = placeChoice(c, d);
          return r && { a: { t: 'vote', train: r.a.train, e: r.a.e }, why: 'Vote for this spot.' };
        }
        case 'train_place': return placeChoice(c, d);
        default: return null;
      }
    },
    spotValue,
    cityValue: (c) => (c.L.id === 'easy' ? 0 : (c.L.id === 'hard' ? 1 : 0.7) * voteBonus(c)),
    setupValue,
    describe(state, a) {
      if (a.t === 'bid') { const n = (a.wool || 0) + (a.wheat || 0); return n ? 'Bid ' + E.listCards({ wool: a.wool || 0, wheat: a.wheat || 0 }) + ' for the wagon' : 'Bid nothing for the wagon'; }
      if (a.t === 'vote') return 'Vote for a spot on merchant train ' + (a.train + 1);
      if (a.t === 'place_wagon') return 'Place the wagon on merchant train ' + (a.train + 1);
      return null;
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
