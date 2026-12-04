/* Traders & Barbarians — table plug-in for "Merchant Trains" (TB.UI.scenarios.caravans).
 * The board marks the three starting edges at the watering hole, the front of each running train (or its
 * end), +1 VP on buildings between two wagons and +1 road length where a wagon stands on a road. A panel
 * keeps the wagons in the supply, each train, your wagon points and the latest voting round. Building in your
 * action phase lights up "a wagon vote follows this turn". The voting round itself: a ballot dialog (your bid
 * of wool and wheat with steppers, the bids already placed), location votes and the placement picked on the
 * board among glowing ghost wagons, and the resolution (who places the wagon, and why) announced as it
 * happens. */
(function (root) {
  'use strict';
  const TB = root.TB;
  const U = TB && TB.UI;
  if (!U || !TB.Art) return;
  const Art = TB.Art;
  const E = () => TB.E;
  const SC = () => TB.SC.caravans;
  const ui = U.ui, esc = U.esc, icon = Art.icon, btn = U.btn, plural = U.plural, low = U.low;
  const VR = TB.VOTE_RES || ['wool', 'wheat'];
  // wagons in the box: 22, or 33 with the 5–6 extension (six trains from two watering holes), 44 with 7–8 (nine)
  const total = (st) => (st && st.huge && TB.CARAVAN_WAGONS_HUGE) || (st && st.paired && TB.CARAVAN_WAGONS_BIG) || TB.CARAVAN_WAGONS || 22;
  const TCOL = ['#e0b23a', '#4fa3d6', '#d9719a', '#7bc96f', '#b08ee0', '#f08a5d', '#5cc2b5', '#c9a070', '#8f9fc4'];
  const D = 180 / Math.PI;

  U.toastHTML = U.toastHTML || function (html, kind) {
    const el = document.querySelector('#toast');
    if (!el) return;
    const t = document.createElement('div');
    t.className = 'toast tb-rich ' + (kind || '');
    t.innerHTML = html;
    el.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, 4200);
    while (el.children.length > 4) el.firstChild.remove();
  };
  // a log line about you, told to you ("Wren holds ... and chooses" -> "You hold ... and choose")
  const toYou = (text, me) => {
    const n = U.nameOf(me);
    if (text.indexOf(n + ' ') !== 0) return text;
    return 'You' + text.slice(n.length).replace(/^ holds /, ' hold ').replace(/^ has /, ' have ').replace(' and chooses ', ' and choose ');
  };
  const wagonSvg = (size, rot) => Art.standalone(Art.tradeWagon(rot || 0), 26, size, size, 'tbc-wagon-svg');
  const spotsFor = (st, d) => U.safe(() => SC().wagonSpots(st, d && d.type === 'train_place' ? d.exclude : null), []);
  const wagonEdgesAt = (st, v) => U.safe(() => SC().wagonEdgesAt(st, v), 0);
  const built = (st) => !!(st.flags && st.flags.sc && st.flags.sc.wagon);
  const trainName = (i) => 'train ' + (i + 1);

  // ------------------------------------------------------------ the latest voting round, read from the log
  function lastRound(st) {
    const log = st.log || [];
    let i = log.length - 1;
    while (i >= 0 && !(log[i].kind === 'info' && /^Voting round:/.test(log[i].text))) i--;
    if (i < 0) return null;
    const r = { at: i, p: log[i].p, turn: log[i].turn, bids: {}, votes: {}, outcome: [], placed: [], live: !!st.vote };
    for (let j = i + 1; j < log.length; j++) {
      const en = log[j];
      if (en.kind === 'info' && /^Voting round:/.test(en.text)) break;
      if (en.kind === 'vote' && en.votes != null) r.bids[en.p] = { votes: en.votes, bid: en.bid || {} };
      else if (en.kind === 'vote' && en.train != null) r.votes[en.p] = { train: en.train, e: en.e };
      else if (en.kind === 'vote') r.outcome.push(en.text);
      else if (en.kind === 'build' && en.piece === 'wagon') r.placed.push({ p: en.p, train: en.train, e: en.e });
      else if (en.kind === 'info' && en.train != null) r.outcome.push(en.text);
    }
    return r;
  }

  // the bids so far, in voting order (active player first)
  function bidsList(st, me, mineLabel) {
    const r = lastRound(st) || { bids: {} };
    const starter = r.p != null ? r.p : U.actor(st); // whoever built (player 1 or player 2): they bid first
    const order = U.safe(() => E().orderFrom(st, starter), st.players.map((p) => p.id));
    const vb = (st.vote && st.vote.bids) || {};
    return `<ul class="tbc-bids">` + order.map((q) => {
      const b = r.bids[q];
      const n = vb[q] != null ? vb[q] : b ? b.votes : null;
      let what;
      if (n == null) what = q === me ? `<span class="muted">${mineLabel || 'your turn to bid'}</span>` : '<span class="muted">still to bid</span>';
      else if (!n) what = '<span class="muted">no bid</span>';
      else what = `<span class="tbc-cards">${VR.map((k) => (b && b.bid[k] ? `<span class="ic-n">${icon(k, 'sm')}${b.bid[k]}</span>` : '')).join('')}</span><b>${plural(n, 'vote')}</b>`;
      return `<li style="--pc:${U.colorOf(q).fill}"><span class="tbc-who">${esc(U.nameOf(q))}${q === starter ? ' <span class="muted">(built)</span>' : ''}</span>${what}</li>`;
    }).join('') + `</ul>`;
  }

  // ------------------------------------------------------------ the ballot (train_bid)
  function ballot(d, st, me) {
    const pl = st.players[me];
    const key = 'bid:' + st.seq;
    if (!ui.tbcBid || ui.tbcBid.key !== key) ui.tbcBid = { key, wool: 0, wheat: 0 };
    const b = ui.tbcBid;
    const n = b.wool + b.wheat;
    const w = (st.vote && st.vote.wagons) || 1;
    const step = (k) => `<div class="tbc-step r-${k}"><button class="btn small" data-act="tbc-step" data-k="${k}" data-d="-1" ${b[k] > 0 ? '' : 'disabled'} aria-label="One ${low(k)} less">−</button>` +
      `<span class="tbc-stepv">${icon(k)}<b>${b[k]}</b><small>of ${pl.hand[k]} ${low(k)}</small></span>` +
      `<button class="btn small" data-act="tbc-step" data-k="${k}" data-d="1" ${b[k] < pl.hand[k] ? '' : 'disabled'} aria-label="One ${low(k)} more">+</button></div>`;
    const r0 = lastRound(st);
    const builder = r0 && r0.p != null ? r0.p : U.actor(st);
    const body = `<div class="tbc-head">${wagonSvg(54)}<p>${builder === me ? 'You built' : esc(U.nameOf(builder)) + ' built'} this ${st.p2 != null ? 'part of the turn' : 'turn'}, so ${w > 1 ? '2 wagons join' : 'a wagon joins'} the merchant trains. ` +
      `Bid wool and wheat: each card is one vote, and the cards go to the supply whatever happens.</p></div>` +
      `<p class="dlg-label">Your bid</p><div class="tbc-steps">${VR.map(step).join('')}<p class="tbc-total"><b>${n}</b> ${n === 1 ? 'vote' : 'votes'}</p></div>` +
      `<p class="dlg-label">Bids so far</p>${bidsList(st, me, n ? 'you: ' + plural(n, 'vote') : 'you')}` +
      `<p class="muted small tbc-rules">${w > 1 ? 'Two players: more votes than your rival and you place both wagons, on two different trains; a tie and you each place one, the active player first.'
        : 'More than half of all votes: that player places the wagon. Otherwise everyone who bid names a spot on the board; the spot with the most votes gets the wagon; if that ties, whoever bid most places it; if that ties too, the active player.'}</p>`;
    return {
      title: 'Voting round: bid for the wagon', peekable: true, cls: 'tbc-dialog',
      body, actions: btn('No bid', 'tbc-bid', '', 'data-z="1"') + btn(n ? 'Bid ' + plural(n, 'vote') : 'Bid', 'tbc-bid', 'primary', n ? '' : 'disabled'),
    };
  }

  // ------------------------------------------------------------ board
  function layers(ctx, st) {
    const out = { marks: '', edges: '', pieces: '', top: '' };
    const T = ctx.T, f = ctx.f;
    const L = st.layout || {};
    const trains = st.trains || [];
    const wagons = st.wagons || {};
    const badge = (x, y, i, extra) => `<g transform="translate(${f(x)},${f(y)})" class="tbc-badge">${extra || ''}<circle r="10.5" fill="${TCOL[i % TCOL.length]}" stroke="#2f3439" stroke-width="1.8"/><text y="4.2" text-anchor="middle" class="tbc-badge-n">${i + 1}</text></g>`;
    // the starting edges at the watering hole, while their train has not left
    (L.trainStarts || []).forEach((s, i) => {
      const tr = trains[i];
      if (!T.edges[s.e] || (tr && tr.edges.length)) return;
      const ed = T.edges[s.e];
      const a = T.verts[s.v === ed.a ? ed.a : ed.b], b = T.verts[s.v === ed.a ? ed.b : ed.a];
      const ax = a.x * ctx.S, ay = a.y * ctx.S, bx = b.x * ctx.S, by = b.y * ctx.S;
      out.marks += `<g class="tbc-start"><title>Merchant train ${i + 1} starts here, on its way out of the watering hole</title>` +
        `<line x1="${f(ax + (bx - ax) * 0.18)}" y1="${f(ay + (by - ay) * 0.18)}" x2="${f(ax + (bx - ax) * 0.82)}" y2="${f(ay + (by - ay) * 0.82)}" class="tbc-rail"/>` +
        `<line x1="${f(ax + (bx - ax) * 0.18)}" y1="${f(ay + (by - ay) * 0.18)}" x2="${f(ax + (bx - ax) * 0.82)}" y2="${f(ay + (by - ay) * 0.82)}" class="tbc-rail-ties"/>` +
        badge(ax + (bx - ax) * 0.5, ay + (by - ay) * 0.5, i) + `</g>`;
    });
    // the front (or the end) of each train
    trains.forEach((tr, i) => {
      if (!tr.edges.length || !T.verts[tr.head]) return;
      const last = T.edges[tr.edges[tr.edges.length - 1]];
      const from = T.verts[last.a === tr.head ? last.b : last.a], h = T.verts[tr.head];
      const ang = Math.atan2(h.y - from.y, h.x - from.x);
      const x = h.x * ctx.S + Math.cos(ang) * 13, y = h.y * ctx.S + Math.sin(ang) * 13;
      if (tr.ended) {
        out.pieces += `<g class="tbc-end"><title>Merchant train ${i + 1} has ended here</title><g transform="translate(${f(x)},${f(y)}) rotate(${f(ang * D)})"><rect x="-3" y="-10" width="6" height="20" rx="1.5" fill="#b3202d" stroke="#2f3439" stroke-width="1.4"/></g>${badge(x + Math.cos(ang) * 11, y + Math.sin(ang) * 11, i)}</g>`;
      } else {
        out.pieces += `<g class="tbc-head"><title>The front of merchant train ${i + 1}: the next wagon of this train joins here</title>` +
          `<g transform="translate(${f(x)},${f(y)}) rotate(${f(ang * D)})"><path d="M-2 -7L9 0L-2 7Z" fill="${TCOL[i % TCOL.length]}" stroke="#2f3439" stroke-width="1.4" stroke-linejoin="round"/></g>${badge(x + Math.cos(ang) * 16, y + Math.sin(ang) * 16, i)}</g>`;
      }
    });
    // +1 VP: buildings between two wagons
    st.buildings.forEach((b, v) => {
      if (!b || wagonEdgesAt(st, v) < 2) return;
      out.top += `<g class="tbc-vp" transform="translate(${f(+ctx.vx(v) + 14)},${f(+ctx.vy(v) - 22)})"><title>${esc(ctx.nameOf(b.p))}'s ${b.type} stands between two wagons: +1 VP</title>` +
        `<circle r="10" fill="#f2c53a" stroke="#6e4c06" stroke-width="1.5"/><text y="3.8" text-anchor="middle" class="tbc-vp-n">+1</text></g>`;
    });
    // +1 road length where a wagon stands on a road
    for (const k of Object.keys(wagons)) {
      const e = +k, p = st.roads[e];
      if (p == null || !T.edges[e]) continue;
      const ed = T.edges[e], a = T.verts[ed.a], b = T.verts[ed.b];
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      const c = ctx.colorOf(p);
      out.top += `<g class="tbc-rl" transform="translate(${f(+ctx.ex(e) + nx * 17)},${f(+ctx.ey(e) + ny * 17)})"><title>This wagon stands on ${esc(ctx.nameOf(p))}'s road: it counts 2 for Longest Route</title>` +
        `<rect x="-11" y="-7" width="22" height="14" rx="7" fill="${c.fill}" stroke="${c.line}" stroke-width="1.4"/><text y="3.6" text-anchor="middle" class="tbc-rl-n" fill="${c.text || '#fff'}">×2</text></g>`;
    }
    // votes already cast, and ghost wagons where yours may go
    if (st === U.state) {
      const d = U.safe(() => E().decision(st), {});
      if (st.vote && st.vote.votes) {
        const at = {};
        for (const q of Object.keys(st.vote.votes)) {
          const c = st.vote.votes[q];
          const e = c.e;
          const k = at[e] = (at[e] || 0) + 1;
          const n = (st.vote.bids && st.vote.bids[q]) || 0;
          const col = ctx.colorOf(+q);
          out.top += `<g class="tbc-ballot-mk" transform="translate(${f(+ctx.ex(e) - 12 + k * 12)},${f(+ctx.ey(e) - 22)})"><title>${esc(ctx.nameOf(+q))} votes here with ${n} vote${n === 1 ? '' : 's'}</title>` +
            `<rect x="-8" y="-8" width="16" height="16" rx="3" fill="${col.fill}" stroke="${col.line}" stroke-width="1.4"/><text y="4" text-anchor="middle" class="tbc-vote-n" fill="${col.text || '#fff'}">${n}</text></g>`;
        }
      }
      if (d.player === U.me && (d.type === 'train_vote' || d.type === 'train_place')) {
        for (const s of spotsFor(st, d)) {
          const tr = trains[s.train];
          const ed = T.edges[s.e];
          if (!ed || !tr) continue;
          const fromV = tr.edges.length ? tr.head : (ed.a === tr.origin ? ed.a : ed.b);
          const toV = fromV === ed.a ? ed.b : ed.a;
          const rot = Math.atan2(T.verts[toV].y - T.verts[fromV].y, T.verts[toV].x - T.verts[fromV].x) * D;
          out.edges += `<g class="tbc-ghost" transform="translate(${ctx.ex(s.e)},${ctx.ey(s.e)})">${Art.tradeWagon(rot)}</g>`;
        }
      }
    }
    return out;
  }

  function targets(st, d, me) {
    if (d.player !== me || (d.type !== 'train_vote' && d.type !== 'train_place')) return null;
    const t = { verts: {}, edges: {}, hexes: {} };
    const list = spotsFor(st, d);
    const verb = d.type === 'train_vote' ? 'Vote for a wagon here' : 'Place the wagon here';
    for (const s of list) {
      const prev = t.edges[s.e];
      t.edges[s.e] = { kind: 'tbc-spot', label: prev ? prev.label + ' / ' + trainName(s.train) : verb + ': merchant ' + trainName(s.train) };
    }
    const mk = (s) => (d.type === 'train_vote' ? { t: 'vote', train: s.train, e: s.e } : { t: 'place_wagon', train: s.train, e: s.e });
    t.onE = (e) => {
      const here = list.filter((s) => s.e === e).map(mk);
      if (here.length) U.chooseAmong(here, 'Which merchant train?');
    };
    return t;
  }

  function lastWhy(st) {
    const r = lastRound(st);
    return r && r.outcome.length ? r.outcome[r.outcome.length - 1] : '';
  }
  function banner(st, d, me) {
    if (d.type === 'train_bid') return { title: 'Voting round: bid for the wagon', detail: 'Choose your bid of wool and wheat in the ballot.' };
    if (d.type === 'train_vote') {
      const n = (st.vote && st.vote.bids && st.vote.bids[me]) || 0;
      const tot = Object.values((st.vote && st.vote.bids) || {}).reduce((s, x) => s + x, 0);
      return {
        title: 'Vote: where should the wagon go?',
        detail: 'Nobody holds more than half of the ' + tot + ' votes. Click a glowing spot to put all your ' + plural(n, 'vote') + ' there; the spot with the most votes gets the wagon.' +
          ` <span class="tbc-binline">${bidsInline(st)}</span>`,
        btns: btn('View ballot', 'tbc-ballot', 'small'),
      };
    }
    if (d.type === 'train_place') {
      const why = toYou(lastWhy(st), me);
      const many = d.count > 1;
      return {
        title: many ? 'Place 2 wagons' : 'Place the wagon',
        detail: (why ? esc(why) + ' ' : '') + 'Click a glowing spot: a train starts at the watering hole or grows at its front.' +
          (d.distinct && d.exclude && d.exclude.length ? ' This one must join a different train.' : d.distinct ? ' The two wagons go on different trains.' : ''),
      };
    }
    return null;
  }
  function bidsInline(st) {
    const vb = (st.vote && st.vote.bids) || {};
    return Object.keys(vb).filter((q) => vb[q] > 0).map((q) => U.pname(+q) + ' ' + vb[q]).join(' · ');
  }

  // ------------------------------------------------------------ the panel
  function panel(st, me, d) {
    const trains = st.trains || [];
    const L = st.layout || {};
    let s = '';
    if (built(st) && st.phase !== 'over' && !st.vote) {
      const a = U.actor(st), part = st.p2 != null ? 'part' : 'turn';
      s += `<div class="tbc-coming${a === me ? ' mine' : ''}">${wagonSvg(34)}<p>${a === me ? '<b>A wagon is coming.</b> You built this ' + part + ': when you end it, everyone bids wool and wheat for where the next wagon goes' + (st.p2 != null ? ', and you are the active player of that vote.' : '.')
        : '<b>' + esc(U.nameOf(a)) + ' built this ' + part + ':</b> a voting round for a wagon follows their ' + part + '.'}</p></div>`;
    }
    if (st.vote) s += `<div class="tbc-coming live">${wagonSvg(34)}<div><p><b>Voting round in progress</b> (${st.vote.wagons > 1 ? '2 wagons' : '1 wagon'}).</p>${bidsList(st, me)}</div></div>`;
    s += `<div class="tbc-supply">${wagonSvg(44)}<p><b>${st.wagonsLeft}</b> of ${total(st)} wagons in the supply${trains.length > 3 ? ' · ' + trains.length + ' trains, three from each watering hole' : ''}</p></div>`;
    s += `<ul class="tbc-trains">` + trains.map((tr, i) => {
      const status = tr.ended ? 'ended' : !tr.edges.length ? 'not started' : 'running';
      const hole = L.wateringHoles && L.trainStarts && L.trainStarts[i] ? ' <span class="muted small">hole ' + (L.trainStarts[i].holeIndex + 1) + '</span>' : '';
      return `<li><span class="tbc-dot" style="--tc:${TCOL[i % TCOL.length]}">${i + 1}</span><span>Train ${i + 1}${hole}</span><b>${plural(tr.edges.length, 'wagon')}</b><span class="tbc-st ${tr.ended ? 'ended' : ''}">${status}</span></li>`;
    }).join('') + `</ul>`;
    // what the wagons are worth to you
    let between = 0;
    st.buildings.forEach((b, v) => { if (b && b.p === me && wagonEdgesAt(st, v) >= 2) between++; });
    const onRoads = Object.keys(st.wagons || {}).filter((e) => st.roads[e] === me).length;
    const len = (st.roadLen && st.roadLen[me]) || 0;
    s += `<ul class="tbc-mine"><li><span class="tbc-vpmk">+1</span><span>${plural(between, 'building')} of yours between two wagons: <b>+${between} VP</b></span></li>` +
      `<li><span class="tbc-rlmk">×2</span><span>${plural(onRoads, 'wagon')} on your roads, each counting 2 for Longest Route: your longest route is <b>${len}</b></span></li></ul>`;
    // the latest round, settled
    const r = lastRound(st);
    if (r && !r.live) {
      const placed = r.placed.map((x) => (x.p != null ? esc(U.nameOf(x.p)) + ' placed' : 'The vote placed') + ' a wagon on train ' + (x.train + 1)).join('; ');
      s += `<details class="tbc-last"><summary>Last voting round (turn ${r.turn})</summary>${bidsList(st, -1)}` +
        `<p class="small">${r.outcome.map(esc).join(' ')}${placed ? ' ' + placed + '.' : ''}</p></details>`;
    }
    return s;
  }

  function standings(st, p) {
    let s = '';
    if (st.vote && st.vote.bids && st.vote.bids[p] != null) s += `<span class="tag" title="Votes bid in this voting round">${icon('train', 'sm')} bid ${plural(st.vote.bids[p], 'vote')}</span>`;
    else if (!st.vote && built(st) && U.actor(st) === p && st.phase !== 'over') s += `<span class="tag good" title="Built this turn: a wagon vote follows">${icon('train', 'sm')} wagon vote after this turn</span>`;
    return s ? `<div class="prow-tags">${s}</div>` : '';
  }

  function logIcon(en) {
    if (en.kind === 'build' && en.piece === 'wagon') return `<span class="tbc-li">${icon('train', 'sm')}</span>`;
    if (en.kind === 'vote') return `<span class="tbc-li">${en.bid ? VR.map((k) => (en.bid[k] ? icon(k, 'sm') : '')).join('') : icon('train', 'sm')}</span>`;
    return '';
  }
  function onLog(list, st, me) {
    for (const en of list) {
      if (en.kind === 'vote' && en.votes == null && en.train == null && en.text) {
        U.toastHTML(`${wagonSvg(28)}<span>${esc(toYou(en.text, me))}</span>`, en.p === me ? 'good' : '');
      } else if (en.kind === 'build' && en.piece === 'wagon') {
        U.toastHTML(`${wagonSvg(28)}<span>${en.p != null ? esc(en.p === me ? 'You add' : U.nameOf(en.p) + ' adds') : 'The vote adds'} a wagon to merchant train ${en.train + 1}.</span>`, '');
      } else if (en.kind === 'info' && en.train != null) U.toast(en.text, '');
    }
  }

  const ACT = {
    'tbc-step'(ds) {
      const b = ui.tbcBid, st = U.state;
      if (!b) return;
      const h = st.players[U.me].hand;
      b[ds.k] = Math.max(0, Math.min(h[ds.k], b[ds.k] + parseInt(ds.d, 10)));
      ui.keepScroll = true;
      U.render();
    },
    'tbc-bid'(ds) {
      const b = ui.tbcBid || { wool: 0, wheat: 0 };
      U.act(ds.z ? { t: 'bid', wool: 0, wheat: 0 } : { t: 'bid', wool: b.wool, wheat: b.wheat });
    },
    'tbc-ballot'() { ui.modal = { type: 'tbc-ballot' }; U.render(); },
    'tbc-info'() { U.toast('You built a settlement or city this turn: when you end your turn, a voting round places a wagon on the merchant trains.', ''); },
  };

  U.scenarios.caravans = {
    claims: ['train_bid', 'train_vote', 'train_place'],
    botVerb: { train_bid: 'is weighing a bid for the wagon', train_vote: 'is voting where the wagon goes', train_place: 'is placing the wagon' },
    layers, targets, banner, standings, logIcon, onLog, ACT,
    decisions: { train_bid: ballot, train_vote: () => null, train_place: () => null },
    modals: {
      'tbc-ballot': (m, st, me) => ({
        title: 'The voting round', cls: 'tbc-dialog',
        body: `<p>Bids placed (each card is one vote):</p>${bidsList(st, me)}<p class="muted small">Click a glowing spot on the board to cast your votes.</p>`,
        actions: btn('Back to the board', 'close-modal', 'primary'),
      }),
    },
    actions(st, me, d) {
      if (d.type !== 'main' || d.player !== me || !built(st)) return [];
      return [{ label: 'Wagon vote after this turn', icon: 'train', banner: true, run: ACT['tbc-info'] }];
    },
    panels: (st, me, d) => [{ id: 'tbc-trains', title: 'Merchant trains', note: st.wagonsLeft + ' wagons left', html: panel(st, me, d) }],
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
