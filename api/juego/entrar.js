const crypto = require('crypto');
const { body, send, handler } = require('../../lib/common');
const { assertReady } = require('../../lib/store');
const J = require('../../lib/juego');

// POST { nombre }            → ¿quién eres? (sin PIN)
// POST { nombre, pin }       → crea tu PIN la primera vez, o entra con él
module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Método no permitido' });
  assertReady();
  const { nombre, pin } = body(req);
  const ip = J.clientIp(req);
  const fallos = Number((await J.cmd('GET', J.K.rl(ip))) || 0);
  if (fallos >= 40) return send(res, 429, { error: 'Demasiados intentos. Espera unos minutos.' });
  const fallo = async (status, error) => {
    await J.pipeline([['INCR', J.K.rl(ip)], ['EXPIRE', J.K.rl(ip), 1800]]);
    return send(res, status, { error });
  };

  const c = J.buscar(nombre);
  if (!c) return fallo(404, 'No te encontramos 🤔. Escribe tu nombre y apellido tal como en la lista de compañeros.');
  const guardado = await J.cmd('GET', J.K.user(c.id));
  if (pin === undefined) return send(res, 200, { ...J.perfil(c.id), registrado: !!guardado });

  const p = String(pin);
  if (!/^\d{4}$/.test(p)) return send(res, 400, { error: 'El PIN debe tener 4 números.' });
  const fp = J.K.fpin(c.id);
  if (Number((await J.cmd('GET', fp)) || 0) >= 8) return send(res, 429, { error: '🔒 Demasiados intentos con este nombre. Espera 30 minutos.' });

  if (!guardado) {
    const salt = crypto.randomBytes(8).toString('hex');
    const ok = await J.cmd('SET', J.K.user(c.id), JSON.stringify({ salt, h: J.hashPin(c.id, p, salt), en: Date.now() }), 'NX');
    if (!ok) return send(res, 409, { error: 'Alguien acaba de registrarse con este nombre. Si no fuiste tú, avísale al organizador.' });
  } else {
    const u = JSON.parse(guardado);
    if (J.hashPin(c.id, p, u.salt) !== u.h) {
      await J.pipeline([['INCR', fp], ['EXPIRE', fp, 1800]]);
      return fallo(401, '❌ PIN incorrecto.');
    }
  }
  const t = crypto.randomBytes(24).toString('hex');
  const v = Number(require('../../data/juego.json').pinReset?.[c.id] || 0);
  await J.cmd('SET', J.K.sess(t), JSON.stringify({ id: c.id, v }), 'EX', 60 * 60 * 24 * 30);
  send(res, 200, { token: t, ...J.perfil(c.id) });
});
