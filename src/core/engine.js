/* Brackenhold — rules engine.
 *
 * The whole game is one JSON-serialisable `state`. Whoever must act next is described by
 * E.decision(state); they answer with E.apply(state, action). Bots and the UI use the same door.
 *
 * state.pending is a queue of decisions that interrupt normal play (discards, relocations...).
 * state.steps is a queue of engine steps (event die, production...) that run whenever nothing
 * is pending.
 */
(function (root) {
  'use strict';
  const BH = root.BH;
  const E = (BH.E = {});
  const { RES, GOODS, ALL, TERRAIN, TRACKS, TRACK_IDS, COST, LIMITS, CARDS, LABEL } = BH;
  const topo = BH.topo();

  // ---------------------------------------------------------------- helpers
  const emptyHand = () => ({ timber: 0, clay: 0, wool: 0, grain: 0, ore: 0, scrolls: 0, textiles: 0, silver: 0 });
  // `hidden` is how a player's view counts cards it is not allowed to see (see E.viewFor)
  const sumHand = (h) => { let n = h.hidden || 0; for (const k of ALL) n += h[k] || 0; return n; };
  const fail = (msg) => { const e = new Error(msg); e.rule = true; throw e; };
  const need = (cond, msg) => { if (!cond) fail(msg); };
  const other = (e, v) => (topo.edges[e].a === v ? topo.edges[e].b : topo.edges[e].a);
  const name = (state, p) => state.players[p].name;
  const cardName = (id) => CARDS[id].name;
  const listCards = (cards) => ALL.filter((k) => cards[k]).map((k) => cards[k] + ' ' + LABEL[k].toLowerCase()).join(', ');

  E.emptyHand = emptyHand;
  E.sumHand = sumHand;
  E.listCards = listCards;

  function log(state, text, extra) {
    const entry = Object.assign({ n: state.seq++, turn: state.turn, text }, extra || {});
    if (state.log) state.log.push(entry);
    return entry;
  }

  function orderFrom(state, p) {
    const n = state.players.length;
    const out = [];
    for (let i = 0; i < n; i++) out.push((p + i) % n);
    return out;
  }
  E.orderFrom = orderFrom;

  // ---------------------------------------------------------------- new game
  E.newGame = function (opts) {
    opts = opts || {};
    const seed = (opts.seed == null ? Math.floor(Math.random() * 4294967296) : opts.seed) >>> 0;
    const state = {
      version: 1, seed, rng: seed, artSeed: (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) % 9973, target: opts.target || 13,
      hexes: null, ports: null, players: [],
      buildings: new Array(topo.verts.length).fill(null),
      roads: new Array(topo.edges.length).fill(null),
      guards: new Array(topo.verts.length).fill(null),
      bandit: -1, caravan: null, fleet: 0, raids: 0, lastRaid: null,
      decks: {}, halls: { lore: null, trade: null, rule: null },
      greatRoad: null, roadLen: [],
      bank: Object.assign({}, BH.BANK_START),
      phase: 'setup', setup: null, cur: 0, first: 0, turn: 0,
      dice: null, rolls: new Array(13).fill(0), flags: { winds: [], offers: 0 },
      pending: [], steps: [], winner: null, log: [], seq: 0,
    };
    const board = BH.generateBoard(state, opts.board || {});
    state.hexes = board.hexes;
    state.ports = board.ports;
    const defs = opts.players || [
      { name: 'You', color: 'crimson', bot: null },
      { name: 'Wren', color: 'azure', bot: 'medium' },
      { name: 'Osric', color: 'ivory', bot: 'medium' },
      { name: 'Maud', color: 'violet', bot: 'medium' },
    ];
    defs.forEach((d, i) => {
      state.players.push({
        id: i, name: d.name, color: d.color, bot: d.bot || null,
        hand: emptyHand(), cards: [], vpCards: [],
        tracks: { lore: 0, trade: 0, rule: 0 }, tokens: 0,
      });
    });
    for (const t of TRACK_IDS) state.decks[t] = BH.shuffle(state, BH.deckList(t));
    state.first = opts.first == null ? BH.randInt(state, state.players.length) : opts.first;
    state.cur = state.first;
    const order = orderFrom(state, state.first);
    state.setup = { order: order.concat(order.slice().reverse()), i: 0, stage: 'building', v: null };
    state.roadLen = state.players.map(() => 0);
    log(state, 'A new island is charted. ' + name(state, state.first) + ' places first.', { kind: 'info' });
    return state;
  };

  E.clone = function (state, keepLog) {
    const l = state.log;
    state.log = null;
    const c = JSON.parse(JSON.stringify(state));
    state.log = l;
    c.log = keepLog ? l.slice() : null;
    return c;
  };

  /* What player p is allowed to know: a copy of the state with the dice generator, rival hands,
   * rival guild cards and deck order removed. Pass -1 for an onlooker. Every query the table
   * needs (hand sizes, card counts, points, legal spots, the waiting decision) still works on it. */
  E.viewFor = function (state, p) {
    const l = state.log;
    state.log = null;
    const v = JSON.parse(JSON.stringify(state));
    state.log = l;
    delete v.rng;
    delete v.seed;
    const d = state.pending.length ? state.pending[0] : null;
    const openHand = d && d.type === 'audit_pick' && d.player === p ? d.target : -1;   // an audit shows the target's hand
    const openCards = d && d.type === 'spy_pick' && d.player === p ? d.target : -1;    // an informant shows their guild cards
    v.players.forEach((pl, q) => {
      if (q === p) return;
      if (q !== openHand) { const n = sumHand(pl.hand); pl.hand = emptyHand(); pl.hand.hidden = n; }
      if (q !== openCards) pl.cards = pl.cards.map(() => '?');
    });
    for (const t of TRACK_IDS) v.decks[t] = v.decks[t].map(() => '?');
    v.log = (l || []).slice(-160).map((en) => {
      const o = Object.assign({}, en);
      if (o.secret) { if (o.secret[p]) { o.text = o.secret[p]; o.priv = true; } delete o.secret; }
      return o;
    });
    return v;
  };

  // ---------------------------------------------------------------- queries
  E.handSize = (state, p) => sumHand(state.players[p].hand);

  E.pieces = function (state, p) {
    let roads = 0, villages = 0, towns = 0, walls = 0;
    const g = [0, 0, 0, 0];
    for (const r of state.roads) if (r === p) roads++;
    for (const b of state.buildings) {
      if (!b || b.p !== p) continue;
      if (b.type === 'town' || b.ruin) towns++; else villages++;
      if (b.wall) walls++;
    }
    for (const gd of state.guards) if (gd && gd.p === p) g[gd.rank]++;
    return {
      roads: LIMITS.roads - roads, villages: LIMITS.villages - villages, towns: LIMITS.towns - towns,
      walls: LIMITS.walls - walls,
      guards: [0, LIMITS.guardsPerRank - g[1], LIMITS.guardsPerRank - g[2], LIMITS.guardsPerRank - g[3]],
    };
  };

  E.walls = function (state, p) {
    let n = 0;
    for (const b of state.buildings) if (b && b.p === p && b.wall) n++;
    return n;
  };
  E.discardLimit = (state, p) => 7 + 2 * E.walls(state, p);

  E.vpBreakdown = function (state, p) {
    const out = { villages: 0, towns: 0, halls: 0, tokens: 0, cards: 0, road: 0, caravan: 0, total: 0 };
    for (const b of state.buildings) {
      if (!b || b.p !== p) continue;
      if (b.type === 'town') out.towns += 2; else out.villages += 1;
      if (b.hall) out.halls += 2;
    }
    const pl = state.players[p];
    out.tokens = pl.tokens;
    out.cards = pl.vpCards.length;
    if (state.greatRoad === p) out.road = 2;
    if (state.caravan && state.caravan.p === p) out.caravan = 1;
    out.total = out.villages + out.towns + out.halls + out.tokens + out.cards + out.road + out.caravan;
    return out;
  };
  E.vp = (state, p) => E.vpBreakdown(state, p).total;

  E.townCount = function (state, p) {
    let n = 0;
    for (const b of state.buildings) if (b && b.type === 'town' && (p == null || b.p === p)) n++;
    return n;
  };

  E.guardStrength = function (state, p, activeOnly) {
    let n = 0;
    for (const g of state.guards) if (g && g.p === p && (!activeOnly || g.active)) n += g.rank;
    return n;
  };

  E.raidForecast = function (state) {
    const contrib = state.players.map(() => 0);
    for (const g of state.guards) if (g && g.active) contrib[g.p] += g.rank;
    return { strength: E.townCount(state), defense: contrib.reduce((a, b) => a + b, 0), contrib };
  };

  E.ports = function (state, p) {
    const out = {};
    for (const port of state.ports) {
      const e = topo.edges[port.edge];
      for (const v of [e.a, e.b]) {
        const b = state.buildings[v];
        if (b && b.p === p) out[port.type] = true;
      }
    }
    return out;
  };

  E.tradeRatio = function (state, p, res) {
    const ports = E.ports(state, p);
    let r = ports.any ? 3 : 4;
    if (ports[res]) r = 2;
    if (GOODS.includes(res) && state.players[p].tracks.trade >= 3) r = 2;
    if (state.caravan && state.caravan.p === p && TERRAIN[state.hexes[state.caravan.hex].terrain].res === res) r = 2;
    if (p === state.cur && state.flags.winds.includes(res)) r = 2;
    return r;
  };

  E.canAfford = function (state, p, cost) {
    const h = state.players[p].hand;
    for (const k in cost) if ((h[k] || 0) < cost[k]) return false;
    return true;
  };

  const occupied = (state, v) => !!(state.buildings[v] || state.guards[v]);
  // a rival's building or guard stops roads, routes and guard movement from passing through
  function blockedFor(state, v, p) {
    const b = state.buildings[v];
    if (b && b.p !== p) return true;
    const g = state.guards[v];
    return !!(g && g.p !== p);
  }
  const touchesOwnRoad = (state, v, p) => topo.verts[v].edges.some((e) => state.roads[e] === p);

  E.roadSpots = function (state, p) {
    if (E.pieces(state, p).roads <= 0) return [];
    const out = [];
    for (const e of topo.edges) {
      if (state.roads[e.id] != null) continue;
      let ok = false;
      for (const v of [e.a, e.b]) {
        const b = state.buildings[v];
        if (b && b.p === p) { ok = true; break; }
        if (blockedFor(state, v, p)) continue;
        if (topo.verts[v].edges.some((x) => x !== e.id && state.roads[x] === p)) { ok = true; break; }
      }
      if (ok) out.push(e.id);
    }
    return out;
  };

  function distanceOk(state, v) {
    if (state.buildings[v]) return false;
    return !topo.verts[v].adj.some((u) => state.buildings[u]);
  }

  E.setupSpots = function (state) {
    const out = [];
    for (const v of topo.verts) if (distanceOk(state, v.id)) out.push(v.id);
    return out;
  };

  E.villageSpots = function (state, p) {
    if (E.pieces(state, p).villages <= 0) return [];
    const out = [];
    for (const v of topo.verts) {
      if (occupied(state, v.id) || !distanceOk(state, v.id)) continue;
      if (touchesOwnRoad(state, v.id, p)) out.push(v.id);
    }
    return out;
  };

  E.townSpots = function (state, p) {
    const mine = [];
    const ruins = [];
    state.buildings.forEach((b, v) => {
      if (!b || b.p !== p || b.type !== 'village') return;
      if (b.ruin) ruins.push(v); else mine.push(v);
    });
    if (ruins.length) return ruins; // a sacked town must be rebuilt before any other
    return E.pieces(state, p).towns > 0 ? mine : [];
  };

  E.wallSpots = function (state, p) {
    if (E.pieces(state, p).walls <= 0) return [];
    const out = [];
    state.buildings.forEach((b, v) => { if (b && b.p === p && b.type === 'town' && !b.wall) out.push(v); });
    return out;
  };

  function postSpots(state, p) {
    const out = [];
    for (const v of topo.verts) if (!occupied(state, v.id) && touchesOwnRoad(state, v.id, p)) out.push(v.id);
    return out;
  }
  E.recruitSpots = function (state, p) {
    if (E.pieces(state, p).guards[1] <= 0) return [];
    return postSpots(state, p);
  };

  E.myGuards = function (state, p) {
    const out = [];
    state.guards.forEach((g, v) => { if (g && g.p === p) out.push(v); });
    return out;
  };

  E.canPromote = function (state, p, v) {
    const g = state.guards[v];
    if (!g || g.p !== p || g.rank >= 3 || g.promoted) return false;
    if (g.rank === 2 && state.players[p].tracks.rule < 3) return false;
    return E.pieces(state, p).guards[g.rank + 1] > 0;
  };
  E.promotable = (state, p) => E.myGuards(state, p).filter((v) => E.canPromote(state, p, v));
  E.activatable = (state, p) => E.myGuards(state, p).filter((v) => !state.guards[v].active);
  E.canAct = function (state, p, v) {
    const g = state.guards[v];
    return !!(g && g.p === p && g.active && !g.fresh);
  };

  // crossings reachable from v along p's roads: { moves: empty ones, displace: weaker rival guards }
  function guardReach(state, p, v, rank) {
    const seen = new Set([v]);
    const stack = [v];
    const moves = [];
    const displace = [];
    while (stack.length) {
      const u = stack.pop();
      for (const e of topo.verts[u].edges) {
        if (state.roads[e] !== p) continue;
        const w = other(e, u);
        if (seen.has(w)) continue;
        seen.add(w);
        const b = state.buildings[w];
        const g = state.guards[w];
        if (b) { if (b.p === p) stack.push(w); continue; }
        if (g) {
          if (g.p === p) stack.push(w);
          else if (rank != null && g.rank < rank) displace.push(w);
          continue;
        }
        moves.push(w);
        stack.push(w);
      }
    }
    return { moves, displace };
  }
  E.guardMoves = (state, p, v) => (E.canAct(state, p, v) ? guardReach(state, p, v, null).moves : []);
  E.guardDisplacements = (state, p, v) => (E.canAct(state, p, v) ? guardReach(state, p, v, state.guards[v].rank).displace : []);
  E.canChase = (state, p, v) => E.canAct(state, p, v) && state.bandit >= 0 && topo.hexes[state.bandit].v.includes(v);

  E.improveInfo = function (state, p, track, discount) {
    const pl = state.players[p];
    const level = pl.tracks[track];
    const info = { ok: false, level, next: level + 1, cost: Math.max(0, level + 1 - (discount || 0)), hall: null, reason: '' };
    if (level >= 5) { info.reason = 'This track is complete.'; return info; }
    if (E.townCount(state, p) < 1) { info.reason = 'You need at least one town.'; return info; }
    const hall = state.halls[track];
    const freeTowns = [];
    state.buildings.forEach((b, v) => { if (b && b.p === p && b.type === 'town' && !b.hall) freeTowns.push(v); });
    if (info.next === 4 && !hall) info.hall = 'claim';
    if (info.next === 5 && hall && hall.p !== p && state.players[hall.p].tracks[track] < 5) info.hall = 'seize';
    if (info.hall && !freeTowns.length) { info.reason = 'You need a town without a Grand Hall to house this one.'; return info; }
    info.spots = info.hall ? freeTowns : [];
    if (pl.hand[TRACKS[track].goods] < info.cost) {
      info.reason = 'Needs ' + info.cost + ' ' + LABEL[TRACKS[track].goods].toLowerCase() + '.';
      return info;
    }
    info.ok = true;
    return info;
  };

  E.banditVictims = function (state, p, hex) {
    const set = new Set();
    for (const v of topo.hexes[hex].v) {
      const b = state.buildings[v];
      if (b && b.p !== p && E.handSize(state, b.p) > 0) set.add(b.p);
    }
    return Array.from(set);
  };

  // a road has a loose end if one end touches nothing else belonging to its owner
  E.openRoads = function (state) {
    const out = [];
    state.roads.forEach((o, e) => {
      if (o == null) return;
      const ed = topo.edges[e];
      for (const v of [ed.a, ed.b]) {
        const b = state.buildings[v];
        const g = state.guards[v];
        if ((b && b.p === o) || (g && g.p === o)) continue;
        if (topo.verts[v].edges.some((x) => x !== e && state.roads[x] === o)) continue;
        out.push(e);
        return;
      }
    });
    return out;
  };

  // ---------------------------------------------------------------- longest route
  E.roadLength = function (state, p) {
    let best = 0;
    const used = new Set();
    const walk = (v, start) => {
      if (!start && blockedFor(state, v, p)) return 0;
      let m = 0;
      for (const e of topo.verts[v].edges) {
        if (state.roads[e] !== p || used.has(e)) continue;
        used.add(e);
        const l = 1 + walk(other(e, v), false);
        used.delete(e);
        if (l > m) m = l;
      }
      return m;
    };
    for (const v of topo.verts) {
      if (!touchesOwnRoad(state, v.id, p)) continue;
      const l = walk(v.id, true);
      if (l > best) best = l;
    }
    return best;
  };

  function updateGreatRoad(state) {
    const lens = state.players.map((pl) => E.roadLength(state, pl.id));
    state.roadLen = lens;
    const holder = state.greatRoad;
    const max = Math.max.apply(null, lens);
    if (max < 5) {
      if (holder != null) log(state, name(state, holder) + ' loses the Great Road.', { kind: 'award', p: holder });
      state.greatRoad = null;
      return;
    }
    if (holder != null && lens[holder] === max) return;
    const leaders = state.players.filter((pl) => lens[pl.id] === max).map((pl) => pl.id);
    if (leaders.length === 1) {
      state.greatRoad = leaders[0];
      log(state, name(state, leaders[0]) + ' holds the Great Road (' + max + ' roads, 2 points).', { kind: 'award', p: leaders[0] });
    } else {
      if (holder != null) log(state, name(state, holder) + ' loses the Great Road. Nobody holds it.', { kind: 'award', p: holder });
      state.greatRoad = null;
    }
  }

  // ---------------------------------------------------------------- card movement
  function pay(state, p, cost) {
    const h = state.players[p].hand;
    for (const k in cost) {
      need((h[k] || 0) >= cost[k], 'Not enough ' + LABEL[k].toLowerCase() + '.');
    }
    for (const k in cost) { h[k] -= cost[k]; state.bank[k] += cost[k]; }
  }
  function gain(state, p, res, n) {
    const got = Math.min(n, state.bank[res]);
    state.bank[res] -= got;
    state.players[p].hand[res] += got;
    return got;
  }
  function transfer(state, from, to, res, n) {
    const got = Math.min(n, state.players[from].hand[res]);
    state.players[from].hand[res] -= got;
    state.players[to].hand[res] += got;
    return got;
  }
  function checkCards(state, p, cards, count) {
    let n = 0;
    for (const k in cards) {
      need(ALL.includes(k), 'Unknown card type.');
      need(Number.isInteger(cards[k]) && cards[k] >= 0, 'Bad card count.');
      need(state.players[p].hand[k] >= cards[k], 'You do not hold those cards.');
      n += cards[k];
    }
    if (count != null) need(n === count, 'Choose exactly ' + count + ' card' + (count === 1 ? '' : 's') + '.');
    return n;
  }
  function stealRandom(state, from, to) {
    const h = state.players[from].hand;
    const total = sumHand(h);
    if (!total) return null;
    let k = BH.randInt(state, total);
    for (const r of ALL) {
      if (k < h[r]) {
        transfer(state, from, to, r, 1);
        const sec = {};
        sec[to] = name(state, to) + ' takes 1 ' + LABEL[r].toLowerCase() + ' from ' + name(state, from) + '.';
        sec[from] = sec[to];
        log(state, name(state, to) + ' takes a card from ' + name(state, from) + '.', { kind: 'steal', p: to, secret: sec });
        return r;
      }
      k -= h[r];
    }
    return null;
  }

  function drawCard(state, p, deck) {
    const d = state.decks[deck];
    if (!d.length) return null;
    const id = d.shift();
    const pl = state.players[p];
    if (CARDS[id].when === 'vp') {
      pl.vpCards.push(id);
      log(state, name(state, p) + ' draws ' + cardName(id) + ', worth 1 victory point.', { kind: 'card', p });
    } else {
      pl.cards.push(id);
      const sec = {};
      sec[p] = name(state, p) + ' draws ' + cardName(id) + ' (' + TRACKS[deck].name + ').';
      log(state, name(state, p) + ' draws a ' + TRACKS[deck].name + ' card.', { kind: 'card', p, secret: sec });
      if (p !== state.cur && pl.cards.length > LIMITS.cards) {
        state.pending.push({ type: 'discard_progress', player: p, count: pl.cards.length - LIMITS.cards });
      }
    }
    return id;
  }
  function returnCard(state, id) { state.decks[CARDS[id].deck].push(id); }

  // ---------------------------------------------------------------- raid
  function raze(state, v) {
    const b = state.buildings[v];
    const p = b.p;
    const hadWall = b.wall;
    const spare = E.pieces(state, p).villages > 0;
    b.type = 'village';
    b.wall = false;
    b.ruin = !spare;
    log(state, name(state, p) + '\'s town is sacked and reduced to a village' + (hadWall ? ', palisade and all' : '') + '.', { kind: 'raid', p, v });
  }

  function resolveRaid(state) {
    const fc = E.raidForecast(state);
    state.raids++;
    const res = { n: state.raids, strength: fc.strength, defense: fc.defense, contrib: fc.contrib, held: fc.defense >= fc.strength, razed: [], hero: null, tied: [] };
    log(state, 'The raiders land! Raid strength ' + fc.strength + ' against ' + fc.defense + ' guard strength.', { kind: 'raid' });
    const order = orderFrom(state, state.cur);
    if (!res.held) {
      const can = order.filter((p) => state.buildings.some((b) => b && b.p === p && b.type === 'town' && !b.hall));
      if (can.length) {
        const min = Math.min.apply(null, can.map((p) => fc.contrib[p]));
        for (const p of can) {
          if (fc.contrib[p] !== min) continue;
          res.razed.push(p);
          const opts = [];
          state.buildings.forEach((b, v) => { if (b && b.p === p && b.type === 'town' && !b.hall) opts.push(v); });
          if (opts.length === 1) raze(state, opts[0]);
          else state.pending.push({ type: 'raze_choice', player: p, options: opts });
        }
      }
      if (!res.razed.length) log(state, 'The raiders find nothing they can sack.', { kind: 'raid' });
    } else {
      const max = Math.max.apply(null, fc.contrib);
      if (max > 0) {
        const top = order.filter((p) => fc.contrib[p] === max);
        const given = state.players.reduce((n, q) => n + q.tokens, 0);
        if (top.length === 1 && given >= BH.DEFENDER_TOKENS) {
          log(state, 'The island holds. ' + name(state, top[0]) + ' led the defence, but every Defender token has already been handed out.', { kind: 'raid', p: top[0] });
        } else if (top.length === 1) {
          res.hero = top[0];
          state.players[top[0]].tokens++;
          log(state, 'The island holds. ' + name(state, top[0]) + ' is named Defender of the Isle (1 point).', { kind: 'raid', p: top[0] });
        } else {
          res.tied = top;
          log(state, 'The island holds. ' + top.map((p) => name(state, p)).join(' and ') + ' share the honours and each draw a guild card.', { kind: 'raid' });
          for (const p of top) state.pending.push({ type: 'deck_choice', player: p });
        }
      } else {
        log(state, 'The island holds.', { kind: 'raid' });
      }
    }
    state.fleet = 0;
    for (const g of state.guards) if (g) { g.active = false; g.fresh = false; }
    if (state.bandit < 0) {
      state.bandit = state.hexes.findIndex((h) => h.terrain === 'barrens');
      log(state, 'A bandit slips ashore in the confusion and hides in the barrens.', { kind: 'info' });
    }
    state.lastRaid = res;
  }

  // ---------------------------------------------------------------- engine steps
  const STEPS = {
    event(state) {
      const ev = state.dice.ev;
      if (ev === 'raid') {
        state.fleet++;
        if (state.fleet >= BH.FLEET_STEPS) resolveRaid(state);
        else log(state, 'The raider fleet draws closer (' + state.fleet + '/' + BH.FLEET_STEPS + ').', { kind: 'fleet' });
      } else {
        const red = state.dice.a;
        for (const p of orderFrom(state, state.cur)) {
          const lvl = state.players[p].tracks[ev];
          if (lvl >= 1 && red <= lvl + 1) drawCard(state, p, ev);
        }
      }
    },
    produce(state) {
      const sum = state.dice.a + state.dice.b;
      if (sum === 7) {
        for (const p of orderFrom(state, state.cur)) {
          const h = E.handSize(state, p);
          if (h > E.discardLimit(state, p)) state.pending.push({ type: 'discard', player: p, count: Math.floor(h / 2), reason: 'seven' });
        }
        if (state.bandit >= 0) state.pending.push({ type: 'move_bandit', player: state.cur, reason: 'seven' });
        return;
      }
      const gains = state.players.map(() => emptyHand());
      for (const h of topo.hexes) {
        const hx = state.hexes[h.id];
        if (hx.num !== sum || state.bandit === h.id) continue;
        const T = TERRAIN[hx.terrain];
        for (const v of h.v) {
          const b = state.buildings[v];
          if (!b) continue;
          if (b.type === 'village') gains[b.p][T.res]++;
          else if (T.goods) { gains[b.p][T.res]++; gains[b.p][T.goods]++; }
          else gains[b.p][T.res] += 2;
        }
      }
      for (const r of ALL) {
        const want = gains.map((g) => g[r]);
        const total = want.reduce((a, b) => a + b, 0);
        if (!total || total <= state.bank[r]) continue;
        const takers = want.filter((w) => w > 0).length;
        if (takers === 1) gains[want.findIndex((w) => w > 0)][r] = state.bank[r];
        else {
          for (const g of gains) g[r] = 0;
          log(state, 'The bank is short of ' + LABEL[r].toLowerCase() + ': nobody receives any.', { kind: 'info' });
        }
      }
      for (const p of orderFrom(state, state.cur)) {
        const g = gains[p];
        const n = sumHand(g);
        if (n) {
          for (const r of ALL) if (g[r]) gain(state, p, r, g[r]);
          log(state, name(state, p) + ' collects ' + listCards(g) + '.', { kind: 'gain', p, cards: g });
        } else if (state.players[p].tracks.lore >= 3) {
          state.pending.push({ type: 'pick_resource', player: p, reason: 'almanac' });
        }
      }
    },
    tomain(state) { state.phase = 'main'; },
    endturn(state) {
      for (const g of state.guards) if (g) { g.fresh = false; g.promoted = false; }
      state.flags = { winds: [], offers: 0 };
      state.cur = (state.cur + 1) % state.players.length;
      state.turn++;
      state.phase = 'preroll';
      state.dice = null;
    },
  };

  function checkWin(state) {
    if (state.phase === 'setup' || state.phase === 'over') return;
    if (E.vp(state, state.cur) >= state.target) {
      state.phase = 'over';
      state.winner = state.cur;
      state.pending = [];
      state.steps = [];
      log(state, name(state, state.cur) + ' wins with ' + E.vp(state, state.cur) + ' victory points!', { kind: 'win', p: state.cur });
    }
  }

  // drop decisions that have become moot, settle ones with no real choice
  function autoResolve(state) {
    const d = state.pending[0];
    switch (d.type) {
      case 'discard': case 'give_cards': case 'audit_pick': {
        const who = d.type === 'audit_pick' ? d.target : d.player;
        const h = E.handSize(state, who);
        if (d.count > h) d.count = h;
        if (d.count <= 0) { state.pending.shift(); return true; }
        return false;
      }
      case 'pick_resource':
        if (!RES.some((r) => state.bank[r] > 0)) { state.pending.shift(); return true; }
        return false;
      case 'deck_choice':
        if (!TRACK_IDS.some((t) => state.decks[t].length)) { state.pending.shift(); return true; }
        return false;
      case 'discard_progress': {
        const over = state.players[d.player].cards.length - LIMITS.cards;
        d.count = Math.min(d.count, Math.max(0, over));
        if (d.count <= 0) { state.pending.shift(); return true; }
        return false;
      }
      case 'free_road':
        if (!E.roadSpots(state, d.player).length) { state.pending.shift(); return true; }
        return false;
      case 'fair_offer': {
        const hasRes = RES.some((r) => state.players[d.player].hand[r] > 0);
        if (!d.remaining.length || !hasRes) { state.pending.shift(); return true; }
        return false;
      }
      case 'turncoat_place': {
        const pc = E.pieces(state, d.player).guards;
        d.ranks = [1, 2, 3].filter((r) => r <= d.maxRank && pc[r] > 0);
        if (!d.ranks.length || !postSpots(state, d.player).length) { state.pending.shift(); return true; }
        return false;
      }
      default:
        return false;
    }
  }

  function run(state) {
    for (let guard = 0; guard < 1000; guard++) {
      checkWin(state);
      if (state.phase === 'over') return;
      if (state.pending.length) {
        if (autoResolve(state)) continue;
        return;
      }
      if (!state.steps.length) return;
      const step = state.steps.shift();
      STEPS[step.t](state, step);
    }
    throw new Error('engine did not settle');
  }

  // ---------------------------------------------------------------- decisions
  E.decision = function (state) {
    if (state.phase === 'over') return { type: 'over', player: state.winner };
    if (state.pending.length) return state.pending[0];
    if (state.phase === 'setup') {
      const s = state.setup;
      const n = state.players.length;
      return { type: s.stage === 'building' ? 'setup_building' : 'setup_road', player: s.order[s.i], kind: s.i < n ? 'village' : 'town', v: s.v };
    }
    if (state.phase === 'preroll') return { type: 'preroll', player: state.cur };
    return { type: 'main', player: state.cur };
  };

  function placeGuard(state, v, p, rank, active) {
    state.guards[v] = { p, rank, active: !!active, fresh: false, promoted: false };
  }

  function moveBanditTo(state, p, hex, reason) {
    need(state.bandit >= 0, 'The bandit is not on the island yet.');
    need(Number.isInteger(hex) && topo.hexes[hex], 'Pick a tile.');
    need(hex !== state.bandit, 'The bandit must move to a different tile.');
    state.bandit = hex;
    log(state, name(state, p) + ' sends the bandit to the ' + TERRAIN[state.hexes[hex].terrain].name.toLowerCase() + (state.hexes[hex].num ? ' (' + state.hexes[hex].num + ')' : '') + '.', { kind: 'bandit', p, hex });
    const victims = E.banditVictims(state, p, hex);
    if (reason === 'toll') {
      for (const q of victims) stealRandom(state, q, p);
    } else if (victims.length === 1) {
      stealRandom(state, victims[0], p);
    } else if (victims.length > 1) {
      state.pending.unshift({ type: 'steal', player: p, options: victims });
    }
  }

  function claimHall(state, p, track, v) {
    const old = state.halls[track];
    if (old) state.buildings[old.v].hall = null;
    state.buildings[v].hall = track;
    state.halls[track] = { p, v };
    log(state, name(state, p) + ' raises the Grand Hall of ' + TRACKS[track].name + ' (2 points)' + (old ? ', taking it from ' + name(state, old.p) : '') + '.', { kind: 'award', p, v });
  }

  function doImprove(state, p, track, discount) {
    const info = E.improveInfo(state, p, track, discount);
    need(info.ok, info.reason || 'You cannot improve that track.');
    const cost = {};
    cost[TRACKS[track].goods] = info.cost;
    pay(state, p, cost);
    state.players[p].tracks[track] = info.next;
    log(state, name(state, p) + ' builds the ' + TRACKS[track].levels[info.next - 1] + ' (' + TRACKS[track].name + ' ' + info.next + ').', { kind: 'improve', p, track });
    if (info.hall) {
      if (info.spots.length === 1) claimHall(state, p, track, info.spots[0]);
      else state.pending.unshift({ type: 'place_hall', player: p, track, options: info.spots });
    }
  }

  function doPromote(state, p, v, free) {
    need(E.canPromote(state, p, v), 'That guard cannot be promoted right now.');
    if (!free) pay(state, p, COST.promote);
    const g = state.guards[v];
    g.rank++;
    g.promoted = true;
    log(state, name(state, p) + ' promotes a guard to ' + BH.RANK[g.rank] + '.', { kind: 'guard', p, v });
  }

  function displaceGuard(state, v, by) {
    // the guard at v is driven off; its owner relocates it along their own roads or loses it
    const g = state.guards[v];
    state.guards[v] = null;
    const opts = guardReach(state, g.p, v, null).moves.filter((w) => w !== v);
    return { g, opts };
  }

  // ---------------------------------------------------------------- guild cards
  E.playOptions = function (state, p, card) {
    const pl = state.players[p];
    const c = CARDS[card];
    if (!c || c.when === 'vp') return [];
    if (c.when === 'preroll') {
      if (state.phase !== 'preroll' || state.pending.length) return [];
      const out = [];
      for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) out.push({ dice: [a, b] });
      return out;
    }
    if (state.phase !== 'main' || state.pending.length || state.cur !== p) return [];
    const rivals = state.players.filter((q) => q.id !== p).map((q) => q.id);
    switch (card) {
      case 'scaffold':
        return TRACK_IDS.filter((t) => E.improveInfo(state, p, t, 1).ok).map((t) => ({ track: t }));
      case 'stonemasons':
        return E.wallSpots(state, p).map((v) => ({ v }));
      case 'surveyor': {
        const ok = [];
        state.hexes.forEach((h, i) => { if (h.num && ![2, 6, 8, 12].includes(h.num)) ok.push(i); });
        const out = [];
        for (let i = 0; i < ok.length; i++) for (let j = i + 1; j < ok.length; j++) {
          if (state.hexes[ok[i]].num !== state.hexes[ok[j]].num) out.push({ a: ok[i], b: ok[j] });
        }
        return out;
      }
      case 'bumper_harvest': case 'rich_vein': case 'harbor_fair': case 'arson': case 'wedding':
        return [{}];
      case 'rally':
        return E.activatable(state, p).length ? [{}] : [];
      case 'master_builder':
        return E.canAfford(state, p, { ore: 2, grain: 1 }) ? E.townSpots(state, p).map((v) => ({ v })) : [];
      case 'pathfinders':
        return E.roadSpots(state, p).length ? [{}] : [];
      case 'drillmaster': {
        const mine = E.myGuards(state, p);
        const out = [];
        for (const v of mine) if (promoteOrder(state, p, [v])) out.push({ guards: [v] });
        for (let i = 0; i < mine.length; i++) for (let j = i + 1; j < mine.length; j++) {
          if (promoteOrder(state, p, [mine[i], mine[j]])) out.push({ guards: [mine[i], mine[j]] });
        }
        return out;
      }
      case 'caravan_master': {
        const set = new Set();
        state.buildings.forEach((b, v) => {
          if (!b || b.p !== p) return;
          for (const h of topo.verts[v].hexes) set.add(h);
        });
        if (state.caravan && state.caravan.p === p) set.delete(state.caravan.hex);
        return Array.from(set).map((hex) => ({ hex }));
      }
      case 'corner_market': return RES.map((res) => ({ res }));
      case 'guild_levy': return GOODS.map((res) => ({ res }));
      case 'trade_winds': return ALL.filter((r) => !state.flags.winds.includes(r)).map((res) => ({ res }));
      case 'audit': {
        const mine = E.vp(state, p);
        return rivals.filter((q) => E.vp(state, q) > mine && E.handSize(state, q) > 0).map((target) => ({ target }));
      }
      case 'land_reform': return E.openRoads(state).map((e) => ({ e }));
      case 'spy': return rivals.filter((q) => state.players[q].cards.length > 0).map((target) => ({ target }));
      case 'ambush': {
        const out = [];
        state.guards.forEach((g, v) => { if (g && g.p !== p && touchesOwnRoad(state, v, p)) out.push({ v }); });
        return out;
      }
      case 'toll':
        if (state.bandit < 0) return [];
        return topo.hexes.filter((h) => h.id !== state.bandit).map((h) => ({ hex: h.id }));
      case 'turncoat':
        return rivals.filter((q) => E.myGuards(state, q).length > 0).map((target) => ({ target }));
      default:
        return [];
    }
  };

  /* An order in which every listed guard can be promoted once, or null. Promoting a guard hands
   * back its old piece, so a Veteran going up to Champion makes room for a Sentry to follow. */
  function promoteOrder(state, p, list) {
    if (!Array.isArray(list) || !list.length || list.length > 2 || new Set(list).size !== list.length) return null;
    const orders = list.length === 1 ? [list] : [list, [list[1], list[0]]];
    for (const order of orders) {
      const spare = E.pieces(state, p).guards.slice();
      let ok = true;
      for (const v of order) {
        const g = state.guards[v];
        if (!g || g.p !== p || g.rank >= 3 || g.promoted || (g.rank === 2 && state.players[p].tracks.rule < 3) || spare[g.rank + 1] <= 0) { ok = false; break; }
        spare[g.rank + 1]--;
        spare[g.rank]++;
      }
      if (ok) return order;
    }
    return null;
  }
  E.promoteOrder = promoteOrder;

  const pkey = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));

  function playCard(state, p, a) {
    const pl = state.players[p];
    const card = a.card;
    const idx = pl.cards.indexOf(card);
    need(idx >= 0, 'You do not hold that card.');
    const params = Object.assign({}, a);
    delete params.t; delete params.card;
    if (Array.isArray(params.guards)) params.guards = params.guards.slice().sort((x, y) => x - y);
    const opts = E.playOptions(state, p, card);
    need(opts.length > 0, cardName(card) + ' cannot be played right now.');
    const k = pkey(params);
    need(opts.some((o) => pkey(o) === k), 'That is not a valid way to play ' + cardName(card) + '.');
    pl.cards.splice(idx, 1);
    returnCard(state, card);
    log(state, name(state, p) + ' plays ' + cardName(card) + '.', { kind: 'play', p, card });
    const rivals = orderFrom(state, p).slice(1);
    switch (card) {
      case 'stargazer':
        rollDice(state, a.dice);
        break;
      case 'scaffold':
        doImprove(state, p, a.track, 1);
        break;
      case 'stonemasons':
        state.buildings[a.v].wall = true;
        log(state, name(state, p) + ' raises a palisade.', { kind: 'build', p, v: a.v });
        break;
      case 'surveyor': {
        const t = state.hexes[a.a].num;
        state.hexes[a.a].num = state.hexes[a.b].num;
        state.hexes[a.b].num = t;
        log(state, 'The ' + state.hexes[a.b].num + ' and ' + state.hexes[a.a].num + ' plaques swap places.', { kind: 'info', p });
        break;
      }
      case 'bumper_harvest': case 'rich_vein': {
        const terr = card === 'bumper_harvest' ? 'farmland' : 'crags';
        const res = TERRAIN[terr].res;
        const set = new Set();
        state.buildings.forEach((b, v) => {
          if (!b || b.p !== p) return;
          for (const h of topo.verts[v].hexes) if (state.hexes[h].terrain === terr) set.add(h);
        });
        const got = gain(state, p, res, 2 * set.size);
        log(state, name(state, p) + ' takes ' + got + ' ' + LABEL[res].toLowerCase() + '.', { kind: 'gain', p });
        break;
      }
      case 'master_builder':
        pay(state, p, { ore: 2, grain: 1 });
        upgrade(state, p, a.v);
        break;
      case 'pathfinders':
        state.pending.unshift({ type: 'free_road', player: p, count: 2 });
        break;
      case 'drillmaster':
        for (const v of promoteOrder(state, p, params.guards)) doPromote(state, p, v, true);
        break;
      case 'caravan_master':
        state.caravan = { hex: a.hex, p };
        {
          const res = TERRAIN[state.hexes[a.hex].terrain].res;
          log(state, name(state, p) + ' now runs the caravan (1 point' + (res ? ', 2:1 ' + LABEL[res].toLowerCase() : '') + ').', { kind: 'award', p, hex: a.hex });
        }
        break;
      case 'corner_market': {
        let n = 0;
        for (const q of rivals) n += transfer(state, q, p, a.res, 2);
        log(state, name(state, p) + ' corners the ' + LABEL[a.res].toLowerCase() + ' market and collects ' + n + '.', { kind: 'steal', p });
        break;
      }
      case 'guild_levy': {
        let n = 0;
        for (const q of rivals) n += transfer(state, q, p, a.res, 1);
        log(state, name(state, p) + ' levies ' + LABEL[a.res].toLowerCase() + ' and collects ' + n + '.', { kind: 'steal', p });
        break;
      }
      case 'harbor_fair':
        state.pending.unshift({ type: 'fair_offer', player: p, remaining: rivals.slice() });
        break;
      case 'audit':
        state.pending.unshift({ type: 'audit_pick', player: p, target: a.target, count: Math.min(2, E.handSize(state, a.target)) });
        break;
      case 'trade_winds':
        state.flags.winds.push(a.res);
        log(state, name(state, p) + ' may trade ' + LABEL[a.res].toLowerCase() + ' 2:1 this turn.', { kind: 'info', p });
        break;
      case 'land_reform': {
        const owner = state.roads[a.e];
        state.roads[a.e] = null;
        log(state, name(state, p) + ' has ' + (owner === p ? 'one of their own roads' : 'one of ' + name(state, owner) + '\'s roads') + ' torn up.', { kind: 'build', p, e: a.e });
        if (owner === p) state.pending.unshift({ type: 'free_road', player: p, count: 1 });
        break;
      }
      case 'rally':
        for (const v of E.activatable(state, p)) { state.guards[v].active = true; state.guards[v].fresh = true; }
        log(state, name(state, p) + '\'s guards are all roused.', { kind: 'guard', p });
        break;
      case 'spy':
        state.pending.unshift({ type: 'spy_pick', player: p, target: a.target });
        break;
      case 'ambush': {
        const owner = state.guards[a.v].p;
        const r = displaceGuard(state, a.v, p);
        if (r.opts.length) state.pending.unshift({ type: 'relocate_guard', player: owner, guard: r.g, from: a.v, options: r.opts });
        else log(state, name(state, owner) + '\'s guard has nowhere to go and leaves the island.', { kind: 'guard', p: owner });
        break;
      }
      case 'arson': {
        const mine = E.vp(state, p);
        const list = [];
        for (const q of rivals) {
          if (E.vp(state, q) >= mine) {
            const n = Math.floor(E.handSize(state, q) / 2);
            if (n > 0) list.push({ type: 'discard', player: q, count: n, reason: 'arson' });
          }
        }
        state.pending.unshift.apply(state.pending, list);
        break;
      }
      case 'toll':
        moveBanditTo(state, p, a.hex, 'toll');
        break;
      case 'turncoat': {
        const gs = E.myGuards(state, a.target);
        if (gs.length === 1) removeForTurncoat(state, a.target, gs[0], p);
        else state.pending.unshift({ type: 'turncoat_remove', player: a.target, by: p, options: gs });
        break;
      }
      case 'wedding': {
        const mine = E.vp(state, p);
        const list = [];
        for (const q of rivals) {
          if (E.vp(state, q) > mine && E.handSize(state, q) > 0) {
            list.push({ type: 'give_cards', player: q, to: p, count: Math.min(2, E.handSize(state, q)) });
          }
        }
        state.pending.unshift.apply(state.pending, list);
        break;
      }
    }
  }

  function removeForTurncoat(state, owner, v, by) {
    const g = state.guards[v];
    state.guards[v] = null;
    log(state, name(state, owner) + '\'s ' + BH.RANK[g.rank] + ' deserts.', { kind: 'guard', p: owner, v });
    state.pending.unshift({ type: 'turncoat_place', player: by, maxRank: g.rank, active: g.active, ranks: [] });
  }

  function upgrade(state, p, v) {
    const b = state.buildings[v];
    need(b && b.p === p && b.type === 'village', 'Pick one of your villages.');
    need(E.townSpots(state, p).includes(v), b.ruin ? 'You have no town pieces left.' : 'Rebuild your sacked town first.');
    b.type = 'town';
    b.ruin = false;
    log(state, name(state, p) + ' raises a town.', { kind: 'build', p, v });
  }

  function rollDice(state, fixed) {
    const a = fixed ? fixed[0] : 1 + BH.randInt(state, 6);
    const b = fixed ? fixed[1] : 1 + BH.randInt(state, 6);
    const f = BH.randInt(state, 6);
    const ev = f < 3 ? 'raid' : TRACK_IDS[f - 3];
    state.dice = { a, b, ev };
    if (state.rolls) state.rolls[a + b]++;
    state.phase = 'rolling';
    const evText = ev === 'raid' ? 'the raider sail' : 'the ' + TRACKS[ev].name + ' crest';
    log(state, name(state, state.cur) + ' rolls ' + (a + b) + ' (red ' + a + ', yellow ' + b + ') and ' + evText + '.', { kind: 'roll', p: state.cur, dice: { a, b, ev } });
    state.steps.push({ t: 'event' }, { t: 'produce' }, { t: 'tomain' });
  }

  // ---------------------------------------------------------------- action handlers
  const H = {
    setup_building(state, d, a) {
      need(a.t === 'place_building', 'Place your ' + d.kind + '.');
      need(E.setupSpots(state).includes(a.v), 'That crossing is too close to another building.');
      state.buildings[a.v] = { p: d.player, type: d.kind, wall: false, hall: null, ruin: false };
      state.setup.v = a.v;
      state.setup.stage = 'road';
      log(state, name(state, d.player) + ' founds a ' + d.kind + '.', { kind: 'build', p: d.player, v: a.v });
      if (d.kind === 'town') {
        const g = emptyHand();
        for (const h of topo.verts[a.v].hexes) {
          const r = TERRAIN[state.hexes[h].terrain].res;
          if (r) g[r] += gain(state, d.player, r, 1);
        }
        if (sumHand(g)) log(state, name(state, d.player) + ' starts with ' + listCards(g) + '.', { kind: 'gain', p: d.player, cards: g });
      }
    },
    setup_road(state, d, a) {
      need(a.t === 'place_road', 'Place a road beside your new ' + d.kind + '.');
      const e = topo.edges[a.e];
      need(e && state.roads[a.e] == null && (e.a === d.v || e.b === d.v), 'The road must touch the building you just placed.');
      state.roads[a.e] = d.player;
      const s = state.setup;
      s.i++;
      s.stage = 'building';
      s.v = null;
      if (s.i >= s.order.length) {
        state.phase = 'preroll';
        state.cur = state.first;
        state.turn = 1;
        log(state, 'The island is settled. ' + name(state, state.cur) + ' takes the first turn.', { kind: 'info' });
      }
    },
    preroll(state, d, a) {
      if (a.t === 'roll') return rollDice(state, null);
      if (a.t === 'play') return playCard(state, d.player, a);
      fail('Roll the dice first.');
    },
    discard(state, d, a) {
      need(a.t === 'discard', 'Discard ' + d.count + ' cards.');
      checkCards(state, d.player, a.cards, d.count);
      for (const k in a.cards) { state.players[d.player].hand[k] -= a.cards[k]; state.bank[k] += a.cards[k]; }
      state.pending.shift();
      log(state, name(state, d.player) + ' discards ' + d.count + ' card' + (d.count === 1 ? '' : 's') + '.', { kind: 'discard', p: d.player, cards: a.cards });
    },
    move_bandit(state, d, a) {
      need(a.t === 'move_bandit', 'Move the bandit.');
      need(Number.isInteger(a.hex) && a.hex !== state.bandit && topo.hexes[a.hex], 'The bandit must move to a different tile.');
      state.pending.shift();
      moveBanditTo(state, d.player, a.hex, d.reason);
    },
    steal(state, d, a) {
      need(a.t === 'steal' && d.options.includes(a.target), 'Choose who to rob.');
      state.pending.shift();
      stealRandom(state, a.target, d.player);
    },
    pick_resource(state, d, a) {
      need(a.t === 'pick' && RES.includes(a.res), 'Choose a resource.');
      need(state.bank[a.res] > 0, 'The bank has none of that left.');
      state.pending.shift();
      gain(state, d.player, a.res, 1);
      log(state, name(state, d.player) + ' consults the almanac and takes 1 ' + LABEL[a.res].toLowerCase() + '.', { kind: 'gain', p: d.player });
    },
    raze_choice(state, d, a) {
      need(a.t === 'raze' && d.options.includes(a.v), 'Choose which town the raiders sack.');
      state.pending.shift();
      raze(state, a.v);
    },
    deck_choice(state, d, a) {
      need(a.t === 'choose_deck' && TRACK_IDS.includes(a.deck), 'Choose a guild deck.');
      need(state.decks[a.deck].length > 0, 'That deck is empty.');
      state.pending.shift();
      drawCard(state, d.player, a.deck);
    },
    discard_progress(state, d, a) {
      need(a.t === 'discard_card', 'Discard a guild card.');
      const pl = state.players[d.player];
      const i = pl.cards.indexOf(a.card);
      need(i >= 0, 'You do not hold that card.');
      pl.cards.splice(i, 1);
      returnCard(state, a.card);
      d.count--;
      if (d.count <= 0) state.pending.shift();
      log(state, name(state, d.player) + ' discards a guild card.', { kind: 'discard', p: d.player });
    },
    relocate_guard(state, d, a) {
      need(a.t === 'relocate' && d.options.includes(a.v) && !occupied(state, a.v), 'Choose where your guard retreats to.');
      state.pending.shift();
      state.guards[a.v] = d.guard;
      log(state, name(state, d.player) + '\'s guard retreats.', { kind: 'guard', p: d.player, v: a.v });
    },
    place_hall(state, d, a) {
      need(a.t === 'place_hall' && d.options.includes(a.v), 'Choose a town for the Grand Hall.');
      state.pending.shift();
      claimHall(state, d.player, d.track, a.v);
    },
    trade_response(state, d, a) {
      need(a.t === 'respond', 'Accept or decline the trade.');
      state.pending.shift();
      const from = d.from, to = d.player;
      let ok = !!a.accept;
      if (ok) {
        for (const k in d.give) if (state.players[from].hand[k] < d.give[k]) ok = false;
        for (const k in d.get) if (state.players[to].hand[k] < d.get[k]) ok = false;
      }
      if (ok) {
        for (const k in d.give) transfer(state, from, to, k, d.give[k]);
        for (const k in d.get) transfer(state, to, from, k, d.get[k]);
        log(state, name(state, from) + ' trades ' + listCards(d.give) + ' to ' + name(state, to) + ' for ' + listCards(d.get) + '.', { kind: 'trade', p: from, q: to, accepted: true });
      } else {
        log(state, name(state, to) + ' turns down ' + name(state, from) + '\'s offer (' + listCards(d.give) + ' for ' + listCards(d.get) + ').', { kind: 'trade', p: from, q: to, accepted: false });
      }
      state.lastTrade = { from, to, accepted: ok, n: state.seq };
    },
    free_road(state, d, a) {
      if (a.t === 'skip') { state.pending.shift(); return; }
      need(a.t === 'place_road' && E.roadSpots(state, d.player).includes(a.e), 'Choose where to lay the free road.');
      state.roads[a.e] = d.player;
      d.count--;
      if (d.count <= 0) state.pending.shift();
      log(state, name(state, d.player) + ' lays a road.', { kind: 'build', p: d.player, e: a.e });
    },
    spy_pick(state, d, a) {
      state.pending.shift();
      if (a.t === 'skip') return;
      need(a.t === 'spy_take', 'Take a card or pass.');
      const tp = state.players[d.target];
      const i = tp.cards.indexOf(a.card);
      need(i >= 0, 'They do not hold that card.');
      tp.cards.splice(i, 1);
      state.players[d.player].cards.push(a.card);
      const sec = {};
      sec[d.player] = name(state, d.player) + ' takes ' + cardName(a.card) + ' from ' + name(state, d.target) + '.';
      sec[d.target] = sec[d.player];
      log(state, name(state, d.player) + ' takes a guild card from ' + name(state, d.target) + '.', { kind: 'steal', p: d.player, secret: sec });
    },
    audit_pick(state, d, a) {
      need(a.t === 'audit_take', 'Choose ' + d.count + ' cards to take.');
      checkCards(state, d.target, a.cards, d.count);
      state.pending.shift();
      for (const k in a.cards) transfer(state, d.target, d.player, k, a.cards[k]);
      const sec = {};
      sec[d.player] = name(state, d.player) + ' takes ' + listCards(a.cards) + ' from ' + name(state, d.target) + '.';
      sec[d.target] = sec[d.player];
      log(state, name(state, d.player) + ' audits ' + name(state, d.target) + ' and takes ' + d.count + ' cards.', { kind: 'steal', p: d.player, secret: sec });
    },
    give_cards(state, d, a) {
      need(a.t === 'give', 'Choose ' + d.count + ' cards to hand over.');
      checkCards(state, d.player, a.cards, d.count);
      state.pending.shift();
      for (const k in a.cards) transfer(state, d.player, d.to, k, a.cards[k]);
      const sec = {};
      sec[d.player] = name(state, d.player) + ' gives ' + listCards(a.cards) + ' to ' + name(state, d.to) + '.';
      sec[d.to] = sec[d.player];
      log(state, name(state, d.player) + ' gives ' + d.count + ' card' + (d.count === 1 ? '' : 's') + ' to ' + name(state, d.to) + '.', { kind: 'steal', p: d.to, secret: sec });
    },
    fair_offer(state, d, a) {
      if (a.t === 'fair_done') { state.pending.shift(); return; }
      need(a.t === 'fair_give' && d.remaining.includes(a.target), 'Choose a rival to deal with, or finish.');
      need(RES.includes(a.res) && state.players[d.player].hand[a.res] > 0, 'Offer one of your resources.');
      d.remaining = d.remaining.filter((q) => q !== a.target);
      const th = state.players[a.target].hand;
      const have = GOODS.filter((g) => th[g] > 0);
      if (!have.length) {
        log(state, name(state, a.target) + ' has no refined goods; ' + name(state, d.player) + ' keeps their ' + LABEL[a.res].toLowerCase() + '.', { kind: 'trade', p: d.player });
        return;
      }
      transfer(state, d.player, a.target, a.res, 1);
      if (have.length === 1) fairReturn(state, a.target, d.player, have[0], a.res);
      else state.pending.unshift({ type: 'fair_return', player: a.target, to: d.player, got: a.res });
    },
    fair_return(state, d, a) {
      need(a.t === 'fair_return' && GOODS.includes(a.goods) && state.players[d.player].hand[a.goods] > 0, 'Choose a refined good to hand over.');
      state.pending.shift();
      fairReturn(state, d.player, d.to, a.goods, d.got);
    },
    turncoat_remove(state, d, a) {
      need(a.t === 'remove_guard' && d.options.includes(a.v) && state.guards[a.v] && state.guards[a.v].p === d.player, 'Choose which of your guards deserts.');
      state.pending.shift();
      removeForTurncoat(state, d.player, a.v, d.by);
    },
    turncoat_place(state, d, a) {
      if (a.t === 'skip') { state.pending.shift(); return; }
      need(a.t === 'post_guard' && d.ranks.includes(a.rank), 'Choose a rank you have available.');
      need(postSpots(state, d.player).includes(a.v), 'Guards must stand on an empty crossing beside one of your roads.');
      state.pending.shift();
      placeGuard(state, a.v, d.player, a.rank, d.active);
      if (d.active) state.guards[a.v].fresh = true;
      log(state, name(state, d.player) + ' posts a ' + BH.RANK[a.rank] + '.', { kind: 'guard', p: d.player, v: a.v });
    },
    main(state, d, a) {
      const p = d.player;
      const pl = state.players[p];
      switch (a.t) {
        case 'build_road':
          need(E.pieces(state, p).roads > 0, 'You have no road pieces left.');
          need(E.roadSpots(state, p).includes(a.e), 'Roads must connect to your own network.');
          pay(state, p, COST.road);
          state.roads[a.e] = p;
          log(state, name(state, p) + ' lays a road.', { kind: 'build', p, e: a.e });
          break;
        case 'build_village':
          need(E.pieces(state, p).villages > 0, 'You have no village pieces left.');
          need(E.villageSpots(state, p).includes(a.v), 'Villages need an empty crossing on your road, two steps from any other building.');
          pay(state, p, COST.village);
          state.buildings[a.v] = { p, type: 'village', wall: false, hall: null, ruin: false };
          log(state, name(state, p) + ' founds a village.', { kind: 'build', p, v: a.v });
          break;
        case 'build_town':
          need(E.townSpots(state, p).includes(a.v), 'Pick one of your villages to raise into a town.');
          pay(state, p, COST.town);
          upgrade(state, p, a.v);
          break;
        case 'build_wall':
          need(E.wallSpots(state, p).includes(a.v), 'Palisades go around a town that has none (3 at most).');
          pay(state, p, COST.wall);
          state.buildings[a.v].wall = true;
          log(state, name(state, p) + ' raises a palisade.', { kind: 'build', p, v: a.v });
          break;
        case 'recruit':
          need(E.pieces(state, p).guards[1] > 0, 'Both of your Sentry pieces are in play. Promote one first.');
          need(E.recruitSpots(state, p).includes(a.v), 'Guards must stand on an empty crossing beside one of your roads.');
          pay(state, p, COST.recruit);
          placeGuard(state, a.v, p, 1, false);
          log(state, name(state, p) + ' recruits a Sentry.', { kind: 'guard', p, v: a.v });
          break;
        case 'promote':
          need(E.canPromote(state, p, a.v), promoteWhyNot(state, p, a.v));
          doPromote(state, p, a.v, false);
          break;
        case 'activate': {
          const g = state.guards[a.v];
          need(g && g.p === p && !g.active, 'Pick one of your resting guards.');
          pay(state, p, COST.activate);
          g.active = true;
          g.fresh = true;
          log(state, name(state, p) + ' rouses a ' + BH.RANK[g.rank] + '.', { kind: 'guard', p, v: a.v });
          break;
        }
        case 'guard_move': {
          need(E.guardMoves(state, p, a.from).includes(a.to), 'That guard cannot march there.');
          const g = state.guards[a.from];
          state.guards[a.from] = null;
          g.active = false;
          state.guards[a.to] = g;
          log(state, name(state, p) + ' marches a guard to a new post.', { kind: 'guard', p, v: a.to });
          break;
        }
        case 'guard_displace': {
          need(E.guardDisplacements(state, p, a.from).includes(a.to), 'That guard cannot drive off a rival there.');
          const g = state.guards[a.from];
          const owner = state.guards[a.to].p;
          state.guards[a.from] = null;
          const r = displaceGuard(state, a.to, p);
          g.active = false;
          state.guards[a.to] = g;
          log(state, name(state, p) + '\'s ' + BH.RANK[g.rank] + ' drives off ' + name(state, owner) + '\'s ' + BH.RANK[r.g.rank] + '.', { kind: 'guard', p, v: a.to });
          const opts = r.opts.filter((w) => !occupied(state, w));
          if (opts.length) state.pending.unshift({ type: 'relocate_guard', player: owner, guard: r.g, from: a.to, options: opts });
          else log(state, name(state, owner) + '\'s guard has nowhere to go and leaves the island.', { kind: 'guard', p: owner });
          break;
        }
        case 'guard_chase': {
          need(E.canChase(state, p, a.from), 'Only a roused guard standing beside the bandit can chase it off.');
          state.guards[a.from].active = false;
          log(state, name(state, p) + '\'s guard chases the bandit away.', { kind: 'guard', p, v: a.from });
          state.pending.unshift({ type: 'move_bandit', player: p, reason: 'chase' });
          break;
        }
        case 'improve':
          need(TRACK_IDS.includes(a.track), 'Unknown track.');
          doImprove(state, p, a.track, 0);
          break;
        case 'bank_trade': {
          need(ALL.includes(a.give) && ALL.includes(a.get) && a.give !== a.get, 'Choose what to give and what to take.');
          const ratio = E.tradeRatio(state, p, a.give);
          need(pl.hand[a.give] >= ratio, 'You need ' + ratio + ' ' + LABEL[a.give].toLowerCase() + ' for that trade.');
          need(state.bank[a.get] > 0, 'The bank has no ' + LABEL[a.get].toLowerCase() + ' left.');
          pl.hand[a.give] -= ratio;
          state.bank[a.give] += ratio;
          gain(state, p, a.get, 1);
          log(state, name(state, p) + ' trades ' + ratio + ' ' + LABEL[a.give].toLowerCase() + ' to the bank for 1 ' + LABEL[a.get].toLowerCase() + '.', { kind: 'trade', p });
          break;
        }
        case 'offer_trade': {
          need(state.players[a.to] && a.to !== p, 'Choose a rival to trade with.');
          need(state.flags.offers < 24, 'That is enough haggling for one turn.');
          const give = a.give || {}, get = a.get || {};
          const g = checkCards(state, p, give, null);
          let w = 0;
          for (const k in get) {
            need(ALL.includes(k) && Number.isInteger(get[k]) && get[k] >= 0, 'Bad card count.');
            need(!(get[k] > 0 && give[k] > 0), 'You cannot trade a card for the same kind of card.');
            w += get[k];
          }
          need(g > 0 && w > 0, 'Both sides must hand something over.');
          state.flags.offers++;
          const clean = (o) => { const r = {}; for (const k of ALL) if (o[k] > 0) r[k] = o[k]; return r; };
          state.pending.push({ type: 'trade_response', player: a.to, from: p, give: clean(give), get: clean(get) });
          break;
        }
        case 'play':
          playCard(state, p, a);
          break;
        case 'end_turn':
          log(state, name(state, p) + ' ends their turn.', { kind: 'end', p });
          if (pl.cards.length > LIMITS.cards) {
            state.pending.push({ type: 'discard_progress', player: p, count: pl.cards.length - LIMITS.cards });
          }
          state.steps.push({ t: 'endturn' });
          break;
        default:
          fail('Unknown action.');
      }
    },
  };

  function fairReturn(state, from, to, goods, got) {
    transfer(state, from, to, goods, 1);
    log(state, name(state, to) + ' swaps 1 ' + LABEL[got].toLowerCase() + ' for 1 ' + LABEL[goods].toLowerCase() + ' with ' + name(state, from) + '.', { kind: 'trade', p: to });
  }

  function promoteWhyNot(state, p, v) {
    const g = state.guards[v];
    if (!g || g.p !== p) return 'Pick one of your guards.';
    if (g.rank >= 3) return 'Champions are the highest rank.';
    if (g.promoted) return 'A guard can only be promoted once per turn.';
    if (g.rank === 2 && state.players[p].tracks.rule < 3) return 'You need the Citadel (Rule 3) to promote a Veteran.';
    return 'Both of your ' + BH.RANK[g.rank + 1] + ' pieces are already in play.';
  }
  E.promoteWhyNot = promoteWhyNot;

  E.apply = function (state, action) {
    need(state.phase !== 'over', 'The game is over.');
    const d = E.decision(state);
    const h = H[d.type];
    if (!h) fail('No decision is waiting.');
    h(state, d, action);
    updateGreatRoad(state);
    run(state);
    return state;
  };

  /* Try an action on a copy first so an illegal move never leaves the real state half-changed. */
  E.tryApply = function (state, action) {
    const c = E.clone(state, false);
    c.log = [];
    try {
      E.apply(c, action);
    } catch (err) {
      if (err.rule) return { ok: false, error: err.message };
      throw err;
    }
    E.apply(state, action);
    return { ok: true };
  };

  // ---------------------------------------------------------------- enumeration (bots, tests)
  /* Every discrete legal action for the waiting decision. Decisions that pick a set of cards
   * (discard, give, audit) and player-to-player offers are not enumerated; see E.sampleCards. */
  E.actions = function (state) {
    const d = E.decision(state);
    const p = d.player;
    const out = [];
    switch (d.type) {
      case 'setup_building':
        for (const v of E.setupSpots(state)) out.push({ t: 'place_building', v });
        break;
      case 'setup_road':
        for (const e of topo.verts[d.v].edges) if (state.roads[e] == null) out.push({ t: 'place_road', e });
        break;
      case 'preroll':
        out.push({ t: 'roll' });
        if (state.players[p].cards.includes('stargazer')) {
          for (const o of E.playOptions(state, p, 'stargazer')) out.push(Object.assign({ t: 'play', card: 'stargazer' }, o));
        }
        break;
      case 'move_bandit':
        for (const h of topo.hexes) if (h.id !== state.bandit) out.push({ t: 'move_bandit', hex: h.id });
        break;
      case 'steal':
        for (const q of d.options) out.push({ t: 'steal', target: q });
        break;
      case 'pick_resource':
        for (const r of RES) if (state.bank[r] > 0) out.push({ t: 'pick', res: r });
        break;
      case 'raze_choice':
        for (const v of d.options) out.push({ t: 'raze', v });
        break;
      case 'deck_choice':
        for (const t of TRACK_IDS) if (state.decks[t].length) out.push({ t: 'choose_deck', deck: t });
        break;
      case 'discard_progress':
        for (const c of new Set(state.players[p].cards)) out.push({ t: 'discard_card', card: c });
        break;
      case 'relocate_guard':
        for (const v of d.options) out.push({ t: 'relocate', v });
        break;
      case 'place_hall':
        for (const v of d.options) out.push({ t: 'place_hall', v });
        break;
      case 'trade_response':
        out.push({ t: 'respond', accept: false }, { t: 'respond', accept: true });
        break;
      case 'free_road':
        for (const e of E.roadSpots(state, p)) out.push({ t: 'place_road', e });
        out.push({ t: 'skip' });
        break;
      case 'spy_pick':
        for (const c of new Set(state.players[d.target].cards)) out.push({ t: 'spy_take', card: c });
        out.push({ t: 'skip' });
        break;
      case 'fair_offer':
        for (const q of d.remaining) for (const r of RES) if (state.players[p].hand[r] > 0) out.push({ t: 'fair_give', target: q, res: r });
        out.push({ t: 'fair_done' });
        break;
      case 'fair_return':
        for (const g of GOODS) if (state.players[p].hand[g] > 0) out.push({ t: 'fair_return', goods: g });
        break;
      case 'turncoat_remove':
        for (const v of d.options) out.push({ t: 'remove_guard', v });
        break;
      case 'turncoat_place':
        for (const v of postSpots(state, p)) for (const r of d.ranks) out.push({ t: 'post_guard', v, rank: r });
        out.push({ t: 'skip' });
        break;
      case 'main': {
        const pl = state.players[p];
        out.push({ t: 'end_turn' });
        if (E.canAfford(state, p, COST.road)) for (const e of E.roadSpots(state, p)) out.push({ t: 'build_road', e });
        if (E.canAfford(state, p, COST.village)) for (const v of E.villageSpots(state, p)) out.push({ t: 'build_village', v });
        if (E.canAfford(state, p, COST.town)) for (const v of E.townSpots(state, p)) out.push({ t: 'build_town', v });
        if (E.canAfford(state, p, COST.wall)) for (const v of E.wallSpots(state, p)) out.push({ t: 'build_wall', v });
        if (E.canAfford(state, p, COST.recruit)) for (const v of E.recruitSpots(state, p)) out.push({ t: 'recruit', v });
        if (E.canAfford(state, p, COST.promote)) for (const v of E.promotable(state, p)) out.push({ t: 'promote', v });
        if (E.canAfford(state, p, COST.activate)) for (const v of E.activatable(state, p)) out.push({ t: 'activate', v });
        for (const v of E.myGuards(state, p)) {
          if (!E.canAct(state, p, v)) continue;
          for (const to of E.guardMoves(state, p, v)) out.push({ t: 'guard_move', from: v, to });
          for (const to of E.guardDisplacements(state, p, v)) out.push({ t: 'guard_displace', from: v, to });
          if (E.canChase(state, p, v)) out.push({ t: 'guard_chase', from: v });
        }
        for (const t of TRACK_IDS) if (E.improveInfo(state, p, t, 0).ok) out.push({ t: 'improve', track: t });
        for (const g of ALL) {
          if (pl.hand[g] < E.tradeRatio(state, p, g)) continue;
          for (const r of ALL) if (r !== g && state.bank[r] > 0) out.push({ t: 'bank_trade', give: g, get: r });
        }
        for (const c of new Set(pl.cards)) {
          for (const o of E.playOptions(state, p, c)) out.push(Object.assign({ t: 'play', card: c }, o));
        }
        break;
      }
    }
    return out;
  };

  /* Pick `count` random cards from a hand: used for random discards and as a fallback. */
  E.sampleCards = function (hand, count, box) {
    const pool = [];
    for (const k of ALL) for (let i = 0; i < hand[k]; i++) pool.push(k);
    BH.shuffle(box, pool);
    const out = {};
    for (const k of pool.slice(0, count)) out[k] = (out[k] || 0) + 1;
    return out;
  };

  /* A uniformly random legal action: the fuzz tests and the easiest bot lean on this. */
  E.randomAction = function (state, box) {
    const d = E.decision(state);
    if (d.type === 'discard') return { t: 'discard', cards: E.sampleCards(state.players[d.player].hand, d.count, box) };
    if (d.type === 'give_cards') return { t: 'give', cards: E.sampleCards(state.players[d.player].hand, d.count, box) };
    if (d.type === 'audit_pick') return { t: 'audit_take', cards: E.sampleCards(state.players[d.target].hand, d.count, box) };
    const list = E.actions(state);
    return list[BH.randInt(box, list.length)];
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
