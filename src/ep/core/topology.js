/* Explorers & Pirates (explorers & pirates) — hex geometry, the same as Seafarers.
 * EP.topo(grid) builds vertices and edges for any set of pointy-top hexes given as axial {q,r}
 * (same geometry as src/core/topology.js: x = sqrt3 (q + r/2), y = 1.5 r, hex radius 1).
 * Hex ids follow the order of `grid`. Results are cached per grid (by array identity, then by key). */
(function (root) {
  'use strict';
  const EP = (root.EP = root.EP || {});
  const SQ3 = Math.sqrt(3);

  function build(grid, gkey) {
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
            x: (verts[a].x + verts[b].x) / 2, y: (verts[a].y + verts[b].y) / 2,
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
    const edgeBetween = (a, b) => eKey.get(a < b ? a + '-' + b : b + '-' + a);
    const hexIdAt = (q, r) => { const id = hexAt.get(q + ',' + r); return id === undefined ? -1 : id; };
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const v of verts) {
      if (v.x < minX) minX = v.x; if (v.x > maxX) maxX = v.x;
      if (v.y < minY) minY = v.y; if (v.y > maxY) maxY = v.y;
    }
    return { key: gkey, hexes, verts, edges, edgeBetween, hexAt: hexIdAt, bounds: { minX, maxX, minY, maxY } };
  }

  const byKey = new Map();
  const byRef = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  EP.topoKey = (grid) => grid.map((g) => g.q + ',' + g.r).join(';');

  EP.topo = function (grid) {
    if (byRef) { const t = byRef.get(grid); if (t) return t; }
    const k = EP.topoKey(grid);
    let t = byKey.get(k);
    if (!t) {
      t = build(grid, k);
      byKey.set(k, t);
      if (byKey.size > 64) byKey.delete(byKey.keys().next().value);
    }
    if (byRef) byRef.set(grid, t);
    return t;
  };

  // odd-r offset (odd rows shifted half a hex right) <-> axial
  EP.offsetToAxial = (col, row) => ({ q: col - (row - (row & 1)) / 2, r: row });
  EP.axialToOffset = (q, r) => ({ col: q + (r - (r & 1)) / 2, row: r });
})(typeof globalThis !== 'undefined' ? globalThis : window);
