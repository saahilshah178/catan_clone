/* Catan — board renderer. Produces one SVG string from the game state plus a "view"
 * (click targets, selection, hint, freshly placed pieces). */
(function (root) {
  'use strict';
  const BH = root.BH;
  const Art = BH.Art;
  const Board = (BH.Board = {});
  // the island being drawn: set from the state at the start of every render (a 5–6 player game has
  // the bigger one, a 7–8 player game the huge one), so nothing here assumes the 19-hex island
  let topo = BH.topo();
  const S = Art.R;
  const f = (n) => Math.round(n * 10) / 10;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  Board.VIEWBOX = '-322 -302 644 672'; // the 19-hex island, as it always was
  // The frame of any island, from the bounds of its hexes: room for the harbour signs all round and
  // for the barbarian lane below. The 19-hex island gives exactly VIEWBOX. Returns { x, y, w, h,
  // lane (the y of the barbarian lane), cx (the middle of the island), str }.
  Board.frame = function (stateOrTopo) {
    const t = stateOrTopo && stateOrTopo.hexes && stateOrTopo.verts ? stateOrTopo : BH.topoFor(stateOrTopo);
    if (!t.big) return { x: -322, y: -302, w: 644, h: 672, lane: 338, cx: 0, str: Board.VIEWBOX, big: false, huge: false };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const h of t.hexes) { x0 = Math.min(x0, h.x); x1 = Math.max(x1, h.x); y0 = Math.min(y0, h.y); y1 = Math.max(y1, h.y); }
    const left = f((x0 - 0.866) * S - 62), right = f((x1 + 0.866) * S + 62);
    const top = f((y0 - 1) * S - 62), bottom = f((y1 + 1) * S + 130);
    return { x: left, y: top, w: f(right - left), h: f(bottom - top), lane: f((y1 + 1) * S + 98), cx: f(((x0 + x1) / 2) * S), str: [left, top, f(right - left), f(bottom - top)].join(' '), big: !!t.big, huge: !!t.huge };
  };
  Board.viewBox = (state) => Board.frame(state).str;
  const vx = (v) => f(topo.verts[v].x * S);
  const vy = (v) => f(topo.verts[v].y * S);
  const hx = (h) => f(topo.hexes[h].x * S);
  const hy = (h) => f(topo.hexes[h].y * S);
  Board.vertexXY = (v, state) => { if (state) topo = BH.topoFor(state); return [vx(v), vy(v)]; };
  Board.hexXY = (h, state) => { if (state) topo = BH.topoFor(state); return [hx(h), hy(h)]; };

  function disc(num, blocked, pulse) {
    if (!num) return '';
    const pips = BH.PIPS[num];
    const hot = num === 6 || num === 8;
    let bars = '';
    for (let i = 0; i < 5; i++) {
      bars += `<rect x="${f(-10.9 + i * 4.6)}" y="8" width="3.4" height="3" rx="1" class="${i < pips ? 'pip on' : 'pip'}"/>`;
    }
    return (
      `<g class="disc${hot ? ' hot' : ''}${blocked ? ' blocked' : ''}${pulse ? ' pulse' : ''}">` +
      `<ellipse cx="0" cy="2.4" rx="18" ry="17.4" class="disc-edge"/><circle r="17.4" class="disc-bg"/><circle r="14.6" class="disc-rim"/>` +
      `<text y="3.6" text-anchor="middle" class="disc-num">${num}</text>${bars}</g>`
    );
  }

  // the sea lane the barbarians sail down: seven steps from the horizon to landfall
  function fleetTrack(state, fr) {
    const y = fr.lane, n = BH.FLEET_STEPS;
    const x = (i) => f(fr.cx - 231 + i * (462 / n));
    const left = n - state.fleet;
    let s = `<g class="fleet-lane"><title>Barbarian track: ${left} space${left === 1 ? '' : 's'} until the barbarians attack. The ship moves one space whenever the event die shows a ship icon.</title>`;
    s += `<path d="M${x(0)} ${y}H${x(n)}" class="ft-wake"/>`;
    for (let i = 0; i <= n; i++) {
      s += `<circle cx="${x(i)}" cy="${y}" r="${i === n ? 13 : 9}" class="ft-step${i < state.fleet ? ' passed' : ''}${i === n ? ' land' : ''}"/>`;
      if (i > 0 && i < n) s += `<text x="${x(i)}" y="${y + 3.4}" text-anchor="middle" class="ft-num">${n - i}</text>`;
    }
    s += `<path d="M${f(+x(n) - 6)} ${y + 5}v-7l3 -3l3 3v-5l3.5 -3.5l3.5 3.5v12z" class="ft-city"/>`;
    s += `<text x="${x(0)}" y="${y + 24}" text-anchor="middle" class="ft-label">horizon</text><text x="${x(n)}" y="${y + 28}" text-anchor="middle" class="ft-label">landfall</text>`;
    s += `<g transform="translate(${x(state.fleet)},${y - 17})" class="ft-ship">${Art.ship()}</g></g>`;
    return s;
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
    const label = p.type === 'any' ? '3:1 port: trade any 3 matching cards for 1' : BH.LABEL[p.type] + ' port: trade 2 ' + BH.LABEL[p.type].toLowerCase() + ' for 1';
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
    let t = T.name + ' ' + h.num + ': ' + BH.PIPS[h.num] + ' in 36 rolls. Settlements get 1 ' + BH.LABEL[T.res].toLowerCase() + '; cities get ';
    t += T.goods ? '1 ' + BH.LABEL[T.res].toLowerCase() + ' + 1 ' + BH.LABEL[T.goods].toLowerCase() : '2 ' + BH.LABEL[T.res].toLowerCase();
    if (state.robber === id) t += '. The robber is blocking this hex';
    return t;
  }

  Board.render = function (state, view) {
    view = view || {};
    topo = BH.topoFor(state);
    const fr = Board.frame(topo);
    const tg = view.targets || { verts: {}, edges: {}, hexes: {} };
    const fresh = view.fresh || { verts: {}, edges: {} };
    const colors = state.players.map((p) => Art.COLORS[p.color]);
    const mine = colors[view.me || 0];
    let s = Art.defs();

    // sea and shore
    s += `<rect x="${fr.x}" y="${fr.y}" width="${fr.w}" height="${fr.h}" class="sea"/><rect x="${fr.x}" y="${fr.y}" width="${fr.w}" height="${fr.h}" fill="url(#bh-waves)"/>`;
    s += fleetTrack(state, fr);
    for (const h of topo.hexes) s += `<polygon points="${Art.hexPoints(S + 9)}" transform="translate(${hx(h.id)},${hy(h.id)})" class="foam"/>`;
    for (const h of topo.hexes) s += `<polygon points="${Art.hexPoints(S + 3.5)}" transform="translate(${hx(h.id)},${hy(h.id)})" class="shore"/>`;
    for (const p of state.ports) s += port(state, p);

    // tiles
    for (const h of topo.hexes) {
      const t = state.hexes[h.id];
      s += `<g transform="translate(${hx(h.id)},${hy(h.id)})"><title>${esc(hexTitle(state, h.id))}</title>` +
        Art.tile(t.terrain, (state.artSeed != null ? state.artSeed : state.seed % 9973) + h.id * 7) +
        disc(t.num, state.robber === h.id, view.pulseNum && view.pulseNum === t.num && state.robber !== h.id) + `</g>`;
    }

    // hex targets sit under the pieces so pieces stay readable
    for (const id in tg.hexes) {
      const t = tg.hexes[id];
      s += `<g class="tgt tgt-h ${t.kind || ''}" data-h="${id}" tabindex="0" role="button" aria-label="${esc(t.label || 'Choose hex')}" transform="translate(${hx(id)},${hy(id)})">` +
        `<polygon points="${Art.hexPoints(S - 5)}" class="tgt-hex"/></g>`;
    }

    if (state.caravan) {
      s += `<g transform="translate(${f(hx(state.caravan.hex) - 26)},${f(hy(state.caravan.hex) + 27)})" class="piece"><title>${esc(state.players[state.caravan.p].name)}'s merchant</title>${Art.caravan(colors[state.caravan.p])}</g>`;
    }
    if (state.robber >= 0) {
      s += `<g transform="translate(${f(hx(state.robber) + 25)},${f(hy(state.robber) - 14)})" class="piece robber"><title>The robber: this hex produces nothing</title>${Art.robber()}</g>`;
    }

    // roads
    state.roads.forEach((p, e) => {
      if (p == null) return;
      const ed = topo.edges[e];
      const ax = vx(ed.a), ay = vy(ed.a), bx = vx(ed.b), by = vy(ed.b);
      const x1 = f(ax + (bx - ax) * 0.2), y1 = f(ay + (by - ay) * 0.2), x2 = f(ax + (bx - ax) * 0.8), y2 = f(ay + (by - ay) * 0.8);
      const c = colors[p];
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const ox = f((-(by - ay) / len) * 1.7), oy = f(((bx - ax) / len) * 1.7 - 0.6);
      s += `<g class="road${fresh.edges[e] ? ' pop' : ''}" filter="url(#bh-shadow)"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.line}" stroke-width="10.5" stroke-linecap="round"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.fill}" stroke-width="7" stroke-linecap="round"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(255,255,255,.38)" stroke-width="1.6" stroke-linecap="round" transform="translate(${ox},${oy})"/></g>`;
    });

    // edge targets
    for (const id in tg.edges) {
      const ed = topo.edges[id];
      const t = tg.edges[id];
      const ax = vx(ed.a), ay = vy(ed.a), bx = vx(ed.b), by = vy(ed.b);
      const x1 = f(ax + (bx - ax) * 0.22), y1 = f(ay + (by - ay) * 0.22), x2 = f(ax + (bx - ax) * 0.78), y2 = f(ay + (by - ay) * 0.78);
      s += `<g class="tgt tgt-e ${t.kind || ''}${t.ghost ? ' ghosted' : ''}" data-e="${id}" tabindex="0" role="button" aria-label="${esc(t.label || 'Choose road')}"${t.ghost ? ` style="--gc:${mine.fill};--gl:${mine.line}"` : ''}>` +
        `<circle cx="${f((ax + bx) / 2)}" cy="${f((ay + by) / 2)}" r="13" class="tgt-dot"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="tgt-hit"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="tgt-line"/></g>`;
    }

    // buildings
    state.buildings.forEach((b, v) => {
      if (!b) return;
      const c = colors[b.p];
      const who = state.players[b.p].name;
      const art = b.ruin ? Art.ruin(c) : b.type === 'city' ? Art.city(c, { wall: b.wall, hall: b.hall }) : Art.settlement(c);
      const what = b.ruin ? 'pillaged city (must be rebuilt first)' : b.type === 'city' ? (b.hall ? 'city with the Metropolis of ' + BH.TRACKS[b.hall].name : 'city') + (b.wall ? ' with a city wall' : '') : 'settlement';
      s += `<g transform="translate(${vx(v)},${vy(v)})" class="piece"><title>${esc(who + "'s " + what)}</title><g class="${fresh.verts[v] ? 'pop' : ''}">${art}</g></g>`;
    });

    // knights
    state.knights.forEach((g, v) => {
      if (!g) return;
      const c = colors[g.p];
      const sel = view.selected === v;
      s += `<g transform="translate(${vx(v)},${vy(v)})" class="piece knight${sel ? ' sel' : ''}">` +
        `<title>${esc(state.players[g.p].name + "'s " + BH.RANK[g.rank] + ' (strength ' + g.rank + ', ' + (g.active ? 'active' : 'inactive') + ')')}</title>` +
        (sel ? `<circle r="20" class="sel-ring"/>` : '') + `<g class="${fresh.verts[v] ? 'pop' : ''}">` + Art.knight(c, g.rank, g.active) + `</g></g>`;
    });

    // vertex targets
    for (const id in tg.verts) {
      const t = tg.verts[id];
      let body;
      if (t.ghost) {
        const art = t.ghost === 'city' ? Art.city(mine) : t.ghost === 'knight' ? Art.knight(mine, 1, true) : Art.settlement(mine);
        body = `<circle r="24" class="tgt-hit"/><g class="ghost">${art}</g>` +
          (t.text != null ? `<g transform="translate(13,-14)"><circle r="8.5" class="ghost-badge"/><text y="3.4" text-anchor="middle" class="tgt-text">${esc(t.text)}</text></g>` : '');
      } else {
        body = `<circle r="24" class="tgt-hit"/><circle r="${t.over ? 19 : 10.5}" class="tgt-ring"/>` +
          (t.text != null ? `<text y="3.6" text-anchor="middle" class="tgt-text">${esc(t.text)}</text>` : '');
      }
      s += `<g class="tgt tgt-v ${t.kind || ''}${t.over ? ' over' : ''}${t.ghost ? ' ghosted' : ''}" data-v="${id}" tabindex="0" role="button" aria-label="${esc(t.label || 'Choose intersection')}" transform="translate(${vx(id)},${vy(id)})">${body}</g>`;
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
