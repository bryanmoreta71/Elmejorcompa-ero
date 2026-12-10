const { cmd, pipeline, assertReady } = require('../lib/store');
const { candidatos, cerrada, ERROR_CERRADA, K, bloqueadosPara, maskCedula, body, send, handler } = require('../lib/common');

const ids = new Set(candidatos.map((c) => c.id));

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Método no permitido.' });
  if (cerrada) return send(res, 403, { error: ERROR_CERRADA });
  assertReady();

  const b = body(req);
  const token = String(b.token || '');
  const candidato = String(b.candidato || '');
  if (!ids.has(candidato)) return send(res, 400, { error: 'Candidato no válido.' });
  if (!/^[a-f0-9]{48}$/.test(token)) return send(res, 401, { error: 'Tu sesión expiró. Vuelve a registrarte.' });

  const raw = await cmd('GET', K.token(token));
  if (!raw) return send(res, 401, { error: 'Tu sesión expiró. Vuelve a registrarte.' });
  const { cedula, nombre } = JSON.parse(raw);

  if (bloqueadosPara(nombre).includes(candidato)) {
    return send(res, 403, { error: '🚫 No puedes votar por ti mismo ni por alguien con tu mismo nombre o apellido. Elige a otro compañero.' });
  }

  const votoEn = new Date().toISOString();
  const registro = JSON.stringify({ nombre, cedula, votoPor: candidato, votoEn });

  // SET NX es atómico: aunque lleguen dos votos al mismo tiempo, solo uno gana.
  const ok = await cmd('SET', K.voto(cedula), registro, 'NX');
  if (!ok) {
    await cmd('DEL', K.token(token));
    return send(res, 409, { error: 'Esta cédula ya registró su voto.' });
  }
  await pipeline([
    ['DEL', K.token(token)],
    ['RPUSH', K.votantes, registro],
    ['HINCRBY', K.conteo, candidato, 1],
  ]);
  send(res, 200, { ok: true, nombre, cedula: maskCedula(cedula), votoEn });
});
