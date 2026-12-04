/* Traders & Barbarians — scenario module "Traders & Barbarians" (TB.SC.traders).
 *
 * Rules (rulebook pp. 20-24): three commodity hexes (quarry, glassworks, castle) with interior paths to a centre
 * plaza; no roads on the "X" coast sides; no settlement on a plaza; 3 barbarians stand on sides; no robber; no
 * Longest Route; Largest Army from this scenario's Knight cards; coins, each player starts with 5 gold; the second
 * setup placement is a city (1 card per hex) and your wagon starts on its corner. 2 and 12 are rolled again.
 * A 7: discard, then move 1 barbarian to a side without one; on a road, steal 1 random card from its owner.
 * Action phase: upgrade your wagon (costs per TB.WAGON). End of turn: move your wagon (MP per level; a side
 * costs 2, 1 on your own road, 1 + 1 gold to the owner on another player's road, +2 with a barbarian; once per
 * wagon move 1 wheat = +2 MP), drive off barbarians (one die, range per level), and on entering a plaza deliver
 * (1 VP + gold per level) and draw a commodity. Target 13.
 *
 * State: state.barbarians = [edge, edge, edge] (four with 7-8 players; index = barbarian identity), state.stacks {quarry, glassworks,
 * ccastle} (top first; hidden by viewFor), state.commoditySpent (tokens spent in Catan for Two),
 * players[p].wagon = {v, level 1..5, cargo: null|'sand'|'marble'|'glass'|'tools'} (public), players[p].delivered
 * (count, public; 1 VP each). Per turn: flags.sc.swift (Swift Journey played),
 * flags.sc.driven [barbarian indices already tried]. Per wagon move: the wagon decision's wheat (bonus used).
 *
 * Actions on your turn:
 *   upgrade_wagon {}                                     (main)
 *   commodity_barbarian {from: edge, to: edge}           (preroll/main, Catan for Two only: pay your cargo token)
 * Decisions:
 *   move_barbarian {reason: 'seven'|'knight'|'drive_off', from?}  -> {t:'move_barbarian', from: edge, to: edge}
 *   wagon {mp, move, moves, neutralPaid, wheat}  (end of turn)  -> {t:'wagon_step', e} | {t:'wagon_wheat'} |
 *                                                           {t:'drive_off', e} | {t:'wagon_stop'}
 *   deliver {hex, key}                                   -> {t:'deliver', yes: bool}
 * Development cards: knight (play {card:'knight'}: then move_barbarian), road_building (core), swift_journey
 * (play {card:'swift_journey'}), victory_point (core, hidden until it wins).
 * Log kinds for the UI: 'wagon' {p, e, from, to, mp, gold}, 'barbarian' {p, from, to}, 'drive_off' {p, e, die,
 * ok}, 'deliver' {p, hex, token, gold}, 'commodity' {p, hex, token}, 'upgrade' {p, level}.
 *
 * Judgement calls:
 * - Barbarians stand on any side touching land (interior paths and X sides included), never two on one side.
 * - A wagon moves only along sides touching land; X sides carry no roads but may be driven along (cost 2).
 * - Earthquake (event cards): a damaged road costs 2 MP to cross (instead of 1); a rival's damaged road still
 *   earns its owner the 1 gold; a barbarian adds its +2 as usual.
 * - Wheat: p.23 says 1 wheat speeds the wagon once per turn, but the scenario's player aid says "+2 MP (up to 2x
 *   per turn)". We allow it once per wagon move: so only a Swift Journey turn (two moves) can use it twice.
 * - Entering a plaza ends that move; with Swift Journey the second move may start from the plaza. Delivering is
 *   optional (deliver {yes:false}); a token is drawn whenever the wagon is empty after the delivery step.
 * - Drive-off: may be tried at any corner touching the barbarian's side (also before the first step); each
 *   barbarian once per turn (both moves together); level 1 has no range, so nothing is listed.
 * - Catan for Two: a settlement (or the setup city) touching a commodity hex earns +1 trade token. The robber
 *   token action is replaced by commodity_barbarian: the token spent is the commodity on your wagon (it leaves
 *   the game), the barbarian goes to a side with no road and no barbarian, no steal, and it counts as the turn's
 *   one trade-token action. Crossing neutral roads: the 1-gold fees of one move go alternately to the supply and
 *   to the opponent, starting with the supply (half rounded up to the supply, half rounded down to the opponent).
 * - Friendly Robber variant: no card is stolen from a player with 2 public points or fewer.
 * - Robber Flees: nothing; Robber Attacks: the 7 above; Conflict / Trade Advantage use the core (no Longest
 *   Road holder here, so Trade Advantage does nothing). */
(function (root) {
  'use strict';
  const TB = root.TB;
  const BH = root.BH;
  const E = TB.E;
  const K = E.K;
  const T = (s) => E.topo(s);
  const W = TB.WAGON;
  const MV = TB.WAGON_MOVE;
  const KEYS = ['quarry', 'glassworks', 'ccastle'];

  const two = (s) => !!s.variants.two;
  const isX = (s, e) => s.layout.xEdges.includes(e);
  const barbAt = (s, e) => s.barbarians.indexOf(e);
  // the commodity hexes: one of each kind with 3-4 players; with 5-6 three quarries, three glassworks and the
  // castle, with 7-8 two castles (layout.commodityList [{hex, key, old}]); every hex of a kind draws from that
  // kind's one stack
  const commodityList = (s) => s.layout.commodityList || KEYS.map((k) => ({ hex: s.layout.commodity[k], key: k }));
  const keyOfHex = (s, h) => { const c = commodityList(s).find((x) => x.hex === h); return c ? c.key : null; };
  const plazaKey = (s, v) => { const h = T(s).verts[v].plaza; if (h == null) return null; return keyOfHex(s, h); };
  const commodityName = (c) => (TB.COMMODITY_LABEL[c] || c).toLowerCase();
  const placeName = (k) => (k === 'ccastle' ? 'castle' : k);
  const victimOk = (s, q) => !s.variants.friendlyRobber || E.publicVp(s, q) > TB.FRIENDLY_VP;
  const freeEdges = (s, noRoad) => T(s).edges.filter((ed) => E.roadEdgeOk(s, ed.id) && barbAt(s, ed.id) < 0 && !(noRoad && E.roadOwner(s, ed.id) != null)).map((ed) => ed.id);
  const driven = (s) => s.flags.sc.driven || [];
  const mpFor = (s, p) => W.mp[s.players[p].wagon.level - 1];

  // ------------------------------------------------------------------ barbarians
  function moveBarbarian(s, p, from, to, why) {
    const i = barbAt(s, from);
    s.barbarians[i] = to;
    K.log(s, K.name(s, p) + ' moves a barbarian' + (why ? ' (' + why + ')' : '') + '.', { kind: 'barbarian', p, from, to });
  }
  function barbarianMoves(s, d) {
    const out = [];
    const froms = d.from != null ? [d.from] : s.barbarians.slice().sort((a, b) => a - b);
    const to = freeEdges(s, false);
    for (const f of froms) for (const e of to) out.push({ t: 'move_barbarian', from: f, to: e });
    return out;
  }

  // ------------------------------------------------------------------ wagon movement
  /* What crossing side e costs p: {mp, gold, owner} or null when the side is not drivable. */
  function stepCost(s, p, e) {
    if (!E.roadEdgeOk(s, e)) return null;
    const owner = E.roadOwner(s, e);
    let mp = owner == null ? MV.plain : (s.damaged[e] ? MV.damaged : owner === p ? MV.own : MV.rival);
    const gold = owner != null && owner !== p ? MV.rivalGold : 0;
    if (barbAt(s, e) >= 0) mp += MV.barbarian;
    return { mp, gold, owner };
  }
  function wagonSteps(s, d) {
    const p = d.player;
    const v = s.players[p].wagon.v;
    const out = [];
    for (const e of T(s).verts[v].edges) {
      const c = stepCost(s, p, e);
      if (c && c.mp <= d.mp && c.gold <= s.players[p].gold) out.push(e);
    }
    return out;
  }
  function driveOffs(s, p) {
    const w = s.players[p].wagon;
    if (!W.driveOff[w.level - 1].length) return [];
    const out = [];
    s.barbarians.forEach((e, i) => { if (T(s).verts[w.v].edges.includes(e) && !driven(s).includes(i)) out.push(e); });
    return out.sort((a, b) => a - b);
  }
  function drawToken(s, p, key) {
    const w = s.players[p].wagon;
    if (w.cargo || !s.stacks[key].length) return;
    w.cargo = s.stacks[key].shift();
    K.log(s, K.name(s, p) + ' loads ' + commodityName(w.cargo) + ' at the ' + placeName(key) + '.', { kind: 'commodity', p, hex: T(s).verts[w.v].plaza != null ? T(s).verts[w.v].plaza : s.layout.commodity[key], token: w.cargo });
  }
  function endMove(s, d, key) {
    s.pending.shift();
    if (d.move < d.moves) s.pending.unshift({ type: 'wagon', player: d.player, mp: mpFor(s, d.player), move: d.move + 1, moves: d.moves, neutralPaid: 0, wheat: false });
    if (key) {
      const w = s.players[d.player].wagon;
      if (w.cargo && TB.WANTS[key].includes(w.cargo)) s.pending.unshift({ type: 'deliver', player: d.player, hex: T(s).verts[w.v].plaza, key });
      else drawToken(s, d.player, key);
    }
  }

  // ------------------------------------------------------------------ decisions
  const decisions = {
    move_barbarian: {
      list: (s, d) => barbarianMoves(s, d),
      random(s, d, box) {
        const froms = d.from != null ? [d.from] : s.barbarians;
        const to = freeEdges(s, false);
        if (!to.length) return null;
        return { t: 'move_barbarian', from: froms[BH.randInt(box, froms.length)], to: to[BH.randInt(box, to.length)] };
      },
      apply(s, d, a) {
        K.need(a.t === 'move_barbarian' && Number.isInteger(a.from) && Number.isInteger(a.to), 'Move a barbarian to a side without one.');
        K.need(barbAt(s, a.from) >= 0 && (d.from == null || d.from === a.from), d.from != null ? 'Move the barbarian you drove off.' : 'Pick up one of the barbarians.');
        K.need(E.roadEdgeOk(s, a.to) && barbAt(s, a.to) < 0, 'The barbarian must go to a side without a barbarian.');
        s.pending.shift();
        const p = d.player;
        moveBarbarian(s, p, a.from, a.to, d.reason === 'knight' ? 'Knight' : d.reason === 'drive_off' ? 'driven off' : '');
        if (d.reason === 'drive_off') return;
        const q = s.roads[a.to];
        if (q != null && q !== p && !E.isNeutral(s, q) && E.handSize(s, q) > 0 && victimOk(s, q)) K.stealRandom(s, q, p);
      },
      auto(s, d) {
        if (barbAt(s, d.from != null ? d.from : s.barbarians[0]) >= 0 && freeEdges(s, false).length) return false;
        s.pending.shift();
        return true;
      },
    },
    wagon: {
      list(s, d) {
        const p = d.player;
        const out = wagonSteps(s, d).map((e) => ({ t: 'wagon_step', e }));
        if (!d.wheat && s.players[p].hand.wheat > 0) out.push({ t: 'wagon_wheat' });
        for (const e of driveOffs(s, p)) out.push({ t: 'drive_off', e });
        out.push({ t: 'wagon_stop' });
        return out;
      },
      apply(s, d, a) {
        const p = d.player;
        const pl = s.players[p];
        const w = pl.wagon;
        switch (a && a.t) {
          case 'wagon_stop':
            K.log(s, K.name(s, p) + ' stops the wagon.', { kind: 'wagon_stop', p });
            endMove(s, d, null);
            return;
          case 'wagon_wheat':
            K.need(!d.wheat, 'Wheat can speed up your wagon only once per move.');
            K.need(pl.hand.wheat > 0, 'You have no wheat.');
            K.pay(s, p, { wheat: 1 });
            d.wheat = true;
            d.mp += MV.wheatBonus;
            K.log(s, K.name(s, p) + ' feeds the oxen 1 wheat: +' + MV.wheatBonus + ' movement points.', { kind: 'wagon_wheat', p });
            return;
          case 'drive_off': {
            K.need(Number.isInteger(a.e) && driveOffs(s, p).includes(a.e), 'Your wagon must stand at a corner of that barbarian\'s side, once per barbarian per turn, with an upgraded wagon.');
            const i = barbAt(s, a.e);
            s.flags.sc.driven = driven(s).concat([i]);
            const r = K.die(s);
            const ok = W.driveOff[w.level - 1].includes(r);
            K.log(s, K.name(s, p) + ' tries to drive off a barbarian and rolls ' + r + (ok ? ': it flees.' : ': it stays.'), { kind: 'drive_off', p, e: a.e, die: r, ok });
            if (ok) s.pending.unshift({ type: 'move_barbarian', player: p, reason: 'drive_off', from: a.e });
            return;
          }
          case 'wagon_step': {
            K.need(Number.isInteger(a.e) && T(s).verts[w.v].edges.includes(a.e), 'The wagon moves along a side from its corner.');
            const c = stepCost(s, p, a.e);
            K.need(c, 'The wagon cannot go there.');
            K.need(c.mp <= d.mp, 'Not enough movement points left (' + c.mp + ' needed).');
            K.need(c.gold <= pl.gold, 'You need 1 gold to use another player\'s road.');
            let paidTo = null;
            if (c.gold) {
              if (E.isNeutral(s, c.owner)) {
                if (d.neutralPaid % 2 === 1) { K.transfer(s, p, 1 - p, 'gold', 1); paidTo = 1 - p; } else K.payGold(s, p, 1);
                d.neutralPaid++;
              } else { K.transfer(s, p, c.owner, 'gold', 1); paidTo = c.owner; }
            }
            d.mp -= c.mp;
            const ed = T(s).edges[a.e];
            const from = w.v;
            w.v = ed.a === from ? ed.b : ed.a;
            K.log(s, K.name(s, p) + '\'s wagon moves on (' + c.mp + ' MP' + (c.gold ? ', 1 gold to ' + (paidTo == null ? 'the supply' : K.name(s, paidTo)) : '') + ').', { kind: 'wagon', p, e: a.e, from, to: w.v, mp: c.mp, gold: c.gold, paidTo });
            const key = plazaKey(s, w.v);
            if (key) endMove(s, d, key);
            return;
          }
          default:
            K.fail('Move your wagon, or stop.');
        }
      },
    },
    deliver: {
      list: () => [{ t: 'deliver', yes: true }, { t: 'deliver', yes: false }],
      apply(s, d, a) {
        K.need(a.t === 'deliver' && typeof a.yes === 'boolean', 'Deliver your commodity, or keep it.');
        const p = d.player;
        const w = s.players[p].wagon;
        s.pending.shift();
        if (a.yes && w.cargo && TB.WANTS[d.key].includes(w.cargo)) {
          const token = w.cargo;
          const g = W.value[w.level - 1];
          w.cargo = null;
          s.players[p].delivered++;
          K.gainGold(s, p, g);
          K.log(s, K.name(s, p) + ' delivers ' + commodityName(token) + ' to the ' + placeName(d.key) + ': 1 victory point and ' + g + ' gold.', { kind: 'deliver', p, hex: d.hex, token, gold: g });
        }
        drawToken(s, p, d.key);
      },
      auto(s, d) {
        const w = s.players[d.player].wagon;
        if (w.cargo && TB.WANTS[d.key].includes(w.cargo)) return false;
        s.pending.shift();
        drawToken(s, d.player, d.key);
        return true;
      },
    },
  };

  // ------------------------------------------------------------------ actions on your turn
  const upgradeCost = (s, p) => { const l = s.players[p].wagon.level; return l < W.mp.length ? W.upgrade[l - 1] : null; };
  function commodityMoves(s, p) {
    if (!two(s) || s.flags.tokens || !s.players[p].wagon.cargo) return [];
    const to = freeEdges(s, true);
    const out = [];
    for (const f of s.barbarians.slice().sort((a, b) => a - b)) for (const e of to) out.push({ t: 'commodity_barbarian', from: f, to: e });
    return out;
  }
  const actions = {
    upgrade_wagon: {
      phases: ['main'],
      list(s, p) { const c = upgradeCost(s, p); return c && E.canAfford(s, p, c) ? [{ t: 'upgrade_wagon' }] : []; },
      random(s, p) { const c = upgradeCost(s, p); return c && E.canAfford(s, p, c) ? { t: 'upgrade_wagon' } : null; },
      apply(s, d, a) {
        const p = d.player;
        const c = upgradeCost(s, p);
        K.need(c, 'Your wagon is fully upgraded.');
        K.need(E.canAfford(s, p, c), 'You need ' + K.listCards(c) + ' to upgrade your wagon.');
        K.pay(s, p, c);
        if (s.strictPhases) s.flags.built = true;
        const w = s.players[p].wagon;
        w.level++;
        K.log(s, K.name(s, p) + ' upgrades their wagon to level ' + w.level + (w.level === W.mp.length ? ' (1 victory point)' : '') + '.', { kind: 'upgrade', p, level: w.level });
      },
    },
    commodity_barbarian: {
      phases: ['preroll', 'main'],
      list: (s, p) => commodityMoves(s, p),
      random(s, p, box) {
        const l = commodityMoves(s, p);
        return l.length ? l[BH.randInt(box, l.length)] : null;
      },
      apply(s, d, a) {
        const p = d.player;
        K.need(two(s), 'Only in Catan for Two.');
        K.need(!s.flags.tokens, 'You may use a token action only once per turn.');
        K.need(s.players[p].wagon.cargo, 'You carry no commodity token.');
        K.need(Number.isInteger(a.from) && Number.isInteger(a.to) && barbAt(s, a.from) >= 0, 'Pick up one of the barbarians.');
        K.need(E.roadEdgeOk(s, a.to) && barbAt(s, a.to) < 0 && E.roadOwner(s, a.to) == null, 'The barbarian must go to a side with no road and no barbarian.');
        const token = s.players[p].wagon.cargo;
        s.players[p].wagon.cargo = null;
        s.commoditySpent = (s.commoditySpent || 0) + 1;
        s.flags.tokens = true;
        K.log(s, K.name(s, p) + ' gives up a ' + commodityName(token) + ' token.', { kind: 'tokens', p, token });
        moveBarbarian(s, p, a.from, a.to, '');
      },
    },
  };

  // ------------------------------------------------------------------ the module
  TB.SC.traders = {
    target: 13,
    devDeck: 'traders',
    robber: false,
    longestRoute: false,
    gold: true,
    startGold: TB.START_GOLD.traders,
    decisions,
    actions,
    dev: {
      knight: { army: true, play(s, p) { s.pending.unshift({ type: 'move_barbarian', player: p, reason: 'knight' }); } },
      swift_journey: { play(s, p) { s.flags.sc.swift = true; K.log(s, 'Their wagon may move twice this turn.', { kind: 'info', p }); } },
    },
    init(s) {
      s.barbarians = s.layout.barbarianStarts.slice();
      s.stacks = {};
      for (const k of KEYS) s.stacks[k] = BH.shuffle(s, s.huge ? TB.stackListHuge(k) : s.paired ? TB.stackListBig(k) : TB.stackList(k));
      s.commoditySpent = 0;
      for (const pl of s.players) { pl.wagon = { v: -1, level: 1, cargo: null }; pl.delivered = 0; }
    },
    setupKind: (s, p, round) => (round === 2 ? 'city' : 'settlement'),
    canRoad: (s, e) => !isX(s, e),
    // no settlement on a plaza; a corner whose only land sides are X sides (it touches only a commodity hex and
    // the sea) could never get a road, so it is no setup spot either
    canSettle: (s, v) => T(s).verts[v].plaza == null && T(s).verts[v].edges.some((e) => E.roadEdgeOk(s, e) && !isX(s, e)),
    onBuild(s, p, piece, where, how, info) {
      if (how === 'setup' && piece === 'city' && p < s.players.length) s.players[p].wagon.v = where;
    },
    // 2 and 12 are rolled again (with 5-8 players those discs are on the island and produce as normal)
    reroll: (s, sum) => !s.paired && (sum === 2 || sum === 12),
    seven(s, p) { s.pending.push({ type: 'move_barbarian', player: p, reason: 'seven' }); return true; },
    eventEffect(s, card) {
      if (card.ev === 'robber_flees') { K.log(s, 'There is no robber here: nothing happens.', { kind: 'info' }); return true; }
      return false;
    },
    tradeTokens(s, p, v, n) {
      return n + (T(s).verts[v].hexes.some((h) => keyOfHex(s, h) != null) ? 1 : 0);
    },
    vp(s, p, out) {
      if (p >= s.players.length) return;
      const pl = s.players[p];
      if (pl.delivered) out.items.push({ id: 'commodities', label: 'Commodities delivered', vp: pl.delivered });
      if (pl.wagon.level >= W.mp.length) out.items.push({ id: 'wagon', label: 'Fully upgraded wagon', vp: W.topVp });
    },
    endTurn(s, p) {
      if (s.players[p].wagon.v < 0) return;
      s.pending.push({ type: 'wagon', player: p, mp: mpFor(s, p), move: 1, moves: s.flags.sc.swift ? 2 : 1, neutralPaid: 0, wheat: false });
    },
    viewFor(s, view) {
      for (const k of KEYS) view.stacks[k] = view.stacks[k].map(() => '?');
    },
    // exposed for the UI and bots
    stepCost, wagonSteps, driveOffs, barbarianMoves, plazaKey, freeEdges, commodityList,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
