/* Oakhaven — the table: game loop, board targets, banner and side panels. */
(function (root) {
  'use strict';
  const BH = root.BH, CL = root.CL;
  const Art = CL.Art, Board = CL.Board;
  const U = (CL.UI = {});
  const E = () => CL.E; // the engine may load after this file in development builds
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const icon = Art.icon;
  const RES = CL.RES;
  const LABEL = CL.LABEL;
  const COST = CL.COST;
  const low = (k) => LABEL[k].toLowerCase();
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
  U.esc = esc;
  U.low = low;
  U.plural = plural;

  U.state = null;
  U.me = 0;
  const ui = (U.ui = {
    mode: null, modal: null, hint: null, logN: -1, fresh: { verts: {}, edges: {} }, pulse: null,
    timer: null, pick: {}, pickKey: '', trade: null, peek: false, overSeen: false, rollAnim: false,
    zoom: 1, busy: false,
  });
  // Online play (see net.js). While `on` is true this browser sits in a room: the server owns the
  // game, U.state is the view it sent and U.me is our seat. `solo` keeps the local game we left.
  const net = (U.net = { on: false, solo: null, view: null, v: -1, code: null });
  U.canOnline = () => !root.BH_NO_ONLINE && !!root.location && root.location.protocol !== 'file:' && !!CL.Net;
  // in a room but not at a live table (rejoining, or in the lobby): what is drawn is only a backdrop
  const backdrop = () => net.on && !(net.view && net.view.state);
  const decision = () => (backdrop() ? { type: 'wait', player: -1 } : E().decision(U.state));
  U.decision = decision;
  U.settings = {
    speed: 'normal', name: 'Player', color: 'crimson', players: 4, levels: ['medium', 'medium', 'medium', 'medium', 'medium', 'medium', 'medium'],
    shuffleTiles: true, numberMode: 'spiral', shufflePorts: true, fair: true, target: 10, strictPhases: false,
  };
  const SPEED = { relaxed: 1100, normal: 560, fast: 220, instant: 0 };
  // the rivals' names follow the seats of an online room (Alder is seat 0, the host's chair)
  U.BOT_NAMES = ['Wren', 'Osric', 'Maud', 'Tilda', 'Fenn', 'Gisela', 'Hob'];
  U.PLAYER_COUNTS = [4, 5, 6, 7, 8];
  // how many players the table is set for (4 to 8), from the settings
  U.playerCount = () => { const n = parseInt(U.settings.players, 10); return U.PLAYER_COUNTS.includes(n) ? n : 4; };
  const LEVEL_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
  U.LEVEL_LABEL = LEVEL_LABEL;
  const DEV_NAME = (c) => (CL.DEV[c] && CL.DEV[c].name) || c;
  U.DEV_NAME = DEV_NAME;
  const DEV_ICON = { knight: 'army', victory_point: 'star', road_building: 'road', invention: 'cards', monopoly: 'swap' };
  U.DEV_ICON = DEV_ICON;

  // ------------------------------------------------------------ storage
  const SAVE = 'oakhaven.save', SETTINGS = 'oakhaven.settings';
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window: play on without saving */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
  };
  function save() {
    store.set(SETTINGS, U.settings);
    if (U.state && !net.on) store.set(SAVE, U.state); // an online game lives on the server
  }
  U.store = store;
  U.save = save;
  U.SAVE = SAVE;
  const playable = (st) => !!(st && st.version === 1 && st.game === 'classic' && st.players && st.hexes && st.grid);
  U.playable = playable;

  // ------------------------------------------------------------ small shared helpers
  U.listCards = function (o) {
    const parts = [];
    for (const k of RES) if (o && o[k]) parts.push(o[k] + ' ' + low(k));
    return parts.length ? parts.join(', ') : 'nothing';
  };
  U.costHTML = function (cost) {
    let s = '';
    for (const k of RES) for (let i = 0; i < (cost[k] || 0); i++) s += icon(k, 'sm');
    return `<span class="cost">${s}</span>`;
  };
  U.pname = function (p) {
    const pl = U.state.players[p];
    return `<b class="pn" style="--pc:${Art.COLORS[pl.color].fill}">${esc(pl.name)}</b>`;
  };
  U.toast = function (msg, kind) {
    const el = $('#toast');
    if (!el) return;
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || '');
    t.textContent = msg;
    el.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, kind === 'err' ? 3200 : 4200);
    while (el.children.length > 4) el.firstChild.remove();
  };
  const btn = (label, act, cls, attrs) => `<button class="btn ${cls || ''}" data-act="${act}" ${attrs || ''}>${label}</button>`;
  U.btn = btn;
  const topo = () => CL.topo(U.state.grid);
  U.topo = topo;
  // a rival's hand in an online view is only a count (hand.hidden); sumHand adds it in
  const handSize = (st, p) => E().sumHand(st.players[p].hand);
  U.handSize = handSize;
  const afford = (st, p, cost) => RES.every((k) => (st.players[p].hand[k] || 0) >= (cost[k] || 0));
  U.afford = afford;
  // points everyone at the table can count; your own hidden victory point cards are added for you
  U.visibleVP = (st, p) => (p === U.me || st.phase === 'over' ? E().vp(st, p) : E().publicVp(st, p));
  const pipsAt = (v) => {
    const st = U.state;
    return topo().verts[v].hexes.reduce((n, h) => {
      const hx = st.hexes[h];
      return n + (hx.terrain !== 'sea' && hx.num ? BH.PIPS[hx.num] || 0 : 0);
    }, 0);
  };
  U.pipsAt = pipsAt;
  const safe = (fn, dflt) => { try { const r = fn(); return r == null ? dflt : r; } catch (err) { return dflt; } };
  U.safe = safe;
  // Five to eight players (paired players): player 1 is st.cur for the whole turn; player 2, three places after them
  // in turn order (four with seven or eight), takes a second part of their own (st.p2 is their seat while it lasts). These say who is who.
  U.second = () => { const st = U.state; return st && st.paired ? safe(() => E().second(st), -1) : -1; };
  U.inPart2 = () => !!(U.state && U.state.p2 != null);
  U.iAmSecond = () => U.inPart2() && U.state.p2 === U.me;
  // the total of each resource in the box, and of the development deck, for this table (19 and 25, 24 and 34, or 30 and 43)
  U.boxOf = (st) => {
    const b = CL.boxFor((st || U.state).players.length);
    return { res: b.supply.wood, dev: CL.DEV_IDS.reduce((n, id) => n + (b.dev[id] || 0), 0) };
  };
  U.PART2_WHY = 'As the second player you trade with the supply only.';

  // ------------------------------------------------------------ game lifecycle
  U.newGameOptions = function (seed) {
    const s = U.settings;
    const colors = Object.keys(Art.COLORS).filter((c) => c !== s.color);
    const players = [{ name: (s.name || 'Player').slice(0, 14), color: s.color, bot: null }];
    U.BOT_NAMES.slice(0, U.playerCount() - 1).forEach((n, i) => players.push({ name: n, color: colors[i], bot: s.levels[i] || 'medium' }));
    return {
      seed, players, target: s.target || CL.TARGET, strictPhases: !!s.strictPhases,
      board: { shuffleTiles: s.shuffleTiles, shuffleNumbers: true, numberMode: s.numberMode === 'random' ? 'random' : 'spiral', shufflePorts: s.shufflePorts, fair: s.fair },
    };
  };
  U.newGame = function (seed) {
    if (seed == null) seed = Math.floor(Math.random() * 4294967296);
    U.state = E().newGame(U.newGameOptions(seed));
    U.me = 0;
    resetUi();
    save();
    U.render();
    schedule();
  };

  const lastN = (st) => (st && st.log && st.log.length ? st.log[st.log.length - 1].n : st ? (st.seq || 0) - 1 : -1);
  function resetUi() {
    clearTimeout(ui.timer);
    Object.assign(ui, {
      mode: null, modal: null, hint: null, logN: lastN(U.state), fresh: { verts: {}, edges: {} }, pulse: null,
      pick: {}, pickKey: '', trade: null, peek: false, overSeen: false, rollAnim: false,
    });
  }
  U.resetUi = resetUi;

  U.boot = function () {
    const saved = store.get(SETTINGS);
    if (saved) Object.assign(U.settings, saved);
    // settings saved before five and six players hold three levels and no player count (before seven and eight, five levels)
    if (!Array.isArray(U.settings.levels)) U.settings.levels = [];
    U.settings.levels = U.settings.levels.slice(0, 7).map((l) => (LEVEL_LABEL[l] ? l : 'medium'));
    while (U.settings.levels.length < 7) U.settings.levels.push('medium');
    U.settings.players = U.playerCount();
    if ([1, 1.6, 2.2, 3, 3.8].includes(U.settings.zoom)) ui.zoom = U.settings.zoom;
    if (!CL.E || !CL.E.newGame) {
      $('#banner').innerHTML = `<div class="banner-row"><div class="banner-text"><strong>The rules engine is missing</strong><span>This build of Oakhaven has no engine.</span></div></div>`;
      return;
    }
    const st = store.get(SAVE);
    if (playable(st)) {
      if (E().migrate(st)) store.set(SAVE, st);
      U.state = st;
      if (!st.log) st.log = [];
      U.me = 0;
      resetUi();
      U.render();
      schedule();
    } else {
      // first visit: lay out an island, then offer the options straight away
      U.newGame();
      ui.modal = { type: 'new', seed: U.state.seed, first: true };
      clearTimeout(ui.timer);
      U.render();
    }
    if (U.canOnline()) CL.Net.boot(); // a stored room or an invite link takes over from here
  };

  // The one way a move is made. Locally the engine applies it at once and the bots answer any trade
  // offer; online it goes to the server and the answer is the new view. Either way the promise
  // settles after the table has been redrawn, with true if the move went through.
  U.act = function (a) {
    if (ui.busy) return Promise.resolve(false);
    if (net.on) return CL.Net.act(a);
    const r = E().tryApply(U.state, a);
    if (!r.ok) { U.toast(r.error || 'That move is not allowed.', 'err'); U.freshModal && U.freshModal(); U.render(); return Promise.resolve(false); }
    U.settleBots(); // the rivals answer a trade offer at once
    U.changed();
    return Promise.resolve(true);
  };
  U.setBusy = function (on) {
    ui.busy = !!on;
    document.body.classList.toggle('busy', ui.busy);
  };

  // The line of a log entry written for this player alone. A local entry carries it in `secret`;
  // online the server has already swapped it in and marked the entry `priv`.
  function personal(en) {
    if (en.secret) return en.secret[U.me] || null;
    return en.priv ? en.text : null;
  }

  U.changed = function () {
    const st = U.state, me = U.me;
    ui.hint = null;
    ui.fresh = { verts: {}, edges: {} };
    ui.pulse = null;
    let from = st.log.length;
    while (from > 0 && st.log[from - 1].n > ui.logN) from--;
    for (const en of st.log.slice(from)) {
      if (en.v != null && en.kind === 'build') ui.fresh.verts[en.v] = 1;
      if (en.e != null) ui.fresh.edges[en.e] = 1;
      if (en.kind === 'robber') ui.fresh.robber = 1;
      if (en.kind === 'roll') {
        const d = en.dice || st.dice;
        if (d) ui.pulse = d.a + d.b;
        ui.rollAnim = true;
      }
      const own = personal(en);
      if (own && en.kind === 'steal') U.toast(own, en.p === me ? 'good' : 'warn');
      if (en.kind === 'steal' && en.res && en.p !== me && en.from && en.from[me]) U.toast(st.players[en.p].name + ' plays Monopoly on ' + low(en.res) + ' and takes your ' + en.from[me] + '.', 'warn');
      if (en.kind === 'gain' && en.p === me && en.cards && st.cur !== me && st.phase !== 'setup') U.toast('You collect ' + U.listCards(en.cards) + '.', 'good');
      if (en.kind === 'award' && en.p === me) U.toast(en.text, 'good');
      if (en.kind === 'pair' && en.p === me) U.toast('You are player 2 this turn: build and trade with the supply, then end your part.', 'good');
      // a rival's offer you accepted went through (when several accepted, they chose you)
      if (en.kind === 'trade' && en.accepted && en.q === me && en.p !== me) {
        U.toast('You trade with ' + st.players[en.p].name + ': you get ' + U.listCards(en.give) + ' for ' + U.listCards(en.get) + '.', 'good');
      }
    }
    if (!net.on && st.log.length > 900) st.log.splice(0, st.log.length - 600);
    ui.logN = Math.max(ui.logN, lastN(st));
    validateMode();
    if (U.afterChange) U.afterChange(); // the trade dialog looks for the outcome of your offer
    save();
    U.render();
    schedule();
  };

  function validateMode() {
    const st = U.state, me = U.me, m = ui.mode;
    if (!m) return;
    const d = E().decision(st);
    if (d.type !== 'main' || d.player !== me) { ui.mode = null; return; }
    const ok = {
      road: () => afford(st, me, COST.road) && E().roadSpots(st, me).length,
      settlement: () => afford(st, me, COST.settlement) && E().settlementSpots(st, me).length,
      city: () => afford(st, me, COST.city) && E().citySpots(st, me).length,
    }[m.type];
    if (!ok || !ok()) ui.mode = null;
  }

  // ------------------------------------------------------------ bots
  const blocked = () => !!ui.modal && ui.modal.type !== 'trade';
  function pace(d) {
    const base = SPEED[U.settings.speed] == null ? 560 : SPEED[U.settings.speed];
    const k = d.type === 'main' ? 1 : d.type === 'preroll' ? 0.8 : 0.6;
    const settle = ui.pulse && base ? Math.max(0, 1100 - base) : 0;
    return Math.round(base * k + settle);
  }
  U.pace = pace;
  function schedule() {
    clearTimeout(ui.timer);
    if (net.on) { CL.Net.plan(); return; } // online the bots are moved by the server, on our tick
    const st = U.state;
    if (!st || st.phase === 'over' || blocked()) return;
    const d = E().decision(st);
    if (d.player === U.me) return;
    ui.timer = setTimeout(botStep, pace(d));
  }
  U.schedule = schedule;

  // CL.Bots plays the rivals; should it fail, a plain legal move stands in
  const fallbackBox = { rng: 12345 };
  function botAct() {
    const st = U.state, E_ = E();
    const d = E_.decision(st);
    let a = null;
    try {
      a = CL.Bots && CL.Bots.decide ? CL.Bots.decide(st, d.player) : fallbackAction(st, d);
    } catch (err) {
      console.error('bot error', err);
    }
    let r = a ? E_.tryApply(st, a) : { ok: false };
    if (!r.ok) {
      a = fallbackAction(st, d);
      r = E_.tryApply(st, a);
      if (!r.ok) E_.apply(st, d.type === 'main' ? { t: 'end_turn' } : E_.randomAction(st, fallbackBox));
    }
  }
  // stand-in: random legal moves, but it rolls, ends its turn now and then and never pesters you with trades
  function fallbackAction(st, d) {
    if (d.type === 'preroll') return { t: 'roll' };
    if (d.type === 'trade_response') return { t: 'respond', accept: false };
    if (d.type === 'trade_choose') return { t: 'choose_trade', pick: -1 };
    for (let i = 0; i < 6; i++) {
      const a = E().randomAction(st, fallbackBox);
      if (a && a.t === 'offer_trade') continue;
      if (d.type === 'main' && a && a.t !== 'end_turn' && BH.rand(fallbackBox) < 0.25) return { t: 'end_turn' };
      return a;
    }
    return d.type === 'main' ? { t: 'end_turn' } : E().randomAction(st, fallbackBox);
  }
  function botStep() {
    if (net.on) return;
    const st = U.state;
    let n = U.settings.speed === 'instant' ? 60 : 1;
    let did = 0;
    while (n-- > 0) {
      if (st.phase === 'over' || blocked() || E().decision(st).player === U.me) break;
      botAct();
      did++;
    }
    if (did) U.changed();
  }
  // the rivals answer your offer straight away (and choose whom to trade with when several accept theirs)
  U.settleBots = function () {
    if (net.on) return; // the server does the same inside the request
    const st = U.state;
    let n = 0;
    while (st.phase !== 'over' && n++ < 20) {
      const d = E().decision(st);
      if (d.player === U.me || (d.type !== 'trade_response' && d.type !== 'trade_choose')) break;
      botAct();
    }
  };

  // ------------------------------------------------------------ board targets
  let onV = null, onE = null, onH = null;
  function computeTargets(d) {
    const st = U.state, me = U.me, E_ = E();
    const t = { verts: {}, edges: {}, hexes: {} };
    onV = onE = onH = null;
    if (st.phase === 'over' || d.player !== me) return t;
    switch (d.type) {
      case 'setup_building':
        for (const v of E_.setupSpots(st)) t.verts[v] = { text: pipsAt(v), ghost: 'settlement', label: 'Corner worth ' + pipsAt(v) + ' pips' };
        onV = (v) => U.act({ t: 'place_building', v });
        break;
      case 'setup_road':
        for (const e of E_.setupRoadSpots(st)) t.edges[e] = { ghost: true };
        onE = (e) => U.act({ t: 'place_road', e });
        break;
      case 'free_road':
        for (const e of E_.roadSpots(st, me)) t.edges[e] = { ghost: true, label: 'Place a free road here' };
        onE = (e) => U.act({ t: 'place_road', e });
        break;
      case 'move_robber':
        for (const h of E_.robberHexes(st)) {
          const victims = E_.robberVictims(st, me, h).map((q) => st.players[q].name);
          t.hexes[h] = { kind: 'danger', label: 'Move the robber here' + (victims.length ? ' (rob ' + victims.join(' or ') + ')' : '') };
        }
        onH = (h) => U.act({ t: 'move_robber', hex: h });
        break;
      case 'main':
        mainTargets(t);
        break;
    }
    return t;
  }

  function mainTargets(t) {
    const st = U.state, me = U.me, m = ui.mode, E_ = E();
    if (!m) return;
    switch (m.type) {
      case 'road':
        for (const e of E_.roadSpots(st, me)) t.edges[e] = { ghost: true };
        onE = (e) => U.act({ t: 'build_road', e });
        break;
      case 'settlement':
        for (const v of E_.settlementSpots(st, me)) t.verts[v] = { text: pipsAt(v), ghost: 'settlement', label: 'Corner worth ' + pipsAt(v) + ' pips' };
        onV = (v) => U.act({ t: 'build_settlement', v });
        break;
      case 'city':
        for (const v of E_.citySpots(st, me)) t.verts[v] = { over: true, label: 'Upgrade this settlement to a city' };
        onV = (v) => U.act({ t: 'build_city', v });
        break;
    }
  }

  // ------------------------------------------------------------ banner
  const BOT_VERB = {
    setup_building: 'is choosing where to settle', setup_road: 'is placing a road', preroll: 'is about to roll',
    main: 'is taking their turn', discard: 'is discarding', move_robber: 'is moving the robber',
    steal: 'is choosing whom to rob', free_road: 'is building free roads',
    trade_response: 'is weighing an offer', trade_choose: 'is choosing between the answers to their offer',
  };

  /* Who rolled what for the turn order, and the order it gives: "Roll for turn order: You 7, Wren 9,
   * Osric 4, Maud 9; tie-break: Wren 6, Maud 11. Highest goes first: Maud, Wren, You, Osric." */
  U.rollOffHTML = function (st) {
    const rolls = st.startRolls || [];
    if (!rolls.length) return '';
    const rounds = [];
    for (const r of rolls) (rounds[r.round] = rounds[r.round] || []).push(r);
    const parts = rounds.map((list, i) => (i ? 'tie-break: ' : '') + list.map((r) => U.pname(r.p) + ' ' + (r.a + r.b)).join(', '));
    // a game saved before the roll set the whole order: only its first player came from the dice
    if (!st.order || st.order.length !== st.players.length) return 'Roll for first player: ' + parts.join('; ') + '. ' + U.pname(st.first) + ' rolled highest and starts.';
    // the order sits in one span so the row's flex gap does not part the names from their commas
    return 'Roll for turn order: ' + parts.join('; ') + '. <span>Highest goes first: ' + st.order.map((p) => U.pname(p)).join(', ') + '.</span>';
  };

  function rollSummary() {
    const st = U.state, log = st.log;
    let i = log.length - 1;
    while (i >= 0 && log[i].kind !== 'roll') i--;
    if (i < 0 || log[i].p !== U.me || log[i].turn !== st.turn) return '';
    const d = log[i].dice || st.dice;
    if (!d) return '';
    const sum = d.a + d.b;
    if (sum === 7) return 'You rolled a 7: nothing is produced. ';
    for (let j = i + 1; j < log.length; j++) {
      if (log[j].kind === 'gain' && log[j].p === U.me && log[j].cards) return 'You rolled ' + sum + ' and collected ' + U.listCards(log[j].cards) + '. ';
    }
    return 'You rolled ' + sum + ': nothing for you this time. ';
  }

  function bannerHTML(d) {
    const st = U.state, me = U.me, E_ = E();
    if (backdrop()) {
      // rejoining, or in the lobby: the dialog on top does the talking
      return `<div class="banner-row"><div class="banner-text"><strong>Room ${esc(net.code)}</strong>` +
        `<span>${net.view ? 'In the lobby. The game has not started yet.' : 'Rejoining the room.'}</span></div></div>`;
    }
    const who = st.players[d.player];
    const mine = d.player === me;
    const view = net.on ? net.view : null;
    let title = '', detail = '', btns = '';
    if (st.phase === 'over') {
      const w = st.winner != null ? st.winner : d.player;
      title = esc(st.players[w].name) + (w === me ? ' — Oakhaven is yours' : ' wins Oakhaven');
      detail = 'Final score ' + E_.vp(st, w) + ' points after ' + st.turn + ' turns.';
      btns = btn('Final scores', 'show-over') + btn('New game', 'open-new', 'primary');
    } else if (!mine) {
      const seat = view && view.seats[d.player];
      title = esc(who.name) + ' ' + (d.paired && d.type === 'main' ? 'takes the second part of the turn' : BOT_VERB[d.type] || 'is deciding');
      if (st.phase === 'setup') detail = 'Setting up: everyone places a settlement and a road, then a second pair in reverse order.';
      else if (d.paired && d.type === 'main') detail = 'Turn ' + st.turn + ': ' + U.pname(st.cur) + ' was player 1, ' + U.pname(d.player) + ' is player 2. No roll and no trading with players in this part: building, supply trades and one development card.';
      else detail = (st.cur === me ? 'Waiting on them before your turn continues.' : 'Turn ' + st.turn + '. The log on the right shows every move.') + pairLine();
      if (seat && seat.kind === 'human' && seat.online) {
        if (st.cur !== me) detail = (st.phase === 'setup' ? 'Setting up. ' : 'Turn ' + st.turn + '. ') + 'Waiting for ' + esc(who.name) + ' to move.' + (d.paired ? ' They are player 2 this turn.' : pairLine());
      } else if (seat && seat.kind === 'human') {
        // a person who has stopped answering holds up the table: the host can seat a bot
        const host = view.host === view.you;
        title = esc(who.name) + ' is away';
        detail = 'It is their move and they are not connected. ' + (host ? 'You can let a bot play their seat.' : 'The host can let a bot play their seat.');
        if (host) btns = btn('Let a bot take over', 'room-botify', '', `data-seat="${d.player}"`);
      }
    } else {
      switch (d.type) {
        case 'setup_building':
          title = d.round === 2 ? 'Place your second settlement' : 'Place your first settlement';
          detail = (d.round === 2 ? 'This one pays you 1 card for each land hex around it straight away. ' : '') +
            'Click a corner. The number beside each is its pips: how many of the 36 dice rolls pay out there.';
          break;
        case 'setup_road':
          title = 'Now a road beside it';
          detail = 'Click one of the glowing paths that touch the settlement you just placed.';
          break;
        case 'preroll':
          title = 'Your turn';
          detail = 'Roll to see what the island produces.' + (canPlayAny() ? ' You may play a development card (such as a Knight) before rolling.' : '') + pairLine();
          btns = btn('Roll the dice', 'roll', 'primary', 'title="Shortcut: R"');
          break;
        case 'main':
          [title, detail, btns] = mainBanner();
          break;
        case 'discard': title = 'Discard ' + d.count + ' cards'; detail = 'A 7 was rolled and you hold more than 7 cards.'; break;
        case 'move_robber':
          title = 'Move the robber';
          detail = (d.reason === 'knight' ? 'Your Knight sends the robber. ' : 'You rolled a 7. ') +
            'Click a land hex other than the one it is on (the desert is allowed). It stops that hex producing, and you take 1 random card from a player with a building beside it.';
          break;
        case 'steal': title = 'Choose whom to rob'; break;
        case 'free_road':
          title = 'Road Building: place a free road (' + d.count + ' left)';
          detail = 'Click a glowing path. The normal rules for roads apply.';
          btns = btn('Skip', 'skip');
          break;
        case 'trade_response': title = esc(st.players[d.from].name) + ' offers you a trade'; break;
        case 'trade_choose': title = 'Choose an answer to your offer'; break;
      }
    }
    if (st.phase === 'setup' && st.setup && st.setup.i < st.players.length) detail += `<span class="rolloff">${icon('dice', 'sm')} ${U.rollOffHTML(st)}</span>`;
    let hint = '';
    const inDialog = mine && ['discard', 'steal', 'trade_response', 'trade_choose'].includes(d.type);
    if (ui.hint && !inDialog) {
      hint = `<div class="hintbox">${icon('bulb')}<p>${esc(ui.hint.text)}</p>` +
        (ui.hint.action ? btn('Do it', 'hint-do', 'small primary') : '') + btn('Dismiss', 'hint-x', 'small') + `</div>`;
    }
    const c = Art.COLORS[who.color];
    return `<div class="banner-row${mine && st.phase !== 'over' ? ' yours' : ''}"><span class="turn-dot" style="--pc:${c.fill}"></span>` +
      `<div class="banner-text"><strong>${title}</strong>${detail ? `<span>${detail}</span>` : ''}</div>` +
      `<div class="banner-actions">${btns}</div></div>${hint}`;
  }

  // "Player 2 this turn: Name." at a table of five to eight, until player 2's part starts
  function pairLine() {
    const st = U.state;
    const q = U.second();
    if (q < 0 || st.phase === 'setup' || st.phase === 'over' || st.p2 != null) return '';
    return ' Player 2 this turn: ' + U.pname(q) + (q === U.me ? ' (you)' : '') + '.';
  }
  const endLabel = () => (U.iAmSecond() ? 'End my part' : 'End turn');
  function mainBanner() {
    const st = U.state, m = ui.mode;
    const two = U.iAmSecond();
    const end = btn(endLabel(), 'end', 'primary', 'title="Shortcut: E"');
    const done = btn('Done', 'mode-off') + end;
    if (!m) {
      if (two) {
        return ['Your move as player 2', 'You are player 2 this turn: ' + U.pname(st.cur) + ' took the turn proper. No roll and no trading with players. Trade with the supply, build, buy or play one development card (not one you buy now), then end your part.' +
          (st.strictPhases ? (st.flags && st.flags.built ? ' Strict order: you have started building, so supply trades are over.' : ' Strict order: trade with the supply before you build.') : ''), end];
      }
      let what = 'Trade, build, buy or play a development card in any order, then end your turn.';
      if (st.strictPhases) what = st.flags && st.flags.built ? 'Build phase: trading is over for this turn (strict turn order). Build, buy, play a card, then end your turn.' : 'Trade phase: trade first. Once you build or buy, trading ends for this turn (strict turn order).';
      if (st.paired) what += ' Then ' + U.pname(U.second()) + ' takes the second part of the turn.';
      return ['Your move', rollSummary() + what, end];
    }
    switch (m.type) {
      case 'road': return ['Build a road', 'Click a glowing path. A road must join one of your roads, settlements or cities.', done];
      case 'settlement': return ['Build a settlement', 'Click a glowing corner on one of your roads. The number is its pips. No building may stand on a neighbouring corner.', done];
      case 'city': return ['Upgrade to a city', 'Click one of your settlements. A city produces 2 cards instead of 1 and is worth 2 points.', done];
    }
    return ['Your move', '', done];
  }

  // ------------------------------------------------------------ dev card rules for buttons
  // why a card cannot be played right now, or '' if it can
  U.devWhy = function (card) {
    const st = U.state, me = U.me, pl = st.players[me];
    const d = E().decision(st);
    if (card === 'victory_point') return 'Victory point cards are never played: each already counts 1 point for you.';
    const held = (pl.dev || []).filter((c) => c === card).length;
    const fresh = (pl.devNew || []).filter((c) => c === card).length;
    if (!held && fresh) return 'You bought this card this turn. You can play it from your next turn on.';
    if (!held) return 'You do not hold this card.';
    if (st.phase === 'setup') return 'Development cards are played once the game is under way.';
    if (d.player !== me || (d.type !== 'preroll' && d.type !== 'main')) return 'You can play development cards on your own turn, before or after rolling (or in your part as the second player).';
    if (st.flags && st.flags.devPlayed) return 'You have already played a development card this turn. One per turn.';
    if (card === 'road_building') {
      if (E().pieces(st, me).roads <= 0) return 'You have no roads left to place.';
      if (!E().roadSpots(st, me).length) return 'There is nowhere to place a road right now.';
    }
    if (card === 'invention' && RES.every((k) => !st.supply[k])) return 'The supply is empty.';
    return '';
  };
  function canPlayAny() {
    const pl = U.state.players[U.me];
    return (pl.dev || []).some((c) => !U.devWhy(c));
  }

  // ------------------------------------------------------------ side panels
  const PIPFACE = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const TURN = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };
  const pipFace = (n) => {
    let s = '<svg viewBox="0 0 36 36" aria-hidden="true">';
    for (const i of PIPFACE[n]) s += `<circle cx="${9 + (i % 3) * 9}" cy="${9 + Math.floor(i / 3) * 9}" r="3.4" class="pip3"/>`;
    return s + '</svg>';
  };
  function cube(cls, show, label, spin) {
    const t = TURN[show];
    let s = `<div class="die-slot"><div class="die3d ${cls}" style="--rx:${t[0]}deg;--ry:${t[1]}deg;--spin:${spin}deg" role="img" aria-label="${esc(label)}">`;
    for (let k = 1; k <= 6; k++) s += `<div class="face f${k}">${pipFace(k)}</div>`;
    return s + `</div><span class="die-shadow"></span></div>`;
  }

  function trayHTML() {
    const st = U.state;
    const d = st.dice;
    const rolling = !!(ui.rollAnim && d);
    ui.rollAnim = false;
    const a = d ? d.a : 6, b = d ? d.b : 6;
    let cap;
    if (!d) cap = st.phase === 'setup' ? 'The dice wait until everyone has settled.' : st.p2 != null ? 'The second player\'s part has no roll: the dice rest until the next turn.' : 'The dice are waiting for the next roll.';
    else {
      const sum = a + b;
      cap = `<b>${a} + ${b} = ${sum}.</b> ` + (sum === 7 ? 'A seven: nothing is produced, hands over 7 cards are halved and the robber moves.' : 'Every hex showing ' + sum + ' pays the buildings around it.');
    }
    const box = U.boxOf(st);
    const bank = RES.map((k) => `<span class="bk r-${k}${st.supply[k] ? '' : ' out'}" title="${LABEL[k]} left in the supply: ${st.supply[k]} of ${box.res}">${icon(k, 'sm')}${st.supply[k]}</span>`).join('') +
      `<span class="bk" title="Development cards left in the deck: ${(st.devDeck || []).length} of ${box.dev}">${icon('devcard', 'sm')}${(st.devDeck || []).length}</span>`;
    const rolls = st.rolls || [];
    const total = rolls.reduce((x, y) => x + (y || 0), 0);
    let max = 1;
    for (let n = 2; n <= 12; n++) max = Math.max(max, rolls[n] || 0, (total * (6 - Math.abs(7 - n))) / 36);
    let bars = '';
    for (let n = 2; n <= 12; n++) {
      const c = rolls[n] || 0, ways = 6 - Math.abs(7 - n);
      const exp = (total * ways) / 36;
      const pct = Math.round((ways / 36) * 1000) / 10;
      const hot = n === 6 || n === 8;
      bars += `<div class="hbar${d && d.a + d.b === n ? ' now' : ''}${hot ? ' hot' : ''}${n === 7 ? ' seven' : ''}" title="${n}: ${ways} way${ways === 1 ? '' : 's'} in 36 (${pct}%). Rolled ${c} time${c === 1 ? '' : 's'}${total ? '; expected ' + exp.toFixed(1) : ''}">` +
        `<span class="hcount">${c || ''}</span><span class="hcol"><span class="hfill" style="height:${Math.round((c / max) * 34)}px"></span>` +
        (total ? `<span class="hexp" style="bottom:${Math.round((exp / max) * 34)}px"></span>` : '') + `</span>` +
        `<span class="hnum">${n}</span><span class="hodds">${'•'.repeat(n === 7 ? 0 : ways)}${n === 7 ? '×' : ''}</span></div>`;
    }
    const hist = `<div class="hist cl-hist" role="img" aria-label="How often each total has been rolled this game, against the odds">${bars}</div>` +
      `<p class="tnote">${total ? plural(total, 'roll') + ' so far. Bars: rolled; tick: expected from the odds.' : 'Dots under each total: the ways two dice make it (out of 36).'} 7 comes up most (6 in 36) but produces nothing.</p>`;
    return (
      `<div class="panel-head"><h2>Dice tray</h2><span class="muted">${d ? esc(st.players[st.cur].name) + ' rolled' : st.p2 != null ? 'no roll in part 2' : 'no roll yet'}</span></div>` +
      `<div class="felt${rolling ? ' rolling' : ''}${d ? '' : ' idle'}">` +
      cube('red', a, 'First die: ' + a, 0) + cube('yellow', b, 'Second die: ' + b, 40) +
      `<span class="tray-sum${d && a + b === 7 ? ' seven' : ''}" title="Total">${d ? a + b : ''}</span></div>` +
      `<p class="tray-cap">${cap}</p>` +
      `<p class="dlg-label cl-supplylabel">Supply and development deck</p>` +
      `<div class="supply cl-supply" aria-label="Cards left in the supply">${bank}</div>` + hist
    );
  }

  // the two special cards: who holds them and who is closest
  function awardsHTML() {
    const st = U.state;
    const lens = st.roadLen || [];
    const card = (id, name, ic, holder, need, best, unit) => {
      const h = holder != null ? st.players[holder] : null;
      const c = h ? Art.COLORS[h.color].fill : 'transparent';
      return `<div class="award${h ? ' held' : ''}" style="--pc:${c}" id="award-${id}"><span class="award-ic">${icon(ic, 'sm')}</span>` +
        `<div class="award-txt"><strong>${name}</strong>` +
        `<small><span class="award-pts">2 VP</span> · ${h ? U.pname(holder) + ' · ' + best(holder) + ' ' + unit : 'needs ' + need}</small></div></div>`;
    };
    return `<div class="awards">` +
      card('road', 'Longest Route', 'road', st.longestRoute, '5 in a row', (p) => lens[p] || 0, 'roads') +
      card('army', 'Largest Army', 'army', st.largestArmy, '3 knights', (p) => st.players[p].knights || 0, 'knights') + `</div>`;
  }

  // who sits where: you, the host, a bot and its level, or another person and whether they are there
  function seatLabel(p) {
    const view = net.on && !backdrop() ? net.view : null;
    if (!view) return `<span class="plevel">${p.bot ? LEVEL_LABEL[p.bot] || p.bot : 'you'}</span>`;
    const seat = view.seats[p.id];
    let s = '';
    if (p.id === view.you) s = '<span class="plevel">you</span>';
    else if (seat.kind !== 'human') s = `<span class="plevel">${LEVEL_LABEL[seat.level || p.bot || 'medium']} bot${seat.kind === 'open' ? ', open seat' : ''}</span>`;
    else if (seat.online) s = '<span class="pres on" title="Connected"></span>';
    else s = '<span class="pres" title="Not connected"></span><span class="plevel away">away</span>';
    if (p.id === view.host) s += '<span class="plevel host">host</span>';
    return s;
  }

  function standingsHTML(d) {
    const st = U.state, E_ = E();
    let rows = '';
    // listed in turn order, so the row below the player on turn is who plays next
    for (const p of E_.turnOrder(st).map((q) => st.players[q])) {
      const c = Art.COLORS[p.color];
      const vp = U.visibleVP(st, p.id);
      const v = safe(() => E_.vpBreakdown(st, p.id), {});
      const devHeld = (p.dev || []).length + (p.devNew || []).length + (p.vpCards || 0);
      const tags = [];
      if (st.longestRoute === p.id) tags.push('<span class="tag gold" title="Longest Route: 2 points">Longest Route</span>');
      if (st.largestArmy === p.id) tags.push('<span class="tag gold" title="Largest Army: 2 points">Largest Army</span>');
      if (p.id === U.me && p.vpCards && st.phase !== 'over') tags.push(`<span class="tag" title="Your victory point cards: they count for you but the others cannot see them">${p.vpCards} hidden VP</span>`);
      if (st.phase === 'over' && p.vpCards) tags.push(`<span class="tag good" title="Victory point cards, turned face up at the end">${p.vpCards} VP card${p.vpCards === 1 ? '' : 's'}</span>`);
      const parts = [];
      if (v.settlements) parts.push(plural(v.settlements, 'settlement'));
      if (v.cities) parts.push(plural(v.cities / 2, 'city', 'cities'));
      if (v.road) parts.push('road +2');
      if (v.army) parts.push('army +2');
      if ((p.id === U.me || st.phase === 'over') && v.vpCards) parts.push(v.vpCards + ' VP card' + (v.vpCards === 1 ? '' : 's'));
      let mark = '';
      if (st.paired && st.phase !== 'setup' && st.phase !== 'over') {
        if (p.id === st.cur) mark = '<span class="pmark p1" title="Player 1: takes this turn, with the dice and trades with players">1</span>';
        else if (p.id === E_.second(st)) mark = `<span class="pmark p2${st.p2 === p.id ? ' now' : ''}" title="Player 2: ${st.p2 === p.id ? 'taking the second part now' : 'takes the second part after player 1 ends the turn'}: building and supply trades, no roll">2</span>`;
      }
      rows +=
        `<li class="prow${d.player === p.id && st.phase !== 'over' ? ' acting' : ''}${st.cur === p.id && st.phase !== 'setup' ? ' current' : ''}" style="--pc:${c.fill}" data-p="${p.id}"${st.players.length > 4 && parts.length ? ` title="${esc(parts.join(" · "))}"` : ""}>` +
        `<div class="prow-top"><span class="pdot"></span>${mark}<span class="pname">${esc(p.name)}</span>` +
        seatLabel(p) +
        `<span class="pvp" title="${p.id === U.me ? 'Your victory points, counting your hidden victory point cards' : 'Victory points everyone can see (hidden victory point cards are not counted)'}">${vp}<small>/${st.target}</small></span></div>` +
        `<div class="prow-stats">` +
        `<span title="Resource cards in hand">${icon('cards', 'sm')}${handSize(st, p.id)}</span>` +
        `<span title="Development cards held, unplayed (victory point cards included)">${icon('devcard', 'sm')}${devHeld}</span>` +
        `<span title="Knights played (Largest Army needs 3, and more than anyone else)">${icon('army', 'sm')}${p.knights || 0}</span>` +
        `<span title="Longest unbroken road">${icon('road', 'sm')}${(st.roadLen && st.roadLen[p.id]) || 0}</span></div>` +
        (parts.length ? `<div class="vpline">${parts.join(' · ')}</div>` : '') +
        (tags.length ? `<div class="prow-tags">${tags.join('')}</div>` : '') +
        `</li>`;
    }
    return `<div class="panel-head"><h2>Standings</h2><span class="muted">first to ${st.target} on their own turn${st.paired ? ' or part' : ''}</span></div>` + awardsHTML() + `<ul class="prows${st.players.length > 4 ? ' many' : ''}" title="Players are listed in turn order">${rows}</ul>`;
  }

  function logHTML() {
    const st = U.state;
    const names = st.players.map((p) => p.name).sort((a, b) => b.length - a.length);
    const re = new RegExp('\\b(' + names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'g');
    const col = {};
    st.players.forEach((p) => { col[p.name] = Art.COLORS[p.color].fill; });
    let out = '';
    let turn = -1;
    for (const en of st.log.slice(-160)) {
      if (en.turn !== turn && en.turn > 0) { turn = en.turn; out += `<li class="lturn">Turn ${turn}</li>`; }
      const text = (en.secret && en.secret[U.me]) || en.text;
      out += `<li class="l-${en.kind || 'info'}">${esc(text).replace(re, (m) => `<b class="pn" style="--pc:${col[m]}">${m}</b>`)}</li>`;
    }
    return out;
  }

  function handHTML() {
    const st = U.state, me = U.me;
    const h = st.players[me].hand;
    const card = (k) => `<div class="chip r-${k}${h[k] ? '' : ' zero'}${h[k] > 1 ? ' s2' : ''}${h[k] > 3 ? ' s3' : ''}" title="${LABEL[k]}: ${h[k]}">${icon(k)}<b>${h[k]}</b><span>${LABEL[k]}</span></div>`;
    const n = handSize(st, me);
    return (
      `<div class="panel-head"><h2>Your hand</h2><span class="muted${n > 7 ? ' over' : ''}" title="When a 7 is rolled, anyone holding more than 7 cards discards half">${plural(n, 'card')} · safe up to 7</span></div>` +
      `<div class="hand-chips cl-hand">${RES.map(card).join('')}</div>`
    );
  }

  function buildHTML(d) {
    const st = U.state, me = U.me, E_ = E();
    const myMain = d.type === 'main' && d.player === me;
    const box = U.boxOf(st);
    const pc = E_.pieces(st, me);
    const item = (mode, label, ic, cost, spots, left, of, noneMsg, key, pts) => {
      let why = '';
      if (!myMain) why = 'Only during your own turn, after rolling';
      else if (left <= 0) why = mode === 'settlement' ? 'All 5 settlements are on the board: upgrade one to a city to get it back' : 'No pieces left';
      else if (!afford(st, me, cost)) why = 'Needs ' + U.listCards(cost);
      else if (!spots) why = noneMsg;
      const on = ui.mode && ui.mode.type === mode;
      return `<button class="build${on ? ' on' : ''}" data-act="mode" data-mode="${mode}" ${why ? `aria-disabled="true" data-why="${esc(label + ': ' + why.charAt(0).toLowerCase() + why.slice(1))}." title="${esc(why)}"` : `title="Shortcut: ${key}"`}>` +
        `<span class="build-top">${icon(ic)}<strong>${label}</strong><em title="Pieces left">${left}/${of}</em></span>${U.costHTML(cost)}<span class="build-pts">${pts}</span></button>`;
    };
    const L = CL.LIMITS;
    let s = `<div class="panel-head"><h2>Building costs</h2><span class="muted">pieces left on each</span></div><div class="builds">`;
    s += item('road', 'Road', 'road', COST.road, E_.roadSpots(st, me).length, pc.roads, L.roads, 'No open path touches your roads or buildings', 'D', '0 VP');
    s += item('settlement', 'Settlement', 'settlement', COST.settlement, E_.settlementSpots(st, me).length, pc.settlements, L.settlements, 'No legal corner: extend your roads to reach one', 'B', '1 VP');
    s += item('city', 'City', 'city', COST.city, E_.citySpots(st, me).length, pc.cities, L.cities, 'You have no settlement to upgrade', 'C', '2 VP');
    let why = '';
    if (!myMain) why = 'Only during your own turn, after rolling';
    else if (!(st.devDeck || []).length) why = 'The deck is empty';
    else if (!afford(st, me, COST.dev)) why = 'Needs ' + U.listCards(COST.dev);
    s += `<button class="build" data-act="buy-dev" ${why ? `aria-disabled="true" data-why="${esc('Development card: ' + why.charAt(0).toLowerCase() + why.slice(1))}." title="${esc(why)}"` : 'title="Shortcut: V"'}>` +
      `<span class="build-top">${icon('devcard')}<strong>Dev card</strong><em title="Cards left in the deck">${(st.devDeck || []).length}/${box.dev}</em></span>${U.costHTML(COST.dev)}<span class="build-pts">?</span></button>`;
    const canTrade = myMain && safe(() => E_.canTrade(st, me), false);
    const tradeWhy = !myMain ? 'You can trade during your own turn, after rolling.' : 'Trading is over for this turn: with strict turn order you trade before you build.';
    s += `</div><div class="me-actions">` +
      `<button class="btn" data-act="open-trade" ${canTrade ? 'title="Shortcut: T"' : `aria-disabled="true" data-why="${tradeWhy}" title="${tradeWhy}"`}>${icon('swap', 'sm')} Trade</button>` +
      `<button class="btn" data-act="hint" ${d.player === me && st.phase !== 'over' ? 'title="Shortcut: H"' : 'disabled'}>${icon('bulb', 'sm')} Hint</button>` +
      `<button class="btn primary" data-act="end" ${myMain ? '' : 'disabled'}>${endLabel()}</button></div>`;
    return s;
  }

  function devHTML() {
    const st = U.state, me = U.me, pl = st.players[me];
    const count = {};
    for (const c of pl.dev || []) count[c] = (count[c] || 0) + 1;
    const fresh = {};
    for (const c of pl.devNew || []) fresh[c] = (fresh[c] || 0) + 1;
    const total = (pl.dev || []).length + (pl.devNew || []).length + (pl.vpCards || 0);
    const played = (pl.played || []).length;
    let s = `<div class="panel-head"><h2>Development cards</h2><span class="muted">${total ? plural(total, 'card') : 'none yet'} · knights played ${pl.knights || 0}</span></div>`;
    const ids = CL.DEV_IDS.filter((c) => (c === 'victory_point' ? pl.vpCards : count[c] || fresh[c]));
    if (!ids.length) {
      s += `<p class="empty">Buy one for ${U.costHTML(COST.dev)}: a Knight, a hidden Victory Point, Road Building, Invention or Monopoly. You may play one per turn, never on the turn you bought it.</p>`;
    } else {
      s += `<div class="devs">`;
      for (const c of ids) {
        const C = CL.DEV[c];
        const n = c === 'victory_point' ? pl.vpCards : (count[c] || 0) + (fresh[c] || 0);
        const why = U.devWhy(c);
        const newNote = fresh[c] && c !== 'victory_point' ? `<span class="dv-new" title="Bought this turn: playable from your next turn">${fresh[c]} new</span>` : '';
        s += `<div class="dv dv-${c}${c !== 'victory_point' && !why ? ' playable' : ''}${c !== 'victory_point' && !count[c] ? ' unplayable' : ''}"><div class="dv-head">${icon(DEV_ICON[c], 'sm')}<strong>${esc(C.name)}</strong><b>×${n}</b>${newNote}</div>` +
          `<p>${esc(C.text)}</p>` +
          (c === 'victory_point'
            ? `<p class="dv-why">Hidden from the others</p>`
            : btn('Play', 'play-dev', 'small' + (why ? '' : ' primary'), `data-card="${c}"` + (why ? ` aria-disabled="true" data-why="${esc(C.name + ': ' + why)}"` : '')) +
              (why && !/own turn|under way/.test(why) ? `<p class="dv-why">${esc(why)}</p>` : '')) + `</div>`;
      }
      s += `</div>`;
    }
    if (played) {
      const list = {};
      for (const c of pl.played) list[c] = (list[c] || 0) + 1;
      s += `<p class="played">Played: ` + Object.keys(list).map((c) => `<span class="tag">${icon(DEV_ICON[c], 'sm')} ${esc(DEV_NAME(c))}${list[c] > 1 ? ' ×' + list[c] : ''}</span>`).join(' ') + `</p>`;
    }
    return s;
  }

  // what a hinted action points at on the board
  function hintMarks(a) {
    if (!a) return null;
    const m = { verts: [], edges: [], hexes: [] };
    if (a.v != null) m.verts.push(a.v);
    if (a.e != null) m.edges.push(a.e);
    if (a.hex != null) m.hexes.push(a.hex);
    return m;
  }

  // the big island (five or six players) can be zoomed one step further, the huge one (seven or eight) two
  const zoomSteps = () => (U.state && Board.isHuge(U.state) ? [1, 1.6, 2.2, 3, 3.8] : U.state && Board.isBig(U.state) ? [1, 1.6, 2.2, 3] : [1, 1.6, 2.2]);
  // ------------------------------------------------------------ render
  U.render = function () {
    const st = U.state;
    if (!st) return;
    const d = decision();
    const targets = computeTargets(d);
    const boardEl = $('#board');
    const box = Board.viewBox(st);
    boardEl.setAttribute('viewBox', box.str);
    boardEl.style.setProperty('--ar', (box.w / box.h).toFixed(4));
    const zoom = Math.min(ui.zoom, zoomSteps()[zoomSteps().length - 1]);
    boardEl.style.setProperty('--zoom', zoom);
    boardEl.innerHTML = Board.render(st, { targets, fresh: ui.fresh, me: U.me, pulseNum: ui.pulse, marks: ui.hint && hintMarks(ui.hint.action) });
    boardEl.classList.toggle('targeting', !!(onV || onE || onH));
    $('#board-wrap').classList.toggle('zoomed', zoom > 1);
    $('#banner').innerHTML = bannerHTML(d);
    $('#tray').innerHTML = trayHTML();
    $('#standings').innerHTML = standingsHTML(d);
    const logEl = $('#log-list');
    logEl.innerHTML = logHTML();
    logEl.scrollTop = logEl.scrollHeight;
    $('#hand').innerHTML = handHTML();
    $('#build').innerHTML = buildHTML(d);
    $('#devcards').innerHTML = devHTML();
    const sp = $('#sel-speed');
    if (sp && sp.value !== U.settings.speed) sp.value = U.settings.speed;
    const ob = $('#btn-online');
    if (ob) {
      const label = net.on ? 'Room ' + net.code : 'Play online';
      ob.hidden = !U.canOnline();
      if (ob.textContent !== label) ob.textContent = label;
      ob.classList.toggle('on', net.on);
    }
    U.renderModal(d);
  };

  // ------------------------------------------------------------ input
  const ACT = (U.ACT = {
    roll: () => U.act({ t: 'roll' }),
    end: () => { ui.mode = null; U.act({ t: 'end_turn' }); },
    skip: () => U.act({ t: 'skip' }),
    mode(ds) {
      ui.mode = ui.mode && ui.mode.type === ds.mode ? null : { type: ds.mode };
      U.render();
    },
    'mode-off': () => { ui.mode = null; U.render(); },
    'buy-dev': () => {
      const pl0 = U.state.players[U.me];
      const vp0 = pl0.vpCards || 0, n0 = (pl0.devNew || []).length;
      U.act({ t: 'buy_dev' }).then((ok) => {
        if (!ok) return;
        const pl = U.state.players[U.me];
        if ((pl.vpCards || 0) > vp0) {
          U.toast('You drew a Victory Point card: 1 point for you, hidden from the others.', 'good');
        } else if ((pl.devNew || []).length > n0) U.toast('You drew ' + DEV_NAME(pl.devNew[pl.devNew.length - 1]) + '. You can play it from your next turn.', 'good');
      });
    },
    zoom(ds) {
      const steps = zoomSteps();
      const i = Math.max(0, Math.min(steps.length - 1, Math.min(steps.indexOf(ui.zoom) < 0 ? steps.length - 1 : steps.indexOf(ui.zoom), steps.length - 1) + parseInt(ds.z, 10)));
      if (steps[i] === ui.zoom) return;
      const sc = document.querySelector('.board-scroll');
      const cx = sc && ui.zoom > 1 ? (sc.scrollLeft + sc.clientWidth / 2) / sc.scrollWidth : 0.5;
      const cy = sc && ui.zoom > 1 ? (sc.scrollTop + sc.clientHeight / 2) / sc.scrollHeight : 0.5;
      ui.zoom = steps[i];
      U.settings.zoom = ui.zoom;
      save();
      U.render();
      if (sc && ui.zoom > 1) { sc.scrollLeft = cx * sc.scrollWidth - sc.clientWidth / 2; sc.scrollTop = cy * sc.scrollHeight - sc.clientHeight / 2; }
    },
    hint() {
      const st = U.state;
      if (st.phase === 'over' || decision().player !== U.me) return;
      const show = (h) => {
        ui.hint = h ? { text: h.why || h.text || 'This is what the strongest bot would do.', action: h.action || null } : { text: 'No advice is available for this decision.', action: null };
        U.render();
      };
      if (net.on) { CL.Net.hint().then((r) => { if (r) show(r.hint); }); return; } // the server advises on its own copy
      let h = null;
      try { h = CL.Bots && CL.Bots.hint ? CL.Bots.hint(st, U.me) : null; } catch (err) { console.error(err); }
      show(h);
    },
    'hint-x': () => { ui.hint = null; U.render(); },
    'hint-do'() {
      const a = ui.hint && ui.hint.action;
      ui.hint = null;
      ui.mode = null;
      if (a && a.t === 'offer_trade') U.offerTrade(a); // the answers may take a while when a person is asked
      else if (a) U.act(a);
      else U.render();
    },
  });

  function boardClick(el) {
    if (el.dataset.v != null && onV) onV(parseInt(el.dataset.v, 10));
    else if (el.dataset.e != null && onE) onE(parseInt(el.dataset.e, 10));
    else if (el.dataset.h != null && onH) onH(parseInt(el.dataset.h, 10));
  }

  U.init = function () {
    document.addEventListener('click', (ev) => {
      const tg = ev.target.closest('.tgt');
      if (tg) { if (!ui.busy) boardClick(tg); return; }
      const el = ev.target.closest('[data-act]');
      if (!el || el.disabled || ui.busy) return;
      if (el.dataset.why) { U.toast(el.dataset.why, ''); return; } // greyed-out controls explain themselves
      const fn = ACT[el.dataset.act];
      if (fn) fn(el.dataset, el, ev);
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        if (ui.modal && !ui.modal.locked) ACT['close-modal']();
        else if (ui.mode) { ui.mode = null; U.render(); }
      }
      if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.classList && ev.target.classList.contains('tgt')) {
        ev.preventDefault();
        if (!ui.busy) boardClick(ev.target);
        return;
      }
      const tag = ev.target.tagName;
      if (ev.ctrlKey || ev.metaKey || ev.altKey || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || document.querySelector('.dialog')) return;
      const st = U.state;
      if (!st || st.phase === 'over' || ui.busy) return;
      const d = decision();
      if (d.player !== U.me) return;
      const k = ev.key.toLowerCase();
      const press = (sel) => { const b = document.querySelector(sel); if (b) b.click(); };
      if (k === 'r' && d.type === 'preroll') ACT.roll();
      else if (k === 'e' && d.type === 'main') ACT.end();
      else if (k === 't' && d.type === 'main') press('[data-act="open-trade"]');
      else if (k === 'h') ACT.hint();
      else if (d.type === 'main' && { d: 1, b: 1, c: 1, v: 1 }[k]) {
        press(k === 'v' ? '[data-act="buy-dev"]' : `[data-act="mode"][data-mode="${{ d: 'road', b: 'settlement', c: 'city' }[k]}"]`);
      }
    });
    document.addEventListener('change', (ev) => {
      const el = ev.target;
      if (el.id === 'sel-speed') { U.settings.speed = el.value; save(); schedule(); return; }
      if (el.dataset && el.dataset.bind) U.onBind(el);
    });
    document.getElementById('sprite').innerHTML = Art.sprite();
    U.boot();
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
