/* Oakhaven — dialogs: forced decisions, trading (both ways), development cards, new game, rules, final scores. */
(function (root) {
  'use strict';
  const CL = root.CL, BH = root.BH;
  const Art = CL.Art, Board = CL.Board, U = CL.UI;
  const E = () => CL.E;
  const RES = CL.RES, LABEL = CL.LABEL;
  const ui = U.ui, net = U.net, esc = U.esc, icon = Art.icon, btn = U.btn, ACT = U.ACT, low = U.low, plural = U.plural;
  const $ = (s) => document.querySelector(s);
  const sum = (o) => RES.reduce((n, k) => n + ((o && o[k]) || 0), 0);
  const clean = (o) => { const r = {}; for (const k of RES) if (o && o[k] > 0) r[k] = o[k]; return r; };

  const chipBtn = (k, n, act, extra, sub) =>
    `<button class="chip pickable r-${k}" data-act="${act}" data-k="${k}" ${extra || ''} title="${LABEL[k]}">${icon(k)}<b>${n}</b><span>${sub || LABEL[k]}</span></button>`;
  const cardsLine = (o) => {
    let s = '';
    for (const k of RES) if (o && o[k]) s += `<span class="chip r-${k} mini" title="${LABEL[k]}">${icon(k)}<b>${o[k]}</b><span>${LABEL[k]}</span></span>`;
    return `<div class="chips">${s || '<span class="muted">nothing</span>'}</div>`;
  };
  U.cardsLine = cardsLine;
  // a compact "3 wood, 1 ore" with icons, for replies and choices
  const inline = (o) => RES.filter((k) => o && o[k]).map((k) => `<span class="ic-n">${icon(k, 'sm')}${o[k]} ${low(k)}</span>`).join(', ') || 'nothing';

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

  /* Two-sided offer editor: what you hand over (from your hand) and what you ask for (anything).
   * `o` is { give, get } from YOUR side; `pre` prefixes the data-act names. */
  function offerEditor(o, hand, pre, locked) {
    let give = '', give2 = '', want = '', want2 = '';
    for (const k of RES) {
      const left = (hand[k] || 0) - (o.give[k] || 0);
      if (hand[k] > 0) give += chipBtn(k, left, pre + '-give-add', !locked && left > 0 && !o.get[k] ? '' : 'disabled');
      if (o.give[k]) give2 += chipBtn(k, o.give[k], pre + '-give-del', locked ? 'disabled' : '');
      want += chipBtn(k, o.get[k] || 0, pre + '-want-add', locked || o.give[k] ? 'disabled' : '');
      if (o.get[k]) want2 += chipBtn(k, o.get[k], pre + '-want-del', locked ? 'disabled' : '');
    }
    return `<div class="offer-grid"><div><p class="dlg-label">Your hand: click to give</p><div class="chips">${give || '<span class="muted">You hold no cards.</span>'}</div>` +
      `<p class="dlg-label">You give <b>${sum(o.give)}</b></p><div class="chips chosen">${give2 || '<span class="muted">nothing yet</span>'}</div></div>` +
      `<div><p class="dlg-label">Click what you want in return</p><div class="chips">${want}</div>` +
      `<p class="dlg-label">You ask for <b>${sum(o.get)}</b></p><div class="chips chosen">${want2 || '<span class="muted">nothing yet</span>'}</div></div></div>`;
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
          title: 'Whom do you rob?', peekable: true,
          body: `<p>More than one player has a building beside the robber. Pick one: you take a random card from their hand without looking.</p><div class="choices">` +
            d.options.map((q) => `<button class="choice" data-act="steal" data-p="${q}">${U.pname(q)}<span class="muted">${plural(U.handSize(st, q), 'card')} in hand · ${U.visibleVP(st, q)} points showing</span></button>`).join('') + `</div>`,
        };
      case 'trade_response': return responseModal(d);
      case 'trade_choose': {
        const rows = d.options.map((o, i) =>
          `<div class="reply yes"><div class="reply-who">${U.pname(o.player)} <span class="muted">accepts</span></div>` +
          `<div class="reply-deal"><span>You give ${inline(o.give)}</span><span>You get ${inline(o.get)}</span></div>` +
          btn('Trade with ' + esc(st.players[o.player].name), 'choose-trade', 'small primary', `data-i="${i}"`) + `</div>`).join('');
        return {
          title: 'Answers to your offer', peekable: true,
          body: `<p>Your offer was ${inline(st.trade ? st.trade.give : {})} for ${inline(st.trade ? st.trade.get : {})}. More than one player accepts: pick whom to trade with, or call it off.</p><div class="replies">${rows}</div>` +
            repliesHTML(true),
          actions: btn('Call it off', 'choose-trade', '', 'data-i="-1"'),
        };
      }
    }
    return null;
  }

  // a rival's offer to you: accept or decline (to haggle, they make a new offer)
  function responseModal(d) {
    const st = U.state, me = U.me, pl = st.players[me];
    const can = Object.keys(d.get).every((k) => pl.hand[k] >= d.get[k]);
    const many = d.to && d.to.length > 1;
    const from = st.players[d.from].name;
    const body = `<div class="deal"><div><p class="dlg-label">${esc(from)} gives you</p>${cardsLine(d.give)}</div><div class="deal-arrow">${icon('swap')}</div>` +
      `<div><p class="dlg-label">and wants from you</p>${cardsLine(d.get)}</div></div>` +
      (can ? '' : `<p class="warnline">You do not hold what they are asking for, so you can only decline.</p>`) +
      `<p class="muted">${many ? 'They asked everyone at the table. If more than one player accepts, ' + esc(from) + ' chooses whom to trade with. ' : ''}${esc(from)} has ${U.visibleVP(st, d.from)} points showing and ${plural(U.handSize(st, d.from), 'card')} in hand. You hold ${plural(U.handSize(st, me), 'card')}.</p>`;
    const actions = btn('Decline', 'respond', '', 'data-ok="0"') + btn('Accept', 'respond', 'primary', 'data-ok="1"' + (can ? '' : ' disabled'));
    return { title: esc(from) + ' offers you a trade', peekable: true, body, actions };
  }

  // ------------------------------------------------------------ development cards
  function devModal(m) {
    const st = U.state, me = U.me;
    const C = CL.DEV[m.card];
    const n = sum(ui.pick);
    if (m.card === 'invention') {
      return {
        title: 'Play Invention',
        body: `<p class="cardtext">${esc(C.text)}</p>` + picker(st.supply, 2, 'Taking', 'The supply') + `<p class="muted">Two of the same kind are fine.</p>`,
        actions: btn('Cancel', 'close-modal') + btn('Take them', 'dev-yop', 'primary', n === 2 ? '' : 'disabled'),
      };
    }
    if (m.card === 'monopoly') {
      const others = st.players.filter((p) => p.id !== me);
      return {
        title: 'Play Monopoly',
        body: `<p class="cardtext">${esc(C.text)}</p><div class="chips">` + RES.map((k) => chipBtn(k, st.players[me].hand[k], 'dev-mono', '', 'Name ' + low(k))).join('') +
          `</div><p class="muted">The number on each is how many you hold. Between them the others hold ${others.reduce((x, p) => x + U.handSize(st, p.id), 0)} cards, but you cannot see which. Think back over the log: what have they been collecting?</p>`,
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
    U.act({ t: 'play', card }); // knight: then move the robber; road building: then place two roads
  };

  // ------------------------------------------------------------ trading
  // `sent` marks the latest offer (the log position it went out at); `told` once its outcome is shown.
  // Offers are answered in their own time: a bot at once, a person (online) when they get to it.
  const newTrade = () => ({ tab: 'supply', give: null, get: null, og: {}, ow: {}, sent: null, told: false });
  // the player your offer is with right now, or -1 (the asked answer one at a time, in seat order)
  function offerOut() {
    const d = E().decision(U.state);
    return d.type === 'trade_response' && d.from === U.me ? d.player : -1;
  }
  const waitLine = (q) => (q >= 0 ? `<span class="dlg-note waitline" role="status">Waiting for ${esc(U.state.players[q].name)} to answer...</span>` : '');

  /* What has happened to your latest offer, read back from the log: who declined or accepted, and
   * how it ended. */
  function repliesFor(t) {
    const st = U.state, me = U.me;
    if (!t || !t.sent) return [];
    const out = [];
    let started = false;
    for (const en of st.log) {
      if (en.n < t.sent.n) continue;
      if (en.kind === 'offer' && en.p === me) { if (started) break; started = true; continue; }
      if (!started || en.kind !== 'trade' || en.p !== me || en.supply) continue;
      const who = en.q != null ? U.pname(en.q) : '';
      if (en.reply === 'accept') out.push({ cls: 'yes', text: who + ' would take it.' });
      else if (en.accepted && en.q != null) out.push({ cls: 'done', text: 'Traded with ' + who + ': you gave ' + inline(en.give) + ' and got ' + inline(en.get) + '.' });
      else if (!en.accepted && en.q != null) out.push({ cls: 'no', text: who + ' declines.' });
      else if (/calls the trade off/.test(en.text)) out.push({ cls: 'no', text: 'You called the trade off.' });
      else out.push({ cls: 'no', text: 'Nobody takes the offer.' });
    }
    return out;
  }
  function repliesHTML(inChoose) {
    const list = repliesFor(ui.trade);
    if (!list.length) return '';
    return `<p class="dlg-label">${inChoose ? 'Every answer' : 'Answers to your last offer'}</p><ul class="trade-msgs">` + list.map((m) => `<li class="${m.cls}">${m.text}</li>`).join('') + `</ul>`;
  }

  function tradeModal() {
    const st = U.state, me = U.me, E_ = E();
    const t = ui.trade;
    const h = st.players[me].hand;
    const two = U.iAmSecond(); // player 2 deals with the supply only: no offers to other players
    if (two) t.tab = 'supply';
    let body = `<div class="tabs" role="tablist">` +
      `<button role="tab" class="${t.tab === 'supply' ? 'on' : ''}" data-act="trade-tab" data-tab="supply">Supply and ports</button>` +
      (two
        ? `<button role="tab" class="off" aria-disabled="true" data-act="trade-tab" data-tab="rivals" data-why="${esc(U.PART2_WHY)}" title="${esc(U.PART2_WHY)}">Other players</button>`
        : `<button role="tab" class="${t.tab === 'rivals' ? 'on' : ''}" data-act="trade-tab" data-tab="rivals">Other players</button>`) + `</div>` +
      (two ? `<p class="dlg-note part2note">${esc(U.PART2_WHY)} Nobody can offer you a trade in this part either.</p>` : '');
    let actions = '';
    const open = U.safe(() => E_.canTrade(st, me), false);
    const out = offerOut(); // an offer is still being answered: nothing else until it is settled
    if (t.tab === 'supply') {
      const ratio = t.give ? E_.tradeRatio(st, me, t.give) : 0;
      body += `<p class="dlg-label">You give (your rate for each)</p><div class="chips">` + RES.map((k) => {
        const r = E_.tradeRatio(st, me, k);
        return `<button class="chip pickable r-${k}${t.give === k ? ' on' : ''}" data-act="supply-give" data-k="${k}" ${h[k] >= r ? '' : 'disabled'} title="${LABEL[k]}: ${r} for 1">${icon(k)}<b>${h[k]}</b><span>${r}:1</span></button>`;
      }).join('') + `</div><p class="dlg-label">You take 1</p><div class="chips">` + RES.map((k) =>
        `<button class="chip pickable r-${k}${t.get === k ? ' on' : ''}" data-act="supply-get" data-k="${k}" ${k !== t.give && st.supply[k] > 0 ? '' : 'disabled'} title="${LABEL[k]}: ${st.supply[k]} left in the supply">${icon(k)}<b>${st.supply[k]}</b><span>in supply</span></button>`).join('') + `</div>`;
      const ports = Object.keys(U.safe(() => E_.ports(st, me), {}) || {});
      const list = ports.length ? ports.map((p) => (p === 'any' ? '3:1 on anything' : '2:1 ' + low(p))).join(', ') : 'none yet';
      body += `<p class="muted">The supply always swaps 4 cards of one kind for 1 of your choice. A settlement or city on a port improves that: a 3:1 port for any kind, a 2:1 port for its own resource. Your ports: ${list}.</p>`;
      const ready = t.give && t.get && h[t.give] >= ratio && open && out < 0;
      actions = waitLine(out) + btn('Done', 'close-modal') + btn(ready ? `Trade ${ratio} ${low(t.give)} for 1 ${low(t.get)}` : out >= 0 ? 'An offer is out' : 'Choose what to give and take', 'supply-trade', 'primary', ready ? '' : 'disabled');
    } else {
      const g = sum(t.og), w = sum(t.ow);
      body += offerEditor({ give: t.og, get: t.ow }, h, 'tr', !open || out >= 0);
      const ok = g > 0 && w > 0 && open && out < 0;
      body += `<div class="askrow">` + st.players.filter((p) => p.id !== me).map((p) =>
        btn('Offer to ' + esc(p.name) + ` <span class="muted">${plural(U.handSize(st, p.id), 'card')}</span>`, 'tr-ask', 'small', `data-p="${p.id}"` + (ok ? '' : ' disabled'))).join('') +
        btn('Offer to everyone', 'tr-ask', 'small primary', 'data-p="all"' + (ok ? '' : ' disabled')) + `</div>`;
      body += repliesHTML(false);
      body += `<p class="muted">Each player you ask accepts or declines. If several accept, you choose whom to trade with. To haggle, make a new offer. Rivals judge an offer by what they need and by how close you are to winning.</p>`;
      actions = waitLine(out) + btn('Done', 'close-modal');
    }
    if (!open && out < 0) body = `<p class="warnline">Trading is over for this turn.</p>` + body;
    return { title: 'Trade', body, actions, cls: 'wide' };
  }

  // an offer made outside the trade dialog (the hint's "Do it") goes the same way
  U.offerTrade = function (a) {
    const t = ui.trade || (ui.trade = newTrade());
    if (offerOut() >= 0) return;
    Object.assign(t, { sent: { n: U.state.seq }, told: false });
    U.act({ t: 'offer_trade', to: a.to, give: clean(a.give || {}), get: clean(a.get || {}) }).then((ok) => { if (!ok) t.sent = null; });
  };
  // runs on every change of the table: once your latest offer is settled, say how it ended (the
  // dialog lists it; with the dialog closed a toast does) and start the next offer afresh if cards moved
  U.afterChange = function () {
    const t = ui.trade;
    if (!t || !t.sent || t.told || offerOut() >= 0) return;
    const d = E().decision(U.state);
    if (d.type === 'trade_choose' && d.player === U.me) return; // the choice is on screen
    const list = repliesFor(t);
    if (!list.length) return; // the offer has not gone out yet
    t.told = true;
    const last = list[list.length - 1];
    if (last.cls === 'done') { t.og = {}; t.ow = {}; }
    if (ui.modal && ui.modal.type === 'trade') { ui.keepScroll = true; if (t.tab === 'rivals') ui.scrollEnd = true; }
    else U.toast(last.text.replace(/<[^>]+>/g, ''), last.cls === 'done' ? 'good' : '');
  };

  // ------------------------------------------------------------ new game
  const previewCache = {};
  function newModal(m) {
    const s = U.settings;
    const colors = Object.keys(Art.COLORS);
    const n = U.playerCount();
    const key = [m.seed, n, s.shuffleTiles, s.numberMode, s.shufflePorts, s.fair].join(':');
    if (!previewCache[key]) {
      let svg = '', vb = '0 0 100 70', fair = null;
      try {
        const tmp = E().newGame(U.newGameOptions(m.seed));
        vb = Board.viewBox(tmp).str;
        svg = Board.render(tmp, { letters: s.numberMode !== 'random' });
        fair = CL.boardFairnessReport ? CL.boardFairnessReport(tmp) : null;
      } catch (err) { console.error(err); svg = ''; }
      previewCache[key] = { svg, vb, fair };
    }
    const pv = previewCache[key];
    const check = (k, label, note) => `<label class="check"><input type="checkbox" id="ng-${k}" data-bind="${k}" ${s[k] ? 'checked' : ''}><span><strong>${label}</strong>${note ? `<small>${note}</small>` : ''}</span></label>`;
    const sel = (i) => `<label class="rival"><span>${U.BOT_NAMES[i]}</span><select id="ng-l${i}" data-bind="level" data-i="${i}">` +
      ['easy', 'medium', 'hard'].map((l) => `<option value="${l}" ${s.levels[i] === l ? 'selected' : ''}>${l[0].toUpperCase() + l.slice(1)}</option>`).join('') + `</select></label>`;
    const rivals = [];
    for (let i = 0; i < n - 1; i++) rivals.push(sel(i));
    const counts = `<div class="seg" role="group" aria-label="Number of players">` + U.PLAYER_COUNTS.map((c) =>
      `<button class="segbtn${n === c ? ' on' : ''}" data-act="ng-players" data-n="${c}" aria-pressed="${n === c}">${c}<small>players</small></button>`).join('') + `</div>`;
    const bigNote = n > 6
      ? `Seven or eight players play on a huge island (44 land hexes, this game's own 7–8 box), and each turn a second player, the fourth to the left, gets a part of their own: they build and trade with the supply, but cannot roll or trade with players.`
      : n > 4
        ? `Five or six players play on a bigger island (30 land hexes), and each turn a second player gets a part of their own: they build and trade with the supply, but cannot roll or trade with players.`
        : `Playing with five or more adds a bigger island and a second player each turn, who builds and trades with the supply (no roll, no trading with players).`;
    const RIVALS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'];
    const discs = n > 6 ? ['A–Zq', 'A to Y, then Za to Zq,'] : n > 4 ? ['A–Zc', 'A to Y, then Za, Zb and Zc,'] : ['A–R', 'A to R'];
    const mode = s.numberMode === 'random' ? 'random' : 'spiral';
    const nm = (id, name, note) => `<button class="choice nmode${mode === id ? ' on' : ''}" data-act="ng-nums" data-m="${id}" aria-pressed="${mode === id}"><strong>${name}</strong><span class="muted">${note}</span></button>`;
    const targets = [8, 9, 10, 11, 12, 13, 14, 15];
    const body =
      `<div class="ng cl-ng"><div class="ng-form">` +
      `<label class="field"><span>Your name</span><input id="ng-name" type="text" maxlength="14" value="${esc(s.name)}" autocomplete="off"></label>` +
      `<div class="field"><span>Your colour</span><div class="swatches">` +
      colors.map((c) => `<button class="swatch${s.color === c ? ' on' : ''}" data-act="ng-color" data-c="${c}" style="--pc:${Art.COLORS[c].fill}" title="${Art.COLORS[c].name}" aria-label="${Art.COLORS[c].name}"></button>`).join('') + `</div></div>` +
      `<div class="field f-players"><span>Players</span>${counts}<p class="muted pnote">${bigNote}</p></div>` +
      `<div class="field"><span>Your ${RIVALS[n - 1] + ' rivals'}</span><div class="rivals">${rivals.join('')}</div>` +
      `<div class="quick">${btn('All easy', 'ng-all', 'small', 'data-l="easy"')}${btn('All medium', 'ng-all', 'small', 'data-l="medium"')}${btn('All hard', 'ng-all', 'small', 'data-l="hard"')}</div></div>` +
      `<div class="field f-island"><span>The island</span>` +
      check('shuffleTiles', 'Shuffle the hexes', 'Off: always the same Oakhaven house island' + (n > 6 ? ' for seven and eight.' : n > 4 ? ' for five and six.' : '.')) +
      `<div class="choices nmodes">${nm('spiral', 'Number discs in a spiral (' + discs[0] + ')', 'The rulebook order: discs lettered ' + discs[1] + ' laid round from a corner towards the centre, skipping the ' + (n > 4 ? 'deserts.' : 'desert.'))}` +
      nm('random', 'Number discs at random', 'Shuffled anywhere, but the red 6s and 8s never touch.') + `</div>` +
      check('shufflePorts', 'Shuffle the ports', '') +
      check('fair', 'Keep the shuffle fair', 'No terrain clumps, and random discs also avoid twins side by side and corners over 12 pips.') + `</div>` +
      `<div class="field f-late"><span>Rules</span>` +
      `<label class="field inline"><span>Points to win</span><select id="ng-target" data-bind="target">` +
      targets.map((n) => `<option value="${n}" ${(s.target || 10) === n ? 'selected' : ''}>${n}${n === 10 ? ' (standard)' : ''}</option>`).join('') + `</select></label>` +
      check('strictPhases', 'Strict turn order', 'Trade first, then build: once you build or buy, no more trading that turn. (The usual rule lets you mix them.)') + `</div>` +
      `</div><div class="ng-preview"><svg viewBox="${pv.vb}" class="preview-board cl-preview${n > 6 ? ' big huge' : n > 4 ? ' big' : ''}" role="img" aria-label="Preview of the island">${pv.svg}</svg>` +
      `<p class="scen-now">${mode === 'spiral' ? 'The letters show the order the discs were laid in.' : 'Discs dealt at random.'} The player who rolls highest places first.</p>` +
      `<div class="quick">${btn('Shuffle again', 'ng-reroll', 'small')}<span class="muted">This is the island you will play on.</span></div></div></div>`;
    const intro = m.first ? `<p class="intro">Settle the island, gather wood, brick, wool, wheat and ore, and trade your way to ${s.target || 10} victory points before your ${RIVALS[n - 1] + ' rivals'}. New to the game? Read <b>How to play</b>, and press <b>Hint</b> whenever you are unsure.</p>` : '';
    const online = U.canOnline() ? btn('Play online with friends', 'open-online') : '';
    return {
      title: m.first ? 'Welcome to Oakhaven' : 'New game', body: intro + body, cls: 'wide',
      actions: btn(m.first ? 'How to play' : 'Cancel', m.first ? 'open-rules-first' : 'close-modal') + online + btn('Start game', 'ng-start', 'primary'),
    };
  }

  // ------------------------------------------------------------ final scores
  function overModal() {
    const st = U.state, E_ = E();
    const w = st.winner != null ? st.winner : st.cur;
    const rows = st.players.slice().sort((a, b) => E_.vp(st, b.id) - E_.vp(st, a.id)).map((p) => {
      const v = U.safe(() => E_.vpBreakdown(st, p.id), {});
      return `<tr class="${p.id === w ? 'win' : ''}"><td>${U.pname(p.id)}${p.bot ? ` <span class="muted">${U.LEVEL_LABEL[p.bot] || p.bot}</span>` : ''}` +
        (v.vpCards ? `<div class="vpreveal"><span class="tag gold">${icon('star', 'sm')} Victory Point${v.vpCards > 1 ? ' ×' + v.vpCards : ''}</span></div>` : '') + `</td>` +
        [v.settlements, v.cities, v.road, v.army, v.vpCards].map((n) => `<td class="num">${n || '·'}</td>`).join('') + `<td class="num total">${E_.vp(st, p.id)}</td></tr>`;
    }).join('');
    let body =
      `<p>${w === U.me ? 'Oakhaven is yours.' : esc(st.players[w].name) + ' reached ' + st.target + ' points first, on their own turn.'} The game took ${st.turn} turns. Every hidden victory point card is now turned face up.</p>` +
      `<div class="tablewrap"><table class="score"><thead><tr><th>Player</th><th class="num">Settlements</th><th class="num">Cities</th><th class="num">Longest Route</th><th class="num">Largest Army</th><th class="num">VP cards</th><th class="num">Total</th></tr></thead><tbody>${rows}</tbody></table></div>`;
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

  function confirmModal(m) {
    return { title: esc(m.title), body: `<p>${esc(m.text)}</p>`, actions: btn(esc(m.no || 'Cancel'), 'close-modal') + btn(esc(m.yes || 'OK'), 'confirm-yes', 'primary') };
  }
  U.confirm = function (o) {
    const under = ui.modal && ui.modal.type !== 'confirm' ? ui.modal : null;
    ui.modal = Object.assign({ type: 'confirm', back: under }, o);
    U.render();
  };

  function rulesModal(m) {
    const tabs = CL.Rules.TABS;
    const body = `<div class="tabs" role="tablist">` + tabs.map((t) => `<button role="tab" class="${m.tab === t.id ? 'on' : ''}" data-act="rules-tab" data-tab="${t.id}">${t.name}</button>`).join('') + `</div>` +
      `<div class="rules">${CL.Rules.html(m.tab)}</div>`;
    return { title: 'How to play Oakhaven', body, actions: btn('Close', 'close-modal', 'primary'), cls: 'wide tall' };
  }

  // ------------------------------------------------------------ render
  U.renderModal = function (d) {
    const st = U.state;
    const rootEl = $('#modal-root');
    const M = ui.modal;
    const Net = CL.Net;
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
    if (now && ui.scrollEnd) now.scrollTop = now.scrollHeight;
    ui.keepScroll = false;
    ui.scrollEnd = false;
  };
  U.freshModal = function () { ui.modalFresh = true; };

  // ------------------------------------------------------------ handlers
  const closeModal = () => { ui.modal = ui.modal && ui.modal.back ? ui.modal.back : null; U.render(); U.schedule(); };
  function readName() {
    const el = $('#ng-name');
    if (el) U.settings.name = el.value.trim() || 'Player';
  }
  const bump = (o, k, n) => { o[k] = (o[k] || 0) + n; if (o[k] <= 0) delete o[k]; ui.keepScroll = true; U.render(); };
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
          run: () => CL.Net.leave(() => ACT['open-new']()),
        });
        return;
      }
      ui.modal = { type: 'new', seed: Math.floor(Math.random() * 4294967296) };
      clearTimeout(ui.timer);
      U.render();
    },
    'open-rules'() { ui.modal = { type: 'rules', tab: 'basics' }; clearTimeout(ui.timer); U.render(); },
    'open-rules-first'() { readName(); ui.modal = { type: 'rules', tab: 'basics', back: ui.modal }; U.render(); },
    'rules-tab'(ds) { ui.modal.tab = ds.tab; U.render(); const b = $('.dlg-body'); if (b) b.scrollTop = 0; },
    'open-trade'() {
      ui.mode = null;
      // the tab you used last stays open (player 2 only has the supply); a new offer starts empty
      const tab = ui.trade && !U.iAmSecond() ? ui.trade.tab : 'supply';
      ui.trade = Object.assign(newTrade(), { tab });
      ui.modal = { type: 'trade' };
      U.render();
    },
    'show-over'() { ui.overSeen = false; U.render(); },
    'close-over'() { ui.overSeen = true; U.render(); },

    'pick-add'(ds) { bump(ui.pick, ds.k, 1); },
    'pick-del'(ds) { bump(ui.pick, ds.k, -1); },
    'submit-discard': () => U.act({ t: 'discard', cards: clean(ui.pick) }),
    steal: (ds) => U.act({ t: 'steal', target: parseInt(ds.p, 10) }),
    respond: (ds) => U.act({ t: 'respond', accept: ds.ok === '1' }),
    'choose-trade'(ds) { U.act({ t: 'choose_trade', pick: parseInt(ds.i, 10) }); },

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
        if (ok) U.toast('You trade ' + E().tradeRatio(st, U.me, t.give) + ' ' + low(t.give) + ' to the supply for 1 ' + low(t.get) + '.', 'good');
        if (ok && t.give && st.players[U.me].hand[t.give] < E().tradeRatio(st, U.me, t.give)) { t.give = null; U.render(); }
      });
    },
    'tr-give-add'(ds) { bump(ui.trade.og, ds.k, 1); },
    'tr-give-del'(ds) { bump(ui.trade.og, ds.k, -1); },
    'tr-want-add'(ds) { bump(ui.trade.ow, ds.k, 1); },
    'tr-want-del'(ds) { bump(ui.trade.ow, ds.k, -1); },
    'tr-ask'(ds) {
      const t = ui.trade;
      if (offerOut() >= 0 || U.iAmSecond()) return;
      const to = ds.p === 'all' ? 'all' : parseInt(ds.p, 10);
      Object.assign(t, { sent: { n: U.state.seq }, told: false });
      ui.keepScroll = true;
      ui.scrollEnd = true;
      U.act({ t: 'offer_trade', to, give: clean(t.og), get: clean(t.ow) }).then((ok) => { if (!ok) t.sent = null; });
    },

    'ng-color'(ds) { readName(); U.settings.color = ds.c; U.render(); },
    'ng-all'(ds) { readName(); U.settings.levels = U.settings.levels.map(() => ds.l); U.render(); },
    'ng-players'(ds) { readName(); U.settings.players = parseInt(ds.n, 10); ui.keepScroll = true; U.render(); },
    'ng-nums'(ds) { readName(); U.settings.numberMode = ds.m; ui.keepScroll = true; U.render(); },
    'ng-reroll'() { readName(); ui.modal.seed = Math.floor(Math.random() * 4294967296); ui.keepScroll = true; U.render(); },
    'ng-start'() { readName(); const seed = ui.modal.seed; ui.modal = null; U.newGame(seed); },
  });

  U.onBind = function (el) {
    const s = U.settings, k = el.dataset.bind;
    if (k === 'level') s.levels[parseInt(el.dataset.i, 10)] = el.value;
    else if (k === 'target') s.target = parseInt(el.value, 10) || 10;
    else s[k] = el.checked;
    readName();
    ui.keepScroll = true;
    U.render();
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
