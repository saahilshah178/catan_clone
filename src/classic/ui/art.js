/* Oakhaven — artwork for the classic island game, drawn in SVG.
 * Land hexes reuse the illustrated terrain of BH.Art; this file adds the water of the sea frame (each
 * stretch of it seeds its own little RNG, so no two look alike), the number discs, the port signs
 * and the small icons the table uses. */
(function (root) {
  'use strict';
  const BH = root.BH;
  const CL = (root.CL = root.CL || {});
  const BA = BH.Art;
  const Art = (CL.Art = {});
  const R = BA.R;
  Art.R = R;
  Art.COLORS = BA.COLORS;
  Art.hexPoints = BA.hexPoints;
  Art.icon = BA.icon;

  function rng(seed) {
    let s = (seed * 2246822519) >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), s | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const f = (n) => Math.round(n * 10) / 10;
  const inHex = (x, y, m) => {
    const ax = Math.abs(x), ay = Math.abs(y), h = R - (m || 0);
    return ax < h * 0.866 && ay < h - ax * 0.577;
  };

  // ------------------------------------------------------------ sea
  // a few rows of curling wave crests; each row bobs on its own beat (CSS: .cl-swell)
  function sea(rand) {
    let s = `<rect x="-62" y="-62" width="124" height="124" fill="url(#cl-g-sea)"/>`;
    for (let i = 0; i < 4; i++) {
      const x = (rand() - 0.5) * 90, y = (rand() - 0.5) * 90;
      s += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(14 + rand() * 12)}" ry="${f(4 + rand() * 4)}" fill="#8fd0dc" opacity=".3"/>`;
    }
    const stroke = 'rgba(255,255,255,.6)';
    for (let row = 0; row < 6; row++) {
      const y = -50 + row * 20 + rand() * 6;
      let d = '';
      let x = -66 + rand() * 14;
      while (x < 60) {
        const w = 9 + rand() * 7;
        if (rand() < 0.55 && inHex(x + w / 2, y, 6)) d += `M${f(x)} ${f(y)}q${f(w / 4)} ${f(-4.5)} ${f(w / 2)} 0q${f(w / 4)} ${f(-3)} ${f(w / 2)} ${f(1.5)}`;
        x += w + 6 + rand() * 12;
      }
      if (d) s += `<g class="cl-swell" style="animation-delay:${f(-rand() * 6)}s"><path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.7" stroke-linecap="round"/></g>`;
    }
    for (let i = 0; i < 5; i++) {
      const x = (rand() - 0.5) * 96, y = (rand() - 0.5) * 96;
      if (!inHex(x, y, 6)) continue;
      s += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(0.8 + rand() * 0.8)}" fill="${stroke}"/>`;
    }
    return s;
  }

  const cache = {};
  // terrain: forest | hills | pasture | fields | mountains | desert | sea
  Art.tile = function (terrain, seed) {
    if (terrain !== 'sea') return BA.tile(terrain, seed);
    const key = terrain + ':' + seed;
    if (!cache[key]) cache[key] = `<g clip-path="url(#bh-hexclip)">${sea(rng(seed + 29))}</g>`;
    return cache[key];
  };

  // BH.Art.defs plus the gradients used here
  Art.defs = function () {
    const grad = (id, a, b) => `<linearGradient id="${id}" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
    return BA.defs() +
      `<defs>` +
      grad('cl-g-sea', '#5fb4c6', '#3f97ae') +
      grad('cl-g-rim', '#8a6238', '#5d3f20') +
      `</defs>`;
  };

  // ------------------------------------------------------------ number discs
  /* A cream token: the number, and under it one dot per way two dice can make it (its pips). The
   * busiest numbers, 6 and 8, are printed in red. `letter` (the spiral order, A..R) is a small tab. */
  Art.disc = function (num, opts) {
    if (!num) return '';
    opts = opts || {};
    const pips = BH.PIPS[num] || 0;
    const hot = num === 6 || num === 8;
    let dots = '';
    const gap = 3.6;
    for (let i = 0; i < pips; i++) dots += `<circle cx="${f((i - (pips - 1) / 2) * gap)}" cy="9.6" r="1.35" class="cl-dot"/>`;
    // the big island's discs run past Y into two-letter labels (Za, Zb, Zc): those get a wider pill
    const wide = opts.letter && String(opts.letter).length > 1;
    const tab = opts.letter
      ? `<g class="cl-letter${wide ? ' wide' : ''}" transform="translate(-15,-15)">` + (wide ? `<rect x="-11" y="-7.4" width="22" height="14.8" rx="7.4"/>` : `<circle r="7.4"/>`) +
        `<text y="3" text-anchor="middle">${opts.letter}</text></g>`
      : '';
    const body =
      `<g class="cl-disc${hot ? ' hot' : ''}${opts.blocked ? ' blocked' : ''}${opts.pulse ? ' pulse' : ''}">` +
      `<circle cy="1.8" r="17.6" class="cl-disc-edge"/><circle r="17.2" class="cl-disc-bg"/><circle r="14.4" class="cl-disc-rim"/>` +
      `<text y="${hot ? 4.4 : 4}" text-anchor="middle" class="cl-disc-num">${num}</text>${dots}${tab}</g>`;
    // `scale` draws the whole token larger (the big island's board)
    return opts.scale && opts.scale !== 1 ? `<g transform="scale(${opts.scale})">${body}</g>` : body;
  };

  // ------------------------------------------------------------ small icons (sprite symbols, 24×24 like BH.Art)
  const ICONS = {
    army: `<path d="M5 3l14 14M19 3L5 17" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M3 18l3 3M21 18l-3 3" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>`,
    devcard: `<rect x="4" y="2.5" width="16" height="19" rx="2.5" fill="currentColor"/><path d="M12 6.5l1.6 3.4l3.6 .4l-2.7 2.5l.8 3.6L12 14.6l-3.3 1.8l.8 -3.6l-2.7 -2.5l3.6 -.4z" fill="#fff" opacity=".85"/>`,
    anchor: `<circle cx="12" cy="5" r="2.4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7.5V21M7.5 11h9M4 14c0 4 3.5 7 8 7s8 -3 8 -7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
    dice: `<rect x="2.5" y="6.5" width="12" height="12" rx="2.5" fill="currentColor"/><rect x="10" y="2.5" width="11.5" height="11.5" rx="2.5" fill="currentColor" opacity=".55"/><circle cx="5.8" cy="9.8" r="1.3" fill="#fff"/><circle cx="8.5" cy="12.5" r="1.3" fill="#fff"/><circle cx="11.2" cy="15.2" r="1.3" fill="#fff"/>`,
    oak: `<path d="M12 22v-7" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M12 2.5c2.6 0 4.2 1.7 4.4 3.5c2.3 .2 3.9 2 3.6 4.2c1.3 1.4 1 4 -1 5c-.8 1.9 -3 2.4 -4.6 1.5c-1 1 -3.8 1 -4.8 0c-1.6 .9 -3.8 .4 -4.6 -1.5c-2 -1 -2.3 -3.6 -1 -5c-.3 -2.2 1.3 -4 3.6 -4.2c.2 -1.8 1.8 -3.5 4.4 -3.5Z" fill="currentColor"/>`,
  };
  Art.sprite = function () {
    let s = BA.sprite().replace('</svg>', '');
    for (const id in ICONS) s += `<symbol id="i-${id}" viewBox="0 0 24 24">${ICONS[id]}</symbol>`;
    return s + `</svg>`;
  };
  Art.iconInline = (id, x, y, size) => (ICONS[id] ? `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24">${ICONS[id]}</svg>` : BA.iconInline(id, x, y, size));
})(typeof globalThis !== 'undefined' ? globalThis : window);
