// Local server for online play: serves the built pages (the menu, Cities & Knights, Saltwind Isles,
// Oakhaven, Corsair Reach and Traders & Barbarians) and the room endpoint from one process, with rooms kept in memory. Usage: node server/dev.js [port]
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { handle } = require('./rooms.js');
const { getStore } = require('./store.js');

function start(port) {
  const store = getStore();
  const root = path.join(__dirname, '..');
  // what a request path serves; extensionless paths too, as the static host does (cleanUrls)
  const PAGES = {
    '/': 'index.html', '/index.html': 'index.html',
    '/cities': 'cities.html', '/cities.html': 'cities.html',
    '/seafarers': 'seafarers.html', '/seafarers.html': 'seafarers.html',
    '/classic': 'classic.html', '/classic.html': 'classic.html',
    '/explorers': 'explorers.html', '/explorers.html': 'explorers.html',
    '/traders': 'traders.html', '/traders.html': 'traders.html',
  };
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (req.method === 'POST' && url === '/api/room') {
      let raw = '';
      req.on('data', (c) => { raw += c; if (raw.length > 200000) req.destroy(); });
      req.on('end', async () => {
        let body = null;
        try { body = JSON.parse(raw || '{}'); } catch (err) { body = null; }
        const out = await handle(body, store);
        if (out.cause) console.error(out.cause);
        res.writeHead(out.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(out.json));
      });
      return;
    }
    const file = req.method === 'GET' && Object.prototype.hasOwnProperty.call(PAGES, url) ? path.join(root, PAGES[url]) : null;
    if (file && fs.existsSync(file)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(file));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  });
  return new Promise((resolve) => server.listen(port || 0, '127.0.0.1', () => resolve(server)));
}

module.exports = { start };

if (require.main === module) {
  start(parseInt(process.argv[2] || '5173', 10)).then((s) => console.log('Catan on http://127.0.0.1:' + s.address().port));
}
