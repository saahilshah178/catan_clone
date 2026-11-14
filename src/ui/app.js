/* Brackenhold — the table: game loop, board targets, banner and side panels. */
(function (root) {
  'use strict';
  const BH = root.BH;
  const E = BH.E, Art = BH.Art, Board = BH.Board;
  const topo = BH.topo();
  const { RES, GOODS, ALL, LABEL, COST, TRACKS, TRACK_IDS, CARDS, TERRAIN } = BH;
  const U = (BH.UI = {});
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const icon = Art.icon;
  const low = (k) => LABEL[k].toLowerCase();
  U.esc = esc;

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
    speed: 'normal', name: 'Player', color: 'crimson', levels: ['medium', 'medium', 'medium'],
    shuffleTiles: true, shuffleNumbers: true, shufflePorts: true, fair: true, target: 13,
  };
  const SPEED = { relaxed: 1100, normal: 560, fast: 220, instant: 0 };
  const BOT_NAMES = ['Wren', 'Osric', 'Maud'];
  const LEVEL_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

  // ------------------------------------------------------------ storage
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window: play on without saving */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
  };
  function save() {
    store.set('brackenhold.settings', U.settings);
    if (U.state && !net.on) store.set('brackenhold.save', U.state); // an online game lives on the server
  }
  U.store = store;
  U.save = save;
  const playable = (st) => !!(st && st.version === 1 && st.players && st.hexes);
  U.playable = playable;

  // ------------------------------------------------------------ game lifecycle
  U.newGame = function (seed) {
    const s = U.settings;
    const colors = Object.keys(Art.COLORS).filter((c) => c !== s.color);
    const players = [{ name: (s.name || 'Player').slice(0, 14), color: s.color, bot: null }];
    BOT_NAMES.forEach((n, i) => players.push({ name: n, color: colors[i], bot: s.levels[i] }));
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
    const saved = store.get('brackenhold.settings');
    if (saved) Object.assign(U.settings, saved);
    const st = (data && data.state) || store.get('brackenhold.save');
    if (playable(st)) {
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
  // online the server has already swapped it in, so it is told apart from the public wording.
  const PUBLIC_LINE = / takes a (guild )?card from | and takes \d+ cards\.$| gives \d+ cards? to | draws a \w+ card\.$|worth 1 victory point| corners the | levies /;
  function personal(en) {
    if (en.secret) return en.secret[U.me] || null;
    if (!net.on || (en.kind !== 'steal' && en.kind !== 'card')) return null;
    return PUBLIC_LINE.test(en.text) ? null : en.text;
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
      if (en.v != null && (en.kind === 'build' || en.kind === 'guard' || en.kind === 'award')) ui.fresh.verts[en.v] = 1;
      if (en.e != null && st.roads[en.e] != null) ui.fresh.edges[en.e] = 1;
      if (en.kind === 'roll') { ui.pulse = en.dice.a + en.dice.b; ui.rolled = en.n; ui.rollAnim = true; }
      const own = personal(en);
      if (own && en.kind === 'steal' && en.p !== U.me) U.toast(own, 'warn');
      if (own && en.kind === 'card' && en.p === U.me) U.toast(own, 'good');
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
      village: () => E.canAfford(st, me, COST.village) && E.villageSpots(st, me).length,
      town: () => E.canAfford(st, me, COST.town) && E.townSpots(st, me).length,
      wall: () => E.canAfford(st, me, COST.wall) && E.wallSpots(st, me).length,
      recruit: () => E.canAfford(st, me, COST.recruit) && E.recruitSpots(st, me).length,
      guard: () => st.guards[m.v] && st.guards[m.v].p === me,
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
  const pipsAt = (v) => topo.verts[v].hexes.reduce((n, h) => n + (BH.PIPS[U.state.hexes[h].num] || 0), 0);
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
        for (const v of E.setupSpots(st)) t.verts[v] = { text: pipsAt(v), ghost: d.kind, label: 'Crossing worth ' + pipsAt(v) + ' pips' };
        onV = (v) => U.act({ t: 'place_building', v });
        break;
      case 'setup_road':
        for (const e of topo.verts[d.v].edges) if (st.roads[e] == null) t.edges[e] = { ghost: true };
        onE = (e) => U.act({ t: 'place_road', e });
        break;
      case 'move_bandit':
        for (const h of topo.hexes) if (h.id !== st.bandit) t.hexes[h.id] = { kind: 'danger', label: 'Send the bandit here' };
        onH = (h) => U.act({ t: 'move_bandit', hex: h });
        break;
      case 'raze_choice':
        setV(d.options, { kind: 'danger', over: true, label: 'Let the raiders sack this town' });
        onV = (v) => U.act({ t: 'raze', v });
        break;
      case 'relocate_guard':
        setV(d.options, { label: 'Retreat here' });
        onV = (v) => U.act({ t: 'relocate', v });
        break;
      case 'place_hall':
        setV(d.options, { over: true, kind: 'gold', label: 'Raise the Grand Hall here' });
        onV = (v) => U.act({ t: 'place_hall', v });
        break;
      case 'free_road':
        for (const e of E.roadSpots(st, me)) t.edges[e] = { ghost: true };
        onE = (e) => U.act({ t: 'place_road', e });
        break;
      case 'turncoat_remove':
        setV(d.options, { kind: 'danger', over: true, label: 'This guard deserts' });
        onV = (v) => U.act({ t: 'remove_guard', v });
        break;
      case 'turncoat_place': {
        const spots = new Set(E.actions(st).filter((a) => a.t === 'post_guard').map((a) => a.v));
        setV(spots, { label: 'Post a guard here', ghost: 'guard' });
        const rank = d.ranks.includes(ui.rank) ? ui.rank : Math.max.apply(null, d.ranks);
        onV = (v) => U.act({ t: 'post_guard', v, rank });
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
      for (const v of E.myGuards(st, me)) t.verts[v] = { kind: 'select', over: true, label: 'Give this guard orders' };
      onV = (v) => { ui.mode = { type: 'guard', v }; U.render(); };
      return;
    }
    switch (m.type) {
      case 'road':
        for (const e of E.roadSpots(st, me)) t.edges[e] = { ghost: true };
        onE = (e) => U.act({ t: 'build_road', e });
        break;
      case 'village':
        for (const v of E.villageSpots(st, me)) t.verts[v] = { text: pipsAt(v), ghost: 'village' };
        onV = (v) => U.act({ t: 'build_village', v });
        break;
      case 'town':
        for (const v of E.townSpots(st, me)) t.verts[v] = { over: true };
        onV = (v) => U.act({ t: 'build_town', v });
        break;
      case 'wall':
        for (const v of E.wallSpots(st, me)) t.verts[v] = { over: true };
        onV = (v) => U.act({ t: 'build_wall', v });
        break;
      case 'recruit':
        for (const v of E.recruitSpots(st, me)) t.verts[v] = { ghost: 'guard' };
        onV = (v) => U.act({ t: 'recruit', v });
        break;
      case 'guard': {
        const moves = E.guardMoves(st, me, m.v), disp = E.guardDisplacements(st, me, m.v);
        for (const v of moves) t.verts[v] = { label: 'March here', ghost: 'guard' };
        for (const v of disp) t.verts[v] = { kind: 'danger', over: true, label: 'Drive off this guard' };
        for (const v of E.myGuards(st, me)) if (v !== m.v) t.verts[v] = { kind: 'select', over: true, label: 'Select this guard' };
        onV = (v) => {
          if (moves.includes(v)) {
            // keep the guard selected where it now stands
            U.act({ t: 'guard_move', from: m.v, to: v }).then((ok) => {
              const g = U.state.guards[v], d = decision();
              if (ok && g && g.p === U.me && d.type === 'main' && d.player === U.me) { ui.mode = { type: 'guard', v }; U.render(); }
            });
          }
          else if (disp.includes(v)) { U.act({ t: 'guard_displace', from: m.v, to: v }); }
          else { ui.mode = { type: 'guard', v }; U.render(); }
        };
        break;
      }
      case 'card': {
        const opts = E.playOptions(st, me, m.card);
        const play = (params) => { const c = m.card; ui.mode = null; U.act(Object.assign({ t: 'play', card: c }, params)); };
        if (m.key === 'v') {
          const over = m.card !== 'ambush' || true;
          for (const o of opts) t.verts[o.v] = { over, kind: m.card === 'ambush' ? 'danger' : '' };
          onV = (v) => play({ v });
        } else if (m.key === 'e') {
          for (const o of opts) t.edges[o.e] = { kind: 'danger' };
          onE = (e) => play({ e });
        } else if (m.key === 'hex') {
          for (const o of opts) t.hexes[o.hex] = { kind: m.card === 'toll' ? 'danger' : '' };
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
        } else if (m.key === 'guards') {
          const can = (list) => opts.some((o) => o.guards.length === list.length && list.every((v) => o.guards.includes(v)));
          for (const v of E.myGuards(st, me)) {
            if (m.picked.includes(v)) t.verts[v] = { kind: 'gold', over: true, label: 'Chosen for promotion: click to undo' };
            else if (can(m.picked.concat([v]))) t.verts[v] = { over: true, label: 'Promote this guard' };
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

  // start playing a guild card from the hand: either fire it or enter a targeting step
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
    else if (keys.includes('guards')) ui.mode = { type: 'card', card, key: 'guards', picked: [] };
    else ui.mode = { type: 'card', card, key: keys[0] };
    U.render();
  };

  // ------------------------------------------------------------ banner
  const BOT_VERB = {
    setup_building: 'is choosing where to settle', setup_road: 'is placing a road', preroll: 'is about to roll',
    main: 'is taking their turn', discard: 'is discarding', move_bandit: 'is moving the bandit', steal: 'is picking a pocket',
    trade_response: 'is weighing an offer', raze_choice: 'is choosing which town falls',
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
      title = esc(who.name) + ' ' + (BOT_VERB[d.type] || 'is deciding');
      detail = st.cur === me ? 'Waiting on them before your turn continues.' : 'Turn ' + st.turn + '. The log on the right shows every move.';
      if (seat && seat.kind === 'human' && seat.online) {
        if (st.cur !== me) detail = 'Turn ' + st.turn + '. Waiting for ' + esc(who.name) + ' to move.';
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
          title = d.kind === 'village' ? 'Found your first village' : 'Found your town';
          detail = d.kind === 'village'
            ? 'Click a crossing. The number on each marker is its pips: how many rolls in 36 pay out there.'
            : 'Towns earn double, and beside woodland, meadow or crags they also make refined goods. You start with one resource from each tile it touches.';
          break;
        case 'setup_road':
          title = 'Lay a road from it';
          detail = 'Roads lead you to the next building site. Point it at where you want to grow.';
          break;
        case 'preroll':
          title = 'Your turn';
          detail = 'Roll to see what the island produces.';
          btns = btn('Roll the dice', 'roll', 'primary', 'title="Shortcut: R"');
          if (st.players[me].cards.includes('stargazer')) btns = btn('Play Stargazer', 'card', '', 'data-card="stargazer"') + btns;
          break;
        case 'main':
          [title, detail, btns] = mainBanner();
          break;
        case 'discard': title = 'Discard ' + d.count + ' cards'; detail = d.reason === 'arson' ? 'A granary fire takes half your hand.' : 'A 7 was rolled and you hold more than ' + E.discardLimit(st, me) + ' cards.'; break;
        case 'move_bandit': title = 'Move the bandit'; detail = 'Pick a tile. It stops producing while the bandit sits there, and you take a random card from a rival who lives beside it.'; break;
        case 'steal': title = 'Choose who to rob'; break;
        case 'pick_resource': title = 'The almanac pays out'; detail = 'The roll gave you nothing, so take any one resource.'; break;
        case 'raze_choice': title = 'The raiders sack one of your towns'; detail = 'Choose which town is reduced to a village.'; break;
        case 'deck_choice': title = 'Draw a guild card'; detail = 'You shared the honours in the raid. Pick a deck.'; break;
        case 'discard_progress': title = 'Too many guild cards'; detail = 'You may hold 4. Choose ' + d.count + ' to discard.'; break;
        case 'relocate_guard': title = 'Your guard was driven off'; detail = 'Choose an empty crossing on your roads for it to retreat to.'; break;
        case 'place_hall': title = 'Raise the Grand Hall of ' + TRACKS[d.track].name; detail = 'Choose which town houses it. That town can never be sacked.'; break;
        case 'trade_response': title = esc(st.players[d.from].name) + ' offers a trade'; break;
        case 'free_road': title = 'Lay a free road' + (d.count > 1 ? ' (' + d.count + ' left)' : ''); btns = btn('Skip', 'skip'); break;
        case 'spy_pick': title = 'Your informant reports'; break;
        case 'audit_pick': title = 'Audit: take ' + d.count + ' cards'; break;
        case 'give_cards': title = 'Hand over ' + d.count + ' cards'; break;
        case 'fair_offer': title = 'Harbour Fair'; break;
        case 'fair_return': title = 'Harbour Fair'; break;
        case 'turncoat_remove': title = 'One of your guards deserts'; detail = 'Choose which guard you lose.'; break;
        case 'turncoat_place': {
          title = 'Post the turncoat';
          detail = 'Choose an empty crossing beside one of your roads.';
          const cur = d.ranks.includes(ui.rank) ? ui.rank : Math.max.apply(null, d.ranks);
          if (d.ranks.length > 1) btns += d.ranks.map((r) => btn(BH.RANK[r], 'rank', r === cur ? 'on' : '', `data-rank="${r}"`)).join('');
          btns += btn('Skip', 'skip');
          break;
        }
      }
    }
    let hint = '';
    const inDialog = mine && ['discard', 'give_cards', 'audit_pick', 'steal', 'pick_resource', 'deck_choice', 'discard_progress', 'trade_response', 'spy_pick', 'fair_offer', 'fair_return'].includes(d.type);
    if (ui.hint && !inDialog) {
      hint = `<div class="hintbox">${icon('bulb')}<p>${esc(ui.hint.text)}</p>` +
        (ui.hint.action ? btn('Do it', 'hint-do', 'small primary') : '') + btn('Dismiss', 'hint-x', 'small') + `</div>`;
    }
    const c = Art.COLORS[who.color];
    return `<div class="banner-row${mine && st.phase !== 'over' ? ' yours' : ''}"><span class="turn-dot" style="--pc:${c.fill}"></span>` +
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
    if (!m) {
      return ['Your move', rollSummary() + 'Build, trade, play guild cards, or click one of your guards to give it orders.', btn('End turn', 'end', 'primary', 'title="Shortcut: E"')];
    }
    switch (m.type) {
      case 'road': return ['Lay a road', 'Click a glowing lane. Roads must connect to your own network.', done];
      case 'village': return ['Found a village', 'Click a glowing crossing. The number is the spot\'s pips.', done];
      case 'town': return ['Raise a town', 'Click one of your villages.', done];
      case 'wall': return ['Raise a palisade', 'Click one of your towns. Each palisade lets you hold 2 more cards when a 7 is rolled.', done];
      case 'recruit': return ['Recruit a Sentry', 'Click an empty crossing beside one of your roads. New guards arrive resting.', done];
      case 'guard': {
        const g = st.guards[m.v];
        let b = '';
        if (!g.active) b += btn('Rouse ' + U.costHTML(COST.activate), 'g-activate', '', E.canAfford(st, me, COST.activate) ? '' : 'disabled title="Needs 1 grain"');
        const pOk = E.canPromote(st, me, m.v);
        if (g.rank < 3) b += btn('Promote ' + U.costHTML(COST.promote), 'g-promote', '', pOk && E.canAfford(st, me, COST.promote) ? '' : `disabled title="${esc(pOk ? 'Needs 1 wool and 1 ore' : E.promoteWhyNot(st, me, m.v))}"`);
        if (st.bandit >= 0 && topo.hexes[st.bandit].v.includes(m.v)) b += btn('Chase the bandit', 'g-chase', '', E.canChase(st, me, m.v) ? '' : 'disabled title="Only a guard that started your turn on watch can act"');
        let detail;
        if (!g.active) detail = 'Resting. Rouse it for 1 grain so it counts against the raid.';
        else if (g.fresh) detail = 'On watch. Roused this turn, so it cannot march until your next turn.';
        else {
          const n = E.guardMoves(st, me, m.v).length + E.guardDisplacements(st, me, m.v).length;
          detail = n ? 'On watch. Click a glowing crossing to march there or drive off a weaker rival. Marching puts it to rest.' : 'On watch. It has nowhere to march along your roads.';
        }
        return [BH.RANK[g.rank] + ' selected', detail, b + done];
      }
      case 'card': {
        const c = CARDS[m.card];
        let detail = c.text, b = btn('Cancel', 'mode-off');
        if (m.key === 'pair') detail = m.first == null ? 'Click the first number plaque to swap.' : 'Now click the plaque to swap it with.';
        if (m.key === 'guards') {
          const pairs = E.playOptions(st, me, m.card).filter((o) => o.guards.length === 2);
          if (!m.picked.length) {
            detail = pairs.length ? 'Click one or two of your guards, then confirm. Both promotions are free.'
              : 'Only one promotion is possible right now. Click the guard, then confirm.';
          } else if (m.picked.length === 1) {
            detail = pairs.some((o) => o.guards.includes(m.picked[0])) ? 'One chosen. Click a second guard to promote both, or confirm now.'
              : 'One chosen. No second guard can go up with it: you have no spare piece of the next rank (two per rank), or it needs the Citadel.';
          } else {
            detail = 'Two chosen. Confirm to promote both for free.';
          }
          b = btn(m.picked.length === 2 ? 'Promote 2 guards' : m.picked.length === 1 ? 'Promote 1 guard' : 'Promote', 'card-confirm', 'primary', m.picked.length ? '' : 'disabled') + b;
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
      const gs = E.guardStrength(st, p.id, true), gt = E.guardStrength(st, p.id, false);
      const tags = [];
      if (st.greatRoad === p.id) tags.push('<span class="tag gold" title="Great Road: 2 points">Great Road</span>');
      if (st.caravan && st.caravan.p === p.id) tags.push('<span class="tag" title="Caravan: 1 point">Caravan</span>');
      if (p.tokens) tags.push(`<span class="tag gold" title="Defender of the Isle tokens">Defender ×${p.tokens}</span>`);
      if (p.vpCards.length) tags.push(`<span class="tag" title="${esc(p.vpCards.map((x) => CARDS[x].name).join(', '))}">Point card ×${p.vpCards.length}</span>`);
      for (const t of TRACK_IDS) if (st.halls[t] && st.halls[t].p === p.id) tags.push(`<span class="tag t-${t}" title="Grand Hall: 2 points">${TRACKS[t].name} Hall</span>`);
      const tracks = TRACK_IDS.map((t) => `<span class="tl t-${t}" title="${TRACKS[t].name} level ${p.tracks[t]}">${icon(t, 'sm')}${p.tracks[t]}</span>`).join('');
      rows +=
        `<li class="prow${d.player === p.id && st.phase !== 'over' ? ' acting' : ''}${st.cur === p.id && st.phase !== 'setup' ? ' current' : ''}" style="--pc:${c.fill}">` +
        `<div class="prow-top"><span class="pdot"></span><span class="pname">${esc(p.name)}</span>` +
        `${seatLabel(p)}<span class="pvp" title="Victory points">${vp}<small>/${st.target}</small></span></div>` +
        `<div class="prow-stats">` +
        `<span title="Resource and goods cards in hand">${icon('cards', 'sm')}${E.handSize(st, p.id)}</span>` +
        `<span title="Guild cards in hand">${icon('scroll', 'sm')}${p.cards.length}</span>` +
        `<span title="Guard strength on watch / total">${icon('guard', 'sm')}${gs}/${gt}</span>` +
        `<span title="Longest route">${icon('road', 'sm')}${st.roadLen[p.id] || 0}</span>` +
        `<span class="tls">${tracks}</span></div>` +
        (tags.length ? `<div class="prow-tags">${tags.join('')}</div>` : '') +
        `</li>`;
    }
    return `<div class="panel-head"><h2>Standings</h2><span class="muted">first to ${st.target}</span></div><ul class="prows">${rows}</ul>`;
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
      if (!myMain) why = 'Only during your own turn, after rolling';
      else if (left <= 0) why = 'No pieces left';
      else if (!E.canAfford(st, me, cost)) why = 'Needs ' + E.listCards(cost);
      else if (!spots) why = noneMsg;
      const on = ui.mode && ui.mode.type === mode;
      return `<button class="build${on ? ' on' : ''}" data-act="mode" data-mode="${mode}" ${why ? `aria-disabled="true" data-why="${esc(label + ': ' + why.charAt(0).toLowerCase() + why.slice(1))}." title="${esc(why)}"` : ''}>` +
        `<span class="build-top">${icon(ic)}<strong>${label}</strong><em>${left}</em></span>${U.costHTML(cost)}</button>`;
    };
    const guardsLeft = pc.guards[1];
    let s = `<div class="panel-head"><h2>Building costs</h2><span class="muted">pieces left shown on each</span></div><div class="builds">`;
    s += item('road', 'Road', 'road', COST.road, E.roadSpots(st, me).length, pc.roads, 'No open lane touches your network');
    s += item('village', 'Village', 'village', COST.village, E.villageSpots(st, me).length, pc.villages, 'No legal crossing: build roads to reach one');
    s += item('town', 'Town', 'town', COST.town, E.townSpots(st, me).length, pc.towns + (st.buildings.some((b) => b && b.p === me && b.ruin) ? 1 : 0), 'You have no village to raise');
    s += item('wall', 'Palisade', 'wall', COST.wall, E.wallSpots(st, me).length, pc.walls, 'Every town already has one');
    s += item('recruit', 'Sentry', 'guard', COST.recruit, E.recruitSpots(st, me).length, guardsLeft, 'No empty crossing beside your roads');
    s += `</div><div class="me-actions">` +
      `<button class="btn" data-act="open-trade" ${myMain ? '' : 'aria-disabled="true" data-why="You can trade during your own turn, after rolling." title="Only during your own turn, after rolling"'}>${icon('swap', 'sm')} Trade</button>` +
      `<button class="btn" data-act="hint" ${d.player === me && st.phase !== 'over' ? '' : 'disabled'}>${icon('bulb', 'sm')} Hint</button>` +
      `<button class="btn primary" data-act="end" ${myMain ? '' : 'disabled'}>End turn</button></div>` +
      `<p class="tnote costs-note">Click a guard on the board to rouse it ${U.costHTML(COST.activate)} or promote it ${U.costHTML(COST.promote)}.</p>`;
    return s;
  }

  // ------------------------------------------------------------ render
  U.render = function () {
    const st = U.state;
    if (!st) return;
    const d = decision();
    const targets = computeTargets(d);
    const boardEl = $('#board');
    boardEl.innerHTML = Board.render(st, {
      targets, fresh: ui.fresh, selected: ui.mode && ui.mode.type === 'guard' ? ui.mode.v : null,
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
    'g-chase': () => { const v = ui.mode.v; ui.mode = null; U.act({ t: 'guard_chase', from: v }); },
    'card-confirm'() {
      const m = ui.mode;
      ui.mode = null;
      U.act({ t: 'play', card: m.card, guards: m.picked.slice().sort((x, y) => x - y) });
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
      if (a) U.act(a); else U.render();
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
    document.getElementById('board').setAttribute('viewBox', Board.VIEWBOX);
    const start = (data) => U.boot(data);
    const hot = root.claude && root.claude.hot;
    if (hot && hot.snapshot) hot.snapshot(() => ({ state: net.on ? net.solo : U.state }));
    if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
