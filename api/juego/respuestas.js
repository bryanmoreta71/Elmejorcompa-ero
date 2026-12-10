const { body, send, handler } = require('../../lib/common');
const J = require('../../lib/juego');

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Método no permitido' });
  const id = await J.sesion(req);
  const fase = await J.faseActual();
  if (fase === 'cerrado') return send(res, 403, { error: 'El juego ya terminó.' });
  const ya = await J.cmd('GET', J.K.resp(id));
  if (ya && fase !== 'preguntas') return send(res, 403, { error: '🔒 El juego ya empezó: tus respuestas no se pueden cambiar.' });
  const r = body(req).respuestas || {};
  const out = {};
  for (const q of J.PREGUNTAS) {
    const v = J.limpiar(r[q.id]);
    if (!J.norm(v)) return send(res, 400, { error: `Falta responder: ${q.texto}` });
    out[q.id] = v;
  }
  await J.pipeline([['SET', J.K.resp(id), JSON.stringify(out)], ['SADD', J.K.listos, id]]);
  send(res, 200, { ok: true, respuestas: out });
});
