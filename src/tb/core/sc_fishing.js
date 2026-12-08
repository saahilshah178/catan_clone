/* Traders & Barbarians — scenario module "Fishing on Catan" (TB.SC.fishing).
 *
 * Board (boardgen.js): the lake replaces the desert (numbers 2, 3, 11, 12 in hexes[lake].nums), six fishing
 * grounds sit in the frame (state.layout.fishGrounds [{id, num, hex, notch, verts}]), the robber starts off
 * the board (robber -1) and enters with the first 7 or knight (core move_robber from -1).
 *
 * State added by init:
 *   state.fishSupply  [1|2|3|'boot', ...]  face-down supply, top first (hidden in viewFor: '?')
 *   state.fishDiscard [1|2|3, ...]         face-up pile of spent / swapped tokens (public)
 *   players[p].fish   [1|2|3, ...]         a player's fish tokens (rivals see '?' per token in viewFor)
 *   players[p].boot   bool                 holds the old boot (face up, public)
 * Per-turn scratch: state.flags.sc.swapped {p: true} (the once-per-turn swap at 7 tokens is used).
 *
 * Actions (your own turn, before or after rolling):
 *   {t: 'fish', what: 'remove_robber'|'steal'|'take'|'road'|'dev', pay?: [values], target? (steal: player id),
 *    res? (take: resource), e? (road: edge)}
 *     pay lists token VALUES (e.g. [3, 1]); omitted = the engine picks the cheapest payment (least overpay,
 *     then fewest tokens). Every paid token must be needed (sum - smallest < cost); excess fish are lost.
 *     Costs TB.FISH_COST: remove robber 2, steal 3, take 4, road 5, dev 7 (one fewer each for the player with
 *     fewer public VP in Catan for Two). E.actions lists each option once with the cheapest payment.
 *   {t: 'give_boot', to}   give the old boot to a player whose public VP >= yours.
 * Decisions:
 *   fish_swap {player}: you hold 7 fish and would draw more; answer {t: 'fish_swap', value} (discard one token
 *     of that value and draw a replacement; then stop drawing) or {t: 'skip'} (stop drawing).
 * Steps: fish_draw {queue: [[p, n], ...]} (production draws, active player first, clockwise).
 * Helpers for UI/bots: TB.SC.fishing.fishCost(state, p, what), .bestPay(fish, cost), .fishTotal(fish).
 * VP: no extra items; the boot holder's target is +1 (targetFor), read it with E.target(state, p).
 *
 * JUDGEMENT CALLS (rulebook p.9-10 and its Catan for Two notes):
 * - Production draws: each producing player draws all of their tokens (one at a time) before the next
 *   player, starting with the active player and going clockwise.
 * - The 7-token cap: the swap is offered once per player per turn (two production phases in Catan for Two
 *   share it); declining does not use it up. After a swap (or when the swap is already used) that player
 *   draws nothing more in this production. The boot never counts toward the 7.
 * - Fish actions may be taken before rolling as well as in the action phase ("during your turn").
 * - Epidemic (event cards) only reduces resource cards, so cities still draw 2 fish tokens.
 * - Overpaying with a token that is not needed is refused (the rulebook only says excess fish are lost);
 *   bots/UI may omit `pay` to let the engine choose.
 * - A fish-bought road follows the free-road rules (and triggers the neutral road in Catan for Two); a
 *   fish-bought development card cannot be played on the turn it is taken, like a bought one.
 * - Catan for Two: no trade tokens (all 20 stay in the supply), each player starts with 2x1, 2x2, 1x3 fish
 *   taken out of the supply, no fish for the second setup settlement, "fewer VPs" uses public VP.
 * - Robber Flees / friendly-robber fallback: there is no desert, so the robber leaves the board.
 */
(function (root) {
  'use strict';
  const TB = root.TB;
  const BH = root.BH;
  const E = TB.E;
  const K = E.K;
  const { RES } = TB;
  const WHATS = ['remove_robber', 'steal', 'take', 'road', 'dev'];
  const LABELS = {
    remove_robber: 'take the robber off the board', steal: 'steal a random resource', take: 'take a resource of their choice',
    road: 'build a free road', dev: 'take a free development card',
  };

  const fishTotal = (fish) => fish.reduce((s, x) => s + x, 0);
  const isSeat = (state, q) => Number.isInteger(q) && q >= 0 && q < state.players.length;

  function fishCost(state, p, what) {
    let c = TB.FISH_COST[what];
    if (state.variants.two && state.players.length === 2) {
      if (E.publicVp(state, p) < E.publicVp(state, 1 - p)) c -= 1;
    }
    return c;
  }
  /* The cheapest payment: least total at or above cost, then fewest tokens. Values, largest first. */
  function bestPay(fish, cost) {
    const n = fish.length;
    let best = null, bs = Infinity, bc = Infinity;
    for (let m = 1; m < 1 << n; m++) {
      let s = 0, c = 0;
      for (let i = 0; i < n; i++) if (m & (1 << i)) { s += fish[i]; c++; }
      if (s < cost) continue;
      if (s < bs || (s === bs && c < bc)) { bs = s; bc = c; best = m; }
    }
    if (best == null) return null;
    const out = [];
    for (let i = 0; i < n; i++) if (best & (1 << i)) out.push(fish[i]);
    return out.sort((a, b) => b - a);
  }
  /* Check a payment (token values) against a hand of fish; returns the values. */
  function checkPay(fish, pay, cost) {
    K.need(Array.isArray(pay) && pay.length > 0 && pay.length <= fish.length, 'Choose the fish tokens to pay with.');
    const left = fish.slice();
    for (const x of pay) {
      K.need(x === 1 || x === 2 || x === 3, 'Fish tokens show 1, 2 or 3 fish.');
      const i = left.indexOf(x);
      K.need(i >= 0, 'You do not hold those fish tokens.');
      left.splice(i, 1);
    }
    const s = fishTotal(pay);
    K.need(s >= cost, 'That action costs ' + cost + ' fish.');
    K.need(s - Math.min.apply(null, pay) < cost, 'Pay only with tokens you need; leave the spare ones in your hand.');
    return pay.slice();
  }

  // ---------------------------------------------------------------- drawing tokens
  /* Top token of the supply; an empty supply is rebuilt from the discards first. null when none is left. */
  function drawToken(state) {
    if (!state.fishSupply.length && state.fishDiscard.length) {
      state.fishSupply = BH.shuffle(state, state.fishDiscard.splice(0));
      K.log(state, 'The fish supply is empty: the spent fish tokens are shuffled into a new supply.', { kind: 'info' });
    }
    return state.fishSupply.length ? state.fishSupply.shift() : null;
  }
  const canDraw = (state) => state.fishSupply.length > 0 || state.fishDiscard.length > 0;
  /* Give p up to n tokens (cap and swap handled by the caller). Returns {got, boot}. */
  function receive(state, p, tok, got) {
    const pl = state.players[p];
    if (tok === 'boot') {
      pl.boot = true;
      K.log(state, K.name(state, p) + ' fishes up the old boot! It is placed face up: they now need 1 more victory point to win.', { kind: 'fish', p, boot: true });
    } else {
      pl.fish.push(tok);
      got.push(tok);
    }
  }
  function logFish(state, p, got, why) {
    if (!got.length) return;
    const sec = {};
    sec[p] = K.name(state, p) + ' draws ' + K.plural(got.length, 'fish token') + ' (' + got.join(', ') + ' fish)' + (why || '') + '.';
    K.log(state, K.name(state, p) + ' draws ' + K.plural(got.length, 'fish token') + (why || '') + '.', { kind: 'fish', p, count: got.length, secret: sec });
  }
  /* Draw for the queued players in order. Stops with a fish_swap decision when someone at 7 tokens may swap. */
  function drawQueue(state, queue) {
    const swapped = state.flags.sc.swapped || (state.flags.sc.swapped = {});
    while (queue.length) {
      const [p, n] = queue[0];
      const got = [];
      for (let i = 0; i < n; i++) {
        if (!canDraw(state)) break;
        if (state.players[p].fish.length >= TB.FISH_MAX) {
          if (!swapped[p]) {
            logFish(state, p, got);
            K.log(state, K.name(state, p) + ' already has ' + TB.FISH_MAX + ' fish tokens and may swap one of them.', { kind: 'info', p });
            state.pending.push({ type: 'fish_swap', player: p });
            if (queue.length > 1) K.step(state, { k: 'fish_draw', queue: queue.slice(1) });
            return;
          }
          break;
        }
        receive(state, p, drawToken(state), got);
      }
      logFish(state, p, got);
      queue.shift();
    }
  }

  const groundsAt = (state, v) => state.layout.fishGrounds.filter((g) => g.verts.includes(v));
  // the lakes: one with 3-4 players, two with 5-8 (layout.lakes; layout.lake is the first)
  const lakesOf = (state) => state.layout.lakes || (state.layout.lake >= 0 ? [state.layout.lake] : []);
  const lakeAt = (state, v) => E.topo(state).verts[v].hexes.some((h) => lakesOf(state).includes(h));

  // ---------------------------------------------------------------- actions
  function fishOptions(state, p) {
    const pl = state.players[p];
    const out = [];
    for (const what of WHATS) {
      const pay = bestPay(pl.fish, fishCost(state, p, what));
      if (!pay) continue;
      if (what === 'remove_robber') { if (state.robber >= 0) out.push({ t: 'fish', what, pay }); }
      else if (what === 'steal') { for (const q of K.orderFrom(state, p).slice(1)) if (E.handSize(state, q) > 0) out.push({ t: 'fish', what, target: q, pay }); }
      else if (what === 'take') { for (const r of RES) if (state.supply[r] > 0) out.push({ t: 'fish', what, res: r, pay }); }
      else if (what === 'road') { for (const e of E.roadSpots(state, p, 'free')) out.push({ t: 'fish', what, e, pay }); }
      else if (what === 'dev') { if (state.devDeck.length) out.push({ t: 'fish', what, pay }); }
    }
    return out;
  }

  function doFish(state, d, a) {
    const p = d.player;
    const pl = state.players[p];
    K.need(WHATS.includes(a.what), 'Choose a fish action.');
    const cost = fishCost(state, p, a.what);
    const pay = a.pay == null ? bestPay(pl.fish, cost) : checkPay(pl.fish, a.pay, cost);
    K.need(pay, 'You need ' + cost + ' fish for that.');
    switch (a.what) {
      case 'remove_robber': K.need(state.robber >= 0, 'The robber is not on the board.'); break;
      case 'steal':
        K.need(isSeat(state, a.target) && a.target !== p, 'Choose another player to steal from.');
        K.need(E.handSize(state, a.target) > 0, K.name(state, a.target) + ' has no resource cards.');
        break;
      case 'take':
        K.need(RES.includes(a.res), 'Choose a resource.');
        K.need(state.supply[a.res] > 0, 'The supply has no ' + K.low(a.res) + ' left.');
        break;
      case 'road':
        K.need(E.pieces(state, p).roads > 0, 'You have no roads left.');
        K.need(Number.isInteger(a.e) && E.roadSpots(state, p, 'free').includes(a.e), 'A road must run along an open path and join your own road, settlement or city.');
        break;
      case 'dev': K.need(state.devDeck.length > 0, 'The development card deck is empty.'); break;
      default: break;
    }
    // pay
    for (const x of pay) { pl.fish.splice(pl.fish.indexOf(x), 1); state.fishDiscard.push(x); }
    const paid = fishTotal(pay);
    K.log(state, K.name(state, p) + ' spends ' + paid + ' fish to ' + LABELS[a.what] + (paid > cost ? ' (' + (paid - cost) + ' fish are lost)' : '') + '.', { kind: 'fish', p, spent: pay.slice(), what: a.what });
    switch (a.what) {
      case 'remove_robber':
        state.robber = -1;
        K.log(state, 'The robber leaves the board until the next 7 or knight.', { kind: 'robber', p, hex: -1 });
        break;
      case 'steal': K.stealRandom(state, a.target, p); break;
      case 'take':
        K.gain(state, p, a.res, 1);
        K.log(state, K.name(state, p) + ' takes 1 ' + K.low(a.res) + ' from the supply.', { kind: 'gain', p, cards: { [a.res]: 1 } });
        break;
      case 'road':
        if (state.strictPhases) state.flags.built = true;
        state.roads[a.e] = p;
        K.log(state, K.name(state, p) + ' builds a road with fish.', { kind: 'build', p, e: a.e, piece: 'road' });
        K.afterOwnRoad(state, p, 'free');
        break;
      case 'dev': {
        if (state.strictPhases) state.flags.built = true;
        const id = state.devDeck.shift();
        const def = E.devDef(state, id) || { name: id, kind: 'progress' };
        if (def.kind === 'vp') pl.vpCards++; else pl.devNew.push(id);
        const sec = {};
        sec[p] = K.name(state, p) + ' takes a development card: ' + def.name + '.';
        K.log(state, K.name(state, p) + ' takes a development card.', { kind: 'dev', p, bought: true, secret: sec });
        break;
      }
      default: break;
    }
  }

  function bootTargets(state, p) {
    if (!state.players[p].boot) return [];
    const mine = E.publicVp(state, p);
    return K.orderFrom(state, p).slice(1).filter((q) => E.publicVp(state, q) >= mine);
  }

  const pickRandom = (list, box) => (list.length ? list[BH.randInt(box, list.length)] : null);

  TB.SC.fishing = {
    tradeTokens: false, // Catan for Two: trade tokens are not used
    fishCost, bestPay, fishTotal, lakesOf,

    init(state) {
      state.fishSupply = BH.shuffle(state, state.huge ? TB.fishTokenListHuge() : state.paired ? TB.fishTokenListBig() : TB.fishTokenList());
      state.fishDiscard = [];
      for (const pl of state.players) { pl.fish = []; pl.boot = false; }
      if (state.variants.two) {
        for (const pl of state.players) {
          for (const x of TB.FISH_TWO_START) {
            state.fishSupply.splice(state.fishSupply.indexOf(x), 1);
            pl.fish.push(x);
          }
        }
        K.log(state, 'Each player starts with 5 fish tokens (two 1s, two 2s and a 3).', { kind: 'info' });
      }
    },

    desertHex: () => -1,

    onBuild(state, p, piece, where, how, info) {
      if (how !== 'setup' || piece !== 'settlement' || !info || info.round !== 2 || state.variants.two) return;
      if (K.isNeutral(state, p)) return;
      if (!groundsAt(state, where).length && !lakeAt(state, where)) return;
      const got = [];
      const tok = drawToken(state);
      if (tok != null) receive(state, p, tok, got);
      logFish(state, p, got, ' for settling by the water');
    },

    afterProduce(state, sum) {
      const want = state.players.map(() => 0);
      const add = (v) => {
        const b = state.buildings[v];
        if (b && b.p < state.players.length) want[b.p] += b.type === 'city' ? 2 : 1;
      };
      for (const g of state.layout.fishGrounds) if (g.num === sum) for (const v of g.verts) add(v);
      for (const lake of lakesOf(state)) {
        if (!E.hexNums(state.hexes[lake]).includes(sum)) continue;
        if (state.robber === lake) K.log(state, 'The robber on the lake scares the fish away.', { kind: 'info' });
        else for (const v of E.topo(state).hexes[lake].v) add(v);
      }
      const queue = [];
      for (const q of K.orderFrom(state, state.cur)) if (want[q] > 0) queue.push([q, want[q]]);
      if (queue.length) K.step(state, { k: 'fish_draw', queue });
    },

    targetFor: (state, p) => (p < state.players.length && state.players[p].boot ? 1 : 0),

    viewFor(state, view, p) {
      view.fishSupply = view.fishSupply.map(() => '?');
      view.players.forEach((pl, q) => { if (q !== p) pl.fish = pl.fish.map(() => '?'); });
    },

    actions: {
      fish: {
        phases: ['preroll', 'main'],
        apply: doFish,
        list: fishOptions,
        random: (state, p, box) => pickRandom(fishOptions(state, p), box),
      },
      give_boot: {
        phases: ['preroll', 'main'],
        apply(state, d, a) {
          const p = d.player;
          K.need(state.players[p].boot, 'You do not have the old boot.');
          K.need(bootTargets(state, p).includes(a.to), 'Give the old boot to a player with at least as many points as you (hidden victory point cards not counted).');
          state.players[p].boot = false;
          state.players[a.to].boot = true;
          K.log(state, K.name(state, p) + ' hands the old boot to ' + K.name(state, a.to) + '.', { kind: 'fish', p, q: a.to, boot: true });
        },
        list: (state, p) => bootTargets(state, p).map((q) => ({ t: 'give_boot', to: q })),
        random: (state, p, box) => pickRandom(bootTargets(state, p).map((q) => ({ t: 'give_boot', to: q })), box),
      },
    },

    decisions: {
      fish_swap: {
        apply(state, d, a) {
          const pl = state.players[d.player];
          if (a.t === 'skip') {
            state.pending.shift();
            K.log(state, K.name(state, d.player) + ' keeps their fish tokens.', { kind: 'fish', p: d.player });
            return;
          }
          K.need(a.t === 'fish_swap', 'Swap one of your fish tokens, or skip.');
          K.need(pl.fish.includes(a.value), 'You do not hold such a fish token.');
          state.pending.shift();
          (state.flags.sc.swapped || (state.flags.sc.swapped = {}))[d.player] = true;
          pl.fish.splice(pl.fish.indexOf(a.value), 1);
          state.fishDiscard.push(a.value);
          const got = [];
          const tok = drawToken(state);
          if (tok != null) receive(state, d.player, tok, got);
          K.log(state, K.name(state, d.player) + ' throws back a ' + a.value + '-fish token and draws a new one.', { kind: 'fish', p: d.player,
            secret: { [d.player]: K.name(state, d.player) + ' throws back a ' + a.value + '-fish token and draws ' + (got.length ? got[0] + ' fish' : 'the old boot') + '.' } });
        },
        list: (state, d) => [{ t: 'skip' }].concat(Array.from(new Set(state.players[d.player].fish)).sort().map((x) => ({ t: 'fish_swap', value: x }))),
        auto(state, d) {
          if (state.players[d.player].fish.length) return false;
          state.pending.shift();
          return true;
        },
      },
    },

    steps: {
      fish_draw(state, s) { drawQueue(state, s.queue.map((x) => x.slice())); },
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
