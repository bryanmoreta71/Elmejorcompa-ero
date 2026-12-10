const crypto = require('crypto');
const { send, handler } = require('../../lib/common');
const J = require('../../lib/juego');

const EX = 60 * 60 * 24 * 7;

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Método no permitido' });
  const id = await J.sesion(req);
  const fase = await J.faseActual();
  const m = J.modo(fase, id);
  if (!m) return send(res, 403, { error: fase === 'cerrado' ? 'El juego ya terminó.' : '⏳ La ruleta se abre cuando todos hayan respondido.' });
  const C = J.claves(m.prueba);
  const [mia, pendiente, listos, jugL, jugO, jugT] = await J.pipeline([
    ['EXISTS', J.K.resp(id)], ['GET', C.ronda(id)], ['SMEMBERS', J.K.listos], ['SMEMBERS', C.jugL(id)], ['SMEMBERS', C.jugO(id)],
    ['SMEMBERS', C.jugT(id)],
  ]);
  if (!Number(mia)) return send(res, 403, { error: 'Primero responde tus propias preguntas.' });
  if (pendiente) return send(res, 200, { ronda: J.publica(JSON.parse(pendiente)) }); // no se vale volver a girar

  const lst = new Set(listos), hechosL = new Set(jugL), hechosO = new Set(jugO);
  const p = J.plan(id, lst);
  const localesQuedan = p.locales.filter((x) => !hechosL.has(x));
  const otrosPool = p.otros.filter((x) => !hechosO.has(x) && !hechosL.has(x));
  const otrosQuedan = Math.min(Math.max(0, p.nOtros - hechosO.size), otrosPool.length);
  const hechosT = new Set(jugT);
  const triviaPool = J.TRIVIA.preguntas.filter((q) => !hechosT.has(q.id));
  const triviaQuedan = Math.min(Math.max(0, J.TRIVIA_N - hechosT.size), triviaPool.length);
  const cupos = localesQuedan.length + otrosQuedan + triviaQuedan;
  if (!cupos) return send(res, 200, { ronda: null, fin: true });

  // Todo al azar: cada giro puede caer en alguien de tu local, de otro local o en una pregunta de Ecuador.
  const t = crypto.randomInt(cupos);
  if (t >= localesQuedan.length + otrosQuedan) {
    const tq = triviaPool[crypto.randomInt(triviaPool.length)];
    const q = { tipo: tq.tipo, texto: tq.texto, n: tq.n, acepta: tq.acepta, muestra: tq.muestra };
    if (tq.tipo === 'opciones') { q.opciones = J.mezclar(tq.opciones); q.correcta = q.opciones.indexOf(tq.opciones[0]); }
    const caras = [...localesQuedan, ...J.mezclar(otrosPool).slice(0, 6)].map((x) => J.fotoJ(x));
    const ronda = { n: crypto.randomBytes(6).toString('hex'), trivia: true, tid: tq.id, cat: tq.cat, paso: 0, aciertos: 0, preguntas: [q], ruleta: J.mezclar(caras) };
    const ok = await J.cmd('SET', C.ronda(id), JSON.stringify(ronda), 'NX', 'EX', EX);
    if (!ok) return send(res, 200, { ronda: J.publica(JSON.parse(await J.cmd('GET', C.ronda(id)))) });
    return send(res, 200, { ronda: J.publica(ronda) });
  }
  const esLocal = t < localesQuedan.length;
  const target = esLocal ? localesQuedan[t] : otrosPool[crypto.randomInt(otrosPool.length)];
  const caras = [...localesQuedan, ...J.mezclar(otrosPool).slice(0, 8)];
  if (!caras.includes(target)) caras.push(target);
  const ruleta = J.mezclar(caras.map((x) => J.fotoJ(x)));

  const preguntas = [{ tipo: 'nombre', texto: '¿Cómo se llama?' }];
  if (esLocal && p.q[target] > 0) {
    // Respuestas de todos (las opciones falsas salen de respuestas reales de los demás).
    const todos = [...lst];
    const resps = await J.pipeline(todos.map((x) => ['GET', J.K.resp(x)]));
    const R = Object.fromEntries(todos.map((x, i) => [x, resps[i] ? JSON.parse(resps[i]) : null]));
    const corto = J.porId.get(target).nombre.split(' ')[0];
    for (const q of J.mezclar(J.PREGUNTAS).slice(0, p.q[target])) {
      const correcta = R[target][q.id];
      const vistos = new Set([J.norm(correcta)]);
      const falsas = [];
      for (const v of [...J.mezclar(todos.filter((x) => x !== target).map((x) => R[x]?.[q.id]).filter(Boolean)), ...J.mezclar(q.relleno)]) {
        if (falsas.length === 3) break;
        const n = J.norm(v);
        if (!n || vistos.has(n)) continue;
        vistos.add(n); falsas.push(v);
      }
      const opciones = J.mezclar([correcta, ...falsas]);
      preguntas.push({ tipo: 'opciones', texto: q.juego.replace('{n}', corto), opciones, correcta: opciones.indexOf(correcta) });
    }
  }
  const ronda = { n: crypto.randomBytes(6).toString('hex'), target, local: esLocal, paso: 0, aciertos: 0, preguntas, ruleta };
  const ok = await J.cmd('SET', C.ronda(id), JSON.stringify(ronda), 'NX', 'EX', EX);
  if (!ok) return send(res, 200, { ronda: J.publica(JSON.parse(await J.cmd('GET', C.ronda(id)))) });
  send(res, 200, { ronda: J.publica(ronda) });
});
