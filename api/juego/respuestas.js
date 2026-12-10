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
  const cmds = [['SET', J.K.resp(id), JSON.stringify(out)], ['SADD', J.K.listos, id]];
  // Foto de cuando era niño (obligatoria): ya viene achicada desde el celular.
  const f = body(req).fotoNino;
  if (!f && !Number(await J.cmd('EXISTS', J.K.nino(id)))) return send(res, 400, { error: '👶 Falta tu foto de cuando eras niño.' });
  if (f) {
    if (typeof f !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(f) || f.length > 400000) {
      return send(res, 400, { error: 'La foto no es válida o es muy pesada. Prueba con otra.' });
    }
    cmds.push(['SET', J.K.nino(id), f], ['SADD', J.K.ninos, id]);
  }
  await J.pipeline(cmds);
  send(res, 200, { ok: true, respuestas: out });
});
