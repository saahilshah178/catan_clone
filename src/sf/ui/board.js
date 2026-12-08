/* Saltwind Isles — board renderer. Produces one SVG string for any scenario's chart from the game
 * state plus a "view" (click targets, selection, hint marks, freshly placed pieces). */
(function (root) {
  'use strict';
  const BH = root.BH, SF = root.SF;
  const Art = SF.Art;
  const Board = (SF.Board = {});
  const S = Art.R;
  const f = (n) => Math.round(n * 10) / 10;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const SQ3 = Math.sqrt(3);
  // the chart holds two or three times as many hexes as the home island alone, so it is drawn
  // smaller: pieces and signs are scaled up to stay readable
  const PK = 1.3;
  const label = (k) => (SF.LABEL && SF.LABEL[k]) || k.charAt(0).toUpperCase() + k.slice(1);
  const tname = (t) => (SF.TERRAIN && SF.TERRAIN[t] && SF.TERRAIN[t].name) || label(t);

  // ------------------------------------------------------------ geometry helpers
  const topoOf = (state) => SF.topo(state.grid);
  Board.topo = topoOf;
  // the chart's extent in board units: every hex plus a little margin
  Board.viewBox = function (state) {
    const T = topoOf(state);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const h of T.hexes) {
      x0 = Math.min(x0, h.x - SQ3 / 2); x1 = Math.max(x1, h.x + SQ3 / 2);
      y0 = Math.min(y0, h.y - 1); y1 = Math.max(y1, h.y + 1);
    }
    const pad = 6;
    const box = { x: f(x0 * S - pad), y: f(y0 * S - pad), w: f((x1 - x0) * S + pad * 2), h: f((y1 - y0) * S + pad * 2) };
    box.str = box.x + ' ' + box.y + ' ' + box.w + ' ' + box.h;
    return box;
  };
  const isLand = (hx) => !!hx && !hx.hidden && hx.terrain && hx.terrain !== 'sea';
  Board.isLand = isLand;

  function disc(num, blocked, pulse) {
    if (!num) return '';
    const pips = BH.PIPS[num];
    const hot = num === 6 || num === 8;
    let bars = '';
    for (let i = 0; i < 5; i++) bars += `<rect x="${f(-10.9 + i * 4.6)}" y="8" width="3.4" height="3" rx="1" class="${i < pips ? 'pip on' : 'pip'}"/>`;
    return (
      `<g class="disc${hot ? ' hot' : ''}${blocked ? ' blocked' : ''}${pulse ? ' pulse' : ''}">` +
      `<ellipse cx="0" cy="2.4" rx="18" ry="17.4" class="disc-edge"/><circle r="17.4" class="disc-bg"/><circle r="14.6" class="disc-rim"/>` +
      `<text y="3.6" text-anchor="middle" class="disc-num">${num}</text>${bars}</g>`
    );
  }

  function hexTitle(state, id) {
    const h = state.hexes[id];
    if (h.hidden) return 'Fog: nobody knows what lies here. Build a road or ship beside it to find out.';
    if (h.terrain === 'sea') return state.pirate === id ? 'Sea. The pirate is here: no ship may be built, moved from or moved to its edges' : 'Sea: ships sail along its edges';
    const T = SF.TERRAIN[h.terrain] || { name: h.terrain };
    if (!T.res) return T.name + ': produces nothing' + (state.robber === id ? '. The robber is here' : '');
    let t = T.name + ' ' + h.num + ': ' + BH.PIPS[h.num] + ' in 36 rolls. ';
    if (T.res === 'gold') t += 'Settlements take 1 resource of their choice, cities 2';
    else t += 'Settlements get 1 ' + label(T.res).toLowerCase() + ', cities 2';
    if (state.robber === id) t += '. The robber is blocking this hex';
    return t;
  }

  function port(state, T, p) {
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
    const ratio = p.type === 'any' ? '3:1' : '2:1';
    const text = p.type === 'any' ? '3:1 port: trade any 3 matching cards for 1' : label(p.type) + ' port: trade 2 ' + label(p.type).toLowerCase() + ' for 1';
    let s = `<g class="port"><title>${esc(text + '. Build a settlement or city on either end of this edge to use it.')}</title>`;
    s += `<path d="M${f(va.x * S)} ${f(va.y * S)}L${f(cx)} ${f(cy)}L${f(vb.x * S)} ${f(vb.y * S)}" class="pier"/>`;
    s += `<g transform="translate(${f(cx)},${f(cy)}) scale(${PK})"><rect x="-15" y="-15" width="30" height="30" rx="8" class="port-sign"/>`;
    if (p.type === 'any') s += `<text y="4.5" text-anchor="middle" class="port-ratio big">${ratio}</text>`;
    else {
      s += Art.iconInline(p.type, -8, -13, 16);
      s += `<text y="12" text-anchor="middle" class="port-ratio">${ratio}</text>`;
    }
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
    const seed0 = state.artSeed != null ? state.artSeed : (state.seed || 0) % 9973;
    const hx = (id) => f(T.hexes[id].x * S), hy = (id) => f(T.hexes[id].y * S);
    const vx = (v) => f(T.verts[v].x * S), vy = (v) => f(T.verts[v].y * S);
    const land = state.hexes.map(isLand);
    let s = Art.defs();

    s += `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" class="sf-ocean"/>`;
    // water first: shallows beside land, deep water elsewhere
    for (const h of T.hexes) {
      const hs = state.hexes[h.id];
      if (land[h.id] || hs.hidden) continue;
      const shallow = h.adj.some((a) => land[a]);
      s += `<g transform="translate(${hx(h.id)},${hy(h.id)})"><title>${esc(hexTitle(state, h.id))}</title>${Art.tile(shallow ? 'sea' : 'deep', seed0 + h.id * 7)}</g>`;
    }
    // foam and beach under the land
    for (const h of T.hexes) if (land[h.id]) s += `<polygon points="${Art.hexPoints(S + 8)}" transform="translate(${hx(h.id)},${hy(h.id)})" class="foam"/>`;
    for (const h of T.hexes) if (land[h.id]) s += `<polygon points="${Art.hexPoints(S + 3)}" transform="translate(${hx(h.id)},${hy(h.id)})" class="shore"/>`;
    // land and fog
    for (const h of T.hexes) {
      const hs = state.hexes[h.id];
      if (!land[h.id] && !hs.hidden) continue;
      const blocked = state.robber === h.id;
      s += `<g transform="translate(${hx(h.id)},${hy(h.id)})"${hs.hidden ? ' class="sf-foghex"' : ''}><title>${esc(hexTitle(state, h.id))}</title>` +
        Art.tile(hs.hidden ? 'fog' : hs.terrain, seed0 + h.id * 7) +
        (hs.hidden ? '' : disc(hs.num, blocked, view.pulseNum && view.pulseNum === hs.num && !blocked)) + `</g>`;
    }
    // islands that still pay you a bonus: a small flag on their top hex
    for (const b of view.bonus || []) {
      const isl = state.islands && state.islands[b.island];
      if (!isl || !isl.hexes.length) continue;
      const top = isl.hexes.slice().sort((a, c) => T.hexes[a].y - T.hexes[c].y || T.hexes[a].x - T.hexes[c].x)[0];
      const x = f(T.hexes[top].x * S - 30), y = f(T.hexes[top].y * S - 40);
      s += `<g class="sf-bonus" transform="translate(${x},${y})"><title>${esc(b.text)}</title>` +
        `<path d="M0 12V-12" class="sf-bonus-pole"/><path d="M0 -12H22L18 -6L22 0H0Z" class="sf-bonus-flag"/>` +
        `<text x="10" y="-2.6" text-anchor="middle" class="sf-bonus-text">+${b.vp}</text></g>`;
    }
    for (const p of state.ports || []) s += port(state, T, p);

    // hex targets under the pieces
    for (const id in tg.hexes) {
      const t = tg.hexes[id];
      s += `<g class="tgt tgt-h ${t.kind || ''}" data-h="${id}" tabindex="0" role="button" aria-label="${esc(t.label || 'Choose this hex')}" transform="translate(${hx(id)},${hy(id)})">` +
        `<polygon points="${Art.hexPoints(S - 5)}" class="tgt-hex"/></g>`;
    }

    if (state.robber != null && state.robber >= 0) {
      s += `<g transform="translate(${f(hx(state.robber) + 25)},${f(hy(state.robber) - 14)}) scale(${PK})" class="piece robber${fresh.robber ? ' pop' : ''}"><title>The robber: this hex produces nothing</title>${BH.Art.robber()}</g>`;
    }
    if (state.pirate != null && state.pirate >= 0) {
      s += `<g transform="translate(${hx(state.pirate)},${f(hy(state.pirate) + 6)}) scale(${PK})" class="piece pirate"><title>The pirate: no ship may be built, moved from or moved to an edge of this hex, and it steals from ships beside it</title><g class="${fresh.pirate ? 'pop' : ''}">${Art.pirate()}</g></g>`;
    }

    // roads
    (state.roads || []).forEach((p, e) => {
      if (p == null) return;
      const [x1, y1, x2, y2, ax, ay, bx, by] = seg(T, e, 0.2, 0.8);
      const c = colors[p];
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const ox = f((-(by - ay) / len) * 1.7), oy = f(((bx - ax) / len) * 1.7 - 0.6);
      s += `<g class="road${fresh.edges[e] ? ' pop' : ''}" filter="url(#bh-shadow)"><title>${esc(state.players[p].name)}'s road</title><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.line}" stroke-width="12.5" stroke-linecap="round"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.fill}" stroke-width="8.5" stroke-linecap="round"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(255,255,255,.38)" stroke-width="1.8" stroke-linecap="round" transform="translate(${ox},${oy})"/></g>`;
    });
    // ships: a wake along the edge (so the route reads) and the ship at its middle
    const newShips = new Set(state.shipsNew || []);
    (state.ships || []).forEach((p, e) => {
      if (p == null) return;
      const [x1, y1, x2, y2] = seg(T, e, 0.14, 0.86);
      const c = colors[p];
      const ed = T.edges[e];
      const sel = view.selectedEdge === e;
      const flip = ed.x * S < box.x + box.w / 2; // ships on the west half face west, out to sea
      s += `<g class="ship-wake"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.line}" stroke-width="5" stroke-linecap="round" opacity=".55"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.fill}" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 6"/></g>`;
      s += `<g transform="translate(${f(ed.x * S)},${f(ed.y * S - 2)})" class="piece shipp${sel ? ' sel' : ''}"><title>${esc(state.players[p].name + "'s ship" + (newShips.has(e) && SF.E.actor(state) === p ? ' (placed this turn)' : ''))}</title>` +
        (sel ? `<circle r="24" class="sel-ring"/>` : '') + `<g class="${fresh.edges[e] ? 'pop' : ''}"><g transform="scale(${PK})">${Art.ship(c, { flip })}</g></g></g>`;
    });

    // edge targets: roads glow as lanes, ships as dotted sea lanes with a little hull
    for (const id in tg.edges) {
      const t = tg.edges[id];
      const ed = T.edges[id];
      const [x1, y1, x2, y2] = seg(T, +id, 0.22, 0.78);
      const isShip = t.ship;
      s += `<g class="tgt tgt-e ${isShip ? 'tgt-ship ' : ''}${t.kind || ''}${t.ghost ? ' ghosted' : ''}" data-e="${id}" tabindex="0" role="button" aria-label="${esc(t.label || (isShip ? 'Place a ship here' : 'Place a road here'))}"${t.ghost ? ` style="--gc:${mine.fill};--gl:${mine.line}"` : ''}>` +
        `<circle cx="${f(ed.x * S)}" cy="${f(ed.y * S)}" r="13" class="tgt-dot"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="tgt-hit"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="tgt-line"/>` +
        (isShip ? `<circle cx="${f(ed.x * S)}" cy="${f(ed.y * S)}" r="17" class="tgt-buoy"/><g transform="translate(${f(ed.x * S)},${f(ed.y * S - 1)}) scale(${f(PK * 0.85)})" class="ghost">${Art.ship(mine)}</g>` : '') + `</g>`;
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
        body = `<circle r="26" class="tgt-hit"/><g class="ghost"><g transform="scale(${PK})">${art}</g></g>` +
          (t.text != null ? `<g transform="translate(16,-17) scale(1.2)"><circle r="8.5" class="ghost-badge${t.bonus ? ' bonus' : ''}"/><text y="3.4" text-anchor="middle" class="tgt-text">${esc(t.text)}</text></g>` : '');
      } else {
        body = `<circle r="26" class="tgt-hit"/><circle r="${t.over ? 23 : 12.5}" class="tgt-ring"/>` +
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
