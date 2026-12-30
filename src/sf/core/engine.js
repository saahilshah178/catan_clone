/* Saltwind Isles — rules engine (SF.E).
 *
 * The whole game is one JSON-serialisable `state`. Whoever must act next is described by
 * E.decision(state); they answer with E.apply(state, action), which throws an Error with .rule = true
 * when the action is illegal (use E.tryApply to test first). state.pending is a queue of decisions
 * that interrupt normal play (discards, thief moves, steals, gold picks, free routes, trade replies).
 *
 * Public API
 *   Game:      newGame(opts), decision(state), apply(state, a), tryApply(state, a) -> {ok, error},
 *              actions(state), randomAction(state, box), clone(state, keepLog), viewFor(state, p),
 *              sampleCards(hand, count, box)
 *   Board:     topo(state), isLand(state, h), isSea(state, h), vertexOk(state, v), roadEdgeOk(state, e),
 *              shipEdgeOk(state, e), pirateEdges(state), hexIslands(state), vertexIslands(state, v),
 *              island(state, id), homeIslandIds(state)
 *   Players:   handSize(state, p), pieces(state, p), vp(state, p), vpBreakdown(state, p), canAfford(state, p, cost),
 *              ports(state, p), tradeRatio(state, p, res), pips(state, p), production(state, sum),
 *              routeLength(state, p), knightsPlayed(state, p), discardCount(state, p)
 *   Spots:     setupSpots(state), setupRouteSpots(state) -> {roads, ships}, roadSpots(state, p), shipSpots(state, p),
 *              settlementSpots(state, p), citySpots(state, p), movableShips(state, p),
 *              shipMoveTargets(state, p, fromEdge), robberHexes(state), pirateHexes(state),
 *              robberVictims(state, p, hex), pirateVictims(state, p, hex)
 *   Cards:     playOptions(state, p, card), canPlay(state, p, card), playableCards(state, p)
 *   Misc:      emptyHand(), sumHand(hand), listCards(cards), orderFrom(state, p)
 *   SF.SCENARIOS (scenarios.js) lists {id, name, blurb, target, ...}.
 *
 *   Turns:     second(state) -> the seat of player 2 this turn (-1 without paired turns),
 *              actor(state) -> the seat whose part of the turn it is (state.p2 while set, else state.cur)
 * Decisions (E.decision): setup_building {kind, round}, setup_route {v, round}, preroll, main,
 *   discard {count}, move_thief {reason}, steal {options, via}, gold_pick {count, reason},
 *   free_route {count}, trade_response {from, give, get}, over. During player 2's part `main` carries
 *   `paired: true` and player 2's seat.
 *
 * Five and six players (state.paired): the 5–6 chart of the scenario, 24 of each resource, 34
 * development cards, and paired turns. Player 1 (state.cur) plays a normal turn; when they end it,
 * player 2 (three seats to their left, state.p2) takes an action phase of their own: no roll, supply
 * and port trades only, building, buying, one development card and one ship move. Either can win
 * during their own part; player 2's end_turn passes the turn to the next seat.
 *
 * Seven and eight players (state.huge, with state.paired too): this project's own 7–8 box (no such
 * extension is in print): the scenario's 7–8 chart, 30 of each resource, 43 development cards, and the
 * same paired turns, with player 2 the fourth player to player 1's left.
 */
(function (root) {
  'use strict';
  const SF = root.SF;
  const BH = root.BH;
  const E = (SF.E = {});
  const { RES, LABEL, TERRAIN, COST, LIMITS, DEV } = SF;
  const T = (state) => SF.topo(state.grid);

  // ---------------------------------------------------------------- helpers
  const emptyHand = () => ({ wood: 0, brick: 0, wool: 0, wheat: 0, ore: 0 });
  const sumHand = (h) => { let n = h.hidden || 0; for (const k of RES) n += h[k] || 0; return n; };
  const fail = (msg) => { const e = new Error(msg); e.rule = true; throw e; };
  const need = (cond, msg) => { if (!cond) fail(msg); };
  const name = (state, p) => state.players[p].name;
  const low = (r) => LABEL[r].toLowerCase();
  const listCards = (cards) => RES.filter((k) => cards[k]).map((k) => cards[k] + ' ' + low(k)).join(', ');
  const hot = (n) => n === 6 || n === 8;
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
    if (BH.Recap) BH.Recap.note(E, state, entry); // the running tally behind the recap at the end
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
    const defs = opts.players || [
      { name: 'You', color: 'crimson', bot: null },
      { name: 'Wren', color: 'azure', bot: 'medium' },
      { name: 'Osric', color: 'ivory', bot: 'medium' },
      { name: 'Maud', color: 'violet', bot: 'medium' },
    ];
    // 5 or 6 players: the 5–6 chart, the bigger supply and deck, and paired turns; 7 or 8: the 7–8 chart and box
    const box = SF.boxFor(defs.length);
    const sc = SF.scenarioFor(opts.scenario, defs.length);
    const state = {
      version: 1, game: 'seafarers', seed, rng: seed,
      artSeed: (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) % 9973,
      scenario: sc.id, target: opts.target || sc.target, islandBonus: sc.islandBonus, setupRule: sc.setup,
      layout: null, grid: null, hexes: null, islands: null, fog: null, ports: null,
      buildings: null, roads: null, ships: null, shipsNew: [], shipMoved: false,
      robber: -1, pirate: -1, devDeck: [], players: [],
      largestArmy: null, longestRoute: null, routeLen: [],
      supply: Object.assign({}, box.supply),
      phase: 'setup', setup: null, cur: 0, first: 0, turn: 0, paired: box.big, huge: box.huge, p2: null,
      dice: null, rolls: new Array(13).fill(0), flags: { devPlayed: false, offers: 0 },
      pending: [], winner: null, lastTrade: null, log: [], seq: 0,
    };
    const board = SF.generateBoard(state, sc.id, Object.assign({}, opts.board || {}, { players: defs.length }));
    state.layout = board.layout;
    state.grid = board.grid;
    state.hexes = board.hexes;
    state.islands = board.islands;
    state.fog = board.fog;
    state.ports = board.ports;
    state.robber = board.robber;
    state.pirate = board.pirate;
    const topo = T(state);
    state.buildings = new Array(topo.verts.length).fill(null);
    state.roads = new Array(topo.edges.length).fill(null);
    state.ships = new Array(topo.edges.length).fill(null);
    defs.forEach((d, i) => {
      state.players.push({
        id: i, name: d.name, color: d.color, bot: d.bot || null,
        hand: emptyHand(), dev: [], devNew: [], vpCards: 0, knights: 0, played: [],
        homeIslands: [], bonusIslands: [],
      });
    });
    state.devDeck = BH.shuffle(state, SF.devDeckList(defs.length));
    state.first = opts.first == null ? BH.randInt(state, state.players.length) : opts.first;
    state.cur = state.first;
    const order = orderFrom(state, state.first);
    state.setup = { order: order.concat(order.slice().reverse()), i: 0, stage: 'building', v: null };
    state.routeLen = state.players.map(() => 0);
    log(state, 'A new chart is unrolled: ' + sc.name + '. First to ' + state.target + ' points wins. '
      + name(state, state.first) + ' settles first.', { kind: 'info' });
    if (state.paired) {
      log(state, 'With ' + defs.length + ' players every turn is shared: after the player whose turn it is, the player '
        + (state.huge ? 'fourth' : 'third') + ' to '
        + 'their left takes a second part to build and trade with the supply (no dice, no trades with other players).', { kind: 'info' });
    }
    return state;
  };

  /* Paired turns (5 to 8 players). state.cur is player 1 for the whole turn; player 2, the third player to
   * their left (the fourth with seven or eight, so the pair still sits about half the table apart), takes a
   * second part after player 1 ends theirs: no roll, trades with the supply only, but building, buying,
   * one development card and one ship move by the usual rules. state.p2 is player 2's seat while that part
   * is under way, otherwise null. */
  E.second = (state) => (state.paired ? (state.cur + (state.huge ? 4 : 3)) % state.players.length : -1);
  E.actor = (state) => (state.p2 != null ? state.p2 : state.cur);

  E.clone = function (state, keepLog) {
    const l = state.log, tally = state.tally;
    state.log = null;
    if (!keepLog) state.tally = null; // a trial copy keeps no recap tally either
    const c = JSON.parse(JSON.stringify(state));
    state.log = l;
    if (!keepLog) { if (tally === undefined) delete state.tally; else state.tally = tally; }
    c.log = keepLog ? l.slice() : null;
    return c;
  };

  /* What player p may know: rival hands become a hidden count, rival development cards (and their
   * victory point cards) become '?', and the dice generator, deck order and fog contents are removed.
   * Pass -1 for an onlooker. Queries and E.decision still work on the copy. Once the game is over the
   * victory point cards are turned face up, so everyone's final score adds up. */
  E.viewFor = function (state, p) {
    const l = state.log;
    state.log = null;
    const v = JSON.parse(JSON.stringify(state));
    state.log = l;
    delete v.rng;
    delete v.seed;
    if (state.phase !== 'over') delete v.tally; // the recap tally counts hidden points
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
    if (v.fog) v.fog = { bag: v.fog.bag.map(() => '?'), nums: v.fog.nums.map(() => '?') };
    v.log = (l || []).slice(-160).map((en) => {
      const o = Object.assign({}, en);
      if (o.secret) { if (o.secret[p]) { o.text = o.secret[p]; o.priv = true; } delete o.secret; }
      return o;
    });
    return v;
  };

  // ---------------------------------------------------------------- board queries
  E.topo = T;
  E.isLand = (state, h) => { const x = state.hexes[h]; return !!x && !x.hidden && x.terrain !== 'sea'; };
  E.isSea = (state, h) => { const x = state.hexes[h]; return !!x && (x.hidden || x.terrain === 'sea'); };
  E.vertexOk = (state, v) => T(state).verts[v].hexes.some((h) => E.isLand(state, h));
  E.roadEdgeOk = (state, e) => T(state).edges[e].hexes.some((h) => E.isLand(state, h));
  E.shipEdgeOk = (state, e) => T(state).edges[e].hexes.some((h) => E.isSea(state, h));
  E.pirateEdges = (state) => (state.pirate >= 0 ? T(state).hexes[state.pirate].e : []);
  E.hexIslands = (state) => state.hexes.map((h) => h.island);
  E.island = (state, id) => state.islands.find((I) => I.id === id) || null;
  E.homeIslandIds = (state) => state.islands.filter((I) => I.home).map((I) => I.id);
  E.vertexIslands = function (state, v) {
    const out = [];
    for (const h of T(state).verts[v].hexes) {
      const id = state.hexes[h].island;
      if (id >= 0 && E.isLand(state, h) && !out.includes(id)) out.push(id);
    }
    return out;
  };
  const onPirate = (state, e) => state.pirate >= 0 && T(state).edges[e].hexes.includes(state.pirate);

  // ---------------------------------------------------------------- player queries
  E.handSize = (state, p) => sumHand(state.players[p].hand);
  E.discardCount = (state, p) => { const h = E.handSize(state, p); return h > 7 ? Math.floor(h / 2) : 0; };
  E.knightsPlayed = (state, p) => state.players[p].knights;

  E.pieces = function (state, p) {
    let roads = 0, ships = 0, settlements = 0, cities = 0;
    for (const r of state.roads) if (r === p) roads++;
    for (const s of state.ships) if (s === p) ships++;
    for (const b of state.buildings) {
      if (!b || b.p !== p) continue;
      if (b.type === 'city') cities++; else settlements++;
    }
    return {
      roads: LIMITS.roads - roads, ships: LIMITS.ships - ships,
      settlements: LIMITS.settlements - settlements, cities: LIMITS.cities - cities,
    };
  };

  E.vpBreakdown = function (state, p) {
    const out = { settlements: 0, cities: 0, vpCards: 0, army: 0, route: 0, islands: 0, total: 0 };
    for (const b of state.buildings) {
      if (!b || b.p !== p) continue;
      if (b.type === 'city') out.cities += 2; else out.settlements += 1;
    }
    const pl = state.players[p];
    out.vpCards = pl.vpCards;
    if (state.largestArmy === p) out.army = SF.AWARD_VP;
    if (state.longestRoute === p) out.route = SF.AWARD_VP;
    out.islands = pl.bonusIslands.length * state.islandBonus;
    out.total = out.settlements + out.cities + out.vpCards + out.army + out.route + out.islands;
    return out;
  };
  E.vp = (state, p) => E.vpBreakdown(state, p).total;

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

  /* Raw yield of a dice sum, before any supply shortage: {gains:[hand per player], gold:[picks per player]}. */
  E.production = function (state, sum) {
    const topo = T(state);
    const gains = state.players.map(() => emptyHand());
    const gold = state.players.map(() => 0);
    state.hexes.forEach((hx, h) => {
      if (hx.num !== sum || hx.hidden || state.robber === h) return;
      const res = TERRAIN[hx.terrain].res;
      if (!res) return;
      for (const v of topo.hexes[h].v) {
        const b = state.buildings[v];
        if (!b) continue;
        const n = b.type === 'city' ? 2 : 1;
        if (res === 'gold') gold[b.p] += n; else gains[b.p][res] += n;
      }
    });
    return { gains, gold };
  };

  /* Expected pips per resource (and gold) for player p's buildings, ignoring the robber. */
  E.pips = function (state, p) {
    const topo = T(state);
    const out = { wood: 0, brick: 0, wool: 0, wheat: 0, ore: 0, gold: 0 };
    state.buildings.forEach((b, v) => {
      if (!b || b.p !== p) return;
      const m = b.type === 'city' ? 2 : 1;
      for (const h of topo.verts[v].hexes) {
        const hx = state.hexes[h];
        if (hx.hidden || !hx.num) continue;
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

  /* A road (or ship) on e connects for p if, at one of its ends, p owns the building, or no rival
   * building stands there and another of p's roads (ships) meets it. Roads and ships only join at
   * p's own buildings. */
  function edgeConnected(state, p, e, arr) {
    const topo = T(state);
    const ed = topo.edges[e];
    for (const v of [ed.a, ed.b]) {
      if (ownAt(state, v, p)) return true;
      if (rivalAt(state, v, p)) continue;
      if (topo.verts[v].edges.some((x) => x !== e && arr[x] === p)) return true;
    }
    return false;
  }
  const freeEdge = (state, e) => state.roads[e] == null && state.ships[e] == null;
  const touchesOwnRoute = (state, v, p) => T(state).verts[v].edges.some((e) => state.roads[e] === p || state.ships[e] === p);

  E.roadSpots = function (state, p) {
    if (E.pieces(state, p).roads <= 0) return [];
    const out = [];
    for (const e of T(state).edges) {
      if (!freeEdge(state, e.id) || !E.roadEdgeOk(state, e.id)) continue;
      if (edgeConnected(state, p, e.id, state.roads)) out.push(e.id);
    }
    return out;
  };

  function shipSpotsRaw(state, p) {
    const out = [];
    for (const e of T(state).edges) {
      if (!freeEdge(state, e.id) || !E.shipEdgeOk(state, e.id) || onPirate(state, e.id)) continue;
      if (edgeConnected(state, p, e.id, state.ships)) out.push(e.id);
    }
    return out;
  }
  E.shipSpots = function (state, p) {
    if (E.pieces(state, p).ships <= 0) return [];
    return shipSpotsRaw(state, p);
  };

  function setupPlayer(state) {
    return state.phase === 'setup' ? state.setup.order[state.setup.i] : null;
  }
  E.setupSpots = function (state) {
    const topo = T(state);
    const home = new Set(E.homeIslandIds(state));
    const out = [];
    for (const v of topo.verts) {
      if (!E.vertexOk(state, v.id) || !distanceOk(state, v.id)) continue;
      if (state.setupRule === 'home' && !E.vertexIslands(state, v.id).some((id) => home.has(id))) continue;
      out.push(v.id);
    }
    return out;
  };
  E.setupRouteSpots = function (state) {
    const out = { roads: [], ships: [] };
    if (state.phase !== 'setup' || state.setup.stage !== 'route') return out;
    const v = state.setup.v;
    for (const e of T(state).verts[v].edges) {
      if (!freeEdge(state, e)) continue;
      if (E.roadEdgeOk(state, e)) out.roads.push(e);
      if (E.shipEdgeOk(state, e) && !onPirate(state, e)) out.ships.push(e);
    }
    return out;
  };

  E.settlementSpots = function (state, p) {
    if (E.pieces(state, p).settlements <= 0) return [];
    const out = [];
    for (const v of T(state).verts) {
      if (!E.vertexOk(state, v.id) || !distanceOk(state, v.id)) continue;
      if (touchesOwnRoute(state, v.id, p)) out.push(v.id);
    }
    return out;
  };

  E.citySpots = function (state, p) {
    if (E.pieces(state, p).cities <= 0) return [];
    const out = [];
    state.buildings.forEach((b, v) => { if (b && b.p === p && b.type === 'settlement') out.push(v); });
    return out;
  };

  /* Ships p may move this turn: own, not built or moved this turn, not beside the pirate, and with an
   * open end (an end with no own building and no other own ship). */
  E.movableShips = function (state, p) {
    if (state.phase !== 'main' || state.shipMoved || p !== E.actor(state)) return [];
    const topo = T(state);
    const out = [];
    state.ships.forEach((o, e) => {
      if (o !== p || state.shipsNew.includes(e) || onPirate(state, e)) return;
      const ed = topo.edges[e];
      const open = [ed.a, ed.b].some((v) => !ownAt(state, v, p) && !topo.verts[v].edges.some((x) => x !== e && state.ships[x] === p));
      if (open) out.push(e);
    });
    return out;
  };
  E.shipMoveTargets = function (state, p, from) {
    if (state.ships[from] !== p) return [];
    state.ships[from] = null;
    let out;
    try { out = shipSpotsRaw(state, p).filter((e) => e !== from); } finally { state.ships[from] = p; }
    return out;
  };

  E.robberHexes = function (state) {
    const out = [];
    state.hexes.forEach((x, h) => { if (h !== state.robber && E.isLand(state, h)) out.push(h); });
    return out;
  };
  E.pirateHexes = function (state) {
    const out = [];
    state.hexes.forEach((x, h) => { if (h !== state.pirate && !x.hidden && x.terrain === 'sea') out.push(h); });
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
  E.pirateVictims = function (state, p, hex) {
    const set = new Set();
    for (const e of T(state).hexes[hex].e) {
      const o = state.ships[e];
      if (o != null && o !== p && E.handSize(state, o) > 0) set.add(o);
    }
    return Array.from(set).sort((a, b) => a - b);
  };

  // ---------------------------------------------------------------- longest route
  /* Longest chain of p's roads and ships. A rival building cuts it; a road and a ship only chain
   * through a vertex holding p's own building. */
  E.routeLength = function (state, p) {
    const topo = T(state);
    const roads = state.roads, ships = state.ships, bld = state.buildings;
    const used = new Uint8Array(topo.edges.length);
    const walk = (v, via, start) => {
      const b = bld[v];
      if (!start && b && b.p !== p) return 0;
      const own = !!(b && b.p === p);
      let m = 0;
      const es = topo.verts[v].edges;
      for (let i = 0; i < es.length; i++) {
        const e = es[i];
        if (used[e]) continue;
        const kind = roads[e] === p ? 1 : ships[e] === p ? 2 : 0;
        if (!kind || (via && kind !== via && !own)) continue;
        used[e] = 1;
        const ed = topo.edges[e];
        const l = 1 + walk(ed.a === v ? ed.b : ed.a, kind, false);
        used[e] = 0;
        if (l > m) m = l;
      }
      return m;
    };
    // A longest chain can always be made to start at a vertex where the line forks, ends, changes
    // between road and ship, or meets a building; a ring with none of those gets one start of its own.
    const starts = [];
    const isStart = new Uint8Array(topo.verts.length);
    const touched = [];
    for (const v of topo.verts) {
      let n = 0, kinds = 0;
      for (const e of v.edges) {
        if (roads[e] === p) { n++; kinds |= 1; } else if (ships[e] === p) { n++; kinds |= 2; }
      }
      if (!n) continue;
      touched.push(v.id);
      if (n !== 2 || kinds === 3 || bld[v.id]) { starts.push(v.id); isStart[v.id] = 1; }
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
            if (roads[e] !== p && ships[e] !== p) continue;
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
      const l = walk(v, 0, true);
      if (l > best) best = l;
    }
    return best;
  };

  let routeDirty = true;
  function updateRoute(state) {
    if (!routeDirty && state.routeLen.length === state.players.length) return;
    routeDirty = false;
    const lens = state.players.map((pl) => E.routeLength(state, pl.id));
    state.routeLen = lens;
    const holder = state.longestRoute;
    const max = Math.max.apply(null, lens);
    if (max < SF.ROUTE_MIN) {
      if (holder != null) log(state, name(state, holder) + ' no longer has the Longest Route.', { kind: 'award', p: holder });
      state.longestRoute = null;
      return;
    }
    if (holder != null && lens[holder] === max) return;
    const leaders = state.players.filter((pl) => lens[pl.id] === max).map((pl) => pl.id);
    if (leaders.length === 1) {
      state.longestRoute = leaders[0];
      log(state, name(state, leaders[0]) + ' now holds the Longest Route (' + max + ' roads and ships, 2 points)'
        + (holder != null ? ', taking it from ' + name(state, holder) : '') + '.', { kind: 'award', p: leaders[0] });
    } else if (holder != null) {
      log(state, name(state, holder) + ' loses the Longest Route. It is tied, so nobody holds it.', { kind: 'award', p: holder });
      state.longestRoute = null;
    }
  }

  function updateArmy(state, p) {
    const k = state.players[p].knights;
    const holder = state.largestArmy;
    if (holder === p || k < SF.ARMY_MIN) return;
    if (holder == null || k > state.players[holder].knights) {
      state.largestArmy = p;
      log(state, name(state, p) + ' now commands the Largest Army (' + k + ' knights, 2 points)'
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
  function checkCards(state, p, cards, count, limit) {
    need(cards && typeof cards === 'object', 'Choose some cards.');
    let n = 0;
    for (const k in cards) {
      need(RES.includes(k), 'Unknown card type.');
      need(Number.isInteger(cards[k]) && cards[k] >= 0, 'Bad card count.');
      if (limit) need(limit[k] >= cards[k], 'The supply does not have that many ' + low(k) + '.');
      else need(state.players[p].hand[k] >= cards[k], 'You do not hold those cards.');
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

  // ---------------------------------------------------------------- islands and fog
  function recomputeIslands(state) {
    const topo = T(state);
    const res = SF.findIslands(topo, state.hexes.map((h) => h.terrain), state.hexes.map((h) => h.hidden));
    const oldHome = {};
    for (const I of state.islands) oldHome[I.id] = I.home;
    let next = state.islands.reduce((m, I) => Math.max(m, I.id + 1), 0);
    const remap = {};
    const islands = [];
    for (const comp of res.islands) {
      const olds = [];
      for (const h of comp.hexes) {
        const o = state.hexes[h].island;
        if (o >= 0 && !olds.includes(o)) olds.push(o);
      }
      olds.sort((a, b) => a - b);
      const id = olds.length ? olds[0] : next++;
      for (const o of olds) remap[o] = id;
      islands.push({ id, hexes: comp.hexes, home: olds.some((o) => oldHome[o]) });
      for (const h of comp.hexes) state.hexes[h].island = id;
    }
    islands.sort((a, b) => a.id - b.id);
    state.islands = islands;
    for (const pl of state.players) {
      pl.homeIslands = Array.from(new Set(pl.homeIslands.map((i) => (remap[i] != null ? remap[i] : i))));
      // bonus entries keep their count even if two bonus islands grow together
      pl.bonusIslands = pl.bonusIslands.map((i) => (remap[i] != null ? remap[i] : i));
    }
  }

  function reveal(state, p, h) {
    const x = state.hexes[h];
    const t = state.fog && state.fog.bag.length ? state.fog.bag.shift() : 'sea';
    x.hidden = false;
    x.terrain = t;
    x.num = 0;
    if (t !== 'sea' && t !== 'desert' && state.fog && state.fog.nums.length) {
      let i = 0;
      if (t === 'gold') { i = state.fog.nums.findIndex((n) => !hot(n)); if (i < 0) i = 0; }
      x.num = state.fog.nums.splice(i, 1)[0];
    }
    recomputeIslands(state);
    if (t === 'sea') {
      log(state, name(state, p) + ' pushes into the mist and finds only open sea.', { kind: 'discover', p, hex: h });
      return;
    }
    log(state, name(state, p) + ' discovers ' + (t === 'gold' ? 'a gold field' : 'new ' + TERRAIN[t].name.toLowerCase())
      + (x.num ? ' (' + x.num + ')' : '') + ' in the mist.', { kind: 'discover', p, hex: h });
    const res = TERRAIN[t].res;
    if (res === 'gold') {
      state.pending.unshift({ type: 'gold_pick', player: p, count: 1, reason: 'discovery' });
    } else if (res) {
      if (gain(state, p, res, 1)) log(state, name(state, p) + ' takes 1 ' + low(res) + ' as a finder\'s reward.', { kind: 'gain', p, cards: { [res]: 1 } });
    }
  }

  // place a road or ship and reveal any fog hex touching either end of it
  function placeRoute(state, p, e, kind) {
    routeDirty = true;
    if (kind === 'road') state.roads[e] = p; else state.ships[e] = p;
    const topo = T(state);
    const ed = topo.edges[e];
    const hs = [];
    for (const v of [ed.a, ed.b]) for (const h of topo.verts[v].hexes) if (state.hexes[h].hidden && !hs.includes(h)) hs.push(h);
    hs.sort((a, b) => a - b);
    for (const h of hs) reveal(state, p, h);
  }

  function islandBonus(state, p, v) {
    const pl = state.players[p];
    for (const id of E.vertexIslands(state, v)) {
      if (pl.homeIslands.includes(id) || pl.bonusIslands.includes(id)) continue;
      pl.bonusIslands.push(id);
      log(state, name(state, p) + ' is the first of their people to settle this island: +' + state.islandBonus + ' points.', { kind: 'bonus', p, v, island: id });
    }
  }

  // ---------------------------------------------------------------- engine loop
  // only the player whose turn (or, with paired turns, whose part of it) it is can win
  function checkWin(state) {
    if (state.phase === 'setup' || state.phase === 'over') return;
    const p = E.actor(state);
    const vp = E.vp(state, p);
    if (vp >= state.target) {
      state.phase = 'over';
      state.winner = p;
      state.pending = [];
      log(state, name(state, p) + ' wins with ' + vp + ' victory points!', { kind: 'win', p });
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
      case 'gold_pick': {
        const have = RES.reduce((s, r) => s + state.supply[r], 0);
        if (d.count > have) d.count = have;
        if (d.count <= 0) {
          state.pending.shift();
          log(state, 'The supply is empty, so ' + name(state, d.player) + ' gets nothing from the gold.', { kind: 'info', p: d.player });
          return true;
        }
        return false;
      }
      case 'steal':
        d.options = d.options.filter((q) => E.handSize(state, q) > 0);
        if (!d.options.length) { state.pending.shift(); return true; }
        return false;
      case 'free_route':
        if (!E.roadSpots(state, d.player).length && !E.shipSpots(state, d.player).length) { state.pending.shift(); return true; }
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
      const n = state.players.length;
      const round = s.i < n ? 1 : 2;
      if (s.stage === 'building') return { type: 'setup_building', player: s.order[s.i], kind: 'settlement', round };
      return { type: 'setup_route', player: s.order[s.i], v: s.v, round };
    }
    if (state.phase === 'preroll') return { type: 'preroll', player: state.cur };
    if (state.p2 != null) return { type: 'main', player: state.p2, paired: true };
    return { type: 'main', player: state.cur };
  };

  // ---------------------------------------------------------------- dice
  function rollDice(state, fixed) {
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
      state.pending.push({ type: 'move_thief', player: state.cur, reason: 'seven' });
      return;
    }
    const { gains, gold } = E.production(state, sum);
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
    for (const p of orderFrom(state, state.cur)) {
      if (gold[p]) {
        state.pending.push({ type: 'gold_pick', player: p, count: gold[p], reason: 'production' });
        any = true;
      }
    }
    if (!any) log(state, 'Nobody produces anything.', { kind: 'info' });
  }

  // ---------------------------------------------------------------- thief
  function moveThief(state, p, a) {
    let victims, via;
    if (a.t === 'move_robber') {
      need(E.robberHexes(state).includes(a.hex), 'The robber must move to a different land hex.');
      state.robber = a.hex;
      via = 'robber';
      log(state, name(state, p) + ' sends the robber to the ' + hexWord(state, a.hex) + '.', { kind: 'robber', p, hex: a.hex });
      victims = E.robberVictims(state, p, a.hex);
    } else if (a.t === 'move_pirate') {
      need(E.pirateHexes(state).includes(a.hex), 'The pirate must move to a different open sea hex.');
      state.pirate = a.hex;
      via = 'pirate';
      log(state, name(state, p) + ' sends the pirate ship to new waters.', { kind: 'pirate', p, hex: a.hex });
      victims = E.pirateVictims(state, p, a.hex);
    } else {
      fail('Move the robber or the pirate.');
    }
    if (victims.length === 1) stealRandom(state, victims[0], p);
    else if (victims.length > 1) state.pending.unshift({ type: 'steal', player: p, options: victims, via });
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
      case 'road_building':
        return E.roadSpots(state, p).length || E.shipSpots(state, p).length ? [{}] : [];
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
    need(card !== 'victory_point', 'Victory point cards count automatically; they are never played.');
    need(!state.flags.devPlayed, 'You have already played a development card this turn.');
    const idx = pl.dev.indexOf(card);
    need(idx >= 0, pl.devNew.includes(card) ? 'A card cannot be played on the turn it was bought.' : 'You do not hold that card.');
    switch (card) {
      case 'knight':
        break;
      case 'road_building':
        need(E.roadSpots(state, p).length || E.shipSpots(state, p).length, 'There is nowhere to place a free road or ship.');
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
        state.pending.unshift({ type: 'move_thief', player: p, reason: 'knight' });
        break;
      case 'road_building':
        state.pending.unshift({ type: 'free_route', player: p, count: 2 });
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
        for (const q of orderFrom(state, p).slice(1)) n += from[q] = transfer(state, q, p, a.res, state.players[q].hand[a.res]);
        log(state, name(state, p) + ' claims every ' + low(a.res) + ' in the other players\' hands: ' + n + ' in all.', { kind: 'steal', p, res: a.res, total: n, from });
        break;
      }
    }
  }

  // ---------------------------------------------------------------- action handlers
  const H = {
    setup_building(state, d, a) {
      need(a.t === 'place_building', 'Place your settlement.');
      need(Number.isInteger(a.v) && E.setupSpots(state).includes(a.v),
        state.setupRule === 'home' ? 'Opening settlements go on the home island, two edges from any other building.' : 'That spot is too close to another building or not on land.');
      const p = d.player;
      const pl = state.players[p];
      state.buildings[a.v] = { p, type: 'settlement' };
      for (const id of E.vertexIslands(state, a.v)) if (!pl.homeIslands.includes(id)) pl.homeIslands.push(id);
      state.setup.v = a.v;
      state.setup.stage = 'route';
      log(state, name(state, p) + ' founds a settlement.', { kind: 'build', p, v: a.v, piece: 'settlement' });
      if (d.round === 2) {
        const g = emptyHand();
        let gold = 0;
        for (const h of T(state).verts[a.v].hexes) {
          const hx = state.hexes[h];
          if (hx.hidden) continue;
          const r = TERRAIN[hx.terrain].res;
          if (r === 'gold') gold++;
          else if (r) g[r] += gain(state, p, r, 1);
        }
        if (sumHand(g)) log(state, name(state, p) + ' starts with ' + listCards(g) + '.', { kind: 'gain', p, cards: g });
        if (gold) state.pending.push({ type: 'gold_pick', player: p, count: gold, reason: 'setup' });
      }
    },
    setup_route(state, d, a) {
      const spots = E.setupRouteSpots(state);
      let kind;
      if (a.t === 'place_road') { need(spots.roads.includes(a.e), 'The road must touch your new settlement and run along land.'); kind = 'road'; }
      else if (a.t === 'place_ship') { need(spots.ships.includes(a.e), 'The ship must touch your new settlement, lie on water and keep clear of the pirate.'); kind = 'ship'; }
      else fail('Place a road or a ship beside your new settlement.');
      const s = state.setup;
      s.i++;
      s.stage = 'building';
      s.v = null;
      if (s.i >= s.order.length) {
        state.phase = 'preroll';
        state.cur = state.first;
        state.turn = 1;
      }
      placeRoute(state, d.player, a.e, kind);
      log(state, name(state, d.player) + (kind === 'road' ? ' lays a road.' : ' launches a ship.'), { kind: 'build', p: d.player, e: a.e, piece: kind });
      if (state.phase === 'preroll') log(state, 'Everyone has settled. ' + name(state, state.cur) + ' takes the first turn.', { kind: 'info' });
    },
    preroll(state, d, a) {
      if (a.t === 'roll') return rollDice(state, null);
      if (a.t === 'play') return playCard(state, d.player, a);
      fail('Roll the dice first.');
    },
    discard(state, d, a) {
      need(a.t === 'discard', 'Discard ' + plural(d.count, 'card') + '.');
      checkCards(state, d.player, a.cards, d.count);
      for (const k in a.cards) { state.players[d.player].hand[k] -= a.cards[k]; state.supply[k] += a.cards[k]; }
      state.pending.shift();
      log(state, name(state, d.player) + ' discards ' + plural(d.count, 'card') + '.', { kind: 'discard', p: d.player, cards: a.cards });
    },
    move_thief(state, d, a) {
      need(a.t === 'move_robber' || a.t === 'move_pirate', 'Move the robber or the pirate.');
      need(Number.isInteger(a.hex), 'Pick a hex.');
      // validate before touching the queue so an illegal move leaves everything as it was
      if (a.t === 'move_robber') need(E.robberHexes(state).includes(a.hex), 'The robber must move to a different land hex.');
      else need(E.pirateHexes(state).includes(a.hex), 'The pirate must move to a different open sea hex.');
      state.pending.shift();
      moveThief(state, d.player, a);
    },
    steal(state, d, a) {
      need(a.t === 'steal' && d.options.includes(a.target), 'Choose who to rob.');
      state.pending.shift();
      stealRandom(state, a.target, d.player);
    },
    gold_pick(state, d, a) {
      need(a.t === 'gold', 'Choose ' + plural(d.count, 'resource') + ' from the supply.');
      checkCards(state, d.player, a.cards, d.count, state.supply);
      state.pending.shift();
      const g = emptyHand();
      for (const k in a.cards) g[k] += gain(state, d.player, k, a.cards[k]);
      const why = d.reason === 'discovery' ? ' for finding gold' : d.reason === 'setup' ? ' from the gold field beside their settlement' : ' from the gold field';
      log(state, name(state, d.player) + ' takes ' + listCards(g) + why + '.', { kind: 'gain', p: d.player, cards: g, gold: true });
    },
    free_route(state, d, a) {
      if (a.t === 'skip') { state.pending.shift(); return; }
      let kind;
      if (a.t === 'place_road') { need(E.roadSpots(state, d.player).includes(a.e), 'Choose a connected land edge for the free road.'); kind = 'road'; }
      else if (a.t === 'place_ship') { need(E.shipSpots(state, d.player).includes(a.e), 'Choose a connected water edge for the free ship.'); kind = 'ship'; }
      else fail('Place a free road or ship, or skip.');
      d.count--;
      if (d.count <= 0) state.pending.shift();
      if (kind === 'ship') state.shipsNew.push(a.e);
      log(state, name(state, d.player) + (kind === 'road' ? ' lays a free road.' : ' launches a free ship.'), { kind: 'build', p: d.player, e: a.e, piece: kind });
      placeRoute(state, d.player, a.e, kind);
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
        log(state, name(state, to) + ' declines ' + name(state, from) + '\'s offer (' + listCards(d.give) + ' for ' + listCards(d.get) + ').', { kind: 'trade', p: from, q: to, accepted: false });
      }
      state.lastTrade = { from, to, accepted: ok, n: state.seq };
    },
    main(state, d, a) {
      const p = d.player;
      const pl = state.players[p];
      switch (a.t) {
        case 'build_road':
          need(E.pieces(state, p).roads > 0, 'You have no roads left.');
          need(E.roadSpots(state, p).includes(a.e), 'Roads run along land and must join your own road or building.');
          pay(state, p, COST.road);
          log(state, name(state, p) + ' builds a road.', { kind: 'build', p, e: a.e, piece: 'road' });
          placeRoute(state, p, a.e, 'road');
          break;
        case 'build_ship':
          need(E.pieces(state, p).ships > 0, 'You have no ships left.');
          need(E.shipSpots(state, p).includes(a.e), 'Ships sail on water edges away from the pirate, and must join your own ship or a coastal building.');
          pay(state, p, COST.ship);
          state.shipsNew.push(a.e);
          log(state, name(state, p) + ' builds a ship.', { kind: 'build', p, e: a.e, piece: 'ship' });
          placeRoute(state, p, a.e, 'ship');
          break;
        case 'build_settlement':
          need(E.pieces(state, p).settlements > 0, 'You have no settlements left.');
          need(E.settlementSpots(state, p).includes(a.v), 'Settlements need an empty land corner on your road or ship line, two edges from any building.');
          pay(state, p, COST.settlement);
          state.buildings[a.v] = { p, type: 'settlement' };
          log(state, name(state, p) + ' founds a settlement.', { kind: 'build', p, v: a.v, piece: 'settlement' });
          islandBonus(state, p, a.v);
          break;
        case 'build_city':
          need(E.pieces(state, p).cities > 0, 'You have no cities left.');
          need(E.citySpots(state, p).includes(a.v), 'Pick one of your settlements to raise into a city.');
          pay(state, p, COST.city);
          state.buildings[a.v] = { p, type: 'city' };
          log(state, name(state, p) + ' raises a city.', { kind: 'build', p, v: a.v, piece: 'city' });
          break;
        case 'buy_dev': {
          need(state.devDeck.length > 0, 'The development deck is empty.');
          pay(state, p, COST.dev);
          const id = state.devDeck.shift();
          const sec = {};
          sec[p] = name(state, p) + ' buys a development card: ' + DEV[id].name + '.';
          if (id === 'victory_point') pl.vpCards++;
          else pl.devNew.push(id);
          log(state, name(state, p) + ' buys a development card.', { kind: 'dev', p, secret: sec });
          break;
        }
        case 'play':
          playCard(state, p, a);
          break;
        case 'move_ship': {
          need(!state.shipMoved, 'You may move only one ship per turn.');
          need(E.movableShips(state, p).includes(a.from), 'That ship cannot move: it must be yours, not built this turn, clear of the pirate, and at an open end of its line.');
          need(E.shipMoveTargets(state, p, a.from).includes(a.to), 'A moved ship must go to another water edge joined to your ships or a coastal building, away from the pirate.');
          state.ships[a.from] = null;
          routeDirty = true;
          state.shipMoved = true;
          state.shipsNew.push(a.to);
          log(state, name(state, p) + ' sails a ship to a new position.', { kind: 'build', p, e: a.to, from: a.from, piece: 'ship', moved: true });
          placeRoute(state, p, a.to, 'ship');
          break;
        }
        case 'supply_trade': {
          need(RES.includes(a.give) && RES.includes(a.get) && a.give !== a.get, 'Choose what to give and what to take.');
          const ratio = E.tradeRatio(state, p, a.give);
          need(pl.hand[a.give] >= ratio, 'You need ' + ratio + ' ' + low(a.give) + ' for that trade.');
          need(state.supply[a.get] > 0, 'The supply has no ' + low(a.get) + ' left.');
          pl.hand[a.give] -= ratio;
          state.supply[a.give] += ratio;
          gain(state, p, a.get, 1);
          log(state, name(state, p) + ' trades ' + ratio + ' ' + low(a.give) + ' to the supply for 1 ' + low(a.get) + '.', { kind: 'trade', p, paid: ratio });
          break;
        }
        case 'offer_trade': {
          need(state.p2 == null, 'As the second player of a turn you may trade only with the supply, not with other players.');
          need(Number.isInteger(a.to) && state.players[a.to] && a.to !== p, 'Choose a player to trade with.');
          need(state.flags.offers < 24, 'That is enough haggling for one turn.');
          const give = a.give || {}, get = a.get || {};
          const g = checkCards(state, p, give, null);
          let w = 0;
          for (const k in get) {
            need(RES.includes(k) && Number.isInteger(get[k]) && get[k] >= 0, 'Bad card count.');
            need(!(get[k] > 0 && give[k] > 0), 'You cannot trade a card for the same kind of card.');
            w += get[k];
          }
          need(g > 0 && w > 0, 'Both sides must hand something over.');
          state.flags.offers++;
          const clean = (o) => { const r = {}; for (const k of RES) if (o[k] > 0) r[k] = o[k]; return r; };
          state.pending.push({ type: 'trade_response', player: a.to, from: p, give: clean(give), get: clean(get) });
          break;
        }
        case 'end_turn':
          log(state, name(state, p) + (state.p2 != null ? ' ends their part of the turn.' : ' ends their turn.'), { kind: 'end', p });
          // what was bought or built in this part becomes ordinary at its end (a card bought now can be
          // played in the player's next part, as player 1 or as player 2)
          pl.dev.push(...pl.devNew);
          pl.devNew = [];
          state.shipsNew = [];
          state.shipMoved = false;
          state.flags = { devPlayed: false, offers: 0 };
          if (state.paired && state.p2 == null) {
            // player 1 is done: player 2 takes their part of the same turn
            state.p2 = E.second(state);
            log(state, name(state, state.p2) + ' takes the second part of the turn: build, buy and trade with the supply.', { kind: 'pair', p: state.p2 });
            break;
          }
          state.p2 = null;
          state.cur = (state.cur + 1) % state.players.length;
          state.turn++;
          state.phase = 'preroll';
          state.dice = null;
          break;
        case 'roll':
          need(state.p2 == null, 'The second player of a turn does not roll: the dice were rolled for the whole turn.');
          fail('Unknown action.');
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
    routeDirty = false;
    const nb = state.buildings.reduce((n, b) => n + (b ? 1 : 0), 0);
    h(state, d, action);
    if (state.buildings.reduce((n, b) => n + (b ? 1 : 0), 0) !== nb) routeDirty = true;
    updateRoute(state);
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
  function multisets(count, limit) {
    const out = [];
    const cur = emptyHand();
    const rec = (i, left) => {
      if (i === RES.length - 1) {
        if (left <= limit[RES[i]]) { cur[RES[i]] = left; out.push(Object.assign({}, cur)); cur[RES[i]] = 0; }
        return;
      }
      for (let n = 0; n <= Math.min(left, limit[RES[i]]); n++) { cur[RES[i]] = n; rec(i + 1, left - n); }
      cur[RES[i]] = 0;
    };
    rec(0, count);
    return out.map((h) => { const o = {}; for (const r of RES) if (h[r]) o[r] = h[r]; return o; });
  }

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
      case 'setup_route': {
        const s = E.setupRouteSpots(state);
        for (const e of s.roads) out.push({ t: 'place_road', e });
        for (const e of s.ships) out.push({ t: 'place_ship', e });
        break;
      }
      case 'preroll':
        out.push({ t: 'roll' });
        for (const c of E.playableCards(state, p)) for (const o of E.playOptions(state, p, c)) out.push(Object.assign({ t: 'play', card: c }, o));
        break;
      case 'move_thief':
        for (const h of E.robberHexes(state)) out.push({ t: 'move_robber', hex: h });
        for (const h of E.pirateHexes(state)) out.push({ t: 'move_pirate', hex: h });
        break;
      case 'steal':
        for (const q of d.options) out.push({ t: 'steal', target: q });
        break;
      case 'gold_pick':
        for (const c of multisets(d.count, state.supply)) out.push({ t: 'gold', cards: c });
        break;
      case 'free_route':
        for (const e of E.roadSpots(state, p)) out.push({ t: 'place_road', e });
        for (const e of E.shipSpots(state, p)) out.push({ t: 'place_ship', e });
        out.push({ t: 'skip' });
        break;
      case 'trade_response':
        out.push({ t: 'respond', accept: false }, { t: 'respond', accept: true });
        break;
      case 'main': {
        const pl = state.players[p];
        out.push({ t: 'end_turn' });
        if (E.canAfford(state, p, COST.road)) for (const e of E.roadSpots(state, p)) out.push({ t: 'build_road', e });
        if (E.canAfford(state, p, COST.ship)) for (const e of E.shipSpots(state, p)) out.push({ t: 'build_ship', e });
        if (E.canAfford(state, p, COST.settlement)) for (const v of E.settlementSpots(state, p)) out.push({ t: 'build_settlement', v });
        if (E.canAfford(state, p, COST.city)) for (const v of E.citySpots(state, p)) out.push({ t: 'build_city', v });
        if (E.canAfford(state, p, COST.dev) && state.devDeck.length) out.push({ t: 'buy_dev' });
        for (const from of E.movableShips(state, p)) for (const to of E.shipMoveTargets(state, p, from)) out.push({ t: 'move_ship', from, to });
        for (const g of RES) {
          if (pl.hand[g] < E.tradeRatio(state, p, g)) continue;
          for (const r of RES) if (r !== g && state.supply[r] > 0) out.push({ t: 'supply_trade', give: g, get: r });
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
    if (d.type === 'gold_pick') return { t: 'gold', cards: E.sampleCards(state.supply, d.count, box) };
    const list = E.actions(state);
    return list[BH.randInt(box, list.length)];
  };

  // A game saved, or an online room started, before the bank became the supply and Year of Plenty
  // Invention:
  // rewrite those names in place. Returns true if anything changed; a current game is left alone.
  function renameCard(list, from, to) {
    let dirty = false;
    if (Array.isArray(list)) for (let i = 0; i < list.length; i++) if (list[i] === from) { list[i] = to; dirty = true; }
    return dirty;
  }
  E.migrate = function (state) {
    if (!state || typeof state !== 'object') return false;
    let dirty = false;
    // saved before paired turns: a game of up to four players, never paired
    if (state.paired === undefined && Array.isArray(state.players)) { state.paired = state.players.length >= 5; dirty = true; }
    if (state.p2 === undefined && Array.isArray(state.players)) { state.p2 = null; dirty = true; }
    // saved before seven and eight players: never huge
    if (state.huge === undefined && Array.isArray(state.players)) { state.huge = false; dirty = true; }
    if (state.bank && !state.supply) { state.supply = state.bank; delete state.bank; dirty = true; }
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
