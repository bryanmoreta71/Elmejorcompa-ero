const { send, handler } = require('../../lib/common');
const J = require('../../lib/juego');

module.exports = handler(async (req, res) => {
  const id = await J.sesion(req);
  const fase = await J.faseActual();
  const m = J.modo(fase, id);
  const C = J.claves(m ? m.prueba : false);
  const [resp, ronda, puntos, respondidas, comodines, listos, nino, partida] = await J.pipeline([
    ['GET', J.K.resp(id)], ['GET', C.ronda(id)], ['HGET', C.puntos, id], ['HGET', C.respondidas, id],
    ['HGET', C.comodines, id], ['EXISTS', J.K.resp(id)], ['SISMEMBER', J.K.ninos, id], ['EXISTS', C.partida(id)],
  ]);
  let r = ronda ? JSON.parse(ronda) : null;
  if (r && (!r.seccion || !Number(partida))) r = null; // ronda vieja de una versión anterior: no se muestra
  send(res, 200, {
    fase,
    prueba: !!(m && m.prueba),
    puedeJugar: !!m,
    yo: J.perfil(id),
    companeros: J.companeros(id).map((c) => c.nombre),
    preguntas: J.PREGUNTAS.map(({ id, texto, relleno }) => ({ id, texto, sugerencias: relleno })),
    respuestas: resp ? JSON.parse(resp) : null,
    fotoNino: Number(nino) ? J.fotoNino(id) : null,
    ronda: m ? J.publica(r) : null,
    puntos: Number(puntos || 0),
    respondidas: Number(respondidas || 0),
    total: J.TOTAL_JUEGO,
    terminado: !!Number(partida) && !r,
    comodines: J.COMODINES - Number(comodines || 0),
    listos: (await J.listos()).length,
    participantes: J.candidatos.length,
  });
});
