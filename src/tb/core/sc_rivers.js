/* Traders & Barbarians — scenario module "Rivers of Catan" (TB.SC.rivers).
 *
 * Board (boardgen.js): two rivers (state.layout.rivers, riverHexes incl. the 2 swamps), swamps produce
 * nothing, the 12 hex also produces on 2 (hexes[h].nums [12, 2], layout.twelve), 7 bridge sites
 * (layout.bridgeSites: the river crossings between consecutive river hexes and the 2 river mouths at the
 * coast). The robber starts on the first swamp. Coins are on (core: player.gold, buy_gold,
 * gold_for_resource, gold in player trades; never stolen, not in hand size, not monopolised).
 *
 * State added by init:  state.bridges {edge: player}   (public)
 * E.pieces(state, p).bridges = bridges left (3 each).
 * Actions: {t: 'build_bridge', e}   main phase; cost E.cost(state, p, 'bridge') = 2 brick + 1 wood; e must be an
 *   empty bridge site joined to your own road, bridge or building (not through a rival's building).
 * Decisions / steps: none.  viewFor: nothing hidden (gold, bridges are public).
 * VP items (E.vpBreakdown(...).items): {id: 'wealthiest', vp: 1} for the one player with the most gold;
 *   {id: 'poor', vp: -2} for every player tied for the least gold.
 * Helpers: TB.SC.rivers.bridgeSpots(state, p), .riverVertex(state, v), .riverEdge(state, e), .wealth(state).
 *
 * Gold: +1 for each settlement founded on a corner of a river tile (setup included; a city upgrade is not a
 * new settlement), +1 for each road built on a side of a river tile (setup and free roads included), +3 for
 * each bridge. The river tiles are the 7 river hexes, swamps included. Neutral pieces never earn gold.
 *
 * JUDGEMENT CALLS:
 * - Bridges are road-like pieces (core edgePiece hook): they block roads, connect your roads/settlements and
 *   count for Longest Route, and a rival's building cuts them like a road. No road may stand on a bridge site,
 *   for anyone (neutrals included). A bridge is not a "road": building one does not trigger a neutral road in
 *   Catan for Two, and an Earthquake-damaged road does not stop you building bridges.
 * - Wealthiest (+1) and Poor (-2) are computed live from gold among the seated players (never neutrals): at
 *   the start everyone has 0 gold and so everyone is Poor, as everyone takes a Poor tile at setup.
 * - Catan for Two: a settlement on a swamp corner gives 2 trade tokens on top of the usual (coast +1).
 *   "The desert" (Move Robber token, Robber Flees, friendly-robber fallback) is a swamp: the swamp the robber
 *   already stands on, else the first swamp. Without Catan for Two the rulebook makes no such substitution,
 *   so those effects take the robber off the board (Robber Flees: "no desert -> off the board").
 */
(function (root) {
  'use strict';
  const TB = root.TB;
  const BH = root.BH;
  const E = TB.E;
  const K = E.K;
  const G = TB.RIVER_GOLD;
  const LIMIT = TB.SC_LIMITS.rivers.bridges;

  const bridgesOf = (state, p) => { let n = 0; for (const e in state.bridges || {}) if (state.bridges[e] === p) n++; return n; };
  const riverVertex = (state, v) => E.topo(state).verts[v].hexes.some((h) => state.layout.riverHexes.includes(h));
  const riverEdge = (state, e) => E.topo(state).edges[e].hexes.some((h) => state.layout.riverHexes.includes(h));
  const swampVertex = (state, v) => E.topo(state).verts[v].hexes.some((h) => state.layout.swamps.includes(h));

  function bridgeSpots(state, p) {
    if (K.isNeutral(state, p) || bridgesOf(state, p) >= LIMIT) return [];
    return state.layout.bridgeSites.filter((e) => E.roadOwner(state, e) == null && E.roadEdgeOk(state, e) && K.roadConnected(state, p, e));
  }

  /* Gold standings among the seated players: {wealthiest: p | null, poor: [p...]} */
  function wealth(state) {
    const g = state.players.map((pl) => pl.gold || 0);
    const max = Math.max.apply(null, g), min = Math.min.apply(null, g);
    const top = state.players.filter((pl) => g[pl.id] === max);
    return { wealthiest: top.length === 1 ? top[0].id : null, poor: state.players.filter((pl) => g[pl.id] === min).map((pl) => pl.id) };
  }

  function earn(state, p, n, what) {
    K.gainGold(state, p, n);
    K.log(state, K.name(state, p) + ' receives ' + n + ' gold for ' + what + '.', { kind: 'gain', p, gold: n });
  }

  TB.SC.rivers = {
    gold: true,
    bridgeSpots, riverVertex, riverEdge, wealth,

    init(state) { state.bridges = {}; },

    canRoad: (state, e) => !state.layout.bridgeSites.includes(e),
    edgePiece(state, e) { const b = state.bridges && state.bridges[e]; return b == null ? null : b; },
    roadSig: (state) => JSON.stringify(state.bridges || {}),
    pieces(state, p, out) { out.bridges = K.isNeutral(state, p) ? 0 : LIMIT - bridgesOf(state, p); },

    onBuild(state, p, piece, where, how) {
      if (K.isNeutral(state, p) || how === 'neutral') return;
      if (piece === 'settlement' && riverVertex(state, where)) earn(state, p, G.settlement, 'a settlement on a river tile');
      else if (piece === 'road' && riverEdge(state, where)) earn(state, p, G.road, 'a road on a river tile');
    },

    tradeTokens: (state, p, v, n) => (swampVertex(state, v) ? n + 2 : n),

    desertHex(state) {
      if (!state.variants.two) return -1;
      const sw = state.layout.swamps;
      return sw.includes(state.robber) ? state.robber : sw[0];
    },

    vp(state, p, out) {
      if (K.isNeutral(state, p)) return;
      const w = wealth(state);
      if (w.wealthiest === p) out.items.push({ id: 'wealthiest', label: 'Wealthiest Catanian', vp: G.wealthiest });
      if (w.poor.includes(p)) out.items.push({ id: 'poor', label: 'Poor Catanian', vp: G.poor });
    },

    actions: {
      build_bridge: {
        phases: ['main'],
        apply(state, d, a) {
          const p = d.player;
          K.need(bridgesOf(state, p) < LIMIT, 'You have no bridges left.');
          K.need(Number.isInteger(a.e) && state.layout.bridgeSites.includes(a.e), 'Bridges can only be built where a river meets a side of a hex.');
          K.need(bridgeSpots(state, p).includes(a.e), 'A bridge must go on an empty bridge site joined to your own road or building.');
          K.pay(state, p, E.cost(state, p, 'bridge'));
          if (state.strictPhases) state.flags.built = true;
          state.bridges[a.e] = p;
          K.log(state, K.name(state, p) + ' builds a bridge.', { kind: 'build', p, e: a.e, piece: 'bridge' });
          earn(state, p, G.bridge, 'the bridge');
        },
        list(state, p) {
          if (!E.canAfford(state, p, E.cost(state, p, 'bridge'))) return [];
          return bridgeSpots(state, p).map((e) => ({ t: 'build_bridge', e }));
        },
        random(state, p, box) {
          const l = this.list(state, p);
          return l.length ? l[BH.randInt(box, l.length)] : null;
        },
      },
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
