// The game recap on the page: finishes a bot game inside each of the five built pages, opens the final scores
// and checks the recap is there, names everybody, and sits clear of the score table at desktop and phone size.
// Usage: node test/recap_ui.js [folder for screenshots]
const path = require('path');
const { chromium } = require('playwright');
const shots = process.argv[2];
const PAGES = [['cities', 'BH'], ['classic', 'CL'], ['seafarers', 'SF'], ['explorers', 'EP'], ['traders', 'TB']];

(async () => {
  const browser = await chromium.launch();
  let fails = 0;
  const note = (ok, what) => { if (!ok) fails++; console.log((ok ? '  ok  ' : 'FAIL  ') + what); };
  await Promise.all(PAGES.map(async ([file, ns]) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('file://' + path.join(__dirname, '..', file + '.html'));
    await page.waitForFunction((n) => window[n] && window[n].UI && window[n].UI.state, ns);
    await page.evaluate((n) => {
      const N = window[n], U = N.UI, E = N.E, box = { rng: 5 };
      const st = E.newGame({ seed: 77, players: [['You', 'crimson', null], ['Wren', 'azure', 'hard'], ['Osric', 'ivory', 'medium'], ['Maud', 'violet', 'easy']].map((x) => ({ name: x[0], color: x[1], bot: x[2] })) });
      for (let i = 0; st.phase !== 'over' && i < 60000; i++) {
        const d = E.decision(st), p = d.player != null ? d.player : d.p;
        let a = null;
        try { a = N.Bot ? N.Bot.choose(st, 'medium') : N.Bots.decide(st, p, 'medium'); } catch (err) { a = null; }
        if (!a || !E.tryApply(st, a).ok) E.apply(st, E.randomAction(st, box));
      }
      U.state = st; U.me = 0; U.ui.modal = null; U.ui.overSeen = false; U.render();
    }, ns);
    for (const [size, width, height] of [['desktop', 1280, 900], ['phone', 390, 844]]) {
      await page.setViewportSize({ width, height });
      const r = await page.evaluate(() => {
        const q = (s) => document.querySelector('.dialog ' + s);
        const rec = q('.recap');
        if (!rec) return null;
        const wrap = q('.tablewrap'), table = q('.score'), body = q('.dlg-body');
        const boxes = Array.from(body.children).map((x) => x.getBoundingClientRect());
        return {
          players: rec.querySelectorAll('.rc-players > li').length, lines: rec.querySelectorAll('.rc-good span, .rc-bad span').length,
          stats: Array.from(rec.querySelectorAll('.rc-stats tbody tr:not(.rc-group)')).map((x) => x.querySelectorAll('td').length),
          heads: Array.from(rec.querySelectorAll('.rc-stats .rc-group')).every((x) => x.querySelectorAll('th[scope="col"]').length === 4),
          whole: rec.querySelector('.rc-stats').offsetWidth <= rec.querySelector('.tablewrap').clientWidth,
          table: wrap.clientHeight >= table.offsetHeight, clear: boxes.every((b, i) => !i || b.top >= boxes[i - 1].bottom - 0.5),
          fits: body.scrollWidth <= body.clientWidth, scrolls: body.scrollHeight > body.clientHeight,
        };
      });
      const at = file + ', ' + size + ': ';
      note(!!r, at + 'the recap shows on the final scores');
      if (!r) continue;
      note(r.players === 4 && r.lines === 8, at + 'a good and a bad line for everybody');
      note(r.stats.length >= 8 && r.stats.every((n) => n === 4) && r.heads, at + 'a stats table with a column for everybody (' + r.stats.length + ' rows)');
      note(r.whole, at + 'all four columns fit without scrolling');
      note(r.table, at + 'the whole score table shows');
      note(r.clear, at + 'nothing overlaps');
      note(r.fits, at + 'no sideways scrolling');
      if (shots) {
        await page.screenshot({ path: path.join(shots, file + '-' + size + '.png') });
        await page.evaluate(() => { const b = document.querySelector('.dialog .dlg-body'); b.scrollTop = b.scrollHeight; });
        await page.screenshot({ path: path.join(shots, file + '-' + size + '-stats.png') });
        await page.evaluate(() => { document.querySelector('.dialog .dlg-body').scrollTop = 0; });
      }
    }
    note(!errors.length, file + ': no page errors' + (errors.length ? ' ' + errors.join('; ') : ''));
  }));
  await browser.close();
  console.log(fails ? fails + ' failed' : 'all passed');
  process.exit(fails ? 1 : 0);
})();
