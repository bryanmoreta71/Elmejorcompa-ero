const { body, send, handler } = require('../../lib/common');
const J = require('../../lib/juego');

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Método no permitido' });
  const id = await J.sesion(req);
  if (J.FASE !== 'juego') return send(res, 403, { error: 'El juego no está abierto.' });
  const raw = await J.cmd('GET', J.K.ronda(id));
  if (!raw) return send(res, 409, { error: 'No tienes una ronda activa. Gira la ruleta.' });
  const r = JSON.parse(raw);
  const { respuesta, paso } = body(req);
  if (Number(paso) !== r.paso) return send(res, 409, { error: 'Esa pregunta ya fue respondida.', ronda: J.publica(r) });
  // Candado: cada pregunta se califica una sola vez aunque toquen dos veces.
  if (!(await J.cmd('SET', J.K.lock(id, r.n, r.paso), '1', 'NX', 'EX', 3600))) {
    return send(res, 409, { error: 'Esa pregunta ya fue respondida.' });
  }
  const q = r.preguntas[r.paso];
  const nombre = J.porId.get(r.target).nombre;
  let correcto, correcta;
  if (q.tipo === 'nombre') {
    // Vale el nombre, el apellido o ambos; no se vale escribir varios nombres "a ver si pega".
    const real = new Set(J.norm(nombre).split(' '));
    const escrito = J.norm(J.limpiar(respuesta)).split(' ').filter(Boolean);
    correcto = escrito.length > 0 && escrito.every((w) => real.has(w));
    correcta = nombre;
  } else {
    correcto = Number(respuesta) === q.correcta;
    correcta = q.opciones[q.correcta];
  }
  r.paso++;
  if (correcto) r.aciertos++;
  const fin = r.paso >= r.preguntas.length;
  const cmds = [['HINCRBY', J.K.respondidas, id, 1]];
  if (correcto) cmds.push(['HINCRBY', J.K.puntos, id, 1]);
  if (fin) cmds.push(['SADD', J.K.jugados(id), r.target], ['DEL', J.K.ronda(id)]);
  else cmds.push(['SET', J.K.ronda(id), JSON.stringify(r), 'EX', 60 * 60 * 24 * 7]);
  await J.pipeline(cmds);
  send(res, 200, {
    correcto,
    correcta: q.tipo === 'opciones' ? q.correcta : correcta,
    nombre,
    fin,
    aciertos: r.aciertos,
    total: r.preguntas.length,
    ronda: fin ? null : J.publica(r),
  });
});
