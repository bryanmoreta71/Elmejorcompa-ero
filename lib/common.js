const candidatos = require('../data/candidatos.json');
// Para cerrar las urnas: poner "urnasCerradas": true en data/config.json y publicar.
const cerrada = require('../data/config.json').urnasCerradas === true;
const ERROR_CERRADA = '🔒 Las urnas están cerradas. La votación terminó.';

let padron = null; // Map cédula -> nombre, solo si existe data/padron.json
try {
  const list = require('../data/padron.json');
  padron = new Map(list.map((p) => [normalizeCedula(p.cedula), p.nombre || '']));
} catch {
  padron = null;
}

// Prefijo de las claves en Redis. Cambiarlo = empezar la votación desde cero
// (los votos anteriores quedan guardados, pero ya no se cuentan).
const P = 'tyb2:';
const K = {
  voto: (c) => `${P}voto:${c}`,
  token: (t) => `${P}token:${t}`,
  rl: (ip) => `${P}rl:${ip}`,
  votantes: `${P}votantes`,
  conteo: `${P}conteo`,
};

function normalizeCedula(c) {
  return String(c || '').replace(/\D/g, '');
}
function normalizeName(n) {
  return String(n || '').replace(/\s+/g, ' ').trim().slice(0, 60);
}
// ---- Nadie vota por sí mismo ni por alguien con su mismo nombre o apellido ----
const CONECTORES = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'da', 'di', 'van', 'von']);
// Normaliza para comparar: sin tildes, minúsculas y letras que suenan igual
// (Brian = Bryan, Jimenez = Jiménez, Valverde = Balberde, Cindy = Sindy, Lady = Ladi…)
function palabras(nombre) {
  return String(nombre || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-zñ\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !CONECTORES.has(w))
    .map((w) => w.replace(/y/g, 'i').replace(/v/g, 'b').replace(/z/g, 's').replace(/c([ei])/g, 's$1')
      .replace(/h/g, '').replace(/ll/g, 'i').replace(/(.)\1+/g, '$1'));
}
function comparteNombre(a, b) {
  const pa = new Set(palabras(a));
  return palabras(b).some((w) => pa.has(w));
}
// ids de candidatos por los que esta persona NO puede votar
function bloqueadosPara(nombre) {
  return candidatos.filter((c) => comparteNombre(nombre, c.nombre)).map((c) => c.id);
}

function maskCedula(c) {
  return c.length <= 4 ? '****' : '*'.repeat(c.length - 4) + c.slice(-4);
}
function clientIp(req) {
  const f = req.headers['x-forwarded-for'];
  return String(f ? f.split(',')[0] : req.headers['x-real-ip'] || req.socket?.remoteAddress || 'local').trim();
}
function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch { return {}; }
}
function send(res, status, data) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(data);
}
// Envuelve un handler para responder errores de forma amigable.
function handler(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      console.error(e);
      send(res, e.status || 500, { error: e.status ? e.message : 'Error del servidor. Intenta de nuevo.' });
    }
  };
}

module.exports = { candidatos, cerrada, ERROR_CERRADA, padron, K, palabras, bloqueadosPara, normalizeCedula, normalizeName, maskCedula, clientIp, body, send, handler };
