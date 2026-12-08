/* Oakhaven (the classic island game) — rules engine (CL.E).
 *
 * The whole game is one JSON-serialisable `state`. Whoever must act next is described by
 * E.decision(state); they answer with E.apply(state, action), which throws an Error with .rule = true
 * when the action is illegal (use E.tryApply to test first). state.pending is a queue of decisions
 * that interrupt normal play (discards, robber moves, steals, free roads, trade replies and choices).
 *
 * Public API
 *   Game:      newGame(opts), decision(state), apply(state, a), tryApply(state, a) -> {ok, error},
 *              actions(state), randomAction(state, box), clone(state, keepLog), viewFor(state, p),
 *              sampleCards(hand, count, box)
 *   Board:     topo(state), isLand(state, h), vertexOk(state, v), roadEdgeOk(state, e)
 *   Players:   handSize(state, p), pieces(state, p), vp(state, p), vpBreakdown(state, p), publicVp(state, p),
 *              canAfford(state, p, cost), ports(state, p), tradeRatio(state, p, res), pips(state, p),
 *              production(state, sum), roadLength(state, p), knightsPlayed(state, p), discardCount(state, p)
 *   Spots:     setupSpots(state), setupRoadSpots(state), roadSpots(state, p), settlementSpots(state, p),
 *              citySpots(state, p), robberHexes(state), robberVictims(state, p, hex)
 *   Cards:     playOptions(state, p, card), canPlay(state, p, card), playableCards(state, p)
 *   Trade:     canTrade(state, p), tradeOk(state, from, to, give, get)
 *   Misc:      emptyHand(), sumHand(hand), listCards(cards), turnOrder(state), orderFrom(state, p)
 *
 * Five or six players (the 5-6 player extension, "paired players"): every turn has two parts. Player 1 (state.cur)
 *   takes a normal turn. When they end it, the player three after them in turn order (E.second; four with seven or
 *   eight) is player 2 and takes an action phase of their own (state.p2 holds their seat while it lasts,
 *   E.actor(state) is whoever is acting):
 *   no roll, supply and port trades but no trades with players, building, one development card (never one bought
 *   in the same part). They can win. Then the turn passes to the next player in turn order. With strictPhases, player 2 follows
 *   the same order as player 1: supply trades first, then building.
 *   Paired-turn helpers: second(state), actor(state), canOffer(state, p).
 * Seven or eight players: this project's own 7-8 box (no 7-8 extension is in print for this edition). Every 5-6
 *   rule carries over (state.paired); state.huge adds the 44-hex island, 30 of each resource and the 43-card deck,
 *   and player 2 is the fourth player after player 1 in turn order, so the pairs still spread round the longer table.
 *
 * Decisions (E.decision): setup_building {kind, round}, setup_road {v, round}, preroll, main,
 *   discard {count}, move_robber {reason}, steal {options}, free_road {count},
 *   trade_response {from, give, get, offer, to}, trade_choose {offer, options}, over.
 *   (During player 2's part, main carries `paired: true` and player: state.p2.)
 *
 * Actions: place_building {v}, place_road {e}, roll, play {card, res?}, discard {cards}, move_robber {hex},
 *   steal {target}, skip (free roads), respond {accept}, choose_trade {pick},
 *   build_road {e}, build_settlement {v}, build_city {v}, buy_dev, supply_trade {give, get},
 *   offer_trade {to: player | 'all' | [players], give, get}, end_turn.
 *   In an offer, `give` is what the proposer hands over and `get` what they receive. Asked players
 *   only accept or decline (there are no counter-offers): to haggle, the proposer makes a new offer.
 */
(function (root) {
  'use strict';
  const CL = root.CL;
  const BH = root.BH;
  const E = (CL.E = {});
  const { RES, LABEL, TERRAIN, COST, LIMITS, DEV } = CL;
  const T = (state) => CL.topo(state.grid);

  // ---------------------------------------------------------------- helpers
  const emptyHand = () => ({ wood: 0, brick: 0, wool: 0, wheat: 0, ore: 0 });
  const sumHand = (h) => { let n = h.hidden || 0; for (const k of RES) n += h[k] || 0; return n; };
  const fail = (msg) => { const e = new Error(msg); e.rule = true; throw e; };
  const need = (cond, msg) => { if (!cond) fail(msg); };
  const name = (state, p) => state.players[p].name;
  const low = (r) => LABEL[r].toLowerCase();
  const listCards = (cards) => RES.filter((k) => cards[k]).map((k) => cards[k] + ' ' + low(k)).join(', ') || 'nothing';
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const hexWord = (state, h) => {
    const x = state.hexes[h];
    return TERRAIN[x.terrain].name.toLowerCase() + (x.num ? ' (' + x.num + ')' : '');
  };

  E.emptyHand = emptyHand;
  E.sumHand = sumHand;
  E.listCards = listCards;

  function log(state, text, extra) {
    const entry = Object.assign({ n: state.seq++, turn: state.turn, text }, extra || {});
    if (state.log) state.log.push(entry);
    return entry;
  }

  /* Turn order. state.order lists the players in the order they take their turns, as the roll-off
   * decided it. (A game saved before the roll-off set the whole order has none and goes round by seat.) */
  function turnOrder(state) {
    return Array.isArray(state.order) && state.order.length === state.players.length ? state.order : state.players.map((pl) => pl.id);
  }
  // the players in turn order, starting with p
  function orderFrom(state, p) {
    const o = turnOrder(state), n = o.length;
    const at = Math.max(0, o.indexOf(p));
    const out = [];
    for (let i = 0; i < n; i++) out.push(o[(at + i) % n]);
    return out;
  }
  E.turnOrder = turnOrder;
  E.orderFrom = orderFrom;

  // ---------------------------------------------------------------- new game
  /* opts: { seed, players: [{name, color, bot}], first, order, target, strictPhases,
   *         board: { shuffleTiles, shuffleNumbers, numberMode, shufflePorts, fair } }
   * Everyone rolls for the turn order unless `order` (the players in turn order) or `first` (that
   * player starts and the rest follow by seat) is given. */
  E.newGame = function (opts) {
    opts = opts || {};
    const seed = (opts.seed == null ? Math.floor(Math.random() * 4294967296) : opts.seed) >>> 0;
    const defs = opts.players || [
      { name: 'You', color: 'crimson', bot: null },
      { name: 'Wren', color: 'azure', bot: 'medium' },
      { name: 'Osric', color: 'ivory', bot: 'medium' },
      { name: 'Maud', color: 'violet', bot: 'medium' },
    ];
    const box = CL.boxFor(defs.length); // five or six players use the 5-6 player box, seven or eight the 7-8 one
    const state = {
      version: 1, game: 'classic', seed, rng: seed,
      artSeed: (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) % 9973,
      target: opts.target || CL.TARGET, strictPhases: !!opts.strictPhases,
      grid: null, hexes: null, ports: null, numberMode: 'spiral',
      buildings: null, roads: null, robber: -1, devDeck: [], players: [],
      largestArmy: null, longestRoute: null, roadLen: [],
      supply: Object.assign({}, box.supply), paired: box.big, huge: box.huge, p2: null,
      phase: 'setup', setup: null, cur: 0, first: 0, order: [], turn: 0, startRolls: [],
      dice: null, rolls: new Array(13).fill(0), flags: { devPlayed: false, offers: 0, built: false },
      pending: [], trade: null, tradeSeq: 0, winner: null, lastTrade: null, log: [], seq: 0,
    };
    const board = CL.generateBoard(state, Object.assign({}, opts.board || {}, { players: defs.length }));
    state.grid = board.grid;
    state.hexes = board.hexes;
    state.ports = board.ports;
    state.robber = board.robber;
    state.numberMode = board.numberMode;
    const topo = T(state);
    state.buildings = new Array(topo.verts.length).fill(null);
    state.roads = new Array(topo.edges.length).fill(null);
    defs.forEach((d, i) => {
      state.players.push({
        id: i, name: d.name, color: d.color, bot: d.bot || null,
        hand: emptyHand(), dev: [], devNew: [], vpCards: 0, knights: 0, played: [],
      });
    });
    state.devDeck = BH.shuffle(state, CL.devDeckList(defs.length));
    log(state, 'The island is laid out. First to ' + state.target + ' victory points on their own turn wins.', { kind: 'info' });
    const seats = state.players.map((pl) => pl.id);
    if (opts.order != null) {
      need(Array.isArray(opts.order) && opts.order.length === seats.length && seats.every((p) => opts.order.includes(p)), 'The turn order must name every player once.');
      state.order = opts.order.slice();
    } else if (opts.first != null) {
      need(seats.includes(opts.first), 'The first player must be one of the players.');
      state.order = seats.map((p, i) => seats[(opts.first + i) % seats.length]);
    } else {
      // Everyone rolls both dice and the turn order runs from the highest total down. Players who
      // tie roll again among themselves for their places; each roll-off is one `round` of startRolls.
      let round = 0;
      const rank = (group) => {
        if (group.length < 2 || round >= 50) return group;
        const r = round++;
        const total = {};
        for (const p of group) {
          const a = 1 + BH.randInt(state, 6), b = 1 + BH.randInt(state, 6);
          state.startRolls.push({ p, a, b, round: r });
          total[p] = a + b;
        }
        log(state, (r ? 'Tie-break: ' : 'Rolling for turn order: ') + group.map((p) => name(state, p) + ' ' + total[p]).join(', ') + '.', { kind: 'info' });
        const totals = Array.from(new Set(group.map((p) => total[p]))).sort((x, y) => y - x);
        let out = [];
        for (const t of totals) out = out.concat(rank(group.filter((p) => total[p] === t)));
        return out;
      };
      state.order = rank(seats);
      log(state, 'Turn order: ' + state.order.map((p) => name(state, p)).join(', ') + '.', { kind: 'info' });
    }
    state.first = state.order[0];
    state.cur = state.first;
    const order = state.order.slice();
    state.setup = { order: order.concat(order.slice().reverse()), i: 0, stage: 'building', v: null };
    state.roadLen = state.players.map(() => 0);
    log(state, name(state, state.first) + ' places the first settlement.', { kind: 'info' });
    return state;
  };

  /* Paired players: the seat that is (or will be) player 2 this turn, three after player 1 in turn order (four with
   * seven or eight; -1 when the game is not paired), and the seat whose part of the turn it is. */
  E.second = (state) => (state.paired ? orderFrom(state, state.cur)[(state.huge ? 4 : 3) % state.players.length] : -1);
  E.actor = (state) => (state.p2 != null ? state.p2 : state.cur);

  E.clone = function (state, keepLog) {
    const l = state.log;
    state.log = null;
    const c = JSON.parse(JSON.stringify(state));
    state.log = l;
    c.log = keepLog ? l.slice() : null;
    return c;
  };

  /* What player p may know: rival hands become a hidden count, rival development cards (and their
   * victory point cards) become '?', and the dice generator and deck order are removed. Pass -1 for
   * an onlooker. Queries and E.decision still work on the copy. Once the game is over the victory
   * point cards are turned face up, so everyone's final score adds up. */
  E.viewFor = function (state, p) {
    const l = state.log;
    state.log = null;
    const v = JSON.parse(JSON.stringify(state));
    state.log = l;
    delete v.rng;
    delete v.seed;
    const over = state.phase === 'over';
    v.players.forEach((pl, q) => {
      if (q === p) return;
      const n = sumHand(pl.hand);
      pl.hand = emptyHand();
      pl.hand.hidden = n;
      pl.dev = pl.dev.map(() => '?');
      if (!over) {
        for (let i = 0; i < pl.vpCards; i++) pl.dev.push('?');
        pl.vpCards = 0;
      }
      pl.devNew = pl.devNew.map(() => '?');
    });
    v.devDeck = v.devDeck.map(() => '?');
    v.log = (l || []).slice(-160).map((en) => {
      const o = Object.assign({}, en);
      if (o.secret) { if (o.secret[p]) { o.text = o.secret[p]; o.priv = true; } delete o.secret; }
      return o;
    });
    return v;
  };

  // ---------------------------------------------------------------- board queries
  E.topo = T;
  E.isLand = (state, h) => { const x = state.hexes[h]; return !!x && x.terrain !== 'sea'; };
  E.vertexOk = (state, v) => T(state).verts[v].hexes.some((h) => E.isLand(state, h));
  E.roadEdgeOk = (state, e) => T(state).edges[e].hexes.some((h) => E.isLand(state, h));

  // ---------------------------------------------------------------- player queries
  E.handSize = (state, p) => sumHand(state.players[p].hand);
  E.discardCount = (state, p) => { const h = E.handSize(state, p); return h > CL.HAND_LIMIT ? Math.floor(h / 2) : 0; };
  E.knightsPlayed = (state, p) => state.players[p].knights;

  E.pieces = function (state, p) {
    let roads = 0, settlements = 0, cities = 0;
    for (const r of state.roads) if (r === p) roads++;
    for (const b of state.buildings) {
      if (!b || b.p !== p) continue;
      if (b.type === 'city') cities++; else settlements++;
    }
    return { roads: LIMITS.roads - roads, settlements: LIMITS.settlements - settlements, cities: LIMITS.cities - cities };
  };

  E.vpBreakdown = function (state, p) {
    const out = { settlements: 0, cities: 0, vpCards: 0, army: 0, road: 0, total: 0 };
    for (const b of state.buildings) {
      if (!b || b.p !== p) continue;
      if (b.type === 'city') out.cities += 2; else out.settlements += 1;
    }
    out.vpCards = state.players[p].vpCards;
    if (state.largestArmy === p) out.army = CL.AWARD_VP;
    if (state.longestRoute === p) out.road = CL.AWARD_VP;
    out.total = out.settlements + out.cities + out.vpCards + out.army + out.road;
    return out;
  };
  E.vp = (state, p) => E.vpBreakdown(state, p).total;
  /* What everyone at the table can count: everything except hidden victory point cards. */
  E.publicVp = (state, p) => { const b = E.vpBreakdown(state, p); return b.total - b.vpCards; };

  E.ports = function (state, p) {
    const out = {};
    const topo = T(state);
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
    if (ports[res]) return 2;
    return ports.any ? 3 : 4;
  };

  E.canAfford = function (state, p, cost) {
    const h = state.players[p].hand;
    for (const k in cost) if ((h[k] || 0) < cost[k]) return false;
    return true;
  };

  /* Raw yield of a dice sum, before any supply shortage: one hand per player. */
  E.production = function (state, sum) {
    const topo = T(state);
    const gains = state.players.map(() => emptyHand());
    state.hexes.forEach((hx, h) => {
      if (hx.num !== sum || state.robber === h) return;
      const res = TERRAIN[hx.terrain].res;
      if (!res) return;
      for (const v of topo.hexes[h].v) {
        const b = state.buildings[v];
        if (b) gains[b.p][res] += b.type === 'city' ? 2 : 1;
      }
    });
    return gains;
  };

  /* Expected pips per resource for player p's buildings, ignoring the robber. */
  E.pips = function (state, p) {
    const topo = T(state);
    const out = emptyHand();
    state.buildings.forEach((b, v) => {
      if (!b || b.p !== p) return;
      const m = b.type === 'city' ? 2 : 1;
      for (const h of topo.verts[v].hexes) {
        const hx = state.hexes[h];
        if (!hx.num) continue;
        const res = TERRAIN[hx.terrain].res;
        if (res) out[res] += m * (BH.PIPS[hx.num] || 0);
      }
    });
    return out;
  };

  // ---------------------------------------------------------------- placement rules
  function distanceOk(state, v) {
    if (state.buildings[v]) return false;
    return !T(state).verts[v].adj.some((u) => state.buildings[u]);
  }
  const rivalAt = (state, v, p) => { const b = state.buildings[v]; return !!(b && b.p !== p); };
  const ownAt = (state, v, p) => { const b = state.buildings[v]; return !!(b && b.p === p); };

  /* A road on e connects for p if, at one of its ends, p owns the building, or no rival building
   * stands there and another of p's roads meets it. */
  function roadConnected(state, p, e) {
    const topo = T(state);
    const ed = topo.edges[e];
    for (const v of [ed.a, ed.b]) {
      if (ownAt(state, v, p)) return true;
      if (rivalAt(state, v, p)) continue;
      if (topo.verts[v].edges.some((x) => x !== e && state.roads[x] === p)) return true;
    }
    return false;
  }
  const touchesOwnRoad = (state, v, p) => T(state).verts[v].edges.some((e) => state.roads[e] === p);

  E.roadSpots = function (state, p) {
    if (E.pieces(state, p).roads <= 0) return [];
    const out = [];
    for (const e of T(state).edges) {
      if (state.roads[e.id] != null || !E.roadEdgeOk(state, e.id)) continue;
      if (roadConnected(state, p, e.id)) out.push(e.id);
    }
    return out;
  };

  E.setupSpots = function (state) {
    const out = [];
    for (const v of T(state).verts) if (E.vertexOk(state, v.id) && distanceOk(state, v.id)) out.push(v.id);
    return out;
  };
  E.setupRoadSpots = function (state) {
    if (state.phase !== 'setup' || state.setup.stage !== 'road') return [];
    return T(state).verts[state.setup.v].edges.filter((e) => state.roads[e] == null && E.roadEdgeOk(state, e));
  };

  E.settlementSpots = function (state, p) {
    if (E.pieces(state, p).settlements <= 0) return [];
    const out = [];
    for (const v of T(state).verts) {
      if (!E.vertexOk(state, v.id) || !distanceOk(state, v.id)) continue;
      if (touchesOwnRoad(state, v.id, p)) out.push(v.id);
    }
    return out;
  };

  E.citySpots = function (state, p) {
    if (E.pieces(state, p).cities <= 0) return [];
    const out = [];
    state.buildings.forEach((b, v) => { if (b && b.p === p && b.type === 'settlement') out.push(v); });
    return out;
  };

  E.robberHexes = function (state) {
    const out = [];
    state.hexes.forEach((x, h) => { if (h !== state.robber && E.isLand(state, h)) out.push(h); });
    return out;
  };
  E.robberVictims = function (state, p, hex) {
    const set = new Set();
    for (const v of T(state).hexes[hex].v) {
      const b = state.buildings[v];
      if (b && b.p !== p && E.handSize(state, b.p) > 0) set.add(b.p);
    }
    return Array.from(set).sort((a, b) => a - b);
  };

  // ---------------------------------------------------------------- longest route
  /* Longest single chain of p's roads (branches do not count). A rival settlement or city cuts it. */
  E.roadLength = function (state, p) {
    const topo = T(state);
    const roads = state.roads, bld = state.buildings;
    const used = new Uint8Array(topo.edges.length);
    const walk = (v, start) => {
      const b = bld[v];
      if (!start && b && b.p !== p) return 0;
      let m = 0;
      for (const e of topo.verts[v].edges) {
        if (used[e] || roads[e] !== p) continue;
        used[e] = 1;
        const ed = topo.edges[e];
        const l = 1 + walk(ed.a === v ? ed.b : ed.a, false);
        used[e] = 0;
        if (l > m) m = l;
      }
      return m;
    };
    // a longest chain can always start where the network forks, ends or meets a building; a plain
    // ring with none of those gets one start of its own
    const starts = [];
    const isStart = new Uint8Array(topo.verts.length);
    const touched = [];
    for (const v of topo.verts) {
      let n = 0;
      for (const e of v.edges) if (roads[e] === p) n++;
      if (!n) continue;
      touched.push(v.id);
      if (n !== 2 || bld[v.id]) { starts.push(v.id); isStart[v.id] = 1; }
    }
    if (starts.length < touched.length) {
      const seen = new Uint8Array(topo.verts.length);
      for (const v of touched) {
        if (seen[v] || isStart[v]) continue;
        const comp = [v];
        seen[v] = 1;
        let hasStart = false;
        for (let i = 0; i < comp.length; i++) {
          for (const e of topo.verts[comp[i]].edges) {
            if (roads[e] !== p) continue;
            const ed = topo.edges[e];
            const w = ed.a === comp[i] ? ed.b : ed.a;
            if (isStart[w]) hasStart = true;
            if (seen[w]) continue;
            seen[w] = 1;
            comp.push(w);
          }
        }
        if (!hasStart) starts.push(v);
      }
    }
    let best = 0;
    for (const v of starts) {
      const l = walk(v, true);
      if (l > best) best = l;
    }
    return best;
  };

  let roadDirty = true;
  function updateRoad(state) {
    if (!roadDirty && state.roadLen.length === state.players.length) return;
    roadDirty = false;
    const lens = state.players.map((pl) => E.roadLength(state, pl.id));
    state.roadLen = lens;
    const holder = state.longestRoute;
    const max = Math.max.apply(null, lens);
    if (max < CL.ROAD_MIN) {
      if (holder != null) log(state, name(state, holder) + ' no longer has the Longest Route. Nobody has 5 roads in a row, so the card is set aside.', { kind: 'award', p: holder });
      state.longestRoute = null;
      return;
    }
    // the holder keeps the card while still at least tied for the longest
    if (holder != null && lens[holder] === max) return;
    const leaders = state.players.filter((pl) => lens[pl.id] === max).map((pl) => pl.id);
    if (leaders.length === 1) {
      state.longestRoute = leaders[0];
      log(state, name(state, leaders[0]) + ' now holds the Longest Route (' + max + ' roads, 2 points)'
        + (holder != null ? ', taking it from ' + name(state, holder) : '') + '.', { kind: 'award', p: leaders[0] });
    } else if (holder != null) {
      log(state, name(state, holder) + ' loses the Longest Route. Others are tied for it, so the card is set aside.', { kind: 'award', p: holder });
      state.longestRoute = null;
    }
  }

  function updateArmy(state, p) {
    const k = state.players[p].knights;
    const holder = state.largestArmy;
    if (holder === p || k < CL.ARMY_MIN) return;
    if (holder == null || k > state.players[holder].knights) {
      state.largestArmy = p;
      log(state, name(state, p) + ' now has the Largest Army (' + k + ' knights, 2 points)'
        + (holder != null ? ', taking it from ' + name(state, holder) : '') + '.', { kind: 'award', p });
    }
  }

  // ---------------------------------------------------------------- card movement
  function pay(state, p, cost) {
    const h = state.players[p].hand;
    for (const k in cost) need((h[k] || 0) >= cost[k], 'Not enough ' + low(k) + '.');
    for (const k in cost) { h[k] -= cost[k]; state.supply[k] += cost[k]; }
  }
  function gain(state, p, res, n) {
    const got = Math.min(n, state.supply[res]);
    state.supply[res] -= got;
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
    need(cards && typeof cards === 'object', 'Choose some cards.');
    let n = 0;
    for (const k in cards) {
      need(RES.includes(k), 'Unknown card type.');
      need(Number.isInteger(cards[k]) && cards[k] >= 0, 'Bad card count.');
      need(state.players[p].hand[k] >= cards[k], 'You do not hold those cards.');
      n += cards[k];
    }
    if (count != null) need(n === count, 'Choose exactly ' + plural(count, 'card') + '.');
    return n;
  }
  function stealRandom(state, from, to) {
    const h = state.players[from].hand;
    const total = sumHand(h);
    if (!total) return null;
    let k = BH.randInt(state, total);
    for (const r of RES) {
      if (k < h[r]) {
        transfer(state, from, to, r, 1);
        const sec = {};
        sec[to] = name(state, to) + ' takes 1 ' + low(r) + ' from ' + name(state, from) + '.';
        sec[from] = sec[to];
        log(state, name(state, to) + ' takes a card from ' + name(state, from) + '.', { kind: 'steal', p: to, q: from, secret: sec });
        return r;
      }
      k -= h[r];
    }
    return null;
  }

  // ---------------------------------------------------------------- trade
  const cleanCards = (o) => { const r = {}; for (const k of RES) if (o && o[k] > 0) r[k] = o[k]; return r; };
  /* Shape check for an offer: both sides hand something over, whole numbers, never like for like. */
  function offerShape(give, get) {
    need(give && typeof give === 'object' && get && typeof get === 'object', 'Say what is given and what is wanted.');
    let g = 0, w = 0;
    for (const k in give) { need(RES.includes(k) && Number.isInteger(give[k]) && give[k] >= 0, 'Bad card count.'); g += give[k]; }
    for (const k in get) {
      need(RES.includes(k) && Number.isInteger(get[k]) && get[k] >= 0, 'Bad card count.');
      need(!(get[k] > 0 && give[k] > 0), 'You cannot trade a card for the same kind of card.');
      w += get[k];
    }
    need(g > 0 && w > 0, 'Both sides must hand something over; cards cannot be given away.');
  }
  /* Can `from` hand over `give` and `to` hand over `get` right now? */
  E.tradeOk = function (state, from, to, give, get) {
    for (const k in give) if (state.players[from].hand[k] < give[k]) return false;
    for (const k in get) if (state.players[to].hand[k] < get[k]) return false;
    return true;
  };
  /* May the current player trade now? (With strict phases on, trading ends once building starts.) */
  E.canTrade = function (state, p) {
    const d = E.decision(state);
    return d.type === 'main' && d.player === p && !(state.strictPhases && state.flags.built);
  };
  /* May p make offers to other players now? Not in player 2's part: they deal only with the supply. */
  E.canOffer = (state, p) => E.canTrade(state, p) && state.p2 == null;
  function doTrade(state, from, to, give, get) {
    for (const k in give) transfer(state, from, to, k, give[k]);
    for (const k in get) transfer(state, to, from, k, get[k]);
    log(state, name(state, from) + ' trades ' + listCards(give) + ' to ' + name(state, to) + ' for ' + listCards(get) + '.', { kind: 'trade', p: from, q: to, accepted: true, give, get });
    state.lastTrade = { from, to, accepted: true, n: state.seq, give, get };
  }
  /* Once every asked player has answered: a lone acceptance goes through at once; when several
   * accept, the proposer chooses whom to trade with. */
  function settleTrade(state) {
    const tr = state.trade;
    if (!tr || state.pending.some((d) => d.type === 'trade_response' && d.offer === tr.id)) return;
    const options = [];
    for (const q of tr.to) {
      if (tr.replies[q] === 'accept') options.push({ player: q, give: tr.give, get: tr.get });
    }
    const valid = options.filter((o) => E.tradeOk(state, tr.from, o.player, o.give, o.get));
    if (!valid.length) {
      if (tr.to.length > 1) log(state, 'Nobody takes ' + name(state, tr.from) + '\'s offer.', { kind: 'trade', p: tr.from, accepted: false });
      state.lastTrade = { from: tr.from, to: tr.to.length === 1 ? tr.to[0] : -1, accepted: false, n: state.seq };
      state.trade = null;
      return;
    }
    if (valid.length === 1) {
      doTrade(state, tr.from, valid[0].player, valid[0].give, valid[0].get);
      state.trade = null;
      return;
    }
    state.pending.unshift({ type: 'trade_choose', player: tr.from, offer: tr.id, options: valid });
  }

  // ---------------------------------------------------------------- engine loop
  function checkWin(state) {
    if (state.phase === 'setup' || state.phase === 'over') return;
    const who = E.actor(state); // only the player whose part of the turn it is can win (player 2 included)
    const vp = E.vp(state, who);
    if (vp >= state.target) {
      const pl = state.players[who];
      state.phase = 'over';
      state.winner = who;
      state.pending = [];
      state.trade = null;
      state.p2 = null;
      log(state, name(state, who) + ' wins with ' + vp + ' victory points'
        + (pl.vpCards ? ', revealing ' + plural(pl.vpCards, 'victory point card') : '') + '!', { kind: 'win', p: who });
    }
  }

  function autoResolve(state) {
    const d = state.pending[0];
    switch (d.type) {
      case 'discard': {
        const h = E.handSize(state, d.player);
        if (d.count > h) d.count = h;
        if (d.count <= 0) { state.pending.shift(); return true; }
        return false;
      }
      case 'steal':
        d.options = d.options.filter((q) => E.handSize(state, q) > 0);
        if (!d.options.length) { state.pending.shift(); return true; }
        return false;
      case 'free_road':
        if (!E.roadSpots(state, d.player).length) {
          state.pending.shift();
          log(state, 'There is nowhere left for ' + name(state, d.player) + ' to place a free road.', { kind: 'info', p: d.player });
          return true;
        }
        return false;
      default:
        return false;
    }
  }

  function run(state) {
    for (let i = 0; i < 1000; i++) {
      checkWin(state);
      if (state.phase === 'over') return;
      if (state.pending.length && autoResolve(state)) continue;
      return;
    }
    throw new Error('engine did not settle');
  }

  E.decision = function (state) {
    if (state.phase === 'over') return { type: 'over', player: state.winner };
    if (state.pending.length) return state.pending[0];
    if (state.phase === 'setup') {
      const s = state.setup;
      const round = s.i < state.players.length ? 1 : 2;
      if (s.stage === 'building') return { type: 'setup_building', player: s.order[s.i], kind: 'settlement', round };
      return { type: 'setup_road', player: s.order[s.i], v: s.v, round };
    }
    if (state.phase === 'preroll') return { type: 'preroll', player: state.cur };
    if (state.p2 != null) return { type: 'main', player: state.p2, paired: true };
    return { type: 'main', player: state.cur };
  };

  // ---------------------------------------------------------------- dice
  function rollDice(state, fixed) {
    if (fixed) need(Array.isArray(fixed) && fixed.length === 2 && fixed.every((x) => Number.isInteger(x) && x >= 1 && x <= 6), 'Dice show whole numbers from 1 to 6.');
    const a = fixed ? fixed[0] : 1 + BH.randInt(state, 6);
    const b = fixed ? fixed[1] : 1 + BH.randInt(state, 6);
    const sum = a + b;
    state.dice = { a, b };
    state.rolls[sum]++;
    state.phase = 'main';
    log(state, name(state, state.cur) + ' rolls ' + sum + ' (' + a + ' and ' + b + ').', { kind: 'roll', p: state.cur, dice: { a, b } });
    if (sum === 7) {
      for (const p of orderFrom(state, state.cur)) {
        const c = E.discardCount(state, p);
        if (c) state.pending.push({ type: 'discard', player: p, count: c });
      }
      state.pending.push({ type: 'move_robber', player: state.cur, reason: 'seven' });
      return;
    }
    const gains = E.production(state, sum);
    // supply shortage: if the supply cannot pay everyone a resource, nobody gets it, unless only one
    // player is owed it, who then takes what is left
    for (const r of RES) {
      const want = gains.map((g) => g[r]);
      const total = want.reduce((x, y) => x + y, 0);
      if (!total || total <= state.supply[r]) continue;
      const takers = want.filter((w) => w > 0).length;
      if (takers === 1) {
        gains[want.findIndex((w) => w > 0)][r] = state.supply[r];
        log(state, 'The supply is running low on ' + low(r) + ' and pays out only what it has left.', { kind: 'info' });
      } else {
        for (const g of gains) g[r] = 0;
        log(state, 'The supply does not have enough ' + low(r) + ' for everyone, so nobody receives any.', { kind: 'info' });
      }
    }
    let any = false;
    for (const p of orderFrom(state, state.cur)) {
      const g = gains[p];
      if (sumHand(g)) {
        for (const r of RES) if (g[r]) gain(state, p, r, g[r]);
        log(state, name(state, p) + ' collects ' + listCards(g) + '.', { kind: 'gain', p, cards: g });
        any = true;
      }
    }
    if (!any) {
      const blocked = state.hexes.some((hx, h) => hx.num === sum && h === state.robber);
      log(state, blocked ? 'The robber blocks the ' + hexWord(state, state.robber) + '; nobody else produces.' : 'Nobody produces anything.', { kind: 'info' });
    }
  }

  // ---------------------------------------------------------------- development cards
  E.canPlay = function (state, p, card) {
    if (!DEV[card] || card === 'victory_point') return false;
    const d = E.decision(state);
    if (d.player !== p || (d.type !== 'main' && d.type !== 'preroll')) return false;
    if (state.flags.devPlayed) return false;
    return state.players[p].dev.includes(card);
  };

  E.playOptions = function (state, p, card) {
    if (!E.canPlay(state, p, card)) return [];
    switch (card) {
      case 'knight': return [{}];
      case 'road_building': return E.roadSpots(state, p).length ? [{}] : [];
      case 'invention': {
        const out = [];
        for (let i = 0; i < 5; i++) {
          for (let j = i; j < 5; j++) {
            const a = RES[i], b = RES[j];
            if (a === b ? state.supply[a] >= 2 : state.supply[a] >= 1 && state.supply[b] >= 1) out.push({ res: [a, b] });
          }
        }
        return out;
      }
      case 'monopoly': return RES.map((r) => ({ res: r }));
      default: return [];
    }
  };
  E.playableCards = (state, p) => Array.from(new Set(state.players[p].dev)).filter((c) => E.playOptions(state, p, c).length > 0);

  function playCard(state, p, a) {
    const pl = state.players[p];
    const card = a.card;
    need(DEV[card], 'Unknown card.');
    need(card !== 'victory_point', 'Victory point cards are never played; they count while hidden in your hand.');
    need(!state.flags.devPlayed, 'You may play only one development card per turn.');
    const idx = pl.dev.indexOf(card);
    need(idx >= 0, pl.devNew.includes(card) ? 'A development card cannot be played on the turn it was bought.' : 'You do not hold that card.');
    switch (card) {
      case 'road_building':
        need(E.roadSpots(state, p).length, 'There is nowhere to place a free road.');
        break;
      case 'invention': {
        need(Array.isArray(a.res) && a.res.length === 2 && a.res.every((r) => RES.includes(r)), 'Name two resources.');
        const want = {};
        for (const r of a.res) want[r] = (want[r] || 0) + 1;
        for (const r in want) need(state.supply[r] >= want[r], 'The supply does not have enough ' + low(r) + '.');
        break;
      }
      case 'monopoly':
        need(RES.includes(a.res), 'Name a resource.');
        break;
    }
    pl.dev.splice(idx, 1);
    pl.played.push(card);
    state.flags.devPlayed = true;
    log(state, name(state, p) + ' plays ' + DEV[card].name + '.', { kind: 'dev', p, card });
    switch (card) {
      case 'knight':
        pl.knights++;
        updateArmy(state, p);
        state.pending.unshift({ type: 'move_robber', player: p, reason: 'knight' });
        break;
      case 'road_building':
        state.pending.unshift({ type: 'free_road', player: p, count: 2 });
        break;
      case 'invention': {
        const g = emptyHand();
        for (const r of a.res) g[r] += gain(state, p, r, 1);
        log(state, name(state, p) + ' takes ' + listCards(g) + ' from the supply.', { kind: 'gain', p, cards: g });
        break;
      }
      case 'monopoly': {
        let n = 0;
        const from = {};
        for (const q of orderFrom(state, p).slice(1)) {
          const got = transfer(state, q, p, a.res, state.players[q].hand[a.res]);
          if (got) from[q] = got;
          n += got;
        }
        log(state, name(state, p) + ' names ' + low(a.res) + ' and collects every card of it from the other players: ' + n + ' in all.', { kind: 'steal', p, res: a.res, n, from });
        break;
      }
    }
  }

  // ---------------------------------------------------------------- action handlers
  const H = {
    setup_building(state, d, a) {
      need(a.t === 'place_building', 'Place your settlement.');
      need(Number.isInteger(a.v) && E.setupSpots(state).includes(a.v), 'That corner is taken or too close to another settlement (the distance rule).');
      const p = d.player;
      state.buildings[a.v] = { p, type: 'settlement' };
      state.setup.v = a.v;
      state.setup.stage = 'road';
      log(state, name(state, p) + ' founds a settlement.', { kind: 'build', p, v: a.v, piece: 'settlement' });
      if (d.round === 2) {
        const g = emptyHand();
        for (const h of T(state).verts[a.v].hexes) {
          const r = TERRAIN[state.hexes[h].terrain].res;
          if (r) g[r] += gain(state, p, r, 1);
        }
        if (sumHand(g)) log(state, name(state, p) + ' starts with ' + listCards(g) + '.', { kind: 'gain', p, cards: g });
      }
    },
    setup_road(state, d, a) {
      need(a.t === 'place_road', 'Place a road beside your new settlement.');
      need(E.setupRoadSpots(state).includes(a.e), 'The road must touch your new settlement.');
      const s = state.setup;
      s.i++;
      s.stage = 'building';
      s.v = null;
      state.roads[a.e] = d.player;
      roadDirty = true;
      log(state, name(state, d.player) + ' lays a road.', { kind: 'build', p: d.player, e: a.e, piece: 'road' });
      if (s.i >= s.order.length) {
        state.phase = 'preroll';
        state.cur = state.first;
        state.turn = 1;
        log(state, 'Everyone has settled. ' + name(state, state.cur) + ' takes the first turn.', { kind: 'info' });
      }
    },
    preroll(state, d, a) {
      if (a.t === 'roll') return rollDice(state, a.fixed || null);
      if (a.t === 'play') return playCard(state, d.player, a);
      fail('Roll the dice first. (You may play a development card before rolling.)');
    },
    discard(state, d, a) {
      need(a.t === 'discard', 'Discard ' + plural(d.count, 'card') + '.');
      checkCards(state, d.player, a.cards, d.count);
      for (const k in a.cards) { state.players[d.player].hand[k] -= a.cards[k]; state.supply[k] += a.cards[k]; }
      state.pending.shift();
      log(state, name(state, d.player) + ' discards ' + plural(d.count, 'card') + '.', { kind: 'discard', p: d.player, cards: a.cards,
        secret: { [d.player]: name(state, d.player) + ' discards ' + listCards(a.cards) + '.' } });
    },
    move_robber(state, d, a) {
      need(a.t === 'move_robber', 'Move the robber.');
      need(Number.isInteger(a.hex) && E.robberHexes(state).includes(a.hex), 'The robber must move to a different land hex (the desert is allowed).');
      state.pending.shift();
      const p = d.player;
      state.robber = a.hex;
      log(state, name(state, p) + ' moves the robber to the ' + hexWord(state, a.hex) + '.', { kind: 'robber', p, hex: a.hex });
      const victims = E.robberVictims(state, p, a.hex);
      if (victims.length === 1) stealRandom(state, victims[0], p);
      else if (victims.length > 1) state.pending.unshift({ type: 'steal', player: p, options: victims });
    },
    steal(state, d, a) {
      need(a.t === 'steal' && d.options.includes(a.target), 'Choose who to rob.');
      state.pending.shift();
      stealRandom(state, a.target, d.player);
    },
    free_road(state, d, a) {
      if (a.t === 'skip') { state.pending.shift(); return; }
      need(a.t === 'place_road', 'Place a free road, or skip.');
      need(E.roadSpots(state, d.player).includes(a.e), 'Choose an open path joined to your roads or buildings.');
      d.count--;
      if (d.count <= 0) state.pending.shift();
      state.roads[a.e] = d.player;
      roadDirty = true;
      log(state, name(state, d.player) + ' lays a free road.', { kind: 'build', p: d.player, e: a.e, piece: 'road' });
    },
    trade_response(state, d, a) {
      need(a.t === 'respond', 'Accept or decline the offer.');
      need(a.counter == null, 'There are no counter-offers: accept or decline, and the proposer may make a new offer.');
      const tr = state.trade;
      const from = d.from, to = d.player;
      let reply = a.accept ? 'accept' : 'decline';
      if (reply === 'accept') {
        if (!E.tradeOk(state, from, to, d.give, d.get)) reply = 'decline';
      }
      state.pending.shift();
      if (tr && tr.id === d.offer) tr.replies[to] = reply;
      if (reply === 'decline') {
        log(state, name(state, to) + ' declines ' + name(state, from) + '\'s offer (' + listCards(d.give) + ' for ' + listCards(d.get) + ').', { kind: 'trade', p: from, q: to, accepted: false });
      } else if (d.to.length > 1) {
        log(state, name(state, to) + ' would take the offer.', { kind: 'trade', p: from, q: to, reply: 'accept' });
      }
      if (!tr || tr.id !== d.offer) return;
      settleTrade(state);
    },
    trade_choose(state, d, a) {
      need(a.t === 'choose_trade', 'Pick a trade, or call it off.');
      const pick = a.pick == null ? -1 : a.pick;
      need(Number.isInteger(pick) && pick >= -1 && pick < d.options.length, 'Pick one of the answers.');
      state.pending.shift();
      state.trade = null;
      if (pick < 0) {
        log(state, name(state, d.player) + ' calls the trade off.', { kind: 'trade', p: d.player, accepted: false });
        state.lastTrade = { from: d.player, to: -1, accepted: false, n: state.seq };
        return;
      }
      const o = d.options[pick];
      need(E.tradeOk(state, d.player, o.player, o.give, o.get), 'Those cards are no longer in hand.');
      doTrade(state, d.player, o.player, o.give, o.get);
    },
    main(state, d, a) {
      const p = d.player;
      const pl = state.players[p];
      const building = () => { if (state.strictPhases && !state.flags.built) state.flags.built = true; };
      switch (a.t) {
        case 'build_road':
          need(E.pieces(state, p).roads > 0, 'You have no roads left.');
          need(E.roadSpots(state, p).includes(a.e), 'A road must run along an open path and join your own road, settlement or city.');
          pay(state, p, COST.road);
          building();
          state.roads[a.e] = p;
          roadDirty = true;
          log(state, name(state, p) + ' builds a road.', { kind: 'build', p, e: a.e, piece: 'road' });
          break;
        case 'build_settlement':
          need(E.pieces(state, p).settlements > 0, 'You have no settlements left. Upgrade one to a city to get it back.');
          need(E.settlementSpots(state, p).includes(a.v), 'A settlement needs an empty corner on one of your roads, with no building on any of the three corners next to it.');
          pay(state, p, COST.settlement);
          building();
          state.buildings[a.v] = { p, type: 'settlement' };
          log(state, name(state, p) + ' builds a settlement.', { kind: 'build', p, v: a.v, piece: 'settlement' });
          break;
        case 'build_city':
          need(E.pieces(state, p).cities > 0, 'You have no cities left.');
          need(E.citySpots(state, p).includes(a.v), 'Pick one of your settlements to upgrade into a city.');
          pay(state, p, COST.city);
          building();
          state.buildings[a.v] = { p, type: 'city' };
          log(state, name(state, p) + ' upgrades a settlement to a city.', { kind: 'build', p, v: a.v, piece: 'city' });
          break;
        case 'buy_dev': {
          need(state.devDeck.length > 0, 'The development card deck is empty.');
          pay(state, p, COST.dev);
          building();
          const id = state.devDeck.shift();
          const sec = {};
          sec[p] = name(state, p) + ' buys a development card: ' + DEV[id].name + '.';
          if (id === 'victory_point') pl.vpCards++;
          else pl.devNew.push(id);
          log(state, name(state, p) + ' buys a development card.', { kind: 'dev', p, bought: true, secret: sec });
          break;
        }
        case 'play':
          playCard(state, p, a);
          break;
        case 'supply_trade': {
          need(!(state.strictPhases && state.flags.built), 'Trading is over for this turn: you have started building.');
          need(RES.includes(a.give) && RES.includes(a.get) && a.give !== a.get, 'Choose what to give and what to take.');
          const ratio = E.tradeRatio(state, p, a.give);
          need(pl.hand[a.give] >= ratio, 'You need ' + ratio + ' ' + low(a.give) + ' for that trade.');
          need(state.supply[a.get] > 0, 'The supply has no ' + low(a.get) + ' left.');
          pl.hand[a.give] -= ratio;
          state.supply[a.give] += ratio;
          gain(state, p, a.get, 1);
          log(state, name(state, p) + ' trades ' + ratio + ' ' + low(a.give) + ' to the supply for 1 ' + low(a.get) + '.', { kind: 'trade', p, supply: true });
          break;
        }
        case 'offer_trade': {
          need(state.p2 == null, 'In your extra turn you may trade only with the supply, not with other players.');
          need(!(state.strictPhases && state.flags.built), 'Trading is over for this turn: you have started building.');
          let to;
          if (a.to === 'all') to = orderFrom(state, p).slice(1);
          else if (Array.isArray(a.to)) to = orderFrom(state, p).slice(1).filter((q) => a.to.includes(q));
          else to = [a.to];
          need(to.length > 0 && to.every((q) => Number.isInteger(q) && state.players[q] && q !== p), 'Choose who to offer the trade to.');
          need(state.flags.offers < 24, 'That is enough haggling for one turn.');
          offerShape(a.give || {}, a.get || {});
          checkCards(state, p, a.give, null);
          const give = cleanCards(a.give), get = cleanCards(a.get);
          state.flags.offers++;
          const id = ++state.tradeSeq;
          state.trade = { id, from: p, give, get, to, replies: {} };
          log(state, name(state, p) + ' offers ' + listCards(give) + ' for ' + listCards(get)
            + (to.length > 1 ? ' to everyone.' : ' to ' + name(state, to[0]) + '.'), { kind: 'offer', p, to, give, get });
          for (const q of to) state.pending.push({ type: 'trade_response', player: q, from: p, give, get, offer: id, to });
          break;
        }
        case 'end_turn':
          log(state, name(state, p) + ' ends their turn.', { kind: 'end', p });
          pl.dev.push(...pl.devNew);
          pl.devNew = [];
          state.flags = { devPlayed: false, offers: 0, built: false };
          if (state.paired && state.p2 == null) {
            // player 1 is done: the player three on in turn order (four with seven or eight) takes their own action phase (no roll)
            state.p2 = E.second(state);
            state.dice = null;
            log(state, name(state, state.p2) + ' takes the second part of this turn: trade with the supply, build, play a card.', { kind: 'pair', p: state.p2 });
            break;
          }
          state.p2 = null;
          state.cur = orderFrom(state, state.cur)[1 % state.players.length];
          state.turn++;
          state.phase = 'preroll';
          state.dice = null;
          break;
        default:
          fail('Unknown action.');
      }
    },
  };

  E.apply = function (state, action) {
    need(state.phase !== 'over', 'The game is over.');
    need(action && typeof action === 'object', 'No action given.');
    const d = E.decision(state);
    const h = H[d.type];
    if (!h) fail('No decision is waiting.');
    roadDirty = false;
    const nb = state.buildings.reduce((n, b) => n + (b ? 1 : 0), 0);
    h(state, d, action);
    if (state.buildings.reduce((n, b) => n + (b ? 1 : 0), 0) !== nb) roadDirty = true;
    updateRoad(state);
    run(state);
    return state;
  };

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
  /* Every discrete legal action for the waiting decision. Discards are not enumerated (see
   * E.sampleCards), nor are player-to-player offers. */
  E.actions = function (state) {
    const d = E.decision(state);
    const p = d.player;
    const out = [];
    switch (d.type) {
      case 'setup_building':
        for (const v of E.setupSpots(state)) out.push({ t: 'place_building', v });
        break;
      case 'setup_road':
        for (const e of E.setupRoadSpots(state)) out.push({ t: 'place_road', e });
        break;
      case 'preroll':
        out.push({ t: 'roll' });
        for (const c of E.playableCards(state, p)) for (const o of E.playOptions(state, p, c)) out.push(Object.assign({ t: 'play', card: c }, o));
        break;
      case 'move_robber':
        for (const h of E.robberHexes(state)) out.push({ t: 'move_robber', hex: h });
        break;
      case 'steal':
        for (const q of d.options) out.push({ t: 'steal', target: q });
        break;
      case 'free_road':
        for (const e of E.roadSpots(state, p)) out.push({ t: 'place_road', e });
        out.push({ t: 'skip' });
        break;
      case 'trade_response':
        out.push({ t: 'respond', accept: false }, { t: 'respond', accept: true });
        break;
      case 'trade_choose':
        out.push({ t: 'choose_trade', pick: -1 });
        d.options.forEach((o, i) => out.push({ t: 'choose_trade', pick: i }));
        break;
      case 'main': {
        const pl = state.players[p];
        out.push({ t: 'end_turn' });
        if (E.canAfford(state, p, COST.road)) for (const e of E.roadSpots(state, p)) out.push({ t: 'build_road', e });
        if (E.canAfford(state, p, COST.settlement)) for (const v of E.settlementSpots(state, p)) out.push({ t: 'build_settlement', v });
        if (E.canAfford(state, p, COST.city)) for (const v of E.citySpots(state, p)) out.push({ t: 'build_city', v });
        if (E.canAfford(state, p, COST.dev) && state.devDeck.length) out.push({ t: 'buy_dev' });
        if (!(state.strictPhases && state.flags.built)) {
          for (const g of RES) {
            if (pl.hand[g] < E.tradeRatio(state, p, g)) continue;
            for (const r of RES) if (r !== g && state.supply[r] > 0) out.push({ t: 'supply_trade', give: g, get: r });
          }
        }
        for (const c of E.playableCards(state, p)) for (const o of E.playOptions(state, p, c)) out.push(Object.assign({ t: 'play', card: c }, o));
        break;
      }
    }
    return out;
  };

  E.sampleCards = function (hand, count, box) {
    const pool = [];
    for (const k of RES) for (let i = 0; i < (hand[k] || 0); i++) pool.push(k);
    BH.shuffle(box, pool);
    const out = {};
    for (const k of pool.slice(0, count)) out[k] = (out[k] || 0) + 1;
    return out;
  };

  E.randomAction = function (state, box) {
    const d = E.decision(state);
    if (d.type === 'discard') return { t: 'discard', cards: E.sampleCards(state.players[d.player].hand, d.count, box) };
    if (d.type === 'main' && E.canOffer(state, d.player) && BH.randInt(box, 12) === 0) {
      // now and then, a random offer to one player or to everyone
      const pl = state.players[d.player];
      const have = RES.filter((r) => pl.hand[r] > 0);
      if (have.length) {
        const g = have[BH.randInt(box, have.length)];
        const w = RES.filter((r) => r !== g)[BH.randInt(box, 4)];
        const to = BH.randInt(box, 2) ? 'all' : orderFrom(state, d.player)[1 + BH.randInt(box, state.players.length - 1)];
        return { t: 'offer_trade', to, give: { [g]: 1 }, get: { [w]: 1 } };
      }
    }
    const list = E.actions(state);
    return list[BH.randInt(box, list.length)];
  };

  // A game saved, or an online room started, before the bank became the supply, the Longest Road the Longest
  // Route and Year of Plenty Invention:
  // rewrite those names in place. Returns true if anything changed; a current game is left alone.
  function renameCard(list, from, to) {
    let dirty = false;
    if (Array.isArray(list)) for (let i = 0; i < list.length; i++) if (list[i] === from) { list[i] = to; dirty = true; }
    return dirty;
  }
  E.migrate = function (state) {
    if (!state || typeof state !== 'object') return false;
    let dirty = false;
    if (state.paired === undefined) { state.paired = (state.players || []).length >= 5; dirty = true; }
    if (state.p2 === undefined) { state.p2 = null; dirty = true; }
    // saved before seven and eight players: never the huge island
    if (state.huge === undefined) { state.huge = false; dirty = true; }
    if (state.bank && !state.supply) { state.supply = state.bank; delete state.bank; dirty = true; }
    if (Object.prototype.hasOwnProperty.call(state, 'longestRoad')) {
      if (!Object.prototype.hasOwnProperty.call(state, 'longestRoute')) state.longestRoute = state.longestRoad;
      delete state.longestRoad; dirty = true;
    }
    for (const k of ['devDeck']) dirty = renameCard(state[k], 'year_of_plenty', 'invention') || dirty;
    for (const pl of state.players || []) {
      for (const k of ['dev', 'devNew', 'played']) dirty = renameCard(pl[k], 'year_of_plenty', 'invention') || dirty;
    }
    for (const en of state.log || []) {
      if (!en || typeof en !== 'object') continue;
      if (en.card === 'year_of_plenty') { en.card = 'invention'; dirty = true; }
      if (en.kind === 'trade' && en.bank) { en.supply = en.bank; delete en.bank; dirty = true; }
    }
    return dirty;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
