/* Traders & Barbarians — bot plug-in for "Fishing on Catan" (TB.Bots.scenarios.fishing).
 *
 * What it adds to the generic planner (src/tb/ai/bots.js):
 * - Corners by the water: a corner on a fishing ground or the lake is worth its expected fish tokens per roll
 *   (a token is about 1.8 fish, roughly three quarters of a resource card), in setup, settling and cities.
 * - Spending fish (hard / medium): take the one resource that completes a build (4), a free road where the
 *   planner wants one (5, towards a site or the Longest Road), a development card (7), a steal from the leader
 *   when the tokens pile up (3), and taking the robber off the board when it blocks your hexes (2, before the
 *   roll). Payments always use the cheapest set of tokens (least overpay, then fewest tokens).
 * - The 7-token cap: swap the smallest token when a fresh draw is worth more (the unseen tokens are counted
 *   from the public discards and your own fish; the boot's risk is priced in).
 * - The old boot: handed at once to the strongest player allowed to take it.
 * - The robber on the lake blocks everyone's lake fish: valued like a hex for the hard bot.
 * Easy plays simply: the boot to anyone allowed, a development card at 7 fish, a resource now and then.
 */
(function (root) {
  'use strict';
  const TB = root.TB;
  const BH = root.BH;
  const E = TB.E;
  const Bots = TB.Bots;
  if (!Bots || !Bots.H) return;
  const H = Bots.H;
  const PIPS = BH.PIPS;
  const RES = TB.RES;
  const lc = (k) => (TB.LABEL[k] || k).toLowerCase();
  const mod = () => TB.SC.fishing;
  const TUNE = (root.process && root.process.env && root.process.env.TBTUNE) || ''; // TEMP
  const off = (c, k) => c.L.id === 'hard' && TUNE.includes(k); // TEMP
  const TOKEN_CARD = TUNE.includes('fw5') ? 0.5 : TUNE.includes('fw9') ? 0.9 : TUNE.includes('fw12') ? 1.2 : 0.7; // a fish token is worth about this many resource cards
  const sum = (a) => a.reduce((s, x) => s + x, 0);
  const pname = (st, q) => (st.players[q] ? st.players[q].name : 'a neutral player');

  const myFish = (c) => (c.pl.fish || []).filter((x) => typeof x === 'number');

  /* Fish pips of a corner: expected tokens per roll x 36 (the lake under the robber counts half). */
  function fishPips(c, v) {
    if (!c.sc.fp) c.sc.fp = {};
    let s = c.sc.fp[v];
    if (s != null) return s;
    s = 0;
    const st = c.state, lay = st.layout || {};
    for (const g of lay.fishGrounds || []) if (g.verts.includes(v)) s += PIPS[g.num] || 0;
    const lake = lay.lake;
    if (lake != null && lake >= 0 && c.T.verts[v].hexes.includes(lake)) {
      let lp = 0;
      for (const n of E.hexNums(st.hexes[lake])) lp += PIPS[n] || 0;
      s += st.robber === lake ? lp * 0.5 : lp;
    }
    return (c.sc.fp[v] = s);
  }
  const fishW = (c) => (c.L.id === 'hard' ? TOKEN_CARD : 0.55);

  /* Points of holding one fish (what it will buy later); lower when the token cap wastes new draws. */
  function fishPt(c) {
    const n = myFish(c).length;
    return (c.L.id === 'hard' ? 0.55 : 0.6) * (n >= TB.FISH_MAX ? 0.45 : n >= TB.FISH_MAX - 1 ? 0.7 : 1);
  }

  function payFor(c, what, fish) {
    const m = mod();
    const cost = m.fishCost(c.state, c.p, what);
    const pay = m.bestPay(fish || myFish(c), cost);
    return pay ? { pay, paid: sum(pay), cost } : null;
  }
  function minus(fish, pay) {
    const left = fish.slice();
    for (const x of pay) left.splice(left.indexOf(x), 1);
    return left;
  }
  const fishWords = (n) => n + ' fish';

  // ---------------------------------------------------------------- the old boot
  function bootGift(c) {
    const st = c.state, p = c.p;
    if (!c.pl.boot) return null;
    const mine = E.publicVp(st, p);
    let best = null;
    for (const q of c.rivals) {
      const v = E.publicVp(st, q);
      if (v < mine) continue;
      const s = v * 2 + (c.threat[q] || 0) + 0.1 * (c.devCount[q] || 0);
      if (!best || s > best.s) best = { q, s };
    }
    if (!best) return null;
    return { a: { t: 'give_boot', to: best.q }, why: 'Hand the old boot to ' + pname(st, best.q) + ': you no longer need an extra point to win, and the leader does.' };
  }

  // ---------------------------------------------------------------- the robber
  /* What the robber on hex h costs me (positive) and the others (weighted by threat), in pips. */
  function robberNet(c, h) {
    const st = c.state;
    if (h == null || h < 0) return 0;
    const stakes = H.hexStakes(c)[h];
    const isLake = h === st.layout.lake;
    let pp = H.hexPips(c, h);
    if (isLake) { pp = 0; for (const n of E.hexNums(st.hexes[h])) pp += PIPS[n] || 0; pp *= fishW(c); }
    let s = 0;
    for (let q = 0; q < stakes.length; q++) {
      if (!stakes[q]) continue;
      if (q === c.p) s += pp * stakes[q];
      else s -= 0.3 * pp * stakes[q] * (c.threat[q] || 0);
    }
    return s;
  }
  function removeRobber(c) {
    const st = c.state;
    if (st.robber < 0) return null;
    const pf = payFor(c, 'remove_robber');
    if (!pf) return null;
    const net = robberNet(c, st.robber);
    // about six rolls until the next 7 moves it, a card is ~2.2 points
    const score = (net / 36) * 6 * 2.2 - pf.paid * fishPt(c);
    if (score <= 0.6) return null;
    return { a: { t: 'fish', what: 'remove_robber', pay: pf.pay }, score,
      why: 'Spend ' + fishWords(pf.paid) + ' to take the robber off your ' + (st.robber === st.layout.lake ? 'lake' : 'hex') + ' before it costs you more.' };
  }

  function lakeRobber(c, h) {
    const st = c.state, lake = st.layout.lake;
    if (lake == null || lake < 0) return 0;
    const val = () => {
      const stakes = H.hexStakes(c)[lake];
      let lp = 0;
      for (const n of E.hexNums(st.hexes[lake])) lp += PIPS[n] || 0;
      lp *= fishW(c);
      let s = 0;
      for (let q = 0; q < stakes.length; q++) {
        if (!stakes[q]) continue;
        s += q === c.p ? -(lp * stakes[q] * 2.5 + 3) : lp * stakes[q] * (c.threat[q] || 0);
      }
      return s;
    };
    let s = 0;
    if (h === lake) s += val();
    if (st.robber === lake && h !== lake) s -= val();
    return s;
  }

  // ---------------------------------------------------------------- spending fish
  function missingOf(c, g) {
    const miss = [];
    for (const k in g.cost) {
      if (k === 'gold') { if (c.gold < g.cost[k]) return null; continue; }
      for (let i = H.have(c, k); i < g.cost[k]; i++) miss.push(k);
    }
    return miss;
  }

  function fishCands(c) {
    const st = c.state, p = c.p, out = [];
    const fish = myFish(c);
    if (!fish.length) return out;
    H.prepare(c);
    const fpt = fishPt(c);
    const hard = c.L.id === 'hard';
    const total = sum(fish);

    // take: the resource that completes a build (hard: also two takes for two missing cards)
    if (total >= 4) {
      let best = null;
      for (const g of c.goals) {
        if (!(g.value >= 5)) continue;
        const miss = missingOf(c, g);
        if (!miss || !miss.length || miss.length > (hard ? 2 : 1)) continue;
        const r = miss[0];
        if (!(st.bank[r] > 0)) continue;
        const p1 = payFor(c, 'take', fish);
        if (!p1) continue;
        let paid = p1.paid;
        if (miss.length === 2) {
          if (!(st.bank[miss[1]] > (miss[1] === r ? 1 : 0))) continue;
          const p2 = payFor(c, 'take', minus(fish, p1.pay));
          if (!p2) continue;
          paid += p2.paid;
        }
        let cards = 0;
        for (const k in g.cost) if (k !== 'gold') cards += g.cost[k];
        const score = g.value * (miss.length === 2 ? 0.9 : 1) - 0.8 * Math.min(cards, 5) - paid * fpt;
        if (!best || score > best.score) {
          best = { a: { t: 'fish', what: 'take', res: r, pay: p1.pay }, score,
            why: 'Spend ' + fishWords(p1.paid) + ' on 1 ' + lc(r) + ': ' + (miss.length === 1 ? 'that completes ' : 'with one more that completes ') + H.goalName(g) + '.' };
        }
      }
      if (best) out.push(best);
    }

    // a development card
    if (total >= 7 && st.devDeck.length > 0 && !off(c, 'nodev')) {
      const g = c.goals.find((x) => x.kind === 'dev');
      const pf = payFor(c, 'dev', fish);
      if (g && pf) {
        out.push({ a: { t: 'fish', what: 'dev', pay: pf.pay }, score: g.value - pf.paid * fpt,
          why: 'Spend ' + fishWords(pf.paid) + ' on a free development card: your cards stay free for building.' });
      }
    }

    // a free road where the planner wants one
    if (total >= 5 && c.pieces.roads > 0 && c.roadGoal && c.roadGoal.value >= 3) {
      const pf = payFor(c, 'road', fish);
      const spots = E.roadSpots(st, p, 'free');
      if (pf && spots.includes(c.roadGoal.a.e)) {
        const viaCards = H.holds(c, c.roadGoal.cost) ? 1.6 : 0;
        out.push({ a: { t: 'fish', what: 'road', e: c.roadGoal.a.e, pay: pf.pay }, score: c.roadGoal.value + 0.6 - pf.paid * fpt - viaCards,
          why: 'Spend ' + fishWords(pf.paid) + ' on a free road: ' + (c.roadGoal.why || 'it heads for your next site.').replace(/^./, (x) => x.toLowerCase()) });
      }
    }

    // steal from the leader when the tokens pile up
    if (total >= 3 && (fish.length >= TB.FISH_MAX - 1 || total >= 12) && !off(c, 'nosteal')) {
      const pf = payFor(c, 'steal', fish);
      if (pf) {
        let bq = -1, bs = -Infinity;
        for (const q of c.rivals) {
          if (!(c.sizes[q] > 0)) continue;
          const s = 1.2 + 0.6 * (c.threat[q] || 0) + 0.08 * Math.min(10, c.sizes[q]);
          if (s > bs) { bs = s; bq = q; }
        }
        if (bq >= 0) out.push({ a: { t: 'fish', what: 'steal', target: bq, pay: pf.pay }, score: bs - pf.paid * fpt,
          why: 'Spend ' + fishWords(pf.paid) + ' to steal a card from ' + pname(st, bq) + ': your fish tokens are piling up and they lead.' });
      }
    }

    // the robber on my hexes
    const rr = off(c, 'norob') ? null : removeRobber(c);
    if (rr) out.push(rr);

    // tokens at the cap: turn fish into a useful card rather than waste the next catch
    if (fish.length >= TB.FISH_MAX && total >= 4 && c.handSize < 7) {
      const take = H.mostUseful(c, st.bank, 1);
      const r = Object.keys(take)[0];
      const pf = payFor(c, 'take', fish);
      if (r && pf) out.push({ a: { t: 'fish', what: 'take', res: r, pay: pf.pay }, score: 0.9 + 0.1 * H.copyValue(c, r, c.hand[r] + 1),
        why: 'Spend ' + fishWords(pf.paid) + ' on 1 ' + lc(r) + ': you hold the most fish tokens allowed, so new catches would be lost.' });
    }
    return out;
  }

  // ---------------------------------------------------------------- the 7-token swap
  function swapChoice(c) {
    const st = c.state, fish = myFish(c);
    if (!fish.length) return { a: { t: 'skip' }, why: 'Keep your fish tokens.' };
    const counts = { 1: TB.FISH_TOKENS[1], 2: TB.FISH_TOKENS[2], 3: TB.FISH_TOKENS[3] };
    for (const x of st.fishDiscard || []) if (counts[x]) counts[x]--;
    for (const x of fish) if (counts[x]) counts[x]--;
    // rivals' tokens are unseen: they come from the same pool, so they do not change the average
    const bootOut = st.players.some((q) => q.boot);
    const nFish = Math.max(0, counts[1]) + Math.max(0, counts[2]) + Math.max(0, counts[3]);
    const mean = nFish ? (counts[1] + 2 * counts[2] + 3 * counts[3]) / nFish : 1.8;
    const pBoot = bootOut ? 0 : 1 / Math.max(1, nFish + 1);
    const canPass = c.rivals.some((q) => E.publicVp(st, q) >= E.publicVp(st, c.p));
    const bootCost = canPass ? 1 : 9;
    const x = Math.min.apply(null, fish);
    const gain = (1 - pBoot) * mean - x - pBoot * bootCost;
    if (c.L.id === 'easy' ? x === 1 : gain > 0.05) {
      return { a: { t: 'fish_swap', value: x }, why: 'Throw back a ' + x + '-fish token and draw a new one: a fresh token is worth about ' + mean.toFixed(1) + ' fish on average.' };
    }
    return { a: { t: 'skip' }, why: 'Keep your fish tokens: your smallest is worth as much as a fresh draw.' };
  }

  // ---------------------------------------------------------------- easy
  function easyTurn(c, d) {
    const st = c.state, p = c.p;
    const coin = (k) => H.coin(c, k + ':' + st.seq);
    if (c.pl.boot && coin('boot') < 0.7) {
      const list = H.actions(c).filter((a) => a.t === 'give_boot');
      if (list.length) return { a: list[Math.floor(coin('who') * list.length)], why: 'Get rid of the old boot.' };
    }
    const fish = myFish(c);
    if (!fish.length) return null;
    const total = sum(fish);
    if (d.type === 'preroll') {
      if (st.robber >= 0 && H.hexStakes(c)[st.robber][p] && total >= 2 && coin('rob') < 0.5) {
        const pf = payFor(c, 'remove_robber', fish);
        if (pf) return { a: { t: 'fish', what: 'remove_robber', pay: pf.pay }, why: 'Pay fish to chase the robber away.' };
      }
      return null;
    }
    if (total >= 7 && st.devDeck.length && coin('dev') < 0.6) return { a: { t: 'fish', what: 'dev' }, why: 'Trade fish for a development card.' };
    if (total >= 4 && (fish.length >= TB.FISH_MAX || coin('take') < 0.25)) {
      const opts = RES.filter((k) => st.bank[k] > 0 && !c.prod.rate[p][k]);
      const pool = opts.length ? opts : RES.filter((k) => st.bank[k] > 0);
      if (pool.length) return { a: { t: 'fish', what: 'take', res: pool[Math.floor(coin('res') * pool.length)] }, why: 'Trade fish for a resource.' };
    }
    return null;
  }

  Bots.scenarios.fishing = {
    decide(c, d) {
      if (d.type === 'fish_swap') return swapChoice(c);
      if (c.L.id === 'easy' && (d.type === 'main' || d.type === 'preroll')) {
        if ((c.mem.scActs || 0) >= 6) return null;
        return easyTurn(c, d);
      }
      return null;
    },
    preroll(c) {
      const b = bootGift(c);
      if (b) return b;
      const rr = removeRobber(c);
      return rr ? { a: rr.a, why: rr.why } : null;
    },
    main(c) {
      const b = bootGift(c);
      if (b) return [{ a: b.a, score: 1000, why: b.why }];
      if ((c.mem.scActs || 0) >= 12) return [];
      return fishCands(c);
    },
    spotValue: (c, v) => fishPips(c, v) * fishW(c) * c.pipV,
    cityValue: (c, v) => fishPips(c, v) * fishW(c) * c.pipV,
    setupValue(c, v, d) {
      const fp = fishPips(c, v);
      if (!fp) return 0;
      return fp * (c.L.id === 'hard' ? 0.75 : 0.6) + (d && d.round === 2 && !c.two ? 0.6 : 0);
    },
    robberValue: (c, h) => lakeRobber(c, h),
    describe(state, a) {
      if (a.t === 'give_boot') return 'Give the old boot to ' + pname(state, a.to);
      if (a.t === 'fish_swap') return 'Throw back a ' + a.value + '-fish token and draw a new one';
      if (a.t !== 'fish') return null;
      const paid = Array.isArray(a.pay) ? ' (' + a.pay.join(' + ') + ' fish)' : '';
      switch (a.what) {
        case 'remove_robber': return 'Spend fish to take the robber off the board' + paid;
        case 'steal': return 'Spend fish to steal a card from ' + pname(state, a.target) + paid;
        case 'take': return 'Spend fish on 1 ' + lc(a.res) + paid;
        case 'road': return 'Spend fish on a free road' + paid;
        case 'dev': return 'Spend fish on a development card' + paid;
        default: return null;
      }
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
