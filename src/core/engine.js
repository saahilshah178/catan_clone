/* Catan — rules engine.
 *
 * The whole game is one JSON-serialisable `state`. Whoever must act next is described by
 * E.decision(state); they answer with E.apply(state, action). Bots and the UI use the same door.
 *
 * state.pending is a queue of decisions that interrupt normal play (discards, relocations...).
 * state.steps is a queue of engine steps (event die, production...) that run whenever nothing
 * is pending.
 *
 * Five or six players (state.paired) play the paired players turn: player 1 (state.cur) takes a
 * normal turn, then player 2, the third seat to their left, takes an action phase of their own
 * (state.p2 is set while it lasts): no roll, no trading with other players, everything else as
 * usual, Alchemy excepted. Either can win during their own part. They play on the 30-hex island
 * (state.big). Seven or eight players (this project's own 7–8 box, not a published one) play the
 * same paired turn with player 2 the fourth seat to the left, on the 44-hex island (state.huge, with
 * state.big also set); get the island for any state with BH.topoFor(state) (also E.topo).
 */
(function (root) {
  'use strict';
  const BH = root.BH;
  const E = (BH.E = {});
  const { RES, GOODS, ALL, TERRAIN, TRACKS, TRACK_IDS, COST, LIMITS, CARDS, LABEL } = BH;
  // the island a game is played on: BH.topo() for 3–4 players, BH.topo(true) for 5–6 (state.big),
  // BH.topo('huge') for 7–8 (state.huge)
  const T = BH.topoFor;

  // ---------------------------------------------------------------- helpers
  const emptyHand = () => ({ wood: 0, brick: 0, wool: 0, wheat: 0, ore: 0, paper: 0, cloth: 0, coin: 0 });
  // `hidden` is how a player's view counts cards it is not allowed to see (see E.viewFor)
  const sumHand = (h) => { let n = h.hidden || 0; for (const k of ALL) n += h[k] || 0; return n; };
  const fail = (msg) => { const e = new Error(msg); e.rule = true; throw e; };
  const need = (cond, msg) => { if (!cond) fail(msg); };
  const other = (topo, e, v) => (topo.edges[e].a === v ? topo.edges[e].b : topo.edges[e].a);
  const name = (state, p) => state.players[p].name;
  const cardName = (id) => CARDS[id].name;
  const listCards = (cards) => ALL.filter((k) => cards[k]).map((k) => cards[k] + ' ' + LABEL[k].toLowerCase()).join(', ');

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
    if (defs.length > BH.MAX_PLAYERS) throw new Error('At most ' + BH.MAX_PLAYERS + ' players can play.');
    // five or six players: the 5–6 player box (bigger island and supply) and the paired players turn;
    // seven or eight: the 7–8 box, the huge island and a bigger supply again, with the same paired turn
    const box = BH.boxFor(defs.length);
    const topo = BH.topo(box.huge ? 'huge' : box.big);
    const state = {
      version: 1, seed, rng: seed, artSeed: (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) % 9973, target: opts.target || 13,
      hexes: null, ports: null, players: [],
      buildings: new Array(topo.verts.length).fill(null),
      roads: new Array(topo.edges.length).fill(null),
      knights: new Array(topo.verts.length).fill(null),
      robber: -1, caravan: null, fleet: 0, raids: 0, lastRaid: null,
      decks: {}, halls: { science: null, trade: null, politics: null },
      longestRoute: null, roadLen: [],
      supply: Object.assign({}, box.supply),
      big: box.big, huge: box.huge, paired: box.big, p2: null,
      phase: 'setup', setup: null, cur: 0, first: 0, turn: 0,
      dice: null, rolls: new Array(13).fill(0), flags: { winds: [], offers: 0 },
      pending: [], steps: [], winner: null, log: [], seq: 0,
    };
    const board = BH.generateBoard(state, box.big ? Object.assign({}, opts.board, { big: true, huge: box.huge }) : opts.board || {});
    state.hexes = board.hexes;
    state.ports = board.ports;
    defs.forEach((d, i) => {
      state.players.push({
        id: i, name: d.name, color: d.color, bot: d.bot || null,
        hand: emptyHand(), cards: [], vpCards: [],
        tracks: { science: 0, trade: 0, politics: 0 }, tokens: 0,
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
    const l = state.log, tally = state.tally;
    state.log = null;
    if (!keepLog) state.tally = null; // a trial copy keeps no recap tally either
    const c = JSON.parse(JSON.stringify(state));
    state.log = l;
    if (!keepLog) { if (tally === undefined) delete state.tally; else state.tally = tally; }
    c.log = keepLog ? l.slice() : null;
    return c;
  };

  // Older saves used the previous vocabulary. Rewrite those keys in place; a current save is left alone.
  const OLD_RES = { timber: 'wood', clay: 'brick', grain: 'wheat', scrolls: 'paper', textiles: 'cloth', silver: 'coin' };
  const OLD_TRACK = { lore: 'science', rule: 'politics' };
  const OLD_STR = Object.assign({
    woodland: 'forest', claypit: 'hills', meadow: 'pasture', farmland: 'fields', crags: 'mountains', barrens: 'desert',
    village: 'settlement', town: 'city', guard: 'knight',
    build_village: 'build_settlement', build_town: 'build_city',
    guard_move: 'knight_move', guard_displace: 'knight_displace', guard_chase: 'knight_chase',
    remove_guard: 'remove_knight', post_guard: 'post_knight', relocate_guard: 'relocate_knight',
    move_bandit: 'move_robber', spy_take: 'espionage_take', spy_pick: 'espionage_pick',
    turncoat_remove: 'treason_remove', turncoat_place: 'treason_place',
    stargazer: 'alchemy', scaffold: 'crane', stonemasons: 'engineering', surveyor: 'invention',
    bumper_harvest: 'irrigation', rich_vein: 'mining', master_builder: 'medicine', pathfinders: 'road_building',
    drillmaster: 'smithing', observatory: 'printing', caravan_master: 'merchant', corner_market: 'resource_monopoly',
    guild_levy: 'trade_monopoly', harbor_fair: 'commercial_harbor', audit: 'guild_dues', trade_winds: 'merchant_fleet',
    land_reform: 'diplomacy', rally: 'encouragement', spy: 'espionage', ambush: 'intrigue', arson: 'sabotage',
    toll: 'taxation', turncoat: 'treason', great_seal: 'constitution',
    bandit: 'robber', almanac: 'aqueduct', // a robber log entry's kind; the reason on a free-resource pick
  }, OLD_RES, OLD_TRACK);
  const OLD_KEYS = Object.assign({ guards: 'knights', guard: 'knight' }, OLD_RES, OLD_TRACK); // guard: a pending knight relocation
  function walkOld(node) {
    let dirty = false;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        if (node[i] && typeof node[i] === 'object') dirty = walkOld(node[i]) || dirty;
        else if (typeof node[i] === 'string' && OLD_STR[node[i]]) { node[i] = OLD_STR[node[i]]; dirty = true; }
      }
      return dirty;
    }
    if (!node || typeof node !== 'object') return false;
    for (const k of Object.keys(node)) {
      const nk = OLD_KEYS[k];
      const key = nk || k;
      if (nk) {
        if (node[nk] == null) node[nk] = node[k];
        else if (typeof node[k] === 'number' && typeof node[nk] === 'number') node[nk] += node[k];
        delete node[k];
        dirty = true;
      }
      if (node[key] && typeof node[key] === 'object') dirty = walkOld(node[key]) || dirty;
      else if (typeof node[key] === 'string' && OLD_STR[node[key]]) { node[key] = OLD_STR[node[key]]; dirty = true; }
    }
    return dirty;
  }
  E.migrate = function (state) {
    if (!state || typeof state !== 'object') return false;
    let dirty = false;
    if (state.guards) { state.knights = state.guards; delete state.guards; dirty = true; }
    if (Object.prototype.hasOwnProperty.call(state, 'bandit') && !Object.prototype.hasOwnProperty.call(state, 'robber')) {
      state.robber = state.bandit; delete state.bandit; dirty = true;
    }
    // a game saved before the bank became the supply and the award the Longest Route
    if (state.bank && !state.supply) { state.supply = state.bank; delete state.bank; dirty = true; }
    if (Object.prototype.hasOwnProperty.call(state, 'greatRoad')) {
      if (!Object.prototype.hasOwnProperty.call(state, 'longestRoute')) state.longestRoute = state.greatRoad;
      delete state.greatRoad; dirty = true;
    }
    // a game saved before five and six players were possible: four or fewer, the 19-hex island
    if (state.big == null) state.big = false;
    if (state.paired == null) state.paired = false;
    // and before seven and eight: not the huge island
    if (state.huge == null) state.huge = false;
    if (state.p2 === undefined) state.p2 = null;
    return walkOld(state) || dirty;
  };

  /* What player p is allowed to know: a copy of the state with the dice generator, rival hands,
   * rival progress cards and deck order removed. Pass -1 for an onlooker. Every query the table
   * needs (hand sizes, card counts, points, legal spots, the waiting decision) still works on it. */
  E.viewFor = function (state, p) {
    const l = state.log;
    state.log = null;
    const v = JSON.parse(JSON.stringify(state));
    state.log = l;
    delete v.rng;
    delete v.seed;
    if (state.phase !== 'over') delete v.tally; // the recap tally counts hidden points
    const d = state.pending.length ? state.pending[0] : null;
    const openHand = d && d.type === 'audit_pick' && d.player === p ? d.target : -1;   // Guild Dues shows the target's hand
    const openCards = d && d.type === 'espionage_pick' && d.player === p ? d.target : -1;    // an informant shows their progress cards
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
  E.topo = T;
  // the seat that is (or will be) player 2 this turn: the third to the left of player 1 (the fourth
  // with seven or eight, so the pair sits across the table); -1 unless paired
  E.second = (state) => (state.paired ? (state.cur + (state.huge ? 4 : 3)) % state.players.length : -1);
  // whose part of the turn it is: player 2 during their action phase, otherwise player 1
  E.actor = (state) => (state.p2 != null ? state.p2 : state.cur);
  // what the supply held at the start, and how many Defender of Catan tokens the game has
  E.supplyStart = (state) => (state.huge ? BH.SUPPLY_HUGE : state.big ? BH.SUPPLY_BIG : BH.SUPPLY_START);
  E.defenderTokens = (state) => (state.huge ? BH.DEFENDER_TOKENS_HUGE : state.big ? BH.DEFENDER_TOKENS_BIG : BH.DEFENDER_TOKENS);

  E.handSize = (state, p) => sumHand(state.players[p].hand);

  E.pieces = function (state, p) {
    let roads = 0, settlements = 0, cities = 0, walls = 0;
    const g = [0, 0, 0, 0];
    for (const r of state.roads) if (r === p) roads++;
    for (const b of state.buildings) {
      if (!b || b.p !== p) continue;
      if (b.type === 'city' || b.ruin) cities++; else settlements++;
      if (b.wall) walls++;
    }
    for (const gd of state.knights) if (gd && gd.p === p) g[gd.rank]++;
    return {
      roads: LIMITS.roads - roads, settlements: LIMITS.settlements - settlements, cities: LIMITS.cities - cities,
      walls: LIMITS.walls - walls,
      knights: [0, LIMITS.knightsPerRank - g[1], LIMITS.knightsPerRank - g[2], LIMITS.knightsPerRank - g[3]],
    };
  };

  E.walls = function (state, p) {
    let n = 0;
    for (const b of state.buildings) if (b && b.p === p && b.wall) n++;
    return n;
  };
  E.discardLimit = (state, p) => 7 + 2 * E.walls(state, p);

  E.vpBreakdown = function (state, p) {
    const out = { settlements: 0, cities: 0, halls: 0, tokens: 0, cards: 0, road: 0, caravan: 0, total: 0 };
    for (const b of state.buildings) {
      if (!b || b.p !== p) continue;
      if (b.type === 'city') out.cities += 2; else out.settlements += 1;
      if (b.hall) out.halls += 2;
    }
    const pl = state.players[p];
    out.tokens = pl.tokens;
    out.cards = pl.vpCards.length;
    if (state.longestRoute === p) out.road = 2;
    if (state.caravan && state.caravan.p === p) out.caravan = 1;
    out.total = out.settlements + out.cities + out.halls + out.tokens + out.cards + out.road + out.caravan;
    return out;
  };
  E.vp = (state, p) => E.vpBreakdown(state, p).total;

  E.cityCount = function (state, p) {
    let n = 0;
    for (const b of state.buildings) if (b && b.type === 'city' && (p == null || b.p === p)) n++;
    return n;
  };

  E.knightStrength = function (state, p, activeOnly) {
    let n = 0;
    for (const g of state.knights) if (g && g.p === p && (!activeOnly || g.active)) n += g.rank;
    return n;
  };

  E.raidForecast = function (state) {
    const contrib = state.players.map(() => 0);
    for (const g of state.knights) if (g && g.active) contrib[g.p] += g.rank;
    return { strength: E.cityCount(state), defense: contrib.reduce((a, b) => a + b, 0), contrib };
  };

  E.ports = function (state, p) {
    const out = {};
    for (const port of state.ports) {
      const e = T(state).edges[port.edge];
      for (const v of [e.a, e.b]) {
        const b = state.buildings[v];
        if (b && b.p === p) out[port.type] = true;
      }
    }
    return out;
  };

  /* Expected pips for player p's buildings, ignoring the robber. A city's second card counts with its
   * hex's resource even where it is a commodity. */
  E.pips = function (state, p) {
    const out = { wood: 0, brick: 0, wool: 0, wheat: 0, ore: 0 };
    state.buildings.forEach((b, v) => {
      if (!b || b.p !== p) return;
      for (const h of T(state).verts[v].hexes) {
        const hx = state.hexes[h];
        const res = TERRAIN[hx.terrain].res;
        if (res && hx.num) out[res] += (b.type === 'city' ? 2 : 1) * (BH.PIPS[hx.num] || 0);
      }
    });
    return out;
  };

  E.tradeRatio = function (state, p, res) {
    const ports = E.ports(state, p);
    let r = ports.any ? 3 : 4;
    if (ports[res]) r = 2;
    if (GOODS.includes(res) && state.players[p].tracks.trade >= 3) r = 2;
    if (state.caravan && state.caravan.p === p && TERRAIN[state.hexes[state.caravan.hex].terrain].res === res) r = 2;
    if (p === E.actor(state) && state.flags.winds.includes(res)) r = 2;
    return r;
  };

  E.canAfford = function (state, p, cost) {
    const h = state.players[p].hand;
    for (const k in cost) if ((h[k] || 0) < cost[k]) return false;
    return true;
  };

  const occupied = (state, v) => !!(state.buildings[v] || state.knights[v]);
  // a rival's building or knight stops roads, routes and knight movement from passing through
  function blockedFor(state, v, p) {
    const b = state.buildings[v];
    if (b && b.p !== p) return true;
    const g = state.knights[v];
    return !!(g && g.p !== p);
  }
  const touchesOwnRoad = (state, v, p) => T(state).verts[v].edges.some((e) => state.roads[e] === p);

  E.roadSpots = function (state, p) {
    if (E.pieces(state, p).roads <= 0) return [];
    const topo = T(state);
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
    return !T(state).verts[v].adj.some((u) => state.buildings[u]);
  }

  E.setupSpots = function (state) {
    const out = [];
    for (const v of T(state).verts) if (distanceOk(state, v.id)) out.push(v.id);
    return out;
  };

  E.settlementSpots = function (state, p) {
    if (E.pieces(state, p).settlements <= 0) return [];
    const out = [];
    for (const v of T(state).verts) {
      if (occupied(state, v.id) || !distanceOk(state, v.id)) continue;
      if (touchesOwnRoad(state, v.id, p)) out.push(v.id);
    }
    return out;
  };

  E.citySpots = function (state, p) {
    const mine = [];
    const ruins = [];
    state.buildings.forEach((b, v) => {
      if (!b || b.p !== p || b.type !== 'settlement') return;
      if (b.ruin) ruins.push(v); else mine.push(v);
    });
    if (ruins.length) return ruins; // a pillaged city must be rebuilt before any other
    return E.pieces(state, p).cities > 0 ? mine : [];
  };

  E.wallSpots = function (state, p) {
    if (E.pieces(state, p).walls <= 0) return [];
    const out = [];
    state.buildings.forEach((b, v) => { if (b && b.p === p && b.type === 'city' && !b.wall) out.push(v); });
    return out;
  };

  function postSpots(state, p) {
    const out = [];
    for (const v of T(state).verts) if (!occupied(state, v.id) && touchesOwnRoad(state, v.id, p)) out.push(v.id);
    return out;
  }
  E.recruitSpots = function (state, p) {
    if (E.pieces(state, p).knights[1] <= 0) return [];
    return postSpots(state, p);
  };

  E.myKnights = function (state, p) {
    const out = [];
    state.knights.forEach((g, v) => { if (g && g.p === p) out.push(v); });
    return out;
  };

  E.canPromote = function (state, p, v) {
    const g = state.knights[v];
    if (!g || g.p !== p || g.rank >= 3 || g.promoted) return false;
    if (g.rank === 2 && state.players[p].tracks.politics < 3) return false;
    return E.pieces(state, p).knights[g.rank + 1] > 0;
  };
  E.promotable = (state, p) => E.myKnights(state, p).filter((v) => E.canPromote(state, p, v));
  E.activatable = (state, p) => E.myKnights(state, p).filter((v) => !state.knights[v].active);
  E.canAct = function (state, p, v) {
    const g = state.knights[v];
    return !!(g && g.p === p && g.active && !g.fresh);
  };

  // crossings reachable from v along p's roads: { moves: empty ones, displace: weaker rival knights }
  function knightReach(state, p, v, rank) {
    const topo = T(state);
    const seen = new Set([v]);
    const stack = [v];
    const moves = [];
    const displace = [];
    while (stack.length) {
      const u = stack.pop();
      for (const e of topo.verts[u].edges) {
        if (state.roads[e] !== p) continue;
        const w = other(topo, e, u);
        if (seen.has(w)) continue;
        seen.add(w);
        const b = state.buildings[w];
        const g = state.knights[w];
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
  E.knightMoves = (state, p, v) => (E.canAct(state, p, v) ? knightReach(state, p, v, null).moves : []);
  E.knightDisplacements = (state, p, v) => (E.canAct(state, p, v) ? knightReach(state, p, v, state.knights[v].rank).displace : []);
  E.canChase = (state, p, v) => E.canAct(state, p, v) && state.robber >= 0 && T(state).hexes[state.robber].v.includes(v);

  E.improveInfo = function (state, p, track, discount) {
    const pl = state.players[p];
    const level = pl.tracks[track];
    const info = { ok: false, level, next: level + 1, cost: Math.max(0, level + 1 - (discount || 0)), hall: null, reason: '' };
    if (level >= 5) { info.reason = 'This track is complete.'; return info; }
    if (E.cityCount(state, p) < 1) { info.reason = 'You need at least one city.'; return info; }
    const hall = state.halls[track];
    const freeCities = [];
    state.buildings.forEach((b, v) => { if (b && b.p === p && b.type === 'city' && !b.hall) freeCities.push(v); });
    if (info.next === 4 && !hall) info.hall = 'claim';
    if (info.next === 5 && hall && hall.p !== p && state.players[hall.p].tracks[track] < 5) info.hall = 'seize';
    if (info.hall && !freeCities.length) { info.reason = 'You need a city without a Metropolis to house this one.'; return info; }
    info.spots = info.hall ? freeCities : [];
    if (pl.hand[TRACKS[track].goods] < info.cost) {
      info.reason = 'Needs ' + info.cost + ' ' + LABEL[TRACKS[track].goods].toLowerCase() + '.';
      return info;
    }
    info.ok = true;
    return info;
  };

  E.robberVictims = function (state, p, hex) {
    const set = new Set();
    for (const v of T(state).hexes[hex].v) {
      const b = state.buildings[v];
      if (b && b.p !== p && E.handSize(state, b.p) > 0) set.add(b.p);
    }
    return Array.from(set);
  };

  // a road has a loose end if one end touches nothing else belonging to its owner
  E.openRoads = function (state) {
    const topo = T(state);
    const out = [];
    state.roads.forEach((o, e) => {
      if (o == null) return;
      const ed = topo.edges[e];
      for (const v of [ed.a, ed.b]) {
        const b = state.buildings[v];
        const g = state.knights[v];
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
    const topo = T(state);
    let best = 0;
    const used = new Set();
    const walk = (v, start) => {
      if (!start && blockedFor(state, v, p)) return 0;
      let m = 0;
      for (const e of topo.verts[v].edges) {
        if (state.roads[e] !== p || used.has(e)) continue;
        used.add(e);
        const l = 1 + walk(other(topo, e, v), false);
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
    const holder = state.longestRoute;
    const max = Math.max.apply(null, lens);
    if (max < 5) {
      if (holder != null) log(state, name(state, holder) + ' loses the Longest Route.', { kind: 'award', p: holder });
      state.longestRoute = null;
      return;
    }
    if (holder != null && lens[holder] === max) return;
    const leaders = state.players.filter((pl) => lens[pl.id] === max).map((pl) => pl.id);
    if (leaders.length === 1) {
      state.longestRoute = leaders[0];
      log(state, name(state, leaders[0]) + ' holds the Longest Route (' + max + ' roads, 2 points).', { kind: 'award', p: leaders[0] });
    } else {
      if (holder != null) log(state, name(state, holder) + ' loses the Longest Route. Nobody holds it.', { kind: 'award', p: holder });
      state.longestRoute = null;
    }
  }

  // ---------------------------------------------------------------- card movement
  function pay(state, p, cost) {
    const h = state.players[p].hand;
    for (const k in cost) {
      need((h[k] || 0) >= cost[k], 'Not enough ' + LABEL[k].toLowerCase() + '.');
    }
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
        log(state, name(state, to) + ' takes a card from ' + name(state, from) + '.', { kind: 'steal', p: to, q: from, secret: sec });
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
      if (p !== E.actor(state) && pl.cards.length > LIMITS.cards) {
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
    const spare = E.pieces(state, p).settlements > 0;
    b.type = 'settlement';
    b.wall = false;
    b.ruin = !spare;
    log(state, name(state, p) + '\'s city is pillaged and reduced to a settlement' + (hadWall ? ', city wall and all' : '') + '.', { kind: 'raid', p, v, razed: true });
  }

  function resolveRaid(state) {
    const fc = E.raidForecast(state);
    state.raids++;
    const res = { n: state.raids, strength: fc.strength, defense: fc.defense, contrib: fc.contrib, held: fc.defense >= fc.strength, razed: [], hero: null, tied: [] };
    log(state, 'The barbarians attack! Their strength is ' + fc.strength + ' against ' + fc.defense + ' defenders\' strength.', { kind: 'raid' });
    const order = orderFrom(state, state.cur);
    if (!res.held) {
      const can = order.filter((p) => state.buildings.some((b) => b && b.p === p && b.type === 'city' && !b.hall));
      if (can.length) {
        const min = Math.min.apply(null, can.map((p) => fc.contrib[p]));
        for (const p of can) {
          if (fc.contrib[p] !== min) continue;
          res.razed.push(p);
          const opts = [];
          state.buildings.forEach((b, v) => { if (b && b.p === p && b.type === 'city' && !b.hall) opts.push(v); });
          if (opts.length === 1) raze(state, opts[0]);
          else state.pending.push({ type: 'raze_choice', player: p, options: opts });
        }
      }
      if (!res.razed.length) log(state, 'The barbarians find nothing they can pillage.', { kind: 'raid' });
    } else {
      const max = Math.max.apply(null, fc.contrib);
      if (max > 0) {
        const top = order.filter((p) => fc.contrib[p] === max);
        const given = state.players.reduce((n, q) => n + q.tokens, 0);
        if (top.length === 1 && given >= E.defenderTokens(state)) {
          log(state, 'The defenders are victorious. ' + name(state, top[0]) + ' contributed the most, but every VP token has already been handed out.', { kind: 'raid', p: top[0] });
        } else if (top.length === 1) {
          res.hero = top[0];
          state.players[top[0]].tokens++;
          log(state, 'The defenders are victorious. ' + name(state, top[0]) + ' takes a VP token (1 victory point).', { kind: 'raid', p: top[0], hero: true });
        } else {
          res.tied = top;
          log(state, 'The defenders are victorious. ' + top.map((p) => name(state, p)).join(' and ') + ' tie and each draw a progress card.', { kind: 'raid' });
          for (const p of top) state.pending.push({ type: 'deck_choice', player: p });
        }
      } else {
        log(state, 'The defenders are victorious.', { kind: 'raid' });
      }
    }
    state.fleet = 0;
    for (const g of state.knights) if (g) { g.active = false; g.fresh = false; }
    if (state.robber < 0) {
      state.robber = state.hexes.findIndex((h) => h.terrain === 'desert');
      log(state, 'The robber is placed on the desert and is now active.', { kind: 'info' });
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
        else log(state, 'The barbarian ship moves along the barbarian track (' + state.fleet + '/' + BH.FLEET_STEPS + ').', { kind: 'fleet' });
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
        if (state.robber >= 0) state.pending.push({ type: 'move_robber', player: state.cur, reason: 'seven' });
        return;
      }
      const gains = state.players.map(() => emptyHand());
      for (const h of T(state).hexes) {
        const hx = state.hexes[h.id];
        if (hx.num !== sum || state.robber === h.id) continue;
        const T = TERRAIN[hx.terrain];
        for (const v of h.v) {
          const b = state.buildings[v];
          if (!b) continue;
          if (b.type === 'settlement') gains[b.p][T.res]++;
          else if (T.goods) { gains[b.p][T.res]++; gains[b.p][T.goods]++; }
          else gains[b.p][T.res] += 2;
        }
      }
      for (const r of ALL) {
        const want = gains.map((g) => g[r]);
        const total = want.reduce((a, b) => a + b, 0);
        if (!total || total <= state.supply[r]) continue;
        const takers = want.filter((w) => w > 0).length;
        if (takers === 1) gains[want.findIndex((w) => w > 0)][r] = state.supply[r];
        else {
          for (const g of gains) g[r] = 0;
          log(state, 'The supply is short of ' + LABEL[r].toLowerCase() + ': nobody receives any.', { kind: 'info' });
        }
      }
      for (const p of orderFrom(state, state.cur)) {
        const g = gains[p];
        const n = sumHand(g);
        if (n) {
          for (const r of ALL) if (g[r]) gain(state, p, r, g[r]);
          log(state, name(state, p) + ' collects ' + listCards(g) + '.', { kind: 'gain', p, cards: g });
        } else if (state.players[p].tracks.science >= 3) {
          state.pending.push({ type: 'pick_resource', player: p, reason: 'aqueduct' });
        }
      }
    },
    tomain(state) { state.phase = 'main'; },
    // player 1 is done: player 2 takes their action phase, with this turn's flags settled as at a turn's end
    pair(state) {
      for (const g of state.knights) if (g) { g.fresh = false; g.promoted = false; }
      state.flags = { winds: [], offers: 0 };
      state.p2 = E.second(state);
      log(state, name(state, state.p2) + ' takes their action phase as player 2 (no roll, no trading with other players).', { kind: 'pair', p: state.p2 });
    },
    endturn(state) {
      for (const g of state.knights) if (g) { g.fresh = false; g.promoted = false; }
      state.flags = { winds: [], offers: 0 };
      if (state.p2 != null) state.p2 = null;
      state.cur = (state.cur + 1) % state.players.length;
      state.turn++;
      state.phase = 'preroll';
      state.dice = null;
    },
  };

  // only the player whose part of the turn it is can win (player 1, or player 2 during their part)
  function checkWin(state) {
    if (state.phase === 'setup' || state.phase === 'over') return;
    const p = E.actor(state);
    if (E.vp(state, p) >= state.target) {
      state.phase = 'over';
      state.winner = p;
      state.pending = [];
      state.steps = [];
      log(state, name(state, p) + ' wins with ' + E.vp(state, p) + ' victory points!', { kind: 'win', p });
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
        if (!RES.some((r) => state.supply[r] > 0)) { state.pending.shift(); return true; }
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
      case 'treason_place': {
        const pc = E.pieces(state, d.player).knights;
        d.ranks = [1, 2, 3].filter((r) => r <= d.maxRank && pc[r] > 0);
        if (!d.ranks.length || !postSpots(state, d.player).length) { state.pending.shift(); return true; }
        return false;
      }
      default:
        return false;
    }
  }

  function run(state) {
    for (let knight = 0; knight < 1000; knight++) {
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
      return { type: s.stage === 'building' ? 'setup_building' : 'setup_road', player: s.order[s.i], kind: s.i < n ? 'settlement' : 'city', v: s.v };
    }
    if (state.phase === 'preroll') return { type: 'preroll', player: state.cur };
    if (state.p2 != null) return { type: 'main', player: state.p2, paired: true };
    return { type: 'main', player: state.cur };
  };

  function placeKnight(state, v, p, rank, active) {
    state.knights[v] = { p, rank, active: !!active, fresh: false, promoted: false };
  }

  function moveRobberTo(state, p, hex, reason) {
    need(state.robber >= 0, 'The robber is not on the board yet.');
    need(Number.isInteger(hex) && T(state).hexes[hex], 'Pick a hex.');
    need(hex !== state.robber, 'The robber must move to a different hex.');
    state.robber = hex;
    log(state, name(state, p) + ' sends the robber to the ' + TERRAIN[state.hexes[hex].terrain].name.toLowerCase() + (state.hexes[hex].num ? ' (' + state.hexes[hex].num + ')' : '') + '.', { kind: 'robber', p, hex });
    const victims = E.robberVictims(state, p, hex);
    if (reason === 'taxation') {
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
    log(state, name(state, p) + ' raises the Metropolis of ' + TRACKS[track].name + ' (2 points)' + (old ? ', taking it from ' + name(state, old.p) : '') + '.', { kind: 'award', p, v });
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
    need(E.canPromote(state, p, v), 'That knight cannot be promoted right now.');
    if (!free) pay(state, p, COST.promote);
    const g = state.knights[v];
    g.rank++;
    g.promoted = true;
    log(state, name(state, p) + ' promotes a knight to ' + BH.RANK[g.rank] + '.', { kind: 'knight', p, v });
  }

  function displaceKnight(state, v, by) {
    // the knight at v is driven off; its owner relocates it along their own roads or loses it
    const g = state.knights[v];
    state.knights[v] = null;
    const opts = knightReach(state, g.p, v, null).moves.filter((w) => w !== v);
    return { g, opts };
  }

  // ---------------------------------------------------------------- progress cards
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
    if (state.phase !== 'main' || state.pending.length || E.actor(state) !== p) return [];
    const rivals = state.players.filter((q) => q.id !== p).map((q) => q.id);
    switch (card) {
      case 'crane':
        return TRACK_IDS.filter((t) => E.improveInfo(state, p, t, 1).ok).map((t) => ({ track: t }));
      case 'engineering':
        return E.wallSpots(state, p).map((v) => ({ v }));
      case 'invention': {
        const ok = [];
        state.hexes.forEach((h, i) => { if (h.num && ![2, 6, 8, 12].includes(h.num)) ok.push(i); });
        const out = [];
        for (let i = 0; i < ok.length; i++) for (let j = i + 1; j < ok.length; j++) {
          if (state.hexes[ok[i]].num !== state.hexes[ok[j]].num) out.push({ a: ok[i], b: ok[j] });
        }
        return out;
      }
      case 'irrigation': case 'mining': case 'commercial_harbor': case 'sabotage': case 'wedding':
        return [{}];
      case 'encouragement':
        return E.activatable(state, p).length ? [{}] : [];
      case 'medicine':
        return E.canAfford(state, p, { ore: 2, wheat: 1 }) ? E.citySpots(state, p).map((v) => ({ v })) : [];
      case 'road_building':
        return E.roadSpots(state, p).length ? [{}] : [];
      case 'smithing': {
        const mine = E.myKnights(state, p);
        const out = [];
        for (const v of mine) if (promoteOrder(state, p, [v])) out.push({ knights: [v] });
        for (let i = 0; i < mine.length; i++) for (let j = i + 1; j < mine.length; j++) {
          if (promoteOrder(state, p, [mine[i], mine[j]])) out.push({ knights: [mine[i], mine[j]] });
        }
        return out;
      }
      case 'merchant': {
        const set = new Set();
        state.buildings.forEach((b, v) => {
          if (!b || b.p !== p) return;
          for (const h of T(state).verts[v].hexes) set.add(h);
        });
        if (state.caravan && state.caravan.p === p) set.delete(state.caravan.hex);
        return Array.from(set).map((hex) => ({ hex }));
      }
      case 'resource_monopoly': return RES.map((res) => ({ res }));
      case 'trade_monopoly': return GOODS.map((res) => ({ res }));
      case 'merchant_fleet': return ALL.filter((r) => !state.flags.winds.includes(r)).map((res) => ({ res }));
      case 'guild_dues': {
        const mine = E.vp(state, p);
        return rivals.filter((q) => E.vp(state, q) > mine && E.handSize(state, q) > 0).map((target) => ({ target }));
      }
      case 'diplomacy': return E.openRoads(state).map((e) => ({ e }));
      case 'espionage': return rivals.filter((q) => state.players[q].cards.length > 0).map((target) => ({ target }));
      case 'intrigue': {
        const out = [];
        state.knights.forEach((g, v) => { if (g && g.p !== p && touchesOwnRoad(state, v, p)) out.push({ v }); });
        return out;
      }
      case 'taxation':
        if (state.robber < 0) return [];
        return T(state).hexes.filter((h) => h.id !== state.robber).map((h) => ({ hex: h.id }));
      case 'treason':
        return rivals.filter((q) => E.myKnights(state, q).length > 0).map((target) => ({ target }));
      default:
        return [];
    }
  };

  /* An order in which every listed knight can be promoted once, or null. Promoting a knight hands
   * back its old piece, so a Strong going up to Mighty makes room for a Basic to follow. */
  function promoteOrder(state, p, list) {
    if (!Array.isArray(list) || !list.length || list.length > 2 || new Set(list).size !== list.length) return null;
    const orders = list.length === 1 ? [list] : [list, [list[1], list[0]]];
    for (const order of orders) {
      const spare = E.pieces(state, p).knights.slice();
      let ok = true;
      for (const v of order) {
        const g = state.knights[v];
        if (!g || g.p !== p || g.rank >= 3 || g.promoted || (g.rank === 2 && state.players[p].tracks.politics < 3) || spare[g.rank + 1] <= 0) { ok = false; break; }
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
    need(!(state.p2 === p && CARDS[card].when === 'preroll'), 'Player 2 cannot play ' + cardName(card) + ': it is played before the roll.');
    const params = Object.assign({}, a);
    delete params.t; delete params.card;
    if (Array.isArray(params.knights)) params.knights = params.knights.slice().sort((x, y) => x - y);
    const opts = E.playOptions(state, p, card);
    need(opts.length > 0, cardName(card) + ' cannot be played right now.');
    const k = pkey(params);
    need(opts.some((o) => pkey(o) === k), 'That is not a valid way to play ' + cardName(card) + '.');
    pl.cards.splice(idx, 1);
    returnCard(state, card);
    log(state, name(state, p) + ' plays ' + cardName(card) + '.', { kind: 'play', p, card });
    const rivals = orderFrom(state, p).slice(1);
    switch (card) {
      case 'alchemy':
        rollDice(state, a.dice);
        break;
      case 'crane':
        doImprove(state, p, a.track, 1);
        break;
      case 'engineering':
        state.buildings[a.v].wall = true;
        log(state, name(state, p) + ' raises a city wall.', { kind: 'build', p, v: a.v, piece: 'wall' });
        break;
      case 'invention': {
        const t = state.hexes[a.a].num;
        state.hexes[a.a].num = state.hexes[a.b].num;
        state.hexes[a.b].num = t;
        log(state, 'The ' + state.hexes[a.b].num + ' and ' + state.hexes[a.a].num + ' discs swap places.', { kind: 'info', p });
        break;
      }
      case 'irrigation': case 'mining': {
        const terr = card === 'irrigation' ? 'fields' : 'mountains';
        const res = TERRAIN[terr].res;
        const set = new Set();
        state.buildings.forEach((b, v) => {
          if (!b || b.p !== p) return;
          for (const h of T(state).verts[v].hexes) if (state.hexes[h].terrain === terr) set.add(h);
        });
        const got = gain(state, p, res, 2 * set.size);
        log(state, name(state, p) + ' takes ' + got + ' ' + LABEL[res].toLowerCase() + '.', { kind: 'gain', p });
        break;
      }
      case 'medicine':
        pay(state, p, { ore: 2, wheat: 1 });
        upgrade(state, p, a.v);
        break;
      case 'road_building':
        state.pending.unshift({ type: 'free_road', player: p, count: 2 });
        break;
      case 'smithing':
        for (const v of promoteOrder(state, p, params.knights)) doPromote(state, p, v, true);
        break;
      case 'merchant':
        state.caravan = { hex: a.hex, p };
        {
          const res = TERRAIN[state.hexes[a.hex].terrain].res;
          log(state, name(state, p) + ' now runs the merchant (1 point' + (res ? ', 2:1 ' + LABEL[res].toLowerCase() : '') + ').', { kind: 'award', p, hex: a.hex });
        }
        break;
      case 'resource_monopoly': {
        let n = 0;
        const from = {};
        for (const q of rivals) n += from[q] = transfer(state, q, p, a.res, 2);
        log(state, name(state, p) + ' takes ' + n + ' ' + LABEL[a.res].toLowerCase() + ' with Resource Monopoly.', { kind: 'steal', p, res: a.res, total: n, from });
        break;
      }
      case 'trade_monopoly': {
        let n = 0;
        const from = {};
        for (const q of rivals) n += from[q] = transfer(state, q, p, a.res, 1);
        log(state, name(state, p) + ' takes ' + n + ' ' + LABEL[a.res].toLowerCase() + ' with Trade Monopoly.', { kind: 'steal', p, res: a.res, total: n, from });
        break;
      }
      case 'commercial_harbor':
        state.pending.unshift({ type: 'fair_offer', player: p, remaining: rivals.slice() });
        break;
      case 'guild_dues':
        state.pending.unshift({ type: 'audit_pick', player: p, target: a.target, count: Math.min(2, E.handSize(state, a.target)) });
        break;
      case 'merchant_fleet':
        state.flags.winds.push(a.res);
        log(state, name(state, p) + ' may trade ' + LABEL[a.res].toLowerCase() + ' 2:1 this turn.', { kind: 'info', p });
        break;
      case 'diplomacy': {
        const owner = state.roads[a.e];
        state.roads[a.e] = null;
        log(state, name(state, p) + ' has ' + (owner === p ? 'one of their own roads' : 'one of ' + name(state, owner) + '\'s roads') + ' torn up.', { kind: 'build', p, e: a.e, moved: true });
        if (owner === p) state.pending.unshift({ type: 'free_road', player: p, count: 1 });
        break;
      }
      case 'encouragement':
        for (const v of E.activatable(state, p)) { state.knights[v].active = true; state.knights[v].fresh = true; }
        log(state, name(state, p) + '\'s knights are all activated.', { kind: 'knight', p });
        break;
      case 'espionage':
        state.pending.unshift({ type: 'espionage_pick', player: p, target: a.target });
        break;
      case 'intrigue': {
        const owner = state.knights[a.v].p;
        const r = displaceKnight(state, a.v, p);
        if (r.opts.length) state.pending.unshift({ type: 'relocate_knight', player: owner, knight: r.g, from: a.v, options: r.opts });
        else log(state, name(state, owner) + '\'s knight has nowhere to go and returns to their supply.', { kind: 'knight', p: owner });
        break;
      }
      case 'sabotage': {
        const mine = E.vp(state, p);
        const list = [];
        for (const q of rivals) {
          if (E.vp(state, q) >= mine) {
            const n = Math.floor(E.handSize(state, q) / 2);
            if (n > 0) list.push({ type: 'discard', player: q, count: n, reason: 'sabotage' });
          }
        }
        state.pending.unshift.apply(state.pending, list);
        break;
      }
      case 'taxation':
        moveRobberTo(state, p, a.hex, 'taxation');
        break;
      case 'treason': {
        const gs = E.myKnights(state, a.target);
        if (gs.length === 1) removeForTreason(state, a.target, gs[0], p);
        else state.pending.unshift({ type: 'treason_remove', player: a.target, by: p, options: gs });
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

  function removeForTreason(state, owner, v, by) {
    const g = state.knights[v];
    state.knights[v] = null;
    log(state, name(state, owner) + '\'s ' + BH.RANK[g.rank] + ' is removed from the board.', { kind: 'knight', p: owner, v });
    state.pending.unshift({ type: 'treason_place', player: by, maxRank: g.rank, active: g.active, ranks: [] });
  }

  function upgrade(state, p, v) {
    const b = state.buildings[v];
    need(b && b.p === p && b.type === 'settlement', 'Pick one of your settlements.');
    need(E.citySpots(state, p).includes(v), b.ruin ? 'You have no city pieces left.' : 'Rebuild your pillaged city first.');
    b.type = 'city';
    b.ruin = false;
    log(state, name(state, p) + ' raises a city.', { kind: 'build', p, v, piece: 'city' });
  }

  function rollDice(state, fixed) {
    const a = fixed ? fixed[0] : 1 + BH.randInt(state, 6);
    const b = fixed ? fixed[1] : 1 + BH.randInt(state, 6);
    const f = BH.randInt(state, 6);
    const ev = f < 3 ? 'raid' : TRACK_IDS[f - 3];
    state.dice = { a, b, ev };
    if (state.rolls) state.rolls[a + b]++;
    state.phase = 'rolling';
    const evText = ev === 'raid' ? 'the ship icon' : 'the ' + TRACKS[ev].name + ' icon';
    log(state, name(state, state.cur) + ' rolls ' + (a + b) + ' (red ' + a + ', yellow ' + b + ') and ' + evText + '.', { kind: 'roll', p: state.cur, dice: { a, b, ev } });
    state.steps.push({ t: 'event' }, { t: 'produce' }, { t: 'tomain' });
  }

  // ---------------------------------------------------------------- action handlers
  const H = {
    setup_building(state, d, a) {
      need(a.t === 'place_building', 'Place your ' + d.kind + '.');
      need(E.setupSpots(state).includes(a.v), 'That intersection is too close to another building.');
      state.buildings[a.v] = { p: d.player, type: d.kind, wall: false, hall: null, ruin: false };
      state.setup.v = a.v;
      state.setup.stage = 'road';
      log(state, name(state, d.player) + ' founds a ' + d.kind + '.', { kind: 'build', p: d.player, v: a.v, piece: d.kind });
      if (d.kind === 'city') {
        const g = emptyHand();
        for (const h of T(state).verts[a.v].hexes) {
          const r = TERRAIN[state.hexes[h].terrain].res;
          if (r) g[r] += gain(state, d.player, r, 1);
        }
        if (sumHand(g)) log(state, name(state, d.player) + ' starts with ' + listCards(g) + '.', { kind: 'gain', p: d.player, cards: g });
      }
    },
    setup_road(state, d, a) {
      need(a.t === 'place_road', 'Place a road beside your new ' + d.kind + '.');
      const e = T(state).edges[a.e];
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
      for (const k in a.cards) { state.players[d.player].hand[k] -= a.cards[k]; state.supply[k] += a.cards[k]; }
      state.pending.shift();
      log(state, name(state, d.player) + ' discards ' + d.count + ' card' + (d.count === 1 ? '' : 's') + '.', { kind: 'discard', p: d.player, cards: a.cards });
    },
    move_robber(state, d, a) {
      need(a.t === 'move_robber', 'Move the robber.');
      need(Number.isInteger(a.hex) && a.hex !== state.robber && T(state).hexes[a.hex], 'The robber must move to a different hex.');
      state.pending.shift();
      moveRobberTo(state, d.player, a.hex, d.reason);
    },
    steal(state, d, a) {
      need(a.t === 'steal' && d.options.includes(a.target), 'Choose who to rob.');
      state.pending.shift();
      stealRandom(state, a.target, d.player);
    },
    pick_resource(state, d, a) {
      need(a.t === 'pick' && RES.includes(a.res), 'Choose a resource.');
      need(state.supply[a.res] > 0, 'The supply has none of that left.');
      state.pending.shift();
      gain(state, d.player, a.res, 1);
      log(state, name(state, d.player) + ' takes 1 ' + LABEL[a.res].toLowerCase() + ' with the Aqueduct.', { kind: 'gain', p: d.player });
    },
    raze_choice(state, d, a) {
      need(a.t === 'raze' && d.options.includes(a.v), 'Choose which city the barbarians pillage.');
      state.pending.shift();
      raze(state, a.v);
    },
    deck_choice(state, d, a) {
      need(a.t === 'choose_deck' && TRACK_IDS.includes(a.deck), 'Choose a progress card deck.');
      need(state.decks[a.deck].length > 0, 'That deck is empty.');
      state.pending.shift();
      drawCard(state, d.player, a.deck);
    },
    discard_progress(state, d, a) {
      need(a.t === 'discard_card', 'Discard a progress card.');
      const pl = state.players[d.player];
      const i = pl.cards.indexOf(a.card);
      need(i >= 0, 'You do not hold that card.');
      pl.cards.splice(i, 1);
      returnCard(state, a.card);
      d.count--;
      if (d.count <= 0) state.pending.shift();
      log(state, name(state, d.player) + ' discards a progress card.', { kind: 'discard', p: d.player });
    },
    relocate_knight(state, d, a) {
      need(a.t === 'relocate' && d.options.includes(a.v) && !occupied(state, a.v), 'Choose where your knight retreats to.');
      state.pending.shift();
      state.knights[a.v] = d.knight;
      log(state, name(state, d.player) + '\'s knight retreats.', { kind: 'knight', p: d.player, v: a.v });
    },
    place_hall(state, d, a) {
      need(a.t === 'place_hall' && d.options.includes(a.v), 'Choose a city for the Metropolis.');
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
      log(state, name(state, d.player) + ' lays a road.', { kind: 'build', p: d.player, e: a.e, piece: 'road' });
    },
    espionage_pick(state, d, a) {
      state.pending.shift();
      if (a.t === 'skip') return;
      need(a.t === 'espionage_take', 'Take a card or pass.');
      const tp = state.players[d.target];
      const i = tp.cards.indexOf(a.card);
      need(i >= 0, 'They do not hold that card.');
      tp.cards.splice(i, 1);
      state.players[d.player].cards.push(a.card);
      const sec = {};
      sec[d.player] = name(state, d.player) + ' takes ' + cardName(a.card) + ' from ' + name(state, d.target) + '.';
      sec[d.target] = sec[d.player];
      log(state, name(state, d.player) + ' takes a progress card from ' + name(state, d.target) + '.', { kind: 'steal', p: d.player, q: d.target, progress: true, secret: sec });
    },
    audit_pick(state, d, a) {
      need(a.t === 'audit_take', 'Choose ' + d.count + ' cards to take.');
      checkCards(state, d.target, a.cards, d.count);
      state.pending.shift();
      for (const k in a.cards) transfer(state, d.target, d.player, k, a.cards[k]);
      const sec = {};
      sec[d.player] = name(state, d.player) + ' takes ' + listCards(a.cards) + ' from ' + name(state, d.target) + '.';
      sec[d.target] = sec[d.player];
      log(state, name(state, d.player) + ' audits ' + name(state, d.target) + ' and takes ' + d.count + ' cards.', { kind: 'steal', p: d.player, q: d.target, total: d.count, secret: sec });
    },
    give_cards(state, d, a) {
      need(a.t === 'give', 'Choose ' + d.count + ' cards to hand over.');
      checkCards(state, d.player, a.cards, d.count);
      state.pending.shift();
      for (const k in a.cards) transfer(state, d.player, d.to, k, a.cards[k]);
      const sec = {};
      sec[d.player] = name(state, d.player) + ' gives ' + listCards(a.cards) + ' to ' + name(state, d.to) + '.';
      sec[d.to] = sec[d.player];
      log(state, name(state, d.player) + ' gives ' + d.count + ' card' + (d.count === 1 ? '' : 's') + ' to ' + name(state, d.to) + '.', { kind: 'steal', p: d.to, q: d.player, total: d.count, secret: sec });
    },
    fair_offer(state, d, a) {
      if (a.t === 'fair_done') { state.pending.shift(); return; }
      need(a.t === 'fair_give' && d.remaining.includes(a.target), 'Choose a player to offer to, or finish.');
      need(RES.includes(a.res) && state.players[d.player].hand[a.res] > 0, 'Offer one of your resources.');
      d.remaining = d.remaining.filter((q) => q !== a.target);
      const th = state.players[a.target].hand;
      const have = GOODS.filter((g) => th[g] > 0);
      if (!have.length) {
        log(state, name(state, a.target) + ' has no commodities; ' + name(state, d.player) + ' keeps their ' + LABEL[a.res].toLowerCase() + '.', { kind: 'trade', p: d.player });
        return;
      }
      transfer(state, d.player, a.target, a.res, 1);
      if (have.length === 1) fairReturn(state, a.target, d.player, have[0], a.res);
      else state.pending.unshift({ type: 'fair_return', player: a.target, to: d.player, got: a.res });
    },
    fair_return(state, d, a) {
      need(a.t === 'fair_return' && GOODS.includes(a.goods) && state.players[d.player].hand[a.goods] > 0, 'Choose a commodity to hand over.');
      state.pending.shift();
      fairReturn(state, d.player, d.to, a.goods, d.got);
    },
    treason_remove(state, d, a) {
      need(a.t === 'remove_knight' && d.options.includes(a.v) && state.knights[a.v] && state.knights[a.v].p === d.player, 'Choose which of your knights to remove.');
      state.pending.shift();
      removeForTreason(state, d.player, a.v, d.by);
    },
    treason_place(state, d, a) {
      if (a.t === 'skip') { state.pending.shift(); return; }
      need(a.t === 'post_knight' && d.ranks.includes(a.rank), 'Choose a rank you have available.');
      need(postSpots(state, d.player).includes(a.v), 'Knights must stand on an empty intersection connected to one of your roads.');
      state.pending.shift();
      placeKnight(state, a.v, d.player, a.rank, d.active);
      if (d.active) state.knights[a.v].fresh = true;
      log(state, name(state, d.player) + ' posts a ' + BH.RANK[a.rank] + '.', { kind: 'knight', p: d.player, v: a.v });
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
          log(state, name(state, p) + ' lays a road.', { kind: 'build', p, e: a.e, piece: 'road' });
          break;
        case 'build_settlement':
          need(E.pieces(state, p).settlements > 0, 'You have no settlement pieces left.');
          need(E.settlementSpots(state, p).includes(a.v), 'Settlements need an empty intersection on your road, two edges from any other building.');
          pay(state, p, COST.settlement);
          state.buildings[a.v] = { p, type: 'settlement', wall: false, hall: null, ruin: false };
          log(state, name(state, p) + ' founds a settlement.', { kind: 'build', p, v: a.v, piece: 'settlement' });
          break;
        case 'build_city':
          need(E.citySpots(state, p).includes(a.v), 'Pick one of your settlements to raise into a city.');
          pay(state, p, COST.city);
          upgrade(state, p, a.v);
          break;
        case 'build_wall':
          need(E.wallSpots(state, p).includes(a.v), 'City walls go around a city that has none (3 at most).');
          pay(state, p, COST.wall);
          state.buildings[a.v].wall = true;
          log(state, name(state, p) + ' raises a city wall.', { kind: 'build', p, v: a.v, piece: 'wall' });
          break;
        case 'recruit':
          need(E.pieces(state, p).knights[1] > 0, 'Both of your basic knights are in play. Promote one first.');
          need(E.recruitSpots(state, p).includes(a.v), 'Knights must stand on an empty intersection connected to one of your roads.');
          pay(state, p, COST.recruit);
          placeKnight(state, a.v, p, 1, false);
          log(state, name(state, p) + ' recruits a Basic.', { kind: 'knight', p, v: a.v, recruit: true });
          break;
        case 'promote':
          need(E.canPromote(state, p, a.v), promoteWhyNot(state, p, a.v));
          doPromote(state, p, a.v, false);
          break;
        case 'activate': {
          const g = state.knights[a.v];
          need(g && g.p === p && !g.active, 'Pick one of your inactive knights.');
          pay(state, p, COST.activate);
          g.active = true;
          g.fresh = true;
          log(state, name(state, p) + ' activates a ' + BH.RANK[g.rank] + '.', { kind: 'knight', p, v: a.v });
          break;
        }
        case 'knight_move': {
          need(E.knightMoves(state, p, a.from).includes(a.to), 'That knight cannot move there.');
          const g = state.knights[a.from];
          state.knights[a.from] = null;
          g.active = false;
          state.knights[a.to] = g;
          log(state, name(state, p) + ' moves a knight to a new post.', { kind: 'knight', p, v: a.to });
          break;
        }
        case 'knight_displace': {
          need(E.knightDisplacements(state, p, a.from).includes(a.to), 'That knight cannot displace another player\'s knight there.');
          const g = state.knights[a.from];
          const owner = state.knights[a.to].p;
          state.knights[a.from] = null;
          const r = displaceKnight(state, a.to, p);
          g.active = false;
          state.knights[a.to] = g;
          log(state, name(state, p) + '\'s ' + BH.RANK[g.rank] + ' displaces ' + name(state, owner) + '\'s ' + BH.RANK[r.g.rank] + '.', { kind: 'knight', p, v: a.to });
          const opts = r.opts.filter((w) => !occupied(state, w));
          if (opts.length) state.pending.unshift({ type: 'relocate_knight', player: owner, knight: r.g, from: a.to, options: opts });
          else log(state, name(state, owner) + '\'s knight has nowhere to go and returns to their supply.', { kind: 'knight', p: owner });
          break;
        }
        case 'knight_chase': {
          need(E.canChase(state, p, a.from), 'Only a activated knight standing beside the robber can chase it off.');
          state.knights[a.from].active = false;
          log(state, name(state, p) + '\'s knight chases the robber away.', { kind: 'knight', p, v: a.from });
          state.pending.unshift({ type: 'move_robber', player: p, reason: 'chase' });
          break;
        }
        case 'improve':
          need(TRACK_IDS.includes(a.track), 'Unknown track.');
          doImprove(state, p, a.track, 0);
          break;
        case 'supply_trade': {
          need(ALL.includes(a.give) && ALL.includes(a.get) && a.give !== a.get, 'Choose what to give and what to take.');
          const ratio = E.tradeRatio(state, p, a.give);
          need(pl.hand[a.give] >= ratio, 'You need ' + ratio + ' ' + LABEL[a.give].toLowerCase() + ' for that trade.');
          need(state.supply[a.get] > 0, 'The supply has no ' + LABEL[a.get].toLowerCase() + ' left.');
          pl.hand[a.give] -= ratio;
          state.supply[a.give] += ratio;
          gain(state, p, a.get, 1);
          log(state, name(state, p) + ' trades ' + ratio + ' ' + LABEL[a.give].toLowerCase() + ' to the supply for 1 ' + LABEL[a.get].toLowerCase() + '.', { kind: 'trade', p, paid: ratio });
          break;
        }
        case 'offer_trade': {
          need(state.p2 == null, 'Player 2 may not trade with other players, only with the supply.');
          need(state.players[a.to] && a.to !== p, 'Choose a player to trade with.');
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
          // in a paired game player 1's end hands over to player 2; player 2's end passes the turn on
          state.steps.push({ t: state.paired && state.p2 == null ? 'pair' : 'endturn' });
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
    const g = state.knights[v];
    if (!g || g.p !== p) return 'Pick one of your knights.';
    if (g.rank >= 3) return 'Mighty knights are the highest strength.';
    if (g.promoted) return 'A knight can only be promoted once per turn.';
    if (g.rank === 2 && state.players[p].tracks.politics < 3) return 'You need the Fortress (Politics 3) to promote a strong knight to mighty.';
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
   * (discard, give, guild_dues) and player-to-player offers are not enumerated; see E.sampleCards. */
  E.actions = function (state) {
    const d = E.decision(state);
    const p = d.player;
    const out = [];
    switch (d.type) {
      case 'setup_building':
        for (const v of E.setupSpots(state)) out.push({ t: 'place_building', v });
        break;
      case 'setup_road':
        for (const e of T(state).verts[d.v].edges) if (state.roads[e] == null) out.push({ t: 'place_road', e });
        break;
      case 'preroll':
        out.push({ t: 'roll' });
        if (state.players[p].cards.includes('alchemy')) {
          for (const o of E.playOptions(state, p, 'alchemy')) out.push(Object.assign({ t: 'play', card: 'alchemy' }, o));
        }
        break;
      case 'move_robber':
        for (const h of T(state).hexes) if (h.id !== state.robber) out.push({ t: 'move_robber', hex: h.id });
        break;
      case 'steal':
        for (const q of d.options) out.push({ t: 'steal', target: q });
        break;
      case 'pick_resource':
        for (const r of RES) if (state.supply[r] > 0) out.push({ t: 'pick', res: r });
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
      case 'relocate_knight':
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
      case 'espionage_pick':
        for (const c of new Set(state.players[d.target].cards)) out.push({ t: 'espionage_take', card: c });
        out.push({ t: 'skip' });
        break;
      case 'fair_offer':
        for (const q of d.remaining) for (const r of RES) if (state.players[p].hand[r] > 0) out.push({ t: 'fair_give', target: q, res: r });
        out.push({ t: 'fair_done' });
        break;
      case 'fair_return':
        for (const g of GOODS) if (state.players[p].hand[g] > 0) out.push({ t: 'fair_return', goods: g });
        break;
      case 'treason_remove':
        for (const v of d.options) out.push({ t: 'remove_knight', v });
        break;
      case 'treason_place':
        for (const v of postSpots(state, p)) for (const r of d.ranks) out.push({ t: 'post_knight', v, rank: r });
        out.push({ t: 'skip' });
        break;
      case 'main': {
        const pl = state.players[p];
        out.push({ t: 'end_turn' });
        if (E.canAfford(state, p, COST.road)) for (const e of E.roadSpots(state, p)) out.push({ t: 'build_road', e });
        if (E.canAfford(state, p, COST.settlement)) for (const v of E.settlementSpots(state, p)) out.push({ t: 'build_settlement', v });
        if (E.canAfford(state, p, COST.city)) for (const v of E.citySpots(state, p)) out.push({ t: 'build_city', v });
        if (E.canAfford(state, p, COST.wall)) for (const v of E.wallSpots(state, p)) out.push({ t: 'build_wall', v });
        if (E.canAfford(state, p, COST.recruit)) for (const v of E.recruitSpots(state, p)) out.push({ t: 'recruit', v });
        if (E.canAfford(state, p, COST.promote)) for (const v of E.promotable(state, p)) out.push({ t: 'promote', v });
        if (E.canAfford(state, p, COST.activate)) for (const v of E.activatable(state, p)) out.push({ t: 'activate', v });
        for (const v of E.myKnights(state, p)) {
          if (!E.canAct(state, p, v)) continue;
          for (const to of E.knightMoves(state, p, v)) out.push({ t: 'knight_move', from: v, to });
          for (const to of E.knightDisplacements(state, p, v)) out.push({ t: 'knight_displace', from: v, to });
          if (E.canChase(state, p, v)) out.push({ t: 'knight_chase', from: v });
        }
        for (const t of TRACK_IDS) if (E.improveInfo(state, p, t, 0).ok) out.push({ t: 'improve', track: t });
        for (const g of ALL) {
          if (pl.hand[g] < E.tradeRatio(state, p, g)) continue;
          for (const r of ALL) if (r !== g && state.supply[r] > 0) out.push({ t: 'supply_trade', give: g, get: r });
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
