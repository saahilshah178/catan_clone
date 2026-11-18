/* Main menu: paints a little scene for each of the three games and says whether a saved game is waiting. */
(function (root) {
  'use strict';
  const BH = root.BH;
  const Art = BH.Art;
  const Menu = (BH.Menu = {});
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const get = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const S = Art.R;
  const W = Math.sqrt(3) * S; // hex width
  const SCENARIOS = { outer_isles: 'The Outer Isles', scattered: 'Scattered Isles', mist: 'Sea of Mist', random: 'Random Archipelago' };

  // a patch of hexes, rows -2..2, centred on 0,0; `land` maps "row,col" to a terrain
  function cells() {
    const out = [];
    for (let r = -2; r <= 2; r++) for (let c = -3; c <= 3; c++) out.push({ r, c, x: (c + (r & 1 ? 0.5 : 0)) * W, y: r * 1.5 * S });
    return out;
  }
  const at = (x, y, inner, cls) => `<g transform="translate(${Math.round(x)},${Math.round(y)})"${cls ? ` class="${cls}"` : ''}>${inner}</g>`;

  function citiesScene() {
    const land = { '-1,-1': 'fields', '-1,0': 'mountains', '0,-1': 'forest', '0,0': 'pasture', '0,1': 'hills', '1,-1': 'hills', '1,0': 'fields' };
    const C = Art.COLORS;
    let s = Art.defs() + `<rect x="-400" y="-300" width="800" height="600" class="sea"/><rect x="-400" y="-300" width="800" height="600" fill="url(#bh-waves)"/><g transform="scale(.72)">`;
    const hexes = cells().filter((h) => land[h.r + ',' + h.c]);
    for (const h of hexes) s += at(h.x, h.y, `<polygon points="${Art.hexPoints(S + 9)}" class="foam"/>`);
    for (const h of hexes) s += at(h.x, h.y, `<polygon points="${Art.hexPoints(S + 3.5)}" class="shore"/>`);
    hexes.forEach((h, i) => { s += at(h.x, h.y, Art.tile(land[h.r + ',' + h.c], 40 + i * 7)); });
    const road = `M${-W * 0.4} ${-S * 0.6}L${-W * 0.1} ${-S * 0.9}`; // two thirds of the lane from the city down-left
    s += `<path d="${road}" stroke="${C.crimson.line}" stroke-width="10.5" stroke-linecap="round"/><path d="${road}" stroke="${C.crimson.fill}" stroke-width="7" stroke-linecap="round"/>`;
    s += at(0, -S, `<g transform="scale(1.35)">${Art.city(C.crimson, { wall: true })}</g>`);
    s += at(W / 2, S / 2, `<g transform="scale(1.3)">${Art.knight(C.azure, 2, true)}</g>`);
    s += at(-W / 2, S / 2, `<g transform="scale(1.3)">${Art.settlement(C.ivory)}</g>`);
    s += at(1.72 * W, -1.3 * S, `<g transform="scale(1.4)">${Art.ship()}</g>`);
    return s + `</g>`;
  }

  function seaScene() {
    const A = (root.SF && root.SF.Art) || null;
    const land = { '0,-1': 'forest', '-1,-2': 'mountains', '1,-2': 'pasture', '-1,1': 'gold', '0,1': 'hills', '-1,2': 'fields' };
    const all = cells();
    const isLand = (h) => !!land[h.r + ',' + h.c];
    const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < W * 1.1;
    const C = Art.COLORS;
    let s = (A ? A.defs() : Art.defs()) + `<rect x="-400" y="-300" width="800" height="600" class="sea"/><g transform="scale(.72)">`;
    all.forEach((h, i) => {
      if (isLand(h)) return;
      const deep = !all.some((o) => isLand(o) && near(o, h));
      s += at(h.x, h.y, A ? A.tile(deep ? 'deep' : 'sea', 300 + i * 13) : `<polygon points="${Art.hexPoints(S)}" class="sea"/>`);
    });
    all.forEach((h, i) => { if (isLand(h)) s += at(h.x, h.y, (A || Art).tile(land[h.r + ',' + h.c] === 'gold' && !A ? 'desert' : land[h.r + ',' + h.c], 90 + i * 11)); });
    if (A) {
      s += at(-W / 2, 0, `<g transform="scale(1.25)">${A.ship(C.crimson)}</g>`);
      s += at(-W / 4, 0.75 * S, `<g transform="scale(1.25)">${A.ship(C.crimson)}</g>`);
      s += at(W / 2, 1.5 * S, `<g transform="scale(1.5)">${A.pirate()}</g>`);
    }
    s += at(-W / 2, -S / 2, `<g transform="scale(1.35)">${Art.settlement(C.crimson)}</g>`);
    s += at(W, -S, `<g transform="scale(1.35)">${Art.settlement(C.azure)}</g>`);
    return s + `</g>`;
  }

  // Oakhaven: a little island in its sea frame — a wooden rim, the water, seven land hexes with their
  // number discs, a road between a settlement and a city, and the robber on the desert
  function classicScene() {
    const A = (root.SF && root.SF.Art) || null;
    const C = Art.COLORS;
    const k = 0.62;
    const hexes = [];
    for (let r = -2; r <= 2; r++) for (let q = -2; q <= 2; q++) {
      const ring = Math.max(Math.abs(q), Math.abs(r), Math.abs(-q - r));
      if (ring <= 2) hexes.push({ q, r, ring, x: W * (q + r / 2), y: 1.5 * S * r });
    }
    const terr = { '0,0': 'desert', '1,-1': 'mountains', '1,0': 'fields', '0,1': 'pasture', '-1,1': 'forest', '-1,0': 'hills', '0,-1': 'forest' };
    const nums = { '1,-1': 8, '1,0': 5, '0,1': 6, '-1,1': 10, '-1,0': 4, '0,-1': 9 };
    let s = Art.defs() + `<rect x="-400" y="-300" width="800" height="600" fill="#1d5a73"/><g transform="scale(${k})">`;
    for (const h of hexes) s += at(h.x, h.y, `<polygon points="${Art.hexPoints(S + 10)}" class="cl-rim"/>`);
    for (const h of hexes) s += at(h.x, h.y, `<polygon points="${Art.hexPoints(S + 4)}" class="cl-rim-in"/>`);
    for (const h of hexes) s += at(h.x, h.y, `<polygon points="${Art.hexPoints(S + 1)}" class="cl-water"/>`);
    hexes.forEach((h, i) => { if (h.ring === 2) s += at(h.x, h.y, A ? A.tile('sea', 500 + i * 7) : ''); });
    const land = hexes.filter((h) => h.ring < 2);
    for (const h of land) s += at(h.x, h.y, `<polygon points="${Art.hexPoints(S + 8)}" class="foam"/>`);
    for (const h of land) s += at(h.x, h.y, `<polygon points="${Art.hexPoints(S + 3)}" class="shore"/>`);
    land.forEach((h, i) => {
      const key = h.q + ',' + h.r, n = nums[key];
      s += at(h.x, h.y, Art.tile(terr[key], 70 + i * 9) +
        (n ? `<circle r="17" class="cl-disc-bg"/><text y="6" text-anchor="middle" class="cl-disc-num${n === 6 || n === 8 ? ' hot' : ''}">${n}</text>` : ''));
    });
    // a road from a settlement (top-left corner of the centre) to a city (top-right corner of the left hex)
    const v1 = { x: -W / 2, y: -S / 2 }, v2 = { x: -W / 2, y: S / 2 };
    const road = `M${v1.x} ${v1.y + 12}L${v2.x} ${v2.y - 12}`;
    s += `<path d="${road}" stroke="${C.crimson.line}" stroke-width="13" stroke-linecap="round"/><path d="${road}" stroke="${C.crimson.fill}" stroke-width="9" stroke-linecap="round"/>`;
    s += at(v1.x, v1.y, `<g transform="scale(1.4)">${Art.settlement(C.crimson)}</g>`);
    s += at(v2.x, v2.y, `<g transform="scale(1.4)">${Art.city(C.crimson)}</g>`);
    s += at(W, -S, `<g transform="scale(1.4)">${Art.settlement(C.azure)}</g>`);
    s += at(W, S, `<g transform="scale(1.4)">${Art.city(C.ivory)}</g>`);
    s += at(22, -6, `<g transform="scale(1.5)">${Art.robber()}</g>`);
    return s + `</g>`;
  }

  function note(id, html, cls) {
    const el = document.getElementById(id);
    if (!el || !html) return;
    el.innerHTML = html;
    el.hidden = false;
    if (cls) el.classList.add(cls);
  }
  const live = (st) => !!(st && st.version === 1 && Array.isArray(st.players) && st.players.length && st.phase && st.phase !== 'over');
  const rivals = (st) => st.players.slice(1).map((p) => esc(p.name)).join(', ');

  Menu.init = function () {
    document.getElementById('sprite').innerHTML = (root.SF && root.SF.Art ? root.SF.Art : Art).sprite();
    try { document.getElementById('vig-cl').innerHTML = classicScene(); } catch (err) { console.error(err); }
    try { document.getElementById('vig-ck').innerHTML = citiesScene(); } catch (err) { console.error(err); }
    try { document.getElementById('vig-sf').innerHTML = seaScene(); } catch (err) { console.error(err); }

    const clRoom = get('oakhaven.room');
    const cl = get('oakhaven.save');
    if (clRoom && clRoom.code) {
      note('save-cl', 'You have a seat in online room <b>' + esc(clRoom.code) + '</b>. Open the game to rejoin it.', 'room');
      document.getElementById('go-cl-label').textContent = 'Rejoin room ' + clRoom.code;
    } else if (live(cl) && cl.game === 'classic') {
      note('save-cl', 'Continue saved game: ' + (cl.phase === 'setup' ? 'setting up' : 'turn ' + (cl.turn || 1)) + ' against ' + rivals(cl) + '.');
      document.getElementById('go-cl-label').textContent = 'Continue Oakhaven';
    }
    const room = get('brackenhold.room');
    const ck = get('brackenhold.save');
    if (room && room.code) {
      note('save-ck', 'You have a seat in online room <b>' + esc(room.code) + '</b>. Open the game to rejoin it.', 'room');
      document.getElementById('go-ck-label').textContent = 'Rejoin room ' + room.code;
    } else if (live(ck)) {
      note('save-ck', 'Continue saved game: ' + (ck.phase === 'setup' ? 'setting up' : 'turn ' + (ck.turn || 1)) + ' against ' + rivals(ck) + '.');
      document.getElementById('go-ck-label').textContent = 'Continue Cities & Knights';
    }
    const sfRoom = get('saltwind.room');
    const sf = get('saltwind.save');
    if (sfRoom && sfRoom.code) {
      note('save-sf', 'You have a seat in online room <b>' + esc(sfRoom.code) + '</b>. Open the game to rejoin it.', 'room');
      document.getElementById('go-sf-label').textContent = 'Rejoin room ' + sfRoom.code;
    } else if (live(sf)) {
      const where = SCENARIOS[sf.scenario] || 'Saltwind Isles';
      note('save-sf', 'Continue saved game: ' + esc(where) + ', ' + (sf.phase === 'setup' ? 'setting up' : 'turn ' + (sf.turn || 1)) + ' against ' + rivals(sf) + '.');
      document.getElementById('go-sf-label').textContent = 'Continue Saltwind Isles';
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
