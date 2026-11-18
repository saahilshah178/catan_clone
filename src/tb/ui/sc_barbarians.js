/* Traders & Barbarians — table plug-in for the "Barbarian Attack" scenario (TB.UI.scenarios.barbarians).
 *
 * What it adds to the table (see the plug-in API in the header of app.js):
 * - the board: barbarians standing in a group on the seaward side of each coastal hex (0-3, with a count
 *   badge), conquered hexes shaded with a "Conquered" ribbon, conquered buildings tipped over and greyed;
 *   during your knight moves the knights that may still move, the ones that must leave the castle, the chosen
 *   knight and every side it can reach with its distance (4 and 5 cost 1 wheat);
 * - every scenario decision on the board: Knighthood (empty castle sides), Swift Knight (free sides), Capture
 *   (coastal hexes with barbarians), Treason (two moves, from -> to, from the supply when the coast is empty),
 *   end-of-turn knight moves (click a knight, then a side; Done), the Catan-for-Two token action "move a
 *   barbarian" and the neutral knight;
 * - a "show" card over the board that replays the moments that matter step by step: each barbarian attack
 *   after a build (three rolls with their dice, the landings and conquests), the development card just bought
 *   (with its art), and each battle at the end of a turn (victories, prisoners, the loss die with its castle
 *   colour, fallen knights and their gold);
 * - the Knights panel: knights in the supply and on the board, prisoners and their points, gold, a coast watch
 *   (barbarians and knights on every coastal hex, clockwise from the castle, and which battles would be won)
 *   and the last battle report;
 * - a dialog for the 7's steal (any player of your choice) that says why.
 * CSS classes are prefixed tbb- and injected below, so no shared stylesheet has to change. */
(function (root) {
  'use strict';
  const TB = root.TB;
  if (!TB || !TB.UI || !TB.Art) return;
  const U = TB.UI, Art = TB.Art;
  const E = () => TB.E;
  const M = () => TB.SC && TB.SC.barbarians;
  const ui = U.ui;
  const esc = U.esc, plural = U.plural, btn = U.btn, icon = Art.icon;
  const doc = root.document;

  // ------------------------------------------------------------ small helpers
  const LOSS = { 0: { colour: 'brown', fill: '#8a5a2b', ks: [0, 3] }, 1: { colour: 'purple', fill: '#7b3fa0', ks: [4, 1] }, 2: { colour: 'green', fill: '#2e8b3e', ks: [5, 2] } };
  const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
  function dieSVG(n, size, kind) {
    return `<svg class="tbb-die ${kind || 'white'}" viewBox="-12 -12 24 24" width="${size}" height="${size}" role="img" aria-label="die showing ${n}">` +
      `<rect x="-11" y="-11" width="22" height="22" rx="5" class="tbb-die-face"/>` +
      (PIPS[n] || []).map(([x, y]) => `<circle cx="${x * 5.6}" cy="${y * 5.6}" r="2.3" class="tbb-die-pip"/>`).join('') + `</svg>`;
  }
  U.tbDieSVG = U.tbDieSVG || dieSVG;
  // a little hexagon with the two sides of one orientation drawn in their castle colour
  function lossHex(orient, size) {
    const L = LOSS[orient];
    const pt = (k) => { const a = ((60 * k - 30) * Math.PI) / 180; return [Math.cos(a) * 10, Math.sin(a) * 10]; };
    let s = `<svg class="tbb-losshex" viewBox="-13 -13 26 26" width="${size}" height="${size}" aria-hidden="true"><polygon points="${[0, 1, 2, 3, 4, 5].map((k) => pt(k).map((x) => x.toFixed(1)).join(',')).join(' ')}" fill="#cfe3a0" stroke="#5a4426" stroke-width="1.2"/>`;
    for (const k of L.ks) { const a = pt(k), b = pt((k + 1) % 6); s += `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="${L.fill}" stroke-width="3.6" stroke-linecap="round"/>`; }
    return s + `<rect x="-3.5" y="-3" width="7" height="6" fill="#a8733d" stroke="#3a2210" stroke-width=".8"/></svg>`;
  }
  const mini = (inner, box, px) => Art.standalone(inner, box, px, px);
  const knightIcon = (p, px) => mini(`<g transform="translate(1 -4)">${Art.knight(U.colorOf(p))}</g>`, 19, px || 24);
  const barbIcon = (px) => mini(Art.barbarian(), 17, px || 22);
  const prisonerIcon = (px) => mini(Art.prisoner(), 15, px || 22);
  const hexName = (h) => { const st = U.state, hx = st.hexes[h]; const t = TB.TERRAIN[hx.terrain]; return (t ? t.name : hx.terrain) + (hx.num ? ' ' + hx.num : ''); };
  const dp = (p) => (p >= U.state.players.length ? `<b class="pn" style="--pc:${U.colorOf(p).fill}">the neutral knight</b>` : U.pname(p));
  const knightsOf = (st, o) => Object.keys(st.knights || {}).map(Number).filter((e) => st.knights[e] === o);
  const isCastle = (st, e) => st.layout.castleEdges.some((c) => c.edges.includes(e));
  const owner = (st, d) => (d.neutral ? st.players.length : d.player);
  const movedList = (st) => (st.flags && st.flags.sc && st.flags.sc.moved) || [];
  const wheatOk = (st, p) => (st.players[p].hand.wheat || 0) > 0;

  // the side state of this plug-in: the chosen knight, the chosen "from" hex, a highlighted hex
  const S = (ui.tbb = ui.tbb || { sel: null, from: null, hl: null, key: '' });
  function syncKey(st, d) {
    const key = d.type + ':' + d.player + ':' + (d.left != null ? d.left : '') + ':' + (d.neutral ? 1 : 0);
    if (S.key !== key) { S.key = key; S.sel = null; S.from = null; }
  }

  // what a knight can do this turn: [{to, dist, wheat}]
  function destsOf(st, d, e) {
    const m = M();
    if (movedList(st).includes(e)) return [];
    const max = wheatOk(st, d.player) ? TB.KNIGHT_MOVE_WHEAT : TB.KNIGHT_MOVE;
    return U.safe(() => m.knightDests(st, e, max), []).map((x) => ({ to: x.to, dist: x.dist, wheat: x.dist > TB.KNIGHT_MOVE }));
  }
  function movable(st, d) { return knightsOf(st, owner(st, d)).filter((e) => destsOf(st, d, e).length); }
  function mustMove(st, d) { return movable(st, d).filter((e) => isCastle(st, e)); }

  // ------------------------------------------------------------ the show card over the board
  const show = { q: [], cur: null, timer: null, seq: -1, game: null, flash: {} };
  function showEl() {
    if (!doc) return null;
    let el = doc.getElementById('tbb-show');
    if (!el) {
      const wrap = doc.getElementById('board-wrap');
      if (!wrap) return null;
      el = doc.createElement('div');
      el.id = 'tbb-show';
      el.className = 'tbx-show tbb-show';
      el.setAttribute('aria-live', 'polite');
      wrap.appendChild(el);
    }
    return el;
  }
  function drawShow() {
    const el = showEl();
    if (!el) return;
    const c = show.cur;
    el.hidden = !c;
    el.innerHTML = c ? `<div class="tbx-card ${c.cls || ''}" data-act="tbb-show-x"><button class="tbx-x" data-act="tbb-show-x" aria-label="Close">×</button>${c.html}</div>` : '';
    show.flash = (c && c.hexes) || {};
  }
  function nextShow(redraw) {
    clearTimeout(show.timer);
    show.cur = show.q.shift() || null;
    drawShow();
    if (show.cur) show.timer = setTimeout(() => nextShow(true), show.cur.ms || 5600);
    if (redraw && U.state && U.state.scenario === 'barbarians') U.safe(() => U.renderBoard(E().decision(U.state)), null);
  }
  function pushShow(item, now) {
    if (now) { show.q = [item]; nextShow(false); return; }
    show.q.push(item);
    if (show.q.length > 3) show.q.splice(0, show.q.length - 3);
    if (!show.cur) nextShow(false);
  }
  U.tbbShow = show;

  function attackHTML(group, st) {
    const lead = group.by ? esc(group.by.text.replace(/\.$/, '')) : 'A building goes up';
    const rows = group.rolls.map((r, i) => {
      const cq = group.conquered.includes(r.hex);
      const n = st.hexes[r.hex] ? st.hexes[r.hex].barbarians || 0 : 0;
      const res = !r.placed ? 'already conquered' : cq ? '<b class="tbb-bad">+1 barbarian: conquered!</b>' : '+1 barbarian (' + Math.min(n, 3) + ' of 3)';
      return `<li style="animation-delay:${(i * 0.7).toFixed(1)}s">${dieSVG(r.a, 22, 'barb')}${dieSVG(r.b, 22, 'barb')}<b class="tbb-sum">${r.a + r.b}</b><span>${esc(hexName(r.hex))}: ${res}</span></li>`;
    }).join('');
    const none = group.rolls.length ? '' : `<li>${esc(group.note || 'No barbarian lands.')}</li>`;
    return `<div class="tbx-head">${barbIcon(30)}<div><strong>Barbarian attack</strong><span>${lead}: the barbarians roll 3 times with their own dice (black: not the production roll).</span></div></div><ol class="tbb-rolls">${rows}${none}</ol>`;
  }
  function battleRows(st, b) {
    const per = {};
    for (const x of b.prisoners) per[x.p] = (per[x.p] || 0) + x.n;
    const L = LOSS[b.orient] || LOSS[0];
    const lost = {};
    for (const x of b.losses) lost[x.p] = (lost[x.p] || 0) + 1;
    const prs = Object.keys(per).map((p) => dp(+p) + ' ' + prisonerIcon(16) + '×' + per[p]).join(', ');
    const gold = b.gold.filter((g) => !g.loss).map((g) => U.pname(g.p) + ' +' + g.gold + ' gold').join(', ');
    const loss = Object.keys(lost).length ? Object.keys(lost).map((p) => U.pname(+p) + ' loses ' + plural(lost[p], 'knight') + ' (+' + lost[p] * TB.KNIGHT_LOSS_GOLD + ' gold)').join(', ') : 'no knight stands on those sides: no losses';
    return `<div class="tbb-battle"><p class="tbb-bt"><b>${esc(hexName(b.hex))}</b>: ${plural(b.knights, 'knight')} beat ${plural(b.n, 'barbarian')}${b.liberated ? ' and free the hex' : ''}.</p>` +
      `<p>Prisoners: ${prs || 'none'}${gold ? '; ' + gold + ' (no prisoner left)' : ''}.</p>` +
      (b.ties.length ? `<p class="muted small">${b.ties.map(esc).join(' ')}</p>` : '') +
      (b.die ? `<p class="tbb-loss">${dieSVG(b.die, 20)} ${lossHex(b.orient, 22)}<span>Loss die <b>${b.die}</b>: the <b style="color:${L.fill}">${L.colour}</b> sides. ${loss}.</span></p>` : '') + `</div>`;
  }
  function battleHTML(st, list) {
    const who = list.some((b) => b.prisoners.some((x) => x.p === U.me)) ? U.me : (list[0].prisoners[0] || { p: st.cur }).p;
    return `<div class="tbx-head">${knightIcon(who, 30)}<div><strong>${list.length > 1 ? list.length + ' battles on the coast' : 'Battle on the coast'}</strong><span>The knights drive off the barbarians, clockwise from the castle.</span></div></div>` +
      list.map((b) => battleRows(st, b)).join('');
  }
  function devHTML(en) {
    const C = U.safe(() => E().devDef(U.state, en.card), null) || { name: en.card, text: '' };
    const who = en.p === U.me ? 'You draw' : esc(U.nameOf(en.p)) + ' draws';
    return `<div class="tbb-reveal"><div class="tbb-cardart">${Art.devArt(en.card, 132, 88)}<b>${esc(C.name)}</b></div><div><strong>${who} ${esc(C.name)}</strong><p>${esc(C.text || '')}</p>` +
      `<p class="muted small">${en.bought ? 'Bought and played at once.' : 'Drawn again for free and played.'}</p></div></div>`;
  }

  // how many prisoners a 'prisoners' log entry hands out (read from its text: its own n field is the log's sequence number)
  const prisonerCount = (en) => { const m = /takes (\d+) prisoner/.exec(en.text || ''); return m ? +m[1] : 1; };
  /* Read the log since the last look: attacks after a build, dev cards bought, battles at the end of a turn. */
  function parseBattles(st, entries) {
    const out = [];
    let b = null;
    const T = U.topo();
    for (const en of entries) {
      if (en.kind === 'expel') {
        b = { hex: en.hex, n: en.prisoners, knights: (en.knights || []).length, edges: en.knights || [], prisoners: [], ties: [], gold: [], losses: [], die: 0, orient: 0, liberated: false, turn: en.turn };
        out.push(b);
        continue;
      }
      if (!b) continue;
      if (en.kind === 'prisoners') b.prisoners.push({ p: en.p, n: prisonerCount(en) });
      else if (en.kind === 'info' && /Tie-break/.test(en.text)) b.ties.push(en.text);
      else if (en.kind === 'gain' && en.gold) b.gold.push({ p: en.p, gold: en.gold, loss: /fallen/.test(en.text) });
      else if (en.kind === 'liberate') b.liberated = true;
      else if (en.kind === 'loss_roll') { b.die = en.die; b.orient = en.orient; }
      else if (en.kind === 'knight_loss') b.losses.push({ p: en.p, e: en.e });
      else b = null;
    }
    void T;
    return out;
  }
  /* The log entries added since the last look. Entries are found by their sequence number `n`; in saves from
   * before the log kept n safe, a 'prisoners' entry's own count overwrote it, so those are judged by the entry
   * before them. */
  function freshEntries(show, st) {
    const log = st.log || [];
    const seqNow = st.seq || 0;
    const game = String(st.artSeed) + '|' + st.players.map((p) => p.name).join(',');
    if (show.game !== game || seqNow < show.seq) { show.game = game; show.seq = seqNow; return []; } // a new or reloaded game: nothing to replay
    if (seqNow === show.seq) return [];
    const isNew = (i) => { while (i >= 0 && log[i].kind === 'prisoners') i--; return i >= 0 && log[i].n >= show.seq; };
    let from = log.length;
    while (from > 0 && isNew(from - 1)) from--;
    show.seq = seqNow;
    return log.slice(from);
  }
  function scan(st) {
    if (!st || st !== U.state || st.scenario !== 'barbarians') return;
    const log = st.log || [];
    const fresh = freshEntries(show, st);
    if (!fresh.length) return;
    const from = log.length - fresh.length;
    let group = null;
    const flush = () => {
      if (!group) return;
      const hexes = {};
      for (const r of group.rolls) hexes[r.hex] = 1;
      pushShow({ html: attackHTML(group, st), hexes, cls: 'attack', ms: 2400 + group.rolls.length * 900 }, !!(group.by && group.by.p === U.me));
      for (const h of group.conquered) if (h != null) U.toast('The barbarians conquer the ' + hexName(h) + '!', 'warn');
      group = null;
    };
    fresh.forEach((en, i) => {
      if (en.kind === 'attack' || en.kind === 'conquer' || (en.kind === 'info' && /no barbarians left in the supply/.test(en.text))) {
        if (!group) {
          let by = null;
          for (let j = from + i - 1; j >= 0 && j >= from + i - 3; j--) if (log[j] && (log[j].kind === 'build' || log[j].kind === 'attack_for')) { by = log[j]; break; }
          group = { by, rolls: [], conquered: [], note: '' };
        }
        if (en.kind === 'attack') group.rolls.push({ hex: en.hex, a: en.dice.a, b: en.dice.b, placed: en.placed });
        else if (en.kind === 'conquer') group.conquered.push(en.hex);
        else group.note = en.text;
        return;
      }
      flush();
      if (en.kind === 'dev' && en.card && TB.DEV[en.card] && ['capture', 'knighthood', 'swift_knight', 'treason'].includes(en.card)) {
        if (en.p === U.me) pushShow({ html: devHTML(en), cls: 'dev', ms: 4200 }, true);
        else U.toast(U.nameOf(en.p) + ' draws ' + (TB.DEV[en.card].name || en.card) + '.', '');
      }
      if (en.kind === 'barbarian' && en.p !== U.me && en.to === -1) U.toast(U.nameOf(en.p) + ' captures a barbarian on the ' + hexName(en.from) + '.', '');
      if (en.kind === 'knight_loss' && en.p === U.me) U.toast('You lose a knight and take ' + TB.KNIGHT_LOSS_GOLD + ' gold.', 'warn');
      if (en.kind === 'prisoners' && en.p === U.me) U.toast('You take ' + plural(prisonerCount(en), 'prisoner') + '.', 'good');
    });
    flush();
    const battles = parseBattles(st, fresh);
    if (battles.length) {
      const hexes = {};
      for (const b of battles) hexes[b.hex] = 1;
      const mineToo = battles.some((b) => b.edges.some((e) => st.knights[e] === U.me) || b.prisoners.some((x) => x.p === U.me) || b.losses.some((x) => x.p === U.me) || b.gold.some((x) => x.p === U.me));
      pushShow({ html: battleHTML(st, battles), hexes, cls: 'battle', ms: 4000 + battles.length * 2200 }, mineToo);
    }
  }
  // the latest turn's battles, read back from the log, for the panel
  function lastBattles(st) {
    const log = st.log || [];
    let i = log.length - 1;
    while (i >= 0 && log[i].kind !== 'expel') i--;
    if (i < 0) return null;
    const turn = log[i].turn;
    let j = i;
    while (j > 0 && log[j - 1].turn === turn) j--;
    return { turn, list: parseBattles(st, log.slice(j, Math.min(log.length, i + 40))) };
  }

  // ------------------------------------------------------------ board layers
  function seaward(ctx, st, h) {
    const T = ctx.T, hx = T.hexes[h];
    let x = 0, y = 0;
    for (const a of hx.adj) if (st.hexes[a] && st.hexes[a].terrain === 'sea') { x += T.hexes[a].x - hx.x; y += T.hexes[a].y - hx.y; }
    const l = Math.hypot(x, y) || 1;
    return l < 1e-6 ? [0, -1] : [x / l, y / l];
  }
  function layers(ctx, st) {
    scan(st);
    const f = ctx.f, S0 = ctx.S, PK = ctx.PK;
    let marks = '', edges = '', pieces = '', top = '';
    const d = E().decision(st);
    const mine = d.player === U.me && st.phase !== 'over';
    // conquered hexes and barbarians
    st.hexes.forEach((hs, h) => {
      const n = hs.barbarians || 0;
      if (!n && !hs.conquered) return;
      const [ux, uy] = seaward(ctx, st, h);
      const cx = +ctx.hx(h), cy = +ctx.hy(h);
      if (hs.conquered) {
        const rx = cx - ux * 33, ry = cy - uy * 33;
        marks += `<g class="tbb-conq" transform="translate(${ctx.hx(h)},${ctx.hy(h)})"><title>Conquered by the barbarians: no production, nothing may be built on its corners or sides</title><polygon points="${Art.hexPoints(S0 - 4)}" class="tbb-conq-hex"/></g>` +
          `<g class="tbb-ribbon" transform="translate(${f(rx)},${f(ry)})"><rect x="-37" y="-9" width="74" height="17" rx="3"/><text y="4" text-anchor="middle">CONQUERED</text></g>`;
      }
      const shown = Math.min(n, 3);
      const bx = cx + ux * 29, by = cy + uy * 29;
      const px = -uy, py = ux;
      for (let i = 0; i < shown; i++) {
        const o = (i - (shown - 1) / 2) * 19;
        const back = Math.abs(i - (shown - 1) / 2) > 0.6 ? 4 : 0;
        marks += `<g class="tbb-barb" transform="translate(${f(bx + px * o + ux * back)},${f(by + py * o + uy * back)}) scale(${f(PK * 0.9)})"><title>${plural(n, 'barbarian')} on this coastal hex${hs.conquered ? ' (conquered)' : ''}</title>${Art.barbarian()}</g>`;
      }
      const kx = bx + px * ((shown - 1) / 2 * 19 + 15) + ux * 14, ky = by + py * ((shown - 1) / 2 * 19 + 15) + uy * 14;
      pieces += `<g class="tbb-count${hs.conquered ? ' full' : ''}" transform="translate(${f(kx)},${f(ky)})"><title>${n} of 3 barbarians: at 3 the hex is conquered</title><rect x="-12" y="-8" width="24" height="16" rx="8"/><text y="4" text-anchor="middle">${n}/3</text></g>`;
    });
    // flashes from the show card, and a highlighted coast row
    for (const h in show.flash) marks += `<polygon transform="translate(${ctx.hx(h)},${ctx.hy(h)})" points="${Art.hexPoints(S0 - 6)}" class="tbb-flash"/>`;
    if (S.hl != null && st.hexes[S.hl]) marks += `<polygon transform="translate(${ctx.hx(S.hl)},${ctx.hy(S.hl)})" points="${Art.hexPoints(S0 - 6)}" class="tbb-hl"/>`;
    // knight moves: who may move, who must, who did, where the chosen one can go
    if (mine && d.type === 'knights') {
      syncKey(st, d);
      const mv = movable(st, d), must = mustMove(st, d), done = movedList(st);
      const o = owner(st, d);
      for (const e of knightsOf(st, o)) {
        const x = +ctx.ex(e), y = +ctx.ey(e);
        if (mv.includes(e) && e !== S.sel) edges += `<ellipse cx="${f(x)}" cy="${f(y + 6)}" rx="20" ry="15" class="tbb-can${must.includes(e) ? ' must' : ''}"/>`;
        if (done.includes(e)) top += `<g class="tbb-badge done" transform="translate(${f(x + 13)},${f(y - 20)})"><title>Moved this turn</title><circle r="7"/><path d="M-3 0L-1 2.5L3.5 -2.5"/></g>`;
        else if (must.includes(e)) top += `<g class="tbb-badge must" transform="translate(${f(x + 13)},${f(y - 20)})"><title>On a castle side: this knight must move</title><circle r="8"/><text y="4" text-anchor="middle">!</text></g>`;
        else if (!mv.includes(e)) top += `<g class="tbb-badge stuck" transform="translate(${f(x + 13)},${f(y - 20)})"><title>Nowhere to go</title><circle r="6"/></g>`;
      }
      if (S.sel != null && mv.includes(S.sel)) {
        top += `<circle cx="${ctx.ex(S.sel)}" cy="${ctx.ey(S.sel)}" r="21" class="tbb-selring"/>`;
        for (const x of destsOf(st, d, S.sel)) {
          const ex = +ctx.ex(x.to), ey = +ctx.ey(x.to);
          // a small numbered dot on each side it can reach (gold: costs 1 wheat), light enough to read the board through
          top += `<g class="tbb-dist${x.wheat ? ' wheat' : ''}" transform="translate(${f(ex)},${f(ey)})"><circle r="6.2"/><text y="2.9" text-anchor="middle">${x.dist}</text></g>`;
        }
      }
    }
    // the treason or token move: the chosen source
    if (mine && (d.type === 'treason' || d.type === 'token_barbarian') && S.from != null && S.from >= 0) {
      marks += `<polygon transform="translate(${ctx.hx(S.from)},${ctx.hy(S.from)})" points="${Art.hexPoints(S0 - 6)}" class="tbb-from"/>`;
    }
    return { marks, edges, pieces, top, hide: ['barbarians'] };
  }

  // ------------------------------------------------------------ board targets
  function targets(st, d, me) {
    const m = M();
    if (!m || d.player !== me) return null;
    const t = { verts: {}, edges: {}, hexes: {} };
    syncKey(st, d);
    switch (d.type) {
      case 'place_knight': {
        const spots = U.safe(() => m.knightSpots(st, d.kind), []);
        const castleCol = {};
        for (const c of st.layout.castleEdges) for (const e of c.edges) castleCol[e] = c.colour;
        for (const e of spots) t.edges[e] = { kind: 'tbb-k', label: (d.neutral ? 'Place the neutral knight here' : 'Place your knight here') + (castleCol[e] ? ' (castle side, ' + castleCol[e] + ')' : ''), color: d.neutral ? U.colorOf(st.players.length) : U.colorOf(me), ghost: true };
        return Object.assign(t, { onE: (e) => U.act({ t: 'place_knight', e }) });
      }
      case 'capture':
        for (const h of st.layout.coastal) {
          const n = st.hexes[h].barbarians || 0;
          if (n > 0) t.hexes[h] = { kind: 'danger', label: 'Capture a barbarian on the ' + hexName(h) + ' (' + n + ' there)' };
        }
        return Object.assign(t, { onH: (h) => U.act({ t: 'capture', hex: h }) });
      case 'treason':
      case 'token_barbarian': {
        const opts = d.type === 'treason' ? U.safe(() => m.treasonOptions(st, d), []) : U.safe(() => m.tokenOptions(st), []);
        const t2 = d.type === 'treason' ? 'treason_move' : 'move_barbarian';
        const froms = Array.from(new Set(opts.map((o) => o.from)));
        if (froms.length === 1 && froms[0] === -1) S.from = -1;
        if (S.from != null && !froms.includes(S.from)) S.from = null;
        if (S.from == null) {
          for (const h of froms) if (h >= 0) t.hexes[h] = { kind: 'danger', label: 'Take a barbarian from the ' + hexName(h), text: 'from' };
          t.onH = (h) => { S.from = h; U.render(); };
        } else {
          for (const o of opts) if (o.from === S.from) t.hexes[o.to] = { label: 'Move the barbarian to the ' + hexName(o.to) + ((st.hexes[o.to].barbarians || 0) === 2 ? ' (a third conquers it)' : ''), text: ((st.hexes[o.to].barbarians || 0) + 1) + '/3' };
          for (const h of froms) if (h >= 0 && h !== S.from && !t.hexes[h]) t.hexes[h] = { kind: 'danger', label: 'Take the barbarian from the ' + hexName(h) + ' instead', text: 'from' };
          t.onH = (h) => {
            const a = opts.find((o) => o.from === S.from && o.to === h);
            if (a) { U.act({ t: t2, from: a.from, to: a.to }); return; }
            if (froms.includes(h)) { S.from = h; U.render(); }
          };
        }
        return t;
      }
      case 'knights': {
        const mv = movable(st, d);
        if (S.sel != null && !mv.includes(S.sel)) S.sel = null;
        if (S.sel == null && mv.length === 1) S.sel = mv[0];
        const must = mustMove(st, d);
        for (const e of mv) if (e !== S.sel) t.edges[e] = { kind: must.includes(e) ? 'danger tbb-kn' : 'tbb-kn', label: must.includes(e) ? 'This knight stands on the castle and must move: choose it' : 'Choose this knight to move it' };
        const dests = S.sel != null ? destsOf(st, d, S.sel) : [];
        for (const x of dests) t.edges[x.to] = { kind: x.wheat ? 'tbb-wheat' : 'tbb-go', label: 'Move ' + plural(x.dist, 'side') + ' here' + (x.wheat ? ' (costs 1 wheat)' : '') };
        t.onE = (e) => {
          const x = dests.find((y) => y.to === e);
          if (x) {
            const a = { t: 'knight_move', from: S.sel, to: e };
            if (x.wheat) a.wheat = true;
            S.sel = null;
            U.act(a);
            return;
          }
          if (mv.includes(e)) { S.sel = e; U.render(); }
        };
        return t;
      }
    }
    return null;
  }

  // ------------------------------------------------------------ banner
  const CARD_OF = { place_knight: (d) => (d.neutral ? null : d.kind === 'castle' ? 'knighthood' : 'swift_knight'), capture: () => 'capture', treason: () => 'treason' };
  function cardTag(card) {
    if (!card) return '';
    const C = U.safe(() => E().devDef(U.state, card), null) || { name: card };
    return `<span class="tbb-mini">${Art.devArt(card, 48, 32)}<b>${esc(C.name)}</b></span> `;
  }
  function banner(st, d, me) {
    if (d.player !== me) return null;
    const m = M();
    switch (d.type) {
      case 'place_knight': {
        const left = TB.SC_LIMITS.barbarians.knights - knightsOf(st, me).length;
        if (d.neutral) return { title: 'Place the neutral knight', detail: 'Two players: your first knight brings the neutral knight into play. ' + (d.kind === 'castle' ? 'Click a glowing castle side.' : 'Click any glowing side without a knight.') + ' Either of you may move it at the end of your turn; it is never lost.' };
        return d.kind === 'castle'
          ? { title: 'Knighthood: place a knight on the castle', detail: cardTag('knighthood') + 'Click one of the glowing sides of the castle hex. The knight rides out at the end of your turn. ' + plural(left, 'knight') + ' left in your supply.' }
          : { title: 'Swift Knight: place a knight anywhere', detail: cardTag('swift_knight') + 'Click any glowing side without a knight, ideally on a coast the barbarians threaten. ' + plural(left, 'knight') + ' left in your supply.' };
      }
      case 'capture':
        return { title: 'Capture: take a barbarian prisoner', detail: cardTag('capture') + 'Click a coastal hex with barbarians. The barbarian becomes your prisoner (every 2 prisoners are worth 1 point); a conquered hex with one fewer is free again.' };
      case 'treason': {
        const opts = U.safe(() => m.treasonOptions(st, d), []);
        const supply = opts.length && opts.every((o) => o.from === -1);
        const n = 3 - d.left;
        const title = 'Treason: move barbarian ' + n + ' of 2';
        const detail = cardTag('treason') + 'You took 2 gold. ' + (supply ? 'No other coastal hex has a barbarian, so this one comes from the supply: click the hex it lands on.' : S.from == null ? 'Click the coastal hex to take a barbarian from (red), then the hex it goes to.' : 'Now click where it goes: an unconquered coastal hex, not one used already. The badge shows how many will stand there.');
        return { title, detail, btns: S.from != null && !supply ? btn('Back', 'tbb-back', 'small') : '' };
      }
      case 'token_barbarian':
        return { title: 'Trade tokens: move a barbarian', detail: (S.from == null ? 'Click a coastal hex with a barbarian, then' : 'Now click') + ' the coastal hex it goes to (a third barbarian conquers that hex).', btns: S.from != null ? btn('Back', 'tbb-back', 'small') : '' };
      case 'knights': {
        const mv = movable(st, d), must = mustMove(st, d);
        const wheat = wheatOk(st, d.player);
        const who = d.neutral ? 'the neutral knight' : 'your knights';
        let detail = S.sel == null
          ? 'Click one of ' + who + ' (glowing), then a side. Each moves once, up to ' + TB.KNIGHT_MOVE + ' sides' + (wheat ? ' (' + TB.KNIGHT_MOVE_WHEAT + ' for 1 wheat)' : '') + ', never onto the castle or another knight.'
          : 'Click a side: the number is how far it is' + (wheat ? '; gold ones cost 1 wheat' : '') + '. Or pick another knight.';
        detail += ' Then battles: knights must outnumber the barbarians on a hex.';
        if (must.length) detail = `<b class="tbb-bad">${plural(must.length, 'knight')} on the castle must ride out first.</b> ` + detail;
        const done = must.length ? btn('Done', 'tbb-done', 'primary', `aria-disabled="true" data-why="${esc('A knight on a castle side must move before you finish.')}"`) : btn(mv.length ? 'Done moving' : 'Done', 'tbb-done', 'primary');
        return { title: (d.neutral ? 'Move the neutral knight' : 'Move your knights') + (mv.length ? '' : ': none can move'), detail, btns: (S.sel != null ? btn('Back', 'tbb-back', 'small') : '') + done };
      }
      case 'steal':
        return d.reason === 'seven' ? { title: 'A 7: choose whom to rob', detail: 'There is no robber here: you take 1 random card from any player you choose.' } : null;
    }
    return null;
  }

  // ------------------------------------------------------------ dialogs
  const decisions = {
    place_knight: () => null,
    capture: () => null,
    treason: () => null,
    knights: () => null,
    token_barbarian: () => null,
    steal(d, st) {
      const why = d.reason === 'conflict' ? 'Conflict: you have the most knights on the board, so you take 1 random card from a player of your choice.'
        : 'A 7 came up. There is no robber in Barbarian Attack: instead you take 1 random card from any player you choose.' + (st.variants.friendlyRobber ? ' (Friendly robber: players with 2 points or fewer are spared.)' : '');
      return {
        title: 'Whom do you rob?', peekable: true,
        body: `<p>${why}</p><div class="choices">` + d.options.map((q) => `<button class="choice" data-act="steal" data-p="${q}">${U.pname(q)}<span class="muted">${plural(U.handSize(st, q), 'card')} in hand · ${U.visibleVP(st, q)} points showing · ${plural(st.players[q].prisoners || 0, 'prisoner')}</span></button>`).join('') + `</div>`,
      };
    },
  };

  // ------------------------------------------------------------ panels
  function panels(st, me) {
    const pl = st.players[me];
    const lim = TB.SC_LIMITS.barbarians.knights;
    const onBoard = knightsOf(st, me).length;
    const T = U.topo();
    let ks = '';
    for (let i = 0; i < lim; i++) ks += `<span class="tbb-kslot${i < lim - onBoard ? '' : ' out'}" title="${i < lim - onBoard ? 'In your supply' : 'On the board'}">${knightIcon(me, 26)}</span>`;
    const pr = pl.prisoners || 0;
    const vp = Math.floor(pr / TB.PRISONERS_PER_VP);
    let prs = '';
    for (let i = 0; i < Math.min(pr, 8); i++) prs += prisonerIcon(22);
    let html = `<div class="tbb-kp"><div class="tbb-stat"><span class="tbb-lab">Knights</span><span class="tbb-ks">${ks}</span><span class="muted small">${onBoard} on the board · ${lim - onBoard} of ${lim} in your supply</span></div>` +
      `<div class="tbb-stat"><span class="tbb-lab">Prisoners</span><span class="tbb-ks">${prs || '<span class="muted">none yet</span>'}${pr > 8 ? ' ×' + pr : ''}</span><span class="muted small">${pr} = <b>${plural(vp, 'point')}</b> (every 2 prisoners score 1)${pr % 2 ? ', 1 more for the next' : ''}</span></div>` +
      `<div class="tbb-stat"><span class="tbb-lab">Gold</span><span class="tbb-ks">${mini(Art.goldStack(pl.gold || 0), 14, 26)}<b>${pl.gold || 0}</b></span><span class="muted small">+3 for each fallen knight and each prisoner you miss</span></div></div>`;
    // the coast, clockwise from the castle
    let rows = '';
    for (const h of st.layout.coastOrder) {
      const hs = st.hexes[h];
      const n = hs.barbarians || 0;
      const kn = T.hexes[h].e.filter((e) => st.knights[e] != null);
      const by = {};
      for (const e of kn) by[st.knights[e]] = (by[st.knights[e]] || 0) + 1;
      const dots = Object.keys(by).map((p) => `<span class="tbb-kd" style="--pc:${U.colorOf(+p).fill}" title="${esc(U.nameOf(+p))}: ${by[p]}">${by[p]}</span>`).join('');
      const win = n >= 1 && kn.length > n;
      const state = '';
      let barbs = '';
      for (let i = 0; i < Math.min(n, 3); i++) barbs += barbIcon(18);
      rows += `<li class="${win ? 'win' : ''}${hs.conquered ? ' conq' : ''}${S.hl === h ? ' on' : ''}" data-act="tbb-hl" data-h="${h}" title="Show it on the board">` +
        `<span class="tbb-cn">${esc(hexName(h))} ${state}</span><span class="tbb-cb">${barbs || '<span class="muted">·</span>'}</span>` +
        `<span class="tbb-ck">${dots || '<span class="muted" title="No knights on its sides">–</span>'}</span>` +
        `<span class="tbb-cv${hs.conquered && !win ? ' bad' : ''}">${win ? 'battle won' : hs.conquered ? 'conquered' : n && kn.length ? 'need ' + (n + 1 - kn.length) + ' more' : ''}</span></li>`;
    }
    html += `<p class="dlg-label tbb-h">Coast watch</p><p class="muted small">Clockwise from the castle, the order of the battles. Knights must outnumber the barbarians on a hex. Every settlement or city built sets off an attack: 3 rolls, and a barbarian lands on the coastal hex of each number (3 conquer it). ${st.barbSupply} barbarians left in the supply.</p><ul class="tbb-coast">${rows}</ul>`;
    const lb = lastBattles(st);
    if (lb && lb.list.length) html += `<p class="dlg-label tbb-h">Last battle · turn ${lb.turn}</p>` + lb.list.map((b) => battleRows(st, b)).join('');
    return [{ id: 'tbb-knights', title: 'Knights and barbarians', note: plural(vp, 'point') + ' from prisoners', html }];
  }

  function actions(st, me, d) {
    if (d.player !== me || (d.type !== 'main' && d.type !== 'preroll')) return [];
    const list = U.safe(() => E().actions(st), []);
    if (!st.variants.two) return [];
    const ok = list.some((a) => a.t === 'spend_tokens' && a.what === 'move_robber');
    const c = U.safe(() => E().tokenCost(st, me), 1);
    return [{ label: 'Move a barbarian (' + plural(c, 'trade token') + ')', icon: 'barbarian', act: { t: 'spend_tokens', what: 'move_robber' },
      why: ok ? '' : st.flags && st.flags.tokens ? 'You have already used a trade-token action this turn.' : (st.players[me].tradeTokens || 0) < c ? 'You need ' + plural(c, 'trade token') + '.' : 'No barbarian can move right now.' }];
  }

  function standings(st, p) {
    const n = knightsOf(st, p).length;
    return n ? `<div class="vpline tbb-sline">${plural(n, 'knight')} on the board</div>` : '';
  }

  const ACT = {
    'tbb-done': () => { S.sel = null; U.act({ t: 'knights_done' }); },
    'tbb-back': () => { S.sel = null; S.from = null; U.render(); },
    'tbb-show-x': () => nextShow(true),
    'tbb-hl'(ds) { const h = parseInt(ds.h, 10); S.hl = S.hl === h ? null : h; U.render(); },
  };

  U.scenarios.barbarians = {
    claims: ['place_knight', 'capture', 'treason', 'knights', 'token_barbarian', 'knight_move', 'knights_done', 'treason_move', 'move_barbarian'],
    botVerb: { place_knight: 'is placing a knight', capture: 'is capturing a barbarian', treason: 'is moving barbarians (Treason)', knights: 'is moving knights', token_barbarian: 'is moving a barbarian' },
    layers, targets, banner, decisions, panels, actions, standings, ACT,
  };

  if (doc) {
    // another scenario on the table: drop this one's show card at once
    const board = doc.getElementById('board');
    if (board && root.MutationObserver) {
      new root.MutationObserver(() => {
        if (U.state && U.state.scenario !== 'barbarians' && (show.cur || show.q.length)) { show.q = []; show.cur = null; clearTimeout(show.timer); drawShow(); }
      }).observe(board, { childList: true });
    }
    doc.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || !U.state || U.state.scenario !== 'barbarians') return;
      if (show.cur) nextShow(true);
      if (!ui.modal && (S.sel != null || S.from != null)) { S.sel = null; S.from = null; U.render(); }
    });
    const css = `
.tbx-show { position: absolute; left: 10px; top: 10px; z-index: 3; max-width: min(380px, calc(100% - 20px)); pointer-events: none; }
.tbx-show[hidden] { display: none; }
.tbx-card { position: relative; pointer-events: none; background: rgba(252, 248, 240, 0.97); color: #2a231b; border: 1px solid #a99c7c; border-radius: 12px; padding: 9px 30px 9px 11px; box-shadow: 0 6px 18px rgba(0,0,0,.35); font-size: 13px; line-height: 1.3; max-height: 60vh; overflow: auto; animation: tbx-in .35s ease-out 1; }
.tbx-card.attack { border-left: 5px solid #b3202d; }
.tbx-card.battle { border-left: 5px solid #6a3b8a; }
.tbx-card.dev { border-left: 5px solid #8a4a22; }
.tbx-x { pointer-events: auto; position: absolute; right: 4px; top: 3px; width: 26px; height: 26px; border: 0; background: transparent; font-size: 20px; line-height: 1; color: #66594a; cursor: pointer; border-radius: 6px; }
.tbx-x:hover { background: rgba(0,0,0,.08); }
.tbx-head { display: flex; gap: 8px; align-items: center; margin-bottom: 4px; }
.tbx-head strong { display: block; font-family: var(--font-display); font-size: 15px; }
.tbx-head span { font-size: 12.5px; color: #66594a; }
@keyframes tbx-in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
@keyframes tbx-row { from { opacity: 0; transform: translateX(-8px); } to { opacity: 1; transform: none; } }
.tbb-rolls { margin: 4px 0 0; padding: 0; list-style: none; display: grid; gap: 4px; }
.tbb-rolls li { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; opacity: 0; animation: tbx-row .4s ease-out forwards; }
@media (prefers-reduced-motion: reduce) { .tbb-rolls li { animation: none; opacity: 1; } .tbx-card { animation: none; } }
.tbb-sum { font: 800 16px/1 var(--font-display); min-width: 22px; text-align: center; }
.tbb-bad { color: #b3202d; }
.tbb-die .tbb-die-face { fill: #fffdf6; stroke: #5a4426; stroke-width: 1.2; }
.tbb-die .tbb-die-pip { fill: #2a231b; }
.tbb-die.red .tbb-die-face { fill: #d8342c; stroke: #5a1a10; } .tbb-die.red .tbb-die-pip { fill: #fff; }
.tbb-die.yellow .tbb-die-face { fill: #f5c542; stroke: #6e4c06; } .tbb-die.yellow .tbb-die-pip { fill: #b3202d; }
.tbb-die.barb .tbb-die-face { fill: #2b2620; stroke: #0d0b08; } .tbb-die.barb .tbb-die-pip { fill: #f2e6cc; }
.tbb-die, .tbb-losshex { vertical-align: middle; flex: none; }
.tbb-battle { border-top: 1px dashed #d9ccb4; padding-top: 5px; margin-top: 5px; display: grid; gap: 3px; }
.tbb-battle p { margin: 0; }
.tbb-battle .tb-art { vertical-align: middle; }
.tbb-loss { display: flex; align-items: center; gap: 5px; }
.tbb-loss span { flex: 1; }
.tbb-reveal { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 10px; align-items: start; }
.tbb-reveal p { margin: 2px 0; font-size: 12.5px; }
.tbb-cardart { display: grid; justify-items: center; gap: 2px; border-radius: 8px; overflow: hidden; border: 2px solid #8a4a22; background: #fffaf0; animation: tbb-flip .6s ease-out 1; }
.tbb-cardart svg { display: block; }
.tbb-cardart b { font-family: var(--font-display); font-size: 12px; padding: 0 4px 3px; }
@keyframes tbb-flip { from { transform: perspective(500px) rotateY(90deg); } to { transform: none; } }
.tbb-mini { display: inline-flex; align-items: center; gap: 4px; vertical-align: middle; margin-right: 4px; padding: 1px 6px 1px 1px; border-radius: 6px; background: #fffaf0; border: 1px solid #8a4a22; color: #2a231b; }
.tbb-mini svg { border-radius: 4px; display: block; }
.tbb-mini b { font-size: 12px; font-family: var(--font-display); }
#board .piece.conquered > g { transform-box: fill-box; transform-origin: 50% 90%; transform: rotate(-78deg) translate(0, 3px); }
#board .piece.conquered { opacity: .62; filter: grayscale(.85) brightness(.85); }
.tbb-conq-hex { fill: rgba(70, 10, 10, .32); stroke: #6b1a1a; stroke-width: 3; stroke-dasharray: 6 4; pointer-events: none; }
.tbb-ribbon { pointer-events: none; }
.tbb-ribbon rect { fill: #6b1a1a; stroke: #f2dccb; stroke-width: 1.2; }
.tbb-ribbon text { font: 800 9.5px var(--font-display); letter-spacing: .08em; fill: #f2dccb; }
.tbb-count rect { fill: #2b3035; stroke: #e8eef2; stroke-width: 1.2; }
.tbb-count.full rect { fill: #b3202d; }
.tbb-count text { font: 800 9.5px var(--font-display); fill: #fff; }
.tbb-barb, .tbb-count, .tbb-dist, .tbb-badge, .tbb-selring, .tbb-flash, .tbb-hl, .tbb-from { pointer-events: none; }
.tbb-flash { fill: rgba(255, 212, 90, .25); stroke: #ffd45a; stroke-width: 4; animation: tbb-pulse 1s ease-in-out 4; }
.tbb-hl { fill: rgba(255, 255, 255, .18); stroke: #fff; stroke-width: 3.5; }
.tbb-from { fill: rgba(255, 84, 104, .25); stroke: #ff5468; stroke-width: 4; }
@keyframes tbb-pulse { 50% { opacity: .35; } }
.tbb-dist { opacity: .9; }
.tbb-dist circle { fill: #fff; stroke: #0d2a30; stroke-width: 1.1; }
.tbb-dist text { font: 800 8.5px var(--font-display); fill: #0d2a30; }
.tbb-dist.wheat circle { fill: #ffd45a; stroke: #6e4c06; }
.tbb-can { fill: rgba(255, 212, 90, .45); stroke: #ffd45a; stroke-width: 3.5; pointer-events: none; }
.tbb-can.must { fill: rgba(255, 84, 104, .35); stroke: #ff5468; }
.tbb-selring { fill: rgba(255, 212, 90, .25); stroke: #ffd45a; stroke-width: 3.5; }
.tbb-badge circle { stroke: #fff; stroke-width: 1.4; }
.tbb-badge.must circle { fill: #b3202d; }
.tbb-badge.must text { font: 900 12px var(--font-display); fill: #fff; }
.tbb-badge.done circle { fill: #2e8b3e; }
.tbb-badge.done path { stroke: #fff; stroke-width: 1.8; fill: none; stroke-linecap: round; }
.tbb-badge.stuck circle { fill: #8d96a0; }
.tgt-e.tbb-go .tgt-line { stroke: rgba(255, 255, 255, .95); }
.tgt-e.tbb-wheat .tgt-line { stroke: rgba(255, 212, 90, .95); stroke-dasharray: 6 5; }
.tgt-e.tbb-kn .tgt-line { stroke: rgba(255, 212, 90, .6); stroke-width: 12; }
.tgt-e.tbb-kn.danger .tgt-line { stroke: rgba(255, 84, 104, .85); }
.tbb-kp { display: grid; gap: 8px; }
.tbb-stat { display: grid; grid-template-columns: 74px minmax(0, 1fr); gap: 2px 8px; align-items: center; }
.tbb-stat .muted { grid-column: 2; }
.tbb-lab { font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--ink-2); grid-row: span 2; }
.tbb-ks { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; min-width: 0; }
.tbb-ks b { font: 800 18px/1 var(--font-display); margin-left: 2px; }
.tbb-kslot.out { opacity: .28; filter: grayscale(1); }
.tbb-coast { list-style: none; margin: 4px 0 0; padding: 0; display: grid; gap: 3px; }
.tbb-coast li { display: grid; grid-template-columns: minmax(0, 1.3fr) auto minmax(0, 1fr) auto; gap: 6px; align-items: center; padding: 3px 6px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel-2); cursor: pointer; font-size: 12.5px; min-height: 30px; }
.tbb-coast li.on { outline: 2px solid var(--accent); }
.tbb-coast li.win { border-color: #2e8b3e; box-shadow: inset 3px 0 0 #2e8b3e; }
.tbb-coast li.conq { box-shadow: inset 3px 0 0 #b3202d; }
.tbb-cn { font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tbb-cn .tag { font-size: 10px; padding: 0 4px; }
.tbb-cb { display: flex; min-width: 18px; }
.tbb-ck { display: flex; gap: 3px; flex-wrap: wrap; min-width: 0; }
.tbb-kd { display: inline-grid; place-items: center; min-width: 18px; height: 18px; border-radius: 9px; background: var(--pc); color: #fff; font-weight: 800; font-size: 11px; border: 1.5px solid rgba(0,0,0,.45); }
.tbb-cv { font-size: 11px; font-weight: 700; color: #2e8b3e; white-space: nowrap; }
.tbb-cv.bad { color: #b3202d; }
.tbb-h { margin-top: 10px; }
.tbb-sline { font-size: 12px; }
@media (max-width: 640px) {
  .tbx-show { left: 6px; top: 6px; max-width: calc(100% - 12px); }
  .tbx-card { font-size: 12px; padding: 7px 28px 7px 8px; max-height: 46vh; }
  .tbb-reveal { grid-template-columns: minmax(0, 1fr); }
  .tbb-cardart { justify-self: start; }
  .tbb-coast li { gap: 4px; padding: 3px 5px; }
  .tbx-head span { display: none; }
  /* on a phone the card covers much of the board: smaller, and a tap anywhere on it puts it away */
  /* on a phone the card would hide a third of the island: it sits under the board instead (inside the frame,
     clear of the zoom buttons), smaller, and a tap anywhere on it puts it away */
  .tbx-show { position: static; justify-self: stretch; max-width: none; margin: 0 54px 8px 8px; }
  .tbx-card { max-height: 40vh; pointer-events: auto; cursor: pointer; padding-bottom: 16px; }
  .tbx-card::after { content: 'Tap to close'; position: absolute; right: 9px; bottom: 3px; font-size: 10px; color: #8a7b66; }
  .tbx-x { width: 34px; height: 34px; right: 0; top: 0; }
  .tbb-reveal .tbb-cardart { display: none; }
}
`;
    if (!doc.getElementById('tbx-style-barbarians')) {
      const el = doc.createElement('style');
      el.id = 'tbx-style-barbarians';
      el.textContent = css;
      doc.head.appendChild(el);
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
