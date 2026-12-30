/* Traders & Barbarians — rules engine (TB.E), forked from the classic engine (CL.E).
 *
 * The whole game is one JSON-serialisable `state`. Whoever must act next is described by
 * E.decision(state); they answer with E.apply(state, action), which throws an Error with .rule = true
 * when the action is illegal (use E.tryApply to test first). state.pending is a queue of decisions that
 * interrupt normal play; state.steps is a queue of automatic steps (rolls, production, scenario steps)
 * that run whenever no decision is pending. The base scenario without variants plays exactly like CL.E
 * (same random draws, same results).
 *
 * Public API (as CL.E, plus the traders additions marked +)
 *   Game:      newGame(opts), decision(state), apply(state, a), tryApply(state, a) -> {ok, error},
 *              actions(state), randomAction(state, box), clone(state, keepLog), viewFor(state, p),
 *              sampleCards(hand, count, box)
 *   Board:     topo(state), isLand(state, h), vertexOk(state, v), roadEdgeOk(state, e), +hexNums(hx),
 *              +roadOwner(state, e), +robberHome(state)
 *   Players:   handSize, pieces, vp, vpBreakdown, publicVp, +target(state, p), canAfford, ports, tradeRatio,
 *              pips, production(state, sum, opts?), roadLength, +roadNet(state, p), knightsPlayed,
 *              discardCount, +cost(state, p, kind), +seats(state), +isNeutral(state, p), +awards(state),
 *              +portBuildings(state, p), +tokenCost(state, p)
 *   Spots:     setupSpots(state), setupRoadSpots(state), roadSpots(state, p, how?), settlementSpots(state, p, how?),
 *              citySpots(state, p), robberHexes(state), robberVictims(state, p, hex)
 *   Cards:     playOptions(state, p, card), canPlay(state, p, card), playableCards(state, p), +devDef(state, id)
 *   Trade:     canTrade(state, p), tradeOk(state, from, to, give, get)   (gold may appear in give/get)
 *   Misc:      emptyHand(), sumHand(hand), listCards(cards), orderFrom(state, p), +K (helpers for modules)
 *   5-8:       +second(state) (player 2's seat, -1 unless paired), +actor(state) (whose turn-part it is),
 *              +canOfferTrade(state, p) (never for player 2), TB.supportsBig(scenario)
 *
 * Five to eight players (state.paired): every turn has two parts. Player 1 (state.cur) plays a normal turn; then
 * player 2 (state.p2 = (cur + 3) % n while their part is under way; (cur + 4) % n with seven or eight) gets an
 * action phase and the scenario's end of turn: E.decision is {type: 'main', player: p2, paired: true}; no roll, no
 * trades with players (offer_trade is refused), supply trades, building, one development card, scenario actions.
 * A log entry {kind: 'pair', p} marks the start of their part; module hook pairStart(state, p2). The seat whose
 * part it is wins on reaching the target. The island, supply and decks are the 5-6 box's (DESIGN.md section 9);
 * with seven or eight (state.huge, also paired) those of this project's own 7-8 box (DESIGN.md section 10).
 *
 * newGame(opts): { seed, players: [{name, color, bot}], first, target, strictPhases,
 *   scenario: 'base'|'fishing'|'rivers'|'caravans'|'barbarians'|'traders' (or any id registered in TB.SC),
 *   variants: { friendlyRobber, ports, events, two }, board: { shuffleTiles, shuffleNumbers, numberMode, shufflePorts, fair } }
 *   target defaults to the scenario's (TB.TARGETS or module.target) + 1 with ports.
 *
 * Phases: setup -> preroll -> main -> endturn (scenario end-of-turn decisions) -> next preroll; over.
 *
 * Decisions (E.decision): setup_building {kind: 'settlement'|'city', round}, setup_road {v, round}, preroll, main,
 *   discard {count}, move_robber {reason}, steal {options, reason?}, free_road {count},
 *   trade_response {from, give, get, offer, to}, trade_choose {offer, options}, over,
 *   + event_pick {ev} (take 1 resource), event_give {to} (Good Neighbors), helpful_give {options},
 *   + damage_road (Earthquake), neutral_road, neutral_settlement, forced_give {to, count} (Catan for Two),
 *   + any type a scenario module declares in `decisions`.
 *
 * Actions: place_building {v}, place_road {e}, roll {fixed?: [a,b] | [[a,b], [c,d], ...]}, play {card, ...},
 *   discard {cards}, move_robber {hex}, steal {target}, skip, respond {accept, counter?}, choose_trade {pick},
 *   build_road {e}, build_settlement {v}, build_city {v}, buy_dev, supply_trade {give, get},
 *   offer_trade {to, give, get}, end_turn,
 *   + pick {res} (event_pick), give {res, to?} (event_give / helpful_give), give {cards} (forced_give),
 *   + damage {e}, repair_road {e}, place_road {n, e} / place_building {n, v} (neutral pieces, n = neutral id),
 *   + spend_tokens {what: 'forced_trade'|'move_robber'}, knight_tokens,
 *   + buy_gold {give: res}, gold_for_resource {get: res} (scenarios with coins),
 *   + any action a scenario module declares in `actions`.
 *   With fixed dice given as a list of pairs, the extra pairs are used by the following dice rolls of the same
 *   turn (Catan for Two's second roll, re-rolls, scenario dice) via state.diceQueue.
 *
 * Neutral players (Catan for Two): the two seats stay in state.players (ids 0 and 1); the neutrals are numeric
 * ids players.length + i (2 and 3) described by state.neutrals = [{id, name, color}]. Their buildings and roads
 * use those ids; they have no hand, never produce, can hold Longest Route, never win. E.seats(state) lists all
 * ids; E.pieces / vp / vpBreakdown / roadLength / roadSpots / settlementSpots accept neutral ids.
 *
 * ============================== SCENARIO MODULES (TB.SC[id]) ==============================
 * A module is a plain object registered as TB.SC[id] = {...} in src/tb/core/sc_<id>.js (loaded after this
 * file). Every member is optional. Hooks are called with `this` = the module and receive the state first.
 * Helpers for modules are in TB.E.K (log, need, gain, pay, transfer, stealRandom, rollPair, die, step, ...).
 * Hooks may be called for neutral ids (Catan for Two) wherever a player id is passed; check E.isNeutral.
 * Config fields:
 *   target: n                    default victory target (else TB.TARGETS[id])
 *   devDeck: 'barbarians'|fn     deck id in TB.DEV_DECKS, or fn(state) -> list of card ids (default classic 25)
 *   dev: { id: {kind?, army?, options(state,p) -> [opts], check(state,p,a) (throw via K.need), play(state,p,a)} }
 *                                card behaviour (overrides the core cards of the same id); `army: true` counts
 *                                for Largest Army
 *   devImmediate: true           a bought card is played at once (any number per turn), then discarded to
 *                                state.devDiscard (army cards go to the player's played pile)
 *   devReshuffle: true           an empty deck is rebuilt from state.devDiscard
 *   robber: false                no robber (7 still makes big hands discard; see `seven`)
 *   largestArmy: false, longestRoute: false   switch the awards off
 *   gold: true, startGold: n     coins: player.gold, actions buy_gold / gold_for_resource, gold in offers
 *   tradeTokens: false           Catan for Two without trade tokens
 *   limits: {roads?, settlements?, cities?}  replacement piece limits
 * Hooks (when called -> what to return):
 *   layout(box, boardOpts)                 newGame, instead of TB.generateBoard -> board object
 *   init(state, opts)                      end of newGame (players, board, decks ready) -> add own state
 *   setupKind(state, p, round)             each setup placement -> 'settlement' | 'city'
 *   canSettle(state, v, p, how)            settlement/setup-building spots, how 'setup'|'build'|'neutral' -> false forbids
 *   canCity(state, v, p)                   city spots -> false forbids
 *   canRoad(state, e, p, how)              road spots, how 'setup'|'build'|'free'|'neutral' -> false forbids
 *   edgePiece(state, e)                    owner of a road-like piece on e (e.g. a bridge) or null; such pieces
 *                                          block roads, connect roads/settlements and count for Longest Route
 *   roadWeight(state, e, p)                extra Longest Route length of p's road-like edge e (wagon: 1) -> number
 *   roadSig(state)                         string that changes whenever edgePiece/roadWeight results change
 *   cost(state, p, kind, cost)             'road'|'settlement'|'city'|'dev'|'repair'|... -> replacement cost
 *   onBuild(state, p, piece, where, how, info)  after any piece is placed: piece 'road'|'settlement'|'city'|'dev'|
 *                                          'repair', how 'setup'|'build'|'free'|'neutral' (info.round in setup,
 *                                          info.by = the seat that placed a neutral piece, info.card for dev)
 *   hexBlocked(state, h)                   production -> true: the hex produces nothing (conquered)
 *   production(state, sum, gains)          after the core yield is computed -> edit gains[p] in place
 *   afterProduce(state, sum)               after resources are paid out -> extra producers (fish)
 *   reroll(state, sum, a, b)               each dice roll -> true: roll again (traders 2 and 12)
 *   seven(state, p, reason)                a 7 (reason 'roll', or 'event' for a Robber Attacks card), after the
 *                                          discards are queued -> true: handled
 *                                          (push your own decisions), else the robber moves
 *   robberOk(state, h)                     robber hexes -> false forbids;  desertHex(state) -> where "the desert" is
 *                                          (-1 = off the board) for Robber Flees, friendly fallback, token Move Robber
 *   onRobber(state, p, hex)                after the robber moved
 *   eventEffect(state, card)               an event card is revealed -> true: the module resolved the effect
 *                                          (Conflict / Robber Flees / Earthquake / ... overrides)
 *   tokenRobber(state, p)                  Catan for Two "Move Robber" token action -> true: handled
 *   tradeTokens(state, p, v, n)            tokens for a new building on v -> replacement n
 *   buildingActive(state, v)               -> false: the building gives no VP and no port (conquered)
 *   vp(state, p, out)                      vpBreakdown -> push {id, label, vp, hidden?} onto out.items
 *   targetFor(state, p)                    -> extra points p needs to win (old boot: 1)
 *   holdWin(state)                         -> true: do not check for a winner yet (an effect of the last
 *                                          build that must resolve first is still queued)
 *   pieces(state, p, out)                  E.pieces -> add counts (bridges, knights...)
 *   turnStart(state, p)                    a new turn begins (preroll)
 *   endTurn(state, p)                      the player ended the action phase; push end-of-turn decisions or
 *                                          steps; the turn passes once pending and steps are empty
 *   viewFor(state, view, p)                hide module secrets in the copy
 *   actions: { t: { phases: ['main'] | ['preroll', 'main'], apply(state, d, a), list(state, p) -> [actions],
 *                   random?(state, p, box) -> action | null } }     extra actions on your own turn
 *   decisions: { type: { apply(state, d, a), list(state, d) -> [actions], random?(state, d, box) -> action,
 *                        auto?(state, d) -> true when it resolved/removed itself } }   custom pending types
 *   steps: { k: fn(state, step) }          automatic steps queued with K.step(state, {k, ...})
 */
(function (root) {
  'use strict';
  const TB = root.TB;
  const BH = root.BH;
  const E = (TB.E = {});
  TB.SC = TB.SC || {};
  const { RES, LABEL, TERRAIN, COST } = TB;
  const T = (state) => TB.topo(state.grid, state.extras);
  const NONE = Object.freeze({});
  const mod = (state) => TB.SC[state.scenario] || NONE;
  const hook = (state, n) => { const m = mod(state); return typeof m[n] === 'function' ? m[n] : null; };
  const call = (state, n, a, b, c, d, e, f) => { const m = mod(state); return typeof m[n] === 'function' ? m[n](state, a, b, c, d, e, f) : undefined; };
  const cfg = (state, k, dflt) => { const m = mod(state); return m[k] === undefined ? dflt : m[k]; };

  // ---------------------------------------------------------------- helpers
  const emptyHand = () => ({ wood: 0, brick: 0, wool: 0, wheat: 0, ore: 0 });
  const sumHand = (h) => { let n = h.hidden || 0; for (const k of RES) n += h[k] || 0; return n; };
  const fail = (msg) => { const e = new Error(msg); e.rule = true; throw e; };
  const need = (cond, msg) => { if (!cond) fail(msg); };
  const isNeutral = (state, p) => p >= state.players.length;
  const name = (state, p) => (p < state.players.length ? state.players[p].name : (state.neutrals[p - state.players.length] || { name: 'Neutral' }).name);
  const low = (r) => (LABEL[r] || String(r)).toLowerCase();
  const listCards = (cards) => RES.concat(['gold']).filter((k) => cards[k]).map((k) => cards[k] + ' ' + low(k)).join(', ') || 'nothing';
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const hexNums = (hx) => (hx.nums ? hx.nums : hx.num ? [hx.num] : []);
  const hexWord = (state, h) => {
    const x = state.hexes[h];
    if (!x) return 'nowhere';
    const ns = hexNums(x);
    return (TERRAIN[x.terrain] ? TERRAIN[x.terrain].name : x.terrain).toLowerCase() + (ns.length ? ' (' + ns.join(', ') + ')' : '');
  };
  const seats = (state) => { const out = []; const n = state.players.length + state.neutrals.length; for (let i = 0; i < n; i++) out.push(i); return out; };
  const freshFlags = () => ({ devPlayed: false, offers: 0, built: false, goldBuys: 0, tokens: false, knightTokens: false, sc: {} });

  /* Can this scenario be played with 5 or 6 players? (A scenario module may say no with `big: false`.) */
  TB.supportsBig = (id) => !(TB.SC[id] && TB.SC[id].big === false) && (TB.SCENARIOS.includes(id) ? TB.BIG_READY.includes(id) : true);
  E.emptyHand = emptyHand;
  E.sumHand = sumHand;
  E.listCards = listCards;
  E.hexNums = hexNums;
  E.seats = seats;
  E.isNeutral = isNeutral;

  function log(state, text, extra) {
    const entry = Object.assign({ turn: state.turn, text }, extra || {}, { n: state.seq++ }); // n last: an extra can never overwrite the sequence number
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

  // ---------------------------------------------------------------- decks
  function devDeckList(state) {
    const d = mod(state).devDeck;
    if (typeof d === 'function') return d(state);
    // seven or eight players: the scenario's 7–8 deck (TB.DEV_DECKS[id + '_huge']) when there is one; five or six
    // (or a scenario without a 7–8 deck): its 5–6 deck (TB.DEV_DECKS[id + '_big'])
    if (state.huge && TB.DEV_DECKS[(d || 'base') + '_huge']) return TB.devDeckList((d || 'base') + '_huge');
    if (state.paired && TB.DEV_DECKS[(d || 'base') + '_big']) return TB.devDeckList((d || 'base') + '_big');
    return TB.devDeckList(d || 'base');
  }
  /* The event deck, top first: 36 cards shuffled, 5 dealt face down, New Year on them, the other 31 on top. */
  function buildEventDeck(state) {
    const cards = BH.shuffle(state, TB.EVENT_CARDS.map((c) => ({ num: c.num, ev: c.ev })));
    const under = cards.slice(0, TB.EVENT_DEAL_UNDER);
    const top = cards.slice(TB.EVENT_DEAL_UNDER);
    return top.concat([{ num: TB.NEW_YEAR.num, ev: TB.NEW_YEAR.ev }], under);
  }
  E.buildEventDeck = buildEventDeck;

  // ---------------------------------------------------------------- new game
  E.newGame = function (opts) {
    opts = opts || {};
    const seed = (opts.seed == null ? Math.floor(Math.random() * 4294967296) : opts.seed) >>> 0;
    const scenario = TB.SCENARIOS.includes(opts.scenario) || (opts.scenario && TB.SC[opts.scenario]) ? opts.scenario : 'base';
    const v = opts.variants || {};
    const variants = { friendlyRobber: !!v.friendlyRobber, ports: !!v.ports, events: !!v.events, two: !!v.two };
    const m = TB.SC[scenario] || NONE;
    const baseTarget = m.target || TB.TARGETS[scenario] || TB.TARGET;
    const defs = opts.players || (variants.two
      ? [{ name: 'You', color: 'crimson', bot: null }, { name: 'Wren', color: 'azure', bot: 'medium' }]
      : [
        { name: 'You', color: 'crimson', bot: null },
        { name: 'Wren', color: 'azure', bot: 'medium' },
        { name: 'Osric', color: 'ivory', bot: 'medium' },
        { name: 'Maud', color: 'violet', bot: 'medium' },
      ]);
    if (variants.two && defs.length >= 5) throw new Error('Catan for Two is a two-player game: it cannot be played with ' + defs.length + ' players.');
    if (variants.two && defs.length !== 2) throw new Error('Catan for Two is played by exactly 2 players.');
    if (defs.length > TB.MAX_PLAYERS) throw new Error('At most ' + TB.MAX_PLAYERS + ' players can play.');
    // five or six players: the bigger island, supply and decks, and the paired turn; seven or eight: all of that
    // again from the 7–8 box (a bigger island still), player 2 one seat further on
    const paired = TB.isBig(defs.length);
    const huge = TB.isHuge(defs.length);
    if (paired && !TB.supportsBig(scenario)) throw new Error((TB.SCENARIO_NAMES[scenario] || scenario) + ' cannot be played with ' + defs.length + ' players yet.');
    const state = {
      version: 1, game: 'traders', scenario, variants, seed, rng: seed,
      artSeed: (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) % 9973,
      target: opts.target || baseTarget + (variants.ports ? TB.PORTS_TARGET_BONUS : 0), strictPhases: !!opts.strictPhases,
      grid: null, extras: null, hexes: null, ports: null, layout: null, numberMode: 'spiral',
      buildings: null, roads: null, robber: -1, devDeck: [], devDiscard: [], players: [], neutrals: [],
      largestArmy: null, longestRoute: null, strongestPorts: null, roadLen: [],
      supply: Object.assign({}, TB.SUPPLY_START), coins: !!m.gold,
      phase: 'setup', setup: null, cur: 0, first: 0, turn: 0, startRolls: [],
      dice: null, diceTurn: [], rolls: new Array(13).fill(0), flags: freshFlags(),
      pending: [], steps: [], trade: null, tradeSeq: 0, winner: null, lastTrade: null, log: [], seq: 0,
      eventDeck: [], event: null, damaged: {}, tokenSupply: 0,
      paired, p2: null, huge,
    };
    if (paired) state.supply = Object.assign({}, huge ? TB.HUGE.supply : TB.BIG.supply);
    const boardOpts = paired ? Object.assign({}, opts.board || {}, { players: defs.length }) : opts.board || {};
    const board = typeof m.layout === 'function' ? m.layout(state, boardOpts) : TB.generateBoard(state, scenario, boardOpts);
    state.grid = board.grid;
    state.extras = board.extras || { plazas: [] };
    state.hexes = board.hexes;
    state.ports = board.ports;
    state.robber = board.robber;
    state.numberMode = board.numberMode;
    state.spiralStart = board.spiralStart;
    state.layout = board.layout || {};
    const topo = T(state);
    state.buildings = new Array(topo.verts.length).fill(null);
    state.roads = new Array(topo.edges.length).fill(null);
    const startGold = m.startGold || 0;
    defs.forEach((d, i) => {
      const pl = {
        id: i, name: d.name, color: d.color, bot: d.bot || null,
        hand: emptyHand(), dev: [], devNew: [], vpCards: 0, knights: 0, played: [], gold: startGold,
      };
      if (variants.two) pl.tradeTokens = 0;
      state.players.push(pl);
    });
    state.devDeck = BH.shuffle(state, devDeckList(state));
    if (variants.events) state.eventDeck = buildEventDeck(state);
    log(state, 'The island is laid out. First to ' + state.target + ' victory points on their own turn wins.', { kind: 'info' });
    if (paired) log(state, 'With ' + defs.length + ' players every turn is shared: after each player\'s turn, the player ' + (huge ? 'four' : 'three') + ' seats to their left takes a second part of the turn (building and trading with the supply only).', { kind: 'info' });
    if (variants.two) {
      const tw = TB.TWO;
      state.tokenSupply = tw.tokenSupply;
      if (cfg(state, 'tradeTokens', true) !== false) for (const pl of state.players) pl.tradeTokens = tw.tokensEach;
      else state.tokenSupply = tw.tokenSupply + tw.tokensEach * 2;
      TB.NEUTRALS.forEach((nd, i) => {
        const id = state.players.length + i;
        state.neutrals.push({ id, name: nd.name, color: nd.color });
        const spot = state.layout.neutralSpots[i];
        state.buildings[spot] = { p: id, type: 'settlement' };
      });
      log(state, 'Two neutral settlements are placed for the imaginary neutral players.', { kind: 'info' });
    }
    if (opts.first == null) {
      // everyone rolls both dice; the highest roll starts, ties roll again
      let contenders = state.players.map((pl) => pl.id);
      for (let round = 0; contenders.length > 1 && round < 50; round++) {
        const rolls = contenders.map((p) => {
          const a = 1 + BH.randInt(state, 6), b = 1 + BH.randInt(state, 6);
          state.startRolls.push({ p, a, b, round });
          return a + b;
        });
        const best = Math.max.apply(null, rolls);
        log(state, (round ? 'Tie-break: ' : 'Rolling to start: ') + contenders.map((p, i) => name(state, p) + ' ' + rolls[i]).join(', ') + '.', { kind: 'info' });
        contenders = contenders.filter((p, i) => rolls[i] === best);
      }
      state.first = contenders[0];
    } else {
      state.first = opts.first;
    }
    state.cur = state.first;
    const order = orderFrom(state, state.first);
    state.setup = { order: order.concat(order.slice().reverse()), i: 0, stage: 'building', v: null };
    state.roadLen = seats(state).map(() => 0);
    call(state, 'init', opts);
    log(state, name(state, state.first) + ' places the first ' + setupKind(state, state.first, 1) + '.', { kind: 'info' });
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

  /* What player p may know: rival hands become a hidden count, rival development cards (and their
   * victory point cards) become '?', the dice generator, queued dice and deck orders (development deck,
   * event deck) are removed; scenario modules hide their own secrets (fish, stacks). Pass -1 for an onlooker. */
  E.viewFor = function (state, p) {
    const l = state.log;
    state.log = null;
    const v = JSON.parse(JSON.stringify(state));
    state.log = l;
    delete v.rng;
    delete v.seed;
    if (state.phase !== 'over') delete v.tally; // the recap tally counts hidden points
    delete v.diceQueue;
    delete v.dieQueue;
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
    v.eventDeck = v.eventDeck.map(() => '?');
    if (v.gifts) v.gifts = v.gifts.map((g) => (g.from === p ? g : { from: g.from, to: g.to, res: '?' }));
    call(state, 'viewFor', v, p);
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
  E.vertexOk = (state, v) => { const vx = T(state).verts[v]; return !!vx && vx.plaza == null && vx.hexes.some((h) => E.isLand(state, h)); };
  E.roadEdgeOk = (state, e) => T(state).edges[e].hexes.some((h) => E.isLand(state, h));
  /* Owner of the road-like piece on edge e (a road, or a scenario piece such as a bridge), or null. */
  function roadOwner(state, e) {
    const r = state.roads[e];
    if (r != null) return r;
    const f = hook(state, 'edgePiece');
    if (!f) return null;
    const o = f.call(mod(state), state, e);
    return o == null ? null : o;
  }
  E.roadOwner = roadOwner;
  /* Where "the desert" is for the robber: the module's answer, else the first desert hex, else -1 (off board). */
  E.robberHome = function (state) {
    const h = call(state, 'desertHex');
    if (h != null) return h;
    return state.hexes.findIndex((x) => x.terrain === 'desert');
  };

  // ---------------------------------------------------------------- player queries
  E.handSize = (state, p) => (p >= 0 && p < state.players.length ? sumHand(state.players[p].hand) : 0);
  E.discardCount = (state, p) => { const h = E.handSize(state, p); return h > TB.HAND_LIMIT ? Math.floor(h / 2) : 0; };
  E.knightsPlayed = (state, p) => (p < state.players.length ? state.players[p].knights : 0);

  E.cost = function (state, p, kind) {
    const base = COST[kind] || {};
    const c = call(state, 'cost', p, kind, base);
    return c || base;
  };

  E.pieces = function (state, p) {
    let roads = 0, settlements = 0, cities = 0;
    for (const r of state.roads) if (r === p) roads++;
    for (const b of state.buildings) {
      if (!b || b.p !== p) continue;
      if (b.type === 'city') cities++; else settlements++;
    }
    const lim = Object.assign({}, TB.LIMITS, cfg(state, 'limits', null) || {});
    const out = { roads: lim.roads - roads, settlements: lim.settlements - settlements, cities: lim.cities - cities };
    call(state, 'pieces', p, out);
    return out;
  };

  const active = (state, v) => { const f = hook(state, 'buildingActive'); return !f || f.call(mod(state), state, v) !== false; };

  E.vpBreakdown = function (state, p) {
    const out = { settlements: 0, cities: 0, vpCards: 0, army: 0, road: 0, ports: 0, items: [], total: 0 };
    state.buildings.forEach((b, v) => {
      if (!b || b.p !== p || !active(state, v)) return;
      if (b.type === 'city') out.cities += 2; else out.settlements += 1;
    });
    out.vpCards = p < state.players.length ? state.players[p].vpCards : 0;
    if (state.largestArmy === p) out.army = TB.AWARD_VP;
    if (state.longestRoute === p) out.road = TB.AWARD_VP;
    if (state.strongestPorts === p) out.ports = TB.PORTS_VP;
    call(state, 'vp', p, out);
    out.total = out.settlements + out.cities + out.vpCards + out.army + out.road + out.ports;
    for (const it of out.items) out.total += it.vp;
    return out;
  };
  E.vp = (state, p) => E.vpBreakdown(state, p).total;
  /* What everyone at the table can count: everything except hidden victory point cards and hidden items. */
  E.publicVp = (state, p) => {
    const b = E.vpBreakdown(state, p);
    let h = b.vpCards;
    for (const it of b.items) if (it.hidden) h += it.vp;
    return b.total - h;
  };
  /* Points player p needs to win (the old boot adds 1). */
  E.target = (state, p) => state.target + (call(state, 'targetFor', p) || 0);
  E.awards = (state) => ({ longestRoute: state.longestRoute, largestArmy: state.largestArmy, strongestPorts: state.strongestPorts });

  E.ports = function (state, p) {
    const out = {};
    const topo = T(state);
    for (const port of state.ports) {
      const e = topo.edges[port.edge];
      for (const v of [e.a, e.b]) {
        const b = state.buildings[v];
        if (b && b.p === p && active(state, v)) out[port.type] = true;
      }
    }
    return out;
  };
  /* Player p's buildings on port corners: how many and what they are worth (settlement 1, city 2). */
  E.portBuildings = function (state, p) {
    const topo = T(state);
    const seen = new Set();
    let count = 0, vp = 0;
    for (const port of state.ports) {
      const e = topo.edges[port.edge];
      for (const v of [e.a, e.b]) {
        const b = state.buildings[v];
        if (!b || b.p !== p || seen.has(v) || !active(state, v)) continue;
        seen.add(v);
        count++;
        vp += b.type === 'city' ? 2 : 1;
      }
    }
    return { count, vp };
  };

  E.tradeRatio = function (state, p, res) {
    const ports = E.ports(state, p);
    if (ports[res]) return 2;
    return ports.any ? 3 : 4;
  };

  E.canAfford = function (state, p, cost) {
    const pl = state.players[p];
    if (!pl) return false;
    for (const k in cost) {
      if (k === 'gold') { if ((pl.gold || 0) < cost[k]) return false; continue; }
      if ((pl.hand[k] || 0) < cost[k]) return false;
    }
    return true;
  };

  /* Raw yield of a number, before any supply shortage: one hand per seated player (neutrals never produce).
   * opts.epidemic: cities produce only 1. */
  E.production = function (state, sum, opts) {
    const topo = T(state);
    const epidemic = !!(opts && opts.epidemic);
    const gains = state.players.map(() => emptyHand());
    const blocked = hook(state, 'hexBlocked');
    state.hexes.forEach((hx, h) => {
      if (state.robber === h || !hexNums(hx).includes(sum)) return;
      const res = TERRAIN[hx.terrain] && TERRAIN[hx.terrain].res;
      if (!res) return;
      if (blocked && blocked.call(mod(state), state, h)) return;
      for (const v of topo.hexes[h].v) {
        const b = state.buildings[v];
        if (b && b.p < state.players.length) gains[b.p][res] += b.type === 'city' && !epidemic ? 2 : 1;
      }
    });
    call(state, 'production', sum, gains);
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
        const res = TERRAIN[hx.terrain] && TERRAIN[hx.terrain].res;
        if (!res) continue;
        for (const n of hexNums(hx)) out[res] += m * (BH.PIPS[n] || 0);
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
  const nearDamaged = (state, v) => T(state).verts[v].edges.some((e) => state.damaged[e]);
  const hasDamaged = (state, p) => { for (const e in state.damaged) if (state.damaged[e] && state.roads[e] === p) return true; return false; };
  E.hasDamaged = hasDamaged;

  /* A road on e connects for p if, at one of its ends, p owns the building, or no rival building
   * stands there and another of p's roads (or road-like pieces) meets it. */
  function roadConnected(state, p, e) {
    const topo = T(state);
    const ed = topo.edges[e];
    for (const v of [ed.a, ed.b]) {
      if (ownAt(state, v, p)) return true;
      if (rivalAt(state, v, p)) continue;
      if (topo.verts[v].edges.some((x) => x !== e && roadOwner(state, x) === p)) return true;
    }
    return false;
  }
  E.roadConnected = roadConnected;
  const touchesOwnRoad = (state, v, p) => T(state).verts[v].edges.some((e) => roadOwner(state, e) === p);
  function roadOk(state, e, p, how) {
    if (roadOwner(state, e) != null || !E.roadEdgeOk(state, e)) return false;
    const f = hook(state, 'canRoad');
    return !f || f.call(mod(state), state, e, p, how) !== false;
  }
  function settleOk(state, v, p, how) {
    if (!E.vertexOk(state, v) || !distanceOk(state, v)) return false;
    if (how !== 'setup' && nearDamaged(state, v)) return false;
    const f = hook(state, 'canSettle');
    return !f || f.call(mod(state), state, v, p, how) !== false;
  }

  E.roadSpots = function (state, p, how) {
    how = how || 'build';
    if (E.pieces(state, p).roads <= 0) return [];
    if (hasDamaged(state, p)) return [];
    const out = [];
    for (const e of T(state).edges) {
      if (roadOk(state, e.id, p, how) && roadConnected(state, p, e.id)) out.push(e.id);
    }
    return out;
  };

  const setupPlayer = (state) => state.setup.order[state.setup.i];
  E.setupSpots = function (state) {
    const p = state.phase === 'setup' ? setupPlayer(state) : state.cur;
    const out = [];
    for (const v of T(state).verts) if (settleOk(state, v.id, p, 'setup')) out.push(v.id);
    return out;
  };
  E.setupRoadSpots = function (state) {
    if (state.phase !== 'setup' || state.setup.stage !== 'road') return [];
    const p = setupPlayer(state);
    return T(state).verts[state.setup.v].edges.filter((e) => roadOk(state, e, p, 'setup'));
  };

  E.settlementSpots = function (state, p, how) {
    how = how || 'build';
    if (E.pieces(state, p).settlements <= 0) return [];
    const out = [];
    for (const v of T(state).verts) {
      if (settleOk(state, v.id, p, how) && touchesOwnRoad(state, v.id, p)) out.push(v.id);
    }
    return out;
  };

  E.citySpots = function (state, p) {
    if (E.pieces(state, p).cities <= 0) return [];
    const f = hook(state, 'canCity');
    const out = [];
    state.buildings.forEach((b, v) => {
      if (b && b.p === p && b.type === 'settlement' && (!f || f.call(mod(state), state, v, p) !== false)) out.push(v);
    });
    return out;
  };

  /* Friendly robber: hexes touching a building of a player with 2 points or fewer (public) are off limits. */
  function friendlyBlocked(state, h) {
    for (const v of T(state).hexes[h].v) {
      const b = state.buildings[v];
      if (b && !isNeutral(state, b.p) && E.publicVp(state, b.p) <= TB.FRIENDLY_VP) return true;
    }
    return false;
  }
  E.robberHexes = function (state) {
    if (cfg(state, 'robber', true) === false) return [];
    const f = hook(state, 'robberOk');
    const out = [];
    state.hexes.forEach((x, h) => {
      if (h === state.robber || !E.isLand(state, h)) return;
      if (f && f.call(mod(state), state, h) === false) return;
      out.push(h);
    });
    if (!state.variants.friendlyRobber) return out;
    const ok = out.filter((h) => !friendlyBlocked(state, h));
    // no hex is allowed: the robber goes to the desert (or off the board when there is none)
    return ok.length ? ok : [E.robberHome(state)];
  };
  E.robberVictims = function (state, p, hex) {
    if (hex == null || hex < 0) return [];
    const set = new Set();
    for (const v of T(state).hexes[hex].v) {
      const b = state.buildings[v];
      if (!b || b.p === p || isNeutral(state, b.p) || E.handSize(state, b.p) <= 0) continue;
      if (state.variants.friendlyRobber && E.publicVp(state, b.p) <= TB.FRIENDLY_VP) continue;
      set.add(b.p);
    }
    return Array.from(set).sort((a, b) => a - b);
  };

  // ---------------------------------------------------------------- longest route
  /* Which edges count as player p's road network for Longest Route, and their lengths (1, or more with a
   * wagon on it). */
  E.roadNet = function (state, p) {
    const topo = T(state);
    const own = new Uint8Array(topo.edges.length);
    const weight = new Float64Array(topo.edges.length);
    const wf = hook(state, 'roadWeight');
    for (let e = 0; e < own.length; e++) {
      if (roadOwner(state, e) !== p) continue;
      own[e] = 1;
      weight[e] = 1 + (wf ? wf.call(mod(state), state, e, p) || 0 : 0);
    }
    return { own, weight };
  };
  /* Longest single chain of p's roads (branches do not count). A rival settlement or city cuts it. */
  E.roadLength = function (state, p) {
    const topo = T(state);
    const { own, weight } = E.roadNet(state, p);
    const bld = state.buildings;
    const used = new Uint8Array(topo.edges.length);
    const walk = (v, start) => {
      const b = bld[v];
      if (!start && b && b.p !== p) return 0;
      let m = 0;
      for (const e of topo.verts[v].edges) {
        if (used[e] || !own[e]) continue;
        used[e] = 1;
        const ed = topo.edges[e];
        const l = weight[e] + walk(ed.a === v ? ed.b : ed.a, false);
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
      for (const e of v.edges) if (own[e]) n++;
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
            if (!own[e]) continue;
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

  const lastSig = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function roadSig(state) {
    let s = state.roads.join(',') + '|';
    for (const b of state.buildings) s += b ? b.p + (b.type === 'city' ? 'c' : 's') : '-';
    const f = hook(state, 'roadSig');
    if (f) s += '|' + f.call(mod(state), state);
    return s;
  }
  function updateRoad(state) {
    const ids = seats(state);
    const sig = roadSig(state);
    if (lastSig && lastSig.get(state) === sig && state.roadLen.length === ids.length) return;
    if (lastSig) lastSig.set(state, sig);
    const lens = ids.map((p) => E.roadLength(state, p));
    state.roadLen = lens;
    if (cfg(state, 'longestRoute', true) === false) { state.longestRoute = null; return; }
    const holder = state.longestRoute;
    const max = Math.max.apply(null, lens);
    if (max < TB.ROAD_MIN) {
      if (holder != null) log(state, name(state, holder) + ' no longer has the Longest Route. Nobody has 5 roads in a row, so the card is set aside.', { kind: 'award', p: holder });
      state.longestRoute = null;
      return;
    }
    // the holder keeps the card while still at least tied for the longest
    if (holder != null && lens[holder] === max) return;
    const leaders = ids.filter((p) => lens[p] === max);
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
    if (cfg(state, 'largestArmy', true) === false) return;
    const k = state.players[p].knights;
    const holder = state.largestArmy;
    if (holder === p || k < TB.ARMY_MIN) return;
    if (holder == null || k > state.players[holder].knights) {
      state.largestArmy = p;
      log(state, name(state, p) + ' now has the Largest Army (' + k + ' knights, 2 points)'
        + (holder != null ? ', taking it from ' + name(state, holder) : '') + '.', { kind: 'award', p });
    }
  }
  /* After a holder lost knights: they keep it while still at least tied for most with 3 or more;
   * otherwise it goes to a sole leader with 3 or more, or is set aside. */
  function recheckArmy(state) {
    const h = state.largestArmy;
    if (h == null) return;
    const ks = state.players.map((pl) => pl.knights);
    const max = Math.max.apply(null, ks);
    if (ks[h] >= TB.ARMY_MIN && ks[h] === max) return;
    const leaders = state.players.filter((pl) => pl.knights === max && max >= TB.ARMY_MIN).map((pl) => pl.id);
    state.largestArmy = leaders.length === 1 ? leaders[0] : null;
    log(state, name(state, h) + ' loses the Largest Army' + (state.largestArmy != null ? ' to ' + name(state, state.largestArmy) : '') + '.', { kind: 'award', p: h });
  }

  /* Ports variant: Strongest Ports to the first player with 3 points of buildings on ports; a player with
   * strictly more takes it. */
  function updatePorts(state) {
    if (!state.variants.ports) return;
    const vals = state.players.map((pl) => E.portBuildings(state, pl.id).vp);
    const max = Math.max.apply(null, vals);
    const h = state.strongestPorts;
    if (h != null && vals[h] >= TB.PORTS_MIN && vals[h] === max) return;
    const leaders = state.players.filter((pl) => vals[pl.id] === max && max >= TB.PORTS_MIN).map((pl) => pl.id);
    const next = leaders.length === 1 ? leaders[0] : null;
    if (next === h) return;
    state.strongestPorts = next;
    if (next != null) log(state, name(state, next) + ' now holds the Strongest Ports (' + max + ' points of buildings on ports, 2 points)' + (h != null ? ', taking it from ' + name(state, h) : '') + '.', { kind: 'award', p: next });
    else log(state, name(state, h) + ' no longer holds the Strongest Ports.', { kind: 'award', p: h });
  }

  // ---------------------------------------------------------------- card movement
  function pay(state, p, cost) {
    const pl = state.players[p];
    for (const k in cost) {
      if (k === 'gold') need((pl.gold || 0) >= cost[k], 'Not enough gold.');
      else need((pl.hand[k] || 0) >= cost[k], 'Not enough ' + low(k) + '.');
    }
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
  function transfer(state, from, to, res, n) {
    if (res === 'gold') {
      const got = Math.min(n, state.players[from].gold || 0);
      state.players[from].gold -= got;
      state.players[to].gold = (state.players[to].gold || 0) + got;
      return got;
    }
    const got = Math.min(n, state.players[from].hand[res]);
    state.players[from].hand[res] -= got;
    state.players[to].hand[res] += got;
    return got;
  }
  function checkCards(state, p, cards, count, allowGold) {
    need(cards && typeof cards === 'object' && !Array.isArray(cards), 'Choose some cards.');
    let n = 0;
    for (const k in cards) {
      need(RES.includes(k) || (allowGold && k === 'gold'), 'Unknown card type.');
      need(Number.isInteger(cards[k]) && cards[k] >= 0, 'Bad card count.');
      if (k === 'gold') { need((state.players[p].gold || 0) >= cards[k], 'You do not have that much gold.'); continue; }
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
  function gainTokens(state, p, n) {
    const got = Math.max(0, Math.min(n, state.tokenSupply));
    state.tokenSupply -= got;
    state.players[p].tradeTokens += got;
    return got;
  }
  /* Catan for Two: trade tokens for a new building (2 beside a desert, 1 on the coast). */
  function buildingTokens(state, p, v) {
    if (!state.variants.two || isNeutral(state, p) || cfg(state, 'tradeTokens', true) === false) return;
    const topo = T(state);
    const hs = topo.verts[v].hexes.map((h) => state.hexes[h].terrain);
    let n = (hs.includes('desert') ? TB.TWO.desertTokens : 0) + (hs.includes('sea') ? TB.TWO.coastTokens : 0);
    const m = call(state, 'tradeTokens', p, v, n);
    if (m != null) n = m;
    if (n > 0) {
      const got = gainTokens(state, p, n);
      if (got) log(state, name(state, p) + ' takes ' + plural(got, 'trade token') + '.', { kind: 'gain', p, tokens: got });
    }
  }
  /* Two dice: the next queued pair (fixed dice in tests) or a fresh roll. */
  function rollPair(state) {
    if (state.diceQueue && state.diceQueue.length) {
      const pr = state.diceQueue.shift();
      if (!state.diceQueue.length) delete state.diceQueue;
      return [pr[0], pr[1]];
    }
    const a = 1 + BH.randInt(state, 6), b = 1 + BH.randInt(state, 6);
    return [a, b];
  }
  /* One die: the next of state.dieQueue (tests) or a fresh roll. */
  function die(state) {
    if (state.dieQueue && state.dieQueue.length) {
      const x = state.dieQueue.shift();
      if (!state.dieQueue.length) delete state.dieQueue;
      return x;
    }
    return 1 + BH.randInt(state, 6);
  }

  // ---------------------------------------------------------------- trade
  const tradeKeys = (state) => (state.coins ? RES.concat(['gold']) : RES);
  const cleanCards = (state, o) => { const r = {}; for (const k of tradeKeys(state)) if (o && o[k] > 0) r[k] = o[k]; return r; };
  /* Shape check for an offer: both sides hand something over, whole numbers, never like for like. */
  function offerShape(state, give, get) {
    need(give && typeof give === 'object' && get && typeof get === 'object', 'Say what is given and what is wanted.');
    const keys = tradeKeys(state);
    let g = 0, w = 0;
    for (const k in give) { need(keys.includes(k) && Number.isInteger(give[k]) && give[k] >= 0, 'Bad card count.'); g += give[k]; }
    for (const k in get) {
      need(keys.includes(k) && Number.isInteger(get[k]) && get[k] >= 0, 'Bad card count.');
      need(!(get[k] > 0 && give[k] > 0), 'You cannot trade a card for the same kind of card.');
      w += get[k];
    }
    need(g > 0 && w > 0, 'Both sides must hand something over; cards cannot be given away.');
  }
  const holds = (pl, k, n) => (k === 'gold' ? (pl.gold || 0) >= n : (pl.hand[k] || 0) >= n);
  /* Can `from` hand over `give` and `to` hand over `get` right now? */
  E.tradeOk = function (state, from, to, give, get) {
    for (const k in give) if (!holds(state.players[from], k, give[k])) return false;
    for (const k in get) if (!holds(state.players[to], k, get[k])) return false;
    return true;
  };
  /* May the current player trade now? (With strict phases on, trading ends once building starts.) */
  E.canTrade = function (state, p) {
    const d = E.decision(state);
    return d.type === 'main' && d.player === p && !(state.strictPhases && state.flags.built);
  };
  /* May p offer a trade to the other players now? (Never as player 2 of a paired turn.) */
  E.canOfferTrade = (state, p) => state.p2 == null && E.canTrade(state, p);
  function doTrade(state, from, to, give, get) {
    for (const k in give) transfer(state, from, to, k, give[k]);
    for (const k in get) transfer(state, to, from, k, get[k]);
    log(state, name(state, from) + ' trades ' + listCards(give) + ' to ' + name(state, to) + ' for ' + listCards(get) + '.', { kind: 'trade', p: from, q: to, accepted: true, give, get });
    state.lastTrade = { from, to, accepted: true, n: state.seq, give, get };
  }
  /* Once every asked player has answered: a lone plain acceptance goes through at once; several
   * answers (or any counter-offer) go back to the proposer to choose from. */
  function settleTrade(state) {
    const tr = state.trade;
    if (!tr || state.pending.some((d) => d.type === 'trade_response' && d.offer === tr.id)) return;
    const options = [];
    for (const q of tr.to) {
      const r = tr.replies[q];
      if (r === 'accept') options.push({ player: q, give: tr.give, get: tr.get, counter: false });
      else if (r && typeof r === 'object') options.push({ player: q, give: r.give, get: r.get, counter: true });
    }
    const valid = options.filter((o) => E.tradeOk(state, tr.from, o.player, o.give, o.get));
    if (!valid.length) {
      if (tr.to.length > 1) log(state, 'Nobody takes ' + name(state, tr.from) + '\'s offer.', { kind: 'trade', p: tr.from, accepted: false });
      state.lastTrade = { from: tr.from, to: tr.to.length === 1 ? tr.to[0] : -1, accepted: false, n: state.seq };
      state.trade = null;
      return;
    }
    if (valid.length === 1 && !valid[0].counter) {
      doTrade(state, tr.from, valid[0].player, valid[0].give, valid[0].get);
      state.trade = null;
      return;
    }
    state.pending.unshift({ type: 'trade_choose', player: tr.from, offer: tr.id, options: valid });
  }

  // ---------------------------------------------------------------- development cards
  const CORE_DEV = {
    knight: {
      army: true,
      play(state, p) { state.pending.unshift({ type: 'move_robber', player: p, reason: 'knight' }); },
    },
    road_building: {
      options: (state, p) => (E.roadSpots(state, p, 'free').length ? [{}] : []),
      check(state, p) { need(E.roadSpots(state, p, 'free').length, 'There is nowhere to place a free road.'); },
      play(state, p) { state.pending.unshift({ type: 'free_road', player: p, count: 2 }); },
    },
    invention: {
      options(state) {
        const out = [];
        for (let i = 0; i < 5; i++) {
          for (let j = i; j < 5; j++) {
            const a = RES[i], b = RES[j];
            if (a === b ? state.supply[a] >= 2 : state.supply[a] >= 1 && state.supply[b] >= 1) out.push({ res: [a, b] });
          }
        }
        return out;
      },
      check(state, p, a) {
        need(Array.isArray(a.res) && a.res.length === 2 && a.res.every((r) => RES.includes(r)), 'Name two resources.');
        const want = {};
        for (const r of a.res) want[r] = (want[r] || 0) + 1;
        for (const r in want) need(state.supply[r] >= want[r], 'The supply does not have enough ' + low(r) + '.');
      },
      play(state, p, a) {
        const g = emptyHand();
        for (const r of a.res) g[r] += gain(state, p, r, 1);
        log(state, name(state, p) + ' takes ' + listCards(g) + ' from the supply.', { kind: 'gain', p, cards: g });
      },
    },
    monopoly: {
      options: () => RES.map((r) => ({ res: r })),
      check(state, p, a) { need(RES.includes(a.res), 'Name a resource.'); },
      play(state, p, a) {
        let n = 0;
        const from = {};
        for (const q of orderFrom(state, p).slice(1)) {
          const got = transfer(state, q, p, a.res, state.players[q].hand[a.res]);
          if (got) from[q] = got;
          n += got;
        }
        log(state, name(state, p) + ' names ' + low(a.res) + ' and collects every card of it from the other players: ' + n + ' in all.', { kind: 'steal', p, res: a.res, n, total: n, from });
      },
    },
  };
  /* A card's full description: rules (module first, then core) merged with its text. */
  E.devDef = function (state, id) {
    if (typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(TB.DEV, id) && !(mod(state).dev && Object.prototype.hasOwnProperty.call(mod(state).dev, id))) return null;
    const m = mod(state).dev;
    const rules = (m && Object.prototype.hasOwnProperty.call(m, id) && m[id]) || (Object.prototype.hasOwnProperty.call(CORE_DEV, id) && CORE_DEV[id]) || {};
    const info = TB.devInfo(typeof mod(state).devDeck === 'string' ? mod(state).devDeck : 'base', id) || {};
    const out = Object.assign({ id, kind: 'progress', name: id, text: '' }, info, rules);
    return out;
  };
  const devName = (state, id) => { const d = E.devDef(state, id); return d ? d.name : id; };

  E.canPlay = function (state, p, card) {
    const def = E.devDef(state, card);
    if (!def || def.kind === 'vp' || !def.play || cfg(state, 'devImmediate', false)) return false;
    const d = E.decision(state);
    if (d.player !== p || (d.type !== 'main' && d.type !== 'preroll')) return false;
    if (state.flags.devPlayed) return false;
    return state.players[p].dev.includes(card);
  };
  E.playOptions = function (state, p, card) {
    if (!E.canPlay(state, p, card)) return [];
    const def = E.devDef(state, card);
    return def.options ? def.options(state, p) : [{}];
  };
  E.playableCards = (state, p) => Array.from(new Set(state.players[p].dev)).filter((c) => E.playOptions(state, p, c).length > 0);

  function playCard(state, p, a) {
    const pl = state.players[p];
    const card = a.card;
    const def = E.devDef(state, card);
    need(def && def.play || (def && def.kind === 'vp'), 'Unknown card.');
    need(def.kind !== 'vp', 'Victory point cards are never played; they count while hidden in your hand.');
    need(!cfg(state, 'devImmediate', false), 'Cards are played the moment they are bought.');
    need(!state.flags.devPlayed, 'You may play only one development card per turn.');
    const idx = pl.dev.indexOf(card);
    need(idx >= 0, pl.devNew.includes(card) ? 'A development card cannot be played on the turn it was bought.' : 'You do not hold that card.');
    if (def.check) def.check(state, p, a);
    pl.dev.splice(idx, 1);
    pl.played.push(card);
    state.flags.devPlayed = true;
    log(state, name(state, p) + ' plays ' + def.name + '.', { kind: 'dev', p, card });
    if (def.army) {
      pl.knights++;
      updateArmy(state, p);
    }
    def.play(state, p, a);
  }

  function buyDev(state, p) {
    const pl = state.players[p];
    const reshuffle = !state.devDeck.length && cfg(state, 'devReshuffle', false) && state.devDiscard.length > 0;
    need(state.devDeck.length > 0 || reshuffle, 'The development card deck is empty.');
    need(E.canAfford(state, p, E.cost(state, p, 'dev')), 'You need wool, wheat and ore for a development card.');
    if (reshuffle) {
      state.devDeck = BH.shuffle(state, state.devDiscard.splice(0));
      log(state, 'The used development cards are shuffled into a new deck.', { kind: 'info' });
    }
    pay(state, p, E.cost(state, p, 'dev'));
    const id = state.devDeck.shift();
    const def = E.devDef(state, id) || { name: id, kind: 'progress' };
    if (cfg(state, 'devImmediate', false) && def.kind !== 'vp') {
      log(state, name(state, p) + ' buys a development card and plays it at once: ' + def.name + '.', { kind: 'dev', p, bought: true, card: id });
      if (def.army) { pl.played.push(id); pl.knights++; updateArmy(state, p); } else state.devDiscard.push(id);
      if (def.play) def.play(state, p, {});
    } else {
      const sec = {};
      sec[p] = name(state, p) + ' buys a development card: ' + def.name + '.';
      if (def.kind === 'vp') pl.vpCards++;
      else pl.devNew.push(id);
      log(state, name(state, p) + ' buys a development card.', { kind: 'dev', p, bought: true, secret: sec });
    }
    call(state, 'onBuild', p, 'dev', id, 'build', { card: id });
  }

  // ---------------------------------------------------------------- engine loop
  // whose turn-part it is: player 2 during their part of a paired turn, else the player whose turn it is
  const actor = (state) => (state.p2 != null ? state.p2 : state.cur);
  E.actor = actor;
  /* The seat that is (or will be) player 2 this turn: three seats to the left of player 1 (four with seven or
   * eight players); -1 unless paired. */
  E.second = (state) => (state.paired ? (state.cur + (state.huge ? TB.HUGE.pairOffset : TB.BIG.pairOffset)) % state.players.length : -1);

  function checkWin(state) {
    if (state.phase === 'setup' || state.phase === 'over') return;
    if (call(state, 'holdWin')) return;
    // you win on your own turn-part: player 1 on theirs, player 2 during their part of a paired turn
    const p = actor(state);
    const vp = E.vp(state, p);
    if (vp >= E.target(state, p)) {
      const pl = state.players[p];
      state.phase = 'over';
      state.winner = p;
      state.pending = [];
      state.steps = [];
      state.trade = null;
      log(state, name(state, p) + ' wins with ' + vp + ' victory points'
        + (pl.vpCards ? ', revealing ' + plural(pl.vpCards, 'victory point card') : '') + '!', { kind: 'win', p });
    }
  }

  function neutralRoadSpots(state) {
    const out = [];
    for (const n of state.neutrals) for (const e of E.roadSpots(state, n.id, 'neutral')) out.push({ n: n.id, e });
    return out;
  }
  function neutralSettlementSpots(state) {
    const out = [];
    for (const n of state.neutrals) for (const v of E.settlementSpots(state, n.id, 'neutral')) out.push({ n: n.id, v });
    return out;
  }
  const ownRoads = (state, p) => { const out = []; state.roads.forEach((r, e) => { if (r === p && !state.damaged[e]) out.push(e); }); return out; };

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
      case 'move_robber':
        if (!E.robberHexes(state).length) { state.pending.shift(); return true; }
        return false;
      case 'free_road':
        if (!E.roadSpots(state, d.player, 'free').length) {
          state.pending.shift();
          log(state, 'There is nowhere left for ' + name(state, d.player) + ' to place a free road.', { kind: 'info', p: d.player });
          return true;
        }
        return false;
      case 'event_pick':
        if (!RES.some((r) => state.supply[r] > 0)) { state.pending.shift(); return true; }
        return false;
      case 'event_give':
        if (E.handSize(state, d.player) <= 0) { state.pending.shift(); return true; }
        return false;
      case 'helpful_give':
        if (E.handSize(state, d.player) <= 0 || !d.options.length) { state.pending.shift(); return true; }
        return false;
      case 'damage_road':
        if (!ownRoads(state, d.player).length) { state.pending.shift(); return true; }
        return false;
      case 'forced_give': {
        const h = E.handSize(state, d.player);
        if (d.count > h) d.count = h;
        if (d.count <= 0) { state.pending.shift(); return true; }
        return false;
      }
      case 'neutral_settlement':
        if (!neutralSettlementSpots(state).length) {
          d.type = 'neutral_road';
          log(state, 'No neutral settlement can be placed, so a neutral road is built instead.', { kind: 'info', p: d.player });
          return true;
        }
        return false;
      case 'neutral_road':
        if (!neutralRoadSpots(state).length) {
          state.pending.shift();
          log(state, 'There is nowhere to place a neutral road.', { kind: 'info', p: d.player });
          return true;
        }
        return false;
      default: {
        const dec = mod(state).decisions && mod(state).decisions[d.type];
        if (dec && dec.auto) return !!dec.auto(state, d);
        return false;
      }
    }
  }

  function runStep(state) {
    const s = state.steps.shift();
    const rest = state.steps;
    state.steps = [];
    const f = CORE_STEPS[s.k] || (mod(state).steps && mod(state).steps[s.k]);
    if (!f) throw new Error('unknown step ' + s.k);
    f(state, s);
    // steps queued while running this one go first
    state.steps = state.phase === 'over' ? [] : state.steps.concat(rest);
  }

  /* Paired turn: player 1 has finished (end of turn included); player 2 takes their part: no roll, trade only
   * with the supply, build, play one development card, scenario actions and end-of-turn steps. */
  function startSecond(state) {
    const p1 = state.players[state.cur];
    p1.dev.push(...p1.devNew);
    p1.devNew = [];
    state.flags = freshFlags();
    state.p2 = E.second(state);
    state.phase = 'main';
    state.trade = null;
    log(state, name(state, state.p2) + ' takes the second part of the turn: building and trading with the supply only.', { kind: 'pair', p: state.p2 });
    call(state, 'pairStart', state.p2);
  }

  function passTurn(state) {
    if (state.paired && state.p2 == null) { startSecond(state); return; }
    if (state.p2 != null) {
      const p2 = state.players[state.p2];
      p2.dev.push(...p2.devNew);
      p2.devNew = [];
      state.p2 = null;
    }
    const pl = state.players[state.cur];
    pl.dev.push(...pl.devNew);
    pl.devNew = [];
    state.flags = freshFlags();
    state.cur = (state.cur + 1) % state.players.length;
    state.turn++;
    state.phase = 'preroll';
    state.dice = null;
    state.diceTurn = [];
    delete state.diceQueue;
    call(state, 'turnStart', state.cur);
  }

  function run(state) {
    for (let i = 0; i < 5000; i++) {
      updateRoad(state);
      updatePorts(state);
      checkWin(state);
      if (state.phase === 'over') return;
      if (state.pending.length) { if (autoResolve(state)) continue; return; }
      if (state.steps.length) { runStep(state); continue; }
      if (state.phase === 'endturn') { passTurn(state); continue; }
      return;
    }
    throw new Error('engine did not settle');
  }

  function setupKind(state, p, round) {
    const k = call(state, 'setupKind', p, round);
    return k === 'city' ? 'city' : 'settlement';
  }

  E.decision = function (state) {
    if (state.phase === 'over') return { type: 'over', player: state.winner };
    if (state.pending.length) return state.pending[0];
    if (state.phase === 'setup') {
      const s = state.setup;
      const round = s.i < state.players.length ? 1 : 2;
      const p = s.order[s.i];
      if (s.stage === 'building') return { type: 'setup_building', player: p, kind: setupKind(state, p, round), round };
      return { type: 'setup_road', player: p, v: s.v, round };
    }
    if (state.phase === 'preroll') return { type: 'preroll', player: state.cur };
    if (state.p2 != null) return { type: 'main', player: state.p2, paired: true };
    return { type: 'main', player: state.cur };
  };

  // ---------------------------------------------------------------- dice, events and production
  function produce(state, sum) {
    if (sum === 7) return resolveSeven(state, state.cur, state.variants.events ? 'event' : 'roll');
    const epidemic = !!(state.variants.events && state.event && state.event.ev === 'epidemic');
    const gains = E.production(state, sum, { epidemic });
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
      const blocked = state.robber >= 0 && hexNums(state.hexes[state.robber]).includes(sum);
      log(state, blocked ? 'The robber blocks the ' + hexWord(state, state.robber) + '; nobody else produces.' : 'Nobody produces anything.', { kind: 'info' });
    }
    call(state, 'afterProduce', sum);
  }

  /* A 7: big hands lose half, then the robber moves (or the module takes over). */
  function resolveSeven(state, p, reason) {
    for (const q of orderFrom(state, state.cur)) {
      const c = E.discardCount(state, q);
      if (c) state.pending.push({ type: 'discard', player: q, count: c });
    }
    if (call(state, 'seven', p, reason || 'roll')) return;
    if (cfg(state, 'robber', true) === false) return;
    state.pending.push({ type: 'move_robber', player: p, reason: 'seven' });
  }

  function stepRoll(state, s) {
    const p = state.cur;
    if (state.variants.events) return drawEvent(state, s);
    let a, b, sum;
    for (let guard = 0; ; guard++) {
      [a, b] = rollPair(state);
      sum = a + b;
      if (guard < 100 && s.n === 2 && state.diceTurn.length && sum === state.diceTurn[0].a + state.diceTurn[0].b) {
        log(state, name(state, p) + ' rolls ' + sum + ' again, the same as the first roll, and rolls once more.', { kind: 'info', p });
        continue;
      }
      if (guard < 100 && call(state, 'reroll', sum, a, b)) {
        log(state, name(state, p) + ' rolls ' + sum + ' (' + a + ' and ' + b + '), which does not count here, and rolls again.', { kind: 'info', p });
        continue;
      }
      break;
    }
    state.dice = { a, b };
    state.diceTurn.push({ a, b });
    state.rolls[sum]++;
    log(state, name(state, p) + ' rolls ' + sum + ' (' + a + ' and ' + b + ')' + (s.n === 2 ? ' for the second production' : '') + '.', { kind: 'roll', p, dice: { a, b } });
    produce(state, sum);
  }

  function drawEvent(state, s) {
    const p = state.cur;
    if (!state.eventDeck.length) state.eventDeck = buildEventDeck(state);
    let card = state.eventDeck.shift();
    if (card.ev === 'new_year') {
      log(state, name(state, p) + ' reveals New Year: the event deck is rebuilt.', { kind: 'event', p, ev: 'new_year' });
      state.eventDeck = buildEventDeck(state);
      card = state.eventDeck.shift();
    }
    state.event = card;
    state.dice = null;
    state.diceTurn.push({ num: card.num, ev: card.ev });
    state.rolls[card.num]++;
    log(state, name(state, p) + ' reveals ' + TB.EVENTS[card.ev].name + ' (' + card.num + ')' + (s.n === 2 ? ' for the second production' : '') + '.', { kind: 'event', p, ev: card.ev, num: card.num });
    eventEffect(state, card);
    K.step(state, { k: 'produce', sum: card.num });
  }

  /* Resource pick for the players with the most of something (at least 1). */
  function pickForLeaders(state, ev, vals) {
    const max = Math.max.apply(null, vals);
    if (max < 1) { log(state, 'Nobody qualifies.', { kind: 'info' }); return; }
    for (const q of orderFrom(state, state.cur)) if (vals[q] === max) state.pending.push({ type: 'event_pick', player: q, ev });
  }
  function stealFor(state, q, reason) {
    if (q == null || isNeutral(state, q)) { log(state, 'Nobody qualifies.', { kind: 'info' }); return; }
    const options = orderFrom(state, q).slice(1).filter((x) => E.handSize(state, x) > 0);
    state.pending.push({ type: 'steal', player: q, options, reason });
  }
  function eventEffect(state, card) {
    if (call(state, 'eventEffect', card)) return;
    const ps = state.players;
    switch (card.ev) {
      case 'plentiful_year':
        for (const q of orderFrom(state, state.cur)) state.pending.push({ type: 'event_pick', player: q, ev: card.ev });
        break;
      case 'calm_seas':
        pickForLeaders(state, card.ev, ps.map((pl) => E.portBuildings(state, pl.id).count));
        break;
      case 'tournament':
        pickForLeaders(state, card.ev, ps.map((pl) => pl.knights));
        break;
      case 'conflict': {
        let q = state.largestArmy;
        if (q == null) {
          const ks = ps.map((pl) => pl.knights);
          const max = Math.max.apply(null, ks);
          const top = ps.filter((pl) => pl.knights === max);
          if (max > 0 && top.length === 1) q = top[0].id;
        }
        stealFor(state, q, 'conflict');
        break;
      }
      case 'trade_advantage':
        stealFor(state, state.longestRoute, 'trade_advantage');
        break;
      case 'good_neighbors':
        state.gifts = [];
        for (const q of orderFrom(state, state.cur)) state.pending.push({ type: 'event_give', player: q, to: (q + 1) % ps.length });
        K.step(state, { k: 'gifts' });
        break;
      case 'helpful_neighbor': {
        const vals = ps.map((pl) => E.publicVp(state, pl.id));
        const max = Math.max.apply(null, vals);
        const options = ps.filter((pl) => vals[pl.id] < max).map((pl) => pl.id);
        if (!options.length) { log(state, 'Everyone has the same points; nobody gives.', { kind: 'info' }); break; }
        for (const q of orderFrom(state, state.cur)) if (vals[q] === max) state.pending.push({ type: 'helpful_give', player: q, options });
        break;
      }
      case 'earthquake':
        for (const q of orderFrom(state, state.cur)) state.pending.push({ type: 'damage_road', player: q });
        break;
      case 'robber_flees': {
        if (cfg(state, 'robber', true) === false) break;
        const h = E.robberHome(state);
        state.robber = h;
        log(state, h >= 0 ? 'The robber flees to the ' + hexWord(state, h) + '.' : 'The robber flees off the board.', { kind: 'robber', hex: h });
        break;
      }
      default: // a beautiful day, epidemic (applied in production), robber attacks (the 7 itself)
        break;
    }
  }

  const CORE_STEPS = {
    roll: stepRoll,
    produce(state, s) { produce(state, s.sum); },
    gifts(state) {
      for (const g of state.gifts || []) {
        transfer(state, g.from, g.to, g.res, 1);
        const sec = {};
        sec[g.from] = sec[g.to] = name(state, g.from) + ' gives 1 ' + low(g.res) + ' to ' + name(state, g.to) + '.';
        log(state, name(state, g.from) + ' gives a card to ' + name(state, g.to) + '.', { kind: 'trade', p: g.from, q: g.to, secret: sec });
      }
      delete state.gifts;
    },
  };

  // ---------------------------------------------------------------- Catan for Two
  E.tokenCost = function (state, p) {
    const q = 1 - p;
    return E.publicVp(state, p) <= E.publicVp(state, q) ? 1 : 2;
  };
  function tokenActions(state, p) {
    const out = [];
    if (!state.variants.two || cfg(state, 'tradeTokens', true) === false) return out;
    const pl = state.players[p];
    if (!state.flags.tokens && pl.tradeTokens >= E.tokenCost(state, p)) {
      if (E.handSize(state, 1 - p) > 0) out.push({ t: 'spend_tokens', what: 'forced_trade' });
      if (hook(state, 'tokenRobber') || (cfg(state, 'robber', true) !== false && state.robber !== E.robberHome(state))) out.push({ t: 'spend_tokens', what: 'move_robber' });
    }
    if (!state.flags.knightTokens && pl.knights > 0 && state.tokenSupply > 0) out.push({ t: 'knight_tokens' });
    return out;
  }
  function doTokenAction(state, p, a) {
    need(state.variants.two && cfg(state, 'tradeTokens', true) !== false, 'Trade tokens are only used in Catan for Two.');
    const pl = state.players[p];
    const q = 1 - p;
    if (a.t === 'knight_tokens') {
      need(!state.flags.knightTokens, 'You may trade in a knight only once per turn.');
      need(pl.knights > 0, 'You have no knight face up.');
      need(state.tokenSupply > 0, 'There are no trade tokens left in the supply.');
      const idx = pl.played.lastIndexOf('knight') >= 0 ? pl.played.lastIndexOf('knight') : pl.played.findIndex((c) => { const d = E.devDef(state, c); return d && d.army; });
      need(idx >= 0, 'You have no knight face up.');
      const card = pl.played.splice(idx, 1)[0];
      state.devDiscard.push(card);
      pl.knights--;
      state.flags.knightTokens = true;
      const got = gainTokens(state, p, TB.TWO.knightTokens);
      log(state, name(state, p) + ' gives up a knight for ' + plural(got, 'trade token') + '.', { kind: 'tokens', p });
      recheckArmy(state);
      return;
    }
    need(a.what === 'forced_trade' || a.what === 'move_robber', 'Choose Forced Trade or Move Robber.');
    need(!state.flags.tokens, 'You may spend trade tokens only once per turn.');
    const c = E.tokenCost(state, p);
    need(pl.tradeTokens >= c, 'You need ' + plural(c, 'trade token') + '.');
    if (a.what === 'forced_trade') {
      need(E.handSize(state, q) > 0, name(state, q) + ' has no cards.');
    } else if (!hook(state, 'tokenRobber')) {
      need(cfg(state, 'robber', true) !== false, 'There is no robber in this game.');
      need(state.robber !== E.robberHome(state), 'The robber is already there.');
    }
    pl.tradeTokens -= c;
    state.tokenSupply += c;
    state.flags.tokens = true;
    if (a.what === 'forced_trade') {
      log(state, name(state, p) + ' spends ' + plural(c, 'trade token') + ' on a forced trade.', { kind: 'tokens', p });
      stealRandom(state, q, p);
      stealRandom(state, q, p);
      state.pending.unshift({ type: 'forced_give', player: p, to: q, count: 2 });
    } else {
      log(state, name(state, p) + ' spends ' + plural(c, 'trade token') + ' to move the robber.', { kind: 'tokens', p });
      if (call(state, 'tokenRobber', p)) return;
      const h = E.robberHome(state);
      state.robber = h;
      log(state, h >= 0 ? 'The robber goes to the ' + hexWord(state, h) + '.' : 'The robber leaves the board.', { kind: 'robber', p, hex: h });
    }
  }
  function afterOwnRoad(state, p, how) {
    if (state.variants.two && how !== 'setup' && !isNeutral(state, p)) state.pending.unshift({ type: 'neutral_road', player: p });
  }

  // ---------------------------------------------------------------- action handlers
  function scenarioAction(state, d, a, phase) {
    const acts = mod(state).actions;
    if (!a || typeof a.t !== 'string' || !acts || !Object.prototype.hasOwnProperty.call(acts, a.t)) return false;
    const def = acts[a.t];
    const phases = def.phases || ['main'];
    if (!phases.includes(phase)) return false;
    def.apply(state, d, a);
    return true;
  }
  function validFixed(f) {
    const pair = (x) => Array.isArray(x) && x.length === 2 && x.every((y) => Number.isInteger(y) && y >= 1 && y <= 6);
    if (pair(f)) return [f];
    if (Array.isArray(f) && f.length && f.every(pair)) return f;
    return null;
  }

  const H = {
    setup_building(state, d, a) {
      need(a.t === 'place_building', 'Place your ' + d.kind + '.');
      need(Number.isInteger(a.v) && E.setupSpots(state).includes(a.v), 'That corner is taken or too close to another settlement (the distance rule).');
      const p = d.player;
      state.buildings[a.v] = { p, type: d.kind };
      state.setup.v = a.v;
      state.setup.stage = 'road';
      log(state, name(state, p) + ' founds a ' + d.kind + '.', { kind: 'build', p, v: a.v, piece: d.kind });
      if (d.round === 2) {
        const g = emptyHand();
        for (const h of T(state).verts[a.v].hexes) {
          const r = TERRAIN[state.hexes[h].terrain] && TERRAIN[state.hexes[h].terrain].res;
          if (r) g[r] += gain(state, p, r, 1);
        }
        if (sumHand(g)) log(state, name(state, p) + ' starts with ' + listCards(g) + '.', { kind: 'gain', p, cards: g });
      }
      buildingTokens(state, p, a.v);
      call(state, 'onBuild', p, d.kind, a.v, 'setup', { round: d.round });
    },
    setup_road(state, d, a) {
      need(a.t === 'place_road', 'Place a road beside your new ' + (state.buildings[d.v] ? state.buildings[d.v].type : 'settlement') + '.');
      need(E.setupRoadSpots(state).includes(a.e), 'The road must touch your new settlement.');
      const s = state.setup;
      s.i++;
      s.stage = 'building';
      s.v = null;
      state.roads[a.e] = d.player;
      log(state, name(state, d.player) + ' lays a road.', { kind: 'build', p: d.player, e: a.e, piece: 'road' });
      call(state, 'onBuild', d.player, 'road', a.e, 'setup', { round: d.round });
      if (s.i >= s.order.length) {
        state.phase = 'preroll';
        state.cur = state.first;
        state.turn = 1;
        log(state, 'Everyone has settled. ' + name(state, state.cur) + ' takes the first turn.', { kind: 'info' });
        call(state, 'turnStart', state.cur);
      }
    },
    preroll(state, d, a) {
      if (a.t === 'roll') {
        let fixed = null;
        if (a.fixed != null) {
          fixed = validFixed(a.fixed);
          need(fixed, 'Dice show whole numbers from 1 to 6.');
        }
        if (fixed) state.diceQueue = fixed.map((x) => x.slice());
        state.phase = 'main';
        state.diceTurn = [];
        state.steps.push({ k: 'roll', n: 1 });
        if (state.variants.two) state.steps.push({ k: 'roll', n: 2 });
        return;
      }
      if (a.t === 'play') return playCard(state, d.player, a);
      if (a.t === 'spend_tokens' || a.t === 'knight_tokens') return doTokenAction(state, d.player, a);
      if (scenarioAction(state, d, a, 'preroll')) return;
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
      log(state, a.hex >= 0 ? name(state, p) + ' moves the robber to the ' + hexWord(state, a.hex) + '.' : name(state, p) + ' takes the robber off the board.', { kind: 'robber', p, hex: a.hex });
      call(state, 'onRobber', p, a.hex);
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
      need(E.roadSpots(state, d.player, 'free').includes(a.e), 'Choose an open path joined to your roads or buildings.');
      d.count--;
      if (d.count <= 0) state.pending.shift();
      state.roads[a.e] = d.player;
      log(state, name(state, d.player) + ' lays a free road.', { kind: 'build', p: d.player, e: a.e, piece: 'road' });
      call(state, 'onBuild', d.player, 'road', a.e, 'free', {});
      afterOwnRoad(state, d.player, 'free');
    },
    trade_response(state, d, a) {
      need(a.t === 'respond', 'Accept, decline or make a counter-offer.');
      const tr = state.trade;
      const from = d.from, to = d.player;
      let reply = a.accept ? 'accept' : 'decline';
      if (a.counter) {
        need(typeof a.counter === 'object', 'Bad counter-offer.');
        offerShape(state, a.counter.give, a.counter.get);
        const give = cleanCards(state, a.counter.give), get = cleanCards(state, a.counter.get);
        // only your own side is checked: whether the proposer can pay is theirs to know (an
        // unpayable counter is simply dropped when the answers are gathered)
        for (const k in get) need(holds(state.players[to], k, get[k]), 'You do not hold the cards you offer in your counter.');
        reply = { give, get };
      } else if (reply === 'accept') {
        if (!E.tradeOk(state, from, to, d.give, d.get)) reply = 'decline';
      }
      state.pending.shift();
      if (tr && tr.id === d.offer) tr.replies[to] = reply;
      if (reply === 'decline') {
        log(state, name(state, to) + ' declines ' + name(state, from) + '\'s offer (' + listCards(d.give) + ' for ' + listCards(d.get) + ').', { kind: 'trade', p: from, q: to, accepted: false });
      } else if (reply === 'accept') {
        if (d.to.length > 1) log(state, name(state, to) + ' would take the offer.', { kind: 'trade', p: from, q: to, reply: 'accept' });
      } else {
        log(state, name(state, to) + ' counters: ' + listCards(reply.give) + ' from ' + name(state, from) + ' for ' + listCards(reply.get) + '.', { kind: 'trade', p: from, q: to, reply: 'counter', give: reply.give, get: reply.get });
      }
      if (!tr || tr.id !== d.offer) return;
      settleTrade(state);
    },
    trade_choose(state, d, a) {
      need(a.t === 'choose_trade', 'Pick a trade, or call it off.');
      const pick = a.pick == null ? -1 : a.pick;
      need(Number.isInteger(pick) && pick >= -1 && pick < d.options.length, 'Pick one of the answers.');
      if (pick >= 0) need(E.tradeOk(state, d.player, d.options[pick].player, d.options[pick].give, d.options[pick].get), 'Those cards are no longer in hand.');
      state.pending.shift();
      state.trade = null;
      if (pick < 0) {
        log(state, name(state, d.player) + ' calls the trade off.', { kind: 'trade', p: d.player, accepted: false });
        state.lastTrade = { from: d.player, to: -1, accepted: false, n: state.seq };
        return;
      }
      const o = d.options[pick];
      doTrade(state, d.player, o.player, o.give, o.get);
    },
    // ---- event cards
    event_pick(state, d, a) {
      need(a.t === 'pick' && RES.includes(a.res), 'Pick a resource to take from the supply.');
      need(state.supply[a.res] > 0, 'The supply has no ' + low(a.res) + ' left.');
      state.pending.shift();
      gain(state, d.player, a.res, 1);
      log(state, name(state, d.player) + ' takes 1 ' + low(a.res) + ' from the supply (' + TB.EVENTS[d.ev].name + ').', { kind: 'gain', p: d.player, cards: { [a.res]: 1 } });
    },
    event_give(state, d, a) {
      need(a.t === 'give' && RES.includes(a.res), 'Choose a card to give to ' + name(state, d.to) + '.');
      need(state.players[d.player].hand[a.res] > 0, 'You do not hold that card.');
      state.pending.shift();
      (state.gifts = state.gifts || []).push({ from: d.player, to: d.to, res: a.res });
    },
    helpful_give(state, d, a) {
      need(a.t === 'give' && RES.includes(a.res), 'Choose a card to give.');
      need(d.options.includes(a.to), 'Give it to a player with fewer points.');
      need(state.players[d.player].hand[a.res] > 0, 'You do not hold that card.');
      state.pending.shift();
      transfer(state, d.player, a.to, a.res, 1);
      const sec = {};
      sec[d.player] = sec[a.to] = name(state, d.player) + ' gives 1 ' + low(a.res) + ' to ' + name(state, a.to) + '.';
      log(state, name(state, d.player) + ' gives a card to ' + name(state, a.to) + '.', { kind: 'trade', p: d.player, q: a.to, secret: sec });
    },
    damage_road(state, d, a) {
      need(a.t === 'damage' && ownRoads(state, d.player).includes(a.e), 'Choose one of your own undamaged roads.');
      state.pending.shift();
      state.damaged[a.e] = true;
      log(state, 'The earthquake damages a road of ' + name(state, d.player) + '.', { kind: 'damage', p: d.player, e: a.e });
    },
    // ---- Catan for Two
    neutral_road(state, d, a) {
      need(a.t === 'place_road', 'Place a free road for one of the neutral players.');
      need(neutralRoadSpots(state).some((o) => o.n === a.n && o.e === a.e), 'That road cannot be placed for that neutral player.');
      state.pending.shift();
      state.roads[a.e] = a.n;
      log(state, name(state, d.player) + ' builds a road for ' + name(state, a.n) + '.', { kind: 'build', p: a.n, e: a.e, piece: 'road', by: d.player });
      call(state, 'onBuild', a.n, 'road', a.e, 'neutral', { by: d.player });
    },
    neutral_settlement(state, d, a) {
      need(a.t === 'place_building', 'Place a free settlement for one of the neutral players.');
      need(neutralSettlementSpots(state).some((o) => o.n === a.n && o.v === a.v), 'That settlement cannot be placed for that neutral player.');
      state.pending.shift();
      state.buildings[a.v] = { p: a.n, type: 'settlement' };
      log(state, name(state, d.player) + ' builds a settlement for ' + name(state, a.n) + '.', { kind: 'build', p: a.n, v: a.v, piece: 'settlement', by: d.player });
      call(state, 'onBuild', a.n, 'settlement', a.v, 'neutral', { by: d.player });
    },
    forced_give(state, d, a) {
      need(a.t === 'give', 'Give ' + plural(d.count, 'card') + ' back.');
      checkCards(state, d.player, a.cards, d.count);
      state.pending.shift();
      for (const k in a.cards) transfer(state, d.player, d.to, k, a.cards[k]);
      const sec = {};
      sec[d.player] = sec[d.to] = name(state, d.player) + ' gives back ' + listCards(a.cards) + '.';
      log(state, name(state, d.player) + ' gives back ' + plural(d.count, 'card') + '.', { kind: 'trade', p: d.player, q: d.to, secret: sec });
    },
    main(state, d, a) {
      const p = d.player;
      const pl = state.players[p];
      const building = () => { if (state.strictPhases && !state.flags.built) state.flags.built = true; };
      const noTradeYet = () => need(!(state.strictPhases && state.flags.built), 'Trading is over for this turn: you have started building.');
      switch (a.t) {
        case 'build_road': {
          need(E.pieces(state, p).roads > 0, 'You have no roads left.');
          need(!hasDamaged(state, p), 'Repair your damaged roads before building new ones.');
          need(E.roadSpots(state, p).includes(a.e), 'A road must run along an open path and join your own road, settlement or city.');
          pay(state, p, E.cost(state, p, 'road'));
          building();
          state.roads[a.e] = p;
          log(state, name(state, p) + ' builds a road.', { kind: 'build', p, e: a.e, piece: 'road' });
          call(state, 'onBuild', p, 'road', a.e, 'build', {});
          afterOwnRoad(state, p, 'build');
          break;
        }
        case 'build_settlement':
          need(E.pieces(state, p).settlements > 0, 'You have no settlements left. Upgrade one to a city to get it back.');
          need(E.settlementSpots(state, p).includes(a.v), 'A settlement needs an empty corner on one of your roads, with no building on any of the three corners next to it.');
          pay(state, p, E.cost(state, p, 'settlement'));
          building();
          state.buildings[a.v] = { p, type: 'settlement' };
          log(state, name(state, p) + ' builds a settlement.', { kind: 'build', p, v: a.v, piece: 'settlement' });
          buildingTokens(state, p, a.v);
          call(state, 'onBuild', p, 'settlement', a.v, 'build', {});
          if (state.variants.two) state.pending.unshift({ type: 'neutral_settlement', player: p });
          break;
        case 'build_city':
          need(E.pieces(state, p).cities > 0, 'You have no cities left.');
          need(E.citySpots(state, p).includes(a.v), 'Pick one of your settlements to upgrade into a city.');
          pay(state, p, E.cost(state, p, 'city'));
          building();
          state.buildings[a.v] = { p, type: 'city' };
          log(state, name(state, p) + ' upgrades a settlement to a city.', { kind: 'build', p, v: a.v, piece: 'city' });
          call(state, 'onBuild', p, 'city', a.v, 'build', {});
          break;
        case 'buy_dev':
          buyDev(state, p);
          building();
          break;
        case 'play':
          playCard(state, p, a);
          break;
        case 'repair_road':
          need(Number.isInteger(a.e) && state.damaged[a.e] && state.roads[a.e] === p, 'Choose one of your damaged roads.');
          pay(state, p, E.cost(state, p, 'repair'));
          building();
          delete state.damaged[a.e];
          log(state, name(state, p) + ' repairs a damaged road.', { kind: 'build', p, e: a.e, piece: 'repair' });
          call(state, 'onBuild', p, 'repair', a.e, 'build', {});
          break;
        case 'supply_trade': {
          noTradeYet();
          need(RES.includes(a.give) && RES.includes(a.get) && a.give !== a.get, 'Choose what to give and what to take.');
          const ratio = E.tradeRatio(state, p, a.give);
          need(pl.hand[a.give] >= ratio, 'You need ' + ratio + ' ' + low(a.give) + ' for that trade.');
          need(state.supply[a.get] > 0, 'The supply has no ' + low(a.get) + ' left.');
          pl.hand[a.give] -= ratio;
          state.supply[a.give] += ratio;
          gain(state, p, a.get, 1);
          log(state, name(state, p) + ' trades ' + ratio + ' ' + low(a.give) + ' to the supply for 1 ' + low(a.get) + '.', { kind: 'trade', p, supply: true, paid: ratio });
          break;
        }
        case 'buy_gold': {
          need(state.coins, 'There are no coins in this game.');
          noTradeYet();
          need(RES.includes(a.give), 'Choose what to pay with.');
          const ratio = E.tradeRatio(state, p, a.give);
          need(pl.hand[a.give] >= ratio, 'You need ' + ratio + ' ' + low(a.give) + ' for 1 gold.');
          pl.hand[a.give] -= ratio;
          state.supply[a.give] += ratio;
          pl.gold += 1;
          log(state, name(state, p) + ' trades ' + ratio + ' ' + low(a.give) + ' to the supply for 1 gold.', { kind: 'trade', p, supply: true, gold: 1, paid: ratio });
          break;
        }
        case 'gold_for_resource':
          need(state.coins, 'There are no coins in this game.');
          noTradeYet();
          need(RES.includes(a.get), 'Choose a resource.');
          need(state.flags.goldBuys < TB.GOLD_BUYS_PER_TURN, 'You may buy resources with gold only twice per turn.');
          need(pl.gold >= TB.GOLD_FOR_RESOURCE, 'You need ' + TB.GOLD_FOR_RESOURCE + ' gold.');
          need(state.supply[a.get] > 0, 'The supply has no ' + low(a.get) + ' left.');
          pl.gold -= TB.GOLD_FOR_RESOURCE;
          state.flags.goldBuys++;
          gain(state, p, a.get, 1);
          log(state, name(state, p) + ' pays ' + TB.GOLD_FOR_RESOURCE + ' gold for 1 ' + low(a.get) + '.', { kind: 'trade', p, supply: true, gold: -TB.GOLD_FOR_RESOURCE });
          break;
        case 'offer_trade': {
          need(state.p2 == null, 'As player 2 you may trade only with the supply, not with other players.');
          noTradeYet();
          let to;
          if (a.to === 'all') to = orderFrom(state, p).slice(1);
          else if (Array.isArray(a.to)) to = orderFrom(state, p).slice(1).filter((q) => a.to.includes(q));
          else to = [a.to];
          need(to.length > 0 && to.every((q) => Number.isInteger(q) && q >= 0 && q < state.players.length && q !== p), 'Choose who to offer the trade to.');
          need(state.flags.offers < 24, 'That is enough haggling for one turn.');
          offerShape(state, a.give || {}, a.get || {});
          checkCards(state, p, a.give, null, state.coins);
          const give = cleanCards(state, a.give), get = cleanCards(state, a.get);
          state.flags.offers++;
          const id = ++state.tradeSeq;
          state.trade = { id, from: p, give, get, to, replies: {} };
          log(state, name(state, p) + ' offers ' + listCards(give) + ' for ' + listCards(get)
            + (to.length > 1 ? ' to everyone.' : ' to ' + name(state, to[0]) + '.'), { kind: 'offer', p, to, give, get });
          for (const q of to) state.pending.push({ type: 'trade_response', player: q, from: p, give, get, offer: id, to });
          break;
        }
        case 'spend_tokens':
        case 'knight_tokens':
          doTokenAction(state, p, a);
          break;
        case 'end_turn':
          log(state, name(state, p) + ' ends their turn.', { kind: 'end', p });
          state.phase = 'endturn';
          call(state, 'endTurn', p);
          break;
        default:
          if (scenarioAction(state, d, a, 'main')) break;
          fail('Unknown action.');
      }
    },
  };

  E.apply = function (state, action) {
    need(state.phase !== 'over', 'The game is over.');
    need(action && typeof action === 'object', 'No action given.');
    const d = E.decision(state);
    const h = Object.prototype.hasOwnProperty.call(H, d.type) ? H[d.type] : null;
    const dec = !h && mod(state).decisions && Object.prototype.hasOwnProperty.call(mod(state).decisions, d.type) ? mod(state).decisions[d.type] : null;
    if (!h && !dec) fail('No decision is waiting.');
    if (h) h(state, d, action); else dec.apply(state, d, action);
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
  function scenarioList(state, p, phase) {
    const out = [];
    const acts = mod(state).actions;
    if (!acts) return out;
    for (const t in acts) {
      const def = acts[t];
      if (!(def.phases || ['main']).includes(phase) || !def.list) continue;
      for (const a of def.list(state, p)) out.push(a);
    }
    return out;
  }
  /* Every discrete legal action for the waiting decision. Discards and forced give-backs are not
   * enumerated (see E.sampleCards), nor are player-to-player offers or counter-offers. */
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
        for (const a of tokenActions(state, p)) out.push(a);
        for (const a of scenarioList(state, p, 'preroll')) out.push(a);
        break;
      case 'move_robber':
        for (const h of E.robberHexes(state)) out.push({ t: 'move_robber', hex: h });
        break;
      case 'steal':
        for (const q of d.options) out.push({ t: 'steal', target: q });
        break;
      case 'free_road':
        for (const e of E.roadSpots(state, p, 'free')) out.push({ t: 'place_road', e });
        out.push({ t: 'skip' });
        break;
      case 'trade_response':
        out.push({ t: 'respond', accept: false }, { t: 'respond', accept: true });
        break;
      case 'trade_choose':
        out.push({ t: 'choose_trade', pick: -1 });
        d.options.forEach((o, i) => out.push({ t: 'choose_trade', pick: i }));
        break;
      case 'event_pick':
        for (const r of RES) if (state.supply[r] > 0) out.push({ t: 'pick', res: r });
        break;
      case 'event_give':
        for (const r of RES) if (state.players[p].hand[r] > 0) out.push({ t: 'give', res: r });
        break;
      case 'helpful_give':
        for (const q of d.options) for (const r of RES) if (state.players[p].hand[r] > 0) out.push({ t: 'give', res: r, to: q });
        break;
      case 'damage_road':
        for (const e of ownRoads(state, p)) out.push({ t: 'damage', e });
        break;
      case 'neutral_road':
        for (const o of neutralRoadSpots(state)) out.push({ t: 'place_road', n: o.n, e: o.e });
        break;
      case 'neutral_settlement':
        for (const o of neutralSettlementSpots(state)) out.push({ t: 'place_building', n: o.n, v: o.v });
        break;
      case 'main': {
        const pl = state.players[p];
        out.push({ t: 'end_turn' });
        if (E.canAfford(state, p, E.cost(state, p, 'road'))) for (const e of E.roadSpots(state, p)) out.push({ t: 'build_road', e });
        if (E.canAfford(state, p, E.cost(state, p, 'settlement'))) for (const v of E.settlementSpots(state, p)) out.push({ t: 'build_settlement', v });
        if (E.canAfford(state, p, E.cost(state, p, 'city'))) for (const v of E.citySpots(state, p)) out.push({ t: 'build_city', v });
        if (E.canAfford(state, p, E.cost(state, p, 'dev')) && (state.devDeck.length || (cfg(state, 'devReshuffle', false) && state.devDiscard.length))) out.push({ t: 'buy_dev' });
        const tradeOpen = !(state.strictPhases && state.flags.built);
        if (tradeOpen) {
          for (const g of RES) {
            if (pl.hand[g] < E.tradeRatio(state, p, g)) continue;
            for (const r of RES) if (r !== g && state.supply[r] > 0) out.push({ t: 'supply_trade', give: g, get: r });
          }
        }
        for (const c of E.playableCards(state, p)) for (const o of E.playOptions(state, p, c)) out.push(Object.assign({ t: 'play', card: c }, o));
        if (E.canAfford(state, p, E.cost(state, p, 'repair'))) {
          for (const e in state.damaged) if (state.damaged[e] && state.roads[e] === p) out.push({ t: 'repair_road', e: Number(e) });
        }
        if (state.coins && tradeOpen) {
          for (const g of RES) if (pl.hand[g] >= E.tradeRatio(state, p, g)) out.push({ t: 'buy_gold', give: g });
          if (pl.gold >= TB.GOLD_FOR_RESOURCE && state.flags.goldBuys < TB.GOLD_BUYS_PER_TURN) for (const r of RES) if (state.supply[r] > 0) out.push({ t: 'gold_for_resource', get: r });
        }
        for (const a of tokenActions(state, p)) out.push(a);
        for (const a of scenarioList(state, p, 'main')) out.push(a);
        break;
      }
      default: {
        const dec = mod(state).decisions && mod(state).decisions[d.type];
        if (dec && dec.list) for (const a of dec.list(state, d)) out.push(a);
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
    if (d.type === 'forced_give') return { t: 'give', cards: E.sampleCards(state.players[d.player].hand, d.count, box) };
    if (d.type === 'main' && E.canOfferTrade(state, d.player) && BH.randInt(box, 12) === 0) {
      // now and then, a random offer to one player or to everyone
      const pl = state.players[d.player];
      const have = RES.filter((r) => pl.hand[r] > 0);
      if (have.length) {
        const g = have[BH.randInt(box, have.length)];
        const w = RES.filter((r) => r !== g)[BH.randInt(box, 4)];
        const to = BH.randInt(box, 2) ? 'all' : orderFrom(state, d.player)[1 + BH.randInt(box, state.players.length - 1)];
        if (state.coins && pl.gold > 0 && BH.randInt(box, 3) === 0) return { t: 'offer_trade', to, give: { gold: 1 }, get: { [w]: 1 } };
        return { t: 'offer_trade', to, give: { [g]: 1 }, get: { [w]: 1 } };
      }
    }
    if (d.type === 'trade_response' && BH.randInt(box, 4) === 0) {
      const mine = state.players[d.player].hand;
      const have = RES.filter((r) => mine[r] > 0 && !(d.give[r] > 0));
      if (have.length) {
        const r = have[BH.randInt(box, have.length)];
        return { t: 'respond', accept: false, counter: { give: d.give, get: { [r]: 1 } } };
      }
    }
    const m = mod(state);
    if (m.decisions && m.decisions[d.type] && m.decisions[d.type].random) {
      const a = m.decisions[d.type].random(state, d, box);
      if (a) return a;
    }
    if ((d.type === 'main' || d.type === 'preroll') && m.actions) {
      const gens = [];
      for (const t in m.actions) {
        const def = m.actions[t];
        if (def.random && (def.phases || ['main']).includes(d.type)) gens.push(def);
      }
      if (gens.length && BH.randInt(box, 6) === 0) {
        const a = gens[BH.randInt(box, gens.length)].random(state, d.player, box);
        if (a) return a;
      }
    }
    const list = E.actions(state);
    return list[BH.randInt(box, list.length)];
  };

  // ---------------------------------------------------------------- helpers for scenario modules
  const K = {
    log, need, fail, name, low, plural, listCards, hexWord, hexNums, orderFrom, emptyHand, sumHand,
    gain, pay, transfer, stealRandom, checkCards, rollPair, die, gainTokens,
    isNeutral, seats, mod, cfg,
    /* queue an automatic step (handled by module.steps[step.k] or a core step); steps queued while a step
     * runs go before the remaining ones */
    step(state, s) { state.steps.push(s); },
    gainGold(state, p, n) { state.players[p].gold = (state.players[p].gold || 0) + n; return n; },
    payGold(state, p, n) { need((state.players[p].gold || 0) >= n, 'Not enough gold.'); state.players[p].gold -= n; },
    resolveSeven, produce, updateArmy, recheckArmy, distanceOk, roadConnected, settleOk, roadOk,
    afterOwnRoad, buildingTokens, freshFlags,
  };
  E.K = K;

  // A game saved, or an online room started, before the bank became the supply, the Longest Road the Longest
  // Route, Year of Plenty Invention and the harbors variant the ports variant:
  // rewrite those names in place. Returns true if anything changed; a current game is left alone.
  function renameCard(list, from, to) {
    let dirty = false;
    if (Array.isArray(list)) for (let i = 0; i < list.length; i++) if (list[i] === from) { list[i] = to; dirty = true; }
    return dirty;
  }
  E.migrate = function (state) {
    if (!state || typeof state !== 'object') return false;
    let dirty = false;
    // saved before five and six players: never paired
    if (state.players && !Object.prototype.hasOwnProperty.call(state, 'paired')) { state.paired = false; state.p2 = null; dirty = true; }
    // saved before seven and eight players: never huge
    if (state.players && !Object.prototype.hasOwnProperty.call(state, 'huge')) { state.huge = false; dirty = true; }
    if (state.bank && !state.supply) { state.supply = state.bank; delete state.bank; dirty = true; }
    if (Object.prototype.hasOwnProperty.call(state, 'longestRoad')) {
      if (!Object.prototype.hasOwnProperty.call(state, 'longestRoute')) state.longestRoute = state.longestRoad;
      delete state.longestRoad; dirty = true;
    }
    const vr = state.variants;
    if (vr && Object.prototype.hasOwnProperty.call(vr, 'harbors')) {
      if (!Object.prototype.hasOwnProperty.call(vr, 'ports')) vr.ports = vr.harbors;
      delete vr.harbors; dirty = true;
    }
    for (const k of ['devDeck', 'devDiscard', 'devAside']) dirty = renameCard(state[k], 'year_of_plenty', 'invention') || dirty;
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
