const crypto = require('crypto');
const { send, handler } = require('../../lib/common');
const J = require('../../lib/juego');

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Método no permitido' });
  const id = await J.sesion(req);
  if (J.FASE !== 'juego') return send(res, 403, { error: J.FASE === 'cerrado' ? 'El juego ya terminó.' : '⏳ El juego todavía no empieza.' });
  const [mia, pendiente, listos, jugados, extraRaw] = await J.pipeline([
    ['EXISTS', J.K.resp(id)], ['GET', J.K.ronda(id)], ['SMEMBERS', J.K.listos], ['SMEMBERS', J.K.jugados(id)], ['GET', J.K.extra(id)],
  ]);
  if (!Number(mia)) return send(res, 403, { error: 'Primero responde tus propias preguntas.' });
  if (pendiente) return send(res, 200, { ronda: J.publica(JSON.parse(pendiente)) }); // no se vale volver a girar

  const lst = new Set(listos), jug = new Set(jugados);
  // Los 6 de otros locales se sortean una sola vez y quedan fijos (no se vale volver a sortear).
  let extra = extraRaw ? JSON.parse(extraRaw) : null;
  if (!extra) {
    const nuevo = J.mezclar(J.otros(id)).slice(0, J.nExtra(id)).map((c) => c.id);
    extra = (await J.cmd('SET', J.K.extra(id), JSON.stringify(nuevo), 'NX')) ? nuevo : JSON.parse(await J.cmd('GET', J.K.extra(id)));
  }
  const locales = J.companeros(id).filter((c) => lst.has(c.id) && !jug.has(c.id)).map((c) => c.id);
  const extras = extra.filter((x) => !jug.has(x));
  const disponibles = [...locales, ...extras];
  if (!disponibles.length) return send(res, 200, { ronda: null, fin: true });
  const target = disponibles[crypto.randomInt(disponibles.length)];
  const ruleta = J.mezclar(disponibles.map((x) => J.fotoJ(x)));

  if (!locales.includes(target)) {
    // De otro local: solo adivinar el nombre.
    const ronda = { n: crypto.randomBytes(6).toString('hex'), target, paso: 0, aciertos: 0, preguntas: [{ tipo: 'nombre', texto: '¿Cómo se llama?' }], ruleta };
    const ok = await J.cmd('SET', J.K.ronda(id), JSON.stringify(ronda), 'NX', 'EX', 60 * 60 * 24 * 7);
    if (!ok) return send(res, 200, { ronda: J.publica(JSON.parse(await J.cmd('GET', J.K.ronda(id)))) });
    return send(res, 200, { ronda: J.publica(ronda) });
  }

  // Respuestas de todos (para inventar las opciones falsas con respuestas reales).
  const todos = [...lst];
  const resps = await J.pipeline(todos.map((x) => ['GET', J.K.resp(x)]));
  const R = Object.fromEntries(todos.map((x, i) => [x, resps[i] ? JSON.parse(resps[i]) : null]));
  const nombre = J.porId.get(target).nombre;
  const corto = nombre.split(' ')[0];

  const elegidas = J.mezclar(J.PREGUNTAS).slice(0, 3);
  const preguntas = [{ tipo: 'nombre', texto: '¿Cómo se llama?' }];
  for (const q of elegidas) {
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
  const ronda = { n: crypto.randomBytes(6).toString('hex'), target, paso: 0, aciertos: 0, preguntas, ruleta };
  const ok = await J.cmd('SET', J.K.ronda(id), JSON.stringify(ronda), 'NX', 'EX', 60 * 60 * 24 * 7);
  if (!ok) return send(res, 200, { ronda: J.publica(JSON.parse(await J.cmd('GET', J.K.ronda(id)))) });
  send(res, 200, { ronda: J.publica(ronda) });
});
