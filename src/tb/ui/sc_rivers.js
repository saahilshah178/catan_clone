/* Traders & Barbarians — table plug-in for "Rivers of Catan" (TB.UI.scenarios.rivers).
 * A Bridge cost card beside the others (2 brick + 1 wood, bridges left, +3 gold); in bridge mode the open
 * river crossings joined to your network glow with a ghost bridge. A Wealth panel shows your coins, the
 * Wealthiest Catanian (+1 VP) and Poor Catanian (−2 VP) tiles with their holders, everyone's gold, and how
 * gold is earned. The tiles also sit on their holders' rows in the standings. Every gold gain pops up as a
 * coin over the piece that earned it, and your own are announced. */
(function (root) {
  'use strict';
  const TB = root.TB;
  const U = TB && TB.UI;
  if (!U || !TB.Art) return;
  const Art = TB.Art;
  const E = () => TB.E;
  const SC = () => TB.SC.rivers;
  const ui = U.ui, esc = U.esc, icon = Art.icon, btn = U.btn, plural = U.plural;
  const G = TB.RIVER_GOLD || { settlement: 1, road: 1, bridge: 3, wealthiest: 1, poor: -2 };
  const LIMIT = (TB.SC_LIMITS && TB.SC_LIMITS.rivers && TB.SC_LIMITS.rivers.bridges) || 3;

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
  const coin = (n, size) => Art.standalone(Art.coin(n), 13, size, size, 'tbr-coin');
  const myMain = (st, d, me) => d.type === 'main' && d.player === me && st.phase !== 'over';
  const wealth = (st) => U.safe(() => SC().wealth(st), { wealthiest: null, poor: [] });
  const bridgeCost = (st, me) => U.safe(() => E().cost(st, me, 'bridge'), TB.COST.bridge);
  const spots = (st, me) => U.safe(() => SC().bridgeSpots(st, me), []);

  // ------------------------------------------------------------ the bridge cost card
  function bridgeWhy(st, me, d) {
    const left = U.safe(() => E().pieces(st, me).bridges, 0);
    if (!myMain(st, d, me)) return 'Only during your own turn, after rolling';
    if (left <= 0) return 'All ' + LIMIT + ' of your bridges are built';
    const c = bridgeCost(st, me);
    if (!U.afford(st, me, c)) return 'Needs ' + U.listCards(c);
    if (!spots(st, me).length) return 'No open bridge site touches your roads or buildings';
    return '';
  }
  function builds(st, me, d) {
    const left = U.safe(() => E().pieces(st, me).bridges, 0);
    const why = bridgeWhy(st, me, d);
    const on = ui.mode && ui.mode.type === 'tbr-bridge';
    return `<button class="build tbr-build${on ? ' on' : ''}" data-act="mode" data-mode="tbr-bridge" ${why ? `aria-disabled="true" data-why="${esc('Bridge: ' + why.charAt(0).toLowerCase() + why.slice(1))}." title="${esc(why)}"` : 'title="Build a bridge over a river"'}>` +
      `<span class="build-top">${icon('bridge')}<strong>Bridge</strong><em title="Bridges left">${left}/${LIMIT}</em></span>${U.costHTML(bridgeCost(st, me))}` +
      `<span class="build-pts">0 VP · +${G.bridge} gold</span></button>`;
  }

  function targets(st, d, me) {
    if (!ui.mode || ui.mode.type !== 'tbr-bridge' || !myMain(st, d, me)) return null;
    const t = { verts: {}, edges: {}, hexes: {} };
    if (U.afford(st, me, bridgeCost(st, me))) for (const e of spots(st, me)) t.edges[e] = { kind: 'tbr-site', label: 'Build a bridge here: +' + G.bridge + ' gold' };
    t.onE = (e) => U.act({ t: 'build_bridge', e });
    return t;
  }
  function banner(st, d, me) {
    if (!ui.mode || ui.mode.type !== 'tbr-bridge' || !myMain(st, d, me)) return null;
    return {
      title: 'Build a bridge',
      detail: 'Click a glowing river crossing joined to your road, bridge or building. A bridge pays ' + G.bridge + ' gold at once and counts as a road for Longest Route (but it is worth no points).',
      btns: btn('Done', 'mode-off') + btn('End turn', 'end', 'primary', 'title="Shortcut: E"'),
    };
  }

  // ------------------------------------------------------------ board: ghost bridges, gold pop-ups
  function layers(ctx, st) {
    const out = { edges: '', top: '' };
    const d = U.safe(() => E().decision(st), {});
    if (st === U.state && ui.mode && ui.mode.type === 'tbr-bridge' && myMain(st, d, U.me) && U.afford(st, U.me, bridgeCost(st, U.me))) {
      const c = ctx.colorOf(U.me);
      for (const e of spots(st, U.me)) {
        out.edges += `<g class="tbr-ghost" transform="translate(${ctx.ex(e)},${ctx.ey(e)}) rotate(${ctx.f(ctx.edgeAngle(e))}) scale(${ctx.PK})">${Art.bridge(c)}</g>`;
      }
    }
    const now = Date.now();
    for (const fx of ui.tbrFx || []) {
      if (st !== U.state || now - fx.at > 2600) continue;
      const x = fx.e != null ? ctx.ex(fx.e) : ctx.vx(fx.v), y = fx.e != null ? ctx.ey(fx.e) : ctx.vy(fx.v);
      out.top += `<g class="tbr-pop" transform="translate(${x},${+y - 14})"><g class="tbr-pop-in"><g transform="scale(.9)">${Art.coin(fx.n >= 3 ? 5 : 1)}</g><text x="14" y="5" class="tbr-pop-n">+${fx.n}</text></g></g>`;
    }
    return out;
  }

  // ------------------------------------------------------------ the wealth panel
  function coinsArt(n) {
    const fives = Math.floor(n / 5), ones = n % 5;
    let s = '';
    for (let i = 0; i < Math.min(fives, 6); i++) s += coin(5, 28);
    for (let i = 0; i < ones; i++) s += coin(1, 24);
    if (fives > 6) s += `<span class="muted small">+${(fives - 6) * 5}</span>`;
    return s || '<span class="muted small">No coins yet.</span>';
  }
  function wealthPanel(st, me) {
    const w = wealth(st);
    const gold = st.players.map((p) => p.gold || 0);
    const max = Math.max(1, ...gold);
    const tile = (kind, holders, vp, none) =>
      `<div class="tbr-tile${holders.length ? ' held' : ''}">${Art.awardSvg(kind, 46)}<div><strong>${kind === 'wealthiest' ? 'Wealthiest Catanian' : 'Poor Catanian'}</strong>` +
      `<span class="tbr-vp ${vp < 0 ? 'tbr-neg' : 'tbr-pos'}">${vp > 0 ? '+' : '−'}${Math.abs(vp)} VP</span>` +
      `<small>${holders.length ? holders.map((q) => U.pname(q)).join(', ') : none}</small></div></div>`;
    let s = `<div class="tbr-purse"><div class="tbr-coins">${coinsArt(gold[me])}</div><p><b>${gold[me]}</b> gold <span class="muted small">· not part of your hand: never stolen, never lost to a 7</span></p></div>`;
    s += `<div class="tbr-tiles">` + tile('wealthiest', w.wealthiest != null ? [w.wealthiest] : [], G.wealthiest, 'nobody: a tie for the most gold') +
      tile('poor', w.poor, G.poor, 'nobody') + `</div>`;
    s += `<p class="dlg-label">Gold at the table</p><ul class="tbr-race">` + st.players.slice().sort((a, b) => gold[b.id] - gold[a.id]).map((p) =>
      `<li style="--pc:${U.colorOf(p.id).fill}"><span class="tbr-nm">${esc(p.name)}</span><span class="tbr-bar"><span style="width:${Math.round((gold[p.id] / max) * 100)}%"></span></span>` +
      `<b>${gold[p.id]}</b>${w.wealthiest === p.id ? '<em class="tbr-pos" title="Wealthiest Catanian">+1</em>' : w.poor.includes(p.id) ? '<em class="tbr-neg" title="Poor Catanian">−2</em>' : '<em></em>'}</li>`).join('') + `</ul>`;
    s += `<p class="dlg-label">Earning gold</p><ul class="tbr-earn">` +
      `<li>${icon('settlement', 'sm')} settlement on a river hex corner <b>+${G.settlement}</b></li>` +
      `<li>${icon('road', 'sm')} road along a river hex <b>+${G.road}</b></li>` +
      `<li>${icon('bridge', 'sm')} bridge over a river <b>+${G.bridge}</b></li></ul>`;
    return s;
  }

  function standings(st, p) {
    const w = wealth(st);
    let s = '';
    if (w.wealthiest === p) s += `<span class="tbr-stile tbr-pos" title="Wealthiest Catanian: the most gold, +1 VP">${Art.awardSvg('wealthiest', 15)}Wealthiest +1 VP</span>`;
    if (w.poor.includes(p)) s += `<span class="tbr-stile tbr-neg" title="Poor Catanian: the least gold (ties included), −2 VP">${Art.awardSvg('poor', 15)}Poor −2 VP</span>`;
    const b = Object.keys(st.bridges || {}).filter((e) => st.bridges[e] === p).length;
    if (b) s += `<span class="tbr-stile" title="Bridges built">${icon('bridge', 'sm')}${b}</span>`;
    return s ? `<div class="tbr-srow">${s}</div>` : '';
  }

  function logIcon(en) {
    if (en.kind === 'gain' && en.gold) return `<span class="tbr-li">${coin(en.gold >= 3 ? 5 : 1, 14)}</span>`;
    return '';
  }
  function onLog(list, st, me) {
    let at = null;
    const fx = [];
    for (const en of list) {
      if (en.kind === 'build') at = { e: en.e, v: en.v };
      if (en.kind !== 'gain' || !en.gold) continue;
      if (at && (at.e != null || at.v != null)) fx.push(Object.assign({ n: en.gold, at: Date.now() }, at));
      if (en.p === me) U.toastHTML(`<span class="tbf-trow">${coin(en.gold >= 3 ? 5 : 1, 28)}</span><span>+${en.gold} gold: ${esc(String(en.text).replace(/^.* receives \d+ gold for /, 'for ').replace(/\.$/, ''))}.</span>`, 'good');
    }
    ui.tbrFx = fx.length ? fx : (ui.tbrFx || []).filter((x) => Date.now() - x.at < 2600);
    if (fx.length) setTimeout(() => { if (U.state && U.state.scenario === 'rivers') U.renderBoard(E().decision(U.state)); }, 2700);
    // the Wealthiest / Poor tiles changing hands, as they concern you
    const w = wealth(st);
    const was = ui.tbrW;
    ui.tbrW = { wealthiest: w.wealthiest, poor: w.poor.includes(me) };
    if (was && st.phase !== 'setup') {
      if (w.wealthiest === me && was.wealthiest !== me) U.toastHTML(`${Art.awardSvg('wealthiest', 26)}<span>You are the Wealthiest Catanian: +1 VP.</span>`, 'good');
      else if (was.wealthiest === me && w.wealthiest !== me) U.toastHTML(`${Art.awardSvg('wealthiest', 26)}<span>You are no longer the Wealthiest Catanian.</span>`, 'warn');
      if (ui.tbrW.poor && !was.poor) U.toastHTML(`${Art.awardSvg('poor', 26)}<span>You have the least gold: Poor Catanian, −2 VP.</span>`, 'warn');
      else if (!ui.tbrW.poor && was.poor) U.toastHTML(`${Art.awardSvg('poor', 26)}<span>You hand on the Poor Catanian tile: no more −2 VP.</span>`, 'good');
    }
  }

  U.scenarios.rivers = {
    claims: ['build_bridge', 'tbr-bridge'],
    layers, builds, targets, banner, standings, logIcon, onLog,
    panels(st, me) {
      const w = wealth(st);
      const note = w.wealthiest === me ? 'Wealthiest · +1 VP' : w.poor.includes(me) ? 'Poor · −2 VP' : plural(st.players[me].gold || 0, 'coin');
      return [{ id: 'tbr-wealth', title: 'Wealth', note: esc(note), html: wealthPanel(st, me) }];
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
