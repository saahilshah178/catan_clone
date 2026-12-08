/* Oakhaven — board renderer. Produces one SVG string for the island in its sea frame from the game
 * state plus a "view" (click targets, hint marks, freshly placed pieces, the dice total to pulse). */
(function (root) {
  'use strict';
  const BH = root.BH, CL = root.CL;
  const Art = CL.Art;
  const Board = (CL.Board = {});
  const S = Art.R;
  const f = (n) => Math.round(n * 10) / 10;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const SQ3 = Math.sqrt(3);
  // the sea frame makes the board seven hexes wide, so the pieces are drawn a little larger to read well
  const PK = 1.14;
  Board.PK = PK;
  // the big island (five or six players) is drawn on a canvas a third larger, so every piece and number grows a little to stay readable
  const BIG_K = 1.18;
  Board.isBig = (state) => topoOf(state).hexes.length > 40;
  // the huge island (seven or eight players, 70 hexes with its sea) is wider still: a little larger again
  const HUGE_K = 1.26;
  Board.isHuge = (state) => topoOf(state).hexes.length > 60;
  const label = (k) => (CL.LABEL && CL.LABEL[k]) || k.charAt(0).toUpperCase() + k.slice(1);

  // ------------------------------------------------------------ geometry helpers
  const topoOf = (state) => CL.topo(state.grid);
  Board.topo = topoOf;
  Board.viewBox = function (state) {
    const T = topoOf(state);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const h of T.hexes) {
      x0 = Math.min(x0, h.x - SQ3 / 2); x1 = Math.max(x1, h.x + SQ3 / 2);
      y0 = Math.min(y0, h.y - 1); y1 = Math.max(y1, h.y + 1);
    }
    const pad = 14;
    const box = { x: f(x0 * S - pad), y: f(y0 * S - pad), w: f((x1 - x0) * S + pad * 2), h: f((y1 - y0) * S + pad * 2) };
    box.str = box.x + ' ' + box.y + ' ' + box.w + ' ' + box.h;
    return box;
  };
  const isLand = (hx) => !!hx && hx.terrain && hx.terrain !== 'sea';
  Board.isLand = isLand;

  function hexTitle(state, id) {
    const h = state.hexes[id];
    if (h.terrain === 'sea') return 'Sea: part of the frame around the island';
    const T = CL.TERRAIN[h.terrain] || { name: h.terrain };
    const robber = state.robber === id ? '. The robber is here, so it produces nothing' : '';
    if (!T.res) return T.name + ': produces nothing' + robber;
    return T.name + ' ' + h.num + (h.letter ? ' (disc ' + h.letter + ')' : '') + ': comes up ' + BH.PIPS[h.num] + ' times in 36 rolls. ' +
      'Each settlement beside it gets 1 ' + label(T.res).toLowerCase() + ', each city 2' + robber;
  }

  function port(state, T, p, PK) {
    const e = T.edges[p.edge];
    // the sign stands out in the water, on the sea side of the edge
    const seaHex = e.hexes.find((h) => !isLand(state.hexes[h]));
    const h = T.hexes[seaHex != null ? seaHex : e.hexes[0]];
    const mx = e.x * S, my = e.y * S;
    let nx = h.x * S - mx, ny = h.y * S - my;
    if (seaHex == null) { nx = -nx; ny = -ny; }
    const len = Math.hypot(nx, ny) || 1;
    nx /= len; ny /= len;
    const cx = mx + nx * 30, cy = my + ny * 30;
    const va = T.verts[e.a], vb = T.verts[e.b];
    const any = p.type === 'any';
    const text = any ? '3:1 port: trade 3 matching cards of any one kind for 1 card' : label(p.type) + ' port: trade 2 ' + label(p.type).toLowerCase() + ' for 1 card of any kind';
    let s = `<g class="port"><title>${esc(text + '. A settlement or city on either end of this coast lets you use it.')}</title>`;
    s += `<path d="M${f(va.x * S)} ${f(va.y * S)}L${f(cx)} ${f(cy)}L${f(vb.x * S)} ${f(vb.y * S)}" class="pier"/>`;
    s += `<g transform="translate(${f(cx)},${f(cy)}) scale(${PK})"><rect x="-15" y="-15" width="30" height="30" rx="8" class="port-sign${any ? ' any' : ''}"/>`;
    if (any) s += Art.iconInline('anchor', -6, -13, 12) + `<text y="11" text-anchor="middle" class="port-ratio big">3:1</text>`;
    else s += Art.iconInline(p.type, -8, -13, 16) + `<text y="12" text-anchor="middle" class="port-ratio">2:1</text>`;
    return s + `</g></g>`;
  }

  const seg = (T, e, a, b) => {
    const ed = T.edges[e], va = T.verts[ed.a], vb = T.verts[ed.b];
    const ax = va.x * S, ay = va.y * S, bx = vb.x * S, by = vb.y * S;
    return [f(ax + (bx - ax) * a), f(ay + (by - ay) * a), f(ax + (bx - ax) * b), f(ay + (by - ay) * b), ax, ay, bx, by];
  };

  // ------------------------------------------------------------ render
  Board.render = function (state, view) {
    view = view || {};
    const T = topoOf(state);
    const tg = view.targets || { verts: {}, edges: {}, hexes: {} };
    const fresh = view.fresh || { verts: {}, edges: {} };
    const colors = state.players.map((p) => Art.COLORS[p.color]);
    const mine = colors[view.me || 0];
    const box = Board.viewBox(state);
    const K = Board.isHuge(state) ? HUGE_K : Board.isBig(state) ? BIG_K : 1;
    const PK = Board.PK * K;
    const seed0 = state.artSeed != null ? state.artSeed : (state.seed || 0) % 9973;
    const hx = (id) => f(T.hexes[id].x * S), hy = (id) => f(T.hexes[id].y * S);
    const vx = (v) => f(T.verts[v].x * S), vy = (v) => f(T.verts[v].y * S);
    const land = state.hexes.map(isLand);
    const at = (id, inner, extra) => `<g transform="translate(${hx(id)},${hy(id)})"${extra || ''}>${inner}</g>`;
    let s = Art.defs();

    s += `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" class="cl-ocean"/>`;
    // the frame: a wooden rim round the whole board, then the water inside it
    for (const h of T.hexes) s += at(h.id, `<polygon points="${Art.hexPoints(S + 9)}" class="cl-rim"/>`);
    for (const h of T.hexes) s += at(h.id, `<polygon points="${Art.hexPoints(S + 3.6)}" class="cl-rim-in"/>`);
    for (const h of T.hexes) s += at(h.id, `<polygon points="${Art.hexPoints(S + 1)}" class="cl-water"/>`);
    for (const h of T.hexes) {
      if (land[h.id]) continue;
      s += at(h.id, `<title>${esc(hexTitle(state, h.id))}</title>${Art.tile('sea', seed0 + h.id * 7)}`);
    }
    // foam and beach under the land
    for (const h of T.hexes) if (land[h.id]) s += at(h.id, `<polygon points="${Art.hexPoints(S + 8)}" class="foam"/>`);
    for (const h of T.hexes) if (land[h.id]) s += at(h.id, `<polygon points="${Art.hexPoints(S + 3)}" class="shore"/>`);
    for (const p of state.ports || []) s += port(state, T, p, PK);
    // land
    for (const h of T.hexes) {
      if (!land[h.id]) continue;
      const hs = state.hexes[h.id];
      const blocked = state.robber === h.id;
      s += at(h.id, `<title>${esc(hexTitle(state, h.id))}</title>` + Art.tile(hs.terrain, seed0 + h.id * 7) +
        Art.disc(hs.num, { scale: K, blocked, pulse: !!(view.pulseNum && view.pulseNum === hs.num && !blocked), letter: view.letters ? hs.letter : null }));
    }

    // hex targets under the pieces
    for (const id in tg.hexes) {
      const t = tg.hexes[id];
      s += `<g class="tgt tgt-h ${t.kind || ''}" data-h="${id}" tabindex="0" role="button" aria-label="${esc(t.label || 'Choose this hex')}" transform="translate(${hx(id)},${hy(id)})">` +
        `<polygon points="${Art.hexPoints(S - 5)}" class="tgt-hex"/></g>`;
    }

    if (state.robber != null && state.robber >= 0) {
      s += `<g transform="translate(${f(hx(state.robber) + 27)},${f(hy(state.robber) - 12)}) scale(${PK})" class="piece robber"><title>The robber: this hex produces nothing while it stands here</title><g class="${fresh.robber ? 'pop' : ''}">${BH.Art.robber()}</g></g>`;
    }

    // roads
    (state.roads || []).forEach((p, e) => {
      if (p == null) return;
      const [x1, y1, x2, y2, ax, ay, bx, by] = seg(T, e, 0.2, 0.8);
      const c = colors[p];
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const ox = f((-(by - ay) / len) * 1.7), oy = f(((bx - ax) / len) * 1.7 - 0.6);
      s += `<g class="road${fresh.edges[e] ? ' pop' : ''}" filter="url(#bh-shadow)"><title>${esc(state.players[p].name)}'s road</title><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.line}" stroke-width="${f(12 * K)}" stroke-linecap="round"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.fill}" stroke-width="${f(8 * K)}" stroke-linecap="round"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(255,255,255,.38)" stroke-width="1.8" stroke-linecap="round" transform="translate(${ox},${oy})"/></g>`;
    });

    // edge targets: open paths glow, with a ghost of your road
    for (const id in tg.edges) {
      const t = tg.edges[id];
      const ed = T.edges[id];
      const [x1, y1, x2, y2] = seg(T, +id, 0.22, 0.78);
      s += `<g class="tgt tgt-e ${t.kind || ''}${t.ghost ? ' ghosted' : ''}" data-e="${id}" tabindex="0" role="button" aria-label="${esc(t.label || 'Place a road here')}"${t.ghost ? ` style="--gc:${mine.fill};--gl:${mine.line}"` : ''}>` +
        `<circle cx="${f(ed.x * S)}" cy="${f(ed.y * S)}" r="13" class="tgt-dot"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="tgt-hit"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="tgt-line"/></g>`;
    }

    // buildings
    (state.buildings || []).forEach((b, v) => {
      if (!b) return;
      const c = colors[b.p];
      const art = b.type === 'city' ? BH.Art.city(c) : BH.Art.settlement(c);
      s += `<g transform="translate(${vx(v)},${vy(v)})" class="piece"><title>${esc(state.players[b.p].name + "'s " + b.type)}</title><g class="${fresh.verts[v] ? 'pop' : ''}"><g transform="scale(${PK})">${art}</g></g></g>`;
    });

    // vertex targets
    for (const id in tg.verts) {
      const t = tg.verts[id];
      let body;
      if (t.ghost) {
        const art = t.ghost === 'city' ? BH.Art.city(mine) : BH.Art.settlement(mine);
        body = `<circle r="24" class="tgt-hit"/><g class="ghost"><g transform="scale(${PK})">${art}</g></g>` +
          (t.text != null ? `<g transform="translate(15,-16) scale(1.1)"><circle r="8.5" class="ghost-badge"/><text y="3.4" text-anchor="middle" class="tgt-text">${esc(t.text)}</text></g>` : '');
      } else {
        body = `<circle r="24" class="tgt-hit"/><circle r="${t.over ? 22 : 12.5}" class="tgt-ring"/>` +
          (t.text != null ? `<text y="3.6" text-anchor="middle" class="tgt-text">${esc(t.text)}</text>` : '');
      }
      s += `<g class="tgt tgt-v ${t.kind || ''}${t.over ? ' over' : ''}${t.ghost ? ' ghosted' : ''}" data-v="${id}" tabindex="0" role="button" aria-label="${esc(t.label || 'Choose this corner')}" transform="translate(${vx(id)},${vy(id)})">${body}</g>`;
    }

    // hint marks: { verts:[], edges:[], hexes:[] }
    const mk = view.marks;
    if (mk) {
      for (const v of mk.verts || []) s += `<circle cx="${vx(v)}" cy="${vy(v)}" r="20" class="hint-ring"/>`;
      for (const e of mk.edges || []) {
        const ed = T.edges[e];
        s += `<line x1="${vx(ed.a)}" y1="${vy(ed.a)}" x2="${vx(ed.b)}" y2="${vy(ed.b)}" class="hint-line"/>`;
      }
      for (const h of mk.hexes || []) s += `<polygon points="${Art.hexPoints(S - 8)}" transform="translate(${hx(h)},${hy(h)})" class="hint-hex"/>`;
    }
    return s;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
