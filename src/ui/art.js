/* Catan — original artwork, drawn in SVG.
 * Hexes are illustrated procedurally (each hex seeds its own little RNG so no two forests look alike). */
(function (root) {
  'use strict';
  const BH = (root.BH = root.BH || {});
  const Art = (BH.Art = {});

  const R = 60; // hex radius in board units
  Art.R = R;

  function rng(seed) {
    let s = (seed * 2654435761) >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), s | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const f = (n) => Math.round(n * 10) / 10;

  Art.hexPoints = function (r) {
    const pts = [];
    for (let k = 0; k < 6; k++) {
      const a = ((60 * k - 30) * Math.PI) / 180;
      pts.push(f(Math.cos(a) * r) + ',' + f(Math.sin(a) * r));
    }
    return pts.join(' ');
  };

  // keep the middle of each tile quiet so the number disc reads cleanly
  const clear = (x, y, r) => x * x + (y - 2) * (y - 2) < (r || 23) * (r || 23);
  const inHex = (x, y, m) => {
    const ax = Math.abs(x), ay = Math.abs(y), h = R - (m || 0);
    return ax < h * 0.866 && ay < h - ax * 0.577;
  };

  // ------------------------------------------------------------ tile motifs
  function conifer(x, y, h, tone) {
    const cols = [['#2f8a4c', '#1f6a38'], ['#297a43', '#1b5c30'], ['#34934f', '#237240']][tone];
    const w = h * 0.46;
    return (
      `<rect x="${f(x - 1.2)}" y="${f(y - 2)}" width="2.4" height="5" fill="#5b3d22"/>` +
      `<path d="M${f(x)} ${f(y - h)}L${f(x + w)} ${f(y - h * 0.28)}L${f(x - w)} ${f(y - h * 0.28)}Z" fill="${cols[0]}"/>` +
      `<path d="M${f(x)} ${f(y - h)}L${f(x + w)} ${f(y - h * 0.28)}L${f(x)} ${f(y - h * 0.28)}Z" fill="${cols[1]}"/>` +
      `<path d="M${f(x)} ${f(y - h * 0.66)}L${f(x + w * 1.25)} ${f(y)}L${f(x - w * 1.25)} ${f(y)}Z" fill="${cols[0]}"/>` +
      `<path d="M${f(x)} ${f(y - h * 0.66)}L${f(x + w * 1.25)} ${f(y)}L${f(x)} ${f(y)}Z" fill="${cols[1]}"/>`
    );
  }

  function forest(rand) {
    let s = `<rect x="-62" y="-62" width="124" height="124" fill="url(#bh-g-wood)"/>`;
    for (let i = 0; i < 7; i++) {
      const x = (rand() - 0.5) * 100, y = (rand() - 0.5) * 100;
      s += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(10 + rand() * 10)}" ry="${f(5 + rand() * 5)}" fill="#1c5b33" opacity=".45"/>`;
    }
    const trees = [];
    for (let gy = -50; gy <= 52; gy += 15) {
      for (let gx = -52; gx <= 52; gx += 14) {
        const x = gx + (rand() - 0.5) * 9 + ((gy / 15) % 2 ? 7 : 0);
        const y = gy + (rand() - 0.5) * 7;
        if (clear(x, y - 7, 24) || !inHex(x, y - 6, 2)) continue;
        if (rand() < 0.12) continue;
        trees.push([x, y, 15 + rand() * 7, Math.floor(rand() * 3)]);
      }
    }
    trees.sort((a, b) => a[1] - b[1]);
    for (const t of trees) s += conifer(t[0], t[1], t[2], t[3]);
    return s;
  }

  function hills(rand) {
    let s = `<rect x="-62" y="-62" width="124" height="124" fill="url(#bh-g-brick)"/>`;
    // the dig: stepped terraces
    const ring = (rx, ry, fill, dx, dy) => {
      let d = '';
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const k = 0.86 + rand() * 0.24;
        d += (i ? 'L' : 'M') + f(dx + Math.cos(a) * rx * k) + ' ' + f(dy + Math.sin(a) * ry * k);
      }
      return `<path d="${d}Z" fill="${fill}"/>`;
    };
    s += ring(44, 30, '#c97450', -4, -22);
    s += ring(33, 21, '#a9543a', -3, -21);
    s += ring(21, 12, '#8a3f2a', -2, -20);
    s += `<path d="M-30 -22q10 -5 22 -3" stroke="#e39a78" stroke-width="1.6" fill="none" opacity=".7"/>`;
    // drying racks of bricks
    const brick = (x, y) => `<rect x="${f(x)}" y="${f(y)}" width="11" height="5.5" rx="1" fill="#d98562" stroke="#6e2f1e" stroke-width=".9"/>`;
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 3 - row; i++) s += brick(8 + i * 11.6 + row * 5.8, 36 - row * 6);
    }
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 2 - row; i++) s += brick(-40 + i * 11.6 + row * 5.8, 30 - row * 6);
    }
    // kiln
    s += `<path d="M-46 14v-9a9 9 0 0 1 18 0v9z" fill="#7a3b27" stroke="#4d2216" stroke-width="1"/>` +
      `<path d="M-40 14v-5a3 3 0 0 1 6 0v5z" fill="#2a1410"/>` +
      `<path d="M-37 -6q-4 -6 1 -10q4 -4 0 -9" stroke="#f1d9c9" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".7"/>`;
    for (let i = 0; i < 9; i++) {
      const x = (rand() - 0.5) * 96, y = 4 + rand() * 46;
      if (!inHex(x, y, 6)) continue;
      s += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(0.9 + rand())}" fill="#7d3a26" opacity=".6"/>`;
    }
    return s;
  }

  function sheep(x, y, flip) {
    const k = flip ? -1 : 1;
    return (
      `<path d="M${f(x - 3 * k)} ${f(y + 3)}v4M${f(x + 3 * k)} ${f(y + 3)}v4" stroke="#3a332c" stroke-width="1.4" stroke-linecap="round"/>` +
      `<ellipse cx="${f(x)}" cy="${f(y)}" rx="7.2" ry="5" fill="#fbf8ee" stroke="#c9c2ad" stroke-width=".8"/>` +
      `<circle cx="${f(x - 3 * k)}" cy="${f(y - 3)}" r="2.6" fill="#fbf8ee"/><circle cx="${f(x + 1 * k)}" cy="${f(y - 4)}" r="2.8" fill="#fbf8ee"/>` +
      `<ellipse cx="${f(x + 7 * k)}" cy="${f(y - 2)}" rx="2.8" ry="2.4" fill="#3a332c"/>`
    );
  }

  function pasture(rand) {
    let s = `<rect x="-62" y="-62" width="124" height="124" fill="url(#bh-g-pasture)"/>`;
    s += `<path d="M-62 -18q30 -16 60 -4t64 -10v100h-124z" fill="#86c152" opacity=".8"/>`;
    s += `<path d="M-62 22q34 -14 62 -2t62 -8v60h-124z" fill="#79b548" opacity=".8"/>`;
    for (let i = 0; i < 26; i++) {
      const x = (rand() - 0.5) * 100, y = (rand() - 0.5) * 104;
      if (!inHex(x, y, 4)) continue;
      if (rand() < 0.4) s += `<circle cx="${f(x)}" cy="${f(y)}" r="1.2" fill="${rand() < 0.5 ? '#fff6c9' : '#ffffff'}"/>`;
      else s += `<path d="M${f(x)} ${f(y)}l-1.5 -4M${f(x)} ${f(y)}l1.5 -4M${f(x)} ${f(y)}v-5" stroke="#5a973a" stroke-width="1" stroke-linecap="round"/>`;
    }
    // fence
    s += `<path d="M-44 -30h34M-44 -25h34" stroke="#8b6b3e" stroke-width="1.6"/>`;
    for (let x = -42; x <= -12; x += 10) s += `<path d="M${x} -34v13" stroke="#6f5330" stroke-width="2.2" stroke-linecap="round"/>`;
    const spots = [[-26, 30], [24, -32], [34, 18], [-2, 41], [-36, 2]];
    spots.forEach((p, i) => {
      if (i === 4 && rand() < 0.5) return;
      s += sheep(p[0] + (rand() - 0.5) * 6, p[1] + (rand() - 0.5) * 5, rand() < 0.5);
    });
    return s;
  }

  function fields(rand) {
    let s = `<rect x="-62" y="-62" width="124" height="124" fill="url(#bh-g-farm)"/>`;
    const tones = ['#ecc94f', '#d9ac30', '#e3bb3f', '#cc9d27', '#efd062'];
    // a patchwork of strip fields, tilted
    s += `<g transform="rotate(${f(-18 + rand() * 10)})">`;
    let y = -80;
    let i = Math.floor(rand() * 5);
    while (y < 80) {
      const h = 17 + rand() * 9;
      s += `<rect x="-90" y="${f(y)}" width="180" height="${f(h)}" fill="${tones[i % tones.length]}"/>`;
      for (let l = 4; l < h - 1; l += 4.5) s += `<path d="M-90 ${f(y + l)}h180" stroke="#b98a1e" stroke-width=".7" opacity=".55"/>`;
      y += h;
      i++;
    }
    s += `</g>`;
    const stook = (x, y) =>
      `<path d="M${f(x - 6)} ${f(y + 7)}L${f(x - 2)} ${f(y - 7)}L${f(x + 2)} ${f(y - 7)}L${f(x + 6)} ${f(y + 7)}Z" fill="#f6dc7c" stroke="#8c6a17" stroke-width="1"/>` +
      `<path d="M${f(x - 4)} ${f(y - 1)}h8" stroke="#8c5a1a" stroke-width="1.6"/>` +
      `<path d="M${f(x - 3)} ${f(y - 7)}l-2 -4M${f(x)} ${f(y - 7)}v-5M${f(x + 3)} ${f(y - 7)}l2 -4" stroke="#c99a25" stroke-width="1.3" stroke-linecap="round"/>`;
    [[-30, -26], [30, -22], [-28, 30], [26, 32], [2, -42]].forEach((p) => {
      if (rand() < 0.2) return;
      s += stook(p[0] + (rand() - 0.5) * 6, p[1] + (rand() - 0.5) * 6);
    });
    return s;
  }

  function mountains(rand) {
    let s = `<rect x="-62" y="-62" width="124" height="124" fill="url(#bh-g-mountain)"/>`;
    for (let i = 0; i < 12; i++) {
      const x = (rand() - 0.5) * 100, y = (rand() - 0.5) * 100;
      s += `<path d="M${f(x)} ${f(y)}l${f(4 + rand() * 5)} ${f(-2 - rand() * 3)}l${f(3 + rand() * 3)} ${f(3 + rand() * 2)}z" fill="#58636f" opacity=".5"/>`;
    }
    const peak = (x, base, h, w) => {
      const tipx = x + (rand() - 0.5) * 4;
      const sn = h * 0.34;
      return (
        `<path d="M${f(x - w)} ${f(base)}L${f(tipx)} ${f(base - h)}L${f(x + w)} ${f(base)}Z" fill="#a3aebb"/>` +
        `<path d="M${f(tipx)} ${f(base - h)}L${f(x + w)} ${f(base)}L${f(x + w * 0.15)} ${f(base)}L${f(tipx + 2)} ${f(base - h * 0.45)}Z" fill="#5e6976"/>` +
        `<path d="M${f(tipx)} ${f(base - h)}L${f(tipx + sn * 0.62)} ${f(base - h + sn)}L${f(tipx + 2)} ${f(base - h + sn * 0.7)}L${f(tipx - sn * 0.2)} ${f(base - h + sn * 1.1)}L${f(tipx - sn * 0.6)} ${f(base - h + sn)}Z" fill="#f4f7fa"/>`
      );
    };
    s += peak(-27, -8, 36, 22);
    s += peak(22, -12, 32, 20);
    s += peak(-32, 44, 30, 20);
    s += peak(30, 46, 34, 22);
    s += peak(0, 54, 22, 16);
    for (let i = 0; i < 5; i++) {
      const x = (rand() - 0.5) * 80, y = (rand() - 0.5) * 20 + (i % 2 ? 50 : -50);
      if (!inHex(x, y, 6)) continue;
      s += `<path d="M${f(x)} ${f(y)}l2.5 -3l2.5 3l-2.5 3z" fill="#bfe6f2" stroke="#3f4b57" stroke-width=".6"/>`;
    }
    return s;
  }

  function desert(rand) {
    let s = `<rect x="-62" y="-62" width="124" height="124" fill="url(#bh-g-sand)"/>`;
    for (let i = 0; i < 6; i++) {
      const y = -46 + i * 18 + rand() * 6;
      s += `<path d="M-62 ${f(y)}q${f(18 + rand() * 8)} ${f(-9 - rand() * 4)} 40 0t42 0t44 0" stroke="#b8975a" stroke-width="1.4" fill="none" opacity=".75"/>`;
    }
    // cracked earth
    for (let i = 0; i < 7; i++) {
      const x = (rand() - 0.5) * 90, y = (rand() - 0.5) * 90;
      if (!inHex(x, y, 8)) continue;
      s += `<path d="M${f(x)} ${f(y)}l${f(5 + rand() * 4)} ${f(2 + rand() * 3)}l${f(-2 + rand() * 4)} ${f(4 + rand() * 3)}" stroke="#9c7d45" stroke-width=".9" fill="none"/>`;
    }
    // a dead tree, bleached ribs, stones
    s += `<path d="M-30 -14v-20M-30 -24l-8 -8M-30 -28l7 -7M-30 -20l6 -4" stroke="#6b5334" stroke-width="2.4" stroke-linecap="round" fill="none"/>`;
    s += `<path d="M22 34q6 -10 14 -8M24 38q7 -9 15 -6M27 42q6 -7 13 -4" stroke="#f4ecd6" stroke-width="1.8" stroke-linecap="round" fill="none"/>`;
    s += `<ellipse cx="-24" cy="32" rx="7" ry="4" fill="#a48a5c"/><ellipse cx="-17" cy="35" rx="4.5" ry="3" fill="#8f7648"/>`;
    s += `<ellipse cx="30" cy="-30" rx="5.5" ry="3.4" fill="#a48a5c"/>`;
    for (let i = 0; i < 5; i++) {
      const x = (rand() - 0.5) * 84, y = (rand() - 0.5) * 84;
      if (!inHex(x, y, 10) || clear(x, y, 20)) continue;
      s += `<path d="M${f(x)} ${f(y)}l-3 -6M${f(x)} ${f(y)}l0 -7M${f(x)} ${f(y)}l3 -6" stroke="#7d8a46" stroke-width="1.2" stroke-linecap="round"/>`;
    }
    return s;
  }

  const MOTIF = { forest, hills, pasture, fields, mountains, desert };

  const tileCache = {};
  Art.tile = function (terrain, seed) {
    const key = terrain + ':' + seed;
    if (!tileCache[key]) {
      tileCache[key] =
        `<g clip-path="url(#bh-hexclip)">${MOTIF[terrain](rng(seed + 11))}</g>` +
        `<polygon points="${Art.hexPoints(R - 1.5)}" fill="none" stroke="rgba(20,30,30,.55)" stroke-width="2.2" stroke-linejoin="round"/>` +
        `<polygon points="${Art.hexPoints(R - 4)}" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="1.4" stroke-linejoin="round"/>`;
    }
    return tileCache[key];
  };

  Art.defs = function () {
    const grad = (id, a, b) => `<linearGradient id="${id}" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
    return (
      `<defs>` +
      `<clipPath id="bh-hexclip"><polygon points="${Art.hexPoints(R - 1)}"/></clipPath>` +
      grad('bh-g-wood', '#2d7a45', '#1f5d33') +
      grad('bh-g-brick', '#bf6341', '#a04c31') +
      grad('bh-g-pasture', '#a3d468', '#8cc655') +
      grad('bh-g-farm', '#e8c245', '#d8a92c') +
      grad('bh-g-mountain', '#838e9b', '#6a7582') +
      grad('bh-g-sand', '#dcc58f', '#ccb078') +
      `<pattern id="bh-waves" width="46" height="26" patternUnits="userSpaceOnUse">` +
      `<path d="M2 9q6 -6 12 0t12 0" class="wave" fill="none" stroke-width="1.5" stroke-linecap="round"/>` +
      `<path d="M25 22q6 -6 12 0t12 0" class="wave" fill="none" stroke-width="1.5" stroke-linecap="round"/>` +
      `</pattern>` +
      `<filter id="bh-shadow" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="0" dy="1.6" stdDeviation="1.4" flood-color="#000" flood-opacity=".45"/></filter>` +
      `<filter id="bh-glow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="3.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>` +
      `</defs>`
    );
  };

  // ------------------------------------------------------------ pieces (drawn around 0,0)
  Art.COLORS = {
    crimson: { fill: '#d2334c', dark: '#7c1326', line: '#2a0a10', text: '#ffffff', name: 'Crimson' },
    azure: { fill: '#2f80ed', dark: '#174a94', line: '#0a1c3a', text: '#ffffff', name: 'Azure' },
    ivory: { fill: '#f5f0e3', dark: '#bdb49b', line: '#2b2a25', text: '#2b2a25', name: 'Ivory' },
    onyx: { fill: '#3a3f4a', dark: '#1c1f26', line: '#f1ede2', text: '#ffffff', name: 'Onyx' },
    // the fifth and sixth colours, for games of five or six
    violet: { fill: '#8f5bd8', dark: '#4d2a8c', line: '#1c0f38', text: '#ffffff', name: 'Violet' },
    amber: { fill: '#f08c1e', dark: '#9a4f08', line: '#3a1d02', text: '#2b1a05', name: 'Amber' },
    // the seventh and eighth, for games of seven or eight
    teal: { fill: '#14a39a', dark: '#0a5c57', line: '#032624', text: '#ffffff', name: 'Teal' },
    rose: { fill: '#f27fb0', dark: '#a8366a', line: '#3d0c22', text: '#2b0716', name: 'Rose' },
  };

  Art.settlement = function (c) {
    return (
      `<g filter="url(#bh-shadow)"><path d="M-9 9V-1L0 -10L9 -1V9Z" fill="${c.fill}" stroke="${c.line}" stroke-width="1.8" stroke-linejoin="round"/>` +
      `<path d="M0 -10L9 -1V9H0Z" fill="${c.dark}" opacity=".55"/>` +
      `<rect x="-2.2" y="2.5" width="4.4" height="6.5" fill="${c.line}" opacity=".8"/></g>`
    );
  };
  Art.city = function (c, opts) {
    opts = opts || {};
    let s = `<g filter="url(#bh-shadow)">`;
    if (opts.hall) s += `<circle r="21" fill="#ffd45a" opacity=".35" filter="url(#bh-glow)"/>`;
    s +=
      `<path d="M-14 11V-1L-6.5 -8L1 -1V-11L7.5 -18L14 -11V11Z" fill="${c.fill}" stroke="${c.line}" stroke-width="1.9" stroke-linejoin="round"/>` +
      `<path d="M7.5 -18L14 -11V11H7.5Z" fill="${c.dark}" opacity=".55"/>` +
      `<path d="M-6.5 -8L1 -1V11H-6.5Z" fill="${c.dark}" opacity=".3"/>` +
      `<rect x="-9" y="3" width="4" height="8" fill="${c.line}" opacity=".8"/>` +
      `<rect x="5.6" y="-9" width="3.6" height="4.6" fill="${c.line}" opacity=".8"/><rect x="5.6" y="0" width="3.6" height="4.6" fill="${c.line}" opacity=".8"/>`;
    if (opts.wall) {
      s += `<path d="M-19 14V6l3 -3l3 3l3 -3l3 3l3 -3l3 3l3 -3l3 3l3 -3l3 3l3 -3l3 3l3 -3l3 3V14Z" fill="#8f6b3a" stroke="#3a2a14" stroke-width="1.4" stroke-linejoin="round"/>`;
    }
    if (opts.hall) {
      const col = { science: '#16a394', trade: '#d2478a', politics: '#5563de' }[opts.hall];
      s +=
        `<path d="M-4 -19V-34" stroke="#3a2a14" stroke-width="1.6" stroke-linecap="round"/>` +
        `<path d="M-4 -34L10 -30L-4 -25Z" fill="${col}" stroke="#2a1d0c" stroke-width="1"/>` +
        `<path d="M-14 -1L-6.5 -8L1 -1" fill="none" stroke="#ffd45a" stroke-width="2.6" stroke-linejoin="round"/>` +
        `<path d="M1 -11L7.5 -18L14 -11" fill="none" stroke="#ffd45a" stroke-width="2.6" stroke-linejoin="round"/>`;
    }
    return s + `</g>`;
  };
  Art.ruin = function (c) {
    return (
      `<g filter="url(#bh-shadow)" transform="rotate(-78)"><path d="M-11 9V-1L-5 -6.5L1 -1V-9L6 -14L11 -9V9Z" fill="${c.fill}" stroke="${c.line}" stroke-width="1.8" stroke-linejoin="round" opacity=".9"/></g>` +
      `<path d="M-9 -9q3 -5 0 -9M2 -11q3 -5 0 -9" stroke="#444" stroke-width="1.6" fill="none" stroke-linecap="round" opacity=".7"/>`
    );
  };
  // Ink for marks drawn on a colour: white on dark fills, near-black on light ones.
  function inkOn(hex) {
    const n = parseInt(hex.slice(1), 16);
    const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    const L = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    return L > 0.3 ? '#2b2a25' : '#ffffff';
  }
  Art.knight = function (c, rank, active) {
    let s = `<g filter="url(#bh-shadow)" ${active ? '' : 'opacity=".78"'}>`;
    if (active) s += `<circle r="15.5" fill="none" stroke="#ffd45a" stroke-width="2.6"/><circle r="15.5" fill="#ffd45a" opacity=".22"/>`;
    else s += `<circle r="14.5" fill="rgba(30,36,40,.35)" stroke="rgba(240,240,230,.75)" stroke-width="1.4" stroke-dasharray="3 3"/>`;
    s += `<path d="M-9 -10H9V1C9 7 4 10.5 0 13C-4 10.5 -9 7 -9 1Z" fill="${active ? c.fill : c.dark}" stroke="${c.line}" stroke-width="1.8" stroke-linejoin="round"/>`;
    const y0 = rank === 1 ? 0 : rank === 2 ? -2.5 : -5;
    for (let i = 0; i < rank; i++) {
      const y = y0 + i * 5;
      s += `<path d="M-5 ${y - 1.5}L0 ${y + 2.5}L5 ${y - 1.5}" fill="none" stroke="${active ? c.text : inkOn(c.dark)}" stroke-width="${active ? 2 : 2.2}" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    return s + `</g>`;
  };
  Art.robber = function () {
    return (
      `<g filter="url(#bh-shadow)"><path d="M-12 16C-12 2 -8 -6 0 -8C8 -6 12 2 12 16Z" fill="#23262b" stroke="#f1ede2" stroke-width="1.4"/>` +
      `<circle cy="-12" r="7.5" fill="#23262b" stroke="#f1ede2" stroke-width="1.4"/>` +
      `<path d="M-6.5 -13.5H6.5V-10.5H-6.5Z" fill="#c8283c"/><circle cx="-2.6" cy="-12" r="1" fill="#fff"/><circle cx="2.6" cy="-12" r="1" fill="#fff"/></g>`
    );
  };
  Art.caravan = function (c) {
    return (
      `<g filter="url(#bh-shadow)"><path d="M-12 4V-3C-12 -10 -6 -12 0 -12C6 -12 12 -10 12 -3V4Z" fill="${c.fill}" stroke="${c.line}" stroke-width="1.6"/>` +
      `<path d="M-5 4V-11M4 4V-11" stroke="${c.line}" stroke-width="1" opacity=".5"/>` +
      `<rect x="-13" y="3" width="26" height="4.5" rx="1" fill="#7a5a30" stroke="#2f2110" stroke-width="1.2"/>` +
      `<circle cx="-7" cy="9.5" r="4" fill="#caa56a" stroke="#2f2110" stroke-width="1.4"/><circle cx="7" cy="9.5" r="4" fill="#caa56a" stroke="#2f2110" stroke-width="1.4"/></g>`
    );
  };

  Art.ship = function () {
    return (
      `<g filter="url(#bh-shadow)"><path d="M-21 6C-22 -1 -25 -3 -27 -6C-21 -5 -17 -1 -15 4H15C17 -1 21 -5 27 -6C25 -3 22 -1 21 6C17 13 -17 13 -21 6Z" fill="#6b4324" stroke="#24150a" stroke-width="1.5" stroke-linejoin="round"/>` +
      `<path d="M0 5V-26" stroke="#24150a" stroke-width="2" stroke-linecap="round"/>` +
      `<path d="M-13 -23H13C15 -15 15 -8 13 -1H-13C-15 -8 -15 -15 -13 -23Z" fill="#f1e7cf" stroke="#24150a" stroke-width="1.4"/>` +
      `<path d="M-8.5 -23C-10 -15 -10 -8 -8.5 -1H-4C-5 -8 -5 -15 -4 -23ZM4 -23C5 -15 5 -8 4 -1H8.5C10 -8 10 -15 8.5 -23Z" fill="#c8283c"/>` +
      `<circle cx="-10" cy="6" r="3" fill="#d9a441" stroke="#24150a" stroke-width="1"/><circle cx="0" cy="7" r="3" fill="#c8283c" stroke="#24150a" stroke-width="1"/><circle cx="10" cy="6" r="3" fill="#d9a441" stroke="#24150a" stroke-width="1"/></g>`
    );
  };

  // ------------------------------------------------------------ icon sprite
  const ICONS = {
    wood:
      `<rect x="2.5" y="13" width="19" height="7.5" rx="3.7" fill="#8a5a2b"/><circle cx="17.7" cy="16.7" r="3.7" fill="#e0ac6e"/><circle cx="17.7" cy="16.7" r="1.5" fill="none" stroke="#8a5a2b" stroke-width=".9"/>` +
      `<rect x="4.5" y="4.5" width="17" height="7.5" rx="3.7" fill="#a06c36"/><circle cx="17.7" cy="8.2" r="3.7" fill="#edc088"/><circle cx="17.7" cy="8.2" r="1.5" fill="none" stroke="#8a5a2b" stroke-width=".9"/>`,
    brick:
      `<rect x="2" y="14" width="9.5" height="6" rx="1" fill="#c9623f" stroke="#6e2f1e" stroke-width="1"/><rect x="12.5" y="14" width="9.5" height="6" rx="1" fill="#d97a55" stroke="#6e2f1e" stroke-width="1"/>` +
      `<rect x="7" y="7.5" width="9.5" height="6" rx="1" fill="#e08d68" stroke="#6e2f1e" stroke-width="1"/>`,
    wool:
      `<circle cx="8" cy="13" r="5" fill="#fbf8ee" stroke="#b9b29c" stroke-width="1"/><circle cx="15.5" cy="13.5" r="5.2" fill="#fbf8ee" stroke="#b9b29c" stroke-width="1"/>` +
      `<circle cx="11.5" cy="8.6" r="4.8" fill="#fbf8ee" stroke="#b9b29c" stroke-width="1"/><circle cx="11.8" cy="13" r="4.4" fill="#fbf8ee"/>`,
    wheat:
      `<path d="M12 22V9" stroke="#a87a14" stroke-width="1.6" stroke-linecap="round"/>` +
      `<ellipse cx="12" cy="5" rx="2.2" ry="3.4" fill="#f0c53b" stroke="#a87a14" stroke-width=".8"/>` +
      `<ellipse cx="8.4" cy="9" rx="2" ry="3.2" transform="rotate(-28 8.4 9)" fill="#f0c53b" stroke="#a87a14" stroke-width=".8"/><ellipse cx="15.6" cy="9" rx="2" ry="3.2" transform="rotate(28 15.6 9)" fill="#f0c53b" stroke="#a87a14" stroke-width=".8"/>` +
      `<ellipse cx="8.2" cy="14" rx="2" ry="3.2" transform="rotate(-28 8.2 14)" fill="#e6b62c" stroke="#a87a14" stroke-width=".8"/><ellipse cx="15.8" cy="14" rx="2" ry="3.2" transform="rotate(28 15.8 14)" fill="#e6b62c" stroke="#a87a14" stroke-width=".8"/>`,
    ore:
      `<path d="M3 18L7 9L13 6L20 11L21 18L14 21L7 21Z" fill="#7b8794" stroke="#3b4550" stroke-width="1"/>` +
      `<path d="M7 9L13 6L12 13L7 14Z" fill="#a9b4c0"/><path d="M12 13L20 11L21 18L14 21Z" fill="#5b6672"/>` +
      `<path d="M9.5 16.5l2 -2l2 2l-2 2z" fill="#bfe6f2"/><path d="M15 10.5l1.4 -1.4l1.4 1.4l-1.4 1.4z" fill="#bfe6f2"/>`,
    paper:
      `<rect x="5" y="5" width="14" height="14" fill="#f3e6c2" stroke="#8a7242" stroke-width="1"/>` +
      `<rect x="3" y="3" width="18" height="4" rx="2" fill="#d9c48d" stroke="#8a7242" stroke-width="1"/><rect x="3" y="17" width="18" height="4" rx="2" fill="#d9c48d" stroke="#8a7242" stroke-width="1"/>` +
      `<path d="M8 10h8M8 13h8" stroke="#16a394" stroke-width="1.4" stroke-linecap="round"/>`,
    cloth:
      `<path d="M3 8C3 5 6 4 9 4H19C21 4 21 7 19 7H9" fill="#e06aa2" stroke="#7d1f4f" stroke-width="1"/>` +
      `<path d="M3 8V17C3 19 5 20 7 20H19C21 20 21 17 19 17V7H9C6 7 6 9 3 8Z" fill="#d2478a" stroke="#7d1f4f" stroke-width="1" stroke-linejoin="round"/>` +
      `<path d="M8 11H17M8 14.5H17" stroke="#f7c1da" stroke-width="1.4" stroke-linecap="round"/>`,
    coin:
      `<ellipse cx="9" cy="16.5" rx="6.5" ry="3.5" fill="#aab6c4" stroke="#4d5966" stroke-width="1"/><ellipse cx="9" cy="14.5" rx="6.5" ry="3.5" fill="#dfe6ee" stroke="#4d5966" stroke-width="1"/>` +
      `<ellipse cx="15.5" cy="10" rx="6" ry="3.3" fill="#aab6c4" stroke="#4d5966" stroke-width="1"/><ellipse cx="15.5" cy="8" rx="6" ry="3.3" fill="#eef2f6" stroke="#4d5966" stroke-width="1"/>` +
      `<path d="M13.5 8h4" stroke="#5563de" stroke-width="1.2" stroke-linecap="round"/>`,
    road: `<path d="M4 19L20 5" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>`,
    settlement: `<path d="M4 20V10L12 3L20 10V20Z" fill="currentColor"/>`,
    city: `<path d="M2 21V11L7.5 6L13 11V7L17.5 2.5L22 7V21Z" fill="currentColor"/>`,
    wall: `<path d="M2 21V9l2.5 -3L7 9l2.5 -3L12 9l2.5 -3L17 9l2.5 -3L22 9V21Z" fill="currentColor"/>`,
    knight: `<path d="M4 3H20V12C20 17 15 20 12 22C9 20 4 17 4 12Z" fill="currentColor"/>`,
    star: `<path d="M12 2l2.9 6.3l6.9 .8l-5.1 4.7l1.4 6.8L12 17.2L5.9 20.6l1.4 -6.8L2.2 9.1l6.9 -.8z" fill="currentColor"/>`,
    cards: `<rect x="3" y="6" width="11" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 4.5l9.5 1.6a1.6 1.6 0 0 1 1.3 1.9L18 18.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
    scroll: `<path d="M6 3H18V18a3 3 0 0 1 -3 3H6a3 3 0 0 0 3 -3V6A3 3 0 0 0 6 3ZM11 8h5M11 12h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`,
    sail: `<path d="M12 2V16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M13.5 3.5C18 6 19 11 18.5 14.5H13.5Z" fill="currentColor"/><path d="M10.5 5.5C7.5 8 6.5 11.5 6.5 14.5H10.5Z" fill="currentColor"/><path d="M2.5 17H21.5L18.5 21.5H5.5Z" fill="currentColor"/>`,
    science: `<path d="M3 5.5C6 4 9 4 12 6C15 4 18 4 21 5.5V19C18 17.5 15 17.5 12 19.5C9 17.5 6 17.5 3 19Z" fill="currentColor"/><path d="M12 6V19.5" stroke="#fff" stroke-width="1.2" opacity=".7"/>`,
    trade: `<path d="M12 3V21M5 21H19M4 7H20" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/><path d="M4 7L1.5 14a3 3 0 0 0 5 0ZM20 7l-2.5 7a3 3 0 0 0 5 0Z" fill="currentColor"/>`,
    politics: `<path d="M3 18L2 7l5.5 4.5L12 4l4.5 7.5L22 7l-1 11Z" fill="currentColor"/><rect x="3" y="19.2" width="18" height="2.6" rx="1" fill="currentColor"/>`,
    robber: `<circle cx="12" cy="7" r="4.5" fill="currentColor"/><path d="M4 22C4 14 8 12 12 12s8 2 8 10Z" fill="currentColor"/>`,
    caravan: `<path d="M3 14V9a6 6 0 0 1 6 -5h6a6 6 0 0 1 6 5v5Z" fill="currentColor"/><circle cx="7.5" cy="18" r="3" fill="currentColor"/><circle cx="16.5" cy="18" r="3" fill="currentColor"/>`,
    swap: `<path d="M4 8H19M15 4l4 4l-4 4M20 16H5M9 12l-4 4l4 4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
    bulb: `<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0 -3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
    any: `<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9.3 9.5a2.8 2.8 0 1 1 3.9 2.6c-.8 .4 -1.2 1 -1.2 1.9M12 17.2v.1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  };

  Art.sprite = function () {
    let s = `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true">`;
    for (const id in ICONS) s += `<symbol id="i-${id}" viewBox="0 0 24 24">${ICONS[id]}</symbol>`;
    return s + `</svg>`;
  };
  Art.icon = (id, cls) => `<svg class="ic ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${id}"/></svg>`;
  Art.iconInline = (id, x, y, size) => `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24">${ICONS[id]}</svg>`;
})(typeof globalThis !== 'undefined' ? globalThis : window);
