/* Catan — the table: game loop, board targets, banner and side panels. */
(function (root) {
  'use strict';
  const BH = root.BH;
  const E = BH.E, Art = BH.Art, Board = BH.Board;
  const { RES, GOODS, ALL, LABEL, COST, TRACKS, TRACK_IDS, CARDS, TERRAIN } = BH;
  const U = (BH.UI = {});
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const icon = Art.icon;
  const low = (k) => LABEL[k].toLowerCase();
  U.esc = esc;

  // the island of the game on the table (the bigger one in a 5–6 player game, the huge one with 7–8)
  const topoOf = () => BH.topoFor(U.state);
  U.topo = topoOf;

  U.state = null;
  U.me = 0;
  const ui = (U.ui = {
    mode: null, modal: null, hint: null, logN: -1, fresh: { verts: {}, edges: {} }, pulse: null,
    raidSeen: 0, report: null, timer: null, pick: {}, pickKey: '', trade: null, rank: null, peek: false,
    overSeen: false, rolled: 0, busy: false,
  });
  // Online play (see net.js). While `on` is true this browser sits in a room: the server owns the
  // game, U.state is the view it sent and U.me is our seat. `solo` keeps the local game we left.
  const net = (U.net = { on: false, solo: null, view: null, v: -1, code: null });
  U.canOnline = () => !root.BH_NO_ONLINE && !!root.location && root.location.protocol !== 'file:' && !!BH.Net;
  // in a room but not at a live table (rejoining, or in the lobby): what is drawn is only a backdrop
  const backdrop = () => net.on && !(net.view && net.view.state);
  const decision = () => (backdrop() ? { type: 'wait', player: -1 } : E.decision(U.state));
  U.decision = decision;
  U.settings = {
    speed: 'normal', name: 'Player', color: 'crimson', players: 4, levels: ['medium', 'medium', 'medium', 'medium', 'medium', 'medium', 'medium'],
    shuffleTiles: true, shuffleNumbers: true, shufflePorts: true, fair: true, target: 13,
  };
  const SPEED = { relaxed: 1100, normal: 560, fast: 220, instant: 0 };
  // the rivals of a solo game, in the order the room server seats its bots (seat 0 is you)
  const BOT_NAMES = ['Wren', 'Osric', 'Maud', 'Tilda', 'Fenn', 'Gisela', 'Hob'];
  U.BOT_NAMES = BOT_NAMES;
  // how many may sit at the table: 4 (the base box), 5–6 (the 5–6 box), 7–8 (this project's 7–8 box)
  U.PLAYER_COUNTS = [4, 5, 6, 7, 8];
  // settings saved by an older version have fewer levels (three, or five) and maybe no player count
  function cleanSettings(s) {
    s.players = U.PLAYER_COUNTS.includes(s.players) ? s.players : 4;
    const lv = Array.isArray(s.levels) ? s.levels.filter((l) => LEVEL_LABEL[l]) : [];
    while (lv.length < BOT_NAMES.length) lv.push('medium');
    s.levels = lv.slice(0, BOT_NAMES.length);
    return s;
  }
  U.cleanSettings = cleanSettings;
  // the line under the player count, in the New game dialog and the lobby
  U.countNote = function (n) {
    if (BH.isHuge(n)) return 'Seven or eight players deal the huge island (44 hexes) and a bigger supply again: this game\'s own set-up, as no 7–8 extension is published. Each turn a second player, four seats on, gets an action phase of their own: build and trade with the supply, but no roll and no trading with players.';
    if (BH.isBig(n)) return 'Five or six players deal the bigger island and a bigger supply. Each turn a second player gets an action phase of their own: build and trade with the supply, but no roll and no trading with players.';
    return 'Four players on the standard island. Choose 5 or 6 for the bigger island and the paired players turn, 7 or 8 for the huge island.';
  };
  const LEVEL_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

  // ------------------------------------------------------------ storage
  const SAVE = 'brackenhold.save', SETTINGS = 'brackenhold.settings';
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
  const playable = (st) => !!(st && st.version === 1 && st.players && st.hexes);
  U.playable = playable;

  // ------------------------------------------------------------ game lifecycle
  U.newGame = function (seed) {
    const s = cleanSettings(U.settings);
    const colors = Object.keys(Art.COLORS).filter((c) => c !== s.color);
    const players = [{ name: (s.name || 'Player').slice(0, 14), color: s.color, bot: null }];
    BOT_NAMES.slice(0, s.players - 1).forEach((n, i) => players.push({ name: n, color: colors[i], bot: s.levels[i] }));
    U.state = E.newGame({
      seed, players, target: s.target,
      board: { shuffleTiles: s.shuffleTiles, shuffleNumbers: s.shuffleNumbers, shufflePorts: s.shufflePorts, fair: s.fair },
    });
    U.me = 0;
    resetUi();
    save();
    U.render();
    schedule();
  };

  // log entries are told apart by their sequence number: an online log arrives trimmed
  const lastN = (st) => (st && st.log && st.log.length ? st.log[st.log.length - 1].n : st ? (st.seq || 0) - 1 : -1);
  function resetUi() {
    clearTimeout(ui.timer);
    const st = U.state;
    Object.assign(ui, {
      mode: null, modal: null, hint: null, logN: lastN(st), fresh: { verts: {}, edges: {} }, pulse: null,
      raidSeen: st && st.lastRaid ? st.lastRaid.n : 0, report: null, pick: {}, pickKey: '', trade: null, rank: null, peek: false,
      overSeen: false, rolled: 0,
    });
  }
  U.resetUi = resetUi;

  U.boot = function (data) {
    const saved = store.get(SETTINGS);
    if (saved) Object.assign(U.settings, saved);
    cleanSettings(U.settings);
    const st = (data && data.state) || store.get(SAVE);
    if (playable(st)) {
      if (E.migrate(st)) store.set(SAVE, st);
      U.state = st;
      if (!st.log) st.log = [];
      U.me = 0;
      resetUi();
      U.render();
      schedule();
    } else {
      // first visit: deal an island, then offer the options straight away
      U.newGame();
      ui.modal = { type: 'new', seed: U.state.seed, first: true };
      clearTimeout(ui.timer);
      U.render();
    }
    if (U.canOnline()) BH.Net.boot(); // a stored room or an invite link takes over from here
  };

  // The one way a move is made. Locally the engine applies it at once; online it goes to the
  // server and the answer is the new view. Either way the promise settles after the table has
  // been redrawn, with true if the move went through.
  U.act = function (a) {
    if (ui.busy) return Promise.resolve(false);
    if (net.on) return BH.Net.act(a);
    const r = E.tryApply(U.state, a);
    if (!r.ok) { U.toast(r.error, 'err'); U.render(); return Promise.resolve(false); }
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
    const news = st.log.slice(from);
    for (const en of news) {
      if (en.v != null && (en.kind === 'build' || en.kind === 'knight' || en.kind === 'award')) ui.fresh.verts[en.v] = 1;
      if (en.e != null && st.roads[en.e] != null) ui.fresh.edges[en.e] = 1;
      if (en.kind === 'roll') { ui.pulse = en.dice.a + en.dice.b; ui.rolled = en.n; ui.rollAnim = true; }
      const own = personal(en);
      if (own && en.kind === 'steal' && en.p !== U.me) U.toast(own, 'warn');
      if (own && en.kind === 'card' && en.p === U.me) U.toast(own, 'good');
      if (en.kind === 'pair' && en.p === U.me && !net.on) U.toast('Your part as player 2 begins: build and trade with the supply. No roll.', 'good');
      if (en.kind === 'gain' && en.p === U.me && en.cards && st.cur !== U.me && st.phase !== 'setup') U.toast('You collect ' + E.listCards(en.cards) + '.', 'good');
    }
    if (!net.on && st.log.length > 900) st.log.splice(0, st.log.length - 600);
    ui.logN = Math.max(ui.logN, lastN(st));
    if (st.lastRaid && st.lastRaid.n > ui.raidSeen) {
      ui.raidSeen = st.lastRaid.n;
      ui.report = st.lastRaid;
    }
    validateMode();
    if (U.afterChange) U.afterChange(); // the trade dialog looks for the answer to an offer
    save();
    U.render();
    schedule();
  };

  function validateMode() {
    const st = U.state;
    const d = E.decision(st);
    const m = ui.mode;
    if (!m) return;
    if (d.type !== 'main' || d.player !== U.me) { ui.mode = null; return; }
    const me = U.me;
    const ok = {
      road: () => E.canAfford(st, me, COST.road) && E.roadSpots(st, me).length,
      settlement: () => E.canAfford(st, me, COST.settlement) && E.settlementSpots(st, me).length,
      city: () => E.canAfford(st, me, COST.city) && E.citySpots(st, me).length,
      wall: () => E.canAfford(st, me, COST.wall) && E.wallSpots(st, me).length,
      recruit: () => E.canAfford(st, me, COST.recruit) && E.recruitSpots(st, me).length,
      knight: () => st.knights[m.v] && st.knights[m.v].p === me,
      card: () => st.players[me].cards.includes(m.card) && E.playOptions(st, me, m.card).length,
    }[m.type];
    if (!ok || !ok()) ui.mode = null;
  }

  // ------------------------------------------------------------ bots
  const blocked = () => !!(ui.report || ui.modal);
  // how long a bot takes over one move, from the Rival pace setting; a fresh roll gets time to land
  function pace(d) {
    const base = SPEED[U.settings.speed] == null ? 650 : SPEED[U.settings.speed];
    const k = d.type === 'main' ? 1 : d.type === 'preroll' ? 0.8 : 0.6;
    const settle = ui.pulse && base ? Math.max(0, 1100 - base) : 0;
    return Math.round(base * k + settle);
  }
  U.pace = pace;
  function schedule() {
    clearTimeout(ui.timer);
    if (net.on) { BH.Net.plan(); return; } // online the bots are moved by the server, on our tick
    const st = U.state;
    if (!st || st.phase === 'over' || blocked()) return;
    const d = E.decision(st);
    if (d.player === U.me) return;
    ui.timer = setTimeout(botStep, pace(d));
  }
  U.schedule = schedule;

  const fallbackBox = { rng: 12345 };
  function botAct() {
    const st = U.state;
    let a = null;
    try {
      a = BH.Bot ? BH.Bot.choose(st) : E.randomAction(st, fallbackBox);
    } catch (err) {
      console.error('bot error', err);
    }
    let r = a ? E.tryApply(st, a) : { ok: false };
    if (!r.ok) {
      const d = E.decision(st);
      a = d.type === 'main' ? { t: 'end_turn' } : d.type === 'preroll' ? { t: 'roll' } : E.randomAction(st, fallbackBox);
      r = E.tryApply(st, a);
      if (!r.ok) E.apply(st, E.randomAction(st, fallbackBox));
    }
  }
  function botStep() {
    if (net.on) return;
    const st = U.state;
    let n = U.settings.speed === 'instant' ? 60 : 1;
    let did = 0;
    while (n-- > 0) {
      if (st.phase === 'over' || blocked() || E.decision(st).player === U.me) break;
      botAct();
      did++;
      if (st.lastRaid && st.lastRaid.n > ui.raidSeen) break;
    }
    if (did) U.changed();
  }
  // settle instant replies (trade answers) from bots without waiting for the paced loop
  U.settleBots = function () {
    if (net.on) return;
    const st = U.state;
    let n = 0;
    while (st.phase !== 'over' && n++ < 20) {
      const d = E.decision(st);
      if (d.player === U.me || d.type !== 'trade_response') break;
      botAct();
    }
  };

  // ------------------------------------------------------------ helpers shared with dialogs
  const pipsAt = (v) => topoOf().verts[v].hexes.reduce((n, h) => n + (BH.PIPS[U.state.hexes[h].num] || 0), 0);
  U.pipsAt = pipsAt;
  U.costHTML = function (cost) {
    let s = '';
    for (const k of ALL) for (let i = 0; i < (cost[k] || 0); i++) s += icon(k, 'sm');
    return `<span class="cost">${s}</span>`;
  };
  U.pname = function (p, plain) {
    const pl = U.state.players[p];
    if (plain) return esc(pl.name);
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

  // ------------------------------------------------------------ board targets
  let onV = null, onE = null, onH = null;
  function computeTargets(d) {
    const st = U.state, me = U.me;
    const t = { verts: {}, edges: {}, hexes: {} };
    onV = onE = onH = null;
    if (st.phase === 'over' || ui.report || d.player !== me) return t;
    const setV = (list, extra) => { for (const v of list) t.verts[v] = Object.assign({}, extra, t.verts[v] && extra && extra.keep ? t.verts[v] : null); };
    switch (d.type) {
      case 'setup_building':
        for (const v of E.setupSpots(st)) t.verts[v] = { text: pipsAt(v), ghost: d.kind, label: 'Intersection worth ' + pipsAt(v) + ' pips' };
        onV = (v) => U.act({ t: 'place_building', v });
        break;
      case 'setup_road':
        for (const e of topoOf().verts[d.v].edges) if (st.roads[e] == null) t.edges[e] = { ghost: true };
        onE = (e) => U.act({ t: 'place_road', e });
        break;
      case 'move_robber':
        for (const h of topoOf().hexes) if (h.id !== st.robber) t.hexes[h.id] = { kind: 'danger', label: 'Send the robber here' };
        onH = (h) => U.act({ t: 'move_robber', hex: h });
        break;
      case 'raze_choice':
        setV(d.options, { kind: 'danger', over: true, label: 'Let the barbarians pillage this city' });
        onV = (v) => U.act({ t: 'raze', v });
        break;
      case 'relocate_knight':
        setV(d.options, { label: 'Retreat here' });
        onV = (v) => U.act({ t: 'relocate', v });
        break;
      case 'place_hall':
        setV(d.options, { over: true, kind: 'gold', label: 'Raise the Metropolis here' });
        onV = (v) => U.act({ t: 'place_hall', v });
        break;
      case 'free_road':
        for (const e of E.roadSpots(st, me)) t.edges[e] = { ghost: true };
        onE = (e) => U.act({ t: 'place_road', e });
        break;
      case 'treason_remove':
        setV(d.options, { kind: 'danger', over: true, label: 'Remove this knight' });
        onV = (v) => U.act({ t: 'remove_knight', v });
        break;
      case 'treason_place': {
        const spots = new Set(E.actions(st).filter((a) => a.t === 'post_knight').map((a) => a.v));
        setV(spots, { label: 'Place a knight here', ghost: 'knight' });
        const rank = d.ranks.includes(ui.rank) ? ui.rank : Math.max.apply(null, d.ranks);
        onV = (v) => U.act({ t: 'post_knight', v, rank });
        break;
      }
      case 'main':
        mainTargets(t);
        break;
    }
    return t;
  }

  function mainTargets(t) {
    const st = U.state, me = U.me, m = ui.mode;
    const after = () => {};
    if (!m) {
      for (const v of E.myKnights(st, me)) t.verts[v] = { kind: 'select', over: true, label: 'Take a knight action' };
      onV = (v) => { ui.mode = { type: 'knight', v }; U.render(); };
      return;
    }
    switch (m.type) {
      case 'road':
        for (const e of E.roadSpots(st, me)) t.edges[e] = { ghost: true };
        onE = (e) => U.act({ t: 'build_road', e });
        break;
      case 'settlement':
        for (const v of E.settlementSpots(st, me)) t.verts[v] = { text: pipsAt(v), ghost: 'settlement' };
        onV = (v) => U.act({ t: 'build_settlement', v });
        break;
      case 'city':
        for (const v of E.citySpots(st, me)) t.verts[v] = { over: true };
        onV = (v) => U.act({ t: 'build_city', v });
        break;
      case 'wall':
        for (const v of E.wallSpots(st, me)) t.verts[v] = { over: true };
        onV = (v) => U.act({ t: 'build_wall', v });
        break;
      case 'recruit':
        for (const v of E.recruitSpots(st, me)) t.verts[v] = { ghost: 'knight' };
        onV = (v) => U.act({ t: 'recruit', v });
        break;
      case 'knight': {
        const moves = E.knightMoves(st, me, m.v), disp = E.knightDisplacements(st, me, m.v);
        for (const v of moves) t.verts[v] = { label: 'Move here', ghost: 'knight' };
        for (const v of disp) t.verts[v] = { kind: 'danger', over: true, label: 'Displace this knight' };
        for (const v of E.myKnights(st, me)) if (v !== m.v) t.verts[v] = { kind: 'select', over: true, label: 'Select this knight' };
        onV = (v) => {
          if (moves.includes(v)) {
            // keep the knight selected where it now stands
            U.act({ t: 'knight_move', from: m.v, to: v }).then((ok) => {
              const g = U.state.knights[v], d = decision();
              if (ok && g && g.p === U.me && d.type === 'main' && d.player === U.me) { ui.mode = { type: 'knight', v }; U.render(); }
            });
          }
          else if (disp.includes(v)) { U.act({ t: 'knight_displace', from: m.v, to: v }); }
          else { ui.mode = { type: 'knight', v }; U.render(); }
        };
        break;
      }
      case 'card': {
        const opts = E.playOptions(st, me, m.card);
        const play = (params) => { const c = m.card; ui.mode = null; U.act(Object.assign({ t: 'play', card: c }, params)); };
        if (m.key === 'v') {
          const over = m.card !== 'intrigue' || true;
          for (const o of opts) t.verts[o.v] = { over, kind: m.card === 'intrigue' ? 'danger' : '' };
          onV = (v) => play({ v });
        } else if (m.key === 'e') {
          for (const o of opts) t.edges[o.e] = { kind: 'danger' };
          onE = (e) => play({ e });
        } else if (m.key === 'hex') {
          for (const o of opts) t.hexes[o.hex] = { kind: m.card === 'taxation' ? 'danger' : '' };
          onH = (h) => play({ hex: h });
        } else if (m.key === 'pair') {
          if (m.first == null) {
            for (const o of opts) { t.hexes[o.a] = {}; t.hexes[o.b] = {}; }
            onH = (h) => { m.first = h; U.render(); };
          } else {
            for (const o of opts) {
              if (o.a === m.first) t.hexes[o.b] = {};
              if (o.b === m.first) t.hexes[o.a] = {};
            }
            onH = (h) => play({ a: Math.min(m.first, h), b: Math.max(m.first, h) });
          }
        } else if (m.key === 'knights') {
          const can = (list) => opts.some((o) => o.knights.length === list.length && list.every((v) => o.knights.includes(v)));
          for (const v of E.myKnights(st, me)) {
            if (m.picked.includes(v)) t.verts[v] = { kind: 'gold', over: true, label: 'Chosen for promotion: click to undo' };
            else if (can(m.picked.concat([v]))) t.verts[v] = { over: true, label: 'Promote this knight' };
          }
          onV = (v) => {
            const i = m.picked.indexOf(v);
            if (i >= 0) m.picked.splice(i, 1); else m.picked.push(v);
            U.render();
          };
        }
        break;
      }
    }
    after();
  }

  // start playing a progress card from the hand: either fire it or enter a targeting step
  U.startCard = function (card) {
    const st = U.state, me = U.me;
    const opts = E.playOptions(st, me, card);
    if (!opts.length) { U.toast(CARDS[card].name + ' has nothing to act on right now.', 'err'); return; }
    const keys = Object.keys(opts[0]);
    ui.modal = null;
    if (!keys.length) { U.act({ t: 'play', card }); return; }
    if (keys.includes('dice')) ui.modal = { type: 'choose', card, key: 'dice', a: 3, b: 3 };
    else if (keys.includes('res')) ui.modal = { type: 'choose', card, key: 'res', options: opts.map((o) => o.res) };
    else if (keys.includes('target')) ui.modal = { type: 'choose', card, key: 'target', options: opts.map((o) => o.target) };
    else if (keys.includes('track')) ui.modal = { type: 'choose', card, key: 'track', options: opts.map((o) => o.track) };
    else if (keys.includes('a')) ui.mode = { type: 'card', card, key: 'pair', first: null };
    else if (keys.includes('knights')) ui.mode = { type: 'card', card, key: 'knights', picked: [] };
    else ui.mode = { type: 'card', card, key: keys[0] };
    U.render();
  };

  // ------------------------------------------------------------ banner
  const BOT_VERB = {
    setup_building: 'is choosing where to settle', setup_road: 'is placing a road', preroll: 'is about to roll',
    main: 'is taking their turn', discard: 'is discarding', move_robber: 'is moving the robber', steal: 'is picking a pocket',
    trade_response: 'is weighing an offer', raze_choice: 'is choosing which city falls',
  };
  const btn = (label, act, cls, attrs) => `<button class="btn ${cls || ''}" data-act="${act}" ${attrs || ''}>${label}</button>`;
  U.btn = btn;

  function bannerHTML(d) {
    const st = U.state, me = U.me;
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
      title = esc(who.name) + ' wins the island';
      detail = 'Final score ' + E.vp(st, d.player) + ' points.';
      btns = btn('Final scores', 'show-over') + btn('New game', 'open-new', 'primary');
    } else if (!mine) {
      const seat = view && view.seats[d.player];
      title = esc(who.name) + ' ' + (d.paired && d.type === 'main' ? 'takes their action phase as player 2' : BOT_VERB[d.type] || 'is deciding');
      detail = st.cur === me && !d.paired ? 'Waiting on them before your turn continues.' : 'Turn ' + st.turn + '. The log on the right shows every move.';
      if (d.paired) detail = 'Player 2 builds and trades with the supply: no roll, no trading with players. ' + (st.cur === me ? 'Your next turn follows.' : 'Turn ' + st.turn + '.');
      if (seat && seat.kind === 'human' && seat.online) {
        if (st.cur !== me || d.paired) detail = (st.phase === 'setup' ? 'Setting up. ' : 'Turn ' + st.turn + (d.paired ? ', player 2. ' : '. ')) + 'Waiting for ' + esc(who.name) + ' to move.';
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
          title = d.kind === 'settlement' ? 'Found your first settlement' : 'Found your city';
          detail = d.kind === 'settlement'
            ? 'Click an intersection. The number on each marker is its pips: how many rolls in 36 pay out there.'
            : 'Cities earn double, and beside forest, pasture or mountains they also make commodities. You start with one resource from each hex adjacent to it.';
          break;
        case 'setup_road':
          title = 'Lay a road from it';
          detail = 'Roads lead you to the next building site. Point it at where you want to grow.';
          break;
        case 'preroll':
          title = 'Your turn';
          detail = 'Roll to see what the island produces.';
          btns = btn('Roll the dice', 'roll', 'primary', 'title="Shortcut: R"');
          if (st.players[me].cards.includes('alchemy')) btns = btn('Play Alchemy', 'card', '', 'data-card="alchemy"') + btns;
          break;
        case 'main':
          [title, detail, btns] = mainBanner();
          break;
        case 'discard': title = 'Discard ' + d.count + ' cards'; detail = d.reason === 'sabotage' ? 'Sabotage takes half your hand.' : 'A 7 was rolled and you hold more than ' + E.discardLimit(st, me) + ' cards.'; break;
        case 'move_robber': title = 'Move the robber'; detail = 'Pick a hex. It produces nothing while the robber sits there, and you steal 1 random card from a player who has a building on it.'; break;
        case 'steal': title = 'Choose who to rob'; break;
        case 'pick_resource': title = 'The Aqueduct pays out'; detail = 'You received no production, so take 1 resource of your choice.'; break;
        case 'raze_choice': title = 'The barbarians pillage one of your cities'; detail = 'Choose which city is reduced to a settlement.'; break;
        case 'deck_choice': title = 'Draw a progress card'; detail = 'You tied for the highest contribution. Choose a deck.'; break;
        case 'discard_progress': title = 'Too many progress cards'; detail = 'You may hold 4. Choose ' + d.count + ' to discard.'; break;
        case 'relocate_knight': title = 'Your knight was displaced'; detail = 'Move it to an empty intersection on your continuous routes.'; break;
        case 'place_hall': title = 'Raise the Metropolis of ' + TRACKS[d.track].name; detail = 'Choose which city houses it. That city can never be pillaged.'; break;
        case 'trade_response': title = esc(st.players[d.from].name) + ' offers a trade'; break;
        case 'free_road': title = 'Lay a free road' + (d.count > 1 ? ' (' + d.count + ' left)' : ''); btns = btn('Skip', 'skip'); break;
        case 'espionage_pick': title = 'Look at their progress cards'; break;
        case 'audit_pick': title = 'Guild Dues: take ' + d.count + ' cards'; break;
        case 'give_cards': title = 'Hand over ' + d.count + ' cards'; break;
        case 'fair_offer': title = 'Commercial Harbor'; break;
        case 'fair_return': title = 'Commercial Harbor'; break;
        case 'treason_remove': title = 'Remove one of your knights'; detail = 'Choose which knight to take off the board.'; break;
        case 'treason_place': {
          title = 'Place your knight';
          detail = 'Choose an empty intersection connected to one of your roads.';
          const cur = d.ranks.includes(ui.rank) ? ui.rank : Math.max.apply(null, d.ranks);
          if (d.ranks.length > 1) btns += d.ranks.map((r) => btn(BH.RANK[r], 'rank', r === cur ? 'on' : '', `data-rank="${r}"`)).join('');
          btns += btn('Skip', 'skip');
          break;
        }
      }
    }
    let hint = '';
    const inDialog = mine && ['discard', 'give_cards', 'audit_pick', 'steal', 'pick_resource', 'deck_choice', 'discard_progress', 'trade_response', 'espionage_pick', 'fair_offer', 'fair_return'].includes(d.type);
    if (ui.hint && !inDialog) {
      hint = `<div class="hintbox">${icon('bulb')}<p>${esc(ui.hint.text)}</p>` +
        (ui.hint.action ? btn('Do it', 'hint-do', 'small primary') : '') + btn('Dismiss', 'hint-x', 'small') + `</div>`;
    }
    const c = Art.COLORS[who.color];
    const mark = st.paired && st.phase !== 'over' && st.phase !== 'setup' ? (d.player === st.p2 ? '2' : d.player === st.cur ? '1' : '') : '';
    return `<div class="banner-row${mine && st.phase !== 'over' ? ' yours' : ''}"><span class="turn-dot" style="--pc:${c.fill}">${mark ? `<i class="seatno" title="${mark === '2' ? 'Player 2 this turn' : 'Player 1 this turn'}">${mark}</i>` : ''}</span>` +
      `<div class="banner-text"><strong>${title}</strong>${detail ? `<span>${detail}</span>` : ''}</div>` +
      `<div class="banner-actions">${btns}</div></div>${hint}`;
  }

  // "You rolled 8 and collected 1 ore." for the banner, read back from the log
  function rollSummary() {
    const st = U.state, log = st.log;
    let i = log.length - 1;
    while (i >= 0 && log[i].kind !== 'roll') i--;
    if (i < 0 || log[i].p !== U.me || log[i].turn !== st.turn) return '';
    const sum = log[i].dice.a + log[i].dice.b;
    if (sum === 7) return 'You rolled a 7: nothing is produced. ';
    for (let j = i + 1; j < log.length; j++) {
      if (log[j].kind === 'gain' && log[j].p === U.me && log[j].cards) return 'You rolled ' + sum + ' and collected ' + E.listCards(log[j].cards) + '. ';
    }
    return 'You rolled ' + sum + ': nothing for you this time. ';
  }

  function mainBanner() {
    const st = U.state, me = U.me, m = ui.mode;
    const done = btn('Done', 'mode-off');
    if (!m && st.p2 === me) {
      return ['Your part as player 2', 'No roll and no trading with players. Build, trade with the supply, recruit and use knights, improve cities and play progress cards. End your part when you are done.', btn('End my part', 'end', 'primary', 'title="Shortcut: E"')];
    }
    if (!m) {
      return ['Your move', rollSummary() + 'Build, trade, play progress cards, or click one of your knights to take a knight action.', btn('End turn', 'end', 'primary', 'title="Shortcut: E"')];
    }
    switch (m.type) {
      case 'road': return ['Lay a road', 'Click a glowing lane. Roads must connect to your own network.', done];
      case 'settlement': return ['Found a settlement', 'Click a glowing intersection. The number is the spot\'s pips.', done];
      case 'city': return ['Raise a city', 'Click one of your settlements.', done];
      case 'wall': return ['Raise a city wall', 'Click one of your cities. Each city wall lets you hold 2 more cards when a 7 is rolled.', done];
      case 'recruit': return ['Recruit a basic knight', 'Click an empty intersection connected to one of your roads. Recruited knights start inactive.', done];
      case 'knight': {
        const g = st.knights[m.v];
        let b = '';
        if (!g.active) b += btn('Activate ' + U.costHTML(COST.activate), 'g-activate', '', E.canAfford(st, me, COST.activate) ? '' : 'disabled title="Needs 1 wheat"');
        const pOk = E.canPromote(st, me, m.v);
        if (g.rank < 3) b += btn('Promote ' + U.costHTML(COST.promote), 'g-promote', '', pOk && E.canAfford(st, me, COST.promote) ? '' : `disabled title="${esc(pOk ? 'Needs 1 wool and 1 ore' : E.promoteWhyNot(st, me, m.v))}"`);
        if (st.robber >= 0 && topoOf().hexes[st.robber].v.includes(m.v)) b += btn('Chase away the robber', 'g-chase', '', E.canChase(st, me, m.v) ? '' : 'disabled title="Only a knight that started your Action phase active can act"');
        let detail;
        if (!g.active) detail = 'Inactive. Activate it for 1 wheat so it counts against the barbarians.';
        else if (g.fresh) detail = 'Active. You activated it this turn, so it cannot take an action until your next turn.';
        else {
          const n = E.knightMoves(st, me, m.v).length + E.knightDisplacements(st, me, m.v).length;
          detail = n ? 'Active. Click a glowing intersection to move there or to displace a weaker knight. After a knight action it becomes inactive.' : 'Active. It has nowhere to move along your roads.';
        }
        return [BH.RANK[g.rank] + ' selected', detail, b + done];
      }
      case 'card': {
        const c = CARDS[m.card];
        let detail = c.text, b = btn('Cancel', 'mode-off');
        if (m.key === 'pair') detail = m.first == null ? 'Click the first number disc to swap.' : 'Now click the disc to swap it with.';
        if (m.key === 'knights') {
          const pairs = E.playOptions(st, me, m.card).filter((o) => o.knights.length === 2);
          if (!m.picked.length) {
            detail = pairs.length ? 'Click one or two of your knights, then confirm. Both promotions are free.'
              : 'Only one promotion is possible right now. Click the knight, then confirm.';
          } else if (m.picked.length === 1) {
            detail = pairs.some((o) => o.knights.includes(m.picked[0])) ? 'One chosen. Click a second knight to promote both, or confirm now.'
              : 'One chosen. No second knight can go up with it: you have no spare piece of the next rank (two per rank), or it needs the Fortress.';
          } else {
            detail = 'Two chosen. Confirm to promote both for free.';
          }
          b = btn(m.picked.length === 2 ? 'Promote 2 knights' : m.picked.length === 1 ? 'Promote 1 knight' : 'Promote', 'card-confirm', 'primary', m.picked.length ? '' : 'disabled') + b;
        }
        return ['Playing ' + c.name, detail, b];
      }
    }
    return ['Your move', '', done];
  }

  // ------------------------------------------------------------ side panels
  // who sits where: you, the host, a bot and its level, or another person and whether they are there
  function seatLabel(p) {
    const view = net.on && !backdrop() ? net.view : null;
    if (!view) return `<span class="plevel">${p.bot ? LEVEL_LABEL[p.bot] : 'you'}</span>`;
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
    const st = U.state;
    let rows = '';
    for (const p of st.players) {
      const c = Art.COLORS[p.color];
      const vp = E.vp(st, p.id);
      const pc = E.pieces(st, p.id);
      const gs = E.knightStrength(st, p.id, true), gt = E.knightStrength(st, p.id, false);
      const tags = [];
      if (st.longestRoute === p.id) tags.push('<span class="tag gold" title="Longest Route: 2 points">Longest Route</span>');
      if (st.caravan && st.caravan.p === p.id) tags.push('<span class="tag" title="Merchant: 1 point">Merchant</span>');
      if (p.tokens) tags.push(`<span class="tag gold" title="VP token: 1 victory point">Defender ×${p.tokens}</span>`);
      if (p.vpCards.length) tags.push(`<span class="tag" title="${esc(p.vpCards.map((x) => CARDS[x].name).join(', '))}">Point card ×${p.vpCards.length}</span>`);
      for (const t of TRACK_IDS) if (st.halls[t] && st.halls[t].p === p.id) tags.push(`<span class="tag t-${t}" title="Metropolis: 2 victory points">${TRACKS[t].name} Metropolis</span>`);
      const tracks = TRACK_IDS.map((t) => `<span class="tl t-${t}" title="${TRACKS[t].name} level ${p.tracks[t]}">${icon(t, 'sm')}${p.tracks[t]}</span>`).join('');
      // with five or more players two seats play each turn: a small 1 and 2 by their names
      const seatNo = st.paired && st.phase !== 'setup' && st.phase !== 'over'
        ? (st.cur === p.id ? '<i class="seatno" title="Player 1 this turn: rolls and takes the turn">1</i>'
          : E.second(st) === p.id ? '<i class="seatno two" title="Player 2 this turn: takes an action phase after player 1 (no roll, no trading with players)">2</i>' : '') : '';
      rows +=
        `<li class="prow${d.player === p.id && st.phase !== 'over' ? ' acting' : ''}${st.cur === p.id && st.phase !== 'setup' ? ' current' : ''}" style="--pc:${c.fill}">` +
        `<div class="prow-top"><span class="pdot"></span>${seatNo}<span class="pname">${esc(p.name)}</span>` +
        `${seatLabel(p)}<span class="pvp" title="Victory points">${vp}<small>/${st.target}</small></span></div>` +
        `<div class="prow-stats">` +
        `<span title="Resource and commodity cards in hand">${icon('cards', 'sm')}${E.handSize(st, p.id)}</span>` +
        `<span title="Progress cards in hand">${icon('scroll', 'sm')}${p.cards.length}</span>` +
        `<span title="Knight strength active / total">${icon('knight', 'sm')}${gs}/${gt}</span>` +
        `<span title="Longest route">${icon('road', 'sm')}${st.roadLen[p.id] || 0}</span>` +
        `<span class="tls">${tracks}</span></div>` +
        (tags.length ? `<div class="prow-tags">${tags.join('')}</div>` : '') +
        `</li>`;
    }
    return `<div class="panel-head"><h2>Standings</h2><span class="muted">first to ${st.target}</span></div><ul class="prows${st.players.length > 4 ? ' six' : ''}">${rows}</ul>` +
      (st.paired ? `<p class="tnote">Each turn two players act: <i class="seatno">1</i> takes the turn, then <i class="seatno two">2</i> gets an action phase with no roll and no trading with players.</p>` : '');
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

  // ------------------------------------------------------------ your own panel
  function buildHTML(d) {
    const st = U.state, me = U.me;
    const myMain = d.type === 'main' && d.player === me;
    const pc = E.pieces(st, me);
    const item = (mode, label, ic, cost, spots, left, noneMsg) => {
      let why = '';
      if (!myMain) why = st.paired ? 'Only during your own turn, after rolling, or your part as player 2' : 'Only during your own turn, after rolling';
      else if (left <= 0) why = 'No pieces left';
      else if (!E.canAfford(st, me, cost)) why = 'Needs ' + E.listCards(cost);
      else if (!spots) why = noneMsg;
      const on = ui.mode && ui.mode.type === mode;
      return `<button class="build${on ? ' on' : ''}" data-act="mode" data-mode="${mode}" ${why ? `aria-disabled="true" data-why="${esc(label + ': ' + why.charAt(0).toLowerCase() + why.slice(1))}." title="${esc(why)}"` : ''}>` +
        `<span class="build-top">${icon(ic)}<strong>${label}</strong><em>${left}</em></span>${U.costHTML(cost)}</button>`;
    };
    const knightsLeft = pc.knights[1];
    let s = `<div class="panel-head"><h2>Building costs</h2><span class="muted">pieces left shown on each</span></div><div class="builds">`;
    s += item('road', 'Road', 'road', COST.road, E.roadSpots(st, me).length, pc.roads, 'No open lane touches your network');
    s += item('settlement', 'Settlement', 'settlement', COST.settlement, E.settlementSpots(st, me).length, pc.settlements, 'No legal intersection: build roads to reach one');
    s += item('city', 'City', 'city', COST.city, E.citySpots(st, me).length, pc.cities + (st.buildings.some((b) => b && b.p === me && b.ruin) ? 1 : 0), 'You have no settlement to raise');
    s += item('wall', 'City wall', 'wall', COST.wall, E.wallSpots(st, me).length, pc.walls, 'Every city already has one');
    s += item('recruit', 'Basic knight', 'knight', COST.recruit, E.recruitSpots(st, me).length, knightsLeft, 'No empty intersection connected to your roads');
    s += `</div><div class="me-actions">` +
      `<button class="btn" data-act="open-trade" ${myMain ? '' : `aria-disabled="true" data-why="You can trade during your own turn, after rolling${st.paired ? ', or in your part as player 2' : ''}." title="Only during your own turn, after rolling"`}>${icon('swap', 'sm')} Trade</button>` +
      `<button class="btn" data-act="hint" ${d.player === me && st.phase !== 'over' ? '' : 'disabled'}>${icon('bulb', 'sm')} Hint</button>` +
      `<button class="btn primary" data-act="end" ${myMain ? '' : 'disabled'}>${st.p2 === me ? 'End my part' : 'End turn'}</button></div>` +
      (st.p2 === me ? `<p class="tnote p2-note">You are player 2 this turn: the supply and ports only, no rolling and no trading with players.</p>` : '') +
      `<p class="tnote costs-note">Click a knight on the board to activate it ${U.costHTML(COST.activate)} or promote it ${U.costHTML(COST.promote)}.</p>`;
    return s;
  }

  // ------------------------------------------------------------ render
  U.render = function () {
    const st = U.state;
    if (!st) return;
    const d = decision();
    const targets = computeTargets(d);
    const boardEl = $('#board');
    const fr = Board.frame(st);
    if (boardEl.getAttribute('viewBox') !== fr.str) {
      boardEl.setAttribute('viewBox', fr.str);
      // on a phone the bigger island is wider than the screen: start in the middle
      const wrap = boardEl.parentElement;
      if (fr.big && wrap) setTimeout(() => { wrap.scrollLeft = Math.max(0, (wrap.scrollWidth - wrap.clientWidth) / 2); }, 0);
    }
    boardEl.classList.toggle('big', fr.big);
    boardEl.classList.toggle('ck-huge', fr.huge);
    boardEl.innerHTML = Board.render(st, {
      targets, fresh: ui.fresh, selected: ui.mode && ui.mode.type === 'knight' ? ui.mode.v : null,
      hint: ui.hint && ui.hint.action, pulseNum: ui.pulse, me: U.me,
    });
    boardEl.classList.toggle('targeting', !!(onV || onE || onH));
    $('#banner').innerHTML = bannerHTML(d);
    $('#tray').innerHTML = U.trayHTML();
    $('#watch').innerHTML = U.watchHTML();
    $('#standings').innerHTML = standingsHTML(d);
    const logEl = $('#log-list');
    logEl.innerHTML = logHTML();
    logEl.scrollTop = logEl.scrollHeight;
    $('#hand').innerHTML = U.handHTML();
    $('#gcards').innerHTML = U.cardsHTML(d);
    $('#guildboard').innerHTML = U.guildBoardHTML(d);
    $('#build').innerHTML = buildHTML(d);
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
    improve: (ds) => U.act({ t: 'improve', track: ds.track }),
    rank(ds) { ui.rank = parseInt(ds.rank, 10); U.render(); },
    'g-activate': () => U.act({ t: 'activate', v: ui.mode.v }),
    'g-promote': () => U.act({ t: 'promote', v: ui.mode.v }),
    'g-chase': () => { const v = ui.mode.v; ui.mode = null; U.act({ t: 'knight_chase', from: v }); },
    'card-confirm'() {
      const m = ui.mode;
      ui.mode = null;
      U.act({ t: 'play', card: m.card, knights: m.picked.slice().sort((x, y) => x - y) });
    },
    hint() {
      const st = U.state;
      if (st.phase === 'over' || decision().player !== U.me) return;
      const show = (h) => { ui.hint = h || { text: 'No advice available for this decision.', action: null }; U.render(); };
      if (net.on) { BH.Net.hint().then((r) => { if (r) show(r.hint); }); return; } // the server advises on its own copy
      let h = null;
      try { h = BH.Bot && BH.Bot.advise ? BH.Bot.advise(st) : null; } catch (err) { console.error(err); }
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
        if (ui.modal && !ui.modal.locked) { ACT['close-modal'](); }
        else if (ui.mode) { ui.mode = null; U.render(); }
      }
      if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.classList && ev.target.classList.contains('tgt')) {
        ev.preventDefault();
        if (!ui.busy) boardClick(ev.target);
        return;
      }
      // single-key shortcuts, only when no dialog is open and nothing is being typed
      const tag = ev.target.tagName;
      if (ev.ctrlKey || ev.metaKey || ev.altKey || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || document.querySelector('.dialog')) return;
      const st = U.state;
      if (!st || st.phase === 'over' || ui.busy) return;
      const d = decision();
      if (d.player !== U.me) return;
      const k = ev.key.toLowerCase();
      if (k === 'r' && d.type === 'preroll') ACT.roll();
      else if (k === 'e' && d.type === 'main') ACT.end();
      else if (k === 't' && d.type === 'main') ACT['open-trade']();
      else if (k === 'h') ACT.hint();
    });
    document.addEventListener('change', (ev) => {
      const el = ev.target;
      if (el.id === 'sel-speed') { U.settings.speed = el.value; save(); schedule(); return; }
      if (el.dataset && el.dataset.bind) U.onBind(el);
    });
    document.getElementById('sprite').innerHTML = Art.sprite();
    const start = (data) => U.boot(data);
    const hot = root.claude && root.claude.hot;
    if (hot && hot.snapshot) hot.snapshot(() => ({ state: net.on ? net.solo : U.state }));
    if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
