/* Traders & Barbarians — scenario module "Merchant Trains" (TB.SC.caravans).
 *
 * Board (boardgen.js): the watering hole sits in the centre (no number), the robber starts off the board
 * (robber -1) and enters with the first 7 or knight. Train starts: state.layout.trainStarts [{k, v, e}] (the
 * outward edge e from watering-hole corners k0, k2, k4). Target 12.
 *
 * State added by init:
 *   state.trains [{start: k, origin: v, edges: [e...] (in order from the watering hole), head: v, ended: bool}]
 *                three trains, one per start (an empty train has not started yet; its head is its origin)
 *   state.wagons {edge: train index}     state.wagonsLeft (22 at the start)
 *   state.vote   null, or during a voting round {wagons: 1|2, bids: {p: votes}, votes: {p: {train, e}}}
 * Per-turn scratch: state.flags.sc.wagon (you built a settlement/city in your action phase).
 *
 * End of turn (after end_turn, when the active player built at least one settlement or city in the action
 * phase and a wagon can be placed) a voting round runs as pending decisions:
 *   train_bid  {player}            -> {t: 'bid', wool: n, wheat: m}  (0 and 0 = no bid). Bids are paid to the
 *                                     bank at once; a player with no wool/wheat passes automatically.
 *                                     E.actions lists bids of up to 4 cards in all; any amount is accepted.
 *   train_vote {player}            -> {t: 'vote', train, e}          (only when nobody has a majority: every
 *                                     bidder, active player first, puts all their votes on one location)
 *   train_place {player, count, distinct, exclude} -> {t: 'place_wagon', train, e}
 *   A location is {train, e}: e extends train `train` at its head (or is its start edge). Spots are listed by
 *   TB.SC.caravans.wagonSpots(state, exclude?) -> [{train, e}].
 * Resolution (rulebook p.13): one player holds more than half of all votes -> they place; else the location
 * with the most votes; else the player with the most votes places; else the active player places.
 * Catan for Two (p.14): 2 wagons per round; more votes than the opponent -> you place both, on two different
 * trains; a tie (0-0 included) -> each places 1, the active player first.
 *
 * VP items: {id: 'wagons', vp: n} = your buildings with at least 2 wagon edges at their corner (+1 each).
 * Longest Route: a wagon on one of your road edges adds 1 to that road's length (roadWeight hook).
 *
 * JUDGEMENT CALLS:
 * - A train only grows at its head, onto an edge without a wagon (roads do not matter; any edge touching
 *   land). Moving its head onto a corner that another wagon already touches (any train, itself included) is a
 *   merge: that train ends there. A train with no free edge at its head has ended too. With the supply
 *   empty all trains end. An empty train starts only on its own start edge.
 * - The voting round is skipped when no wagon can be placed (supply empty or every train ended); the wagon
 *   is "collected" only in that the round happens. Building only for the neutrals (Catan for Two) or in
 *   setup does not collect a wagon.
 * - Location votes happen only when nobody has a majority; the majority holder (or the player with the most
 *   votes, or the active player) then picks any legal location, not necessarily the one they voted for.
 * - Catan for Two, majority case: the second wagon must join a different train; if no other train can take
 *   it, it stays in the supply. In the tie case each player picks freely.
 * - Robber: there is no desert; Robber Flees, the Move Robber trade-token action and the friendly-robber
 *   fallback take the robber off the board (p.14). The watering hole is a land hex the robber may visit.
 */
(function (root) {
  'use strict';
  const TB = root.TB;
  const BH = root.BH;
  const E = TB.E;
  const K = E.K;
  const VR = TB.VOTE_RES; // ['wool', 'wheat']
  const BID_LIST_MAX = 4;

  const T = (state) => E.topo(state);
  const otherEnd = (state, e, v) => { const ed = T(state).edges[e]; return ed.a === v ? ed.b : ed.a; };

  /* Corners touched by a wagon. */
  function wagonVerts(state) {
    const set = new Set();
    const topo = T(state);
    for (const e in state.wagons) { set.add(topo.edges[e].a); set.add(topo.edges[e].b); }
    return set;
  }
  function trainOptions(state, i) {
    const t = state.trains[i];
    if (t.ended || state.wagonsLeft <= 0) return [];
    if (!t.edges.length) {
      const e = state.layout.trainStarts[i].e;
      return state.wagons[e] == null && E.roadEdgeOk(state, e) ? [e] : [];
    }
    return T(state).verts[t.head].edges.filter((e) => state.wagons[e] == null && E.roadEdgeOk(state, e));
  }
  function wagonSpots(state, exclude) {
    const out = [];
    if (!state.trains) return out;
    state.trains.forEach((t, i) => {
      if (exclude && exclude.includes(i)) return;
      for (const e of trainOptions(state, i)) out.push({ train: i, e });
    });
    return out;
  }
  const spotOk = (state, train, e, exclude) => wagonSpots(state, exclude).some((s) => s.train === train && s.e === e);
  const wagonEdgesAt = (state, v) => T(state).verts[v].edges.filter((e) => state.wagons[e] != null).length;

  function placeWagon(state, p, train, e) {
    const t = state.trains[train];
    const from = t.head;
    const to = otherEnd(state, e, from);
    const merge = wagonVerts(state).has(to);
    t.edges.push(e);
    t.head = to;
    state.wagons[e] = train;
    state.wagonsLeft--;
    K.log(state, (p != null ? K.name(state, p) + ' adds' : 'The vote adds') + ' a wagon to merchant train ' + (train + 1) + '.', { kind: 'build', p, e, piece: 'wagon', train });
    if (merge) {
      t.ended = true;
      K.log(state, 'Merchant train ' + (train + 1) + ' meets another train and ends there.', { kind: 'info', train });
    }
    // trains that can no longer grow are finished
    state.trains.forEach((x, i) => {
      if (!x.ended && x.edges.length && !trainOptions(state, i).length) {
        x.ended = true;
        if (state.wagonsLeft > 0) K.log(state, 'Merchant train ' + (i + 1) + ' cannot be extended any further and ends.', { kind: 'info', train: i });
      }
    });
    if (state.wagonsLeft <= 0) K.log(state, 'The last wagon has been placed: every merchant train has ended.', { kind: 'info' });
  }

  function bidOptions(state, p) {
    const h = state.players[p].hand;
    const out = [];
    for (let w = 0; w <= h.wool; w++) for (let m = 0; m <= h.wheat; m++) if (w + m <= BID_LIST_MAX) out.push({ t: 'bid', wool: w, wheat: m });
    return out;
  }
  const isCount = (x) => x == null || (Number.isInteger(x) && x >= 0);

  function placeDecision(state, p, count, distinct) {
    state.pending.push({ type: 'train_place', player: p, count, distinct: !!distinct, exclude: [] });
  }

  TB.SC.caravans = {
    wagonSpots, wagonEdgesAt,

    init(state) {
      state.trains = state.layout.trainStarts.map((s) => ({ start: s.k, origin: s.v, edges: [], head: s.v, ended: false }));
      state.wagons = {};
      state.wagonsLeft = state.huge ? TB.CARAVAN_WAGONS_HUGE : state.paired ? TB.CARAVAN_WAGONS_BIG : TB.CARAVAN_WAGONS;
      state.vote = null;
    },

    desertHex: () => -1,

    onBuild(state, p, piece, where, how) {
      if (how === 'build' && (piece === 'settlement' || piece === 'city') && !K.isNeutral(state, p) && p === E.actor(state)) state.flags.sc.wagon = true;
    },

    roadWeight: (state, e) => (state.wagons && state.wagons[e] != null ? 1 : 0),
    roadSig: (state) => Object.keys(state.wagons || {}).join(','),

    vp(state, p, out) {
      let n = 0;
      state.buildings.forEach((b, v) => { if (b && b.p === p && wagonEdgesAt(state, v) >= 2) n++; });
      if (n) out.items.push({ id: 'wagons', label: 'Buildings between wagons', vp: n });
    },

    endTurn(state, p) {
      if (!state.flags.sc.wagon) return;
      if (!wagonSpots(state).length) {
        K.log(state, 'No wagon can be placed any more, so there is no voting round.', { kind: 'info' });
        return;
      }
      const two = state.variants.two && state.players.length === 2;
      state.vote = { wagons: two ? 2 : 1, bids: {}, votes: {} };
      K.log(state, 'Voting round: ' + K.name(state, p) + ' built this turn, so ' + (two ? '2 wagons join' : 'a wagon joins') + ' the merchant trains. Everyone may bid wool and wheat.', { kind: 'info', p });
      for (const q of K.orderFrom(state, p)) state.pending.push({ type: 'train_bid', player: q });
      K.step(state, { k: 'train_tally' });
    },

    decisions: {
      train_bid: {
        apply(state, d, a) {
          K.need(a.t === 'bid', 'Bid any number of wool and wheat cards (or none).');
          K.need(isCount(a.wool) && isCount(a.wheat), 'Bad card count.');
          const bid = { wool: a.wool || 0, wheat: a.wheat || 0 };
          const pl = state.players[d.player];
          K.need(pl.hand.wool >= bid.wool && pl.hand.wheat >= bid.wheat, 'You do not hold those cards.');
          state.pending.shift();
          const n = bid.wool + bid.wheat;
          if (n) K.pay(state, d.player, bid);
          state.vote.bids[d.player] = n;
          K.log(state, n ? K.name(state, d.player) + ' bids ' + K.listCards(bid) + ' (' + K.plural(n, 'vote') + ').' : K.name(state, d.player) + ' does not bid.', { kind: 'vote', p: d.player, bid, votes: n });
        },
        list: (state, d) => bidOptions(state, d.player),
        random(state, d, box) {
          const h = state.players[d.player].hand;
          if (BH.randInt(box, 2) === 0) return { t: 'bid', wool: 0, wheat: 0 };
          return { t: 'bid', wool: BH.randInt(box, Math.min(h.wool, 3) + 1), wheat: BH.randInt(box, Math.min(h.wheat, 3) + 1) };
        },
        auto(state, d) {
          const h = state.players[d.player].hand;
          if (VR.some((r) => h[r] > 0)) return false;
          state.pending.shift();
          state.vote.bids[d.player] = 0;
          K.log(state, K.name(state, d.player) + ' has no wool or wheat to bid.', { kind: 'vote', p: d.player, votes: 0 });
          return true;
        },
      },
      train_vote: {
        apply(state, d, a) {
          K.need(a.t === 'vote', 'Put your votes on a location for the wagon.');
          K.need(Number.isInteger(a.train) && Number.isInteger(a.e) && spotOk(state, a.train, a.e), 'Choose a place where the wagon can go.');
          state.pending.shift();
          state.vote.votes[d.player] = { train: a.train, e: a.e };
          K.log(state, K.name(state, d.player) + ' puts ' + K.plural(state.vote.bids[d.player], 'vote') + ' on a spot on merchant train ' + (a.train + 1) + '.', { kind: 'vote', p: d.player, train: a.train, e: a.e });
        },
        list: (state) => wagonSpots(state).map((s) => ({ t: 'vote', train: s.train, e: s.e })),
      },
      train_place: {
        apply(state, d, a) {
          K.need(a.t === 'place_wagon', 'Place the wagon.');
          K.need(Number.isInteger(a.train) && Number.isInteger(a.e) && spotOk(state, a.train, a.e, d.exclude), d.exclude.length ? 'Add this wagon to a different merchant train.' : 'A wagon must start a train at the watering hole or join the front of a train.');
          placeWagon(state, d.player, a.train, a.e);
          d.count--;
          if (d.distinct) d.exclude.push(a.train);
          if (d.count <= 0) state.pending.shift();
        },
        list: (state, d) => wagonSpots(state, d.exclude).map((s) => ({ t: 'place_wagon', train: s.train, e: s.e })),
        auto(state, d) {
          if (wagonSpots(state, d.exclude).length) return false;
          state.pending.shift();
          K.log(state, 'There is nowhere ' + (d.exclude.length ? 'else ' : '') + 'to place ' + (d.count > 1 ? 'the wagons' : 'a wagon') + '.', { kind: 'info', p: d.player });
          return true;
        },
      },
    },

    steps: {
      train_tally(state) {
        const v = state.vote;
        const cur = E.actor(state); // player 2 is the active player of their own voting round
        const order = K.orderFrom(state, cur);
        const bids = order.map((q) => v.bids[q] || 0);
        const total = bids.reduce((s, x) => s + x, 0);
        if (v.wagons === 2) {
          const [a, b] = bids;
          if (a !== b) {
            const w = a > b ? order[0] : order[1];
            K.log(state, K.name(state, w) + ' has more votes and places both wagons, on different trains.', { kind: 'vote', p: w });
            placeDecision(state, w, 2, true);
          } else {
            K.log(state, 'The votes are tied: each player places one wagon, starting with ' + K.name(state, cur) + '.', { kind: 'vote' });
            placeDecision(state, order[0], 1);
            placeDecision(state, order[1], 1);
          }
          K.step(state, { k: 'train_done' });
          return;
        }
        const maj = order.find((q, i) => total > 0 && bids[i] * 2 > total);
        if (maj != null) {
          K.log(state, K.name(state, maj) + ' holds the majority of the votes and chooses where the wagon goes.', { kind: 'vote', p: maj });
          placeDecision(state, maj, 1);
          K.step(state, { k: 'train_done' });
          return;
        }
        if (total === 0) {
          K.log(state, 'Nobody bids, so ' + K.name(state, cur) + ' chooses where the wagon goes.', { kind: 'vote', p: cur });
          placeDecision(state, cur, 1);
          K.step(state, { k: 'train_done' });
          return;
        }
        order.forEach((q, i) => { if (bids[i] > 0) state.pending.push({ type: 'train_vote', player: q }); });
        K.step(state, { k: 'train_resolve' });
      },
      train_resolve(state) {
        const v = state.vote;
        K.step(state, { k: 'train_done' });
        const cur = E.actor(state);
        const order = K.orderFrom(state, cur);
        const tally = new Map();
        for (const q of order) {
          const c = v.votes[q];
          if (!c) continue;
          const key = c.train + ':' + c.e;
          const o = tally.get(key) || { train: c.train, e: c.e, n: 0 };
          o.n += v.bids[q] || 0;
          tally.set(key, o);
        }
        const locs = Array.from(tally.values()).filter((o) => spotOk(state, o.train, o.e));
        const best = Math.max.apply(null, locs.map((o) => o.n).concat([0]));
        const top = locs.filter((o) => o.n === best);
        if (best > 0 && top.length === 1) {
          K.log(state, 'One place has the most votes.', { kind: 'vote' });
          placeWagon(state, null, top[0].train, top[0].e);
          return;
        }
        const bids = order.map((q) => v.bids[q] || 0);
        const mb = Math.max.apply(null, bids);
        const lead = order.filter((q, i) => bids[i] === mb);
        const chooser = lead.length === 1 ? lead[0] : cur;
        K.log(state, (lead.length === 1 ? K.name(state, chooser) + ' has the most votes' : 'Still tied, so the active player decides') + ' and chooses where the wagon goes.', { kind: 'vote', p: chooser });
        placeDecision(state, chooser, 1);
      },
      train_done(state) { state.vote = null; },
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
