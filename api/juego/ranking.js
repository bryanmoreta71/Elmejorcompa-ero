const { send, handler } = require('../../lib/common');
const J = require('../../lib/juego');

// Público: participación, puntajes oficiales por tienda y, al cerrar, el desglose del podio.
module.exports = handler(async (req, res) => {
  const fase = await J.faseActual();
  const C = J.claves(false);
  const ids = J.candidatos.map((c) => c.id);
  const out = await J.pipeline([
    ['SMEMBERS', J.K.listos], ['HGETALL', C.puntos], ['HGETALL', C.respondidas], ['HGETALL', C.comodines],
    ...ids.map((x) => ['EXISTS', J.K.user(x)]),
  ]);
  const listos = new Set(out[0] || []);
  const pts = J.hash(out[1]), resp = J.hash(out[2]), com = J.hash(out[3]);
  const jugadores = J.candidatos.map((c, i) => ({
    id: c.id, nombre: c.nombre, tienda: c.tienda, local: c.local || '', foto: c.foto,
    registrado: !!Number(out[4 + i]), listo: listos.has(c.id),
    puntos: pts[c.id] || 0, respondidas: resp[c.id] || 0, comodines: com[c.id] || 0, total: J.TOTAL_JUEGO,
  }));
  // Gana quien tenga más puntos; si empatan, el que usó menos comodines.
  jugadores.sort((a, b) => b.puntos - a.puntos || a.comodines - b.comodines || a.nombre.localeCompare(b.nombre));

  // Transparencia: al cerrar, el desglose del 1º, 2º y 3º de cada tienda.
  if (fase === 'cerrado') {
    const podio = ['taberna', 'bodegon'].flatMap((t) => jugadores.filter((j) => j.tienda === t && j.respondidas).slice(0, 3));
    const hist = await J.pipeline(podio.map((j) => ['LRANGE', C.historial(j.id), 0, -1]));
    podio.forEach((j, i) => (j.desglose = (hist[i] || []).map((x) => JSON.parse(x))));
  }
  send(res, 200, { fase, listos: listos.size, participantes: J.candidatos.length, jugadores: jugadores.map(({ id, ...j }) => j) });
});
