/* Corsair Reach — the table: game loop, board targets, banner, phase bar and the side panels.
 *
 * EP.UI (U) holds the game in U.state and the seat of this browser in U.me. Every move goes through
 * U.act(action): locally the engine applies it at once; when an online client (src/ep/ui/net.js,
 * EP.Net) has taken over (U.net.on), U.act hands the move to EP.Net.act and the server answers with
 * a new view. The seams an online client uses are the same as Saltwind Isles':
 *   U.net {on, solo, view, v, code}   room state (net.js adds its own fields)
 *   U.canOnline()                     true when EP.Net exists and the page is served (not file:, not an artifact)
 *   EP.Net.boot()                     called at the end of U.boot when online play is possible
 *   EP.Net.act(a) -> Promise<bool>    replaces the local engine for U.act while U.net.on
 *   EP.Net.plan()                     replaces the local bot timer (U.schedule) while U.net.on
 *   EP.Net.hint() -> Promise<{hint}>  replaces the local advisor while U.net.on
 *   EP.Net.gateModal/onlineModal/roomModal/leave    dialogs (see dialogs.js)
 *   U.state, U.me, U.ui, U.render, U.changed, U.resetUi, U.schedule, U.pace, U.save, U.store, U.SAVE,
 *   U.playable, U.newGame, U.setBusy, U.toast, U.confirm, U.freshModal, U.settings, U.ACT, U.btn, U.esc
 * The `#btn-online` header button is shown only when U.canOnline(); its action 'open-online' is
 * defined by net.js. */
(function (root) {
  'use strict';
  const BH = root.BH, EP = root.EP;
  const Art = EP.Art, Board = EP.Board;
  const U = (EP.UI = {});
  const E = () => EP.E;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const icon = Art.icon;
  const RES = EP.RES;
  const GOODS = RES.concat(['gold']);
  const LABEL = EP.LABEL;
  const COST = EP.COST;
  const low = (k) => LABEL[k].toLowerCase();
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
  const PIECE = { settler: 'settler', crew: 'crew', fish: 'fish haul', spice: 'spice sack' };
  U.esc = esc;
  U.low = low;
  U.plural = plural;
  U.PIECE = PIECE;
  U.GOODS = GOODS;

  U.state = null;
  U.me = 0;
  const ui = (U.ui = {
    mode: null, modal: null, hint: null, logN: -1, fresh: {}, pulse: null, sel: null,
    timer: null, pick: {}, pickKey: '', trade: null, peek: false, overSeen: false, rollAnim: false,
    zoom: 1, busy: false,
  });
  // Online play (net.js). While `on` is true this browser sits in a room: the server owns the game,
  // U.state is the view it sent and U.me is our seat. `solo` keeps the local game we left.
  const net = (U.net = { on: false, solo: null, view: null, v: -1, code: null });
  U.canOnline = () => !root.BH_NO_ONLINE && !!root.location && root.location.protocol !== 'file:' && !!EP.Net;
  // in a room but not at a live table (rejoining, or in the lobby): what is drawn is only a backdrop
  const backdrop = () => net.on && !(net.view && net.view.state);
  const decision = () => (backdrop() ? { type: 'wait', p: -1, player: -1 } : E().decision(U.state));
  U.decision = decision;
  // Five to eight players: every turn has a player 1 (state.cur) and a player 2, who takes an action
  // phase and a movement phase of their own once player 1 is done. actor() is whoever's part it is.
  const actorOf = (st) => (st && st.phase === 'play' && E().actor ? E().actor(st) : st ? st.cur : -1);
  U.actor = () => actorOf(U.state);
  // the seat of this turn's player 2 (-1 unless 5 to 8 players are playing)
  const secondOf = (st) => (st && st.paired && st.phase === 'play' && E().second ? E().second(st) : -1);
  U.second = () => secondOf(U.state);
  // true while player 2's part is under way
  const inPart2 = (st) => !!(st && st.paired && st.p2 != null && st.phase === 'play');
  U.inPart2 = () => inPart2(U.state);
  U.settings = {
    speed: 'normal', name: 'Player', color: 'crimson', levels: ['medium', 'medium', 'medium', 'medium', 'medium', 'medium', 'medium'], players: 4,
    shuffleTiles: true, shuffleNumbers: false, fair: true,
  };
  const SPEED = { relaxed: 1100, normal: 560, fast: 220, instant: 0 };
  // the fourth to seventh rivals take the room server's fifth to eighth names, so solo and online tables look alike
  U.BOT_NAMES = ['Wren', 'Osric', 'Maud', 'Emeric', 'Fleur', 'Gideon', 'Hester'];
  U.PLAYER_COUNTS = [3, 4, 5, 6, 7, 8];
  U.MAX_RIVALS = 7;
  // a player count from settings (older versions saved none, or only 3 to 6)
  U.playerCount = (n) => (U.PLAYER_COUNTS.includes(n) ? n : 4);
  // settings saved by an older version hold three rival levels: the new rivals start at medium
  function fixSettings(s) {
    const levels = Array.isArray(s.levels) ? s.levels.slice(0, U.MAX_RIVALS) : [];
    while (levels.length < U.MAX_RIVALS) levels.push('medium');
    s.levels = levels.map((l) => (['easy', 'medium', 'hard'].includes(l) ? l : 'medium'));
    s.players = U.playerCount(s.players);
  }
  U.fixSettings = fixSettings;
  const LEVEL_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
  U.LEVEL_LABEL = LEVEL_LABEL;

  // ------------------------------------------------------------ storage
  const SAVE = 'corsair.save', SETTINGS = 'corsair.settings';
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window: play on without saving */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
  };
  // the bots keep short notes for the turn under way (offers already made, trades already done);
  // they are saved with the game so a reload mid-turn does not make a bot repeat itself
  const MEMKEY = 'corsair.botmem';
  function save() {
    store.set(SETTINGS, U.settings);
    if (!U.state || net.on) return; // an online game lives on the server
    store.set(SAVE, U.state);
    const st = U.state;
    if (EP.Bots && EP.Bots.saveMem) {
      const mem = {};
      st.players.forEach((p) => { if (p.bot) { const m = safe(() => EP.Bots.saveMem(st, p.id), null); if (m) mem[p.id] = m; } });
      store.set(MEMKEY, { seed: st.seed, turn: st.turn, mem });
    }
  }
  function loadMem(st) {
    const m = store.get(MEMKEY);
    if (!m || !EP.Bots || !EP.Bots.loadMem || m.seed !== st.seed || m.turn !== st.turn) return;
    for (const p in m.mem) safe(() => EP.Bots.loadMem(st, +p, m.mem[p]), null);
  }
  U.store = store;
  U.save = save;
  U.SAVE = SAVE;
  const playable = (st) => !!(st && st.version === 1 && st.game === 'explorers' && st.players && st.hexes && st.grid && st.buildings);
  U.playable = playable;

  // ------------------------------------------------------------ small shared helpers
  U.listCards = function (o) {
    const parts = [];
    for (const k of GOODS) if (o && o[k]) parts.push(o[k] + ' ' + low(k));
    return parts.length ? parts.join(', ') : 'nothing';
  };
  U.costHTML = function (cost) {
    let s = '';
    for (const k of GOODS) for (let i = 0; i < (cost[k] || 0); i++) s += icon(k, 'sm');
    return `<span class="cost">${s}</span>`;
  };
  const pcol = (p) => Art.COLORS[U.state.players[p].color] || Art.COLORS.crimson;
  U.pcol = pcol;
  U.pname = function (p) {
    const pl = U.state.players[p];
    return `<b class="pn" style="--pc:${pcol(p).fill}">${esc(pl.name)}</b>`;
  };
  U.toast = function (msg, kind) {
    const el = $('#toast');
    if (!el) return;
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || '');
    t.textContent = msg;
    el.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, kind === 'err' ? 3200 : 4600);
    while (el.children.length > 4) el.firstChild.remove();
  };
  const btn = (label, act, cls, attrs) => `<button class="btn ${cls || ''}" data-act="${act}" ${attrs || ''}>${label}</button>`;
  U.btn = btn;
  const topo = () => EP.topo(U.state.grid);
  U.topo = topo;
  // a rival's hand in an online view is only a count (hand.hidden); sumHand adds it in
  const handSize = (st, p) => E().sumHand(st.players[p].hand);
  U.handSize = handSize;
  const afford = (st, p, cost) => E().canAfford(st, p, cost);
  U.afford = afford;
  const safe = (fn, dflt) => { try { const r = fn(); return r == null ? dflt : r; } catch (err) { return dflt; } };
  U.safe = safe;
  const pipsAt = (v) => {
    const st = U.state;
    return topo().verts[v].hexes.reduce((n, h) => {
      const hx = st.hexes[h];
      if (hx.hidden || !hx.num) return n;
      if (hx.terrain === 'gold' && !(hx.lair && hx.lair.captured)) return n;
      return n + (BH.PIPS[hx.num] || 0);
    }, 0);
  };
  U.pipsAt = pipsAt;
  const cargoIcons = (cargo) => (cargo || []).map((k) => `<span class="cg cg-${k}" title="${PIECE[k]}">${icon(k, 'sm')}</span>`).join('');
  U.cargoIcons = cargoIcons;
  const cargoWords = (cargo) => {
    if (!cargo || !cargo.length) return 'empty';
    const n = {};
    for (const k of cargo) n[k] = (n[k] || 0) + 1;
    return Object.keys(n).map((k) => plural(n[k], PIECE[k])).join(' and ');
  };
  U.cargoWords = cargoWords;
  // "Ship 2": a player's ships are numbered in the order they were launched
  U.shipName = function (st, id) {
    const s = E().ship(st, id);
    if (!s) return 'a ship';
    const own = st.ships.filter((x) => x.p === s.p).sort((a, b) => a.id - b.id);
    return 'Ship ' + (own.indexOf(s) + 1);
  };
  const hexName = (st, h) => {
    const x = st.hexes[h];
    if (x.terrain === 'spice') return EP.SPICE[x.spice].name + ' spice farm';
    if (x.terrain === 'fish') return 'fish shoal ' + x.shoal;
    if (x.terrain === 'gold') return x.lair && x.lair.captured ? 'captured gold field' : 'pirate lair';
    return EP.TERRAIN[x.terrain] ? EP.TERRAIN[x.terrain].name.toLowerCase() : 'hex';
  };
  U.hexName = hexName;

  // A plain-English label for a load / unload / deliver / settle action (the ship panel buttons)
  U.loadLabel = function (a) {
    const st = U.state;
    const words = (arr) => {
      const n = {};
      for (const k of arr) n[k] = (n[k] || 0) + 1;
      return Object.keys(n).map((k) => (n[k] === 1 ? 'a ' + PIECE[k] : plural(n[k], PIECE[k]))).join(' and ');
    };
    switch (a.type) {
      case 'exchange':
        if (a.toShip.length && a.toHarbor.length) return 'Swap at the harbor: take ' + words(a.toShip) + ' aboard, put ' + words(a.toHarbor) + ' ashore';
        if (a.toShip.length) return 'Load ' + words(a.toShip) + ' from the harbor';
        return 'Unload ' + words(a.toHarbor) + ' at the harbor';
      case 'crew_to_lair': {
        const lair = st.hexes[a.hex].lair;
        return 'Land a crew on the pirate lair (' + (lair.crews.length + 1) + ' of 3)';
      }
      case 'crew_to_farm': return 'Land a crew on the ' + EP.SPICE[st.hexes[a.hex].spice].name + ' farm';
      case 'load_spice': return 'Load a spice sack';
      case 'load_fish': return 'Load the fish haul (shoal ' + st.hexes[a.hex].shoal + ')';
      case 'load_crew': return 'Take a crew back from the captured lair';
      case 'deliver': {
        const s = E().ship(st, a.ship);
        const f = s.cargo.filter((c) => c === 'fish').length, sp = s.cargo.filter((c) => c === 'spice').length;
        return 'Deliver to the Council: ' + [f ? plural(f, 'fish haul') : '', sp ? plural(sp, 'spice sack') : ''].filter(Boolean).join(' and ');
      }
      case 'settle': return 'Settle here (' + pipsAt(a.v) + ' pips)';
    }
    return a.type;
  };
  const LOAD_ICON = { exchange: 'harbor', crew_to_lair: 'lair', crew_to_farm: 'crew', load_spice: 'spice', load_fish: 'fish', load_crew: 'crew', deliver: 'council', settle: 'settlement' };
  U.LOAD_ICON = LOAD_ICON;

  // ------------------------------------------------------------ roll-off for the first player
  // Everyone rolls two dice; the highest starts, ties roll again. Played out from the seed, so a
  // reload or a replay of the same seed gives the same start.
  U.rollOff = function (seed, n) {
    const box = { rng: ((seed >>> 0) ^ 0x5f3759df) >>> 0 || 1 };
    const die = () => 1 + BH.randInt(box, 6);
    let who = [];
    for (let p = 0; p < n; p++) who.push(p);
    const rolls = [];
    for (let round = 0; round < 20 && who.length > 1; round++) {
      const sums = who.map((p) => { const a = die(), b = die(); rolls.push({ p, a, b, round }); return a + b; });
      const best = Math.max.apply(null, sums);
      who = who.filter((p, i) => sums[i] === best);
    }
    return { rolls, first: who[0] };
  };
  U.rollOffText = function (st) {
    const rolls = st.startRolls || [];
    if (!rolls.length) return '';
    const rounds = [];
    for (const r of rolls) (rounds[r.round] = rounds[r.round] || []).push(r);
    const parts = rounds.map((list, i) => (i ? 'tie-break: ' : '') + list.map((r) => st.players[r.p].name + ' ' + (r.a + r.b)).join(', '));
    return 'Roll for first player: ' + parts.join('; ') + '. ' + st.players[st.first].name + ' rolled highest and starts.';
  };
  function rollOffHTML(st) {
    const rolls = st.startRolls || [];
    if (!rolls.length) return '';
    const rounds = [];
    for (const r of rolls) (rounds[r.round] = rounds[r.round] || []).push(r);
    const parts = rounds.map((list, i) => (i ? 'tie-break: ' : '') + list.map((r) => U.pname(r.p) + ' ' + (r.a + r.b)).join(', '));
    return 'Roll for first player: ' + parts.join('; ') + '. ' + U.pname(st.first) + ' starts.';
  }
  U.rollOffHTML = rollOffHTML;

  // ------------------------------------------------------------ game lifecycle
  U.newGameOptions = function (seed) {
    const s = U.settings;
    const colors = Object.keys(Art.COLORS).filter((c) => c !== s.color);
    const n = U.playerCount(s.players);
    const players = [{ name: (s.name || 'Player').slice(0, 14), color: s.color, bot: null }];
    for (let i = 0; i < n - 1; i++) players.push({ name: U.BOT_NAMES[i], color: colors[i], bot: s.levels[i] || 'medium' });
    const ro = U.rollOff(seed, n);
    return { seed, players, first: ro.first, startRolls: ro.rolls, board: { shuffleTiles: s.shuffleTiles, shuffleNumbers: s.shuffleNumbers, fair: s.fair } };
  };
  U.newGame = function (seed) {
    if (seed == null) seed = Math.floor(Math.random() * 4294967296);
    const opts = U.newGameOptions(seed);
    const st = E().newGame(opts);
    st.startRolls = opts.startRolls;
    // the roll-off goes into the log, just before the line that names the first player
    if (st.log) st.log.unshift({ n: -1, turn: 0, text: U.rollOffText(st), kind: 'info' });
    U.state = st;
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
      mode: null, modal: null, hint: null, logN: lastN(U.state), fresh: {}, pulse: null, sel: null,
      pick: {}, pickKey: '', trade: null, peek: false, overSeen: false, rollAnim: false,
    });
  }
  U.resetUi = resetUi;

  U.boot = function () {
    const saved = store.get(SETTINGS);
    if (saved) Object.assign(U.settings, saved);
    fixSettings(U.settings);
    if ([1, 1.6, 2.2].includes(U.settings.zoom)) ui.zoom = U.settings.zoom;
    if (!EP.E || !EP.E.newGame) {
      $('#banner').innerHTML = `<div class="banner-row"><div class="banner-text"><strong>The rules engine is missing</strong><span>This build of Corsair Reach has no engine yet.</span></div></div>`;
      return;
    }
    const st = store.get(SAVE);
    if (playable(st)) {
      if (E().migrate(st)) store.set(SAVE, st);
      U.state = st;
      if (!st.log) st.log = [];
      loadMem(st);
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
    if (U.canOnline()) EP.Net.boot(); // a stored room or an invite link takes over from here
  };

  // The one way a move is made. Locally the engine applies it at once; online it goes to the
  // server and the answer is the new view. Either way the promise settles after the table has
  // been redrawn, with true if the move went through.
  U.act = function (a) {
    if (ui.busy) return Promise.resolve(false);
    if (net.on) return EP.Net.act(a);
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

  // Reads the log entries that are new since the last redraw: pieces to pop in, the number to pulse,
  // toasts for what happened to you, and the report of a pirate lair that fell.
  U.changed = function () {
    const st = U.state;
    const me = U.me;
    ui.hint = null;
    ui.fresh = { verts: {}, edges: {}, ships: {}, hexes: {} };
    ui.pulse = null;
    let from = st.log.length;
    while (from > 0 && st.log[from - 1].n > ui.logN) from--;
    const fresh = st.log.slice(from);
    let found = [];
    let lair = null;
    const lairs = [];
    fresh.forEach((en, i) => {
      if (en.kind === 'build') {
        if (en.v != null) ui.fresh.verts[en.v] = 1;
        if (en.piece === 'road' && en.e != null) ui.fresh.edges[en.e] = 1;
        if (en.piece === 'ship') {
          if (en.ship != null) ui.fresh.ships[en.ship] = 1;
          else { const s = st.ships.find((x) => x.e === en.e && x.p === en.p); if (s) ui.fresh.ships[s.id] = 1; }
        }
      }
      if (en.kind === 'move' && en.ship != null) ui.fresh.ships[en.ship] = 1;
      if (en.kind === 'pirate' && !en.removed) ui.fresh.pirate = 1;
      if (en.kind === 'fish' && en.hex != null) ui.fresh.hexes[en.hex] = 1;
      if (en.kind === 'roll') {
        const d = en.dice || st.dice;
        if (d) ui.pulse = d.a + d.b;
        ui.rollAnim = true;
      }
      const own = personal(en);
      if (own && en.kind === 'steal' && en.p !== me) U.toast(own, 'warn');
      else if (own && en.kind === 'steal' && en.p === me) U.toast(own, 'good');
      else if (en.kind === 'steal' && en.q === me && en.gold) U.toast(en.text, 'warn');
      if (en.kind === 'gain' && en.p === me && en.cards && actorOf(st) !== me && st.phase !== 'setup' && !/explorer/.test(en.text)) U.toast('You collect ' + U.listCards(en.cards) + '.', 'good');
      if (en.kind === 'gold' && en.p === me && actorOf(st) !== me && !en.compensation && !lair && st.phase !== 'setup') U.toast(en.text.replace(st.players[me].name + ' takes', 'You take'), 'good');
      // player 2's part starts
      if (en.kind === 'pair' && en.p === me && st.p2 === me) U.toast('Your part as player 2: an action phase and a movement phase. You trade with the supply only.', 'good');
      if (en.kind === 'discover' && en.p === me) found.push(en.text);
      if ((en.kind === 'gain' || en.kind === 'gold') && en.p === me && /explorer/.test(en.text)) found.push(en.text);
      if ((en.kind === 'mission' || en.kind === 'award') && en.p === me && !lair) U.toast(en.text, 'good');
      // someone took a bonus tile from you
      if (en.kind === 'award' && en.p !== me && / from /.test(en.text) && en.text.endsWith(' from ' + st.players[me].name + '.')) U.toast(en.text, 'warn');
      if (en.kind === 'chase' && en.p === me) U.toast(en.text, en.ok ? 'good' : '');
      if (en.kind === 'fish' && en.p === me) U.toast(en.text, /gathers on/.test(en.text) ? 'good' : '');
      if (en.kind === 'tribute' && en.p === me) U.toast('You pay 1 gold tribute to ' + st.players[en.q].name + '\'s pirate.', 'warn');
      // a pirate lair falls: everything up to its new number is the battle report
      if (en.kind === 'lair' && /captured/.test(en.text)) { lair = { hex: en.hex, lines: [], involved: false }; lairs.push(lair); }
      if (lair) {
        lair.lines.push({ text: en.text, kind: en.kind, p: en.p, hero: !!en.hero });
        if (en.p === me) lair.involved = true;
        if (en.kind === 'lair' && en.num != null) lair = null;
      }
      if (en.kind === 'end' && en.p === me) for (const l of lairs) l.involved = true;
    });
    if (found.length) U.toast(found.join(' '), 'good');
    for (const l of lairs) {
      const hero = l.lines.find((x) => x.hero);
      if (l.involved) ui.modal = { type: 'report', title: 'A pirate lair falls', lines: l.lines, back: ui.modal && ui.modal.type !== 'report' ? ui.modal : null };
      else U.toast('A pirate lair falls' + (hero ? ': ' + st.players[hero.p].name + ' is the hero.' : '.'), '');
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
    if (d.type !== 'action' || d.p !== me) { ui.mode = null; return; }
    if (!buildWhy(m.type).ok) ui.mode = null;
  }

  // ------------------------------------------------------------ bots
  const blocked = () => !!ui.modal;
  function pace(d) {
    const base = SPEED[U.settings.speed] == null ? 560 : SPEED[U.settings.speed];
    const k = d.type === 'movement' ? 0.8 : d.type === 'action' ? 1 : d.type === 'roll' ? 0.9 : 0.6;
    const settle = ui.pulse && base ? Math.max(0, 1100 - base) : 0;
    return Math.round(base * k + settle);
  }
  U.pace = pace;
  function schedule() {
    clearTimeout(ui.timer);
    if (net.on) { EP.Net.plan(); return; } // online the bots are moved by the server, on our tick
    const st = U.state;
    if (!st || st.phase === 'over' || blocked()) return;
    const d = E().decision(st);
    if (d.p === U.me) return;
    ui.timer = setTimeout(botStep, pace(d));
  }
  U.schedule = schedule;

  // EP.Bots plays the rivals; until it exists a random legal move with a sense of purpose stands in
  const fallbackBox = { rng: 12345 };
  function fallbackAction(st, d) {
    if (d.type === 'trade_response') return { type: 'trade_reply', accept: false };
    for (let i = 0; i < 8; i++) {
      const a = E().randomAction(st, fallbackBox);
      if (a && a.type === 'offer_trade') continue;
      return a;
    }
    return d.type === 'action' ? { type: 'end_actions' } : d.type === 'movement' ? { type: 'end_turn' } : E().randomAction(st, fallbackBox);
  }
  function botAct() {
    const st = U.state, E_ = E();
    const d = E_.decision(st);
    let a = null;
    try {
      a = EP.Bots && EP.Bots.decide ? EP.Bots.decide(st, d.p) : fallbackAction(st, d);
    } catch (err) {
      console.error('bot error', err);
    }
    let r = a ? E_.tryApply(st, a) : { ok: false };
    if (!r.ok) {
      a = d.type === 'action' ? { type: 'end_actions' } : d.type === 'movement' ? { type: 'end_turn' } : d.type === 'roll' ? { type: 'roll' } : E_.randomAction(st, fallbackBox);
      r = E_.tryApply(st, a);
      if (!r.ok) E_.apply(st, E_.randomAction(st, fallbackBox));
    }
  }
  function botStep() {
    if (net.on) return;
    const st = U.state;
    let n = U.settings.speed === 'instant' ? 60 : 1;
    let did = 0;
    while (n-- > 0) {
      if (st.phase === 'over' || blocked() || E().decision(st).p === U.me) break;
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
      if (d.p === U.me || d.type !== 'trade_response') break;
      botAct();
    }
  };

  // ------------------------------------------------------------ what you can build, and why not
  const BUILD = {
    road: { label: 'Road', ic: 'road', cost: COST.road, left: 'roads', key: 'D' },
    settlement: { label: 'Settlement', ic: 'settlement', cost: COST.settlement, left: 'settlements', key: 'B' },
    harbor: { label: 'Harbor', ic: 'harbor', cost: COST.harbor, left: 'harbors', key: 'U' },
    ship: { label: 'Ship', ic: 'ship', cost: COST.ship, left: 'ships', key: 'S' },
    settler: { label: 'Settler', ic: 'settler', cost: COST.settler, left: 'settlers', key: 'N' },
    crew: { label: 'Crew', ic: 'crew', cost: COST.crew, left: 'crews', key: 'C' },
  };
  U.BUILD = BUILD;
  function buildSpots(kind) {
    const st = U.state, me = U.me, E_ = E();
    switch (kind) {
      case 'road': return E_.roadSpots(st, me);
      case 'settlement': return E_.settlementSpots(st, me);
      case 'harbor': return E_.harborUpgradeSpots(st, me);
      case 'ship': return E_.shipBuildOptions(st, me);
      case 'settler': return E_.settlerTargets(st, me);
      case 'crew': return E_.crewTargets(st, me);
    }
    return [];
  }
  // {ok, why, left} for one build button
  function buildWhy(kind) {
    const st = U.state, me = U.me, E_ = E();
    const B = BUILD[kind];
    const d = decision();
    const left = E_.pieces(st, me)[B.left];
    let why = '';
    if (d.type !== 'action' || d.p !== me) why = 'Only in your own action phase, after rolling';
    else if (left <= 0 && kind !== 'ship') why = 'You have none left in your supply';
    else if (!afford(st, me, B.cost)) why = 'Needs ' + U.listCards(B.cost);
    else if (!buildSpots(kind).length) {
      why = {
        road: 'No free edge of explored land touches your roads or buildings',
        settlement: 'No free corner at the end of your roads, two edges from any building',
        harbor: 'None of your settlements stands on the coast',
        ship: 'No free sea edge beside one of your harbor settlements',
        settler: 'No harbor settlement of yours (or ship beside one) has room for a settler',
        crew: 'No harbor settlement of yours (or ship beside one) has room for a crew',
      }[kind];
    }
    return { ok: !why, why, left };
  }
  U.buildWhy = buildWhy;

  // ------------------------------------------------------------ the selected ship (movement phase)
  const myShips = () => U.state.ships.filter((s) => s.p === U.me).sort((a, b) => a.id - b.id);
  function selShip() {
    const st = U.state, E_ = E();
    const d = decision();
    if (d.type !== 'movement' || d.p !== U.me) return null;
    let s = ui.sel != null ? E_.ship(st, ui.sel) : null;
    if (s && s.p !== U.me) s = null;
    if (!s) {
      const mine = myShips();
      const act = st.flags && st.flags.activeShip != null ? E_.ship(st, st.flags.activeShip) : null;
      s = (act && act.p === U.me && !act.done ? act : null) ||
        mine.find((x) => E_.shipMoveTargets(st, x.id).length) ||
        mine.find((x) => E_.loadOptions(st, x.id).length) || mine[0] || null;
      ui.sel = s ? s.id : null;
    }
    return s;
  }
  U.selShip = selShip;

  // ------------------------------------------------------------ board targets
  let onV = null, onE = null, onH = null, onS = null;

  function computeTargets(d) {
    const st = U.state, me = U.me, E_ = E();
    const t = { verts: {}, edges: {}, hexes: {}, ships: {} };
    onV = onE = onH = onS = null;
    if (st.phase === 'over' || d.p !== me) return t;
    switch (d.type) {
      case 'setup_harbor':
        for (const v of E_.setupSpots(st)) t.verts[v] = { ghost: 'harbor', text: pipsAt(v), label: 'Harbor spot beside ' + pipsAt(v) + ' pips' };
        onV = (v) => U.act({ type: 'place', v });
        break;
      case 'setup_settlement':
        for (const v of E_.setupSpots(st)) t.verts[v] = { ghost: 'settlement', text: pipsAt(v), label: 'Corner worth ' + pipsAt(v) + ' pips' };
        onV = (v) => U.act({ type: 'place', v });
        break;
      case 'setup_road':
        for (const e of E_.setupSpots(st)) t.edges[e] = { ghost: true, label: 'Lay your road here' };
        onE = (e) => U.act({ type: 'place', e });
        break;
      case 'setup_ship':
        for (const e of E_.setupSpots(st)) t.edges[e] = { ghost: true, ship: true, explore: E_.explores(st, e), label: E_.explores(st, e) ? 'Launch your ship here: it discovers new waters' : 'Launch your ship here' };
        onE = (e) => U.act({ type: 'place', e });
        break;
      case 'place_pirate':
        for (const h of E_.pirateHexes(st)) {
          const vic = E_.pirateVictims(st, me, h);
          t.hexes[h] = { kind: 'pirate', label: 'Sail your pirate ship here' + (vic.length ? ' and rob ' + vic.map((q) => st.players[q].name).join(' or ') : '') };
        }
        onH = (h) => U.act({ type: 'pirate', hex: h });
        break;
      case 'action':
        actionTargets(t);
        break;
      case 'movement':
        movementTargets(t);
        break;
    }
    return t;
  }

  // the places a new settler or crew can go: [{key, to, opts:[{to, evict?}]}]
  function pieceGroups(kind) {
    const groups = {};
    for (const o of buildSpots(kind)) {
      const key = o.to.v != null ? 'v' + o.to.v : 's' + o.to.ship;
      (groups[key] = groups[key] || { to: o.to, opts: [] }).opts.push(o);
    }
    return groups;
  }
  function placePiece(kind, g) {
    const type = kind === 'settler' ? 'build_settler' : 'build_crew';
    const plain = g.opts.find((o) => !o.evict);
    if (plain) { U.act({ type, to: g.to }); return; }
    // no room anywhere: choose which piece goes back to your supply first
    const where = g.to.v != null ? 'this harbor settlement' : U.shipName(U.state, g.to.ship);
    U.choose({
      title: 'No room for a new ' + kind,
      text: 'Every place a new ' + kind + ' could go is full. You may send one piece on ' + where + ' back to your supply to make room (fish hauls and spice sacks go back to the general supply).',
      options: g.opts.map((o) => ({ label: 'Send back a ' + PIECE[o.evict] + ', then recruit the ' + kind, icon: o.evict, a: Object.assign({ type }, o) })),
    });
  }

  function actionTargets(t) {
    const st = U.state, me = U.me, m = ui.mode, E_ = E();
    if (!m) return;
    switch (m.type) {
      case 'road':
        for (const e of E_.roadSpots(st, me)) t.edges[e] = { ghost: true, label: 'Build a road here' };
        onE = (e) => U.act({ type: 'build_road', e });
        break;
      case 'settlement':
        for (const v of E_.settlementSpots(st, me)) t.verts[v] = { ghost: 'settlement', text: pipsAt(v), label: 'Found a settlement here (' + pipsAt(v) + ' pips)' };
        onV = (v) => U.act({ type: 'build_settlement', v });
        break;
      case 'harbor':
        for (const v of E_.harborUpgradeSpots(st, me)) t.verts[v] = { over: true, label: 'Turn this settlement into a harbor settlement' };
        onV = (v) => U.act({ type: 'build_harbor', v });
        break;
      case 'ship': {
        const opts = E_.shipBuildOptions(st, me);
        const scrapping = opts.some((o) => o.scrap != null);
        if (!scrapping) {
          for (const o of opts) t.edges[o.e] = { ghost: true, ship: true, explore: E_.explores(st, o.e), label: E_.explores(st, o.e) ? 'Build a ship here: it discovers new waters and so does not sail this turn' : 'Build a ship here' };
          onE = (e) => U.act({ type: 'build_ship', e });
          break;
        }
        // all three ships are out: name one to scrap, then where the new one goes
        const ids = Array.from(new Set(opts.map((o) => o.scrap)));
        if (m.scrap != null && !ids.includes(m.scrap)) m.scrap = null;
        const lanes = new Set(opts.filter((o) => o.scrap === m.scrap).map((o) => o.e));
        // (a ship lying on a lane for the new ship is picked from the banner instead, so its ring does not cover the lane)
        for (const id of ids) if (id !== m.scrap && !lanes.has(E_.ship(st, id).e)) t.ships[id] = { kind: 'danger', label: 'Scrap this ship (' + cargoWords(E_.ship(st, id).cargo) + ')' };
        onS = (id) => { m.scrap = id; U.render(); };
        if (m.scrap != null) {
          for (const e of lanes) t.edges[e] = { ghost: true, ship: true, explore: E_.explores(st, e), label: E_.explores(st, e) ? 'Build the new ship here: it discovers new waters and so does not sail this turn' : 'Build the new ship here' };
          onE = (e) => { const sc = m.scrap; ui.mode = null; U.act({ type: 'build_ship', e, scrap: sc }); };
        }
        break;
      }
      case 'settler':
      case 'crew': {
        const groups = pieceGroups(m.type);
        for (const key in groups) {
          const g = groups[key];
          const full = !g.opts.some((o) => !o.evict);
          const label = (full ? 'Make room and put a ' : 'Put a ') + m.type + (g.to.v != null ? ' on this harbor settlement' : ' aboard this ship');
          if (g.to.v != null) t.verts[g.to.v] = { over: true, kind: full ? 'danger' : '', label };
          else t.ships[g.to.ship] = { kind: full ? 'danger' : '', label };
        }
        onV = (v) => { const g = groups['v' + v]; if (g) placePiece(m.type, g); };
        onS = (id) => { const g = groups['s' + id]; if (g) placePiece(m.type, g); };
        break;
      }
    }
  }

  function movementTargets(t) {
    const st = U.state, me = U.me, E_ = E();
    const sel = selShip();
    const lanes = sel ? E_.shipMoveTargets(st, sel.id) : [];
    const laneSet = new Set(lanes.map((m) => m.e));
    const settleVs = sel ? E_.loadOptions(st, sel.id).filter((a) => a.type === 'settle').map((a) => a.v) : [];
    for (const s of myShips()) {
      if (sel && s.id === sel.id) continue;
      // a ship lying on a lane the selected ship can reach is picked from the fleet panel instead,
      // so its ring does not cover that lane
      if (laneSet.has(s.e)) continue;
      const ends = [topo().edges[s.e].a, topo().edges[s.e].b];
      if (settleVs.some((v) => ends.includes(v))) continue;
      t.ships[s.id] = { kind: 'select', text: E_.shipMP(st, s.id), label: 'Select ' + U.shipName(st, s.id) + ' (' + cargoWords(s.cargo) + ')' };
    }
    onS = (id) => { ui.sel = id; U.render(); };
    if (!sel) return;
    for (const m of lanes) {
      t.edges[m.e] = {
        ship: true, text: String(m.cost), explore: m.explores, tribute: m.tribute,
        label: 'Sail here: ' + plural(m.cost, 'movement point') + (m.explores ? ', discovers new waters (and stops)' : '') + (m.tribute ? ', pays 1 gold tribute' : ''),
      };
    }
    onE = (e) => U.act({ type: 'move_ship', ship: sel.id, e });
    const byHex = {};
    for (const a of E_.loadOptions(st, sel.id)) {
      if (a.type === 'settle') t.verts[a.v] = { ghost: 'settlement', text: pipsAt(a.v), label: 'Settle here: the settler founds a settlement (' + pipsAt(a.v) + ' pips)' };
      else if (a.hex != null) (byHex[a.hex] = byHex[a.hex] || []).push(a);
    }
    for (const h in byHex) t.hexes[h] = { kind: 'load', label: byHex[h].map(U.loadLabel).join(' or ') };
    onV = (v) => U.act({ type: 'settle', ship: sel.id, v });
    onH = (h) => {
      const list = byHex[h];
      if (!list) return;
      if (list.length === 1) U.act(list[0]);
      else U.choose({ title: 'At the ' + hexName(st, h), text: 'What should ' + U.shipName(st, sel.id) + ' do here?', options: list.map((a) => ({ label: U.loadLabel(a), icon: LOAD_ICON[a.type], a })) });
    };
  }

  // your harbor settlements (vertex ids), numbered in this order in the panels
  const ownHarbors = () => { const out = []; U.state.buildings.forEach((b, v) => { if (b && b.p === U.me && b.kind === 'harbor') out.push(v); }); return out; };
  U.ownHarbors = ownHarbors;

  // a small in-page choice between ready actions
  U.choose = function (o) {
    ui.modal = Object.assign({ type: 'choose' }, o);
    U.render();
  };

  // ------------------------------------------------------------ banner
  const BOT_VERB = {
    setup_harbor: 'is choosing a harbor spot', setup_settlement: 'is choosing where to settle', setup_road: 'is laying a road',
    setup_ship: 'is launching a ship', roll: 'is about to roll', action: 'is building and trading', movement: 'is at sea',
    discard: 'is discarding', place_pirate: 'is sailing their pirate ship', steal: 'is choosing whom to rob',
    trade_response: 'is weighing an offer',
  };

  // the small "1" / "2" marker by a name: player 1 and player 2 of this turn (5 to 8 players)
  const pairMark = (n, tip) => `<span class="pmark pm${n}" title="${esc(tip || (n === 1 ? 'Player 1 this turn: a whole turn' : 'Player 2 this turn: an action phase and a movement phase after player 1, trading with the supply only'))}">${n}</span>`;
  U.pairMark = pairMark;
  // "1 Anna → 2 Bram": who plays this turn, the part under way lit up
  function pairLine(st) {
    if (!st.paired || st.phase !== 'play') return '';
    const two = secondOf(st), p2 = inPart2(st);
    const who = (p, n, on) => `<span class="pair-p${on ? ' on' : ''}" style="--pc:${pcol(p).fill}">${pairMark(n)}${esc(st.players[p].name)}</span>`;
    return `<span class="pair-line" aria-label="This turn: ${esc(st.players[st.cur].name)} is player 1, ${esc(st.players[two].name)} is player 2">` +
      who(st.cur, 1, !p2) + `<span class="pair-arrow" aria-hidden="true">→</span>` + who(two, 2, p2) + `</span>`;
  }
  function phaseBar(d) {
    const st = U.state;
    if (st.phase === 'over' || backdrop()) return '';
    const who = st.phase === 'setup' ? d.p : actorOf(st);
    const c = pcol(who >= 0 ? who : 0);
    let steps, cur, lead;
    if (st.phase === 'setup') {
      steps = ['1 · Harbor settlement', '2 · Settlement', '3 · Road and ship'];
      const n = st.players.length, i = st.setup ? st.setup.i : 0;
      cur = i < n ? 0 : i < 2 * n ? 1 : 2;
      lead = 'Setup';
    } else if (inPart2(st)) {
      // player 2 has no production phase: their part is an action phase and a movement phase
      steps = ['Action', 'Movement'];
      cur = st.step === 'action' ? 0 : 1;
      lead = 'Turn ' + st.turn + ' · ' + esc(st.players[who].name) + ', player 2';
    } else {
      steps = ['Production', 'Action', 'Movement'];
      cur = st.step === 'roll' ? 0 : st.step === 'action' ? 1 : 2;
      lead = 'Turn ' + st.turn + ' · ' + esc(st.players[st.cur].name);
    }
    return `<div class="phase-row" style="--pc:${c.fill}"><span class="phase-who"><span class="turn-dot"></span>${lead}</span>` +
      `<ol class="phasebar" aria-label="Phases">${steps.map((s, i) => `<li class="${i === cur ? 'on' : i < cur ? 'done' : ''}"${i === cur ? ' aria-current="step"' : ''}>${s}</li>`).join('')}</ol>${pairLine(st)}</div>`;
  }

  // what the last roll of this turn gave everyone: [{p, cards, gold, comp}] or {seven}
  function production() {
    const st = U.state, log = st.log;
    let i = log.length - 1;
    while (i >= 0 && log[i].kind !== 'roll') i--;
    if (i < 0 || !st.dice || log[i].turn !== st.turn) return null;
    const d = log[i].dice || st.dice;
    const out = { p: log[i].p, sum: d.a + d.b, seven: d.a + d.b === 7, rows: {} };
    for (let j = i + 1; j < log.length; j++) {
      const en = log[j];
      if (en.turn !== log[i].turn || !['gain', 'gold', 'info'].includes(en.kind) || /explorer/.test(en.text)) break;
      if (en.p == null) continue;
      const r = (out.rows[en.p] = out.rows[en.p] || { cards: {}, gold: 0, comp: 0 });
      if (en.kind === 'gain' && en.cards) for (const k of RES) r.cards[k] = (r.cards[k] || 0) + (en.cards[k] || 0);
      if (en.kind === 'gold') { if (en.compensation) r.comp += en.gold; else r.gold += en.gold; }
    }
    return out;
  }
  U.production = production;

  function rollSummary() {
    const st = U.state, me = U.me;
    const pr = production();
    if (!pr || pr.p !== me) return '';
    if (pr.seven) return 'You rolled a 7: nothing is produced. ';
    const r = pr.rows[me];
    if (!r) return 'You rolled ' + pr.sum + '. ';
    const parts = [];
    if (E().sumHand(r.cards)) parts.push(U.listCards(r.cards));
    if (r.gold) parts.push(r.gold + ' gold from a gold field');
    if (r.comp) parts.push(r.comp + ' gold, as nothing else came your way');
    return 'You rolled ' + pr.sum + ' and took ' + parts.join(' and ') + '. ';
  }

  function hintBox(inDialog) {
    if (!ui.hint || inDialog) return '';
    return `<div class="hintbox">${icon('bulb')}<p>${esc(ui.hint.text)}</p>` +
      (ui.hint.action ? btn('Do it', 'hint-do', 'small primary') : '') + btn('Dismiss', 'hint-x', 'small') + `</div>`;
  }

  function bannerHTML(d) {
    const st = U.state, me = U.me, E_ = E();
    if (backdrop()) {
      return `<div class="banner-row"><div class="banner-text"><strong>Room ${esc(net.code)}</strong>` +
        `<span>${net.view ? 'In the lobby. The game has not started yet.' : 'Rejoining the room.'}</span></div></div>`;
    }
    const mine = d.p === me;
    const view = net.on ? net.view : null;
    let title = '', detail = '', btns = '', extra = '';
    if (st.phase === 'over') {
      const w = st.winner != null ? st.winner : d.p;
      title = esc(st.players[w].name) + (w === me ? ' — the Reach is yours' : ' wins the Reach');
      detail = 'Final score ' + E_.vp(st, w) + ' victory points after ' + st.turn + ' turns.';
      btns = btn('Final scores', 'show-over') + btn('Rematch', 'rematch') + btn('New game', 'open-new', 'primary');
    } else if (!mine) {
      const who = st.players[d.p];
      const seat = view && view.seats && view.seats[d.p];
      const asTwo = inPart2(st) && d.p === st.p2 && (d.type === 'action' || d.type === 'movement');
      title = esc(who.name) + (asTwo ? ', player 2, ' : ' ') + (BOT_VERB[d.type] || 'is deciding');
      detail = actorOf(st) === me && st.phase === 'play' ? 'Waiting on them before your turn goes on.' : (st.phase === 'setup' ? 'Setting up. ' : '') + 'The log shows every move.';
      if (asTwo) {
        detail = (st.cur === me ? 'Your turn is over. ' : esc(st.players[st.cur].name) + '\'s turn is over. ') + esc(who.name) +
          ' takes their part as player 2: an action phase and a movement phase, with no roll and trading only with the supply.';
      } else if (st.phase === 'play' && secondOf(st) === me && st.p2 == null && d.p === st.cur) {
        detail = 'You are player 2 this turn: your part (an action phase and a movement phase) comes when ' + esc(st.players[st.cur].name) + ' ends their turn.';
      }
      if (seat && seat.kind === 'human' && !seat.online) {
        const host = view.host === view.you;
        title = esc(who.name) + ' is away';
        detail = 'It is their move and they are not connected. ' + (host ? 'You can let a bot play their seat.' : 'The host can let a bot play their seat.');
        if (host) btns = btn('Let a bot take over', 'room-botify', '', `data-seat="${d.p}"`);
      }
      if (st.phase === 'setup' && st.setup && st.setup.i < st.players.length && st.startRolls) detail += ` <span class="rolloff">${icon('die', 'sm')} ${rollOffHTML(st)}</span>`;
    } else {
      switch (d.type) {
        case 'setup_harbor':
          title = 'Place your harbor settlement';
          detail = 'Round 1. Pick one of the starting harbor spots on the island\'s east coast (the anchor markers). New ships, settlers and crews start from a harbor settlement; it is worth 2 points. The number is the pips of the island hexes beside it.';
          if (st.startRolls && st.setup.i < st.players.length) detail += ` <span class="rolloff">${icon('die', 'sm')} ${rollOffHTML(st)}</span>`;
          break;
        case 'setup_settlement':
          title = 'Found your settlement';
          detail = 'Round 2. Any corner of the starting island, two edges from every building. You take 1 resource from each hex around it. The number is its pips: how many rolls in 36 pay out there.';
          break;
        case 'setup_road':
          title = 'Lay a road beside your settlement';
          detail = 'Round 3. Click a glowing edge touching your settlement. Next you launch your first ship.';
          break;
        case 'setup_ship':
          title = 'Launch a ship with a settler aboard';
          detail = 'Click an empty sea lane beside your harbor settlement. A "?" marks a lane at the edge of the unknown: the ship discovers what lies there.';
          break;
        case 'roll':
          title = 'Your turn: production';
          detail = 'Roll the dice. Every hex with that number pays the buildings around it; anyone who gets nothing (no card, no gold from a gold field) takes 1 gold instead. A 7 activates your pirate ship.';
          btns = btn(icon('die', 'sm') + ' Roll the dice', 'roll', 'primary', 'title="Shortcut: R"');
          break;
        case 'action':
          [title, detail, btns] = actionBanner();
          break;
        case 'movement':
          [title, detail, btns] = movementBanner();
          extra = shipBar();
          break;
        case 'discard': title = 'Discard ' + d.count + ' cards'; detail = 'A 7 was rolled and you hold more than 7 resource cards.'; break;
        case 'place_pirate':
          title = d.reason === 'chase' ? 'You chased the pirate off: now sail your own' : 'A 7: sail your pirate ship';
          detail = 'Click a highlighted sea hex (explored, not beside the starting island, not where a pirate is now). Any other pirate goes home. You rob 1 card from a rival with a ship on that hex (or 1 gold if they have no cards), and rivals pay it 1 gold to sail along it.';
          break;
        case 'steal': title = 'Choose whom to rob'; break;
        case 'trade_response': title = esc(st.players[d.from].name) + ' offers a trade'; break;
      }
    }
    const inDialog = mine && ['discard', 'steal', 'trade_response'].includes(d.type);
    const c = pcol(d.p >= 0 ? d.p : 0);
    return phaseBar(d) + `<div class="banner-row${mine && st.phase !== 'over' ? ' yours' : ''}"><span class="turn-dot" style="--pc:${c.fill}"></span>` +
      `<div class="banner-text"><strong>${title}</strong>${detail ? `<span>${detail}</span>` : ''}</div>` +
      `<div class="banner-actions">${btns}</div></div>${extra}${hintBox(inDialog)}`;
  }

  function actionBanner() {
    const st = U.state, m = ui.mode;
    const toMove = btn('To movement phase ' + icon('move', 'sm'), 'end', 'primary', 'title="Shortcut: E"');
    const cancel = btn('Cancel', 'mode-off');
    if (!m) {
      if (inPart2(st)) {
        return ['Your part as player 2: action phase', 'No roll for you this turn. Build, recruit, trade with the supply (3 for 1, gold buys, Fast Gold), then set sail. Trading with the other players is only for player 1.',
          btn(icon('swap', 'sm') + ' Supply trade', 'open-trade', '', 'title="As player 2 you trade with the supply only. Shortcut: T"') + toMove];
      }
      return ['Action phase', rollSummary() + 'Build, recruit, trade with the supply or the others, then set sail.',
        btn(icon('swap', 'sm') + ' Trade', 'open-trade', '', 'title="Shortcut: T"') + toMove];
    }
    switch (m.type) {
      case 'road': return ['Build a road', 'Click a glowing edge. Roads run along explored land and join your roads or buildings.', cancel];
      case 'settlement': return ['Found a settlement', 'Click a glowing corner at the end of one of your roads. The number is its pips.', cancel];
      case 'harbor': return ['Build a harbor settlement', 'Click one of your coastal settlements: it becomes a harbor settlement (2 points), where ships are built and settlers and crews come aboard.', cancel];
      case 'ship': {
        const opts = E().shipBuildOptions(st, U.me);
        if (!opts.some((o) => o.scrap != null)) return ['Build a ship', 'Click an empty sea lane beside one of your harbor settlements. A "?" lane discovers new waters at once, and a ship that explores does not sail this turn.', cancel];
        const pick = Array.from(new Set(opts.map((o) => o.scrap))).map((id) => {
          const sh = E().ship(st, id);
          return btn('Scrap ' + esc(U.shipName(st, id)) + ' <span class="muted">' + esc(cargoWords(sh.cargo)) + '</span>', 'pick-scrap', 'small' + (m.scrap === id ? ' on' : ''), `data-id="${id}" aria-pressed="${m.scrap === id}"`);
        }).join('');
        return m.scrap == null
          ? ['All three ships are at sea', 'To build a new one, first choose the ship to scrap (it and its cargo go back to the supply): click it on the chart or below.', pick + cancel]
          : ['Build the new ship', 'Click a sea lane beside one of your harbor settlements. ' + esc(U.shipName(st, m.scrap)) + ' will be scrapped.', pick + cancel];
      }
      case 'settler':
      case 'crew': {
        const groups = pieceGroups(m.type);
        const harbors = ownHarbors();
        const pick = Object.keys(groups).map((key) => {
          const g = groups[key];
          const full = !g.opts.some((o) => !o.evict);
          const cargo = g.to.v != null ? st.buildings[g.to.v].cargo : E().ship(st, g.to.ship).cargo;
          const name = g.to.v != null ? 'Harbor ' + (harbors.indexOf(g.to.v) + 1) : U.shipName(st, g.to.ship);
          return btn(icon(g.to.v != null ? 'harbor' : 'ship', 'sm') + ' ' + esc(name) + ' <span class="muted">' + esc(full ? 'full: make room' : cargoWords(cargo)) + '</span>', 'place-piece', 'small', `data-key="${key}"`);
        }).join('');
        const what = m.type === 'settler' ? 'A settler fills a whole harbor or ship.' : 'Each holds two crews.';
        return [m.type === 'settler' ? 'Recruit a settler' : 'Recruit a crew', 'Choose one of your harbor settlements, or a ship of yours beside one: click it on the chart or a button here. ' + what, pick + cancel];
      }
    }
    return ['Action phase', '', toMove];
  }

  function movementBanner() {
    const st = U.state;
    // the fish roll comes before or after a ship's move: rolling while a ship is under way ends its movement
    const act = st.flags.activeShip != null ? E().ship(st, st.flags.activeShip) : null;
    const stops = act && act.moved && !act.done ? U.shipName(st, act.id) : '';
    const fish = !st.flags.fishRolled
      ? btn(icon('fish', 'sm') + ' Fish roll' + (stops ? ` <span class="muted">(ends ${esc(stops)}'s move)</span>` : ''), 'fish', '',
        `title="Roll 1 die once this phase: a shoal with that number gets a fish haul. ${stops ? 'The roll comes before or after a ship\'s move, not in the middle: this ends ' + esc(stops) + '\'s movement this turn. ' : 'Roll before or after moving a ship. '}Shortcut: F"`)
      : '';
    const ships = myShips();
    const detail = ships.length
      ? 'Click a ship, then a lane: the badge is its cost in movement points. "?" discovers new waters (the ship stops), a coin means 1 gold tribute to a rival pirate. Once you sail another ship, the first may not move again.'
      : 'You have no ships at sea. Build one in your action phase next turn.';
    if (inPart2(st)) return ['Your part as player 2: movement phase', detail, fish + btn('End your part', 'end', 'primary', 'title="Ends your part as player 2, and with it this turn. Shortcut: E"')];
    return ['Movement phase', detail, fish + btn('End turn', 'end', 'primary', 'title="Shortcut: E"')];
  }

  // the selected ship and everything it can do right now
  function shipBar() {
    const st = U.state, me = U.me, E_ = E();
    const s = selShip();
    if (!s) return '';
    const pl = st.players[me];
    const mp = E_.shipMP(st, s.id);
    const ready = E_.battleReady(st, me).includes(s.id);
    let b = '';
    if (!s.done && !s.extra && E_.ship(st, s.id)) {
      const can = (pl.hand.wool || 0) > 0;
      b += btn(icon('wool', 'sm') + ' Extra move (+2)', 'buy-move', '', `data-ship="${s.id}" title="Pay 1 wool: this ship gets 2 more movement points this turn. Shortcut: W"` + (can ? '' : ` aria-disabled="true" data-why="An extra move costs 1 wool, and you have none."`));
    }
    if (ready) {
      const ab = E_.abilities(st, me).pirate;
      b += btn(icon('pirate', 'sm') + ' Chase the pirate', 'chase', '', `data-ship="${s.id}" title="Roll 1 die: ${[6].concat(ab).join(' or ')} chases it away and you sail your own pirate. Shortcut: X"`);
    }
    for (const a of E_.loadOptions(st, s.id)) {
      b += btn(icon(LOAD_ICON[a.type] || 'ship', 'sm') + ' ' + esc(U.loadLabel(a)), 'load', a.type === 'deliver' || a.type === 'settle' ? 'primary' : '', `data-a="${esc(JSON.stringify(a))}"`);
    }
    const status = s.done ? (s.explored && !s.moved ? 'explored as it was built: no sailing this turn' : 'finished moving') : s.moved ? 'under way' : 'in port';
    const others = myShips().length > 1 ? `<button class="btn small" data-act="next-ship" title="Shortcut: Q">Next ship</button>` : '';
    return `<div class="shipbar" style="--pc:${pcol(me).fill}"><div class="sb-who">${icon('ship')}<strong>${esc(U.shipName(st, s.id))}</strong>` +
      `<span class="sb-cargo">${s.cargo.length ? cargoIcons(s.cargo) : '<span class="muted">empty</span>'}</span>` +
      `<span class="sb-mp" title="Movement points left">${mp} MP</span><span class="muted">${status}${s.extra ? ' · extra move bought' : ''}</span>${others}</div>` +
      `<div class="sb-acts">${b || '<span class="muted">Nothing to load or unload here.</span>'}</div></div>`;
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
    if (!d) cap = st.phase === 'setup' ? 'Setting up: the dice wait for the first turn.' : 'The dice are waiting for this turn\'s roll.';
    else {
      const sum = a + b;
      cap = `<b>${a} + ${b} = ${sum}.</b> ` + (sum === 7 ? 'A seven: no production, big hands are halved and the roller sails their pirate ship.' : 'Every hex showing ' + sum + ' pays the buildings around it.');
    }
    // who got what from this roll
    let prod = '';
    const pr = d ? production() : null;
    if (pr && !pr.seven) {
      prod = st.players.map((p) => {
        const r = pr.rows[p.id];
        let what = '';
        if (r) {
          what = RES.filter((k) => r.cards[k]).map((k) => `<span class="ic-n">${icon(k, 'sm')}${r.cards[k]}</span>`).join('');
          if (r.gold) what += `<span class="ic-n" title="Gold from a gold field">${icon('gold', 'sm')}${r.gold}</span>`;
          if (r.comp) what += `<span class="ic-n comp" title="Compensation: nothing from a producing hex this roll">${icon('gold', 'sm')}${r.comp}<small>no luck</small></span>`;
        }
        return `<li style="--pc:${pcol(p.id).fill}"><span class="pdot"></span><span class="pr-name">${esc(p.name)}</span><span class="pr-got">${what || '<span class="muted">nothing</span>'}</span></li>`;
      }).join('');
      prod = `<p class="dlg-label">This roll</p><ul class="prod">${prod}</ul>`;
    }
    const bank = RES.map((k) => `<span class="bk r-${k}${st.supply[k] ? '' : ' out'}" title="${LABEL[k]} left in the supply: ${st.supply[k]}">${icon(k, 'sm')}${st.supply[k]}</span>`).join('') +
      `<span class="bk" title="Fish hauls left in the supply: ${st.cargo.fish}">${icon('fish', 'sm')}${st.cargo.fish}</span>`;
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
      `<p class="tray-cap">${cap}</p>` + prod +
      `<div class="supply ep-supply" aria-label="Cards left in the supply">${bank}</div>` + hist
    );
  }

  // who sits where: you, a bot and its level, or another person and whether they are there
  function seatLabel(p) {
    const view = net.on && !backdrop() ? net.view : null;
    if (!view || !view.seats) return `<span class="plevel">${p.bot ? LEVEL_LABEL[p.bot] || p.bot : 'you'}</span>`;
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
    for (const p of st.players) {
      const c = pcol(p.id);
      const v = safe(() => E_.vpBreakdown(st, p.id), { total: 0 });
      const ships = st.ships.filter((s) => s.p === p.id).length;
      const parts = [];
      const nSet = v.settlements / EP.VP.settlement, nHar = v.harbors / EP.VP.harbor;
      if (nSet) parts.push(plural(nSet, 'settlement'));
      if (nHar) parts.push(plural(nHar, 'harbor') + ' (' + v.harbors + ')');
      for (const m of EP.MISSION_IDS) if (v[m]) parts.push(EP.MISSIONS[m].name.replace(/ for the Council/, '') + ' ' + v[m]);
      const tags = EP.MISSION_IDS.filter((m) => E_.missionHolder(st, m) === p.id)
        .map((m) => `<span class="tag gold" title="${esc(EP.MISSIONS[m].tile)}: 1 point for being furthest along ${esc(EP.MISSIONS[m].name)}">${icon(m === 'lairs' ? 'lair' : m, 'sm')} ${esc(EP.MISSIONS[m].tile)}</span>`);
      const ab = safe(() => E_.abilities(st, p.id), { swift: 0, pirate: [], fastgold: 0 });
      if (ab.swift) tags.push(`<span class="tag" title="Swift Voyage: +${ab.swift} movement point${ab.swift > 1 ? 's' : ''} for every ship">${icon('swift', 'sm')} +${ab.swift} MP</span>`);
      if (ab.pirate.length) tags.push(`<span class="tag" title="Pirate Bonus: chases the pirate on ${[6].concat(ab.pirate).join(', ')}">${icon('pirate', 'sm')} ${ab.pirate.join('/')}</span>`);
      if (ab.fastgold) tags.push(`<span class="tag" title="Fast Gold: sell 1 resource for 1 gold, ${ab.fastgold}× per turn">${icon('fastgold', 'sm')} ×${ab.fastgold}</span>`);
      if (st.pirate && st.pirate.p === p.id) tags.push(`<span class="tag bad" title="This player's pirate ship is on the chart">${icon('pirate', 'sm')} pirate out</span>`);
      const pm = st.paired && st.phase === 'play' ? (p.id === st.cur ? pairMark(1) : p.id === secondOf(st) ? pairMark(2) : '') : '';
      rows +=
        `<li class="prow${d.p === p.id && st.phase !== 'over' ? ' acting' : ''}${st.cur === p.id && st.phase !== 'setup' ? ' current' : ''}${pm && p.id !== st.cur ? ' second' : ''}" style="--pc:${c.fill}">` +
        `<div class="prow-top"><span class="pdot"></span><span class="pname">${esc(p.name)}</span>${pm}` +
        `${seatLabel(p)}<span class="pvp" title="Victory points">${v.total}<small>/${st.target}</small></span></div>` +
        `<div class="prow-stats">` +
        `<span title="Resource cards in hand">${icon('cards', 'sm')}${handSize(st, p.id)}</span>` +
        `<span title="Gold coins">${icon('gold', 'sm')}${p.gold}</span>` +
        `<span title="Ships at sea">${icon('ship', 'sm')}${ships}</span>` +
        `<span title="Settlements and harbor settlements">${icon('settlement', 'sm')}${nSet + nHar}</span></div>` +
        (parts.length ? `<div class="vpline">${parts.join(' · ')}${v.tiles ? ' · tiles ' + v.tiles : ''}</div>` : '') +
        (tags.length ? `<div class="prow-tags">${tags.join('')}</div>` : '') +
        `</li>`;
    }
    const goal = st.paired ? 'first to ' + st.target + ' in their own turn or part' : 'first to ' + st.target + ' on their own turn';
    return `<div class="panel-head"><h2>Standings</h2><span class="muted">${goal}</span></div><ul class="prows${st.players.length > 4 ? ' many' : ''}${st.players.length > 6 ? ' lots' : ''}">${rows}</ul>`;
  }

  function missionsHTML() {
    const st = U.state, E_ = E();
    let s = `<div class="panel-head"><h2>Missions</h2><span class="muted">deliver at the Council's anchors</span></div><div class="ep-mis">`;
    for (const m of EP.MISSION_IDS) {
      const M = EP.MISSIONS[m];
      const max = M.vp.length - 1;
      const holder = E_.missionHolder(st, m);
      s += `<div class="ep-mis-track"><div class="ep-mis-head">${icon(m === 'lairs' ? 'lair' : m, 'sm')}<strong>${esc(M.name)}</strong>` +
        `<span class="tag${holder != null ? ' gold' : ''}" title="${esc(M.tile)}: 1 point to whoever is furthest along (at least 1 space); a tie keeps it with whoever got there first">${holder != null ? esc(st.players[holder].name) : 'tile unclaimed'}</span></div>`;
      for (const p of st.players) {
        const pos = st.missions[m][p.id];
        let bar = '';
        for (let i = 1; i <= max; i++) bar += `<span class="${i <= pos ? 'on' : ''}" title="Space ${i}: ${M.vp[i]} point${M.vp[i] === 1 ? '' : 's'}"></span>`;
        s += `<div class="ep-mis-row" style="--pc:${pcol(p.id).fill}"><span class="pdot" title="${esc(p.name)}"></span><div class="ep-mis-bar">${bar}</div>` +
          `<span class="ep-mis-vp" title="${esc(p.name)}: space ${pos} of ${max}, ${M.vp[pos]} points">${pos ? M.vp[pos] + ' VP' : '–'}</span></div>`;
      }
      s += `</div>`;
    }
    return s + `</div>`;
  }

  function logHTML() {
    const st = U.state;
    const names = st.players.map((p) => p.name).sort((a, b) => b.length - a.length);
    const re = new RegExp('\\b(' + names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'g');
    const col = {};
    st.players.forEach((p) => { col[p.name] = (Art.COLORS[p.color] || Art.COLORS.crimson).fill; });
    let out = '';
    let turn = -1;
    for (const en of st.log.slice(-180)) {
      if (en.turn !== turn && en.turn > 0) { turn = en.turn; out += `<li class="lturn">Turn ${turn}</li>`; }
      const text = (en.secret && en.secret[U.me]) || en.text;
      out += `<li class="l-${en.kind || 'info'}">${esc(text).replace(re, (m) => `<b class="pn" style="--pc:${col[m]}">${m}</b>`)}</li>`;
    }
    return out;
  }

  function handHTML() {
    const st = U.state, me = U.me;
    const pl = st.players[me];
    const h = pl.hand;
    const card = (k) => `<div class="chip r-${k}${h[k] ? '' : ' zero'}" title="${LABEL[k]}: ${h[k]}">${icon(k)}<b>${h[k]}</b><span>${LABEL[k]}</span></div>`;
    const n = handSize(st, me);
    const gold = `<div class="chip gold${pl.gold ? '' : ' zero'}" title="Gold coins: ${pl.gold}. Gold is not a card: it is never discarded on a 7.">${icon('gold')}<b>${pl.gold}</b><span>Gold</span></div>`;
    const myTurn = st.phase === 'play' && actorOf(st) === me && st.step === 'action';
    const buys = myTurn ? EP.MAX_GOLD_BUYS - st.flags.goldBuys : EP.MAX_GOLD_BUYS;
    return (
      `<div class="panel-head"><h2>Your hand</h2><span class="muted${n > 7 ? ' over' : ''}" title="On a roll of 7, anyone holding more than 7 resource cards discards half">${plural(n, 'card')} · safe up to 7</span></div>` +
      `<div class="hand-chips ep-hand">${RES.map(card).join('')}${gold}</div>` +
      `<p class="tnote">Gold buys: 2 gold for 1 resource, ${buys} of ${EP.MAX_GOLD_BUYS} left this ${inPart2(st) && st.p2 === me ? 'part' : 'turn'}. Supply: 3 of a kind for 1 resource or 1 gold.</p>`
    );
  }

  function buildHTML(d) {
    const st = U.state, me = U.me;
    const myAction = d.type === 'action' && d.p === me;
    const item = (kind) => {
      const B = BUILD[kind];
      const w = buildWhy(kind);
      const on = ui.mode && ui.mode.type === kind;
      let left = String(w.left);
      if (kind === 'ship' && w.left <= 0) left = '0 · scrap';
      return `<button class="build${on ? ' on' : ''}" data-act="mode" data-mode="${kind}" ${w.why ? `aria-disabled="true" data-why="${esc(B.label + ': ' + w.why.charAt(0).toLowerCase() + w.why.slice(1))}." title="${esc(w.why)}"` : `title="Shortcut: ${B.key}"`}>` +
        `<span class="build-top">${icon(B.ic)}<strong>${B.label}</strong><em title="Left in your supply">${left}</em></span>${U.costHTML(B.cost)}</button>`;
    };
    let s = `<div class="panel-head"><h2>Building costs</h2><span class="muted">pieces left in your supply on each</span></div><div class="builds">`;
    for (const k of Object.keys(BUILD)) s += item(k);
    s += `</div><p class="tnote costs-note">A harbor settlement replaces one of your coastal settlements. Settlers and crews start on a harbor settlement or a ship beside one. Extra move: ${U.costHTML(COST.extra_move)} for +2 MP.</p>`;
    const step = d.p === me ? d.type : '';
    const two = inPart2(st) && st.p2 === me;
    const primary = step === 'roll' ? btn('Roll', 'roll', 'primary', 'title="Shortcut: R"')
      : step === 'action' ? btn('To movement', 'end', 'primary', 'title="Shortcut: E"')
        : step === 'movement' ? btn(two ? 'End your part' : 'End turn', 'end', 'primary', 'title="Shortcut: E"') : btn('End turn', 'end', 'primary', 'disabled');
    s += `<div class="me-actions">` +
      `<button class="btn" data-act="open-trade" ${myAction ? (two ? 'title="As player 2 you trade with the supply only. Shortcut: T"' : 'title="Shortcut: T"') : 'aria-disabled="true" data-why="You can trade in your own action phase, after rolling (as player 2, with the supply only)." title="Only in your own action phase"'}>${icon('swap', 'sm')} Trade</button>` +
      `<button class="btn" data-act="hint" ${d.p === me && st.phase !== 'over' ? 'title="Shortcut: H"' : 'disabled'}>${icon('bulb', 'sm')} Hint</button>` +
      primary + `</div>` +
      `<p class="tnote keys">Keys: R roll · E next phase / end turn · T trade · H hint · D B U S N C build · F fish · W extra move · X chase · Q next ship · Esc cancel</p>`;
    return s;
  }

  function fleetHTML(d) {
    const st = U.state, me = U.me, E_ = E();
    const pc = E_.pieces(st, me);
    const ab = E_.abilities(st, me);
    const moving = d.type === 'movement' && d.p === me;
    const sel = moving ? selShip() : null;
    const mpBase = EP.SHIP_MP + ab.swift;
    let s = `<div class="panel-head"><h2>Your fleet</h2><span class="muted">${mpBase} MP per ship${ab.swift ? ' (Swift Voyage)' : ''} · +2 for 1 wool</span></div><div class="ep-fleet">`;
    const ships = myShips();
    if (!ships.length) s += `<p class="empty">No ships at sea. Build one beside a harbor settlement for ${U.costHTML(COST.ship)}.</p>`;
    for (const sh of ships) {
      const mp = E_.shipMP(st, sh.id);
      const state = moving ? (sh.done ? 'done' : sh.moved ? 'sailing' : 'ready') : '';
      const ready = moving && E_.battleReady(st, me).includes(sh.id);
      s += `<button class="ep-shiprow${sel && sel.id === sh.id ? ' sel' : ''}" data-act="sel-ship" data-id="${sh.id}" ${moving ? '' : 'aria-disabled="true"'} title="${esc(U.shipName(st, sh.id) + ': ' + cargoWords(sh.cargo))}">` +
        `<span class="ship-ic" style="color:${pcol(me).fill}">${icon('ship')}</span><strong>${esc(U.shipName(st, sh.id))}</strong>` +
        `<span class="sb-cargo">${sh.cargo.length ? cargoIcons(sh.cargo) : '<span class="muted">empty</span>'}</span>` +
        (state ? `<span class="tag">${state}</span>` : '') + (sh.extra ? '<span class="tag">+2</span>' : '') + (ready ? `<span class="tag bad" title="Battle-ready: may chase the pirate">${icon('pirate', 'sm')}</span>` : '') +
        `<span class="mp" title="${moving ? 'Movement points left' : 'Movement points per turn'}">${mp}<small> MP</small></span></button>`;
    }
    const harbors = ownHarbors().map((v) => st.buildings[v]);
    if (harbors.length) {
      s += `<p class="dlg-label">Harbor settlements</p><div class="ep-harbors">` + harbors.map((b, i) =>
        `<span class="ep-harborrow" title="${esc('Harbor ' + (i + 1) + ': ' + (b.cargo.length ? cargoWords(b.cargo) : 'empty quay'))}">${icon('harbor', 'sm')} Harbor ${i + 1}: ${b.cargo.length ? cargoIcons(b.cargo) : '<span class="muted">empty quay</span>'}</span>`).join('') + `</div>`;
    }
    s += `</div><p class="dlg-label">In your supply</p><div class="ep-pieces">` +
      [['roads', 'road', 'Roads'], ['settlements', 'settlement', 'Settlements'], ['harbors', 'harbor', 'Harbors'], ['ships', 'ship', 'Ships'], ['settlers', 'settler', 'Settlers'], ['crews', 'crew', 'Crews']]
        .map(([k, ic, name]) => `<span class="ep-piece${pc[k] ? '' : ' none'}" title="${name} left: ${pc[k]} of ${EP.LIMITS[k]}">${icon(ic, 'sm')}<b>${pc[k]}</b>${name}</span>`).join('') + `</div>`;
    const abil = [];
    if (ab.swift) abil.push(`<span class="ability" title="${esc(EP.SPICE.swift.text)}">${icon('swift', 'sm')} Swift Voyage +${ab.swift}</span>`);
    if (ab.pirate.length) abil.push(`<span class="ability" title="${esc(EP.SPICE.pirate.text)}">${icon('pirate', 'sm')} Pirate Bonus ${ab.pirate.join(', ')}</span>`);
    if (ab.fastgold) abil.push(`<span class="ability" title="${esc(EP.SPICE.fastgold.text)}">${icon('fastgold', 'sm')} Fast Gold ×${ab.fastgold}</span>`);
    s += `<p class="dlg-label">Spice abilities</p>` + (abil.length ? `<div class="chips">${abil.join('')}</div>` : `<p class="empty">None yet: land a crew on a spice farm to gain its ability.</p>`);
    return s;
  }

  // what a hinted action points at on the chart
  function hintMarks(a) {
    if (!a) return null;
    const m = { verts: [], edges: [], hexes: [], ships: [] };
    if (a.v != null) m.verts.push(a.v);
    if (a.e != null) m.edges.push(a.e);
    if (a.hex != null) m.hexes.push(a.hex);
    if (a.ship != null) m.ships.push(a.ship);
    if (a.scrap != null) m.ships.push(a.scrap);
    if (a.to && a.to.v != null) m.verts.push(a.to.v);
    if (a.to && a.to.ship != null) m.ships.push(a.to.ship);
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
    const sel = d.type === 'movement' && d.p === U.me ? selShip() : null;
    boardEl.innerHTML = Board.render(st, {
      targets, fresh: ui.fresh, me: U.me, pulseNum: ui.pulse,
      selectedShip: sel ? sel.id : ui.mode && ui.mode.type === 'ship' && ui.mode.scrap != null ? ui.mode.scrap : null,
      marks: ui.hint && hintMarks(ui.hint.action),
    });
    boardEl.classList.toggle('targeting', !!(onV || onE || onH || onS));
    $('#board-wrap').classList.toggle('zoomed', ui.zoom > 1);
    $('#banner').innerHTML = bannerHTML(d);
    $('#tray').innerHTML = trayHTML();
    $('#standings').innerHTML = standingsHTML(d);
    $('#missions').innerHTML = missionsHTML();
    const logEl = $('#log-list');
    logEl.innerHTML = logHTML();
    logEl.scrollTop = logEl.scrollHeight;
    $('#hand').innerHTML = handHTML();
    $('#build').innerHTML = buildHTML(d);
    $('#fleet').innerHTML = fleetHTML(d);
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
    roll: () => U.act({ type: 'roll' }),
    end() {
      const d = decision();
      ui.mode = null;
      if (d.p !== U.me) return;
      if (d.type === 'action') U.act({ type: 'end_actions' });
      else if (d.type === 'movement') { ui.sel = null; U.act({ type: 'end_turn' }); }
      else if (d.type === 'roll') U.act({ type: 'roll' });
    },
    mode(ds) {
      ui.mode = ui.mode && ui.mode.type === ds.mode ? null : { type: ds.mode, scrap: null };
      U.render();
    },
    'mode-off': () => { ui.mode = null; U.render(); },
    'pick-scrap'(ds) { if (ui.mode && ui.mode.type === 'ship') { ui.mode.scrap = parseInt(ds.id, 10); U.render(); } },
    'place-piece'(ds) {
      const m = ui.mode;
      if (!m || (m.type !== 'settler' && m.type !== 'crew')) return;
      const g = pieceGroups(m.type)[ds.key];
      if (g) placePiece(m.type, g);
    },
    'sel-ship'(ds) {
      const d = decision();
      if (d.type !== 'movement' || d.p !== U.me) return;
      ui.sel = parseInt(ds.id, 10);
      U.render();
    },
    'next-ship'() {
      const list = myShips();
      if (!list.length) return;
      const i = list.findIndex((s) => s.id === ui.sel);
      ui.sel = list[(i + 1) % list.length].id;
      U.render();
    },
    'buy-move': (ds) => U.act({ type: 'buy_move', ship: parseInt(ds.ship, 10) }),
    chase: (ds) => U.act({ type: 'chase', ship: parseInt(ds.ship, 10) }),
    fish: () => U.act({ type: 'fish_roll' }),
    load(ds) {
      let a = null;
      try { a = JSON.parse(ds.a); } catch (err) { return; }
      U.act(a);
    },
    zoom(ds) {
      const steps = [1, 1.6, 2.2];
      const i = Math.max(0, Math.min(steps.length - 1, steps.indexOf(ui.zoom) + parseInt(ds.z, 10)));
      if (steps[i] === ui.zoom) return;
      const sc = document.querySelector('.board-scroll');
      // keep the middle of what you were looking at in the middle
      const zoomed = sc && sc.scrollWidth > sc.clientWidth + 2;
      const cx = zoomed ? (sc.scrollLeft + sc.clientWidth / 2) / sc.scrollWidth : 0.5;
      const cy = zoomed ? (sc.scrollTop + sc.clientHeight / 2) / sc.scrollHeight : 0.5;
      ui.zoom = steps[i];
      U.settings.zoom = ui.zoom;
      save();
      U.render();
      if (sc) { sc.scrollLeft = cx * sc.scrollWidth - sc.clientWidth / 2; sc.scrollTop = cy * sc.scrollHeight - sc.clientHeight / 2; }
    },
    hint() {
      const st = U.state;
      if (st.phase === 'over' || decision().p !== U.me) return;
      const show = (h) => {
        ui.hint = h ? { text: h.why || h.text || 'This is what the strongest bot would do.', action: h.action || null } : { text: 'No advice is available for this decision yet.', action: null };
        U.render();
      };
      if (net.on) { EP.Net.hint().then((r) => { if (r) show(r.hint); }); return; } // the server advises on its own copy
      let h = null;
      try { h = EP.Bots && EP.Bots.hint ? EP.Bots.hint(st, U.me) : null; } catch (err) { console.error(err); }
      show(h);
    },
    'hint-x': () => { ui.hint = null; U.render(); },
    'hint-do'() {
      const a = ui.hint && ui.hint.action;
      ui.hint = null;
      ui.mode = null;
      if (a && a.type === 'move_ship') ui.sel = a.ship;
      if (a && a.type === 'offer_trade') U.offerTrade(a); // the answer may take a while when a person is asked
      else if (a) U.act(a);
      else U.render();
    },
  });

  function boardClick(el) {
    const t = Board.targetOf(el);
    if (!t) return;
    if (t.kind === 'vertex' && onV) onV(t.id);
    else if (t.kind === 'edge' && onE) onE(t.id);
    else if (t.kind === 'hex' && onH) onH(t.id);
    else if (t.kind === 'ship' && onS) onS(t.id);
  }
  U.boardClick = boardClick;

  U.init = function () {
    document.addEventListener('click', (ev) => {
      const tg = ev.target.closest('.tgt');
      if (tg && tg.closest('#board')) { if (!ui.busy) boardClick(tg); return; }
      const el = ev.target.closest('[data-act]');
      if (!el || el.disabled || ui.busy) return; // nothing is sent twice while a request is out
      if (el.dataset.why) { U.toast(el.dataset.why, ''); return; } // greyed-out controls explain themselves
      const fn = ACT[el.dataset.act];
      if (fn) fn(el.dataset, el, ev);
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        if (ui.modal && !ui.modal.locked && ACT['close-modal']) ACT['close-modal']();
        else if (ui.mode) { ui.mode = null; U.render(); }
        else if (ui.hint) { ui.hint = null; U.render(); }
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
      if (d.p !== U.me) return;
      const k = ev.key.toLowerCase();
      const press = (sel) => { const b = document.querySelector(sel); if (b) b.click(); };
      const BKEY = { d: 'road', b: 'settlement', u: 'harbor', s: 'ship', n: 'settler', c: 'crew' };
      if (k === 'r' && d.type === 'roll') ACT.roll();
      else if (k === 'e' && (d.type === 'action' || d.type === 'movement')) ACT.end();
      else if (k === 't' && d.type === 'action') ACT['open-trade']();
      else if (k === 'h') ACT.hint();
      else if (d.type === 'action' && BKEY[k]) press(`[data-act="mode"][data-mode="${BKEY[k]}"]`);
      else if (d.type === 'movement' && k === 'f') press('#banner [data-act="fish"]');
      else if (d.type === 'movement' && k === 'w') press('#banner [data-act="buy-move"]');
      else if (d.type === 'movement' && k === 'x') press('#banner [data-act="chase"]');
      else if (d.type === 'movement' && k === 'q') ACT['next-ship']();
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
