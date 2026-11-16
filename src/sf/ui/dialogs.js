/* Saltwind Isles — dialogs: forced decisions, trading, development cards, new game, rules, final scores. */
(function (root) {
  'use strict';
  const BH = root.BH, SF = root.SF;
  const Art = SF.Art, Board = SF.Board, U = SF.UI;
  const E = () => SF.E;
  const RES = SF.RES, LABEL = SF.LABEL;
  const ui = U.ui, esc = U.esc, icon = Art.icon, btn = U.btn, ACT = U.ACT, low = U.low, plural = U.plural;
  const $ = (s) => document.querySelector(s);
  const sum = (o) => RES.reduce((n, k) => n + (o[k] || 0), 0);
  const clean = (o) => { const r = {}; for (const k of RES) if (o[k] > 0) r[k] = o[k]; return r; };

  const chipBtn = (k, n, act, extra, sub) =>
    `<button class="chip pickable r-${k}" data-act="${act}" data-k="${k}" ${extra || ''} title="${LABEL[k]}">${icon(k)}<b>${n}</b><span>${sub || LABEL[k]}</span></button>`;
  const cardsLine = (o) => {
    let s = '';
    for (const k of RES) if (o[k]) s += `<span class="chip r-${k} mini" title="${LABEL[k]}">${icon(k)}<b>${o[k]}</b><span>${LABEL[k]}</span></span>`;
    return `<div class="chips">${s || '<span class="muted">nothing</span>'}</div>`;
  };

  // pick `count` cards out of `pool` into ui.pick (a hand to discard from, or the bank to take from)
  function picker(pool, count, verb, poolName) {
    const n = sum(ui.pick);
    let avail = '', chosen = '';
    for (const k of RES) {
      const left = (pool[k] || 0) - (ui.pick[k] || 0);
      if (pool[k] > 0) avail += chipBtn(k, left, 'pick-add', left > 0 && n < count ? '' : 'disabled');
      if (ui.pick[k]) chosen += chipBtn(k, ui.pick[k], 'pick-del');
    }
    return (
      `<p class="dlg-label">${poolName || 'Your hand'}</p><div class="chips">${avail || '<span class="muted">Nothing to choose from.</span>'}</div>` +
      `<p class="dlg-label">${verb} <b>${n}</b> of ${count}</p><div class="chips chosen">${chosen || '<span class="muted">Click cards above to choose them.</span>'}</div>`
    );
  }

  // ------------------------------------------------------------ forced decisions
  function decisionModal(d) {
    const st = U.state, me = U.me, pl = st.players[me];
    const key = d.type + ':' + st.seq;
    if (ui.pickKey !== key) { ui.pick = {}; ui.pickKey = key; ui.peek = false; }
    switch (d.type) {
      case 'discard':
        return {
          title: 'Discard ' + plural(d.count, 'card'), peekable: true,
          body: `<p>A 7 was rolled and you hold ${U.handSize(st, me)} cards, more than 7, so half of them (rounded down) go back to the bank. You choose which.</p>` + picker(pl.hand, d.count, 'Discarding'),
          actions: btn('Discard', 'submit-discard', 'primary', sum(ui.pick) === d.count ? '' : 'disabled'),
        };
      case 'steal':
        return {
          title: d.via === 'pirate' ? 'The pirate boards a ship: whom do you rob?' : 'Whom does the robber rob?', peekable: true,
          body: `<p>You take one random card from their hand.</p><div class="choices">` +
            d.options.map((q) => `<button class="choice" data-act="steal" data-p="${q}">${U.pname(q)}<span class="muted">${plural(U.handSize(st, q), 'card')} · ${U.visibleVP(st, q)} points</span></button>`).join('') + `</div>`,
        };
      case 'gold_pick': {
        const why = { production: 'Your gold field came up.', setup: 'Your second settlement stands beside a gold field.', discovery: 'You discovered a gold field in the mist.' }[d.reason] || 'A gold field pays you.';
        return {
          title: 'Gold: take ' + plural(d.count, 'resource'), peekable: true,
          body: `<p>${why} Choose any ${d.count === 1 ? 'resource' : d.count + ' resources'} from the bank.</p>` + picker(st.bank, d.count, 'Taking', 'The bank'),
          actions: btn('Take them', 'submit-gold', 'primary', sum(ui.pick) === d.count ? '' : 'disabled'),
        };
      }
      case 'trade_response': {
        const can = Object.keys(d.get).every((k) => pl.hand[k] >= d.get[k]);
        return {
          title: esc(st.players[d.from].name) + ' offers a trade', peekable: true,
          body: `<p class="dlg-label">They give you</p>${cardsLine(d.give)}<p class="dlg-label">They want from you</p>${cardsLine(d.get)}` +
            (can ? '' : `<p class="warnline">You do not hold what they are asking for.</p>`) +
            `<p class="muted">They have ${U.visibleVP(st, d.from)} points you can see. You hold ${plural(U.handSize(st, me), 'card')}.</p>`,
          actions: btn('Decline', 'respond', '', 'data-ok="0"') + btn('Accept', 'respond', 'primary', 'data-ok="1"' + (can ? '' : ' disabled')),
        };
      }
    }
    return null;
  }

  // ------------------------------------------------------------ development cards
  function devModal(m) {
    const st = U.state, me = U.me;
    const C = SF.DEV[m.card];
    const n = sum(ui.pick);
    if (m.card === 'year_of_plenty') {
      return {
        title: 'Play Year of Plenty',
        body: `<p class="cardtext">${esc(C.text)}</p>` + picker(st.bank, 2, 'Taking', 'The bank') + `<p class="muted">You may take two of the same.</p>`,
        actions: btn('Cancel', 'close-modal') + btn('Take them', 'dev-yop', 'primary', n === 2 ? '' : 'disabled'),
      };
    }
    if (m.card === 'monopoly') {
      const others = st.players.filter((p) => p.id !== me);
      return {
        title: 'Play Monopoly',
        body: `<p class="cardtext">${esc(C.text)}</p><div class="chips">` + RES.map((k) => chipBtn(k, st.players[me].hand[k], 'dev-mono')).join('') +
          `</div><p class="muted">The number on each card is how many you hold. Between them the others hold ${others.reduce((x, p) => x + U.handSize(st, p.id), 0)} cards, but you cannot see which.</p>`,
        actions: btn('Cancel', 'close-modal'),
      };
    }
    return null;
  }
  U.playDev = function (card) {
    const why = U.devWhy(card);
    if (why) { U.toast(why, 'err'); return; }
    ui.mode = null;
    ui.hint = null;
    if (card === 'year_of_plenty' || card === 'monopoly') {
      ui.pick = {};
      ui.pickKey = 'dev';
      ui.modal = { type: 'dev', card };
      U.render();
      return;
    }
    U.act({ t: 'play', card }); // knight: then move the robber or pirate; road building: then place two
  };

  // ------------------------------------------------------------ trading
  const newTrade = () => ({ tab: 'bank', give: null, get: null, og: {}, ow: {}, msgs: [] });
  function tradeModal() {
    const st = U.state, me = U.me, E_ = E();
    const t = ui.trade;
    const h = st.players[me].hand;
    let body = `<div class="tabs" role="tablist">` +
      `<button role="tab" class="${t.tab === 'bank' ? 'on' : ''}" data-act="trade-tab" data-tab="bank">Bank and harbors</button>` +
      `<button role="tab" class="${t.tab === 'rivals' ? 'on' : ''}" data-act="trade-tab" data-tab="rivals">Other players</button></div>`;
    let actions = '';
    if (t.tab === 'bank') {
      const ratio = t.give ? E_.tradeRatio(st, me, t.give) : 0;
      body += `<p class="dlg-label">You give</p><div class="chips">` + RES.map((k) => {
        const r = E_.tradeRatio(st, me, k);
        return `<button class="chip pickable r-${k}${t.give === k ? ' on' : ''}" data-act="bank-give" data-k="${k}" ${h[k] >= r ? '' : 'disabled'} title="${LABEL[k]}: ${r} for 1">${icon(k)}<b>${h[k]}</b><span>${r}:1</span></button>`;
      }).join('') + `</div><p class="dlg-label">You take</p><div class="chips">` + RES.map((k) =>
        `<button class="chip pickable r-${k}${t.get === k ? ' on' : ''}" data-act="bank-get" data-k="${k}" ${k !== t.give && st.bank[k] > 0 ? '' : 'disabled'} title="${LABEL[k]}: ${st.bank[k]} left in the bank">${icon(k)}<b>${h[k]}</b><span>${LABEL[k]}</span></button>`).join('') + `</div>`;
      const ports = Object.keys(U.safe(() => E_.ports(st, me), {}) || {});
      const list = ports.length ? ports.map((p) => (p === 'any' ? '3:1 on anything' : '2:1 ' + low(p))).join(', ') : 'none yet';
      body += `<p class="muted">The bank swaps 4 matching cards for 1. A settlement or city on a harbor improves that: a 3:1 harbor for anything, a 2:1 harbor for its own resource. Your harbors: ${list}.</p>`;
      const ready = t.give && t.get && h[t.give] >= ratio;
      actions = btn('Done', 'close-modal') + btn(ready ? `Trade ${ratio} ${low(t.give)} for 1 ${low(t.get)}` : 'Choose what to give and take', 'bank-trade', 'primary', ready ? '' : 'disabled');
    } else {
      const g = sum(t.og), w = sum(t.ow);
      let give = '', give2 = '', want = '', want2 = '';
      for (const k of RES) {
        if (h[k] > 0) give += chipBtn(k, h[k] - (t.og[k] || 0), 'tr-give-add', h[k] - (t.og[k] || 0) > 0 && !t.ow[k] ? '' : 'disabled');
        if (t.og[k]) give2 += chipBtn(k, t.og[k], 'tr-give-del');
        want += chipBtn(k, t.ow[k] || 0, 'tr-want-add', t.og[k] ? 'disabled' : '');
        if (t.ow[k]) want2 += chipBtn(k, t.ow[k], 'tr-want-del');
      }
      body += `<p class="dlg-label">Your hand: click to offer</p><div class="chips">${give || '<span class="muted">You hold no cards.</span>'}</div>` +
        `<p class="dlg-label">You offer <b>${g}</b></p><div class="chips chosen">${give2 || '<span class="muted">nothing yet</span>'}</div>` +
        `<p class="dlg-label">Click what you want in return</p><div class="chips">${want}</div>` +
        `<p class="dlg-label">You ask for <b>${w}</b></p><div class="chips chosen">${want2 || '<span class="muted">nothing yet</span>'}</div>`;
      const ok = g > 0 && w > 0;
      body += `<div class="askrow">` + st.players.filter((p) => p.id !== me).map((p) =>
        btn('Offer to ' + esc(p.name) + ` <span class="muted">${plural(U.handSize(st, p.id), 'card')}</span>`, 'tr-ask', 'small', `data-p="${p.id}"` + (ok ? '' : ' disabled'))).join('') +
        btn('Ask everyone', 'tr-ask', 'small primary', 'data-p="all"' + (ok ? '' : ' disabled')) + `</div>`;
      if (t.msgs.length) body += `<ul class="trade-msgs">` + t.msgs.slice(-4).map((m) => `<li class="${m.ok ? 'yes' : 'no'}">${m.text}</li>`).join('') + `</ul>`;
      body += `<p class="muted">The others judge an offer by what they need and by how close you are to winning. Nobody has to say yes.</p>`;
      actions = btn('Done', 'close-modal');
    }
    return { title: 'Trade', body, actions, cls: 'wide' };
  }

  // offer a trade to one bot; true if they took it
  U.offerTrade = function (a) {
    const st = U.state, me = U.me;
    const before = JSON.stringify(st.players[me].hand);
    const r = E().tryApply(st, { t: 'offer_trade', to: a.to, give: clean(a.give || {}), get: clean(a.get || {}) });
    if (!r.ok) { U.toast(r.error || 'That offer is not allowed.', 'err'); U.render(); return null; }
    U.settleBots();
    const ok = JSON.stringify(st.players[me].hand) !== before;
    if (!ui.modal || ui.modal.type !== 'trade') U.toast(st.players[a.to].name + (ok ? ' accepts your offer.' : ' declines your offer.'), ok ? 'good' : '');
    U.changed();
    return ok;
  };

  // ------------------------------------------------------------ new game
  const previewCache = {};
  function newModal(m) {
    const s = U.settings;
    const colors = Object.keys(Art.COLORS);
    const sc = SF.scenario(s.scenario);
    const key = [m.seed, s.scenario, s.shuffleTiles, s.shuffleNumbers, s.shufflePorts, s.fair].join(':');
    if (!previewCache[key]) {
      let svg = '', vb = '0 0 100 70';
      try {
        const tmp = E().newGame(U.newGameOptions(m.seed));
        vb = Board.viewBox(tmp).str;
        svg = Board.render(tmp, {});
      } catch (err) { console.error(err); svg = ''; }
      previewCache[key] = { svg, vb };
    }
    const pv = previewCache[key];
    const check = (k, label, note) => `<label class="check"><input type="checkbox" id="ng-${k}" data-bind="${k}" ${s[k] ? 'checked' : ''}><span><strong>${label}</strong>${note ? `<small>${note}</small>` : ''}</span></label>`;
    const sel = (i) => `<label class="rival"><span>${U.BOT_NAMES[i]}</span><select id="ng-l${i}" data-bind="level" data-i="${i}">` +
      ['easy', 'medium', 'hard'].map((l) => `<option value="${l}" ${s.levels[i] === l ? 'selected' : ''}>${l[0].toUpperCase() + l.slice(1)}</option>`).join('') + `</select></label>`;
    const scen = SF.SCENARIOS.map((x) =>
      `<button class="choice scen${x.id === s.scenario ? ' on' : ''}" data-act="ng-scen" data-id="${x.id}" aria-pressed="${x.id === s.scenario}">` +
      `<strong>${esc(x.name)}</strong><span class="scen-meta">${x.target} points · ${x.setup === 'home' ? 'start on the home island' : 'start anywhere'} · island bonus +${x.islandBonus}</span>` +
      `<span class="muted">${esc(x.blurb)}</span></button>`).join('');
    const targets = [10, 11, 12, 13, 14, 15, 16];
    const body =
      `<div class="ng sf-ng"><div class="ng-form">` +
      `<label class="field"><span>Your name</span><input id="ng-name" type="text" maxlength="14" value="${esc(s.name)}" autocomplete="off"></label>` +
      `<div class="field"><span>Your colour</span><div class="swatches">` +
      colors.map((c) => `<button class="swatch${s.color === c ? ' on' : ''}" data-act="ng-color" data-c="${c}" style="--pc:${Art.COLORS[c].fill}" title="${Art.COLORS[c].name}" aria-label="${Art.COLORS[c].name}"></button>`).join('') + `</div></div>` +
      `<div class="field"><span>Other players</span><div class="rivals">${sel(0)}${sel(1)}${sel(2)}</div>` +
      `<div class="quick">${btn('All easy', 'ng-all', 'small', 'data-l="easy"')}${btn('All medium', 'ng-all', 'small', 'data-l="medium"')}${btn('All hard', 'ng-all', 'small', 'data-l="hard"')}</div></div>` +
      `<div class="field"><span>Scenario</span><div class="choices">${scen}</div></div>` +
      `<div class="field"><span>Chart</span>` +
      check('shuffleTiles', 'Shuffle the land hexes', '') + check('shuffleNumbers', 'Shuffle the number discs', '') + check('shufflePorts', 'Shuffle the harbors', '') +
      check('fair', 'Keep the shuffle fair', 'No 6 beside an 8, no matching numbers side by side, no corner above 12 pips, gold never on 6 or 8, and the home island holds every resource.') + `</div>` +
      `<label class="field"><span>Points to win</span><select id="ng-target" data-bind="target">` +
      `<option value="0" ${!s.target ? 'selected' : ''}>Scenario default (${sc.target})</option>` +
      targets.map((n) => `<option value="${n}" ${s.target === n ? 'selected' : ''}>${n}</option>`).join('') + `</select></label>` +
      `</div><div class="ng-preview"><svg viewBox="${pv.vb}" class="preview-board sf-preview" role="img" aria-label="Preview of the chart">${pv.svg}</svg>` +
      `<p class="scen-now"><strong>${esc(sc.name)}</strong> ${esc(sc.blurb)}</p>` +
      `<div class="quick">${btn('Deal again', 'ng-reroll', 'small')}<span class="muted">This is the chart you will play on.${sc.id === 'mist' ? ' The mist hides what lies to the east.' : ''}</span></div></div></div>`;
    const intro = m.first ? `<p class="intro">Build roads on land and ships at sea, settle new islands for bonus points, pan for gold and keep clear of the pirate. Pick a scenario and how tough your three rivals are.</p>` : '';
    return {
      title: m.first ? 'Welcome to Saltwind Isles' : 'New game', body: intro + body, cls: 'wide',
      actions: btn(m.first ? 'How to play' : 'Cancel', m.first ? 'open-rules-first' : 'close-modal') + btn('Start game', 'ng-start', 'primary'),
    };
  }

  // ------------------------------------------------------------ final scores
  function overModal() {
    const st = U.state, E_ = E();
    const w = st.winner != null ? st.winner : st.cur;
    const rows = st.players.slice().sort((a, b) => E_.vp(st, b.id) - E_.vp(st, a.id)).map((p) => {
      const v = U.safe(() => E_.vpBreakdown(st, p.id), {});
      return `<tr class="${p.id === w ? 'win' : ''}"><td>${U.pname(p.id)}${p.bot ? ` <span class="muted">${U.LEVEL_LABEL[p.bot] || p.bot}</span>` : ''}</td>` +
        [v.settlements, v.cities, v.islands, v.army, v.route, v.vpCards].map((n) => `<td class="num">${n || '·'}</td>`).join('') + `<td class="num total">${E_.vp(st, p.id)}</td></tr>`;
    }).join('');
    const body =
      `<p>${w === U.me ? 'The isles are yours.' : esc(st.players[w].name) + ' reached ' + st.target + ' points first.'} The game took ${st.turn} turns on ${esc(U.scenarioOf(st).name)}.</p>` +
      `<div class="tablewrap"><table class="score"><thead><tr><th>Player</th><th class="num">Settlements</th><th class="num">Cities</th><th class="num">Islands</th><th class="num">Army</th><th class="num">Route</th><th class="num">VP cards</th><th class="num">Total</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    return { title: w === U.me ? 'You win' : esc(st.players[w].name) + ' wins', body, actions: btn('Look at the board', 'close-over') + btn('New game', 'open-new', 'primary'), locked: true, cls: 'wide' };
  }

  function confirmModal(m) {
    return { title: esc(m.title), body: `<p>${esc(m.text)}</p>`, actions: btn(esc(m.no || 'Cancel'), 'close-modal') + btn(esc(m.yes || 'OK'), 'confirm-yes', 'primary') };
  }

  function rulesModal(m) {
    const tabs = SF.Rules.TABS;
    const body = `<div class="tabs" role="tablist">` + tabs.map((t) => `<button role="tab" class="${m.tab === t.id ? 'on' : ''}" data-act="rules-tab" data-tab="${t.id}">${t.name}</button>`).join('') + `</div>` +
      `<div class="rules">${SF.Rules.html(m.tab)}</div>`;
    return { title: 'How to play Saltwind Isles', body, actions: btn('Close', 'close-modal', 'primary'), cls: 'wide tall' };
  }

  // ------------------------------------------------------------ render
  U.renderModal = function (d) {
    const st = U.state;
    const rootEl = $('#modal-root');
    const M = ui.modal;
    let m = null;
    if (M && M.type === 'confirm') m = confirmModal(M);
    else if (M && M.type === 'new') m = newModal(M);
    else if (st.phase === 'over' && !ui.overSeen) m = overModal();
    else if (M && M.type === 'rules') m = rulesModal(M);
    else if (d.player === U.me && st.phase !== 'over') { m = decisionModal(d); if (m) { m.decision = true; m.locked = true; } }
    if (!m && M) {
      if (M.type === 'trade') m = tradeModal();
      else if (M.type === 'dev') m = devModal(M);
    }
    if (!m) { rootEl.innerHTML = ''; ui.modalHTML = ''; return; }
    if (m.peekable && ui.peek) {
      rootEl.innerHTML = `<button class="peek-pill" data-act="unpeek">Back to: ${m.title}</button>`;
      ui.modalHTML = '';
      return;
    }
    const prev = rootEl.querySelector('.dlg-body');
    const scroll = prev ? prev.scrollTop : 0;
    const head = m.locked
      ? `<span class="dlg-tools">${m.decision ? btn(icon('bulb', 'sm') + ' Hint', 'hint', 'small') : ''}${m.peekable ? btn('View board', 'peek', 'small') : ''}</span>`
      : `<button class="x" data-act="close-modal" aria-label="Close">×</button>`;
    if (m.decision && ui.hint) {
      m.body = `<div class="hintbox">${icon('bulb')}<p>${esc(ui.hint.text)}</p>` + (ui.hint.action ? btn('Do it', 'hint-do', 'small primary') : '') + `</div>` + m.body;
    }
    const html = `<div class="scrim" data-act="scrim" data-locked="${m.locked ? 1 : 0}"><div class="dialog ${m.cls || ''}" role="dialog" aria-modal="true" aria-labelledby="dlg-title">` +
      `<div class="dlg-head"><h2 id="dlg-title">${m.title}</h2>${head}</div><div class="dlg-body">${m.body}</div>` +
      (m.actions ? `<div class="dlg-actions">${m.actions}</div>` : '') + `</div></div>`;
    if (html === ui.modalHTML) return; // unchanged: leave it alone so an open select or typed name survives
    const at = document.activeElement;
    const keep = at && at.id === 'ng-name' ? { value: at.value, a: at.selectionStart, b: at.selectionEnd } : null;
    rootEl.innerHTML = html;
    ui.modalHTML = html;
    if (keep) {
      const el = document.getElementById('ng-name');
      if (el) { el.value = keep.value; el.focus(); try { el.setSelectionRange(keep.a, keep.b); } catch (err) { /* ignore */ } }
    }
    const now = rootEl.querySelector('.dlg-body');
    if (now && scroll && ui.keepScroll) now.scrollTop = scroll;
    ui.keepScroll = false;
  };

  // ------------------------------------------------------------ handlers
  const closeModal = () => { ui.modal = ui.modal && ui.modal.back ? ui.modal.back : null; U.render(); U.schedule(); };
  function readName() {
    const el = $('#ng-name');
    if (el) U.settings.name = el.value.trim() || 'Player';
  }
  Object.assign(ACT, {
    'close-modal': closeModal,
    scrim(ds, el, ev) { if (ev.target === el && ds.locked !== '1') closeModal(); },
    'confirm-yes'() { const m = ui.modal; ui.modal = null; if (m && m.run) m.run(); else U.render(); },
    peek() { ui.peek = true; U.render(); },
    unpeek() { ui.peek = false; U.render(); },
    'open-new'() { ui.modal = { type: 'new', seed: Math.floor(Math.random() * 4294967296) }; clearTimeout(ui.timer); U.render(); },
    'open-rules'() { ui.modal = { type: 'rules', tab: 'basics' }; U.render(); },
    'open-rules-first'() { readName(); ui.modal = { type: 'rules', tab: 'basics', back: ui.modal }; U.render(); },
    'rules-tab'(ds) { ui.modal.tab = ds.tab; U.render(); const b = $('.dlg-body'); if (b) b.scrollTop = 0; },
    'open-trade'() { ui.mode = null; ui.trade = ui.trade || newTrade(); ui.trade.msgs = []; ui.modal = { type: 'trade' }; U.render(); },
    'show-over'() { ui.overSeen = false; U.render(); },
    'close-over'() { ui.overSeen = true; U.render(); },

    'pick-add'(ds) { ui.pick[ds.k] = (ui.pick[ds.k] || 0) + 1; ui.keepScroll = true; U.render(); },
    'pick-del'(ds) { ui.pick[ds.k]--; if (ui.pick[ds.k] <= 0) delete ui.pick[ds.k]; ui.keepScroll = true; U.render(); },
    'submit-discard': () => U.act({ t: 'discard', cards: clean(ui.pick) }),
    'submit-gold': () => U.act({ t: 'gold', cards: clean(ui.pick) }),
    steal: (ds) => U.act({ t: 'steal', target: parseInt(ds.p, 10) }),
    respond: (ds) => U.act({ t: 'respond', accept: ds.ok === '1' }),

    'play-dev': (ds) => U.playDev(ds.card),
    'dev-yop'() {
      const res = [];
      for (const k of RES) for (let i = 0; i < (ui.pick[k] || 0); i++) res.push(k);
      ui.modal = null;
      U.act({ t: 'play', card: 'year_of_plenty', res });
    },
    'dev-mono'(ds) { ui.modal = null; U.act({ t: 'play', card: 'monopoly', res: ds.k }); },

    'trade-tab'(ds) { ui.trade.tab = ds.tab; U.render(); },
    'bank-give'(ds) { ui.trade.give = ds.k; if (ui.trade.get === ds.k) ui.trade.get = null; U.render(); },
    'bank-get'(ds) { ui.trade.get = ds.k; U.render(); },
    'bank-trade'() {
      const t = ui.trade;
      if (U.act({ t: 'bank_trade', give: t.give, get: t.get })) {
        const st = U.state;
        if (t.give && st.players[U.me].hand[t.give] < E().tradeRatio(st, U.me, t.give)) { t.give = null; U.render(); }
      }
    },
    'tr-give-add'(ds) { ui.trade.og[ds.k] = (ui.trade.og[ds.k] || 0) + 1; ui.keepScroll = true; U.render(); },
    'tr-give-del'(ds) { ui.trade.og[ds.k]--; if (ui.trade.og[ds.k] <= 0) delete ui.trade.og[ds.k]; ui.keepScroll = true; U.render(); },
    'tr-want-add'(ds) { ui.trade.ow[ds.k] = (ui.trade.ow[ds.k] || 0) + 1; ui.keepScroll = true; U.render(); },
    'tr-want-del'(ds) { ui.trade.ow[ds.k]--; if (ui.trade.ow[ds.k] <= 0) delete ui.trade.ow[ds.k]; ui.keepScroll = true; U.render(); },
    'tr-ask'(ds) {
      const st = U.state, me = U.me, t = ui.trade;
      const who = ds.p === 'all' ? st.players.filter((p) => p.id !== me).map((p) => p.id) : [parseInt(ds.p, 10)];
      const offer = { give: clean(t.og), get: clean(t.ow) };
      for (const to of who) {
        // stop asking once the cards are no longer in hand (someone said yes)
        if (!Object.keys(offer.give).every((k) => st.players[me].hand[k] >= offer.give[k])) break;
        const ok = U.offerTrade({ to, give: offer.give, get: offer.get });
        if (ok == null) break;
        t.msgs.push({ ok, text: U.pname(to) + (ok ? ' accepts.' : ' declines.') });
        if (ok) { t.og = {}; t.ow = {}; break; }
      }
      ui.keepScroll = true;
      U.render();
    },

    'ng-color'(ds) { readName(); U.settings.color = ds.c; U.render(); },
    'ng-all'(ds) { readName(); U.settings.levels = [ds.l, ds.l, ds.l]; U.render(); },
    'ng-scen'(ds) { readName(); U.settings.scenario = ds.id; ui.keepScroll = true; U.render(); },
    'ng-reroll'() { readName(); ui.modal.seed = Math.floor(Math.random() * 4294967296); ui.keepScroll = true; U.render(); },
    'ng-start'() { readName(); const seed = ui.modal.seed; ui.modal = null; U.newGame(seed); },
  });

  U.onBind = function (el) {
    const s = U.settings, k = el.dataset.bind;
    if (k === 'level') s.levels[parseInt(el.dataset.i, 10)] = el.value;
    else if (k === 'target') s.target = parseInt(el.value, 10) || 0;
    else s[k] = el.checked;
    readName();
    ui.keepScroll = true;
    U.render();
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
