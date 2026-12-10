const { send, handler } = require('../../lib/common');
const { candidatos } = require('../../lib/common');
const J = require('../../lib/juego');

// Público: participación y puntajes por tienda.
module.exports = handler(async (req, res) => {
  const ids = candidatos.map((c) => c.id);
  const out = await J.pipeline([
    ['SMEMBERS', J.K.listos], ['HGETALL', J.K.puntos], ['HGETALL', J.K.respondidas],
    ...ids.map((x) => ['EXISTS', J.K.user(x)]), ...ids.map((x) => ['SCARD', J.K.jugados(x)]),
  ]);
  const listos = new Set(out[0] || []);
  const hash = (a) => { const o = {}; if (Array.isArray(a)) for (let i = 0; i < a.length; i += 2) o[a[i]] = Number(a[i + 1]); else Object.assign(o, a || {}); return o; };
  const pts = hash(out[1]), resp = hash(out[2]);
  const jugadores = candidatos.map((c, i) => ({
    nombre: c.nombre, tienda: c.tienda, local: c.local || '', foto: c.foto,
    registrado: !!Number(out[3 + i]), listo: listos.has(c.id),
    puntos: Number(pts[c.id] || 0), respondidas: Number(resp[c.id] || 0),
    jugados: Number(out[3 + ids.length + i] || 0),
    posibles: J.companeros(c.id).filter((x) => listos.has(x.id)).length,
  }));
  // Justo aunque los locales tengan distinto número de personas: primero % de aciertos, luego puntos.
  const pct = (j) => (j.respondidas ? j.puntos / j.respondidas : 0);
  jugadores.forEach((j) => (j.porcentaje = Math.round(pct(j) * 100)));
  jugadores.sort((a, b) => pct(b) - pct(a) || b.puntos - a.puntos || a.nombre.localeCompare(b.nombre));
  send(res, 200, { fase: J.FASE, jugadores });
});
