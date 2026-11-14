// The one online endpoint: POST /api/room with { op, ... }. See server/rooms.js.
const { handle } = require('../server/rooms.js');
const { getStore } = require('../server/store.js');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, reason: 'bad_request', error: 'Send a POST.' });
    return;
  }
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (err) { body = null; }
  }
  const out = await handle(body, getStore());
  if (out.cause) console.error('room error', out.cause);
  res.status(out.status).json(out.json);
};
