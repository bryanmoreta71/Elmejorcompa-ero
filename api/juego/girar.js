const crypto = require('crypto');
const { send, handler } = require('../../lib/common');
const J = require('../../lib/juego');

const EX = 60 * 60 * 24 * 7;
const al = (a) => a[crypto.randomInt(a.length)];
const nueva = (extra) => ({ n: crypto.randomBytes(6).toString('hex'), paso: 0, aciertos: 0, ...extra });

// Un solo giro arma la partida completa: 6 secciones seguidas, iguales para todos (9 puntos).
//  1 👤 nombre de un compañero de otro local   2 🇪🇨 Ecuador
//  3 🏠 compañero de tu local: nombre + 3 preguntas   4 🇪🇨 Ecuador
//  5 👶 foto de niño (si no hay fotos: otro nombre)   6 🇪🇨 Ecuador
module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Método no permitido' });
  const id = await J.sesion(req);
  const fase = await J.faseActual();
  const m = J.modo(fase, id);
  if (!m) return send(res, 403, { error: fase === 'cerrado' ? 'El juego ya terminó.' : '⏳ La ruleta se abre cuando todos hayan respondido.' });
  const C = J.claves(m.prueba);
  const [mia, pendiente, partida, listos, ninos] = await J.pipeline([
    ['EXISTS', J.K.resp(id)], ['GET', C.ronda(id)], ['GET', C.partida(id)], ['SMEMBERS', J.K.listos], ['SMEMBERS', J.K.ninos],
  ]);
  if (!Number(mia)) return send(res, 403, { error: 'Primero responde tus propias preguntas.' });
  if (pendiente) return send(res, 200, { ronda: J.publica(JSON.parse(pendiente)) }); // no se vale volver a girar
  if (partida) {
    if (!m.prueba) return send(res, 200, { ronda: null, fin: true });
    // Modo prueba: se puede volver a jugar desde cero.
    await J.pipeline([['DEL', C.partida(id), C.historial(id)], ['HDEL', C.puntos, id], ['HDEL', C.respondidas, id], ['HDEL', C.comodines, id]]);
  }

  const lst = new Set(listos);
  const locales = J.companeros(id).filter((c) => lst.has(c.id)).map((c) => c.id);
  const enLocal = new Set(locales);
  const otros = J.mezclar(J.candidatos.filter((c) => c.id !== id && !enLocal.has(c.id)).map((c) => c.id));
  const caras = J.mezclar([...locales, ...otros]).slice(0, 10).map((x) => J.fotoJ(x));
  const trivia = J.mezclar(J.TRIVIA.preguntas).slice(0, 3);
  const bebes = (ninos || []).filter((x) => x !== id && J.porId.has(x));

  // Respuestas reales de todos (las opciones falsas salen de lo que respondieron los demás).
  const todos = [...lst];
  const resps = await J.pipeline(todos.map((x) => ['GET', J.K.resp(x)]));
  const R = Object.fromEntries(todos.map((x, i) => [x, resps[i] ? JSON.parse(resps[i]) : null]));

  const nombreDe = (target, local) => nueva({ target, local, ruleta: caras, preguntas: [{ tipo: 'nombre', texto: '¿Cómo se llama?' }] });
  function deLocal(target) {
    const r = nombreDe(target, true);
    const corto = J.porId.get(target).nombre.split(' ')[0];
    for (const q of J.mezclar(J.PREGUNTAS).slice(0, 3)) {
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
      r.preguntas.push({ tipo: 'opciones', texto: q.juego.replace('{n}', corto), opciones, correcta: opciones.indexOf(correcta) });
    }
    return r;
  }
  function ecuador(tq) {
    const q = { tipo: tq.tipo, texto: tq.texto, n: tq.n, acepta: tq.acepta, muestra: tq.muestra };
    if (tq.tipo === 'opciones') { q.opciones = J.mezclar(tq.opciones); q.correcta = q.opciones.indexOf(tq.opciones[0]); }
    return nueva({ trivia: true, tid: tq.id, cat: tq.cat, ruleta: caras, preguntas: [q] });
  }
  function bebe(target) {
    const nombre = J.porId.get(target).nombre;
    const falsos = J.mezclar(J.candidatos.filter((c) => c.id !== target && c.id !== id)).slice(0, 3).map((c) => c.nombre);
    const opciones = J.mezclar([nombre, ...falsos]);
    return nueva({ bebe: true, target, ruleta: caras, preguntas: [{ tipo: 'opciones', texto: '¿Quién es este bebé? 👶', opciones, correcta: opciones.indexOf(nombre) }] });
  }

  const secciones = [
    nombreDe(otros[0] || al(locales), false),
    ecuador(trivia[0]),
    locales.length ? deLocal(al(locales)) : nombreDe(otros[2] || otros[0], false),
    ecuador(trivia[1]),
    bebes.length ? bebe(al(bebes)) : nombreDe(otros[1] || otros[0], false),
    ecuador(trivia[2]),
  ];
  secciones.forEach((s, i) => { s.seccion = i + 1; s.secciones = secciones.length; });

  const ok = await J.cmd('SET', C.ronda(id), JSON.stringify(secciones[0]), 'NX', 'EX', EX);
  if (!ok) return send(res, 200, { ronda: J.publica(JSON.parse(await J.cmd('GET', C.ronda(id)))) });
  await J.cmd('SET', C.partida(id), JSON.stringify({ cola: secciones.slice(1), en: Date.now() }), 'EX', 60 * 60 * 24 * 30);
  send(res, 200, { ronda: J.publica(secciones[0]) });
});
