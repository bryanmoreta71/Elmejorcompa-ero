// Sirve la foto de niño por su código (no revela de quién es).
const { handler } = require('../../lib/common');
const J = require('../../lib/juego');

module.exports = handler(async (req, res) => {
  const id = J.idDeNino(String(req.query.f || ''));
  const data = id && (await J.cmd('GET', J.K.nino(id)));
  const m = data && data.match(/^data:(image\/[a-z]+);base64,(.+)$/);
  if (!m) { res.statusCode = 404; return res.end(); }
  res.setHeader('Content-Type', m[1]);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.end(Buffer.from(m[2], 'base64'));
});
