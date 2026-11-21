/* Traders & Barbarians — artwork for the fourth game, drawn in SVG.
 * The five standard terrains, the desert and the sea come from BH.Art / CL.Art; this file adds the new
 * hexes (lake, swamp, watering hole, the Barbarian Attack castle and the three commodity hexes), the river
 * overlays, the fishing grounds and every new piece, token, card vignette and the wagon board.
 *
 * Units and orientation are those of BH.Art: hex radius Art.R, pointy-top, vertex k at angle 60k−30° (y down),
 * edge k between vertex k and k+1 (e0 right, e1 lower-right, e2 lower-left, e3 left, e4 upper-left,
 * e5 upper-right). Pieces, tokens and tiles are drawn centred on the origin; eventArt / devArt / wagonBoard /
 * awardSvg return complete <svg> elements of their own.
 * All of it is original procedural art: every hex seeds its own little RNG, so no two look alike. */
(function (root) {
  'use strict';
  const BH = root.BH;
  const TB = (root.TB = root.TB || {});
  const BA = BH.Art;
  const CA = root.CL && root.CL.Art;
  const Art = (TB.Art = {});
  const R = BA.R;
  Art.R = R;
  Art.COLORS = BA.COLORS;
  Art.hexPoints = BA.hexPoints;
  Art.icon = BA.icon;

  function rng(seed) {
    let s = (seed * 2654435761 + 97) >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), s | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const f = (n) => Math.round(n * 10) / 10;
  const D = Math.PI / 180;
  const vtx = (k, r) => [Math.cos((60 * k - 30) * D) * r, Math.sin((60 * k - 30) * D) * r];
  const emid = (k, r) => [Math.cos(60 * k * D) * r, Math.sin(60 * k * D) * r];
  const inHex = (x, y, m) => {
    const ax = Math.abs(x), ay = Math.abs(y), h = R - (m || 0);
    return ax < h * 0.866 && ay < h - ax * 0.577;
  };
  const FONTS = "var(--font-display, 'Bricolage Grotesque', 'Trebuchet MS', 'Segoe UI', sans-serif)";
  const font = (size, weight) => `style="font:${weight || 800} ${size}px ${FONTS}"`;
  const pipsOf = (n) => 6 - Math.abs(7 - n);
  let UID = 0;
  const uid = (p) => 'tb-' + p + '-' + ++UID;
  const segDist = (px, py, ax, ay, bx, by) => {
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - ax - dx * t, py - ay - dy * t);
  };

  // smooth closed blob through jittered points on an ellipse
  function smoothClosed(p) {
    const m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const n = p.length;
    const s0 = m(p[n - 1], p[0]);
    let d = `M${f(s0[0])} ${f(s0[1])}`;
    for (let i = 0; i < n; i++) {
      const q = m(p[i], p[(i + 1) % n]);
      d += `Q${f(p[i][0])} ${f(p[i][1])} ${f(q[0])} ${f(q[1])}`;
    }
    return d + 'Z';
  }
  function blob(cx, cy, rx, ry, rand, n, jit) {
    n = n || 12;
    jit = jit == null ? 0.2 : jit;
    const p = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const k = 1 - jit / 2 + rand() * jit;
      p.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
    }
    return smoothClosed(p);
  }
  // Catmull-Rom through points, as cubic Béziers
  function smoothOpen(p) {
    let d = `M${f(p[0][0])} ${f(p[0][1])}`;
    for (let i = 0; i < p.length - 1; i++) {
      const p0 = p[i - 1] || p[i], p1 = p[i], p2 = p[i + 1], p3 = p[i + 2] || p2;
      d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
    }
    return d;
  }

  /* A silhouette from overlapping parts with one clean outline round the whole: every part is drawn
   * once in the outline colour (fattened) and then once in the fill. parts: {e:[cx,cy,rx,ry,rot]},
   * {l:[x1,y1,x2,y2,w]} (round-capped stroke), {s:[d,w]} (open stroked path), {d} (closed shape). */
  function sil(parts, fill, line, ow) {
    let o = '', i = '';
    for (const p of parts) {
      if (p.l) {
        const [x1, y1, x2, y2, w] = p.l;
        const d = `M${x1} ${y1}L${x2} ${y2}`;
        o += `<path d="${d}" stroke="${line}" stroke-width="${f(w + ow * 2)}" stroke-linecap="round" fill="none"/>`;
        i += `<path d="${d}" stroke="${fill}" stroke-width="${w}" stroke-linecap="round" fill="none"/>`;
      } else if (p.s) {
        o += `<path d="${p.s[0]}" stroke="${line}" stroke-width="${f(p.s[1] + ow * 2)}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
        i += `<path d="${p.s[0]}" stroke="${fill}" stroke-width="${p.s[1]}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
      } else if (p.d) {
        o += `<path d="${p.d}" fill="${line}" stroke="${line}" stroke-width="${ow * 2}" stroke-linejoin="round"/>`;
        i += `<path d="${p.d}" fill="${fill}"/>`;
      } else if (p.e) {
        const [cx, cy, rx, ry, rot] = p.e;
        const t = rot ? ` transform="rotate(${rot} ${cx} ${cy})"` : '';
        o += `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"${t} fill="${line}" stroke="${line}" stroke-width="${ow * 2}"/>`;
        i += `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"${t} fill="${fill}"/>`;
      }
    }
    return o + i;
  }

  // ------------------------------------------------------------ small landscape motifs
  const tuft = (x, y, c, s) => {
    s = s || 1;
    return `<path d="M${f(x)} ${f(y)}l${f(-1.6 * s)} ${f(-4 * s)}M${f(x)} ${f(y)}v${f(-5 * s)}M${f(x)} ${f(y)}l${f(1.6 * s)} ${f(-4 * s)}" stroke="${c}" stroke-width="1" stroke-linecap="round"/>`;
  };
  const reed = (x, y, h, lean) =>
    `<path d="M${f(x)} ${f(y)}q${f(lean * 0.4)} ${f(-h * 0.5)} ${f(lean)} ${f(-h)}" stroke="#5d7a2e" stroke-width="1.1" fill="none" stroke-linecap="round"/>` +
    `<ellipse cx="${f(x + lean * 0.92)}" cy="${f(y - h * 0.82)}" rx="1.3" ry="3" transform="rotate(${f(lean * 3)} ${f(x + lean * 0.92)} ${f(y - h * 0.82)})" fill="#7a4b26"/>`;
  function reeds(x, y, rand, n) {
    let s = '';
    for (let i = 0; i < (n || 4); i++) s += reed(x + (rand() - 0.5) * 9, y + rand() * 3, 9 + rand() * 6, (rand() - 0.5) * 6);
    s += `<path d="M${f(x - 6)} ${f(y + 2)}q3 -6 5 -1M${f(x + 1)} ${f(y + 2)}q3 -7 6 -2" stroke="#6f8f36" stroke-width="1.1" fill="none" stroke-linecap="round"/>`;
    return s;
  }
  function conifer(x, y, h, tone) {
    const cols = [['#2f8a4c', '#1f6a38'], ['#297a43', '#1b5c30'], ['#3a9a55', '#257541']][tone || 0];
    const w = h * 0.46;
    return (
      `<rect x="${f(x - 1.1)}" y="${f(y - 2)}" width="2.2" height="4.5" fill="#5b3d22"/>` +
      `<path d="M${f(x)} ${f(y - h)}L${f(x + w * 1.2)} ${f(y)}L${f(x - w * 1.2)} ${f(y)}Z" fill="${cols[0]}"/>` +
      `<path d="M${f(x)} ${f(y - h)}L${f(x + w * 1.2)} ${f(y)}L${f(x)} ${f(y)}Z" fill="${cols[1]}"/>`
    );
  }
  const roundTree = (x, y, r, c) =>
    `<rect x="${f(x - 1.2)}" y="${f(y - 2)}" width="2.4" height="5" fill="#5b3d22"/>` +
    `<circle cx="${f(x)}" cy="${f(y - r)}" r="${f(r)}" fill="${c || '#4f9a3e'}"/>` +
    `<circle cx="${f(x + r * 0.35)}" cy="${f(y - r * 0.8)}" r="${f(r * 0.6)}" fill="#2f7330" opacity=".55"/>` +
    `<circle cx="${f(x - r * 0.35)}" cy="${f(y - r * 1.3)}" r="${f(r * 0.35)}" fill="#8fd16a" opacity=".5"/>`;
  function hut(x, y, s, flip) {
    const k = flip ? -1 : 1;
    return (
      `<g transform="translate(${f(x)} ${f(y)}) scale(${s * k} ${s})">` +
      `<ellipse cx="0" cy="7" rx="11" ry="2.4" fill="#000" opacity=".15"/>` +
      `<rect x="-8" y="-2" width="16" height="9" fill="#a8743f" stroke="#4a2e14" stroke-width="1"/>` +
      `<path d="M-8 1h16M-8 4h16" stroke="#7a5128" stroke-width=".6"/>` +
      `<rect x="-2" y="1.5" width="4" height="5.5" fill="#3d2410"/>` +
      `<path d="M-11 -1L-3 -10H4L11 -1Z" fill="#d9b25a" stroke="#6e5220" stroke-width="1" stroke-linejoin="round"/>` +
      `<path d="M-6 -4l2 -3M-1 -4l1 -4M4 -4l1 -3" stroke="#a88430" stroke-width=".8"/>` +
      `</g>`
    );
  }
  function palm(x, y, s, lean) {
    const tx = x + lean * s, ty = y - 18 * s;
    let p = `<path d="M${f(x)} ${f(y)}Q${f(x + lean * s * 0.2)} ${f(y - 9 * s)} ${f(tx)} ${f(ty)}" stroke="#7a5530" stroke-width="${f(2.2 * s)}" fill="none" stroke-linecap="round"/>`;
    for (const a of [-160, -120, -60, -20, 20, 160]) {
      const ex = tx + Math.cos(a * D) * 11 * s, ey = ty + Math.sin(a * D) * 6 * s + 3 * s;
      p += `<path d="M${f(tx)} ${f(ty)}Q${f((tx + ex) / 2)} ${f(ty - 5 * s)} ${f(ex)} ${f(ey)}" stroke="#3e8a3a" stroke-width="${f(2.6 * s)}" fill="none" stroke-linecap="round"/>`;
    }
    return p + `<circle cx="${f(tx)}" cy="${f(ty + 1)}" r="${f(1.6 * s)}" fill="#6b4a26"/>`;
  }
  function rock(x, y, w, fill, dark) {
    return (
      `<path d="M${f(x - w)} ${f(y)}L${f(x - w * 0.6)} ${f(y - w * 0.8)}L${f(x + w * 0.2)} ${f(y - w)}L${f(x + w)} ${f(y - w * 0.2)}L${f(x + w * 0.8)} ${f(y)}Z" fill="${fill}" stroke="${dark}" stroke-width=".8"/>` +
      `<path d="M${f(x + w * 0.2)} ${f(y - w)}L${f(x + w)} ${f(y - w * 0.2)}L${f(x + w * 0.8)} ${f(y)}L${f(x + w * 0.1)} ${f(y)}Z" fill="${dark}" opacity=".55"/>`
    );
  }

  // a little stone castle, its gate at the bottom centre (base line y = 16·sc)
  function castleArt(sc) {
    const stone = '#d8cfbd', shade = '#b2a790', line = '#4a4034', roof = '#bd4430', roofD = '#8a2d20';
    const tower = (x, base, w, h) =>
      `<rect x="${f(x - w / 2)}" y="${f(base - h)}" width="${w}" height="${h}" fill="${stone}" stroke="${line}" stroke-width="1.1"/>` +
      `<rect x="${f(x)}" y="${f(base - h)}" width="${f(w / 2)}" height="${h}" fill="${shade}" opacity=".7"/>` +
      `<path d="M${f(x - w / 2 - 1.6)} ${f(base - h)}L${f(x)} ${f(base - h - w * 1.15)}L${f(x + w / 2 + 1.6)} ${f(base - h)}Z" fill="${roof}" stroke="${line}" stroke-width="1.1" stroke-linejoin="round"/>` +
      `<path d="M${f(x)} ${f(base - h - w * 1.15)}L${f(x + w / 2 + 1.6)} ${f(base - h)}H${f(x)}Z" fill="${roofD}" opacity=".7"/>` +
      `<rect x="${f(x - 1.2)}" y="${f(base - h + 5)}" width="2.4" height="3.6" rx="1.2" fill="#2d2418"/>`;
    let s = `<g transform="scale(${sc})">`;
    s += `<ellipse cx="0" cy="17" rx="31" ry="5" fill="#1d2a10" opacity=".2"/>`;
    // the keep behind the wall
    s += tower(0, 2, 16, 24);
    s += `<path d="M0 -36.4V-44" stroke="${line}" stroke-width="1.1"/><path d="M0 -44L8 -41.5L0 -39Z" fill="#f2c94c" stroke="${line}" stroke-width=".7"/>`;
    s += `<rect x="-5.5" y="-12" width="3" height="4" rx="1.5" fill="#2d2418"/><rect x="2.5" y="-12" width="3" height="4" rx="1.5" fill="#2d2418"/>`;
    // the curtain wall with merlons and a gate
    s += `<path d="M-21 16V0h3v-3h4v3h4v-3h4v3h4v-3h4v3h4v-3h4v3h3V16Z" fill="${stone}" stroke="${line}" stroke-width="1.1" stroke-linejoin="round"/>`;
    s += `<path d="M2 0V16H21V0Z" fill="${shade}" opacity=".5"/>`;
    s += `<path d="M-5 16V9a5 5 0 0 1 10 0V16Z" fill="#3a2a18" stroke="${line}" stroke-width="1"/><path d="M-3 11h6M-3 13.5h6" stroke="#8a6a3a" stroke-width=".7"/>`;
    s += `<path d="M-19 6h6M-15 10h5M10 6h6M12 11h6" stroke="${line}" stroke-width=".5" opacity=".45"/>`;
    // corner towers
    s += tower(-21, 17, 10, 25) + tower(21, 17, 10, 25);
    return s + `</g>`;
  }

  // ------------------------------------------------------------ new hexes
  const bgr = (id) => `<rect x="-62" y="-62" width="124" height="124" fill="url(#${id})"/>`;
  function meadowBits(rand, avoid) {
    let s = '';
    s += `<path d="M-62 -24q30 -14 62 -4t62 -8v100h-124z" fill="#9bd062" opacity=".55"/>`;
    s += `<path d="M-62 26q34 -12 62 -2t62 -8v50h-124z" fill="#7fb64c" opacity=".55"/>`;
    for (let i = 0; i < 34; i++) {
      const x = (rand() - 0.5) * 104, y = (rand() - 0.5) * 108;
      if (!inHex(x, y, 4) || (avoid && avoid(x, y))) continue;
      if (rand() < 0.35) s += `<circle cx="${f(x)}" cy="${f(y)}" r="1.1" fill="${['#fff6c9', '#ffffff', '#f6a5c0', '#ffd45a'][Math.floor(rand() * 4)]}"/>`;
      else s += tuft(x, y, '#5a973a');
    }
    return s;
  }

  function lakeNum(n, x, y) {
    const p = pipsOf(n);
    let dots = '';
    for (let i = 0; i < p; i++) dots += `<circle cx="${f(x + (i - (p - 1) / 2) * 2.8)}" cy="${f(y + 6.8)}" r=".95" fill="#134a63"/>`;
    return (
      `<circle cx="${f(x)}" cy="${f(y + 0.9)}" r="11" fill="#1c5f80" opacity=".55"/>` +
      `<circle cx="${f(x)}" cy="${f(y)}" r="10.6" fill="#eaf8fc" stroke="#2f86ab" stroke-width="1.3"/>` +
      `<text x="${f(x)}" y="${f(y + 3.4)}" text-anchor="middle" fill="#134a63" ${font(n > 9 ? 10.5 : 11.5)}>${n}</text>` + dots
    );
  }

  // where the printed numbers sit on the water: four in a square (2, 3, 11, 12), two side by side (the 5–6 lake)
  const LAKE_SPOTS = { 4: [[-12.5, 13], [12.5, 13], [-12.5, -11], [12.5, -11]], 2: [[-12.5, 1], [12.5, 1]], 1: [[0, 1]], 3: [[-13, 13], [13, 13], [0, -11]] };
  function lake(rand, nums) {
    nums = nums && nums.length ? nums : [2, 3, 11, 12];
    let s = bgr('tb-g-meadow') + meadowBits(rand);
    s += `<path d="${blob(0, 3, 58, 54, rand, 14, 0.12)}" fill="#e6d7a0"/>`;
    s += `<path d="${blob(0, 3, 52, 48, rand, 14, 0.12)}" fill="#8cc9b4"/>`;
    s += `<path d="${blob(0, 3, 49, 45, rand, 14, 0.12)}" fill="url(#tb-g-lake)"/>`;
    s += `<path d="${blob(2, 4, 34, 30, rand, 12, 0.22)}" fill="#1f6f99" opacity=".28"/>`;
    for (let i = 0; i < 7; i++) {
      const x = (rand() - 0.5) * 70, y = (rand() - 0.5) * 70;
      if (Math.abs(x) < 26 && Math.abs(y) < 26) continue;
      s += `<path d="M${f(x - 6)} ${f(y)}q3 -2.4 6 0t6 0" stroke="#ffffff" stroke-width="1.1" fill="none" opacity=".55" stroke-linecap="round"/>`;
    }
    // lily pads
    for (const [x, y] of [[-34, 12], [30, -26], [36, 22], [-8, -38]]) {
      const a = Math.floor(rand() * 360);
      s += `<g transform="translate(${f(x + (rand() - 0.5) * 6)} ${f(y + (rand() - 0.5) * 6)}) rotate(${a})"><path d="M0 0L4 -1.2A4.2 4.2 0 1 0 4 1.2Z" fill="#4f9a3e" stroke="#2f6b2a" stroke-width=".5"/></g>`;
    }
    s += `<circle cx="-30" cy="18" r="1.6" fill="#f6a5c0"/>`;
    // reeds round the shore
    s += reeds(-38, -22, rand, 5) + reeds(40, 4, rand, 4) + reeds(-20, 44, rand, 4) + reeds(22, -42, rand, 3);
    // the four numbers printed on the water
    const spots = LAKE_SPOTS[nums.length] || LAKE_SPOTS[4];
    nums.slice(0, 4).forEach((n, i) => { s += lakeNum(n, spots[i][0], spots[i][1]); });
    return s;
  }

  function swamp(rand) {
    let s = bgr('tb-g-swamp');
    for (let i = 0; i < 9; i++) {
      const x = (rand() - 0.5) * 100, y = (rand() - 0.5) * 100;
      s += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(10 + rand() * 12)}" ry="${f(5 + rand() * 6)}" fill="#5c5430" opacity=".35"/>`;
    }
    // braided pools of standing water
    for (let i = 0; i < 13; i++) {
      const x = (rand() - 0.5) * 96, y = (rand() - 0.5) * 100;
      if (!inHex(x, y, 9)) continue;
      const rx = 5 + rand() * 9, ry = 2.5 + rand() * 4;
      s += `<path d="${blob(x, y, rx + 1.6, ry + 1.6, rand, 9, 0.3)}" fill="#a6b06a"/>`;
      s += `<path d="${blob(x, y, rx, ry, rand, 9, 0.3)}" fill="#4f98a6"/>`;
      s += `<path d="M${f(x - rx * 0.4)} ${f(y - ry * 0.25)}h${f(rx * 0.5)}" stroke="#d6f2f5" stroke-width=".9" stroke-linecap="round" opacity=".7"/>`;
    }
    // tussocks, cattails and a drowned stump
    for (let i = 0; i < 22; i++) {
      const x = (rand() - 0.5) * 100, y = (rand() - 0.5) * 104;
      if (!inHex(x, y, 5)) continue;
      if (rand() < 0.55) {
        s += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="4.5" ry="2" fill="#4a5f24"/>` + tuft(x - 1.5, y, '#3d5a1e', 1.1) + tuft(x + 2, y + 0.5, '#6f8f36', 0.9);
      } else s += reed(x, y, 8 + rand() * 6, (rand() - 0.5) * 5);
    }
    s += `<path d="M18 -30v-8M18 -36l-4 -4M18 -34l4 -3" stroke="#4d3a22" stroke-width="2" stroke-linecap="round" fill="none"/><ellipse cx="18" cy="-29.5" rx="4.5" ry="1.4" fill="#3d4f5a" opacity=".5"/>`;
    return s;
  }

  function watering(rand) {
    let s = bgr('bh-g-sand');
    for (let i = 0; i < 6; i++) {
      const y = -48 + i * 18 + rand() * 6;
      s += `<path d="M-62 ${f(y)}q${f(18 + rand() * 8)} ${f(-8 - rand() * 4)} 40 0t42 0t44 0" stroke="#b8975a" stroke-width="1.3" fill="none" opacity=".6"/>`;
    }
    const pool = (x, y, rx, ry) =>
      `<path d="${blob(x, y, rx + 8, ry + 7, rand, 11, 0.22)}" fill="#8dbf4e"/>` +
      `<path d="${blob(x, y, rx + 4, ry + 3.5, rand, 11, 0.2)}" fill="#6aa53c"/>` +
      `<path d="${blob(x, y, rx, ry, rand, 10, 0.18)}" fill="#3fa3c2"/>` +
      `<ellipse cx="${f(x - rx * 0.25)}" cy="${f(y - ry * 0.3)}" rx="${f(rx * 0.45)}" ry="${f(ry * 0.25)}" fill="#bdeaf3" opacity=".6"/>`;
    s += pool(-15, -14, 14, 9) + pool(19, 18, 11, 7.5);
    for (let i = 0; i < 6; i++) s += reed(-27 + i * 4, -6 + (i % 2) * 2, 7, (i - 2.5) * 1.2);
    s += palm(-34, -22, 1, -3) + palm(-2, -27, 0.85, 4) + palm(34, 8, 0.9, 3) + palm(8, 30, 0.8, -3);
    s += hut(27, -27, 0.9) + hut(-30, 20, 1, true) + hut(-6, 40, 0.85);
    // trodden tracks to the water
    s += `<path d="M-50 4Q-30 6 -20 -2M44 -30Q30 -10 22 8M4 52Q8 40 16 28" stroke="#a88b55" stroke-width="1.4" stroke-dasharray="1.5 3" fill="none" stroke-linecap="round"/>`;
    for (let i = 0; i < 4; i++) s += rock(-44 + rand() * 88, -44 + rand() * 88 * (i % 2 ? 1 : -0.2), 3 + rand() * 2, '#b59a6a', '#7a6440');
    return s;
  }

  // knight-loss dots: die 1/6 purple on the "\" edges, 2/5 green on "/" edges, 3/4 brown on the vertical edges
  const LOSS = [
    { edges: [4, 1], fill: '#7b3fa0', pips: 1 },
    { edges: [5, 2], fill: '#2e8b3e', pips: 2 },
    { edges: [0, 3], fill: '#8a5a2b', pips: 3 },
  ];
  Art.LOSS_EDGES = { 1: [4, 1], 6: [4, 1], 2: [5, 2], 5: [5, 2], 3: [0, 3], 4: [0, 3] };
  function lossDot(k, def) {
    const [x, y] = emid(k, 37);
    let s = `<circle cx="${f(x)}" cy="${f(y + 0.8)}" r="6.4" fill="#000" opacity=".25"/><circle cx="${f(x)}" cy="${f(y)}" r="6" fill="${def.fill}" stroke="#fff" stroke-width="1.3"/>`;
    const pp = { 1: [[0, 0]], 2: [[-1.8, -1.8], [1.8, 1.8]], 3: [[-2.2, -2.2], [0, 0], [2.2, 2.2]] }[def.pips];
    for (const [dx, dy] of pp) s += `<circle cx="${f(x + dx)}" cy="${f(y + dy)}" r="1.05" fill="#fff"/>`;
    return s;
  }
  function castleHex(rand) {
    let s = bgr('tb-g-meadow') + meadowBits(rand, (x, y) => Math.abs(x) < 30 && y > -42 && y < 22);
    for (const [x, y] of [[-36, -26], [34, -30], [-30, 34], [40, 26]]) s += roundTree(x + (rand() - 0.5) * 6, y + (rand() - 0.5) * 6, 5 + rand() * 2);
    s += `<path d="M0 22Q-4 36 6 58" stroke="#d8c08a" stroke-width="7" fill="none" stroke-linecap="round"/><path d="M0 22Q-4 36 6 58" stroke="#e9d9a8" stroke-width="4" fill="none" stroke-linecap="round"/>`;
    s += `<g transform="translate(0 3)">${castleArt(0.8)}</g>`;
    for (const def of LOSS) for (const k of def.edges) s += lossDot(k, def);
    return s;
  }

  // ------------------------------------------------------------ commodity hexes
  const WANTS = { quarry: ['tools'], glassworks: ['sand'], ccastle: ['marble', 'glass'] };
  Art.WANTS = WANTS;
  const PATH_INK = { quarry: ['#7a3a1c', '#f4e0bb'], glassworks: ['#2e4a1e', '#dcc48e'], ccastle: ['#5d7a2e', '#efe2b0'] };

  function plazaShape() {
    return (
      `<polygon points="${BA.hexPoints(9.5)}" fill="#000" opacity=".22" transform="translate(0 1.2)"/>` +
      `<polygon points="${BA.hexPoints(9)}" fill="#efe6d2" stroke="#5e4b30" stroke-width="1.4" stroke-linejoin="round"/>` +
      `<path d="M-4.5 -2.6L0 0L4.5 -2.6M0 0V5.2M-7.8 0H-4.5M4.5 0H7.8" stroke="#b5a582" stroke-width=".8" fill="none"/>` +
      `<circle r="1.6" fill="#b5a582"/>`
    );
  }
  function quarryArt() {
    let s = `<ellipse cx="0" cy="3" rx="19" ry="13" fill="#8f4524" opacity=".45"/>`;
    s += `<ellipse cx="0" cy="1" rx="17" ry="12" fill="#e2dbcf" stroke="#7a6a58" stroke-width="1"/>`;
    s += `<ellipse cx="0" cy="2" rx="12.5" ry="8.5" fill="#f6f3ec" stroke="#a89c88" stroke-width=".8"/>`;
    s += `<ellipse cx="0.5" cy="3" rx="7.5" ry="4.8" fill="#cfc7b8" stroke="#a89c88" stroke-width=".8"/>`;
    const blk = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx=".6" fill="#ffffff" stroke="#7d7466" stroke-width=".8"/><rect x="${x}" y="${f(y + h - 1.4)}" width="${w}" height="1.4" fill="#cfc7b8"/>`;
    s += blk(-11, -1, 6, 4) + blk(-4, 5, 5, 3.5) + blk(5, -4, 5.5, 4) + blk(-15, 6, 5, 3.5) + blk(11, 4, 5, 3.6);
    // a wooden crane over the pit
    s += `<path d="M9 -2L13 -22M17 -2L13 -22M13 -22L-3 -18" stroke="#6b4423" stroke-width="1.8" stroke-linecap="round" fill="none"/>`;
    s += `<path d="M10.5 -8h5" stroke="#6b4423" stroke-width="1.2"/><path d="M-3 -18V-6" stroke="#3a2a18" stroke-width=".8"/><rect x="-5.5" y="-6" width="5" height="3.6" fill="#fff" stroke="#7d7466" stroke-width=".7"/>`;
    return s;
  }
  function glassArt() {
    let s = `<ellipse cx="0" cy="10" rx="20" ry="4.5" fill="#102a12" opacity=".3"/>`;
    // the chimney and furnace smoke
    s += `<rect x="6" y="-22" width="6" height="16" fill="#9a5a3a" stroke="#4a2a14" stroke-width="1"/>`;
    s += `<circle cx="10" cy="-26" r="3" fill="#d8dcdc" opacity=".8"/><circle cx="13" cy="-31" r="3.8" fill="#e6e9e9" opacity=".7"/><circle cx="11" cy="-37" r="3" fill="#f0f2f2" opacity=".55"/>`;
    // timber workshop
    s += `<rect x="-15" y="-8" width="26" height="16" fill="#d9b07a" stroke="#4a2e14" stroke-width="1.1"/>`;
    s += `<path d="M-15 -8L-4 -1M-4 -8L-15 -1M-4 -8V8M11 -8V8M-15 0H11" stroke="#6b4423" stroke-width="1" fill="none"/>`;
    s += `<path d="M-18 -7L-9 -18H8L14 -7Z" fill="#7a3b27" stroke="#3a1a10" stroke-width="1.1" stroke-linejoin="round"/>`;
    s += `<path d="M-9 -18L-4 -7M-1 -18L4 -7" stroke="#5a2a1a" stroke-width=".8"/>`;
    // the glowing furnace mouth
    s += `<circle cx="3.5" cy="2" r="6" fill="#ffb347" opacity=".35"/><path d="M0 7V3a3.5 3.5 0 0 1 7 0V7Z" fill="#ff9b2e" stroke="#4a2e14" stroke-width=".9"/><path d="M1.6 7V4a1.9 1.9 0 0 1 3.8 0V7Z" fill="#ffe08a"/>`;
    // bottles by the door
    for (const [x, c] of [[-13, '#7fd3dc'], [-9.5, '#5bb6a4'], [-6, '#9fe3ea']]) {
      s += `<path d="M${x} 13h2.6v-3c0 -.8 1 -1.4 1 -3.2h-1v-2.4h-2.6v2.4h-1c0 1.8 1 2.4 1 3.2Z" fill="${c}" stroke="#1f5a60" stroke-width=".6" transform="translate(-1.3 -2)"/>`;
    }
    return s;
  }
  // paths: corner indices that have an interior path to the centre plaza
  function commodityHex(kind, rand, paths) {
    const corners = paths.map((k) => vtx(k, R + 2));
    let bx = 0, by = 0;
    for (const [x, y] of corners) { bx -= x; by -= y; }
    const bl = Math.hypot(bx, by);
    const off = kind === 'quarry' ? 26 : kind === 'glassworks' ? 24 : 23;
    const b = bl > 1 ? [(bx / bl) * off, (by / bl) * off] : [0, -off];
    const nearPath = (x, y, m) => corners.some(([cx, cy]) => segDist(x, y, cx, cy, 0, 0) < m);
    const nearBld = (x, y, m) => Math.hypot(x - b[0], y - b[1] + 4) < m;
    let s;
    if (kind === 'quarry') {
      s = bgr('tb-g-quarry');
      for (let i = 0; i < 14; i++) {
        const x = (rand() - 0.5) * 100, y = (rand() - 0.5) * 100, w = 7 + rand() * 9;
        s += `<path d="M${f(x - w)} ${f(y)}L${f(x - w * 0.3)} ${f(y - w * 0.7)}L${f(x + w * 0.4)} ${f(y - w * 0.5)}L${f(x + w)} ${f(y + 1)}Z" fill="${rand() < 0.5 ? '#9a4826' : '#e0905a'}" opacity=".5"/>`;
      }
      for (let i = 0; i < 6; i++) {
        const y = -44 + i * 17 + rand() * 5;
        s += `<path d="M-60 ${f(y)}q20 ${f(-5 - rand() * 4)} 40 -1t40 1t40 -2" stroke="#8c3f1f" stroke-width="1.1" fill="none" opacity=".45"/>`;
      }
      for (let i = 0; i < 10; i++) {
        const x = (rand() - 0.5) * 96, y = (rand() - 0.5) * 96;
        if (!inHex(x, y, 6) || nearPath(x, y, 8) || nearBld(x, y, 24)) continue;
        s += rock(x, y, 3 + rand() * 3, '#c46a3a', '#6e2f16');
      }
    } else if (kind === 'glassworks') {
      s = bgr('tb-g-forest');
      s += `<path d="M-62 10q30 -10 62 0t62 -6v60h-124z" fill="#3f8a46" opacity=".5"/>`;
      const trees = [];
      for (let gy = -52; gy <= 56; gy += 12) {
        for (let gx = -54; gx <= 54; gx += 12) {
          const x = gx + (rand() - 0.5) * 8 + ((gy / 12) % 2 ? 6 : 0), y = gy + (rand() - 0.5) * 6;
          if (!inHex(x, y - 5, 2) || nearPath(x, y - 5, 9) || nearBld(x, y - 4, 25) || Math.hypot(x, y - 5) < 14) continue;
          if (rand() < 0.15) continue;
          trees.push([x, y, rand()]);
        }
      }
      trees.sort((a, c) => a[1] - c[1]);
      for (const [x, y, r] of trees) s += r < 0.55 ? conifer(x, y, 13 + r * 6, Math.floor(r * 5) % 3) : roundTree(x, y, 5 + r * 2, r < 0.8 ? '#4f9a3e' : '#5aa846');
    } else {
      s = bgr('tb-g-meadow') + meadowBits(rand, (x, y) => nearPath(x, y, 6) || nearBld(x, y, 26));
      for (let i = 0; i < 8; i++) {
        const x = (rand() - 0.5) * 92, y = (rand() - 0.5) * 92;
        if (!inHex(x, y, 8) || nearPath(x, y, 10) || nearBld(x, y, 30) || Math.hypot(x, y) < 14) continue;
        s += rand() < 0.5 ? roundTree(x, y, 4.5 + rand() * 2) : `<ellipse cx="${f(x)}" cy="${f(y)}" rx="5" ry="3.4" fill="#4f9a3e"/><ellipse cx="${f(x - 1)}" cy="${f(y - 1)}" rx="2.6" ry="1.6" fill="#8fd16a" opacity=".6"/>`;
      }
    }
    // the interior paths (light trodden tracks, corner → plaza)
    const [dark, light] = PATH_INK[kind];
    for (const [x, y] of corners) {
      const d = `M${f(x)} ${f(y)}L0 0`;
      s += `<path d="${d}" stroke="${dark}" stroke-width="10" stroke-linecap="round" opacity=".22"/>`;
      s += `<path d="${d}" stroke="${light}" stroke-width="6.5" stroke-linecap="round"/>`;
      s += `<path d="${d}" stroke="#ffffff" stroke-width="1" stroke-dasharray="2 5" stroke-linecap="round" opacity=".55"/>`;
    }
    // the building beside the plaza
    const bld = kind === 'quarry' ? `<g transform="scale(1.15)">${quarryArt()}</g>` : kind === 'glassworks' ? `<g transform="scale(1.12)">${glassArt()}</g>` : castleArt(0.66);
    s += `<g transform="translate(${f(b[0])} ${f(b[1] - (kind === 'ccastle' ? 4 : 2))})">${bld}</g>`;
    s += plazaShape();
    // a little badge showing what this place wants delivered
    const ang = Math.atan2(b[1], b[0]) + (kind === 'glassworks' ? 64 : -64) * D;
    const wr = kind === 'ccastle' ? 42 : 38;
    const wx = Math.cos(ang) * wr, wy = Math.sin(ang) * wr;
    const want = WANTS[kind];
    const ww = want.length * 13 + 3;
    s += `<g transform="translate(${f(wx)} ${f(wy)})"><rect x="${f(-ww / 2)}" y="-8" width="${ww}" height="16" rx="8" fill="#fbf3dc" stroke="#6b4a26" stroke-width="1.1"/>`;
    want.forEach((k, i) => (s += `<g transform="translate(${f(-ww / 2 + 2 + i * 13)} -6.5) scale(.54)">${COM[k]}</g>`));
    s += `</g>`;
    return s;
  }

  // ------------------------------------------------------------ commodity icons (24×24 grid)
  const COM = {
    sand:
      `<path d="M2 20Q6 9 12 8Q18 9 22 20Z" fill="#e9c879" stroke="#9a7432" stroke-width="1.2" stroke-linejoin="round"/>` +
      `<path d="M7 15q3 -1.5 5 0M12 18q3 -1.5 5 0" stroke="#c9a04e" stroke-width=".9" fill="none"/>` +
      `<circle cx="9" cy="17.5" r=".7" fill="#9a7432"/><circle cx="15" cy="14.5" r=".7" fill="#9a7432"/><circle cx="12" cy="12" r=".7" fill="#9a7432"/>` +
      `<path d="M15.5 3.5L18 12" stroke="#7a4b26" stroke-width="1.6" stroke-linecap="round"/><path d="M16.6 10.5l3.6 -1l1.4 4.4l-3 2z" fill="#8d96a0" stroke="#3b4550" stroke-width=".8"/>`,
    marble:
      `<path d="M3 8.5L12 4L21 8.5L12 13Z" fill="#ffffff" stroke="#6d6a62" stroke-width="1.1" stroke-linejoin="round"/>` +
      `<path d="M3 8.5L12 13V21L3 16.5Z" fill="#dedbd2" stroke="#6d6a62" stroke-width="1.1" stroke-linejoin="round"/>` +
      `<path d="M12 13L21 8.5V16.5L12 21Z" fill="#c4c0b5" stroke="#6d6a62" stroke-width="1.1" stroke-linejoin="round"/>` +
      `<path d="M6 7.5q3 1 4 3M14 6q2 2 5 2M5 12q2 1 3 4M15 15l3 -3" stroke="#9a968c" stroke-width=".7" fill="none"/>`,
    glass:
      `<path d="M9.5 2.5h5v3.5c0 1.2 4.5 3 4.5 8.5c0 5 -3 7.5 -7 7.5s-7 -2.5 -7 -7.5c0 -5.5 4.5 -7.3 4.5 -8.5Z" fill="#a7e4ea" stroke="#2c7d88" stroke-width="1.2" stroke-linejoin="round"/>` +
      `<path d="M7 15c0 3 2 5 5 5s5 -2 5 -5Z" fill="#5fc0cc" opacity=".7"/><path d="M8.6 2.5h6.8" stroke="#2c7d88" stroke-width="1.6" stroke-linecap="round"/>` +
      `<path d="M8.6 12c-.8 1.6 -.8 3.4 0 5" stroke="#ffffff" stroke-width="1.3" fill="none" stroke-linecap="round"/>`,
    tools:
      `<path d="M5 20L17 6" stroke="#8a5a2b" stroke-width="2.4" stroke-linecap="round"/>` +
      `<path d="M13.6 3.2l6.4 5.4l-2.2 2.6l-6.4 -5.4z" fill="#7d8894" stroke="#323b45" stroke-width="1" stroke-linejoin="round"/>` +
      `<path d="M19.5 20L7 6.5" stroke="#a06c36" stroke-width="2.4" stroke-linecap="round"/>` +
      `<path d="M2.5 9.5Q5 3.5 11.5 3.5Q7 5 6 10Z" fill="#aab4bf" stroke="#323b45" stroke-width="1" stroke-linejoin="round"/>`,
  };
  Art.COMMODITY_ICONS = COM;
  const COM_NAME = { sand: 'Sand', marble: 'Marble', glass: 'Glass', tools: 'Tools' };

  // ------------------------------------------------------------ tiles
  const rimLines = () =>
    `<polygon points="${BA.hexPoints(R - 1.5)}" fill="none" stroke="rgba(20,30,30,.55)" stroke-width="2.2" stroke-linejoin="round"/>` +
    `<polygon points="${BA.hexPoints(R - 4)}" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="1.4" stroke-linejoin="round"/>`;
  const OWN = { lake, swamp, watering, castle: castleHex };
  const COMMODITY_HEX = { quarry: 1, glassworks: 1, ccastle: 1 };
  const tileCache = {};
  /* terrain: forest | hills | pasture | fields | mountains | desert | sea (from BH/CL) and
   * lake | swamp | watering | castle | quarry | glassworks | ccastle. info.paths: corner indices with an
   * interior path (commodity hexes only). */
  Art.tile = function (terrain, seed, info) {
    seed = seed || 0;
    if (terrain === 'sea') return CA ? CA.tile('sea', seed) : '';
    if (!OWN[terrain] && !COMMODITY_HEX[terrain]) return BA.tile(terrain, seed);
    const paths = (info && info.paths) || [];
    const nums = (info && info.nums) || null;
    const key = terrain + ':' + seed + ':' + paths.join(',') + (nums ? ':' + nums.join(',') : '');
    if (!tileCache[key]) {
      const rand = rng(seed + 31);
      const body = COMMODITY_HEX[terrain] ? commodityHex(terrain, rand, paths) : OWN[terrain](rand, nums);
      tileCache[key] = `<g clip-path="url(#bh-hexclip)">${body}</g>` + rimLines();
    }
    return tileCache[key];
  };
  Art.plaza = function () {
    return `<g class="tb-plaza">${plazaShape()}</g>`;
  };

  // ------------------------------------------------------------ rivers
  const rivCache = {};
  /* Water from edge inEdge (−1: a spring near the top of the hex) to edge outEdge. It crosses each edge at
   * its midpoint, square to it, at a fixed width, so neighbouring river hexes join up. opts.mouth: the river
   * spreads into a delta of channels where it meets the sea. Draw it over the tile, under the number disc. */
  Art.river = function (inEdge, outEdge, seed, opts) {
    opts = opts || {};
    seed = seed || 0;
    const key = [inEdge, outEdge, seed, opts.mouth ? 1 : 0].join(':');
    if (rivCache[key]) return rivCache[key];
    const rand = rng(seed * 13 + 5);
    const H = 0.866 * R;
    const nrm = (v) => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
    const B = emid(outEdge, H);
    const dB = nrm([-B[0], -B[1]]); // into the hex from the out edge
    const spring = inEdge == null || inEdge < 0;
    let A, dA;
    if (spring) {
      A = outEdge === 4 || outEdge === 5 ? emid(outEdge + 3, 26) : [0, -31];
      dA = nrm([B[0] - A[0], B[1] - A[1]]);
    } else {
      A = emid(inEdge, H);
      dA = nrm([-A[0], -A[1]]);
    }
    const L = 24;
    let C1 = [A[0] + dA[0] * L, A[1] + dA[1] * L], C2 = [B[0] + dB[0] * L, B[1] + dB[1] * L];
    const bez = (c1, c2, t) => {
      const u = 1 - t;
      return [u * u * u * A[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * B[0], u * u * u * A[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * B[1]];
    };
    const minD = (c1, c2) => {
      let m = 1e9;
      for (let i = 0; i <= 30; i++) { const p = bez(c1, c2, i / 30); m = Math.min(m, Math.hypot(p[0], p[1])); }
      return m;
    };
    // bend round the middle of the hex so the number disc stays clear
    const CLEAR = 29;
    if (minD(C1, C2) < CLEAR) {
      const perp = nrm([-(B[1] - A[1]), B[0] - A[0]]);
      const M = bez(C1, C2, 0.5);
      const side = M[0] * perp[0] + M[1] * perp[1];
      const sg = Math.abs(side) < 2 ? (rand() < 0.5 ? 1 : -1) : Math.sign(side);
      for (let k = 4; k <= 90; k += 3) {
        const c1 = [C1[0] + perp[0] * sg * k, C1[1] + perp[1] * sg * k], c2 = [C2[0] + perp[0] * sg * k, C2[1] + perp[1] * sg * k];
        if (minD(c1, c2) >= CLEAR || k >= 90) { C1 = c1; C2 = c2; break; }
      }
    }
    // sample with a gentle meander (none at the ends, so the joins line up)
    const N = 26, amp = 2 + rand() * 2, fr = 1.5 + rand(), ph = rand() * 6.28;
    const pts = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const p = bez(C1, C2, t), q = bez(C1, C2, Math.min(1, t + 0.01)), q0 = bez(C1, C2, Math.max(0, t - 0.01));
      const tg = nrm([q[0] - q0[0], q[1] - q0[1]]);
      const w = amp * Math.sin(Math.PI * t) * Math.sin(2 * Math.PI * fr * t + ph);
      pts.push([p[0] - tg[1] * w, p[1] + tg[0] * w]);
    }
    const ext = (p, d, k) => [p[0] - d[0] * k, p[1] - d[1] * k];
    // a stretch of water as a filled ribbon: width w0 → w1, banks that wander a little in the middle
    const ribbon = (cl, w0, w1, wob) => {
      const n = cl.length, Lf = [], Rt = [];
      const p1 = rand() * 6.28, p2 = rand() * 6.28, fq = 2 + rand() * 2;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const a = cl[Math.max(0, i - 1)], b = cl[Math.min(n - 1, i + 1)];
        const tg = nrm([b[0] - a[0], b[1] - a[1]]);
        const env = Math.sin(Math.PI * t);
        const base = (w0 + (w1 - w0) * t) / 2;
        const wl = base * (1 + wob * env * Math.sin(fq * 6.28 * t + p1));
        const wr = base * (1 + wob * env * Math.sin(fq * 5.1 * t + p2));
        Lf.push([cl[i][0] - tg[1] * wl, cl[i][1] + tg[0] * wl]);
        Rt.push([cl[i][0] + tg[1] * wr, cl[i][1] - tg[0] * wr]);
      }
      return smoothOpen(Lf) + 'L' + smoothOpen(Rt.reverse()).slice(1) + 'Z';
    };
    const cubicPts = (p0, d0, p1, d1, k, n, jit) => {
      const c1 = [p0[0] + d0[0] * k, p0[1] + d0[1] * k], c2 = [p1[0] - d1[0] * k, p1[1] - d1[1] * k];
      const out = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n, u = 1 - t, j = jit ? Math.sin(Math.PI * t) * (rand() - 0.5) * jit : 0;
        out.push([u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p1[0] + j, u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p1[1] + j]);
      }
      return out;
    };
    // each stretch: [centreline, width at start, width at end]
    const runs = [];
    let s = '';
    const W = 10;
    const outward = [-dB[0], -dB[1]];
    if (!opts.mouth) {
      const all = [];
      if (!spring) all.push(ext(A, dA, 10));
      all.push(...pts, ext(B, dB, 10));
      runs.push([all, spring ? 7 : W, W]);
    } else {
      // main stream to a fork, two arms, then four mouths spilling over the out edge (a delta)
      const iF = Math.round(N * 0.36);
      const head = pts.slice(0, iF + 1);
      if (!spring) head.unshift(ext(A, dA, 10));
      runs.push([head, spring ? 7 : W, 9]);
      const P = pts[iF];
      const tP = nrm([P[0] - pts[iF - 1][0], P[1] - pts[iF - 1][1]]);
      const tan = [-dB[1], dB[0]];
      const ends = [-23, -9.5, 7.5, 22].map((o) => { o += (rand() - 0.5) * 3; return [B[0] + tan[0] * o + outward[0] * 8, B[1] + tan[1] * o + outward[1] * 8]; });
      const mid = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
      const QL = mid(P, mid(ends[0], ends[1], 0.5), 0.52), QR = mid(P, mid(ends[2], ends[3], 0.5), 0.52);
      // wet ground under the delta
      s += `<path d="${smoothClosed([P, mid(P, ends[0], 0.6), ends[0], ends[3], mid(P, ends[3], 0.6)])}" fill="#6f9a7a" opacity=".45"/>`;
      for (const [Q, ea, eb] of [[QL, ends[0], ends[1]], [QR, ends[2], ends[3]]]) {
        const dq = nrm([(ea[0] + eb[0]) / 2 - Q[0], (ea[1] + eb[1]) / 2 - Q[1]]);
        runs.push([cubicPts(P, tP, Q, dq, 7, 8, 1.5), 8, 7]);
        runs.push([cubicPts(Q, dq, ea, outward, 8, 8, 1.5), 6, 7.5]);
        runs.push([cubicPts(Q, dq, eb, outward, 8, 8, 1.5), 6, 7.5]);
      }
      // reedy islands between the mouths
      const isl = [mid(mid(ends[0], ends[1], 0.5), QL, 0.35), mid(mid(ends[2], ends[3], 0.5), QR, 0.35), mid(mid(ends[1], ends[2], 0.5), P, 0.3)];
      isl.forEach(([x, y], i) => {
        s += `<path d="${blob(x, y, i === 2 ? 8 : 4.5, i === 2 ? 6 : 4, rand, 8, 0.35)}" fill="#7d8a42" stroke="#5c6a2e" stroke-width=".8"/>` + tuft(x - 1.5, y + 1.5, '#3d5a1e', 0.9) + tuft(x + 2, y + 1, '#5d7a2e', 0.8);
      });
    }
    const shapes = runs.map(([cl, w0, w1]) => [ribbon(cl, w0 + 5, w1 + 5, 0.22), ribbon(cl, w0, w1, 0.18), ribbon(cl, w0 * 0.42, w1 * 0.42, 0.5), cl]);
    for (const sh of shapes) s += `<path d="${sh[0]}" fill="#3e6b5c" opacity=".55"/>`;
    for (const sh of shapes) s += `<path d="${sh[1]}" fill="#4fb2cf"/>`;
    for (const sh of shapes) s += `<path d="${sh[2]}" fill="#8ad7e8" opacity=".75"/>`;
    // ripples and white water along the flow
    for (const sh of shapes) {
      const cl = sh[3];
      for (let i = 2; i < cl.length - 2; i += 3 + Math.floor(rand() * 3)) {
        const p = cl[i], q = cl[i + 1];
        const tg = nrm([q[0] - p[0], q[1] - p[1]]);
        const o = (rand() - 0.5) * 3;
        const x = p[0] - tg[1] * o, y = p[1] + tg[0] * o;
        s += `<path d="M${f(x - tg[1] * 2.4 - tg[0] * 1.5)} ${f(y + tg[0] * 2.4 - tg[1] * 1.5)}Q${f(x + tg[0] * 1.2)} ${f(y + tg[1] * 1.2)} ${f(x + tg[1] * 2.4 - tg[0] * 1.5)} ${f(y - tg[0] * 2.4 - tg[1] * 1.5)}" stroke="#f2fcff" stroke-width="1.1" fill="none" stroke-linecap="round" opacity=".9"/>`;
      }
    }
    if (spring) {
      // a mountain spring: a pool among boulders
      const [x, y] = A;
      s += `<circle cx="${f(x)}" cy="${f(y)}" r="9.5" fill="#3e6b5c" opacity=".8"/><circle cx="${f(x)}" cy="${f(y)}" r="7.4" fill="#4fb2cf"/><circle cx="${f(x + 1)}" cy="${f(y + 1)}" r="3.6" fill="#8ad7e8" opacity=".8"/><ellipse cx="${f(x - 1.5)}" cy="${f(y - 2)}" rx="3" ry="1.4" fill="#e9fbff" opacity=".8"/>`;
      for (let i = 0; i < 6; i++) {
        const a = (-200 + i * 44) * D + Math.atan2(dA[1], dA[0]) + Math.PI;
        if (Math.abs(Math.cos(a - Math.atan2(dA[1], dA[0]))) > 0.8 && Math.cos(a - Math.atan2(dA[1], dA[0])) > 0) continue;
        s += rock(x + Math.cos(a) * 10, y + Math.sin(a) * 10 + 2, 3.2 + rand() * 1.6, '#8d98a4', '#4b5560');
      }
    }
    rivCache[key] = `<g class="tb-river" clip-path="url(#tb-riverclip)">${s}</g>`;
    return rivCache[key];
  };

  // ------------------------------------------------------------ number discs (self-contained styling)
  /* A cream number disc like the classic one (6 and 8 in red), styled inline so it needs no stylesheet.
   * opts.scale, opts.blocked (dimmed). */
  Art.disc = function (num, opts) {
    if (!num) return '';
    opts = opts || {};
    const hot = num === 6 || num === 8;
    const ink = hot ? '#c3202d' : '#23201a';
    const p = pipsOf(num);
    let dots = '';
    for (let i = 0; i < p; i++) dots += `<circle cx="${f((i - (p - 1) / 2) * 3.6)}" cy="9.6" r="1.35" fill="${ink}"/>`;
    return (
      `<g class="tb-disc"${opts.scale ? ` transform="scale(${opts.scale})"` : ''}${opts.blocked ? ' opacity=".45"' : ''}>` +
      `<circle cy="1.8" r="17.6" fill="#5b4426"/><circle r="17.2" fill="#f5ead0"/><circle r="14.4" fill="none" stroke="rgba(91,68,38,.35)" stroke-width="1"/>` +
      `<text y="${hot ? 4.4 : 4}" text-anchor="middle" fill="${ink}" ${font(hot ? 19 : 16.5)}>${num}</text>${dots}</g>`
    );
  };
  // a hex that produces on two numbers (Rivers: the 12 hex also takes the 2)
  Art.discPair = function (a, b) {
    return `<g transform="translate(-11 -5)">${Art.disc(a, { scale: 0.74 })}</g><g transform="translate(11 6)">${Art.disc(b, { scale: 0.74 })}</g>`;
  };

  // ------------------------------------------------------------ fishing
  function fish(x, y, len, rot, body, back, flip) {
    const l = len / 2;
    return (
      `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(rot)})${flip ? ' scale(-1 1)' : ''}">` +
      `<path d="M${f(l)} 0C${f(l * 0.5)} ${f(-l * 0.5)} ${f(-l * 0.5)} ${f(-l * 0.45)} ${f(-l * 0.72)} 0C${f(-l * 0.5)} ${f(l * 0.45)} ${f(l * 0.5)} ${f(l * 0.5)} ${f(l)} 0Z" fill="${body}" stroke="#23404a" stroke-width=".8"/>` +
      `<path d="M${f(l * 0.7)} ${f(-l * 0.12)}C${f(l * 0.2)} ${f(-l * 0.4)} ${f(-l * 0.4)} ${f(-l * 0.32)} ${f(-l * 0.66)} ${f(-l * 0.05)}" stroke="${back}" stroke-width="${f(l * 0.22)}" fill="none" stroke-linecap="round" opacity=".8"/>` +
      `<path d="M${f(-l * 0.66)} 0L${f(-l * 1.08)} ${f(-l * 0.36)}L${f(-l * 0.98)} 0L${f(-l * 1.08)} ${f(l * 0.36)}Z" fill="${body}" stroke="#23404a" stroke-width=".8" stroke-linejoin="round"/>` +
      `<circle cx="${f(l * 0.62)}" cy="${f(-l * 0.08)}" r="${f(Math.max(0.7, l * 0.07))}" fill="#14262d"/>` +
      `</g>`
    );
  }
  /* A chevron-shaped shoal on the sea frame. Origin = the coastal notch vertex it points into; at rotDeg 0
   * it points straight down (the shoal lies above the origin, inside the sea hex whose bottom corner is the
   * notch). Board: translate to the notch vertex and pass rotDeg = angle(seaHexCentre → notch) − 90°.
   * The number disc stays upright whatever the rotation. */
  Art.fishingGround = function (num, rotDeg) {
    const rot = rotDeg || 0;
    const w = 0.866 * R, g = 5, T = 44, hh = 0.5 * R;
    const pts = [[-w, -g - hh], [0, -g], [w, -g - hh], [w, -g - hh - T], [0, -g - T], [-w, -g - hh - T]];
    const poly = pts.map((p) => f(p[0]) + ',' + f(p[1])).join(' ');
    const cid = uid('fg');
    let body = `<clipPath id="${cid}"><polygon points="${poly}"/></clipPath>`;
    body += `<polygon points="${poly}" fill="#0d3f55" opacity=".35" transform="translate(0 2)"/>`;
    body += `<polygon points="${poly}" fill="url(#tb-g-shoal)" stroke="#ffffff" stroke-width="2.4" stroke-linejoin="round"/>`;
    body += `<g clip-path="url(#${cid})">`;
    body += `<path d="M-60 ${-g - hh - 4}L0 ${-g - 4}L60 ${-g - hh - 4}" stroke="#f1e2a8" stroke-width="9" fill="none" opacity=".7"/>`;
    body += `<path d="M-60 ${-g - hh - 10}L0 ${-g - 10}L60 ${-g - hh - 10}" stroke="#ffffff" stroke-width="2" fill="none" stroke-dasharray="6 5" opacity=".6"/>`;
    for (let i = 0; i < 4; i++) {
      const yy = -g - 8 - i * 11;
      body += `<path d="M${-w + 6} ${f(yy - hh + 3)}q4 -2.5 8 0t8 0M${w - 22} ${f(yy - hh + 3)}q4 -2.5 8 0t8 0" stroke="#ffffff" stroke-width="1" fill="none" opacity=".5" stroke-linecap="round"/>`;
    }
    body += fish(-30, -g - 40, 19, 30, '#f0a848', '#9a5a1e', true) + fish(30, -g - 40, 19, -30, '#d8c25a', '#6d6a2a');
    body += fish(-44, -g - 54, 11, 20, '#e2eaee', '#7e8f99', true) + fish(45, -g - 55, 11, -25, '#ef8f5a', '#9a4a1e');
    body += `<g fill="#ffffff" opacity=".7"><circle cx="-18" cy="${-g - 46}" r="1.1"/><circle cx="-15" cy="${-g - 50}" r=".8"/><circle cx="19" cy="${-g - 47}" r="1.1"/><circle cx="16" cy="${-g - 52}" r=".8"/></g>`;
    body += `</g>`;
    body += `<polygon points="${poly}" fill="none" stroke="#14526a" stroke-width="1" stroke-linejoin="round" opacity=".8"/>`;
    const dy = -g - T / 2 - 3;
    const dx = -Math.sin(rot * D) * dy, dyy = Math.cos(rot * D) * dy;
    return `<g class="tb-ground"><g transform="rotate(${f(rot)})">${body}</g><g transform="translate(${f(dx)} ${f(dyy)})">${Art.disc(num, { scale: 0.82 })}</g></g>`;
  };

  // a square fish token (value 1|2|3), or its back (value 0)
  const tokenFrame = (fill, inner) =>
    `<rect x="-15" y="-14" width="30" height="30" rx="4" fill="#0e2f3d" opacity=".45"/>` +
    `<rect x="-15" y="-15" width="30" height="30" rx="4" fill="${fill}" stroke="#1d4f6c" stroke-width="1.2"/>` +
    `<rect x="-12.6" y="-12.6" width="25.2" height="25.2" rx="2.6" fill="none" stroke="#ffffff" stroke-width=".8" opacity=".55"/>` + inner;
  Art.fishToken = function (value) {
    if (!value) {
      const emb = `<polygon points="${BA.hexPoints(9.5)}" fill="#2a6d98" stroke="#a9dcf0" stroke-width="1.2"/>` + fish(0.5, 0, 12, 0, '#a9dcf0', '#5fa8c8');
      return `<g class="tb-fish back">${tokenFrame('#3a87b8', `<path d="M-13 9q4 -3 8 0t8 0t8 0" stroke="#ffffff" stroke-width="1" fill="none" opacity=".35"/>${emb}`)}</g>`;
    }
    const waves = `<path d="M-13 -8q3 -2 6 0t6 0M2 10q3 -2 6 0t6 0" stroke="#ffffff" stroke-width=".9" fill="none" opacity=".45"/>`;
    const lay = {
      1: [[0, 1, 22, -8]],
      2: [[-1, -5, 17, -6], [1, 6, 17, 8, 1]],
      3: [[-3, -7, 14, -4], [3, 1, 14, 4, 1], [-2, 9, 14, -8]],
    }[value] || [];
    const cols = [['#e3a24a', '#9a5a1e'], ['#c9b25a', '#6d6a2a'], ['#e7915e', '#9a4a1e']];
    let inner = waves;
    lay.forEach(([x, y, l, r, fl], i) => (inner += fish(x, y, l, r, cols[i][0], cols[i][1], !!fl)));
    return `<g class="tb-fish v${value}">${tokenFrame('#57a9d4', inner)}</g>`;
  };
  Art.boot = function () {
    const inner =
      `<path d="M-13 9q4 -3 8 0t8 0t8 0" stroke="#ffffff" stroke-width="1" fill="none" opacity=".4"/>` +
      `<path d="M-5 -11h8l-.5 10.5c3 .5 7 1.5 8.5 4.5c.8 1.6 0 3 -1.6 3H-6.5c-1 0 -1.6 -.8 -1.4 -1.8Z" fill="#7a4a26" stroke="#2e1a0c" stroke-width="1.1" stroke-linejoin="round"/>` +
      `<path d="M-5.6 -7.5h8.4" stroke="#5a3418" stroke-width="1.4"/><path d="M-7.5 5.5H11.5" stroke="#2e1a0c" stroke-width="1.4"/>` +
      `<path d="M3 1.5l2 -1.6M5 3l2 -1.6" stroke="#d9c49a" stroke-width=".8"/><path d="M-3 -4l3 3M-1 -6l3 3" stroke="#5a3418" stroke-width=".7"/>` +
      `<path d="M9 -7q1.4 2 0 3.2q-1.4 -1.2 0 -3.2ZM12 -2q1 1.4 0 2.4q-1 -1 0 -2.4Z" fill="#bfe9f6"/>` +
      `<path d="M-9.5 0.5l2 1.5" stroke="#a9dcf0" stroke-width="1" stroke-linecap="round"/>`;
    return `<g class="tb-fish boot">${tokenFrame('#4f9fc8', inner)}</g>`;
  };

  // ------------------------------------------------------------ coins
  function coinFace(x, y, r, text, kind) {
    const c = kind === 'gold' ? ['#f6cd3c', '#c8951a', '#6e4c06', '#fff3b0'] : ['#e39b5e', '#b0622f', '#5a2f12', '#fbd2a6'];
    return (
      `<circle cx="${f(x)}" cy="${f(y + r * 0.1)}" r="${f(r)}" fill="${c[2]}"/>` +
      `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 0.96)}" fill="${c[0]}" stroke="${c[2]}" stroke-width="1"/>` +
      `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 0.74)}" fill="none" stroke="${c[1]}" stroke-width="${f(r * 0.1)}"/>` +
      `<path d="M${f(x - r * 0.62)} ${f(y - r * 0.35)}A${f(r * 0.72)} ${f(r * 0.72)} 0 0 1 ${f(x + r * 0.2)} ${f(y - r * 0.7)}" stroke="${c[3]}" stroke-width="${f(r * 0.12)}" fill="none" stroke-linecap="round"/>` +
      `<text x="${f(x)}" y="${f(y + r * 0.36)}" text-anchor="middle" fill="${c[2]}" ${font(f(r * 1.02))}>${text}</text>`
    );
  }
  // n = 5 (gold coin) or 1 (copper coin)
  Art.coin = function (n) {
    return `<g class="tb-coin">${coinFace(0, 0, 12, n === 5 ? 5 : 1, n === 5 ? 'gold' : 'copper')}</g>`;
  };
  // a small stack of coins (about 24 across); n (optional) printed on a tag
  Art.goldStack = function (n) {
    const h = n == null ? 3 : Math.max(1, Math.min(4, Math.ceil(n / 3)));
    let s = '';
    for (let i = 0; i < h; i++) {
      const y = 6 - i * 3.2;
      s += `<ellipse cx="0" cy="${f(y + 1.6)}" rx="9" ry="4" fill="#8a5d06" stroke="#4d3404" stroke-width=".9"/><ellipse cx="0" cy="${f(y)}" rx="9" ry="4" fill="#f2c53a" stroke="#6e4c06" stroke-width=".9"/>`;
    }
    const ty = 6 - (h - 1) * 3.2;
    s += `<ellipse cx="0" cy="${f(ty)}" rx="5.6" ry="2.2" fill="none" stroke="#c8951a" stroke-width=".9"/>`;
    s += `<g transform="translate(7 -6)">${coinFace(0, 0, 6, '', 'gold')}</g>`;
    if (n != null) s += `<text x="0" y="${f(ty + 2.2)}" text-anchor="middle" fill="#5a3c04" ${font(6.5)}>${n}</text>`;
    return `<g class="tb-gold">${s}</g>`;
  };

  // ------------------------------------------------------------ pieces
  // an arched bridge in a player's colour, lying along the x axis (about 44 long)
  Art.bridge = function (c) {
    return (
      `<g class="tb-bridge" filter="url(#bh-shadow)">` +
      `<path d="M-22 6V-1Q0 -13 22 -1V6H14.5Q14 -4 0 -4.5Q-14 -4 -14.5 6Z" fill="${c.fill}" stroke="${c.line}" stroke-width="1.8" stroke-linejoin="round"/>` +
      `<path d="M-14.5 6Q-14 -4 0 -4.5Q14 -4 14.5 6" fill="none" stroke="${c.dark}" stroke-width="2.2" opacity=".8"/>` +
      `<path d="M-19.5 -1.6Q0 -11.4 19.5 -1.6" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="1.5" stroke-linecap="round"/>` +
      `<path d="M-18 1v4M18 1v4" stroke="${c.dark}" stroke-width="1.2" opacity=".7"/>` +
      `</g>`
    );
  };
  // a grey merchant-train wagon seen from above; the shaft (nose) points along +x before rotDeg
  Art.tradeWagon = function (rotDeg) {
    return (
      `<g class="tb-train" transform="rotate(${f(rotDeg || 0)}) scale(1.22)"><g filter="url(#bh-shadow)">` +
      `<rect x="-9" y="-11.5" width="6" height="3.4" rx="1" fill="#2f3439"/><rect x="3" y="-11.5" width="6" height="3.4" rx="1" fill="#2f3439"/>` +
      `<rect x="-9" y="8.1" width="6" height="3.4" rx="1" fill="#2f3439"/><rect x="3" y="8.1" width="6" height="3.4" rx="1" fill="#2f3439"/>` +
      `<path d="M10 -3L19 -.8V.8L10 3Z" fill="#7d838a" stroke="#2f3439" stroke-width="1.1" stroke-linejoin="round"/><path d="M18.5 -4V4" stroke="#2f3439" stroke-width="1.8" stroke-linecap="round"/>` +
      `<rect x="-13" y="-9" width="24" height="18" rx="2.4" fill="#9ca3aa" stroke="#2f3439" stroke-width="1.3"/>` +
      `<rect x="-11" y="-7" width="18" height="14" rx="5" fill="#c7ccd1" stroke="#5d646b" stroke-width=".9"/>` +
      `<path d="M-6 -7V7M-1 -7V7M4 -7V7" stroke="#8d949b" stroke-width="1"/>` +
      `<path d="M8 -4.5L11 0L8 4.5" fill="none" stroke="#5d646b" stroke-width="1.2" stroke-linejoin="round"/>` +
      `</g></g>`
    );
  };
  // a player's covered wagon (Traders & Barbarians), seen from the side; about 34 × 28
  Art.wagon = function (c) {
    const wheel = (x) =>
      `<circle cx="${x}" cy="9" r="5.4" fill="#d9b277" stroke="#2f2110" stroke-width="1.4"/>` +
      `<path d="M${x - 5} 9h10M${x} 4v10M${x - 3.6} 5.4l7.2 7.2M${x + 3.6} 5.4l-7.2 7.2" stroke="#6b4a26" stroke-width=".8"/><circle cx="${x}" cy="9" r="1.4" fill="#2f2110"/>`;
    return (
      `<g class="tb-wagon" filter="url(#bh-shadow)">` +
      `<path d="M14 4L22 9" stroke="#3a2a14" stroke-width="2" stroke-linecap="round"/>` +
      `<path d="M-14 3V-6C-14 -14 -7 -17 0 -17C7 -17 14 -14 14 -6V3Z" fill="${c.fill}" stroke="${c.line}" stroke-width="1.7" stroke-linejoin="round"/>` +
      `<path d="M-7 3V-15.4M0 3V-17M7 3V-15.4" stroke="${c.dark}" stroke-width="1.3" opacity=".7"/>` +
      `<path d="M-11 -9C-10 -13 -6 -15 -1 -15.4" stroke="rgba(255,255,255,.45)" stroke-width="1.6" fill="none" stroke-linecap="round"/>` +
      `<rect x="-16" y="2" width="32" height="5" rx="1" fill="#8a5a2e" stroke="#2f2110" stroke-width="1.3"/>` +
      wheel(-8) + wheel(8) +
      `</g>`
    );
  };
  // a rearing horse and rider in a player's colour (Barbarian Attack knight); about 28 × 34
  function horseRider(fill, line, ow) {
    const parts = [
      { s: ['M-9 -13Q-15 -13 -16.5 -5', 2.6] },
      { s: ['M-7 -10L-9 -4.5L-8 0', 3] }, { s: ['M-3.5 -9.5L-3.5 -4.5L-2 0', 3] },
      { e: [-1, -12.5, 10, 5.8, -16] },
      { d: 'M3.5 -17L8.5 -27L13 -25L9.5 -12Z' },
      { e: [12.6, -25.4, 4.6, 2.6, 32] },
      { s: ['M6 -12L11.5 -11L13 -7', 2.7] }, { s: ['M4.5 -10.5L9 -7L9 -3', 2.7] },
      { d: 'M-4.5 -15L-3.5 -25.5H1.8L3 -15Z' },
      { e: [-0.8, -29, 3.2, 3.2, 0] },
      { l: [1.2, -23.5, 6, -28.5, 2.4] },
    ];
    let s = sil(parts, fill, line, ow);
    s += `<path d="M6 -28.5L10.4 -39.5" stroke="${line}" stroke-width="3.2" stroke-linecap="round"/><path d="M6 -28.5L10.4 -39.5" stroke="#e8eef2" stroke-width="1.6" stroke-linecap="round"/><path d="M4 -29.6l4.4 1.8" stroke="${line}" stroke-width="1.6" stroke-linecap="round"/>`;
    s += `<circle cx="13.6" cy="-26.6" r=".8" fill="${line}"/><path d="M4.4 -18.5L8.6 -27" stroke="${line}" stroke-width="1.4" stroke-linecap="round" opacity=".55"/>`;
    return s;
  }
  Art.knight = function (c) {
    return (
      `<g class="tb-knight" filter="url(#bh-shadow)"><g transform="translate(-1.5 17) scale(.86)">` +
      `<ellipse cx="0" cy="1" rx="13" ry="2.6" fill="#000" opacity=".25"/>` +
      horseRider(c.fill, c.line, 1.3) +
      `<path d="M-6 -15.5Q-1 -12.5 4 -15" stroke="${c.dark}" stroke-width="1.6" fill="none" opacity=".8"/>` +
      `</g></g>`
    );
  };
  // a stocky grey barbarian with a horned helmet; about 22 × 30
  function barbarianBody(fill, line, ow) {
    const parts = [
      { l: [-3.6, 5, -4.2, 12, 4.6] }, { l: [3.6, 5, 4.2, 12, 4.6] },
      { e: [-8, -1, 3.2, 6.4, 18] }, { e: [8, -1, 3.2, 6.4, -18] },
      { e: [0, 0.5, 8, 8.5, 0] },
      { e: [0, -11, 5.2, 5.2, 0] },
    ];
    let s = sil(parts, fill, line, ow);
    s += `<path d="M-4.6 -13.5Q-9.5 -14 -9.5 -19.5M4.6 -13.5Q9.5 -14 9.5 -19.5" stroke="${line}" stroke-width="3.2" fill="none" stroke-linecap="round"/>`;
    s += `<path d="M-4.6 -13.5Q-9.5 -14 -9.5 -19.5M4.6 -13.5Q9.5 -14 9.5 -19.5" stroke="#efe6cf" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
    s += `<path d="M-5.2 -12.4H5.2" stroke="${line}" stroke-width="1.4" opacity=".7"/>`;
    s += `<path d="M-2.4 -9.6h1.4M1 -9.6h1.4" stroke="${line}" stroke-width="1.2" stroke-linecap="round"/>`;
    s += `<path d="M-5 2.5h10" stroke="${line}" stroke-width="1.3" opacity=".55"/>`;
    s += `<ellipse cx="-3" cy="-3" rx="2.6" ry="3.6" fill="#ffffff" opacity=".18"/>`;
    return s;
  }
  Art.barbarian = function () {
    return `<g class="tb-barbarian" filter="url(#bh-shadow)"><g transform="translate(0 2)"><ellipse cx="0" cy="13" rx="9" ry="2.2" fill="#000" opacity=".25"/>${barbarianBody('#9aa1a8', '#2b3035', 1.3)}</g></g>`;
  };
  // the "no road here" marker: a red octagon with a white X (about 18 across)
  Art.xMarker = function () {
    const pts = [];
    for (let i = 0; i < 8; i++) pts.push(f(Math.cos((22.5 + 45 * i) * D) * 9) + ',' + f(Math.sin((22.5 + 45 * i) * D) * 9));
    return (
      `<g class="tb-x"><polygon points="${pts.join(' ')}" fill="#000" opacity=".3" transform="translate(0 1.2)"/>` +
      `<polygon points="${pts.join(' ')}" fill="#b3202d" stroke="#ffffff" stroke-width="1.5" stroke-linejoin="round"/>` +
      `<path d="M-3.6 -3.6L3.6 3.6M3.6 -3.6L-3.6 3.6" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round"/></g>`
    );
  };

  // ------------------------------------------------------------ commodity tokens
  // a commodity token (about 28 across): a golden square with the goods on a cream roundel
  Art.commodity = function (kind) {
    const ic = COM[kind] || '';
    return (
      `<g class="tb-com ${kind}"><rect x="-14" y="-13" width="28" height="28" rx="4" fill="#3a2a10" opacity=".35"/>` +
      `<rect x="-14" y="-14" width="28" height="28" rx="4" fill="#e9b93a" stroke="#7a5608" stroke-width="1.2"/>` +
      `<circle r="11" fill="#fbf3dc" stroke="#b8860b" stroke-width="1"/>` +
      `<g transform="translate(-9.6 -9.6) scale(.8)">${ic}</g>` +
      `<title>${COM_NAME[kind] || kind}</title></g>`
    );
  };
  // the face-down stack beside a commodity hex: a miniature of the hex on each token
  function miniScene(source) {
    if (source === 'quarry') {
      return `<rect x="-12" y="-12" width="24" height="24" fill="#cf7a45"/><path d="M-12 -4l8 -3l7 4l9 -3M-12 6l9 -2l6 3l9 -3" stroke="#9a4826" stroke-width="1.2" fill="none"/>` +
        `<path d="M-12 8L0 1M-6 -12L0 1" stroke="#f4e0bb" stroke-width="2.4"/><ellipse cx="3" cy="2" rx="7" ry="5" fill="#f3efe6" stroke="#7a6a58" stroke-width=".8"/><rect x="0" y="0" width="3" height="2.2" fill="#fff" stroke="#7d7466" stroke-width=".5"/><path d="M6 1l2 -8l-6 1" stroke="#6b4423" stroke-width=".9" fill="none"/>`;
    }
    if (source === 'glassworks') {
      return `<rect x="-12" y="-12" width="24" height="24" fill="#2f7a43"/>` + conifer(-8, -3, 8, 1) + conifer(8, 10, 8, 0) + conifer(-7, 11, 7, 2) + conifer(9, -5, 7, 1) +
        `<rect x="-4" y="-2" width="8" height="6" fill="#d9b07a" stroke="#4a2e14" stroke-width=".6"/><path d="M-5.5 -2L0 -6.5L5.5 -2Z" fill="#7a3b27"/><rect x="2" y="-8" width="2" height="4" fill="#9a5a3a"/>`;
    }
    return `<rect x="-12" y="-12" width="24" height="24" fill="#93c95c"/><path d="M-12 6q12 -5 24 0V12H-12Z" fill="#7fb64c"/><g transform="translate(0 0)">${castleArt(0.3)}</g>`;
  }
  Art.commodityBack = function (source) {
    const tile = (dx, dy) =>
      `<rect x="${-14 + dx}" y="${-14 + dy}" width="28" height="28" rx="3.5" fill="#f3e6c6" stroke="#6b4a26" stroke-width="1.1"/>`;
    const cid = uid('cb');
    return (
      `<g class="tb-comback ${source}">` +
      `<rect x="-11" y="-9" width="28" height="28" rx="3.5" fill="#000" opacity=".25"/>` +
      tile(4, 4) + tile(2, 2) + tile(0, 0) +
      `<clipPath id="${cid}"><rect x="-12" y="-12" width="24" height="24" rx="2"/></clipPath>` +
      `<g clip-path="url(#${cid})">${miniScene(source)}</g>` +
      `<rect x="-12" y="-12" width="24" height="24" rx="2" fill="none" stroke="#6b4a26" stroke-width=".8"/></g>`
    );
  };

  // ------------------------------------------------------------ other tokens
  // the two-player trade token: a green disc with a handshake (about 28 across)
  Art.tradeToken = function () {
    return (
      `<g class="tb-trade"><circle cy="1.2" r="14" fill="#1d3a1f" opacity=".45"/>` +
      `<circle r="14" fill="#3f9150" stroke="#1d5228" stroke-width="1.3"/><circle r="11" fill="#58a865" stroke="#c9ecc8" stroke-width=".9"/>` +
      `<path d="M-12 4L-6 -2L-1 -3L3 1" stroke="#7a3f1e" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="M-12 4L-6 -2L-1 -3L3 1" stroke="#f0c8a0" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="M12 4L6 -2L1 -2.5L-3.5 1.5" stroke="#5a2f12" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="M12 4L6 -2L1 -2.5L-3.5 1.5" stroke="#c98d5a" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="M-1.5 1.5l2 2M0.5 -0.2l2 2" stroke="#5a2f12" stroke-width=".8" stroke-linecap="round"/>` +
      `<path d="M-13 5.5l3 -3M13 5.5l-3 -3" stroke="#2d5aa8" stroke-width="3" stroke-linecap="round"/></g>`
    );
  };
  // a captured barbarian (prisoner): the figure behind bars (about 26 across)
  Art.prisoner = function () {
    return (
      `<g class="tb-prisoner"><rect x="-13" y="-13" width="26" height="26" rx="5" fill="#d9cdb4" stroke="#5a4426" stroke-width="1.2"/>` +
      `<g transform="translate(0 0) scale(.66)">${barbarianBody('#9aa1a8', '#2b3035', 1.3)}</g>` +
      `<path d="M-6.5 -13V13M0 -13V13M6.5 -13V13" stroke="#4a3a2a" stroke-width="1.8"/>` +
      `<path d="M-13 -9H13M-13 9H13" stroke="#4a3a2a" stroke-width="1.6"/>` +
      `<rect x="-13" y="-13" width="26" height="26" rx="5" fill="none" stroke="#5a4426" stroke-width="1.2"/></g>`
    );
  };

  // ------------------------------------------------------------ award tiles (small cards, 64 × 88)
  const AWARDS = {
    strongestPorts: { title: ['Strongest', 'Ports'], vp: '2', band: '#2f6f9a' },
    wealthiest: { title: ['Wealthiest', 'Catanian'], vp: '+1', band: '#a8323e' },
    poor: { title: ['Poor', 'Catanian'], vp: '−2', band: '#6b5a3a' },
    longestRoute: { title: ['Longest', 'Route'], vp: '2', band: '#8a5a2b' },
    largestArmy: { title: ['Largest', 'Army'], vp: '2', band: '#6a3a8a' },
    oldBoot: { title: ['Old Boot', 'needs +1 VP'], vp: '!', band: '#3a7a8a' },
  };
  function awardPic(kind) {
    switch (kind) {
      case 'strongestPorts':
        return `<rect x="-28" y="-40" width="56" height="40" fill="#f5c78a"/><rect x="-28" y="-18" width="56" height="18" fill="#3f97ae"/>` +
          `<circle cx="14" cy="-28" r="6" fill="#ffe7a8"/><path d="M-28 -12h56" stroke="#fff" stroke-width=".8" opacity=".5"/>` +
          `<path d="M-28 -16h22v3h-22z" fill="#8a5a2e"/><path d="M-26 -13v6M-19 -13v6M-12 -13v6" stroke="#5a3a1a" stroke-width="1.4"/>` +
          `<path d="M2 -9h18l-3 4H5Z" fill="#6b4324" stroke="#24150a" stroke-width=".8"/><path d="M11 -9V-30" stroke="#24150a" stroke-width="1.2"/><path d="M12 -29q7 4 6 18H12Z" fill="#f1e7cf" stroke="#24150a" stroke-width=".7"/><path d="M10 -26q-6 4 -5 14h5Z" fill="#f1e7cf" stroke="#24150a" stroke-width=".7"/>`;
      case 'wealthiest':
        return `<rect x="-28" y="-40" width="56" height="40" fill="#2e4a6e"/><path d="M-28 -8h56V0h-56z" fill="#6b4a2a"/>` +
          `<path d="M-10 -8c-6 0 -8 -6 -6 -12c2 -5 6 -7 6 -9l-3 -4h12l-3 4c0 2 4 4 6 9c2 6 0 12 -6 12Z" fill="#c4283a" stroke="#5a0f18" stroke-width="1"/><path d="M-9 -29h10" stroke="#f2c53a" stroke-width="1.6"/>` +
          coinFace(12, -11, 5, '', 'gold') + coinFace(19, -6, 4.5, '', 'gold') + coinFace(-19, -6, 4.5, '', 'gold') + coinFace(8, -5, 4, '', 'copper');
      case 'poor':
        return `<rect x="-28" y="-40" width="56" height="40" fill="#8a7a5a"/><path d="M-28 -10h56V0h-56z" fill="#5a4a32"/>` +
          `<path d="M-12 -10c-4 -1 -6 -8 -2 -13l4 -5h8l3 5c4 5 2 12 -2 13Z" fill="#c9b38a" stroke="#4a3a22" stroke-width="1"/><path d="M-8 -28q4 -4 8 0" stroke="#4a3a22" stroke-width="1" fill="none"/>` +
          `<path d="M-4 -18l2 2M2 -20l-2 3" stroke="#4a3a22" stroke-width=".8"/><path d="M10 -14q4 -6 9 -3" stroke="#3a2a14" stroke-width="1.2" fill="none"/><circle cx="16" cy="-24" r="1.2" fill="#3a2a14" opacity=".5"/>`;
      case 'longestRoute':
        return `<rect x="-28" y="-40" width="56" height="40" fill="#9fd36a"/><path d="M-28 -28q28 -8 56 0V0h-56z" fill="#86bf52"/>` +
          `<path d="M-6 0L-2 -14Q2 -26 10 -30Q16 -34 28 -34" stroke="#c9a46a" stroke-width="9" fill="none"/><path d="M-6 0L-2 -14Q2 -26 10 -30Q16 -34 28 -34" stroke="#e9d3a2" stroke-width="5" fill="none" stroke-dasharray="3 3"/>` +
          `<path d="M-20 -14l-4 -10l-4 10Z" fill="#2f8a4c"/><path d="M20 -10l-3 -8l-3 8Z" fill="#2f8a4c"/>`;
      case 'largestArmy':
        return `<rect x="-28" y="-40" width="56" height="40" fill="#cdb6e0"/><path d="M-28 -8h56V0h-56z" fill="#7aa35a"/>` +
          `<path d="M-14 -34L14 -8M14 -34L-14 -8" stroke="#3a3f46" stroke-width="3.2" stroke-linecap="round"/><path d="M-14 -34L14 -8M14 -34L-14 -8" stroke="#dfe5ea" stroke-width="1.6" stroke-linecap="round"/>` +
          `<path d="M-9 -27H9V-17C9 -11 4 -8 0 -6C-4 -8 -9 -11 -9 -17Z" fill="#6a3a8a" stroke="#2a1438" stroke-width="1.2"/><path d="M-4 -19L0 -15L4 -19" stroke="#f2c53a" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
      default:
        return `<rect x="-28" y="-40" width="56" height="40" fill="#57a9d4"/><path d="M-28 -30q7 -3 14 0t14 0t14 0t14 0M-28 -8q7 -3 14 0t14 0t14 0t14 0" stroke="#fff" stroke-width=".9" fill="none" opacity=".5"/>` +
          `<g transform="translate(0 -20) scale(1.25)"><path d="M-5 -11h8l-.5 10.5c3 .5 7 1.5 8.5 4.5c.8 1.6 0 3 -1.6 3H-6.5c-1 0 -1.6 -.8 -1.4 -1.8Z" fill="#7a4a26" stroke="#2e1a0c" stroke-width="1" stroke-linejoin="round"/><path d="M-5.6 -7.5h8.4" stroke="#5a3418" stroke-width="1.3"/><path d="M-7.5 5.5H11.5" stroke="#2e1a0c" stroke-width="1.2"/></g>`;
    }
  }
  Art.award = function (kind) {
    const a = AWARDS[kind] || AWARDS.longestRoute;
    const cid = uid('aw');
    const vpTxt = a.vp;
    const neg = vpTxt.charAt(0) === '−';
    return (
      `<g class="tb-award ${kind}">` +
      `<rect x="-31" y="-42" width="64" height="88" rx="6" fill="#000" opacity=".22"/>` +
      `<rect x="-32" y="-44" width="64" height="88" rx="6" fill="#f6ecd2" stroke="${a.band}" stroke-width="2"/>` +
      `<clipPath id="${cid}"><rect x="-28" y="-40" width="56" height="40" rx="3"/></clipPath>` +
      `<g clip-path="url(#${cid})">${awardPic(kind)}</g><rect x="-28" y="-40" width="56" height="40" rx="3" fill="none" stroke="#5a4426" stroke-width=".8"/>` +
      `<text x="0" y="10" text-anchor="middle" fill="#2b2118" ${font(8.4)}>${a.title[0]}</text>` +
      `<text x="0" y="19.5" text-anchor="middle" fill="#2b2118" ${font(a.title[1].length > 9 ? 6.8 : 8.4, a.title[1].length > 9 ? 700 : 800)}>${a.title[1]}</text>` +
      `<g transform="translate(0 32)"><circle r="9" fill="${neg ? '#5a4a32' : kind === 'oldBoot' ? '#2f6f7f' : '#b3202d'}" stroke="#f2c53a" stroke-width="1.4"/>` +
      `<path d="M-11 4q-3 -6 0 -12M11 4q3 -6 0 -12" stroke="#c8951a" stroke-width="1.6" fill="none" stroke-linecap="round"/>` +
      `<text y="3.4" text-anchor="middle" fill="#fff" ${font(vpTxt.length > 2 ? 7.2 : 9)}>${vpTxt}</text></g>` +
      `</g>`
    );
  };

  // ------------------------------------------------------------ standalone wrappers
  const SHADOW_DEF = `<filter id="bh-shadow" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="0" dy="1.6" stdDeviation="1.4" flood-color="#000" flood-opacity=".45"/></filter>`;
  /* Wraps any origin-centred drawing in its own <svg> (box = units shown each way from the origin). */
  Art.standalone = function (inner, box, w, h, cls) {
    const bw = box * 2;
    return `<svg class="tb-art ${cls || ''}" viewBox="${-box} ${-box} ${bw} ${bw}" width="${w || bw}" height="${h || w || bw}" aria-hidden="true"><defs>${SHADOW_DEF}</defs>${inner}</svg>`;
  };
  Art.awardSvg = function (kind, w) {
    w = w || 64;
    return `<svg class="tb-art tb-award-svg" viewBox="-34 -46 68 92" width="${w}" height="${f((w * 92) / 68)}" aria-hidden="true">${Art.award(kind)}</svg>`;
  };

  // ------------------------------------------------------------ card vignettes (viewBox 120 × 80)
  const V = {
    lin: (id, a, b) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`,
    ground: (y, c, amp, ph) => `<path d="M0 ${y}Q${30 + (ph || 0)} ${y - amp} 60 ${y}T120 ${y}V80H0Z" fill="${c}"/>`,
    sun: (x, y, r, c) => {
      let s = '';
      for (let i = 0; i < 12; i++) {
        const a = i * 30 * D;
        s += `<path d="M${f(x + Math.cos(a) * (r + 2))} ${f(y + Math.sin(a) * (r + 2))}L${f(x + Math.cos(a) * (r + 6))} ${f(y + Math.sin(a) * (r + 6))}" stroke="${c || '#ffd45a'}" stroke-width="1.6" stroke-linecap="round"/>`;
      }
      return s + `<circle cx="${x}" cy="${y}" r="${r}" fill="${c || '#ffd45a'}"/><circle cx="${x - r * 0.3}" cy="${y - r * 0.3}" r="${f(r * 0.45)}" fill="#fff6c9" opacity=".6"/>`;
    },
    cloud: (x, y, s, c) => `<g transform="translate(${x} ${y}) scale(${s})" fill="${c || '#ffffff'}" opacity=".93"><ellipse cx="0" cy="0" rx="10" ry="4.5"/><ellipse cx="4" cy="-3" rx="6" ry="5"/><ellipse cx="-5" cy="-1.5" rx="5" ry="4"/></g>`,
    house: (x, y, s, wall, roof) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-7" y="-9" width="14" height="10" fill="${wall || '#e8d2a8'}" stroke="#3a2a1a" stroke-width=".8"/><path d="M-9.5 -8.5L0 -17L9.5 -8.5Z" fill="${roof || '#b8432f'}" stroke="#3a2a1a" stroke-width=".8" stroke-linejoin="round"/><rect x="-2" y="-5" width="4" height="6" fill="#4a3220"/><rect x="3" y="-7" width="2.6" height="2.6" fill="#ffe08a"/></g>`,
    person: (x, y, s, col, opt) => {
      opt = opt || {};
      const head = opt.head || '#f0c8a0';
      let p = `<g transform="translate(${x} ${y}) scale(${opt.flip ? -s : s} ${s})">`;
      p += `<path d="M-2.4 0V-5M2.4 0V-5" stroke="#3a2a1a" stroke-width="1.8" stroke-linecap="round"/>`;
      p += `<path d="M-4.4 -4L-3.6 -13Q0 -15 3.6 -13L4.4 -4Z" fill="${col}" stroke="#2a2018" stroke-width=".8" stroke-linejoin="round"/>`;
      if (opt.arm) p += `<path d="M3 -12L${opt.arm[0]} ${opt.arm[1]}" stroke="${col}" stroke-width="2.4" stroke-linecap="round"/><circle cx="${opt.arm[0]}" cy="${opt.arm[1]}" r="1.3" fill="${head}"/>`;
      p += `<circle cy="-17" r="3.4" fill="${head}" stroke="#2a2018" stroke-width=".8"/>`;
      if (opt.hat) p += `<path d="M-4 -18.5Q0 -24 4 -18.5Z" fill="${opt.hat}" stroke="#2a2018" stroke-width=".6"/>`;
      return p + `</g>`;
    },
    tree: (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-1.2" y="-6" width="2.4" height="7" fill="#6b4a26"/><circle cy="-11" r="7" fill="#3f8f45"/><circle cx="2.5" cy="-9" r="4.5" fill="#2f7330" opacity=".6"/><circle cx="-2.5" cy="-14" r="2.6" fill="#7cc35a" opacity=".6"/></g>`,
    pine: (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-1" y="-3" width="2" height="4" fill="#5b3d22"/><path d="M0 -18L6 -3H-6Z" fill="#2f8a4c"/><path d="M0 -18L6 -3H0Z" fill="#1f6a38"/></g>`,
    speed: (x, y, n) => {
      let s = '';
      for (let i = 0; i < n; i++) s += `<path d="M${x - i * 3} ${y + i * 5}h-${12 - i * 2}" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" opacity=".85"/>`;
      return s;
    },
    res: (id, x, y, s) => BA.iconInline(id, f(x - s / 2), f(y - s / 2), s),
  };
  function vignette(w, h, defs, body, label) {
    return `<svg class="tb-art tb-vignette" viewBox="0 0 120 80" width="${w || 120}" height="${h || 80}" preserveAspectRatio="xMidYMid slice"${label ? ` role="img" aria-label="${label}"` : ' aria-hidden="true"'}><defs>${defs}${SHADOW_DEF}</defs>${body}</svg>`;
  }
  function scene(skyA, skyB, body) {
    const id = uid('sky');
    return { defs: V.lin(id, skyA, skyB), body: `<rect width="120" height="80" fill="url(#${id})"/>` + body };
  }

  const EVENTS = {
    beautiful_day: () => scene('#7cc8ee', '#d9f1fb',
      V.sun(96, 18, 8) + V.cloud(30, 16, 1.1) + V.cloud(62, 26, 0.7) +
      V.ground(54, '#9fd36a', 10) + V.ground(64, '#7fbf4f', 8, 20) +
      V.house(40, 60, 1.1) + V.tree(22, 62, 0.9) + V.tree(84, 66, 1.1) +
      `<g fill="#ffffff"><circle cx="58" cy="70" r="1.2"/><circle cx="66" cy="74" r="1.2"/><circle cx="102" cy="72" r="1.2"/></g><g fill="#ffd45a"><circle cx="62" cy="68" r="1.2"/><circle cx="96" cy="76" r="1.2"/><circle cx="14" cy="74" r="1.2"/></g>`),
    calm_seas: () => scene('#f6d7a8', '#cfeaf2',
      V.sun(88, 36, 9, '#ffcf6a') + `<rect y="44" width="120" height="36" fill="#4aa2b7"/>` +
      `<path d="M10 54h18M40 62h26M76 56h20M18 70h30M70 72h34" stroke="#bfe8f0" stroke-width="1.2" stroke-linecap="round"/>` +
      `<path d="M80 46h16" stroke="#ffe7a8" stroke-width="2" stroke-linecap="round" opacity=".8"/>` +
      `<path d="M0 44h22l6 -4h-28Z" fill="#8a5a2e"/><path d="M4 44v8M12 44v8M20 44v8" stroke="#5a3a1a" stroke-width="1.6"/>` +
      `<g transform="translate(52 58)"><path d="M-12 0h24l-4 5h-16Z" fill="#8a4a24" stroke="#3a1a0a" stroke-width=".8"/><path d="M0 0V-20" stroke="#3a1a0a" stroke-width="1.2"/><path d="M1 -19q9 6 8 18H1Z" fill="#f6eedb" stroke="#3a1a0a" stroke-width=".7"/><path d="M-1 -16q-7 6 -6 15h6Z" fill="#f6eedb" stroke="#3a1a0a" stroke-width=".7"/></g>` +
      `<path d="M30 20q3 -3 6 0q3 -3 6 0M44 14q2 -2 4 0q2 -2 4 0" stroke="#3a4a52" stroke-width="1.1" fill="none"/>`),
    conflict: () => scene('#e7956e', '#f6d6a6',
      V.ground(62, '#a88a55', 4) +
      V.person(30, 68, 1.6, '#2f80ed', { arm: [8, -18] }) + V.person(90, 68, 1.6, '#d2334c', { arm: [8, -18], flip: true }) +
      `<g transform="translate(60 34)"><path d="M-14 -14L14 14M14 -14L-14 14" stroke="#3a3f46" stroke-width="4" stroke-linecap="round"/><path d="M-14 -14L14 14M14 -14L-14 14" stroke="#e5ebef" stroke-width="2" stroke-linecap="round"/><path d="M-9 9l-4 4M9 9l4 4" stroke="#7a4a24" stroke-width="3" stroke-linecap="round"/></g>` +
      `<path d="M52 12l3 5l-4 1l4 6" stroke="#b3202d" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M68 12l-3 5l4 1l-4 6" stroke="#b3202d" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`),
    earthquake: () => scene('#c9b49a', '#efe2c8',
      V.ground(50, '#b08a5a', 6) +
      `<path d="M0 66L120 58" stroke="#c9a46a" stroke-width="10"/><path d="M0 66L120 58" stroke="#e5cc94" stroke-width="5" stroke-dasharray="5 4"/>` +
      `<path d="M58 50L54 58L62 62L56 70L60 80H66L62 70L68 62L60 58L64 50Z" fill="#3a2414"/>` +
      `<g transform="rotate(-9 30 50)">${V.house(30, 50, 1.1)}</g><g transform="rotate(7 92 48)">${V.house(92, 48, 1, '#e3cfa6', '#9a4a2a')}</g>` +
      `<g fill="#d9c7a8" opacity=".85"><circle cx="50" cy="52" r="3.5"/><circle cx="72" cy="50" r="4"/><circle cx="66" cy="44" r="2.6"/><circle cx="46" cy="46" r="2.2"/></g>` +
      `<path d="M14 24l4 -3M20 30l5 -2M100 22l-4 -3M96 30l-5 -2" stroke="#5a4426" stroke-width="1.4" stroke-linecap="round"/>`),
    epidemic: () => scene('#9fb59a', '#d9e2c8',
      V.ground(58, '#8aa36a', 6) + V.house(34, 58, 1.2, '#d8ccb0', '#7a5a4a') + V.house(70, 56, 1, '#d0c4a8', '#6a4a3a') + V.house(96, 60, 0.9, '#d8ccb0', '#7a5a4a') +
      `<g fill="none" stroke="#6fae4a" stroke-width="2" stroke-linecap="round" opacity=".7"><path d="M18 34q6 -6 12 0t12 0"/><path d="M52 26q6 -6 12 0t12 0"/><path d="M78 38q6 -6 12 0t12 0"/></g>` +
      `<g transform="translate(60 70)"><path d="M-4 -12h8v3c4 2 6 5 6 9c0 5 -4 8 -10 8s-10 -3 -10 -8c0 -4 2 -7 6 -9Z" fill="#c4e6c4" stroke="#2e5a2e" stroke-width="1"/><path d="M-8 2c0 3 3 5 8 5s8 -2 8 -5Z" fill="#7fbf6a"/><rect x="-5" y="-15" width="10" height="3.5" rx="1" fill="#8a5a2e" stroke="#3a2210" stroke-width=".8"/><path d="M-2 -2h4M0 -4v4" stroke="#b3202d" stroke-width="1.6"/></g>`),
    good_neighbors: () => scene('#8fd3f4', '#e2f4fb',
      V.sun(104, 14, 6) + V.ground(56, '#9fd36a', 6) + V.house(30, 62, 1.5, '#e8d2a8', '#2f80ed') + V.house(90, 62, 1.5, '#e8d2a8', '#d2334c') +
      `<path d="M46 66h28M46 61h28" stroke="#8b6b3e" stroke-width="1.4"/><path d="M48 58v10M56 58v10M64 58v10M72 58v10" stroke="#6f5330" stroke-width="1.8" stroke-linecap="round"/>` +
      `<path d="M60 44c-3 -6 -12 -4 -10 2c1 4 6 7 10 10c4 -3 9 -6 10 -10c2 -6 -7 -8 -10 -2Z" fill="#e0475e" stroke="#7c1326" stroke-width="1"/>`),
    helpful_neighbor: () => scene('#9fd8f2', '#e6f5fb',
      V.cloud(90, 16, 1) + V.ground(58, '#a6d46a', 5) + V.house(14, 58, 1.1) +
      `<path d="M58 70V56M66 70V56M54 60h16M54 66h16" stroke="#8b6b3e" stroke-width="1.6"/>` +
      V.person(44, 74, 1.7, '#e3a33a', { arm: [10, -11] }) + V.person(80, 74, 1.7, '#3f8f86', { arm: [10, -11], flip: true }) +
      `<g transform="translate(62 50)"><path d="M-7 -2h14l-2 8h-10Z" fill="#b9874a" stroke="#4a2e14" stroke-width=".9"/><path d="M-5 -2q5 -8 10 0" stroke="#4a2e14" stroke-width="1" fill="none"/>${V.res('wheat', -2, -5, 7)}${V.res('brick', 3, -3, 6)}</g>`),
    new_year: () => scene('#14204a', '#3a3f7a',
      `<circle cx="18" cy="16" r="6" fill="#f6f0d6"/><circle cx="20.5" cy="14.5" r="5" fill="#1a2552"/>` +
      [[46, 22, '#ffd45a'], [80, 16, '#e0475e'], [100, 34, '#7fd3dc']].map(([x, y, c]) => {
        let s = '';
        for (let i = 0; i < 12; i++) {
          const a = i * 30 * D;
          s += `<path d="M${f(x + Math.cos(a) * 3)} ${f(y + Math.sin(a) * 3)}L${f(x + Math.cos(a) * 10)} ${f(y + Math.sin(a) * 10)}" stroke="${c}" stroke-width="1.4" stroke-linecap="round"/>`;
        }
        return s + `<circle cx="${x}" cy="${y}" r="1.6" fill="#fff"/>`;
      }).join('') +
      `<path d="M0 64l8 -6l6 4l8 -10l8 8l6 -4l10 8l8 -10l8 6l10 -6l8 8l10 -8l8 6l10 -4l12 6V80H0Z" fill="#0b1230"/>` +
      `<g fill="#ffe08a"><rect x="20" y="62" width="2" height="2"/><rect x="46" y="64" width="2" height="2"/><rect x="72" y="62" width="2" height="2"/><rect x="98" y="66" width="2" height="2"/></g>` +
      `<g fill="#fff"><circle cx="34" cy="8" r=".8"/><circle cx="64" cy="6" r=".8"/><circle cx="110" cy="10" r=".8"/><circle cx="8" cy="34" r=".7"/></g>`),
    plentiful_year: () => scene('#9fd8f2', '#f3ecc8',
      V.sun(18, 16, 7) + V.ground(48, '#e8c245', 4) + V.ground(58, '#d8a92c', 5, 10) +
      `<g transform="translate(64 62)"><path d="M-22 -10h40l-4 12h-32Z" fill="#9a6a38" stroke="#3a2210" stroke-width="1"/><path d="M-22 -4h40" stroke="#6b4423" stroke-width=".8"/><circle cx="-12" cy="4" r="5.4" fill="#d9b277" stroke="#2f2110" stroke-width="1.2"/><circle cx="10" cy="4" r="5.4" fill="#d9b277" stroke="#2f2110" stroke-width="1.2"/><path d="M18 -6l12 -4" stroke="#3a2210" stroke-width="2" stroke-linecap="round"/></g>` +
      V.res('wheat', 50, 42, 13) + V.res('wool', 62, 44, 12) + V.res('wood', 74, 43, 13) + V.res('ore', 58, 36, 11) + V.res('brick', 70, 35, 11) +
      `<path d="M98 60v-12M102 60v-14M106 60v-11" stroke="#a87a14" stroke-width="1.4"/><g fill="#f0c53b"><ellipse cx="98" cy="47" rx="1.6" ry="3"/><ellipse cx="102" cy="45" rx="1.6" ry="3"/><ellipse cx="106" cy="48" rx="1.6" ry="3"/></g>`),
    robber_attacks: () => scene('#1d2440', '#4a4a6e',
      `<circle cx="96" cy="18" r="9" fill="#f3ead0"/><text x="96" y="22.5" text-anchor="middle" fill="#4a4a6e" ${font(12)}>7</text>` +
      V.ground(62, '#2a2f3a', 4) + V.house(22, 64, 1.2, '#6a6070', '#3a3040') +
      `<g transform="translate(62 46) scale(1.9)">${BA.robber()}</g>` +
      `<g transform="translate(80 60)"><path d="M-6 6c-2 -6 0 -12 6 -13c6 1 8 7 6 13Z" fill="#8a6a3a" stroke="#2a1a0a" stroke-width="1"/><path d="M-2 -7l2 -3l2 3" stroke="#2a1a0a" stroke-width="1" fill="none"/></g>`),
    robber_flees: () => scene('#f3d9a0', '#f8efd6',
      V.ground(60, '#d8bf86', 4) +
      `<g transform="translate(70 48) rotate(14) scale(1.7)">${BA.robber()}</g>` +
      `<path d="M78 66l6 -6M66 68l-4 6" stroke="#23262b" stroke-width="3" stroke-linecap="round"/>` +
      V.speed(54, 36, 4) +
      `<g fill="#e6d4a8" opacity=".9"><circle cx="38" cy="66" r="5"/><circle cx="28" cy="62" r="3.6"/><circle cx="20" cy="68" r="2.8"/></g>` +
      `<path d="M100 20v-8M100 14l-3 -3M100 16l3 -2" stroke="#6b5334" stroke-width="1.6" stroke-linecap="round"/>`),
    tournament: () => scene('#8fd3f4', '#e2f4fb',
      V.ground(56, '#8cc655', 3) +
      [[26, '#d2334c'], [60, '#2f80ed'], [94, '#e3a33a']].map(([x, c]) =>
        `<path d="M${x - 13} 60L${x} 34L${x + 13} 60Z" fill="#f6eedb" stroke="#3a2a1a" stroke-width=".9"/><path d="M${x - 6.5} 60L${x} 34L${x + 6.5} 60Z" fill="${c}"/><path d="M${x} 34V24" stroke="#3a2a1a" stroke-width="1"/><path d="M${x} 24l8 3l-8 3Z" fill="${c}"/>`).join('') +
      `<path d="M10 74L110 66" stroke="#8b6b3e" stroke-width="2.4"/><path d="M14 70v6M40 68v6M66 66v6M92 64v6" stroke="#6f5330" stroke-width="1.8"/>`),
    trade_advantage: () => scene('#f6e3b8', '#fbf3dc',
      `<rect x="10" y="50" width="100" height="30" fill="#c9a46a"/><path d="M6 22h108l-6 10H12Z" fill="#d2334c"/><path d="M24 22l-4 10M44 22l-2 10M64 22v10M84 22l2 10M104 22l4 10" stroke="#f6eedb" stroke-width="4"/><path d="M14 32V50M106 32V50" stroke="#6b4423" stroke-width="2.4"/>` +
      `<g transform="translate(60 46)"><path d="M0 -16V6M-8 6h16" stroke="#5a3a1a" stroke-width="2" stroke-linecap="round"/><path d="M-20 -12H20" stroke="#5a3a1a" stroke-width="1.8" stroke-linecap="round"/>` +
      `<path d="M-20 -12l-6 10h12Z" fill="none" stroke="#5a3a1a" stroke-width=".8"/><path d="M20 -12l-6 10h12Z" fill="none" stroke="#5a3a1a" stroke-width=".8"/><path d="M-27 -2h14q-1 4 -7 4t-7 -4ZM13 -2h14q-1 4 -7 4t-7 -4Z" fill="#8a5a2e"/></g>` +
      V.res('wool', 40, 39, 10) + coinFace(80, 40, 4.6, '', 'gold') + coinFace(84, 37, 4.2, '', 'gold') +
      `<path d="M50 70h20M64 66l6 4l-6 4M70 76" stroke="#2f6b3a" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`),
  };

  const DEV = {
    capture: () => scene('#bfe0c0', '#eef6e6',
      V.pine(14, 60, 1.6) + V.pine(104, 58, 1.3) + V.ground(60, '#7fb04f', 4) +
      `<g transform="translate(40 66) scale(1.2)">${sil([{ e: [0, -10, 5, 8, 0] }, { e: [0, -21, 3.6, 3.6, 0] }, { l: [-2.5, -3, -3, 3, 3] }, { l: [2.5, -3, 3, 3, 3] }], '#5563de', '#1a1f50', 1)}<path d="M-3.6 -22.5h7.2" stroke="#1a1f50" stroke-width="1.6"/></g>` +
      `<path d="M46 52Q60 46 72 54" stroke="#a0763a" stroke-width="1.6" fill="none"/>` +
      `<g transform="translate(80 62) scale(1.15)">${barbarianBody('#9aa1a8', '#2b3035', 1.1)}</g>` +
      `<path d="M73 60h14" stroke="#a0763a" stroke-width="2.2"/>`),
    knighthood: () => scene('#d9c4ea', '#f3ecf8',
      `<rect y="58" width="120" height="22" fill="#8a5a8a"/><path d="M0 58h120" stroke="#f2c53a" stroke-width="1.4"/>` +
      `<path d="M14 6v44M106 6v44" stroke="#6a3a8a" stroke-width="6"/><path d="M8 6h18v20l-9 -5l-9 5ZM98 6h18v20l-9 -5l-9 5Z" fill="#7b3fa0" stroke="#3a1a50" stroke-width=".8"/>` +
      `<g transform="translate(46 70) scale(1.6)"><path d="M-4 0L-3 -6L4 -6L5 0Z" fill="#5563de" stroke="#1a1f50" stroke-width=".7"/><path d="M-4 -6L-3 -13Q1 -14 4 -12L3 -6Z" fill="#5563de" stroke="#1a1f50" stroke-width=".7"/><circle cx="1" cy="-16" r="3.2" fill="#f0c8a0" stroke="#2a2018" stroke-width=".7"/></g>` +
      V.person(80, 74, 1.9, '#b3202d', { arm: [-9, -17], hat: '#f2c53a', flip: true }) +
      `<path d="M66 41L50 46" stroke="#3a3f46" stroke-width="2.6" stroke-linecap="round"/><path d="M66 41L50 46" stroke="#e5ebef" stroke-width="1.2" stroke-linecap="round"/>`),
    swift_knight: () => scene('#f5c98a', '#fbeacb',
      V.ground(60, '#c9a46a', 3) + V.pine(100, 58, 1.2) + V.pine(110, 62, 0.9) +
      `<g transform="translate(58 66) scale(1.25)">${horseRider('#2f80ed', '#0a1c3a', 1)}</g>` +
      V.speed(34, 40, 4) + `<g fill="#e6d4a8" opacity=".9"><circle cx="34" cy="64" r="4"/><circle cx="26" cy="60" r="3"/></g>`),
    treason: () => scene('#3a3550', '#6a5a7a',
      `<circle cx="100" cy="16" r="7" fill="#e9e2cf" opacity=".9"/>` + V.ground(62, '#2e2a3a', 3) +
      `<g transform="translate(40 70) scale(2)"><path d="M-6 0Q-6 -12 0 -15Q6 -12 6 0Z" fill="#1e1a2a" stroke="#c9c2d9" stroke-width=".6"/><path d="M-3.6 -12Q0 -18 3.6 -12Q0 -10 -3.6 -12Z" fill="#1e1a2a" stroke="#c9c2d9" stroke-width=".6"/><circle cx="-1" cy="-12.6" r=".5" fill="#ffd45a"/><circle cx="1.4" cy="-12.6" r=".5" fill="#ffd45a"/></g>` +
      `<g transform="translate(84 68) scale(1.2)">${barbarianBody('#9aa1a8', '#2b3035', 1)}</g>` +
      `<g transform="translate(62 50)"><path d="M-5 4c-2 -4 0 -8 5 -8s7 4 5 8Z" fill="#a8743f" stroke="#3a2210" stroke-width=".9"/><path d="M-2 -4l2 -2l2 2" stroke="#3a2210" stroke-width=".9" fill="none"/>${coinFace(5, -6, 3.2, '', 'gold')}</g>`),
    knight: () => scene('#bfe3c0', '#eef7e6',
      V.ground(58, '#8cc655', 4) + V.tree(96, 62, 2.2) +
      `<g transform="translate(46 68) scale(1.3)">${horseRider('#d2334c', '#2a0a10', 1)}</g>` +
      `<g transform="translate(96 66) scale(.8)" opacity=".85">${barbarianBody('#9aa1a8', '#2b3035', 1)}</g>`),
    road_building: () => scene('#9fd8f2', '#e6f5fb',
      V.ground(50, '#9fd36a', 4) +
      `<path d="M-4 80L40 54Q60 44 124 46" stroke="#b5875a" stroke-width="16" fill="none"/><path d="M-4 80L40 54Q60 44 124 46" stroke="#d9b98a" stroke-width="10" fill="none" stroke-dasharray="6 3"/>` +
      `<g transform="translate(86 64)"><path d="M-12 -4h20l-2 8h-16Z" fill="#8a5a2e" stroke="#3a2210" stroke-width=".9"/><circle cx="-8" cy="6" r="3.4" fill="#5a3a1a"/><path d="M8 -2l10 -6" stroke="#3a2210" stroke-width="1.6" stroke-linecap="round"/></g>` +
      V.res('brick', 78, 56, 10) + V.res('wood', 88, 56, 10) +
      V.person(30, 64, 1.5, '#e3a33a', { arm: [8, -6], hat: '#8a5a2e' }) + `<path d="M42 54l-4 10" stroke="#6b4423" stroke-width="1.4"/><path d="M36 62l4 3l-2 3l-4 -2Z" fill="#8d96a0"/>`),
    swift_journey: () => scene('#a8d8a0', '#e6f2d6',
      V.pine(10, 50, 1.6) + V.pine(26, 46, 1.3) + V.pine(98, 48, 1.5) + V.pine(112, 52, 1.3) +
      V.ground(56, '#6aa63e', 3) + `<path d="M0 70Q60 60 120 66" stroke="#c9a46a" stroke-width="10" fill="none"/>` +
      `<g transform="translate(64 58) scale(1.5)">${Art.wagon(BA.COLORS.azure)}</g>` + V.speed(40, 46, 4)),
  };
  const VP_ART = [
    // stained-glass window (glassblowing)
    () => scene('#3a2a4a', '#5a4a6a',
      `<rect x="34" y="6" width="52" height="74" fill="#5a4a3a"/><path d="M40 80V30a20 20 0 0 1 40 0V80Z" fill="#2a1a10"/>` +
      `<path d="M43 80V31a17 17 0 0 1 34 0V80Z" fill="#f2c53a"/>` +
      `<g opacity=".95"><path d="M43 46h34M43 62h34M60 14V80M51 16L43 31M69 16L77 31" stroke="#3a2a18" stroke-width="1.6"/>` +
      `<path d="M44 33h15v12h-15Z" fill="#e0475e"/><path d="M61 33h15v12h-15Z" fill="#2f80ed"/><path d="M44 47h15v14h-15Z" fill="#3f9150"/><path d="M61 47h15v14h-15Z" fill="#e3a33a"/><path d="M44 63h15v16h-15Z" fill="#7fd3dc"/><path d="M61 63h15v16h-15Z" fill="#7b3fa0"/></g>` +
      `<path d="M40 80V30a20 20 0 0 1 40 0V80" fill="none" stroke="#3a2a18" stroke-width="2.4"/>`),
    // a marble column and a block being cut (stonecutting)
    () => scene('#cfe6f2', '#f1f6f8',
      `<rect x="0" y="62" width="120" height="18" fill="#c4c0b5"/><path d="M0 62h120" stroke="#9a968c" stroke-width="1"/>` +
      `<rect x="30" y="56" width="30" height="7" fill="#e9e6de" stroke="#6d6a62" stroke-width="1"/><rect x="32" y="14" width="26" height="6" fill="#e9e6de" stroke="#6d6a62" stroke-width="1"/>` +
      `<rect x="35" y="20" width="20" height="36" fill="#fbfaf6" stroke="#6d6a62" stroke-width="1"/><path d="M40 20V56M45 20V56M50 20V56" stroke="#c4c0b5" stroke-width="1.2"/>` +
      `<path d="M30 14h30l-4 -5h-22Z" fill="#e9e6de" stroke="#6d6a62" stroke-width="1"/>` +
      `<g transform="translate(86 50)"><path d="M-14 12V-2L-6 -8H14V6L6 12Z" fill="#f6f4ee" stroke="#6d6a62" stroke-width="1"/><path d="M-14 -2H6L14 -8M6 -2V12" fill="none" stroke="#6d6a62" stroke-width="1"/><path d="M-10 4q4 -2 8 2M0 -6q4 1 8 -1" stroke="#b5b1a6" stroke-width=".7" fill="none"/></g>` +
      `<g transform="translate(98 30) rotate(35)"><path d="M0 0v14" stroke="#7d8894" stroke-width="2.4" stroke-linecap="round"/><path d="M-1.6 14h3.2l-1.6 4Z" fill="#aab4bf"/></g>` +
      `<g fill="#e9e6de"><circle cx="72" cy="64" r="1.4"/><circle cx="78" cy="66" r="1"/><circle cx="100" cy="65" r="1.2"/></g>`),
    // the toolmaker's bench (toolmaking)
    () => scene('#e8d2a8', '#f6ead0',
      `<rect y="50" width="120" height="30" fill="#8a5a2e"/><path d="M0 50h120" stroke="#5a3a1a" stroke-width="2"/>` +
      `<g transform="translate(36 30) scale(1.6)">${COM.tools}</g>` +
      `<g transform="translate(76 44)"><path d="M-8 6h16l-2 -6h-12Z" fill="#3a3f46"/><path d="M-12 0h24v-4h-24Z" fill="#5a6068"/></g>` +
      `<circle cx="96" cy="20" r="8" fill="#ff9b2e" opacity=".5"/><circle cx="96" cy="20" r="4" fill="#ffe08a"/>`),
  ];

  /* Illustrations for the event cards and the new development cards: complete <svg> elements (viewBox
   * 0 0 120 80, scaled to w × h with "slice" so they can fill any card window). */
  Art.EVENT_IDS = Object.keys(EVENTS);
  Art.eventArt = function (eventId, w, h) {
    const mk = EVENTS[eventId] || EVENTS.beautiful_day;
    const sc = mk();
    return vignette(w, h, sc.defs, sc.body);
  };
  Art.DEV_IDS = Object.keys(DEV).concat(['victory_point']);
  // variant (victory_point only): 0 stained glass, 1 marble statue, 2 tools
  Art.devArt = function (cardId, w, h, variant) {
    const mk = cardId === 'victory_point' ? VP_ART[(variant || 0) % VP_ART.length] : DEV[cardId] || DEV.knight;
    const sc = mk();
    return vignette(w, h, sc.defs, sc.body);
  };

  // ------------------------------------------------------------ wagon board
  function die(x, y, s, n, face, pip) {
    const P = { 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[n];
    let d = `<rect x="${f(x - s / 2)}" y="${f(y - s / 2)}" width="${s}" height="${s}" rx="${f(s * 0.2)}" fill="${face}" stroke="#5a1a10" stroke-width="1"/>`;
    for (const [px, py] of P) d += `<circle cx="${f(x + px * s * 0.27)}" cy="${f(y + py * s * 0.27)}" r="${f(s * 0.09)}" fill="${pip}"/>`;
    return d;
  }
  const UPG = [
    [['wood', 1], ['wool', 1], ['ore', 1]],
    [['wood', 1], ['wool', 1], ['ore', 1]],
    [['wood', 2], ['wool', 1], ['ore', 1]],
    [['wood', 2], ['wool', 1], ['ore', 1]],
  ];
  const MP = [4, 5, 6, 7, 7];
  const DRIVE = [0, 6, 5, 4, 3];
  /* The wagon board: a wide panel (viewBox 0 0 560 280). level 1..5 places the cube; opts.cargo
   * ('sand'|'marble'|'glass'|'tools') shows the goods on board; opts.width sets the pixel width. */
  Art.wagonBoard = function (level, opts) {
    opts = opts || {};
    const lv = Math.max(1, Math.min(5, level || 1));
    const W = 560, HH = 280;
    const x0 = 112, cw = 80;
    const cx = (i) => x0 + i * cw + cw / 2;
    const rows = [[46, 34], [82, 42], [126, 36], [164, 0]]; // [top, height]
    const pink = '#e8b6c4', cream = '#f4e2b4';
    const label = `Wagon board, level ${lv}: ${MP[lv - 1]} movement points, ` + (DRIVE[lv - 1] ? `drives off a barbarian on ${DRIVE[lv - 1]}${DRIVE[lv - 1] < 6 ? '–6' : ''}` : 'cannot drive off barbarians') + `, each delivery pays ${lv} gold`;
    let s = `<svg class="tb-art tb-wagonboard" viewBox="0 0 ${W} ${HH}" width="${opts.width || W}" height="${f(((opts.width || W) * HH) / W)}" role="img" aria-label="${label}">`;
    // wheels behind the bed
    const wheel = (x) => {
      let w = `<circle cx="${x}" cy="232" r="33" fill="#7a4a22" stroke="#3a2210" stroke-width="3"/><circle cx="${x}" cy="232" r="26" fill="#f0dcb0" opacity=".25"/>`;
      for (let i = 0; i < 12; i++) {
        const a = i * 30 * D;
        w += `<path d="M${f(x + Math.cos(a) * 6)} ${f(232 + Math.sin(a) * 6)}L${f(x + Math.cos(a) * 28)} ${f(232 + Math.sin(a) * 28)}" stroke="#a8733d" stroke-width="3"/>`;
      }
      return w + `<circle cx="${x}" cy="232" r="29" fill="none" stroke="#a8733d" stroke-width="4"/><circle cx="${x}" cy="232" r="7" fill="#5a3a1a" stroke="#3a2210" stroke-width="2"/>`;
    };
    // body
    s += `<path d="M28 40Q280 14 532 40V206H28Z" fill="#7a4a22" stroke="#3a2210" stroke-width="3" stroke-linejoin="round"/>`;
    // legend column + 5 columns of canvas
    const cell = (x, y, w, h, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${fill}" stroke="#8a5a3a" stroke-width="1"/><path d="M${x + 5} ${y + 3}h${w - 10}" stroke="#ffffff" stroke-width="1" stroke-dasharray="1 5" opacity=".6"/>`;
    for (let r = 0; r < 3; r++) s += cell(38, rows[r][0], 68, rows[r][1], pink);
    for (let i = 0; i < 5; i++) for (let r = 0; r < 3; r++) s += cell(x0 + i * cw + 4, rows[r][0], cw - 8, rows[r][1], (i + r) % 2 ? pink : cream);
    // the bed (commodity values sit on it)
    s += `<rect x="24" y="166" width="514" height="42" rx="4" fill="#9a6a38" stroke="#3a2210" stroke-width="2.4"/><path d="M28 180H534M28 194H534" stroke="#6b4423" stroke-width="1.2"/>`;
    s += wheel(150) + wheel(430);
    // roof board
    s += `<path d="M18 40Q280 10 542 40L540 48Q280 20 20 48Z" fill="#a8733d" stroke="#3a2210" stroke-width="2" stroke-linejoin="round"/>`;
    // posts
    for (let i = 0; i <= 5; i++) s += `<rect x="${x0 + i * cw - 3}" y="40" width="6" height="128" fill="#8a5a2e" stroke="#3a2210" stroke-width="1"/>`;
    s += `<rect x="31" y="42" width="6" height="126" fill="#8a5a2e" stroke="#3a2210" stroke-width="1"/>`;
    // the current column, highlighted
    s += `<rect x="${x0 + (lv - 1) * cw + 2}" y="42" width="${cw - 4}" height="164" rx="6" fill="#ffd45a" opacity=".22"/><rect x="${x0 + (lv - 1) * cw + 2}" y="42" width="${cw - 4}" height="164" rx="6" fill="none" stroke="#ffd45a" stroke-width="3"/>`;
    // legend icons (upgrade / move / drive off / deliver)
    const lx = 72;
    s += `<g transform="translate(${lx - 8} 64) scale(.8)">${Art.tradeWagon(0).replace('filter="url(#bh-shadow)"', '')}</g><path d="M${lx + 16} 72V54M${lx + 11} 59l5 -5l5 5" stroke="#2b2118" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    s += `<g transform="translate(${lx - 10} 103) scale(.8)">${Art.tradeWagon(0).replace('filter="url(#bh-shadow)"', '')}</g><path d="M${lx + 8} 112H${lx + 26}M${lx + 21} 107l5 5l-5 5" stroke="#2b2118" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    s += `<g transform="translate(${lx - 8} 145) scale(.75)">${barbarianBody('#9aa1a8', '#2b3035', 1.2)}</g><path d="M${lx + 6} 150Q${lx + 18} 150 ${lx + 22} 134M${lx + 16} 137l6 -4l2 7" stroke="#2b2118" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    // cargo slot
    s += `<rect x="${lx - 22}" y="171" width="34" height="34" rx="5" fill="#f4e2b4" stroke="#3a2210" stroke-width="1.4"${opts.cargo ? '' : ' stroke-dasharray="3 3"'}/>`;
    if (opts.cargo) s += `<g transform="translate(${lx - 5} 188) scale(1.05)">${Art.commodity(opts.cargo)}</g>`;
    else s += `<g transform="translate(${lx - 15} 178) scale(.85)" opacity=".45">${COM.marble}</g>`;
    s += `<path d="M${lx + 16} 188h12M${lx + 23} 183l5 5l-5 5" stroke="#f4e2b4" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    // columns
    for (let i = 0; i < 5; i++) {
      const x = cx(i);
      // level slot (with the cube)
      s += `<rect x="${x - 13}" y="50" width="26" height="26" rx="2" fill="#fbf6ea" stroke="#5a3a1a" stroke-width="2"/><rect x="${x - 10}" y="53" width="20" height="20" fill="none" stroke="#d9c49a" stroke-width="1"/>`;
      if (i === lv - 1) {
        s += `<g transform="translate(${x} 63)"><path d="M0 -10L9 -5V6L0 11L-9 6V-5Z" fill="#1c1d20"/><path d="M0 -10L9 -5L0 0L-9 -5Z" fill="#4a4d55"/><path d="M0 0L9 -5V6L0 11Z" fill="#2c2e33"/><path d="M0 -10L9 -5V6L0 11L-9 6V-5ZM0 0V11M0 0L9 -5M0 0L-9 -5" fill="none" stroke="#000" stroke-width=".8"/></g>`;
      }
      // movement points
      s += `<text x="${x}" y="115" text-anchor="middle" fill="#2b2118" ${font(34)}>${MP[i]}</text>`;
      // drive-off range
      const dv = DRIVE[i];
      if (dv === 6) s += die(x, 144, 20, 6, '#d8342c', '#ffe08a');
      else if (dv) s += die(x - 18, 144, 18, dv, '#f5c542', '#b3202d') + `<path d="M${x - 7} 144h12M${x + 1} 140l4 4l-4 4" stroke="#2b2118" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` + die(x + 17, 144, 18, 6, '#d8342c', '#ffe08a');
      // commodity value
      s += coinFace(x, 187, 15, i + 1, 'gold');
      // upgrade cost to the next column, on the post
      if (i < 4) {
        const px = x0 + (i + 1) * cw;
        s += `<rect x="${px - 13}" y="43" width="26" height="66" rx="12" fill="#d9bf8a" stroke="#6b4a26" stroke-width="1.5"/>`;
        UPG[i].forEach(([res, n], j) => {
          s += BA.iconInline(res, px - 10, 46 + j * 20, 20);
          if (n > 1) s += `<g transform="translate(${px + 11} ${49 + j * 20})"><circle r="5.4" fill="#2b2118"/><text y="2.8" text-anchor="middle" fill="#fff" ${font(8)}>${n}</text></g>`;
        });
      }
    }
    // full-upgrade bonus: a laurel and 1 VP
    const bx = cx(4) + 28, by = 40;
    s += `<g transform="translate(${bx} ${by})"><circle r="15" fill="#b3202d" stroke="#f2c53a" stroke-width="2"/>`;
    for (const sg of [-1, 1]) {
      s += `<path d="M${sg * 8} 10Q${sg * 15} 2 ${sg * 11} -10" stroke="#f2c53a" stroke-width="1.4" fill="none"/>`;
      for (let k = 0; k < 4; k++) s += `<ellipse cx="${f(sg * (10.5 + (k < 2 ? 2 : 1)))}" cy="${f(7 - k * 5)}" rx="1.4" ry="2.8" transform="rotate(${sg * 35} ${f(sg * (10.5 + (k < 2 ? 2 : 1)))} ${f(7 - k * 5)})" fill="#f2c53a"/>`;
    }
    s += `<text y="3" text-anchor="middle" fill="#fff" ${font(13)}>1</text><text y="10.5" text-anchor="middle" fill="#ffe08a" ${font(6.4, 700)}>VP</text></g>`;
    return s + `</svg>`;
  };

  // ------------------------------------------------------------ defs + icon sprite
  Art.extraDefs = function () {
    const grad = (id, a, b) => `<linearGradient id="${id}" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
    return (
      `<defs>` +
      grad('tb-g-meadow', '#a8d66c', '#86bd50') +
      grad('tb-g-swamp', '#94985a', '#6c7640') +
      grad('tb-g-quarry', '#d48250', '#b25c32') +
      grad('tb-g-forest', '#2f7c46', '#205e34') +
      `<linearGradient id="tb-g-shoal" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#9fe6e4"/><stop offset=".55" stop-color="#53c1d2"/><stop offset="1" stop-color="#2e9fbf"/></linearGradient>` +
      `<radialGradient id="tb-g-lake" cx=".42" cy=".38" r=".75"><stop offset="0" stop-color="#86d6e8"/><stop offset=".55" stop-color="#46a8cb"/><stop offset="1" stop-color="#2b80aa"/></radialGradient>` +
      `<clipPath id="tb-riverclip"><polygon points="${BA.hexPoints(R + 2.5)}"/></clipPath>` +
      `</defs>`
    );
  };
  // everything a board needs: BH + CL defs (hex clip, terrain gradients, shadow, sea) plus the ones above
  Art.defs = function () {
    return (CA ? CA.defs() : BA.defs()) + Art.extraDefs();
  };

  const ICONS = {
    fish: `<path d="M21 12C17 6 9 6 6 12C9 18 17 18 21 12Z" fill="currentColor"/><path d="M7 12L2 7.5V16.5Z" fill="currentColor"/><circle cx="17" cy="11" r="1.2" fill="#fff"/>`,
    boot: `<path d="M7 3h7l-.5 9c3 .5 6 1.5 7.3 4c.6 1.4 0 2.6 -1.4 2.6H5.8c-.9 0 -1.4 -.7 -1.2 -1.6Z" fill="currentColor"/>`,
    gold: COM ? `<ellipse cx="12" cy="16" rx="8" ry="3.6" fill="#8a5d06"/><ellipse cx="12" cy="14" rx="8" ry="3.6" fill="#f2c53a" stroke="#6e4c06" stroke-width="1"/><ellipse cx="12" cy="10" rx="8" ry="3.6" fill="#8a5d06"/><ellipse cx="12" cy="8" rx="8" ry="3.6" fill="#f6cd3c" stroke="#6e4c06" stroke-width="1"/><ellipse cx="12" cy="8" rx="4.6" ry="1.8" fill="none" stroke="#c8951a"/>` : '',
    bridge: `<path d="M2 18V12Q12 3 22 12V18H17Q16.5 11 12 11Q7.5 11 7 18Z" fill="currentColor"/>`,
    wagon: `<path d="M3 13V8C3 4 7 2.5 12 2.5S21 4 21 8V13Z" fill="currentColor"/><rect x="2" y="13" width="20" height="3" rx="1" fill="currentColor"/><circle cx="7" cy="19" r="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17" cy="19" r="3" fill="none" stroke="currentColor" stroke-width="2"/>`,
    train: `<rect x="3" y="6" width="15" height="12" rx="2" fill="currentColor"/><path d="M18 9.5L23 12L18 14.5Z" fill="currentColor"/><rect x="4" y="3.5" width="4" height="2" fill="currentColor"/><rect x="12" y="3.5" width="4" height="2" fill="currentColor"/><rect x="4" y="18.5" width="4" height="2" fill="currentColor"/><rect x="12" y="18.5" width="4" height="2" fill="currentColor"/>`,
    barbarian: `<circle cx="12" cy="7" r="4.4" fill="currentColor"/><path d="M8 5Q4 5 4 1M16 5Q20 5 20 1" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/><path d="M4.5 21C4 14 7 11.5 12 11.5S20 14 19.5 21Z" fill="currentColor"/>`,
    horseknight: `<path d="M5 21L6.5 15L4 12.5Q4 9.5 8 9.5H13L16.5 4.5L20 5.5L18.5 10L20.5 13.5L18 14.5L16 12.5L15.5 16L17 21H14.5L13 16.5H9L8 21Z" fill="currentColor"/><circle cx="10" cy="4" r="2.2" fill="currentColor"/><path d="M12 7L15 1.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
    handshake: `<path d="M1.5 13L6 8.5L10 8L13.5 11.5" stroke="currentColor" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M22.5 13L18 8.5L13 8.5L9.5 12" stroke="currentColor" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity=".7"/><path d="M8 16l3 3M11 14l3 3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
    prisoner: `<circle cx="12" cy="8" r="4" fill="currentColor" opacity=".55"/><path d="M5 22C5 15 8 13 12 13S19 15 19 22Z" fill="currentColor" opacity=".55"/><path d="M5 2V22M12 2V22M19 2V22" stroke="currentColor" stroke-width="2"/>`,
    xmark: `<path d="M8 2h8l6 6v8l-6 6H8l-6 -6V8Z" fill="#b3202d"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>`,
    sand: COM.sand,
    marble: COM.marble,
    glass: COM.glass,
    tools: COM.tools,
  };
  Art.sprite = function () {
    let s = (CA ? CA.sprite() : BA.sprite()).replace('</svg>', '');
    for (const id in ICONS) s += `<symbol id="i-${id}" viewBox="0 0 24 24">${ICONS[id]}</symbol>`;
    return s + `</svg>`;
  };
  Art.iconInline = (id, x, y, size) => (ICONS[id] ? `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24">${ICONS[id]}</svg>` : CA ? CA.iconInline(id, x, y, size) : BA.iconInline(id, x, y, size));
})(typeof globalThis !== 'undefined' ? globalThis : window);
