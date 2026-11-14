// Local server for online play: serves the built page and the room endpoint from one process,
// with rooms kept in memory. Usage: node server/dev.js [port]
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { handle } = require('./rooms.js');
const { getStore } = require('./store.js');

function start(port) {
  const store = getStore();
  const page = path.join(__dirname, '..', 'index.html');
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
    if (req.method === 'GET' && (url === '/' || url === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(page));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  });
  return new Promise((resolve) => server.listen(port || 0, '127.0.0.1', () => resolve(server)));
}

module.exports = { start };

if (require.main === module) {
  start(parseInt(process.argv[2] || '5173', 10)).then((s) => console.log('Brackenhold on http://127.0.0.1:' + s.address().port));
}
