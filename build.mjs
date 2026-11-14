// Bundles the sources into two single-file pages:
//   index.html         — a complete standalone page (open it straight from disk)
//   dist/artifact.html — the same page without the document shell, for hosts that add their own
//                        (no server there, so it alone switches online play off)
//   public/index.html  — a copy of index.html, the only thing a static host (Vercel) serves
// Usage: node build.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(root, p), 'utf8');

const scripts = [
  'src/core/topology.js',
  'src/core/cards.js',
  'src/core/boardgen.js',
  'src/core/engine.js',
  'src/ai/bots.js',
  'src/ui/art.js',
  'src/ui/board.js',
  'src/ui/rules.js',
  'src/ui/app.js',
  'src/ui/table.js',
  'src/ui/net.js',
  'src/ui/dialogs.js',
];

const js = scripts.filter((f) => existsSync(join(root, f))).map((f) => `// ---- ${f}\n${read(f)}`).join('\n').replace(/<\/script/gi, '<\\/script');
const css = read('src/ui/styles.css');
const page = read('src/ui/page.html');
const fonts =
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500..800&family=Figtree:wght@400;500;600;700&display=swap">';

const head = `<title>Brackenhold</title>
<meta name="claude:viewport-fit-sides" content="cover">
${fonts}
<style>
${css}</style>`;
// `flags` is script run before the game: the artifact has no server behind it, so it hides online play
const body = (flags) => `${page}
<script>
${flags}${js}
BH.UI.init();
</script>`;

mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/artifact.html'), `${head}\n${body('window.BH_NO_ONLINE = true;\n')}\n`);
writeFileSync(
  join(root, 'index.html'),
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${head}
</head>
<body>
${body('')}
</body>
</html>
`
);
// public/ holds only what a static host should serve
mkdirSync(join(root, 'public'), { recursive: true });
writeFileSync(join(root, 'public/index.html'), readFileSync(join(root, 'index.html'), 'utf8'));
console.log('built index.html, public/index.html and dist/artifact.html (' + Math.round(js.length / 1024) + ' KB of script)');
