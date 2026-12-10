// Juego "¿Quién conoce más a quién?"
// Fase en data/juego.json: "preguntas" → "juego" → "cerrado" (se cambia y se publica).
const crypto = require('crypto');
const { candidatos, palabras, clientIp } = require('./common');
const { cmd, pipeline } = require('./store');
const CFG = require('../data/juego.json');
const PREGUNTAS = require('../data/preguntas.json');

const FASE = CFG.fase || 'preguntas';
const PIN_RESET = CFG.pinReset || {}; // { "bryan-moreta": 1 } libera el nombre si alguien olvidó su PIN

const P = 'jg1:';
// Puntajes de la partida. Cambiar "partida" en data/juego.json = puntajes a cero
// (los usuarios, PIN y respuestas se mantienen).
const PP = `${P}${CFG.partida || 'oficial'}:`;
const EXTRA_N = 6; // caras de otros locales para adivinar solo el nombre
const ver = (id) => Number(PIN_RESET[id] || 0);
const K = {
  user: (id) => `${P}user:${id}:${ver(id)}`,
  resp: (id) => `${P}resp:${id}`,
  listos: `${P}listos`,
  sess: (t) => `${P}sess:${t}`,
  ronda: (id) => `${PP}ronda:${id}`,
  jugados: (id) => `${PP}jugados:${id}`,
  extra: (id) => `${PP}extra:${id}`,
  puntos: `${PP}puntos`,
  respondidas: `${PP}respondidas`,
  fpin: (id) => `${P}fpin:${id}`,
  rl: (ip) => `${P}rl:${ip}`,
  lock: (id, n, paso) => `${PP}lock:${id}:${n}:${paso}`,
};

const porId = new Map(candidatos.map((c) => [c.id, c]));
// Fotos del juego con nombre de archivo que no revela quién es.
const fotoJ = (id) => '/fotos/j/' + crypto.createHash('sha256').update('tyb-juego-26:' + id).digest('hex').slice(0, 16) + '.jpg';
// Solo te salen compañeros de tu mismo local.
// Quien tiene "conoceA" (el chofer) se cruza con los locales de esa lista, en ambos sentidos.
const visita = (a, b) => Array.isArray(a.conoceA) && a.conoceA.includes(b.local);
const conoce = (a, b) => a.id !== b.id && ((!!a.local && a.local === b.local) || visita(a, b) || visita(b, a));
const companeros = (id) => candidatos.filter((c) => conoce(porId.get(id), c));
// Los de otros locales: de ellos solo se adivina el nombre (6 al azar por jugador).
const otros = (id) => { const l = new Set(companeros(id).map((c) => c.id)); return candidatos.filter((c) => c.id !== id && !l.has(c.id)); };
const nExtra = (id) => Math.min(EXTRA_N, otros(id).length);
// Cuántas personas le tocan en total (compañeros de local que ya respondieron + extras).
const posibles = (id, listos) => companeros(id).filter((c) => listos.has(c.id)).length + nExtra(id);
const perfil = (id) => { const c = porId.get(id); return { id, nombre: c.nombre, tienda: c.tienda, local: c.local || '', foto: c.foto }; };

function err(status, message) { const e = new Error(message); e.status = status; return e; }

// Busca al participante por nombre: deben estar TODAS las palabras de su nombre.
function buscar(nombre) {
  const w = new Set(palabras(nombre));
  const hits = candidatos.filter((c) => palabras(c.nombre).every((x) => w.has(x)));
  return hits.length === 1 ? hits[0] : null;
}

const hashPin = (id, pin, salt) => crypto.createHash('sha256').update(`${salt}:${id}:${pin}`).digest('hex');

async function sesion(req) {
  const t = String(req.headers['x-token'] || '');
  if (!/^[a-f0-9]{48}$/.test(t)) throw err(401, 'Vuelve a entrar con tu nombre y PIN.');
  const s = await cmd('GET', K.sess(t));
  if (!s) throw err(401, 'Tu sesión expiró. Vuelve a entrar.');
  const { id, v } = JSON.parse(s);
  if (!porId.has(id) || v !== ver(id)) throw err(401, 'Vuelve a entrar con tu nombre y PIN.');
  return id;
}

const norm = (s) => palabras(s).join(' ');
function limpiar(s) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 40); }
function mezclar(a) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// Lo que el celular ve de una ronda (sin las respuestas correctas).
function publica(r) {
  if (!r) return null;
  const q = r.preguntas[r.paso];
  return {
    foto: fotoJ(r.target),
    ruleta: r.ruleta,
    paso: r.paso,
    total: r.preguntas.length,
    aciertos: r.aciertos,
    nombre: r.paso > 0 ? porId.get(r.target).nombre : null,
    pregunta: q ? { tipo: q.tipo, texto: q.texto, opciones: q.opciones || null } : null,
  };
}

module.exports = { FASE, otros, nExtra, posibles, PREGUNTAS, K, porId, fotoJ, companeros, perfil, err, buscar, hashPin, sesion, norm, limpiar, mezclar, publica, clientIp, pipeline, cmd };
