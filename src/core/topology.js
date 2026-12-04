/* Catan — board topology.
 * The usual island is radius 2 of pointy-top hexes: 19 tiles, 54 crossings, 72 lanes, 9 port slots.
 * Five and six players use the bigger island of the 5–6 player box: 30 tiles in rows of
 * 3-4-5-6-5-4-3, 80 crossings, 109 lanes and 11 port slots. Seven and eight players use the huge
 * island of this project's own 7–8 box (no 7–8 box is in print): 44 tiles in rows of 4-5-6-7-7-6-5-4,
 * the same shape as the classic game's huge island, with 13 port slots on its 46 coast lanes.
 * Everything here is static geometry, built once per island and shared by every game.
 *
 *   BH.topo()          the 19-hex island (what it has always returned)
 *   BH.topo(true)      the 30-hex island
 *   BH.topo('huge')    the 44-hex island
 *   BH.topoFor(state)  the island a game is played on (state.huge, then state.big, say which) */
(function (root) {
  'use strict';
  const BH = (root.BH = root.BH || {});

  const SQ3 = Math.sqrt(3);

  // the cells of each island in axial coordinates, row by row from the top, left to right
  const SMALL = { radius: 2, rows: [-2, 2], cols: [-2, 2], land: (q, r) => Math.abs(-q - r) <= 2 };
  const BIG = { radius: 3, rows: [-3, 3], cols: [-3, 2], land: (q, r) => q + r >= -3 && q + r <= 2 };
  // r in [-4, 3], q in [-3, 3], q + r in [-4, 3]: rows of 4-5-6-7-7-6-5-4 (CL.hugeLand in the classic core)
  const HUGE = { radius: 4, rows: [-4, 3], cols: [-3, 3], land: (q, r) => q + r >= -4 && q + r <= 3 };

  function build(shape) {
    const radius = shape.radius;
    const huge = shape === HUGE;
    const big = shape === BIG || huge; // the huge island is a big one too
    const hexes = [];
    for (let r = shape.rows[0]; r <= shape.rows[1]; r++) {
      for (let q = shape.cols[0]; q <= shape.cols[1]; q++) {
        if (!shape.land(q, r)) continue;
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
    // the middle of the island (the origin for the 19-hex one)
    const snap = (x) => (Math.abs(x) < 1e-9 ? 0 : x);
    const centre = {
      x: snap(hexes.reduce((n, h) => n + h.x, 0) / hexes.length),
      y: snap(hexes.reduce((n, h) => n + h.y, 0) / hexes.length),
    };
    // coast ring, clockwise from the top
    const coast = edges.filter((e) => e.hexes.length === 1).map((e) => e.id);
    const ang = (e) => {
      let a = Math.atan2(edges[e].x - centre.x, -(edges[e].y - centre.y)); // 0 at top, clockwise
      if (a < 0) a += Math.PI * 2;
      return a;
    };
    coast.sort((a, b) => ang(a) - ang(b));
    for (const id of coast) edges[id].coastal = true;

    // nine harbor slots spaced 3-3-4 around the 30-lane coastline; on the big island eleven,
    // spaced 3-4 around its 38 lanes; on the huge one thirteen, spaced 4-3 around its 46
    const portSlots = [];
    let i = 1;
    const gaps = huge ? [4, 3] : big ? [3, 4] : [3, 3, 4];
    for (let n = 0; n < (huge ? 13 : big ? 11 : 9); n++) {
      portSlots.push(coast[i % coast.length]);
      i += gaps[n % gaps.length];
    }
    const edgeBetween = (a, b) => {
      const kk = a < b ? a + '-' + b : b + '-' + a;
      return eKey.get(kk);
    };
    return { radius, big, huge, centre, hexes, verts, edges, coast, portSlots, edgeBetween };
  }

  let small = null, large = null, huge = null;
  // `size`: falsy for the 19-hex island, 'huge' for the 44-hex one, anything else truthy for the 30-hex one
  BH.topo = function (size) {
    if (size === 'huge') return huge || (huge = build(HUGE));
    if (size) return large || (large = build(BIG));
    return small || (small = build(SMALL));
  };
  // the island a game (or a player's view of it) is played on
  BH.topoFor = (state) => BH.topo(state && state.huge ? 'huge' : !!(state && state.big));
})(typeof globalThis !== 'undefined' ? globalThis : window);
