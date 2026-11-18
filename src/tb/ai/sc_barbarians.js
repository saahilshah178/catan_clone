/* Traders & Barbarians — bot plug-in for the scenario "Barbarian Attack" (TB.Bots.scenarios.barbarians).
 *
 * Every settlement or city built sends three barbarians to the coast (the coastal hexes carry every number
 * but 7, so an attack nearly always lands all three), a hex with three is conquered (no production, nothing
 * built beside it, buildings that touch only conquered hexes lose their points), and knights standing on a
 * hex's sides drive them off at the end of every turn when they outnumber them; 2 prisoners are 1 point.
 *
 * The model (all in points, 10 per victory point):
 *   pHit[n]        chance that one attack (3 distinct non-7 rolls) lands on the coastal hex numbered n
 *   risk(h, b)     share of a hex's remaining production lost with b barbarians on it (3 = conquered; fewer
 *                  barbarians, a likely number and many builds per round push it up; knights on it pull it down)
 *   harm(barbs)    the production and building points at risk on the coast: mine counted against me, rivals'
 *                  counted for me (weighted by how dangerous they are)
 *   attackCost     what one more build's attack is expected to change in harm(): priced into every settlement
 *                  and city (spotValue / cityValue), so risky coastal builds and big attacks on my own hexes wait
 *   evalKnights    a knight configuration: the expulsions it wins at the end of this turn (prisoners shared as the
 *                  rules share them, liberated hexes, expected knight losses on the die net of the 3 gold), plus
 *                  where each knight stands for later turns (sides of hexes with barbarians or likely numbers, a
 *                  side shared by two coastal hexes counts for both, many knights on one hex count less each)
 * Decisions: knight moves (hard: a greedy plan that brings exactly the knights needed to outnumber the
 *   barbarians on the hex worth most, wheat for a 4-5 side move only when it wins an expulsion, castle knights
 *   always moved; medium: one knight at a time, no wheat, less weight on standing well for later turns;
 *   easy: one knight at a time towards barbarians; medium and easy also feel the attack cost of building less), Knighthood /
 *   Swift Knight placement (the side from which the knight reaches the best spot / the best spot), Capture
 *   (frees my most valuable hex, liberates a conquered one, keeps an odd prisoner count in mind), Treason and
 *   the Catan-for-Two barbarian token (off my hexes, onto rivals' hexes, and onto hexes my knights can clear now).
 * Setup weighs inner (safe) against coastal (exposed) hexes, more for the city. Development cards are priced from
 * the deck (knights are the main weapon; worthless with all 6 knights out). */
(function (root) {
  'use strict';
  const TB = root.TB;
  const BH = root.BH;
  const E = TB.E;
  const Bots = TB.Bots;
  if (!Bots || !Bots.H) return;
  const H = Bots.H;
  const PIPS = BH.PIPS;
  const M = () => TB.SC.barbarians;
  const CONQ = TB.CONQUER_AT;
  const KMAX = TB.SC_LIMITS.barbarians.knights;
  const lvl = (c) => c.L.id;
  const TUNE = { dev: 1, attack: 1, pos: 1 };

  // ------------------------------------------------------------------ attack odds
  /* P(a given sum is among the 3 distinct non-7 rolls of one attack). */
  const pHit = (function () {
    const sums = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12];
    const w = (s) => PIPS[s];
    const out = {};
    for (const s of sums) out[s] = 0;
    const tot = 30;
    for (const a of sums) {
      const pa = w(a) / tot;
      for (const b of sums) {
        if (b === a) continue;
        const pb = w(b) / (tot - w(a));
        for (const c of sums) {
          if (c === a || c === b) continue;
          const pc = w(c) / (tot - w(a) - w(b));
          const p = pa * pb * pc;
          out[a] += p; out[b] += p; out[c] += p;
        }
      }
    }
    // each ordered triple adds its probability to its three sums: out[s] = P(s among the three)
    return out;
  })();

  // ------------------------------------------------------------------ the board model
  function info(c) {
    if (c.sc.bi) return c.sc.bi;
    const st = c.state, T = c.T, lay = st.layout;
    const coastal = lay.coastal.slice();
    const isCoast = new Uint8Array(T.hexes.length);
    for (const h of coastal) isCoast[h] = 1;
    const barbs = st.hexes.map((hx) => hx.barbarians || 0);
    const NE = T.edges.length;
    const kOwner = new Int16Array(NE).fill(-1);
    for (const e in st.knights) kOwner[e] = st.knights[e];
    const castle = new Uint8Array(NE);
    for (const ce of lay.castleEdges) for (const e of ce.edges) castle[e] = 1;
    // coastal hexes of each side
    const eCoast = [];
    for (let e = 0; e < NE; e++) eCoast.push(T.edges[e].hexes.filter((h) => isCoast[h]));
    let onCoast = 0;
    for (const h of coastal) onCoast += barbs[h];
    // builds per round across the table: about one per player and round, fewer early
    const attacksPerRound = st.barbSupply > 0 ? 0.3 * c.P + 0.2 : 0;
    const left = Math.max(1, Math.min(6, roundsLeft(c)));
    const neutral = st.players.length;
    return (c.sc.bi = { coastal, isCoast, barbs, kOwner, castle, eCoast, onCoast, attacksPerRound, left, neutral });
  }
  function roundsLeft(c) {
    let gap = 99;
    for (let q = 0; q < c.P; q++) gap = Math.min(gap, c.tgt[q] - c.vp[q]);
    return Math.max(1.5, gap / 0.8);
  }
  const numOf = (c, h) => c.state.hexes[h].num;
  const rawPips = (c, h) => (H.hexRes(c, h) ? PIPS[numOf(c, h)] || 0 : 0);

  function knightsOnHex(c, h, kOwner) {
    let n = 0;
    for (const e of c.T.hexes[h].e) if (kOwner[e] >= 0) n++;
    return n;
  }
  /* Share of a coastal hex's production lost over the rest of the game with b barbarians on it. */
  function risk(c, h, b, kOwner) {
    const bi = info(c);
    if (!bi.isCoast[h]) return 0;
    if (b >= CONQ) return 0.9;
    const lam = (pHit[numOf(c, h)] || 0) * bi.attacksPerRound * Math.min(4, bi.left);
    const k = knightsOnHex(c, h, kOwner || bi.kOwner);
    let r = Math.min(1, (b + lam) / CONQ);
    r = r * r * 0.75;
    return r * Math.max(0.2, 1 - 0.22 * k);
  }
  /* Points of production of hex h for every seat (stake x pips x points per pip). */
  function stakeVals(c, h) {
    const stakes = H.hexStakes(c)[h];
    const pp = rawPips(c, h);
    return stakes.map((s) => s * pp * c.pipV);
  }
  const rivalW = (c, q) => (q === c.p ? -1 : q < c.P ? 0.3 * c.threat[q] : 0);
  /* My buildings and rivals' that touch only coastal land hexes (their points can be conquered). */
  function exposedBuildings(c) {
    if (c.sc.exposed) return c.sc.exposed;
    const st = c.state, T = c.T, bi = info(c), out = [];
    for (let v = 0; v < T.verts.length; v++) {
      const b = st.buildings[v];
      if (!b || b.p >= c.P) continue;
      const land = T.verts[v].hexes.filter((h) => E.isLand(st, h) && st.hexes[h].terrain !== 'castle' && st.hexes[h].terrain !== 'desert');
      if (!land.length || land.some((h) => !bi.isCoast[h])) continue;
      out.push({ v, p: b.p, vp: b.type === 'city' ? 2 : 1, hexes: land });
    }
    return (c.sc.exposed = out);
  }
  /* What the coast's barbarians cost me (negative) / cost my rivals (positive), points. */
  function harm(c, barbs, kOwner) {
    const bi = info(c);
    let s = 0;
    for (const h of bi.coastal) {
      const r = risk(c, h, barbs[h], kOwner);
      if (!r) continue;
      const sv = stakeVals(c, h);
      for (let q = 0; q < sv.length; q++) if (sv[q]) s += rivalW(c, q) * sv[q] * r;
    }
    for (const x of exposedBuildings(c)) {
      let pr = 1;
      for (const h of x.hexes) pr *= barbs[h] >= CONQ ? 1 : risk(c, h, barbs[h], kOwner) * 0.6;
      s += rivalW(c, x.p) * 10 * x.vp * pr;
    }
    return s;
  }
  /* Expected change of harm() from one attack (3 barbarians on the coast). */
  function attackCost(c) {
    if (c.sc.atk != null) return c.sc.atk;
    const st = c.state, bi = info(c);
    if (st.barbSupply <= 0) return (c.sc.atk = 0);
    const base = harm(c, bi.barbs);
    let s = 0;
    for (const h of bi.coastal) {
      const b = bi.barbs[h];
      if (b >= CONQ) continue;
      const p = pHit[numOf(c, h)] || 0;
      const nb = bi.barbs.slice();
      nb[h] = b + 1;
      let d = harm(c, nb) - base;
      // a barbarian landing beside my knights is a prisoner waiting to be taken
      const mine = c.T.hexes[h].e.filter((e) => bi.kOwner[e] === c.p).length;
      const all = knightsOnHex(c, h, bi.kOwner);
      if (all > b + 1 && mine) d += 4 * (mine / all) * (b + 1) - 4 * (b ? (mine / all) * b : 0);
      s += p * d;
    }
    return (c.sc.atk = s * TUNE.attack);
  }

  // ------------------------------------------------------------------ knights
  function knightValue(c) {
    const bi = info(c);
    const out = KMAX - countMine(c, bi.kOwner);
    let v = 4 + 0.35 * Math.min(14, bi.onCoast) + (st0(c).barbSupply > 6 ? 1.5 : 0);
    if (out <= 0) v = 0;
    return v;
  }
  const st0 = (c) => c.state;
  function countMine(c, kOwner) { let n = 0; for (let e = 0; e < kOwner.length; e++) if (kOwner[e] === c.p) n++; return n; }
  const goldPts = (c) => 0.8 * H.goldValue(c);

  /* Expected prisoners for each owner of the knights on a hex with n barbarians: Map owner -> {pris, gold}. */
  function shareOut(counts, n) {
    const owners = Array.from(counts.keys());
    const out = new Map();
    for (const o of owners) out.set(o, { pris: 0, gold: 0 });
    if (owners.length === 1) { out.get(owners[0]).pris = n; return out; }
    if (n >= owners.length) {
      for (const o of owners) out.get(o).pris += 1;
      const left = n - owners.length;
      if (left > 0) {
        let max = 0;
        for (const o of owners) max = Math.max(max, counts.get(o));
        const tied = owners.filter((o) => counts.get(o) === max);
        for (const o of tied) { out.get(o).pris += left / tied.length; out.get(o).gold += (left * (tied.length - 1) / tied.length) * 3; }
      }
      return out;
    }
    for (const o of owners) { out.get(o).pris = n / owners.length; out.get(o).gold = 3 * (1 - n / owners.length); }
    return out;
  }

  /* A knight configuration: {imm, pos, total} (points for me). kOwner: owner per side (-1 none). */
  function evalKnights(c, kOwner, barbs, opts) {
    const st = c.state, T = c.T, bi = info(c), p = c.p;
    const posW = (opts && opts.posW != null ? opts.posW : 1) * TUNE.pos;
    const kv = knightValue(c) || 4;
    const gp = goldPts(c);
    let imm = 0;
    const b2 = barbs.slice();
    const lost = {};
    for (const h of st.layout.coastOrder) {
      const n = b2[h];
      if (n < 1) continue;
      const counts = new Map();
      let kn = 0;
      for (const e of T.hexes[h].e) { const o = kOwner[e]; if (o >= 0 && !lost[e]) { counts.set(o, (counts.get(o) || 0) + 1); kn++; } }
      if (kn <= n) continue;
      const sh = shareOut(counts, n);
      for (const [o, x] of sh) {
        if (o === p) {
          let pv = 5 * x.pris;
          // an odd count turns into a point
          if ((c.pl.prisoners % 2 === 1 && x.pris >= 1) || x.pris >= 2) pv += H.winBonus(c, 1) ? 1000 : 0;
          imm += pv + x.gold * gp;
        } else if (o < c.P) imm -= x.pris * 2 * Math.min(1.5, 0.5 + 0.4 * c.threat[o]);
      }
      // liberating the hex
      const before = risk(c, h, n, kOwner), after = risk(c, h, 0, kOwner);
      const sv = stakeVals(c, h);
      for (let q = 0; q < sv.length; q++) if (sv[q]) imm += rivalW(c, q) * sv[q] * (before - after);
      // knight losses: one orientation in three
      const mineHere = counts.get(p) || 0;
      if (mineHere) imm -= (mineHere / 3) * Math.max(0.5, kv - 3 * gp);
      b2[h] = 0;
    }
    // where my knights stand for the turns to come
    let pos = 0;
    const per = new Map();
    for (const h of bi.coastal) per.set(h, 0);
    for (let e = 0; e < kOwner.length; e++) if (kOwner[e] >= 0) for (const h of bi.eCoast[e]) per.set(h, per.get(h) + 1);
    if (posW) {
      for (let e = 0; e < kOwner.length; e++) {
        if (kOwner[e] !== p) continue;
        if (bi.castle[e]) { pos -= 1; continue; }
        for (const h of bi.eCoast[e]) {
          const j = per.get(h);
          const damp = j <= 2 ? 1 : j === 3 ? 0.7 : j === 4 ? 0.45 : 0.25;
          const sv = stakeVals(c, h);
          const stake = sv[p] || 0;
          const pot = 1.4 * b2[h] + 9 * (pHit[numOf(c, h)] || 0) * Math.min(2, bi.attacksPerRound) + 0.05 * stake + (barbs[h] >= CONQ ? 0.1 * stake : 0);
          pos += pot * damp / Math.max(1, j) * Math.min(j, 2) * 0.5;
        }
      }
    }
    return { imm, pos: pos * posW, total: imm + pos * posW };
  }

  /* Plan this turn's knight moves: [{from, to, wheat}] in order (hard / medium). */
  function planKnights(c, d) {
    const st = c.state, bi = info(c), p = c.p;
    const owner = d.neutral ? bi.neutral : p;
    const L = lvl(c);
    const moved = new Set(st.flags.sc.moved || []);
    const kOwner = bi.kOwner.slice();
    let movable = [];
    for (let e = 0; e < kOwner.length; e++) if (kOwner[e] === owner && !moved.has(e)) movable.push(e);
    let wheat = c.hand.wheat || 0;
    H.prepare(c);
    const wheatCost = () => Math.max(2, H.copyValue(c, 'wheat', wheat));
    const allowWheat = L === 'hard';
    const posW = L === 'hard' ? 1 : 0.6;
    const score = () => evalKnights(c, kOwner, bi.barbs, { posW }).total;
    let cur = score();
    const moves = [];
    const destCache = new Map();
    const dests = (e) => {
      if (!destCache.has(e)) destCache.set(e, M().knightDests(st, e, TB.KNIGHT_MOVE_WHEAT));
      return destCache.get(e);
    };
    for (let guard = 0; guard < 12 && movable.length; guard++) {
      let best = null;
      // single moves
      for (const from of movable) {
        for (const x of dests(from)) {
          if (kOwner[x.to] >= 0) continue;
          const w = x.dist > TB.KNIGHT_MOVE;
          if (w && (!allowWheat || wheat <= 0)) continue;
          kOwner[from] = -1; kOwner[x.to] = owner;
          const s = score() - (w ? wheatCost() : 0) - 0.01 * x.dist;
          kOwner[x.to] = -1; kOwner[from] = owner;
          if (!best || s > best.s) best = { s, list: [{ from, to: x.to, wheat: w }] };
        }
      }
      // two knights together onto one hex (to outnumber its barbarians)
      if (movable.length >= 2 && L === 'hard') {
        for (const h of bi.coastal) {
          const n = bi.barbs[h];
          if (n < 1) continue;
          const have = knightsOnHex(c, h, kOwner);
          if (have + 2 <= n || have > n) continue;
          const free = c.T.hexes[h].e.filter((e) => kOwner[e] < 0 && !bi.castle[e]);
          if (free.length < 2) continue;
          // the two cheapest distinct knights
          const opts = [];
          for (const from of movable) {
            if (c.T.hexes[h].e.includes(from)) continue;
            for (const x of dests(from)) if (free.includes(x.to)) opts.push({ from, to: x.to, dist: x.dist });
          }
          opts.sort((a, b) => a.dist - b.dist);
          let pick = null;
          for (let i = 0; i < opts.length && !pick; i++) for (let j = i + 1; j < opts.length; j++) {
            if (opts[i].from !== opts[j].from && opts[i].to !== opts[j].to) { pick = [opts[i], opts[j]]; break; }
          }
          if (!pick) continue;
          const nw = pick.filter((x) => x.dist > TB.KNIGHT_MOVE).length;
          if (nw && (!allowWheat || wheat < nw)) continue;
          for (const x of pick) { kOwner[x.from] = -1; kOwner[x.to] = owner; }
          const s = score() - nw * wheatCost();
          for (const x of pick) { kOwner[x.to] = -1; kOwner[x.from] = owner; }
          if (!best || s > best.s) best = { s, list: pick.map((x) => ({ from: x.from, to: x.to, wheat: x.dist > TB.KNIGHT_MOVE })) };
        }
      }
      if (!best) break;
      const forced = movable.some((e) => bi.castle[e]);
      if (best.s <= cur + 0.3 && !forced) break;
      if (best.s <= cur + 0.3 && forced) {
        // a castle knight must move: its best destination
        const from = movable.find((e) => bi.castle[e]);
        let b2 = null;
        for (const x of dests(from)) {
          if (kOwner[x.to] >= 0 || x.dist > TB.KNIGHT_MOVE) continue;
          kOwner[from] = -1; kOwner[x.to] = owner;
          const s = score();
          kOwner[x.to] = -1; kOwner[from] = owner;
          if (!b2 || s > b2.s) b2 = { s, list: [{ from, to: x.to, wheat: false }] };
        }
        if (!b2) break;
        best = b2;
      }
      for (const m of best.list) {
        kOwner[m.from] = -1; kOwner[m.to] = owner;
        if (m.wheat) wheat--;
        movable = movable.filter((e) => e !== m.from);
        moves.push(m);
      }
      cur = score();
    }
    return { moves, kOwner };
  }

  function knightsDecision(c, d) {
    const st = c.state, L = lvl(c);
    const list = H.actions(c);
    const legal = (a) => list.some((x) => x.t === a.t && x.from === a.from && x.to === a.to && !!x.wheat === !!a.wheat);
    const done = list.find((x) => x.t === 'knights_done');
    if (L === 'easy') {
      // one knight at a time towards a hex with barbarians, or the forced castle move
      const bi = info(c);
      const owner = d.neutral ? bi.neutral : c.p;
      const moves = list.filter((x) => x.t === 'knight_move' && !x.wheat);
      let best = null;
      for (const a of moves) {
        const h = bi.eCoast[a.to].concat(bi.eCoast[a.from]);
        const s = bi.eCoast[a.to].reduce((t, x) => t + bi.barbs[x], 0) - bi.eCoast[a.from].reduce((t, x) => t + bi.barbs[x], 0) + (bi.castle[a.from] ? 5 : 0) + H.rand(c) * 0.5 + (h.length ? 0 : 0);
        if (owner !== c.p) continue;
        if (!best || s > best.s) best = { a, s };
      }
      if (best && (best.s > 1 || !done)) return { a: best.a, why: 'Move a knight towards the barbarians.' };
      if (done) return { a: done, why: 'Leave the knights where they are.' };
      const any = list.find((x) => x.t === 'knight_move');
      return any ? { a: any, why: 'A knight on the castle must move.' } : null;
    }
    const plan = planKnights(c, d);
    for (const m of plan.moves) {
      const a = { t: 'knight_move', from: m.from, to: m.to };
      if (m.wheat) a.wheat = true;
      if (!legal(a)) continue;
      const bi = info(c);
      const ev = evalKnights(c, plan.kOwner, bi.barbs, { posW: 0 });
      const castleMove = bi.castle[m.from];
      let why;
      const hexes = bi.eCoast[m.to].filter((h) => bi.barbs[h] > 0);
      if (ev.imm > 3 && hexes.length) why = 'Move this knight beside the barbarians on the ' + hexWord(c, hexes[0]) + ': with it your knights outnumber them at the end of the turn and take prisoners (2 prisoners are a point).';
      else if (castleMove) why = 'Knights may not stay on the castle: send this one out to the coast, where it can fight the barbarians later.';
      else if (bi.eCoast[m.to].length >= 2) why = 'Station this knight on a side shared by two coastal hexes: it helps drive off barbarians from both.';
      else why = 'Move this knight closer to the barbarians, ready for the next expulsion.';
      if (m.wheat) why += ' It needs 1 wheat to go that far.';
      return { a, why };
    }
    if (done) return { a: done, why: 'Leave the knights where they are: they already stand where they help most.' };
    const any = list.find((x) => x.t === 'knight_move' && !x.wheat) || list.find((x) => x.t === 'knight_move');
    return any ? { a: any, why: 'A knight on the castle must move.' } : null;
  }
  const hexWord = (c, h) => {
    const hx = c.state.hexes[h];
    const t = TB.TERRAIN[hx.terrain];
    return (t ? t.name : hx.terrain).toLowerCase() + (hx.num ? ' (' + hx.num + ')' : '');
  };

  /* Knighthood / Swift Knight: where to place the new knight. */
  function placeKnight(c, d) {
    const st = c.state, bi = info(c), L = lvl(c);
    const spots = M().knightSpots(st, d.kind);
    if (!spots.length) return null;
    const owner = d.neutral ? bi.neutral : c.p;
    const sign = 1;
    if (L === 'easy') {
      const good = spots.filter((e) => bi.eCoast[e].some((h) => bi.barbs[h] > 0));
      const pool = good.length && d.kind !== 'castle' ? good : spots;
      return { a: { t: 'place_knight', e: pool[Math.floor(H.rand(c) * pool.length)] }, why: 'Place the knight.' };
    }
    const kOwner = bi.kOwner.slice();
    let best = null;
    for (const e of spots) {
      let s;
      if (d.kind === 'castle' || bi.castle[e]) {
        // it must leave the castle at the end of the turn: value of the best side it can reach
        s = -Infinity;
        for (const x of M().knightDests(st, e, TB.KNIGHT_MOVE)) {
          if (kOwner[x.to] >= 0) continue;
          kOwner[x.to] = owner;
          const v = evalKnights(c, kOwner, bi.barbs).total * sign;
          kOwner[x.to] = -1;
          if (v > s) s = v;
        }
      } else {
        kOwner[e] = owner;
        s = evalKnights(c, kOwner, bi.barbs).total * sign;
        kOwner[e] = -1;
      }
      s += 0.001 * ((e * 7) % 11);
      if (!best || s > best.s) best = { e, s };
    }
    if (!best) return null;
    const near = bi.eCoast[best.e].filter((h) => bi.barbs[h] > 0);
    const why = d.neutral ? 'Place the neutral knight where it helps your opponent least.'
      : d.kind === 'castle' ? 'Place the knight on this side of the castle: from here it reaches the coast where the barbarians are at the end of your turn.'
        : near.length ? 'Place the knight beside the barbarians on the ' + hexWord(c, near[0]) + ': together with your other knights it can drive them off.'
          : 'Place the knight on this coastal side: it guards hexes the barbarians are likely to land on.';
    return { a: { t: 'place_knight', e: best.e }, why };
  }

  /* Value of the barbarian counts `nb` against the current ones (harm and what my knights can take now). */
  function barbDelta(c, nb) {
    const bi = info(c);
    return harm(c, nb) - harm(c, bi.barbs) + evalKnights(c, bi.kOwner, nb, { posW: 0 }).imm - evalKnights(c, bi.kOwner, bi.barbs, { posW: 0 }).imm;
  }
  function moveChoice(c, opts, what) {
    const bi = info(c), L = lvl(c);
    if (!opts.length) return null;
    if (L === 'easy') {
      const a = opts[Math.floor(H.rand(c) * opts.length)];
      return { a, why: 'Move a barbarian.' };
    }
    let best = null;
    for (const a of opts) {
      const nb = bi.barbs.slice();
      if (a.from >= 0) nb[a.from]--;
      nb[a.to]++;
      const s = barbDelta(c, nb) + 0.001 * ((a.to * 13 + a.from) % 17);
      if (!best || s > best.s) best = { a, s };
    }
    const a = best.a;
    const sv = (h) => (h >= 0 ? stakeVals(c, h) : []);
    const mineFrom = a.from >= 0 && sv(a.from)[c.p] > 0;
    const toRival = sv(a.to).some((x, q) => x > 0 && q !== c.p);
    const parts = [];
    if (mineFrom) parts.push('it takes a barbarian off your ' + hexWord(c, a.from));
    if (toRival) parts.push('it lands on a hex your rivals depend on' + (bi.barbs[a.to] + 1 >= CONQ ? ', conquering it' : ''));
    if (!parts.length) parts.push('it keeps the barbarians away from your own hexes');
    return { a, why: what + ': ' + parts.join(', and ') + '.' };
  }

  function captureChoice(c) {
    const st = c.state, bi = info(c);
    const opts = bi.coastal.filter((h) => bi.barbs[h] > 0);
    if (!opts.length) return null;
    if (lvl(c) === 'easy') {
      let h = opts[0];
      for (const x of opts) if (bi.barbs[x] > bi.barbs[h]) h = x;
      return { a: { t: 'capture', hex: h }, why: 'Capture a barbarian.' };
    }
    let best = null;
    for (const h of opts) {
      const nb = bi.barbs.slice();
      nb[h]--;
      const s = barbDelta(c, nb) + 0.001 * h;
      if (!best || s > best.s) best = { h, s };
    }
    const h = best.h;
    const lib = bi.barbs[h] >= CONQ;
    return { a: { t: 'capture', hex: h }, why: 'Capture the barbarian on the ' + hexWord(c, h) + ': a prisoner for you (2 are a point)'
      + (lib ? ' and the hex is no longer conquered' : stakeVals(c, h)[c.p] ? ' and one fewer threatens your hex' : '') + '.' };
  }

  /* Worth of buying a development card (points): knights, Capture, Treason by their share of the deck. */
  function devWorth(c) {
    const bi = info(c);
    const kv = knightValue(c);
    const deck = TB.DEV_DECKS.barbarians;
    let cap = 0;
    if (bi.onCoast > 0) {
      cap = 5 + (c.pl.prisoners % 2 === 1 ? 5 + H.winBonus(c, 1) : 0);
      let relief = 0;
      for (const h of bi.coastal) {
        if (!bi.barbs[h]) continue;
        const nb = bi.barbs.slice(); nb[h]--;
        relief = Math.max(relief, harm(c, nb) - harm(c, bi.barbs));
      }
      cap += relief;
    }
    const tre = 2 * goldPts(c) + 2.5;
    const tot = deck.capture + deck.knighthood + deck.swift_knight + deck.treason;
    const v = ((deck.knighthood + deck.swift_knight * 1.15) * kv + deck.capture * cap + deck.treason * tre) / tot;
    const f = lvl(c) === 'hard' ? 1.1 : 0.85;
    return v * f * TUNE.dev;
  }

  // ------------------------------------------------------------------ the plug-in
  const plugin = {
    init(c) { c.sc = c.sc || {}; },

    decide(c, d) {
      switch (d.type) {
        case 'knights': return knightsDecision(c, d);
        case 'place_knight': return placeKnight(c, d);
        case 'capture': return captureChoice(c);
        case 'treason': return moveChoice(c, M().treasonOptions(c.state, d), 'Move this barbarian');
        case 'token_barbarian': return moveChoice(c, M().tokenOptions(c.state), 'Move this barbarian');
        default: return null;
      }
    },

    spotValue(c, v) {
      if (c.setup) return 0;
      const bi = info(c);
      let s = 0;
      // the corner's exposed production and point
      const land = c.T.verts[v].hexes.filter((h) => H.hexRes(c, h));
      let allCoast = land.length > 0;
      let pr = 1;
      for (const h of land) {
        if (!bi.isCoast[h]) { allCoast = false; continue; }
        const r = risk(c, h, bi.barbs[h]);
        s -= r * rawPips(c, h) * c.pipV;
        pr *= r;
      }
      if (allCoast) s -= 10 * pr * 0.6;
      // the attack this build sets off
      s += attackCost(c) * (lvl(c) === 'hard' ? 1 : 0.4);
      return s;
    },

    cityValue(c, v) {
      const bi = info(c);
      let s = 0;
      for (const h of c.T.verts[v].hexes) if (bi.isCoast[h] && H.hexRes(c, h)) s -= risk(c, h, bi.barbs[h]) * rawPips(c, h) * c.pipV;
      return s + attackCost(c) * (lvl(c) === 'hard' ? 1 : 0.4);
    },

    setupValue(c, v, d) {
      const st = c.state, bi = info(c);
      let s = 0, coast = 0, land = 0;
      for (const h of c.T.verts[v].hexes) {
        if (!H.hexRes(c, h)) continue;
        land++;
        if (!bi.isCoast[h]) continue;
        coast++;
        const pp = rawPips(c, h);
        s -= pp * (0.35 + 0.25 * (st.hexes[h].barbarians || 0) + 1.2 * (pHit[numOf(c, h)] || 0));
      }
      if (land && coast === land) s -= 1.5;
      if (d && d.kind === 'city') s *= 1.4;
      if (lvl(c) === 'medium') s *= 0.7;
      return s;
    },

    // the development card is offered through goals() (with its own explanation)
    devValue() { return 0; },

    // gold comes in from fallen knights and lost prisoner rolls: spend it (2 gold buy a card) rather than hoard it
    goldValue(c) { return c.gold >= 6 ? 0.8 : c.gold >= 4 ? 1.0 : 1.2; },

    goals(c) {
      const st = c.state;
      if (!st.devDeck.length && !st.devDiscard.length) return [];
      const value = devWorth(c);
      if (!(value > 0)) return [];
      const out = KMAX - countMine(c, info(c).kOwner) <= 0;
      return [{ key: 'dev', kind: 'dev', cost: E.cost(st, c.p, 'dev'), value, a: { t: 'buy_dev' },
        why: out ? 'Buy a development card: all your knights are out, but a Capture is a prisoner and Treason turns barbarians against your rivals.'
          : 'Buy a development card: most are knights, your weapon against the barbarians (every 2 prisoners are a point), and unlike a building it sets off no attack.' }];
    },

    describe(st, a) {
      switch (a.t) {
        case 'knight_move': return 'Move your knight to this side' + (a.wheat ? ' (1 wheat)' : '');
        case 'knights_done': return 'Leave your knights where they are';
        case 'place_knight': return 'Place your knight on this side';
        case 'capture': return 'Capture a barbarian here';
        case 'treason_move': return 'Move a barbarian ' + (a.from >= 0 ? 'from here ' : 'from the supply ') + 'to this hex';
        case 'move_barbarian': return 'Move a barbarian to this hex';
        default: return null;
      }
    },
  };
  plugin.TUNE = TUNE;
  plugin._eval = evalKnights;
  Bots.scenarios.barbarians = plugin;
})(typeof globalThis !== 'undefined' ? globalThis : window);
