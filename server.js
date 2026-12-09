// Servidor de votación "El Mejor Compañero"
// Sin dependencias externas: solo Node.js (v18 o superior).
//
// Reglas anti-fraude (todas se validan AQUÍ, en el servidor):
//  1. Cada cédula puede votar UNA sola vez. Si alguien vuelve a entrar al link
//     y escribe la misma cédula, el servidor lo rechaza.
//  2. (Opcional) Padrón: si existe data/padron.json, solo pueden votar las
//     cédulas que están en esa lista.
//  3. El voto se hace con un "token" de un solo uso que se entrega al registrarse.
//  4. Límite de intentos por IP para evitar que alguien pruebe cédulas al azar.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || ''; // para reiniciar / exportar
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const VOTES_FILE = path.join(DATA_DIR, 'votos.json');
const CANDIDATES_FILE = path.join(ROOT, 'data', 'candidatos.json');
const PADRON_FILE = path.join(ROOT, 'data', 'padron.json');

// ---------- Datos ----------
const candidates = JSON.parse(fs.readFileSync(CANDIDATES_FILE, 'utf8'));
const candidateIds = new Set(candidates.map((c) => c.id));

let padron = null; // Map cédula -> nombre (opcional)
if (fs.existsSync(PADRON_FILE)) {
  const list = JSON.parse(fs.readFileSync(PADRON_FILE, 'utf8'));
  padron = new Map(list.map((p) => [normalizeCedula(String(p.cedula)), p.nombre || '']));
  console.log(`Padrón activo: ${padron.size} personas habilitadas.`);
}

// db = { voters: { [cedula]: { nombre, token, registradoEn, votoPor, votoEn } } }
let db = { voters: {} };
fs.mkdirSync(DATA_DIR, { recursive: true });
if (fs.existsSync(VOTES_FILE)) {
  db = JSON.parse(fs.readFileSync(VOTES_FILE, 'utf8'));
}

function save() {
  // Escritura atómica: primero a un temporal y luego se renombra.
  const tmp = VOTES_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, VOTES_FILE);
}

// ---------- Utilidades ----------
function normalizeCedula(c) {
  return String(c || '').replace(/\D/g, '');
}

function normalizeName(n) {
  return String(n || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

function maskCedula(c) {
  return c.length <= 4 ? '****' : '*'.repeat(c.length - 4) + c.slice(-4);
}

function sendJSON(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 10_000) {
        reject(new Error('too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(e);
      }
    });
  });
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  return (fwd ? String(fwd).split(',')[0] : req.socket.remoteAddress || '').trim();
}

// Límite simple: máximo 15 intentos de registro por IP cada 10 minutos.
const attempts = new Map();
function tooManyAttempts(ip) {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const list = (attempts.get(ip) || []).filter((t) => now - t < windowMs);
  list.push(now);
  attempts.set(ip, list);
  return list.length > 15;
}

function results() {
  const counts = Object.fromEntries(candidates.map((c) => [c.id, 0]));
  const votantes = [];
  for (const [cedula, v] of Object.entries(db.voters)) {
    if (!v.votoPor) continue;
    counts[v.votoPor] = (counts[v.votoPor] || 0) + 1;
    votantes.push({
      nombre: v.nombre,
      cedula: maskCedula(cedula),
      votoPor: v.votoPor,
      votoEn: v.votoEn,
    });
  }
  votantes.sort((a, b) => b.votoEn.localeCompare(a.votoEn));
  return { counts, total: votantes.length, votantes };
}

// ---------- Tiempo real (Server-Sent Events) ----------
const streams = new Set();
function broadcast() {
  const payload = `data: ${JSON.stringify(results())}\n\n`;
  for (const res of streams) res.write(payload);
}

// ---------- Rutas API ----------
async function api(req, res, url) {
  // Lista de candidatos
  if (req.method === 'GET' && url.pathname === '/api/candidatos') {
    return sendJSON(res, 200, candidates);
  }

  // Resultados
  if (req.method === 'GET' && url.pathname === '/api/resultados') {
    return sendJSON(res, 200, results());
  }

  // Resultados en vivo
  if (req.method === 'GET' && url.pathname === '/api/stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify(results())}\n\n`);
    streams.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => {
      clearInterval(ping);
      streams.delete(res);
    });
    return;
  }

  // Registro: nombre + cédula
  if (req.method === 'POST' && url.pathname === '/api/registro') {
    if (tooManyAttempts(clientIp(req))) {
      return sendJSON(res, 429, { error: 'Demasiados intentos. Espera unos minutos.' });
    }
    let body;
    try {
      body = await readBody(req);
    } catch {
      return sendJSON(res, 400, { error: 'Solicitud inválida.' });
    }
    const nombre = normalizeName(body.nombre);
    const cedula = normalizeCedula(body.cedula);

    if (nombre.length < 3 || !/[a-záéíóúñü]/i.test(nombre)) {
      return sendJSON(res, 400, { error: 'Escribe tu nombre completo.' });
    }
    if (cedula.length < 6 || cedula.length > 13) {
      return sendJSON(res, 400, { error: 'El número de cédula no es válido.' });
    }
    if (padron && !padron.has(cedula)) {
      return sendJSON(res, 403, { error: 'Esta cédula no está habilitada para votar.' });
    }

    const existing = db.voters[cedula];
    if (existing && existing.votoPor) {
      return sendJSON(res, 409, {
        error: `La cédula ${maskCedula(cedula)} ya registró su voto. Solo se permite un voto por persona.`,
      });
    }

    // Registrado pero aún no votó (p. ej. cerró la página): se le da un token nuevo.
    // Así solo funciona el token más reciente.
    const token = crypto.randomBytes(24).toString('hex');
    db.voters[cedula] = {
      nombre: padron && padron.get(cedula) ? padron.get(cedula) : nombre,
      token,
      registradoEn: existing ? existing.registradoEn : new Date().toISOString(),
      votoPor: null,
      votoEn: null,
    };
    save();
    return sendJSON(res, 200, { token, nombre: db.voters[cedula].nombre });
  }

  // Votar
  if (req.method === 'POST' && url.pathname === '/api/votar') {
    let body;
    try {
      body = await readBody(req);
    } catch {
      return sendJSON(res, 400, { error: 'Solicitud inválida.' });
    }
    const token = String(body.token || '');
    const candidato = String(body.candidato || '');
    if (!candidateIds.has(candidato)) {
      return sendJSON(res, 400, { error: 'Candidato no válido.' });
    }
    const entry = Object.entries(db.voters).find(([, v]) => v.token && v.token === token);
    if (!entry) {
      return sendJSON(res, 401, { error: 'Tu sesión expiró. Vuelve a registrarte.' });
    }
    const [, voter] = entry;
    if (voter.votoPor) {
      return sendJSON(res, 409, { error: 'Ya registraste tu voto.' });
    }
    voter.votoPor = candidato;
    voter.votoEn = new Date().toISOString();
    voter.token = null; // token de un solo uso
    save();
    broadcast();
    return sendJSON(res, 200, { ok: true });
  }

  // Administración (requiere ADMIN_KEY)
  if (url.pathname.startsWith('/api/admin/')) {
    if (!ADMIN_KEY || url.searchParams.get('clave') !== ADMIN_KEY) {
      return sendJSON(res, 403, { error: 'No autorizado.' });
    }
    if (req.method === 'GET' && url.pathname === '/api/admin/exportar') {
      const names = Object.fromEntries(candidates.map((c) => [c.id, c.nombre]));
      const rows = [['Nombre', 'Cedula', 'Voto por', 'Fecha']];
      for (const [cedula, v] of Object.entries(db.voters)) {
        if (v.votoPor) rows.push([v.nombre, cedula, names[v.votoPor], v.votoEn]);
      }
      const csv = rows.map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\n');
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="votos.csv"',
      });
      return res.end('﻿' + csv);
    }
    if (req.method === 'POST' && url.pathname === '/api/admin/reiniciar') {
      db = { voters: {} };
      save();
      broadcast();
      return sendJSON(res, 200, { ok: true });
    }
  }

  return sendJSON(res, 404, { error: 'No encontrado.' });
}

// ---------- Archivos estáticos ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function serveStatic(req, res, url) {
  let filePath = path.normalize(path.join(PUBLIC_DIR, decodeURIComponent(url.pathname)));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end();
  }
  if (url.pathname === '/' || url.pathname === '') filePath = path.join(PUBLIC_DIR, 'index.html');
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('No encontrado');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/')) {
    api(req, res, url).catch((e) => {
      console.error(e);
      sendJSON(res, 500, { error: 'Error del servidor.' });
    });
  } else {
    serveStatic(req, res, url);
  }
});

server.listen(PORT, () => {
  console.log(`🏆 Votación lista en http://localhost:${PORT}`);
});
