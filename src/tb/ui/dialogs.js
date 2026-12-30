/* Traders & Barbarians — dialogs: forced decisions (discards, robbing, every event card decision, Catan for
 * Two's give-back), trading (bank, ports, gold, other players, both ways), development cards, the generic
 * chooser, new game (scenario, variants, rivals, island options, live preview), rules and final scores. */
(function (root) {
  'use strict';
  const TB = root.TB, BH = root.BH;
  const Art = TB.Art, Board = TB.Board, U = TB.UI;
  const E = () => TB.E;
  const RES = TB.RES, LABEL = TB.LABEL;
  const ui = U.ui, esc = U.esc, icon = Art.icon, btn = U.btn, ACT = U.ACT, low = U.low, plural = U.plural;
  const $ = (s) => document.querySelector(s);
  const KEYS = () => (U.state && U.state.coins ? RES.concat(['gold']) : RES);
  const sum = (o, keys) => (keys || RES).reduce((n, k) => n + ((o && o[k]) || 0), 0);
  const clean = (o) => { const r = {}; for (const k of KEYS()) if (o && o[k] > 0) r[k] = o[k]; return r; };
  const has = (k) => (k === 'gold' ? U.state.players[U.me].gold || 0 : U.state.players[U.me].hand[k] || 0);

  const chipBtn = (k, n, act, extra, sub) =>
    `<button class="chip pickable r-${k}" data-act="${act}" data-k="${k}" ${extra || ''} title="${LABEL[k] || k}">${icon(k)}<b>${n}</b><span>${sub || LABEL[k] || k}</span></button>`;
  const cardsLine = (o) => {
    let s = '';
    for (const k of RES.concat(['gold'])) if (o && o[k]) s += `<span class="chip r-${k} mini" title="${LABEL[k]}">${icon(k)}<b>${o[k]}</b><span>${LABEL[k]}</span></span>`;
    return `<div class="chips">${s || '<span class="muted">nothing</span>'}</div>`;
  };
  U.cardsLine = cardsLine;
  const inline = (o) => RES.concat(['gold']).filter((k) => o && o[k]).map((k) => `<span class="ic-n">${icon(k, 'sm')}${o[k]} ${low(k)}</span>`).join(', ') || 'nothing';
  U.inline = inline;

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
  U.picker = picker;

  /* Two-sided offer editor: what you hand over (from your hand, gold too when the game has coins) and
   * what you ask for. `o` is { give, get } from YOUR side; `pre` prefixes the data-act names. */
  function offerEditor(o, pre, locked) {
    let give = '', give2 = '', want = '', want2 = '';
    for (const k of KEYS()) {
      const hk = has(k);
      const left = hk - (o.give[k] || 0);
      if (hk > 0) give += chipBtn(k, left, pre + '-give-add', !locked && left > 0 && !o.get[k] ? '' : 'disabled');
      if (o.give[k]) give2 += chipBtn(k, o.give[k], pre + '-give-del', locked ? 'disabled' : '');
      want += chipBtn(k, o.get[k] || 0, pre + '-want-add', locked || o.give[k] ? 'disabled' : '');
      if (o.get[k]) want2 += chipBtn(k, o.get[k], pre + '-want-del', locked ? 'disabled' : '');
    }
    return `<div class="offer-grid"><div><p class="dlg-label">Your hand: click to give</p><div class="chips">${give || '<span class="muted">You hold no cards.</span>'}</div>` +
      `<p class="dlg-label">You give <b>${sum(o.give, KEYS())}</b></p><div class="chips chosen">${give2 || '<span class="muted">nothing yet</span>'}</div></div>` +
      `<div><p class="dlg-label">Click what you want in return</p><div class="chips">${want}</div>` +
      `<p class="dlg-label">You ask for <b>${sum(o.get, KEYS())}</b></p><div class="chips chosen">${want2 || '<span class="muted">nothing yet</span>'}</div></div></div>`;
  }

  // ------------------------------------------------------------ the generic chooser
  /* Buttons for a list of actions: one per action, described in plain words. Used for any decision or
   * action the table has no dialog of its own for, so a game can always be played to the end. */
  function chooserBody(list, note) {
    U.ui.chooseList = list;
    return (note ? `<p>${note}</p>` : '') + `<div class="choices gen-choices">` +
      list.map((a, i) => `<button class="choice gen" data-act="gen-pick" data-i="${i}">${esc(U.describe(a))}</button>`).join('') + `</div>`;
  }
  function genericDecisionModal(d) {
    const list = U.genericActions();
    const title = U.humanize(d.type);
    if (!list.length) {
      return {
        title, peekable: true,
        body: `<p>This decision has no ready-made choices to list. The game can make a legal choice for you.</p>`,
        actions: btn('Let the game choose', 'gen-random', 'primary'),
      };
    }
    // choices on the board: leave the board clear; the banner carries the rest and lists them all on request
    const rest = list.filter((a) => !U.boardable(a));
    if (rest.length < list.length && rest.length <= 4) return null;
    const extra = Object.keys(d).filter((k) => !['type', 'player'].includes(k) && typeof d[k] !== 'object').map((k) => esc(U.humanize(k)) + ': ' + esc(String(d[k]))).join(' · ');
    return {
      title, peekable: true,
      body: chooserBody(list, (extra ? `<span class="muted">${extra}</span><br>` : '') + 'Choose one.' + (list.some(U.boardable) ? ' Choices on the board can also be clicked there (View board).' : '')),
      actions: list.length > 6 ? btn('Let the game choose', 'gen-random') : '',
    };
  }
  function chooseModal(m) {
    return { title: esc(m.title || 'Choose'), body: chooserBody(m.list, m.note || 'Choose one.'), actions: btn('Cancel', 'close-modal') };
  }

  // ------------------------------------------------------------ forced decisions
  function decisionModal(d) {
    const st = U.state, me = U.me, pl = st.players[me];
    const key = d.type + ':' + st.seq;
    if (ui.pickKey !== key) { ui.pick = {}; ui.pickKey = key; ui.peek = false; }
    const P = U.plug();
    if (P.decisions && P.decisions[d.type]) return U.safe(() => P.decisions[d.type](d, st, me), null);
    switch (d.type) {
      case 'discard':
        return {
          title: 'Discard ' + plural(d.count, 'card'), peekable: true,
          body: `<p>A 7 came up and you hold ${U.handSize(st, me)} cards, more than ${TB.HAND_LIMIT}, so half of them (rounded down) go back to the supply. You choose which.</p>` + picker(pl.hand, d.count, 'Discarding'),
          actions: btn('Discard', 'submit-discard', 'primary', sum(ui.pick) === d.count ? '' : 'disabled'),
        };
      case 'steal': {
        const why = d.reason === 'conflict' ? 'Conflict: as the strongest army you take 1 random card from a player of your choice.'
          : d.reason === 'trade_advantage' ? 'Trade Advantage: as holder of the Longest Route you take 1 random card from a player of your choice.'
            : 'More than one player has a building beside the robber. Pick one: you take a random card from their hand without looking.';
        return {
          title: 'Whom do you rob?', peekable: true,
          body: `<p>${why}</p><div class="choices">` +
            d.options.map((q) => `<button class="choice" data-act="steal" data-p="${q}">${U.pname(q)}<span class="muted">${plural(U.handSize(st, q), 'card')} in hand · ${U.visibleVP(st, q)} points showing</span></button>`).join('') + `</div>`,
        };
      }
      case 'trade_response': return responseModal(d);
      case 'trade_choose': {
        const rows = d.options.map((o, i) => {
          const verb = o.counter ? 'counters' : 'accepts';
          return `<div class="reply ${o.counter ? 'counter' : 'yes'}"><div class="reply-who">${U.pname(o.player)} <span class="muted">${verb}</span></div>` +
            `<div class="reply-deal"><span>You give ${inline(o.give)}</span><span>You get ${inline(o.get)}</span></div>` +
            btn('Trade with ' + esc(U.nameOf(o.player)), 'choose-trade', 'small primary', `data-i="${i}"`) + `</div>`;
        }).join('');
        return {
          title: 'Answers to your offer', peekable: true,
          body: `<p>Your offer was ${inline(st.trade ? st.trade.give : {})} for ${inline(st.trade ? st.trade.get : {})}. Pick one answer to trade, or call it off. A counter-offer is their proposal: you decide.</p><div class="replies">${rows}</div>` +
            repliesHTML(true),
          actions: btn('Call it off', 'choose-trade', '', 'data-i="-1"'),
        };
      }
      case 'event_pick': {
        const ev = TB.EVENTS[d.ev] || { name: 'Event', text: '' };
        return {
          title: esc(ev.name) + ': take 1 resource', peekable: true,
          body: `<div class="ev-inline">${Art.eventArt(d.ev, 160, 80)}<p>${esc(ev.text)}</p></div><p class="dlg-label">The supply</p><div class="chips">` +
            RES.map((k) => chipBtn(k, st.supply[k], 'ev-pick', st.supply[k] > 0 ? '' : 'disabled', 'Take ' + low(k))).join('') + `</div>`,
        };
      }
      case 'event_give':
        return {
          title: 'Good Neighbors: give 1 card to ' + esc(U.nameOf(d.to)), peekable: true,
          body: `<div class="ev-inline">${Art.eventArt('good_neighbors', 160, 80)}<p>${esc(TB.EVENTS.good_neighbors.text)} Everyone chooses at the same time; the cards change hands once all have chosen.</p></div>` +
            `<p class="dlg-label">Your hand: click the card to give</p><div class="chips">` +
            RES.filter((k) => pl.hand[k] > 0).map((k) => chipBtn(k, pl.hand[k], 'ev-give', '', 'Give ' + low(k))).join('') + `</div>`,
        };
      case 'helpful_give': {
        if (ui.helpTo == null || !d.options.includes(ui.helpTo)) ui.helpTo = d.options[0];
        return {
          title: 'Helpful Neighbor: give 1 card away', peekable: true,
          body: `<div class="ev-inline">${Art.eventArt('helpful_neighbor', 160, 80)}<p>${esc(TB.EVENTS.helpful_neighbor.text)} You are among the leaders, so you give.</p></div>` +
            `<p class="dlg-label">To whom</p><div class="choices row">` +
            d.options.map((q) => `<button class="choice${ui.helpTo === q ? ' on' : ''}" data-act="help-to" data-p="${q}">${U.pname(q)}<span class="muted">${U.visibleVP(st, q)} points showing</span></button>`).join('') + `</div>` +
            `<p class="dlg-label">Your hand: click the card to give</p><div class="chips">` +
            RES.filter((k) => pl.hand[k] > 0).map((k) => chipBtn(k, pl.hand[k], 'help-give', '', 'Give ' + low(k))).join('') + `</div>`,
        };
      }
      case 'forced_give':
        return {
          title: 'Forced Trade: give ' + plural(d.count, 'card') + ' back', peekable: true,
          body: `<p>You took 2 random cards from ${U.pname(d.to)}. Now give ${plural(d.count, 'card')} of your choice back (any cards, even the ones you just took).</p>` + picker(pl.hand, d.count, 'Giving back'),
          actions: btn('Give them', 'submit-forced', 'primary', sum(ui.pick) === d.count ? '' : 'disabled'),
        };
    }
    if (U.isGenericDecision(d)) return genericDecisionModal(d);
    return null;
  }

  // a rival's offer to you: accept, decline, or counter with cards of your own choosing
  function responseModal(d) {
    const st = U.state, me = U.me;
    const can = Object.keys(d.get).every((k) => has(k) >= d.get[k]);
    const many = d.to && d.to.length > 1;
    const from = U.nameOf(d.from);
    if (!ui.counter || ui.counter.offer !== d.offer) ui.counter = { offer: d.offer, open: false, give: {}, get: {} };
    const c = ui.counter;
    let body = `<div class="deal"><div><p class="dlg-label">${esc(from)} gives you</p>${cardsLine(d.give)}</div><div class="deal-arrow">${icon('swap')}</div>` +
      `<div><p class="dlg-label">and wants from you</p>${cardsLine(d.get)}</div></div>` +
      (can ? '' : `<p class="warnline">You do not hold what they are asking for, but you can counter.</p>`) +
      `<p class="muted">${many ? 'They asked everyone at the table. If more than one player says yes, ' + esc(from) + ' chooses. ' : ''}${esc(from)} has ${U.visibleVP(st, d.from)} points showing and ${plural(U.handSize(st, d.from), 'card')} in hand. You hold ${plural(U.handSize(st, me), 'card')}.</p>`;
    let actions = btn('Decline', 'respond', '', 'data-ok="0"') + btn('Counter-offer…', 'counter-open', c.open ? 'on' : '') + btn('Accept', 'respond', 'primary', 'data-ok="1"' + (can ? '' : ' disabled'));
    if (c.open) {
      body += `<div class="counterbox"><p><b>Your counter-offer.</b> Change what you give and what you ask for; ${esc(from)} then accepts or turns it down.</p>` +
        offerEditor({ give: c.give, get: c.get }, 'co') + `</div>`;
      const ok = sum(c.give, KEYS()) > 0 && sum(c.get, KEYS()) > 0;
      actions = btn('Decline', 'respond', '', 'data-ok="0"') + btn('Back', 'counter-open') + btn('Send counter-offer', 'counter-send', 'primary', ok ? '' : 'disabled');
    }
    return { title: esc(from) + ' offers you a trade', peekable: true, body, actions, cls: c.open ? 'wide' : '' };
  }

  // ------------------------------------------------------------ development cards
  function devModal(m) {
    const st = U.state, me = U.me;
    const C = U.safe(() => E().devDef(st, m.card), null) || { name: m.card, text: '' };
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
          `</div><p class="muted">The number on each is how many you hold. Between them the others hold ${others.reduce((x, p) => x + U.handSize(st, p.id), 0)} cards, but you cannot see which.</p>`,
        actions: btn('Cancel', 'close-modal'),
      };
    }
    // any other card with several ways to play it
    const opts = U.safe(() => E().playOptions(st, me, m.card), []);
    const list = opts.map((o) => Object.assign({ t: 'play', card: m.card }, o));
    return { title: 'Play ' + esc(C.name), body: `<p class="cardtext">${esc(C.text)}</p>` + chooserBody(list, 'Choose how to play it.'), actions: btn('Cancel', 'close-modal') };
  }
  U.playDev = function (card) {
    const why = U.devWhy(card);
    if (why) { U.toast(why, 'err'); return; }
    ui.mode = null;
    ui.hint = null;
    const opts = U.safe(() => E().playOptions(U.state, U.me, card), []);
    if (card === 'invention' || card === 'monopoly' || opts.length > 1 || (opts.length === 1 && Object.keys(opts[0]).length)) {
      ui.pick = {};
      ui.pickKey = 'dev';
      ui.modal = { type: 'dev', card };
      U.render();
      return;
    }
    U.act({ t: 'play', card }); // knight: then move the robber; road building: then place two roads
  };

  // ------------------------------------------------------------ trading
  const newTrade = () => ({ tab: 'supply', give: null, get: null, og: {}, ow: {}, sent: null });

  /* What has happened to your latest offer, read back from the log. */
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
      else if (en.reply === 'counter') out.push({ cls: 'counter', text: who + ' counters: you give ' + inline(en.give) + ', you get ' + inline(en.get) + '.' });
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
    let body = `<div class="tabs" role="tablist">` +
      `<button role="tab" class="${t.tab === 'supply' ? 'on' : ''}" data-act="trade-tab" data-tab="supply">Supply and ports</button>` +
      `<button role="tab" class="${t.tab === 'rivals' ? 'on' : ''}" data-act="trade-tab" data-tab="rivals"${st.p2 === me ? ` title="${esc(U.P2_TRADE_WHY)}"` : ''}>${st.players.length > 2 ? 'Other players' : esc(U.nameOf(1 - me))}</button></div>`;
    let actions = '';
    const open = U.safe(() => E_.canTrade(st, me), false);
    if (t.tab === 'supply') {
      const ratio = t.give ? E_.tradeRatio(st, me, t.give) : 0;
      body += `<p class="dlg-label">You give (your rate for each)</p><div class="chips">` + RES.map((k) => {
        const r = E_.tradeRatio(st, me, k);
        return `<button class="chip pickable r-${k}${t.give === k ? ' on' : ''}" data-act="supply-give" data-k="${k}" ${h[k] >= r ? '' : 'disabled'} title="${LABEL[k]}: ${r} for 1">${icon(k)}<b>${h[k]}</b><span>${r}:1</span></button>`;
      }).join('') + `</div><p class="dlg-label">You take 1</p><div class="chips">` + RES.map((k) =>
        `<button class="chip pickable r-${k}${t.get === k ? ' on' : ''}" data-act="supply-get" data-k="${k}" ${k !== t.give && st.supply[k] > 0 ? '' : 'disabled'} title="${LABEL[k]}: ${st.supply[k]} left in the supply">${icon(k)}<b>${st.supply[k]}</b><span>in supply</span></button>`).join('') +
        (st.coins ? `<button class="chip pickable r-gold${t.get === 'gold' ? ' on' : ''}" data-act="supply-get" data-k="gold" title="Buy 1 gold at your rate">${icon('gold')}<b>${st.players[me].gold || 0}</b><span>gold</span></button>` : '') + `</div>`;
      const ports = Object.keys(U.safe(() => E_.ports(st, me), {}) || {});
      const list = ports.length ? ports.map((p) => (p === 'any' ? '3:1 on anything' : '2:1 ' + low(p))).join(', ') : 'none yet';
      body += `<p class="muted">The supply always swaps 4 cards of one kind for 1 of your choice. A settlement or city on a port improves that: a 3:1 port for any kind, a 2:1 port for its own resource. Your ports: ${list}.` +
        (st.coins ? ` Gold: buy 1 at the same rate, or pay ${TB.GOLD_FOR_RESOURCE} gold for a resource in the Gold panel.` : '') + `</p>`;
      const ready = t.give && t.get && h[t.give] >= ratio && open;
      const what = t.get === 'gold' ? 'gold' : t.get ? low(t.get) : '';
      actions = btn('Done', 'close-modal') + btn(ready ? `Trade ${ratio} ${low(t.give)} for 1 ${what}` : 'Choose what to give and take', 'supply-trade', 'primary', ready ? '' : 'disabled');
    } else {
      const g = sum(t.og, KEYS()), w = sum(t.ow, KEYS());
      // player 2 of a paired turn may not trade with other players
      const p2 = !U.safe(() => (E_.canOfferTrade ? E_.canOfferTrade(st, me) : open), open);
      if (p2 && open) body += `<p class="warnline tb-p2why">${esc(U.P2_TRADE_WHY)} The Supply and ports tab is open to you.</p>`;
      body += offerEditor({ give: t.og, get: t.ow }, 'tr', !open || p2);
      const ok = g > 0 && w > 0 && open && !p2;
      const rivals = st.players.filter((p) => p.id !== me);
      body += `<div class="askrow">` + rivals.map((p) =>
        btn('Offer to ' + esc(p.name) + ` <span class="muted">${plural(U.handSize(st, p.id), 'card')}</span>`, 'tr-ask', 'small' + (rivals.length === 1 ? ' primary' : ''), `data-p="${p.id}"` + (ok ? '' : ' disabled'))).join('') +
        (rivals.length > 1 ? btn('Offer to everyone', 'tr-ask', 'small primary', 'data-p="all"' + (ok ? '' : ' disabled')) : '') + `</div>`;
      body += repliesHTML(false);
      body += `<p class="muted">Each player you ask says yes, no, or makes a counter-offer. If several say yes, or anyone counters, you choose.${st.coins ? ' Gold may be part of a deal.' : ''}</p>`;
      actions = btn('Done', 'close-modal');
    }
    // online another person may still be answering your offer: say so rather than that trading is over
    const dw = E_.decision(st), waiting = dw.type === 'trade_response' && dw.from === me && dw.player !== me ? dw.player : null;
    if (waiting != null) body += `<p class="waitline" role="status">Waiting for ${esc(U.nameOf(waiting))} to answer...</p>`; // beside the offer buttons
    else if (!open) body = `<p class="warnline">Trading is over for this turn.</p>` + body;
    return { title: 'Trade', body, actions, cls: 'wide' };
  }

  U.offerTrade = function (a) {
    const t = ui.trade || (ui.trade = newTrade());
    t.sent = { n: U.state.seq };
    U.act({ t: 'offer_trade', to: a.to, give: clean(a.give || {}), get: clean(a.get || {}) }).then((ok) => {
      if (!ok) return;
      const r = repliesFor(t);
      const last = r[r.length - 1];
      if (last && !(ui.modal && ui.modal.type === 'trade')) U.toast(last.text.replace(/<[^>]+>/g, ''), last.cls === 'done' ? 'good' : '');
    });
  };

  // ------------------------------------------------------------ new game
  const previewCache = {};
  // board options a scenario fixes (and why)
  const FIXED = {
    barbarians: { numberMode: 'Barbarian Attack prints its numbers on the island; tick Shuffle the numbers to deal them at random instead (red numbers never touch).' },
  };
  U.FIXED = FIXED;
  const RIVAL_WORD = { 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven' };
  /* How many play: 4 to 8, beside the two-player variant (Catan for Two), which is a game for exactly two:
   * picking a count switches it off, and ticking it leaves the count aside until it is switched off again. */
  function playersField(v, count) {
    const b = (n) => `<button class="choice pcount${!v.two && count === n ? ' on' : ''}" data-act="ng-players" data-n="${n}" aria-pressed="${!v.two && count === n}"><strong>${n}</strong><span class="muted">${n === 4 ? 'the classic table' : n + ' players'}</span></button>`;
    const note = v.two
      ? 'Two players (Catan for Two) is ticked above: you play one rival. Picking 4 to 8 switches it off.'
      : count > 6
        ? 'Seven or eight: this game\'s own 7–8 box, not an official extension. A bigger island still (44 hexes, 52 in Traders &amp; Barbarians, with more of each scenario\'s pieces), and each turn a second player, four seats on, gets a part to build and trade with the supply. Two players cannot be combined with it.'
        : count > 4
          ? 'Five or six: a bigger island (30 hexes, 37 in Traders &amp; Barbarians, with the extension\'s extra pieces), and each turn a second player, three seats on, gets a part to build and trade with the supply. Two players cannot be combined with it.'
          : 'Pick 5 or 6 for the bigger island and the paired turn of the 5–6 extension, or 7 or 8 for this game\'s own 7–8 box.';
    return `<div class="field f-players"><span>Players</span><div class="choices pcounts" role="group" aria-label="Number of players">${U.PLAYER_COUNTS.map(b).join('')}</div><p class="muted small" id="ng-pnote">${note}</p></div>`;
  }
  function newModal(m) {
    const s = U.settings;
    const v = s.variants;
    const scen = s.scenario;
    const fixed = FIXED[scen] || {};
    const colors = Object.keys(Art.COLORS);
    const count = U.playerCount();
    const key = [m.seed, scen, v.two, v.two ? 2 : count, s.shuffleTiles, s.shuffleNumbers, s.numberMode, s.shufflePorts, s.fair].join(':');
    if (!previewCache[key]) {
      let svg = '', vb = '0 0 100 70';
      try {
        const tmp = E().newGame(U.newGameOptions(m.seed));
        vb = Board.viewBox(tmp).str;
        svg = Board.render(tmp, { letters: s.numberMode !== 'random' && !fixed.numberMode });
      } catch (err) { console.error(err); svg = ''; }
      previewCache[key] = { svg, vb };
    }
    const pv = previewCache[key];
    const check = (k, label, note, dis) => `<label class="check${dis ? ' off' : ''}"><input type="checkbox" id="ng-${k.replace('.', '-')}" data-bind="${k}" ${(k.startsWith('v.') ? v[k.slice(2)] : s[k]) ? 'checked' : ''} ${dis ? 'disabled' : ''}><span><strong>${label}</strong>${note ? `<small>${note}</small>` : ''}</span></label>`;
    const sel = (i, name) => `<label class="rival"><span>${name || U.BOT_NAMES[i]}</span><select id="ng-l${i}" data-bind="level" data-i="${i}">` +
      ['easy', 'medium', 'hard'].map((l) => `<option value="${l}" ${s.levels[i] === l ? 'selected' : ''}>${l[0].toUpperCase() + l.slice(1)}</option>`).join('') + `</select></label>`;
    const mode = s.numberMode === 'random' ? 'random' : 'spiral';
    const nm = (id, name, note) => `<button class="choice nmode${mode === id && !fixed.numberMode ? ' on' : ''}" data-act="ng-nums" data-m="${id}" aria-pressed="${mode === id}" ${fixed.numberMode ? 'disabled' : ''}><strong>${name}</strong><span class="muted">${note}</span></button>`;
    const sc = (id) => `<button class="choice scen${scen === id ? ' on' : ''}" data-act="ng-scen" data-s="${id}" aria-pressed="${scen === id}"><span class="scen-ic">${icon({ base: 'oak', fishing: 'fish', rivers: 'bridge', caravans: 'train', barbarians: 'barbarian', traders: 'wagon' }[id] || 'star')}</span><span class="scen-txt"><strong>${esc(TB.SCENARIO_NAMES[id])}</strong><span class="muted">${esc(U.SCENARIO_NOTES[id])}</span></span><em class="scen-vp">${TB.TARGETS[id]} VP</em></button>`;
    const dflt = U.defaultTarget(scen, v);
    const targets = [8, 9, 10, 11, 12, 13, 14, 15, 16];
    const body =
      `<div class="ng tb-ng"><div class="ng-form">` +
      `<div class="field f-scen"><span>Scenario</span><div class="choices scens">${TB.SCENARIOS.map(sc).join('')}</div></div>` +
      `<div class="field f-var"><span>Variants</span>` +
      check('v.friendlyRobber', 'Friendly robber', 'The robber leaves alone anyone with 2 points or fewer.') +
      check('v.ports', 'Harbors (Strongest Ports)', 'Buildings on ports score toward a 2-point card; you play to 1 point more.') +
      check('v.events', 'Event cards', 'A deck of event cards replaces the dice; each card has a number and something happening.') +
      check('v.two', 'Two players', 'You against one rival, with two neutral colours you build for. Two productions a turn, trade tokens.' + (U.playerCount() > 4 ? ' Ticking it switches the table from ' + U.playerCount() + ' players to two.' : '')) + `</div>` +
      `<label class="field"><span>Your name</span><input id="ng-name" type="text" maxlength="14" value="${esc(s.name)}" autocomplete="off"></label>` +
      `<div class="field"><span>Your colour</span><div class="swatches">` +
      colors.map((c) => `<button class="swatch${s.color === c ? ' on' : ''}" data-act="ng-color" data-c="${c}" style="--pc:${Art.COLORS[c].fill}" title="${Art.COLORS[c].name}" aria-label="${Art.COLORS[c].name}"></button>`).join('') + `</div></div>` +
      playersField(v, count) +
      (v.two
        ? `<div class="field"><span>Your rival</span><div class="rivals">${sel(0)}</div><p class="muted small">The two neutral players (grey and green) are built by you and your rival.</p></div>`
        : `<div class="field"><span>Your ${RIVAL_WORD[count - 1] || count - 1} rivals</span><div class="rivals${count > 4 ? ' many' : ''}">${Array.from({ length: count - 1 }, (x, i) => sel(i)).join('')}</div>` +
        `<div class="quick">${btn('All easy', 'ng-all', 'small', 'data-l="easy"')}${btn('All medium', 'ng-all', 'small', 'data-l="medium"')}${btn('All hard', 'ng-all', 'small', 'data-l="hard"')}</div></div>`) +
      `<div class="field f-island"><span>The island</span>` +
      check('shuffleTiles', 'Shuffle the hexes', 'Off: the same island every time. The scenario\'s fixed hexes stay where they are either way.') +
      check('shuffleNumbers', 'Shuffle the numbers', 'Off: the number discs always go down the same way.') +
      `<div class="choices nmodes">${nm('spiral', 'Number discs in a spiral (' + (v.two || count < 5 ? 'A–R' : count > 6 ? 'A–Zq' : 'A–Zc') + ')', 'Laid round from a corner towards the centre, skipping hexes without a disc.')}` +
      nm('random', 'Number discs at random', 'Shuffled anywhere, but the red 6s and 8s never touch.') + `</div>` +
      (fixed.numberMode ? `<p class="muted small">${esc(fixed.numberMode)}</p>` : '') +
      check('shufflePorts', 'Shuffle the ports', '') +
      check('fair', 'Keep the shuffle fair', 'No terrain clumps, and random discs also avoid twins side by side and over-rich corners.') + `</div>` +
      `<div class="field f-late"><span>Rules</span>` +
      `<label class="field inline"><span>Points to win</span><select id="ng-target" data-bind="target">` +
      `<option value="0" ${!s.target ? 'selected' : ''}>Scenario default (${dflt})</option>` +
      targets.map((n) => `<option value="${n}" ${s.target === n ? 'selected' : ''}>${n}</option>`).join('') + `</select></label>` +
      check('strictPhases', 'Strict turn order', 'Trade first, then build: once you build or buy, no more trading that turn.') + `</div>` +
      `</div><div class="ng-preview"><svg viewBox="${pv.vb}" class="preview-board cl-preview" role="img" aria-label="Preview of the island">${pv.svg}</svg>` +
      `<p class="scen-now"><b>${esc(TB.SCENARIO_NAMES[scen])}</b>: ${esc(U.SCENARIO_NOTES[scen])} First to ${s.target || dflt} points.${!v.two && count > 4 ? ` <span class="tb-56">${count} players: ${esc(U.tableNote(scen, count))}.</span>` : ''}</p>` +
      `<div class="quick">${btn('Shuffle again', 'ng-reroll', 'small')}<span class="muted">This is the island you will play on.</span></div></div></div>`;
    const intro = m.first ? `<p class="intro">Five scenarios and four variants for the classic island game. Pick one, gather wood, brick, wool, wheat and ore, and race your rivals to victory. New to it? Read <b>How to play</b>, and press <b>Hint</b> whenever you are unsure.</p>` : '';
    return {
      title: m.first ? 'Welcome to Traders &amp; Barbarians' : 'New game', body: intro + body, cls: 'wide',
      actions: btn(m.first ? 'How to play' : 'Cancel', m.first ? 'open-rules-first' : 'close-modal') + (U.canOnline() ? btn('Play online with friends', 'open-online') : '') + btn('Start game', 'ng-start', 'primary'),
    };
  }

  // ------------------------------------------------------------ final scores
  function overModal() {
    const st = U.state, E_ = E();
    const w = st.winner != null ? st.winner : U.actor(st);
    const rows = st.players.slice().sort((a, b) => E_.vp(st, b.id) - E_.vp(st, a.id)).map((p) => {
      const v = U.safe(() => E_.vpBreakdown(st, p.id), {});
      const items = (v.items || []).reduce((n, it) => n + it.vp, 0);
      return `<tr class="${p.id === w ? 'win' : ''}"><td>${U.pname(p.id)}${p.bot ? ` <span class="muted">${U.LEVEL_LABEL[p.bot] || p.bot}</span>` : ''}` +
        (v.vpCards ? `<div class="vpreveal"><span class="tag gold">${icon('star', 'sm')} Victory Point${v.vpCards > 1 ? ' ×' + v.vpCards : ''}</span></div>` : '') +
        ((v.items || []).length ? `<div class="vpline">${v.items.map((it) => esc(it.label || it.id) + ' ' + (it.vp >= 0 ? '+' : '') + it.vp).join(' · ')}</div>` : '') + `</td>` +
        [v.settlements, v.cities, (v.road || 0) + (v.army || 0) + (v.ports || 0), items, v.vpCards].map((n) => `<td class="num">${n || '·'}</td>`).join('') + `<td class="num total">${E_.vp(st, p.id)}</td></tr>`;
    }).join('');
    const body =
      `<p>${w === U.me ? 'The island is yours.' : esc(U.nameOf(w)) + ' reached ' + E_.target(st, w) + ' points first, on their own turn.'} The game took ${st.turn} turns. Every hidden victory point card is now turned face up.</p>` +
      `<div class="tablewrap"><table class="score"><thead><tr><th>Player</th><th class="num">Settlements</th><th class="num">Cities</th><th class="num">Awards</th><th class="num">Scenario</th><th class="num">VP cards</th><th class="num">Total</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    const room = U.net.on && TB.Net && TB.Net.overExtra ? TB.Net.overExtra() : null; // online: back to the lobby, or leave
    return { title: w === U.me ? 'You win' : esc(U.nameOf(w)) + ' wins', body: body + BH.Recap.html(E_, st, U.me, U.pname) + (room ? room.note : ''), actions: room ? room.actions : btn('Look at the board', 'close-over') + btn('New game', 'open-new', 'primary'), locked: true, cls: 'wide' };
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
    const tabs = TB.Rules.TABS;
    const body = `<div class="tabs rules-tabs" role="tablist">` + tabs.map((t) => `<button role="tab" class="${m.tab === t.id ? 'on' : ''}" data-act="rules-tab" data-tab="${t.id}">${t.name}</button>`).join('') + `</div>` +
      `<div class="rules">${TB.Rules.html(m.tab)}</div>`;
    return { title: 'How to play Traders &amp; Barbarians', body, actions: btn('Close', 'close-modal', 'primary'), cls: 'wide tall' };
  }

  // ------------------------------------------------------------ render
  U.renderModal = function (d) {
    const st = U.state;
    const rootEl = $('#modal-root');
    const M = ui.modal;
    const Net = TB.Net;
    const gate = U.net.on && Net && Net.gateModal ? Net.gateModal() : null; // online: rejoining or in the lobby
    let m = null;
    if (M && M.type === 'confirm') m = confirmModal(M);
    else if (M && M.type === 'rules' && gate) m = rulesModal(M); // the rulebook may be read from the lobby
    else if (gate !== null) m = gate || null; // false: the first moment of a rejoin, nothing to show yet
    else if (M && M.type === 'new') m = newModal(M);
    else if (M && M.type === 'online' && Net && Net.onlineModal) m = Net.onlineModal(M);
    else if (st.phase === 'over' && !ui.overSeen) m = overModal();
    else if (M && M.type === 'rules') m = rulesModal(M);
    else if (M && M.type === 'room' && Net && Net.roomModal) m = Net.roomModal(M);
    else if (M && M.type === 'choose') m = chooseModal(M);
    else if (d.player === U.me && st.phase !== 'over') { m = decisionModal(d); if (m) { m.decision = true; m.locked = true; } }
    if (!m && M) {
      if (M.type === 'trade') m = tradeModal();
      else if (M.type === 'dev') m = devModal(M);
      else if (U.plug().modals && U.plug().modals[M.type]) m = U.safe(() => U.plug().modals[M.type](M, st, U.me), null);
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
          if (!ui.modalFresh) el.value = keep.value;
          el.focus();
          try { el.setSelectionRange(Math.min(keep.a, el.value.length), Math.min(keep.b, el.value.length)); } catch (err) { /* not a text field after all */ }
        }
      }
      ui.modalHTML = html;
      ui.modalFresh = false;
      return true;
    };
    ui.shown = m ? { peekable: !!m.peekable, locked: !!m.locked } : null; // what Esc and the backdrop may do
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
  // on a phone the rulebook's tabs scroll sideways: bring the chosen one to the middle
  function centreTab() {
    const on = $('.rules-tabs .on'), bar = $('.rules-tabs');
    if (on && bar && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
  }
  const closeModal = () => { ui.modal = ui.modal && ui.modal.back ? ui.modal.back : null; U.render(); U.schedule(); };
  function readName() {
    const el = $('#ng-name');
    if (el) U.settings.name = el.value.trim() || 'Player';
  }
  const bump = (o, k, n) => { o[k] = (o[k] || 0) + n; if (o[k] <= 0) delete o[k]; ui.keepScroll = true; U.render(); };
  Object.assign(ACT, {
    'close-modal': closeModal,
    // a click beside a dialog closes it; beside a decision that must be answered, it steps aside to show the board
    scrim(ds, el, ev) {
      if (ev.target !== el) return;
      if (ds.locked !== '1') closeModal();
      else if (ui.shown && ui.shown.peekable) { ui.peek = true; U.render(); }
    },
    'confirm-yes'() { const m = ui.modal; ui.modal = null; if (m && m.run) m.run(); else U.render(); },
    peek() { ui.peek = true; U.render(); },
    unpeek() { ui.peek = false; U.render(); },
    'open-new'() {
      if (U.net.on && TB.Net && TB.Net.leave) {
        // a solo game starts only once the room is left
        const live = U.net.view && U.net.view.state && U.net.view.state.phase !== 'over';
        U.confirm({ title: 'Leave the room first?', yes: 'Leave room', no: 'Stay', text: 'You are in room ' + U.net.code + '. To start a solo game you leave the room' + (live ? ', and a bot takes over your seat.' : '.'), run: () => TB.Net.leave(() => ACT['open-new']()) });
        return;
      }
      ui.modal = { type: 'new', seed: Math.floor(Math.random() * 4294967296) };
      clearTimeout(ui.timer);
      U.render();
    },
    'open-rules'() { ui.modal = { type: 'rules', tab: TB.Rules.tabFor(U.state) }; clearTimeout(ui.timer); U.render(); centreTab(); },
    'open-rules-first'() { readName(); ui.modal = { type: 'rules', tab: TB.Rules.tabFor({ scenario: U.settings.scenario, variants: U.settings.variants }), back: ui.modal }; U.render(); centreTab(); },
    'rules-tab'(ds) {
      ui.modal.tab = ds.tab;
      U.render();
      const b = $('.dlg-body');
      if (b) b.scrollTop = 0;
      centreTab();
    },
    'open-trade'() {
      ui.mode = null;
      const tab = ui.trade && U.state.p2 !== U.me ? ui.trade.tab : 'supply'; // player 2 trades with the supply only
      ui.trade = Object.assign(newTrade(), { tab });
      ui.modal = { type: 'trade' };
      U.render();
    },
    'show-over'() { ui.overSeen = false; U.render(); },
    'close-over'() { ui.overSeen = true; U.render(); },

    'pick-add'(ds) { bump(ui.pick, ds.k, 1); },
    'pick-del'(ds) { bump(ui.pick, ds.k, -1); },
    'submit-discard': () => U.act({ t: 'discard', cards: clean(ui.pick) }),
    'submit-forced': () => U.act({ t: 'give', cards: clean(ui.pick) }),
    steal: (ds) => U.act({ t: 'steal', target: parseInt(ds.p, 10) }),
    'ev-pick': (ds) => U.act({ t: 'pick', res: ds.k }),
    'ev-give': (ds) => U.act({ t: 'give', res: ds.k }),
    'help-to'(ds) { ui.helpTo = parseInt(ds.p, 10); U.render(); },
    'help-give': (ds) => U.act({ t: 'give', res: ds.k, to: ui.helpTo }),
    'gen-pick'(ds) {
      const list = ui.chooseList || [];
      const a = list[parseInt(ds.i, 10)];
      if (!a) return;
      if (ui.modal && ui.modal.type === 'choose') ui.modal = null;
      if (ui.modal && ui.modal.type === 'dev') ui.modal = null;
      U.act(a);
    },
    'gen-random'() { U.act(E().randomAction(U.state, { rng: (Date.now() >>> 0) || 1 })); },
    respond: (ds) => { ui.counter = null; U.act({ t: 'respond', accept: ds.ok === '1' }); },
    'counter-open'() {
      const d = E().decision(U.state);
      const c = ui.counter;
      if (!c) return;
      c.open = !c.open;
      // start from their offer, seen from your side: you give what they asked for, you ask for what they offered
      if (c.open && !sum(c.give, KEYS()) && !sum(c.get, KEYS())) {
        for (const k of KEYS()) if (d.get[k]) { const n = Math.min(d.get[k], has(k)); if (n) c.give[k] = n; }
        c.get = Object.assign({}, d.give);
      }
      U.render();
    },
    'co-give-add'(ds) { bump(ui.counter.give, ds.k, 1); },
    'co-give-del'(ds) { bump(ui.counter.give, ds.k, -1); },
    'co-want-add'(ds) { bump(ui.counter.get, ds.k, 1); },
    'co-want-del'(ds) { bump(ui.counter.get, ds.k, -1); },
    'counter-send'() {
      const c = ui.counter, st = U.state;
      const d = E().decision(st);
      if (!c || d.type !== 'trade_response') return;
      const counter = { give: clean(c.get), get: clean(c.give) };
      ui.myCounter = { from: d.from, n: st.seq };
      U.act({ t: 'respond', accept: false, counter }).then((ok) => { if (ok) ui.counter = null; else ui.myCounter = null; });
    },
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
      const a = t.get === 'gold' ? { t: 'buy_gold', give: t.give } : { t: 'supply_trade', give: t.give, get: t.get };
      const ratio = E().tradeRatio(U.state, U.me, t.give);
      U.act(a).then((ok) => {
        const st = U.state;
        if (ok) U.toast('You trade ' + ratio + ' ' + low(t.give) + ' to the supply for 1 ' + low(t.get) + '.', 'good');
        if (ok && t.give && st.players[U.me].hand[t.give] < E().tradeRatio(st, U.me, t.give)) { t.give = null; U.render(); }
      });
    },
    'tr-give-add'(ds) { bump(ui.trade.og, ds.k, 1); },
    'tr-give-del'(ds) { bump(ui.trade.og, ds.k, -1); },
    'tr-want-add'(ds) { bump(ui.trade.ow, ds.k, 1); },
    'tr-want-del'(ds) { bump(ui.trade.ow, ds.k, -1); },
    'tr-ask'(ds) {
      const t = ui.trade;
      const to = ds.p === 'all' ? 'all' : parseInt(ds.p, 10);
      t.sent = { n: U.state.seq };
      ui.keepScroll = true;
      ui.scrollEnd = true;
      U.act({ t: 'offer_trade', to, give: clean(t.og), get: clean(t.ow) }).then((ok) => {
        if (!ok) { t.sent = null; return; }
        if (repliesFor(t).some((r) => r.cls === 'done')) { t.og = {}; t.ow = {}; U.render(); }
      });
    },

    'ng-scen'(ds) { readName(); U.settings.scenario = ds.s; ui.keepScroll = true; U.render(); },
    'ng-color'(ds) { readName(); U.settings.color = ds.c; ui.keepScroll = true; U.render(); },
    'ng-all'(ds) { readName(); U.settings.levels = U.settings.levels.map(() => ds.l); ui.keepScroll = true; U.render(); },
    'ng-players'(ds) {
      readName();
      U.settings.players = parseInt(ds.n, 10) || 4;
      U.settings.variants.two = false; // a player count and Catan for Two exclude each other
      ui.keepScroll = true;
      U.render();
    },
    'ng-nums'(ds) { readName(); U.settings.numberMode = ds.m; ui.keepScroll = true; U.render(); },
    'ng-reroll'() { readName(); ui.modal.seed = Math.floor(Math.random() * 4294967296); ui.keepScroll = true; U.render(); },
    'ng-start'() { readName(); const seed = ui.modal.seed; ui.modal = null; U.newGame(seed); },
  });

  U.onBind = function (el) {
    const s = U.settings, k = el.dataset.bind;
    if (k === 'level') s.levels[parseInt(el.dataset.i, 10)] = el.value;
    else if (k === 'target') s.target = parseInt(el.value, 10) || 0;
    else if (k.startsWith('v.')) s.variants[k.slice(2)] = el.checked;
    else s[k] = el.checked;
    readName();
    ui.keepScroll = true;
    U.render();
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
