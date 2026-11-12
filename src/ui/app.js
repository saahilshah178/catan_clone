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
    mode: null, modal: null, hint: null, logLen: 0, fresh: { verts: {}, edges: {} }, pulse: null,
    raidSeen: 0, report: null, timer: null, pick: {}, pickKey: '', trade: null, rank: null, peek: false,
    overSeen: false, rolled: 0,
  });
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
    if (U.state) store.set('brackenhold.save', U.state);
  }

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

  function resetUi() {
    clearTimeout(ui.timer);
    const st = U.state;
    Object.assign(ui, {
      mode: null, modal: null, hint: null, logLen: st ? st.log.length : 0, fresh: { verts: {}, edges: {} }, pulse: null,
      raidSeen: st && st.lastRaid ? st.lastRaid.n : 0, report: null, pick: {}, pickKey: '', trade: null, rank: null, peek: false,
      overSeen: false, rolled: 0,
    });
  }

  U.boot = function (data) {
    const saved = store.get('brackenhold.settings');
    if (saved) Object.assign(U.settings, saved);
    const st = (data && data.state) || store.get('brackenhold.save');
    if (st && st.version === 1 && st.players && st.hexes) {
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
  };

  U.act = function (a) {
    const r = E.tryApply(U.state, a);
    if (!r.ok) { U.toast(r.error, 'err'); return false; }
    U.changed();
    return true;
  };

  U.changed = function () {
    const st = U.state;
    ui.hint = null;
    ui.fresh = { verts: {}, edges: {} };
    ui.pulse = null;
    const news = st.log.slice(ui.logLen);
    for (const en of news) {
      if (en.v != null && (en.kind === 'build' || en.kind === 'guard' || en.kind === 'award')) ui.fresh.verts[en.v] = 1;
      if (en.e != null && st.roads[en.e] != null) ui.fresh.edges[en.e] = 1;
      if (en.kind === 'roll') { ui.pulse = en.dice.a + en.dice.b; ui.rolled = en.n; }
      if (en.secret && en.secret[U.me] && en.p !== U.me && en.kind === 'steal') U.toast(en.secret[U.me], 'warn');
      if (en.kind === 'card' && en.p === U.me && en.secret) U.toast(en.secret[U.me], 'good');
      if (en.kind === 'gain' && en.p === U.me && en.cards && st.cur !== U.me && st.phase !== 'setup') U.toast('You collect ' + E.listCards(en.cards) + '.', 'good');
    }
    if (st.log.length > 900) st.log.splice(0, st.log.length - 600);
    ui.logLen = st.log.length;
    if (st.lastRaid && st.lastRaid.n > ui.raidSeen) {
      ui.raidSeen = st.lastRaid.n;
      ui.report = st.lastRaid;
    }
    validateMode();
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
  function schedule() {
    clearTimeout(ui.timer);
    const st = U.state;
    if (!st || st.phase === 'over' || blocked()) return;
    const d = E.decision(st);
    if (d.player === U.me) return;
    const base = SPEED[U.settings.speed] == null ? 650 : SPEED[U.settings.speed];
    const k = d.type === 'main' ? 1 : d.type === 'preroll' ? 0.8 : 0.6;
    ui.timer = setTimeout(botStep, Math.round(base * k));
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
        for (const v of E.setupSpots(st)) t.verts[v] = { text: pipsAt(v), label: 'Crossing worth ' + pipsAt(v) + ' pips' };
        onV = (v) => U.act({ t: 'place_building', v });
        break;
      case 'setup_road':
        for (const e of topo.verts[d.v].edges) if (st.roads[e] == null) t.edges[e] = {};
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
        for (const e of E.roadSpots(st, me)) t.edges[e] = {};
        onE = (e) => U.act({ t: 'place_road', e });
        break;
      case 'turncoat_remove':
        setV(d.options, { kind: 'danger', over: true, label: 'This guard deserts' });
        onV = (v) => U.act({ t: 'remove_guard', v });
        break;
      case 'turncoat_place': {
        const spots = new Set(E.actions(st).filter((a) => a.t === 'post_guard').map((a) => a.v));
        setV(spots, { label: 'Post a guard here' });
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
        for (const e of E.roadSpots(st, me)) t.edges[e] = {};
        onE = (e) => U.act({ t: 'build_road', e });
        break;
      case 'village':
        for (const v of E.villageSpots(st, me)) t.verts[v] = { text: pipsAt(v) };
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
        for (const v of E.recruitSpots(st, me)) t.verts[v] = {};
        onV = (v) => U.act({ t: 'recruit', v });
        break;
      case 'guard': {
        const moves = E.guardMoves(st, me, m.v), disp = E.guardDisplacements(st, me, m.v);
        for (const v of moves) t.verts[v] = { label: 'March here' };
        for (const v of disp) t.verts[v] = { kind: 'danger', over: true, label: 'Drive off this guard' };
        for (const v of E.myGuards(st, me)) if (v !== m.v) t.verts[v] = { kind: 'select', over: true, label: 'Select this guard' };
        onV = (v) => {
          if (moves.includes(v)) { if (U.act({ t: 'guard_move', from: m.v, to: v })) { ui.mode = { type: 'guard', v }; U.render(); } }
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
          for (const v of E.promotable(st, me)) {
            if (m.picked.includes(v)) t.verts[v] = { kind: 'gold', over: true };
            else if (can(m.picked.concat([v]))) t.verts[v] = { over: true };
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
    const who = st.players[d.player];
    const mine = d.player === me;
    let title = '', detail = '', btns = '';
    if (st.phase === 'over') {
      title = esc(who.name) + ' wins the island';
      detail = 'Final score ' + E.vp(st, d.player) + ' points.';
      btns = btn('Final scores', 'show-over') + btn('New game', 'open-new', 'primary');
    } else if (!mine) {
      title = esc(who.name) + ' ' + (BOT_VERB[d.type] || 'is deciding');
      detail = st.cur === me ? 'Waiting on them before your turn continues.' : 'Turn ' + st.turn + '. The log on the right shows every move.';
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
          detail = 'Click one or two of your guards to promote, then confirm.';
          b = btn('Promote ' + m.picked.length, 'card-confirm', 'primary', m.picked.length ? '' : 'disabled') + b;
        }
        return ['Playing ' + c.name, detail, b];
      }
    }
    return ['Your move', '', done];
  }

  // ------------------------------------------------------------ side panels
  function die(n, cls) {
    const P = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }[n] || [];
    let s = `<svg class="die ${cls}" viewBox="0 0 36 36" aria-label="${n}"><rect x="1.5" y="1.5" width="33" height="33" rx="8" class="die-bg"/>`;
    for (const i of P) s += `<circle cx="${9 + (i % 3) * 9}" cy="${9 + Math.floor(i / 3) * 9}" r="3" class="die-pip"/>`;
    return s + `</svg>`;
  }
  function eventDie(ev) {
    const id = ev === 'raid' ? 'sail' : ev;
    return `<span class="die-ev ev-${ev}" title="${ev === 'raid' ? 'Raider sail: the fleet advances' : TRACKS[ev].name + ' crest: guild cards may be drawn'}">${icon(id)}</span>`;
  }

  function watchHTML() {
    const st = U.state, me = U.me;
    const fc = E.raidForecast(st);
    let track = '';
    for (let i = 0; i < BH.FLEET_STEPS; i++) {
      track += `<span class="step${i < st.fleet ? ' passed' : ''}${i === st.fleet ? ' ship' : ''}">${i === st.fleet ? icon('sail') : ''}</span>`;
    }
    track += `<span class="step shoreline" title="When the fleet reaches the shore, the raid resolves">${icon('town')}</span>`;
    const left = BH.FLEET_STEPS - st.fleet;
    const holds = fc.defense >= fc.strength;
    let warn = '';
    if (st.phase !== 'setup') {
      const mineTowns = st.buildings.some((b) => b && b.p === me && b.type === 'town' && !b.hall);
      const sackable = st.players.filter((p) => st.buildings.some((b) => b && b.p === p.id && b.type === 'town' && !b.hall));
      const min = sackable.length ? Math.min.apply(null, sackable.map((p) => fc.contrib[p.id])) : 0;
      if (!holds && mineTowns && fc.contrib[me] === min) warn = `<p class="warnline">If the raid landed now you would lose a town: you are the weakest defender.</p>`;
      else if (!holds) warn = `<p class="noteline">The island would fall, but a weaker defender than you would pay for it.</p>`;
      else {
        const max = Math.max.apply(null, fc.contrib);
        const top = fc.contrib.filter((c) => c === max).length;
        if (max > 0 && fc.contrib[me] === max) warn = `<p class="goodline">${top === 1 ? 'You would be named Defender of the Isle (1 point).' : 'You would share the honours and draw a guild card.'}</p>`;
        else warn = `<p class="noteline">The island would hold.</p>`;
      }
    }
    const chips = st.players.map((p) => `<span class="gchip" style="--pc:${Art.COLORS[p.color].fill}" title="${esc(p.name)}: ${fc.contrib[p.id]} strength on watch">${fc.contrib[p.id]}</span>`).join('');
    let dice = `<div class="dice idle"><span class="dice-none">No roll yet</span></div>`;
    if (st.dice) {
      const sum = st.dice.a + st.dice.b;
      dice = `<div class="dice${ui.rolled && ui.pulse ? ' rolled' : ''}">${die(st.dice.a, 'amber')}${die(st.dice.b, 'bone')}${eventDie(st.dice.ev)}` +
        `<span class="dice-sum${sum === 7 ? ' seven' : ''}">${sum}</span></div>`;
    }
    let hist = '';
    const rolls = st.rolls || [];
    const total = rolls.reduce((a, b) => a + (b || 0), 0);
    if (total > 0) {
      const max = Math.max.apply(null, rolls.slice(2));
      let bars = '';
      for (let n = 2; n <= 12; n++) {
        const c = rolls[n] || 0;
        bars += `<div class="hbar${st.dice && st.dice.a + st.dice.b === n ? ' now' : ''}" title="${n} rolled ${c} time${c === 1 ? '' : 's'}; expected ${(total * (6 - Math.abs(7 - n)) / 36).toFixed(1)}">` +
          `<span class="hcount">${c || ''}</span><span class="hfill" style="height:${Math.round((c / max) * 34)}px"></span><span class="hnum">${n}</span></div>`;
      }
      hist = `<div class="hist" role="img" aria-label="How often each total has been rolled this game">${bars}</div><p class="tnote">Rolls so far: ${total}. Hover a bar to compare with the odds.</p>`;
    }
    return (
      `<div class="panel-head"><h2>Raider fleet</h2><span class="muted">${left} step${left === 1 ? '' : 's'} out · about ${left * 2} rolls</span></div>` +
      `<div class="fleet" role="img" aria-label="Fleet is ${st.fleet} of ${BH.FLEET_STEPS} steps toward the island">${track}</div>` +
      `<div class="forecast"><span class="fc-num ${holds ? '' : 'bad'}"><b>${fc.strength}</b> raid</span><span class="fc-vs">vs</span><span class="fc-num"><b>${fc.defense}</b> on watch</span><span class="gchips">${chips}</span></div>` +
      warn + dice + hist
    );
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
        `<span class="plevel">${p.bot ? LEVEL_LABEL[p.bot] : 'you'}</span><span class="pvp" title="Victory points">${vp}<small>/${st.target}</small></span></div>` +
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
  function handHTML() {
    const st = U.state, me = U.me;
    const h = st.players[me].hand;
    const chip = (k) => `<div class="chip r-${k}${h[k] ? '' : ' zero'}" title="${LABEL[k]}">${icon(k)}<b>${h[k]}</b><span>${LABEL[k]}</span></div>`;
    const n = E.handSize(st, me), lim = E.discardLimit(st, me);
    return (
      `<div class="panel-head"><h2>Your hand</h2><span class="muted${n > lim ? ' over' : ''}" title="On a roll of 7, anyone holding more than their limit discards half">${n} card${n === 1 ? '' : 's'} · safe up to ${lim}</span></div>` +
      `<div class="hand-chips">${ALL.map(chip).join('')}</div>`
    );
  }

  function cardsHTML(d) {
    const st = U.state, me = U.me;
    const pl = st.players[me];
    let s = `<div class="panel-head"><h2>Guild cards</h2><span class="muted">${pl.cards.length} of ${BH.LIMITS.cards}</span></div>`;
    if (!pl.cards.length) return s + `<p class="empty">None yet. Raise a guild track, then hope its crest comes up on the event die.</p>`;
    s += `<div class="gcards">`;
    pl.cards.forEach((c) => {
      const playable = d.player === me && E.playOptions(st, me, c).length > 0;
      s += `<button class="gcard d-${CARDS[c].deck}${playable ? ' playable' : ''}" data-act="card" data-card="${c}">${icon(CARDS[c].deck, 'sm')}<span>${esc(CARDS[c].name)}</span></button>`;
    });
    return s + `</div>`;
  }

  function tracksHTML(d) {
    const st = U.state, me = U.me;
    const pl = st.players[me];
    const myMain = d.type === 'main' && d.player === me;
    let s = `<div class="panel-head"><h2>Guild tracks</h2><span class="muted">pay refined goods to climb</span></div><div class="tracks">`;
    for (const t of TRACK_IDS) {
      const T = TRACKS[t];
      const lvl = pl.tracks[t];
      const info = E.improveInfo(st, me, t, 0);
      let pips = '';
      for (let i = 1; i <= 5; i++) pips += `<span class="tpip${i <= lvl ? ' on' : ''}${i === 3 ? ' perk' : ''}${i >= 4 ? ' hall' : ''}" title="${esc(T.levels[i - 1])}${i === 3 ? ': ' + esc(T.perk) : ''}${i >= 4 ? ' (Grand Hall)' : ''}">${i}</span>`;
      const hall = st.halls[t];
      let hallTxt;
      if (!hall) hallTxt = 'Grand Hall unclaimed: first to level 4.';
      else if (hall.p === me) hallTxt = pl.tracks[t] >= 5 ? 'The Grand Hall is yours for good.' : 'You hold the Grand Hall until a rival beats you to level 5.';
      else hallTxt = esc(st.players[hall.p].name) + ' holds the Grand Hall' + (st.players[hall.p].tracks[t] >= 5 ? ' for good.' : ': reach level 5 first to seize it.');
      const draw = lvl ? 'Draws on amber ' + (lvl >= 5 ? '1–6' : '1–' + (lvl + 1)) + '.' : 'No card draws yet.';
      const cost = {};
      cost[T.goods] = info.cost;
      const can = myMain && info.ok;
      const why = !myMain ? 'Only during your own turn, after rolling' : info.reason;
      s +=
        `<div class="track t-${t}"><div class="track-head">${icon(t)}<strong>${T.name}</strong><span class="muted">${lvl ? esc(T.levels[lvl - 1]) : 'not started'}</span></div>` +
        `<div class="tpips">${pips}</div>` +
        `<p class="tnote">${draw} ${hallTxt}</p>` +
        (lvl < 5
          ? `<button class="btn small" data-act="improve" data-track="${t}" ${can ? '' : `aria-disabled="true" data-why="${esc(why)}" title="${esc(why)}"`}>Build ${esc(T.levels[lvl])} ${U.costHTML(cost)}</button>`
          : `<span class="muted">Complete</span>`) +
        `</div>`;
    }
    return s + `</div>`;
  }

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
    let s = `<div class="panel-head"><h2>Build</h2><span class="muted">pieces left shown on each</span></div><div class="builds">`;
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
    const d = E.decision(st);
    const targets = computeTargets(d);
    const boardEl = $('#board');
    boardEl.innerHTML = Board.render(st, {
      targets, fresh: ui.fresh, selected: ui.mode && ui.mode.type === 'guard' ? ui.mode.v : null,
      hint: ui.hint && ui.hint.action, pulseNum: ui.pulse,
    });
    boardEl.classList.toggle('targeting', !!(onV || onE || onH));
    $('#banner').innerHTML = bannerHTML(d);
    $('#watch').innerHTML = watchHTML();
    $('#standings').innerHTML = standingsHTML(d);
    const logEl = $('#log-list');
    logEl.innerHTML = logHTML();
    logEl.scrollTop = logEl.scrollHeight;
    $('#hand').innerHTML = handHTML();
    $('#gcards').innerHTML = cardsHTML(d);
    $('#tracks').innerHTML = tracksHTML(d);
    $('#build').innerHTML = buildHTML(d);
    const sp = $('#sel-speed');
    if (sp && sp.value !== U.settings.speed) sp.value = U.settings.speed;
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
      U.act({ t: 'play', card: m.card, guards: m.picked.slice() });
    },
    hint() {
      const st = U.state;
      if (E.decision(st).player !== U.me) return;
      let h = null;
      try { h = BH.Bot && BH.Bot.advise ? BH.Bot.advise(st) : null; } catch (err) { console.error(err); }
      ui.hint = h || { text: 'No advice available for this decision.', action: null };
      U.render();
    },
    'hint-x': () => { ui.hint = null; U.render(); },
    'hint-do'() {
      const a = ui.hint && ui.hint.action;
      ui.hint = null;
      ui.mode = null;
      if (a) { U.act(a); U.settleBots(); U.changed(); }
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
      if (tg) { boardClick(tg); return; }
      const el = ev.target.closest('[data-act]');
      if (!el || el.disabled) return;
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
        boardClick(ev.target);
        return;
      }
      // single-key shortcuts, only when no dialog is open and nothing is being typed
      const tag = ev.target.tagName;
      if (ev.ctrlKey || ev.metaKey || ev.altKey || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || document.querySelector('.dialog')) return;
      const st = U.state;
      if (!st || st.phase === 'over') return;
      const d = E.decision(st);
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
    if (hot && hot.snapshot) hot.snapshot(() => ({ state: U.state }));
    if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
