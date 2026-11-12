/* Brackenhold — board topology.
 * A radius-2 island of pointy-top hexes: 19 tiles, 54 crossings, 72 lanes.
 * Everything here is static geometry shared by every game. */
(function (root) {
  'use strict';
  const BH = (root.BH = root.BH || {});

  const SQ3 = Math.sqrt(3);

  function build(radius) {
    const hexes = [];
    for (let r = -radius; r <= radius; r++) {
      for (let q = -radius; q <= radius; q++) {
        const s = -q - r;
        if (Math.abs(s) > radius) continue;
        hexes.push({ id: hexes.length, q, r, x: SQ3 * (q + r / 2), y: 1.5 * r, v: [], e: [], adj: [] });
      }
    }
    const verts = [];
    const vKey = new Map();
    const edges = [];
    const eKey = new Map();
    const key = (x, y) => Math.round(x * 1000) + ',' + Math.round(y * 1000);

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
    // hex adjacency (shared lane)
    for (const e of edges) {
      if (e.hexes.length === 2) {
        const [h1, h2] = e.hexes;
        hexes[h1].adj.push(h2);
        hexes[h2].adj.push(h1);
      }
    }
    // coast ring, clockwise from the top
    const coast = edges.filter((e) => e.hexes.length === 1).map((e) => e.id);
    const ang = (e) => {
      let a = Math.atan2(edges[e].x, -edges[e].y); // 0 at top, clockwise
      if (a < 0) a += Math.PI * 2;
      return a;
    };
    coast.sort((a, b) => ang(a) - ang(b));
    for (const id of coast) edges[id].coastal = true;

    // nine harbour slots spaced 3-3-4 around the 30-lane coastline
    const portSlots = [];
    let i = 1;
    const gaps = [3, 3, 4];
    for (let n = 0; n < 9; n++) {
      portSlots.push(coast[i % coast.length]);
      i += gaps[n % 3];
    }
    const edgeBetween = (a, b) => {
      const kk = a < b ? a + '-' + b : b + '-' + a;
      return eKey.get(kk);
    };
    return { radius, hexes, verts, edges, coast, portSlots, edgeBetween };
  }

  let cached = null;
  BH.topo = function () {
    if (!cached) cached = build(2);
    return cached;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
