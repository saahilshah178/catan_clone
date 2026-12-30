/* Saltwind Isles — dialogs: forced decisions, trading, development cards, new game, rules, final scores. */
(function (root) {
  'use strict';
  const BH = root.BH, SF = root.SF;
  const Art = SF.Art, Board = SF.Board, U = SF.UI;
  const E = () => SF.E;
  const RES = SF.RES, LABEL = SF.LABEL;
  const ui = U.ui, net = U.net, esc = U.esc, icon = Art.icon, btn = U.btn, ACT = U.ACT, low = U.low, plural = U.plural;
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

  // pick `count` cards out of `pool` into ui.pick (a hand to discard from, or the supply to take from)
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
          body: `<p>A 7 was rolled and you hold ${U.handSize(st, me)} cards, more than 7, so half of them (rounded down) go back to the supply. You choose which.</p>` + picker(pl.hand, d.count, 'Discarding'),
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
          body: `<p>${why} Choose any ${d.count === 1 ? 'resource' : d.count + ' resources'} from the supply.</p>` + picker(st.supply, d.count, 'Taking', 'The supply'),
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
    if (m.card === 'invention') {
      return {
        title: 'Play Invention',
        body: `<p class="cardtext">${esc(C.text)}</p>` + picker(st.supply, 2, 'Taking', 'The supply') + `<p class="muted">You may take two of the same.</p>`,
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
    if (card === 'invention' || card === 'monopoly') {
      ui.pick = {};
      ui.pickKey = 'dev';
      ui.modal = { type: 'dev', card };
      U.render();
      return;
    }
    U.act({ t: 'play', card }); // knight: then move the robber or pirate; road building: then place two
  };

  // ------------------------------------------------------------ trading
  // Offers are answered in their own time: a bot at once, a person when they get to it. The offer
  // stays out until state.lastTrade moves on; then the answer is shown and the queue goes on.
  const newTrade = () => ({ tab: 'supply', give: null, get: null, og: {}, ow: {}, msgs: [], queue: null, offer: null, waiting: null, sending: null });
  // while an offer is with a rival nothing else can be traded; the line sits beside the buttons, always in view
  const waitLine = (t) => (t.waiting ? `<span class="dlg-note waitline" role="status">Waiting for ${esc(U.state.players[t.waiting.to].name)} to answer...</span>` : '');
  function tradeModal() {
    const st = U.state, me = U.me, E_ = E();
    const t = ui.trade;
    const h = st.players[me].hand;
    let body = `<div class="tabs" role="tablist">` +
      `<button role="tab" class="${t.tab === 'supply' ? 'on' : ''}" data-act="trade-tab" data-tab="supply">Supply and ports</button>` +
      (st.p2 != null
        ? `<button role="tab" class="locked" aria-disabled="true" data-act="trade-tab" data-tab="rivals" data-why="As the second player you trade with the supply only, not with other players." title="As the second player you trade with the supply only">Other players</button></div>`
        : `<button role="tab" class="${t.tab === 'rivals' ? 'on' : ''}" data-act="trade-tab" data-tab="rivals">Other players</button></div>`);
    if (st.p2 != null) t.tab = 'supply';
    let actions = '';
    if (t.tab === 'supply') {
      const ratio = t.give ? E_.tradeRatio(st, me, t.give) : 0;
      body += `<p class="dlg-label">You give</p><div class="chips">` + RES.map((k) => {
        const r = E_.tradeRatio(st, me, k);
        return `<button class="chip pickable r-${k}${t.give === k ? ' on' : ''}" data-act="supply-give" data-k="${k}" ${h[k] >= r ? '' : 'disabled'} title="${LABEL[k]}: ${r} for 1">${icon(k)}<b>${h[k]}</b><span>${r}:1</span></button>`;
      }).join('') + `</div><p class="dlg-label">You take</p><div class="chips">` + RES.map((k) =>
        `<button class="chip pickable r-${k}${t.get === k ? ' on' : ''}" data-act="supply-get" data-k="${k}" ${k !== t.give && st.supply[k] > 0 ? '' : 'disabled'} title="${LABEL[k]}: ${st.supply[k]} left in the supply">${icon(k)}<b>${h[k]}</b><span>${LABEL[k]}</span></button>`).join('') + `</div>`;
      const ports = Object.keys(U.safe(() => E_.ports(st, me), {}) || {});
      const list = ports.length ? ports.map((p) => (p === 'any' ? '3:1 on anything' : '2:1 ' + low(p))).join(', ') : 'none yet';
      body += `<p class="muted">The supply swaps 4 matching cards for 1. A settlement or city on a port improves that: a 3:1 port for anything, a 2:1 port for its own resource. Your ports: ${list}.</p>`;
      const ready = t.give && t.get && h[t.give] >= ratio && !t.waiting;
      actions = waitLine(t) + btn('Done', 'close-modal') + btn(ready ? `Trade ${ratio} ${low(t.give)} for 1 ${low(t.get)}` : t.waiting ? 'An offer is out' : 'Choose what to give and take', 'supply-trade', 'primary', ready ? '' : 'disabled');
    } else {
      const g = sum(t.og), w = sum(t.ow);
      const out = t.waiting; // an offer is with a rival: nothing changes until they answer
      let give = '', give2 = '', want = '', want2 = '';
      for (const k of RES) {
        if (h[k] > 0) give += chipBtn(k, h[k] - (t.og[k] || 0), 'tr-give-add', !out && h[k] - (t.og[k] || 0) > 0 && !t.ow[k] ? '' : 'disabled');
        if (t.og[k]) give2 += chipBtn(k, t.og[k], 'tr-give-del', out ? 'disabled' : '');
        want += chipBtn(k, t.ow[k] || 0, 'tr-want-add', out || t.og[k] ? 'disabled' : '');
        if (t.ow[k]) want2 += chipBtn(k, t.ow[k], 'tr-want-del', out ? 'disabled' : '');
      }
      body += `<p class="dlg-label">Your hand: click to offer</p><div class="chips">${give || '<span class="muted">You hold no cards.</span>'}</div>` +
        `<p class="dlg-label">You offer <b>${g}</b></p><div class="chips chosen">${give2 || '<span class="muted">nothing yet</span>'}</div>` +
        `<p class="dlg-label">Click what you want in return</p><div class="chips">${want}</div>` +
        `<p class="dlg-label">You ask for <b>${w}</b></p><div class="chips chosen">${want2 || '<span class="muted">nothing yet</span>'}</div>`;
      const ok = g > 0 && w > 0 && !out;
      body += `<div class="askrow">` + st.players.filter((p) => p.id !== me).map((p) =>
        btn('Offer to ' + esc(p.name) + ` <span class="muted">${plural(U.handSize(st, p.id), 'card')}</span>`, 'tr-ask', 'small', `data-p="${p.id}"` + (ok ? '' : ' disabled'))).join('') +
        btn('Ask everyone', 'tr-ask', 'small primary', 'data-p="all"' + (ok ? '' : ' disabled')) + `</div>`;
      if (t.msgs.length) body += `<ul class="trade-msgs">` + t.msgs.slice(-4).map((m) => `<li class="${m.ok ? 'yes' : 'no'}">${m.text}</li>`).join('') + `</ul>`;
      body += `<p class="muted">The others judge an offer by what they need and by how close you are to winning. Nobody has to say yes.</p>`;
      actions = waitLine(t) + btn('Done', 'close-modal');
    }
    return { title: 'Trade', body, actions, cls: 'wide' };
  }

  function askNext() {
    const t = ui.trade, st = U.state;
    if (!t || t.waiting || !t.queue || !t.queue.length) { if (t) t.queue = null; return; }
    if (ui.busy) { setTimeout(() => { if (ui.trade === t) askNext(); }, 120); return; } // another request is still out
    // stop asking once the cards are no longer in hand
    if (!Object.keys(t.offer.give).every((k) => st.players[U.me].hand[k] >= t.offer.give[k])) { t.queue = null; U.render(); return; }
    const to = t.queue.shift();
    const mark = (t.sending = {});
    t.waiting = { to, n: st.lastTrade ? st.lastTrade.n : -1 };
    ui.keepScroll = true;
    U.act({ t: 'offer_trade', to, give: t.offer.give, get: t.offer.get }).then((ok) => {
      if (t.sending === mark) t.sending = null;
      if (ui.trade !== t || !t.waiting || t.waiting.to !== to) return;
      if (!ok) { t.waiting = null; t.queue = null; U.render(); return; } // the offer never went out
      U.afterChange();
      if (!t.waiting) U.render();
    });
  }
  // an offer made outside the trade dialog (the hint's "Do it") goes the same way
  U.offerTrade = function (a) {
    const t = ui.trade || (ui.trade = newTrade());
    if (t.waiting) return;
    t.queue = [a.to];
    t.offer = { give: clean(a.give || {}), get: clean(a.get || {}) };
    askNext();
  };
  // runs on every change of the table: has the rival we asked answered?
  U.afterChange = function () {
    const t = ui.trade, st = U.state;
    if (!t || !t.waiting) return;
    const w = t.waiting, lt = st.lastTrade;
    if (!(lt && lt.n > w.n && lt.from === U.me)) {
      const d = E().decision(st);
      if (t.sending || (d.type === 'trade_response' && d.from === U.me)) return; // on its way, or still with them
      t.waiting = null; // the table moved on without an answer
      t.queue = null;
      return;
    }
    const ok = !!(lt.to === w.to && lt.accepted);
    const open = !!(ui.modal && ui.modal.type === 'trade');
    t.waiting = null;
    t.msgs.push({ ok, text: U.pname(w.to) + (ok ? ' accepts.' : ' declines.') });
    if (open && t.tab === 'rivals') ui.scrollEnd = true;
    // an answer with the dialog closed (the hint's "Do it", or one that took its time) would otherwise go unnoticed
    if (!open) U.toast(st.players[w.to].name + (ok ? ' accepts your offer.' : ' declines your offer.'), ok ? 'good' : '');
    ui.keepScroll = true;
    if (ok) { t.og = {}; t.ow = {}; t.queue = null; }
    else if (t.queue && t.queue.length) Promise.resolve().then(() => { if (ui.trade === t) askNext(); });
    else t.queue = null;
  };

  // ------------------------------------------------------------ new game
  const previewCache = {};
  function newModal(m) {
    const s = U.settings;
    const colors = Object.keys(Art.COLORS);
    const sc = SF.scenario(s.scenario);
    const n = U.PLAYER_COUNTS.includes(s.players) ? s.players : 4;
    const key = [m.seed, s.scenario, s.shuffleTiles, s.shuffleNumbers, s.shufflePorts, s.fair, n].join(':');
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
    const counts = `<div class="field"><span>Players</span><div class="seg counts" role="group" aria-label="Number of players">` +
      U.PLAYER_COUNTS.map((c) => btn(c, 'ng-count', 'small' + (c === n ? ' on' : ''), `data-n="${c}" aria-pressed="${c === n}"`)).join('') + `</div>` +
      `<p class="muted ng-big">${n >= 7 ? 'Seven or eight players sail a bigger chart still (this site\'s own 7–8 box), and every turn a second player, four seats on, gets a part of their own: build and trade with the supply, no dice.'
        : n >= 5 ? 'Five or six players play on a bigger chart, and every turn a second player gets a part of their own: build and trade with the supply, no dice.'
          : 'Five to eight players sail a bigger chart, and each turn a second player gets a build-and-supply-trade part.'}</p></div>`;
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
      counts +
      `<div class="field"><span>Other players</span><div class="rivals">${Array.from({ length: n - 1 }, (_, i) => sel(i)).join('')}</div>` +
      `<div class="quick">${btn('All easy', 'ng-all', 'small', 'data-l="easy"')}${btn('All medium', 'ng-all', 'small', 'data-l="medium"')}${btn('All hard', 'ng-all', 'small', 'data-l="hard"')}</div></div>` +
      `<div class="field f-scen"><span>Scenario</span><div class="choices">${scen}</div></div>` +
      `<div class="field f-late"><span>Chart</span>` +
      check('shuffleTiles', 'Shuffle the land hexes', '') + check('shuffleNumbers', 'Shuffle the number discs', '') + check('shufflePorts', 'Shuffle the ports', '') +
      check('fair', 'Keep the shuffle fair', 'No 6 beside an 8, no matching numbers side by side, no corner above 12 pips, gold never on 6 or 8, and the home island holds every resource.') + `</div>` +
      `<label class="field f-late"><span>Points to win</span><select id="ng-target" data-bind="target">` +
      `<option value="0" ${!s.target ? 'selected' : ''}>Scenario default (${sc.target})</option>` +
      targets.map((n) => `<option value="${n}" ${s.target === n ? 'selected' : ''}>${n}</option>`).join('') + `</select></label>` +
      `</div><div class="ng-preview"><svg viewBox="${pv.vb}" class="preview-board sf-preview" role="img" aria-label="Preview of the chart">${pv.svg}</svg>` +
      `<p class="scen-now"><strong>${esc(sc.name)}</strong> ${esc(sc.blurb)}</p>` +
      `<div class="quick">${btn('Deal again', 'ng-reroll', 'small')}<span class="muted">This is the chart you will play on.${sc.id === 'mist' ? ' The mist hides the waters beyond the home island.' : ''}</span></div></div></div>`;
    const intro = m.first ? `<p class="intro">Build roads on land and ships at sea, settle new islands for bonus points, pan for gold and keep clear of the pirate. Pick a scenario, how many sail and how tough your rivals are.</p>` : '';
    const online = U.canOnline() ? btn('Play online with friends', 'open-online') : '';
    return {
      title: m.first ? 'Welcome to Saltwind Isles' : 'New game', body: intro + body, cls: 'wide',
      actions: btn(m.first ? 'How to play' : 'Cancel', m.first ? 'open-rules-first' : 'close-modal') + online + btn('Start game', 'ng-start', 'primary'),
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
    let body =
      `<p>${w === U.me ? 'The isles are yours.' : esc(st.players[w].name) + ' reached ' + st.target + ' points first.'} The game took ${st.turn} turns on ${esc(U.scenarioOf(st).name)}.</p>` +
      `<div class="tablewrap"><table class="score"><thead><tr><th>Player</th><th class="num">Settlements</th><th class="num">Cities</th><th class="num">Islands</th><th class="num">Army</th><th class="num">Route</th><th class="num">VP cards</th><th class="num">Total</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    let actions = btn('Look at the board', 'close-over') + btn('New game', 'open-new', 'primary');
    body += BH.Recap.html(E_, st, U.me, U.pname);
    if (net.on && net.view) {
      // in a room the table belongs to everyone: the host deals again, anyone may leave
      const v = net.view, host = v.host === v.you;
      actions = btn('Look at the board', 'close-over') + btn('New game', 'open-new') + btn('Leave room', 'room-leave', host ? '' : 'primary') + (host ? btn('Back to lobby', 'room-rematch', 'primary') : '');
      body += `<p class="noteline">${host ? 'Back to lobby keeps everyone in the room for another game.' : esc(v.seats[v.host].name) + ' can take everyone back to the lobby for another game.'} New game leaves the room and starts a solo game.</p>`;
    }
    return { title: w === U.me ? 'You win' : esc(st.players[w].name) + ' wins', body, actions, locked: true, cls: 'wide' };
  }

  // a yes/no question asked in the page
  function confirmModal(m) {
    return { title: esc(m.title), body: `<p>${esc(m.text)}</p>`, actions: btn(esc(m.no || 'Cancel'), 'close-modal') + btn(esc(m.yes || 'OK'), 'confirm-yes', 'primary') };
  }
  U.confirm = function (o) {
    const under = ui.modal && ui.modal.type !== 'confirm' ? ui.modal : null;
    ui.modal = Object.assign({ type: 'confirm', back: under }, o);
    U.render();
  };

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
    const Net = SF.Net;
    const gate = net.on && Net ? Net.gateModal() : null; // rejoining, or in the lobby: nothing else may show
    let m = null;
    if (M && M.type === 'confirm') m = confirmModal(M);
    else if (M && M.type === 'rules' && gate) m = rulesModal(M); // the rulebook may be read from the lobby
    else if (gate !== null) m = gate || null;
    else if (M && M.type === 'new') m = newModal(M);
    else if (M && M.type === 'online' && Net) m = Net.onlineModal(M);
    else if (st.phase === 'over' && !ui.overSeen) m = overModal();
    else if (M && M.type === 'rules') m = rulesModal(M);
    else if (M && M.type === 'room' && net.on && Net) m = Net.roomModal(M);
    else if (d.player === U.me && st.phase !== 'over') { m = decisionModal(d); if (m) { m.decision = true; m.locked = true; } }
    if (!m && M && gate === null) {
      if (M.type === 'trade') m = tradeModal();
      else if (M.type === 'dev') m = devModal(M);
    }
    const put = (html) => {
      // polled views redraw the table often: an unchanged dialog is left alone, so an open
      // select or a half-typed name is not thrown away
      if (html === ui.modalHTML && !ui.modalFresh) return false;
      const at = document.activeElement;
      const keep = at && at.id && at.tagName === 'INPUT' && at.type === 'text' && rootEl.contains(at)
        ? { id: at.id, value: at.value, a: at.selectionStart, b: at.selectionEnd } : null;
      rootEl.innerHTML = html;
      if (keep) {
        const el = document.getElementById(keep.id);
        if (el) {
          if (!ui.modalFresh && !el.readOnly) el.value = keep.value;
          el.focus();
          try { el.setSelectionRange(Math.min(keep.a, el.value.length), Math.min(keep.b, el.value.length)); } catch (err) { /* not a text field after all */ }
        }
      }
      ui.modalHTML = html;
      ui.modalFresh = false;
      return true;
    };
    if (!m) { put(''); return; }
    if (m.peekable && ui.peek) {
      put(`<button class="peek-pill" data-act="unpeek">Back to: ${m.title}</button>`);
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
    const fresh = put(
      `<div class="scrim" data-act="scrim" data-locked="${m.locked ? 1 : 0}"><div class="dialog ${m.cls || ''}" role="dialog" aria-modal="true" aria-labelledby="dlg-title">` +
      `<div class="dlg-head"><h2 id="dlg-title">${m.title}</h2>${head}</div><div class="dlg-body">${m.body}</div>` +
      (m.actions ? `<div class="dlg-actions">${m.actions}</div>` : '') + `</div></div>`);
    const now = rootEl.querySelector('.dlg-body');
    if (fresh && now && scroll && (ui.keepScroll || m.keepScroll)) now.scrollTop = scroll;
    if (now && ui.scrollEnd) now.scrollTop = now.scrollHeight; // a rival's answer has just been added at the foot
    ui.keepScroll = false;
    ui.scrollEnd = false;
  };
  // the next render rebuilds the dialog from the model even if it reads the same (a refused change)
  U.freshModal = function () { ui.modalFresh = true; };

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
    'open-new'() {
      if (net.on) {
        // a solo game starts only once the room is left
        U.confirm({
          title: 'Leave the room first?', yes: 'Leave room', no: 'Stay',
          text: 'You are in room ' + net.code + '. To start a solo game you leave the room' + (net.view && net.view.state && net.view.state.phase !== 'over' ? ', and a bot takes over your seat.' : '.'),
          run: () => SF.Net.leave(() => ACT['open-new']()),
        });
        return;
      }
      ui.modal = { type: 'new', seed: Math.floor(Math.random() * 4294967296) };
      clearTimeout(ui.timer);
      U.render();
    },
    'open-rules'() { ui.modal = { type: 'rules', tab: 'basics' }; U.render(); },
    'open-rules-first'() { readName(); ui.modal = { type: 'rules', tab: 'basics', back: ui.modal }; U.render(); },
    'rules-tab'(ds) { ui.modal.tab = ds.tab; U.render(); const b = $('.dlg-body'); if (b) b.scrollTop = 0; },
    'open-trade'() { ui.mode = null; ui.trade = newTrade(); ui.modal = { type: 'trade' }; U.render(); },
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
      U.act({ t: 'play', card: 'invention', res });
    },
    'dev-mono'(ds) { ui.modal = null; U.act({ t: 'play', card: 'monopoly', res: ds.k }); },

    'trade-tab'(ds) { ui.trade.tab = ds.tab; U.render(); },
    'supply-give'(ds) { ui.trade.give = ds.k; if (ui.trade.get === ds.k) ui.trade.get = null; U.render(); },
    'supply-get'(ds) { ui.trade.get = ds.k; U.render(); },
    'supply-trade'() {
      const t = ui.trade;
      U.act({ t: 'supply_trade', give: t.give, get: t.get }).then((ok) => {
        const st = U.state;
        if (ok && t.give && st.players[U.me].hand[t.give] < E().tradeRatio(st, U.me, t.give)) { t.give = null; U.render(); }
      });
    },
    'tr-give-add'(ds) { ui.trade.og[ds.k] = (ui.trade.og[ds.k] || 0) + 1; ui.keepScroll = true; U.render(); },
    'tr-give-del'(ds) { ui.trade.og[ds.k]--; if (ui.trade.og[ds.k] <= 0) delete ui.trade.og[ds.k]; ui.keepScroll = true; U.render(); },
    'tr-want-add'(ds) { ui.trade.ow[ds.k] = (ui.trade.ow[ds.k] || 0) + 1; ui.keepScroll = true; U.render(); },
    'tr-want-del'(ds) { ui.trade.ow[ds.k]--; if (ui.trade.ow[ds.k] <= 0) delete ui.trade.ow[ds.k]; ui.keepScroll = true; U.render(); },
    'tr-ask'(ds) {
      const st = U.state, me = U.me, t = ui.trade;
      if (t.waiting) return;
      // "everyone" is a queue: the next rival is asked only after the one before has answered
      t.queue = ds.p === 'all' ? st.players.filter((p) => p.id !== me).map((p) => p.id) : [parseInt(ds.p, 10)];
      t.offer = { give: clean(t.og), get: clean(t.ow) };
      askNext();
    },

    'ng-color'(ds) { readName(); U.settings.color = ds.c; U.render(); },
    'ng-all'(ds) { readName(); U.settings.levels = U.BOT_NAMES.map(() => ds.l); U.render(); },
    'ng-count'(ds) { readName(); U.settings.players = parseInt(ds.n, 10); ui.keepScroll = true; U.render(); },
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
