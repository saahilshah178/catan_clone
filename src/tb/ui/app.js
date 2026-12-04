/* Traders & Barbarians — the table: game loop, board targets, banner and side panels.
 * Forked from the Oakhaven table (src/classic/ui/app.js): the same look, shortcuts, bot pacing and save.
 *
 * SCENARIO UI PLUG-INS. A file src/tb/ui/sc_<id>.js (loaded after this one and dialogs.js) registers
 *   TB.UI.scenarios[id] = {
 *     claims: ['t', ...],                      action and decision types it handles itself: they are left out
 *                                              of the generic chooser and the "Island actions" panel
 *     layers(ctx, state) -> { tiles, marks, edges, pieces, top: svg string, hide: ['knights', ...] }
 *                                              extra board layers (ctx: S, T, PK, Art, hx/hy/vx/vy/ex/ey(id),
 *                                              colorOf(p), nameOf(p), edgeAngle(e), view, box; see board.js)
 *     panels(state, me, d) -> [{ id, title, html, note? }]   extra panels under your hand
 *     actions(state, me, d) -> [{ label, act?: action, run?: fn(), why?: string, primary?, icon?, banner? }]
 *                                              buttons in the building panel (banner: also on the banner)
 *     decisions: { type: (d, state, me) -> { title, body, actions, cls?, peekable? } | null }
 *                                              a dialog for one of its pending decisions
 *     targets(state, d, me, ui) -> { verts, edges, hexes, onV(v), onE(e), onH(h) } | null
 *                                              board click targets (for its decisions or its ui.mode types)
 *     banner(state, d, me) -> { title, detail, btns } | null   the banner text for its decisions
 *     standings(state, p) -> html              an extra line in a player's standings row
 *     ACT: { name(ds, el, ev) }                click handlers for data-act="name" in its own html
 *     onLog(entries, state, me)                the new log entries after each move (toasts of its own)
 *     logIcon(entry, state, me) -> html        a small picture in front of a log line
 *     builds(state, me, d) -> html             extra cost cards in the building panel (class "build")
 *     modals: { type: (m, state, me) -> dialog } dialogs for its own ui.modal types
 *   }
 * Until a plug-in claims them, every action and decision the core UI does not know is still playable: see
 * the generic chooser (U.genericActions, decisions with no dialog of their own, and the Island actions
 * panel), built from TB.E.actions(state); actions with v / e / hex are clickable on the board. */
(function (root) {
  'use strict';
  const BH = root.BH, TB = root.TB;
  const Art = TB.Art, Board = TB.Board;
  const U = (TB.UI = TB.UI || {});
  U.scenarios = U.scenarios || {};
  const E = () => TB.E; // the engine may load after this file in development builds
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const icon = Art.icon;
  const RES = TB.RES;
  const LABEL = TB.LABEL;
  const low = (k) => (LABEL[k] || String(k)).toLowerCase();
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
  U.esc = esc;
  U.low = low;
  U.plural = plural;

  U.state = null;
  U.me = 0;
  const ui = (U.ui = {
    mode: null, modal: null, hint: null, logN: -1, fresh: { verts: {}, edges: {} }, pulse: null,
    timer: null, pick: {}, pickKey: '', trade: null, peek: false, overSeen: false, rollAnim: false,
    zoom: 1, busy: false, counter: null, myCounter: null, scButtons: [], neutralPick: null,
  });
  // Online play (a later net.js): while `on` is true the server owns the game, U.state is its view and
  // U.me our seat; `solo` keeps the local game we left. Nothing here talks to a server by itself.
  const net = (U.net = { on: false, solo: null, view: null, v: -1, code: null });
  U.canOnline = () => !root.BH_NO_ONLINE && !!root.location && root.location.protocol !== 'file:' && !!(TB.Net && TB.Net.boot);
  // online, in the lobby or while rejoining, the table on screen is only a backdrop: nobody is to move on it
  const decision = () => (net.on && !(net.view && net.view.state) ? { type: 'wait', player: -1 } : E().decision(U.state));
  U.decision = decision;
  U.settings = {
    speed: 'normal', name: 'Player', color: 'crimson', players: 4, levels: ['medium', 'medium', 'medium', 'medium', 'medium', 'medium', 'medium'],
    scenario: 'base', variants: { friendlyRobber: false, ports: false, events: false, two: false },
    shuffleTiles: true, shuffleNumbers: true, numberMode: 'spiral', shufflePorts: true, fair: true, target: 0, strictPhases: false,
  };
  const SPEED = { relaxed: 1100, normal: 560, fast: 220, instant: 0 };
  // the rivals, seat by seat; the fifth to eighth seats take the names the room server gives them online
  U.BOT_NAMES = ['Wren', 'Osric', 'Maud', 'Quill', 'Rosa', 'Silas', 'Thea'];
  U.PLAYER_COUNTS = [4, 5, 6, 7, 8];
  U.MAX_RIVALS = 7;
  const LEVEL_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
  U.LEVEL_LABEL = LEVEL_LABEL;
  U.SCENARIO_NOTES = {
    base: 'The island you know, with any of the variants below.',
    fishing: 'A lake and six fishing grounds: catch fish and spend them on roads, cards and favours.',
    rivers: 'Build bridges over two rivers and earn gold; the richest score, the poorest lose points.',
    caravans: 'Merchant trains leave the watering hole; wagons beside your buildings are worth points.',
    barbarians: 'Barbarians land on the coast. Send knights from the castle to drive them off.',
    traders: 'Drive your wagon between the quarry, glassworks and castle to deliver goods for gold and points.',
  };
  // what the 5–6 extension changes on each island (the New game dialog and the lobby say it in a line)
  U.BIG_NOTES = {
    base: 'a 30-hex island with two deserts, 28 number discs and 11 ports',
    fishing: 'two lakes and eight fishing grounds on a 30-hex island',
    rivers: 'three rivers with ten bridge sites on a 30-hex island',
    caravans: 'two watering holes and six merchant trains on a 30-hex island',
    barbarians: 'two castles and two deserts on a 30-hex island; a barbarian roll of 5 or 9 lands on two coasts',
    traders: 'a 37-hex island: three quarries, three glassworks and the castle in the middle',
  };
  // and what this project's own 7-8 box changes (the 44-hex island; 52 hexes for Traders & Barbarians)
  U.HUGE_NOTES = {
    base: 'a 44-hex island with two deserts, 42 number discs and 13 ports',
    fishing: 'two lakes and ten fishing grounds on a 44-hex island',
    rivers: 'four rivers with fourteen bridge sites on a 44-hex island',
    caravans: 'three watering holes and nine merchant trains on a 44-hex island',
    barbarians: 'three castles and a desert on a 44-hex island; a barbarian roll of 3, 4, 5, 9, 10 or 11 lands on two coasts',
    traders: 'a 52-hex island: three quarries, three glassworks and two castles in the middle',
  };
  // the line for a table of `n` (5 to 8) in the New game dialog and the lobby
  U.tableNote = (scen, n) => (n >= 7 ? U.HUGE_NOTES[scen] : U.BIG_NOTES[scen]) || 'the bigger island';
  // how far on player 2 sits: three seats, four with seven or eight
  U.pairOffset = (st) => (st && st.huge ? 4 : 3);
  U.seatsOn = (st) => (st && st.huge ? 'four' : 'three') + ' seats on';
  U.plug = () => (U.state && U.scenarios[U.state.scenario]) || {};
  const plug = U.plug;
  const mcfg = (k, dflt) => { const m = TB.SC && U.state && TB.SC[U.state.scenario]; return m && m[k] !== undefined ? m[k] : dflt; };
  U.mcfg = mcfg;
  U.awardOn = (k) => Board.cfgOn(U.state, k);

  // ------------------------------------------------------------ the paired turn (5–8 players)
  /* With five to eight players every turn has two parts: player 1 (state.cur) plays a whole turn, then player 2
   * (state.p2, three seats on; four with seven or eight) takes an action phase of building and supply trades.
   * These read the engine fields and stand in for the engine helpers in saves from before they existed. */
  const actorOf = (st) => (st && st.p2 != null ? st.p2 : st ? st.cur : -1);
  U.actor = actorOf;
  U.secondOf = (st) => (st && st.paired ? safeSecond(st) : -1);
  function safeSecond(st) {
    try { return TB.E.second ? TB.E.second(st) : (st.cur + U.pairOffset(st)) % st.players.length; } catch (err) { return -1; }
  }
  // is the human player 2 right now, taking their part of someone else's turn?
  U.asSecond = (st, d) => !!(st && st.p2 != null && d && d.player === st.p2 && d.player === U.me && st.phase !== 'over');
  U.P2_TRADE_WHY = 'As player 2 you trade with the supply only, not with other players.';
  // a small "1" / "2" marker by a name during a paired turn
  U.pairMark = function (st, p) {
    if (!st || !st.paired || st.phase === 'setup' || st.phase === 'over') return '';
    if (p === st.cur) return `<span class="tb-pm one${st.p2 == null ? ' on' : ''}" title="Player 1 this turn: a full turn, rolling and trading with anyone">1</span>`;
    if (p === U.secondOf(st)) return `<span class="tb-pm two${st.p2 != null ? ' on' : ''}" title="Player 2 this turn: after player 1, builds and trades with the supply only">2</span>`;
    return '';
  };

  // ------------------------------------------------------------ storage
  const SAVE = 'traders.save', SETTINGS = 'traders.settings';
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
  const playable = (st) => !!(st && st.version === 1 && st.game === 'traders' && st.players && st.hexes && st.grid && TB.SCENARIOS.concat(Object.keys(TB.SC || {})).includes(st.scenario));
  U.playable = playable;

  // ------------------------------------------------------------ small shared helpers
  U.listCards = function (o) {
    const parts = [];
    for (const k of RES.concat(['gold'])) if (o && o[k]) parts.push(o[k] + ' ' + low(k));
    return parts.length ? parts.join(', ') : 'nothing';
  };
  U.costHTML = function (cost) {
    let s = '';
    for (const k of RES) for (let i = 0; i < (cost[k] || 0); i++) s += icon(k, 'sm');
    if (cost.gold) s += `<span class="goldn">${icon('gold', 'sm')}${cost.gold}</span>`;
    return `<span class="cost">${s}</span>`;
  };
  U.colorOf = (p) => Board.colorOf(U.state, p);
  U.nameOf = (p) => Board.nameOf(U.state, p);
  U.pname = function (p) {
    return `<b class="pn" style="--pc:${U.colorOf(p).fill}">${esc(U.nameOf(p))}</b>`;
  };
  /* Toasts: a short stack at the bottom of the screen (styles.css keeps it clear of the banner), at most
   * TOAST_MAX on show; the oldest gives way to a new one, and a busy moment shortens each one's stay. The
   * same words twice in a row (a greyed button clicked again) refresh the toast on show instead of stacking. */
  const TOAST_MAX = 3;
  function dropToast(t, now) {
    clearTimeout(t.tbTimer);
    if (now) { t.remove(); return; }
    if (t.classList.contains('out')) return;
    t.classList.add('out');
    setTimeout(() => t.remove(), 400);
  }
  function pushToast(fill, kind, rich) {
    const el = $('#toast');
    if (!el) return;
    const t = document.createElement('div');
    t.className = 'toast ' + (rich ? 'tb-rich ' : '') + (kind || '');
    fill(t);
    const live = Array.from(el.children).filter((x) => !x.classList.contains('out'));
    const last = live[live.length - 1];
    const life = () => Math.round((kind === 'err' ? 3200 : 4200) * (live.length >= 2 ? 0.7 : 1));
    if (last && last.className === t.className && last.innerHTML === t.innerHTML) {
      clearTimeout(last.tbTimer);
      last.tbTimer = setTimeout(() => dropToast(last), life());
      return;
    }
    el.appendChild(t);
    live.push(t);
    while (live.length > TOAST_MAX) dropToast(live.shift(), true);
    for (const x of el.querySelectorAll('.toast.out')) x.remove();
    t.tbTimer = setTimeout(() => dropToast(t), life());
  }
  /* A log line about you, told to you: "Player takes 1 wood from Wren." -> "You take 1 wood from Wren.",
   * "Wren takes 1 wood from Player." -> "Wren takes 1 wood from you." (only the plain patterns the log uses) */
  U.toYou = function (text, me) {
    const n = U.nameOf(me);
    if (!n || !text) return text;
    const rx = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let t = String(text);
    const lead = new RegExp('^' + rx(n) + ' (takes|gives|discards|receives|collects|loses) ');
    t = t.replace(lead, (m0, v) => 'You ' + ({ takes: 'take', gives: 'give', discards: 'discard', receives: 'receive', collects: 'collect', loses: 'lose' })[v] + ' ');
    t = t.replace(new RegExp(' (from|to) ' + rx(n) + '([.,!])'), ' $1 you$2');
    return t;
  };
  U.toast = function (msg, kind) { pushToast((t) => { t.textContent = msg; }, kind, false); };
  // a toast that may carry pictures (the scenario plug-ins use it)
  U.toastHTML = function (html, kind) { pushToast((t) => { t.innerHTML = html; }, kind, true); };
  const btn = (label, act, cls, attrs) => `<button class="btn ${cls || ''}" data-act="${act}" ${attrs || ''}>${label}</button>`;
  U.btn = btn;
  const topo = () => TB.topo(U.state.grid, U.state.extras);
  U.topo = topo;
  const handSize = (st, p) => (p < st.players.length ? E().sumHand(st.players[p].hand) : 0);
  U.handSize = handSize;
  const afford = (st, p, cost) => E().canAfford(st, p, cost);
  U.afford = afford;
  const cost = (kind) => E().cost(U.state, U.me, kind);
  U.cost = cost;
  // points everyone at the table can count; your own hidden victory point cards are added for you
  U.visibleVP = (st, p) => (p === U.me || st.phase === 'over' ? E().vp(st, p) : E().publicVp(st, p));
  const pipsAt = (v) => {
    const st = U.state;
    return topo().verts[v].hexes.reduce((n, h) => {
      const hx = st.hexes[h];
      if (!hx || hx.terrain === 'sea') return n;
      const res = TB.TERRAIN[hx.terrain] && TB.TERRAIN[hx.terrain].res;
      return n + (res ? E().hexNums(hx).reduce((m, x) => m + (BH.PIPS[x] || 0), 0) : 0);
    }, 0);
  };
  U.pipsAt = pipsAt;
  const safe = (fn, dflt) => { try { const r = fn(); return r == null ? dflt : r; } catch (err) { return dflt; } };
  U.safe = safe;
  const DEV_NAME = (c) => { const d = safe(() => E().devDef(U.state, c), null); return (d && d.name) || (TB.DEV[c] && TB.DEV[c].name) || c; };
  U.DEV_NAME = DEV_NAME;
  const DEV_ICON = { knight: 'army', victory_point: 'star', road_building: 'road', invention: 'cards', monopoly: 'swap', capture: 'prisoner', knighthood: 'horseknight', swift_knight: 'horseknight', treason: 'barbarian', swift_journey: 'wagon' };
  U.DEV_ICON = DEV_ICON;
  const humanize = (t) => { const s = String(t).replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
  U.humanize = humanize;

  // a few words on where a corner, a path or a hex is, for buttons and labels
  const terrWord = (h) => {
    const hx = U.state.hexes[h];
    if (!hx) return '';
    const t = TB.TERRAIN[hx.terrain];
    const ns = E().hexNums(hx);
    return (t ? t.name : hx.terrain).toLowerCase() + (ns.length && hx.terrain !== 'lake' ? ' ' + ns.join('/') : '');
  };
  U.hexWord = terrWord;
  U.vertWord = (v) => {
    const vx = topo().verts[v];
    if (!vx) return 'a corner';
    if (vx.plaza != null) return 'the plaza of the ' + terrWord(vx.plaza);
    const ws = vx.hexes.filter((h) => U.state.hexes[h] && U.state.hexes[h].terrain !== 'sea').map(terrWord);
    return 'the corner by ' + (ws.join(', ') || 'the sea');
  };
  U.edgeWord = (e) => {
    const ed = topo().edges[e];
    if (!ed) return 'a path';
    const ws = ed.hexes.filter((h) => U.state.hexes[h] && U.state.hexes[h].terrain !== 'sea').map(terrWord);
    return 'the path by ' + (ws.join(' and ') || 'the sea') + (ws.length === 1 ? ' (coast)' : '');
  };
  /* What a `from` / `to` number of an action names: an edge ('e'), a hex ('hex'), a corner ('v') or, when
   * nothing says otherwise, a player. Scenario plug-ins may extend U.SPOT_KIND. */
  U.SPOT_KIND = {
    knight_move: 'e', commodity_barbarian: 'e', treason_move: 'hex', wagon_move: 'e',
    move_barbarian: (st) => (st.scenario === 'traders' ? 'e' : 'hex'),
  };
  U.spotKind = function (a) {
    const k = U.SPOT_KIND[a.t];
    return typeof k === 'function' ? k(U.state, a) : k || null;
  };
  const spotWord = (kind, v) => (v == null || v < 0 ? (kind === 'hex' ? 'the supply' : 'nowhere') : kind === 'e' ? U.edgeWord(v) : kind === 'hex' ? 'the ' + terrWord(v) : U.vertWord(v));
  /* A plain description of any action object, for the generic chooser. */
  U.describe = function (a) {
    if (!a) return '';
    const st = U.state;
    const KNOWN = { end_turn: 'End your turn', roll: 'Roll the dice', skip: 'Skip', buy_dev: 'Buy a development card' };
    if (KNOWN[a.t]) return KNOWN[a.t];
    const kind = U.spotKind(a);
    const seatsN = st.players.length + (st.neutrals || []).length;
    const parts = [];
    for (const k of Object.keys(a)) {
      if (k === 't') continue;
      const v = a[k];
      if (k === 'v') parts.push(U.vertWord(v));
      else if (k === 'e') parts.push(U.edgeWord(v));
      else if (k === 'hex' || k === 'h') parts.push(v >= 0 ? 'the ' + terrWord(v) : 'off the board');
      else if ((k === 'from' || k === 'to') && kind && typeof v === 'number') parts.push(k + ' ' + spotWord(kind, v));
      else if (k === 'n' && typeof v === 'number') parts.push('for ' + U.nameOf(v));
      else if (['to', 'target', 'p', 'q', 'player', 'victim', 'from'].includes(k) && typeof v === 'number' && v >= 0 && v < seatsN) parts.push((k === 'from' ? 'from ' : k === 'to' ? 'to ' : '') + U.nameOf(v));
      else if (k === 'card') parts.push(DEV_NAME(v));
      else if (typeof v === 'string') parts.push(LABEL[v] ? low(v) : humanize(v).toLowerCase());
      else if (Array.isArray(v)) parts.push(humanize(k).toLowerCase() + ' ' + v.map((x) => (typeof x === 'string' && LABEL[x] ? low(x) : typeof x === 'number' ? x : JSON.stringify(x))).join(' + '));
      else if (v && typeof v === 'object') parts.push(U.listCards(v));
      else if (typeof v === 'boolean') parts.push(humanize(k).toLowerCase() + ': ' + (v ? 'yes' : 'no'));
      else parts.push(humanize(k).toLowerCase() + ' ' + v);
    }
    return humanize(a.t) + (parts.length ? ': ' + parts.join(', ') : '');
  };
  const LOC = (a) => (a.v != null ? 'v' : a.e != null ? 'e' : a.hex != null && a.hex >= 0 ? 'hex' : null);
  U.locOf = LOC;
  // an action with a "from" spot and a "to" spot, chosen on the board in two clicks
  const twoStep = (a) => !LOC(a) && a.from != null && a.to != null && a.from >= 0 && !!U.spotKind(a);
  U.boardable = (a) => !!(LOC(a) || twoStep(a));

  // ------------------------------------------------------------ game lifecycle
  U.isTwo = () => !!U.settings.variants.two;
  U.newGameOptions = function (seed) {
    const s = U.settings;
    const v = Object.assign({ friendlyRobber: false, ports: false, events: false, two: false }, s.variants);
    const colors = Object.keys(Art.COLORS).filter((c) => c !== s.color);
    const players = [{ name: (s.name || 'Player').slice(0, 14), color: s.color, bot: null }];
    const n = v.two ? 1 : U.playerCount() - 1;
    for (let i = 0; i < n; i++) players.push({ name: U.BOT_NAMES[i], color: colors[i], bot: s.levels[i] || 'medium' });
    const o = {
      seed, players, scenario: TB.SCENARIOS.includes(s.scenario) || (TB.SC && TB.SC[s.scenario]) ? s.scenario : 'base', variants: v, strictPhases: !!s.strictPhases,
      board: { shuffleTiles: s.shuffleTiles, shuffleNumbers: s.shuffleNumbers !== false, numberMode: s.numberMode === 'random' ? 'random' : 'spiral', shufflePorts: s.shufflePorts, fair: s.fair },
    };
    if (s.target) o.target = s.target;
    return o;
  };
  // how many play (Catan for Two aside): 4 to 8
  U.playerCount = () => (U.PLAYER_COUNTS.includes(U.settings.players) ? U.settings.players : 4);
  U.defaultTarget = function (scenario, variants) {
    const m = TB.SC && TB.SC[scenario];
    return ((m && m.target) || TB.TARGETS[scenario] || TB.TARGET) + (variants && variants.ports ? TB.PORTS_TARGET_BONUS : 0);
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

  /* The sequence number of log entry i. A scenario's log extras may reuse the field `n` for a count of their own
   * (Fishing: "draws 2 fish tokens" carries n: 2), so an entry whose n does not follow the one before it is
   * numbered from its nearest well-numbered predecessor instead. */
  const effN = (log, i) => {
    let k = i;
    while (k > 0 && !(log[k].n > log[k - 1].n)) k--;
    return log[k].n + (i - k);
  };
  U.effN = effN;
  const lastN = (st) => (st && st.log && st.log.length ? effN(st.log, st.log.length - 1) : st ? (st.seq || 0) - 1 : -1);
  function resetUi() {
    clearTimeout(ui.timer);
    Object.assign(ui, {
      mode: null, modal: null, hint: null, logN: lastN(U.state), fresh: { verts: {}, edges: {} }, pulse: null,
      pick: {}, pickKey: '', trade: null, peek: false, overSeen: false, rollAnim: false, counter: null, myCounter: null, neutralPick: null,
    });
  }
  U.resetUi = resetUi;

  U.boot = function () {
    const saved = store.get(SETTINGS);
    if (saved) Object.assign(U.settings, saved);
    const sv = U.settings.variants;
    if (sv && sv.harbors != null) { if (sv.ports == null) sv.ports = !!sv.harbors; delete sv.harbors; } // the variant's name before it was `ports`
    U.settings.variants = Object.assign({ friendlyRobber: false, ports: false, events: false, two: false }, U.settings.variants || {});
    // settings from before five to eight players had fewer levels and no player count
    const lv = Array.isArray(U.settings.levels) ? U.settings.levels.filter((l) => LEVEL_LABEL[l]) : [];
    U.settings.levels = lv.concat(new Array(U.MAX_RIVALS).fill('medium')).slice(0, U.MAX_RIVALS);
    if (!U.PLAYER_COUNTS.includes(U.settings.players)) U.settings.players = 4;
    if (!TB.SCENARIOS.includes(U.settings.scenario)) U.settings.scenario = 'base';
    if ([1, 1.6, 2.2].includes(U.settings.zoom)) ui.zoom = U.settings.zoom;
    if (!TB.E || !TB.E.newGame) {
      $('#banner').innerHTML = `<div class="banner-row"><div class="banner-text"><strong>The rules engine is missing</strong><span>This build of Traders &amp; Barbarians has no engine.</span></div></div>`;
      return;
    }
    const st = store.get(SAVE);
    let resumed = false;
    if (playable(st)) {
      try {
        if (E().migrate(st)) store.set(SAVE, st);
        U.state = st;
        if (!st.log) st.log = [];
        U.me = 0;
        E().decision(st);
        resetUi();
        U.render();
        schedule();
        resumed = true;
      } catch (err) { console.error(err); }
    }
    if (!resumed) {
      // first visit: lay out an island, then offer the options straight away
      U.newGame();
      ui.modal = { type: 'new', seed: U.state.seed, first: true };
      clearTimeout(ui.timer);
      U.render();
    }
    if (U.canOnline()) TB.Net.boot(); // a stored room or an invite link takes over from here
  };

  // The one way a move is made: the engine applies it at once, the bots answer any trade offer, and
  // the promise settles after the table has been redrawn, with true if the move went through.
  U.act = function (a) {
    if (ui.busy) return Promise.resolve(false);
    if (net.on && TB.Net) return TB.Net.act(a);
    let r;
    try { r = E().tryApply(U.state, a); } catch (err) { console.error(err); r = { ok: false, error: 'That move could not be made.' }; }
    if (!r.ok) { U.toast(r.error || 'That move is not allowed.', 'err'); U.freshModal && U.freshModal(); U.render(); return Promise.resolve(false); }
    U.settleBots(); // the rivals answer a trade offer at once
    U.changed();
    return Promise.resolve(true);
  };
  U.setBusy = function (on) {
    ui.busy = !!on;
    document.body.classList.toggle('busy', ui.busy);
  };

  U.changed = function () {
    const st = U.state, me = U.me;
    ui.hint = null;
    ui.fresh = { verts: {}, edges: {} };
    ui.pulse = null;
    ui.genFrom = null;
    if (ui.modal && ui.modal.type === 'choose') ui.modal = null;
    let from = st.log.length;
    while (from > 0 && effN(st.log, from - 1) > ui.logN) from--;
    for (const en of st.log.slice(from)) {
      if (en.v != null && en.kind === 'build') ui.fresh.verts[en.v] = 1;
      if (en.e != null) ui.fresh.edges[en.e] = 1;
      if (en.kind === 'robber') ui.fresh.robber = 1;
      if (en.kind === 'roll') {
        const d = en.dice || st.dice;
        if (d) ui.pulse = d.a + d.b;
        ui.rollAnim = true;
      }
      if (en.kind === 'event') {
        if (en.num) ui.pulse = en.num;
        ui.rollAnim = true;
        if (en.p !== me && en.ev && en.ev !== 'beautiful_day' && TB.EVENTS[en.ev]) U.toast(U.nameOf(en.p) + ' reveals ' + TB.EVENTS[en.ev].name + (en.num ? ' (' + en.num + ')' : '') + '.', '');
      }
      const own = en.secret && en.secret[me];
      if (own && en.kind === 'steal') U.toast(U.toYou(own, me), en.p === me ? 'good' : 'warn');
      if (own && en.kind === 'trade' && en.q === me && en.p !== me && !en.accepted && en.accepted !== false) U.toast(U.toYou(own, me), 'good');
      if (en.kind === 'steal' && en.res && en.p !== me && en.from && en.from[me]) U.toast(U.nameOf(en.p) + ' plays Monopoly on ' + low(en.res) + ' and takes your ' + en.from[me] + '.', 'warn');
      if (en.kind === 'gain' && en.p === me && en.cards && actorOf(st) !== me && st.phase !== 'setup') U.toast('You collect ' + U.listCards(en.cards) + '.', 'good');
      if (en.kind === 'award' && en.p === me) U.toast(en.text, 'good');
      if (en.kind === 'damage' && en.p === me && actorOf(st) !== me) U.toast('The earthquake damages one of your roads: repair it (1 brick, 1 wood) before building roads again.', 'warn');
      const mc = ui.myCounter;
      if (mc && en.kind === 'trade' && en.p === mc.from && en.n > mc.n && !en.reply && (en.accepted || en.q == null)) {
        if (en.accepted && en.q === me) U.toast(U.nameOf(mc.from) + ' takes your counter-offer.', 'good');
        else if (en.accepted) U.toast(U.nameOf(mc.from) + ' trades with ' + U.nameOf(en.q) + ' instead.', '');
        else U.toast(U.nameOf(mc.from) + ' turns your counter-offer down.', '');
        ui.myCounter = null;
      } else if (en.kind === 'trade' && en.accepted && en.q === me && en.p !== me && !(mc && mc.from === en.p)) {
        U.toast('You trade with ' + U.nameOf(en.p) + ': you get ' + U.listCards(en.give) + ' for ' + U.listCards(en.get) + '.', 'good');
      }
    }
    // the scenario plug-in sees the new log entries too (announcements of its own)
    const P0 = plug();
    if (P0.onLog && from < st.log.length) safe(() => P0.onLog(st.log.slice(from), st, me), null);
    if (st.log.length > 900) st.log.splice(0, st.log.length - 600);
    ui.logN = Math.max(ui.logN, lastN(st));
    validateMode();
    save();
    U.render();
    schedule();
  };

  function validateMode() {
    const st = U.state, me = U.me, m = ui.mode;
    if (!m) return;
    const d = E().decision(st);
    if ((d.type !== 'main' && d.type !== 'preroll') || d.player !== me) { ui.mode = null; return; }
    const ok = {
      road: () => d.type === 'main' && afford(st, me, cost('road')) && E().roadSpots(st, me).length,
      settlement: () => d.type === 'main' && afford(st, me, cost('settlement')) && E().settlementSpots(st, me).length,
      city: () => d.type === 'main' && afford(st, me, cost('city')) && E().citySpots(st, me).length,
      repair: () => d.type === 'main' && repairSpots().length,
      generic: () => E().actions(st).some((a) => a.t === m.t && U.boardable(a)),
    }[m.type];
    if (ok ? !ok() : !(plug().claims || []).includes(m.type)) ui.mode = null;
  }
  const repairSpots = () => {
    const st = U.state, me = U.me;
    if (!afford(st, me, cost('repair'))) return [];
    return Object.keys(st.damaged || {}).filter((e) => st.damaged[e] && st.roads[e] === me).map(Number);
  };

  // ------------------------------------------------------------ bots
  const blocked = () => !!ui.modal && ui.modal.type !== 'trade' && ui.modal.type !== 'choose';
  function pace(d) {
    const base = SPEED[U.settings.speed] == null ? 560 : SPEED[U.settings.speed];
    const k = d.type === 'main' ? 1 : d.type === 'preroll' ? 0.8 : 0.6;
    const settle = ui.pulse && base ? Math.max(0, 1100 - base) : 0;
    return Math.round(base * k + settle);
  }
  U.pace = pace;
  function schedule() {
    clearTimeout(ui.timer);
    if (net.on && TB.Net) { TB.Net.plan(); return; } // online the bots are moved by the server
    const st = U.state;
    if (!st || st.phase === 'over' || blocked()) return;
    const d = E().decision(st);
    if (d.player === U.me) return;
    ui.timer = setTimeout(botStep, pace(d));
  }
  U.schedule = schedule;

  // TB.Bots plays the rivals; should it be missing or fail, a plain legal move stands in
  const fallbackBox = { rng: 12345 };
  function botAct() {
    const st = U.state, E_ = E();
    const d = E_.decision(st);
    let a = null;
    try {
      a = TB.Bots && TB.Bots.decide ? TB.Bots.decide(st, d.player) : fallbackAction(st, d);
    } catch (err) {
      console.error('bot error', err);
    }
    let r = { ok: false };
    try { r = a ? E_.tryApply(st, a) : { ok: false }; } catch (err) { console.error('bot move failed', err); }
    if (!r.ok) {
      a = fallbackAction(st, d);
      r = a ? E_.tryApply(st, a) : { ok: false };
      if (!r.ok) {
        const list = E_.actions(st);
        if (d.type === 'main') E_.apply(st, { t: 'end_turn' });
        else E_.apply(st, list.length ? list[0] : E_.randomAction(st, fallbackBox));
      }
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
  U.fallbackAction = fallbackAction;
  function botStep() {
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
  // the rivals answer your offer straight away (and pick among counter-offers to theirs)
  U.settleBots = function () {
    const st = U.state;
    let n = 0;
    while (st.phase !== 'over' && n++ < 20) {
      const d = E().decision(st);
      if (d.player === U.me || (d.type !== 'trade_response' && d.type !== 'trade_choose')) break;
      botAct();
    }
  };

  // ------------------------------------------------------------ the generic chooser
  // action types the table handles with its own controls (everything else is listed generically)
  const CORE_ACTIONS = ['end_turn', 'build_road', 'build_settlement', 'build_city', 'buy_dev', 'supply_trade', 'play', 'repair_road',
    'buy_gold', 'gold_for_resource', 'spend_tokens', 'knight_tokens', 'offer_trade', 'roll'];
  U.CORE_DECISIONS = ['setup_building', 'setup_road', 'preroll', 'main', 'discard', 'move_robber', 'steal', 'free_road', 'trade_response',
    'trade_choose', 'event_pick', 'event_give', 'helpful_give', 'damage_road', 'neutral_road', 'neutral_settlement', 'forced_give', 'over'];
  /* Legal actions of the waiting decision that no control of the table (or plug-in) covers. */
  U.genericActions = function () {
    const st = U.state, d = decision();
    if (d.player !== U.me || st.phase === 'over') return [];
    const claims = plug().claims || [];
    const list = safe(() => E().actions(st), []);
    if (d.type === 'main' || d.type === 'preroll') return list.filter((a) => !CORE_ACTIONS.includes(a.t) && !claims.includes(a.t));
    return list;
  };
  // is this decision answered by the generic chooser (no dialog or targets of its own)?
  U.isGenericDecision = (d) => d.player === U.me && !U.CORE_DECISIONS.includes(d.type) && !(plug().decisions && plug().decisions[d.type]) && !(plug().claims || []).includes(d.type);
  // the actions at one spot of the board, among `list`
  const atSpot = (list, k, id) => list.filter((a) => (k === 'hex' ? a.hex === id : a[k] === id));
  U.chooseAmong = function (list, title, note) {
    if (!list.length) return;
    if (list.length === 1) { ui.modal = null; U.act(list[0]); return; }
    ui.modal = { type: 'choose', list, title: title || 'Choose', note: note || '', back: ui.modal && ui.modal.type === 'trade' ? null : null };
    U.render();
  };

  // ------------------------------------------------------------ board targets
  let onV = null, onE = null, onH = null;
  function genericTargets(t, list, tag) {
    const kinds = { v: 'verts', e: 'edges', hex: 'hexes' };
    let any = false;
    const put = (k, id, lab, a) => {
      const prev = t[kinds[k]][id];
      if (prev) { if (prev.label.length < 160) prev.label = prev.label + ' / ' + lab; return; }
      t[kinds[k]][id] = { label: lab, kind: 'select-g', ghost: k === 'e' && a && /road|bridge/.test(a.t) ? true : undefined, color: a && a.n != null ? U.colorOf(a.n) : undefined };
    };
    for (const a of list) {
      const k = LOC(a);
      if (!k) continue;
      any = true;
      put(k, a[k], U.describe(a), a);
    }
    // two clicks: where from, then where to
    const two = list.filter(twoStep);
    const gf = ui.genFrom;
    const kindKey = (a) => ({ e: 'e', hex: 'hex', v: 'v' })[U.spotKind(a)];
    if (two.length) {
      any = true;
      if (gf && two.some((a) => a.from === gf.id)) {
        for (const a of two) if (a.from === gf.id) put(kindKey(a), a.to, U.describe(a), a);
      } else {
        for (const a of two) put(kindKey(a), a.from, U.humanize(a.t) + ' from here', a);
      }
    }
    if (!any) return;
    const pick = (k) => (id) => {
      const here = atSpot(list.filter(LOC), k, id);
      if (two.length) {
        const g = ui.genFrom;
        const tos = g ? two.filter((a) => a.from === g.id && a.to === id && kindKey(a) === k) : [];
        if (tos.length) { ui.genFrom = null; U.chooseAmong(tos.concat(here), tag || 'Choose'); return; }
        const froms = two.filter((a) => a.from === id && kindKey(a) === k);
        if (froms.length && !here.length) { ui.genFrom = { id }; U.render(); return; }
      }
      U.chooseAmong(here, tag || 'Choose');
    };
    onV = pick('v');
    onE = pick('e');
    onH = pick('hex');
  }
  function computeTargets(d) {
    const st = U.state, me = U.me, E_ = E();
    const t = { verts: {}, edges: {}, hexes: {} };
    onV = onE = onH = null;
    ui.shields = null;
    if (st.phase === 'over' || d.player !== me) return t;
    const P = plug();
    if (P.targets) {
      const pt = safe(() => P.targets(st, d, me, ui), null);
      if (pt) {
        Object.assign(t.verts, pt.verts || {});
        Object.assign(t.edges, pt.edges || {});
        Object.assign(t.hexes, pt.hexes || {});
        onV = pt.onV || null; onE = pt.onE || null; onH = pt.onH || null;
        return t;
      }
    }
    switch (d.type) {
      case 'setup_building':
        for (const v of E_.setupSpots(st)) t.verts[v] = { text: pipsAt(v), ghost: d.kind === 'city' ? 'city' : 'settlement', label: 'Corner worth ' + pipsAt(v) + ' pips' };
        onV = (v) => U.act({ t: 'place_building', v });
        break;
      case 'setup_road':
        for (const e of E_.setupRoadSpots(st)) t.edges[e] = { ghost: true };
        onE = (e) => U.act({ t: 'place_road', e });
        break;
      case 'free_road':
        for (const e of E_.roadSpots(st, me, 'free')) t.edges[e] = { ghost: true, label: 'Place a free road here' };
        onE = (e) => U.act({ t: 'place_road', e });
        break;
      case 'move_robber': {
        for (const h of E_.robberHexes(st)) {
          if (h < 0) continue;
          const victims = E_.robberVictims(st, me, h).map((q) => U.nameOf(q));
          t.hexes[h] = { kind: 'danger', label: 'Move the robber here' + (victims.length ? ' (rob ' + victims.join(' or ') + ')' : '') };
        }
        onH = (h) => U.act({ t: 'move_robber', hex: h });
        if (st.variants.friendlyRobber) ui.shields = friendlyShields();
        break;
      }
      case 'damage_road':
        st.roads.forEach((r, e) => { if (r === me && !st.damaged[e]) t.edges[e] = { kind: 'danger', label: 'Let the earthquake damage this road' }; });
        onE = (e) => U.act({ t: 'damage', e });
        break;
      case 'neutral_road':
      case 'neutral_settlement': {
        const list = E_.actions(st);
        const want = ui.neutralPick;
        const use = want != null && list.some((a) => a.n === want) ? list.filter((a) => a.n === want) : list;
        for (const a of use) {
          const c = U.colorOf(a.n);
          if (a.e != null) {
            const prev = t.edges[a.e];
            t.edges[a.e] = { ghost: true, color: prev && prev.n !== a.n ? null : c, n: a.n, label: 'A road for ' + U.nameOf(a.n) };
          } else if (a.v != null) t.verts[a.v] = { ghost: 'settlement', color: c, label: 'A settlement for ' + U.nameOf(a.n) };
        }
        onE = (e) => U.chooseAmong(atSpot(use, 'e', e), 'Which neutral player builds here?');
        onV = (v) => U.chooseAmong(atSpot(use, 'v', v), 'Which neutral player builds here?');
        break;
      }
      case 'main':
      case 'preroll':
        mainTargets(t, d);
        break;
      default:
        if (U.isGenericDecision(d)) genericTargets(t, U.genericActions(), humanize(d.type));
    }
    return t;
  }
  // hexes the friendly robber must leave alone: they touch a player with 2 points or fewer
  function friendlyShields() {
    const st = U.state, E_ = E();
    const ok = new Set(E_.robberHexes(st));
    const out = {};
    st.hexes.forEach((hx, h) => {
      if (hx.terrain === 'sea' || ok.has(h) || h === st.robber) return;
      const weak = [];
      for (const v of topo().hexes[h].v) {
        const b = st.buildings[v];
        if (b && b.p < st.players.length && E_.publicVp(st, b.p) <= TB.FRIENDLY_VP && !weak.includes(b.p)) weak.push(b.p);
      }
      if (weak.length) out[h] = 'Friendly robber: ' + weak.map((q) => U.nameOf(q)).join(' and ') + (weak.length > 1 ? ' have' : ' has') + ' 2 points or fewer, so the robber may not come here';
    });
    return out;
  }

  function mainTargets(t, d) {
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
      case 'repair':
        for (const e of repairSpots()) t.edges[e] = { label: 'Repair this road (1 brick, 1 wood)' };
        onE = (e) => U.act({ t: 'repair_road', e });
        break;
      case 'generic': {
        const list = U.genericActions().filter((a) => a.t === m.t);
        genericTargets(t, list, humanize(m.t));
        break;
      }
    }
  }

  // ------------------------------------------------------------ banner
  const BOT_VERB = {
    setup_building: 'is choosing where to build', setup_road: 'is placing a road', preroll: 'is about to roll',
    main: 'is taking their turn', discard: 'is discarding', move_robber: 'is moving the robber',
    steal: 'is choosing whom to rob', free_road: 'is building free roads',
    trade_response: 'is weighing an offer', trade_choose: 'is choosing between the answers to their offer',
    event_pick: 'is picking a resource', event_give: 'is choosing a card to give', helpful_give: 'is choosing a card to give',
    damage_road: 'is choosing a road for the earthquake', neutral_road: 'is building a road for a neutral player',
    neutral_settlement: 'is building a settlement for a neutral player', forced_give: 'is giving cards back',
  };
  const EVENT_REASON = { conflict: 'Conflict', trade_advantage: 'Trade Advantage' };

  /* Who rolled what for the first turn. */
  U.rollOffHTML = function (st) {
    const rolls = st.startRolls || [];
    if (!rolls.length) return '';
    const rounds = [];
    for (const r of rolls) (rounds[r.round] = rounds[r.round] || []).push(r);
    const parts = rounds.map((list, i) => (i ? 'tie-break: ' : '') + list.map((r) => U.pname(r.p) + ' ' + (r.a + r.b)).join(', '));
    return 'Roll for first player: ' + parts.join('; ') + '. ' + U.pname(st.first) + ' rolled highest and starts.';
  };

  function rollSummary() {
    const st = U.state, log = st.log;
    if (st.cur !== U.me || st.p2 != null) return ''; // your own roll, while your part of the turn lasts
    const ent = [];
    for (let i = log.length - 1; i >= 0 && log[i].turn === st.turn; i--) ent.unshift(log[i]);
    const got = RES.reduce((o, k) => { o[k] = 0; return o; }, {});
    const totals = [];
    for (const en of ent) {
      if (en.kind === 'roll' && en.p === U.me && en.dice) totals.push(en.dice.a + en.dice.b);
      else if (en.kind === 'event' && en.p === U.me && en.num) totals.push(en.num);
      else if (en.kind === 'gain' && en.p === U.me && en.cards && totals.length) for (const k of RES) got[k] += en.cards[k] || 0;
    }
    if (!totals.length) return '';
    const word = st.variants.events ? 'The event deck showed ' : 'You rolled ';
    const sumGot = RES.reduce((n, k) => n + got[k], 0);
    if (totals.length === 1 && totals[0] === 7) return word + '7: nothing is produced. ';
    return word + totals.join(' and ') + (sumGot ? ': you collected ' + U.listCards(got) + '. ' : ': nothing for you this time. ');
  }

  function bannerHTML(d) {
    const st = U.state, me = U.me, E_ = E();
    const nb = net.on && TB.Net && TB.Net.banner ? safe(() => TB.Net.banner(d), null) : null; // online: the room has its say
    if (nb && nb.html) return nb.html;
    const mine = d.player === me;
    let title = '', detail = '', btns = '';
    const P = plug();
    const pb = mine && st.phase !== 'over' && P.banner ? safe(() => P.banner(st, d, me), null) : null;
    if (st.phase === 'over') {
      const w = st.winner != null ? st.winner : d.player;
      title = esc(U.nameOf(w)) + (w === me ? ' — the island is yours' : ' wins');
      detail = 'Final score ' + E_.vp(st, w) + ' points after ' + st.turn + ' turns.';
      btns = btn('Final scores', 'show-over') + btn('New game', 'open-new', 'primary');
    } else if (!mine) {
      const verb = d.paired && d.type === 'main' ? 'is taking the second part of the turn' : BOT_VERB[d.type] || (P.botVerb && P.botVerb[d.type]) || 'is deciding: ' + humanize(d.type).toLowerCase();
      title = esc(U.nameOf(d.player)) + ' ' + verb;
      if (st.phase === 'setup') detail = 'Setting up: everyone places a building and a road, then a second pair in reverse order.';
      else if (d.paired && d.type === 'main') detail = 'As player 2 they build, buy and trade with the supply only; then the turn passes on. ';
      else if (actorOf(st) === me) detail = 'Waiting on them before your turn continues.';
      else {
        // what came up this turn, so a phone (dice tray far below) sees it too
        const tr = (st.diceTurn || []).map((x) => (x.ev ? (TB.EVENTS[x.ev] ? TB.EVENTS[x.ev].name + ' (' + x.num + ')' : String(x.num)) : x.a + ' + ' + x.b + ' = ' + (x.a + x.b)));
        detail = 'Turn ' + st.turn + '. ' + (tr.length ? (st.variants.events ? 'Event: ' : 'Rolled ') + tr.join(', then ') + '. ' : '') + 'Every move is in the log.';
      }
      if (nb) { if (nb.title) title = nb.title; if (nb.detail) detail = nb.detail; if (nb.btns) btns = nb.btns; }
    } else if (pb) {
      title = pb.title || ''; detail = pb.detail || ''; btns = pb.btns || '';
    } else {
      switch (d.type) {
        case 'setup_building':
          title = d.round === 2 ? 'Place your second ' + d.kind : 'Place your first ' + d.kind;
          detail = (d.round === 2 ? 'This one pays you 1 card for each producing hex around it straight away. ' : '') +
            'Click a corner. The number beside each is its pips: how many of the 36 dice rolls pay out there.';
          break;
        case 'setup_road':
          title = 'Now a road beside it';
          detail = 'Click one of the glowing paths that touch the building you just placed.';
          break;
        case 'preroll':
          title = 'Your turn';
          detail = (st.variants.events ? 'Reveal the next event card: its number is this turn\'s roll.' : 'Roll to see what the island produces.') +
            (st.variants.two ? ' With two players, two productions are rolled each turn.' : '') +
            (canPlayAny() ? ' You may play a development card before rolling.' : '');
          btns = btn(st.variants.events ? 'Reveal event card' : 'Roll the dice', 'roll', 'primary', 'title="Shortcut: R"') + scBannerBtns(d);
          break;
        case 'main':
          [title, detail, btns] = mainBanner(d);
          break;
        case 'discard': title = 'Discard ' + d.count + ' cards'; detail = 'A 7 came up and you hold more than 7 cards.'; break;
        case 'move_robber':
          title = 'Move the robber';
          detail = (d.reason === 'knight' ? 'Your Knight sends the robber. ' : 'A 7 came up. ') +
            'Click a highlighted land hex. It stops that hex producing, and you take 1 random card from a player with a building beside it.' +
            (st.variants.friendlyRobber ? ' Friendly robber: hexes beside a player with 2 points or fewer are shielded.' : '');
          if (E_.robberHexes(st).includes(-1)) btns = btn('Take it off the board', 'robber-off', 'primary');
          break;
        case 'steal': title = d.reason && EVENT_REASON[d.reason] ? EVENT_REASON[d.reason] + ': choose whom to rob' : 'Choose whom to rob'; break;
        case 'free_road':
          title = 'Road Building: place a free road (' + d.count + ' left)';
          detail = 'Click a glowing path. The normal rules for roads apply.';
          btns = btn('Skip', 'skip');
          break;
        case 'trade_response': title = esc(U.nameOf(d.from)) + ' offers you a trade'; break;
        case 'trade_choose': title = 'Choose an answer to your offer'; break;
        case 'event_pick': title = (TB.EVENTS[d.ev] ? TB.EVENTS[d.ev].name : 'Event') + ': take a resource'; break;
        case 'event_give': title = 'Good Neighbors: give a card to ' + esc(U.nameOf(d.to)); break;
        case 'helpful_give': title = 'Helpful Neighbor: give a card away'; break;
        case 'damage_road':
          title = 'Earthquake: choose one of your roads to damage';
          detail = 'Click one of your roads (outlined in red). Until you repair it (1 brick and 1 wood) you cannot build roads, and nobody may settle at its ends. It still counts for Longest Route.';
          break;
        case 'neutral_road':
        case 'neutral_settlement': {
          const kind = d.type === 'neutral_road' ? 'road' : 'settlement';
          title = 'Build a free ' + kind + ' for a neutral player';
          detail = 'Two players: every ' + (kind === 'road' ? 'road' : 'settlement') + ' you build lets you place one for a neutral player too. Click a glowing spot, in either neutral colour. Use them to block your rival.';
          const ns = Array.from(new Set(safe(() => E_.actions(st), []).map((a) => a.n))).filter((n) => n != null);
          if (ns.length > 1) btns = ns.map((n) => btn(`<span class="dot" style="--pc:${U.colorOf(n).fill}"></span>${esc(U.nameOf(n))}`, 'neutral-pick', 'small' + (ui.neutralPick === n ? ' on' : ''), `data-n="${n}"`)).join('') + btn('Both', 'neutral-pick', 'small' + (ui.neutralPick == null ? ' on' : ''), 'data-n=""');
          break;
        }
        case 'forced_give': title = 'Forced Trade: give ' + plural(d.count, 'card') + ' back'; break;
        default:
          if (U.isGenericDecision(d)) {
            const list = U.genericActions();
            const onBoard = list.filter(U.boardable);
            const rest = list.filter((a) => !U.boardable(a));
            title = humanize(d.type);
            if (onBoard.length && rest.length <= 4) {
              detail = ui.genFrom ? 'Now click where to. (Back picks a different start.)' : 'Click one of the highlighted spots on the board' + (rest.length ? ', or choose a button.' : '.');
              ui.restList = rest;
              btns = rest.map((a, i) => btn(esc(U.describe(a)), 'generic-rest', 'small', `data-i="${i}"`)).join('') +
                (ui.genFrom ? btn('Back', 'generic-back', 'small') : '') + btn('List all', 'generic-list', 'small');
            } else detail = 'Make your choice in the dialog.';
          }
      }
    }
    // a decision answered in a dialog (a scenario's own, too): the banner still names it, and says where to answer
    if (mine && st.phase !== 'over' && !title) {
      const dm = P.decisions && P.decisions[d.type] ? safe(() => P.decisions[d.type](d, st, me), null) : null;
      title = dm && dm.title ? dm.title : humanize(d.type);
    }
    ui.bannerSaw = dialogShown();
    if (mine && st.phase !== 'over' && !detail && ui.bannerSaw) {
      detail = ui.bannerSaw === 'peek' ? 'You are looking at the board: "Back to" (at the bottom) returns to your choice.' : 'Answer in the dialog.' + (ui.shown && ui.shown.peekable ? ' "View board" (or Esc) steps it aside to look at the island first.' : '');
    }
    if (st.paired && st.phase !== 'setup' && st.phase !== 'over') detail += pairLine(st);
    if (st.phase === 'setup' && st.setup && st.setup.i < st.players.length) detail += `<span class="rolloff">${icon('dice', 'sm')} ${U.rollOffHTML(st)}</span>`;
    let hint = '';
    const inDialog = mine && ['discard', 'steal', 'trade_response', 'trade_choose', 'event_pick', 'event_give', 'helpful_give', 'forced_give'].includes(d.type);
    if (ui.hint && !inDialog) {
      hint = `<div class="hintbox">${icon('bulb')}<p>${esc(ui.hint.text)}</p>` +
        (ui.hint.action ? btn('Do it', 'hint-do', 'small primary') : '') + btn('Dismiss', 'hint-x', 'small') + `</div>`;
    }
    const c = U.colorOf(d.player != null ? d.player : st.cur);
    return `<div class="banner-row${mine && st.phase !== 'over' ? ' yours' : ''}"><span class="turn-dot" style="--pc:${c.fill}"></span>` +
      `<div class="banner-text"><strong>${title}</strong>${detail ? `<span>${detail}</span>` : ''}</div>` +
      `<div class="banner-actions">${btns}</div></div>${hint}`;
  }
  // who is player 1 and player 2 this turn, and whose part is under way
  function pairLine(st) {
    const p1 = st.cur, p2 = U.secondOf(st);
    if (p2 < 0) return '';
    const who = (p, n, on) => `<span class="tb-pl${on ? ' on' : ''}" style="--pc:${U.colorOf(p).fill}">${U.pairMark(st, p)}${p === U.me ? 'you' : esc(U.nameOf(p))}</span>`;
    return `<span class="tb-pairline" title="${st.huge ? 'Seven or eight' : 'Five or six'} players: player 1 takes a whole turn, then player 2 (${U.seatsOn(st)}) builds and trades with the supply">This turn: ${who(p1, 1, st.p2 == null)} then ${who(p2, 2, st.p2 != null)}</span>`;
  }
  U.pairLine = pairLine;
  const dialogShown = () => (document.querySelector('#modal-root .dialog') ? 'dialog' : document.querySelector('#modal-root .peek-pill') ? 'peek' : '');
  // plug-in buttons flagged for the banner
  function scBannerBtns() {
    return (ui.scButtons || []).map((b, i) => (b.banner && !b.why ? btn(esc(b.label), 'sc-btn', b.primary ? 'primary' : '', `data-i="${i}"`) : '')).join('');
  }

  // what player 2 may do in their part, per scenario (the paired-players rule and the scenario's own additions)
  U.P2_EXTRA = {
    fishing: ' You may spend fish and hand on the old boot.',
    rivers: ' You may use gold: buy it at your supply rate, or pay 2 gold for a resource.',
    caravans: ' If you build a settlement or city, a voting round for a wagon follows your part, with you as the active player.',
    barbarians: ' Gold works as usual, and at the end of your part you move your knights and the barbarians are expelled.',
    traders: ' Gold works as usual, and at the end of your part you drive your wagon.',
  };
  U.endLabel = (d) => (d && d.paired ? 'End your part' : 'End turn');
  function mainBanner(d) {
    const st = U.state, m = ui.mode;
    const endB = btn(U.endLabel(d), 'end', 'primary', 'title="Shortcut: E"');
    const done = btn('Done', 'mode-off') + endB;
    if (!m && d.paired) {
      const what = 'Player 1 has finished; this is your part of their turn: no roll, and no trading with other players. Trade with the supply, build, buy, and play one development card (not one bought now), then end your part.' + (U.P2_EXTRA[st.scenario] || '');
      return ['Your part as player 2', what, scBannerBtns(d) + endB];
    }
    if (!m) {
      let what = 'Trade, build, buy or play a development card in any order, then end your turn.';
      if (st.strictPhases) what = st.flags && st.flags.built ? 'Build phase: trading is over for this turn (strict turn order). Build, buy, play a card, then end your turn.' : 'Trade phase: trade first. Once you build or buy, trading ends for this turn (strict turn order).';
      if (E().hasDamaged && E().hasDamaged(st, U.me)) what += ' One of your roads is damaged: repair it before building new roads.';
      if (st.paired && U.secondOf(st) >= 0) what += ' After you, ' + esc(U.nameOf(U.secondOf(st))) + ' takes the second part of the turn.';
      return ['Your move', rollSummary() + what, scBannerBtns(d) + endB];
    }
    switch (m.type) {
      case 'road': return ['Build a road', 'Click a glowing path. A road must join one of your roads, settlements or cities.', done];
      case 'settlement': return ['Build a settlement', 'Click a glowing corner on one of your roads. The number is its pips. No building may stand on a neighbouring corner.', done];
      case 'city': return ['Upgrade to a city', 'Click one of your settlements. A city produces 2 cards instead of 1 and is worth 2 points.', done];
      case 'repair': return ['Repair a road', 'Click one of your damaged roads. Repairing costs 1 brick and 1 wood.', done];
      case 'generic': return [humanize(m.t), ui.genFrom ? 'Now click where to.' : 'Click a highlighted spot on the board.', (ui.genFrom ? btn('Back', 'generic-back', 'small') : '') + done];
    }
    const pb = plug().banner && safe(() => plug().banner(st, d, U.me), null);
    if (pb) return [pb.title || '', pb.detail || '', pb.btns || done];
    return ['Your move', '', done];
  }

  // ------------------------------------------------------------ dev card rules for buttons
  // why a card cannot be played right now, or '' if it can
  U.devWhy = function (card) {
    const st = U.state, me = U.me, pl = st.players[me];
    const d = E().decision(st);
    const def = safe(() => E().devDef(st, card), null);
    if (card === 'victory_point' || (def && def.kind === 'vp')) return 'Victory point cards are never played: each already counts 1 point for you.';
    if (mcfg('devImmediate', false)) return 'In this scenario a card is played the moment it is bought.';
    const held = (pl.dev || []).filter((c) => c === card).length;
    const fresh = (pl.devNew || []).filter((c) => c === card).length;
    if (!held && fresh) return st.p2 != null && st.p2 === me ? 'You bought this card in this part. You can play it from your next turn (or part) on.' : 'You bought this card this turn. You can play it from your next turn on.';
    if (!held) return 'You do not hold this card.';
    if (st.phase === 'setup') return 'Development cards are played once the game is under way.';
    if (d.player !== me || actorOf(st) !== me || (d.type !== 'preroll' && d.type !== 'main')) return 'You can play development cards on your own turn, before or after rolling' + (st.paired ? ', or in your part as player 2.' : '.');
    if (st.flags && st.flags.devPlayed) return d.paired ? 'You have already played a development card in this part. One per part.' : 'You have already played a development card this turn. One per turn.';
    if (card === 'road_building') {
      if (E().pieces(st, me).roads <= 0) return 'You have no roads left to place.';
      if (!E().roadSpots(st, me, 'free').length) return 'There is nowhere to place a road right now.';
    }
    if (card === 'invention' && RES.every((k) => !st.supply[k])) return 'The supply is empty.';
    if (!safe(() => E().playOptions(st, me, card).length, 0)) return 'This card cannot be played right now.';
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

  // the event card on show (events variant)
  function eventCardHTML(st, rolling) {
    const card = st.event;
    const left = (st.eventDeck || []).length;
    if (!card) {
      return `<div class="evcard idle"><div class="ev-back">${icon('cards')}<b>Event deck</b><span>${left} cards</span></div>` +
        `<p class="ev-text">The first card is revealed on the first turn. Each card's number replaces the dice roll.</p></div>`;
    }
    const E_ = TB.EVENTS[card.ev] || { name: card.ev, text: '' };
    const turns = (st.diceTurn || []).filter((x) => x.ev);
    const ny = (st.log || []).slice(-40).some((en) => en.ev === 'new_year' && en.turn === st.turn);
    const extra = (ny ? `<p class="ev-second">New Year came up first: the event deck was shuffled and rebuilt.</p>` : '') + (turns.length > 1 ? `<p class="ev-second">This turn: ${turns.map((x) => (TB.EVENTS[x.ev] ? TB.EVENTS[x.ev].name : x.ev) + ' (' + x.num + ')').join(', then ')}</p>` : '');
    return `<div class="evcard${rolling ? ' rolling' : ''}${card.num === 7 ? ' seven' : ''}"><div class="ev-art">${Art.eventArt(card.ev, 240, 120)}<span class="ev-num${card.num === 6 || card.num === 8 ? ' hot' : ''}">${card.num}</span></div>` +
      `<div class="ev-body"><b>${esc(E_.name)}</b><p class="ev-text">${esc(E_.text)}</p>${extra}</div></div>`;
  }

  function trayHTML() {
    const st = U.state;
    const d = st.dice;
    const rolling = !!(ui.rollAnim && (d || st.event));
    ui.rollAnim = false;
    const evMode = !!st.variants.events;
    const a = d ? d.a : 6, b = d ? d.b : 6;
    let cap = '', top = '';
    if (evMode) {
      top = eventCardHTML(st, rolling);
      cap = `<span class="muted">${plural((st.eventDeck || []).length, 'card')} left in the event deck. When New Year comes up, the deck is rebuilt.</span>`;
    } else {
      if (!d) cap = st.phase === 'setup' ? 'The dice wait until everyone has settled.' : 'The dice are waiting for the next roll.';
      else {
        const sum = a + b;
        cap = `<b>${a} + ${b} = ${sum}.</b> ` + (sum === 7 ? 'A seven: nothing is produced, hands over 7 cards are halved' + (Board.cfgOn(st, 'robber') ? ' and the robber moves.' : '.') : 'Every hex showing ' + sum + ' pays the buildings around it.');
        const rolls = (st.diceTurn || []).filter((x) => x.a);
        if (st.variants.two && rolls.length > 1) cap += ` <span class="muted">This turn: ${rolls.map((x) => x.a + x.b).join(' then ')} (two productions).</span>`;
      }
      top = `<div class="felt${rolling ? ' rolling' : ''}${d ? '' : ' idle'}">` +
        cube('red', a, 'First die: ' + a, 0) + cube('yellow', b, 'Second die: ' + b, 40) +
        `<span class="tray-sum${d && a + b === 7 ? ' seven' : ''}" title="Total">${d ? a + b : ''}</span></div>`;
    }
    const devTotal = devDeckTotal(st);
    const full = st.huge && TB.HUGE && TB.HUGE.supply ? TB.HUGE.supply : st.paired && TB.BIG && TB.BIG.supply ? TB.BIG.supply : null;
    const bank = RES.map((k) => `<span class="bk r-${k}${st.supply[k] ? '' : ' out'}" title="${LABEL[k]} left in the supply: ${st.supply[k]} of ${full ? full[k] : 19}">${icon(k, 'sm')}${st.supply[k]}</span>`).join('') +
      `<span class="bk" title="Development cards left in the deck: ${(st.devDeck || []).length} of ${devTotal}">${icon('devcard', 'sm')}${(st.devDeck || []).length}</span>`;
    const rolls = st.rolls || [];
    const total = rolls.reduce((x, y) => x + (y || 0), 0);
    let max = 1;
    for (let n = 2; n <= 12; n++) max = Math.max(max, rolls[n] || 0, (total * (6 - Math.abs(7 - n))) / 36);
    const cur = evMode ? st.event && st.event.num : d && d.a + d.b;
    let bars = '';
    for (let n = 2; n <= 12; n++) {
      const c = rolls[n] || 0, ways = 6 - Math.abs(7 - n);
      const exp = (total * ways) / 36;
      const pct = Math.round((ways / 36) * 1000) / 10;
      const hot = n === 6 || n === 8;
      bars += `<div class="hbar${cur === n ? ' now' : ''}${hot ? ' hot' : ''}${n === 7 ? ' seven' : ''}" title="${n}: ${ways} way${ways === 1 ? '' : 's'} in 36 (${pct}%). Came up ${c} time${c === 1 ? '' : 's'}${total ? '; expected ' + exp.toFixed(1) : ''}">` +
        `<span class="hcount">${c || ''}</span><span class="hcol"><span class="hfill" style="height:${Math.round((c / max) * 34)}px"></span>` +
        (total ? `<span class="hexp" style="bottom:${Math.round((exp / max) * 34)}px"></span>` : '') + `</span>` +
        `<span class="hnum">${n}</span><span class="hodds">${'•'.repeat(n === 7 ? 0 : ways)}${n === 7 ? '×' : ''}</span></div>`;
    }
    const hist = `<div class="hist cl-hist" role="img" aria-label="How often each total has come up this game, against the odds">${bars}</div>` +
      `<p class="tnote">${total ? plural(total, evMode ? 'card' : 'roll') + ' so far. Bars: came up; tick: expected from the odds.' : 'Dots under each total: the ways two dice make it (out of 36).'}${evMode ? ' The event deck follows the same odds, but every number turns up once per deck.' : ' 7 comes up most (6 in 36) but produces nothing.'}</p>`;
    const head = evMode ? 'Event cards' : 'Dice tray';
    const who = evMode ? (st.event ? esc(U.nameOf(st.cur)) + ' revealed' : 'no card yet') : d ? esc(U.nameOf(st.cur)) + ' rolled' : 'no roll yet';
    return (
      `<div class="panel-head"><h2>${head}</h2><span class="muted">${who}</span></div>` + top +
      `<p class="tray-cap">${cap}</p>` +
      `<p class="dlg-label cl-supplylabel">Supply and development deck</p>` +
      `<div class="supply cl-supply" aria-label="Cards left in the supply">${bank}</div>` + hist
    );
  }
  function devDeckTotal(st) {
    // the size of this scenario's deck as printed (counting cards in play double-counts a revealed victory point card)
    const sc = TB.SC && TB.SC[st.scenario];
    const id = sc && typeof sc.devDeck === 'string' ? sc.devDeck : !sc || sc.devDeck == null ? 'base' : null;
    if (id && st.huge && TB.DEV_DECKS[id + '_huge']) return TB.devDeckList(id + '_huge').length; // the 7–8 deck
    if (id && st.paired && TB.DEV_DECKS[id + '_big']) return TB.devDeckList(id + '_big').length; // the 5–6 deck
    if (id && TB.DEV_DECKS[id]) return TB.devDeckList(id).length;
    let n = (st.devDeck || []).length + (st.devDiscard || []).length + (st.devAside || []).length;
    for (const p of st.players) n += (p.dev || []).length + (p.devNew || []).length + (p.vpCards || 0) + (p.played || []).length;
    return n;
  }
  U.devDeckTotal = devDeckTotal;

  // the special cards: who holds them and who is closest
  function awardsHTML() {
    const st = U.state;
    const lens = st.roadLen || [];
    const card = (id, name, ic, holder, need, best, unit, pts) => {
      const c = holder != null ? U.colorOf(holder).fill : 'transparent';
      return `<div class="award${holder != null ? ' held' : ''}" style="--pc:${c}" id="award-${id}"><span class="award-ic">${icon(ic, 'sm')}</span>` +
        `<div class="award-txt"><strong>${name}</strong>` +
        `<small><span class="award-pts">${pts || 2} VP</span> · ${holder != null ? U.pname(holder) + ' · ' + best(holder) + ' ' + unit : 'needs ' + need}</small></div></div>`;
    };
    let s = '';
    if (U.awardOn('longestRoute')) s += card('road', 'Longest Route', 'road', st.longestRoute, '5 in a row', (p) => lens[p] || 0, 'roads');
    if (U.awardOn('largestArmy')) s += card('army', 'Largest Army', 'army', st.largestArmy, '3 knights', (p) => (st.players[p] ? st.players[p].knights || 0 : 0), 'knights');
    if (st.variants.ports) s += card('ports', 'Strongest Ports', 'anchor', st.strongestPorts, '3 VP on ports', (p) => safe(() => E().portBuildings(st, p).vp, 0), 'VP on ports', TB.PORTS_VP);
    return s ? `<div class="awards${st.variants.ports ? ' three' : ''}">${s}</div>` : '';
  }

  function standingsHTML(d) {
    const st = U.state, E_ = E();
    const P = plug();
    const second = st.phase !== 'setup' ? U.secondOf(st) : -1;
    let rows = '';
    for (const p of st.players) {
      const c = U.colorOf(p.id);
      const vp = U.visibleVP(st, p.id);
      const v = safe(() => E_.vpBreakdown(st, p.id), {});
      const devHeld = (p.dev || []).length + (p.devNew || []).length + (p.vpCards || 0);
      const tags = [];
      if (st.longestRoute === p.id) tags.push('<span class="tag gold" title="Longest Route: 2 points">Longest Route</span>');
      if (st.largestArmy === p.id) tags.push('<span class="tag gold" title="Largest Army: 2 points">Largest Army</span>');
      if (st.strongestPorts === p.id) tags.push('<span class="tag gold" title="Strongest Ports: 2 points">Strongest Ports</span>');
      if (p.id === U.me && p.vpCards && st.phase !== 'over') tags.push(`<span class="tag" title="Your victory point cards: they count for you but the others cannot see them">${p.vpCards} hidden VP</span>`);
      if (st.phase === 'over' && p.vpCards) tags.push(`<span class="tag good" title="Victory point cards, turned face up at the end">${p.vpCards} VP card${p.vpCards === 1 ? '' : 's'}</span>`);
      const tgt = safe(() => E_.target(st, p.id), st.target);
      if (tgt !== st.target) tags.push(`<span class="tag warn" title="This player needs more points to win">needs ${tgt}</span>`);
      const parts = [];
      if (v.settlements) parts.push(plural(v.settlements, 'settlement'));
      if (v.cities) parts.push(plural(v.cities / 2, 'city', 'cities'));
      if (v.road) parts.push('road +2');
      if (v.army) parts.push('army +2');
      if (v.ports) parts.push('ports +' + v.ports);
      for (const it of v.items || []) if (!it.hidden || p.id === U.me || st.phase === 'over') parts.push(esc(it.label || it.id) + ' ' + (it.vp >= 0 ? '+' : '') + it.vp);
      if ((p.id === U.me || st.phase === 'over') && v.vpCards) parts.push(v.vpCards + ' VP card' + (v.vpCards === 1 ? '' : 's'));
      const extra = P.standings ? safe(() => P.standings(st, p.id), '') : '';
      rows +=
        `<li class="prow${d.player === p.id && st.phase !== 'over' ? ' acting' : ''}${st.cur === p.id && st.phase !== 'setup' ? ' current' : ''}${second === p.id ? ' second' : ''}" style="--pc:${c.fill}" data-p="${p.id}">` +
        `<div class="prow-top"><span class="pdot"></span>${U.pairMark(st, p.id)}<span class="pname">${esc(p.name)}</span>` +
        ((net.on && TB.Net && TB.Net.seatLabel && TB.Net.seatLabel(p)) || `<span class="plevel">${p.bot ? LEVEL_LABEL[p.bot] || p.bot : p.id === U.me ? 'you' : 'player'}</span>`) +
        `<span class="pvp" title="${p.id === U.me ? 'Your victory points, counting your hidden victory point cards' : 'Victory points everyone can see (hidden victory point cards are not counted)'}">${vp}<small>/${tgt}</small></span></div>` +
        `<div class="prow-stats">` +
        `<span title="Resource cards in hand">${icon('cards', 'sm')}${handSize(st, p.id)}</span>` +
        `<span title="Development cards held, unplayed (victory point cards included)">${icon('devcard', 'sm')}${devHeld}</span>` +
        (U.awardOn('largestArmy') ? `<span title="Knights played (Largest Army needs 3, and more than anyone else)">${icon('army', 'sm')}${p.knights || 0}</span>` : '') +
        (U.awardOn('longestRoute') ? `<span title="Longest unbroken road">${icon('road', 'sm')}${(st.roadLen && st.roadLen[p.id]) || 0}</span>` : '') +
        (st.coins ? `<span title="Gold coins">${icon('gold', 'sm')}${p.gold || 0}</span>` : '') +
        (st.variants.two && p.tradeTokens != null ? `<span title="Trade tokens">${icon('handshake', 'sm')}${p.tradeTokens}</span>` : '') +
        (Array.isArray(p.fish) ? `<span title="Fish tokens${p.boot ? ', and the old boot (needs 1 more point)' : ''}">${icon('fish', 'sm')}${p.fish.length}${p.boot ? icon('boot', 'sm') : ''}</span>` : '') +
        (p.prisoners != null ? `<span title="Prisoners (2 are worth 1 point)">${icon('prisoner', 'sm')}${p.prisoners}</span>` : '') +
        (p.wagon ? `<span title="Wagon level ${p.wagon.level || 1}${p.wagon.cargo ? ', carrying ' + p.wagon.cargo : ''}; ${p.delivered || 0} delivered">${icon('wagon', 'sm')}${p.wagon.level || 1}${p.wagon.cargo ? icon(p.wagon.cargo, 'sm') : ''}</span>` : '') +
        `</div>` +
        (parts.length ? `<div class="vpline">${parts.join(' · ')}</div>` : '') + (extra || '') +
        (tags.length ? `<div class="prow-tags">${tags.join('')}</div>` : '') +
        `</li>`;
    }
    // the neutral players of Catan for Two
    for (const n of st.neutrals || []) {
      const c = U.colorOf(n.id);
      const pc = safe(() => E_.pieces(st, n.id), { roads: 0, settlements: 0 });
      const nb = st.buildings.filter((b) => b && b.p === n.id).length;
      const nr = st.roads.filter((r) => r === n.id).length;
      rows += `<li class="prow neutral" style="--pc:${c.fill}"><div class="prow-top"><span class="pdot"></span><span class="pname">${esc(n.name)}</span><span class="plevel">neutral</span><span class="pvp" title="Neutral players never win">–</span></div>` +
        `<div class="prow-stats"><span title="Neutral settlements">${icon('settlement', 'sm')}${nb}</span><span title="Neutral roads">${icon('road', 'sm')}${nr}</span>` +
        `<span title="Longest unbroken neutral road">longest ${(st.roadLen && st.roadLen[n.id]) || 0}</span></div>` +
        (st.longestRoute === n.id ? `<div class="prow-tags"><span class="tag gold">Longest Route</span></div>` : '') + `</li>`;
      void pc;
    }
    const sub = TB.SCENARIO_NAMES[st.scenario] || st.scenario;
    const pairNote = st.paired ? `<p class="muted small tb-pairnote"><span class="tb-pm one">1</span> takes the turn, then <span class="tb-pm two">2</span> (${U.seatsOn(st)}) builds and trades with the supply.</p>` : '';
    return `<div class="panel-head"><h2>Standings</h2><span class="muted">${esc(sub)} · first to ${st.target} on their own ${st.paired ? 'turn or part' : 'turn'}</span></div>` + awardsHTML() + `<ul class="prows${st.players.length > 4 ? ' many' : ''}${st.players.length > 6 ? ' crowd' : ''}">${rows}</ul>` + pairNote;
  }

  function logHTML() {
    const st = U.state;
    const all = st.players.map((p) => ({ name: p.name, c: U.colorOf(p.id).fill })).concat((st.neutrals || []).map((n) => ({ name: n.name, c: U.colorOf(n.id).fill })));
    const names = all.map((x) => x.name).sort((a, b) => b.length - a.length);
    const re = new RegExp('\\b(' + names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'g');
    const col = {};
    all.forEach((x) => { col[x.name] = x.c; });
    let out = '';
    let turn = -1;
    const P = plug();
    for (const en of st.log.slice(-160)) {
      if (en.turn !== turn && en.turn > 0) { turn = en.turn; out += `<li class="lturn">Turn ${turn}</li>`; }
      const text = (en.secret && en.secret[U.me]) || en.text;
      const pre = P.logIcon ? safe(() => P.logIcon(en, st, U.me), '') : ''; // a plug-in's little picture for its entries
      out += `<li class="l-${en.kind || 'info'}">${pre}${esc(text).replace(re, (m) => `<b class="pn" style="--pc:${col[m]}">${m}</b>`)}</li>`;
    }
    return out;
  }

  function handHTML() {
    const st = U.state, me = U.me;
    const h = st.players[me].hand;
    const card = (k) => `<div class="chip r-${k}${h[k] ? '' : ' zero'}${h[k] > 1 ? ' s2' : ''}${h[k] > 3 ? ' s3' : ''}" title="${LABEL[k]}: ${h[k]}">${icon(k)}<b>${h[k]}</b><span>${LABEL[k]}</span></div>`;
    const n = handSize(st, me);
    return (
      `<div class="panel-head"><h2>Your hand</h2><span class="muted${n > TB.HAND_LIMIT ? ' over' : ''}" title="When a 7 comes up, anyone holding more than 7 cards discards half">${plural(n, 'card')} · safe up to ${TB.HAND_LIMIT}</span></div>` +
      `<div class="hand-chips cl-hand">${RES.map(card).join('')}</div>`
    );
  }

  // gold coins (Rivers, Barbarian Attack, Traders & Barbarians): buy at your supply rate, spend 2 for a resource
  function coinsHTML(d) {
    const st = U.state, me = U.me, pl = st.players[me], E_ = E();
    const myMain = d.type === 'main' && d.player === me;
    const open = myMain && safe(() => E_.canTrade(st, me), false);
    const buys = (st.flags && st.flags.goldBuys) || 0;
    const left = Math.max(0, TB.GOLD_BUYS_PER_TURN - buys);
    let s = `<div class="panel-head"><h2>Gold</h2><span class="muted">${plural(pl.gold || 0, 'coin')}</span></div>`;
    s += `<div class="coins-row"><span class="coin-pile">${Art.standalone(Art.goldStack(pl.gold || 0), 15, 40, 40)}<b>${pl.gold || 0}</b><span>gold</span></span>` +
      `<p class="muted small">Gold is not part of your hand: it cannot be stolen or lost to a 7, and you may offer it in trades.</p>` +
      `<div class="coin-acts"><p class="dlg-label">Buy 1 gold (your supply rate)</p><div class="chips mini-chips">` +
      RES.map((k) => {
        const r = E_.tradeRatio(st, me, k);
        const ok = open && pl.hand[k] >= r;
        return `<button class="chip pickable mini r-${k}" data-act="buy-gold" data-k="${k}" ${ok ? '' : 'disabled'} title="Pay ${r} ${low(k)} for 1 gold">${icon(k)}<b>${r}</b><span>${r}:1</span></button>`;
      }).join('') + `</div>` +
      `<p class="dlg-label">Pay ${TB.GOLD_FOR_RESOURCE} gold for 1 resource <span class="muted">(${left} of ${TB.GOLD_BUYS_PER_TURN} left this turn)</span></p><div class="chips mini-chips">` +
      RES.map((k) => {
        const ok = open && left > 0 && (pl.gold || 0) >= TB.GOLD_FOR_RESOURCE && st.supply[k] > 0;
        return `<button class="chip pickable mini r-${k}" data-act="gold-res" data-k="${k}" ${ok ? '' : 'disabled'} title="Pay ${TB.GOLD_FOR_RESOURCE} gold for 1 ${low(k)}">${icon(k)}<b>+1</b><span>${LABEL[k]}</span></button>`;
      }).join('') + `</div></div></div>`;
    return s;
  }

  // Catan for Two: trade tokens and what they buy
  function tokensHTML(d) {
    const st = U.state, me = U.me, pl = st.players[me], E_ = E();
    const mine = d.player === me && (d.type === 'main' || d.type === 'preroll');
    const c = safe(() => E_.tokenCost(st, me), 1);
    const acts = mine ? safe(() => E_.actions(st), []) : [];
    const has = (pred) => acts.some(pred);
    const forced = has((a) => a.t === 'spend_tokens' && a.what === 'forced_trade');
    const robber = has((a) => a.t === 'spend_tokens' && a.what === 'move_robber');
    const knight = has((a) => a.t === 'knight_tokens');
    const why = (ok, txt) => (ok ? '' : `aria-disabled="true" data-why="${esc(txt)}"`);
    const notTurn = 'Only on your own turn.';
    const used = st.flags && st.flags.tokens ? 'You have already spent trade tokens this turn.' : '';
    let s = `<div class="panel-head"><h2>Trade tokens</h2><span class="muted">${st.tokenSupply || 0} in the supply</span></div>`;
    s += `<div class="tokens-row"><span class="coin-pile">${Art.standalone(Art.tradeToken(), 16, 40, 40)}<b>${pl.tradeTokens || 0}</b><span>tokens</span></span>` +
      `<p class="muted small">Earn ${TB.TWO.desertTokens} for a settlement by the desert, ${TB.TWO.coastTokens} for a coastal one. Once a turn, spend ${plural(c, 'token')} (${c === 1 ? 'you are not ahead' : 'you are ahead'}) on a Forced Trade or to send the robber home.</p></div>`;
    s += `<div class="me-actions tok-acts">` +
      btn(icon('swap', 'sm') + ' Forced Trade', 'tok-forced', '', why(forced, !mine ? notTurn : used || (pl.tradeTokens < c ? 'You need ' + plural(c, 'token') + '.' : 'Your rival has no cards.'))) +
      (Board.cfgOn(st, 'robber') ? btn(icon('robber', 'sm') + ' Move Robber', 'tok-robber', '', why(robber, !mine ? notTurn : used || (pl.tradeTokens < c ? 'You need ' + plural(c, 'token') + '.' : 'The robber is already in the desert.'))) : '') +
      (U.awardOn('largestArmy') ? btn(icon('army', 'sm') + ' Knight → 2 tokens', 'tok-knight', '', why(knight, !mine ? notTurn : st.flags && st.flags.knightTokens ? 'Once per turn.' : !(pl.knights > 0) ? 'You have no played knight.' : 'The supply is empty.')) : '') + `</div>`;
    return s;
  }

  function buildHTML(d) {
    const st = U.state, me = U.me, E_ = E();
    const myMain = d.type === 'main' && d.player === me;
    const pc = E_.pieces(st, me);
    const lim = Object.assign({}, TB.LIMITS, mcfg('limits', null) || {});
    const item = (mode, label, ic, c, spots, left, of, noneMsg, key, pts) => {
      let why = '';
      if (!myMain) why = 'Only during your own turn, after rolling';
      else if (left <= 0) why = mode === 'settlement' ? 'All 5 settlements are on the board: upgrade one to a city to get it back' : 'No pieces left';
      else if (!afford(st, me, c)) why = 'Needs ' + U.listCards(c);
      else if (!spots) why = noneMsg;
      const on = ui.mode && ui.mode.type === mode;
      return `<button class="build${on ? ' on' : ''}" data-act="mode" data-mode="${mode}" ${why ? `aria-disabled="true" data-why="${esc(label + ': ' + why.charAt(0).toLowerCase() + why.slice(1))}." title="${esc(why)}"` : `title="Shortcut: ${key}"`}>` +
        `<span class="build-top">${icon(ic)}<strong>${label}</strong><em title="Pieces left">${left}/${of}</em></span>${U.costHTML(c)}<span class="build-pts">${pts}</span></button>`;
    };
    let s = `<div class="panel-head"><h2>Building costs</h2><span class="muted">pieces left on each</span></div><div class="builds">`;
    const dmg = E_.hasDamaged && E_.hasDamaged(st, me);
    s += item('road', 'Road', 'road', cost('road'), dmg ? 0 : E_.roadSpots(st, me).length, pc.roads, lim.roads, dmg ? 'Repair your damaged road first' : 'No open path touches your roads or buildings', 'D', '0 VP');
    s += item('settlement', 'Settlement', 'settlement', cost('settlement'), E_.settlementSpots(st, me).length, pc.settlements, lim.settlements, 'No legal corner: extend your roads to reach one', 'B', '1 VP');
    s += item('city', 'City', 'city', cost('city'), E_.citySpots(st, me).length, pc.cities, lim.cities, 'You have no settlement to upgrade', 'C', '2 VP');
    const deckN = (st.devDeck || []).length;
    const canBuy = myMain && safe(() => E_.actions(st), []).some((a) => a.t === 'buy_dev');
    let why = '';
    if (!myMain) why = 'Only during your own turn, after rolling';
    else if (!afford(st, me, cost('dev'))) why = 'Needs ' + U.listCards(cost('dev'));
    else if (!canBuy) why = 'The deck is empty';
    s += `<button class="build" data-act="buy-dev" ${why ? `aria-disabled="true" data-why="${esc('Development card: ' + why.charAt(0).toLowerCase() + why.slice(1))}." title="${esc(why)}"` : 'title="Shortcut: V"'}>` +
      `<span class="build-top">${icon('devcard')}<strong>Dev card</strong><em title="Cards left in the deck">${deckN}/${devDeckTotal(st)}</em></span>${U.costHTML(cost('dev'))}<span class="build-pts">${mcfg('devImmediate', false) ? 'played at once' : '?'}</span></button>`;
    if (Object.keys(st.damaged || {}).some((e) => st.damaged[e] && st.roads[e] === me)) {
      const spots = repairSpots().length;
      let w = '';
      if (!myMain) w = 'Only during your own turn, after rolling';
      else if (!spots) w = 'Needs ' + U.listCards(cost('repair'));
      const on = ui.mode && ui.mode.type === 'repair';
      s += `<button class="build${on ? ' on' : ''}" data-act="mode" data-mode="repair" ${w ? `aria-disabled="true" data-why="${esc('Repair: ' + w.charAt(0).toLowerCase() + w.slice(1))}."` : ''}>` +
        `<span class="build-top">${icon('road')}<strong>Repair road</strong><em>${Object.keys(st.damaged).filter((e) => st.damaged[e] && st.roads[e] === me).length}</em></span>${U.costHTML(cost('repair'))}<span class="build-pts">damaged</span></button>`;
    }
    // a plug-in's own cost cards (a bridge...)
    if (plug().builds) s += safe(() => plug().builds(st, me, d), '');
    s += `</div>`;
    // plug-in buttons, then any action no control covers yet
    const scb = ui.scButtons || [];
    const generic = genericButtonsHTML(d);
    if (scb.length || generic) {
      s += `<div class="sc-acts">` + scb.map((b, i) => btn((b.icon ? icon(b.icon, 'sm') + ' ' : '') + esc(b.label), 'sc-btn', b.primary && !b.why ? 'primary' : '', `data-i="${i}"` + (b.why ? ` aria-disabled="true" data-why="${esc(b.why)}"` : ''))).join('') + generic + `</div>`;
    }
    const canTrade = myMain && safe(() => E_.canTrade(st, me), false);
    const tradeTip = U.asSecond(st, d) ? 'Shortcut: T. ' + U.P2_TRADE_WHY : 'Shortcut: T';
    const tradeWhy = !myMain ? 'You can trade during your own turn, after rolling' + (st.paired ? ', or with the supply in your part as player 2.' : '.') : 'Trading is over for this turn: with strict turn order you trade before you build.';
    s += `<div class="me-actions">` +
      `<button class="btn" data-act="open-trade" ${canTrade ? `title="${tradeTip}"` : `aria-disabled="true" data-why="${tradeWhy}" title="${tradeWhy}"`}>${icon('swap', 'sm')} Trade</button>` +
      `<button class="btn" data-act="hint" ${d.player === me && st.phase !== 'over' ? 'title="Shortcut: H"' : 'disabled'}>${icon('bulb', 'sm')} Hint</button>` +
      `<button class="btn primary" data-act="end" ${myMain ? '' : 'disabled'}>${U.endLabel(d)}</button></div>`;
    return s;
  }
  // "Island actions": one button per kind of action the table has no control for
  function genericButtonsHTML(d) {
    if (d.player !== U.me || (d.type !== 'main' && d.type !== 'preroll')) return '';
    const list = U.genericActions();
    if (!list.length) return '';
    const groups = {};
    for (const a of list) (groups[a.t] = groups[a.t] || []).push(a);
    return `<span class="sc-label">Island actions</span>` + Object.keys(groups).map((t) => {
      const g = groups[t];
      const on = ui.mode && ui.mode.type === 'generic' && ui.mode.t === t;
      return btn(esc(humanize(t)) + (g.length > 1 ? ` <span class="muted">${g.length}</span>` : ''), 'generic-go', 'small' + (on ? ' on' : ''), `data-t="${esc(t)}"`);
    }).join('');
  }

  function devHTML() {
    const st = U.state, me = U.me, pl = st.players[me];
    const count = {};
    for (const c of pl.dev || []) count[c] = (count[c] || 0) + 1;
    const fresh = {};
    for (const c of pl.devNew || []) fresh[c] = (fresh[c] || 0) + 1;
    const total = (pl.dev || []).length + (pl.devNew || []).length + (pl.vpCards || 0);
    const played = (pl.played || []).length;
    const immediate = mcfg('devImmediate', false);
    let s = `<div class="panel-head"><h2>Development cards</h2><span class="muted">${total ? plural(total, 'card') : 'none yet'}${U.awardOn('largestArmy') ? ' · knights played ' + (pl.knights || 0) : ''}</span></div>`;
    const ids = Array.from(new Set(Object.keys(count).concat(Object.keys(fresh)).concat(pl.vpCards ? ['victory_point'] : [])));
    if (!ids.length) {
      s += `<p class="empty">${immediate ? 'In this scenario every card is played the moment you buy it.' : 'Buy one for ' + U.costHTML(cost('dev')) + '. You may play one per turn, never on the turn you bought it.'}</p>`;
    } else {
      s += `<div class="devs">`;
      for (const c of ids) {
        const C = safe(() => E().devDef(st, c), null) || { name: c, text: '' };
        const n = c === 'victory_point' ? pl.vpCards : (count[c] || 0) + (fresh[c] || 0);
        const why = U.devWhy(c);
        const newNote = fresh[c] && c !== 'victory_point' ? `<span class="dv-new" title="Bought this turn: playable from your next turn">${fresh[c]} new</span>` : '';
        const kind = C.kind === 'vp' ? 'vp' : C.kind === 'knight' || C.army ? 'knight' : 'progress';
        s += `<div class="dv dv-${esc(c)} dk-${kind}${c !== 'victory_point' && !why ? ' playable' : ''}${c !== 'victory_point' && !count[c] ? ' unplayable' : ''}"><div class="dv-head">${icon(DEV_ICON[c] || 'devcard', 'sm')}<strong>${esc(C.name)}</strong><b>×${n}</b>${newNote}</div>` +
          `<p>${esc(C.text || '')}</p>` +
          (c === 'victory_point'
            ? `<p class="dv-why">Hidden from the others</p>`
            : btn('Play', 'play-dev', 'small' + (why ? '' : ' primary'), `data-card="${esc(c)}"` + (why ? ` aria-disabled="true" data-why="${esc(C.name + ': ' + why)}"` : '')) +
              (why && !/own turn|under way/.test(why) ? `<p class="dv-why">${esc(why)}</p>` : '')) + `</div>`;
      }
      s += `</div>`;
    }
    if (played) {
      const list = {};
      for (const c of pl.played) list[c] = (list[c] || 0) + 1;
      s += `<p class="played">Played: ` + Object.keys(list).map((c) => `<span class="tag">${icon(DEV_ICON[c] || 'devcard', 'sm')} ${esc(DEV_NAME(c))}${list[c] > 1 ? ' ×' + list[c] : ''}</span>`).join(' ') + `</p>`;
    }
    return s;
  }

  // what a hinted action points at on the board
  function hintMarks(a) {
    if (!a) return null;
    const m = { verts: [], edges: [], hexes: [] };
    if (a.v != null) m.verts.push(a.v);
    if (a.e != null) m.edges.push(a.e);
    if (a.hex != null && a.hex >= 0) m.hexes.push(a.hex);
    return m;
  }
  // buildings that score nothing (conquered in Barbarian Attack)
  function inactiveBuildings(st) {
    const m = TB.SC && TB.SC[st.scenario];
    if (!m || typeof m.buildingActive !== 'function') return null;
    const out = {};
    st.buildings.forEach((b, v) => { if (b && safe(() => m.buildingActive(st, v), true) === false) out[v] = 1; });
    return out;
  }

  // ------------------------------------------------------------ render
  U.renderBoard = function (d) {
    const st = U.state;
    const targets = computeTargets(d);
    const boardEl = $('#board');
    const box = Board.viewBox(st);
    boardEl.setAttribute('viewBox', box.str);
    boardEl.style.setProperty('--ar', (box.w / box.h).toFixed(4));
    boardEl.style.setProperty('--zoom', ui.zoom);
    boardEl.innerHTML = Board.render(st, { targets, fresh: ui.fresh, me: U.me, pulseNum: ui.pulse, marks: ui.hint && hintMarks(ui.hint.action), shields: ui.shields, inactive: inactiveBuildings(st) });
    boardEl.classList.toggle('targeting', !!(onV || onE || onH));
    $('#board-wrap').classList.toggle('zoomed', ui.zoom > 1);
  };
  U.render = function () {
    const st = U.state;
    if (!st) return;
    const d = decision();
    // plug-in buttons are worked out once per render so the panel and the banner agree
    const P = plug();
    ui.scButtons = d.player === U.me && st.phase !== 'over' && P.actions ? safe(() => P.actions(st, U.me, d), []) || [] : [];
    U.renderBoard(d);
    $('#banner').innerHTML = bannerHTML(d);
    $('#tray').innerHTML = trayHTML();
    $('#standings').innerHTML = standingsHTML(d);
    const logEl = $('#log-list');
    logEl.innerHTML = logHTML();
    logEl.scrollTop = logEl.scrollHeight;
    $('#hand').innerHTML = handHTML();
    const coins = $('#coins');
    if (coins) { coins.hidden = !st.coins; coins.innerHTML = st.coins ? coinsHTML(d) : ''; }
    const tok = $('#tokens');
    if (tok) { const on = !!(st.variants.two && st.players[U.me].tradeTokens != null && mcfg('tradeTokens', true) !== false); tok.hidden = !on; tok.innerHTML = on ? tokensHTML(d) : ''; }
    $('#build').innerHTML = buildHTML(d);
    $('#devcards').innerHTML = devHTML();
    const sc = $('#sc-panels');
    if (sc) {
      const panels = P.panels ? safe(() => P.panels(st, U.me, d), []) || [] : [];
      sc.innerHTML = panels.map((p) => `<div class="panel sc-panel" id="scp-${esc(p.id || 'x')}"><div class="panel-head"><h2>${esc(p.title || '')}</h2>${p.note ? `<span class="muted">${p.note}</span>` : ''}</div>${p.html || ''}</div>`).join('');
      sc.hidden = !panels.length;
    }
    const sp = $('#sel-speed');
    if (sp && sp.value !== U.settings.speed) sp.value = U.settings.speed;
    const ob = $('#btn-online');
    if (ob) {
      const label = net.on ? 'Room ' + net.code : 'Play online';
      ob.hidden = !U.canOnline();
      if (ob.textContent !== label) ob.textContent = label;
      ob.classList.toggle('on', net.on);
    }
    const sub = $('#brand-sub');
    if (sub) sub.textContent = (TB.SCENARIO_NAMES[st.scenario] || 'Base game') + variantWords(st);
    U.renderModal(d);
    if (dialogShown() !== ui.bannerSaw) $('#banner').innerHTML = bannerHTML(d); // the banner speaks of the dialog now on show
    // a greyed control says why on hover too, not only when clicked
    for (const el of document.querySelectorAll('[data-why]:not([title])')) el.title = el.dataset.why;
  };
  function variantWords(st) {
    const v = st.variants || {};
    const w = [];
    if (v.two) w.push('for two');
    if (v.friendlyRobber) w.push('friendly robber');
    if (v.ports) w.push('ports');
    if (v.events) w.push('event cards');
    return w.length ? ' · ' + w.join(', ') : '';
  }

  // ------------------------------------------------------------ input
  const ACT = (U.ACT = {
    roll: () => U.act({ t: 'roll' }),
    end: () => { ui.mode = null; U.act({ t: 'end_turn' }); },
    skip: () => U.act({ t: 'skip' }),
    'robber-off': () => U.act({ t: 'move_robber', hex: -1 }),
    mode(ds) {
      ui.mode = ui.mode && ui.mode.type === ds.mode ? null : { type: ds.mode };
      U.render();
    },
    'mode-off': () => { ui.mode = null; U.render(); },
    'generic-go'(ds) {
      const list = U.genericActions().filter((a) => a.t === ds.t);
      if (!list.length) return;
      if (list.some(U.boardable)) {
        ui.genFrom = null;
        ui.mode = ui.mode && ui.mode.type === 'generic' && ui.mode.t === ds.t ? null : { type: 'generic', t: ds.t };
        U.render();
        if (ui.mode && list.some((a) => !U.boardable(a))) U.chooseAmong(list.filter((a) => !U.boardable(a)), humanize(ds.t));
        return;
      }
      U.chooseAmong(list, humanize(ds.t));
    },
    'generic-list'() { const list = U.genericActions(); ui.modal = { type: 'choose', list, title: humanize(decision().type) }; U.render(); },
    'generic-rest'(ds) { const a = (ui.restList || [])[parseInt(ds.i, 10)]; if (a) U.act(a); },
    'generic-back'() { ui.genFrom = null; U.render(); },
    'neutral-pick'(ds) { ui.neutralPick = ds.n === '' ? null : parseInt(ds.n, 10); U.render(); },
    'sc-btn'(ds) {
      const b = (ui.scButtons || [])[parseInt(ds.i, 10)];
      if (!b) return;
      if (b.why) { U.toast(b.why, ''); return; }
      if (b.run) b.run();
      else if (b.act) U.act(b.act);
    },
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
    'buy-gold'(ds) { U.act({ t: 'buy_gold', give: ds.k }).then((ok) => { if (ok) U.toast('You buy 1 gold for ' + E().tradeRatio(U.state, U.me, ds.k) + ' ' + low(ds.k) + '.', 'good'); }); },
    'gold-res'(ds) { U.act({ t: 'gold_for_resource', get: ds.k }).then((ok) => { if (ok) U.toast('You pay ' + TB.GOLD_FOR_RESOURCE + ' gold for 1 ' + low(ds.k) + '.', 'good'); }); },
    'tok-forced'() { U.act({ t: 'spend_tokens', what: 'forced_trade' }); },
    'tok-robber'() { U.act({ t: 'spend_tokens', what: 'move_robber' }); },
    'tok-knight'() { U.act({ t: 'knight_tokens' }); },
    zoom(ds) {
      const steps = [1, 1.6, 2.2];
      const i = Math.max(0, Math.min(steps.length - 1, steps.indexOf(ui.zoom) + parseInt(ds.z, 10)));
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
      if (net.on && TB.Net && TB.Net.hint) { TB.Net.hint().then((r) => { if (r) { ui.hint = r.hint; U.render(); } }); return; }
      let h = null;
      try { h = TB.Bots && TB.Bots.hint ? TB.Bots.hint(st, U.me) : null; } catch (err) { console.error(err); }
      ui.hint = h ? { text: h.why || h.text || 'This is what the strongest bot would do.', action: h.action || null } : { text: TB.Bots ? 'No advice is available for this decision.' : 'The advisor is not available in this build.', action: null };
      U.render();
    },
    'hint-x': () => { ui.hint = null; U.render(); },
    'hint-do'() {
      const a = ui.hint && ui.hint.action;
      ui.hint = null;
      ui.mode = null;
      if (a && a.t === 'offer_trade') U.offerTrade(a);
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
      const P = plug();
      const fn = (P.ACT && P.ACT[el.dataset.act]) || ACT[el.dataset.act];
      if (fn) fn(el.dataset, el, ev);
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        if (ui.modal && !ui.modal.locked) ACT['close-modal']();
        // a decision you must answer cannot be closed, but Esc steps it aside to look at the board ("View board")
        else if (ui.shown && ui.shown.locked && ui.shown.peekable && !ui.peek && document.querySelector('.dialog')) { ui.peek = true; U.render(); }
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
