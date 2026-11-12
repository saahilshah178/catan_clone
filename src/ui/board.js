/* Brackenhold — board renderer. Produces one SVG string from the game state plus a "view"
 * (click targets, selection, hint, freshly placed pieces). */
(function (root) {
  'use strict';
  const BH = root.BH;
  const Art = BH.Art;
  const Board = (BH.Board = {});
  const topo = BH.topo();
  const S = Art.R;
  const f = (n) => Math.round(n * 10) / 10;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  Board.VIEWBOX = '-322 -302 644 604';
  const vx = (v) => f(topo.verts[v].x * S);
  const vy = (v) => f(topo.verts[v].y * S);
  const hx = (h) => f(topo.hexes[h].x * S);
  const hy = (h) => f(topo.hexes[h].y * S);
  Board.vertexXY = (v) => [vx(v), vy(v)];
  Board.hexXY = (h) => [hx(h), hy(h)];

  function plaque(num, blocked, pulse) {
    if (!num) return '';
    const pips = BH.PIPS[num];
    const hot = num === 6 || num === 8;
    let bars = '';
    for (let i = 0; i < 5; i++) {
      bars += `<rect x="${f(-12.5 + i * 5.2)}" y="9" width="4" height="3" rx="1" class="${i < pips ? 'pip on' : 'pip'}"/>`;
    }
    return (
      `<g class="plaque${hot ? ' hot' : ''}${blocked ? ' blocked' : ''}${pulse ? ' pulse' : ''}">` +
      `<rect x="-17" y="-17" width="34" height="33" rx="9" class="plaque-bg"/>` +
      `<text y="4.5" text-anchor="middle" class="plaque-num">${num}</text>${bars}</g>`
    );
  }

  function port(state, p) {
    const e = topo.edges[p.edge];
    const h = topo.hexes[e.hexes[0]];
    const mx = e.x * S, my = e.y * S;
    let nx = mx - h.x * S, ny = my - h.y * S;
    const len = Math.hypot(nx, ny);
    nx /= len; ny /= len;
    const cx = mx + nx * 31, cy = my + ny * 31;
    const ratio = p.type === 'any' ? '3:1' : '2:1';
    const label = p.type === 'any' ? 'Open harbour: trade any 3 matching cards for 1' : BH.LABEL[p.type] + ' harbour: trade 2 ' + BH.LABEL[p.type].toLowerCase() + ' for 1';
    let s = `<g class="port"><title>${esc(label)}</title>`;
    s += `<path d="M${vx(e.a)} ${vy(e.a)}L${f(cx)} ${f(cy)}L${vx(e.b)} ${vy(e.b)}" class="pier"/>`;
    s += `<rect x="${f(cx - 15)}" y="${f(cy - 15)}" width="30" height="30" rx="8" class="port-sign"/>`;
    if (p.type === 'any') {
      s += `<text x="${f(cx)}" y="${f(cy + 4.5)}" text-anchor="middle" class="port-ratio big">${ratio}</text>`;
    } else {
      s += Art.iconInline(p.type, f(cx - 8), f(cy - 13), 16);
      s += `<text x="${f(cx)}" y="${f(cy + 12)}" text-anchor="middle" class="port-ratio">${ratio}</text>`;
    }
    return s + `</g>`;
  }

  function hexTitle(state, id) {
    const h = state.hexes[id];
    const T = BH.TERRAIN[h.terrain];
    if (!T.res) return T.name + ': produces nothing';
    let t = T.name + ' ' + h.num + ': ' + BH.PIPS[h.num] + ' in 36 rolls. Villages get 1 ' + BH.LABEL[T.res].toLowerCase() + '; towns get ';
    t += T.goods ? '1 ' + BH.LABEL[T.res].toLowerCase() + ' + 1 ' + BH.LABEL[T.goods].toLowerCase() : '2 ' + BH.LABEL[T.res].toLowerCase();
    if (state.bandit === id) t += '. The bandit is blocking this tile';
    return t;
  }

  Board.render = function (state, view) {
    view = view || {};
    const tg = view.targets || { verts: {}, edges: {}, hexes: {} };
    const fresh = view.fresh || { verts: {}, edges: {} };
    const colors = state.players.map((p) => Art.COLORS[p.color]);
    let s = Art.defs();

    // sea and shore
    s += `<rect x="-322" y="-302" width="644" height="604" class="sea"/><rect x="-322" y="-302" width="644" height="604" fill="url(#bh-waves)"/>`;
    for (const h of topo.hexes) s += `<polygon points="${Art.hexPoints(S + 9)}" transform="translate(${hx(h.id)},${hy(h.id)})" class="foam"/>`;
    for (const h of topo.hexes) s += `<polygon points="${Art.hexPoints(S + 3.5)}" transform="translate(${hx(h.id)},${hy(h.id)})" class="shore"/>`;
    for (const p of state.ports) s += port(state, p);

    // tiles
    for (const h of topo.hexes) {
      const t = state.hexes[h.id];
      s += `<g transform="translate(${hx(h.id)},${hy(h.id)})"><title>${esc(hexTitle(state, h.id))}</title>` +
        Art.tile(t.terrain, (state.seed % 9973) + h.id * 7) +
        plaque(t.num, state.bandit === h.id, view.pulseNum && view.pulseNum === t.num && state.bandit !== h.id) + `</g>`;
    }

    // hex targets sit under the pieces so pieces stay readable
    for (const id in tg.hexes) {
      const t = tg.hexes[id];
      s += `<g class="tgt tgt-h ${t.kind || ''}" data-h="${id}" tabindex="0" role="button" aria-label="${esc(t.label || 'Choose tile')}" transform="translate(${hx(id)},${hy(id)})">` +
        `<polygon points="${Art.hexPoints(S - 5)}" class="tgt-hex"/></g>`;
    }

    if (state.caravan) {
      s += `<g transform="translate(${f(hx(state.caravan.hex) - 26)},${f(hy(state.caravan.hex) + 27)})" class="piece"><title>${esc(state.players[state.caravan.p].name)}'s caravan</title>${Art.caravan(colors[state.caravan.p])}</g>`;
    }
    if (state.bandit >= 0) {
      s += `<g transform="translate(${f(hx(state.bandit) + 25)},${f(hy(state.bandit) - 14)})" class="piece bandit"><title>The bandit: this tile produces nothing</title>${Art.bandit()}</g>`;
    }

    // roads
    state.roads.forEach((p, e) => {
      if (p == null) return;
      const ed = topo.edges[e];
      const ax = vx(ed.a), ay = vy(ed.a), bx = vx(ed.b), by = vy(ed.b);
      const x1 = f(ax + (bx - ax) * 0.2), y1 = f(ay + (by - ay) * 0.2), x2 = f(ax + (bx - ax) * 0.8), y2 = f(ay + (by - ay) * 0.8);
      const c = colors[p];
      s += `<g class="road${fresh.edges[e] ? ' pop' : ''}"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.line}" stroke-width="10.5" stroke-linecap="round"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.fill}" stroke-width="7" stroke-linecap="round"/></g>`;
    });

    // edge targets
    for (const id in tg.edges) {
      const ed = topo.edges[id];
      const t = tg.edges[id];
      const ax = vx(ed.a), ay = vy(ed.a), bx = vx(ed.b), by = vy(ed.b);
      const x1 = f(ax + (bx - ax) * 0.22), y1 = f(ay + (by - ay) * 0.22), x2 = f(ax + (bx - ax) * 0.78), y2 = f(ay + (by - ay) * 0.78);
      s += `<g class="tgt tgt-e ${t.kind || ''}" data-e="${id}" tabindex="0" role="button" aria-label="${esc(t.label || 'Choose road')}">` +
        `<circle cx="${f((ax + bx) / 2)}" cy="${f((ay + by) / 2)}" r="13" class="tgt-dot"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="tgt-hit"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="tgt-line"/></g>`;
    }

    // buildings
    state.buildings.forEach((b, v) => {
      if (!b) return;
      const c = colors[b.p];
      const who = state.players[b.p].name;
      const art = b.ruin ? Art.ruin(c) : b.type === 'town' ? Art.town(c, { wall: b.wall, hall: b.hall }) : Art.village(c);
      const what = b.ruin ? 'sacked town (must be rebuilt first)' : b.type === 'town' ? (b.hall ? 'town with the Grand Hall of ' + BH.TRACKS[b.hall].name : 'town') + (b.wall ? ' with a palisade' : '') : 'village';
      s += `<g transform="translate(${vx(v)},${vy(v)})" class="piece"><title>${esc(who + "'s " + what)}</title><g class="${fresh.verts[v] ? 'pop' : ''}">${art}</g></g>`;
    });

    // guards
    state.guards.forEach((g, v) => {
      if (!g) return;
      const c = colors[g.p];
      const sel = view.selected === v;
      s += `<g transform="translate(${vx(v)},${vy(v)})" class="piece guard${sel ? ' sel' : ''}">` +
        `<title>${esc(state.players[g.p].name + "'s " + BH.RANK[g.rank] + ' (strength ' + g.rank + ', ' + (g.active ? 'on watch' : 'resting') + ')')}</title>` +
        (sel ? `<circle r="20" class="sel-ring"/>` : '') + `<g class="${fresh.verts[v] ? 'pop' : ''}">` + Art.guard(c, g.rank, g.active) + `</g></g>`;
    });

    // vertex targets
    for (const id in tg.verts) {
      const t = tg.verts[id];
      s += `<g class="tgt tgt-v ${t.kind || ''}${t.over ? ' over' : ''}" data-v="${id}" tabindex="0" role="button" aria-label="${esc(t.label || 'Choose crossing')}" transform="translate(${vx(id)},${vy(id)})">` +
        `<circle r="24" class="tgt-hit"/><circle r="${t.over ? 19 : 10.5}" class="tgt-ring"/>` +
        (t.text != null ? `<text y="3.6" text-anchor="middle" class="tgt-text">${esc(t.text)}</text>` : '') + `</g>`;
    }

    // hint marker
    const hint = view.hint;
    if (hint) {
      if (hint.v != null) s += `<circle cx="${vx(hint.v)}" cy="${vy(hint.v)}" r="20" class="hint-ring"/>`;
      if (hint.to != null) s += `<circle cx="${vx(hint.to)}" cy="${vy(hint.to)}" r="20" class="hint-ring"/>`;
      if (hint.from != null) s += `<circle cx="${vx(hint.from)}" cy="${vy(hint.from)}" r="20" class="hint-ring"/>`;
      if (hint.e != null) {
        const ed = topo.edges[hint.e];
        s += `<line x1="${vx(ed.a)}" y1="${vy(ed.a)}" x2="${vx(ed.b)}" y2="${vy(ed.b)}" class="hint-line"/>`;
      }
      if (hint.hex != null) s += `<polygon points="${Art.hexPoints(S - 8)}" transform="translate(${hx(hint.hex)},${hy(hint.hex)})" class="hint-hex"/>`;
    }
    return s;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
