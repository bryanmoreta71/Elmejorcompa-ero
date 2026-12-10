const crypto = require('crypto');
const { send, handler } = require('../../lib/common');
const J = require('../../lib/juego');
const { nueva, nombreDe: nom } = require('../../lib/seccion-local');

const EX = 60 * 60 * 24 * 7;
const al = (a) => a[crypto.randomInt(a.length)];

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
  const [mia, pendiente, partida, ninos] = await J.pipeline([
    ['EXISTS', J.K.resp(id)], ['GET', C.ronda(id)], ['GET', C.partida(id)], ['SMEMBERS', J.K.ninos],
  ]);
  const listos = await J.listos();
  if (!Number(mia)) return send(res, 403, { error: 'Primero responde tus propias preguntas.' });
  let pend = pendiente ? JSON.parse(pendiente) : null;
  if (pend && (!pend.seccion || !partida)) { await J.cmd('DEL', C.ronda(id)); pend = null; } // ronda vieja o suelta: se descarta
  if (pend) return send(res, 200, { ronda: J.publica(pend) }); // no se vale volver a girar
  if (partida) {
    if (!m.prueba) return send(res, 200, { ronda: null, fin: true });
    // Modo prueba: se puede volver a jugar desde cero.
    await J.pipeline([['DEL', C.partida(id), C.historial(id), C.ronda(id)], ['HDEL', C.puntos, id], ['HDEL', C.respondidas, id], ['HDEL', C.comodines, id]]);
  }

  const lst = new Set(listos);
  const locales = J.companeros(id).filter((c) => lst.has(c.id)).map((c) => c.id);
  const enLocal = new Set(J.companeros(id).map((c) => c.id));
  const otros = J.mezclar(J.candidatos.filter((c) => c.id !== id && !enLocal.has(c.id)).map((c) => c.id));
  const caras = J.mezclar([...locales, ...otros]).slice(0, 10).map((x) => J.fotoJ(x));
  // 3 preguntas de trivia: 2 de Ecuador y 1 de licores, en orden al azar.
  const deCat = (lic) => J.mezclar(J.TRIVIA.preguntas.filter((q) => (q.cat === 'licores') === lic));
  const trivia = J.mezclar([...deCat(false).slice(0, 2), ...deCat(true).slice(0, 1)]);
  const bebes = (ninos || []).filter((x) => x !== id && J.porId.has(x));

  function ecuador(tq) {
    const q = { tipo: tq.tipo, texto: tq.texto, n: tq.n, acepta: tq.acepta, muestra: tq.muestra };
    if (tq.tipo === 'opciones') { q.opciones = J.mezclar(tq.opciones); q.correcta = q.opciones.indexOf(tq.opciones[0]); }
    return nueva({ trivia: true, tid: tq.id, cat: tq.cat, img: tq.img, ruleta: caras, preguntas: [q] });
  }
  function bebe(target) {
    const nombre = J.porId.get(target).nombre;
    const falsos = J.mezclar(J.candidatos.filter((c) => c.id !== target && c.id !== id)).slice(0, 3).map((c) => c.nombre);
    const opciones = J.mezclar([nombre, ...falsos]);
    return nueva({ bebe: true, target, ruleta: caras, preguntas: [{ tipo: 'opciones', texto: '¿Quién es este bebé? 👶', opciones, correcta: opciones.indexOf(nombre) }] });
  }

  // Que no se repita la misma persona: el bebé no es el de la sección 1 ni (si se puede) uno de tu local.
  const uno = J.conBernardo(otros, otros[0]) || al(locales);
  const bebesSin = bebes.filter((x) => x !== uno && !enLocal.has(x));
  const bebesOk = bebesSin.length ? bebesSin : bebes.filter((x) => x !== uno);
  const secciones = [
    nom(uno, false, caras),
    ecuador(trivia[0]),
    { local: 'pendiente', evitar: [uno, J.BERNARDO] }, // se arma al llegar, con los de tu local que ya respondieron
    ecuador(trivia[1]),
    bebesOk.length ? bebe(al(bebesOk)) : nom(otros.find((x) => x !== uno) || otros[0], false, caras),
    ecuador(trivia[2]),
  ];
  secciones[2].evitar.push(secciones[4].target);
  secciones.forEach((s, i) => { s.seccion = i + 1; s.secciones = secciones.length; s.ruleta = s.ruleta || caras; });

  const ok = await J.cmd('SET', C.ronda(id), JSON.stringify(secciones[0]), 'NX', 'EX', EX);
  if (!ok) return send(res, 200, { ronda: J.publica(JSON.parse(await J.cmd('GET', C.ronda(id)))) });
  await J.cmd('SET', C.partida(id), JSON.stringify({ cola: secciones.slice(1), en: Date.now() }), 'EX', 60 * 60 * 24 * 30);
  send(res, 200, { ronda: J.publica(secciones[0]) });
});
