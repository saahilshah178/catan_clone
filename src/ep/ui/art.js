/* Explorers & Pirates — artwork for the explorers & pirates game, drawn in SVG.
 * The five ordinary land hexes reuse the illustrated terrain of BH.Art. This file adds everything new:
 * open sea, fish shoals (with their die badge), gold fields (a pirate lair until captured), spice farms
 * (with their ability badge), the Council of Catan, the two kinds of unexplored water (parrot waters and
 * goose waters), the pasture printed on the frame, and the pieces: harbor settlements, ships carrying
 * cargo, settlers, crews, the pirate ship in its owner's colours, fish hauls, spice sacks, gold coins,
 * lair tokens, mission markers and the three bonus tiles. Every tile seeds its own little RNG, so no
 * two stretches of water look alike. Everything is drawn around (0,0) at hex radius Art.R (60). */
(function (root) {
  'use strict';
  const BH = root.BH;
  const EP = (root.EP = root.EP || {});
  const BA = BH.Art;
  const Art = (EP.Art = {});
  const R = BA.R;
  Art.R = R;
  Art.COLORS = BA.COLORS;
  Art.hexPoints = BA.hexPoints;
  Art.settlement = BA.settlement;

  function rng(seed) {
    let s = (seed * 2971215073) >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), s | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  Art.rng = rng;
  const f = (n) => Math.round(n * 10) / 10;
  const inHex = (x, y, m) => {
    const ax = Math.abs(x), ay = Math.abs(y), h = R - (m || 0);
    return ax < h * 0.866 && ay < h - ax * 0.577;
  };
  const clear = (x, y, r) => x * x + (y - 2) * (y - 2) < r * r;
  const BG = (id) => `<rect x="-62" y="-62" width="124" height="124" fill="url(#ep-g-${id})"/>`;

  // ------------------------------------------------------------ water
  // rows of small curling crests; each row bobs on its own beat (CSS: .ep-swell)
  function crests(rand, stroke, rows, opts) {
    opts = opts || {};
    let s = '';
    for (let row = 0; row < rows; row++) {
      const y = -50 + row * (100 / (rows - 1 || 1)) + (rand() - 0.5) * 6;
      let d = '';
      let x = -66 + rand() * 14;
      while (x < 60) {
        const w = 8 + rand() * 7;
        if (rand() < 0.6 && inHex(x + w / 2, y, 6) && !(opts.quiet && clear(x + w / 2, y, opts.quiet))) {
          d += `M${f(x)} ${f(y)}q${f(w / 4)} ${f(-4)} ${f(w / 2)} 0q${f(w / 4)} ${f(-2.6)} ${f(w / 2)} ${f(1.4)}`;
        }
        x += w + 7 + rand() * 12;
      }
      if (d) s += `<g class="ep-swell" style="animation-delay:${f(-rand() * 6)}s"><path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.6" stroke-linecap="round"/></g>`;
    }
    return s;
  }

  function sea(rand) {
    let s = BG('sea');
    for (let i = 0; i < 4; i++) {
      const x = (rand() - 0.5) * 90, y = (rand() - 0.5) * 90;
      s += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(14 + rand() * 12)}" ry="${f(4 + rand() * 4)}" fill="#7cc3d2" opacity=".3"/>`;
    }
    s += crests(rand, 'rgba(255,255,255,.55)', 6);
    for (let i = 0; i < 5; i++) {
      const x = (rand() - 0.5) * 96, y = (rand() - 0.5) * 96;
      if (inHex(x, y, 6)) s += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(0.8 + rand() * 0.8)}" fill="rgba(255,255,255,.55)"/>`;
    }
    return s;
  }

  // a fish shoal: darker water over a sandy reef, rocks with foam, a school of fish circling
  function fishFish(x, y, s, a, col) {
    return `<g transform="translate(${f(x)},${f(y)}) rotate(${f(a)}) scale(${f(s)})">` +
      `<path d="M-6 0C-3 -3.6 3 -3.6 6 0C3 3.6 -3 3.6 -6 0Z" fill="${col}"/><path d="M-5.5 0L-10 -3.4V3.4Z" fill="${col}"/>` +
      `<circle cx="3.4" cy="-.6" r=".8" fill="#0d2a35"/></g>`;
  }
  function shoal(rand) {
    let s = BG('shoal');
    // the pale reef ring
    s += `<ellipse cx="0" cy="6" rx="44" ry="34" fill="none" stroke="#6fb6b5" stroke-width="10" opacity=".5"/>`;
    s += `<ellipse cx="0" cy="6" rx="44" ry="34" fill="none" stroke="#9fd8cf" stroke-width="2" stroke-dasharray="3 6" opacity=".7"/>`;
    s += crests(rand, 'rgba(210,240,245,.42)', 6, { quiet: 26 });
    // rocks with a collar of foam
    const rock = (x, y, w) =>
      `<ellipse cx="${f(x)}" cy="${f(y + 2)}" rx="${f(w * 1.5)}" ry="${f(w * 0.6)}" fill="rgba(255,255,255,.5)"/>` +
      `<path d="M${f(x - w)} ${f(y + 2)}Q${f(x - w * 0.6)} ${f(y - w)} ${f(x)} ${f(y - w * 0.9)}Q${f(x + w)} ${f(y - w * 0.7)} ${f(x + w)} ${f(y + 2)}Z" fill="#5b6770" stroke="#2c3439" stroke-width=".9"/>`;
    s += rock(-36, 30, 6) + rock(38, 22, 5) + rock(-30, -16, 4);
    // the school
    const cols = ['#d9eef0', '#bfe1e6', '#f0d27a'];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rand() * 0.4;
      const rr = 34 + rand() * 8;
      const x = Math.cos(a) * rr, y = 6 + Math.sin(a) * rr * 0.72;
      if (!inHex(x, y, 10)) continue;
      s += fishFish(x, y, 0.9 + rand() * 0.4, (a * 180) / Math.PI + 90, cols[i % 3]);
    }
    // a net float
    s += `<path d="M30 -18v-6" stroke="#3a2a14" stroke-width="1.2"/><circle cx="30" cy="-17" r="3.6" fill="#e2563a" stroke="#5a1a0c" stroke-width="1"/>`;
    return s;
  }

  // ------------------------------------------------------------ unexplored waters
  function parrotBird(x, y, sc, flip) {
    const k = flip ? -1 : 1;
    return `<g transform="translate(${f(x)},${f(y)}) scale(${f(sc * k)},${f(sc)})">` +
      `<path d="M-4 2C-10 6 -15 12 -19 19M-3 3C-8 8 -11 14 -13 21" stroke="#2f6fd0" stroke-width="2.2" stroke-linecap="round" fill="none"/>` +
      `<path d="M-5 1C-11 4 -17 9 -21 14" stroke="#d93a2e" stroke-width="2.4" stroke-linecap="round" fill="none"/>` +
      `<ellipse cx="0" cy="0" rx="8" ry="4.6" transform="rotate(-24)" fill="#2fa55a"/>` +
      `<path d="M-2 -1C-6 -9 -2 -15 5 -17C3 -11 4 -6 3 -1Z" fill="#1f8a47"/><path d="M0 -6C1 -10 3 -13 5 -15" stroke="#f2c335" stroke-width="1.4" fill="none"/>` +
      `<circle cx="7" cy="-4.4" r="3.8" fill="#e8463a"/><circle cx="8" cy="-5.2" r=".9" fill="#111"/>` +
      `<path d="M10.2 -5.8C13.2 -5.8 13.8 -3 12 -1.2C12 -2.8 11.2 -3.6 10 -3.4Z" fill="#f4e6c4" stroke="#3a2a14" stroke-width=".6"/></g>`;
  }
  function gooseBird(x, y, sc, flip) {
    const k = flip ? -1 : 1;
    return `<g transform="translate(${f(x)},${f(y)}) scale(${f(sc * k)},${f(sc)})">` +
      `<path d="M-4 0C-8 -8 -14 -11 -20 -10C-14 -6 -10 -2 -6 2Z" fill="#5e4e3e"/>` +
      `<path d="M-1 0C-2 -10 2 -16 8 -18C5 -11 5 -5 4 1Z" fill="#6e5c48"/>` +
      `<ellipse cx="0" cy="1" rx="9" ry="3.8" fill="#9c8a72" stroke="#4a3d30" stroke-width=".6"/><path d="M-9 1L-13 -1L-12 3Z" fill="#3a3129"/>` +
      `<path d="M7 0C10 -1 12 -2 15 -2" stroke="#2a241e" stroke-width="2.4" stroke-linecap="round"/>` +
      `<circle cx="16" cy="-2.4" r="2.3" fill="#2a241e"/><path d="M15 -1.6l2 -.2" stroke="#f3efe6" stroke-width="1.2"/>` +
      `<path d="M18 -2.6l3 .6l-3 .8Z" fill="#e8892c"/></g>`;
  }
  function mist(rand, n) {
    let s = '';
    for (let i = 0; i < n; i++) {
      const x = (rand() - 0.5) * 110, y = -54 + i * (110 / n) + (rand() - 0.5) * 6;
      s += `<g class="ep-mist" style="animation-delay:${f(-rand() * 9)}s"><ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(24 + rand() * 20)}" ry="${f(5 + rand() * 4)}" fill="#ffffff" opacity="${f(0.2 + rand() * 0.22)}"/></g>`;
    }
    return s;
  }
  function parrotWaters(rand) {
    let s = BG('parrot');
    s += crests(rand, 'rgba(255,255,255,.35)', 5);
    s += mist(rand, 8);
    s += parrotBird(-26, -30, 0.9, false) + parrotBird(30, 34, 0.75, true);
    s += `<circle r="22" fill="rgba(240,250,236,.82)" stroke="#2f8a4c" stroke-width="2"/><circle r="18.5" fill="none" stroke="#2f8a4c" stroke-width=".8" stroke-dasharray="2 3"/>` +
      parrotBird(-1, 2, 1.05, false);
    return s;
  }
  function gooseWaters(rand) {
    let s = BG('goose');
    s += crests(rand, 'rgba(255,255,255,.38)', 5);
    s += mist(rand, 8);
    // a skein in a V, flying across the mist
    const v = [[-34, -36], [-24, -30], [-14, -24], [-24, -42], [-14, -48]];
    for (const [x, y] of v) s += gooseBird(x + 8, y + 6, 0.42, false);
    s += gooseBird(28, 36, 0.62, true);
    s += `<circle r="22" fill="rgba(253,244,232,.85)" stroke="#d0702a" stroke-width="2"/><circle r="18.5" fill="none" stroke="#d0702a" stroke-width=".8" stroke-dasharray="2 3"/>` +
      gooseBird(-4, 5, 1.0, false);
    return s;
  }

  // ------------------------------------------------------------ gold field
  // an ochre valley of rock and scree, a mine adit with timber props, nuggets in the gravel
  function gold(rand) {
    let s = BG('gold');
    for (let i = 0; i < 9; i++) {
      const x = (rand() - 0.5) * 100, y = (rand() - 0.5) * 100;
      s += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(8 + rand() * 10)}" ry="${f(4 + rand() * 4)}" fill="#a87a2a" opacity=".42"/>`;
    }
    const crag = (x, y, w, h) =>
      `<path d="M${f(x - w)} ${f(y)}L${f(x - w * 0.4)} ${f(y - h)}L${f(x + w * 0.2)} ${f(y - h * 0.8)}L${f(x + w)} ${f(y)}Z" fill="#9a7d52" stroke="#4d3a1e" stroke-width="1"/>` +
      `<path d="M${f(x + w * 0.2)} ${f(y - h * 0.8)}L${f(x + w)} ${f(y)}L${f(x)} ${f(y)}Z" fill="#6c5533"/>`;
    s += crag(-30, -22, 18, 22) + crag(30, -26, 16, 18) + crag(-38, 44, 12, 14) + crag(40, 40, 10, 12);
    // the adit, in the left crag
    s += `<path d="M-38 -22v-9a5.5 5.5 0 0 1 11 0v9z" fill="#20160c"/><path d="M-39.5 -22v-10h14v10" fill="none" stroke="#7a4f22" stroke-width="2"/>`;
    // a cart track running out of the adit
    s += `<path d="M-33 -21C-28 -10 -40 0 -46 10" fill="none" stroke="#5a3d1c" stroke-width="3.2" stroke-dasharray="1.2 2.6"/>`;
    // nuggets and glints
    for (let i = 0; i < 16; i++) {
      const x = (rand() - 0.5) * 98, y = (rand() - 0.5) * 98;
      if (!inHex(x, y, 7) || clear(x, y, 25)) continue;
      const r = 1.6 + rand() * 2.2;
      s += `<path d="M${f(x - r)} ${f(y)}L${f(x - r * 0.3)} ${f(y - r)}L${f(x + r)} ${f(y - r * 0.4)}L${f(x + r * 0.6)} ${f(y + r * 0.8)}L${f(x - r * 0.5)} ${f(y + r * 0.7)}Z" fill="#ffd34d" stroke="#8a5d00" stroke-width=".7"/>`;
      if (rand() < 0.3) s += `<path d="M${f(x + r + 1)} ${f(y - r - 3)}l1 2.4l2.4 1l-2.4 1l-1 2.4l-1 -2.4l-2.4 -1l2.4 -1z" fill="#fffbe0"/>`;
    }
    // a pick leaning on a rock
    s += `<g transform="translate(34 6) rotate(-30)"><path d="M0 -12V12" stroke="#6b4324" stroke-width="2.4" stroke-linecap="round"/><path d="M-8 -11Q0 -16 8 -11" fill="none" stroke="#5c6670" stroke-width="2.6" stroke-linecap="round"/></g>`;
    return s;
  }

  // ------------------------------------------------------------ spice farm
  function palm(x, y, h, flip) {
    const k = flip ? -1 : 1;
    let s = `<path d="M${f(x)} ${f(y)}Q${f(x + 3 * k)} ${f(y - h * 0.5)} ${f(x + 1 * k)} ${f(y - h)}" stroke="#7a5230" stroke-width="2.6" fill="none" stroke-linecap="round"/>`;
    const tx = x + 1 * k, ty = y - h;
    for (const [dx, dy] of [[-11, 3], [-8, -5], [0, -9], [8, -5], [11, 3]]) {
      s += `<path d="M${f(tx)} ${f(ty)}Q${f(tx + dx * 0.6)} ${f(ty + dy - 4)} ${f(tx + dx)} ${f(ty + dy)}" stroke="#2d8a3c" stroke-width="3.2" fill="none" stroke-linecap="round"/>`;
    }
    return s + `<circle cx="${f(tx)}" cy="${f(ty + 1.5)}" r="1.8" fill="#6b4a1e"/>`;
  }
  function hut(x, y, sc) {
    return `<g transform="translate(${f(x)},${f(y)}) scale(${f(sc)})">` +
      `<rect x="-7" y="-2" width="14" height="9" fill="#b78a52" stroke="#4a2e12" stroke-width="1"/>` +
      `<rect x="-2" y="2" width="4" height="5" fill="#3a220c"/>` +
      `<path d="M-11 -1L0 -13L11 -1Z" fill="#d7b25e" stroke="#6b4a1e" stroke-width="1" stroke-linejoin="round"/>` +
      `<path d="M-7 -4l3 -3M-2 -6l3 -3M3 -4l3 -3" stroke="#a9843c" stroke-width=".8"/></g>`;
  }
  function spiceBush(x, y, rand) {
    const reds = ['#d8442b', '#e5782a', '#b52f3a', '#f0a43a'];
    let s = `<ellipse cx="${f(x)}" cy="${f(y)}" rx="6" ry="4.4" fill="#2f7d38"/><ellipse cx="${f(x - 1)}" cy="${f(y - 1)}" rx="3.6" ry="2.4" fill="#43a04a"/>`;
    for (let i = 0; i < 4; i++) s += `<circle cx="${f(x + (rand() - 0.5) * 9)}" cy="${f(y + (rand() - 0.5) * 6)}" r="1.2" fill="${reds[Math.floor(rand() * 4)]}"/>`;
    return s;
  }
  function spice(rand) {
    let s = BG('spice');
    for (let i = 0; i < 8; i++) {
      const x = (rand() - 0.5) * 100, y = (rand() - 0.5) * 100;
      s += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(10 + rand() * 10)}" ry="${f(5 + rand() * 5)}" fill="#1c5a2a" opacity=".45"/>`;
    }
    // terraced rows of spice bushes on both flanks
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 3; i++) {
        s += spiceBush(-44 + i * 9 + row * 3, -2 + row * 11, rand);
        s += spiceBush(26 + i * 9 - row * 3, -2 + row * 11, rand);
      }
    }
    s += palm(-26, -24, 22, false) + palm(34, -18, 20, true) + palm(-4, 52, 16, false);
    s += hut(-36, 42, 1) + hut(30, 44, 0.9);
    return s;
  }

  // ------------------------------------------------------------ the Council of Catan
  function anchorMark(x, y, sc) {
    return `<g transform="translate(${f(x)},${f(y)}) scale(${f(sc || 1)})"><circle r="8.6" fill="#f6efdc" stroke="#3a2a14" stroke-width="1.4"/>` +
      `<g fill="none" stroke="#1f3b52" stroke-width="1.7" stroke-linecap="round"><circle cy="-4.4" r="1.6"/><path d="M0 -2.8V5.6M-3.2 -.6h6.4M-5 1.8c.4 2.8 2.4 4.2 5 4.2s4.6 -1.4 5 -4.2"/></g></g>`;
  }
  Art.anchorMark = anchorMark;
  function council(rand) {
    let s = BG('sea');
    s += crests(rand, 'rgba(255,255,255,.5)', 6, { quiet: 40 });
    // the island: sand and grass
    let d = '';
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const k = 0.9 + rand() * 0.16;
      d += (i ? 'L' : 'M') + f(Math.cos(a) * 40 * k) + ' ' + f(Math.sin(a) * 30 * k);
    }
    s += `<path d="${d}Z" fill="rgba(255,255,255,.4)" transform="scale(1.12)"/><path d="${d}Z" fill="#e9d29a"/><path d="${d}Z" fill="#8cc155" transform="scale(.78)"/>`;
    // piers to the two anchorages
    s += `<path d="M0 -20V-42M0 20V42" stroke="#7a5a30" stroke-width="5"/><path d="M0 -20V-42M0 20V42" stroke="#b58a52" stroke-width="3" stroke-dasharray="2 1.4"/>`;
    // the council hall: steps, columns, pediment, dome and flag
    s += `<g transform="translate(0 2)">` +
      `<rect x="-20" y="8" width="40" height="4" fill="#d9d0bb" stroke="#4b4334" stroke-width=".9"/><rect x="-17" y="5" width="34" height="3.4" fill="#ece5d2" stroke="#4b4334" stroke-width=".9"/>` +
      `<rect x="-14" y="-7" width="28" height="12" fill="#f6f1e2" stroke="#4b4334" stroke-width=".9"/>` +
      `<path d="M-10 -7v12M-4 -7v12M4 -7v12M10 -7v12" stroke="#b9b09a" stroke-width="2"/>` +
      `<path d="M-17 -7L0 -16L17 -7Z" fill="#efe8d6" stroke="#4b4334" stroke-width=".9" stroke-linejoin="round"/>` +
      `<path d="M-7 -14a7 7 0 0 1 14 0Z" fill="#4b8fb5" stroke="#1f3b52" stroke-width=".9"/>` +
      `<path d="M0 -21V-31" stroke="#3a2a14" stroke-width="1.2"/><path d="M0 -31L9 -28.5L0 -26Z" fill="#d0702a" stroke="#3a2a14" stroke-width=".7"/></g>`;
    s += palm(-30, 8, 13, false) + palm(31, 10, 12, true);
    // the anchorages, at the top and bottom corners
    s += anchorMark(0, -46, 1) + anchorMark(0, 46, 1);
    return s;
  }

  const OWN = { sea, fish: shoal, gold, spice, council, parrot: parrotWaters, goose: gooseWaters };
  const cache = {};
  const edgeLand = () =>
    `<polygon points="${BA.hexPoints(R - 1.5)}" fill="none" stroke="rgba(20,30,30,.55)" stroke-width="2.2" stroke-linejoin="round"/>` +
    `<polygon points="${BA.hexPoints(R - 4)}" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="1.4" stroke-linejoin="round"/>`;
  const edgeWater = () => `<polygon points="${BA.hexPoints(R - 0.6)}" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="1"/>`;

  // terrain: forest | hills | pasture | fields | mountains | sea | fish | gold | spice | council |
  //          parrot | goose (unexplored backs) | frame-pasture (the pasture printed on the frame)
  Art.tile = function (terrain, seed) {
    const key = terrain + ':' + seed;
    if (cache[key]) return cache[key];
    let out;
    if (terrain === 'frame-pasture') {
      out = BA.tile('pasture', seed) +
        `<polygon points="${BA.hexPoints(R - 7)}" fill="none" stroke="#e9d9a8" stroke-width="1.6" stroke-dasharray="5 3" opacity=".9"/>`;
    } else if (!OWN[terrain]) {
      out = BA.tile(terrain, seed);
    } else {
      const water = terrain === 'sea' || terrain === 'fish' || terrain === 'parrot' || terrain === 'goose';
      out = `<g clip-path="url(#bh-hexclip)">${OWN[terrain](rng(seed + 31))}</g>` + (water ? edgeWater() : edgeLand());
    }
    cache[key] = out;
    return out;
  };

  // ------------------------------------------------------------ badges printed on new hexes
  // a die face, 1..6 (fish shoals, Pirate Bonus)
  function dieFace(n, x, y, size, opts) {
    opts = opts || {};
    const h = size / 2, p = size * 0.25, r = size * 0.09;
    const spots = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
      5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[n] || [];
    let s = `<g transform="translate(${f(x)},${f(y)})"><rect x="${f(-h)}" y="${f(-h)}" width="${f(size)}" height="${f(size)}" rx="${f(size * 0.2)}" fill="${opts.fill || '#fffdf6'}" stroke="${opts.line || '#23201a'}" stroke-width="1.2"/>`;
    for (const [a, b] of spots) s += `<circle cx="${f(a * p)}" cy="${f(b * p)}" r="${f(r)}" fill="${opts.pip || '#23201a'}"/>`;
    return s + `</g>`;
  }
  Art.dieFace = dieFace;

  // the badge of a fish shoal: the number it fills on, as a die
  Art.shoalBadge = function (n) {
    return `<g class="ep-badge"><title>Fish shoal ${n}: a fish haul appears here when the fish roll shows ${n}</title>` +
      `<circle cy="-33" r="12.5" fill="rgba(13,42,53,.55)"/>` + dieFace(n, 0, -33, 17) + `</g>`;
  };

  // small icons for badges (drawn around 0,0, about 14 units across)
  function miniShip(fill, sail) {
    return `<path d="M-7 1.5H7L5 5.5H-5Z" fill="${fill}" stroke="#1d1a14" stroke-width=".8" stroke-linejoin="round"/>` +
      `<path d="M0 1.5V-7" stroke="#1d1a14" stroke-width=".9"/><path d="M.8 -6.6C4.6 -5 5.4 -1.6 4.8 .8H.8Z" fill="${sail}" stroke="#1d1a14" stroke-width=".6"/>` +
      `<path d="M-.8 -5C-3.6 -3.4 -4.2 -1 -4 .8H-.8Z" fill="${sail}" stroke="#1d1a14" stroke-width=".6"/>`;
  }
  function miniCoin(x, y, r) {
    return `<g transform="translate(${f(x)},${f(y)})"><circle r="${r}" fill="#f2c33b" stroke="#7a5200" stroke-width=".9"/><circle r="${f(r * 0.66)}" fill="none" stroke="#b9860f" stroke-width=".7"/></g>`;
  }
  // the ability badge of a spice farm: Swift Voyage (ship +1), Pirate Bonus (die 5 or 4 -> pirate ship),
  // Fast Gold (1 card of any kind : 1 gold)
  Art.spiceBadge = function (kind, bonus) {
    const N = (EP.SPICE && EP.SPICE[kind]) || { name: kind, text: '' };
    let inner = '';
    if (kind === 'swift') {
      inner = `<g transform="translate(-9 1)">${miniShip('#8a5a2b', '#f6eedb')}</g><text x="8" y="5" text-anchor="middle" class="ep-badge-t">+1</text>`;
    } else if (kind === 'pirate') {
      inner = dieFace(bonus || 5, -12, 0, 12) + `<path d="M-4 0h6M0 -2.6l2.6 2.6l-2.6 2.6" fill="none" stroke="#23201a" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<g transform="translate(12 1)">${miniShip('#1d1f24', '#3a3d44')}</g>`;
    } else {
      inner = `<rect x="-19" y="-6.5" width="9" height="12.5" rx="1.6" fill="#fffdf6" stroke="#23201a" stroke-width=".9"/><text x="-14.5" y="3.4" text-anchor="middle" class="ep-badge-q">?</text>` +
        `<text x="-4" y="4" text-anchor="middle" class="ep-badge-t">:</text>` + miniCoin(8, 0, 6.2) +
        `<text x="8" y="2.6" text-anchor="middle" class="ep-badge-c">1</text>`;
    }
    return `<g class="ep-badge" transform="translate(0 -34)"><title>${N.name}${kind === 'pirate' && bonus ? ' (' + bonus + ')' : ''}: ${N.text}</title>` +
      `<rect x="-24" y="-10" width="48" height="20" rx="6" fill="#fbf3dc" stroke="#5a3d1c" stroke-width="1.4"/>${inner}</g>`;
  };

  // ------------------------------------------------------------ number disc: cream, red 6s and 8s, pip dots
  Art.disc = function (num, opts) {
    if (!num) return '';
    opts = opts || {};
    const pips = 6 - Math.abs(7 - num); // 2 and 12: 1 ... 6 and 8: 5 (also when BH.PIPS is not loaded)
    const hot = num === 6 || num === 8;
    let dots = '';
    for (let i = 0; i < pips; i++) dots += `<circle cx="${f((i - (pips - 1) / 2) * 3.6)}" cy="9.6" r="1.35" class="ep-dot"/>`;
    return `<g class="ep-disc${hot ? ' hot' : ''}${opts.pulse ? ' pulse' : ''}"${opts.at ? ` transform="translate(${opts.at})"` : ''}>` +
      `<circle cy="1.8" r="17.6" class="ep-disc-edge"/><circle r="17.2" class="ep-disc-bg"/><circle r="14.4" class="ep-disc-rim"/>` +
      `<text y="${hot ? 4.4 : 4}" text-anchor="middle" class="ep-disc-num">${num}</text>${dots}</g>`;
  };

  // ------------------------------------------------------------ defs
  Art.defs = function () {
    const grad = (id, a, b) => `<linearGradient id="${id}" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
    return BA.defs() +
      `<defs>` +
      grad('ep-g-sea', '#4fa8bf', '#3a8fa9') +
      grad('ep-g-shoal', '#2a6f8e', '#1d5876') +
      grad('ep-g-parrot', '#c9e6d2', '#9fcfb4') +
      grad('ep-g-goose', '#f6dcc0', '#e9b98f') +
      grad('ep-g-gold', '#d3a95a', '#b88b3c') +
      grad('ep-g-spice', '#3f8d45', '#2b6f35') +
      grad('ep-g-frame', '#173d57', '#0f2c42') +
      grad('ep-g-plaque', '#fbf3dc', '#ecdcb4') +
      `<pattern id="ep-frame-waves" width="54" height="30" patternUnits="userSpaceOnUse">` +
      `<path d="M3 10q7 -6 14 0t14 0" fill="none" stroke="rgba(160,210,230,.16)" stroke-width="1.5" stroke-linecap="round"/>` +
      `<path d="M29 25q7 -6 14 0t14 0" fill="none" stroke="rgba(160,210,230,.16)" stroke-width="1.5" stroke-linecap="round"/>` +
      `</pattern>` +
      `</defs>`;
  };

  // ------------------------------------------------------------ pieces (drawn around 0,0)
  // a harbor settlement: a bigger, two-storey warehouse on a timber quay, with a crane over the water
  Art.harbor = function (c) {
    return `<g filter="url(#bh-shadow)">` +
      `<path d="M-16 9H16V13H-16Z" fill="#8a6136" stroke="#2f1d0c" stroke-width="1.3"/><path d="M-12 13v3M-3 13v3M6 13v3M14 13v3" stroke="#2f1d0c" stroke-width="1.6"/>` +
      `<path d="M10 9V-17" stroke="#3a2a14" stroke-width="2.2" stroke-linecap="round"/><path d="M10 -17L22 -12" stroke="#3a2a14" stroke-width="2" stroke-linecap="round"/>` +
      `<path d="M10 -12L22 -12" stroke="#3a2a14" stroke-width=".9"/><path d="M21 -12V-5" stroke="#3a2a14" stroke-width=".8"/><path d="M19 -5h4v3h-4z" fill="#7a5a30" stroke="#3a2a14" stroke-width=".7"/>` +
      `<path d="M-13 9V-4L-3 -14L7 -4V9Z" fill="${c.fill}" stroke="${c.line}" stroke-width="1.8" stroke-linejoin="round"/>` +
      `<path d="M-3 -14L7 -4V9H-3Z" fill="${c.dark}" opacity=".5"/>` +
      `<path d="M-13 -4L-3 -14L7 -4" fill="none" stroke="${c.line}" stroke-width="3.2" stroke-linejoin="round" opacity=".35"/>` +
      `<rect x="-8" y="1" width="6" height="8" fill="${c.line}" opacity=".8"/><rect x="0" y="-5" width="4" height="4" fill="${c.line}" opacity=".7"/>` +
      `<circle cx="-3" cy="-7.5" r="2.2" fill="none" stroke="${c.line}" stroke-width="1.1" opacity=".75"/>` +
      `</g>`;
  };

  // a settler: a figure with a wide hat and a bundle on a staff (a large piece)
  Art.settler = function (c) {
    return `<g filter="url(#bh-shadow)">` +
      `<path d="M7 -8L-1 9" stroke="#5b3d22" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="-9" r="3.6" fill="#d8c3a0" stroke="#4a3520" stroke-width=".9"/>` +
      `<path d="M-6 10C-6 1 -4 -3 0 -3C4 -3 6 1 6 10Z" fill="${c.fill}" stroke="${c.line}" stroke-width="1.4" stroke-linejoin="round"/>` +
      `<circle cy="-7" r="3.6" fill="${c.fill}" stroke="${c.line}" stroke-width="1.3"/>` +
      `<path d="M-6.5 -9.4H6.5M-3.2 -9.4C-3.2 -13 3.2 -13 3.2 -9.4" fill="${c.dark}" stroke="${c.line}" stroke-width="1.2" stroke-linecap="round"/>` +
      `</g>`;
  };
  // a crew: a smaller pawn with a sailor's bandana
  Art.crew = function (c) {
    return `<g filter="url(#bh-shadow)">` +
      `<path d="M-4.6 7C-4.6 0 -3 -2.6 0 -2.6C3 -2.6 4.6 0 4.6 7Z" fill="${c.fill}" stroke="${c.line}" stroke-width="1.3" stroke-linejoin="round"/>` +
      `<circle cy="-5.6" r="3.1" fill="${c.fill}" stroke="${c.line}" stroke-width="1.2"/>` +
      `<path d="M-3.1 -6.6H3.1" stroke="${c.text === '#ffffff' ? '#ffffff' : c.line}" stroke-width="1.5"/><path d="M3 -6.6l2.4 1.2" stroke="${c.text === '#ffffff' ? '#ffffff' : c.line}" stroke-width="1.1" stroke-linecap="round"/>` +
      `<path d="M-4.4 2.4H4.4" stroke="${c.line}" stroke-width=".9" opacity=".6"/>` +
      `</g>`;
  };
  // a fish haul token: a round token with two fish (a large piece)
  Art.fishHaul = function () {
    return `<g filter="url(#bh-shadow)"><circle cy="1.2" r="11" fill="#1d4e63"/><circle r="11" fill="#dbeef2" stroke="#1d4e63" stroke-width="1.6"/>` +
      fishFish(-1, -3.4, 1.05, 0, '#3f8fb0') + fishFish(1, 3.6, 1.05, 180, '#e0a03a') + `</g>`;
  };
  // a spice sack: a tied burlap sack with red spice at its mouth (a small piece)
  Art.spiceSack = function () {
    return `<g filter="url(#bh-shadow)">` +
      `<path d="M-6 8C-8.4 3 -7 -2 -3.4 -4.4H3.4C7 -2 8.4 3 6 8Z" fill="#c9a26a" stroke="#4a3018" stroke-width="1.2" stroke-linejoin="round"/>` +
      `<path d="M-3.4 -4.4L-4.6 -7.4H4.6L3.4 -4.4" fill="#b88d55" stroke="#4a3018" stroke-width="1"/><ellipse cy="-7.4" rx="4.6" ry="1.5" fill="#c8402a" stroke="#4a3018" stroke-width=".8"/>` +
      `<path d="M-3.8 -4.4H3.8" stroke="#7a2a1a" stroke-width="1.4"/><path d="M-3 2l6 0M-2 5h4" stroke="#8a6534" stroke-width=".8"/></g>`;
  };
  // a gold coin worth n (1 or 3)
  Art.coin = function (n) {
    const big = n >= 3;
    const r = big ? 9.5 : 7.6;
    return `<g filter="url(#bh-shadow)"><circle cy="1.4" r="${r}" fill="#9a6a00"/><circle r="${r}" fill="#f2c33b" stroke="#7a5200" stroke-width="1.2"/>` +
      `<circle r="${f(r - 2.4)}" fill="none" stroke="#c99512" stroke-width="1"/>` +
      `<text y="${big ? 4 : 3.4}" text-anchor="middle" class="ep-coin-n${big ? ' big' : ''}">${n}</text></g>`;
  };
  // a pirate lair token (face down: the lair; face up it is a number disc, see Art.disc)
  Art.lairToken = function () {
    return `<g class="ep-lair" filter="url(#bh-shadow)">` +
      `<circle cy="1.8" r="19" fill="#2a1408"/><circle r="19" fill="#6e2a1e" stroke="#2a1408" stroke-width="1.6"/><circle r="16" fill="none" stroke="#c9a26a" stroke-width="1" stroke-dasharray="2.4 2"/>` +
      // the fort: a stockade wall with a gate and two towers
      `<path d="M-12 11V0h3v-3h3v3h4v-4h4v4h4v-3h3v3h3V11Z" fill="#e6d8b6" stroke="#2a1408" stroke-width="1"/>` +
      `<path d="M-2.6 11V6a2.6 2.6 0 0 1 5.2 0V11Z" fill="#2a1408"/>` +
      // the flag with a skull
      `<path d="M-1 -3V-15" stroke="#e6d8b6" stroke-width="1.3"/><path d="M-1 -15H10V-7H-1Z" fill="#141414" stroke="#e6d8b6" stroke-width=".7"/>` +
      `<circle cx="4.5" cy="-12" r="2.2" fill="#e6d8b6"/><rect x="3.3" y="-10.4" width="2.4" height="1.6" fill="#e6d8b6"/>` +
      `<circle cx="3.7" cy="-12.1" r=".55" fill="#141414"/><circle cx="5.3" cy="-12.1" r=".55" fill="#141414"/>` +
      `<path d="M1.5 -8.6l6 0" stroke="#e6d8b6" stroke-width=".7"/></g>`;
  };
  // a player's mission marker: a coloured cylinder seen from the side (stackable)
  Art.missionMarker = function (c) {
    return `<g><ellipse cy="3.2" rx="9" ry="3.8" fill="${c.dark}" stroke="${c.line}" stroke-width="1.1"/>` +
      `<path d="M-9 0V3.2A9 3.8 0 0 0 9 3.2V0" fill="${c.dark}" stroke="${c.line}" stroke-width="1.1"/>` +
      `<ellipse rx="9" ry="3.8" fill="${c.fill}" stroke="${c.line}" stroke-width="1.1"/></g>`;
  };

  // ships ------------------------------------------------------------
  // cargo standing on deck: 'settler' | 'crew' | 'fish' | 'spice' in colours c
  function cargoPiece(k, c, x, y, sc) {
    const inner = k === 'settler' ? Art.settler(c) : k === 'crew' ? Art.crew(c) : k === 'fish' ? Art.fishHaul() : k === 'spice' ? Art.spiceSack() : '';
    return `<g transform="translate(${f(x)},${f(y)}) scale(${f(sc)})">${inner}</g>`;
  }
  Art.cargoPiece = (k, c) => cargoPiece(k, c, 0, 0, 1);
  // a player's ship: a hull in the player's colour, a cream sail with a colour band, up to two cargo slots
  // on deck (fore and aft of the mast). opts: { flip, cargo: [...] }
  Art.ship = function (c, opts) {
    opts = opts || {};
    const cargo = opts.cargo || [];
    const flip = opts.flip ? ' transform="scale(-1,1)"' : '';
    let deck = '';
    const big = cargo.find((k) => k === 'settler' || k === 'fish');
    if (big) deck += cargoPiece(big, c, big === 'fish' ? 9 : 9, big === 'fish' ? -5 : -8, big === 'fish' ? 0.62 : 0.78);
    else {
      const sm = cargo.filter((k) => k === 'crew' || k === 'spice');
      if (sm[0]) deck += cargoPiece(sm[0], c, 9.5, sm[0] === 'crew' ? -5 : -4, 0.85);
      if (sm[1]) deck += cargoPiece(sm[1], c, -9.5, sm[1] === 'crew' ? -5 : -4, 0.85);
    }
    return `<g filter="url(#bh-shadow)"><g${flip}>` +
      `<path d="M2 0V-30" stroke="${c.line}" stroke-width="1.7" stroke-linecap="round"/>` +
      `<path d="M3.4 -29C10 -26 12 -19 11 -14H3.4Z" fill="#f6eedb" stroke="${c.line}" stroke-width="1.2" stroke-linejoin="round"/>` +
      `<path d="M4.4 -23.5C7.8 -22.5 10.2 -21 11.4 -19.5V-17H3.4V-23.6Z" fill="${c.fill}"/>` +
      `<path d="M.6 -27C-5 -24 -7 -18 -6.4 -14H.6Z" fill="#f6eedb" stroke="${c.line}" stroke-width="1.2" stroke-linejoin="round"/>` +
      `<path d="M2 -30L-3 -31.6L2 -33.2Z" fill="${c.fill}" stroke="${c.line}" stroke-width=".7"/>` +
      `</g>${deck}<g${flip}>` +
      `<path d="M-17 0H17L12.5 9H-12.5Z" fill="${c.fill}" stroke="${c.line}" stroke-width="1.6" stroke-linejoin="round"/>` +
      `<path d="M-17 0H17L15.8 2.6H-15.9Z" fill="${c.dark}" opacity=".6"/>` +
      `<path d="M17 0L21 -3.4" stroke="${c.line}" stroke-width="1.4" stroke-linecap="round"/>` +
      `</g></g>`;
  };

  // the pirate ship: black hull and charcoal sails with a skull, the owner's colour on the hull band and pennant
  Art.pirate = function (c) {
    c = c || { fill: '#8a1f2b', dark: '#5a1018', line: '#120d08' };
    return `<g filter="url(#bh-shadow)">` +
      `<path d="M-22 4C-23 -1 -25 -3 -27 -5C-21 -4 -18 -1 -16 2H16C18 -1 21 -4 27 -5C25 -3 23 -1 22 4C18 12 -18 12 -22 4Z" fill="#1d1f24" stroke="#000" stroke-width="1.5" stroke-linejoin="round"/>` +
      `<path d="M-19 6.2H19" stroke="${c.line}" stroke-width="4.6"/><path d="M-19 6.2H19" stroke="${c.fill}" stroke-width="2.8"/>` +
      `<path d="M-6 3V-28M8 3V-21" stroke="#120d08" stroke-width="2" stroke-linecap="round"/>` +
      `<path d="M-17 -25H4C6 -17 6 -10 4 -3H-17C-19 -10 -19 -17 -17 -25Z" fill="#2b2d33" stroke="#0c0d10" stroke-width="1.3"/>` +
      `<path d="M4 -19H17C18.5 -13 18.5 -8 17 -3H4" fill="#25272c" stroke="#0c0d10" stroke-width="1.2"/>` +
      // skull and crossed bones on the main sail
      `<path d="M-12.5 -10l8 6M-4.5 -10l-8 6" stroke="#ece4cf" stroke-width="1.7" stroke-linecap="round"/>` +
      `<circle cx="-8.5" cy="-16" r="4.4" fill="#ece4cf"/><rect x="-10.6" y="-13" width="4.2" height="3" rx=".8" fill="#ece4cf"/>` +
      `<circle cx="-10" cy="-16.4" r="1.1" fill="#1d1f24"/><circle cx="-7" cy="-16.4" r="1.1" fill="#1d1f24"/>` +
      // the owner's pennant
      `<path d="M-6 -28L10 -32L5.5 -27.5L10 -23L-6 -25.5Z" fill="${c.fill}" stroke="${c.line}" stroke-width="1.1" stroke-linejoin="round"/>` +
      `<path d="M8 -3V-21" stroke="${c.line}" stroke-width=".8" opacity=".6"/><path d="M8 -21L16 -23.5L8 -26Z" fill="${c.fill}" stroke="${c.line}" stroke-width=".9"/>` +
      `</g>`;
  };

  // the three bonus tiles: 1 VP each to whoever leads the track
  const TILE_ICON = {
    lairs: `<path d="M-7 5l14 -10M-7 -5l14 10" stroke="#ece4cf" stroke-width="2.2" stroke-linecap="round"/><path d="M-8 6l-2 2M8 6l2 2M-8 -6l-2 -2M8 -6l2 -2" stroke="#ece4cf" stroke-width="2.2" stroke-linecap="round"/>` +
      `<circle cy="-1" r="5.2" fill="#ece4cf"/><rect x="-2.6" y="2.6" width="5.2" height="3.4" rx="1" fill="#ece4cf"/><circle cx="-1.9" cy="-1.4" r="1.3" fill="#1d1f24"/><circle cx="1.9" cy="-1.4" r="1.3" fill="#1d1f24"/>`,
    fish: fishFish(0, -3, 1.5, 0, '#dbeef2') + fishFish(1, 5, 1.2, 180, '#f0d27a'),
    spice: `<g transform="scale(1.25)">${'<path d="M-6 8C-8.4 3 -7 -2 -3.4 -4.4H3.4C7 -2 8.4 3 6 8Z" fill="#c9a26a" stroke="#2a1a0c" stroke-width="1.1"/><path d="M-3.4 -4.4L-4.6 -7.4H4.6L3.4 -4.4" fill="#b88d55" stroke="#2a1a0c" stroke-width=".9"/><ellipse cy="-7.4" rx="4.6" ry="1.5" fill="#e0532f"/>'}</g>`,
  };
  const TILE_BG = { lairs: '#3a2326', fish: '#1d4e63', spice: '#7a3b1c' };
  Art.bonusTile = function (mission, holder) {
    const name = (EP.MISSIONS && EP.MISSIONS[mission] && EP.MISSIONS[mission].tile) || mission;
    return `<g filter="url(#bh-shadow)"><title>${name}: 1 victory point</title>` +
      `<rect x="-20" y="-24" width="40" height="48" rx="6" fill="${TILE_BG[mission] || '#333'}" stroke="${holder ? holder.fill : '#e9d9a8'}" stroke-width="${holder ? 3.4 : 1.6}"/>` +
      `<rect x="-16.5" y="-20.5" width="33" height="41" rx="4" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="1"/>` +
      `<g transform="translate(0 -6)">${TILE_ICON[mission] || ''}</g>` +
      `<path d="M-9 13.5h18" stroke="rgba(255,255,255,.3)" stroke-width="1"/>` +
      `<text y="21" text-anchor="middle" class="ep-tile-vp">1 VP</text></g>`;
  };

  // ------------------------------------------------------------ icons (sprite symbols, 24×24 like BH.Art)
  const ICONS = {
    gold: `<circle cx="12" cy="13" r="8.5" fill="#9a6a00"/><circle cx="12" cy="11.5" r="8.5" fill="#f2c33b" stroke="#7a5200" stroke-width="1.2"/><circle cx="12" cy="11.5" r="5.6" fill="none" stroke="#c99512" stroke-width="1.1"/><path d="M10.4 8.6l2 -1.2v8" stroke="#7a5200" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
    ship: `<path d="M3 15H21L18 21H6Z" fill="currentColor"/><path d="M12 15V2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M13.5 3C18 5 19.5 10 19 13.5H13.5Z" fill="currentColor"/><path d="M10.5 5.5C7 7.5 6 11 6 13.5H10.5Z" fill="currentColor" opacity=".7"/>`,
    pirate: `<path d="M2 15H22L18.5 21.5H5.5Z" fill="currentColor"/><path d="M8 15V2M16 15V5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M3.5 4H12.5V13H3.5Z" fill="currentColor"/><path d="M5.5 6l5 5M10.5 6l-5 5" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/>`,
    harbor: `<path d="M2 18H22V21H2Z" fill="currentColor"/><path d="M3 18V10L9.5 4L16 10V18Z" fill="currentColor"/><path d="M18.5 18V4L23 6.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M22.5 6.5V11" stroke="currentColor" stroke-width="1.2"/>`,
    settler: `<circle cx="10" cy="6.5" r="3.4" fill="currentColor"/><path d="M5 5H15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M4.5 22C4.5 14 6.8 11 10 11S15.5 14 15.5 22Z" fill="currentColor"/><path d="M19 4L13 20" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="19.5" cy="4.5" r="2.8" fill="currentColor"/>`,
    crew: `<circle cx="12" cy="7" r="3.8" fill="currentColor"/><path d="M7.5 6H16.5M16 6l3 1.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M6.5 22C6.5 15 8.6 12 12 12S17.5 15 17.5 22Z" fill="currentColor"/>`,
    fish: `<path d="M3 12C7 6.5 15 6.5 19 12C15 17.5 7 17.5 3 12Z" fill="currentColor"/><path d="M18 12L23 7.5V16.5Z" fill="currentColor"/><circle cx="7.5" cy="11" r="1.3" fill="#fff"/>`,
    spice: `<path d="M5.5 21C3 15 5 9.5 8.5 7H15.5C19 9.5 21 15 18.5 21Z" fill="currentColor"/><path d="M8.5 7L7.5 3.5H16.5L15.5 7" fill="currentColor" opacity=".7"/><path d="M8 7H16" stroke="#fff" stroke-width="1.2" opacity=".7"/>`,
    lair: `<path d="M3 21V11h3V8h3v3h2V7h2v4h2V8h3v3h3V21Z" fill="currentColor"/><path d="M10 21v-4a2 2 0 0 1 4 0v4Z" fill="#fff" opacity=".8"/><path d="M11.5 7V1.5H18V5.5H11.5" fill="currentColor"/>`,
    council: `<path d="M3 21H21M4 18.5H20M5.5 9.5V17M9.5 9.5V17M14.5 9.5V17M18.5 9.5V17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M3 9L12 3L21 9Z" fill="currentColor"/>`,
    anchor: `<circle cx="12" cy="5" r="2.4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7.5V21M7.5 11h9M4 14c0 4 3.5 7 8 7s8 -3 8 -7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
    explore: `<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15.5 8.5L13.4 13.4L8.5 15.5L10.6 10.6Z" fill="currentColor"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`,
    move: `<path d="M3 12h15M14 7l5 5l-5 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 18q3 -2 6 0t6 0" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>`,
    die: `<rect x="3" y="3" width="18" height="18" rx="4" fill="currentColor"/><circle cx="8" cy="8" r="1.7" fill="#fff"/><circle cx="12" cy="12" r="1.7" fill="#fff"/><circle cx="16" cy="16" r="1.7" fill="#fff"/>`,
    parrot: `<path d="M9 13C5 16 3 19 2 22M10 14C8 17 7.5 20 7.5 22" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/><ellipse cx="12" cy="12" rx="6" ry="4" transform="rotate(-30 12 12)" fill="currentColor"/><circle cx="16.5" cy="7" r="3.4" fill="currentColor"/><path d="M19.5 6C22 6 22.6 8.4 21 10C21 8.6 20.4 8 19.4 8.2Z" fill="currentColor"/>`,
    goose: `<ellipse cx="10" cy="15" rx="7.5" ry="4" fill="currentColor"/><path d="M15 13C16 9 16 6 17.5 4.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/><circle cx="18.5" cy="4.5" r="2.4" fill="currentColor"/><path d="M20.5 4l2.5 .8l-2.5 .8Z" fill="currentColor"/><path d="M3 14L1 12.5L1.5 16Z" fill="currentColor"/>`,
    swift: `<path d="M3 15H17L15 19H5Z" fill="currentColor"/><path d="M10 15V4M11 5C14 6.5 15 10 14.5 13H11Z" fill="currentColor" stroke="currentColor" stroke-width="1.4"/><path d="M19 5v6M16 8h6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
    fastgold: `<rect x="2" y="5" width="8" height="12" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M11.5 11h3M13.5 9l1.5 2l-1.5 2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="18.5" cy="11" r="4.5" fill="currentColor"/>`,
  };
  Art.ICONS = ICONS;
  Art.sprite = function () {
    let s = BA.sprite().replace('</svg>', '');
    for (const id in ICONS) s += `<symbol id="i-${id}" viewBox="0 0 24 24">${ICONS[id]}</symbol>`;
    return s + `</svg>`;
  };
  Art.icon = BA.icon;
  Art.iconInline = (id, x, y, size) => (ICONS[id] ? `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24">${ICONS[id]}</svg>` : BA.iconInline(id, x, y, size));
})(typeof globalThis !== 'undefined' ? globalThis : window);
