/* Traders & Barbarians — table plug-in for "Fishing on Catan" (TB.UI.scenarios.fishing).
 * Your fish tokens face up in a panel beside the player aid of the five fish actions (2 chase the robber,
 * 3 steal, 4 take a resource, 5 free road, 7 free development card): a click opens a payment picker (which
 * tokens to hand in, the cheapest by default, a warning when fish would be lost), then the target (a rival,
 * a resource, or a path on the board). The old boot: shown face up by its holder (panel and standings, with
 * the higher target) and given away from the panel. The 7-token swap is a dialog of its own. Catches are
 * announced with token art; the grounds and the lake glow when their number comes up. Rivals' tokens are
 * only ever shown face down. */
(function (root) {
  'use strict';
  const TB = root.TB;
  const U = TB && TB.UI;
  if (!U || !TB.Art) return;
  const Art = TB.Art;
  const E = () => TB.E;
  const SC = () => TB.SC.fishing;
  const ui = U.ui, esc = U.esc, icon = Art.icon, btn = U.btn, plural = U.plural, low = U.low;
  const RES = TB.RES, LABEL = TB.LABEL;

  const ACTS = [
    { what: 'remove_robber', name: 'Chase the robber', text: 'The robber leaves the board until the next 7 or knight.', ic: 'robber' },
    { what: 'steal', name: 'Steal a resource', text: 'Take 1 random resource card from a player of your choice.', ic: 'swap' },
    { what: 'take', name: 'Take a resource', text: '1 resource of your choice from the supply.', ic: 'cards' },
    { what: 'road', name: 'Build a free road', text: 'Place a road anywhere you could build one.', ic: 'road' },
    { what: 'dev', name: 'Free development card', text: 'Draw the top card; play it from your next turn.', ic: 'devcard' },
  ];
  const ACT_OF = {};
  for (const a of ACTS) ACT_OF[a.what] = a;

  // token pictures: value 1|2|3, 0 = face down, 'boot'
  const tokArt = (v) => (v === 'boot' ? Art.boot() : Art.fishToken(v === '?' ? 0 : v || 0));
  const tok = (v, size, cls) => Art.standalone(tokArt(v), 17, size, size, 'tbf-tok-svg ' + (cls || ''));
  U.tbfToken = tok;
  // a toast that may carry pictures (the core toast is plain text)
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

  const lakesOf = (st) => { const L = st.layout || {}; return L.lakes || (L.lake != null ? [L.lake] : []); };
  const myTurn = (st, d, me) => d.player === me && st.phase !== 'over' && (d.type === 'main' || d.type === 'preroll');
  const fishSum = (f) => f.reduce((s, x) => s + (typeof x === 'number' ? x : 0), 0);
  const costOf = (st, me, what) => U.safe(() => SC().fishCost(st, me, what), TB.FISH_COST[what]);
  const fishActs = (st) => U.safe(() => E().actions(st), []).filter((a) => a.t === 'fish');

  // why a fish action cannot be taken now ('' when it can)
  function whyNot(st, me, d, what) {
    if (!myTurn(st, d, me)) return 'Fish are spent on your own turn.';
    const pl = st.players[me];
    const c = costOf(st, me, what);
    if (fishSum(pl.fish) < c) return 'You need ' + c + ' fish; you have ' + fishSum(pl.fish) + '.';
    if (fishActs(st).some((a) => a.what === what)) return '';
    switch (what) {
      case 'remove_robber': return 'The robber is not on the board.';
      case 'steal': return 'Nobody else holds a resource card.';
      case 'take': return 'The supply is out of every resource.';
      case 'road': return E().pieces(st, me).roads <= 0 ? 'You have no roads left.' : 'No open path touches your roads or buildings.';
      case 'dev': return 'The development deck is empty.';
    }
    return 'Not possible right now.';
  }

  // indices into the hand for a payment of values
  function indicesFor(fish, values) {
    const used = {};
    const out = [];
    for (const v of values || []) {
      const i = fish.findIndex((x, j) => x === v && !used[j]);
      if (i >= 0) { used[i] = 1; out.push(i); }
    }
    return out;
  }
  // a payment check in words: {ok, cls, text}
  function payState(fish, sel, cost) {
    const vals = sel.map((i) => fish[i]);
    const s = fishSum(vals);
    if (!vals.length) return { ok: false, cls: 'warn', text: 'Choose the tokens to hand in.' };
    if (s < cost) return { ok: false, cls: 'warn', text: 'Chosen ' + s + ' of ' + cost + ' fish: add ' + (cost - s) + ' more.' };
    const min = Math.min.apply(null, vals);
    if (s - min >= cost) return { ok: false, cls: 'warn', text: 'The ' + min + '-fish token is not needed: leave it in your hand.' };
    if (s > cost) return { ok: true, cls: 'over', text: 'You hand in ' + s + ' fish for a ' + cost + '-fish action: ' + plural(s - cost, 'fish', 'fish') + ' will be lost (there is no change).' };
    return { ok: true, cls: 'good', text: 'Exactly ' + cost + ' fish.' };
  }

  // ------------------------------------------------------------ panels
  function tokensRow(fish, size) {
    const sorted = fish.slice().sort((a, b) => b - a);
    return sorted.map((v) => `<span class="tbf-tk" title="A token with ${v} fish">${tok(v, size)}<i>${v}</i></span>`).join('');
  }
  function fishPanel(st, me, d) {
    const pl = st.players[me];
    const total = fishSum(pl.fish);
    let s = `<div class="tbf-hold"><div class="tbf-row">${pl.fish.length ? tokensRow(pl.fish, 34) : '<span class="muted small">No fish yet. Buildings on the shore of the lake or beside a fishing ground catch fish when its number comes up.</span>'}` +
      (pl.boot ? `<span class="tbf-tk tbf-boot" title="The old boot: you need 1 more point to win">${tok('boot', 34)}</span>` : '') + `</div>` +
      `<p class="tbf-count"><b>${total}</b> fish on ${plural(pl.fish.length, 'token')} <span class="muted">· at most ${TB.FISH_MAX} tokens (the boot does not count) · fish cannot be stolen, traded or lost to a 7</span></p></div>`;
    // the player aid
    s += `<p class="dlg-label">Spend fish (on your turn, each action paid separately)</p><div class="tbf-aid">`;
    for (const a of ACTS) {
      const c = costOf(st, me, a.what);
      const why = whyNot(st, me, d, a.what);
      s += `<button class="tbf-act${why ? '' : ' ready'}" data-act="tbf-open" data-what="${a.what}" ${why ? `aria-disabled="true" data-why="${esc(a.name + ': ' + why)}"` : ''}>` +
        `<span class="tbf-cost" title="${c} fish">${tok(Math.min(3, c), 26)}<b>${c}</b></span>` +
        `<span class="tbf-txt"><strong>${icon(a.ic, 'sm')} ${a.name}</strong><small>${esc(why && /own turn/.test(why) ? a.text : why || a.text)}</small></span></button>`;
    }
    s += `</div>`;
    // the old boot
    const holder = st.players.find((p) => p.boot);
    if (pl.boot) {
      const targets = myTurn(st, d, me) ? U.safe(() => E().actions(st), []).filter((a) => a.t === 'give_boot') : [];
      s += `<div class="tbf-bootbox">${Art.awardSvg('oldBoot', 40)}<div><p><b>You hold the old boot.</b> You need ${E().target(st, me)} points to win, 1 more than the others. ` +
        `On your turn you may hand it to a player with at least as many points showing as you.</p><div class="tbf-give">` +
        (targets.length ? targets.map((a) => btn(`Give to ${esc(U.nameOf(a.to))} <span class="muted">${U.visibleVP(st, a.to)} VP</span>`, 'tbf-boot', 'small', `data-p="${a.to}"`)).join('')
          : `<span class="muted small">${myTurn(st, d, me) ? 'Nobody has as many points as you showing: you must keep it for now.' : 'You can give it away on your turn.'}</span>`) + `</div></div></div>`;
    } else if (holder) {
      s += `<p class="tbf-bootline">${tok('boot', 22)} ${U.pname(holder.id)} holds the old boot and needs ${E().target(st, holder.id)} points to win.</p>`;
    }
    // the robber
    const rob = st.robber;
    s += `<p class="tbf-robber">${icon('robber', 'sm')} ${rob >= 0 ? 'The robber stands on the ' + esc(U.hexWord(rob)) + (lakesOf(st).includes(rob) ? ': no fish from that lake' : '') + '. 2 fish send it off the board.' : 'The robber is off the board: no hex is blocked. It comes back with the next 7 or knight.'}</p>`;
    const sup = (st.fishSupply || []).length, dis = (st.fishDiscard || []).length;
    s += `<p class="muted small tbf-supply">${tok(0, 18)} ${plural(sup, 'token')} face down in the supply · ${dis} spent face up${!sup && dis ? ' (shuffled back in at the next catch)' : ''}</p>`;
    return s;
  }

  // ------------------------------------------------------------ the payment picker
  function openPay(what) {
    const st = U.state, me = U.me;
    const why = whyNot(st, me, E().decision(st), what);
    if (why) { U.toast(why, ''); return; }
    const pl = st.players[me];
    const best = SC().bestPay(pl.fish, costOf(st, me, what)) || [];
    const opts = fishActs(st).filter((a) => a.what === what);
    ui.mode = null;
    ui.modal = {
      type: 'tbf-pay', what, sel: indicesFor(pl.fish, best), fishKey: pl.fish.join(','),
      target: what === 'steal' && opts.length === 1 ? opts[0].target : null, res: null,
    };
    U.render();
  }
  function payModal(m, st, me) {
    const pl = st.players[me];
    if (m.fishKey !== pl.fish.join(',')) { m.sel = indicesFor(pl.fish, SC().bestPay(pl.fish, costOf(st, me, m.what)) || []); m.fishKey = pl.fish.join(','); }
    const A = ACT_OF[m.what];
    const cost = costOf(st, me, m.what);
    const ps = payState(pl.fish, m.sel, cost);
    const order = pl.fish.map((v, i) => i).sort((a, b) => pl.fish[b] - pl.fish[a]);
    let body = `<div class="tbf-head"><span class="tbf-cost big">${tok(Math.min(3, cost), 40)}<b>${cost}</b></span><div><strong>${icon(A.ic, 'sm')} ${A.name}</strong><p class="muted">${A.text}</p></div></div>`;
    body += `<p class="dlg-label">Hand in <span class="muted">(click a token to add or take it back)</span></p><div class="tbf-pick">` +
      order.map((i) => `<button class="tbf-tok${m.sel.includes(i) ? ' on' : ''}" data-act="tbf-tok" data-i="${i}" aria-pressed="${m.sel.includes(i)}" title="${pl.fish[i]} fish">${tok(pl.fish[i], 40)}<i>${pl.fish[i]}</i></button>`).join('') + `</div>` +
      `<p class="tbf-paynote ${ps.cls}">${esc(ps.text)} ${btn('Cheapest', 'tbf-cheap', 'small')}</p>`;
    const opts = fishActs(st).filter((a) => a.what === m.what);
    let ready = ps.ok;
    let go = 'Spend ' + fishSum(m.sel.map((i) => pl.fish[i])) + ' fish';
    if (m.what === 'steal') {
      const tg = opts.map((a) => a.target);
      body += `<p class="dlg-label">Steal from</p><div class="choices row">` + st.players.filter((p) => p.id !== me).map((p) => {
        const ok = tg.includes(p.id);
        return `<button class="choice${m.target === p.id ? ' on' : ''}" data-act="tbf-target" data-p="${p.id}" ${ok ? '' : 'disabled'}>${U.pname(p.id)}<span class="muted">${plural(U.handSize(st, p.id), 'card')} · ${U.visibleVP(st, p.id)} VP</span></button>`;
      }).join('') + `</div>`;
      ready = ready && m.target != null && tg.includes(m.target);
    } else if (m.what === 'take') {
      const rs = opts.map((a) => a.res);
      body += `<p class="dlg-label">Take from the supply</p><div class="chips">` + RES.map((k) =>
        `<button class="chip pickable r-${k}${m.res === k ? ' on' : ''}" data-act="tbf-res" data-k="${k}" ${rs.includes(k) ? '' : 'disabled'} title="${LABEL[k]}: ${st.supply[k]} in the supply">${icon(k)}<b>${st.supply[k]}</b><span>${LABEL[k]}</span></button>`).join('') + `</div>`;
      ready = ready && rs.includes(m.res);
    } else if (m.what === 'road') {
      body += `<p class="noteline">Next, click a glowing path on the board for your road. ${plural(opts.length, 'path')} ${opts.length === 1 ? 'is' : 'are'} open to you.</p>`;
      go = 'Choose the path on the board';
    } else if (m.what === 'remove_robber') {
      body += `<p class="noteline">The robber now stands on the ${esc(U.hexWord(st.robber))}.</p>`;
    } else if (m.what === 'dev') {
      body += `<p class="noteline">${plural((st.devDeck || []).length, 'card')} left in the deck.</p>`;
    }
    return {
      title: esc(A.name) + ' for ' + cost + ' fish', body, cls: 'tbf-dialog',
      actions: btn('Cancel', 'close-modal') + btn(go, 'tbf-go', 'primary', ready ? '' : 'disabled'),
    };
  }

  // ------------------------------------------------------------ the 7-token swap
  function swapModal(d, st, me) {
    const pl = st.players[me];
    const vals = Array.from(new Set(pl.fish)).sort();
    return {
      title: 'Seven fish tokens: swap one?', peekable: true, cls: 'tbf-dialog',
      body: `<p>You already hold ${TB.FISH_MAX} fish tokens, the most you may keep. Once a turn you may throw one back onto the spent pile and draw a new one face down instead; then you catch nothing more this time.</p>` +
        `<p class="dlg-label">Your tokens</p><div class="tbf-row">${tokensRow(pl.fish, 34)}</div>` +
        `<p class="dlg-label">Throw back</p><div class="tbf-swaps">` +
        vals.map((v) => `<button class="choice tbf-swap" data-act="tbf-swap" data-v="${v}">${tok(v, 34)}<span>a ${v}-fish token</span></button>`).join('') + `</div>`,
      actions: btn('Keep my tokens', 'tbf-swap', 'primary', 'data-v="skip"'),
    };
  }

  // ------------------------------------------------------------ board
  function layers(ctx, st) {
    const out = { marks: '', top: '' };
    const L = st.layout || {};
    const T = ctx.T;
    const pulse = ctx.view && ctx.view.pulseNum;
    if (!pulse) return out;
    const catchAt = (v) => {
      const b = st.buildings[v];
      if (!b || b.p >= st.players.length) return '';
      const n = b.type === 'city' ? 2 : 1;
      return `<g class="tbf-catch" transform="translate(${ctx.f(+ctx.vx(v) - 16)},${ctx.f(+ctx.vy(v) - 20)})"><title>${esc(ctx.nameOf(b.p))} catches ${n} fish token${n > 1 ? 's' : ''}</title><g class="tbf-catch-in">` +
        `<circle r="9.5" class="tbf-catch-bg"/><g transform="scale(.42)">${Art.fishToken(0)}</g>${n > 1 ? '<text x="8" y="-5" class="tbf-catch-n">×2</text>' : ''}</g></g>`;
    };
    for (const g of L.fishGrounds || []) {
      if (g.num !== pulse) continue;
      const nv = T.verts[g.notch], sh = T.hexes[g.hex];
      if (!nv || !sh) continue;
      const rot = (Math.atan2(nv.y - sh.y, nv.x - sh.x) * 180) / Math.PI - 90;
      const r = (rot * Math.PI) / 180, dy = -30;
      const x = +ctx.vx(g.notch) - Math.sin(r) * dy, y = +ctx.vy(g.notch) + Math.cos(r) * dy;
      out.marks += `<g class="tbf-glow" transform="translate(${ctx.f(x)},${ctx.f(y)})"><title>Fishing ground ${g.num} is fishing</title><g class="tbf-glow-in"><circle r="30" class="tbf-glow-ring"/><circle r="22" class="tbf-glow-ring two"/></g></g>`;
      for (const v of g.verts) out.top += catchAt(v);
    }
    // the lake (two of them on the 5–6 and 7–8 islands), each with its own numbers
    for (const lake of lakesOf(st)) {
      if (!(lake >= 0 && st.hexes[lake] && E().hexNums(st.hexes[lake]).includes(pulse) && st.robber !== lake)) continue;
      out.marks += `<g class="tbf-glow" transform="translate(${ctx.hx(lake)},${ctx.hy(lake)})"><title>The lake is fishing</title><g class="tbf-glow-in"><polygon points="${Art.hexPoints(ctx.S - 4)}" class="tbf-glow-hex"/></g></g>`;
      for (const v of T.hexes[lake].v) out.top += catchAt(v);
    }
    return out;
  }

  function targets(st, d, me) {
    const m = ui.mode;
    if (!m || m.type !== 'tbf-road' || !myTurn(st, d, me)) return null;
    const t = { verts: {}, edges: {}, hexes: {} };
    for (const a of fishActs(st)) if (a.what === 'road') t.edges[a.e] = { ghost: true, label: 'Build your fish road here' };
    t.onE = (e) => { const pay = m.pay; ui.mode = null; U.act({ t: 'fish', what: 'road', e, pay }); };
    return t;
  }

  function banner(st, d, me) {
    if (d.type === 'fish_swap') return { title: 'Seven fish tokens: swap one?', detail: 'Throw one token back and draw a new one, or keep what you have.' };
    if (ui.mode && ui.mode.type === 'tbf-road' && myTurn(st, d, me)) {
      return {
        title: 'Fish road: click a glowing path',
        detail: 'You pay ' + fishSum(ui.mode.pay || []) + ' fish when you place it. The usual road rules apply.',
        btns: btn('Cancel', 'mode-off') + (d.type === 'main' ? btn('End turn', 'end', 'primary') : ''),
      };
    }
    return null;
  }

  // ------------------------------------------------------------ standings and log
  function standings(st, p) {
    const pl = st.players[p];
    if (!pl || !Array.isArray(pl.fish)) return '';
    const mine = p === U.me;
    const toks = pl.fish.map((v) => tok(mine ? v : 0, 16)).join('');
    const boot = pl.boot ? `<span class="tbf-sboot" title="The old boot: ${esc(pl.name)} needs ${E().target(st, p)} points to win">${Art.awardSvg('oldBoot', 17)}<b>+1 to win</b></span>` : '';
    if (!toks && !boot) return '';
    return `<div class="tbf-srow" title="${mine ? 'Your fish tokens' : 'Fish tokens, face down'}">${toks}${boot}</div>`;
  }
  function logIcon(en, st, me) {
    if (en.kind !== 'fish') return '';
    if (en.boot) return `<span class="tbf-li">${tok('boot', 14)}</span>`;
    if (en.spent) return `<span class="tbf-li">${en.spent.map((v) => tok(v, 14)).join('')}</span>`;
    const n = drawCount(en);
    if (n) {
      const vals = en.p === me ? drawnValues(en, me) : null;
      return `<span class="tbf-li">${(vals || new Array(n).fill(0)).map((v) => tok(v, 14)).join('')}</span>`;
    }
    return '';
  }
  // how many tokens a catch line draws (its `n` field is not to be trusted: the log numbers its lines with it)
  function drawCount(en) {
    const m = en.kind === 'fish' && / draws (\d+) fish token/.exec(en.text || '');
    return m ? parseInt(m[1], 10) : 0;
  }
  // the values of a catch, read from your own copy of the log line ("(2, 3 fish)")
  function drawnValues(en, me) {
    const s = en.secret && en.secret[me];
    const m = s && /\(([\d, ]+) fish\)/.exec(s);
    return m ? m[1].split(',').map((x) => parseInt(x, 10)).filter((x) => x > 0) : null;
  }
  function onLog(list, st, me) {
    for (const en of list) {
      if (en.kind !== 'fish') continue;
      if (en.boot && en.q == null && en.p === me) U.toastHTML(`${tok('boot', 30)}<span>You fish up the old boot! It stays face up: you now need 1 more point to win. Hand it on later to someone with at least your points.</span>`, 'warn');
      else if (en.boot && en.q == null) U.toastHTML(`${tok('boot', 30)}<span>${esc(U.nameOf(en.p))} fishes up the old boot.</span>`, '');
      else if (en.boot && en.q === me) U.toastHTML(`${tok('boot', 30)}<span>${esc(U.nameOf(en.p))} hands you the old boot: you now need 1 more point to win.</span>`, 'warn');
      else if (drawCount(en) && en.p === me) {
        const vals = drawnValues(en, me) || [];
        U.toastHTML(`<span class="tbf-trow">${vals.map((v) => tok(v, 30)).join('')}</span><span>You catch ${plural(vals.length, 'fish token')}: ${fishSum(vals)} fish.</span>`, 'good');
      } else if (en.spent && en.p === me) {
        U.toastHTML(`<span class="tbf-trow">${en.spent.map((v) => tok(v, 26)).join('')}</span><span>${esc(String(en.text).replace(U.nameOf(me) + ' spends', 'You spend'))}</span>`, '');
      } else if (en.p === me && en.secret && en.secret[me] && /throws back/.test(en.secret[me])) {
        U.toast(en.secret[me].replace(U.nameOf(me) + ' throws', 'You throw'), 'good');
      }
    }
  }

  // ------------------------------------------------------------ input
  const ACT = {
    'tbf-open': (ds) => openPay(ds.what),
    'tbf-tok'(ds) {
      const m = ui.modal;
      if (!m || m.type !== 'tbf-pay') return;
      const i = parseInt(ds.i, 10);
      m.sel = m.sel.includes(i) ? m.sel.filter((x) => x !== i) : m.sel.concat([i]);
      ui.keepScroll = true;
      U.render();
    },
    'tbf-cheap'() {
      const m = ui.modal, st = U.state;
      if (!m || m.type !== 'tbf-pay') return;
      const pl = st.players[U.me];
      m.sel = indicesFor(pl.fish, SC().bestPay(pl.fish, costOf(st, U.me, m.what)) || []);
      ui.keepScroll = true;
      U.render();
    },
    'tbf-target'(ds) { if (ui.modal && ui.modal.type === 'tbf-pay') { ui.modal.target = parseInt(ds.p, 10); ui.keepScroll = true; U.render(); } },
    'tbf-res'(ds) { if (ui.modal && ui.modal.type === 'tbf-pay') { ui.modal.res = ds.k; ui.keepScroll = true; U.render(); } },
    'tbf-go'() {
      const m = ui.modal, st = U.state;
      if (!m || m.type !== 'tbf-pay') return;
      const pl = st.players[U.me];
      const pay = m.sel.map((i) => pl.fish[i]).sort((a, b) => b - a);
      if (!payState(pl.fish, m.sel, costOf(st, U.me, m.what)).ok) return;
      ui.modal = null;
      if (m.what === 'road') { ui.mode = { type: 'tbf-road', pay }; U.render(); return; }
      const a = { t: 'fish', what: m.what, pay };
      if (m.what === 'steal') a.target = m.target;
      if (m.what === 'take') a.res = m.res;
      U.act(a);
    },
    'tbf-swap'(ds) { U.act(ds.v === 'skip' ? { t: 'skip' } : { t: 'fish_swap', value: parseInt(ds.v, 10) }); },
    'tbf-boot'(ds) { U.act({ t: 'give_boot', to: parseInt(ds.p, 10) }); },
  };

  U.scenarios.fishing = {
    claims: ['fish', 'give_boot', 'fish_swap', 'tbf-road'],
    botVerb: { fish_swap: 'is deciding whether to swap a fish token' },
    layers,
    panels: (st, me, d) => [{ id: 'tbf-fish', title: 'Fish', note: fishSum(st.players[me].fish) + ' fish' + (st.players[me].boot ? ' · old boot' : ''), html: fishPanel(st, me, d) }],
    decisions: { fish_swap: swapModal },
    modals: { 'tbf-pay': payModal },
    targets, banner, standings, logIcon, onLog, ACT,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
