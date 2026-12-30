/* Traders & Barbarians — scenario module "Barbarian Attack" (TB.SC.barbarians).
 *
 * Rules (rulebook pp. 15-19): fixed island with the castle and 10 coastal hexes; no robber, no Largest Army;
 * coins; the second setup placement is a city (1 card per hex). Every settlement or city built in the action
 * phase (and, in Catan for Two, every neutral settlement) triggers a barbarian attack: up to 3 distinct non-7
 * rolls, +1 barbarian on that coastal hex if it has fewer than 3 (from the supply of 36); 3 = conquered. A
 * conquered hex produces nothing and nothing may be built on its corners or sides (cities included); a building
 * whose land hexes are all conquered gives no VP and no port. A 7: discard, then steal 1 random card from a
 * player of your choice. The 26 development cards are played the moment they are bought; the deck is rebuilt
 * from the discards. End of turn: move knights, then expel barbarians clockwise from the hex beside the castle.
 *
 * State: hexes[h].barbarians (count), hexes[h].conquered (bool), state.barbSupply, state.knights {edge: owner}
 * (owner = seat, or the first neutral id players.length for the Catan-for-Two neutral knight),
 * state.neutralKnight (true once the neutral knight was granted), state.neutralPrisoners,
 * players[p].prisoners. Per turn: state.flags.sc.moved = [edges of knights that already moved].
 *
 * Decisions (all listed by E.actions):
 *   place_knight {kind: 'castle'|'any', neutral}  -> {t:'place_knight', e}       (Knighthood / Swift Knight)
 *   capture {}                                    -> {t:'capture', hex}          (Capture: barbarian -> prisoner)
 *   treason {left, used}                          -> {t:'treason_move', from: hex | -1 (supply), to: hex}
 *   knights {neutral}  (end of turn)              -> {t:'knight_move', from, to, wheat?: true} | {t:'knights_done'}
 *   token_barbarian {} (Catan for Two token action "Move Robber") -> {t:'move_barbarian', from: hex, to: hex}
 *   The 7 and the Conflict event use the core `steal {options}` decision.
 * Log entries for the UI: kind 'attack' {hex, dice, placed}, 'attack_for' {p, neutral} (Catan for Two: names
 *   the cause of the attack that follows), 'knight' {p, e | from,to}, 'expel' {hex, prisoners},
 *   'knight_loss' {p, e}, 'barbarian' {from, to}.
 *
 * Judgement calls:
 * - "Each time you place a building": settlements and cities built in the action phase (not setup). In Catan for
 *   Two the neutral settlement adds a second attack; a neutral road does not. Per p.19 both attacks come after
 *   the neutral settlement is placed: the settlement's own attack is deferred (step ba_attack, log kind
 *   'attack_for' {p, neutral} before each) until the neutral settlement, or the neutral road that replaces it
 *   when none fits, stands, so a conquest cannot block it. The attack "must immediately interrupt your turn", so
 *   the win is not checked while such an attack is queued (holdWin): as with 3-4 players, a winning settlement
 *   wins only if the points still stand after both attacks. A city's attack is immediate.
 * - Knights stand on and move along sides that touch land (castle and conquered sides included); a move is the
 *   shortest edge-to-edge distance, ignoring every piece. Each knight moves once per turn; 1 wheat raises that
 *   one knight's range to 5 (sent as wheat: true, only listed for distances 4-5). A knight on a castle side
 *   must move when it has any legal destination (knights_done is refused/not listed until then).
 * - A Knighthood / Swift Knight with no knight left in your supply or no legal side has no effect.
 * - Capture with no barbarian on the coast: the card is discarded and the next card is drawn and played for free
 *   (the deck is rebuilt from the discards if needed; a run of such draws is capped).
 * - Treason: the 2 gold, then 2 moves; all four hexes (2 sources, 2 destinations) are different; destinations
 *   must hold fewer than 3 barbarians; the supply is used only when no other coastal hex has a barbarian; a
 *   move that is impossible is skipped.
 * - Prisoners: the tie-break / order roll is one die per player (the neutral always "rolls" 3; real players
 *   tied with it re-roll), ties re-roll. "The other player receives 3 gold" is applied to the loser(s) of the
 *   tie roll for a leftover prisoner, and to every involved player who gets no prisoner when there are too few.
 *   In Catan for Two each 3 gold (for prisoners or for a lost knight) becomes 2 gold + 1 trade token.
 * - The neutral knight is granted (once) right after the first seat knight of the game, placed by that player
 *   under the same rule as the card (castle side for Knighthood, falling back to any side if the castle is
 *   full); either player may move it after their own knights; it is never removed; prisoners it wins leave
 *   the game (state.neutralPrisoners).
 * - Friendly Robber variant: the 7 steal skips players with 2 public points or fewer.
 * - Conflict event: the player with strictly most knights on the board (seats only) steals from a player of
 *   choice; Robber Flees: nothing; Robber Attacks: the 7 above. Tournament rewards face-up Knight cards, which
 *   this scenario does not have (and p.19 does not override it), so it has no effect.
 * - Catan for Two "Move Robber" token action: move one barbarian from a coastal hex to another coastal hex with
 *   fewer than 3 (a third one conquers it). */
(function (root) {
  'use strict';
  const TB = root.TB;
  const BH = root.BH;
  const E = TB.E;
  const K = E.K;
  const T = (s) => E.topo(s);
  const KNIGHTS = TB.SC_LIMITS.barbarians.knights;
  const CONQ = TB.CONQUER_AT;

  // ------------------------------------------------------------------ helpers
  const barbs = (s, h) => s.hexes[h].barbarians || 0;
  function setBarbs(s, h, n) {
    const hx = s.hexes[h];
    const was = !!hx.conquered;
    hx.barbarians = n;
    hx.conquered = n >= CONQ;
    if (hx.conquered && !was) K.log(s, 'The barbarians conquer the ' + K.hexWord(s, h) + '. It produces nothing until it is liberated.', { kind: 'conquer', hex: h });
    else if (!hx.conquered && was) K.log(s, 'The ' + K.hexWord(s, h) + ' is free again.', { kind: 'liberate', hex: h });
  }
  const conquered = (s, h) => !!s.hexes[h].conquered;
  const coastal = (s) => s.layout.coastal;
  const castleEdges = (s) => { const out = []; for (const c of s.layout.castleEdges) for (const e of c.edges) out.push(e); return out; };
  const isCastleEdge = (s, e) => castleEdges(s).includes(e);
  const neutralId = (s) => s.players.length;
  const two = (s) => !!s.variants.two;
  const knightCount = (s, o) => { let n = 0; for (const e in s.knights) if (s.knights[e] === o) n++; return n; };
  const knightEdges = (s, o) => Object.keys(s.knights).map(Number).filter((e) => s.knights[e] === o).sort((a, b) => a - b);
  const neutralKnightEdge = (s) => { const l = knightEdges(s, neutralId(s)); return l.length ? l[0] : -1; };
  const moved = (s) => s.flags.sc.moved || [];
  const victimOk = (s, q) => !s.variants.friendlyRobber || E.publicVp(s, q) > TB.FRIENDLY_VP;
  const who = (s, o) => (o === neutralId(s) && two(s) ? 'the neutral knight' : K.name(s, o));

  /* Edges reachable from `from` within maxd steps (edge-to-edge through shared corners, land sides only). */
  function edgeDist(s, from, maxd) {
    const topo = T(s);
    const dist = new Map([[from, 0]]);
    let frontier = [from];
    for (let d = 1; d <= maxd && frontier.length; d++) {
      const next = [];
      for (const e of frontier) {
        const ed = topo.edges[e];
        for (const v of [ed.a, ed.b]) {
          for (const x of topo.verts[v].edges) {
            if (dist.has(x) || !E.roadEdgeOk(s, x)) continue;
            dist.set(x, d);
            next.push(x);
          }
        }
      }
      frontier = next;
    }
    return dist;
  }
  /* Legal destinations of the knight on `from`: [{to, dist}] within maxd. */
  function knightDests(s, from, maxd) {
    const out = [];
    for (const [e, d] of edgeDist(s, from, maxd)) {
      if (d < 1 || s.knights[e] != null || isCastleEdge(s, e)) continue;
      out.push({ to: e, dist: d });
    }
    return out.sort((a, b) => a.to - b.to);
  }
  function knightSpots(s, kind) {
    const out = [];
    if (kind === 'castle') { for (const e of castleEdges(s)) if (s.knights[e] == null) out.push(e); return out.sort((a, b) => a - b); }
    T(s).edges.forEach((ed) => { if (s.knights[ed.id] == null && E.roadEdgeOk(s, ed.id)) out.push(ed.id); });
    return out;
  }
  /* 3 gold, or in Catan for Two 2 gold and 1 trade token. */
  function compensate(s, p, why) {
    if (E.isNeutral(s, p)) return;
    if (two(s)) {
      K.gainGold(s, p, 2);
      const t = K.gainTokens(s, p, 1);
      K.log(s, K.name(s, p) + ' receives 2 gold' + (t ? ' and 1 trade token' : '') + ' (' + why + ').', { kind: 'gain', p, gold: 2, tokens: t });
    } else {
      K.gainGold(s, p, TB.PRISONER_GOLD);
      K.log(s, K.name(s, p) + ' receives ' + TB.PRISONER_GOLD + ' gold (' + why + ').', { kind: 'gain', p, gold: TB.PRISONER_GOLD });
    }
  }
  function givePrisoners(s, o, n) {
    if (n <= 0) return;
    if (E.isNeutral(s, o)) s.neutralPrisoners += n; else s.players[o].prisoners += n;
    K.log(s, who(s, o) + ' takes ' + K.plural(n, 'prisoner') + '.', { kind: 'prisoners', p: o, n, total: n });
  }
  /* Order players by a die roll, highest first; ties re-roll; the neutral always rolls 3. */
  function rollOff(s, list, depth) {
    depth = depth || 0;
    if (list.length <= 1) return list.slice();
    const vals = new Map();
    for (const q of list) vals.set(q, E.isNeutral(s, q) ? 3 : K.die(s));
    K.log(s, 'Tie-break roll: ' + list.map((q) => who(s, q) + ' ' + vals.get(q)).join(', ') + '.', { kind: 'info' });
    const groups = new Map();
    for (const q of list) { const v = vals.get(q); if (!groups.has(v)) groups.set(v, []); groups.get(v).push(q); }
    const out = [];
    for (const v of Array.from(groups.keys()).sort((a, b) => b - a)) {
      const g = groups.get(v);
      if (g.length === 1 || depth > 40 || g.every((q) => E.isNeutral(s, q))) out.push(...g);
      else out.push(...rollOff(s, g, depth + 1));
    }
    return out;
  }

  // ------------------------------------------------------------------ barbarian attack
  function attack(s) {
    const rolled = [];
    for (let i = 0; i < 3; i++) {
      if (s.barbSupply <= 0) { K.log(s, 'There are no barbarians left in the supply.', { kind: 'info' }); break; }
      let a, b, sum;
      for (let g = 0; g < 500; g++) {
        [a, b] = K.rollPair(s);
        sum = a + b;
        if (sum !== 7 && !rolled.includes(sum)) break;
      }
      rolled.push(sum);
      // with 5-6 players two coastal hexes show 5 and two show 9 (with 7-8 most numbers are on two): a barbarian
      // lands on each
      for (const h of coastal(s).filter((x) => s.hexes[x].num === sum)) {
        if (barbs(s, h) < CONQ) {
          if (s.barbSupply <= 0) { K.log(s, 'There are no barbarians left in the supply.', { kind: 'info' }); break; }
          s.barbSupply--;
          K.log(s, 'Barbarians land: ' + sum + ' (' + a + ' and ' + b + '), one more barbarian on the ' + K.hexWord(s, h) + '.', { kind: 'attack', hex: h, dice: { a, b }, placed: true });
          setBarbs(s, h, barbs(s, h) + 1);
        } else {
          K.log(s, 'Barbarians roll ' + sum + ' (' + a + ' and ' + b + '): the ' + K.hexWord(s, h) + ' is already conquered.', { kind: 'attack', hex: h, dice: { a, b }, placed: false });
        }
      }
    }
  }

  // ------------------------------------------------------------------ expelling the barbarians
  function expel(s) {
    const topo = T(s);
    for (const h of s.layout.coastOrder) {
      const n = barbs(s, h);
      if (n < 1) continue;
      const kn = topo.hexes[h].e.filter((e) => s.knights[e] != null);
      if (kn.length <= n) continue;
      const counts = new Map();
      for (const e of kn) counts.set(s.knights[e], (counts.get(s.knights[e]) || 0) + 1);
      const order = K.orderFrom(s, E.actor(s)).concat(two(s) ? [neutralId(s)] : []);
      const owners = order.filter((o) => counts.has(o));
      K.log(s, 'The knights defeat the ' + K.plural(n, 'barbarian') + ' on the ' + K.hexWord(s, h) + '.', { kind: 'expel', hex: h, prisoners: n, knights: kn.slice() });
      setBarbs(s, h, 0);
      if (owners.length === 1) {
        givePrisoners(s, owners[0], n);
      } else if (n >= owners.length) {
        for (const o of owners) givePrisoners(s, o, 1);
        for (let left = n - owners.length; left > 0; left--) {
          const max = Math.max.apply(null, owners.map((o) => counts.get(o)));
          const tied = owners.filter((o) => counts.get(o) === max);
          const ranked = rollOff(s, tied);
          givePrisoners(s, ranked[0], 1);
          for (const o of ranked.slice(1)) compensate(s, o, 'lost the roll for the last prisoner');
        }
      } else {
        const ranked = rollOff(s, owners);
        ranked.forEach((o, i) => { if (i < n) givePrisoners(s, o, 1); else compensate(s, o, 'no prisoner left'); });
      }
      // knight losses: one die picks a pair of castle colours, i.e. an edge orientation
      const d = K.die(s);
      const col = s.layout.castleEdges.find((c) => c.dice.includes(d));
      K.log(s, 'Knight losses: the die shows ' + d + ' (' + col.colour + ' sides).', { kind: 'loss_roll', hex: h, die: d, orient: col.orient });
      for (const e of kn) {
        if (topo.edges[e].orient !== col.orient) continue;
        const o = s.knights[e];
        if (o == null || E.isNeutral(s, o)) continue; // the neutral knight is never removed
        delete s.knights[e];
        K.log(s, K.name(s, o) + ' loses a knight.', { kind: 'knight_loss', p: o, e });
        compensate(s, o, 'a fallen knight');
      }
    }
  }

  // ------------------------------------------------------------------ decisions
  function canStillMove(s, d, e) {
    const p = d.player;
    const max = s.players[p].hand.wheat > 0 ? TB.KNIGHT_MOVE_WHEAT : TB.KNIGHT_MOVE;
    return !moved(s).includes(e) && knightDests(s, e, max).length > 0;
  }
  const knightOwner = (s, d) => (d.neutral ? neutralId(s) : d.player);
  const mustMove = (s, d) => knightEdges(s, knightOwner(s, d)).filter((e) => isCastleEdge(s, e) && canStillMove(s, d, e));

  function treasonOptions(s, d) {
    const out = [];
    const used = d.used || [];
    let froms = coastal(s).filter((h) => barbs(s, h) > 0 && !used.includes(h));
    if (!froms.length && s.barbSupply > 0) froms = [-1];
    for (const f of froms) {
      for (const t of coastal(s)) {
        if (t === f || used.includes(t) || barbs(s, t) >= CONQ) continue;
        out.push({ t: 'treason_move', from: f, to: t });
      }
    }
    return out;
  }
  function tokenOptions(s) {
    const out = [];
    for (const f of coastal(s)) {
      if (barbs(s, f) < 1) continue;
      for (const t of coastal(s)) if (t !== f && barbs(s, t) < CONQ) out.push({ t: 'move_barbarian', from: f, to: t });
    }
    return out;
  }
  const same = (a, b) => a.from === b.from && a.to === b.to;

  const decisions = {
    place_knight: {
      list(s, d) { return knightSpots(s, d.kind).map((e) => ({ t: 'place_knight', e })); },
      apply(s, d, a) {
        K.need(a.t === 'place_knight' && Number.isInteger(a.e), 'Choose a side for your knight.');
        K.need(knightSpots(s, d.kind).includes(a.e), d.kind === 'castle' ? 'Choose an empty side of the castle.' : 'Choose a side without a knight.');
        s.pending.shift();
        const o = d.neutral ? neutralId(s) : d.player;
        s.knights[a.e] = o;
        K.log(s, d.neutral ? K.name(s, d.player) + ' places the neutral knight.' : K.name(s, d.player) + ' places a knight.', { kind: 'knight', p: o, e: a.e, by: d.player });
        if (!d.neutral && two(s) && !s.neutralKnight) {
          s.neutralKnight = true;
          const kind = d.kind === 'castle' && !knightSpots(s, 'castle').length ? 'any' : d.kind;
          s.pending.unshift({ type: 'place_knight', player: d.player, kind, neutral: true });
        }
      },
      auto(s, d) {
        const noneLeft = !d.neutral && knightCount(s, d.player) >= KNIGHTS;
        if (!noneLeft && knightSpots(s, d.kind).length) return false;
        s.pending.shift();
        K.log(s, noneLeft ? K.name(s, d.player) + ' has no knight left to place.' : 'There is no side free for a knight.', { kind: 'info', p: d.player });
        return true;
      },
    },
    capture: {
      list(s) { return coastal(s).filter((h) => barbs(s, h) > 0).map((hex) => ({ t: 'capture', hex })); },
      apply(s, d, a) {
        K.need(a.t === 'capture' && coastal(s).includes(a.hex) && barbs(s, a.hex) > 0, 'Choose a coastal hex with a barbarian.');
        s.pending.shift();
        K.log(s, K.name(s, d.player) + ' captures a barbarian on the ' + K.hexWord(s, a.hex) + '.', { kind: 'barbarian', p: d.player, from: a.hex, to: -1 });
        setBarbs(s, a.hex, barbs(s, a.hex) - 1);
        s.players[d.player].prisoners++;
      },
      auto(s) { if (coastal(s).some((h) => barbs(s, h) > 0)) return false; s.pending.shift(); return true; },
    },
    treason: {
      list: (s, d) => treasonOptions(s, d),
      apply(s, d, a) {
        K.need(a.t === 'treason_move' && treasonOptions(s, d).some((o) => same(o, a)), 'Move a barbarian from one coastal hex to another unconquered coastal hex.');
        if (a.from >= 0) setBarbs(s, a.from, barbs(s, a.from) - 1); else s.barbSupply--;
        K.log(s, K.name(s, d.player) + ' moves a barbarian ' + (a.from >= 0 ? 'from the ' + K.hexWord(s, a.from) : 'from the supply') + ' to the ' + K.hexWord(s, a.to) + '.', { kind: 'barbarian', p: d.player, from: a.from, to: a.to });
        setBarbs(s, a.to, barbs(s, a.to) + 1);
        d.used = (d.used || []).concat(a.from >= 0 ? [a.from, a.to] : [a.to]);
        d.left--;
        if (d.left <= 0) s.pending.shift();
      },
      auto(s, d) { if (d.left > 0 && treasonOptions(s, d).length) return false; s.pending.shift(); return true; },
    },
    knights: {
      list(s, d) {
        const out = [];
        const o = knightOwner(s, d);
        const wheat = s.players[d.player].hand.wheat > 0;
        for (const e of knightEdges(s, o)) {
          if (moved(s).includes(e)) continue;
          for (const x of knightDests(s, e, wheat ? TB.KNIGHT_MOVE_WHEAT : TB.KNIGHT_MOVE)) {
            if (x.dist > TB.KNIGHT_MOVE) out.push({ t: 'knight_move', from: e, to: x.to, wheat: true });
            else out.push({ t: 'knight_move', from: e, to: x.to });
          }
        }
        if (!mustMove(s, d).length) out.push({ t: 'knights_done' });
        return out;
      },
      apply(s, d, a) {
        const p = d.player;
        const o = knightOwner(s, d);
        if (a.t === 'knights_done') {
          K.need(!mustMove(s, d).length, 'A knight on a castle side must move this turn.');
          s.pending.shift();
          return;
        }
        K.need(a.t === 'knight_move' && Number.isInteger(a.from) && Number.isInteger(a.to), 'Move a knight, or finish.');
        K.need(s.knights[a.from] === o, d.neutral ? 'Move the neutral knight.' : 'That is not your knight.');
        K.need(!moved(s).includes(a.from), 'That knight has already moved this turn.');
        const dest = knightDests(s, a.from, TB.KNIGHT_MOVE_WHEAT).find((x) => x.to === a.to);
        K.need(dest, 'A knight must end on a side without a knight and not on the castle.');
        if (dest.dist > TB.KNIGHT_MOVE) {
          K.need(a.wheat === true, 'That is more than ' + TB.KNIGHT_MOVE + ' sides away; pay 1 wheat to move up to ' + TB.KNIGHT_MOVE_WHEAT + '.');
          K.need(s.players[p].hand.wheat > 0, 'You have no wheat.');
          K.pay(s, p, { wheat: 1 });
        } else K.need(!a.wheat, 'No wheat is needed for that move.');
        delete s.knights[a.from];
        s.knights[a.to] = o;
        s.flags.sc.moved = moved(s).concat([a.to]);
        K.log(s, (d.neutral ? K.name(s, p) + ' moves the neutral knight' : K.name(s, p) + ' moves a knight') + ' ' + K.plural(dest.dist, 'side') + (a.wheat ? ' (1 wheat)' : '') + '.', { kind: 'knight', p: o, from: a.from, to: a.to, by: p });
      },
      auto(s, d) {
        const o = knightOwner(s, d);
        if (knightEdges(s, o).some((e) => canStillMove(s, d, e))) return false;
        s.pending.shift();
        return true;
      },
    },
    token_barbarian: {
      list: (s) => tokenOptions(s),
      apply(s, d, a) {
        K.need(a.t === 'move_barbarian' && tokenOptions(s).some((o) => same(o, a)), 'Move a barbarian from one coastal hex to another.');
        s.pending.shift();
        K.log(s, K.name(s, d.player) + ' moves a barbarian from the ' + K.hexWord(s, a.from) + ' to the ' + K.hexWord(s, a.to) + '.', { kind: 'barbarian', p: d.player, from: a.from, to: a.to });
        setBarbs(s, a.from, barbs(s, a.from) - 1);
        setBarbs(s, a.to, barbs(s, a.to) + 1);
      },
      auto(s) { if (tokenOptions(s).length) return false; s.pending.shift(); return true; },
    },
  };

  // ------------------------------------------------------------------ development cards (played on purchase)
  function drawAgain(s, p, depth) {
    if (!s.devDeck.length && s.devDiscard.length) {
      s.devDeck = BH.shuffle(s, s.devDiscard.splice(0));
      K.log(s, 'The used development cards are shuffled into a new deck.', { kind: 'info' });
    }
    if (!s.devDeck.length || depth > 30) return;
    const id = s.devDeck.shift();
    const def = E.devDef(s, id);
    s.devDiscard.push(id);
    K.log(s, K.name(s, p) + ' draws another card and plays it: ' + def.name + '.', { kind: 'dev', p, card: id });
    def.play(s, p, { depth: depth + 1 });
  }
  const dev = {
    capture: {
      play(s, p, a) {
        if (coastal(s).some((h) => barbs(s, h) > 0)) { s.pending.unshift({ type: 'capture', player: p }); return; }
        K.log(s, 'There are no barbarians on the coast: the Capture card is discarded.', { kind: 'info', p });
        drawAgain(s, p, (a && a.depth) || 0);
      },
    },
    knighthood: { play(s, p) { s.pending.unshift({ type: 'place_knight', player: p, kind: 'castle', neutral: false }); } },
    swift_knight: { play(s, p) { s.pending.unshift({ type: 'place_knight', player: p, kind: 'any', neutral: false }); } },
    treason: {
      play(s, p) {
        K.gainGold(s, p, 2);
        K.log(s, K.name(s, p) + ' takes 2 gold.', { kind: 'gain', p, gold: 2 });
        s.pending.unshift({ type: 'treason', player: p, left: 2, used: [] });
      },
    },
  };

  // ------------------------------------------------------------------ the module
  TB.SC.barbarians = {
    target: 12,
    devDeck: 'barbarians',
    devImmediate: true,
    devReshuffle: true,
    robber: false,
    largestArmy: false,
    gold: true,
    dev,
    decisions,
    init(s) {
      let out = 0;
      s.hexes.forEach((hx) => { if (hx.terrain !== 'sea') { hx.barbarians = hx.barbarians || 0; hx.conquered = hx.barbarians >= CONQ; out += hx.barbarians; } });
      s.barbSupply = (s.huge ? TB.BARB_HUGE.barbarians : s.paired ? TB.BARB_BIG.barbarians : TB.BARBARIANS.barbarians) - out;
      s.knights = {};
      s.neutralKnight = false;
      s.neutralPrisoners = 0;
      for (const pl of s.players) pl.prisoners = 0;
    },
    setupKind: (s, p, round) => (round === 2 ? 'city' : 'settlement'),
    hexBlocked: (s, h) => conquered(s, h),
    canSettle: (s, v) => !T(s).verts[v].hexes.some((h) => conquered(s, h)),
    canCity: (s, v) => !T(s).verts[v].hexes.some((h) => conquered(s, h)),
    canRoad: (s, e) => !T(s).edges[e].hexes.some((h) => conquered(s, h)),
    buildingActive: (s, v) => T(s).verts[v].hexes.some((h) => E.isLand(s, h) && !conquered(s, h)),
    // a deferred Catan-for-Two attack interrupts the turn: no win until it has been resolved
    holdWin: (s) => s.steps.some((x) => x.k === 'ba_attack'),
    onBuild(s, p, piece, where, how, info) {
      // Catan for Two: the settlement's attack waits until the neutral settlement (or the neutral road that
      // stands in for it) is placed; then both attacks are resolved (steps run once no decision is pending)
      if (how === 'build' && piece === 'settlement' && two(s)) K.step(s, { k: 'ba_attack', p, neutral: false });
      else if (how === 'neutral' && piece === 'settlement') K.step(s, { k: 'ba_attack', p: info && info.by != null ? info.by : s.cur, neutral: true });
      else if (how === 'build' && (piece === 'settlement' || piece === 'city')) attack(s);
    },
    seven(s, p) {
      const options = K.orderFrom(s, p).slice(1).filter((q) => victimOk(s, q));
      s.pending.push({ type: 'steal', player: p, options, reason: 'seven' });
      return true;
    },
    eventEffect(s, card) {
      if (card.ev === 'robber_flees') { K.log(s, 'There is no robber here: nothing happens.', { kind: 'info' }); return true; }
      if (card.ev === 'conflict') {
        const ks = s.players.map((pl) => knightCount(s, pl.id));
        const max = Math.max.apply(null, ks);
        const top = s.players.filter((pl) => ks[pl.id] === max);
        if (max < 1 || top.length !== 1) { K.log(s, 'Nobody has more knights on the board than everyone else.', { kind: 'info' }); return true; }
        const q = top[0].id;
        s.pending.push({ type: 'steal', player: q, options: K.orderFrom(s, q).slice(1), reason: 'conflict' });
        return true;
      }
      if (card.ev === 'tournament') { K.log(s, 'Nobody has Knight cards in this scenario: the tournament has no effect.', { kind: 'info' }); return true; }
      return false;
    },
    tokenRobber(s, p) { s.pending.unshift({ type: 'token_barbarian', player: p }); return true; },
    vp(s, p, out) {
      if (p >= s.players.length) return;
      const n = Math.floor(s.players[p].prisoners / TB.PRISONERS_PER_VP);
      if (n > 0) out.items.push({ id: 'prisoners', label: 'Prisoners', vp: n });
    },
    pieces(s, p, out) { out.knights = E.isNeutral(s, p) ? 1 - knightCount(s, p) : KNIGHTS - knightCount(s, p); },
    endTurn(s, p) {
      s.pending.push({ type: 'knights', player: p, neutral: false });
      if (two(s) && neutralKnightEdge(s) >= 0) s.pending.push({ type: 'knights', player: p, neutral: true });
      K.step(s, { k: 'ba_expel' });
    },
    steps: {
      ba_expel: (s) => expel(s),
      ba_attack(s, st) {
        K.log(s, st.neutral ? 'The neutral settlement sets off a second barbarian attack.' : K.name(s, st.p) + '\'s settlement sets off a barbarian attack.', { kind: 'attack_for', p: st.p, neutral: st.neutral });
        attack(s);
      },
    },
    // exposed for the UI and bots
    attack, expel, knightDests, knightSpots, edgeDist, castleEdges, treasonOptions, tokenOptions,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
