const crypto = require('crypto');
const { cmd, assertReady } = require('../lib/store');
const { padron, K, normalizeCedula, normalizeName, maskCedula, clientIp, body, send, handler } = require('../lib/common');

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Método no permitido.' });
  assertReady();

  // Límite: 15 intentos por IP cada 10 minutos (evita probar cédulas al azar).
  const rl = K.rl(clientIp(req));
  const n = await cmd('INCR', rl);
  if (n === 1) await cmd('EXPIRE', rl, 600);
  if (n > 15) return send(res, 429, { error: 'Demasiados intentos. Espera unos minutos.' });

  const b = body(req);
  let nombre = normalizeName(b.nombre);
  const cedula = normalizeCedula(b.cedula);

  if (nombre.length < 3 || !/[a-záéíóúñü]/i.test(nombre)) return send(res, 400, { error: 'Escribe tu nombre completo.' });
  if (cedula.length < 6 || cedula.length > 13) return send(res, 400, { error: 'El número de cédula no es válido.' });
  if (padron) {
    if (!padron.has(cedula)) return send(res, 403, { error: 'Esta cédula no consta en el padrón de votantes.' });
    nombre = padron.get(cedula) || nombre;
  }
  if (await cmd('EXISTS', K.voto(cedula))) {
    return send(res, 409, { error: `La cédula ${maskCedula(cedula)} ya sufragó. Solo se permite un voto por persona.` });
  }

  const token = crypto.randomBytes(24).toString('hex');
  await cmd('SET', K.token(token), JSON.stringify({ cedula, nombre }), 'EX', 1800); // válido 30 min
  send(res, 200, { token, nombre, cedula: maskCedula(cedula) });
});
