/* Catan — the physical bits of the table: dice tray, card decks, raid watch,
 * your hand of cards and the city improvement board with its cube markers. */
(function (root) {
  'use strict';
  const BH = root.BH;
  const E = BH.E, Art = BH.Art, U = BH.UI;
  const { ALL, LABEL, TRACKS, TRACK_IDS, CARDS } = BH;
  const ui = U.ui, esc = U.esc, icon = Art.icon;

  // ------------------------------------------------------------ dice
  const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const pipFace = (n) => {
    let s = '<svg viewBox="0 0 36 36" aria-hidden="true">';
    for (const i of PIPS[n]) s += `<circle cx="${9 + (i % 3) * 9}" cy="${9 + Math.floor(i / 3) * 9}" r="3.4" class="pip3"/>`;
    return s + '</svg>';
  };
  // cube rotation that brings face n to the front (faces: 1 front, 6 back, 2 top, 5 bottom, 3 right, 4 left)
  const TURN = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };
  // the event die: three ship icons and one city improvement icon for each track
  const EVENT_FACES = { 1: 'raid', 2: 'science', 3: 'raid', 4: 'trade', 5: 'politics', 6: 'raid' };
  const EVENT_SHOW = { raid: 1, science: 2, trade: 4, politics: 5 };

  function cube(cls, faces, show, label, spin) {
    const t = TURN[show];
    let s = `<div class="die-slot"><div class="die3d ${cls}" style="--rx:${t[0]}deg;--ry:${t[1]}deg;--spin:${spin}deg" role="img" aria-label="${esc(label)}">`;
    for (let f = 1; f <= 6; f++) s += `<div class="face f${f}">${faces[f]}</div>`;
    return s + `</div><span class="die-shadow"></span></div>`;
  }

  U.trayHTML = function () {
    const st = U.state;
    const d = st.dice;
    const rolling = !!(ui.rollAnim && d);
    ui.rollAnim = false;
    const a = d ? d.a : 6, b = d ? d.b : 6, ev = d ? d.ev : 'raid';
    const numFaces = {};
    for (let f = 1; f <= 6; f++) numFaces[f] = pipFace(f);
    const evFaces = {};
    for (let f = 1; f <= 6; f++) {
      const e = EVENT_FACES[f];
      evFaces[f] = `<span class="evface ev-${e}">${icon(e === 'raid' ? 'sail' : e)}</span>`;
    }
    const evName = ev === 'raid' ? 'ship icon' : TRACKS[ev].name + ' icon';
    let cap;
    if (!d) cap = 'The dice are waiting for the first roll. Red and yellow add up for production; the red die also decides who draws progress cards.';
    else {
      const sum = a + b;
      cap = `<b>Red ${a} + yellow ${b} = ${sum}.</b> `;
      if (sum === 7) cap += 'A seven: nothing is produced and big hands are halved. ';
      if (ev === 'raid') cap += 'Ship icon: the barbarian ship moves one space closer.';
      else cap += `${TRACKS[ev].name} icon with red ${a}: anyone at ${TRACKS[ev].name} level ${Math.max(1, a - 1)} or higher draws a progress card.`;
    }
    const decks = TRACK_IDS.map((t) =>
      `<div class="deck d-${t}" title="${TRACKS[t].name} deck: ${st.decks[t].length} cards left"><span class="deck-back">${icon(t)}</span><b>${st.decks[t].length}</b><small>${TRACKS[t].name}</small></div>`).join('');
    const bank = ALL.map((k) => `<span class="bk r-${k}${st.supply[k] ? '' : ' out'}" title="${LABEL[k]} left in the supply: ${st.supply[k]}">${icon(k, 'sm')}${st.supply[k]}</span>`).join('');
    return (
      `<div class="panel-head"><h2>Dice tray</h2><span class="muted">${d ? esc(st.players[st.cur].name) + ' rolled' : 'no roll yet'}</span></div>` +
      `<div class="felt${rolling ? ' rolling' : ''}${d ? '' : ' idle'}">` +
      cube('red', numFaces, a, 'Red die: ' + a, 0) + cube('yellow', numFaces, b, 'Yellow die: ' + b, 40) + cube('event', evFaces, EVENT_SHOW[ev], 'Event die: ' + evName, 80) +
      `<span class="tray-sum${d && a + b === 7 ? ' seven' : ''}" title="Red plus yellow">${d ? a + b : ''}</span></div>` +
      `<p class="tray-cap">${cap}</p>` +
      `<div class="decks" aria-label="Progress card decks">${decks}</div>` +
      `<div class="supply" aria-label="Cards left in the supply">${bank}</div>`
    );
  };

  // ------------------------------------------------------------ raid watch
  U.watchHTML = function () {
    const st = U.state, me = U.me;
    const fc = E.raidForecast(st);
    const left = BH.FLEET_STEPS - st.fleet;
    const holds = fc.defense >= fc.strength;
    let warn = '';
    if (st.phase !== 'setup') {
      const mineCities = st.buildings.some((b) => b && b.p === me && b.type === 'city' && !b.hall);
      const sackable = st.players.filter((p) => st.buildings.some((b) => b && b.p === p.id && b.type === 'city' && !b.hall));
      const min = sackable.length ? Math.min.apply(null, sackable.map((p) => fc.contrib[p.id])) : 0;
      if (!holds && mineCities && fc.contrib[me] === min) warn = `<p class="warnline">If the barbarians attacked now you would lose a city: you contributed the least active knight strength.</p>`;
      else if (!holds) warn = `<p class="noteline">The barbarians would be victorious, but another player contributed less than you.</p>`;
      else {
        const max = Math.max.apply(null, fc.contrib);
        const top = fc.contrib.filter((c) => c === max).length;
        if (max > 0 && fc.contrib[me] === max) warn = `<p class="goodline">${top === 1 ? 'You would take a VP token (1 victory point).' : 'You would tie and draw a progress card.'}</p>`;
        else warn = `<p class="noteline">The defenders would be victorious.</p>`;
      }
    }
    const chips = st.players.map((p) => `<span class="gchip" style="--pc:${Art.COLORS[p.color].fill}" title="${esc(p.name)}: ${fc.contrib[p.id]} strength active">${fc.contrib[p.id]}</span>`).join('');
    let hist = '';
    const rolls = st.rolls || [];
    const total = rolls.reduce((a, b) => a + (b || 0), 0);
    if (total > 0) {
      const max = Math.max.apply(null, rolls.slice(2));
      let bars = '';
      for (let n = 2; n <= 12; n++) {
        const c = rolls[n] || 0;
        bars += `<div class="hbar${st.dice && st.dice.a + st.dice.b === n ? ' now' : ''}" title="${n} rolled ${c} time${c === 1 ? '' : 's'}; expected ${(total * (6 - Math.abs(7 - n)) / 36).toFixed(1)}">` +
          `<span class="hcount">${c || ''}</span><span class="hfill" style="height:${Math.round((c / max) * 30)}px"></span><span class="hnum">${n}</span></div>`;
      }
      hist = `<div class="hist" role="img" aria-label="How often each total has been rolled this game">${bars}</div><p class="tnote">${total} rolls so far. Hover a bar to compare with the odds.</p>`;
    }
    return (
      `<div class="panel-head"><h2>Barbarians</h2><span class="muted">${left} space${left === 1 ? '' : 's'} left on the track · about ${left * 2} rolls</span></div>` +
      `<div class="forecast"><span class="tok raid${holds ? '' : ' bad'}" title="Barbarians' strength: one per city on the board, including metropolises"><b>${fc.strength}</b><small>barbarians</small></span>` +
      `<span class="fc-vs">against</span><span class="tok knight" title="Defenders' strength: total of every active knight"><b>${fc.defense}</b><small>defenders</small></span><span class="gchips${st.players.length > 4 ? ' many' : ''}">${chips}</span></div>` +
      warn + hist
    );
  };

  // ------------------------------------------------------------ your hand
  U.handHTML = function () {
    const st = U.state, me = U.me;
    const h = st.players[me].hand;
    const card = (k) => `<div class="chip r-${k}${h[k] ? '' : ' zero'}${h[k] > 1 ? ' s2' : ''}${h[k] > 3 ? ' s3' : ''}" title="${LABEL[k]}: ${h[k]}">${icon(k)}<b>${h[k]}</b><span>${LABEL[k]}</span></div>`;
    const n = E.handSize(st, me), lim = E.discardLimit(st, me);
    return (
      `<div class="panel-head"><h2>Your hand</h2><span class="muted${n > lim ? ' over' : ''}" title="On a roll of 7, anyone holding more than their limit discards half">${n} card${n === 1 ? '' : 's'} · safe up to ${lim}</span></div>` +
      `<div class="hand-chips">${ALL.map(card).join('')}</div>`
    );
  };

  U.cardsHTML = function (d) {
    const st = U.state, me = U.me;
    const pl = st.players[me];
    let s = `<div class="panel-head"><h2>Progress cards</h2><span class="muted">${pl.cards.length} of ${BH.LIMITS.cards}</span></div>`;
    if (!pl.cards.length) return s + `<p class="empty">None yet. Move up a city improvement track, then hope its icon comes up on the event die.</p>`;
    s += `<div class="gcards">`;
    pl.cards.forEach((c) => {
      const C = CARDS[c];
      const playable = d.player === me && E.playOptions(st, me, c).length > 0;
      s += `<button class="gcard d-${C.deck}${playable ? ' playable' : ''}" data-act="card" data-card="${c}" title="${esc(C.text)}">` +
        `<span class="gc-band">${icon(C.deck, 'sm')}${TRACKS[C.deck].name}</span><strong>${esc(C.name)}</strong><small>${esc(C.text)}</small></button>`;
    });
    return s + `</div>`;
  };

  // ------------------------------------------------------------ city improvement board
  const PERK = { science: 'Aqueduct', trade: 'Merchant Guild', politics: 'Fortress' };
  U.guildBoardHTML = function (d) {
    const st = U.state, me = U.me;
    const pl = st.players[me];
    const myMain = d.type === 'main' && d.player === me;
    const myCol = Art.COLORS[pl.color];
    const many = st.players.length > 4 ? ' many' : '';
    const cubeEl = `<span class="gb-cube" style="--pc:${myCol.fill};--pd:${myCol.dark}" title="Your marker"></span>`;
    const pegs = (t, n) => st.players.filter((q) => q.id !== me && q.tracks[t] === n)
      .map((q) => `<i class="gb-peg" style="--pc:${Art.COLORS[q.color].fill}" title="${esc(q.name)} is at ${TRACKS[t].name} level ${n}"></i>`).join('');
    let rows = '';
    for (const t of TRACK_IDS) {
      const T = TRACKS[t];
      const lvl = pl.tracks[t];
      const info = E.improveInfo(st, me, t, 0);
      const hall = st.halls[t];
      let hallTxt;
      if (!hall) hallTxt = 'Metropolis unclaimed';
      else if (hall.p === me) hallTxt = pl.tracks[t] >= 5 ? 'Metropolis: yours for good' : 'Metropolis: yours for now';
      else hallTxt = 'Metropolis: ' + esc(st.players[hall.p].name) + (st.players[hall.p].tracks[t] >= 5 ? ' for good' : '');
      let cells = '';
      for (let n = 1; n <= 5; n++) {
        const cost = {};
        cost[T.goods] = n;
        const range = n >= 5 ? '1–6' : '1–' + (n + 1);
        const extra = n === 3
          ? `<span class="gb-tag" title="${esc(T.perk)}">${PERK[t]}</span>`
          : n >= 4 ? `<span class="gb-tag hall" title="${n === 4 ? 'First to reach level 4 raises the Metropolis: 2 points and a city that cannot be pillaged' : 'Reaching level 5 first seizes the Metropolis and keeps it for good'}">${icon('star', 'sm')}Metropolis</span>` : '';
        const inner =
          `<span class="gb-lv">${n}</span><span class="gb-name">${esc(T.levels[n - 1])}</span>` +
          `<span class="gb-cost">${U.costHTML(cost)}</span>` +
          `<span class="gb-draw" title="When the ${T.name} icon is rolled, this level draws a progress card if the red die shows ${range}"><i class="mini-die"></i>${range}</span>${extra}` +
          `<span class="gb-pegs${many}">${pegs(t, n)}</span>${n === lvl ? cubeEl : ''}`;
        if (n === lvl + 1) {
          const can = myMain && info.ok;
          const why = !myMain ? (st.paired ? 'You can build city improvements during your own turn, after rolling, or in your part as player 2.' : 'You can build city improvements during your own turn, after rolling.') : info.reason;
          cells += `<button class="gb-cell next${can ? ' can' : ''}" data-act="improve" data-track="${t}" aria-label="Build ${esc(T.levels[n - 1])}, ${T.name} level ${n}" ${can ? '' : `aria-disabled="true" data-why="${esc(T.levels[n - 1]) + ': ' + esc(why.charAt(0).toLowerCase() + why.slice(1))}"`}>${inner}</button>`;
        } else {
          cells += `<div class="gb-cell${n <= lvl ? ' done' : ''}">${inner}</div>`;
        }
      }
      rows += `<div class="gb-row t-${t}"><div class="gb-head">${icon(t)}<strong>${T.name}</strong><small>${hallTxt}</small>` +
        `<span class="gb-pegs${many}">${pegs(t, 0)}</span>${lvl === 0 ? cubeEl : ''}</div>${cells}</div>`;
    }
    return (
      `<div class="gb-title"><h2>City improvement board</h2><span>Pay the commodities shown to move your cube one space along a track. Small pegs mark the other players.</span></div>` +
      `<div class="gb-scroll"><div class="gb">${rows}</div></div>`
    );
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
