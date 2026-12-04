/* Traders & Barbarians — table plug-in for the "Traders & Barbarians" scenario (TB.UI.scenarios.traders).
 *
 * What it adds to the table (see the plug-in API in the header of app.js):
 * - the board: a face-down commodity stack beside each commodity hex with its count and what the hex wants;
 *   every wagon with its level and a cargo badge (yours ringed while it moves); during your wagon move each
 *   next corner you can reach with its cost (movement points, the gold a rival road costs, the +2 of a
 *   barbarian), the corners too dear for what is left, and a die badge on each barbarian you may try to drive
 *   off (with your level's range);
 * - every scenario decision: the end-of-turn wagon move (corners on the board; +2 MP for wheat once per move,
 *   drive-off and Stop on the banner), Swift Journey's second move, the delivery prompt with its value, and
 *   barbarian moves after a 7, a Knight or a successful drive-off (pick the barbarian, then a free side; sides
 *   with a rival's road show who would be robbed); the Catan-for-Two "spend your commodity to move a barbarian";
 * - the Wagon panel (the wagon board with your level and cargo, the upgrade button with its cost, deliveries
 *   and their points) and the Commodities panel (each hex: stack left, wants, provides; every wagon on the road);
 * - a show card over the board for drive-off rolls and deliveries.
 * CSS classes are prefixed tbt- (and the shared show card tbx-) and injected below. */
(function (root) {
  'use strict';
  const TB = root.TB;
  if (!TB || !TB.UI || !TB.Art) return;
  const U = TB.UI, Art = TB.Art;
  const E = () => TB.E;
  const M = () => TB.SC && TB.SC.traders;
  const ui = U.ui;
  const esc = U.esc, plural = U.plural, btn = U.btn, icon = Art.icon;
  const doc = root.document;
  const W = TB.WAGON, MV = TB.WAGON_MOVE;
  const KEYS = ['quarry', 'glassworks', 'ccastle'];
  const PLACE = { quarry: 'Quarry', glassworks: 'Glassworks', ccastle: 'Castle' };
  const PROVIDES = { quarry: ['sand', 'marble'], glassworks: ['glass', 'tools'], ccastle: ['tools', 'sand'] };
  const CN = (c) => TB.COMMODITY_LABEL[c] || c;
  const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
  const dieSVG = U.tbDieSVG || function (n, size) {
    return `<svg class="tbb-die white" viewBox="-12 -12 24 24" width="${size}" height="${size}" role="img" aria-label="die showing ${n}"><rect x="-11" y="-11" width="22" height="22" rx="5" class="tbb-die-face"/>` +
      (PIPS[n] || []).map(([x, y]) => `<circle cx="${x * 5.6}" cy="${y * 5.6}" r="2.3" class="tbb-die-pip"/>`).join('') + `</svg>`;
  };
  const mini = (inner, box, px) => Art.standalone(inner, box, px, px);
  const comIcon = (c, px) => mini(Art.commodity(c), 15, px || 22);
  const range = (lv) => { const r = W.driveOff[lv - 1]; return !r.length ? 'none' : r.length === 1 ? String(r[0]) : r[0] + '–' + r[r.length - 1]; };
  const keyOfHex = (st, h) => KEYS.find((k) => st.layout.commodity[k] === h);
  const wantedAt = (c) => KEYS.filter((k) => TB.WANTS[k].includes(c));
  const S = (ui.tbt = ui.tbt || { from: null, key: '' });
  function syncKey(st, d) {
    const key = d.type + ':' + d.player + ':' + (d.reason || '') + ':' + st.turn + ':' + (ui.mode ? ui.mode.type : '');
    if (S.key !== key) { S.key = key; S.from = null; }
  }

  // ------------------------------------------------------------ show card (drive-offs and deliveries)
  const show = { q: [], cur: null, timer: null, seq: -1, game: null };
  function showEl() {
    if (!doc) return null;
    let el = doc.getElementById('tbt-show');
    if (!el) {
      const wrap = doc.getElementById('board-wrap');
      if (!wrap) return null;
      el = doc.createElement('div');
      el.id = 'tbt-show';
      el.className = 'tbx-show tbt-show';
      el.setAttribute('aria-live', 'polite');
      wrap.appendChild(el);
    }
    return el;
  }
  function drawShow() {
    const el = showEl();
    if (!el) return;
    el.hidden = !show.cur;
    el.innerHTML = show.cur ? `<div class="tbx-card ${show.cur.cls || ''}" data-act="tbt-show-x"><button class="tbx-x" data-act="tbt-show-x" aria-label="Close">×</button>${show.cur.html}</div>` : '';
  }
  function nextShow() {
    clearTimeout(show.timer);
    show.cur = show.q.shift() || null;
    drawShow();
    if (show.cur) show.timer = setTimeout(nextShow, show.cur.ms || 4200);
  }
  function pushShow(item) {
    show.q.push(item);
    if (show.q.length > 3) show.q.splice(0, show.q.length - 3);
    if (!show.cur) nextShow();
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
    if (!st || st !== U.state || st.scenario !== 'traders') return;
    for (const en of freshEntries(show, st)) {
      const you = en.p === U.me;
      if (en.kind === 'drive_off') {
        const lv = st.players[en.p] ? st.players[en.p].wagon.level : 1;
        const html = `<div class="tbx-head">${dieSVG(en.die, 34)}<div><strong>${you ? 'You roll' : esc(U.nameOf(en.p)) + ' rolls'} ${en.die}: ${en.ok ? 'the barbarian flees!' : 'it stands its ground.'}</strong>` +
          `<span>Drive-off range at wagon level ${lv}: ${range(lv)}. ${en.ok ? (you ? 'Choose a free side for it (no card is stolen).' : 'They move it to a free side.') : 'Each barbarian can be tried once a turn.'}</span></div></div>`;
        pushShow({ html, cls: en.ok ? 'good' : 'attack', ms: 3600 });
      } else if (en.kind === 'deliver') {
        const html = `<div class="tbx-head">${comIcon(en.token, 34)}<div><strong>${you ? 'You deliver' : esc(U.nameOf(en.p)) + ' delivers'} ${esc(CN(en.token).toLowerCase())}</strong>` +
          `<span>to the ${esc(PLACE[keyOfHex(st, en.hex)] || 'commodity hex').toLowerCase()}: +1 victory point and +${en.gold} gold.</span></div></div>`;
        pushShow({ html, cls: 'good', ms: 3600 });
      } else if (en.kind === 'commodity' && you) {
        const w = wantedAt(en.token).map((k) => PLACE[k]).join(' or ');
        U.toast('You load ' + CN(en.token).toLowerCase() + '. It is wanted at the ' + w + '.', 'good');
      } else if (en.kind === 'upgrade' && !you) {
        U.toast(U.nameOf(en.p) + ' upgrades their wagon to level ' + en.level + '.', '');
      } else if (en.kind === 'wagon' && en.paidTo === U.me && !you) {
        U.toast(U.nameOf(en.p) + '\'s wagon uses your road: +1 gold for you.', 'good');
      } else if (en.kind === 'barbarian' && !you && en.to != null) {
        const q = st.roads[en.to];
        if (q === U.me) U.toast(U.nameOf(en.p) + ' moves a barbarian onto your road.', 'warn');
      }
    }
  }

  // ------------------------------------------------------------ helpers for the wagon move
  function stepsInfo(st, d) {
    const m = M(), p = d.player, T = U.topo();
    const w = st.players[p].wagon;
    const out = [];
    for (const e of T.verts[w.v].edges) {
      const c = U.safe(() => m.stepCost(st, p, e), null);
      if (!c) continue;
      const ed = T.edges[e];
      const to = ed.a === w.v ? ed.b : ed.a;
      const ok = c.mp <= d.mp && c.gold <= (st.players[p].gold || 0);
      out.push({ e, to, mp: c.mp, gold: c.gold, owner: c.owner, barb: st.barbarians.includes(e), ok, plaza: T.verts[to].plaza != null });
    }
    return out;
  }
  function stepLabel(st, s) {
    const bits = [plural(s.mp, 'movement point')];
    if (s.gold) bits.push(s.gold + ' gold to ' + (s.owner >= st.players.length ? 'the neutral road (supply / rival)' : U.nameOf(s.owner)));
    if (s.barb) bits.push('includes +' + MV.barbarian + ' for the barbarian');
    if (s.owner === U.me) bits.push('your road');
    return 'Drive here: ' + bits.join(', ') + (s.plaza ? '. A plaza: the move ends here (deliver and collect)' : '');
  }

  // ------------------------------------------------------------ board layers
  function layers(ctx, st) {
    scan(st);
    const f = ctx.f, S0 = ctx.S, PK = ctx.PK, T = ctx.T;
    let marks = '', edges = '', pieces = '', top = '';
    const d = E().decision(st);
    const mine = d.player === U.me && st.phase !== 'over';
    // commodity stacks: beside their hex on the 19-hex island; on the 5–6 and 7–8 islands every hex of a kind
    // draws from one stack, so the three stacks sit in the corners of the frame, named, and each hex gets a small tag
    const big = (st.layout.commodityList || []).length > KEYS.length;
    const corner = { quarry: [0.1, 0.1], glassworks: [0.9, 0.1], ccastle: [0.1, 0.88] };
    for (const k of KEYS) {
      const h = st.layout.commodity[k];
      if (h == null || !T.hexes[h]) continue;
      const hx = T.hexes[h];
      let x, y;
      if (big) {
        x = ctx.box.x + ctx.box.w * corner[k][0]; y = ctx.box.y + ctx.box.h * corner[k][1];
      } else {
        const l = Math.hypot(hx.x, hx.y) || 1;
        x = +ctx.hx(h) + (hx.x / l) * 96; y = +ctx.hy(h) + (hx.y / l) * 96;
      }
      const n = (st.stacks && st.stacks[k] ? st.stacks[k].length : 0);
      const wants = TB.WANTS[k];
      const ww = wants.length * 17 + 6;
      const where = big ? ' Every ' + PLACE[k].toLowerCase() + ' on the island draws from this stack.' : '';
      pieces += `<g class="tbt-stack" transform="translate(${f(x)},${f(y)}) scale(${big ? 1.7 : 1.25})"><title>${esc(PLACE[k])}: ${n} commodity tokens left (${PROVIDES[k].map(CN).join(' and ')}). It wants ${wants.map(CN).join(' and ')}: deliver here for 1 point and gold.${esc(where)}</title>` +
        (big ? `<text y="-33" text-anchor="middle" class="tbt-sn">${esc(PLACE[k])}</text>` : '') +
        `<g transform="translate(0 -8)">${Art.commodityBack(k)}</g><g transform="translate(14 -24)"><circle r="9"/><text y="3.6" text-anchor="middle">${n}</text></g>` +
        `<g transform="translate(0 22)"><rect x="${f(-ww / 2 - 18)}" y="-9" width="${f(ww + 18)}" height="18" rx="9" class="tbt-wants"/><text x="${f(-ww / 2 - 13)}" y="3.4" class="tbt-wl">wants</text>` +
        wants.map((c, i) => `<g transform="translate(${f(-ww / 2 + 12 + i * 17 + 10)},0) scale(.5)">${Art.commodity(c)}</g>`).join('') + `</g></g>`;
    }
    if (big) {
      // what each commodity hex wants, on a tag at its foot
      for (const c of st.layout.commodityList) {
        if (!T.hexes[c.hex]) continue;
        const wants = TB.WANTS[c.key] || [];
        const ww = wants.length * 12 + 4;
        marks += `<g class="tbt-tag" transform="translate(${f(+ctx.hx(c.hex))},${f(+ctx.hy(c.hex) + S0 * 0.78)})"><title>${esc(PLACE[c.key])}: wants ${wants.map(CN).join(' and ')}</title>` +
          `<rect x="${f(-ww / 2 - 4)}" y="-7" width="${f(ww + 8)}" height="14" rx="7" class="tbt-wants"/>` +
          wants.map((x, i) => `<g transform="translate(${f(-ww / 2 + 8 + i * 12)},0) scale(.36)">${Art.commodity(x)}</g>`).join('') + `</g>`;
      }
    }
    // wagons: level and cargo badges
    const moving = mine && d.type === 'wagon';
    st.players.forEach((pl, p) => {
      const w = pl.wagon;
      if (!w || w.v == null || w.v < 0 || !T.verts[w.v]) return;
      const same = st.players.filter((q, i) => i < p && q.wagon && q.wagon.v === w.v).length;
      const busy = st.buildings[w.v] ? 1 : 0;
      const x = +ctx.vx(w.v) + same * 11 + busy * 15, y = +ctx.vy(w.v) - same * 7 + busy * 13 - 4;
      const ring = moving && p === U.me ? `<circle r="21" class="tbt-ring"/>` : '';
      pieces += `<g class="piece tbt-wagon" transform="translate(${f(x)},${f(y)})"><title>${esc(pl.name)}'s wagon: level ${w.level}${w.cargo ? ', carrying ' + CN(w.cargo).toLowerCase() : ', empty'}</title>${ring}<g transform="scale(${f(PK * 0.92)})">${Art.wagon(U.colorOf(p))}</g>` +
        `<g transform="translate(-15 -14)" class="tbt-lv"><circle r="7"/><text y="3.4" text-anchor="middle">${w.level}</text></g>` +
        (w.cargo ? `<g transform="translate(14 -20) scale(.6)">${Art.commodity(w.cargo)}</g>` : '') + `</g>`;
    });
    if (mine && d.type === 'wagon') {
      const w = st.players[U.me].wagon;
      for (const s of stepsInfo(st, d)) {
        const x = +ctx.vx(s.to), y = +ctx.vy(s.to);
        if (s.ok) edges += `<line x1="${ctx.vx(w.v)}" y1="${ctx.vy(w.v)}" x2="${f(x)}" y2="${f(y)}" class="tbt-path${s.barb ? ' barb' : ''}"/>`;
        if (s.ok && s.gold) top += `<g class="tbt-fee" transform="translate(${f(x + 14)},${f(y - 13)})"><title>1 gold to the road's owner</title><circle r="8" style="fill:${U.colorOf(s.owner).fill}"/><text y="3.4" text-anchor="middle">+1g</text></g>`;
        if (!s.ok) top += `<g class="tbt-cant" transform="translate(${f(x)},${f(y)})"><title>Needs ${s.mp} movement points${s.gold ? ' and 1 gold' : ''}: too many for what is left</title><circle r="10"/><text y="3.6" text-anchor="middle">${s.mp}</text></g>`;
      }
      // barbarians you may try to drive off
      const offs = U.safe(() => M().driveOffs(st, U.me), []);
      for (const e of offs) top += `<g class="tbt-drive" transform="translate(${f(+ctx.ex(e) + 15)},${f(+ctx.ey(e) - 17)})"><title>Drive off: roll ${range(w.level)}</title><rect x="-13" y="-8" width="26" height="16" rx="4"/><text y="3.6" text-anchor="middle">${range(w.level)}</text></g>`;
    }
    if (mine && S.from != null && st.barbarians.includes(S.from)) top += `<circle cx="${ctx.ex(S.from)}" cy="${ctx.ey(S.from)}" r="19" class="tbt-sel"/>`;
    // moving a barbarian: roads whose owner would be robbed
    if (mine && d.type === 'move_barbarian' && d.reason !== 'drive_off' && (S.from != null || d.from != null)) {
      for (const e of U.safe(() => M().freeEdges(st, false), [])) {
        const q = st.roads[e];
        if (q == null || q === U.me || q >= st.players.length || !U.handSize(st, q)) continue;
        top += `<g class="tbt-rob" transform="translate(${f(+ctx.ex(e))},${f(+ctx.ey(e) - 15)})"><title>Rob ${esc(U.nameOf(q))}</title><rect x="-14" y="-7" width="28" height="14" rx="7" style="fill:${U.colorOf(q).fill}"/><text y="3.4" text-anchor="middle">rob</text></g>`;
      }
    }
    return { marks, edges, pieces, top, hide: ['wagons'] };
  }

  // ------------------------------------------------------------ board targets
  function barbTargets(st, d, me, opts) {
    // opts: list of {from, to}; pick a barbarian, then a free side
    const t = { verts: {}, edges: {}, hexes: {} };
    const froms = Array.from(new Set(opts.map((o) => o.from)));
    if (froms.length === 1) S.from = froms[0];
    if (S.from != null && !froms.includes(S.from)) S.from = null;
    if (S.from == null) {
      for (const e of froms) t.edges[e] = { kind: 'danger', label: 'Pick up this barbarian' };
      t.onE = (e) => { if (froms.includes(e)) { S.from = e; U.render(); } };
      return t;
    }
    const tos = opts.filter((o) => o.from === S.from);
    for (const o of tos) {
      const q = st.roads[o.to];
      const rob = d.reason !== 'drive_off' && d.type !== 'main' && q != null && q !== me && q < st.players.length && U.handSize(st, q) > 0;
      t.edges[o.to] = { kind: rob ? 'tbt-robe' : '', label: 'Move the barbarian here' + (rob ? ': you rob ' + U.nameOf(q) : q != null && q < st.players.length && q !== me ? ' (' + U.nameOf(q) + ' has no cards to take)' : ''), ghost: false, color: rob ? U.colorOf(q) : undefined };
    }
    for (const e of froms) if (e !== S.from) t.edges[e] = { kind: 'danger', label: 'Pick up this barbarian instead' };
    t.onE = (e) => {
      const o = tos.find((x) => x.to === e);
      if (o) { U.act(Object.assign({}, o)).then((ok) => { if (ok) { S.from = null; if (ui.mode && ui.mode.type === 'commodity_barbarian') ui.mode = null; U.render(); } }); return; }
      if (froms.includes(e)) { S.from = e; U.render(); }
    };
    return t;
  }
  function targets(st, d, me) {
    const m = M();
    if (!m || d.player !== me) return null;
    syncKey(st, d);
    if (d.type === 'wagon') {
      const t = { verts: {}, edges: {}, hexes: {} };
      const steps = stepsInfo(st, d).filter((s) => s.ok);
      for (const s of steps) t.verts[s.to] = { text: s.mp, kind: s.plaza ? 'gold' : s.barb ? 'danger' : '', label: stepLabel(st, s) };
      const offs = U.safe(() => m.driveOffs(st, me), []);
      for (const e of offs) t.edges[e] = { kind: 'danger', label: 'Try to drive off this barbarian: roll ' + range(st.players[me].wagon.level) };
      t.onV = (v) => { const s = steps.find((x) => x.to === v); if (s) U.act({ t: 'wagon_step', e: s.e }); };
      t.onE = (e) => { if (offs.includes(e)) U.act({ t: 'drive_off', e }); };
      return t;
    }
    if (d.type === 'move_barbarian') return barbTargets(st, d, me, U.safe(() => m.barbarianMoves(st, d), []));
    if (d.type === 'main' && ui.mode && ui.mode.type === 'commodity_barbarian') {
      const opts = U.safe(() => E().actions(st), []).filter((a) => a.t === 'commodity_barbarian');
      if (!opts.length) { ui.mode = null; return null; }
      return barbTargets(st, d, me, opts.map((a) => ({ t: a.t, from: a.from, to: a.to })));
    }
    return null;
  }

  // ------------------------------------------------------------ banner
  function banner(st, d, me) {
    if (d.player !== me) return null;
    const m = M();
    const pl = st.players[me];
    if (d.type === 'wagon') {
      const w = pl.wagon;
      const steps = stepsInfo(st, d);
      const can = steps.filter((s) => s.ok).length;
      const wheatWhy = d.wheat ? 'You have already fed the oxen this move.' : !(pl.hand.wheat > 0) ? 'You have no wheat.' : '';
      const offs = U.safe(() => m.driveOffs(st, me), []);
      let btns = btn(icon('wheat', 'sm') + ' +' + MV.wheatBonus + ' MP for 1 wheat', 'tbt-wheat', 'small', wheatWhy ? `aria-disabled="true" data-why="${esc(wheatWhy)}"` : '');
      btns += offs.map((e) => btn('Drive off (' + range(w.level) + ')', 'tbt-drive', 'small', `data-e="${e}"`)).join('');
      btns += btn(can ? 'Stop here' : 'Done', 'tbt-stop', 'primary');
      const title = (d.moves > 1 ? (d.move === 1 ? 'Swift Journey: first wagon move' : 'Swift Journey: second wagon move') : 'Move your wagon') + ' · ' + d.mp + ' MP left';
      const cargo = w.cargo ? `Carrying ${comIcon(w.cargo, 16)}<b>${esc(CN(w.cargo).toLowerCase())}</b> for the ${wantedAt(w.cargo).map((k) => PLACE[k]).join(' or ')} (+1 VP, +${W.value[w.level - 1]} gold). ` : 'Empty: a plaza loads a commodity. ';
      const how = can ? `<span title="Costs: own road ${MV.own}, open path ${MV.plain}, a rival's road ${MV.rival} + 1 gold to its owner, a barbarian +${MV.barbarian}">Click a glowing corner: its number is the MP it costs (a rival's road also costs 1 gold). A plaza ends the move.</span>` : 'No corner is in reach with the points left.';
      const drive = offs.length ? ' A barbarian is beside you: try to drive it off.' : '';
      return { title, detail: cargo + how + drive, btns };
    }
    if (d.type === 'move_barbarian') {
      const why = d.reason === 'seven' ? 'A 7 came up: move one barbarian to a side without one. If a rival\'s road is there, you take 1 random card from them.'
        : d.reason === 'knight' ? 'Knight: move one barbarian to a side without one. If a rival\'s road is there, you take 1 random card from them.'
          : 'The barbarian flees: put it on any side without a barbarian. Nobody is robbed.';
      const step = S.from == null && d.from == null ? ' Click a barbarian (red), then a glowing side.' : ' Click a glowing side; "rob" tags show whose road it is.';
      return { title: d.reason === 'drive_off' ? 'Drive the barbarian away' : d.reason === 'knight' ? 'Knight: move a barbarian' : 'Move a barbarian', detail: why + step, btns: S.from != null && d.from == null ? btn('Back', 'tbt-back', 'small') : '' };
    }
    if (d.type === 'main' && ui.mode && ui.mode.type === 'commodity_barbarian') {
      return { title: 'Spend your commodity: move a barbarian', detail: 'Catan for Two: your ' + CN(pl.wagon.cargo || '').toLowerCase() + ' token leaves the game. ' + (S.from == null ? 'Click a barbarian, then a side with no road and no barbarian.' : 'Now click a side with no road and no barbarian. Nobody is robbed.'),
        btns: (S.from != null ? btn('Back', 'tbt-back', 'small') : '') + btn('Cancel', 'mode-off') };
    }
    return null;
  }

  // ------------------------------------------------------------ dialogs
  const decisions = {
    wagon: () => null,
    move_barbarian: () => null,
    deliver(d, st, me) {
      const w = st.players[me].wagon;
      const g = W.value[w.level - 1];
      const n = st.stacks[d.key] ? st.stacks[d.key].length : 0;
      return {
        title: 'Deliver to the ' + esc(PLACE[d.key]) + '?', peekable: true,
        body: `<div class="tbt-deliver">${mini(Art.commodity(w.cargo), 15, 64)}<div><p>The ${esc(PLACE[d.key].toLowerCase())} wants your <b>${esc(CN(w.cargo).toLowerCase())}</b>. Deliver it for <b>1 victory point</b> and <b>${g} gold</b> (your wagon is level ${w.level}).</p>` +
          `<p class="muted">Afterwards you load the next token from its stack (${n} left: ${PROVIDES[d.key].map(CN).join(' or ').toLowerCase()}). Keep it to deliver it somewhere else instead.</p></div></div>`,
        actions: btn('Keep it', 'tbt-deliver', '', 'data-yes="0"') + btn('Deliver: +1 VP, +' + g + ' gold', 'tbt-deliver', 'primary', 'data-yes="1"'),
      };
    },
  };

  // ------------------------------------------------------------ panels
  function upgradeInfo(st, me, d) {
    const pl = st.players[me];
    const lv = pl.wagon.level;
    if (lv >= W.mp.length) return { cost: null, why: 'Your wagon is fully upgraded.' };
    const cost = W.upgrade[lv - 1];
    const ok = U.safe(() => E().actions(st), []).some((a) => a.t === 'upgrade_wagon');
    let why = '';
    if (!ok) why = d.player !== me || d.type !== 'main' ? 'Upgrade on your turn, after rolling.' : !U.afford(st, me, cost) ? 'You need ' + U.listCards(cost) + '.' : 'You cannot upgrade right now.';
    return { cost, why };
  }
  function panels(st, me, d) {
    const pl = st.players[me];
    const w = pl.wagon;
    const lv = w.level;
    const up = upgradeInfo(st, me, d);
    const delivered = pl.delivered || 0;
    let html = `<div class="tbt-wb">${Art.wagonBoard(lv, { cargo: w.cargo, width: 560 })}</div>` +
      `<div class="tbt-facts"><span><b>${W.mp[lv - 1]}</b> movement points</span><span>drive off on <b>${range(lv)}</b></span><span>delivery pays <b>${W.value[lv - 1]}</b> gold</span></div>`;
    if (up.cost) {
      html += `<div class="tbt-up"><button class="btn${up.why ? '' : ' primary'}" data-act="tbt-upgrade" ${up.why ? `aria-disabled="true" data-why="${esc(up.why)}"` : ''}>Upgrade to level ${lv + 1} ${U.costHTML(up.cost)}</button>` +
        `<span class="muted small">Level ${lv + 1}: ${W.mp[lv]} MP, drive off on ${range(lv + 1)}, deliveries pay ${W.value[lv]} gold${lv + 1 === W.mp.length ? ', and 1 victory point' : ''}.</span></div>`;
    } else html += `<p class="tbt-top">${icon('star', 'sm')} Fully upgraded: <b>1 victory point</b>.</p>`;
    html += `<div class="tbt-cargo"><span class="tbt-lab">Cargo</span>` + (w.cargo
      ? `${comIcon(w.cargo, 26)}<span><b>${esc(CN(w.cargo))}</b>: wanted at the ${wantedAt(w.cargo).map((k) => PLACE[k]).join(' or ')}.</span>`
      : `<span class="muted">Empty. Drive into a plaza to load a token.</span>`) + `</div>`;
    html += `<div class="tbt-cargo"><span class="tbt-lab">Delivered</span><span class="tbt-dots">${'<i></i>'.repeat(Math.min(delivered, 12))}</span><span><b>${delivered}</b> = ${plural(delivered, 'point')}</span></div>`;
    // the commodity hexes
    let rows = '';
    for (const k of KEYS) {
      const n = st.stacks && st.stacks[k] ? st.stacks[k].length : 0;
      rows += `<li><span class="tbt-cb">${mini(Art.commodityBack(k), 17, 30)}<b>${n}</b></span><span class="tbt-cn"><b>${PLACE[k]}</b><span class="muted small">gives ${PROVIDES[k].map((c) => comIcon(c, 16)).join('')}</span></span>` +
        `<span class="tbt-cw"><span class="muted small">wants</span>${TB.WANTS[k].map((c) => comIcon(c, 22)).join('')}</span></li>`;
    }
    let wag = '';
    for (const p of st.players) {
      const x = p.wagon;
      wag += `<li><span class="dot" style="--pc:${U.colorOf(p.id).fill}"></span><b>${esc(p.name)}</b><span class="muted small">level ${x.level}</span>${x.cargo ? comIcon(x.cargo, 18) : '<span class="muted small">empty</span>'}<span class="muted small">${plural(p.delivered || 0, 'delivery', 'deliveries')}</span></li>`;
    }
    const com = `<ul class="tbt-hexes">${rows}</ul><p class="dlg-label">Wagons on the road</p><ul class="tbt-wagons">${wag}</ul>`;
    return [
      { id: 'tbt-wagon', title: 'Your wagon', note: 'level ' + lv + ' · ' + plural(delivered + (lv >= W.mp.length ? W.topVp : 0), 'point'), html },
      { id: 'tbt-commodities', title: 'Commodities', note: 'deliver for 1 VP + gold', html: com },
    ];
  }

  function actions(st, me, d) {
    if (d.player !== me || (d.type !== 'main' && d.type !== 'preroll')) return [];
    const out = [];
    if (d.type === 'main') {
      const up = upgradeInfo(st, me, d);
      if (up.cost) out.push({ label: 'Upgrade wagon to level ' + (st.players[me].wagon.level + 1), icon: 'wagon', run: upgrade, why: up.why });
    }
    if (st.variants.two) {
      const ok = U.safe(() => E().actions(st), []).some((a) => a.t === 'commodity_barbarian');
      const pl = st.players[me];
      out.push({ label: 'Spend commodity: move a barbarian', icon: 'barbarian', run: () => { ui.mode = { type: 'commodity_barbarian' }; S.from = null; U.render(); },
        why: ok ? '' : !pl.wagon.cargo ? 'You need a commodity token on your wagon.' : st.flags && st.flags.tokens ? 'You have already used a trade-token action this turn.' : d.type !== 'main' ? 'Roll first.' : 'No barbarian can move right now.' });
    }
    return out;
  }
  function upgrade() {
    const lv = U.state.players[U.me].wagon.level;
    U.act({ t: 'upgrade_wagon' }).then((ok) => { if (ok) U.toast('Your wagon is now level ' + (lv + 1) + ': ' + W.mp[lv] + ' movement points' + (lv + 1 === W.mp.length ? ', and 1 victory point' : '') + '.', 'good'); });
  }

  const ACT = {
    'tbt-upgrade': upgrade,
    'tbt-wheat': () => U.act({ t: 'wagon_wheat' }),
    'tbt-stop': () => U.act({ t: 'wagon_stop' }),
    'tbt-drive': (ds) => U.act({ t: 'drive_off', e: parseInt(ds.e, 10) }),
    'tbt-deliver': (ds) => U.act({ t: 'deliver', yes: ds.yes === '1' }),
    'tbt-back': () => { S.from = null; U.render(); },
    'tbt-show-x': () => nextShow(),
  };

  U.scenarios.traders = {
    claims: ['upgrade_wagon', 'commodity_barbarian', 'move_barbarian', 'wagon', 'deliver', 'wagon_step', 'wagon_wheat', 'drive_off', 'wagon_stop'],
    botVerb: { wagon: 'is driving their wagon', deliver: 'is delivering a commodity', move_barbarian: 'is moving a barbarian' },
    layers, targets, banner, decisions, panels, actions, ACT,
  };

  if (doc) {
    // another scenario on the table: drop this one's show card at once
    const board = doc.getElementById('board');
    if (board && root.MutationObserver) {
      new root.MutationObserver(() => {
        if (U.state && U.state.scenario !== 'traders' && (show.cur || show.q.length)) { show.q = []; show.cur = null; clearTimeout(show.timer); drawShow(); }
      }).observe(board, { childList: true });
    }
    doc.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || !U.state || U.state.scenario !== 'traders') return;
      if (show.cur) nextShow();
      if (!ui.modal && S.from != null) { S.from = null; U.render(); }
    });
    const css = `
.tbx-show { position: absolute; left: 10px; top: 10px; z-index: 3; max-width: min(380px, calc(100% - 20px)); pointer-events: none; }
.tbx-show[hidden] { display: none; }
.tbx-card { position: relative; pointer-events: none; background: rgba(252, 248, 240, 0.97); color: #2a231b; border: 1px solid #a99c7c; border-radius: 12px; padding: 9px 30px 9px 11px; box-shadow: 0 6px 18px rgba(0,0,0,.35); font-size: 13px; line-height: 1.3; animation: tbx-in .35s ease-out 1; }
.tbx-card.good { border-left: 5px solid #2e8b3e; }
.tbx-card.attack { border-left: 5px solid #b3202d; }
.tbx-x { pointer-events: auto; position: absolute; right: 4px; top: 3px; width: 26px; height: 26px; border: 0; background: transparent; font-size: 20px; line-height: 1; color: #66594a; cursor: pointer; border-radius: 6px; }
.tbx-head { display: flex; gap: 8px; align-items: center; }
.tbx-head strong { display: block; font-family: var(--font-display); font-size: 15px; }
.tbx-head span { font-size: 12.5px; color: #66594a; }
@keyframes tbx-in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
.tbb-die .tbb-die-face { fill: #fffdf6; stroke: #5a4426; stroke-width: 1.2; }
.tbb-die .tbb-die-pip { fill: #2a231b; }
.tbt-stack { pointer-events: auto; }
.tbt-stack > g > circle { fill: #2b2118; stroke: #f4e2b4; stroke-width: 1.2; }
.tbt-stack text { font: 800 10px var(--font-display); fill: #fff; }
.tbt-wants { fill: rgba(252, 248, 240, .94); stroke: #6b4a26; stroke-width: 1; }
.tbt-stack .tbt-wl { font: 700 8px var(--font-body); fill: #6b4a26; }
.tbt-stack .tbt-sn { font: 800 9.5px var(--font-display); fill: #f4e2b4; paint-order: stroke; stroke: rgba(10, 30, 50, .75); stroke-width: 2.6px; }
.tbt-tag { pointer-events: none; }
.tbt-lv circle { fill: #2b2118; stroke: #fff; stroke-width: 1.2; }
.tbt-lv text { font: 800 9px var(--font-display); fill: #ffd45a; }
.tbt-ring { fill: rgba(255, 212, 90, .3); stroke: #ffd45a; stroke-width: 3; }
.tbt-path { stroke: #ffd45a; stroke-width: 4; stroke-dasharray: 5 5; stroke-linecap: round; pointer-events: none; opacity: .95; }
.tbt-path.barb { stroke: #ff5468; }
.tbt-fee, .tbt-cant, .tbt-drive, .tbt-rob, .tbt-sel { pointer-events: none; }
.tbt-fee circle { stroke: #fff; stroke-width: 1.3; }
.tbt-fee text { font: 800 7.5px var(--font-display); fill: #fff; paint-order: stroke; stroke: rgba(0,0,0,.6); stroke-width: 2px; }
.tbt-cant circle { fill: rgba(40, 40, 40, .55); stroke: rgba(255,255,255,.6); stroke-width: 1.2; stroke-dasharray: 2 2; }
.tbt-cant text { font: 700 10px var(--font-display); fill: rgba(255,255,255,.8); }
.tbt-drive rect { fill: #d8342c; stroke: #fff; stroke-width: 1.3; }
.tbt-drive text { font: 800 9.5px var(--font-display); fill: #ffe08a; }
.tbt-rob rect { stroke: #fff; stroke-width: 1.2; }
.tbt-rob text { font: 800 8px var(--font-display); fill: #fff; paint-order: stroke; stroke: rgba(0,0,0,.55); stroke-width: 2px; }
.tbt-sel { fill: rgba(255, 84, 104, .25); stroke: #ff5468; stroke-width: 3; }
.tgt-e.tbt-robe .tgt-line { stroke: rgba(255, 212, 90, .95); stroke-width: 9; }
.tbt-mp { display: inline-block; padding: 0 8px; border-radius: 99px; background: #9a4a22; color: #fff; font-size: 13px; vertical-align: 1px; }
.tbt-wb svg { width: 100%; height: auto; display: block; }
.tbt-facts { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 12.5px; color: var(--ink-2); margin: 4px 0 6px; }
.tbt-facts b { color: var(--ink); }
.tbt-up { display: grid; gap: 4px; justify-items: start; margin-bottom: 6px; }
.tbt-up .btn { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.tbt-top { margin: 2px 0 6px; font-size: 13px; }
.tbt-cargo { display: flex; align-items: center; gap: 8px; font-size: 13px; padding: 4px 0; border-top: 1px dashed var(--line); }
.tbt-cargo > span:last-child { flex: 1; min-width: 0; }
.tbt-lab { font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--ink-2); min-width: 70px; }
.tbt-dots { display: inline-flex; gap: 3px; flex-wrap: wrap; }
.tbt-dots i { width: 12px; height: 12px; border-radius: 3px; background: #e9b93a; border: 1px solid #7a5608; }
.tbt-hexes, .tbt-wagons { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.tbt-hexes li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 8px; align-items: center; padding: 4px 6px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel-2); }
.tbt-cb { display: inline-flex; align-items: center; gap: 2px; }
.tbt-cb b { font: 800 16px/1 var(--font-display); }
.tbt-cn { display: grid; min-width: 0; }
.tbt-cn .muted { display: flex; align-items: center; gap: 2px; }
.tbt-cw { display: inline-flex; align-items: center; gap: 2px; }
.tbt-wagons li { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 13px; }
.tbt-wagons .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--pc); border: 1.5px solid rgba(0,0,0,.5); }
.tbt-deliver { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 12px; align-items: center; }
.tbt-deliver p { margin: 0 0 6px; }
@media (max-width: 640px) {
  .tbx-show { left: 6px; top: 6px; max-width: calc(100% - 12px); }
  /* on a phone the card would hide a third of the island: it sits under the board instead (inside the frame,
     clear of the zoom buttons), smaller, and a tap anywhere on it puts it away */
  .tbx-show { position: static; justify-self: stretch; max-width: none; margin: 0 54px 8px 8px; }
  .tbx-card { font-size: 12px; padding: 7px 28px 16px 8px; max-height: 40vh; overflow: auto; pointer-events: auto; cursor: pointer; }
  .tbx-card::after { content: 'Tap to close'; position: absolute; right: 9px; bottom: 3px; font-size: 10px; color: #8a7b66; }
  .tbx-x { width: 34px; height: 34px; right: 0; top: 0; }
}
`;
    if (!doc.getElementById('tbx-style-traders')) {
      const el = doc.createElement('style');
      el.id = 'tbx-style-traders';
      el.textContent = css;
      doc.head.appendChild(el);
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
