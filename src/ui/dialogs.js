/* Catan — dialogs: forced decisions, trading, card play, new game, raid report, final scores. */
(function (root) {
  'use strict';
  const BH = root.BH;
  const E = BH.E, Art = BH.Art, Board = BH.Board, U = BH.UI;
  const { RES, GOODS, ALL, LABEL, TRACKS, TRACK_IDS, CARDS } = BH;
  const ui = U.ui, net = U.net, esc = U.esc, icon = Art.icon, btn = U.btn, ACT = U.ACT;
  const $ = (s) => document.querySelector(s);
  const low = (k) => LABEL[k].toLowerCase();
  const sum = (o) => ALL.reduce((n, k) => n + (o[k] || 0), 0);
  const clean = (o) => { const r = {}; for (const k of ALL) if (o[k] > 0) r[k] = o[k]; return r; };

  const chipBtn = (k, n, act, extra, sub) =>
    `<button class="chip pickable r-${k}" data-act="${act}" data-k="${k}" ${extra || ''} title="${LABEL[k]}">${icon(k)}<b>${n}</b><span>${sub || LABEL[k]}</span></button>`;
  const cardsLine = (o) => {
    let s = '';
    for (const k of ALL) if (o[k]) s += `<span class="chip r-${k} mini" title="${LABEL[k]}">${icon(k)}<b>${o[k]}</b><span>${LABEL[k]}</span></span>`;
    return `<div class="chips">${s || '<span class="muted">nothing</span>'}</div>`;
  };

  // pick `count` cards out of `hand` into ui.pick
  function picker(hand, count, verb) {
    const n = sum(ui.pick);
    let avail = '', chosen = '';
    for (const k of ALL) {
      const left = hand[k] - (ui.pick[k] || 0);
      if (hand[k] > 0) avail += chipBtn(k, left, 'pick-add', left > 0 && n < count ? '' : 'disabled');
      if (ui.pick[k]) chosen += chipBtn(k, ui.pick[k], 'pick-del');
    }
    return (
      `<p class="dlg-label">Available</p><div class="chips">${avail}</div>` +
      `<p class="dlg-label">${verb} <b>${n}</b> of ${count}</p><div class="chips chosen">${chosen || '<span class="muted">Click cards above to choose them.</span>'}</div>`
    );
  }

  // ------------------------------------------------------------ forced decisions
  function decisionModal(d) {
    const st = U.state, me = U.me;
    const pl = st.players[me];
    const key = d.type + ':' + st.seq;
    if (ui.pickKey !== key) { ui.pick = {}; ui.pickKey = key; ui.peek = false; }
    switch (d.type) {
      case 'discard':
        return {
          title: 'Discard ' + d.count + ' card' + (d.count === 1 ? '' : 's'), peekable: true,
          body: `<p>${d.reason === 'sabotage' ? 'Sabotage: you lose half your hand.' : 'A 7 was rolled and you hold more than ' + E.discardLimit(st, me) + ' cards, so half go back to the supply. City walls raise that limit by 2 each.'}</p>` + picker(pl.hand, d.count, 'Discarding'),
          actions: btn('Discard', 'submit-discard', 'primary', sum(ui.pick) === d.count ? '' : 'disabled'),
        };
      case 'give_cards':
        return {
          title: 'Hand ' + d.count + ' card' + (d.count === 1 ? '' : 's') + ' to ' + esc(st.players[d.to].name), peekable: true,
          body: `<p>${esc(st.players[d.to].name)} played Wedding: everyone ahead of them on points pays up.</p>` + picker(pl.hand, d.count, 'Giving'),
          actions: btn('Hand over', 'submit-give', 'primary', sum(ui.pick) === d.count ? '' : 'disabled'),
        };
      case 'audit_pick':
        return {
          title: 'Guild Dues ' + esc(st.players[d.target].name), peekable: true,
          body: `<p>This is their whole hand. Take any ${d.count}.</p>` + picker(st.players[d.target].hand, d.count, 'Taking'),
          actions: btn('Take', 'submit-guild_dues', 'primary', sum(ui.pick) === d.count ? '' : 'disabled'),
        };
      case 'steal':
        return {
          title: 'Who does the robber rob?', peekable: true,
          body: `<p>You take one random card from their hand.</p><div class="choices">` +
            d.options.map((q) => `<button class="choice" data-act="steal" data-p="${q}">${U.pname(q)}<span class="muted">${E.handSize(st, q)} cards · ${E.vp(st, q)} points</span></button>`).join('') + `</div>`,
        };
      case 'pick_resource':
        return {
          title: 'Take one resource', peekable: true,
          body: `<p>Your Aqueduct pays out whenever a roll gives you nothing (except on a 7).</p><div class="chips">` +
            RES.map((k) => chipBtn(k, pl.hand[k], 'pick-res', st.supply[k] > 0 ? '' : 'disabled')).join('') + `</div><p class="muted">The number on each card is how many you hold now.</p>`,
        };
      case 'deck_choice':
        return {
          title: 'Draw a progress card', peekable: true,
          body: `<p>You tied for the highest contribution. Choose a progress card deck.</p><div class="choices">` +
            TRACK_IDS.map((t) => `<button class="choice d-${t}" data-act="deck" data-deck="${t}" ${st.decks[t].length ? '' : 'disabled'}>${icon(t)}<strong>${TRACKS[t].name}</strong><span class="muted">${deckBlurb(t)}</span></button>`).join('') + `</div>`,
        };
      case 'discard_progress':
        return {
          title: 'Discard ' + d.count + ' progress card' + (d.count === 1 ? '' : 's'),
          body: `<p>You may hold ${BH.LIMITS.cards}. Click a card to discard it.</p><div class="cardlist">` +
            pl.cards.map((c) => cardRow(c, 'discard-card', 'Discard')).join('') + `</div>`,
        };
      case 'trade_response': {
        const can = Object.keys(d.get).every((k) => pl.hand[k] >= d.get[k]);
        return {
          title: esc(st.players[d.from].name) + ' offers a trade', peekable: true,
          body: `<p class="dlg-label">They give you</p>${cardsLine(d.give)}<p class="dlg-label">They want from you</p>${cardsLine(d.get)}` +
            (can ? '' : `<p class="warnline">You do not hold what they are asking for.</p>`),
          actions: btn('Decline', 'respond', '', 'data-ok="0"') + btn('Accept', 'respond', 'primary', 'data-ok="1"' + (can ? '' : ' disabled')),
        };
      }
      case 'espionage_pick': {
        const cards = st.players[d.target].cards;
        return {
          title: esc(st.players[d.target].name) + '\'s progress cards',
          body: `<p>You may take one.</p><div class="cardlist">` + cards.map((c) => cardRow(c, 'espionage-take', 'Take')).join('') + `</div>`,
          actions: btn('Take nothing', 'skip'),
        };
      }
      case 'fair_offer':
        return {
          title: 'Commercial Harbor', peekable: true,
          body: `<p>Offer each other player 1 resource. They must give you 1 commodity of their choice. Once per player. If they have none, take your resource back.</p>` +
            d.remaining.map((q) => `<div class="fair-row"><div>${U.pname(q)} <span class="muted">${E.handSize(st, q)} cards</span></div><div class="chips">` +
              RES.filter((k) => pl.hand[k] > 0).map((k) => `<button class="chip pickable r-${k}" data-act="fair-give" data-k="${k}" data-p="${q}" title="Give 1 ${low(k)}">${icon(k)}<b>${pl.hand[k]}</b><span>${LABEL[k]}</span></button>`).join('') + `</div></div>`).join(''),
          actions: btn('Finish', 'fair-done', 'primary'),
        };
      case 'fair_return':
        return {
          title: 'Commercial Harbor', peekable: true,
          body: `<p>${esc(st.players[d.to].name)} gave you 1 ${low(d.got)}. Choose a commodity to hand back.</p><div class="chips">` +
            GOODS.filter((k) => pl.hand[k] > 0).map((k) => chipBtn(k, pl.hand[k], 'fair-return')).join('') + `</div>`,
        };
    }
    return null;
  }

  function deckBlurb(t) {
    return { science: 'building and production tricks', trade: 'trading power, the merchant, monopolies', politics: 'knights, sabotage, the robber' }[t];
  }
  function cardRow(c, act, label) {
    const C = CARDS[c];
    return `<div class="cardrow d-${C.deck}">${icon(C.deck)}<div><strong>${esc(C.name)}</strong><p>${esc(C.text)}</p></div>${btn(label, act, 'small', `data-card="${c}"`)}</div>`;
  }

  // ------------------------------------------------------------ optional dialogs
  function cardModal(m) {
    const st = U.state, me = U.me;
    const C = CARDS[m.card];
    const d = E.decision(st);
    const opts = d.player === me ? E.playOptions(st, me, m.card) : [];
    let why = '';
    if (!opts.length) {
      if (C.when === 'preroll') why = st.p2 === me ? 'Alchemy is played before the roll, so the second player never plays it.' : 'Alchemy can only be played at the start of your turn, before you roll.';
      else if (E.actor(st) !== me) why = st.paired ? 'You can only play progress cards on your own turn, or in your part as player 2.' : 'You can only play progress cards on your own turn.';
      else if (st.phase !== 'main') why = 'Roll first: progress cards are played after the dice.';
      else if (d.type !== 'main') why = 'Finish the current decision first.';
      else why = 'There is nothing for this card to act on right now.';
    }
    return {
      title: esc(C.name),
      body: `<p><span class="tag t-${C.deck}">${TRACKS[C.deck].name} deck</span> <span class="muted">${C.n} in the deck of 18</span></p><p class="cardtext">${esc(C.text)}</p>` +
        (why ? `<p class="noteline">${why}</p>` : ''),
      actions: btn('Close', 'close-modal') + btn('Play', 'card-play', 'primary', `data-card="${m.card}"` + (opts.length ? '' : ' disabled')),
    };
  }

  function chooseModal(m) {
    const st = U.state, me = U.me;
    const C = CARDS[m.card];
    let body = `<p class="cardtext">${esc(C.text)}</p>`;
    let actions = btn('Cancel', 'close-modal');
    if (m.key === 'res') {
      body += `<div class="chips">` + m.options.map((k) => chipBtn(k, st.players[me].hand[k], 'choose-res')).join('') + `</div><p class="muted">The number on each card is how many you hold.</p>`;
    } else if (m.key === 'target') {
      body += `<div class="choices">` + m.options.map((q) =>
        `<button class="choice" data-act="choose-target" data-p="${q}">${U.pname(q)}<span class="muted">${E.vp(st, q)} points · ${E.handSize(st, q)} cards · ${st.players[q].cards.length} progress cards · ${E.myKnights(st, q).length} knights</span></button>`).join('') + `</div>`;
    } else if (m.key === 'track') {
      body += `<div class="choices">` + m.options.map((t) => {
        const info = E.improveInfo(st, me, t, 1);
        return `<button class="choice d-${t}" data-act="choose-track" data-track="${t}">${icon(t)}<strong>${TRACKS[t].name} ${info.next}: ${esc(TRACKS[t].levels[info.next - 1])}</strong><span class="muted">costs ${info.cost} ${low(TRACKS[t].goods)} instead of ${info.next}</span></button>`;
      }).join('') + `</div>`;
    } else if (m.key === 'dice') {
      const row = (which, val) => `<div class="dice-row"><span class="dlg-label">${which === 'a' ? 'Red die' : 'Yellow die'}</span>` +
        [1, 2, 3, 4, 5, 6].map((n) => `<button class="dbtn${val === n ? ' on' : ''} ${which === 'a' ? 'red' : 'yellow'}" data-act="choose-die" data-which="${which}" data-n="${n}">${n}</button>`).join('') + `</div>`;
      const total = m.a + m.b;
      const hits = st.hexes.map((h, i) => ({ h, i })).filter((x) => x.h.num === total);
      body += row('a', m.a) + row('b', m.b) +
        `<p class="noteline">Total <b>${total}</b>${total === 7 ? ': a seven. Nothing is produced and big hands are halved.' : hits.length ? ': pays ' + hits.map((x) => BH.TERRAIN[x.h.terrain].name.toLowerCase()).join(' and ') + '.' : ': no hex carries that number.'} The red die also decides who draws progress cards.</p>`;
      actions += btn('Set the dice', 'choose-dice', 'primary');
    }
    return { title: 'Play ' + esc(C.name), body, actions };
  }

  // while an offer is with a rival nothing else can be traded; the line sits beside the buttons, always in view
  const waitLine = (t) => (t.waiting ? `<span class="dlg-note waitline" role="status">Waiting for ${esc(U.state.players[t.waiting.to].name)} to answer...</span>` : '');
  function tradeModal() {
    const st = U.state, me = U.me;
    const t = ui.trade;
    const h = st.players[me].hand;
    const second = st.p2 === me; // the second player trades with the supply only
    if (second) t.tab = 'supply';
    let body = `<div class="tabs" role="tablist">` +
      `<button role="tab" class="${t.tab === 'supply' ? 'on' : ''}" data-act="trade-tab" data-tab="supply">Supply and ports</button>` +
      `<button role="tab" class="${t.tab === 'rivals' ? 'on' : ''}" data-act="trade-tab" data-tab="rivals"${second ? ' aria-disabled="true" data-why="As the second player you trade with the supply only."' : ''}>Players</button></div>` +
      (second ? `<p class="noteline">You are player 2 this turn: the supply, your ports and your perks, but no trading with players.</p>` : '');
    let actions = '';
    if (t.tab === 'supply') {
      const ratio = t.give ? E.tradeRatio(st, me, t.give) : 0;
      body += `<p class="dlg-label">You give</p><div class="chips">` + ALL.map((k) => {
        const r = E.tradeRatio(st, me, k);
        return `<button class="chip pickable r-${k}${t.give === k ? ' on' : ''}" data-act="supply-give" data-k="${k}" ${h[k] >= r ? '' : 'disabled'} title="${LABEL[k]}: ${r} for 1">${icon(k)}<b>${h[k]}</b><span>${r}:1</span></button>`;
      }).join('') + `</div><p class="dlg-label">You take</p><div class="chips">` + ALL.map((k) =>
        `<button class="chip pickable r-${k}${t.get === k ? ' on' : ''}" data-act="supply-get" data-k="${k}" ${k !== t.give && st.supply[k] > 0 ? '' : 'disabled'} title="${LABEL[k]}">${icon(k)}<b>${h[k]}</b><span>${LABEL[k]}</span></button>`).join('') + `</div>` +
        `<p class="muted">Standard rate is 4:1. A 3:1 port makes everything 3:1; a matching 2:1 port, the merchant, the Merchant Guild (Trade 3, commodities only) or Merchant Fleet make it 2:1.</p>`;
      const ready = t.give && t.get && h[t.give] >= ratio && !t.waiting;
      actions = waitLine(t) + btn('Done', 'close-modal') + btn(ready ? `Trade ${ratio} ${low(t.give)} for 1 ${low(t.get)}` : t.waiting ? 'An offer is out' : 'Choose what to give and take', 'supply-trade', 'primary', ready ? '' : 'disabled');
    } else {
      const g = sum(t.og), w = sum(t.ow);
      const out = t.waiting; // an offer is with a rival: nothing changes until they answer
      let give = '', give2 = '', want = '', want2 = '';
      for (const k of ALL) {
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
        btn('Ask ' + esc(p.name), 'tr-ask', 'small', `data-p="${p.id}"` + (ok ? '' : ' disabled'))).join('') +
        btn('Ask everyone', 'tr-ask', 'small primary', 'data-p="all"' + (ok ? '' : ' disabled')) + `</div>`;
      if (t.msgs.length) body += `<ul class="trade-msgs">` + t.msgs.slice(-4).map((m) => `<li class="${m.ok ? 'yes' : 'no'}">${m.text}</li>`).join('') + `</ul>`;
      body += `<p class="muted">Other players judge an offer by what they need and by how close you are to winning. Nobody has to say yes.</p>`;
      actions = waitLine(t) + btn('Done', 'close-modal');
    }
    return { title: 'Trade', body, actions, cls: 'wide' };
  }

  const previewCache = {};
  function newModal(m) {
    const s = U.cleanSettings(U.settings);
    const colors = Object.keys(Art.COLORS);
    const n = s.players;
    const key = [m.seed, s.shuffleTiles, s.shuffleNumbers, s.shufflePorts, s.fair, n >= 5 ? 'big' : 'small'].join(':');
    if (!previewCache[key]) {
      // the island that will be played: five or six players deal the bigger one
      const dummy = [];
      for (let i = 0; i < n; i++) dummy.push({ name: 'P' + i, color: colors[i], bot: i ? 'medium' : null });
      const tmp = E.newGame({ seed: m.seed, players: dummy, board: { shuffleTiles: s.shuffleTiles, shuffleNumbers: s.shuffleNumbers, shufflePorts: s.shufflePorts, fair: s.fair } });
      previewCache[key] = { html: Board.render(tmp, {}), vb: Board.viewBox(tmp), big: !!tmp.big };
    }
    const pv = previewCache[key];
    const check = (k, label, note) => `<label class="check"><input type="checkbox" id="ng-${k}" data-bind="${k}" ${s[k] ? 'checked' : ''}><span><strong>${label}</strong>${note ? `<small>${note}</small>` : ''}</span></label>`;
    const sel = (i) => `<label class="rival"><span>${U.BOT_NAMES[i]}</span><select id="ng-l${i}" data-bind="level" data-i="${i}">` +
      ['easy', 'medium', 'hard'].map((l) => `<option value="${l}" ${s.levels[i] === l ? 'selected' : ''}>${l[0].toUpperCase() + l.slice(1)}</option>`).join('') + `</select></label>`;
    const body =
      `<div class="ng"><div class="ng-form">` +
      `<label class="field"><span>Your name</span><input id="ng-name" type="text" maxlength="14" value="${esc(s.name)}" autocomplete="off"></label>` +
      `<div class="field"><span>Your colour</span><div class="swatches">` +
      colors.map((c) => `<button class="swatch${s.color === c ? ' on' : ''}" data-act="ng-color" data-c="${c}" style="--pc:${Art.COLORS[c].fill}" title="${Art.COLORS[c].name}" aria-label="${Art.COLORS[c].name}"></button>`).join('') + `</div></div>` +
      `<div class="field"><span>Players</span><div class="cnt" role="group" aria-label="Number of players">` +
      [4, 5, 6].map((k) => `<button class="cnt-btn${n === k ? ' on' : ''}" data-act="ng-players" data-n="${k}" aria-pressed="${n === k}">${k}</button>`).join('') + `</div>` +
      `<small class="muted ng-note">${n >= 5 ? 'Five or six players deal the bigger island and a bigger supply. Each turn a second player gets an action phase of their own: build and trade with the supply, but no roll and no trading with players.' : 'Four players on the standard island. Choose 5 or 6 for the bigger island and the paired players turn.'}</small></div>` +
      `<div class="field"><span>Other players</span><div class="rivals">${[0, 1, 2, 3, 4].slice(0, n - 1).map(sel).join('')}</div>` +
      `<div class="quick">${btn('All easy', 'ng-all', 'small', 'data-l="easy"')}${btn('All medium', 'ng-all', 'small', 'data-l="medium"')}${btn('All hard', 'ng-all', 'small', 'data-l="hard"')}</div></div>` +
      `<div class="field"><span>Island</span>` +
      check('shuffleTiles', 'Shuffle the hexes', '') + check('shuffleNumbers', 'Shuffle the number discs', '') + check('shufflePorts', 'Shuffle the ports', '') +
      check('fair', 'Keep the shuffle fair', 'No clumps of one terrain, no 6 beside an 8, no intersection above 12 pips, and every resource gets its share of good numbers.') + `</div>` +
      `<label class="field"><span>Points to win</span><select id="ng-target" data-bind="target">` +
      [10, 13, 16].map((n) => `<option value="${n}" ${s.target === n ? 'selected' : ''}>${n}${n === 13 ? ' (standard)' : n === 10 ? ' (shorter)' : ' (longer)'}</option>`).join('') + `</select></label>` +
      `</div><div class="ng-preview"><svg viewBox="${pv.vb}" class="preview-board${pv.big ? ' big' : ''}" role="img" aria-label="Preview of the island">${pv.html}</svg>` +
      `<div class="quick">${btn('Shuffle again', 'ng-reroll', 'small')}<span class="muted">This is the island you will play on.</span></div></div></div>`;
    const intro = m.first ? `<p class="intro">Settle the island, climb the city improvement tracks and keep knights active against the barbarian ship. First to ${s.target} victory points wins. Choose how many play, how tough the others are, and deal the island you like.</p>` : '';
    const online = U.canOnline() ? btn('Play online with friends', 'open-online') : '';
    return { title: m.first ? 'Welcome to Catan' : 'New game', body: intro + body, actions: btn(m.first ? 'How to play' : 'Cancel', m.first ? 'open-rules-first' : 'close-modal') + online + btn('Start game', 'ng-start', 'primary'), cls: 'wide' };
  }

  function reportModal(r) {
    const st = U.state;
    const rows = st.players.map((p) => {
      let out = '';
      if (r.razed.includes(p.id)) out = '<span class="tag bad">City pillaged</span>';
      else if (r.hero === p.id) out = '<span class="tag gold">victory point token +1</span>';
      else if (r.tied.includes(p.id)) out = '<span class="tag">Draws a progress card</span>';
      return `<tr><td>${U.pname(p.id)}</td><td class="num">${r.contrib[p.id]}</td><td>${out}</td></tr>`;
    }).join('');
    const body =
      `<div class="versus ${r.held ? 'held' : 'fell'}"><div><b>${r.strength}</b><span>barbarians' strength<br><small>one per city on the board</small></span></div>` +
      `<div class="vs">${r.held ? 'held by' : 'beats'}</div><div><b>${r.defense}</b><span>defenders' strength<br><small>active knights, all players</small></span></div></div>` +
      `<table class="score"><thead><tr><th>Player</th><th class="num">Active</th><th></th></tr></thead><tbody>${rows}</tbody></table>` +
      `<p>${r.held
        ? 'When the defenders are victorious, the player who contributed the most active knight strength receives a VP token worth 1 VP. A tie instead lets each of them draw a progress card.'
        : 'When the barbarians are victorious, whoever contributed the least active knight strength has a city pillaged (reduced to a settlement; its city wall is also removed). Cities with a metropolis cannot be pillaged.'}</p>` +
      `<p class="muted">The barbarians return home: every knight becomes inactive, and the ship goes back to the start of the barbarian track.${r.n === 1 ? ' The robber is now on the desert. From here on, a 7 lets you move it and steal a card.' : ''}</p>`;
    return { title: r.held ? 'Barbarians attack: the defenders are victorious' : 'Barbarians attack: the barbarians are victorious', body, actions: btn('Continue', 'report-ok', 'primary'), locked: true };
  }

  function overModal() {
    const st = U.state;
    const rows = st.players.slice().sort((a, b) => E.vp(st, b.id) - E.vp(st, a.id)).map((p) => {
      const v = E.vpBreakdown(st, p.id);
      return `<tr class="${p.id === st.winner ? 'win' : ''}"><td>${U.pname(p.id)}${p.bot ? ` <span class="muted">${p.bot}</span>` : ''}</td>` +
        [v.settlements, v.cities, v.halls, v.tokens, v.road, v.caravan, v.cards].map((n) => `<td class="num">${n || '·'}</td>`).join('') + `<td class="num total">${v.total}</td></tr>`;
    }).join('');
    const body =
      `<p>${st.winner === U.me ? 'The island is yours.' : esc(st.players[st.winner].name) + ' reached ' + st.target + ' points first.'} The game took ${st.turn} turns and ${st.raids} barbarian attack${st.raids === 1 ? '' : 's'}.</p>` +
      `<div class="tablewrap"><table class="score"><thead><tr><th>Player</th><th class="num">Settlements</th><th class="num">Cities</th><th class="num">Metropolises</th><th class="num">Tokens</th><th class="num">Route</th><th class="num">Merchant</th><th class="num">Cards</th><th class="num">Total</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    let actions = btn('Look at the board', 'close-over') + btn('New game', 'open-new', 'primary');
    let more = '';
    if (net.on && net.view) {
      // in a room the table belongs to everyone: the host deals again, anyone may leave
      const v = net.view, host = v.host === v.you;
      actions = btn('Look at the board', 'close-over') + btn('New game', 'open-new') + btn('Leave room', 'room-leave', host ? '' : 'primary') + (host ? btn('Back to lobby', 'room-rematch', 'primary') : '');
      more = `<p class="noteline">${host ? 'Back to lobby keeps everyone in the room for another game.' : esc(v.seats[v.host].name) + ' can take everyone back to the lobby for another game.'} New game leaves the room and starts a solo game.</p>`;
    }
    return { title: st.winner === U.me ? 'You win' : esc(st.players[st.winner].name) + ' wins', body: body + more, actions, locked: true, cls: 'wide' };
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
    const tabs = BH.Rules.TABS;
    const body = `<div class="tabs" role="tablist">` + tabs.map((t) => `<button role="tab" class="${m.tab === t.id ? 'on' : ''}" data-act="rules-tab" data-tab="${t.id}">${t.name}</button>`).join('') + `</div>` +
      `<div class="rules">${BH.Rules.html(m.tab)}</div>`;
    return { title: 'How to play', body, actions: btn('Close', 'close-modal', 'primary'), cls: 'wide tall' };
  }

  // ------------------------------------------------------------ render
  U.renderModal = function (d) {
    const st = U.state;
    const rootEl = $('#modal-root');
    const M = ui.modal;
    const Net = BH.Net;
    const gate = net.on && Net ? Net.gateModal() : null; // rejoining, or in the lobby: nothing else may show
    let m = null;
    if (M && M.type === 'confirm') m = confirmModal(M);
    else if (M && M.type === 'rules' && gate) m = rulesModal(M); // the rulebook may be read from the lobby
    else if (gate !== null) m = gate || null;
    else if (M && M.type === 'new') m = newModal(M);
    else if (M && M.type === 'online' && Net) m = Net.onlineModal(M);
    else if (ui.report) m = reportModal(ui.report);
    else if (st.phase === 'over' && !ui.overSeen) m = overModal();
    else if (M && M.type === 'rules') m = rulesModal(M);
    else if (M && M.type === 'room' && net.on && Net) m = Net.roomModal(M);
    else if (d.player === U.me && st.phase !== 'over') { m = decisionModal(d); if (m) { m.decision = true; m.locked = true; } }
    if (!m && M && gate === null) {
      if (M.type === 'trade') m = tradeModal();
      else if (M.type === 'card') m = cardModal(M);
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
          run: () => BH.Net.leave(() => ACT['open-new']()),
        });
        return;
      }
      ui.modal = { type: 'new', seed: Math.floor(Math.random() * 4294967296) };
      U.render();
    },
    'open-rules'() { ui.modal = { type: 'rules', tab: 'basics' }; U.render(); },
    'open-rules-first'() { readName(); ui.modal = { type: 'rules', tab: 'basics', back: ui.modal }; U.render(); },
    'rules-tab'(ds) { ui.modal.tab = ds.tab; U.render(); },
    'open-trade'() { ui.mode = null; ui.trade = newTrade(); ui.modal = { type: 'trade' }; U.render(); },
    'show-over'() { ui.overSeen = false; U.render(); },
    'close-over'() { ui.overSeen = true; U.render(); },
    'report-ok'() { ui.report = null; U.render(); U.schedule(); },

    // card picking
    'pick-add'(ds) { ui.pick[ds.k] = (ui.pick[ds.k] || 0) + 1; ui.keepScroll = true; U.render(); },
    'pick-del'(ds) { ui.pick[ds.k]--; if (ui.pick[ds.k] <= 0) delete ui.pick[ds.k]; ui.keepScroll = true; U.render(); },
    'submit-discard': () => U.act({ t: 'discard', cards: clean(ui.pick) }),
    'submit-give': () => U.act({ t: 'give', cards: clean(ui.pick) }),
    'submit-guild_dues': () => U.act({ t: 'audit_take', cards: clean(ui.pick) }),
    steal: (ds) => U.act({ t: 'steal', target: parseInt(ds.p, 10) }),
    'pick-res': (ds) => U.act({ t: 'pick', res: ds.k }),
    deck: (ds) => U.act({ t: 'choose_deck', deck: ds.deck }),
    'discard-card': (ds) => U.act({ t: 'discard_card', card: ds.card }),
    respond: (ds) => U.act({ t: 'respond', accept: ds.ok === '1' }),
    'espionage-take': (ds) => U.act({ t: 'espionage_take', card: ds.card }),
    'fair-give': (ds) => U.act({ t: 'fair_give', target: parseInt(ds.p, 10), res: ds.k }),
    'fair-done': () => U.act({ t: 'fair_done' }),
    'fair-return': (ds) => U.act({ t: 'fair_return', goods: ds.k }),

    // progress cards
    card(ds) { ui.modal = { type: 'card', card: ds.card }; U.render(); },
    'card-play': (ds) => U.startCard(ds.card),
    // (U.act redraws the table whether or not the move goes through)
    'choose-res'(ds) { const c = ui.modal.card; ui.modal = null; U.act({ t: 'play', card: c, res: ds.k }); },
    'choose-target'(ds) { const c = ui.modal.card; ui.modal = null; U.act({ t: 'play', card: c, target: parseInt(ds.p, 10) }); },
    'choose-track'(ds) { const c = ui.modal.card; ui.modal = null; U.act({ t: 'play', card: c, track: ds.track }); },
    'choose-die'(ds) { ui.modal[ds.which] = parseInt(ds.n, 10); U.render(); },
    'choose-dice'() { const m = ui.modal; ui.modal = null; U.act({ t: 'play', card: m.card, dice: [m.a, m.b] }); },

    // trading
    'trade-tab'(ds) { ui.trade.tab = ds.tab; U.render(); },
    'supply-give'(ds) { ui.trade.give = ds.k; if (ui.trade.get === ds.k) ui.trade.get = null; U.render(); },
    'supply-get'(ds) { ui.trade.get = ds.k; U.render(); },
    'supply-trade'() {
      const t = ui.trade;
      U.act({ t: 'supply_trade', give: t.give, get: t.get }).then((ok) => {
        const st = U.state;
        if (ok && t.give && st.players[U.me].hand[t.give] < E.tradeRatio(st, U.me, t.give)) { t.give = null; U.render(); }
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

    // new game
    'ng-color'(ds) { readName(); U.settings.color = ds.c; U.render(); },
    'ng-all'(ds) { readName(); U.settings.levels = [ds.l, ds.l, ds.l, ds.l, ds.l]; U.render(); },
    'ng-players'(ds) { readName(); U.settings.players = parseInt(ds.n, 10); U.render(); },
    'ng-reroll'() { readName(); ui.modal.seed = Math.floor(Math.random() * 4294967296); U.render(); },
    'ng-start'() { readName(); const seed = ui.modal.seed; ui.modal = null; U.newGame(seed); },
  });

  // Offers are answered in their own time: a bot at once, a person when they get to it. The
  // offer stays out until state.lastTrade moves on; then the answer is shown and the queue goes on.
  const newTrade = () => ({ tab: 'supply', give: null, get: null, og: {}, ow: {}, msgs: [], queue: null, offer: null, waiting: null, sending: null });
  function askNext() {
    const t = ui.trade, st = U.state;
    if (!t || t.waiting || !t.queue || !t.queue.length) { if (t) t.queue = null; return; }
    if (ui.busy) { setTimeout(() => { if (ui.trade === t) askNext(); }, 120); return; } // another request is still out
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
      const d = E.decision(st);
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
    // an answer that took its time, with the dialog closed, would otherwise go unnoticed
    if (!open && !t.sending) U.toast(st.players[w.to].name + (ok ? ' accepts your offer.' : ' declines your offer.'), ok ? 'good' : '');
    ui.keepScroll = true;
    if (ok) { t.og = {}; t.ow = {}; t.queue = null; }
    else if (open && t.queue && t.queue.length) Promise.resolve().then(() => { if (ui.trade === t) askNext(); });
    else t.queue = null;
  };

  function readName() {
    const el = $('#ng-name');
    if (el) U.settings.name = el.value.trim() || 'Player';
  }

  U.onBind = function (el) {
    const s = U.settings, k = el.dataset.bind;
    if (k === 'level') s.levels[parseInt(el.dataset.i, 10)] = el.value;
    else if (k === 'target') s.target = parseInt(el.value, 10);
    else s[k] = el.checked;
    readName();
    U.render();
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
