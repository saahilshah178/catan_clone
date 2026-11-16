/* Saltwind Isles — artwork for the seafaring game, drawn in SVG.
 * Land hexes reuse the illustrated terrain of BH.Art; this file adds the sea (shallow and deep),
 * gold fields, fog banks, ships, the pirate ship and the harbor signs. Every tile seeds its own
 * little RNG, so no two stretches of water look alike. */
(function (root) {
  'use strict';
  const BH = root.BH;
  const SF = (root.SF = root.SF || {});
  const BA = BH.Art;
  const Art = (SF.Art = {});
  const R = BA.R;
  Art.R = R;
  Art.COLORS = BA.COLORS;
  Art.hexPoints = BA.hexPoints;
  Art.icon = BA.icon;
  Art.iconInline = BA.iconInline;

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
  const clear = (x, y, r) => x * x + (y - 2) * (y - 2) < r * r;

  // ------------------------------------------------------------ sea
  // a few rows of curling wave crests; each row bobs on its own beat (CSS: .sf-swell)
  function sea(rand, deep) {
    let s = `<rect x="-62" y="-62" width="124" height="124" fill="url(#sf-g-${deep ? 'deep' : 'sea'})"/>`;
    // light patches on the water
    for (let i = 0; i < 4; i++) {
      const x = (rand() - 0.5) * 90, y = (rand() - 0.5) * 90;
      s += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(14 + rand() * 12)}" ry="${f(4 + rand() * 4)}" fill="${deep ? '#2f6f8f' : '#8fd0dc'}" opacity="${deep ? 0.35 : 0.3}"/>`;
    }
    const stroke = deep ? 'rgba(190,230,240,.45)' : 'rgba(255,255,255,.62)';
    for (let row = 0; row < 6; row++) {
      const y = -50 + row * 20 + rand() * 6;
      let d = '';
      let x = -66 + rand() * 14;
      while (x < 60) {
        const w = 9 + rand() * 7;
        if (rand() < 0.62 && inHex(x + w / 2, y, 6)) d += `M${f(x)} ${f(y)}q${f(w / 4)} ${f(-4.5)} ${f(w / 2)} 0q${f(w / 4)} ${f(-3)} ${f(w / 2)} ${f(1.5)}`;
        x += w + 6 + rand() * 12;
      }
      if (d) s += `<g class="sf-swell" style="animation-delay:${f(-rand() * 6)}s"><path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.7" stroke-linecap="round"/></g>`;
    }
    // the odd fleck of foam
    for (let i = 0; i < 5; i++) {
      const x = (rand() - 0.5) * 96, y = (rand() - 0.5) * 96;
      if (!inHex(x, y, 6)) continue;
      s += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(0.8 + rand() * 0.8)}" fill="${stroke}"/>`;
    }
    return s;
  }

  // ------------------------------------------------------------ gold field
  // a stony valley with a winding stream, a sluice box and nuggets glinting in the gravel
  function gold(rand) {
    let s = `<rect x="-62" y="-62" width="124" height="124" fill="url(#sf-g-gold)"/>`;
    // ochre gravel bars
    for (let i = 0; i < 9; i++) {
      const x = (rand() - 0.5) * 100, y = (rand() - 0.5) * 100;
      s += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(8 + rand() * 9)}" ry="${f(4 + rand() * 4)}" fill="#b8892f" opacity=".45"/>`;
    }
    // the stream, from the top-left corner to the bottom-right
    const wob = () => f((rand() - 0.5) * 16);
    const river = `M-58 -30C-30 ${-40 + +wob()} -36 ${-6 + +wob()} -8 -6S${f(20 + +wob())} 26 58 32`;
    s += `<path d="${river}" fill="none" stroke="#3f8fa6" stroke-width="13" stroke-linecap="round"/>`;
    s += `<path d="${river}" fill="none" stroke="#7fc7d6" stroke-width="7" stroke-linecap="round"/>`;
    s += `<path d="${river}" fill="none" stroke="#e7fbff" stroke-width="1.2" stroke-dasharray="4 9" stroke-linecap="round" opacity=".9"/>`;
    // rocky outcrops
    const rock = (x, y, w) =>
      `<path d="M${f(x - w)} ${f(y)}L${f(x - w * 0.5)} ${f(y - w * 0.9)}L${f(x + w * 0.3)} ${f(y - w)}L${f(x + w)} ${f(y)}Z" fill="#8d7a5c" stroke="#4d3f2a" stroke-width="1"/>` +
      `<path d="M${f(x + w * 0.3)} ${f(y - w)}L${f(x + w)} ${f(y)}L${f(x + w * 0.1)} ${f(y)}Z" fill="#5f513b"/>`;
    s += rock(-34, 40, 11) + rock(36, -26, 9) + rock(-40, 10, 6);
    // a little wooden sluice beside the stream
    s += `<g transform="translate(26 -2) rotate(28)"><rect x="-13" y="-4" width="26" height="8" fill="#9b6a35" stroke="#4a2e12" stroke-width="1.2"/>` +
      `<path d="M-9 -4v8M-3 -4v8M3 -4v8M9 -4v8" stroke="#4a2e12" stroke-width=".9"/><path d="M-11 4v6M11 4v6" stroke="#4a2e12" stroke-width="2" stroke-linecap="round"/></g>`;
    // a pan and nuggets
    s += `<ellipse cx="-22" cy="-38" rx="9" ry="4.5" fill="#6f747a" stroke="#2e3236" stroke-width="1.2"/><ellipse cx="-22" cy="-39" rx="5.5" ry="2.3" fill="#ffd34d"/>`;
    for (let i = 0; i < 14; i++) {
      const x = (rand() - 0.5) * 96, y = (rand() - 0.5) * 96;
      if (!inHex(x, y, 7) || clear(x, y, 22)) continue;
      const r = 1.6 + rand() * 2.2;
      s += `<path d="M${f(x - r)} ${f(y)}L${f(x - r * 0.3)} ${f(y - r)}L${f(x + r)} ${f(y - r * 0.4)}L${f(x + r * 0.6)} ${f(y + r * 0.8)}L${f(x - r * 0.5)} ${f(y + r * 0.7)}Z" fill="#ffd34d" stroke="#8a5d00" stroke-width=".7"/>`;
      if (rand() < 0.35) s += `<path d="M${f(x + r + 1)} ${f(y - r - 3)}l1 2.4l2.4 1l-2.4 1l-1 2.4l-1 -2.4l-2.4 -1l2.4 -1z" fill="#fffbe0"/>`;
    }
    return s;
  }

  // ------------------------------------------------------------ fog
  function fog(rand) {
    let s = `<rect x="-62" y="-62" width="124" height="124" fill="url(#sf-g-fog)"/>`;
    for (let i = 0; i < 9; i++) {
      const x = (rand() - 0.5) * 110, y = -54 + i * 13 + (rand() - 0.5) * 6;
      s += `<g class="sf-mist" style="animation-delay:${f(-rand() * 9)}s"><ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(26 + rand() * 20)}" ry="${f(6 + rand() * 4)}" fill="#ffffff" opacity="${f(0.18 + rand() * 0.2)}"/></g>`;
    }
    s += `<path d="M-50 -20q14 -6 28 0t28 0t28 0t28 0M-56 26q14 -6 28 0t28 0t28 0t28 0" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="2" stroke-linecap="round"/>`;
    s += `<circle r="20" fill="rgba(255,255,255,.55)" stroke="rgba(60,80,92,.45)" stroke-width="1.4"/>` +
      `<text y="9.5" text-anchor="middle" class="sf-fog-q">?</text>`;
    return s;
  }

  const OWN = { sea: (r) => sea(r, false), deep: (r) => sea(r, true), gold, fog };
  const cache = {};
  const edge = () =>
    `<polygon points="${BA.hexPoints(R - 1.5)}" fill="none" stroke="rgba(20,30,30,.55)" stroke-width="2.2" stroke-linejoin="round"/>` +
    `<polygon points="${BA.hexPoints(R - 4)}" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="1.4" stroke-linejoin="round"/>`;
  // terrain: forest | hills | pasture | fields | mountains | desert | gold | sea | deep | fog
  Art.tile = function (terrain, seed) {
    if (!OWN[terrain]) return BA.tile(terrain, seed);
    const key = terrain + ':' + seed;
    if (!cache[key]) {
      const water = terrain === 'sea' || terrain === 'deep';
      cache[key] = `<g clip-path="url(#bh-hexclip)">${OWN[terrain](rng(seed + 29))}</g>` +
        (water ? `<polygon points="${BA.hexPoints(R - 0.6)}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="1"/>` : edge());
    }
    return cache[key];
  };

  // BH.Art.defs plus the gradients used here
  Art.defs = function () {
    const grad = (id, a, b) => `<linearGradient id="${id}" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
    return BA.defs() +
      `<defs>` +
      grad('sf-g-sea', '#5fb4c6', '#3f97ae') +
      grad('sf-g-deep', '#24688a', '#17506f') +
      grad('sf-g-gold', '#d7b25a', '#b98e3a') +
      grad('sf-g-fog', '#b9c7cf', '#93a6b1') +
      `</defs>`;
  };

  // ------------------------------------------------------------ pieces (drawn around 0,0)
  // a player's ship: a small hull in the player's colour with a cream sail carrying a colour band
  Art.ship = function (c, opts) {
    opts = opts || {};
    const flip = opts.flip ? ' transform="scale(-1,1)"' : '';
    return (
      `<g filter="url(#bh-shadow)"><g${flip}>` +
      `<path d="M-13 3H13L9 10H-9Z" fill="${c.fill}" stroke="${c.line}" stroke-width="1.6" stroke-linejoin="round"/>` +
      `<path d="M-13 3H13L12 5.4H-12.2Z" fill="${c.dark}" opacity=".6"/>` +
      `<path d="M0 3V-15" stroke="${c.line}" stroke-width="1.6" stroke-linecap="round"/>` +
      `<path d="M1.5 -14C8 -11 10 -4 9 1H1.5Z" fill="#f6eedb" stroke="${c.line}" stroke-width="1.2" stroke-linejoin="round"/>` +
      `<path d="M2.5 -8.5C5.5 -7.5 8 -6 9.3 -4.5V-2H1.5V-8.7Z" fill="${c.fill}"/>` +
      `<path d="M-1.5 -11C-6 -8 -7.5 -3 -7 1H-1.5Z" fill="#f6eedb" stroke="${c.line}" stroke-width="1.2" stroke-linejoin="round"/>` +
      `<path d="M0 -15L-5 -16.5L0 -18Z" fill="${c.fill}" stroke="${c.line}" stroke-width=".7"/>` +
      `</g></g>`
    );
  };

  // the pirate: a bigger, black-hulled ship with patched charcoal sails and a crossed-cutlass pennant
  Art.pirate = function () {
    return (
      `<g filter="url(#bh-shadow)">` +
      `<path d="M-22 4C-23 -1 -25 -3 -27 -5C-21 -4 -18 -1 -16 2H16C18 -1 21 -4 27 -5C25 -3 23 -1 22 4C18 12 -18 12 -22 4Z" fill="#1d1f24" stroke="#000" stroke-width="1.5" stroke-linejoin="round"/>` +
      `<path d="M-18 6H18" stroke="#8a1f2b" stroke-width="1.6"/>` +
      `<circle cx="-9" cy="7.4" r="1.5" fill="#d9a441"/><circle cx="0" cy="7.8" r="1.5" fill="#d9a441"/><circle cx="9" cy="7.4" r="1.5" fill="#d9a441"/>` +
      `<path d="M-6 3V-27M8 3V-20" stroke="#120d08" stroke-width="2" stroke-linecap="round"/>` +
      `<path d="M-16 -24H3C5 -16 5 -9 3 -2H-16C-18 -9 -18 -16 -16 -24Z" fill="#3a3d44" stroke="#0c0d10" stroke-width="1.3"/>` +
      `<path d="M-12 -18l3 2.5l-3 2.5M-5 -11h4" stroke="#5a5e66" stroke-width="1.2" fill="none"/>` +
      `<path d="M3 -18H16C17.5 -12 17.5 -7 16 -2H3" fill="#2c2f35" stroke="#0c0d10" stroke-width="1.2"/>` +
      `<path d="M-6 -27L6 -29.5L3 -26.5L6 -23.5L-6 -25Z" fill="#8a1f2b" stroke="#120d08" stroke-width=".8"/>` +
      `<path d="M-11 -16l6 6M-5 -16l-6 6" stroke="#e9e2cf" stroke-width="1.6" stroke-linecap="round"/>` +
      `<circle cx="-8" cy="-13" r="2.1" fill="#e9e2cf"/>` +
      `</g>`
    );
  };

  // small icons the rest of the UI uses (sprite symbols, same 24×24 grid as BH.Art)
  const ICONS = {
    ship: `<path d="M3 15H21L18 21H6Z" fill="currentColor"/><path d="M12 15V2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M13.5 3C18 5 19.5 10 19 13.5H13.5Z" fill="currentColor"/><path d="M10.5 5.5C7 7.5 6 11 6 13.5H10.5Z" fill="currentColor" opacity=".7"/>`,
    pirate: `<path d="M2 15H22L18.5 21.5H5.5Z" fill="currentColor"/><path d="M8 15V2M16 15V5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M3.5 4H12.5V13H3.5Z" fill="currentColor"/><path d="M5.5 6l5 5M10.5 6l-5 5" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/>`,
    gold: `<path d="M3 17L7 11L13 10L19 13L21 18L14 21L6 20Z" fill="#ffd34d" stroke="#8a5d00" stroke-width="1.2"/><path d="M7 11L13 10L12 15L7 15Z" fill="#fff0a8"/><path d="M17 3l1.2 2.8L21 7l-2.8 1.2L17 11l-1.2 -2.8L13 7l2.8 -1.2z" fill="#ffd34d" stroke="#8a5d00" stroke-width=".8"/>`,
    island: `<path d="M2 18q5 -3 10 0t10 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M5 15C6 10 9 8 12 8S18 10 19 15Z" fill="currentColor"/><path d="M12 8V3M12 3c-3 0 -4 2 -5 3M12 3c3 0 4 2 5 3" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/>`,
    fog: `<path d="M3 8h13M6 12h15M3 16h12M8 20h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
    army: `<path d="M5 3l14 14M19 3L5 17" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M3 18l3 3M21 18l-3 3" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>`,
    devcard: `<rect x="4" y="2.5" width="16" height="19" rx="2.5" fill="currentColor"/><path d="M12 6.5l1.6 3.4l3.6 .4l-2.7 2.5l.8 3.6L12 14.6l-3.3 1.8l.8 -3.6l-2.7 -2.5l3.6 -.4z" fill="#fff" opacity=".85"/>`,
    move: `<path d="M3 12h15M14 7l5 5l-5 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 18q3 -2 6 0t6 0" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>`,
  };
  Art.sprite = function () {
    let s = BA.sprite().replace('</svg>', '');
    for (const id in ICONS) s += `<symbol id="i-${id}" viewBox="0 0 24 24">${ICONS[id]}</symbol>`;
    return s + `</svg>`;
  };
  Art.iconSvg = (id, x, y, size) => `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24">${ICONS[id] || ''}</svg>`;
})(typeof globalThis !== 'undefined' ? globalThis : window);
