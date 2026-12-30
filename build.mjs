// Bundles the sources into single-file pages:
//   index.html                   — the main menu: pick Oakhaven, Cities & Knights, Saltwind Isles or Corsair Reach
//   classic.html                 — Oakhaven, the classic island game, a complete standalone page
//   cities.html                  — Cities & Knights, a complete standalone page (open it straight from disk)
//   seafarers.html               — Saltwind Isles, the seafaring game, also standalone
//   explorers.html               — Corsair Reach, the explorers & pirates game, also standalone
//   dist/artifact.html           — Cities & Knights without the document shell, for hosts that add their own
//                                  (no server there, so it alone switches online play off)
//   dist/seafarers-artifact.html — Saltwind Isles without the document shell (online play off, as above)
//   dist/classic-artifact.html   — Oakhaven without the document shell (online play off, as above)
//   dist/explorers-artifact.html — Corsair Reach without the document shell (online play off, as above)
//   traders.html                 — Traders & Barbarians, the scenarios and variants for the classic game
//   dist/traders-artifact.html   — Traders & Barbarians without the document shell (online play off)
//   public/                      — copies of the pages, the only thing a static host (Vercel) serves
// Usage: node build.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(root, p), 'utf8');
const bundle = (files) =>
  files.filter((f) => existsSync(join(root, f))).map((f) => `// ---- ${f}\n${read(f)}`).join('\n').replace(/<\/script/gi, '<\\/script');

const fonts =
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500..800&family=Figtree:wght@400;500;600;700&display=swap">';
const doc = (head, body) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${head}
</head>
<body>
${body}
</body>
</html>
`;
// a quiet way back to the main menu, in the header of each game page (not in the artifacts: no menu there)
const MENU_LINK = '<a class="btn menu-link" href="index.html" title="Back to the main menu">Menu</a>';
const MENU_CSS = '.menu-link { text-decoration: none; color: var(--ink-2); font-weight: 600; }\n.menu-link:hover { color: var(--ink); }\n';

// ------------------------------------------------------------ Cities & Knights
const ckScripts = [
  'src/core/topology.js',
  'src/core/cards.js',
  'src/core/boardgen.js',
  'src/core/recap.js', // BH.Recap: the recap on the final scores, the same in all five games
  'src/core/engine.js',
  'src/ai/bots.js',
  'src/ui/art.js',
  'src/ui/chat.js', // BH.Chat: the room chat, the same in all five games
  'src/ui/board.js',
  'src/ui/rules.js',
  'src/ui/app.js',
  'src/ui/table.js',
  'src/ui/net.js',
  'src/ui/dialogs.js',
];
const ckJs = bundle(ckScripts);
const ckCss = read('src/ui/styles.css');
const ckPage = read('src/ui/page.html');
const ckHead = (extraCss) => `<title>Catan</title>
<meta name="claude:viewport-fit-sides" content="cover">
${fonts}
<style>
${ckCss}${extraCss}</style>`;
// `flags` is script run before the game: the artifact has no server behind it, so it hides online play
const ckBody = (flags, page) => `${page}
<script>
${flags}${ckJs}
BH.UI.init();
</script>`;
const NAV = '<nav class="top-actions" aria-label="Game">';
if (!ckPage.includes(NAV)) throw new Error('src/ui/page.html: header nav not found for the Menu link');
const ckPageMenu = ckPage.replace(NAV, NAV + '\n      ' + MENU_LINK);

// ------------------------------------------------------------ Saltwind Isles
const sfScripts = [
  'src/core/boardgen.js', // BH.rand, BH.shuffle, BH.PIPS
  'src/core/recap.js', // BH.Recap: the recap on the final scores, the same in all five games
  'src/ui/art.js', // BH.Art terrain tiles, pieces, icons
  'src/ui/chat.js', // BH.Chat: the room chat, the same in all five games
  'src/sf/core/topology.js',
  'src/sf/core/cards.js',
  'src/sf/core/scenarios.js',
  'src/sf/core/boardgen.js',
  'src/sf/core/engine.js',
  'src/sf/ai/bots.js',
  'src/sf/ui/art.js',
  'src/sf/ui/board.js',
  'src/sf/ui/rules.js',
  'src/sf/ui/app.js',
  'src/sf/ui/net.js',
  'src/sf/ui/dialogs.js',
];
const sfReady = existsSync(join(root, 'src/sf/ui/page.html')) && existsSync(join(root, 'src/sf/ui/app.js'));
const sfJs = bundle(sfScripts);
const sfCss = sfReady ? read('src/ui/styles.css') + '\n' + read('src/sf/ui/styles.css') : '';
const sfPage = sfReady ? read('src/sf/ui/page.html') : '';
const sfHead = (extraCss) => `<title>Saltwind Isles</title>
<meta name="claude:viewport-fit-sides" content="cover">
${fonts}
<style>
${sfCss}${extraCss}</style>`;
// `flags`: as for Cities & Knights, the artifact has no server behind it and hides online play
const sfBody = (flags, page) => `${page}
<script>
${flags}${sfJs}
SF.UI.init();
</script>`;

// ------------------------------------------------------------ Oakhaven, the classic island game
const clScripts = [
  'src/core/boardgen.js', // BH.rand, BH.shuffle, BH.PIPS
  'src/core/recap.js', // BH.Recap: the recap on the final scores, the same in all five games
  'src/ui/art.js', // BH.Art terrain tiles, pieces, icons
  'src/ui/chat.js', // BH.Chat: the room chat, the same in all five games
  'src/classic/core/topology.js',
  'src/classic/core/cards.js',
  'src/classic/core/boardgen.js',
  'src/classic/core/engine.js',
  'src/classic/ai/bots.js',
  'src/classic/ui/art.js',
  'src/classic/ui/board.js',
  'src/classic/ui/rules.js',
  'src/classic/ui/app.js',
  'src/classic/ui/net.js',
  'src/classic/ui/dialogs.js',
];
const clReady = existsSync(join(root, 'src/classic/ui/page.html')) && existsSync(join(root, 'src/classic/ui/app.js'));
const clJs = bundle(clScripts);
const clCss = clReady ? read('src/ui/styles.css') + '\n' + read('src/classic/ui/styles.css') : '';
const clPage = clReady ? read('src/classic/ui/page.html') : '';
const clHead = (extraCss) => `<title>Oakhaven</title>
<meta name="claude:viewport-fit-sides" content="cover">
${fonts}
<style>
${clCss}${extraCss}</style>`;
// `flags`: as for the other two, the artifact has no server behind it and hides online play
const clBody = (flags, page) => `${page}
<script>
${flags}${clJs}
CL.UI.init();
</script>`;

// ------------------------------------------------------------ Corsair Reach, the explorers & pirates game
const epScripts = [
  'src/core/boardgen.js', // BH.rand, BH.shuffle, BH.PIPS
  'src/core/recap.js', // BH.Recap: the recap on the final scores, the same in all five games
  'src/ui/art.js', // BH.Art terrain tiles, pieces, icons
  'src/ui/chat.js', // BH.Chat: the room chat, the same in all five games
  'src/ep/core/topology.js',
  'src/ep/core/cards.js',
  'src/ep/core/boardgen.js',
  'src/ep/core/engine.js',
  'src/ep/ai/bots.js',
  'src/ep/ui/art.js',
  'src/ep/ui/board.js',
  'src/ep/ui/rules.js',
  'src/ep/ui/app.js',
  'src/ep/ui/net.js',
  'src/ep/ui/dialogs.js',
];
const epReady = existsSync(join(root, 'src/ep/ui/page.html')) && existsSync(join(root, 'src/ep/ui/app.js'));
const epJs = bundle(epScripts);
const epCss = epReady ? read('src/ui/styles.css') + '\n' + read('src/ep/ui/styles.css') : '';
const epPage = epReady ? read('src/ep/ui/page.html') : '';
const epHead = (extraCss) => `<title>Corsair Reach</title>
<meta name="claude:viewport-fit-sides" content="cover">
${fonts}
<style>
${epCss}${extraCss}</style>`;
// `flags`: as for the other games, the artifact has no server behind it and hides online play
const epBody = (flags, page) => `${page}
<script>
${flags}${epJs}
EP.UI.init();
</script>`;

// ------------------------------------------------------------ Traders & Barbarians
// scenario rules (src/tb/core/sc_*.js), their bots (src/tb/ai/sc_*.js) and their table plug-ins
// (src/tb/ui/sc_*.js) are picked up when present, in name order
const scFiles = (dir) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)).filter((n) => /^sc_.*\.js$/.test(n)).sort().map((n) => dir + '/' + n) : []);
const tbScripts = [
  'src/core/boardgen.js', // BH.rand, BH.shuffle, BH.PIPS
  'src/core/recap.js', // BH.Recap: the recap on the final scores, the same in all five games
  'src/ui/art.js', // BH.Art terrain tiles, pieces, icons
  'src/ui/chat.js', // BH.Chat: the room chat, the same in all five games
  'src/classic/core/topology.js',
  'src/classic/core/cards.js',
  'src/classic/core/boardgen.js', // CL.GRID, CL.boardInfo, CL.spiralOrder, the fairness checks
  'src/tb/core/topology.js',
  'src/tb/core/cards.js',
  'src/tb/core/boardgen.js',
  'src/tb/core/engine.js',
  ...scFiles('src/tb/core'),
  'src/tb/ai/bots.js',
  ...scFiles('src/tb/ai'),
  'src/classic/ui/art.js', // CL.Art: the sea frame, number discs, icons
  'src/tb/ui/art.js',
  'src/tb/ui/board.js',
  'src/tb/ui/rules.js',
  'src/tb/ui/app.js',
  'src/tb/ui/net.js',
  'src/tb/ui/dialogs.js',
  ...scFiles('src/tb/ui'),
];
const tbReady = existsSync(join(root, 'src/tb/ui/page.html')) && existsSync(join(root, 'src/tb/ui/app.js'));
const tbJs = bundle(tbScripts);
const tbCss = tbReady ? read('src/ui/styles.css') + '\n' + read('src/tb/ui/styles.css') : '';
const tbPage = tbReady ? read('src/tb/ui/page.html') : '';
const tbHead = (extraCss) => `<title>Traders &amp; Barbarians</title>
<meta name="claude:viewport-fit-sides" content="cover">
${fonts}
<style>
${tbCss}${extraCss}</style>`;
// `flags`: the artifact has no server behind it and hides online play
const tbBody = (flags, page) => `${page}
<script>
${flags}${tbJs}
TB.UI.init();
</script>`;

// ------------------------------------------------------------ the main menu
const menuJs = bundle(['src/ui/art.js', 'src/sf/ui/art.js', 'src/ep/ui/art.js', 'src/classic/ui/art.js', 'src/tb/ui/art.js', 'src/menu/menu.js']);
const menuCss = read('src/ui/styles.css') + '\n' + read('src/menu/menu.css');
const menuPage = read('src/menu/page.html');
// an invite link to an online room (?room=CODE) goes to its game's page before anything draws: Saltwind
// Isles invites say game=seafarers, Oakhaven invites game=classic, Corsair Reach invites game=explorers, anything
// else is Cities & Knights (whose page sends a code of another game on to the right page once the server has said which it is)
const forward = `<script>
(function () { var q = location.search; if (/[?&]room=/i.test(q)) location.replace((/[?&]game=seafarers(&|$)/i.test(q) ? 'seafarers.html' : /[?&]game=classic(&|$)/i.test(q) ? 'classic.html' : /[?&]game=explorers(&|$)/i.test(q) ? 'explorers.html' : /[?&]game=traders(&|$)/i.test(q) ? 'traders.html' : 'cities.html') + q + location.hash); })();
</script>`;
const menuHtml = doc(
  `<title>Catan — choose a game</title>
<meta name="claude:viewport-fit-sides" content="cover">
${forward}
${fonts}
<style>
${menuCss}</style>`,
  `${menuPage}
<script>
${menuJs}
BH.Menu.init();
</script>`
);

// ------------------------------------------------------------ write
mkdirSync(join(root, 'dist'), { recursive: true });
mkdirSync(join(root, 'public'), { recursive: true });
const out = (name, html) => {
  writeFileSync(join(root, name), html);
  if (!name.startsWith('dist/')) writeFileSync(join(root, 'public', name), html);
};
out('dist/artifact.html', `${ckHead('')}\n${ckBody('window.BH_NO_ONLINE = true;\n', ckPage)}\n`);
out('cities.html', doc(ckHead(MENU_CSS), ckBody('', ckPageMenu)));
const built = ['index.html', 'cities.html'];
if (sfReady) {
  out('dist/seafarers-artifact.html', `${sfHead('')}\n${sfBody('window.BH_NO_ONLINE = true;\n', sfPage.replace(/<!--menu-->/g, ''))}\n`);
  out('seafarers.html', doc(sfHead(MENU_CSS), sfBody('', sfPage.replace(/<!--menu-->/g, MENU_LINK))));
  built.push('seafarers.html');
}
if (clReady) {
  out('dist/classic-artifact.html', `${clHead('')}\n${clBody('window.BH_NO_ONLINE = true;\n', clPage.replace(/<!--menu-->/g, ''))}\n`);
  out('classic.html', doc(clHead(MENU_CSS), clBody('', clPage.replace(/<!--menu-->/g, MENU_LINK))));
  built.push('classic.html');
}
if (epReady) {
  out('dist/explorers-artifact.html', `${epHead('')}\n${epBody('window.BH_NO_ONLINE = true;\n', epPage.replace(/<!--menu-->/g, ''))}\n`);
  out('explorers.html', doc(epHead(MENU_CSS), epBody('', epPage.replace(/<!--menu-->/g, MENU_LINK))));
  built.push('explorers.html');
}
if (tbReady) {
  out('dist/traders-artifact.html', `${tbHead('')}\n${tbBody('window.BH_NO_ONLINE = true;\n', tbPage.replace(/<!--menu-->/g, ''))}\n`);
  out('traders.html', doc(tbHead(MENU_CSS), tbBody('', tbPage.replace(/<!--menu-->/g, MENU_LINK))));
  built.push('traders.html');
}
out('index.html', menuHtml);
console.log(
  'built ' + built.join(', ') + ' (also in public/), dist/artifact.html' + (sfReady ? ', dist/seafarers-artifact.html' : '') +
  (clReady ? ', dist/classic-artifact.html' : '') + (epReady ? ', dist/explorers-artifact.html' : '') + (tbReady ? ', dist/traders-artifact.html' : '') +
  ' (' + Math.round(ckJs.length / 1024) + ' KB + ' + Math.round(sfJs.length / 1024) + ' KB + ' + Math.round(clJs.length / 1024) + ' KB + ' +
  Math.round(epJs.length / 1024) + ' KB + ' + Math.round(tbJs.length / 1024) + ' KB of script)'
);
