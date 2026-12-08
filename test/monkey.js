// UI monkey test: drives the real page with random clicks on whatever is clickable, topping up the
// human's hand so every dialog and targeting flow gets exercised. Fails on any page error.
// Usage: node test/monkey.js [steps] [seed] [width] [height] [--advisor] [--players 5..8]
const path = require('path');
const { chromium } = require('playwright');

const steps = parseInt(process.argv[2] || '1500', 10);
let seed = parseInt(process.argv[3] || '1', 10);
const width = parseInt(process.argv[4] || '1360', 10);
const height = parseInt(process.argv[5] || '900', 10);
const advisor = process.argv.includes('--advisor');
const pi = process.argv.indexOf('--players');
const players = pi > 0 ? parseInt(process.argv[pi + 1], 10) : 4; // 5 or 6: the bigger island and the paired turn; 7 or 8: the huge island
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message + '\n' + (e.stack || '')));
  await page.goto('file://' + path.join(__dirname, '..', 'cities.html'));
  await page.waitForTimeout(400);
  await page.evaluate((n) => { BH.UI.settings.speed = 'instant'; if (n > 4) { BH.UI.ui.modal = null; BH.UI.settings.players = n; BH.UI.newGame(); BH.UI.settings.speed = 'instant'; } BH.UI.schedule(); }, players);

  const seen = {};
  let games = 0, lastTurn = 0, stuck = 0;
  for (let i = 0; i < steps; i++) {
    // give the human things to do
    if (!advisor && i % 25 === 0) {
      await page.evaluate((r) => {
        const st = BH.UI.state;
        if (!st || st.phase === 'setup' || st.phase === 'over') return;
        const me = st.players[BH.UI.me];
        for (const k of BH.ALL) { const n = Math.min(2, st.supply[k]); st.supply[k] -= n; me.hand[k] += n; }
        const ids = Object.keys(BH.CARDS).filter((c) => BH.CARDS[c].when !== 'vp');
        const id = ids[Math.floor(r * ids.length)];
        const deck = st.decks[BH.CARDS[id].deck];
        const at = deck.indexOf(id);
        if (at >= 0 && me.cards.length < 6) { deck.splice(at, 1); me.cards.push(id); }
        BH.UI.render();
      }, rnd());
    }
    const info = await page.evaluate(() => {
      const st = BH.UI.state;
      const d = BH.E.decision(st);
      const vis = (el) => !el.disabled && !el.dataset.why && el.getClientRects().length > 0;
      const dialog = document.querySelector('.dialog');
      const scope = dialog || document;
      const els = Array.from(scope.querySelectorAll('[data-act]')).filter(vis);
      const tg = dialog ? [] : Array.from(document.querySelectorAll('#board .tgt'));
      document.querySelectorAll('[data-mk]').forEach((el) => el.removeAttribute('data-mk'));
      els.forEach((el, n) => el.setAttribute('data-mk', 'a' + n));
      tg.forEach((el, n) => el.setAttribute('data-mk', 't' + n));
      const pill = document.querySelector('.peek-pill');
      return {
        phase: st.phase, turn: st.turn, type: d.type, mine: d.player === BH.UI.me, dialog: !!dialog, pill: !!pill,
        acts: els.map((el) => ({ mk: el.getAttribute('data-mk'), act: el.dataset.act })),
        tgts: tg.map((el) => el.getAttribute('data-mk')),
      };
    });
    if (errors.length) break;
    if (info.turn !== lastTurn) { lastTurn = info.turn; stuck = 0; } else stuck++;
    if (info.phase === 'over') {
      games++;
      await page.evaluate(() => { BH.UI.ui.modal = null; BH.UI.newGame(); BH.UI.settings.speed = 'instant'; });
      continue;
    }
    if (info.pill) { await page.click('.peek-pill'); continue; }
    let pick = null;
    if (advisor && info.mine) {
      // play the human seat the way the hint suggests, through the same buttons a person would use
      const doIt = info.acts.find((a) => a.act === 'hint-do');
      const ask = info.acts.find((a) => a.act === 'hint');
      const ok = info.acts.find((a) => a.act === 'report-ok');
      if (ok) pick = ok.mk; else if (doIt) pick = doIt.mk; else if (ask && rnd() < 0.97) pick = ask.mk;
      if (pick) {
        try { await page.click(`[data-mk="${pick}"]`, { timeout: 1500, force: true }); } catch (err) { /* re-rendered */ }
        await page.waitForTimeout(4);
        continue;
      }
    }
    const banned = new Set(['open-new', 'ng-start', 'scrim', 'show-over', 'close-over']);
    let acts = info.acts.filter((a) => !banned.has(a.act));
    if (info.tgts.length && rnd() < 0.8) {
      pick = info.tgts[Math.floor(rnd() * info.tgts.length)];
    } else if (acts.length) {
      // keep the game moving: do not dither in menus forever
      const w = (a) => (a.act === 'end' ? (stuck > 12 ? 30 : 2) : a.act === 'roll' || a.act.startsWith('submit-') ? 40 : a.act === 'open-rules' || a.act === 'rules-tab' ? 0.2 : a.act === 'close-modal' ? 1.5 : a.act === 'peek' || a.act === 'pick-del' || a.act === 'tr-give-del' || a.act === 'tr-want-del' ? 0.12 : 1);
      const total = acts.reduce((n, a) => n + w(a), 0);
      let k = rnd() * total;
      for (const a of acts) { k -= w(a); if (k <= 0) { pick = a.mk; seen[a.act] = (seen[a.act] || 0) + 1; break; } }
    }
    if (!pick) { await page.waitForTimeout(30); continue; }
    try {
      await page.click(`[data-mk="${pick}"]`, { timeout: 1500, force: true });
    } catch (err) {
      // the element was re-rendered between listing and clicking: fine, go round again
    }
    await page.waitForTimeout(8);
  }
  const final = await page.evaluate(() => {
    const st = BH.UI.state;
    return { turn: st.turn, phase: st.phase, vp: st.players.map((p) => BH.E.vp(st, p.id)), raids: st.raids };
  });
  console.log('games finished:', games, 'final:', JSON.stringify(final));
  console.log('actions clicked:', Object.entries(seen).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ':' + v).join(' '));
  if (errors.length) {
    console.log('ERRORS:\n' + errors.slice(0, 5).join('\n---\n'));
    await page.screenshot({ path: path.join(process.env.SHOT_DIR || '.', 'monkey-error.png') });
    process.exitCode = 1;
  } else console.log('no page errors');
  await browser.close();
})();
