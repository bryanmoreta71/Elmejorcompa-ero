const { pipeline, assertReady } = require('../lib/store');
const { candidatos, cerrada, K, maskCedula, send, handler } = require('../lib/common');

module.exports = handler(async (req, res) => {
  assertReady();
  const [flat, lista] = await pipeline([
    ['HGETALL', K.conteo],
    ['LRANGE', K.votantes, 0, -1],
  ]);
  const counts = Object.fromEntries(candidatos.map((c) => [c.id, 0]));
  for (let i = 0; i < (flat || []).length; i += 2) counts[flat[i]] = Number(flat[i + 1]);
  const votantes = (lista || [])
    .map((s) => JSON.parse(s))
    // Con las urnas cerradas los votos se hacen públicos (transparencia); antes, secretos.
    .map((v) => ({ nombre: v.nombre, cedula: maskCedula(v.cedula), votoEn: v.votoEn, ...(cerrada ? { votoPor: v.votoPor } : {}) }))
    .reverse();
  send(res, 200, { counts, total: votantes.length, votantes, cerrada });
});
