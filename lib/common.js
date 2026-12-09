const candidatos = require('../data/candidatos.json');

let padron = null; // Map cédula -> nombre, solo si existe data/padron.json
try {
  const list = require('../data/padron.json');
  padron = new Map(list.map((p) => [normalizeCedula(p.cedula), p.nombre || '']));
} catch {
  padron = null;
}

const P = 'mc:'; // prefijo de las claves en Redis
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

module.exports = { candidatos, padron, K, normalizeCedula, normalizeName, maskCedula, clientIp, body, send, handler };
