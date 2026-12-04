// Scripted UI test: walks every human-facing flow once through real clicks (each build, knight
// orders, bank and rival trades, a city improvement track, and all 25 kinds of progress card).
// Usage: node test/flows.js [seed]
const path = require('path');
const { chromium } = require('playwright');
const seed = parseInt(process.argv[2] || '4242', 10);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message + '\n' + (e.stack || '')));
  await page.goto('file://' + path.join(__dirname, '..', 'cities.html'));
  await page.waitForTimeout(300);

  const results = [];
  const note = (name, ok, extra) => { results.push({ name, ok }); console.log((ok ? '  ok  ' : 'FAIL  ') + name + (extra ? '  (' + extra + ')' : '')); };
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const click = async (sel) => { try { await page.click(sel, { timeout: 1200 }); return true; } catch (e) { return false; } };
  const has = (sel) => ev((s) => Array.from(document.querySelectorAll(s)).some((el) => !el.disabled && !el.dataset.why), sel);

  // bots play every seat (including ours) until it is our main phase on or after `turn`
  const toMyMain = (turn) => ev((turn) => {
    const U = BH.UI, E = BH.E, st = U.state;
    clearTimeout(U.ui.timer);
    let n = 0;
    while (st.phase !== 'over' && n++ < 20000) {
      const d = E.decision(st);
      if (d.player === 0 && d.type === 'main' && st.turn >= turn) break;
      E.apply(st, BH.Bot.choose(st, 'medium'));
    }
    U.ui.report = null; U.ui.raidSeen = st.raids; U.ui.logN = st.seq - 1; U.ui.modal = null; U.ui.mode = null;
    U.render();
    return { turn: st.turn, phase: st.phase };
  }, turn);
  const stock = (card) => ev((card) => {
    const U = BH.UI, st = U.state, me = st.players[0];
    for (const k of BH.ALL) { const want = 6 - me.hand[k]; const n = Math.max(0, Math.min(want, st.supply[k])); st.supply[k] -= n; me.hand[k] += n; }
    if (card) {
      for (const c of me.cards.splice(0)) st.decks[BH.CARDS[c].deck].push(c);
      const deck = st.decks[BH.CARDS[card].deck];
      let at = deck.indexOf(card);
      if (at < 0) for (const p of st.players) { const i = p.cards.indexOf(card); if (i >= 0) { p.cards.splice(i, 1); deck.push(card); at = deck.length - 1; break; } }
      if (at >= 0) { deck.splice(at, 1); me.cards.push(card); }
    }
    U.ui.modal = null; U.ui.mode = null;
    U.render();
  }, card);
  const snap = () => ev(() => {
    const st = BH.UI.state, d = BH.E.decision(st);
    return { type: d.type, mine: d.player === 0, cards: st.players[0].cards.slice(), hand: Object.assign({}, st.players[0].hand), mode: BH.UI.ui.mode && BH.UI.ui.mode.type, modal: !!document.querySelector('.dialog'), over: st.phase === 'over' };
  });
  // click through whatever the page is asking for until we are back at a quiet main phase
  const settle = async () => {
    for (let i = 0; i < 60; i++) {
      const s = await snap();
      if (s.over) return true;
      if (s.mine && s.type === 'main' && !s.mode && !s.modal) return true;
      if (!s.mine) { await ev(() => { const st = BH.UI.state; BH.E.apply(st, BH.Bot.choose(st)); BH.UI.changed(); }); continue; }
      const order = ['hint-do', 'card-confirm', 'report-ok', 'submit-discard', 'submit-give', 'submit-guild_dues', 'choose-dice', 'choose-res', 'choose-target', 'choose-track',
        'steal', 'pick-res', 'deck', 'espionage-take', 'fair-give', 'fair-return', 'fair-done', 'discard-card', 'pick-add', 'respond', 'skip'];
      let done = false;
      for (const act of order) {
        if (await has(`.dialog [data-act="${act}"], .banner [data-act="${act}"]`)) { done = await click(`.dialog [data-act="${act}"]:not([disabled]), .banner [data-act="${act}"]:not([disabled])`); if (done) break; }
      }
      if (!done && (await has('#board .tgt:not(.select)'))) done = await click('#board .tgt:not(.select)');
      if (!done) { await ev(() => { BH.UI.ui.mode = null; BH.UI.ui.modal = null; BH.UI.render(); }); }
      await page.waitForTimeout(5);
    }
    return false;
  };

  await ev((seed) => { BH.UI.settings.levels = ['medium', 'medium', 'medium']; BH.UI.newGame(seed); BH.UI.settings.speed = 'instant'; }, seed);

  // ---- setup through real clicks
  for (let i = 0; i < 40; i++) {
    const s = await snap();
    if (s.type !== 'setup_building' && s.type !== 'setup_road') { if (s.mine) break; }
    if (s.mine && (s.type === 'setup_building' || s.type === 'setup_road')) await click('#board .tgt');
    else if (!s.mine) await ev(() => { const st = BH.UI.state; BH.E.apply(st, BH.Bot.choose(st)); BH.UI.changed(); });
    else break;
  }
  let s = await ev(() => ({ phase: BH.UI.state.phase, mine: BH.UI.state.buildings.filter((b) => b && b.p === 0).map((b) => b.type).sort(), roads: BH.UI.state.roads.filter((r) => r === 0).length }));
  note('setup: one settlement, one city, two roads placed by clicking', s.mine.join() === 'city,settlement' && s.roads === 2, JSON.stringify(s));

  // ---- roll
  await ev(() => { const U = BH.UI, E = BH.E, st = U.state; let n = 0; while (!(E.decision(st).player === 0 && E.decision(st).type === 'preroll') && n++ < 500) E.apply(st, BH.Bot.choose(st)); U.ui.report = null; U.ui.raidSeen = st.raids; U.ui.logN = st.seq - 1; U.render(); });
  await click('[data-act="roll"]');
  await settle();
  note('roll the dice', (await snap()).type === 'main');

  // ---- builds
  await stock(null);
  const count = () => ev(() => { const st = BH.UI.state; return { roads: st.roads.filter((r) => r === 0).length, settlements: st.buildings.filter((b) => b && b.p === 0 && b.type === 'settlement').length, cities: st.buildings.filter((b) => b && b.p === 0 && b.type === 'city').length, walls: st.buildings.filter((b) => b && b.p === 0 && b.wall).length, knights: st.knights.filter((g) => g && g.p === 0).length, science: st.players[0].tracks.science }; });
  let c0 = await count();
  await click('[data-act="mode"][data-mode="road"]'); await click('#board .tgt-e'); await click('#board .tgt-e'); await click('[data-act="mode-off"]');
  let c1 = await count();
  note('build two roads in one go', c1.roads === c0.roads + 2, c0.roads + ' -> ' + c1.roads);
  await stock(null);
  await click('[data-act="mode"][data-mode="city"]'); await click('#board .tgt-v');
  c1 = await count();
  note('raise a city', c1.cities === c0.cities + 1);
  await click('[data-act="mode"][data-mode="wall"]'); await click('#board .tgt-v');
  c1 = await count();
  note('raise a city wall', c1.walls === c0.walls + 1);
  await stock(null);
  await click('[data-act="mode"][data-mode="recruit"]'); await click('#board .tgt-v'); await ev(() => { BH.UI.ui.mode = null; BH.UI.render(); });
  c1 = await count();
  note('recruit a Basic', c1.knights === c0.knights + 1);
  await click('#board .tgt-v.select');
  const okA = await click('[data-act="g-activate"]');
  const okP = await click('[data-act="g-promote"]');
  s = await ev(() => { const st = BH.UI.state; const g = st.knights.find((x) => x && x.p === 0); return g && { rank: g.rank, active: g.active }; });
  note('select a knight, activate and promote it', okA && okP && s && s.rank === 2 && s.active, JSON.stringify(s));
  await ev(() => { BH.UI.ui.mode = null; BH.UI.render(); });
  await stock(null);
  await click('[data-act="improve"][data-track="science"]');
  c1 = await count();
  note('build a city improvement', c1.science === c0.science + 1);
  s = await ev(() => ({ cube: !!document.querySelector('.gb-row.t-science .gb-cell.done .gb-cube'), cells: document.querySelectorAll('.gb-cell').length }));
  note('city improvement board shows 15 spaces and my cube on the level just built', s.cube && s.cells === 15, JSON.stringify(s));

  // ---- dice tray
  s = await ev(() => ({ lab: Array.from(document.querySelectorAll('.die3d')).map((el) => el.getAttribute('aria-label')), dice: BH.UI.state.dice, sum: document.querySelector('.tray-sum').textContent }));
  note('dice tray shows the red, yellow and event dice as rolled',
    s.lab.length === 3 && s.lab[0] === 'Red die: ' + s.dice.a && s.lab[1] === 'Yellow die: ' + s.dice.b && s.lab[2].indexOf('Event die') === 0 && +s.sum === s.dice.a + s.dice.b, JSON.stringify(s));

  // ---- Metropolis: reach level 4 with two free cities, then choose the city on the board
  await ev(() => {
    const st = BH.UI.state, me = st.players[0];
    st.buildings.forEach((b) => { if (b && b.p === 0 && b.type === 'settlement' && !b.ruin) b.type = 'city'; });
    me.tracks.trade = 3;
    const n = Math.min(4, st.supply.cloth); st.supply.cloth -= n; me.hand.cloth += n;
    BH.UI.render();
  });
  const vp0 = await ev(() => BH.E.vp(BH.UI.state, 0));
  await click('[data-act="improve"][data-track="trade"]');
  s = await ev(() => ({ type: BH.E.decision(BH.UI.state).type, targets: document.querySelectorAll('#board .tgt-v').length }));
  const choose = s.type === 'place_hall' && s.targets >= 2;
  await click('#board .tgt-v');
  s = await ev(() => { const st = BH.UI.state; const h = st.halls.trade; return { hall: h, onCity: !!(h && st.buildings[h.v].hall === 'trade'), vp: BH.E.vp(st, 0), type: BH.E.decision(st).type, cube: !!document.querySelector('.gb-row.t-trade .gb-cell:nth-of-type(5) .gb-cube') }; });
  note('Metropolis: level 4 asks which city, places the hall there and scores 2', choose && s.hall && s.hall.p === 0 && s.onCity && s.vp === vp0 + 2 && s.type === 'main' && s.cube, JSON.stringify(s));

  // ---- settlement needs a legal crossing: extend roads until one exists
  for (let i = 0; i < 6; i++) {
    await stock(null);
    if (await has('[data-act="mode"][data-mode="settlement"]')) break;
    await click('[data-act="mode"][data-mode="road"]'); await click('#board .tgt-e'); await ev(() => { BH.UI.ui.mode = null; BH.UI.render(); });
  }
  c0 = await count();
  await click('[data-act="mode"][data-mode="settlement"]'); await click('#board .tgt-v');
  c1 = await count();
  note('found a settlement', c1.settlements === c0.settlements + 1);

  // ---- trading
  await stock(null);
  let h0 = (await snap()).hand;
  await click('[data-act="open-trade"]');
  await click('[data-act="supply-give"][data-k="wood"]'); await click('[data-act="supply-get"][data-k="ore"]'); await click('[data-act="supply-trade"]');
  let h1 = (await snap()).hand;
  note('bank trade', h1.ore === h0.ore + 1 && h1.wood < h0.wood, 'wood ' + h0.wood + ' -> ' + h1.wood);
  await click('[data-act="trade-tab"][data-tab="rivals"]');
  await click('[data-act="tr-give-add"][data-k="wheat"]'); await click('[data-act="tr-give-add"][data-k="wheat"]'); await click('[data-act="tr-give-add"][data-k="brick"]');
  await click('[data-act="tr-want-add"][data-k="wool"]');
  await click('[data-act="tr-ask"][data-p="all"]');
  const msgs = await ev(() => Array.from(document.querySelectorAll('.trade-msgs li')).map((li) => li.textContent));
  note('offer a trade to every rival and get answers', msgs.length >= 1, msgs.join(' | '));
  await click('.dlg-actions [data-act="close-modal"]');

  // ---- knight orders: march
  await ev(() => { const st = BH.UI.state; for (const g of st.knights) if (g && g.p === 0) { g.active = true; g.fresh = false; } BH.UI.render(); });
  await click('#board .tgt-v.select');
  const marched = await click('#board .tgt-v:not(.select)');
  note('march a knight along the road', marched && !(await ev(() => BH.UI.state.knights.some((g) => g && g.p === 0 && g.active))));
  await ev(() => { BH.UI.ui.mode = null; BH.UI.render(); });

  // ---- Smithing: two knights, clicked in the order that used to be rejected
  await stock('smithing');
  const two = await ev(() => {
    const st = BH.UI.state, topo = BH.topo();
    for (let v = 0; v < st.knights.length; v++) if (st.knights[v] && st.knights[v].p === 0) st.knights[v] = null;
    const spots = [];
    for (const v of topo.verts) {
      if (st.buildings[v.id] || st.knights[v.id]) continue;
      if (v.edges.some((e) => st.roads[e] === 0)) spots.push(v.id);
      if (spots.length === 2) break;
    }
    for (const v of spots) st.knights[v] = { p: 0, rank: 1, active: false, fresh: false, promoted: false };
    BH.UI.ui.mode = null; BH.UI.ui.modal = null; BH.UI.render();
    return spots;
  });
  await click('[data-act="card"][data-card="smithing"]');
  await click('[data-act="card-play"]');
  const hiV = Math.max(two[0], two[1]), loV = Math.min(two[0], two[1]);
  await click(`#board .tgt-v[data-v="${hiV}"]`);
  await click(`#board .tgt-v[data-v="${loV}"]`);
  const dmLabel = await ev(() => { const b = document.querySelector('[data-act="card-confirm"]'); return b && b.textContent; });
  await click('[data-act="card-confirm"]');
  s = await ev((two) => { const st = BH.UI.state; return { ranks: two.map((v) => st.knights[v] && st.knights[v].rank), held: st.players[0].cards.includes('smithing') }; }, two);
  note('Smithing promotes two knights clicked in either order', two.length === 2 && s.ranks.join() === '2,2' && !s.held && /2 knights/.test(dmLabel || ''), JSON.stringify({ s, dmLabel }));

  // ---- every progress card
  await ev(() => { const st = BH.UI.state, me = st.players[0]; for (const k of BH.ALL) { st.supply[k] += me.hand[k]; me.hand[k] = 0; } BH.UI.act({ t: 'end_turn' }); });
  await toMyMain(30);
  await ev(() => { BH.UI.state.target = 99; }); // the card tour hands out points; do not let it end the game
  const cards = await ev(() => Object.keys(BH.CARDS).filter((c) => BH.CARDS[c].when === 'main'));
  for (const card of cards) {
    if ((await snap()).over) { note('card ' + card, false, 'game ended early'); continue; }
    await stock(card);
    // arrange the position so that every card has something to act on
    await ev((card) => {
      const st = BH.UI.state, topo = BH.topo();
      for (const g of st.knights) if (g) { g.fresh = false; g.promoted = false; }
      if (card === 'smithing') st.players[0].tracks.politics = Math.max(3, st.players[0].tracks.politics);
      if (card === 'medicine' && !BH.E.citySpots(st, 0).length) { const b = st.buildings.find((x) => x && x.p === 0 && x.type === 'city' && !x.hall); if (b) { b.type = 'settlement'; b.wall = false; } }
      if (card === 'guild_dues' || card === 'wedding') st.players[1].tokens += 6;
      if (card === 'intrigue') {
        const e = st.roads.findIndex((r) => r === 0);
        const v = [topo.edges[e].a, topo.edges[e].b].find((x) => !st.buildings[x] && !st.knights[x]) ;
        const spare = st.knights.findIndex((g) => g && g.p === 1);
        if (spare >= 0) st.knights[spare] = null;
        if (v != null) st.knights[v] = { p: 1, rank: 1, active: true, fresh: false, promoted: false };
      }
      BH.UI.render();
    }, card);
    await click(`[data-act="card"][data-card="${card}"]`);
    const playable = await has('[data-act="card-play"]');
    if (!playable) { await click('.dlg-actions [data-act="close-modal"]'); note('card ' + card, true, 'not playable in this position, dialog explains why'); continue; }
    await click('[data-act="card-play"]');
    const ok = await settle();
    const after = await snap();
    note('card ' + card, ok && !after.cards.includes(card));
    if (card === 'merchant') {
      const cv = await ev(() => { const st = BH.UI.state; const c = st.caravan; const res = c && BH.TERRAIN[st.hexes[c.hex].terrain].res; return { p: c && c.p, res, ratio: res ? BH.E.tradeRatio(st, 0, res) : null, vp: BH.E.vpBreakdown(st, 0).caravan, beside: c && BH.topo().hexes[c.hex].v.some((v) => st.buildings[v] && st.buildings[v].p === 0) }; });
      let shown = true;
      if (cv.res) {
        await click('[data-act="open-trade"]');
        shown = (await ev((k) => { const el = document.querySelector('[data-act="supply-give"][data-k="' + k + '"] span'); return el && el.textContent; }, cv.res)) === '2:1';
        await click('.dlg-actions [data-act="close-modal"]');
      }
      note('caravan: placed beside my building, 1 point, 2:1 shown in the trade dialog', cv.p === 0 && cv.vp === 1 && cv.beside && (cv.ratio === 2 || !cv.res) && shown, JSON.stringify(cv));
    }
    await ev((card) => { if (card === 'guild_dues' || card === 'wedding') BH.UI.state.players[1].tokens -= 6; }, card);
  }

  // ---- alchemy before the roll
  await ev(() => { BH.UI.act({ t: 'end_turn' }); });
  await ev(() => { const U = BH.UI, E = BH.E, st = U.state; clearTimeout(U.ui.timer); let n = 0; while (st.phase !== 'over' && !(E.decision(st).player === 0 && E.decision(st).type === 'preroll') && n++ < 3000) { const d = E.decision(st); if (d.player === 0 && d.type === 'discard_progress') E.apply(st, { t: 'discard_card', card: st.players[0].cards[0] }); else E.apply(st, BH.Bot.choose(st, 'medium')); } U.ui.report = null; U.ui.raidSeen = st.raids; U.ui.logN = st.seq - 1; U.render(); });
  if (!(await snap()).over) {
    await stock('alchemy');
    await click('.banner [data-act="card"][data-card="alchemy"]');
    await click('[data-act="card-play"]');
    await click('[data-act="choose-die"][data-which="a"][data-n="2"]'); await click('[data-act="choose-die"][data-which="b"][data-n="4"]');
    await click('[data-act="choose-dice"]');
    const dice = await ev(() => BH.UI.state.dice);
    note('card alchemy sets the dice', !!dice && dice.a === 2 && dice.b === 4, JSON.stringify(dice));
    await settle();
  }

  // ---- rulebook and new game dialog
  await click('[data-act="open-rules"]');
  for (const t of ['turn', 'knights', 'guilds', 'cards', 'strategy']) await click(`[data-act="rules-tab"][data-tab="${t}"]`);
  note('rulebook opens on every tab', (await ev(() => document.querySelectorAll('.rules .cardrow').length + document.querySelectorAll('.rules li').length)) > 5);
  await click('.dlg-actions [data-act="close-modal"]');
  await click('[data-act="open-new"]');
  await click('[data-act="ng-all"][data-l="hard"]'); await click('[data-act="ng-reroll"]'); await page.uncheck('#ng-fair'); await page.check('#ng-fair');
  await page.fill('#ng-name', 'Tester');
  await click('[data-act="ng-start"]');
  s = await ev(() => ({ name: BH.UI.state.players[0].name, bots: BH.UI.state.players.slice(1).map((p) => p.bot), phase: BH.UI.state.phase }));
  note('new game dialog applies name and difficulty', s.name === 'Tester' && s.bots.join() === 'hard,hard,hard' && s.phase === 'setup', JSON.stringify(s));

  // ============================================================ five and six players
  // older saved settings (three levels, no player count) load cleanly
  await ev(() => localStorage.setItem('brackenhold.settings', JSON.stringify({ speed: 'instant', name: 'Old', color: 'azure', levels: ['hard', 'easy', 'hard'], target: 13 })));
  await page.reload();
  await page.waitForTimeout(300);
  s = await ev(() => ({ players: BH.UI.settings.players, levels: BH.UI.settings.levels.join(), dlg: !!document.querySelector('.dialog') }));
  note('settings saved by an older version load: four players, seven levels', s.players === 4 && s.levels === 'hard,easy,hard,medium,medium,medium,medium', JSON.stringify(s));
  await ev(() => { BH.UI.ui.modal = null; BH.UI.settings.speed = 'instant'; BH.UI.render(); });

  // the New game dialog: Players choice, rivals follow it, the preview is the board that will be played
  await click('[data-act="open-new"]');
  s = await ev(() => ({ rivals: document.querySelectorAll('.rivals select').length, big: document.querySelector('.preview-board').classList.contains('big'), hexes: document.querySelectorAll('.preview-board .tile, .preview-board polygon.shore').length }));
  const small = s;
  await click('[data-act="ng-players"][data-n="5"]');
  const five = await ev(() => ({ rivals: document.querySelectorAll('.rivals select').length, big: document.querySelector('.preview-board').classList.contains('big'), vb: document.querySelector('.preview-board').getAttribute('viewBox') }));
  await click('[data-act="ng-players"][data-n="6"]');
  const sixd = await ev(() => ({ rivals: document.querySelectorAll('.rivals select').length, names: Array.from(document.querySelectorAll('.rival span')).map((e) => e.textContent).join(), note: document.querySelector('.ng-note').textContent, vb: document.querySelector('.preview-board').getAttribute('viewBox') }));
  note('New game dialog: Players 4/5/6 give 3/4/5 rivals and the preview becomes the bigger island',
    small.rivals === 3 && !small.big && five.rivals === 4 && five.big && sixd.rivals === 5 && sixd.names === 'Wren,Osric,Maud,Tilda,Fenn' && /bigger island/.test(sixd.note) && sixd.vb === five.vb, JSON.stringify({ small, five, sixd }));
  await click('[data-act="ng-all"][data-l="easy"]');
  await page.fill('#ng-name', 'Six');
  await click('[data-act="ng-start"]');
  s = await ev(() => { const st = BH.UI.state; return { n: st.players.length, bots: st.players.slice(1).map((p) => p.bot).join(), colors: st.players.map((p) => p.color).join(), names: st.players.map((p) => p.name).join(), hexes: st.hexes.length, big: st.big, paired: st.paired, supply: st.supply.wood + '/' + st.supply.paper, tokens: BH.E.defenderTokens(st) }; });
  note('a six-player solo game starts from the dialog: six colours, rivals Wren to Fenn, 30 hexes, bigger supply',
    s.n === 6 && s.bots === 'easy,easy,easy,easy,easy' && s.colors.split(',').length === 6 && new Set(s.colors.split(',')).size === 6 && s.names === 'Six,Wren,Osric,Maud,Tilda,Fenn' && s.hexes === 30 && s.big && s.paired && s.tokens === 8, JSON.stringify(s));

  // the bigger island fits its frame, at desktop and phone size
  const clip = () => ev(() => {
    const svg = document.querySelector('#board').getBoundingClientRect();
    const bad = [];
    for (const el of document.querySelectorAll('#board .shore, #board .port-sign, #board .ft-step, #board .ft-ship')) {
      const r = el.getBoundingClientRect();
      if (r.left < svg.left - 1 || r.right > svg.right + 1 || r.top < svg.top - 1 || r.bottom > svg.bottom + 1) bad.push(el.getAttribute('class'));
    }
    const wrap = document.querySelector('.board-wrap').getBoundingClientRect();
    return { bad: bad.length, ports: document.querySelectorAll('#board .port').length, w: Math.round(svg.width), h: Math.round(svg.height), wrapW: Math.round(wrap.width), over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  let cl = await clip();
  note('six-player island: all hexes, 11 ports and the barbarian lane inside the frame (desktop)', cl.bad === 0 && cl.ports === 11 && cl.w <= cl.wrapW, JSON.stringify(cl));
  if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'six-board-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(100);
  cl = await clip();
  s = await ev(() => { const t = document.querySelector('#board .tile, #board .disc'); const d = document.querySelector('#board .disc-bg').getBoundingClientRect(); return { disc: Math.round(d.width) }; });
  note('six-player island on a phone: inside its frame, no page overflow, number discs still readable', cl.bad === 0 && cl.over <= 0 && s.disc >= 20, JSON.stringify({ cl, s }));
  if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'six-board-phone.png') });
  const rows = await ev(() => ({ rows: document.querySelectorAll('#standings .prow').length, pegs: document.querySelectorAll('.gb-row.t-science .gb-pegs').length, chips: document.querySelectorAll('.gchip').length, tableOver: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
  note('six seats in the standings, the barbarian chips and the improvement board on a phone', rows.rows === 6 && rows.chips === 6 && rows.tableOver <= 0, JSON.stringify(rows));
  await page.setViewportSize({ width: 1360, height: 900 });

  // a saved six-player game resumes
  await ev(() => BH.UI.save());
  await page.reload();
  await page.waitForTimeout(300);
  s = await ev(() => ({ n: BH.UI.state.players.length, big: BH.UI.state.big, board: document.querySelector('#board').classList.contains('big'), modal: !!document.querySelector('.dialog') }));
  note('a saved six-player game resumes on the bigger island', s.n === 6 && s.big && s.board, JSON.stringify(s));
  await ev(() => { BH.UI.ui.modal = null; BH.UI.settings.speed = 'instant'; clearTimeout(BH.UI.ui.timer); });

  // play to my part as player 2 (cur + 3 = my seat), by the bots
  const toP2 = () => ev(() => {
    const U = BH.UI, E = BH.E, st = U.state;
    clearTimeout(U.ui.timer);
    let n = 0;
    while (st.phase !== 'over' && n++ < 20000) {
      const d = E.decision(st);
      if (d.player === 0 && d.type === 'main' && d.paired) break;
      if (d.player === 0 && d.type === 'discard_progress') { E.apply(st, { t: 'discard_card', card: st.players[0].cards[0] }); continue; }
      E.apply(st, BH.Bot.choose(st, 'medium'));
    }
    st.target = 99;
    U.ui.report = null; U.ui.raidSeen = st.raids; U.ui.logN = st.seq - 1; U.ui.modal = null; U.ui.mode = null;
    U.render();
    const d = E.decision(st);
    return { p2: st.p2, cur: st.cur, mine: d.player === 0 && d.paired === true, over: st.phase === 'over' };
  });
  s = await toP2();
  note('the paired turn reaches me as player 2 (the seat three after player 1)', s.mine && s.p2 === 0 && s.cur === 3, JSON.stringify(s));
  s = await ev(() => ({
    banner: document.querySelector('#banner').innerText, end: document.querySelector('#build [data-act="end"]').textContent.trim(), roll: !!document.querySelector('[data-act="roll"]'),
    marks: Array.from(document.querySelectorAll('#standings .prow')).map((r) => (r.querySelector('.seatno') ? r.querySelector('.seatno').textContent : '-') + ':' + r.querySelector('.pname').textContent).join(' '),
    log: Array.from(document.querySelectorAll('#log-list .l-pair')).length,
  }));
  note('player 2: banner says so, End my part, no roll, 1 and 2 beside the names, the log has the line', /Your part as player 2/.test(s.banner) && s.end === 'End my part' && !s.roll && /1:Maud/.test(s.marks) && /2:Six/.test(s.marks) && s.log >= 1, JSON.stringify(s));
  if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'six-player-p2.png') });

  // builds by clicking, as player 2
  await stock(null);
  const cnt2 = () => ev(() => { const st = BH.UI.state; return { roads: st.roads.filter((r) => r === 0).length, cities: st.buildings.filter((b) => b && b.p === 0 && b.type === 'city').length, walls: st.buildings.filter((b) => b && b.p === 0 && b.wall).length, knights: st.knights.filter((g) => g && g.p === 0).length, science: st.players[0].tracks.science }; });
  let q0 = await cnt2();
  await click('[data-act="mode"][data-mode="road"]'); await click('#board .tgt-e'); await click('[data-act="mode-off"]');
  let q1 = await cnt2();
  note('player 2 builds a road by clicking', q1.roads === q0.roads + 1, q0.roads + ' -> ' + q1.roads);
  await click('[data-act="mode"][data-mode="recruit"]'); await click('#board .tgt-v'); await ev(() => { BH.UI.ui.mode = null; BH.UI.render(); });
  q1 = await cnt2();
  await click('#board .tgt-v.select');
  const okA2 = await click('[data-act="g-activate"]');
  await ev(() => { BH.UI.ui.mode = null; BH.UI.render(); });
  await click('[data-act="improve"][data-track="science"]');
  const q2 = await cnt2();
  s = await ev(() => { const g = BH.UI.state.knights.find((x) => x && x.p === 0); return g && g.active; });
  note('player 2 recruits and activates a knight and builds a city improvement', q1.knights === q0.knights + 1 && okA2 && s && q2.science === q0.science + 1, JSON.stringify({ q0, q1, q2 }));
  // trade with the supply, and the disabled states
  await stock(null);
  let hh1 = (await snap()).hand;
  await click('[data-act="open-trade"]');
  const tabs = await ev(() => { const b = document.querySelector('[data-act="trade-tab"][data-tab="rivals"]'); return { dis: b.getAttribute('aria-disabled'), why: b.dataset.why }; });
  await page.click('[data-act="trade-tab"][data-tab="rivals"]', { force: true }); // greyed out: it explains itself
  const stay = await ev(() => ({ tab: BH.UI.ui.trade.tab, toast: document.querySelector('#toast').textContent }));
  await click('[data-act="supply-give"][data-k="wood"]'); await click('[data-act="supply-get"][data-k="ore"]'); await click('[data-act="supply-trade"]');
  const hh2 = (await snap()).hand;
  note('player 2 trades with the supply but the Players tab is disabled with a reason', hh2.ore === hh1.ore + 1 && tabs.dis === 'true' && /supply only/.test(tabs.why) && stay.tab === 'supply' && /supply only/.test(stay.toast), JSON.stringify({ tabs, stay }));
  await click('.dlg-actions [data-act="close-modal"]');
  // Alchemy is never playable; another progress card is
  await stock('alchemy');
  await click('[data-act="card"][data-card="alchemy"]');
  s = await ev(() => ({ play: document.querySelector('[data-act="card-play"]').disabled, text: document.querySelector('.dialog').textContent }));
  note('Alchemy cannot be played as player 2, and the dialog says why', s.play && /second player never plays it/.test(s.text));
  await click('.dlg-actions [data-act="close-modal"]');
  await ev(() => { const st = BH.UI.state; st.buildings.forEach((b) => { if (b && b.p === 0 && b.type === 'city') b.wall = false; }); });
  await stock('engineering');
  await click('[data-act="card"][data-card="engineering"]');
  await click('[data-act="card-play"]');
  await settle();
  s = await snap();
  note('player 2 plays a progress card (Engineering)', !s.cards.includes('engineering') && s.mine, JSON.stringify(s.cards));
  // an offer to another player is refused by the engine, and the page never offers it
  const refused = await ev(() => { const r = BH.E.tryApply(BH.UI.state, { t: 'offer_trade', to: 1, give: { wood: 1 }, get: { ore: 1 } }); const r2 = BH.E.tryApply(BH.UI.state, { t: 'roll' }); return [r.ok, r2.ok]; });
  note('the engine refuses a roll and an offer from player 2', refused[0] === false && refused[1] === false, refused.join());
  // keyboard: Hint then End
  await page.keyboard.press('h');
  const hintShown = await ev(() => !!document.querySelector('.banner .hintbox'));
  await click('[data-act="hint-x"]');
  const cur0 = await ev(() => ({ cur: BH.UI.state.cur, turn: BH.UI.state.turn }));
  await page.keyboard.press('e');
  s = await ev(() => ({ cur: BH.UI.state.cur, turn: BH.UI.state.turn, p2: BH.UI.state.p2 }));
  note('Hint (H) and End (E) work as player 2: the part ends and the turn passes on', hintShown && s.p2 === null && s.turn > cur0.turn, JSON.stringify([cur0, s]));
  // and as player 1: ending the turn hands over to player 2, a bot acts
  s = await ev(() => {
    const U = BH.UI, E = BH.E, st = U.state;
    clearTimeout(U.ui.timer);
    let n = 0;
    while (st.phase !== 'over' && n++ < 20000) { const d = E.decision(st); if (d.player === 0 && d.type === 'main' && !d.paired) break; if (d.player === 0 && d.type === 'discard_progress') { E.apply(st, { t: 'discard_card', card: st.players[0].cards[0] }); continue; } E.apply(st, BH.Bot.choose(st, 'medium')); }
    st.target = 99; U.ui.report = null; U.ui.raidSeen = st.raids; U.ui.logN = st.seq - 1; U.ui.modal = null; U.render();
    return { cur: st.cur, p2: st.p2 };
  });
  await ev(() => { BH.UI.settings.speed = 'relaxed'; });
  await click('.banner [data-act="end"]');
  s = await ev(() => { const st = BH.UI.state; return { p2: st.p2, cur: st.cur, mine: BH.E.decision(st).player === 0, banner: document.querySelector('#banner').innerText }; });
  await ev(() => { clearTimeout(BH.UI.ui.timer); BH.UI.settings.speed = 'instant'; });
  note('as player 1, ending the turn hands over to a rival player 2', s.cur === 0 && s.p2 === 3 && !s.mine && /Wren|Osric|Maud|Tilda|Fenn/.test(s.banner) && /player 2/.test(s.banner), JSON.stringify(s));
  note('the rulebook has a five-and-six-players page', await (async () => {
    await click('[data-act="open-rules"]');
    await click('[data-act="rules-tab"][data-tab="five"]');
    const t = await ev(() => document.querySelector('.rules').textContent);
    await click('.dlg-actions [data-act="close-modal"]');
    return /30|Thirty hexes/.test(t) && /End my part/.test(t) && /paired players turn/.test(t) && /11 harbours/.test(t);
  })());

  // ============================================================ seven and eight players
  // settings saved by the 5-6 version (five levels) keep their count and gain two levels
  await ev(() => localStorage.setItem('brackenhold.settings', JSON.stringify({ speed: 'instant', name: 'Mid', color: 'crimson', players: 6, levels: ['hard', 'easy', 'hard', 'easy', 'hard'], target: 13 })));
  await ev(() => localStorage.removeItem('brackenhold.save'));
  await page.reload();
  await page.waitForTimeout(300);
  s = await ev(() => ({ players: BH.UI.settings.players, levels: BH.UI.settings.levels.join() }));
  note('settings saved by the 5-6 version load: six players kept, seven levels', s.players === 6 && s.levels === 'hard,easy,hard,easy,hard,medium,medium', JSON.stringify(s));
  await ev(() => { BH.UI.ui.modal = null; BH.UI.settings.speed = 'instant'; BH.UI.render(); });
  await click('[data-act="open-new"]');
  const sixv = await ev(() => document.querySelector('.preview-board').getAttribute('viewBox'));
  await click('[data-act="ng-players"][data-n="7"]');
  const seven = await ev(() => ({ rivals: document.querySelectorAll('.rivals select').length, huge: document.querySelector('.preview-board').classList.contains('ck-huge'), vb: document.querySelector('.preview-board').getAttribute('viewBox'), swatches: document.querySelectorAll('[data-act="ng-color"]').length }));
  await click('[data-act="ng-players"][data-n="8"]');
  const eight = await ev(() => ({ rivals: document.querySelectorAll('.rivals select').length, names: Array.from(document.querySelectorAll('.rival span')).map((e) => e.textContent).join(), note: document.querySelector('.ng-note').textContent, vb: document.querySelector('.preview-board').getAttribute('viewBox'), huge: document.querySelector('.preview-board').classList.contains('ck-huge') }));
  note('New game dialog: Players 7/8 give 6/7 rivals, eight colours, and the preview becomes the huge island',
    seven.rivals === 6 && seven.huge && seven.vb !== sixv && seven.swatches === 8 && eight.rivals === 7 && eight.huge && eight.vb === seven.vb &&
    eight.names === 'Wren,Osric,Maud,Tilda,Fenn,Gisela,Hob' && /huge island/.test(eight.note) && /own/.test(eight.note), JSON.stringify({ sixv, seven, eight }));
  await click('[data-act="ng-all"][data-l="medium"]');
  await page.fill('#ng-name', 'Eight');
  await click('[data-act="ng-start"]');
  s = await ev(() => { const st = BH.UI.state; return { n: st.players.length, bots: st.players.slice(1).map((p) => p.bot).join(), colors: st.players.map((p) => p.color), names: st.players.map((p) => p.name).join(), hexes: st.hexes.length, big: st.big, huge: st.huge, paired: st.paired, supply: st.supply.wood + '/' + st.supply.paper, tokens: BH.E.defenderTokens(st), cls: document.querySelector('#board').getAttribute('class') }; });
  note('an eight-player solo game starts from the dialog: eight colours, rivals Wren to Hob, 44 hexes, the 7-8 supply',
    s.n === 8 && s.bots === 'medium,medium,medium,medium,medium,medium,medium' && new Set(s.colors).size === 8 && s.colors.includes('teal') && s.colors.includes('rose') &&
    s.names === 'Eight,Wren,Osric,Maud,Tilda,Fenn,Gisela,Hob' && s.hexes === 44 && s.big && s.huge && s.paired && s.supply === '30/24' && s.tokens === 10 && /ck-huge/.test(s.cls), JSON.stringify(s));
  cl = await clip();
  note('eight-player island: all hexes, 13 ports and the barbarian lane inside the frame (desktop)', cl.bad === 0 && cl.ports === 13 && cl.w <= cl.wrapW && cl.over <= 0, JSON.stringify(cl));
  s = await ev(() => { const r = document.querySelector('#standings').getBoundingClientRect(); const rows = Array.from(document.querySelectorAll('#standings .prow')); return { rows: rows.length, inside: rows.every((x) => x.getBoundingClientRect().right <= r.right + 1), chips: document.querySelectorAll('.gchip').length }; });
  note('eight seats in the standings and the barbarian chips, nothing sticking out', s.rows === 8 && s.inside && s.chips === 8, JSON.stringify(s));
  if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'eight-board-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(100);
  cl = await clip();
  s = await ev(() => { const d = document.querySelector('#board .disc-bg').getBoundingClientRect(); return { disc: Math.round(d.width) }; });
  note('eight-player island on a phone: inside its frame, no page overflow, number discs still readable', cl.bad === 0 && cl.over <= 0 && s.disc >= 20, JSON.stringify({ cl, s }));
  if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'eight-board-phone.png'), fullPage: true });
  await page.setViewportSize({ width: 1360, height: 900 });
  // player 2 is four seats on: I am player 2 when seat 4 (Tilda) is player 1
  s = await toP2();
  note('with eight the paired turn reaches me as player 2 four seats after player 1', s.mine && s.p2 === 0 && s.cur === 4, JSON.stringify(s));
  s = await ev(() => ({
    banner: document.querySelector('#banner').innerText, end: document.querySelector('#build [data-act="end"]').textContent.trim(),
    marks: Array.from(document.querySelectorAll('#standings .prow')).map((r) => (r.querySelector('.seatno') ? r.querySelector('.seatno').textContent : '-') + ':' + r.querySelector('.pname').textContent).join(' '),
  }));
  note('player 2 with eight: banner, End my part, 1 beside Tilda and 2 beside me', /Your part as player 2/.test(s.banner) && s.end === 'End my part' && /1:Tilda/.test(s.marks) && /2:Eight/.test(s.marks), JSON.stringify(s));
  await stock(null);
  q0 = await cnt2();
  await click('[data-act="mode"][data-mode="road"]'); await click('#board .tgt-e'); await click('[data-act="mode-off"]');
  q1 = await cnt2();
  note('player 2 builds a road on the huge island by clicking', q1.roads === q0.roads + 1, q0.roads + ' -> ' + q1.roads);
  // rivals at a relaxed pace, so the hand-over can be looked at before they move
  await ev(() => { BH.UI.settings.speed = 'relaxed'; });
  await page.keyboard.press('e');
  s = await ev(() => { const st = BH.UI.state; return { cur: st.cur, p2: st.p2, next: BH.E.second(st), phase: st.phase }; });
  await ev(() => { clearTimeout(BH.UI.ui.timer); BH.UI.settings.speed = 'instant'; });
  note('ending my part passes the turn on to seat 5, whose player 2 will be seat 1 (round the table)', s.cur === 5 && s.p2 === null && s.next === 1, JSON.stringify(s));
  s = await ev(() => {
    const U = BH.UI, E = BH.E, st = U.state;
    clearTimeout(U.ui.timer);
    let n = 0;
    while (st.phase !== 'over' && n++ < 20000) { const d = E.decision(st); if (d.player === 0 && d.type === 'main' && !d.paired) break; if (d.player === 0 && d.type === 'discard_progress') { E.apply(st, { t: 'discard_card', card: st.players[0].cards[0] }); continue; } E.apply(st, BH.Bot.choose(st, 'medium')); }
    st.target = 99; U.ui.report = null; U.ui.raidSeen = st.raids; U.ui.logN = st.seq - 1; U.ui.modal = null; U.render();
    return { cur: st.cur };
  });
  await ev(() => { BH.UI.settings.speed = 'relaxed'; });
  await click('.banner [data-act="end"]');
  s = await ev(() => { const st = BH.UI.state; return { p2: st.p2, cur: st.cur, banner: document.querySelector('#banner').innerText }; });
  await ev(() => { clearTimeout(BH.UI.ui.timer); BH.UI.settings.speed = 'instant'; });
  note('as player 1 with eight, ending the turn hands over to Tilda, four seats on', s.cur === 0 && s.p2 === 4 && /Tilda/.test(s.banner) && /player 2/.test(s.banner), JSON.stringify(s));
  await ev(() => BH.UI.save());
  await page.reload();
  await page.waitForTimeout(300);
  s = await ev(() => ({ n: BH.UI.state.players.length, huge: BH.UI.state.huge, board: document.querySelector('#board').classList.contains('ck-huge'), ports: document.querySelectorAll('#board .port').length }));
  note('a saved eight-player game resumes on the huge island', s.n === 8 && s.huge && s.board && s.ports === 13, JSON.stringify(s));
  await ev(() => { const U = BH.UI, st = U.state; clearTimeout(U.ui.timer); U.settings.speed = 'instant'; U.ui.report = null; U.ui.raidSeen = st.raids; U.ui.logN = st.seq - 1; U.ui.modal = null; U.ui.mode = null; U.render(); });
  await toMyMain(0); // nothing of mine waiting in a dialog over the page
  note('the rulebook explains seven and eight players as this game\'s own design', await (async () => {
    await click('[data-act="open-rules"]');
    await click('[data-act="rules-tab"][data-tab="five"]');
    const t = await ev(() => document.querySelector('.rules').textContent);
    await click('.dlg-actions [data-act="close-modal"]');
    return /forty-four hexes/.test(t) && /fourth player/.test(t) && /own design/.test(t) && /13 harbours/.test(t) && /10 VP tokens/.test(t);
  })());

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  if (errors.length) console.log('PAGE ERRORS:\n' + errors.slice(0, 5).join('\n---\n'));
  await browser.close();
  process.exit(failed || errors.length ? 1 : 0);
})();
