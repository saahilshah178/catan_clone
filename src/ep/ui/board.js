/* Corsair Reach — board renderer. Produces one SVG string for the whole chart in its sea frame (with the
 * three mission tracks printed on the frame) from the game state plus a "view": click targets,
 * selection, hint marks, freshly placed pieces, the dice total to pulse.
 *
 *   Board.viewBox(state)          -> {x, y, w, h, str}   set it on the <svg>, and --ar = w/h
 *   Board.render(state, view)     -> SVG markup for the <svg>'s innerHTML
 *   Board.bind(svgEl, cb)         -> listens for clicks / Enter / Space on targets: cb({kind, id})
 *                                    kind: 'vertex' | 'edge' | 'hex' | 'ship'; id: vertex/edge/hex id or ship id
 *   Board.targetOf(el)            -> {kind, id} for a clicked element, or null
 *   Board.harborSpots(state)      -> starting harbor spots (vertex ids)
 *   Board.anchors(state)          -> the Council Isle's two anchor vertices [top, bottom]
 *   Board.shipXY(state, ship)     -> where a ship is drawn {x, y} (for animations)
 *   Board.layout(state)           -> frame and track geometry (board units)
 *
 * view: {
 *   me,                       the seat whose colours ghost pieces take
 *   targets: { verts: {v: t}, edges: {e: t}, hexes: {h: t}, ships: {shipId: t} }
 *     t (all):   { kind?, label? }                      kind is a class: 'danger' | 'select' | 'pirate' | ...
 *     verts:     { ghost?: 'settlement'|'harbor', over?, text? }
 *     edges:     { ghost?, ship?, text?, explore?, tribute? }   ship: a sea lane (ghost ship), text: e.g. MP cost
 *   selectedShip,             a ship id to ring
 *   path: [e...],             a planned route to draw (dotted)
 *   fresh: { verts:{}, edges:{}, ships:{}, hexes:{}, pirate },   pieces to pop in (hexes: a new fish haul)
 *   pulseNum,                 the number just rolled
 *   marks: { verts:[], edges:[], hexes:[], ships:[] },   hint marks
 *   harborSpots: true|false|[v...]  starting harbor spot markers (default: shown while state.phase is 'setup')
 * }
 */
(function (root) {
  'use strict';
  const BH = root.BH, EP = root.EP;
  const Art = EP.Art;
  const Board = (EP.Board = {});
  const S = Art.R;
  const f = (n) => Math.round(n * 10) / 10;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // the chart is twelve hexes wide, so the pieces are drawn larger to stay readable
  const PK = 1.3;
  Board.PK = PK;
  const label = (k) => (EP.LABEL && EP.LABEL[k]) || k.charAt(0).toUpperCase() + k.slice(1);
  const WATER = { sea: 1, fish: 1 };
  const isWater = (h) => !!h && !h.hidden && !!WATER[h.terrain];
  const isLand = (h) => !!h && !h.hidden && !!h.terrain && !WATER[h.terrain] && h.terrain !== 'council';
  Board.isLand = isLand;
  Board.isWater = isWater;

  const topoOf = (state) => EP.topo(state.grid);
  Board.topo = topoOf;

  // ------------------------------------------------------------ the frame and the tracks
  const TRACK = { sw: 58, gap: 5, sh: 74, title: 26, tile: 50 };
  const BAND = 146; // the top and bottom frame bands hold the tracks
  const SIDE = 26;
  const INSET = 14; // frame water between the chart's outer corners and the bands
  const MISSION_ORDER = ['lairs', 'fish', 'spice'];
  const VP_OF = (m) => (EP.MISSIONS && EP.MISSIONS[m] && EP.MISSIONS[m].vp) || (m === 'spice' ? [0, 1, 1, 2, 2, 3, 3] : [0, 1, 1, 2, 2, 2, 3, 3]);
  const layoutCache = new Map();
  Board.layout = function (state) {
    const T = topoOf(state);
    if (layoutCache.has(T.key)) return layoutCache.get(T.key);
    const b = T.bounds;
    const cx0 = b.minX * S, cx1 = b.maxX * S, cy0 = b.minY * S, cy1 = b.maxY * S;
    const X0 = cx0 - INSET - SIDE, X1 = cx1 + INSET + SIDE;
    const Y0 = cy0 - INSET - BAND, Y1 = cy1 + INSET + BAND;
    const trackW = (m) => VP_OF(m).length * (TRACK.sw + TRACK.gap) + TRACK.tile + 8;
    const ty = Y0 + 30, by = cy1 + INSET + 26;
    const L = {
      chart: { x0: cx0, x1: cx1, y0: cy0, y1: cy1 },
      frame: { x: X0, y: Y0, w: X1 - X0, h: Y1 - Y0 },
      tracks: {
        lairs: { x: X0 + 44, y: ty, w: trackW('lairs') },
        fish: { x: X1 - 44 - trackW('fish'), y: ty, w: trackW('fish') },
        spice: { x: X0 + 44, y: by, w: trackW('spice') },
      },
      cartouche: { x: X1 - 96 - 400, y: by, w: 400, h: TRACK.title + TRACK.sh },
    };
    const pad = 4;
    L.box = { x: f(X0 - pad), y: f(Y0 - pad), w: f(X1 - X0 + pad * 2), h: f(Y1 - Y0 + pad * 2) };
    L.box.str = L.box.x + ' ' + L.box.y + ' ' + L.box.w + ' ' + L.box.h;
    layoutCache.set(T.key, L);
    if (layoutCache.size > 16) layoutCache.delete(layoutCache.keys().next().value);
    return L;
  };
  Board.viewBox = (state) => Board.layout(state).box;

  // ------------------------------------------------------------ derived places
  Board.harborSpots = function (state) {
    const T = topoOf(state);
    const out = [];
    for (const v of T.verts) {
      let start = false, sea = false;
      for (const h of v.hexes) {
        const hx = state.hexes[h];
        if (hx.region === 'start') start = true;
        if (!hx.hidden && (hx.terrain === 'sea' || hx.terrain === 'council' || hx.terrain === 'fish')) sea = true;
      }
      if (start && sea) out.push(v.id);
    }
    return out;
  };
  Board.anchors = function (state) {
    const T = topoOf(state);
    const c = state.council != null ? state.council : state.hexes.findIndex((h) => h.terrain === 'council');
    if (c < 0) return [];
    const vs = T.hexes[c].v.slice().sort((a, b) => T.verts[a].y - T.verts[b].y);
    return [vs[0], vs[vs.length - 1]];
  };

  // ships sharing an edge sit side by side
  function shipSpots(state, T) {
    const byEdge = {};
    for (const sh of state.ships || []) if (sh && sh.e != null && sh.e >= 0) (byEdge[sh.e] = byEdge[sh.e] || []).push(sh);
    const pos = {};
    for (const e in byEdge) {
      const list = byEdge[e].slice().sort((a, b) => a.id - b.id);
      const ed = T.edges[e], va = T.verts[ed.a], vb = T.verts[ed.b];
      let dx = vb.x - va.x, dy = vb.y - va.y;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      if (Math.abs(dx) < 0.3) { dx = 1; dy = 0; } // an upright edge: put them left and right of it
      const cx = ed.x * S, cy = ed.y * S - 2;
      if (list.length === 1) pos[list[0].id] = { x: cx, y: cy, k: 1 };
      else list.forEach((sh, i) => { const o = i ? 17 : -17; pos[sh.id] = { x: cx + dx * o, y: cy + dy * o, k: 0.86 }; });
    }
    return pos;
  }
  Board.shipXY = function (state, ship) {
    const p = shipSpots(state, topoOf(state))[ship.id];
    return p ? { x: f(p.x), y: f(p.y) } : null;
  };

  function missionHolder(state, m) {
    if (EP.E && EP.E.missionHolder) { try { return EP.E.missionHolder(state, m); } catch (err) { /* fall back */ } }
    const pos = (state.missions && state.missions[m]) || [];
    const at = (state.missionAt && state.missionAt[m]) || [];
    let best = -1;
    pos.forEach((v, p) => {
      if (v < 1) return;
      if (best < 0 || v > pos[best] || (v === pos[best] && (at[p] != null ? at[p] : Infinity) < (at[best] != null ? at[best] : Infinity))) best = p;
    });
    return best < 0 ? null : best;
  }
  Board.missionHolder = missionHolder;

  // ------------------------------------------------------------ titles
  function hexTitle(state, id) {
    const h = state.hexes[id];
    if (h.hidden) {
      const R = EP.REGIONS && EP.REGIONS[h.region];
      return (R ? R.name : 'Unexplored waters') + ': unexplored. Sail a ship to one of its corners to discover what lies here.';
    }
    const pir = state.pirate && state.pirate.hex === id ? ' The pirate ship of ' + state.players[state.pirate.p].name + ' lies here: ships that sail along this hex pay it 1 gold.' : '';
    switch (h.terrain) {
      case 'sea': return 'Open sea: ships sail along its edges.' + ((EP.E && EP.E.onFrame ? EP.E.onFrame(state, id) : h.frame) ? ' This sea is printed on the frame: no pirate ship may be placed here.' : '') + pir;
      case 'fish': return 'Fish shoal ' + (h.shoal || '') + ': when the fish roll shows ' + (h.shoal || 'its number') + ', a fish haul appears here.' + (h.fish ? ' A fish haul lies here, ready to load.' : '') + pir;
      case 'council': return 'The Council Isle: unload fish hauls and spice sacks at its top or bottom anchor to advance on the mission tracks.';
      case 'gold': {
        if (!h.lair || !h.lair.captured) return 'Gold field held by a pirate lair: ' + ((h.lair && h.lair.crews.length) || 0) + ' of 3 crews have landed. The third crew captures it; nothing may be built here before then.';
        return 'Gold field ' + h.num + ': comes up ' + (BH.PIPS[h.num] || 0) + ' times in 36 rolls. Each building beside it takes 2 gold.';
      }
      case 'spice': {
        const N = (EP.SPICE && EP.SPICE[h.spice]) || { name: 'Spice farm', text: '' };
        return 'Spice farm (' + N.name + (h.spice === 'pirate' && h.bonus ? ' ' + h.bonus : '') + '): ' + N.text + ' ' + (h.sacks || 0) + ' spice sack' + (h.sacks === 1 ? '' : 's') + ' left. Land a crew here to gain the ability and build here.';
      }
    }
    const T = EP.TERRAIN && EP.TERRAIN[h.terrain];
    const name = T ? T.name : label(h.terrain);
    const res = T && T.res;
    return name + ' ' + h.num + ': comes up ' + (BH.PIPS[h.num] || 0) + ' times in 36 rolls. Each settlement or harbor settlement beside it takes 1 ' + (res ? label(res).toLowerCase() : 'card') + '.' +
      (h.fixed ? ' This pasture is printed on the frame.' : '');
  }
  Board.hexTitle = hexTitle;

  const seg = (T, e, a, b) => {
    const ed = T.edges[e], va = T.verts[ed.a], vb = T.verts[ed.b];
    const ax = va.x * S, ay = va.y * S, bx = vb.x * S, by = vb.y * S;
    return [f(ax + (bx - ax) * a), f(ay + (by - ay) * a), f(ax + (bx - ax) * b), f(ay + (by - ay) * b), ax, ay, bx, by];
  };

  // ------------------------------------------------------------ the frame
  function frame(state, L, colors) {
    const F = L.frame;
    let s = `<g class="ep-frame">` +
      `<rect x="${f(F.x)}" y="${f(F.y)}" width="${f(F.w)}" height="${f(F.h)}" rx="26" fill="url(#ep-g-frame)"/>` +
      `<rect x="${f(F.x)}" y="${f(F.y)}" width="${f(F.w)}" height="${f(F.h)}" rx="26" fill="url(#ep-frame-waves)"/>` +
      `<rect x="${f(F.x + 3)}" y="${f(F.y + 3)}" width="${f(F.w - 6)}" height="${f(F.h - 6)}" rx="23" class="ep-frame-rope"/>` +
      `<rect x="${f(F.x + 10)}" y="${f(F.y + 10)}" width="${f(F.w - 20)}" height="${f(F.h - 20)}" rx="18" class="ep-frame-line"/></g>`;
    for (const m of MISSION_ORDER) s += track(state, m, L.tracks[m], colors);
    s += cartouche(L.cartouche, state.target);
    return s;
  }

  const TRACK_ICON = { lairs: 'lair', fish: 'fish', spice: 'spice' };
  const TRACK_HINT = {
    lairs: 'capture a lair: 1 step · hero: 1 more',
    fish: '1 step per fish haul delivered',
    spice: '1 step per spice sack delivered',
  };
  function track(state, m, at, colors) {
    const M = (EP.MISSIONS && EP.MISSIONS[m]) || { name: m };
    const vp = VP_OF(m);
    const pos = (state.missions && state.missions[m]) || [];
    const holder = missionHolder(state, m);
    const { sw, gap, sh, title } = TRACK;
    let s = `<g class="ep-track ep-track-${m}" transform="translate(${f(at.x)},${f(at.y)})">`;
    s += `<g class="ep-track-head">` + Art.iconInline(TRACK_ICON[m], 0, -15, 20) +
      `<text x="26" y="0" class="ep-track-title">${esc(M.name)}</text>` +
      `<text x="${f(vp.length * (sw + gap) - gap)}" y="0" text-anchor="end" class="ep-track-hint">${esc(TRACK_HINT[m])}</text></g>`;
    for (let i = 0; i < vp.length; i++) {
      const x = i * (sw + gap), y = title - 14;
      const here = [];
      pos.forEach((v, p) => { if (Math.min(v, vp.length - 1) === i) here.push(p); });
      const who = here.map((p) => state.players[p].name).join(', ');
      s += `<g transform="translate(${f(x)},${f(y)})"><title>${esc(i ? M.name + ', space ' + i + ': ' + vp[i] + ' victory point' + (vp[i] === 1 ? '' : 's') : M.name + ': the start')}${who ? esc('. Here: ' + who) : ''}</title>`;
      s += `<rect width="${sw}" height="${sh}" rx="8" class="ep-space${i ? '' : ' start'}${i === vp.length - 1 ? ' last' : ''}"/>`;
      if (i) {
        // the victory points by this space: a big number and a pip for each point
        s += `<text x="${f(sw / 2)}" y="21" text-anchor="middle" class="ep-space-vp">${vp[i]}</text>`;
        for (let k = 0; k < vp[i]; k++) s += `<circle cx="${f(sw / 2 + (k - (vp[i] - 1) / 2) * 7)}" cy="29" r="2.2" class="ep-space-pip"/>`;
      } else {
        s += `<g transform="translate(${f(sw / 2)},20) scale(.95)">${Art.anchorMark(0, 0, 1)}</g>`;
      }
      // the stack of player markers, the first to arrive at the bottom
      const order = here.slice().sort((a, b) => {
        const A = state.missionAt && state.missionAt[m] ? state.missionAt[m] : [];
        return (A[a] != null ? A[a] : a) - (A[b] != null ? A[b] : b);
      });
      // up to four markers stand in one stack; with five or six players a crowded space gets two
      // stacks side by side (the first arrivals on the left), with seven or eight three, so the
      // space's number stays readable
      const cols = order.length > 6 ? 3 : order.length > 4 ? 2 : 1;
      const rows = Math.ceil(order.length / cols);
      order.forEach((p, k) => {
        const c = Math.floor(k / rows), row = k % rows;
        const dx = cols === 3 ? (c - 1) * 17 : cols === 2 ? (c ? 10.5 : -10.5) : 0;
        s += `<g transform="translate(${f(sw / 2 + dx)},${f(sh - 13 - row * 7.5)})${cols === 3 ? ' scale(.88)' : cols > 1 ? ' scale(.95)' : ''}">${Art.missionMarker(colors[p])}</g>`;
      });
      s += `</g>`;
      if (i < vp.length - 1) s += `<path d="M${f(x + sw + 0.5)} ${f(y + sh / 2)}h${gap - 1}" class="ep-space-link"/>`;
    }
    // the bonus tile, beside the last space; ringed in its holder's colour
    const tx = vp.length * (sw + gap) + TRACK.tile / 2 + 4, tyy = title - 14 + sh / 2;
    s += `<g transform="translate(${f(tx)},${f(tyy)}) scale(1.02)" class="ep-bonus${holder != null ? ' held' : ''}">` +
      Art.bonusTile(m, holder != null ? colors[holder] : null) +
      (holder != null ? `<g transform="translate(15,-22)">${Art.missionMarker(colors[holder])}</g><title>${esc((M.tile || m) + ': held by ' + state.players[holder].name + ' (1 victory point)')}</title>` : `<title>${esc((M.tile || m) + ': nobody yet. It goes to whoever is furthest along this track.')}</title>`) +
      `</g>`;
    return s + `</g>`;
  }

  // the title cartouche printed on the bottom band: name, compass rose and the winning score
  function cartouche(at, goal) {
    const target = goal || EP.TARGET || 17;
    const cx = at.x + 38, cy = at.y + at.h / 2 - 4;
    let rose = `<g transform="translate(${f(cx)},${f(cy)})" class="ep-rose">` +
      `<circle r="34" class="ep-rose-ring"/><circle r="27" class="ep-rose-ring thin"/>`;
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4, long = k % 2 === 0 ? 31 : 19;
      const x = Math.sin(a) * long, y = -Math.cos(a) * long;
      const lx = Math.sin(a + 0.32) * 7, ly = -Math.cos(a + 0.32) * 7, rx = Math.sin(a - 0.32) * 7, ry = -Math.cos(a - 0.32) * 7;
      rose += `<path d="M0 0L${f(lx)} ${f(ly)}L${f(x)} ${f(y)}Z" class="ep-rose-a"/><path d="M0 0L${f(rx)} ${f(ry)}L${f(x)} ${f(y)}Z" class="ep-rose-b"/>`;
    }
    rose += `<text y="-38" text-anchor="middle" class="ep-rose-n">N</text></g>`;
    const tx = at.x + 96;
    return `<g class="ep-cartouche">` +
      `<text x="${f(tx)}" y="${f(at.y + 26)}" class="ep-cart-title">Corsair Reach</text>` +
      `<text x="${f(tx + 2)}" y="${f(at.y + 50)}" class="ep-cart-sub">Chart of the Reach and its unknown waters</text>` +
      `<g transform="translate(${f(tx)},${f(at.y + 68)})">` +
      `<rect width="214" height="30" rx="15" class="ep-cart-pill"/>` + Art.iconInline('star', 8, 5, 20) +
      `<text x="34" y="20.5" class="ep-cart-goal">First to ${target} points wins</text></g>` +
      rose + `</g>`;
  }

  // the outline of the playable chart, and the coloured outline of each unexplored region
  function outlines(state, T) {
    let chart = '';
    const reg = { parrot: '', goose: '' };
    for (const e of T.edges) {
      const [x1, y1, x2, y2] = seg(T, e.id, 0, 1);
      const line = `M${x1} ${y1}L${x2} ${y2}`;
      if (e.hexes.length === 1) chart += line;
      for (const r in reg) {
        const n = e.hexes.filter((h) => state.hexes[h].region === r).length;
        if (n === 1) reg[r] += line;
      }
    }
    let s = `<path d="${chart}" class="ep-chart-edge"/>`;
    for (const r in reg) if (reg[r]) s += `<path d="${reg[r]}" class="ep-region-under"/><path d="${reg[r]}" class="ep-region ${r}"/>`;
    return s;
  }

  // ------------------------------------------------------------ render
  Board.render = function (state, view) {
    view = view || {};
    const T = topoOf(state);
    const L = Board.layout(state);
    const tg = view.targets || {};
    const tVerts = tg.verts || {}, tEdges = tg.edges || {}, tHexes = tg.hexes || {}, tShips = tg.ships || {};
    const fresh = view.fresh || {};
    const fv = fresh.verts || {}, fe = fresh.edges || {}, fs = fresh.ships || {};
    const colors = state.players.map((p) => Art.COLORS[p.color] || Art.COLORS.crimson);
    const mine = colors[view.me || 0] || colors[0];
    const seed0 = state.artSeed != null ? state.artSeed : (state.seed || 0) % 9973;
    const hx = (id) => f(T.hexes[id].x * S), hy = (id) => f(T.hexes[id].y * S);
    const vx = (v) => f(T.verts[v].x * S), vy = (v) => f(T.verts[v].y * S);
    const at = (id, inner, extra) => `<g transform="translate(${hx(id)},${hy(id)})"${extra || ''}>${inner}</g>`;
    const land = state.hexes.map((h) => isLand(h) || (h && h.terrain === 'council'));
    const pirateHex = state.pirate && state.pirate.hex != null ? state.pirate.hex : -1;
    let s = Art.defs();

    s += frame(state, L, colors);
    // water first (open sea, shoals and the unexplored backs), then beaches, then land
    for (const h of T.hexes) {
      const hs = state.hexes[h.id];
      if (land[h.id]) continue;
      const kind = hs.hidden ? hs.region || 'parrot' : hs.terrain === 'fish' ? 'fish' : 'sea';
      s += at(h.id, `<title>${esc(hexTitle(state, h.id))}</title>${Art.tile(kind, seed0 + h.id * 7)}`, hs.hidden ? ' class="ep-hidden"' : '');
    }
    for (const h of T.hexes) if (land[h.id] && state.hexes[h.id].terrain !== 'council') s += at(h.id, `<polygon points="${Art.hexPoints(S + 8)}" class="foam"/>`);
    for (const h of T.hexes) if (land[h.id] && state.hexes[h.id].terrain !== 'council') s += at(h.id, `<polygon points="${Art.hexPoints(S + 3)}" class="shore"/>`);
    for (const h of T.hexes) {
      if (!land[h.id]) continue;
      const hs = state.hexes[h.id];
      const terr = hs.fixed ? 'frame-pasture' : hs.terrain;
      s += at(h.id, `<title>${esc(hexTitle(state, h.id))}</title>${Art.tile(terr, seed0 + h.id * 7)}`);
    }
    s += outlines(state, T);

    // what lies on each explored hex: number discs, lair tokens, badges, sacks, hauls, crews
    for (const h of T.hexes) {
      const hs = state.hexes[h.id];
      if (hs.hidden) continue;
      let inner = '';
      const pulse = !!(view.pulseNum && view.pulseNum === hs.num);
      if (hs.terrain === 'fish') {
        inner += Art.shoalBadge(hs.shoal || 1);
        if (hs.fish) inner += `<g transform="translate(0,6) scale(1.45)" class="${(fresh.hexes || {})[h.id] ? 'pop' : ''}"><title>A fish haul: a ship beside this shoal can load it</title>${Art.fishHaul()}</g>`;
      } else if (hs.terrain === 'gold') {
        const lair = hs.lair || { crews: [], captured: false };
        if (!lair.captured) inner += `<g transform="translate(0,-6) scale(1.12)"><title>A pirate lair: 3 crews capture it</title>${Art.lairToken()}</g>`;
        else inner += Art.disc(hs.num, { pulse, at: '0,-6' });
        const slots = [[-23, 27], [0, 33], [23, 27]];
        const crews = lair.crews || [];
        const nSlots = lair.captured ? crews.length : Math.max(3, crews.length);
        for (let i = 0; i < nSlots; i++) {
          const [x, y] = slots[i] || [(i - 1) * 23, 33];
          if (crews[i] != null) inner += `<g transform="translate(${x},${y}) scale(1.35)"><title>${esc(state.players[crews[i]].name)}'s crew</title>${Art.crew(colors[crews[i]])}</g>`;
          else inner += `<circle cx="${x}" cy="${y}" r="8.5" class="ep-slot"/>`;
        }
      } else if (hs.terrain === 'spice') {
        inner += Art.spiceBadge(hs.spice, hs.bonus);
        const n = hs.sacks || 0;
        for (let i = 0; i < n; i++) inner += `<g transform="translate(${f((i - (n - 1) / 2) * 15)},2) scale(1.15)">${Art.spiceSack()}</g>`;
        if (n) inner += `<title>${n} spice sack${n === 1 ? '' : 's'} left on this farm</title>`;
        const crews = hs.crews || [];
        crews.forEach((p, i) => {
          inner += `<g transform="translate(${f((i - (crews.length - 1) / 2) * 17)},31) scale(1.35)"><title>${esc(state.players[p].name)}'s crew: ${esc(state.players[p].name)} has this farm's ability</title>${Art.crew(colors[p])}</g>`;
        });
      } else if (land[h.id] && hs.terrain !== 'council') {
        inner += Art.disc(hs.num, { pulse });
      }
      if (inner) s += at(h.id, inner);
    }

    // the starting harbor spots while setting up (the Council Isle's anchors are printed on its tile)
    const showSpots = view.harborSpots != null ? view.harborSpots : state.phase === 'setup';
    if (showSpots) {
      const list = Array.isArray(showSpots) ? showSpots : Board.harborSpots(state);
      const b = state.buildings || [];
      for (const v of list) {
        if (b[v]) continue;
        const blocked = T.verts[v].adj.some((a) => b[a]);
        s += `<g transform="translate(${vx(v)},${vy(v)})" class="ep-spot${blocked ? ' blocked' : ''}"><title>A starting harbor spot${blocked ? ' (too close to a building)' : ''}</title>` +
          `<circle r="11" class="ep-spot-ring"/>${Art.iconInline('anchor', -6.5, -6.5, 13)}</g>`;
      }
    }

    // hex targets under the pieces
    for (const id in tHexes) {
      const t = tHexes[id];
      s += `<g class="tgt tgt-h ${t.kind || ''}" data-h="${id}" tabindex="0" role="button" aria-label="${esc(t.label || 'Choose this hex')}" transform="translate(${hx(id)},${hy(id)})">` +
        `<polygon points="${Art.hexPoints(S - 5)}" class="tgt-hex"/></g>`;
    }

    // roads
    (state.roads || []).forEach((p, e) => {
      if (p == null) return;
      const [x1, y1, x2, y2, ax, ay, bx, by] = seg(T, e, 0.2, 0.8);
      const c = colors[p];
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const ox = f((-(by - ay) / len) * 1.7), oy = f(((bx - ax) / len) * 1.7 - 0.6);
      s += `<g class="road${fe[e] ? ' pop' : ''}" filter="url(#bh-shadow)"><title>${esc(state.players[p].name)}'s road</title><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.line}" stroke-width="12.5" stroke-linecap="round"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.fill}" stroke-width="8.5" stroke-linecap="round"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(255,255,255,.38)" stroke-width="1.8" stroke-linecap="round" transform="translate(${ox},${oy})"/></g>`;
    });

    // a planned route
    if (view.path && view.path.length) {
      let d = '';
      for (const e of view.path) { const [x1, y1, x2, y2] = seg(T, e, 0.08, 0.92); d += `M${x1} ${y1}L${x2} ${y2}`; }
      s += `<path d="${d}" class="ep-path"/>`;
    }

    // ships: a wake along the edge, the ship (and its cargo) at the middle
    const spots = shipSpots(state, T);
    for (const sh of state.ships || []) {
      if (!sh || sh.e == null || sh.e < 0) continue;
      const c = colors[sh.p];
      const [x1, y1, x2, y2] = seg(T, sh.e, 0.14, 0.86);
      s += `<g class="ship-wake"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.line}" stroke-width="5" stroke-linecap="round" opacity=".5"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.fill}" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 6"/></g>`;
    }
    for (const sh of state.ships || []) {
      const p = spots[sh.id];
      if (!p) continue;
      const c = colors[sh.p];
      const sel = view.selectedShip != null && view.selectedShip === sh.id;
      const cargo = sh.cargo || [];
      const what = cargo.length ? ' carrying ' + cargo.map((k) => (k === 'fish' ? 'a fish haul' : k === 'spice' ? 'a spice sack' : 'a ' + k)).join(' and ') : ' (empty)';
      s += `<g transform="translate(${f(p.x)},${f(p.y)})" class="piece shipp${sel ? ' sel' : ''}${sh.done ? ' done' : ''}"><title>${esc(state.players[sh.p].name + "'s ship" + what)}</title>` +
        (sel ? `<circle r="27" class="sel-ring"/>` : '') +
        `<g class="${fs[sh.id] ? 'pop' : ''}"><g transform="scale(${f(PK * p.k)})">${Art.ship(c, { cargo })}</g></g></g>`;
    }
    if (pirateHex >= 0) {
      const pc = colors[state.pirate.p];
      s += `<g transform="translate(${hx(pirateHex)},${f(hy(pirateHex) + 8)}) scale(${PK})" class="piece pirate"><title>${esc(state.players[state.pirate.p].name)}'s pirate ship: other players' ships pay it 1 gold to sail along this hex</title><g class="${fresh.pirate ? 'pop' : ''}">${Art.pirate(pc)}</g></g>`;
    }

    // edge targets: roads glow as lanes, ships as dotted sea lanes with a ghost hull, moves show their cost
    for (const id in tEdges) {
      const t = tEdges[id];
      const ed = T.edges[id];
      const [x1, y1, x2, y2] = seg(T, +id, 0.22, 0.78);
      const isShip = t.ship;
      const ex = f(ed.x * S), ey = f(ed.y * S);
      let extra = '';
      if (t.text != null) extra += `<g transform="translate(${ex},${ey})"><circle r="10" class="tgt-badge"/><text y="4" text-anchor="middle" class="tgt-text">${esc(t.text)}</text></g>`;
      if (t.explore) extra += `<g transform="translate(${f(ed.x * S + 14)},${f(ed.y * S - 14)})"><circle r="8" class="tgt-badge explore"/><text y="3.6" text-anchor="middle" class="tgt-text">?</text></g>`;
      if (t.tribute) extra += `<g transform="translate(${f(ed.x * S - 14)},${f(ed.y * S - 14)}) scale(.9)">${Art.coin(1)}</g>`;
      s += `<g class="tgt tgt-e ${isShip ? 'tgt-ship ' : ''}${t.kind || ''}${t.ghost ? ' ghosted' : ''}" data-e="${id}" tabindex="0" role="button" aria-label="${esc(t.label || (isShip ? 'Place a ship here' : 'Place a road here'))}">` +
        `<circle cx="${ex}" cy="${ey}" r="13" class="tgt-dot"/>` +
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="tgt-hit"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="tgt-line"/>` +
        (isShip && t.ghost ? `<circle cx="${ex}" cy="${ey}" r="17" class="tgt-buoy"/><g transform="translate(${ex},${f(ed.y * S - 1)}) scale(${f(PK * 0.8)})" class="ghost">${Art.ship(mine)}</g>` : '') +
        extra + `</g>`;
    }

    // buildings, with whatever waits on a harbor's quay
    (state.buildings || []).forEach((b, v) => {
      if (!b) return;
      const c = colors[b.p];
      const harbor = b.kind === 'harbor';
      let cargo = '';
      if (harbor && b.cargo && b.cargo.length) {
        // the quay tag stands out over the water side of the corner
        let nx = 0, ny = 0;
        for (const h of T.verts[v].hexes) {
          const w = !land[h] || state.hexes[h].terrain === 'council' ? 1 : -1;
          nx += (T.hexes[h].x - T.verts[v].x) * w; ny += (T.hexes[h].y - T.verts[v].y) * w;
        }
        const len = Math.hypot(nx, ny) || 1;
        const qx = f((nx / len) * 34), qy = f((ny / len) * 34);
        const n = b.cargo.length;
        const w = 18 + (n - 1) * 16 + (b.cargo.includes('fish') ? 6 : 0);   // a fish haul is a wide round piece
        cargo = `<g transform="translate(${qx},${qy})" class="ep-quay"><rect x="${f(-w / 2)}" y="-12" width="${f(w)}" height="24" rx="7" class="ep-quay-tag"/>` +
          b.cargo.map((k, i) => `<g transform="translate(${f((i - (n - 1) / 2) * 16)},0) scale(${k === 'settler' ? 0.95 : k === 'fish' ? 0.88 : 1.05})">${Art.cargoPiece(k, c)}</g>`).join('') + `</g>`;
      }
      const what = harbor ? 'harbor settlement' : 'settlement';
      const load = harbor && b.cargo && b.cargo.length ? ', with ' + b.cargo.map((k) => (k === 'fish' ? 'a fish haul' : k === 'spice' ? 'a spice sack' : 'a ' + k)).join(' and ') + ' on its quay' : '';
      s += `<g transform="translate(${vx(v)},${vy(v)})" class="piece"><title>${esc(state.players[b.p].name + "'s " + what + load)}</title>${cargo}` +
        `<g class="${fv[v] ? 'pop' : ''}"><g transform="scale(${PK})">${harbor ? Art.harbor(c) : Art.settlement(c)}</g></g></g>`;
    });

    // vertex targets
    for (const id in tVerts) {
      const t = tVerts[id];
      let body;
      if (t.ghost) {
        const art = t.ghost === 'harbor' ? Art.harbor(mine) : Art.settlement(mine);
        body = `<circle r="26" class="tgt-hit"/><g class="ghost"><g transform="scale(${PK})">${art}</g></g>` +
          (t.text != null ? `<g transform="translate(16,-17) scale(1.2)"><circle r="8.5" class="ghost-badge"/><text y="3.4" text-anchor="middle" class="tgt-text">${esc(t.text)}</text></g>` : '');
      } else {
        body = `<circle r="26" class="tgt-hit"/><circle r="${t.over ? 23 : 12.5}" class="tgt-ring"/>` +
          (t.text != null ? `<text y="3.6" text-anchor="middle" class="tgt-text">${esc(t.text)}</text>` : '');
      }
      s += `<g class="tgt tgt-v ${t.kind || ''}${t.over ? ' over' : ''}${t.ghost ? ' ghosted' : ''}" data-v="${id}" tabindex="0" role="button" aria-label="${esc(t.label || 'Choose this corner')}" transform="translate(${vx(id)},${vy(id)})">${body}</g>`;
    }

    // ship targets: a ring round the ship
    for (const id in tShips) {
      const t = tShips[id];
      const p = spots[id];
      if (!p) continue;
      s += `<g class="tgt tgt-s ${t.kind || ''}" data-ship="${id}" tabindex="0" role="button" aria-label="${esc(t.label || 'Choose this ship')}" transform="translate(${f(p.x)},${f(p.y - 12)})">` +
        `<circle r="${f(28 * p.k)}" class="tgt-hit"/><circle r="${f(26 * p.k)}" class="tgt-ring"/>` +
        (t.text != null ? `<g transform="translate(${f(20 * p.k)},${f(-20 * p.k)})"><circle r="9" class="tgt-badge"/><text y="3.6" text-anchor="middle" class="tgt-text">${esc(t.text)}</text></g>` : '') + `</g>`;
    }

    // hint marks
    const mk = view.marks;
    if (mk) {
      for (const v of mk.verts || []) s += `<circle cx="${vx(v)}" cy="${vy(v)}" r="20" class="hint-ring"/>`;
      for (const e of mk.edges || []) {
        const ed = T.edges[e];
        s += `<line x1="${vx(ed.a)}" y1="${vy(ed.a)}" x2="${vx(ed.b)}" y2="${vy(ed.b)}" class="hint-line"/>`;
      }
      for (const h of mk.hexes || []) s += `<polygon points="${Art.hexPoints(S - 8)}" transform="translate(${hx(h)},${hy(h)})" class="hint-hex"/>`;
      for (const id of mk.ships || []) { const p = spots[id]; if (p) s += `<circle cx="${f(p.x)}" cy="${f(p.y - 12)}" r="30" class="hint-ring"/>`; }
    }
    return s;
  };

  // ------------------------------------------------------------ input
  Board.targetOf = function (el) {
    const tg = el && el.closest ? el.closest('.tgt') : null;
    if (!tg) return null;
    const d = tg.dataset;
    if (d.ship != null) return { kind: 'ship', id: parseInt(d.ship, 10) };
    if (d.v != null) return { kind: 'vertex', id: parseInt(d.v, 10) };
    if (d.e != null) return { kind: 'edge', id: parseInt(d.e, 10) };
    if (d.h != null) return { kind: 'hex', id: parseInt(d.h, 10) };
    return null;
  };
  Board.bind = function (svgEl, cb) {
    const onClick = (ev) => { const t = Board.targetOf(ev.target); if (t) { ev.preventDefault(); cb(t); } };
    const onKey = (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const t = Board.targetOf(ev.target);
      if (t) { ev.preventDefault(); cb(t); }
    };
    svgEl.addEventListener('click', onClick);
    svgEl.addEventListener('keydown', onKey);
    return () => { svgEl.removeEventListener('click', onClick); svgEl.removeEventListener('keydown', onKey); };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
