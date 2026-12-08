/* Traders & Barbarians — hex geometry (TB.topo), the classic topology plus optional plazas.
 *
 * TB.topo(grid, extras) builds vertices and edges for pointy-top hexes given as axial {q,r}
 * (x = sqrt3 (q + r/2), y = 1.5 r, hex radius 1), exactly like CL.topo: the same ids for the same grid,
 * so a classic board and a traders board share vertex/edge numbering. Corner k of a hex sits at angle
 * 60k - 30 degrees (y down): k0 upper-right, k1 lower-right, k2 bottom, k3 lower-left, k4 upper-left, k5 top;
 * edge k joins corner k and k+1 (e0 right, e1 lower-right, e2 lower-left, e3 left, e4 upper-left, e5 upper-right).
 *
 * Extras (optional): { plazas: [{ hex, corners: [k, ...] }] }. Each plaza adds one vertex at the hex centre
 * ({plaza: hex, hexes: [hex]}) and one edge from it to each listed corner ({path: true, hexes: [hex]}).
 * Extras are appended after all ordinary vertices and edges, so ordinary ids never depend on them.
 * hexes[h].v / .e stay the six corners / sides; a plaza hex also gets .plaza (vertex id) and .paths (edge ids).
 *
 * Every edge carries `orient`: 0 = vertical (e0/e3), 1 = parallel to e1/e4, 2 = parallel to e2/e5
 * (a plaza path gets the class of the sides it is parallel to). Results are cached. */
(function (root) {
  'use strict';
  const TB = (root.TB = root.TB || {});
  const SQ3 = Math.sqrt(3);

  function build(grid, extras, gkey) {
    const hexes = grid.map((g, id) => ({ id, q: g.q, r: g.r, x: SQ3 * (g.q + g.r / 2), y: 1.5 * g.r, v: [], e: [], adj: [] }));
    const verts = [];
    const vKey = new Map();
    const edges = [];
    const eKey = new Map();
    const key = (x, y) => Math.round(x * 1000) + ',' + Math.round(y * 1000);
    const hexAt = new Map();
    for (const h of hexes) hexAt.set(h.q + ',' + h.r, h.id);

    for (const h of hexes) {
      for (let k = 0; k < 6; k++) {
        const ang = ((60 * k - 30) * Math.PI) / 180;
        const x = h.x + Math.cos(ang);
        const y = h.y + Math.sin(ang);
        const kk = key(x, y);
        let id = vKey.get(kk);
        if (id === undefined) {
          id = verts.length;
          verts.push({ id, x, y, hexes: [], edges: [], adj: [] });
          vKey.set(kk, id);
        }
        h.v.push(id);
        verts[id].hexes.push(h.id);
      }
      for (let k = 0; k < 6; k++) {
        const a = h.v[k];
        const b = h.v[(k + 1) % 6];
        const kk = a < b ? a + '-' + b : b + '-' + a;
        let id = eKey.get(kk);
        if (id === undefined) {
          id = edges.length;
          edges.push({
            id, a: Math.min(a, b), b: Math.max(a, b), hexes: [],
            x: (verts[a].x + verts[b].x) / 2, y: (verts[a].y + verts[b].y) / 2, orient: k % 3,
          });
          eKey.set(kk, id);
          verts[a].edges.push(id);
          verts[b].edges.push(id);
          verts[a].adj.push(b);
          verts[b].adj.push(a);
        }
        h.e.push(id);
        edges[id].hexes.push(h.id);
      }
    }
    for (const e of edges) {
      if (e.hexes.length === 2) {
        const [h1, h2] = e.hexes;
        hexes[h1].adj.push(h2);
        hexes[h2].adj.push(h1);
      }
    }
    // ---- extras: plazas (a centre vertex and interior paths to some corners)
    const plazas = (extras && extras.plazas) || [];
    for (const pz of plazas) {
      const h = hexes[pz.hex];
      if (!h) continue;
      const pv = verts.length;
      verts.push({ id: pv, x: h.x, y: h.y, hexes: [h.id], edges: [], adj: [], plaza: h.id });
      h.plaza = pv;
      h.paths = [];
      for (const k of pz.corners) {
        const c = h.v[k];
        const id = edges.length;
        // a path from the centre to a corner is parallel to two of the sides: 90 deg = class 0 (e0/e3),
        // 150 deg = class 1 (e1/e4), 30 deg = class 2 (e2/e5)
        const ang = (60 * k - 30 + 360) % 180;
        const orient = ang === 150 ? 1 : ang === 30 ? 2 : ang === 90 ? 0 : -1;
        edges.push({
          id, a: Math.min(pv, c), b: Math.max(pv, c), hexes: [h.id], path: true, corner: k,
          x: (h.x + verts[c].x) / 2, y: (h.y + verts[c].y) / 2, orient,
        });
        eKey.set(Math.min(pv, c) + '-' + Math.max(pv, c), id);
        verts[pv].edges.push(id);
        verts[c].edges.push(id);
        verts[pv].adj.push(c);
        verts[c].adj.push(pv);
        h.paths.push(id);
      }
    }
    const edgeBetween = (a, b) => eKey.get(a < b ? a + '-' + b : b + '-' + a);
    const hexIdAt = (q, r) => { const id = hexAt.get(q + ',' + r); return id === undefined ? -1 : id; };
    /* the side shared by two hexes, or -1 */
    const sharedEdge = (h1, h2) => {
      if (h1 < 0 || h2 < 0) return -1;
      for (const e of hexes[h1].e) if (edges[e].hexes.includes(h2)) return e;
      return -1;
    };
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const v of verts) {
      if (v.x < minX) minX = v.x; if (v.x > maxX) maxX = v.x;
      if (v.y < minY) minY = v.y; if (v.y > maxY) maxY = v.y;
    }
    return { key: gkey, hexes, verts, edges, edgeBetween, hexAt: hexIdAt, sharedEdge, bounds: { minX, maxX, minY, maxY } };
  }

  const byKey = new Map();
  const byRef = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  TB.topoKey = (grid, extras) => grid.map((g) => g.q + ',' + g.r).join(';')
    + (extras && extras.plazas && extras.plazas.length ? '|' + extras.plazas.map((p) => p.hex + ':' + p.corners.join(',')).join(';') : '');

  // with plazas: remembered by the extras object too (a game state keeps the same grid and extras objects, so
  // the key string need not be rebuilt on every call)
  const byExtras = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  TB.topo = function (grid, extras) {
    const plain = !(extras && extras.plazas && extras.plazas.length);
    if (byRef && plain) { const t = byRef.get(grid); if (t) return t; }
    if (byExtras && !plain) { const m = byExtras.get(extras); if (m && m.grid === grid) return m.t; }
    const k = TB.topoKey(grid, extras);
    let t = byKey.get(k);
    if (!t) {
      t = build(grid, extras, k);
      byKey.set(k, t);
      if (byKey.size > 64) byKey.delete(byKey.keys().next().value);
    }
    if (byRef && plain) byRef.set(grid, t);
    if (byExtras && !plain) byExtras.set(extras, { grid, t });
    return t;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
