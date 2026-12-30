/* Corsair Reach (the explorers & pirates game) — rules engine (EP.E). See src/ep/SPEC.md.
 *
 * The whole game is one JSON-serialisable `state`. Whoever must act next is described by
 * E.decision(state) (its `p` names the player; `player` is the same number, for code written for the
 * other games); they answer with E.apply(state, action), which throws an Error with .rule = true when
 * the action is illegal (use E.tryApply to test first). state.pending is a queue of decisions that
 * interrupt normal play (discards, pirate placement, steals, trade replies).
 *
 * Public API
 *   Game:      newGame(opts), decision(state), apply(state, a), tryApply(state, a) -> {ok, error},
 *              actions(state), randomAction(state, box), clone(state, keepLog), viewFor(state, p),
 *              sampleCards(hand, count, box)
 *   Board:     topo(state), isLand(state, h), isSea(state, h), vertexBuildable(state, v, p),
 *              edgeBuildable(state, e, p), shipEdgeOk(state, e), explores(state, e), isCoastal(state, v),
 *              anchors(state) -> [top, bottom], startVerts(state), noPirateHexes(state), onFrame(state, h)
 *   Players:   handSize(state, p), discardCount(state, p), canAfford(state, p, cost), pieces(state, p),
 *              vp(state, p), vpBreakdown(state, p), abilities(state, p) -> {swift, pirate:[n...], fastgold},
 *              pips(state, p), production(state, sum) -> {gains:[hand], gold:[n]}, missionHolder(state, m)
 *   Spots:     harborSpots(state), setupSpots(state), roadSpots(state, p), settlementSpots(state, p),
 *              harborUpgradeSpots(state, p), shipSpots(state, p), shipBuildOptions(state, p) -> [{e, scrap?}],
 *              settlerTargets(state, p) / crewTargets(state, p) -> [{to:{v}|{ship}, evict?}],
 *              pirateHexes(state), pirateVictims(state, p, hex)
 *   Ships:     ship(state, id), shipsOn(state, e), shipMP(state, id), shipMoveTargets(state, id) ->
 *              [{e, cost, tribute, explores}], battleReady(state, p) -> [shipId], loadOptions(state, id) ->
 *              [ready-to-apply actions], cargoUsed(cargo)
 *   Misc:      emptyHand(), sumHand(hand), listCards(cards), orderFrom(state, p)
 *   Turns:     second(state) -> seat of this turn's player 2 (-1 unless 5 to 8 players), actor(state) -> the seat
 *              whose turn-part it is (player 2 while state.p2 is set, else state.cur)
 *
 * Five to eight players (the paired-players turn): state.paired is true and every turn has two players.
 * Player 1 (state.cur) plays a whole turn: production, action, movement. Unless they won, player 2 (the
 * third seat to their left, the fourth with 7-8, E.second) then takes an action phase and a movement phase of their own: no
 * roll, no trades with other players, everything else as usual (supply trades, gold buys, Fast Gold,
 * building, sailing and everything ships do). While they do, state.p2 holds their seat and E.decision
 * names them with `paired: true`. Their end_turn passes the turn to the next seat. Per-turn limits (gold
 * buys, Fast Gold, the fish roll, ship movement and tribute, ships built this turn) count per part.
 * Seven or eight players play this project's own 7-8 box (EP.HUGE, EP.CHART_HUGE; state.huge is true) with
 * everything above; a state without `huge` (saved before there was one) is not huge.
 *
 * Decisions (E.decision): setup_harbor, setup_settlement, setup_road {v}, setup_ship {v}, roll,
 *   discard {count}, place_pirate {reason:'seven'|'chase'}, steal {options, hex}, action, movement,
 *   trade_response {from, give, get, offer}, over. (action and movement carry paired: true during player 2's part.)
 * Actions ({type, ...}): place {v}|{e}, roll {fixed?:[a,b]}, discard {cards}, pirate {hex}, steal {victim},
 *   build_road {e}, build_settlement {v}, build_harbor {v}, build_ship {e, scrap?}, build_settler {to, evict?},
 *   build_crew {to, evict?}, supply_trade {give, get}, gold_buy {get}, fast_gold {give},
 *   offer_trade {to: p|'all', give, get}, trade_reply {accept}, end_actions, buy_move {ship},
 *   move_ship {ship, e}, chase {ship, fixed?}, fish_roll {fixed?}, exchange {ship, v, toShip, toHarbor},
 *   crew_to_lair {ship, hex}, crew_to_farm {ship, hex}, load_spice {ship, hex}, load_fish {ship, hex},
 *   load_crew {ship, hex}, deliver {ship}, settle {ship, v}, end_turn {fixed?:[dice for lair rolls]}.
 *   `fixed` dice are for tests; an online server should strip them.
 */
(function (root) {
  'use strict';
  const EP = root.EP;
  const BH = root.BH;
  const E = (EP.E = {});
  const { RES, LABEL, TERRAIN, COST, LIMITS, SIZE, MISSIONS, MISSION_IDS, SPICE } = EP;
  const T = (state) => EP.topo(state.grid);
  const GOODS = RES.concat(['gold']);

  // ---------------------------------------------------------------- helpers
  const emptyHand = () => ({ wood: 0, brick: 0, wool: 0, wheat: 0, ore: 0 });
  const sumHand = (h) => { let n = h.hidden || 0; for (const k of RES) n += h[k] || 0; return n; };
  const fail = (msg) => { const e = new Error(msg); e.rule = true; throw e; };
  const need = (cond, msg) => { if (!cond) fail(msg); };
  const name = (state, p) => state.players[p].name;
  const low = (r) => LABEL[r].toLowerCase();
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const listCards = (cards) => GOODS.filter((k) => cards[k]).map((k) => cards[k] + ' ' + low(k)).join(', ') || 'nothing';
  const cargoUsed = (cargo) => cargo.reduce((n, c) => n + (SIZE[c] || 0), 0);
  const isInt = (x) => Number.isInteger(x);
  const PIECE = { settler: 'settler', crew: 'crew', fish: 'fish haul', spice: 'spice sack' };

  E.emptyHand = emptyHand;
  E.sumHand = sumHand;
  E.listCards = listCards;
  E.cargoUsed = cargoUsed;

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

  // the seat that is (or will be) player 2 this turn: three to the left of player 1 (four with 7-8, so the
  // pairs keep spreading round the table); -1 with 3-4 players
  E.second = (state) => (state.paired ? (state.cur + (state.huge ? 4 : 3)) % state.players.length : -1);
  // whose turn-part it is: player 2 while their part is under way, else player 1
  const actor = (state) => (state.p2 != null ? state.p2 : state.cur);
  E.actor = actor;

  function hexWord(state, h) {
    const x = state.hexes[h];
    if (x.hidden) return 'unexplored waters';
    if (x.terrain === 'fish') return 'fish shoal (' + x.shoal + ')';
    if (x.terrain === 'spice') return SPICE[x.spice].name + ' spice farm';
    return TERRAIN[x.terrain].name.toLowerCase() + (x.num ? ' (' + x.num + ')' : '');
  }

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
    if (defs.length < 3 || defs.length > EP.MAX_PLAYERS) throw new Error('Corsair Reach is for 3 to 8 players.');
    // 5-6 players: the extension's chart and components, and the paired-players turn; 7-8 players: this
    // project's own bigger chart and box, with the paired-players turn too
    const kit = EP.boxFor(defs.length);
    const state = {
      version: 1, game: 'explorers', seed, rng: seed,
      artSeed: (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) % 9973,
      target: opts.target || EP.TARGET,
      grid: null, hexes: null, bags: null, council: -1,
      buildings: null, roads: null, ships: [], nextShip: 1, pirate: null,
      cargo: { fish: kit.fishHauls, spice: kit.spiceSacks },
      supply: kit.supply,
      missions: {}, missionAt: {}, arrivals: 0,
      players: [],
      phase: 'setup', step: null, setup: null, turn: 0, cur: 0, first: 0, paired: kit.big, huge: kit.huge, p2: null,
      dice: null, rolls: new Array(13).fill(0), flags: freshFlags(), captured: [],
      pending: [], winner: null, lastTrade: null, log: [], seq: 0,
    };
    const board = EP.generateBoard(state, Object.assign({}, opts.board || {}, { players: defs.length }));
    state.grid = board.grid;
    state.hexes = board.hexes;
    state.bags = board.bags;
    state.council = board.council;
    const topo = T(state);
    state.buildings = new Array(topo.verts.length).fill(null);
    state.roads = new Array(topo.edges.length).fill(null);
    defs.forEach((d, i) => {
      state.players.push({
        id: i, name: d.name, color: d.color, bot: d.bot || null,
        hand: emptyHand(), gold: EP.START_GOLD, farms: [], sacks: [],
      });
    });
    for (const m of MISSION_IDS) {
      state.missions[m] = state.players.map(() => 0);
      state.missionAt[m] = state.players.map(() => 0);
    }
    state.first = opts.first == null ? BH.randInt(state, state.players.length) : opts.first;
    state.cur = state.first;
    const order = orderFrom(state, state.first);
    state.setup = { order: order.concat(order.slice().reverse(), order), i: 0, stage: 'harbor', harbor: {}, settlement: {} };
    log(state, 'A new chart of the Reach is unrolled. First to ' + state.target + ' victory points on their own turn wins. '
      + 'Everyone starts with ' + EP.START_GOLD + ' gold. ' + name(state, state.first) + ' goes first.'
      + (state.paired ? ' With ' + defs.length + ' players every turn is shared: after each turn the ' + (state.huge ? 'fourth' : 'third') + ' player to the left takes an action phase and a movement phase of their own.' : ''), { kind: 'info' });
    return state;
  };

  function freshFlags() {
    return { goldBuys: 0, fastGold: 0, fishRolled: false, activeShip: null, offers: 0 };
  }

  E.clone = function (state, keepLog) {
    const l = state.log, tally = state.tally;
    state.log = null;
    if (!keepLog) state.tally = null; // a trial copy keeps no recap tally either
    const c = JSON.parse(JSON.stringify(state));
    state.log = l;
    if (!keepLog) { if (tally === undefined) delete state.tally; else state.tally = tally; }
    c.log = keepLog && l ? l.slice() : null;
    return c;
  };

  /* What player p may know: rival resource hands become a hidden count, the region bags and the lair
   * stack become counts, and the dice generator is removed. Gold, missions, ships and cargo are public.
   * Pass -1 for an onlooker. Queries and E.decision still work on the copy. */
  E.viewFor = function (state, p) {
    const l = state.log;
    state.log = null;
    const v = JSON.parse(JSON.stringify(state));
    state.log = l;
    delete v.rng;
    delete v.seed;
    if (state.phase !== 'over') delete v.tally; // the recap tally counts hidden points
    v.players.forEach((pl, q) => {
      if (q === p) return;
      const n = sumHand(pl.hand);
      pl.hand = emptyHand();
      pl.hand.hidden = n;
    });
    const b = state.bags;
    v.bags = {
      parrot: { tiles: b.parrot.tiles.length, discs: b.parrot.discs.length },
      goose: { tiles: b.goose.tiles.length, discs: b.goose.discs.length },
      lairs: b.lairs.length,
    };
    v.log = (l || []).slice(-160).map((en) => {
      const o = Object.assign({}, en);
      if (o.secret) { if (o.secret[p]) { o.text = o.secret[p]; o.priv = true; } delete o.secret; }
      return o;
    });
    return v;
  };

  // ---------------------------------------------------------------- board queries
  E.topo = T;
  const hidden = (state, h) => state.hexes[h].hidden;
  E.isLand = (state, h) => { const x = state.hexes[h]; return !!x && !x.hidden && !!(TERRAIN[x.terrain] && TERRAIN[x.terrain].land); };
  E.isSea = (state, h) => { const x = state.hexes[h]; return !!x && !x.hidden && (x.terrain === 'sea' || x.terrain === 'fish'); };

  // a hex that keeps p from building on its corners and edges
  function blocks(state, h, p) {
    const x = state.hexes[h];
    if (x.hidden) return true;
    if (x.terrain === 'gold') return !(x.lair && x.lair.captured);
    if (x.terrain === 'spice') return !(x.crews && x.crews.includes(p));
    return false;
  }
  E.vertexBuildable = function (state, v, p) {
    const hs = T(state).verts[v].hexes;
    return hs.some((h) => E.isLand(state, h)) && !hs.some((h) => blocks(state, h, p));
  };
  E.edgeBuildable = function (state, e, p) {
    const hs = T(state).edges[e].hexes;
    return hs.some((h) => E.isLand(state, h)) && !hs.some((h) => blocks(state, h, p));
  };
  E.shipEdgeOk = (state, e) => T(state).edges[e].hexes.some((h) => E.isSea(state, h));
  E.explores = function (state, e) {
    const topo = T(state);
    const ed = topo.edges[e];
    return topo.verts[ed.a].hexes.some((h) => hidden(state, h)) || topo.verts[ed.b].hexes.some((h) => hidden(state, h));
  };
  E.isCoastal = (state, v) => T(state).verts[v].hexes.some((h) => E.isSea(state, h));

  const isStartHex = (state, h) => state.hexes[h].region === 'start';
  E.startVerts = (state) => T(state).verts.filter((v) => v.hexes.some((h) => isStartHex(state, h))).map((v) => v.id);
  E.harborSpots = function (state) {
    return T(state).verts.filter((v) => v.hexes.some((h) => isStartHex(state, h))
      && v.hexes.some((h) => { const t = state.hexes[h].terrain; return !hidden(state, h) && (t === 'sea' || t === 'fish' || t === 'council'); })).map((v) => v.id);
  };
  E.anchors = function (state) {
    const topo = T(state);
    const vs = topo.hexes[state.council].v.slice().sort((a, b) => topo.verts[a].y - topo.verts[b].y);
    return [vs[0], vs[vs.length - 1]];
  };
  E.noPirateHexes = function (state) {
    const out = [];
    state.hexes.forEach((x, h) => {
      if (E.isSea(state, h) && T(state).hexes[h].adj.some((a) => isStartHex(state, a))) out.push(h);
    });
    return out;
  };

  function distanceOk(state, v) {
    if (state.buildings[v]) return false;
    return !T(state).verts[v].adj.some((u) => state.buildings[u]);
  }
  const ownAt = (state, v, p) => { const b = state.buildings[v]; return !!(b && b.p === p); };
  const rivalAt = (state, v, p) => { const b = state.buildings[v]; return !!(b && b.p !== p); };
  const ownHarborAt = (state, v, p) => { const b = state.buildings[v]; return !!(b && b.p === p && b.kind === 'harbor'); };

  // ---------------------------------------------------------------- ships
  E.ship = (state, id) => state.ships.find((s) => s.id === id) || null;
  E.shipsOn = (state, e) => state.ships.filter((s) => s.e === e);
  const shipEnds = (state, s) => { const ed = T(state).edges[s.e]; return [ed.a, ed.b]; };
  // the hexes at either end of a ship's edge
  function shipHexes(state, s) {
    const topo = T(state);
    const out = [];
    for (const v of shipEnds(state, s)) for (const h of topo.verts[v].hexes) if (!out.includes(h)) out.push(h);
    return out.sort((a, b) => a - b);
  }
  // own harbor settlement at one end of the ship's edge (or -1)
  function shipHarbor(state, s) {
    for (const v of shipEnds(state, s)) if (ownHarborAt(state, v, s.p)) return v;
    return -1;
  }
  const touchesHarbor = (state, s) => shipHarbor(state, s) >= 0;

  // ---------------------------------------------------------------- player queries
  E.handSize = (state, p) => sumHand(state.players[p].hand);
  E.discardCount = (state, p) => { const h = E.handSize(state, p); return h > 7 ? Math.floor(h / 2) : 0; };
  E.canAfford = function (state, p, cost) {
    const pl = state.players[p];
    for (const k in cost) {
      const have = k === 'gold' ? pl.gold : pl.hand[k] || 0;
      if (have < cost[k]) return false;
    }
    return true;
  };

  E.pieces = function (state, p) {
    const used = { roads: 0, settlements: 0, harbors: 0, ships: 0, settlers: 0, crews: 0 };
    const count = (cargo) => { for (const c of cargo) { if (c === 'settler') used.settlers++; else if (c === 'crew') used.crews++; } };
    for (const r of state.roads) if (r === p) used.roads++;
    for (const b of state.buildings) {
      if (!b || b.p !== p) continue;
      if (b.kind === 'harbor') { used.harbors++; count(b.cargo || []); } else used.settlements++;
    }
    for (const s of state.ships) if (s.p === p) { used.ships++; count(s.cargo); }
    for (const x of state.hexes) {
      if (x.lair) for (const q of x.lair.crews) if (q === p) used.crews++;
      if (x.crews) for (const q of x.crews) if (q === p) used.crews++;
    }
    const out = {};
    for (const k in used) out[k] = LIMITS[k] - used[k];
    return out;
  };

  E.abilities = function (state, p) {
    const out = { swift: 0, pirate: [], fastgold: 0 };
    state.hexes.forEach((x) => {
      if (x.terrain !== 'spice' || !x.crews || !x.crews.includes(p)) return;
      if (x.spice === 'swift') out.swift++;
      else if (x.spice === 'fastgold') out.fastgold++;
      else if (x.spice === 'pirate') out.pirate.push(x.bonus);
    });
    out.pirate.sort((a, b) => b - a);
    return out;
  };

  E.missionHolder = function (state, m) {
    const pos = state.missions[m];
    let best = null;
    for (let p = 0; p < pos.length; p++) {
      if (pos[p] < 1) continue;
      if (best == null || pos[p] > pos[best] || (pos[p] === pos[best] && state.missionAt[m][p] < state.missionAt[m][best])) best = p;
    }
    return best;
  };

  E.vpBreakdown = function (state, p) {
    const out = { settlements: 0, harbors: 0, lairs: 0, fish: 0, spice: 0, tiles: 0, total: 0 };
    for (const b of state.buildings) {
      if (!b || b.p !== p) continue;
      if (b.kind === 'harbor') out.harbors += EP.VP.harbor; else out.settlements += EP.VP.settlement;
    }
    for (const m of MISSION_IDS) {
      out[m] = MISSIONS[m].vp[state.missions[m][p]];
      if (E.missionHolder(state, m) === p) out.tiles += EP.VP.bonusTile;
    }
    out.total = out.settlements + out.harbors + out.lairs + out.fish + out.spice + out.tiles;
    return out;
  };
  E.vp = (state, p) => E.vpBreakdown(state, p).total;

  /* Raw yield of a dice sum, before any supply shortage: {gains:[hand per player], gold:[per player]}. */
  E.production = function (state, sum) {
    const topo = T(state);
    const gains = state.players.map(() => emptyHand());
    const gold = state.players.map(() => 0);
    state.hexes.forEach((hx, h) => {
      if (hx.hidden || !hx.num || hx.num !== sum) return;
      const isGold = hx.terrain === 'gold';
      if (isGold && !(hx.lair && hx.lair.captured)) return;
      const res = TERRAIN[hx.terrain].res;
      if (!res && !isGold) return;
      for (const v of topo.hexes[h].v) {
        const b = state.buildings[v];
        if (!b) continue;
        if (isGold) gold[b.p] += 2; else gains[b.p][res] += 1;
      }
    });
    return { gains, gold };
  };

  /* Expected pips per resource (and gold, counting 2 gold per pip) for p's buildings. */
  E.pips = function (state, p) {
    const topo = T(state);
    const out = { wood: 0, brick: 0, wool: 0, wheat: 0, ore: 0, gold: 0 };
    state.buildings.forEach((b, v) => {
      if (!b || b.p !== p) return;
      for (const h of topo.verts[v].hexes) {
        const hx = state.hexes[h];
        if (hx.hidden || !hx.num) continue;
        if (hx.terrain === 'gold') { if (hx.lair && hx.lair.captured) out.gold += 2 * (BH.PIPS[hx.num] || 0); continue; }
        const res = TERRAIN[hx.terrain].res;
        if (res) out[res] += BH.PIPS[hx.num] || 0;
      }
    });
    return out;
  };

  // ---------------------------------------------------------------- placement spots
  function setupInfo(state) {
    if (state.phase !== 'setup') return null;
    const s = state.setup;
    const n = state.players.length;
    const round = s.i < n ? 1 : s.i < 2 * n ? 2 : 3;
    return { p: s.order[s.i], round, stage: s.stage };
  }

  E.setupSpots = function (state) {
    const info = setupInfo(state);
    if (!info) return [];
    const topo = T(state);
    const p = info.p;
    if (info.stage === 'harbor') return E.harborSpots(state).filter((v) => distanceOk(state, v) && E.vertexBuildable(state, v, p));
    if (info.stage === 'settlement') return E.startVerts(state).filter((v) => distanceOk(state, v) && E.vertexBuildable(state, v, p));
    if (info.stage === 'road') {
      const v = state.setup.settlement[p];
      return topo.verts[v].edges.filter((e) => state.roads[e] == null && E.edgeBuildable(state, e, p));
    }
    if (info.stage === 'ship') {
      const v = state.setup.harbor[p];
      return topo.verts[v].edges.filter((e) => E.shipEdgeOk(state, e) && !E.shipsOn(state, e).length);
    }
    return [];
  };

  E.roadSpots = function (state, p) {
    if (E.pieces(state, p).roads <= 0) return [];
    const topo = T(state);
    const out = [];
    for (const ed of topo.edges) {
      if (state.roads[ed.id] != null || !E.edgeBuildable(state, ed.id, p)) continue;
      let ok = false;
      for (const v of [ed.a, ed.b]) {
        if (ownAt(state, v, p)) { ok = true; break; }
        if (rivalAt(state, v, p)) continue;
        if (topo.verts[v].edges.some((x) => x !== ed.id && state.roads[x] === p)) { ok = true; break; }
      }
      if (ok) out.push(ed.id);
    }
    return out;
  };

  E.settlementSpots = function (state, p) {
    if (E.pieces(state, p).settlements <= 0) return [];
    const topo = T(state);
    const out = [];
    for (const v of topo.verts) {
      if (!distanceOk(state, v.id) || !E.vertexBuildable(state, v.id, p)) continue;
      if (v.edges.some((e) => state.roads[e] === p)) out.push(v.id);
    }
    return out;
  };

  E.harborUpgradeSpots = function (state, p) {
    if (E.pieces(state, p).harbors <= 0) return [];
    const out = [];
    state.buildings.forEach((b, v) => { if (b && b.p === p && b.kind === 'settlement' && E.isCoastal(state, v)) out.push(v); });
    return out;
  };

  // empty sea edges touching one of p's harbor settlements (ignoring ship `skip`, the one being scrapped):
  // new ships are only ever placed on an empty edge (up to 2 may share an edge only by sailing there)
  function shipBuildEdges(state, p, skip) {
    const topo = T(state);
    const out = [];
    state.buildings.forEach((b, v) => {
      if (!b || b.p !== p || b.kind !== 'harbor') return;
      for (const e of topo.verts[v].edges) {
        if (out.includes(e) || !E.shipEdgeOk(state, e)) continue;
        if (state.ships.some((s) => s.e === e && s.id !== skip)) continue;
        out.push(e);
      }
    });
    return out.sort((a, b) => a - b);
  }
  /* Every way p could place a new ship: [{e}] while ships are left in the supply, else [{e, scrap}] naming a
   * ship on the board to scrap. */
  E.shipBuildOptions = function (state, p) {
    if (E.pieces(state, p).ships > 0) return shipBuildEdges(state, p, null).map((e) => ({ e }));
    const out = [];
    for (const s of state.ships) if (s.p === p) for (const e of shipBuildEdges(state, p, s.id)) out.push({ e, scrap: s.id });
    return out;
  };
  E.shipSpots = function (state, p) {
    const set = new Set(E.shipBuildOptions(state, p).map((o) => o.e));
    return Array.from(set).sort((a, b) => a - b);
  };

  // harbor settlements of p and ships of p touching one of them: where new settlers and crews go
  function homePlaces(state, p) {
    const out = [];
    state.buildings.forEach((b, v) => { if (b && b.p === p && b.kind === 'harbor') out.push({ to: { v }, cargo: b.cargo, cap: EP.HARBOR_SLOTS }); });
    for (const s of state.ships) if (s.p === p && touchesHarbor(state, s)) out.push({ to: { ship: s.id }, cargo: s.cargo, cap: EP.SHIP_SLOTS });
    return out;
  }
  function pieceTargets(state, p, piece) {
    const left = E.pieces(state, p)[piece === 'settler' ? 'settlers' : 'crews'];
    if (left <= 0) return [];
    const size = SIZE[piece];
    const places = homePlaces(state, p);
    const room = places.filter((pl) => pl.cap - cargoUsed(pl.cargo) >= size).map((pl) => ({ to: pl.to }));
    if (room.length) return room;
    // no room anywhere: one piece in one of those places may be sent back first
    const out = [];
    for (const pl of places) {
      const kinds = Array.from(new Set(pl.cargo));
      for (const k of kinds) {
        const rest = pl.cargo.slice();
        rest.splice(rest.indexOf(k), 1);
        if (pl.cap - cargoUsed(rest) >= size) out.push({ to: pl.to, evict: k });
      }
    }
    return out;
  }
  E.settlerTargets = (state, p) => pieceTargets(state, p, 'settler');
  E.crewTargets = (state, p) => pieceTargets(state, p, 'crew');

  // the sea hex printed on the frame (east tip): ships sail its edges, no pirate ship may be placed there.
  // (Games saved before the hex carried `frame` are recognised by its place on the chart.)
  E.onFrame = function (state, h) {
    const x = state.hexes[h];
    if (x.frame) return true;
    if (state.players && state.players.length >= 5) return false;   // the 5-6 and 7-8 charts always mark it
    const at = EP.CHART && EP.CHART.FRAME_SEA && EP.CHART.FRAME_SEA.split(',').map(Number);
    const g = state.grid[h];
    return !!(at && g && x.region == null && x.terrain === 'sea' && g.r === at[0] && g.q === (at[1] - at[0]) / 2);
  };
  E.pirateHexes = function (state) {
    const banned = new Set(E.noPirateHexes(state));
    const out = [];
    state.hexes.forEach((x, h) => {
      if (!E.isSea(state, h) || banned.has(h) || E.onFrame(state, h)) return;   // never on the frame
      if (state.pirate && state.pirate.hex === h) return;
      out.push(h);
    });
    return out;
  };
  // opponents of p with a ship on an edge of hex who have something to take (a resource card or gold)
  E.pirateVictims = function (state, p, hex) {
    const es = T(state).hexes[hex].e;
    const set = new Set();
    for (const s of state.ships) {
      if (s.p === p || !es.includes(s.e)) continue;
      const pl = state.players[s.p];
      if (sumHand(pl.hand) > 0 || pl.gold > 0) set.add(s.p);
    }
    return Array.from(set).sort((a, b) => a - b);
  };

  // ---------------------------------------------------------------- movement
  const inMovement = (state) => state.phase === 'play' && state.step === 'movement' && !state.pending.length;
  const baseMP = (state, p) => EP.SHIP_MP + E.abilities(state, p).swift;

  E.shipMP = function (state, id) {
    const s = E.ship(state, id);
    if (!s) return 0;
    if (state.phase === 'play' && state.step === 'movement' && s.p === actor(state)) return s.done ? 0 : s.mp;
    if (s.explored) return 0;   // built this turn on an edge that explored: no movement this turn
    return baseMP(state, s.p) + (s.extra ? EP.SHIP_MP_PAID - EP.SHIP_MP : 0);
  };

  // the pirate hex whose edges cost this ship tribute this turn (or -1)
  function tributeHex(state, s) {
    if (!state.pirate || state.pirate.p === s.p || s.tribute) return -1;
    return state.pirate.hex;
  }

  /* Breadth-first search over sea edges from the ship's edge. A path may pass edges holding ships, but
   * never continues from an edge that explores. Tracks whether the path touches the pirate hex. */
  function shipPaths(state, s, mp) {
    const topo = T(state);
    const n = topo.edges.length;
    const th = tributeHex(state, s);
    const P = th >= 0 ? new Set(topo.hexes[th].e) : null;
    const dist = [new Array(n).fill(-1), new Array(n).fill(-1)];
    const t0 = P && P.has(s.e) ? 1 : 0;
    dist[t0][s.e] = 0;
    const q = [[s.e, t0]];
    const okEdge = new Map();
    const sea = (e) => { let r = okEdge.get(e); if (r === undefined) { r = E.shipEdgeOk(state, e); okEdge.set(e, r); } return r; };
    for (let i = 0; i < q.length; i++) {
      const [e, t] = q[i];
      const d = dist[t][e];
      if (d >= mp) continue;
      if (e !== s.e && E.explores(state, e)) continue;
      const ed = topo.edges[e];
      for (const v of [ed.a, ed.b]) {
        for (const e2 of topo.verts[v].edges) {
          if (e2 === e || !sea(e2)) continue;
          const t2 = t || (P && P.has(e2)) ? 1 : 0;
          if (dist[t2][e2] >= 0) continue;
          dist[t2][e2] = d + 1;
          q.push([e2, t2]);
        }
      }
    }
    return dist;
  }

  /* Where ship `id` may sail now: [{e, cost, tribute, explores}] using the cheapest legal path (fewest
   * movement points, then no tribute). Empty outside its owner's movement phase or once it is done. */
  E.shipMoveTargets = function (state, id) {
    const s = E.ship(state, id);
    if (!s || !inMovement(state) || s.p !== actor(state) || s.done || s.mp <= 0) return [];
    const dist = shipPaths(state, s, s.mp);
    const canPay = state.players[s.p].gold >= 1;
    const out = [];
    for (let e = 0; e < dist[0].length; e++) {
      if (e === s.e) continue;
      const d0 = dist[0][e], d1 = canPay ? dist[1][e] : -1;
      if (d0 < 0 && d1 < 0) continue;
      if (state.ships.filter((x) => x.e === e && x.id !== s.id).length >= EP.EDGE_SHIPS) continue;
      let cost, tribute;
      if (d0 >= 0 && (d1 < 0 || d0 <= d1)) { cost = d0; tribute = false; } else { cost = d1; tribute = true; }
      out.push({ e, cost, tribute, explores: E.explores(state, e) });
    }
    return out;
  };

  E.battleReady = function (state, p) {
    if (!inMovement(state) || p !== actor(state) || !state.pirate || state.pirate.p === p) return [];
    const corners = T(state).hexes[state.pirate.hex].v;
    return state.ships.filter((s) => s.p === p && !s.moved && !s.tried && shipEnds(state, s).some((v) => corners.includes(v))).map((s) => s.id);
  };

  // every ready-to-apply load / unload / deliver / settle action for ship `id`
  E.loadOptions = function (state, id) {
    const s = E.ship(state, id);
    if (!s || !inMovement(state) || s.p !== actor(state)) return [];
    const p = s.p;
    const out = [];
    const free = EP.SHIP_SLOTS - cargoUsed(s.cargo);
    const crews = s.cargo.filter((c) => c === 'crew').length;
    // exchanges with a harbor settlement at one end
    for (const v of shipEnds(state, s)) {
      if (!ownHarborAt(state, v, p)) continue;
      const hc = state.buildings[v].cargo;
      const seen = new Set();
      const subsets = (arr, filter) => {
        const res = [];
        for (let mask = 0; mask < 1 << arr.length; mask++) {
          const pick = [];
          let ok = true;
          for (let i = 0; i < arr.length; i++) if (mask & (1 << i)) { if (!filter(arr[i])) ok = false; pick.push(arr[i]); }
          if (ok) res.push(pick.sort());
        }
        return res;
      };
      for (const toShip of subsets(hc, () => true)) {
        for (const toHarbor of subsets(s.cargo, () => true)) {
          if (!toShip.length && !toHarbor.length) continue;
          const key = toShip.join() + '|' + toHarbor.join();
          if (seen.has(key)) continue;
          seen.add(key);
          if (exchangeFits(hc, s.cargo, toShip, toHarbor)) out.push({ type: 'exchange', ship: id, v, toShip, toHarbor });
        }
      }
    }
    for (const h of shipHexes(state, s)) {
      const x = state.hexes[h];
      if (x.hidden) continue;
      if (x.terrain === 'gold' && x.lair) {
        if (!x.lair.captured && crews > 0 && x.lair.crews.length < EP.LAIR_CREWS) out.push({ type: 'crew_to_lair', ship: id, hex: h });
        if (x.lair.captured && x.lair.crews.includes(p) && free >= SIZE.crew) out.push({ type: 'load_crew', ship: id, hex: h });
      }
      if (x.terrain === 'spice') {
        if (crews > 0 && !x.crews.includes(p)) out.push({ type: 'crew_to_farm', ship: id, hex: h });
        if (x.crews.includes(p) && !x.taken.includes(p) && x.sacks > 0 && free >= SIZE.spice) out.push({ type: 'load_spice', ship: id, hex: h });
      }
      if (x.terrain === 'fish' && x.fish && free >= SIZE.fish) out.push({ type: 'load_fish', ship: id, hex: h });
    }
    if (s.cargo.some((c) => c === 'fish' || c === 'spice') && shipEnds(state, s).some((v) => E.anchors(state).includes(v))) out.push({ type: 'deliver', ship: id });
    if (s.cargo.includes('settler') && E.pieces(state, p).settlements > 0) {
      for (const v of shipEnds(state, s)) if (distanceOk(state, v) && E.vertexBuildable(state, v, p)) out.push({ type: 'settle', ship: id, v });
    }
    return out;
  };

  function takeOut(cargo, pieces) {
    const rest = cargo.slice();
    for (const c of pieces) {
      const i = rest.indexOf(c);
      if (i < 0) return null;
      rest.splice(i, 1);
    }
    return rest;
  }
  // a harbor settlement and a ship each hold 1 large piece (settler, fish haul) or 2 small ones (crews, spice sacks)
  function exchangeFits(harborCargo, shipCargo, toShip, toHarbor) {
    if (!toShip.every((c) => SIZE[c]) || !toHarbor.every((c) => SIZE[c])) return false;
    const h = takeOut(harborCargo, toShip);
    const s = takeOut(shipCargo, toHarbor);
    if (!h || !s) return false;
    return cargoUsed(h.concat(toHarbor)) <= EP.HARBOR_SLOTS && cargoUsed(s.concat(toShip)) <= EP.SHIP_SLOTS;
  }

  // ---------------------------------------------------------------- cards, gold and supply
  function pay(state, p, cost) {
    need(E.canAfford(state, p, cost), 'You cannot afford that.');
    const pl = state.players[p];
    for (const k in cost) {
      if (k === 'gold') pl.gold -= cost[k];
      else { pl.hand[k] -= cost[k]; state.supply[k] += cost[k]; }
    }
  }
  function gain(state, p, res, n) {
    const got = Math.min(n, state.supply[res]);
    state.supply[res] -= got;
    state.players[p].hand[res] += got;
    return got;
  }
  function checkCards(state, p, cards, count) {
    need(cards && typeof cards === 'object', 'Choose some cards.');
    let n = 0;
    for (const k in cards) {
      need(RES.includes(k), 'Unknown card type.');
      need(isInt(cards[k]) && cards[k] >= 0, 'Bad card count.');
      need(state.players[p].hand[k] >= cards[k], 'You do not hold those cards.');
      n += cards[k];
    }
    if (count != null) need(n === count, 'Choose exactly ' + plural(count, 'card') + '.');
    return n;
  }
  function steal(state, thief, from) {
    const h = state.players[from].hand;
    const total = sumHand(h);
    if (total) {
      let k = BH.randInt(state, total);
      for (const r of RES) {
        if (k < h[r]) {
          h[r]--;
          state.players[thief].hand[r]++;
          const sec = {};
          sec[thief] = name(state, thief) + ' takes 1 ' + low(r) + ' from ' + name(state, from) + '.';
          sec[from] = sec[thief];
          log(state, name(state, thief) + ' takes a card from ' + name(state, from) + '.', { kind: 'steal', p: thief, q: from, secret: sec });
          return r;
        }
        k -= h[r];
      }
    }
    if (state.players[from].gold > 0) {
      state.players[from].gold--;
      state.players[thief].gold++;
      log(state, name(state, from) + ' has no resource cards, so ' + name(state, thief) + ' takes 1 gold instead.', { kind: 'steal', p: thief, q: from, gold: 1 });
      return 'gold';
    }
    log(state, name(state, from) + ' has nothing to take.', { kind: 'steal', p: thief, q: from });
    return null;
  }
  // return a piece taken off the board to where it belongs (player pieces simply vanish from the board)
  function toSupply(state, piece) {
    if (piece === 'fish') state.cargo.fish++;
    else if (piece === 'spice') state.cargo.spice++;
  }

  // ---------------------------------------------------------------- missions
  function advance(state, p, m, n) {
    const max = MISSIONS[m].vp.length - 1;
    const before = state.missions[m][p];
    const holder = E.missionHolder(state, m);
    let moved = 0;
    for (let i = 0; i < n; i++) {
      if (state.missions[m][p] >= max) break;
      state.missions[m][p]++;
      state.missionAt[m][p] = ++state.arrivals;
      moved++;
    }
    if (moved) log(state, name(state, p) + ' moves ' + plural(moved, 'space') + ' along ' + MISSIONS[m].name + ' (space ' + state.missions[m][p] + ').', { kind: 'mission', p, mission: m, from: before, to: state.missions[m][p] });
    const now = E.missionHolder(state, m);
    if (now !== holder && now != null) {
      log(state, name(state, now) + ' takes the ' + MISSIONS[m].tile + ' tile (1 point)' + (holder != null ? ' from ' + name(state, holder) : '') + '.', { kind: 'award', p: now, mission: m });
    }
  }

  // ---------------------------------------------------------------- exploring
  function explore(state, p, e) {
    const topo = T(state);
    const ed = topo.edges[e];
    const hs = [];
    for (const v of [ed.a, ed.b]) for (const h of topo.verts[v].hexes) if (state.hexes[h].hidden && !hs.includes(h)) hs.push(h);
    hs.sort((a, b) => a - b);
    for (const h of hs) reveal(state, p, h);
    return hs.length > 0;
  }

  function reveal(state, p, h) {
    const x = state.hexes[h];
    const bag = state.bags[x.region];
    const tile = bag && bag.tiles.length ? bag.tiles.pop() : { terrain: 'sea' };
    x.hidden = false;
    x.terrain = tile.terrain;
    x.num = 0;
    const R = EP.REGIONS[x.region];
    if (TERRAIN_RES(tile.terrain)) x.num = bag.discs.length ? bag.discs.pop() : 0;
    if (tile.terrain === 'fish') { x.shoal = tile.shoal; x.fish = false; }
    if (tile.terrain === 'spice') {
      x.spice = tile.spice;
      if (tile.spice === 'pirate') x.bonus = R ? R.pirateBonus : 5;
      const n = Math.min(state.players.length, state.cargo.spice);
      state.cargo.spice -= n;
      x.sacks = n;
      x.crews = [];
      x.taken = [];
    }
    if (tile.terrain === 'gold') x.lair = { crews: [], captured: false };
    const what = tile.terrain === 'gold' ? 'a gold field guarded by a pirate lair'
      : tile.terrain === 'spice' ? 'a spice farm (' + SPICE[tile.spice].name + ')'
        : tile.terrain === 'fish' ? 'a fish shoal (' + tile.shoal + ')'
          : tile.terrain === 'sea' ? 'open sea' : TERRAIN[tile.terrain].name.toLowerCase() + ' (' + x.num + ')';
    log(state, name(state, p) + ' explores ' + (R ? R.name : 'the unknown') + ' and finds ' + what + '.', { kind: 'discover', p, hex: h, terrain: tile.terrain });
    const res = TERRAIN_RES(tile.terrain);
    if (res && gain(state, p, res, 1)) {
      log(state, name(state, p) + ' takes 1 ' + low(res) + ' as an explorer\'s reward.', { kind: 'gain', p, cards: { [res]: 1 } });
    } else {
      state.players[p].gold += 2;
      log(state, name(state, p) + ' takes 2 gold as an explorer\'s reward.', { kind: 'gold', p, gold: 2 });
    }
  }
  function TERRAIN_RES(t) { return (TERRAIN[t] && TERRAIN[t].res) || null; }

  // ---------------------------------------------------------------- pirate
  function activatePirate(state, p, hex) {
    if (state.pirate && state.pirate.p !== p) log(state, name(state, state.pirate.p) + '\'s pirate ship is sent back to port.', { kind: 'pirate', p: state.pirate.p, removed: true });
    state.pirate = { p, hex };
    log(state, name(state, p) + ' sails their pirate ship to the ' + hexWord(state, hex) + '.', { kind: 'pirate', p, hex });
    const x = state.hexes[hex];
    if (x.terrain === 'fish' && x.fish) {
      x.fish = false;
      state.cargo.fish++;
      log(state, 'The pirate scatters the fish haul on that shoal.', { kind: 'info', hex });
    }
    const victims = E.pirateVictims(state, p, hex);
    if (victims.length === 1) steal(state, p, victims[0]);
    else if (victims.length > 1) state.pending.unshift({ type: 'steal', p, player: p, options: victims, hex });
  }

  // ---------------------------------------------------------------- dice
  const die = (state) => 1 + BH.randInt(state, 6);
  function fixedDie(x) { return isInt(x) && x >= 1 && x <= 6 ? x : null; }

  function rollDice(state, fixed) {
    if (fixed) need(Array.isArray(fixed) && fixed.length === 2 && fixed.every(fixedDie), 'Dice show whole numbers from 1 to 6.');
    const a = fixed ? fixed[0] : die(state);
    const b = fixed ? fixed[1] : die(state);
    const sum = a + b;
    const p = state.cur;
    state.dice = { a, b };
    state.rolls[sum]++;
    state.step = 'action';
    log(state, name(state, p) + ' rolls ' + sum + ' (' + a + ' and ' + b + ').', { kind: 'roll', p, dice: { a, b } });
    if (sum === 7) {
      for (const q of orderFrom(state, p)) {
        const c = E.discardCount(state, q);
        if (c) state.pending.push({ type: 'discard', p: q, player: q, count: c });
      }
      state.pending.push({ type: 'place_pirate', p, player: p, reason: 'seven' });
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
    for (const q of orderFrom(state, p)) {
      const g = gains[q];
      let got = 0;
      for (const r of RES) if (g[r]) got += gain(state, q, r, g[r]);
      if (got) log(state, name(state, q) + ' collects ' + listCards(g) + '.', { kind: 'gain', p: q, cards: g });
      if (gold[q]) {
        state.players[q].gold += gold[q];
        log(state, name(state, q) + ' takes ' + gold[q] + ' gold from a gold field.', { kind: 'gold', p: q, gold: gold[q] });
      }
      if (!got && !gold[q]) {
        state.players[q].gold += 1;
        log(state, name(state, q) + ' receives nothing from a producing hex and takes 1 gold.', { kind: 'gold', p: q, gold: 1, compensation: true });
      }
    }
  }

  // ---------------------------------------------------------------- lairs
  function resolveLair(state, h, fixed) {
    const x = state.hexes[h];
    const lair = x.lair;
    const involved = orderFrom(state, actor(state)).filter((q) => lair.crews.includes(q));
    log(state, 'The pirate lair on the gold field is captured!', { kind: 'lair', hex: h });
    for (const q of involved) {
      state.players[q].gold += 2;
      log(state, name(state, q) + ' takes 2 gold from the lair.', { kind: 'gold', p: q, gold: 2 });
      advance(state, q, 'lairs', 1);
    }
    const crewsOf = (q) => lair.crews.filter((c) => c === q).length;
    let contenders = involved.slice();
    let hero = null;
    for (let round = 0; round < 50 && hero == null; round++) {
      const scores = contenders.map((q) => {
        const d = fixed && fixed.length ? fixedDie(fixed.shift()) || die(state) : die(state);
        const s = d + crewsOf(q);
        log(state, name(state, q) + ' rolls ' + d + ' + ' + plural(crewsOf(q), 'crew') + ' = ' + s + '.', { kind: 'lair_roll', p: q, die: d, score: s, hex: h });
        return s;
      });
      const best = Math.max.apply(null, scores);
      let top = contenders.filter((q, i) => scores[i] === best);
      if (top.length > 1) {
        const most = Math.max.apply(null, top.map(crewsOf));
        top = top.filter((q) => crewsOf(q) === most);
      }
      if (top.length === 1) hero = top[0];
      else { contenders = top; log(state, 'A tie: ' + top.map((q) => name(state, q)).join(' and ') + ' roll again.', { kind: 'lair', hex: h }); }
    }
    if (hero == null) hero = contenders[0];
    log(state, name(state, hero) + ' is the hero of the battle and sends one crew home.', { kind: 'lair', p: hero, hex: h, hero: true });
    advance(state, hero, 'lairs', 1);
    lair.crews.splice(lair.crews.indexOf(hero), 1);
    lair.captured = true;
    x.num = state.bags.lairs.length ? state.bags.lairs.pop() : 0;
    log(state, 'The lair token is turned over: the gold field now produces on ' + x.num + '.', { kind: 'lair', hex: h, num: x.num });
  }

  // ---------------------------------------------------------------- engine loop
  function checkWin(state) {
    if (state.phase !== 'play') return;
    // only the player whose turn-part it is can win (player 2 too, during their part)
    const p = actor(state);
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
        const h = E.handSize(state, d.p);
        if (d.count > h) d.count = h;
        if (d.count <= 0) { state.pending.shift(); return true; }
        return false;
      }
      case 'steal':
        d.options = d.options.filter((q) => sumHand(state.players[q].hand) > 0 || state.players[q].gold > 0);
        if (!d.options.length) { state.pending.shift(); return true; }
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
    if (state.phase === 'over') return { type: 'over', p: state.winner, player: state.winner };
    if (state.pending.length) return state.pending[0];
    if (state.phase === 'setup') {
      const info = setupInfo(state);
      const d = { type: 'setup_' + info.stage, p: info.p, player: info.p, round: info.round };
      if (info.stage === 'road') d.v = state.setup.settlement[info.p];
      if (info.stage === 'ship') d.v = state.setup.harbor[info.p];
      return d;
    }
    const type = state.step === 'roll' ? 'roll' : state.step === 'action' ? 'action' : 'movement';
    const p = actor(state);
    const d = { type, p, player: p };
    if (state.p2 != null) d.paired = true;
    return d;
  };

  // ---------------------------------------------------------------- setup
  function nextSetup(state) {
    const s = state.setup;
    const n = state.players.length;
    s.i++;
    if (s.i >= s.order.length) {
      state.phase = 'play';
      state.step = 'roll';
      state.cur = state.first;
      state.turn = 1;
      log(state, 'Everyone has a foothold. ' + name(state, state.cur) + ' takes the first turn.', { kind: 'info' });
      return;
    }
    s.stage = s.i < n ? 'harbor' : s.i < 2 * n ? 'settlement' : 'road';
  }

  function newShip(state, p, e, cargo) {
    const s = { id: state.nextShip++, p, e, cargo: cargo || [], moved: false, mp: 0, extra: false, tribute: false, tried: false, done: false, explored: false };
    state.ships.push(s);
    return s;
  }

  // ---------------------------------------------------------------- action handlers
  const H = {
    setup_harbor(state, d, a) {
      need(a.type === 'place' && isInt(a.v), 'Place your harbor settlement.');
      need(E.setupSpots(state).includes(a.v), 'Harbor settlements start on the starting island\'s east coast, two edges from any other building.');
      state.buildings[a.v] = { p: d.p, kind: 'harbor', cargo: [] };
      state.setup.harbor[d.p] = a.v;
      log(state, name(state, d.p) + ' founds a harbor settlement.', { kind: 'build', p: d.p, v: a.v, piece: 'harbor' });
      nextSetup(state);
    },
    setup_settlement(state, d, a) {
      need(a.type === 'place' && isInt(a.v), 'Place your settlement.');
      need(E.setupSpots(state).includes(a.v), 'The settlement goes on the starting island, two edges from any other building.');
      state.buildings[a.v] = { p: d.p, kind: 'settlement', cargo: [] };
      state.setup.settlement[d.p] = a.v;
      log(state, name(state, d.p) + ' founds a settlement.', { kind: 'build', p: d.p, v: a.v, piece: 'settlement' });
      const g = emptyHand();
      for (const h of T(state).verts[a.v].hexes) {
        const r = TERRAIN_RES(state.hexes[h].terrain);
        if (r && !state.hexes[h].hidden) g[r] += gain(state, d.p, r, 1);
      }
      if (sumHand(g)) log(state, name(state, d.p) + ' starts with ' + listCards(g) + '.', { kind: 'gain', p: d.p, cards: g });
      nextSetup(state);
    },
    setup_road(state, d, a) {
      need(a.type === 'place' && isInt(a.e), 'Place your road.');
      need(E.setupSpots(state).includes(a.e), 'The road must touch your settlement and run along land.');
      state.roads[a.e] = d.p;
      state.setup.stage = 'ship';
      log(state, name(state, d.p) + ' lays a road.', { kind: 'build', p: d.p, e: a.e, piece: 'road' });
    },
    setup_ship(state, d, a) {
      need(a.type === 'place' && isInt(a.e), 'Place your ship.');
      need(E.setupSpots(state).includes(a.e), 'The ship goes on an empty sea edge touching your harbor settlement.');
      newShip(state, d.p, a.e, ['settler']);
      log(state, name(state, d.p) + ' launches a ship with a settler aboard.', { kind: 'build', p: d.p, e: a.e, piece: 'ship' });
      explore(state, d.p, a.e);
      nextSetup(state);
    },
    roll(state, d, a) {
      need(a.type === 'roll', 'Roll the dice first.');
      rollDice(state, a.fixed || null);
    },
    discard(state, d, a) {
      need(a.type === 'discard', 'Discard ' + plural(d.count, 'card') + '.');
      checkCards(state, d.p, a.cards, d.count);
      for (const k in a.cards) { state.players[d.p].hand[k] -= a.cards[k]; state.supply[k] += a.cards[k]; }
      state.pending.shift();
      log(state, name(state, d.p) + ' discards ' + plural(d.count, 'card') + '.', { kind: 'discard', p: d.p, cards: a.cards });
    },
    place_pirate(state, d, a) {
      need(a.type === 'pirate' && isInt(a.hex), 'Choose a sea hex for your pirate ship.');
      need(E.pirateHexes(state).includes(a.hex), 'The pirate ship goes to a different explored sea or fish hex, not beside the starting island.');
      state.pending.shift();
      activatePirate(state, d.p, a.hex);
    },
    steal(state, d, a) {
      need(a.type === 'steal' && d.options.includes(a.victim), 'Choose who to rob.');
      state.pending.shift();
      steal(state, d.p, a.victim);
    },
    trade_response(state, d, a) {
      need(a.type === 'trade_reply', 'Accept or decline the offer.');
      const from = d.from, to = d.p;
      if (a.accept) {
        need(E.canAfford(state, to, d.get), 'You do not have what is asked for.');
        need(E.canAfford(state, from, d.give), 'The offer can no longer be paid.');
      }
      state.pending.shift();
      if (a.accept) {
        const F = state.players[from], P = state.players[to];
        for (const k in d.give) { if (k === 'gold') { F.gold -= d.give[k]; P.gold += d.give[k]; } else { F.hand[k] -= d.give[k]; P.hand[k] += d.give[k]; } }
        for (const k in d.get) { if (k === 'gold') { P.gold -= d.get[k]; F.gold += d.get[k]; } else { P.hand[k] -= d.get[k]; F.hand[k] += d.get[k]; } }
        state.pending = state.pending.filter((x) => !(x.type === 'trade_response' && x.offer === d.offer));
        log(state, name(state, from) + ' trades ' + listCards(d.give) + ' to ' + name(state, to) + ' for ' + listCards(d.get) + '.', { kind: 'trade', p: from, q: to, accepted: true });
      } else {
        log(state, name(state, to) + ' declines ' + name(state, from) + '\'s offer (' + listCards(d.give) + ' for ' + listCards(d.get) + ').', { kind: 'trade', p: from, q: to, accepted: false });
      }
      state.lastTrade = { from, to, accepted: !!a.accept, n: state.seq };
    },
    action(state, d, a) {
      const p = d.p;
      const pl = state.players[p];
      switch (a.type) {
        case 'build_road':
          need(E.pieces(state, p).roads > 0, 'You have no roads left.');
          need(isInt(a.e) && E.roadSpots(state, p).includes(a.e), 'Roads run along explored land and must join your own road or building.');
          pay(state, p, COST.road);
          state.roads[a.e] = p;
          log(state, name(state, p) + ' builds a road.', { kind: 'build', p, e: a.e, piece: 'road' });
          break;
        case 'build_settlement':
          need(E.pieces(state, p).settlements > 0, 'You have no settlements left.');
          need(isInt(a.v) && E.settlementSpots(state, p).includes(a.v), 'Settlements go at the end of your road on explored land, two edges from any building.');
          pay(state, p, COST.settlement);
          state.buildings[a.v] = { p, kind: 'settlement', cargo: [] };
          log(state, name(state, p) + ' founds a settlement.', { kind: 'build', p, v: a.v, piece: 'settlement' });
          break;
        case 'build_harbor':
          need(E.pieces(state, p).harbors > 0, 'You have no harbor settlements left.');
          need(isInt(a.v) && E.harborUpgradeSpots(state, p).includes(a.v), 'A harbor settlement replaces one of your own coastal settlements.');
          pay(state, p, COST.harbor);
          state.buildings[a.v] = { p, kind: 'harbor', cargo: [] };
          log(state, name(state, p) + ' turns a settlement into a harbor settlement.', { kind: 'build', p, v: a.v, piece: 'harbor' });
          break;
        case 'build_ship': {
          const opts = E.shipBuildOptions(state, p);
          need(opts.length, 'You need a harbor settlement with a free sea edge to build a ship.');
          const hasScrap = a.scrap != null;
          const left = E.pieces(state, p).ships;
          if (left > 0) need(!hasScrap, 'You still have ships in your supply.');
          else need(hasScrap, 'All your ships are at sea: name one to scrap.');
          need(opts.some((o) => o.e === a.e && (o.scrap == null ? !hasScrap : o.scrap === a.scrap)), 'Ships are built on an empty sea edge touching one of your harbor settlements.');
          pay(state, p, COST.ship);
          if (hasScrap) {
            const old = E.ship(state, a.scrap);
            for (const c of old.cargo) toSupply(state, c);
            state.ships.splice(state.ships.indexOf(old), 1);
            if (state.flags.activeShip === old.id) state.flags.activeShip = null;
            log(state, name(state, p) + ' scraps a ship' + (old.cargo.length ? ' and its cargo' : '') + '.', { kind: 'scrap', p, e: old.e, ship: old.id });
          }
          const s = newShip(state, p, a.e, []);
          log(state, name(state, p) + ' builds a ship.', { kind: 'build', p, e: a.e, piece: 'ship', ship: s.id });
          // exploring ends that ship's movement for the turn: it will not sail in this movement phase
          if (explore(state, p, a.e)) s.explored = true;
          break;
        }
        case 'build_settler':
        case 'build_crew': {
          const piece = a.type === 'build_settler' ? 'settler' : 'crew';
          need(E.pieces(state, p)[piece + 's'] > 0, 'You have no ' + piece + 's left.');
          const opts = pieceTargets(state, p, piece);
          const to = a.to || {};
          const match = opts.find((o) => (o.to.v != null ? o.to.v === to.v && to.ship == null : o.to.ship === to.ship && to.v == null) && (o.evict || null) === (a.evict || null));
          need(match, piece === 'settler'
            ? 'A settler goes onto an empty harbor settlement of yours or an empty ship of yours beside one.'
            : 'A crew goes onto a free slot of your harbor settlement or of your ship beside one.');
          pay(state, p, COST[piece]);
          const holder = to.v != null ? state.buildings[to.v] : E.ship(state, to.ship);
          if (a.evict) {
            holder.cargo.splice(holder.cargo.indexOf(a.evict), 1);
            toSupply(state, a.evict);
            log(state, name(state, p) + ' sends a ' + PIECE[a.evict] + ' back to make room.', { kind: 'evict', p, piece: a.evict });
          }
          holder.cargo.push(piece);
          log(state, name(state, p) + ' recruits a ' + piece + (to.v != null ? ' at a harbor settlement.' : ' aboard a ship.'), { kind: 'build', p, piece, v: to.v, ship: to.ship });
          break;
        }
        case 'supply_trade': {
          need(RES.includes(a.give) && (RES.includes(a.get) || a.get === 'gold') && a.give !== a.get, 'Choose what to give and what to take.');
          need(pl.hand[a.give] >= 3, 'You need 3 ' + low(a.give) + ' for that trade.');
          if (a.get !== 'gold') need(state.supply[a.get] > 0, 'The supply has no ' + low(a.get) + ' left.');
          pl.hand[a.give] -= 3;
          state.supply[a.give] += 3;
          if (a.get === 'gold') pl.gold++; else gain(state, p, a.get, 1);
          log(state, name(state, p) + ' trades 3 ' + low(a.give) + ' to the supply for 1 ' + low(a.get) + '.', { kind: 'trade', p, paid: 3 });
          break;
        }
        case 'gold_buy':
          need(RES.includes(a.get), 'Name a resource.');
          need(state.flags.goldBuys < EP.MAX_GOLD_BUYS, 'You may buy with gold only twice per turn.');
          need(pl.gold >= 2, 'You need 2 gold.');
          need(state.supply[a.get] > 0, 'The supply has no ' + low(a.get) + ' left.');
          pl.gold -= 2;
          gain(state, p, a.get, 1);
          state.flags.goldBuys++;
          log(state, name(state, p) + ' pays 2 gold for 1 ' + low(a.get) + '.', { kind: 'trade', p, supply: true });
          break;
        case 'fast_gold':
          need(RES.includes(a.give), 'Name a resource to sell.');
          need(state.flags.fastGold < E.abilities(state, p).fastgold, 'Fast Gold needs your crew on a Fast Gold farm, once per farm per turn.');
          need(pl.hand[a.give] >= 1, 'You have no ' + low(a.give) + '.');
          pl.hand[a.give]--;
          state.supply[a.give]++;
          pl.gold++;
          state.flags.fastGold++;
          log(state, name(state, p) + ' sells 1 ' + low(a.give) + ' for 1 gold (Fast Gold).', { kind: 'trade', p, supply: true });
          break;
        case 'offer_trade': {
          need(state.p2 == null, 'As player 2 you may trade only with the supply, not with other players.');
          const to = a.to;
          need(to === 'all' || (isInt(to) && state.players[to] && to !== p), 'Choose a player to trade with, or everyone.');
          need(state.flags.offers < 24, 'That is enough haggling for one turn.');
          const clean = (o) => {
            need(o && typeof o === 'object', 'Bad offer.');
            const r = {};
            for (const k in o) {
              need(GOODS.includes(k), 'Unknown card type.');
              need(isInt(o[k]) && o[k] >= 0, 'Bad card count.');
              if (o[k] > 0) r[k] = o[k];
            }
            return r;
          };
          const give = clean(a.give || {}), get = clean(a.get || {});
          need(Object.keys(give).length && Object.keys(get).length, 'Both sides must hand something over.');
          for (const k in get) need(!give[k], 'You cannot trade a card for the same kind of card.');
          need(E.canAfford(state, p, give), 'You do not hold what you offer.');
          state.flags.offers++;
          const offer = state.seq;
          const targets = to === 'all' ? orderFrom(state, p).slice(1) : [to];
          for (const q of targets) state.pending.push({ type: 'trade_response', p: q, player: q, from: p, give, get, offer });
          log(state, name(state, p) + ' offers ' + listCards(give) + ' for ' + listCards(get) + (to === 'all' ? ' to everyone.' : ' to ' + name(state, to) + '.'), { kind: 'offer', p });
          break;
        }
        case 'end_actions': {
          state.step = 'movement';
          const mp = baseMP(state, p);
          for (const s of state.ships) {
            if (s.p !== p) continue;
            Object.assign(s, { mp, moved: false, extra: false, tribute: false, tried: false, done: false });
            if (s.explored) Object.assign(s, { mp: 0, done: true });   // it explored when it was built this turn
          }
          state.flags.activeShip = null;
          log(state, name(state, p) + ' sets sail.', { kind: 'phase', p });
          break;
        }
        default:
          fail('That is not something you can do in the action phase.');
      }
    },
    movement(state, d, a) {
      const p = d.p;
      const pl = state.players[p];
      const own = (id) => { const s = E.ship(state, id); need(s && s.p === p, 'Choose one of your ships.'); return s; };
      switch (a.type) {
        case 'buy_move': {
          const s = own(a.ship);
          need(!s.done, 'That ship has finished moving this turn.');
          need(!s.extra, 'That ship already has its extra movement.');
          pay(state, p, COST.extra_move);
          s.extra = true;
          s.mp += EP.SHIP_MP_PAID - EP.SHIP_MP;
          log(state, name(state, p) + ' pays 1 wool for a faster voyage.', { kind: 'trade', p, ship: s.id });
          break;
        }
        case 'move_ship': {
          const s = own(a.ship);
          need(!s.done, 'That ship has finished moving this turn.');
          need(isInt(a.e), 'Choose an edge.');
          const t = E.shipMoveTargets(state, s.id).find((x) => x.e === a.e);
          need(t, 'The ship cannot reach that edge: it sails along sea edges, stops where at most one other ship lies, and pays tribute near a rival pirate.');
          if (state.flags.activeShip != null && state.flags.activeShip !== s.id) {
            const prev = E.ship(state, state.flags.activeShip);
            if (prev) prev.done = true;
          }
          state.flags.activeShip = s.id;
          if (t.tribute) {
            pl.gold--;
            s.tribute = true;
            log(state, name(state, p) + ' pays 1 gold tribute to ' + name(state, state.pirate.p) + '\'s pirate.', { kind: 'tribute', p, q: state.pirate.p });
          }
          const from = s.e;
          s.e = a.e;
          s.mp -= t.cost;
          s.moved = true;
          log(state, name(state, p) + ' sails a ship ' + plural(t.cost, 'edge') + '.', { kind: 'move', p, ship: s.id, from, e: a.e, cost: t.cost });
          if (t.explores) {
            explore(state, p, a.e);
            s.mp = 0;
            s.done = true;
          }
          break;
        }
        case 'chase': {
          const s = own(a.ship);
          need(E.battleReady(state, p).includes(s.id), 'Only a battle-ready ship (not moved, not tried yet this turn, at a corner of a rival pirate\'s hex) may chase the pirate.');
          if (a.fixed != null) need(fixedDie(a.fixed), 'A die shows 1 to 6.');
          const n = a.fixed != null ? a.fixed : die(state);
          s.tried = true;
          const wins = [6].concat(E.abilities(state, p).pirate);
          const ok = wins.includes(n);
          log(state, name(state, p) + ' tries to chase off the pirate and rolls ' + n + (ok ? ': success!' : ': it escapes.'), { kind: 'chase', p, die: n, ok, ship: s.id });
          if (ok) state.pending.unshift({ type: 'place_pirate', p, player: p, reason: 'chase' });
          break;
        }
        case 'fish_roll': {
          need(!state.flags.fishRolled, 'You have already rolled for fish this turn.');
          if (a.fixed != null) need(fixedDie(a.fixed), 'A die shows 1 to 6.');
          // the roll comes before or after a ship's move, never in the middle: a ship under way stops here
          const act = state.flags.activeShip != null ? E.ship(state, state.flags.activeShip) : null;
          if (act && act.moved && !act.done) {
            act.done = true;
            act.mp = 0;
            log(state, name(state, p) + '\'s ship ends its movement to roll for fish.', { kind: 'info', p, ship: act.id });
          }
          const n = a.fixed != null ? a.fixed : die(state);
          state.flags.fishRolled = true;
          // every explored shoal showing n gets a haul if it has none and no pirate, while the supply lasts
          // (3-6 players: one shoal per number; the 7-8 chart has two 3s and two 4s, one in each region)
          let got = 0;
          state.hexes.forEach((x, h) => {
            if (x.hidden || x.terrain !== 'fish' || x.shoal !== n || x.fish || (state.pirate && state.pirate.hex === h) || state.cargo.fish <= 0) return;
            x.fish = true;
            state.cargo.fish--;
            got++;
            log(state, name(state, p) + ' rolls ' + n + ' for fish: a fish haul gathers on shoal ' + n + '.', { kind: 'fish', p, die: n, hex: h });
          });
          if (!got) log(state, name(state, p) + ' rolls ' + n + ' for fish: nothing gathers.', { kind: 'fish', p, die: n });
          break;
        }
        case 'exchange': {
          const s = own(a.ship);
          need(isInt(a.v) && shipEnds(state, s).includes(a.v) && ownHarborAt(state, a.v, p), 'The ship must lie beside one of your harbor settlements.');
          const toShip = Array.isArray(a.toShip) ? a.toShip : [], toHarbor = Array.isArray(a.toHarbor) ? a.toHarbor : [];
          need(toShip.length + toHarbor.length > 0, 'Move at least one piece.');
          const b = state.buildings[a.v];
          need(exchangeFits(b.cargo, s.cargo, toShip, toHarbor), 'Those pieces do not fit (a harbor settlement and a ship each hold 1 large piece, a settler or a fish haul, or 2 small ones, crews or spice sacks).');
          b.cargo = takeOut(b.cargo, toShip).concat(toHarbor);
          s.cargo = takeOut(s.cargo, toHarbor).concat(toShip);
          const words = (arr) => arr.map((c) => PIECE[c]).join(' and ');
          log(state, name(state, p) + ' ' + [toShip.length ? 'loads ' + words(toShip) : '', toHarbor.length ? 'unloads ' + words(toHarbor) : ''].filter(Boolean).join(' and ') + ' at a harbor settlement.', { kind: 'load', p, ship: s.id, v: a.v });
          break;
        }
        case 'crew_to_lair':
        case 'crew_to_farm':
        case 'load_spice':
        case 'load_fish':
        case 'load_crew': {
          const s = own(a.ship);
          need(isInt(a.hex) && shipHexes(state, s).includes(a.hex), 'That hex is not at either end of the ship\'s edge.');
          const x = state.hexes[a.hex];
          need(!x.hidden, 'That hex is unexplored.');
          const free = EP.SHIP_SLOTS - cargoUsed(s.cargo);
          if (a.type === 'crew_to_lair') {
            need(x.terrain === 'gold' && x.lair && !x.lair.captured, 'Crews land on a pirate lair that is not yet captured.');
            need(x.lair.crews.length < EP.LAIR_CREWS, 'That lair already holds three crews.');
            need(s.cargo.includes('crew'), 'The ship has no crew aboard.');
            s.cargo.splice(s.cargo.indexOf('crew'), 1);
            x.lair.crews.push(p);
            log(state, name(state, p) + ' lands a crew on the pirate lair (' + x.lair.crews.length + ' of 3).', { kind: 'load', p, hex: a.hex });
            if (x.lair.crews.length === EP.LAIR_CREWS) {
              state.captured.push(a.hex);
              log(state, 'The third crew arrives: the lair will fall at the end of the turn.', { kind: 'lair', hex: a.hex });
            }
          } else if (a.type === 'crew_to_farm') {
            need(x.terrain === 'spice', 'That is not a spice farm.');
            need(!x.crews.includes(p), 'You already have a crew on that farm.');
            need(s.cargo.includes('crew'), 'The ship has no crew aboard.');
            s.cargo.splice(s.cargo.indexOf('crew'), 1);
            x.crews.push(p);
            pl.farms.push(a.hex);
            log(state, name(state, p) + ' puts a crew on the ' + SPICE[x.spice].name + ' spice farm.', { kind: 'load', p, hex: a.hex });
            if (x.spice === 'swift') {
              // the ability works at once: every ship of p still able to sail this turn gets its extra point now
              let n = 0;
              for (const o of state.ships) if (o.p === p && !o.done) { o.mp += 1; n++; }
              if (n) log(state, 'Swift Voyage takes effect at once: ' + (n === 1 ? 'the ship still sailing gets' : 'each of the ' + n + ' ships still sailing gets') + ' 1 more movement point.', { kind: 'info', p });
            }
          } else if (a.type === 'load_spice') {
            need(x.terrain === 'spice', 'That is not a spice farm.');
            need(x.crews.includes(p), 'You need your own crew on the farm first.');
            need(!x.taken.includes(p), 'You have already taken your spice sack from this farm.');
            need(x.sacks > 0, 'The farm has no sacks left.');
            need(free >= SIZE.spice, 'The ship has no room.');
            x.sacks--;
            x.taken.push(p);
            pl.sacks.push(a.hex);
            s.cargo.push('spice');
            log(state, name(state, p) + ' loads a spice sack.', { kind: 'load', p, hex: a.hex });
          } else if (a.type === 'load_fish') {
            need(x.terrain === 'fish' && x.fish, 'There is no fish haul on that shoal.');
            need(free >= SIZE.fish, 'A fish haul needs an empty ship.');
            x.fish = false;
            s.cargo.push('fish');
            log(state, name(state, p) + ' loads a fish haul.', { kind: 'load', p, hex: a.hex });
          } else {
            need(x.terrain === 'gold' && x.lair && x.lair.captured, 'Crews come back aboard only from a captured lair.');
            need(x.lair.crews.includes(p), 'You have no crew left there.');
            need(free >= SIZE.crew, 'The ship has no room.');
            x.lair.crews.splice(x.lair.crews.indexOf(p), 1);
            s.cargo.push('crew');
            log(state, name(state, p) + ' takes a crew back aboard from the captured lair.', { kind: 'load', p, hex: a.hex });
          }
          break;
        }
        case 'deliver': {
          const s = own(a.ship);
          need(shipEnds(state, s).some((v) => E.anchors(state).includes(v)), 'Deliveries are made at an anchor of the Council Isle.');
          const fish = s.cargo.filter((c) => c === 'fish').length;
          const spice = s.cargo.filter((c) => c === 'spice').length;
          need(fish + spice > 0, 'The ship carries no fish or spice.');
          s.cargo = s.cargo.filter((c) => c !== 'fish' && c !== 'spice');
          state.cargo.fish += fish;
          state.cargo.spice += spice;
          log(state, name(state, p) + ' delivers ' + [fish ? plural(fish, 'fish haul') : '', spice ? plural(spice, 'spice sack') : ''].filter(Boolean).join(' and ') + ' to the Council.', { kind: 'deliver', p, ship: s.id, fish, spice });
          if (fish) advance(state, p, 'fish', fish);
          if (spice) advance(state, p, 'spice', spice);
          break;
        }
        case 'settle': {
          const s = own(a.ship);
          need(s.cargo.includes('settler'), 'The ship carries no settler.');
          need(E.pieces(state, p).settlements > 0, 'You have no settlements left.');
          need(isInt(a.v) && shipEnds(state, s).includes(a.v), 'Settle at one end of the ship\'s edge.');
          need(distanceOk(state, a.v) && E.vertexBuildable(state, a.v, p), 'The settler needs an empty corner of explored land, two edges from any building.');
          state.ships.splice(state.ships.indexOf(s), 1);
          if (state.flags.activeShip === s.id) state.flags.activeShip = null;
          state.buildings[a.v] = { p, kind: 'settlement', cargo: [] };
          log(state, name(state, p) + '\'s settler goes ashore and founds a settlement.', { kind: 'build', p, v: a.v, piece: 'settlement', settled: true, ship: s.id });
          break;
        }
        case 'end_turn': {
          const fixed = Array.isArray(a.fixed) ? a.fixed.slice() : null;
          for (const h of state.captured) resolveLair(state, h, fixed);
          state.captured = [];
          log(state, name(state, p) + ' ends their turn.', { kind: 'end', p });
          checkWin(state);
          if (state.phase === 'over') return;
          for (const s of state.ships) Object.assign(s, { mp: 0, moved: false, extra: false, tribute: false, tried: false, done: false, explored: false });
          state.flags = freshFlags();
          if (state.paired && state.p2 == null) {
            // 5-6 players: player 2 takes an action phase and a movement phase (no roll)
            const q = E.second(state);
            state.p2 = q;
            state.step = 'action';
            log(state, name(state, q) + ' is player 2: an action phase and a movement phase, trading only with the supply.', { kind: 'pair', p: q });
            break;
          }
          state.p2 = null;
          state.cur = (state.cur + 1) % state.players.length;
          state.turn++;
          state.step = 'roll';
          state.dice = null;
          break;
        }
        default:
          fail('That is not something you can do in the movement phase.');
      }
    },
  };

  E.apply = function (state, action) {
    need(state.phase !== 'over', 'The game is over.');
    need(action && typeof action === 'object', 'No action given.');
    if (action.type == null && action.t != null) action = Object.assign({}, action, { type: action.t });
    const d = E.decision(state);
    const h = H[d.type];
    if (!h) fail('No decision is waiting.');
    h(state, d, action);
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
        if (left <= (limit[RES[i]] || 0)) { cur[RES[i]] = left; out.push(Object.assign({}, cur)); cur[RES[i]] = 0; }
        return;
      }
      for (let n = 0; n <= Math.min(left, limit[RES[i]] || 0); n++) { cur[RES[i]] = n; rec(i + 1, left - n); }
      cur[RES[i]] = 0;
    };
    rec(0, count);
    return out.map((h) => { const o = {}; for (const r of RES) if (h[r]) o[r] = h[r]; return o; });
  }

  /* Every legal action for the waiting decision. Player offers are enumerated as simple 1-for-1 and
   * 2-gold-for-1 offers to everyone; discards as every multiset of the hand. */
  E.actions = function (state) {
    const d = E.decision(state);
    const p = d.p;
    const out = [];
    switch (d.type) {
      case 'setup_harbor':
      case 'setup_settlement':
        for (const v of E.setupSpots(state)) out.push({ type: 'place', v });
        break;
      case 'setup_road':
      case 'setup_ship':
        for (const e of E.setupSpots(state)) out.push({ type: 'place', e });
        break;
      case 'roll':
        out.push({ type: 'roll' });
        break;
      case 'discard':
        for (const c of multisets(d.count, state.players[p].hand)) out.push({ type: 'discard', cards: c });
        break;
      case 'place_pirate':
        for (const h of E.pirateHexes(state)) out.push({ type: 'pirate', hex: h });
        break;
      case 'steal':
        for (const q of d.options) out.push({ type: 'steal', victim: q });
        break;
      case 'trade_response':
        out.push({ type: 'trade_reply', accept: false });
        if (E.canAfford(state, p, d.get)) out.push({ type: 'trade_reply', accept: true });
        break;
      case 'action': {
        const pl = state.players[p];
        const pc = E.pieces(state, p);
        out.push({ type: 'end_actions' });
        if (E.canAfford(state, p, COST.road)) for (const e of E.roadSpots(state, p)) out.push({ type: 'build_road', e });
        if (E.canAfford(state, p, COST.settlement)) for (const v of E.settlementSpots(state, p)) out.push({ type: 'build_settlement', v });
        if (E.canAfford(state, p, COST.harbor)) for (const v of E.harborUpgradeSpots(state, p)) out.push({ type: 'build_harbor', v });
        if (E.canAfford(state, p, COST.ship)) for (const o of E.shipBuildOptions(state, p)) out.push(Object.assign({ type: 'build_ship' }, o));
        if (E.canAfford(state, p, COST.settler) && pc.settlers > 0) for (const o of E.settlerTargets(state, p)) out.push(Object.assign({ type: 'build_settler' }, o));
        if (E.canAfford(state, p, COST.crew) && pc.crews > 0) for (const o of E.crewTargets(state, p)) out.push(Object.assign({ type: 'build_crew' }, o));
        for (const g of RES) {
          if (pl.hand[g] < 3) continue;
          for (const r of RES) if (r !== g && state.supply[r] > 0) out.push({ type: 'supply_trade', give: g, get: r });
          out.push({ type: 'supply_trade', give: g, get: 'gold' });
        }
        if (pl.gold >= 2 && state.flags.goldBuys < EP.MAX_GOLD_BUYS) for (const r of RES) if (state.supply[r] > 0) out.push({ type: 'gold_buy', get: r });
        if (state.flags.fastGold < E.abilities(state, p).fastgold) for (const r of RES) if (pl.hand[r] > 0) out.push({ type: 'fast_gold', give: r });
        if (state.flags.offers < 24 && state.p2 == null) {
          for (const g of RES) {
            if (pl.hand[g] <= 0) continue;
            for (const r of RES) if (r !== g) out.push({ type: 'offer_trade', to: 'all', give: { [g]: 1 }, get: { [r]: 1 } });
          }
          if (pl.gold >= 2) for (const r of RES) out.push({ type: 'offer_trade', to: 'all', give: { gold: 2 }, get: { [r]: 1 } });
        }
        break;
      }
      case 'movement': {
        out.push({ type: 'end_turn' });
        if (!state.flags.fishRolled) out.push({ type: 'fish_roll' });
        const pl = state.players[p];
        for (const s of state.ships) {
          if (s.p !== p) continue;
          if (!s.done && !s.extra && pl.hand.wool > 0) out.push({ type: 'buy_move', ship: s.id });
          for (const t of E.shipMoveTargets(state, s.id)) out.push({ type: 'move_ship', ship: s.id, e: t.e });
          for (const a of E.loadOptions(state, s.id)) out.push(a);
        }
        for (const id of E.battleReady(state, p)) out.push({ type: 'chase', ship: id });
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

  // ---------------------------------------------------------------- random play with a sense of purpose
  // distance (in ship steps) from every sea edge to the nearest goal edge, ignoring other ships
  function seaDistances(state, goals) {
    const topo = T(state);
    const dist = new Array(topo.edges.length).fill(Infinity);
    const q = [];
    for (const e of goals) { dist[e] = 0; q.push(e); }
    for (let i = 0; i < q.length; i++) {
      const e = q[i];
      const ed = topo.edges[e];
      for (const v of [ed.a, ed.b]) {
        for (const e2 of topo.verts[v].edges) {
          if (dist[e2] !== Infinity || !E.shipEdgeOk(state, e2)) continue;
          dist[e2] = dist[e] + 1;
          q.push(e2);
        }
      }
    }
    return dist;
  }
  function shipGoals(state, s) {
    const topo = T(state);
    const p = s.p;
    const edgesAt = (vs) => { const out = new Set(); for (const v of vs) for (const e of topo.verts[v].edges) if (E.shipEdgeOk(state, e)) out.add(e); return Array.from(out); };
    const edgesOfHexes = (hs) => { const vs = new Set(); for (const h of hs) for (const v of topo.hexes[h].v) vs.add(v); return edgesAt(Array.from(vs)); };
    const exploring = () => topo.edges.filter((ed) => E.shipEdgeOk(state, ed.id) && E.explores(state, ed.id)).map((ed) => ed.id);
    const free = EP.SHIP_SLOTS - cargoUsed(s.cargo);
    if (s.cargo.some((c) => c === 'fish' || c === 'spice')) return edgesAt(E.anchors(state));
    if (s.cargo.includes('settler')) {
      const vs = topo.verts.filter((v) => distanceOk(state, v.id) && E.vertexBuildable(state, v.id, p) && v.edges.some((e) => E.shipEdgeOk(state, e))).map((v) => v.id);
      return vs.length ? edgesAt(vs) : exploring();
    }
    const hs = [];
    if (s.cargo.includes('crew')) {
      state.hexes.forEach((x, h) => {
        if (x.terrain === 'gold' && x.lair && !x.lair.captured && x.lair.crews.length < EP.LAIR_CREWS) hs.push(h);
        if (x.terrain === 'spice' && !x.crews.includes(p)) hs.push(h);
      });
    }
    if (free > 0) {
      state.hexes.forEach((x, h) => {
        if (x.terrain === 'spice' && x.crews.includes(p) && !x.taken.includes(p) && x.sacks > 0) hs.push(h);
        if (x.terrain === 'gold' && x.lair && x.lair.captured && x.lair.crews.includes(p)) hs.push(h);
        if (free >= 2 && x.terrain === 'fish' && x.fish) hs.push(h);
      });
    }
    if (hs.length) return edgesOfHexes(hs);
    if (!s.cargo.length) {
      const hv = [];
      state.buildings.forEach((b, v) => { if (b && b.p === p && b.kind === 'harbor' && b.cargo.length) hv.push(v); });
      if (hv.length) return edgesAt(hv);
    }
    const ex = exploring();
    return ex.length ? ex : edgesAt(E.anchors(state));
  }

  const WEIGHTS = {
    // action phase
    end_actions: 3, build_settlement: 40, build_harbor: 40, build_ship: 12, build_settler: 10, build_crew: 14,
    build_road: 5, supply_trade: 4, gold_buy: 5, fast_gold: 2, offer_trade: 0.4,
    // movement phase
    end_turn: 3, fish_roll: 8, buy_move: 2, move_ship: 25, chase: 6, exchange: 12,
    crew_to_lair: 60, crew_to_farm: 60, load_spice: 60, load_fish: 60, load_crew: 30, deliver: 200, settle: 200,
  };

  E.randomAction = function (state, box) {
    const d = E.decision(state);
    if (d.type === 'over') return null;
    if (d.type === 'discard') return { type: 'discard', cards: E.sampleCards(state.players[d.p].hand, d.count, box) };
    const list = E.actions(state);
    if (!list.length) return null;
    if (d.type !== 'action' && d.type !== 'movement') return list[BH.randInt(box, list.length)];
    const groups = {};
    for (const a of list) (groups[a.type] = groups[a.type] || []).push(a);
    // scrapping a ship is rarely wise; a ship whose cargo is full of goods should not be scrapped
    if (groups.build_ship && groups.build_ship.some((a) => a.scrap != null)) {
      groups.build_ship = groups.build_ship.filter((a) => { const s = E.ship(state, a.scrap); return s && !s.cargo.length; });
      if (!groups.build_ship.length || BH.rand(box) < 0.8) delete groups.build_ship;
    }
    if (groups.exchange) {
      const loads = groups.exchange.filter((a) => a.toShip.length && !a.toHarbor.length);
      if (loads.length) groups.exchange = loads;
      else if (BH.rand(box) < 0.9) delete groups.exchange;
    }
    if (groups.build_crew) groups.build_crew = groups.build_crew.filter((a) => !a.evict || a.evict === 'crew');
    if (groups.build_settler) groups.build_settler = groups.build_settler.filter((a) => !a.evict || a.evict === 'crew');
    for (const k in groups) if (!groups[k].length) delete groups[k];
    const keys = Object.keys(groups);
    let tot = 0;
    for (const k of keys) tot += WEIGHTS[k] || 1;
    let r = BH.rand(box) * tot;
    let pick = keys[keys.length - 1];
    for (const k of keys) { r -= WEIGHTS[k] || 1; if (r < 0) { pick = k; break; } }
    const opts = groups[pick];
    if (pick === 'move_ship' && BH.rand(box) < 0.85) {
      // sail with a purpose: toward the nearest goal for the ship's cargo
      const byShip = {};
      for (const a of opts) (byShip[a.ship] = byShip[a.ship] || []).push(a);
      const ids = Object.keys(byShip);
      const id = state.flags.activeShip != null && byShip[state.flags.activeShip] && BH.rand(box) < 0.8 ? String(state.flags.activeShip) : ids[BH.randInt(box, ids.length)];
      const s = E.ship(state, +id);
      const dist = seaDistances(state, shipGoals(state, s));
      const here = dist[s.e];
      let best = null, bd = Infinity;
      for (const a of byShip[id]) {
        const dd = dist[a.e] + BH.rand(box) * 0.5;
        if (dd < bd) { bd = dd; best = a; }
      }
      if (best && dist[best.e] < here) return best;
      return byShip[id][BH.randInt(box, byShip[id].length)];
    }
    return opts[BH.randInt(box, opts.length)];
  };

  // A game saved, or an online room started, before the bank became the supply. Back then `supply`
  // held the fish hauls and spice sacks, which are `cargo` now, so that moves out first. Returns
  // true if anything changed; a current game is left alone.
  E.migrate = function (state) {
    if (!state || typeof state !== 'object') return false;
    let changed = false;
    if (state.bank) {
      if (!state.cargo) state.cargo = state.supply;
      state.supply = state.bank;
      delete state.bank;
      changed = true;
    }
    // saved before five and six players: never paired, no player 2
    if (state.paired == null && Array.isArray(state.players)) {
      state.paired = state.players.length >= 5;
      state.p2 = null;
      changed = true;
    }
    return changed;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
