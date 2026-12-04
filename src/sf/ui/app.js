/* Saltwind Isles — the table: game loop, board targets, banner and side panels. */
(function (root) {
  'use strict';
  const BH = root.BH, SF = root.SF;
  const Art = SF.Art, Board = SF.Board;
  const U = (SF.UI = {});
  const E = () => SF.E; // the engine may load after this file in development builds
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const icon = Art.icon;
  const RES = SF.RES;
  const LABEL = SF.LABEL;
  const COST = SF.COST;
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
    route: null, zoom: 1, busy: false,
  });
  // Online play (see net.js). While `on` is true this browser sits in a room: the server owns the
  // game, U.state is the view it sent and U.me is our seat. `solo` keeps the local game we left.
  const net = (U.net = { on: false, solo: null, view: null, v: -1, code: null });
  U.canOnline = () => !root.BH_NO_ONLINE && !!root.location && root.location.protocol !== 'file:' && !!SF.Net;
  // in a room but not at a live table (rejoining, or in the lobby): what is drawn is only a backdrop
  const backdrop = () => net.on && !(net.view && net.view.state);
  const decision = () => (backdrop() ? { type: 'wait', player: -1 } : E().decision(U.state));
  U.decision = decision;
  U.settings = {
    speed: 'normal', name: 'Player', color: 'crimson', players: 4, levels: ['medium', 'medium', 'medium', 'medium', 'medium', 'medium', 'medium'],
    scenario: 'outer_isles', shuffleTiles: true, shuffleNumbers: true, shufflePorts: true, fair: true, target: 0,
  };
  const SPEED = { relaxed: 1100, normal: 560, fast: 220, instant: 0 };
  U.BOT_NAMES = ['Marina', 'Tobin', 'Greer', 'Pike', 'Isla', 'Jory', 'Kestrel']; // the rivals' names, as the room server seats them
  U.PLAYER_COUNTS = [4, 5, 6, 7, 8]; // 5-6: the extension's bigger charts; 7-8: this site's own bigger charts still
  const LEVEL_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
  U.LEVEL_LABEL = LEVEL_LABEL;
  const DEV_NAME = (c) => (SF.DEV[c] && SF.DEV[c].name) || c;

  // ------------------------------------------------------------ storage
  const SAVE = 'saltwind.save', SETTINGS = 'saltwind.settings';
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
  const playable = (st) => !!(st && st.version === 1 && st.game === 'seafarers' && st.players && st.hexes && st.grid);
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
  const topo = () => SF.topo(U.state.grid);
  U.topo = topo;
  // a rival's hand in an online view is only a count (hand.hidden); sumHand adds it in
  const handSize = (st, p) => E().sumHand(st.players[p].hand);
  U.handSize = handSize;
  const afford = (st, p, cost) => RES.every((k) => (st.players[p].hand[k] || 0) >= (cost[k] || 0));
  U.afford = afford;
  // points a rival can see: their hidden victory point cards are left out
  U.visibleVP = function (st, p) {
    const v = E().vp(st, p);
    return p === U.me ? v : v - (st.players[p].vpCards || 0);
  };
  const pipsAt = (v) => {
    const st = U.state;
    return topo().verts[v].hexes.reduce((n, h) => {
      const hx = st.hexes[h];
      return n + (!hx.hidden && hx.terrain !== 'sea' && hx.num ? BH.PIPS[hx.num] || 0 : 0);
    }, 0);
  };
  U.pipsAt = pipsAt;
  const safe = (fn, dflt) => { try { const r = fn(); return r == null ? dflt : r; } catch (err) { return dflt; } };
  U.safe = safe;
  // islands a settlement at v would pay the island bonus for (after setup)
  function bonusAt(v) {
    const st = U.state, me = U.me, pl = st.players[me];
    if (st.phase === 'setup' || !st.islandBonus) return 0;
    const isl = new Set();
    for (const h of topo().verts[v].hexes) { const i = st.hexes[h].island; if (i != null && i >= 0) isl.add(i); }
    for (const i of isl) if (!(pl.homeIslands || []).includes(i) && !(pl.bonusIslands || []).includes(i)) return st.islandBonus;
    return 0;
  }
  U.bonusAt = bonusAt;

  // ------------------------------------------------------------ game lifecycle
  U.newGameOptions = function (seed) {
    const s = U.settings;
    const colors = Object.keys(Art.COLORS).filter((c) => c !== s.color);
    const players = [{ name: (s.name || 'Player').slice(0, 14), color: s.color, bot: null }];
    const n = U.PLAYER_COUNTS.includes(s.players) ? s.players : 4;
    U.BOT_NAMES.slice(0, n - 1).forEach((name, i) => players.push({ name, color: colors[i], bot: s.levels[i] }));
    const sc = SF.scenario ? SF.scenario(s.scenario) : null;
    return {
      seed, players, scenario: s.scenario, target: s.target || (sc && sc.target) || 13,
      board: { shuffleTiles: s.shuffleTiles, shuffleNumbers: s.shuffleNumbers, shufflePorts: s.shufflePorts, fair: s.fair },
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
      pick: {}, pickKey: '', trade: null, peek: false, overSeen: false, rollAnim: false, route: null,
    });
  }
  U.resetUi = resetUi;

  // settings saved by an older version have three (or five) levels and no player count
  U.fixSettings = function () {
    const s = U.settings;
    if (!U.PLAYER_COUNTS.includes(s.players)) s.players = 4;
    if (!Array.isArray(s.levels)) s.levels = [];
    s.levels = s.levels.slice(0, 7);
    while (s.levels.length < 7) s.levels.push('medium');
    s.levels = s.levels.map((l) => (LEVEL_LABEL[l] ? l : 'medium'));
  };

  U.boot = function () {
    const saved = store.get(SETTINGS);
    if (saved) Object.assign(U.settings, saved);
    U.fixSettings();
    if ([1, 1.6, 2.2].includes(U.settings.zoom)) ui.zoom = U.settings.zoom;
    if (!SF.E || !SF.E.newGame) {
      $('#banner').innerHTML = `<div class="banner-row"><div class="banner-text"><strong>The rules engine is missing</strong><span>This build of Saltwind Isles has no engine yet.</span></div></div>`;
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
      // first visit: deal a chart, then offer the options straight away
      U.newGame();
      ui.modal = { type: 'new', seed: U.state.seed, first: true };
      clearTimeout(ui.timer);
      U.render();
    }
    if (U.canOnline()) SF.Net.boot(); // a stored room or an invite link takes over from here
  };

  // The one way a move is made. Locally the engine applies it at once; online it goes to the
  // server and the answer is the new view. Either way the promise settles after the table has
  // been redrawn, with true if the move went through.
  U.act = function (a) {
    if (ui.busy) return Promise.resolve(false);
    if (net.on) return SF.Net.act(a);
    const r = E().tryApply(U.state, a);
    if (!r.ok) { U.toast(r.error || 'That move is not allowed.', 'err'); U.render(); return Promise.resolve(false); }
    U.settleBots(); // a bot answers a trade offer at once, as the server does online
    U.changed();
    return Promise.resolve(true);
  };

  // while a request is on its way nothing else may be sent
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
    const st = U.state;
    ui.hint = null;
    ui.fresh = { verts: {}, edges: {} };
    ui.pulse = null;
    let from = st.log.length;
    while (from > 0 && st.log[from - 1].n > ui.logN) from--;
    for (const en of st.log.slice(from)) {
      if (en.v != null && (en.kind === 'build' || en.kind === 'bonus')) ui.fresh.verts[en.v] = 1;
      if (en.e != null) ui.fresh.edges[en.e] = 1;
      if (en.to != null && en.kind === 'build' && typeof en.to === 'number' && st.ships[en.to] != null) ui.fresh.edges[en.to] = 1;
      if (en.kind === 'robber') ui.fresh.robber = 1;
      if (en.kind === 'pirate') ui.fresh.pirate = 1;
      if (en.kind === 'roll') {
        const d = en.dice || st.dice;
        if (d) ui.pulse = d.a + d.b;
        ui.rollAnim = true;
      }
      const own = personal(en);
      if (own && en.kind === 'steal' && en.p !== U.me) U.toast(own, 'warn');
      else if (own && en.kind === 'steal' && en.p === U.me) U.toast(own, 'good');
      if (en.kind === 'gain' && en.p === U.me && en.cards && st.cur !== U.me && st.phase !== 'setup') U.toast('You collect ' + U.listCards(en.cards) + '.', 'good');
      if (en.kind === 'discover' && en.p === U.me) U.toast(en.text, 'good');
      if (en.kind === 'bonus' && en.p === U.me) U.toast(en.text, 'good');
    }
    if (!net.on && st.log.length > 900) st.log.splice(0, st.log.length - 600);
    ui.logN = Math.max(ui.logN, lastN(st));
    validateMode();
    if (U.afterChange) U.afterChange(); // the trade dialog looks for the answer to an offer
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
      ship: () => afford(st, me, COST.ship) && E().shipSpots(st, me).length,
      settlement: () => afford(st, me, COST.settlement) && E().settlementSpots(st, me).length,
      city: () => afford(st, me, COST.city) && E().citySpots(st, me).length,
      move: () => !st.shipMoved && E().movableShips(st, me).length && (m.from == null || E().movableShips(st, me).includes(m.from)),
    }[m.type];
    if (!ok || !ok()) ui.mode = null;
  }

  // ------------------------------------------------------------ bots
  const blocked = () => !!ui.modal;
  function pace(d) {
    const base = SPEED[U.settings.speed] == null ? 560 : SPEED[U.settings.speed];
    const k = d.type === 'main' ? 1 : d.type === 'preroll' ? 0.8 : 0.6;
    const settle = ui.pulse && base ? Math.max(0, 1100 - base) : 0;
    return Math.round(base * k + settle);
  }
  U.pace = pace;
  function schedule() {
    clearTimeout(ui.timer);
    if (net.on) { SF.Net.plan(); return; } // online the bots are moved by the server, on our tick
    const st = U.state;
    if (!st || st.phase === 'over' || blocked()) return;
    const d = E().decision(st);
    if (d.player === U.me) return;
    ui.timer = setTimeout(botStep, pace(d));
  }
  U.schedule = schedule;

  // SF.Bots plays the rivals; until it exists a random legal move stands in
  const fallbackBox = { rng: 12345 };
  function botAct() {
    const st = U.state, E_ = E();
    const d = E_.decision(st);
    let a = null;
    try {
      a = SF.Bots && SF.Bots.decide ? SF.Bots.decide(st, d.player) : fallbackAction(st, d);
    } catch (err) {
      console.error('bot error', err);
    }
    let r = a ? E_.tryApply(st, a) : { ok: false };
    if (!r.ok) {
      a = d.type === 'main' ? { t: 'end_turn' } : d.type === 'preroll' ? { t: 'roll' } : E_.randomAction(st, fallbackBox);
      r = E_.tryApply(st, a);
      if (!r.ok) E_.apply(st, E_.randomAction(st, fallbackBox));
    }
  }
  // stand-in bot: random legal moves, but it rolls, ends its turn now and then and never pesters you with trades
  function fallbackAction(st, d) {
    if (d.type === 'preroll') return { t: 'roll' };
    if (d.type === 'trade_response') return { t: 'respond', accept: false };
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
  U.settleBots = function () {
    if (net.on) return;
    const st = U.state;
    let n = 0;
    while (st.phase !== 'over' && n++ < 20) {
      const d = E().decision(st);
      if (d.player === U.me || d.type !== 'trade_response') break;
      botAct();
    }
  };

  // ------------------------------------------------------------ board targets
  let onV = null, onE = null, onH = null;
  // which of road / ship to place when both are possible (setup and Road Building)
  function routeKind(roads, ships) {
    if (!roads.length) return 'ship';
    if (!ships.length) return 'road';
    return ui.route === 'ship' ? 'ship' : 'road';
  }
  U.routeKind = routeKind;
  function routeTargets(t, roads, ships, act) {
    const kind = routeKind(roads, ships);
    const list = kind === 'ship' ? ships : roads;
    for (const e of list) t.edges[e] = { ghost: true, ship: kind === 'ship' };
    onE = (e) => U.act({ t: kind === 'ship' ? 'place_ship' : 'place_road', e });
    if (act) onE = (e) => act(kind, e);
  }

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
      case 'setup_route': {
        const sp = E_.setupRouteSpots(st);
        routeTargets(t, sp.roads || [], sp.ships || []);
        break;
      }
      case 'free_route':
        routeTargets(t, E_.roadSpots(st, me), E_.shipSpots(st, me));
        break;
      case 'move_thief':
        for (const h of E_.robberHexes(st)) t.hexes[h] = { kind: 'danger', label: 'Move the robber here' };
        for (const h of E_.pirateHexes(st)) t.hexes[h] = { kind: 'pirate', label: 'Sail the pirate here' };
        onH = (h) => U.act(Board.isLand(st.hexes[h]) ? { t: 'move_robber', hex: h } : { t: 'move_pirate', hex: h });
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
      case 'ship':
        for (const e of E_.shipSpots(st, me)) t.edges[e] = { ghost: true, ship: true };
        onE = (e) => U.act({ t: 'build_ship', e });
        break;
      case 'settlement':
        for (const v of E_.settlementSpots(st, me)) {
          const b = bonusAt(v);
          t.verts[v] = { text: b ? '+' + b : pipsAt(v), bonus: !!b, ghost: 'settlement', label: b ? 'Settle a new island: ' + b + ' bonus points' : 'Corner worth ' + pipsAt(v) + ' pips' };
        }
        onV = (v) => U.act({ t: 'build_settlement', v });
        break;
      case 'city':
        for (const v of E_.citySpots(st, me)) t.verts[v] = { over: true, label: 'Raise a city here' };
        onV = (v) => U.act({ t: 'build_city', v });
        break;
      case 'move':
        if (m.from == null) {
          for (const e of E_.movableShips(st, me)) t.edges[e] = { kind: 'select', label: 'Move this ship' };
          onE = (e) => { m.from = e; U.render(); };
        } else {
          for (const e of E_.shipMoveTargets(st, me, m.from)) t.edges[e] = { ghost: true, ship: true, label: 'Sail the ship here' };
          for (const e of E_.movableShips(st, me)) if (e !== m.from) t.edges[e] = { kind: 'select', label: 'Pick this ship instead' };
          onE = (e) => {
            if (st.ships[e] === me) { m.from = e; U.render(); return; }
            const from = m.from;
            ui.mode = null;
            U.act({ t: 'move_ship', from, to: e });
          };
        }
        break;
    }
  }

  // ------------------------------------------------------------ banner
  const BOT_VERB = {
    setup_building: 'is choosing where to settle', setup_route: 'is placing a road or ship', preroll: 'is about to roll',
    main: 'is taking their turn', discard: 'is discarding', move_thief: 'is moving the robber or the pirate',
    steal: 'is picking a pocket', gold_pick: 'is panning for gold', free_route: 'is building for free',
    trade_response: 'is weighing an offer',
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

  function routeToggle(roads, ships) {
    if (!roads.length || !ships.length) return '';
    const kind = routeKind(roads, ships);
    return `<span class="seg" role="group" aria-label="Road or ship">` +
      btn(icon('road', 'sm') + ' Road', 'route', kind === 'road' ? 'on small' : 'small', 'data-k="road" aria-pressed="' + (kind === 'road') + '" title="Shortcut: D"') +
      btn(icon('ship', 'sm') + ' Ship', 'route', kind === 'ship' ? 'on small' : 'small', 'data-k="ship" aria-pressed="' + (kind === 'ship') + '" title="Shortcut: S"') + `</span>`;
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
      title = esc(st.players[w].name) + (w === me ? ' — you rule the isles' : ' wins the isles');
      detail = 'Final score ' + E_.vp(st, w) + ' points.';
      btns = btn('Final scores', 'show-over') + btn('New game', 'open-new', 'primary');
    } else if (!mine) {
      const seat = view && view.seats[d.player];
      title = esc(who.name) + ' ' + (d.paired && d.type === 'main' ? 'takes the second part of the turn' : BOT_VERB[d.type] || 'is deciding');
      const waitingOnMe = st.cur === me && st.p2 == null && st.phase !== 'setup';
      detail = waitingOnMe ? 'Waiting on them before your turn continues.' : (st.phase === 'setup' ? 'Setting up. ' : 'Turn ' + st.turn + '. ') + (d.paired ? 'They build and trade with the supply only. ' : '') + 'The log on the right shows every move.';
      if (seat && seat.kind === 'human' && seat.online) {
        if (!waitingOnMe) detail = (st.phase === 'setup' ? 'Setting up. ' : 'Turn ' + st.turn + '. ') + 'Waiting for ' + esc(who.name) + (d.paired ? ' to finish their part.' : ' to move.');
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
          title = d.round === 2 ? 'Found your second settlement' : 'Found your first settlement';
          detail = (d.round === 2 ? 'You start with 1 resource from each hex around this one. ' : '') +
            'Click a corner. The number on each marker is its pips: how many rolls in 36 pay out there.' +
            (scenarioOf(st).setup === 'home' ? ' Opening settlements go on the home island.' : '');
          break;
        case 'setup_route': {
          const sp = E_.setupRouteSpots(st);
          title = 'Now a road or a ship beside it';
          detail = 'Roads run along land; ships sail along the sea. A ship from a coastal settlement is the first step towards other islands.';
          btns = routeToggle(sp.roads || [], sp.ships || []);
          break;
        }
        case 'preroll':
          title = 'Your turn';
          detail = 'Roll to see what the isles produce.' + (canPlayAny() ? ' You may play a development card first.' : '');
          btns = btn('Roll the dice', 'roll', 'primary', 'title="Shortcut: R"');
          break;
        case 'main':
          [title, detail, btns] = mainBanner();
          break;
        case 'discard': title = 'Discard ' + d.count + ' cards'; detail = 'A 7 was rolled and you hold more than 7 cards.'; break;
        case 'move_thief':
          title = 'Move the robber or the pirate';
          detail = 'Click a land hex for the robber (it stops producing) or a sea hex for the pirate (no ships may be built or moved next to it). Then you steal 1 card from a player beside it.';
          break;
        case 'steal': title = 'Choose who to rob'; break;
        case 'gold_pick': title = 'Gold! Choose ' + plural(d.count, 'resource'); detail = 'A gold field pays any resource you like.'; break;
        case 'free_route': {
          const r = E_.roadSpots(st, me), sh = E_.shipSpots(st, me);
          title = 'Road Building: place a free ' + (routeKind(r, sh) === 'ship' ? 'ship' : 'road') + ' (' + d.count + ' left)';
          detail = 'Click a glowing edge. Switch between road and ship with the buttons.';
          btns = routeToggle(r, sh) + btn('Skip', 'skip');
          break;
        }
        case 'trade_response': title = esc(st.players[d.from].name) + ' offers a trade'; break;
      }
    }
    let hint = '';
    const inDialog = mine && ['discard', 'steal', 'gold_pick', 'trade_response'].includes(d.type);
    if (ui.hint && !inDialog) {
      hint = `<div class="hintbox">${icon('bulb')}<p>${esc(ui.hint.text)}</p>` +
        (ui.hint.action ? btn('Do it', 'hint-do', 'small primary') : '') + btn('Dismiss', 'hint-x', 'small') + `</div>`;
    }
    const c = Art.COLORS[who.color];
    return `<div class="banner-row${mine && st.phase !== 'over' ? ' yours' : ''}"><span class="turn-dot" style="--pc:${c.fill}"></span>` +
      `<div class="banner-text"><strong>${title}</strong>${detail ? `<span>${detail}</span>` : ''}</div>` +
      `<div class="banner-actions">${btns}</div></div>${hint}`;
  }

  function mainBanner() {
    const st = U.state, me = U.me, m = ui.mode;
    const p2 = st.p2 != null && st.p2 === me; // our part as the second player
    const endBtn = btn(p2 ? 'End my part' : 'End turn', 'end', 'primary', 'title="Shortcut: E"');
    const done = btn('Done', 'mode-off') + endBtn;
    if (!m) {
      if (p2) return ['Your part of the turn', 'You are the second player this turn: build, buy, trade with the supply, play one development card or move a ship. No dice and no trades with players. Then end your part.', endBtn];
      const second = st.paired ? E().second(st) : -1;
      const tail = second >= 0 ? ' Then ' + esc(st.players[second].name) + ' takes the second part of the turn.' : '';
      return ['Your move', rollSummary() + 'Build, trade, buy or play a development card, move a ship, then end your turn.' + tail, endBtn];
    }
    switch (m.type) {
      case 'road': return ['Build a road', 'Click a glowing edge. Roads go along land and must join your road network or one of your buildings.', done];
      case 'ship': return ['Build a ship', 'Click a glowing sea lane. Ships must join your other ships or one of your coastal buildings.', done];
      case 'settlement': return ['Found a settlement', 'Click a glowing corner. The number is its pips; a "+2" marks a new island worth bonus points.', done];
      case 'city': return ['Raise a city', 'Click one of your settlements. A city produces twice as much.', done];
      case 'move':
        return m.from == null
          ? ['Move a ship', 'Click one of your ships at the open end of a sea route. Ships built this turn, or beside the pirate, stay put.', btn('Cancel', 'mode-off')]
          : ['Move this ship', 'Click a glowing sea lane to sail it there, or another of your ships to pick that one. Once per turn.', btn('Cancel', 'mode-off')];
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
    if (!held && fresh) return 'You bought this card ' + (st.p2 != null ? 'in this part of the turn' : 'this turn') + '. You can play it from your next turn on.';
    if (!held) return 'You do not hold this card.';
    if (st.phase === 'setup') return 'Development cards are played once the game is under way.';
    if (d.player !== me || E().actor(st) !== me || (d.type !== 'preroll' && d.type !== 'main')) return st.paired ? 'You can play development cards on your own turn, before or after rolling, or in your part as second player.' : 'You can play development cards on your own turn, before or after rolling.';
    if (st.flags && st.flags.devPlayed) return 'You have already played a development card this turn. One per turn.';
    if (card === 'road_building') {
      const pc = E().pieces(st, me);
      if (pc.roads + pc.ships <= 0) return 'You have no roads or ships left to place.';
      if (!E().roadSpots(st, me).length && !E().shipSpots(st, me).length) return 'There is nowhere to place a road or ship right now.';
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
    if (!d) cap = 'The dice are waiting for the first roll.';
    else {
      const sum = a + b;
      cap = `<b>${a} + ${b} = ${sum}.</b> ` + (sum === 7 ? 'A seven: nothing is produced, big hands are halved and the robber or the pirate moves.' : 'Every hex showing ' + sum + ' pays the buildings around it.');
    }
    const bank = RES.map((k) => `<span class="bk r-${k}${st.supply[k] ? '' : ' out'}" title="${LABEL[k]} left in the supply: ${st.supply[k]}">${icon(k, 'sm')}${st.supply[k]}</span>`).join('') +
      `<span class="bk" title="Development cards left in the deck: ${(st.devDeck || []).length}">${icon('devcard', 'sm')}${(st.devDeck || []).length}</span>`;
    let hist = '';
    const rolls = st.rolls || [];
    const total = rolls.reduce((x, y) => x + (y || 0), 0);
    if (total > 0) {
      const max = Math.max.apply(null, rolls.slice(2).concat([1]));
      let bars = '';
      for (let n = 2; n <= 12; n++) {
        const c = rolls[n] || 0;
        bars += `<div class="hbar${d && d.a + d.b === n ? ' now' : ''}" title="${n} rolled ${c} time${c === 1 ? '' : 's'}; expected ${(total * (6 - Math.abs(7 - n)) / 36).toFixed(1)}">` +
          `<span class="hcount">${c || ''}</span><span class="hfill" style="height:${Math.round((c / max) * 30)}px"></span><span class="hnum">${n}</span></div>`;
      }
      hist = `<div class="hist" role="img" aria-label="How often each total has been rolled this game">${bars}</div><p class="tnote">${total} rolls so far. Hover a bar to compare with the odds.</p>`;
    }
    return (
      `<div class="panel-head"><h2>Dice tray</h2><span class="muted">${d ? esc(st.players[st.cur].name) + ' rolled' : 'no roll yet'}</span></div>` +
      `<div class="felt${rolling ? ' rolling' : ''}${d ? '' : ' idle'}">` +
      cube('red', a, 'First die: ' + a, 0) + cube('yellow', b, 'Second die: ' + b, 40) +
      `<span class="tray-sum${d && a + b === 7 ? ' seven' : ''}" title="Total">${d ? a + b : ''}</span></div>` +
      `<p class="tray-cap">${cap}</p>` +
      `<div class="supply sf-supply" aria-label="Cards left in the supply">${bank}</div>` + hist
    );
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
    const second = st.paired && st.phase !== 'setup' ? E_.second(st) : -1;
    // seven or eight rows: tighter, with the line of where the points come from moved into the row's tooltip
    const many = st.players.length >= 7;
    for (const p of st.players) {
      const c = Art.COLORS[p.color];
      const vp = U.visibleVP(st, p.id);
      const v = safe(() => E_.vpBreakdown(st, p.id), {});
      const devHeld = (p.dev || []).length + (p.devNew || []).length + (p.vpCards || 0);
      const tags = [];
      if (st.longestRoute === p.id) tags.push('<span class="tag gold" title="Longest Route: 2 points">Longest Route</span>');
      if (st.largestArmy === p.id) tags.push('<span class="tag gold" title="Largest Army: 2 points">Largest Army</span>');
      if ((p.bonusIslands || []).length) tags.push(`<span class="tag good" title="Island bonus: ${st.islandBonus} points for each new island settled">Islands +${(p.bonusIslands || []).length * (st.islandBonus || 0)}</span>`);
      if (p.id === U.me && p.vpCards) tags.push(`<span class="tag" title="Your hidden victory point cards">VP card ×${p.vpCards}</span>`);
      const parts = [];
      if (v.settlements) parts.push(plural(v.settlements, 'settlement'));
      if (v.cities) parts.push(v.cities + ' from cities');
      if (v.islands) parts.push(v.islands + ' islands');
      if (v.army) parts.push(v.army + ' army');
      if (v.route) parts.push(v.route + ' route');
      if (p.id === U.me && v.vpCards) parts.push(v.vpCards + ' cards');
      rows +=
        `<li class="prow${d.player === p.id && st.phase !== 'over' ? ' acting' : ''}${st.cur === p.id && st.phase !== 'setup' ? ' current' : ''}" style="--pc:${c.fill}"${many && parts.length ? ` title="${esc(p.name)}: ${parts.join(', ')}"` : ''}>` +
        `<div class="prow-top"><span class="pdot"></span><span class="pname">${esc(p.name)}</span>` +
        (second >= 0 && p.id === st.cur ? `<span class="pairno one${st.p2 == null ? ' now' : ''}" title="Player 1 this turn: rolls and plays the whole turn">1</span>` : '') +
        (second >= 0 && p.id === second ? `<span class="pairno two${st.p2 != null ? ' now' : ''}" title="Player 2 this turn: after player 1, builds and trades with the supply">2</span>` : '') +
        `${seatLabel(p)}<span class="pvp" title="Victory points${p.id === U.me ? '' : ' you can see (hidden victory point cards are not shown)'}">${vp}<small>/${st.target}</small></span></div>` +
        `<div class="prow-stats">` +
        `<span title="Resource cards in hand">${icon('cards', 'sm')}${handSize(st, p.id)}</span>` +
        `<span title="Development cards held">${icon('devcard', 'sm')}${devHeld}</span>` +
        `<span title="Knights played (Largest Army needs 3, and more than anyone else)">${icon('army', 'sm')}${p.knights || 0}</span>` +
        `<span title="Longest trade route: roads and ships in one unbroken line">${icon('road', 'sm')}${(st.routeLen && st.routeLen[p.id]) || 0}</span>` +
        `<span title="Ships on the water">${icon('ship', 'sm')}${(st.ships || []).filter((x) => x === p.id).length}</span></div>` +
        (parts.length && !many ? `<div class="vpline">${parts.join(' · ')}</div>` : '') +
        (tags.length ? `<div class="prow-tags">${tags.join('')}</div>` : '') +
        `</li>`;
    }
    return `<div class="panel-head"><h2>Standings</h2><span class="muted">first to ${st.target}</span></div><ul class="prows${many ? ' many' : ''}">${rows}</ul>`;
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
      `<div class="panel-head"><h2>Your hand</h2><span class="muted${n > 7 ? ' over' : ''}" title="On a roll of 7, anyone holding more than 7 cards discards half">${plural(n, 'card')} · safe up to 7</span></div>` +
      `<div class="hand-chips sf-hand">${RES.map(card).join('')}</div>`
    );
  }

  function buildHTML(d) {
    const st = U.state, me = U.me, E_ = E();
    const myMain = d.type === 'main' && d.player === me;
    const p2 = myMain && st.p2 === me;
    const pc = E_.pieces(st, me);
    const notNow = st.paired ? 'Only during your own turn after rolling, or in your part as second player' : 'Only during your own turn, after rolling';
    const item = (mode, label, ic, cost, spots, left, noneMsg, key) => {
      let why = '';
      if (!myMain) why = notNow;
      else if (left <= 0) why = 'No pieces left';
      else if (!afford(st, me, cost)) why = 'Needs ' + U.listCards(cost);
      else if (!spots) why = noneMsg;
      const on = ui.mode && ui.mode.type === mode;
      return `<button class="build${on ? ' on' : ''}" data-act="mode" data-mode="${mode}" ${why ? `aria-disabled="true" data-why="${esc(label + ': ' + why.charAt(0).toLowerCase() + why.slice(1))}." title="${esc(why)}"` : `title="Shortcut: ${key}"`}>` +
        `<span class="build-top">${icon(ic)}<strong>${label}</strong><em>${left}</em></span>${U.costHTML(cost)}</button>`;
    };
    let s = `<div class="panel-head"><h2>Building costs</h2><span class="muted">pieces left shown on each</span></div><div class="builds">`;
    s += item('road', 'Road', 'road', COST.road, E_.roadSpots(st, me).length, pc.roads, 'No open edge touches your roads or buildings', 'D');
    s += item('ship', 'Ship', 'ship', COST.ship, E_.shipSpots(st, me).length, pc.ships, 'No open sea lane touches your ships or coastal buildings', 'S');
    s += item('settlement', 'Settlement', 'settlement', COST.settlement, E_.settlementSpots(st, me).length, pc.settlements, 'No legal corner: extend your roads or ships to reach one', 'B');
    s += item('city', 'City', 'city', COST.city, E_.citySpots(st, me).length, pc.cities, 'You have no settlement to raise', 'C');
    // buying a development card is immediate
    let why = '';
    if (!myMain) why = notNow;
    else if (!(st.devDeck || []).length) why = 'The deck is empty';
    else if (!afford(st, me, COST.dev)) why = 'Needs ' + U.listCards(COST.dev);
    s += `<button class="build" data-act="buy-dev" ${why ? `aria-disabled="true" data-why="${esc('Development card: ' + why.charAt(0).toLowerCase() + why.slice(1))}." title="${esc(why)}"` : 'title="Shortcut: V"'}>` +
      `<span class="build-top">${icon('devcard')}<strong>Dev card</strong><em>${(st.devDeck || []).length}</em></span>${U.costHTML(COST.dev)}</button>`;
    // moving a ship
    let mwhy = '';
    const movable = myMain ? safe(() => E_.movableShips(st, me), []) : [];
    if (!myMain) mwhy = notNow;
    else if (st.shipMoved) mwhy = 'You have already moved a ship this turn';
    else if (!movable.length) mwhy = (st.ships || []).some((x) => x === me) ? 'None of your ships can move: only a ship at the open end of a route, not placed this turn and not beside the pirate' : 'You have no ships yet';
    const mon = ui.mode && ui.mode.type === 'move';
    s += `<button class="build${mon ? ' on' : ''}" data-act="mode" data-mode="move" ${mwhy ? `aria-disabled="true" data-why="${esc('Move a ship: ' + mwhy.charAt(0).toLowerCase() + mwhy.slice(1))}." title="${esc(mwhy)}"` : 'title="Shortcut: M"'}>` +
      `<span class="build-top">${icon('move')}<strong>Move ship</strong><em>${st.shipMoved ? 'used' : '1/turn'}</em></span><span class="cost free">free</span></button>`;
    s += `</div><div class="me-actions">` +
      `<button class="btn" data-act="open-trade" ${myMain ? `title="Shortcut: T${p2 ? '. As the second player you trade with the supply only' : ''}"` : 'aria-disabled="true" data-why="You can trade during your own turn, after rolling." title="' + notNow + '"'}>${icon('swap', 'sm')} Trade</button>` +
      `<button class="btn" data-act="hint" ${d.player === me && st.phase !== 'over' ? 'title="Shortcut: H"' : 'disabled'}>${icon('bulb', 'sm')} Hint</button>` +
      `<button class="btn primary" data-act="end" ${myMain ? '' : 'disabled'}>${p2 ? 'End my part' : 'End turn'}</button></div>`;
    return s;
  }

  function devHTML() {
    const st = U.state, me = U.me, pl = st.players[me];
    const count = {};
    for (const c of pl.dev || []) count[c] = (count[c] || 0) + 1;
    const fresh = {};
    for (const c of pl.devNew || []) fresh[c] = (fresh[c] || 0) + 1;
    const total = (pl.dev || []).length + (pl.devNew || []).length + (pl.vpCards || 0);
    let s = `<div class="panel-head"><h2>Development cards</h2><span class="muted">${total ? plural(total, 'card') : 'none yet'} · knights played ${pl.knights || 0}</span></div>`;
    const ids = SF.DEV_IDS.filter((c) => (c === 'victory_point' ? pl.vpCards : count[c] || fresh[c]));
    if (!ids.length) return s + `<p class="empty">Buy one for ${U.costHTML(COST.dev)}: knights, victory points, free roads and ships, an Invention or a Monopoly.</p>`;
    s += `<div class="devs">`;
    for (const c of ids) {
      const C = SF.DEV[c];
      const n = c === 'victory_point' ? pl.vpCards : (count[c] || 0) + (fresh[c] || 0);
      const why = U.devWhy(c);
      const newNote = fresh[c] && c !== 'victory_point' ? `<span class="dv-new">${fresh[c]} new</span>` : '';
      s += `<div class="dv dv-${c}${!why ? ' playable' : ''}"><div class="dv-head">${icon(c === 'knight' ? 'army' : c === 'victory_point' ? 'star' : c === 'road_building' ? 'road' : c === 'monopoly' ? 'swap' : 'cards', 'sm')}<strong>${esc(C.name)}</strong><b>×${n}</b>${newNote}</div>` +
        `<p>${esc(C.text)}</p>` +
        (c === 'victory_point' ? `<p class="dv-why">Counts automatically.</p>` : btn('Play', 'play-dev', 'small' + (why ? '' : ' primary'), `data-card="${c}"` + (why ? ` aria-disabled="true" data-why="${esc(C.name + ': ' + why)}"` : ''))) +
        // the timing reason applies to every card alike, so it is only told on a click
        (why && c !== 'victory_point' && !/own turn|under way/.test(why) ? `<p class="dv-why">${esc(why)}</p>` : '') + `</div>`;
    }
    return s + `</div>`;
  }

  function scenarioOf(st) { return (SF.scenario && SF.scenario(st.scenario)) || { name: st.scenario, setup: 'any' }; }
  U.scenarioOf = scenarioOf;

  // islands that would still pay you their bonus: flagged on the chart once setup is over
  function bonusFlags() {
    const st = U.state, pl = st.players[U.me];
    if (st.phase === 'setup' || !st.islandBonus || !st.islands) return [];
    return st.islands.filter((isl) => !(pl.homeIslands || []).includes(isl.id) && !(pl.bonusIslands || []).includes(isl.id) && isl.hexes.length)
      .map((isl) => ({ island: isl.id, vp: st.islandBonus, text: 'Settle on this island for ' + st.islandBonus + ' bonus points (once per island)' }));
  }

  // what a hinted action points at on the chart
  function hintMarks(a) {
    if (!a) return null;
    const m = { verts: [], edges: [], hexes: [] };
    if (a.v != null) m.verts.push(a.v);
    if (a.e != null) m.edges.push(a.e);
    if (a.hex != null) m.hexes.push(a.hex);
    if (a.t === 'move_ship') { m.edges.push(a.from, a.to); }
    return m;
  }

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
    boardEl.style.setProperty('--zoom', ui.zoom);
    boardEl.innerHTML = Board.render(st, {
      targets, fresh: ui.fresh, me: U.me, pulseNum: ui.pulse, bonus: bonusFlags(),
      selectedEdge: ui.mode && ui.mode.type === 'move' ? ui.mode.from : null,
      marks: ui.hint && hintMarks(ui.hint.action),
    });
    boardEl.classList.toggle('targeting', !!(onV || onE || onH));
    $('#board-wrap').classList.toggle('zoomed', ui.zoom > 1);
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
      if (ui.mode && ui.mode.type === 'move') {
        const list = safe(() => E().movableShips(U.state, U.me), []);
        if (list.length === 1) ui.mode.from = list[0]; // only one ship can go: pick it up straight away
      }
      U.render();
    },
    'mode-off': () => { ui.mode = null; U.render(); },
    route(ds) { ui.route = ds.k; U.render(); },
    'buy-dev': () => {
      const pl0 = U.state.players[U.me];
      const vp0 = pl0.vpCards || 0, n0 = (pl0.devNew || []).length;
      U.act({ t: 'buy_dev' }).then((ok) => {
        if (!ok) return;
        const pl = U.state.players[U.me];
        if ((pl.vpCards || 0) > vp0) U.toast('You drew a Victory Point card: 1 point for you, hidden from the others.', 'good');
        else if ((pl.devNew || []).length > n0) U.toast('You drew ' + DEV_NAME(pl.devNew[pl.devNew.length - 1]) + '. You can play it from your next turn.', 'good');
      });
    },
    zoom(ds) {
      const steps = [1, 1.6, 2.2];
      const i = Math.max(0, Math.min(steps.length - 1, steps.indexOf(ui.zoom) + parseInt(ds.z, 10)));
      if (steps[i] === ui.zoom) return;
      const sc = document.querySelector('.board-scroll');
      // keep the middle of what you were looking at in the middle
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
        ui.hint = h ? { text: h.why || h.text || 'This is what the strongest bot would do.', action: h.action || null } : { text: 'No advice is available for this decision yet.', action: null };
        U.render();
      };
      if (net.on) { SF.Net.hint().then((r) => { if (r) show(r.hint); }); return; } // the server advises on its own copy
      let h = null;
      try { h = SF.Bots && SF.Bots.hint ? SF.Bots.hint(st, U.me) : null; } catch (err) { console.error(err); }
      show(h);
    },
    'hint-x': () => { ui.hint = null; U.render(); },
    'hint-do'() {
      const a = ui.hint && ui.hint.action;
      ui.hint = null;
      ui.mode = null;
      if (a && a.t === 'offer_trade') U.offerTrade(a); // the answer may take a while when a person is asked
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
      if (!el || el.disabled || ui.busy) return; // nothing is sent twice while a request is out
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
      else if (k === 't' && d.type === 'main') ACT['open-trade']();
      else if (k === 'h') ACT.hint();
      else if (d.type === 'main' && { d: 1, s: 1, b: 1, c: 1, m: 1, v: 1 }[k]) {
        press(k === 'v' ? '[data-act="buy-dev"]' : `[data-act="mode"][data-mode="${{ d: 'road', s: 'ship', b: 'settlement', c: 'city', m: 'move' }[k]}"]`);
      } else if ((d.type === 'setup_route' || d.type === 'free_route') && (k === 'd' || k === 's')) { ui.route = k === 's' ? 'ship' : 'road'; U.render(); }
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
