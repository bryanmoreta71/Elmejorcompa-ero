// Juego "¿Quién conoce más a quién?"
// data/juego.json:
//   fase: "preguntas" → cada uno responde sobre sí mismo
//         "juego"     → ruleta abierta para todos
//         "cerrado"   → solo ranking
//   abrirCuandoTodos: true → la ruleta se abre sola cuando los 21 respondieron
//   probadores: ids que pueden jugar en modo prueba antes de abrir (puntajes aparte)
const crypto = require('crypto');
const { candidatos, palabras, clientIp } = require('./common');
const { cmd, pipeline } = require('./store');
const CFG = require('../data/juego.json');
const PREGUNTAS = require('../data/preguntas.json');
const RETOS = require('../data/retos.json');
const TRIVIA = require('../data/trivia.json');

const PIN_RESET = CFG.pinReset || {}; // { "bryan-moreta": 1 } libera el nombre si alguien olvidó su PIN
const PROBADORES = new Set(CFG.probadores || []);
const TOTAL = 20;      // puntos posibles: iguales para todos
const OTROS_MIN = 6;   // mínimo de nombres de otros locales
const COMODINES = 1;
const TRIVIA_N = 10;   // preguntas especiales por jugador: fotos de niño (hasta BEBE_N) + Ecuador
const BEBE_N = 3;
const SEGUNDOS = 15;   // contrarreloj por pregunta
const GRACIA = 3;      // segundos extra por la conexión
const TOTAL_JUEGO = 9;  // partida de 6 secciones: 1 + 1 + 4 + 1 + 1 + 1

const P = 'jg1:';
const ver = (id) => Number(PIN_RESET[id] || 0);
const K = {
  user: (id) => `${P}user:${id}:${ver(id)}`,
  resp: (id) => `${P}resp:${id}`,
  listos: `${P}listos`,
  sess: (t) => `${P}sess:${t}`,
  fpin: (id) => `${P}fpin:${id}`,
  rl: (ip) => `${P}rl:${ip}`,
  nino: (id) => `${P}nino:${id}`, // foto de cuando era niño (data URL)
  ninos: `${P}ninos`,             // quiénes subieron foto de niño
};
// Claves de puntajes: separadas para la prueba y para la partida oficial.
function claves(prueba) {
  const PP = `${P}${prueba ? 'prueba' : CFG.partida || 'oficial'}:`;
  return {
    ronda: (id) => `${PP}ronda:${id}`,
    jugL: (id) => `${PP}jugL:${id}`, // compañeros de local ya jugados
    jugO: (id) => `${PP}jugO:${id}`, // personas de otros locales ya jugadas
    jugT: (id) => `${PP}jugT:${id}`, // preguntas de Ecuador ya jugadas
    partida: (id) => `${PP}partida:${id}`, // secciones que faltan de la partida
    jugB: (id) => `${PP}jugB:${id}`, // fotos de niño ya jugadas
    puntos: `${PP}puntos`,
    respondidas: `${PP}respondidas`,
    comodines: `${PP}comodines`,
    retos: `${PP}retos`,
    historial: (id) => `${PP}historial:${id}`,
    lock: (id, n, paso) => `${PP}lock:${id}:${n}:${paso}`,
  };
}

const porId = new Map(candidatos.map((c) => [c.id, c]));
// Fotos del juego con nombre de archivo que no revela quién es.
// Foto de niño: otro código distinto, para que no se pueda relacionar con la foto de grande.
const codNino = (id) => crypto.createHash('sha256').update('tyb-nino-26:' + id).digest('hex').slice(0, 16);
const fotoNino = (id) => '/api/juego/foto?f=' + codNino(id);
const idDeNino = (cod) => candidatos.find((c) => codNino(c.id) === cod)?.id || null;
const fotoJ = (id) => '/fotos/j/' + crypto.createHash('sha256').update('tyb-juego-26:' + id).digest('hex').slice(0, 16) + '.jpg';
// Compañeros de tu mismo local. Quien tiene "conoceA" (el chofer) se cruza con esos locales.
const visita = (a, b) => Array.isArray(a.conoceA) && a.conoceA.includes(b.local);
const conoce = (a, b) => a.id !== b.id && ((!!a.local && a.local === b.local) || visita(a, b) || visita(b, a));
// Bernardo sale un poquito más seguido (sin que sea a todos).
const BERNARDO = 'bernardo-guillen';
const PROB_BERNARDO = 0.3;
const conBernardo = (pool, elegido) => (pool.includes(BERNARDO) && crypto.randomInt(100) < PROB_BERNARDO * 100 ? BERNARDO : elegido);
const companeros = (id) => candidatos.filter((c) => conoce(porId.get(id), c));
const perfil = (id) => { const c = porId.get(id); return { id, nombre: c.nombre, tienda: c.tienda, local: c.local || '', foto: c.foto }; };

// Plan parejo: todos tienen TOTAL puntos posibles.
// De cada compañero de local: nombre + q preguntas. El resto, nombres de otros locales al azar.
function plan(id, listos) {
  const locales = companeros(id).filter((c) => listos.has(c.id)).map((c) => c.id);
  const m = locales.length;
  const L = Math.min(TOTAL - OTROS_MIN, m * (1 + PREGUNTAS.length));
  const extra = L - m, base = m ? Math.floor(extra / m) : 0, r = m ? extra % m : 0;
  const q = Object.fromEntries(locales.map((x, i) => [x, Math.min(PREGUNTAS.length, base + (i < r ? 1 : 0))]));
  const enLocal = new Set(locales);
  const otros = candidatos.filter((c) => c.id !== id && !enLocal.has(c.id)).map((c) => c.id);
  return { locales, q, otros, nOtros: Math.min(TOTAL - L, otros.length) };
}

// Fase real (se abre sola cuando todos respondieron, si así está configurado).
// Borrado de datos de prueba: data/juego.json "borrar": { "id": 1 } (subir el número para volver a borrar).
// Se aplica una sola vez por número (marca en Redis).
let limpio = false;
async function limpiezas() {
  if (limpio) return;
  for (const [id, v] of Object.entries(CFG.borrar || {})) {
    if (!porId.has(id)) continue;
    const ok = await cmd('SET', `${P}borrado:${id}:${v}`, '1', 'NX');
    if (ok) await pipeline([['DEL', K.resp(id), K.nino(id)], ['SREM', K.listos, id], ['SREM', K.ninos, id]]);
  }
  limpio = true;
}
// Listo = respondió sus preguntas Y subió su foto de niño.
async function listos() {
  const [a, b] = await pipeline([['SMEMBERS', K.listos], ['SMEMBERS', K.ninos]]);
  const n = new Set(b || []);
  return (a || []).filter((x) => n.has(x) && porId.has(x));
}
async function faseActual() {
  await limpiezas();
  const f = CFG.fase || 'preguntas';
  if (f === 'preguntas' && CFG.abrirCuandoTodos) {
    if ((await listos()).length >= candidatos.length) return 'juego';
  }
  return f;
}
// ¿Puede jugar ahora? → { prueba } o null
function modo(fase, id) {
  if (fase === 'juego') return { prueba: false };
  if (fase === 'preguntas' && PROBADORES.has(id)) return { prueba: true };
  return null;
}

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

// ¿El texto escrito contiene todas las palabras de alguna forma aceptada?
function coincide(texto, variantes) {
  const w = new Set(palabras(texto));
  return variantes.some((v) => { const p = palabras(v); return p.length > 0 && p.every((x) => w.has(x)); });
}

// Lo que el celular ve de una ronda (sin las respuestas correctas).
function publica(r) {
  if (!r) return null;
  const q = r.preguntas[r.paso];
  const cat = r.cat ? { id: r.cat, ...TRIVIA.categorias[r.cat] } : null;
  return {
    trivia: !!r.trivia,
    img: r.img || null,
    bebe: !!r.bebe,
    cat,
    foto: r.trivia ? null : r.bebe ? fotoNino(r.target) : fotoJ(r.target),
    segundos: SEGUNDOS,
    seccion: r.seccion || 1,
    secciones: r.secciones || 1,
    ruleta: r.ruleta,
    paso: r.paso,
    total: r.preguntas.length,
    aciertos: r.aciertos,
    nombre: r.trivia ? null : r.paso > 0 ? porId.get(r.target).nombre : null,
    // segundos que le quedan a la pregunta actual (si ya se abrió)
    restante: r.abierto && r.abierto[r.paso] ? Math.max(0, Math.ceil(SEGUNDOS - (Date.now() - r.abierto[r.paso]) / 1000)) : null,
    pregunta: q ? { tipo: q.tipo, texto: q.texto, opciones: q.opciones || null, n: q.n || null } : null,
  };
}

const hash = (a) => { const o = {}; if (Array.isArray(a)) for (let i = 0; i < a.length; i += 2) o[a[i]] = Number(a[i + 1]); else for (const [k, v] of Object.entries(a || {})) o[k] = Number(v); return o; };

module.exports = {
  CFG, PREGUNTAS, RETOS, TRIVIA, TRIVIA_N, BEBE_N, SEGUNDOS, GRACIA, fotoNino, idDeNino, TOTAL_JUEGO, coincide, TOTAL, COMODINES, K, claves, porId, fotoJ, companeros, perfil, plan, faseActual, modo, listos, BERNARDO, conBernardo,
  err, buscar, hashPin, sesion, norm, limpiar, mezclar, publica, hash, clientIp, pipeline, cmd, candidatos,
};
