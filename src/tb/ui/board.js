/* Traders & Barbarians — board renderer (TB.Board). One SVG string for the island in its sea frame, drawn
 * from the game state plus a "view" (click targets, hint marks, freshly placed pieces, the dice total to
 * pulse). Every scenario's island is drawn from state.layout: the lake, rivers with their mouths, swamps and
 * bridge sites, the 12+2 disc pair, the watering hole, the Barbarian Attack castle and conquered hexes, the
 * commodity hexes with paths, plaza and X markers, fishing grounds on the frame notches, and the robber
 * beside the board when it is off it.
 *
 * Layer order: sea frame & shore -> ports -> tiles -> rivers -> [tiles] -> discs -> fishing grounds,
 * bridge sites, X markers -> [marks] -> hex targets -> robber -> roads, bridges, trains -> [edges] -> edge
 * targets -> buildings, wagons, knights, barbarians -> [pieces] -> vertex targets -> hints -> [top].
 * The bracketed names are extra layers: the scenario UI plug-in (TB.UI.scenarios[id].layers(ctx, state))
 * and the view (view.layers) may return { tiles, marks, edges, pieces, top: svg, hide: ['barbarians', ...] }.
 * `hide` switches off a default drawing the plug-in replaces: 'robber', 'bridges', 'knights', 'barbarians',
 * 'wagons', 'trains', 'grounds', 'bridgeSites', 'xEdges'. */
(function (root) {
  'use strict';
  const BH = root.BH, TB = root.TB, CL = root.CL;
  const Art = TB.Art;
  const Board = (TB.Board = {});
  const S = Art.R;
  const f = (n) => Math.round(n * 10) / 10;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const SQ3 = Math.sqrt(3);
  const D = 180 / Math.PI;
  // the sea frame makes the board seven hexes wide, so the pieces are drawn a little larger to read well
  const PK = 1.14;
  Board.PK = PK;
  const label = (k) => (TB.LABEL && TB.LABEL[k]) || k.charAt(0).toUpperCase() + k.slice(1);
  const nums = (hx) => (hx.nums ? hx.nums : hx.num ? [hx.num] : []);

  // neutral players (Catan for Two) have colours of their own, outside the four seat colours
  const EXTRA_COLORS = {
    slate: { fill: '#8d96a0', dark: '#59616b', line: '#1f2328', text: '#ffffff', name: 'Slate' },
    moss: { fill: '#7f9a3e', dark: '#4d6122', line: '#1d2610', text: '#ffffff', name: 'Moss' },
  };
  Board.EXTRA_COLORS = EXTRA_COLORS;
  const colorByName = (c) => Art.COLORS[c] || EXTRA_COLORS[c] || Art.COLORS.onyx;
  /* Colour of any seat: a player, or a neutral (ids players.length + i). */
  Board.colorOf = function (state, p) {
    if (p == null) return Art.COLORS.onyx;
    if (p < state.players.length) return colorByName(state.players[p].color);
    const n = (state.neutrals || [])[p - state.players.length];
    return colorByName(n ? n.color : 'slate');
  };
  Board.nameOf = function (state, p) {
    if (p == null) return 'Nobody';
    if (p < state.players.length) return state.players[p].name;
    const n = (state.neutrals || [])[p - state.players.length];
    return n ? n.name : 'Neutral';
  };

  // ------------------------------------------------------------ geometry helpers
  const topoOf = (state) => TB.topo(state.grid, state.extras);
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
  const SPECIAL = {
    lake: 'The lake: produces fish on 2, 3, 11 and 12 for every building on its shore',
    swamp: 'Swamp: a river mouth; produces nothing',
    watering: 'The watering hole: no number and no production; the merchant trains start from its corners',
    castle: 'The castle: no number. The coloured dots on its sides show which knights a die roll costs after a battle',
    quarry: 'Quarry: a commodity hex. Drive your wagon to its plaza to deliver tools and pick up sand or marble',
    glassworks: 'Glassworks: a commodity hex. Deliver sand here and pick up glass or tools',
    ccastle: 'Castle: a commodity hex. Deliver marble or glass here and pick up tools or sand',
    desert: 'Desert: produces nothing',
  };

  function hexTitle(state, id) {
    const h = state.hexes[id];
    if (h.terrain === 'sea') return 'Sea: part of the frame around the island';
    const T = TB.TERRAIN[h.terrain] || { name: h.terrain };
    const robber = state.robber === id ? '. The robber is here, so it produces nothing' : '';
    const conq = h.conquered ? '. Conquered by the barbarians: it produces nothing and nothing may be built on it' : '';
    const barb = h.barbarians ? '. ' + h.barbarians + ' barbarian' + (h.barbarians === 1 ? '' : 's') + ' on its coast' : '';
    if (h.terrain === 'lake') return 'A lake: on ' + nums(h).join(', ') + ' it gives fish to every building on its shore' + robber;
    if (SPECIAL[h.terrain] && !T.res) return SPECIAL[h.terrain] + robber + barb + conq;
    const ns = nums(h);
    if (!T.res || !ns.length) return T.name + ': produces nothing' + robber + barb + conq;
    const pips = ns.reduce((n, x) => n + (BH.PIPS[x] || 0), 0);
    return T.name + ' ' + ns.join(' and ') + (h.letter ? ' (disc ' + h.letter + ')' : '') + ': comes up ' + pips + ' times in 36 rolls. ' +
      'Each settlement beside it gets 1 ' + label(T.res).toLowerCase() + ', each city 2' + robber + barb + conq;
  }
  Board.hexTitle = hexTitle;

  function port(state, T, p) {
    const e = T.edges[p.edge];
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
  const edgeAngle = (T, e) => { const ed = T.edges[e], va = T.verts[ed.a], vb = T.verts[ed.b]; return Math.atan2(vb.y - va.y, vb.x - va.x) * D; };

  // a map-like field of the state: an object {key: value} or an array, read as [[key, value], ...]
  const entries = (o) => {
    if (!o) return [];
    if (Array.isArray(o)) return o.map((v, i) => [i, v]).filter((x) => x[1] != null && x[1] !== false);
    return Object.keys(o).map((k) => [+k, o[k]]).filter((x) => x[1] != null && x[1] !== false);
  };
  Board.entries = entries;
  const ownerOf = (v) => (typeof v === 'number' ? v : v && typeof v === 'object' ? (v.p != null ? v.p : v.player != null ? v.player : v.owner) : null);
  Board.ownerOf = ownerOf;

  // corners of a commodity hex that carry a path to its plaza
  function plazaCorners(state, h) {
    const pl = ((state.layout && state.layout.plazas) || []).find((p) => p.hex === h) ||
      ((state.extras && state.extras.plazas) || []).find((p) => p.hex === h);
    return pl ? pl.corners || [] : [];
  }
  // where a river runs through a hex: {in, out, mouth}
  function riverOf(state, h) {
    const L = state.layout || {};
    const fl = L.riverFlow && L.riverFlow[h];
    if (!fl) return null;
    const mouth = (L.swamps || []).includes(h);
    return { in: fl.in, out: fl.out, mouth };
  }

  // ------------------------------------------------------------ render
  Board.render = function (state, view) {
    view = view || {};
    const T = topoOf(state);
    const L = state.layout || {};
    const tg = view.targets || { verts: {}, edges: {}, hexes: {} };
    const fresh = view.fresh || { verts: {}, edges: {} };
    const colorOf = (p) => Board.colorOf(state, p);
    const mine = colorOf(view.me || 0);
    const box = Board.viewBox(state);
    const seed0 = state.artSeed != null ? state.artSeed : (state.seed || 0) % 9973;
    const hx = (id) => f(T.hexes[id].x * S), hy = (id) => f(T.hexes[id].y * S);
    const vx = (v) => f(T.verts[v].x * S), vy = (v) => f(T.verts[v].y * S);
    const ex = (e) => f(T.edges[e].x * S), ey = (e) => f(T.edges[e].y * S);
    const land = state.hexes.map(isLand);
    const at = (id, inner, extra) => `<g transform="translate(${hx(id)},${hy(id)})"${extra || ''}>${inner}</g>`;
    const ctx = { S, T, PK, Art, hx, hy, vx, vy, ex, ey, f, esc, colorOf, nameOf: (p) => Board.nameOf(state, p), view, box, edgeAngle: (e) => edgeAngle(T, e) };
    // extra layers: the scenario plug-in, then the view
    const extra = { tiles: '', marks: '', edges: '', pieces: '', top: '' };
    const hide = {};
    const addLayers = (o) => {
      if (!o) return;
      for (const k in extra) if (o[k]) extra[k] += o[k];
      for (const k of o.hide || []) hide[k] = true;
    };
    const plug = TB.UI && TB.UI.scenarios && TB.UI.scenarios[state.scenario];
    if (plug && typeof plug.layers === 'function') {
      try { addLayers(plug.layers(ctx, state)); } catch (err) { if (root.console) console.error(err); }
    }
    if (typeof view.layers === 'function') addLayers(view.layers(ctx, state));
    else addLayers(view.layers);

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
    for (const p of state.ports || []) s += port(state, T, p);

    // land
    for (const h of T.hexes) {
      if (!land[h.id]) continue;
      const hs = state.hexes[h.id];
      const info = TB.TERRAIN[hs.terrain] && TB.TERRAIN[hs.terrain].commodity ? { paths: plazaCorners(state, h.id) } : hs.terrain === 'lake' ? { nums: nums(hs) } : null;
      s += at(h.id, `<title>${esc(hexTitle(state, h.id))}</title>` + Art.tile(hs.terrain, seed0 + h.id * 7, info), ` class="hex t-${hs.terrain}"`);
    }
    // rivers, flowing hex to hex, spreading into a delta at the mouths
    for (const h of T.hexes) {
      const r = land[h.id] && riverOf(state, h.id);
      if (r) s += at(h.id, Art.river(r.in, r.out, seed0 + h.id, { mouth: r.mouth }));
    }
    s += extra.tiles;

    // number discs (not on the lake, which has its own printed numbers, nor on the commodity hexes)
    for (const h of T.hexes) {
      if (!land[h.id]) continue;
      const hs = state.hexes[h.id];
      if (hs.terrain === 'lake' || (TB.TERRAIN[hs.terrain] && TB.TERRAIN[hs.terrain].commodity)) continue;
      const ns = nums(hs);
      if (!ns.length) continue;
      const blocked = state.robber === h.id;
      if (hs.conquered) {
        s += at(h.id, `<g class="tb-facedown"><title>Conquered: its number disc lies face down</title><circle cy="1.8" r="17.6" fill="#3a2a14"/><circle r="17.2" fill="#8a6a3e"/><circle r="13" fill="none" stroke="#c7a46a" stroke-width="1.4" stroke-dasharray="3 3"/>` +
          `<path d="M-6 -6L6 6M6 -6L-6 6" stroke="#c7a46a" stroke-width="2.4" stroke-linecap="round"/></g>`);
        continue;
      }
      const pulse = !!(view.pulseNum && ns.includes(view.pulseNum) && !blocked);
      if (ns.length > 1) s += at(h.id, `<g class="tb-discs${blocked ? ' blocked' : ''}${pulse ? ' pulse' : ''}">${Art.discPair(ns[0], ns[1])}</g>`);
      else {
        // the 5–6 island's discs run past Y to Za, Zb, Zc: a two-letter tab is drawn a size smaller (styles.css)
        const letter = view.letters ? hs.letter : null;
        const disc = CL.Art.disc(ns[0], { blocked, pulse, letter });
        s += at(h.id, letter && String(letter).length > 1 ? `<g class="tb-l2">${disc}</g>` : disc);
      }
    }

    // fishing grounds on the frame notches
    if (!hide.grounds) {
      for (const g of L.fishGrounds || []) {
        const nv = T.verts[g.notch], sh = T.hexes[g.hex];
        if (!nv || !sh) continue;
        const rot = Math.atan2(nv.y - sh.y, nv.x - sh.x) * D - 90;
        s += `<g transform="translate(${vx(g.notch)},${vy(g.notch)})"><title>Fishing ground ${g.num}: on a ${g.num}, buildings on its three coastal corners catch fish</title>${Art.fishingGround(g.num, rot)}</g>`;
      }
    }
    // bridge sites: dashed planks where a bridge may cross the water
    if (!hide.bridgeSites) {
      const bridges = state.bridges || {};
      for (const e of L.bridgeSites || []) {
        if (bridges[e] != null) continue;
        const [x1, y1, x2, y2] = seg(T, e, 0.24, 0.76);
        s += `<g class="tb-bsite"><title>Bridge site: only a bridge may be built across here</title><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#5a3a1a" stroke-width="7" stroke-linecap="round" opacity=".45"/>` +
          `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#f3e2b8" stroke-width="3.2" stroke-dasharray="3 4" stroke-linecap="round"/></g>`;
      }
    }
    // X markers: no roads on the coast of a commodity hex
    if (!hide.xEdges) {
      for (const e of L.xEdges || []) s += `<g transform="translate(${ex(e)},${ey(e)})"><title>No road may be built here</title>${Art.xMarker()}</g>`;
    }
    s += extra.marks;

    // hex targets under the pieces
    for (const id in tg.hexes) {
      const t = tg.hexes[id];
      s += `<g class="tgt tgt-h ${t.kind || ''}" data-h="${id}" tabindex="0" role="button" aria-label="${esc(t.label || 'Choose this hex')}" transform="translate(${hx(id)},${hy(id)})"><title>${esc(t.label || 'Choose this hex')}</title>` +
        `<polygon points="${Art.hexPoints(S - 5)}" class="tgt-hex"/>${t.text != null ? `<text y="-24" text-anchor="middle" class="tgt-text hex-text">${esc(t.text)}</text>` : ''}</g>`;
    }
    // hexes the friendly robber has to leave alone (or any other marked hex)
    for (const id in view.shields || {}) {
      s += `<g class="tb-shield" transform="translate(${hx(id)},${hy(id)})"><title>${esc(view.shields[id])}</title><polygon points="${Art.hexPoints(S - 8)}" class="shield-hex"/>` +
        `<g transform="translate(0 -30)"><path d="M0 -9L8 -6V0C8 5 4 8 0 10C-4 8 -8 5 -8 0V-6Z" class="shield-ic"/><path d="M-3 0L-.5 2.5L3.5 -2.5" class="shield-tick"/></g></g>`;
    }

    if (!hide.robber && state.robber != null && state.robber >= 0 && state.hexes[state.robber] && cfgOn(state, 'robber')) {
      s += `<g transform="translate(${f(hx(state.robber) + 27)},${f(hy(state.robber) - 12)}) scale(${PK})" class="piece robber"><title>The robber: this hex produces nothing while it stands here</title><g class="${fresh.robber ? 'pop' : ''}">${BH.Art.robber()}</g></g>`;
    } else if (!hide.robber && state.robber === -1 && cfgOn(state, 'robber')) {
      // off the board: it waits in the corner of the frame until someone moves it
      const x = box.x + 40, y = box.y + 44;
      s += `<g class="piece robber off" transform="translate(${f(x)},${f(y)})"><title>The robber is off the board: no hex is blocked</title>` +
        `<circle r="27" class="robber-off"/><g transform="scale(${PK})" class="${fresh.robber ? 'pop' : ''}">${BH.Art.robber()}</g>` +
        `<text y="40" text-anchor="middle" class="off-label">off the board</text></g>`;
    }

    // roads
    (state.roads || []).forEach((p, e) => {
      if (p == null) return;
      const [x1, y1, x2, y2, ax, ay, bx, by] = seg(T, e, 0.2, 0.8);
      const c = colorOf(p);
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const ox = f((-(by - ay) / len) * 1.7), oy = f(((bx - ax) / len) * 1.7 - 0.6);
      const dmg = state.damaged && state.damaged[e];
      s += `<g class="road${fresh.edges[e] ? ' pop' : ''}${dmg ? ' damaged' : ''}" filter="url(#bh-shadow)"><title>${esc(Board.nameOf(state, p))}'s road${dmg ? ' (damaged by the earthquake: repair it for 1 brick and 1 wood)' : ''}</title><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.line}" stroke-width="12" stroke-linecap="round"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.fill}" stroke-width="8" stroke-linecap="round"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(255,255,255,.38)" stroke-width="1.8" stroke-linecap="round" transform="translate(${ox},${oy})"/>` +
        (dmg ? `<g transform="translate(${ex(e)},${ey(e)}) rotate(${f(edgeAngle(T, e))})"><path d="M-4 -9L2 -3L-3 1L4 9" stroke="#1b1208" stroke-width="4.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M-4 -9L2 -3L-3 1L4 9" stroke="#ffd45a" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>` : '') + `</g>`;
    });
    // bridges (Rivers)
    if (!hide.bridges) {
      for (const [e, v] of entries(state.bridges)) {
        const p = ownerOf(v);
        if (p == null || !T.edges[e]) continue;
        s += `<g transform="translate(${ex(e)},${ey(e)}) rotate(${f(edgeAngle(T, e))}) scale(${PK})" class="piece${fresh.edges[e] ? ' pop' : ''}"><title>${esc(Board.nameOf(state, p))}'s bridge</title>${Art.bridge(colorOf(p))}</g>`;
      }
    }
    // merchant trains: a grey wagon on each train edge, nose along the train
    if (!hide.trains) {
      const drawn = {};
      for (const tr of state.trains || []) {
        const list = tr.edges || [];
        list.forEach((e, i) => {
          if (!T.edges[e]) return;
          let rot = edgeAngle(T, e);
          const prev = list[i - 1];
          const ed = T.edges[e];
          let from = null;
          if (prev != null && T.edges[prev]) { const pd = T.edges[prev]; from = ed.a === pd.a || ed.a === pd.b ? ed.a : ed.b; }
          else if (tr.origin != null && (tr.origin === ed.a || tr.origin === ed.b)) from = tr.origin;
          if (from != null) {
            const to = from === ed.a ? ed.b : ed.a;
            rot = Math.atan2(T.verts[to].y - T.verts[from].y, T.verts[to].x - T.verts[from].x) * D;
          }
          drawn[e] = 1;
          s += `<g transform="translate(${ex(e)},${ey(e)})" class="piece${fresh.edges[e] ? ' pop' : ''}"><title>A wagon of a merchant train</title>${Art.tradeWagon(rot)}</g>`;
        });
      }
      for (const [e] of entries(state.wagons)) {
        if (drawn[e] || !T.edges[e]) continue;
        s += `<g transform="translate(${ex(e)},${ey(e)})" class="piece"><title>A wagon of a merchant train</title>${Art.tradeWagon(edgeAngle(T, e))}</g>`;
      }
    }
    s += extra.edges;

    // edge targets: open paths glow, with a ghost of your road
    for (const id in tg.edges) {
      const t = tg.edges[id];
      const ed = T.edges[id];
      const [x1, y1, x2, y2] = seg(T, +id, 0.22, 0.78);
      const gc = t.color || mine;
      s += `<g class="tgt tgt-e ${t.kind || ''}${t.ghost ? ' ghosted' : ''}" data-e="${id}" tabindex="0" role="button" aria-label="${esc(t.label || 'Place a road here')}"${t.ghost ? ` style="--gc:${gc.fill};--gl:${gc.line}"` : ''}><title>${esc(t.label || 'Place a road here')}</title>` +
        `<circle cx="${f(ed.x * S)}" cy="${f(ed.y * S)}" r="13" class="tgt-dot"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="tgt-hit"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="tgt-line"/></g>`;
    }

    // buildings
    const inactive = view.inactive || {};
    (state.buildings || []).forEach((b, v) => {
      if (!b) return;
      const c = colorOf(b.p);
      const art = b.type === 'city' ? BH.Art.city(c) : BH.Art.settlement(c);
      s += `<g transform="translate(${vx(v)},${vy(v)})" class="piece${inactive[v] ? ' conquered' : ''}"><title>${esc(Board.nameOf(state, b.p) + "'s " + b.type + (inactive[v] ? ' (conquered: it scores nothing)' : ''))}</title><g class="${fresh.verts[v] ? 'pop' : ''}"><g transform="scale(${PK})">${art}</g></g></g>`;
    });
    // knights (Barbarian Attack) on edges
    if (!hide.knights) {
      for (const [e, v] of entries(state.knights)) {
        const p = ownerOf(v);
        if (p == null || !T.edges[e]) continue;
        s += `<g transform="translate(${ex(e)},${ey(e)}) scale(${PK})" class="piece${fresh.edges[e] ? ' pop' : ''}"><title>${esc(Board.nameOf(state, p))}'s knight</title>${Art.knight(colorOf(p))}</g>`;
      }
    }
    // barbarians: on coastal hexes (Barbarian Attack) or on edges (Traders & Barbarians)
    if (!hide.barbarians) {
      const SPOTS = [[-30, -16], [30, -16], [0, 34]];
      state.hexes.forEach((hs, h) => {
        const n = hs.barbarians || 0;
        for (let i = 0; i < Math.min(n, 3); i++) {
          s += `<g transform="translate(${f(+hx(h) + SPOTS[i][0])},${f(+hy(h) + SPOTS[i][1])}) scale(${PK})" class="piece"><title>${n} barbarian${n === 1 ? '' : 's'} on this coast</title>${Art.barbarian()}</g>`;
        }
      });
      let edges = null;
      if (state.scenario === 'traders') {
        if (Array.isArray(state.barbarians)) edges = state.barbarians;
        else if (state.barbarians && typeof state.barbarians === 'object') edges = Object.keys(state.barbarians).filter((k) => state.barbarians[k]).map(Number);
        else if (state.sc && Array.isArray(state.sc.barbarians)) edges = state.sc.barbarians;
        else edges = L.barbarianStarts || [];
      }
      for (const e of edges || []) {
        if (!T.edges[e]) continue;
        s += `<g transform="translate(${ex(e)},${ey(e)}) scale(${PK})" class="piece"><title>A barbarian: wagons pay 2 more to pass, and a road here can be robbed</title>${Art.barbarian()}</g>`;
      }
    }
    // the traders' covered wagons on corners (a plaza included)
    if (!hide.wagons) {
      state.players.forEach((pl, p) => {
        const w = pl.wagon;
        if (!w || w.v == null || !T.verts[w.v]) return;
        const same = state.players.filter((q, i) => i < p && q.wagon && q.wagon.v === w.v).length;
        // beside a building rather than on top of it
        const busy = state.buildings[w.v] ? 1 : 0;
        const dx = same * 10 + busy * 15, dy = -same * 6 + busy * 13;
        s += `<g transform="translate(${f(+vx(w.v) + dx)},${f(+vy(w.v) + dy - 4)}) scale(${PK * 0.92})" class="piece${fresh.wagon === p ? ' pop' : ''}"><title>${esc(pl.name)}'s wagon (level ${w.level || 1}${w.cargo ? ', carrying ' + w.cargo : ''})</title>${Art.wagon(colorOf(p))}` +
          (w.cargo ? `<g transform="translate(0 -24) scale(.55)">${Art.commodity(w.cargo)}</g>` : '') + `</g>`;
      });
    }
    s += extra.pieces;

    // vertex targets
    for (const id in tg.verts) {
      const t = tg.verts[id];
      const gc = t.color || mine;
      let body;
      if (t.ghost) {
        const art = t.ghost === 'city' ? BH.Art.city(gc) : BH.Art.settlement(gc);
        body = `<circle r="24" class="tgt-hit"/><g class="ghost"><g transform="scale(${PK})">${art}</g></g>` +
          (t.text != null ? `<g transform="translate(15,-16) scale(1.1)"><circle r="8.5" class="ghost-badge"/><text y="3.4" text-anchor="middle" class="tgt-text">${esc(t.text)}</text></g>` : '');
      } else {
        body = `<circle r="24" class="tgt-hit"/><circle r="${t.over ? 22 : 12.5}" class="tgt-ring"/>` +
          (t.text != null ? `<text y="3.6" text-anchor="middle" class="tgt-text">${esc(t.text)}</text>` : '');
      }
      s += `<g class="tgt tgt-v ${t.kind || ''}${t.over ? ' over' : ''}${t.ghost ? ' ghosted' : ''}" data-v="${id}" tabindex="0" role="button" aria-label="${esc(t.label || 'Choose this corner')}" transform="translate(${vx(id)},${vy(id)})"><title>${esc(t.label || 'Choose this corner')}</title>${body}</g>`;
    }

    // hint marks: { verts:[], edges:[], hexes:[] }
    const mk = view.marks;
    if (mk) {
      for (const v of mk.verts || []) s += `<circle cx="${vx(v)}" cy="${vy(v)}" r="20" class="hint-ring"/>`;
      for (const e of mk.edges || []) {
        const ed = T.edges[e];
        s += `<line x1="${vx(ed.a)}" y1="${vy(ed.a)}" x2="${vx(ed.b)}" y2="${vy(ed.b)}" class="hint-line"/>`;
      }
      for (const h of mk.hexes || []) if (T.hexes[h]) s += `<polygon points="${Art.hexPoints(S - 8)}" transform="translate(${hx(h)},${hy(h)})" class="hint-hex"/>`;
    }
    s += extra.top;
    return s;
  };

  // is a module switch on (true unless the scenario module sets it false)
  function cfgOn(state, k) {
    const m = TB.SC && TB.SC[state.scenario];
    if (m && m[k] !== undefined) return m[k] !== false;
    // the scenarios without a robber (or awards), before their module has loaded
    const OFF = { robber: ['barbarians', 'traders'], largestArmy: ['barbarians'], longestRoute: ['traders'], gold: [] };
    return !(OFF[k] && OFF[k].includes(state.scenario));
  }
  Board.cfgOn = cfgOn;
})(typeof globalThis !== 'undefined' ? globalThis : window);
