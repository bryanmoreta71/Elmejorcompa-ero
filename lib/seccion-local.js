const crypto = require('crypto');
const J = require('./juego');

const nueva = (extra) => ({ n: crypto.randomBytes(6).toString('hex'), paso: 0, aciertos: 0, ...extra });
const nombreDe = (target, local, caras) => nueva({ target, local, ruleta: caras, preguntas: [{ tipo: 'nombre', texto: '¿Cómo se llama?' }] });

// Sección 3: se arma recién cuando le toca, con los compañeros de tu local que YA respondieron.
// Si ninguno ha respondido aún, sale el nombre de alguien de otro local.
async function seccionLocal(id, caras, evitar = []) {
  const listos = await J.cmd('SMEMBERS', J.K.listos);
  const lst = new Set(listos || []);
  const locales = J.companeros(id).filter((c) => lst.has(c.id)).map((c) => c.id);
  if (!locales.length) {
    const enLocal = new Set(J.companeros(id).map((c) => c.id));
    const pool = J.candidatos.filter((c) => c.id !== id && !enLocal.has(c.id) && !evitar.includes(c.id)).map((c) => c.id);
    return nombreDe(J.mezclar(pool)[0], false, caras);
  }
  const target = locales[crypto.randomInt(locales.length)];
  const todos = [...lst];
  const resps = await J.pipeline(todos.map((x) => ['GET', J.K.resp(x)]));
  const R = Object.fromEntries(todos.map((x, i) => [x, resps[i] ? JSON.parse(resps[i]) : null]));
  const r = nombreDe(target, true, caras);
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

module.exports = { seccionLocal, nueva, nombreDe };
