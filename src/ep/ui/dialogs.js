/* Corsair Reach — dialogs: forced decisions (discard, steal, a rival's offer), trading with the supply
 * and the other players, choices between ready actions, the pirate lair battle report, the new-game
 * dialog with its live chart preview, the rulebook and the final scores. */
(function (root) {
  'use strict';
  const EP = root.EP, BH = root.BH;
  const Art = EP.Art, Board = EP.Board, U = EP.UI;
  const E = () => EP.E;
  const RES = EP.RES, LABEL = EP.LABEL, GOODS = U.GOODS;
  const ui = U.ui, net = U.net, esc = U.esc, icon = Art.icon, btn = U.btn, ACT = U.ACT, low = U.low, plural = U.plural;
  const $ = (s) => document.querySelector(s);
  const sum = (o, keys) => (keys || RES).reduce((n, k) => n + (o[k] || 0), 0);
  const clean = (o, keys) => { const r = {}; for (const k of keys || RES) if (o[k] > 0) r[k] = o[k]; return r; };
  const chipCls = (k) => (k === 'gold' ? 'gold' : 'r-' + k);

  const chipBtn = (k, n, act, extra, sub) =>
    `<button class="chip pickable ${chipCls(k)}" data-act="${act}" data-k="${k}" ${extra || ''} title="${LABEL[k]}">${icon(k)}<b>${n}</b><span>${sub || LABEL[k]}</span></button>`;
  const cardsLine = (o) => {
    let s = '';
    for (const k of GOODS) if (o[k]) s += `<span class="chip ${chipCls(k)} mini" title="${LABEL[k]}">${icon(k)}<b>${o[k]}</b><span>${LABEL[k]}</span></span>`;
    return `<div class="chips">${s || '<span class="muted">nothing</span>'}</div>`;
  };
  U.cardsLine = cardsLine;

  // pick `count` cards out of `pool` into ui.pick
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
          body: `<p>A 7 was rolled and you hold ${U.handSize(st, me)} resource cards, more than 7, so half of them (rounded down) go back to the supply. You choose which. Gold is not a card and is safe.</p>` + picker(pl.hand, d.count, 'Discarding'),
          actions: btn('Discard', 'submit-discard', 'primary', sum(ui.pick) === d.count ? '' : 'disabled'),
        };
      case 'steal':
        return {
          title: 'Your pirate boards a ship: whom do you rob?', peekable: true,
          body: `<p>You take one random resource card from them, or 1 gold if they hold no cards.</p><div class="choices">` +
            d.options.map((q) => `<button class="choice" data-act="steal" data-p="${q}">${U.pname(q)}<span class="muted">${plural(U.handSize(st, q), 'card')} · ${st.players[q].gold} gold · ${E().vp(st, q)} points</span></button>`).join('') + `</div>`,
        };
      case 'trade_response': {
        const can = E().canAfford(st, me, d.get);
        return {
          title: esc(st.players[d.from].name) + ' offers a trade', peekable: true,
          body: `<p class="dlg-label">They give you</p>${cardsLine(d.give)}<p class="dlg-label">They want from you</p>${cardsLine(d.get)}` +
            (can ? '' : `<p class="warnline">You do not hold what they are asking for.</p>`) +
            `<p class="muted">${esc(st.players[d.from].name)} has ${E().vp(st, d.from)} of ${st.target} points. You hold ${plural(U.handSize(st, me), 'card')} and ${pl.gold} gold.</p>`,
          actions: btn('Decline', 'respond', '', 'data-ok="0"') + btn('Accept', 'respond', 'primary', 'data-ok="1"' + (can ? '' : ' disabled')),
        };
      }
    }
    return null;
  }

  // ------------------------------------------------------------ trading
  // Offers are answered in their own time: a bot at once, a person when they get to it. The offer
  // stays out until state.lastTrade moves on; then the answer is shown and the queue goes on.
  const newTrade = () => ({ tab: 'supply', give: null, get: null, og: {}, ow: {}, msgs: [], queue: null, offer: null, waiting: null, sending: null });
  const P2_TRADE = 'As the second player you trade with the supply only, not with the other players.';
  const waitLine = (t) => (t.waiting ? `<span class="dlg-note waitline" role="status">Waiting for ${esc(U.state.players[t.waiting.to].name)} to answer...</span>` : '');
  function tradeModal() {
    const st = U.state, me = U.me, E_ = E();
    const t = ui.trade;
    const pl = st.players[me];
    const h = pl.hand;
    const myAction = E_.decision(st).type === 'action' && E_.decision(st).p === me;
    // player 2 (5 to 8 players) trades with the supply only: the other players' tab says why it is closed
    const two = U.inPart2() && st.p2 === me;
    const part = two ? 'part' : 'turn';
    if (two) t.tab = 'supply';
    let body = `<div class="tabs" role="tablist">` +
      `<button role="tab" class="${t.tab === 'supply' ? 'on' : ''}" data-act="trade-tab" data-tab="supply">The supply</button>` +
      `<button role="tab" class="${t.tab === 'rivals' ? 'on' : ''}" data-act="trade-tab" data-tab="rivals"` +
      (two ? ` aria-disabled="true" data-why="${esc(P2_TRADE)}" title="${esc(P2_TRADE)}"` : '') + `>Other players</button></div>`;
    if (two) body += `<p class="noteline p2-note">${U.pairMark(2)} ${esc(P2_TRADE)}</p>`;
    let actions = '';
    if (t.tab === 'supply') {
      // 3:1 for a resource or a gold coin
      body += `<section class="tsec"><h3>${icon('swap', 'sm')} Supply trade, 3 for 1</h3><p class="dlg-label">You give 3 of</p><div class="chips">` + RES.map((k) =>
        `<button class="chip pickable r-${k}${t.give === k ? ' on' : ''}" data-act="supply-give" data-k="${k}" ${h[k] >= 3 && myAction ? '' : 'disabled'} title="${LABEL[k]}: you hold ${h[k]}">${icon(k)}<b>${h[k]}</b><span>${LABEL[k]}</span></button>`).join('') +
        `</div><p class="dlg-label">You take 1</p><div class="chips">` + GOODS.map((k) => {
          const ok = k === 'gold' || (k !== t.give && st.supply[k] > 0);
          return `<button class="chip pickable ${chipCls(k)}${t.get === k ? ' on' : ''}" data-act="supply-get" data-k="${k}" ${ok && myAction ? '' : 'disabled'} title="${k === 'gold' ? 'A gold coin' : LABEL[k] + ': ' + st.supply[k] + ' left in the supply'}">${icon(k)}<b>${k === 'gold' ? pl.gold : h[k]}</b><span>${LABEL[k]}</span></button>`;
        }).join('') + `</div>`;
      const ready = myAction && t.give && t.get && t.give !== t.get && h[t.give] >= 3 && !t.waiting;
      body += `<div class="trow">${btn(ready ? `Trade 3 ${low(t.give)} for 1 ${low(t.get)}` : 'Choose what to give and take', 'supply-trade', 'primary small', ready ? '' : 'disabled')}</div></section>`;
      // gold → a resource, twice a turn
      const buys = EP.MAX_GOLD_BUYS - st.flags.goldBuys;
      body += `<section class="tsec"><h3>${icon('gold', 'sm')} Buy with gold: 2 gold for 1 resource</h3>` +
        `<p class="muted">${buys} of ${EP.MAX_GOLD_BUYS} buys left this ${part}. You have ${pl.gold} gold.</p><div class="chips">` +
        RES.map((k) => chipBtn(k, h[k], 'gold-buy', myAction && buys > 0 && pl.gold >= 2 && st.supply[k] > 0 ? '' : 'disabled', 'Buy ' + LABEL[k])).join('') + `</div></section>`;
      // Fast Gold
      const fg = E_.abilities(st, me).fastgold;
      if (fg) {
        const left = fg - st.flags.fastGold;
        body += `<section class="tsec"><h3>${icon('fastgold', 'sm')} Fast Gold: 1 resource for 1 gold</h3><p class="muted">${left} of ${fg} left this ${part} (your crew on a Fast Gold farm).</p><div class="chips">` +
          RES.map((k) => chipBtn(k, h[k], 'fast-gold', myAction && left > 0 && h[k] > 0 ? '' : 'disabled', 'Sell ' + LABEL[k])).join('') + `</div></section>`;
      } else {
        body += `<p class="muted">With your crew on a Fast Gold spice farm you could also sell 1 resource for 1 gold each turn.</p>`;
      }
      actions = waitLine(t) + btn('Done', 'close-modal', 'primary');
    } else {
      const pool = Object.assign({}, h, { gold: pl.gold });
      const g = sum(t.og, GOODS), w = sum(t.ow, GOODS);
      const out = t.waiting; // an offer is with a rival: nothing changes until they answer
      let give = '', give2 = '', want = '', want2 = '';
      for (const k of GOODS) {
        if (pool[k] > 0) give += chipBtn(k, pool[k] - (t.og[k] || 0), 'tr-give-add', !out && pool[k] - (t.og[k] || 0) > 0 && !t.ow[k] ? '' : 'disabled');
        if (t.og[k]) give2 += chipBtn(k, t.og[k], 'tr-give-del', out ? 'disabled' : '');
        want += chipBtn(k, t.ow[k] || 0, 'tr-want-add', out || t.og[k] ? 'disabled' : '');
        if (t.ow[k]) want2 += chipBtn(k, t.ow[k], 'tr-want-del', out ? 'disabled' : '');
      }
      body += `<p class="dlg-label">Your hand and gold: click to offer</p><div class="chips">${give || '<span class="muted">You hold nothing to offer.</span>'}</div>` +
        `<p class="dlg-label">You offer <b>${g}</b></p><div class="chips chosen">${give2 || '<span class="muted">nothing yet</span>'}</div>` +
        `<p class="dlg-label">Click what you want in return</p><div class="chips">${want}</div>` +
        `<p class="dlg-label">You ask for <b>${w}</b></p><div class="chips chosen">${want2 || '<span class="muted">nothing yet</span>'}</div>`;
      const ok = g > 0 && w > 0 && !out && myAction && st.flags.offers < 24;
      body += `<div class="askrow">` + st.players.filter((p) => p.id !== me).map((p) =>
        btn('Offer to ' + esc(p.name) + ` <span class="muted">${plural(U.handSize(st, p.id), 'card')} · ${p.gold}g</span>`, 'tr-ask', 'small', `data-p="${p.id}"` + (ok ? '' : ' disabled'))).join('') +
        btn('Ask everyone', 'tr-ask', 'small primary', 'data-p="all"' + (ok ? '' : ' disabled')) + `</div>`;
      if (t.msgs.length) body += `<ul class="trade-msgs">` + t.msgs.slice(-4).map((m) => `<li class="${m.ok ? 'yes' : 'no'}">${m.text}</li>`).join('') + `</ul>`;
      body += `<p class="muted">Gold can go on either side. Everyone else is asked in turn, clockwise; the first to accept trades. The others judge an offer by what they need and by how close you are to winning.</p>`;
      actions = waitLine(t) + btn('Done', 'close-modal', 'primary');
    }
    return { title: 'Trade', body, actions, cls: 'wide' };
  }

  function askNext() {
    const t = ui.trade, st = U.state;
    if (!t || t.waiting || !t.queue || !t.queue.length) { if (t) t.queue = null; return; }
    if (ui.busy) { setTimeout(() => { if (ui.trade === t) askNext(); }, 120); return; } // another request is still out
    // stop asking once the cards are no longer in hand
    if (!E().canAfford(st, U.me, t.offer.give)) { t.queue = null; U.render(); return; }
    const to = t.queue.shift();
    const mark = (t.sending = {});
    t.waiting = { to, n: st.lastTrade ? st.lastTrade.n : -1 };
    ui.keepScroll = true;
    U.act({ type: 'offer_trade', to, give: t.offer.give, get: t.offer.get }).then((ok) => {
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
    const st = U.state;
    t.queue = a.to === 'all' ? E().orderFrom(st, U.me).slice(1) : [a.to];
    t.offer = { give: clean(a.give || {}, GOODS), get: clean(a.get || {}, GOODS) };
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
    if (!open) U.toast(st.players[w.to].name + (ok ? ' accepts your offer.' : ' declines your offer.'), ok ? 'good' : '');
    ui.keepScroll = true;
    if (ok) { t.og = {}; t.ow = {}; t.queue = null; }
    else if (t.queue && t.queue.length) Promise.resolve().then(() => { if (ui.trade === t) askNext(); });
    else t.queue = null;
  };

  // ------------------------------------------------------------ choices and reports
  function chooseModal(m) {
    return {
      title: esc(m.title),
      body: (m.text ? `<p>${esc(m.text)}</p>` : '') + `<div class="choices">` +
        m.options.map((o, i) => `<button class="choice" data-act="choose" data-i="${i}">${o.icon ? icon(o.icon) : ''}<span>${esc(o.label)}</span></button>`).join('') + `</div>`,
      actions: btn('Cancel', 'close-modal'),
    };
  }
  function reportModal(m) {
    const st = U.state;
    const names = st.players.map((p) => p.name).sort((a, b) => b.length - a.length);
    const re = new RegExp('\\b(' + names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'g');
    const col = {};
    st.players.forEach((p) => { col[p.name] = (Art.COLORS[p.color] || Art.COLORS.crimson).fill; });
    const lines = m.lines.map((l) => `<li class="rp-${l.kind}${l.hero ? ' hero' : ''}">${l.kind === 'lair_roll' ? icon('die', 'sm') : l.kind === 'gold' ? icon('gold', 'sm') : l.kind === 'mission' || l.kind === 'award' ? icon('star', 'sm') : icon('lair', 'sm')}<span>${esc(l.text).replace(re, (x) => `<b class="pn" style="--pc:${col[x]}">${x}</b>`)}</span></li>`).join('');
    return {
      title: esc(m.title),
      body: `<p>Three crews have landed on a pirate lair, so it falls at the end of the turn. Every player with a crew there takes 2 gold and moves 1 space on the Pirate Lairs track; then each rolls a die plus their crews there, and the highest is the hero: 1 more space, and one of their crews comes home.</p><ul class="report">${lines}</ul>`,
      actions: btn('Carry on', 'close-modal', 'primary'),
    };
  }

  // ------------------------------------------------------------ new game
  const previewCache = {};
  function newModal(m) {
    const s = U.settings;
    const colors = Object.keys(Art.COLORS);
    const n = U.playerCount(s.players);
    const box = EP.boxFor ? EP.boxFor(n) : { big: false, startTiles: { length: 14 } };
    const key = [m.seed, s.shuffleTiles, s.shuffleNumbers, s.fair, n, s.color].join(':');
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
    let rivals = '';
    for (let i = 0; i < n - 1; i++) rivals += sel(i);
    const body =
      `<div class="ng ep-ng"><div class="ng-form">` +
      `<label class="field"><span>Your name</span><input id="ng-name" type="text" maxlength="14" value="${esc(s.name)}" autocomplete="off"></label>` +
      `<div class="field"><span>Your colour</span><div class="swatches">` +
      colors.map((c) => `<button class="swatch${s.color === c ? ' on' : ''}" data-act="ng-color" data-c="${c}" style="--pc:${Art.COLORS[c].fill}" title="${Art.COLORS[c].name}" aria-label="${Art.COLORS[c].name}"></button>`).join('') + `</div></div>` +
      `<div class="field"><span>Players</span><div class="seg" role="group" aria-label="Number of players">` +
      // six counts: the buttons show just the number, so they stay on one line
      U.PLAYER_COUNTS.map((k) => btn(String(k), 'ng-players', n === k ? 'on small' : 'small', 'data-n="' + k + '" aria-pressed="' + (n === k) + '" aria-label="' + k + ' players" title="' + k + ' players"')).join('') + `</div>` +
      `<small class="ng-56">${box.huge
        ? 'Seven or eight: this game\'s own bigger chart still (11 rows, a 28-hex island, 26 hexes in each unknown region) and the paired turn, with player 2 four seats to the left.'
        : box.big
          ? 'Five or six: a bigger chart (9 rows, a 21-hex island, 20 hexes in each unknown region) and a paired turn: after each turn a second player takes an action phase and a movement phase, trading with the supply only.'
          : 'With five to eight players the chart grows and each turn a second player gets an action and movement phase of their own.'}</small></div>` +
      `<div class="field"><span>Your rivals</span><div class="rivals${n > 4 ? ' many' : ''}${n > 6 ? ' lots' : ''}">${rivals}</div>` +
      `<div class="quick">${btn('All easy', 'ng-all', 'small', 'data-l="easy"')}${btn('All medium', 'ng-all', 'small', 'data-l="medium"')}${btn('All hard', 'ng-all', 'small', 'data-l="hard"')}</div></div>` +
      `<div class="field f-late"><span>The starting island</span>` +
      check('shuffleTiles', 'Shuffle the island terrain', box.huge ? 'Deal the ' + box.startTiles.length + ' land hexes of the starting island at random, as the rulebook does with fewer players.' : 'The rulebook shuffles the ' + box.startTiles.length + ' land hexes of the starting island.') +
      check('shuffleNumbers', 'Shuffle the island numbers', box.huge ? 'Off: the number discs lie where the 7-8 chart prints them.' : 'Off: the number discs lie where the rulebook prints them.') +
      check('fair', 'Keep it fair', 'No clumps of one terrain, no 6 beside an 8, and every resource gets a share of the good numbers.') + `</div>` +
      `</div><div class="ng-preview"><svg viewBox="${pv.vb}" class="preview-board ep-preview" role="img" aria-label="Preview of the chart">${pv.svg}</svg>` +
      `<p class="scen-now"><strong>The Reach.</strong> The starting island in the west, the Council Isle off its coast, and two unexplored regions, Parrot hexes and Goose hexes, waiting to be discovered. ${box.big ? (box.huge ? 'The seven-and-eight chart: ' : 'The five-and-six chart: ') + n + ' players. First to ' + EP.TARGET + ' points in their own turn or part wins.' : 'First to ' + EP.TARGET + ' points on their own turn wins.'}</p>` +
      `<div class="quick">${btn('Deal again', 'ng-reroll', 'small')}<span class="muted">This is the chart you will play on. Who goes first is rolled for when you start.</span></div></div></div>`;
    const intro = m.first ? `<p class="intro">Sail out from the starting island, explore the unknown waters, land crews on pirate lairs and spice farms, haul fish and spice to the Council, and settle new coasts. Choose your colour and how tough your rivals are.</p>` : '';
    const online = U.canOnline() ? btn('Play online with friends', 'open-online') : '';
    return {
      title: m.first ? 'Welcome to Corsair Reach' : 'New game', body: intro + body, cls: 'wide',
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
        [v.settlements, v.harbors, v.lairs, v.fish, v.spice, v.tiles].map((x) => `<td class="num">${x || '·'}</td>`).join('') +
        `<td class="num">${p.gold}</td><td class="num total">${E_.vp(st, p.id)}</td></tr>`;
    }).join('');
    let body =
      `<p>${w === U.me ? 'The Reach is yours: you reached ' + st.target + ' points first.' : esc(st.players[w].name) + ' reached ' + st.target + ' points first.'} The game took ${st.turn} turns.</p>` +
      `<div class="tablewrap"><table class="score"><thead><tr><th>Player</th><th class="num" title="1 point each">Settle&shy;ments</th><th class="num" title="2 points each">Harbors ×2</th><th class="num">Lairs</th><th class="num">Fish</th><th class="num">Spice</th><th class="num" title="Bonus tiles, 1 point each">Tiles</th><th class="num">Gold</th><th class="num">Total</th></tr></thead><tbody>${rows}</tbody></table></div>` +
      `<p class="muted">Points by source: settlements 1 each, harbor settlements 2 each, each mission track by your space, 1 for each bonus tile. Gold does not score.</p>`;
    let actions = btn('Look at the board', 'close-over') + btn('Rematch', 'rematch') + btn('New game', 'open-new', 'primary');
    body += BH.Recap.html(E_, st, U.me, U.pname);
    if (net.on && net.view) {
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
    const tabs = EP.Rules.TABS;
    const body = `<div class="tabs" role="tablist">` + tabs.map((t) => `<button role="tab" class="${m.tab === t.id ? 'on' : ''}" data-act="rules-tab" data-tab="${t.id}">${t.name}</button>`).join('') + `</div>` +
      `<div class="rules">${EP.Rules.html(m.tab)}</div>`;
    return { title: 'How to play Corsair Reach', body, actions: btn('Close', 'close-modal', 'primary'), cls: 'wide tall' };
  }

  // ------------------------------------------------------------ render
  U.renderModal = function (d) {
    const st = U.state;
    const rootEl = $('#modal-root');
    const M = ui.modal;
    const Net = EP.Net;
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
    else if (M && M.type === 'report') m = reportModal(M);
    else if (d.p === U.me && st.phase !== 'over') { m = decisionModal(d); if (m) { m.decision = true; m.locked = true; } }
    if (!m && M && gate === null) {
      if (M.type === 'trade') m = tradeModal();
      else if (M.type === 'choose') m = chooseModal(M);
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
          run: () => EP.Net.leave(() => ACT['open-new']()),
        });
        return;
      }
      ui.modal = { type: 'new', seed: Math.floor(Math.random() * 4294967296) };
      clearTimeout(ui.timer);
      U.render();
    },
    rematch() {
      if (net.on && ACT['room-rematch']) { ACT['room-rematch'](); return; }
      U.newGame();
      U.toast(U.rollOffText(U.state), '');
    },
    'open-rules'() { ui.modal = { type: 'rules', tab: 'basics', back: ui.modal && ui.modal.type === 'report' ? ui.modal : null }; U.render(); },
    'open-rules-first'() { readName(); ui.modal = { type: 'rules', tab: 'basics', back: ui.modal }; U.render(); },
    'rules-tab'(ds) { ui.modal.tab = ds.tab; U.render(); const b = $('.dlg-body'); if (b) b.scrollTop = 0; },
    'open-trade'() {
      const d = U.decision();
      if (d.type !== 'action' || d.p !== U.me) { U.toast('You can trade in your own action phase, after rolling.', ''); return; }
      ui.mode = null; ui.trade = newTrade(); ui.modal = { type: 'trade' }; U.render();
    },
    'show-over'() { ui.overSeen = false; U.render(); },
    'close-over'() { ui.overSeen = true; U.render(); },
    choose(ds) {
      const m = ui.modal;
      const o = m && m.options && m.options[parseInt(ds.i, 10)];
      ui.modal = null;
      if (o) U.act(o.a); else U.render();
    },

    'pick-add'(ds) { ui.pick[ds.k] = (ui.pick[ds.k] || 0) + 1; ui.keepScroll = true; U.render(); },
    'pick-del'(ds) { ui.pick[ds.k]--; if (ui.pick[ds.k] <= 0) delete ui.pick[ds.k]; ui.keepScroll = true; U.render(); },
    'submit-discard': () => U.act({ type: 'discard', cards: clean(ui.pick) }),
    steal: (ds) => U.act({ type: 'steal', victim: parseInt(ds.p, 10) }),
    respond: (ds) => U.act({ type: 'trade_reply', accept: ds.ok === '1' }),

    'trade-tab'(ds) { ui.trade.tab = ds.tab === 'rivals' && U.inPart2() && U.state.p2 === U.me ? 'supply' : ds.tab; U.render(); },
    'supply-give'(ds) { ui.trade.give = ds.k; if (ui.trade.get === ds.k) ui.trade.get = null; ui.keepScroll = true; U.render(); },
    'supply-get'(ds) { ui.trade.get = ds.k; ui.keepScroll = true; U.render(); },
    'supply-trade'() {
      const t = ui.trade;
      ui.keepScroll = true;
      U.act({ type: 'supply_trade', give: t.give, get: t.get }).then((ok) => {
        if (ok && t.give && U.state.players[U.me].hand[t.give] < 3) { t.give = null; U.render(); }
      });
    },
    'gold-buy'(ds) { ui.keepScroll = true; U.act({ type: 'gold_buy', get: ds.k }); },
    'fast-gold'(ds) { ui.keepScroll = true; U.act({ type: 'fast_gold', give: ds.k }); },
    'tr-give-add'(ds) { ui.trade.og[ds.k] = (ui.trade.og[ds.k] || 0) + 1; ui.keepScroll = true; U.render(); },
    'tr-give-del'(ds) { ui.trade.og[ds.k]--; if (ui.trade.og[ds.k] <= 0) delete ui.trade.og[ds.k]; ui.keepScroll = true; U.render(); },
    'tr-want-add'(ds) { ui.trade.ow[ds.k] = (ui.trade.ow[ds.k] || 0) + 1; ui.keepScroll = true; U.render(); },
    'tr-want-del'(ds) { ui.trade.ow[ds.k]--; if (ui.trade.ow[ds.k] <= 0) delete ui.trade.ow[ds.k]; ui.keepScroll = true; U.render(); },
    'tr-ask'(ds) {
      const st = U.state, me = U.me, t = ui.trade;
      if (t.waiting) return;
      // "everyone" is a queue, clockwise: the next rival is asked only after the one before has answered
      t.queue = ds.p === 'all' ? E().orderFrom(st, me).slice(1) : [parseInt(ds.p, 10)];
      t.offer = { give: clean(t.og, GOODS), get: clean(t.ow, GOODS) };
      askNext();
    },

    'ng-color'(ds) { readName(); U.settings.color = ds.c; ui.keepScroll = true; U.render(); },
    'ng-players'(ds) { readName(); U.settings.players = U.playerCount(parseInt(ds.n, 10)); ui.keepScroll = true; U.render(); },
    'ng-all'(ds) { readName(); U.settings.levels = new Array(U.MAX_RIVALS).fill(ds.l); ui.keepScroll = true; U.render(); },
    'ng-reroll'() { readName(); ui.modal.seed = Math.floor(Math.random() * 4294967296); ui.keepScroll = true; U.render(); },
    'ng-start'() {
      readName();
      const seed = ui.modal.seed;
      ui.modal = null;
      U.newGame(seed);
      U.toast(U.rollOffText(U.state), '');
    },
  });

  U.onBind = function (el) {
    const s = U.settings, k = el.dataset.bind;
    if (k === 'level') { U.fixSettings(s); s.levels[parseInt(el.dataset.i, 10)] = el.value; }
    else s[k] = el.checked;
    readName();
    ui.keepScroll = true;
    U.render();
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
