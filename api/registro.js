const crypto = require('crypto');
const { cmd, assertReady } = require('../lib/store');
const { cerrada, ERROR_CERRADA, padron, K, palabras, bloqueadosPara, normalizeCedula, normalizeName, maskCedula, clientIp, body, send, handler } = require('../lib/common');

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Método no permitido.' });
  if (cerrada) return send(res, 403, { error: ERROR_CERRADA });
  assertReady();

  // Límite: 20 intentos FALLIDOS por conexión cada 10 minutos (evita probar cédulas al azar).
  // Solo cuentan los fallos, así muchas personas pueden votar desde el mismo WiFi.
  const rl = K.rl(clientIp(req));
  if (Number(await cmd('GET', rl)) >= 20) return send(res, 429, { error: 'Demasiados intentos fallidos. Espera unos minutos.' });
  const fallo = async (status, error) => {
    const n = await cmd('INCR', rl);
    if (n === 1) await cmd('EXPIRE', rl, 600);
    return send(res, status, { error });
  };

  const b = body(req);
  let nombre = normalizeName(b.nombre);
  const cedula = normalizeCedula(b.cedula);

  if (palabras(nombre).length < 2) return fallo(400, 'Escribe tu nombre y apellido.');
  if (cedula.length < 6 || cedula.length > 13) return fallo(400, 'El número de cédula no es válido.');
  if (padron) {
    if (!padron.has(cedula)) return fallo(403, 'Esta cédula no consta en el padrón de votantes.');
    nombre = padron.get(cedula) || nombre;
  }
  if (await cmd('EXISTS', K.voto(cedula))) {
    return fallo(409, `La cédula ${maskCedula(cedula)} ya sufragó. Solo se permite un voto por persona.`);
  }

  const token = crypto.randomBytes(24).toString('hex');
  await cmd('SET', K.token(token), JSON.stringify({ cedula, nombre }), 'EX', 1800); // válido 30 min
  send(res, 200, { token, nombre, cedula: maskCedula(cedula), bloqueados: bloqueadosPara(nombre) });
});
