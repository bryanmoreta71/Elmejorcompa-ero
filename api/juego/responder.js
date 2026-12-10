const crypto = require('crypto');
const { body, send, handler } = require('../../lib/common');
const J = require('../../lib/juego');
const { seccionLocal } = require('../../lib/seccion-local');

// POST { paso, respuesta }            → responde (texto para el nombre, índice para opciones)
// POST { paso, accion: "nose" }       → no sé: 0 puntos
// POST { paso, accion: "comodin" }    → comodín: te da la respuesta y el punto, a cambio de un reto
module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Método no permitido' });
  const id = await J.sesion(req);
  const m = J.modo(await J.faseActual(), id);
  if (!m) return send(res, 403, { error: 'El juego no está abierto.' });
  const C = J.claves(m.prueba);
  const raw = await J.cmd('GET', C.ronda(id));
  if (!raw) return send(res, 409, { error: 'No tienes una ronda activa. Gira la ruleta.' });
  const r = JSON.parse(raw);
  const { respuesta, paso, accion } = body(req);
  if (Number(paso) !== r.paso) return send(res, 409, { error: 'Esa pregunta ya fue respondida.', ronda: J.publica(r) });
  r.abierto = r.abierto || {};
  // El celular avisa cuando muestra la pregunta: desde ahí corre el reloj (recargar no da más tiempo).
  if (accion === 'abrir') {
    if (!r.abierto[r.paso]) {
      r.abierto[r.paso] = Date.now();
      await J.cmd('SET', C.ronda(id), JSON.stringify(r), 'EX', 60 * 60 * 24 * 7);
    }
    return send(res, 200, { restante: J.publica(r).restante });
  }
  const abierto = r.abierto[r.paso] || Date.now();
  const tarde = accion === 'tiempo' || Date.now() - abierto > (J.SEGUNDOS + J.GRACIA) * 1000;
  // Candado: cada pregunta se califica una sola vez aunque toquen dos veces.
  const lock = C.lock(id, r.n, r.paso);
  if (!(await J.cmd('SET', lock, '1', 'NX', 'EX', 3600))) return send(res, 409, { error: 'Esa pregunta ya fue respondida.' });

  let reto = null;
  if (accion === 'comodin' && !tarde) {
    const usados = Number(await J.cmd('HINCRBY', C.comodines, id, 1));
    if (usados > J.COMODINES) {
      await J.pipeline([['HINCRBY', C.comodines, id, -1], ['DEL', lock]]);
      return send(res, 409, { error: 'Ya usaste tu comodín 🃏' });
    }
    reto = J.RETOS[crypto.randomInt(J.RETOS.length)];
  }

  const q = r.preguntas[r.paso];
  const nombre = r.trivia ? null : J.porId.get(r.target).nombre;
  const correctaTxt = q.tipo === 'nombre' ? nombre : q.tipo === 'opciones' ? q.opciones[q.correcta] : q.muestra;
  let correcto, dada, validas = null;
  if (tarde) { correcto = false; dada = '⏱️ Se acabó el tiempo'; }
  else if (accion === 'comodin') { correcto = true; dada = correctaTxt; }
  else if (accion === 'nose') { correcto = false; dada = 'No sé'; }
  else if (q.tipo === 'escribir') {
    dada = J.limpiar(respuesta) || '—';
    correcto = J.coincide(dada, q.acepta);
  } else if (q.tipo === 'lista') {
    // Cada cosa escrita debe ser válida y distinta de las demás.
    const items = (Array.isArray(respuesta) ? respuesta : []).slice(0, q.n).map(J.limpiar);
    const usados = new Set();
    validas = items.map((it) => {
      const g = q.acepta.findIndex((vars, gi) => !usados.has(gi) && J.coincide(it, vars));
      if (g < 0) return false;
      usados.add(g); return true;
    });
    correcto = usados.size >= q.n;
    dada = items.filter(Boolean).join(', ') || '—';
  }
  else if (q.tipo === 'nombre') {
    // Vale el nombre, el apellido o ambos; no se vale escribir varios nombres "a ver si pega".
    const real = new Set(J.norm(nombre).split(' '));
    const escrito = J.norm(J.limpiar(respuesta)).split(' ').filter(Boolean);
    correcto = escrito.length > 0 && escrito.every((w) => real.has(w));
    dada = J.limpiar(respuesta) || '—';
  } else {
    correcto = Number(respuesta) === q.correcta;
    dada = q.opciones[Number(respuesta)] ?? '—';
  }

  r.paso++;
  if (correcto) r.aciertos++;
  const fin = r.paso >= r.preguntas.length;
  // Historial para la transparencia del podio.
  const h = { a: r.trivia ? `🇪🇨 ${J.TRIVIA.categorias[r.cat].nombre}` : nombre, p: q.tipo === 'nombre' ? '¿Cómo se llama?' : q.texto, d: dada, c: correctaTxt, ok: correcto, m: accion === 'comodin' || accion === 'nose' ? accion : '' };
  const cmds = [['HINCRBY', C.respondidas, id, 1], ['RPUSH', C.historial(id), JSON.stringify(h)]];
  if (correcto) cmds.push(['HINCRBY', C.puntos, id, 1]);
  if (r.bebe) h.a = '👶 Foto de niño';
  if (reto) cmds.push(['RPUSH', C.retos, JSON.stringify({ id, reto, en: Date.now() })]);
  // Al terminar una sección, la siguiente de la partida pasa a ser la actual (sin volver a girar).
  let siguiente = null;
  if (fin) {
    const raw2 = await J.cmd('GET', C.partida(id));
    const p = raw2 ? JSON.parse(raw2) : { cola: [] };
    siguiente = p.cola.shift() || null;
    if (siguiente && siguiente.local === 'pendiente') {
      const { seccion, secciones, ruleta, evitar } = siguiente;
      siguiente = { ...(await seccionLocal(id, ruleta, evitar)), seccion, secciones };
    }
    cmds.push(['SET', C.partida(id), JSON.stringify(p), 'EX', 60 * 60 * 24 * 30]);
    if (siguiente) cmds.push(['SET', C.ronda(id), JSON.stringify(siguiente), 'EX', 60 * 60 * 24 * 7]);
    else cmds.push(['DEL', C.ronda(id)]);
  } else cmds.push(['SET', C.ronda(id), JSON.stringify(r), 'EX', 60 * 60 * 24 * 7]);
  await J.pipeline(cmds);
  send(res, 200, {
    correcto,
    correcta: q.tipo === 'opciones' ? q.correcta : nombre,
    correctaTxt,
    validas,
    trivia: !!r.trivia,
    bebe: !!r.bebe,
    tarde,
    nombre,
    reto,
    fin,
    aciertos: r.aciertos,
    total: r.preguntas.length,
    ronda: fin ? null : J.publica(r),
    siguiente: siguiente ? J.publica(siguiente) : null,
    terminado: fin && !siguiente,
  });
});
