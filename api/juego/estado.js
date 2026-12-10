const { send, handler } = require('../../lib/common');
const J = require('../../lib/juego');

module.exports = handler(async (req, res) => {
  const id = await J.sesion(req);
  const [resp, ronda, puntos, respondidas, jugados, listos] = await J.pipeline([
    ['GET', J.K.resp(id)], ['GET', J.K.ronda(id)], ['HGET', J.K.puntos, id], ['HGET', J.K.respondidas, id],
    ['SCARD', J.K.jugados(id)], ['SMEMBERS', J.K.listos],
  ]);
  const mios = new Set(J.companeros(id).map((c) => c.id));
  send(res, 200, {
    fase: J.FASE,
    yo: J.perfil(id),
    companeros: J.companeros(id).map((c) => c.nombre),
    preguntas: J.PREGUNTAS.map(({ id, texto, relleno }) => ({ id, texto, sugerencias: relleno })),
    respuestas: resp ? JSON.parse(resp) : null,
    ronda: J.FASE === 'juego' ? J.publica(ronda && JSON.parse(ronda)) : null,
    puntos: Number(puntos || 0),
    respondidas: Number(respondidas || 0),
    jugados: Number(jugados || 0),
    posibles: (listos || []).filter((x) => mios.has(x)).length,
  });
});
