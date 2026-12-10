// Almacenamiento de votos.
// - En Vercel: Upstash Redis (se conecta desde Vercel → Storage → Upstash / Redis).
//   Usa las variables KV_REST_API_URL + KV_REST_API_TOKEN
//   (o UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN).
// - En tu computador sin esas variables: memoria (solo para pruebas).

const URL_ = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

// Alternativa: Redis normal (Vercel → Storage → Redis), que entrega REDIS_URL o KV_URL.
const TCP_URL = !(URL_ && TOKEN) && (process.env.REDIS_URL || process.env.KV_URL || process.env.STORAGE_URL);

const configured = Boolean((URL_ && TOKEN) || TCP_URL);

let tcpClient = null;
async function tcp() {
  if (!tcpClient) {
    const { createClient } = require('redis');
    tcpClient = createClient({ url: TCP_URL, socket: { connectTimeout: 8000 } });
    tcpClient.on('error', (e) => console.error('Redis:', e.message));
    tcpClient.connect().catch((e) => { tcpClient = null; console.error(e); });
  }
  if (!tcpClient.isReady) await new Promise((ok, ko) => { tcpClient.once('ready', ok); setTimeout(() => ko(new Error('Redis no responde')), 9000); });
  return tcpClient;
}
// Normaliza respuestas para que sean iguales a las de Upstash REST
const norm = (r) => (r === undefined ? null : r);

async function upstash(path, body) {
  const res = await fetch(URL_ + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok || json.error) throw new Error('Redis: ' + (json.error || res.status));
  return json;
}

// ---- Memoria (desarrollo local) ----
const mem = new Map();
const expiries = new Map();
function alive(k) {
  const e = expiries.get(k);
  if (e && e < Date.now()) { mem.delete(k); expiries.delete(k); }
  return mem.has(k);
}
function memExec([cmd, ...a]) {
  cmd = cmd.toUpperCase();
  const k = a[0];
  switch (cmd) {
    case 'GET': return alive(k) ? mem.get(k) : null;
    case 'SET': {
      const nx = a.includes('NX');
      if (nx && alive(k)) return null;
      mem.set(k, String(a[1]));
      const ex = a.indexOf('EX');
      if (ex > -1) expiries.set(k, Date.now() + Number(a[ex + 1]) * 1000); else expiries.delete(k);
      return 'OK';
    }
    case 'DEL': { let n = 0; for (const x of a) { if (alive(x)) n++; mem.delete(x); expiries.delete(x); } return n; }
    case 'EXISTS': return alive(k) ? 1 : 0;
    case 'INCR': { const v = (alive(k) ? Number(mem.get(k)) : 0) + 1; mem.set(k, String(v)); return v; }
    case 'EXPIRE': if (alive(k)) expiries.set(k, Date.now() + Number(a[1]) * 1000); return 1;
    case 'RPUSH': { const l = alive(k) ? mem.get(k) : []; l.push(...a.slice(1)); mem.set(k, l); return l.length; }
    case 'LRANGE': return alive(k) ? [...mem.get(k)] : [];
    case 'HINCRBY': { const h = alive(k) ? mem.get(k) : {}; h[a[1]] = (h[a[1]] || 0) + Number(a[2]); mem.set(k, h); return h[a[1]]; }
    case 'HGETALL': { const h = alive(k) ? mem.get(k) : {}; return Object.entries(h).flatMap(([f, v]) => [f, String(v)]); }
    case 'HSET': { const h = alive(k) ? mem.get(k) : {}; let n = 0; for (let i = 1; i < a.length; i += 2) { if (!(a[i] in h)) n++; h[a[i]] = a[i + 1]; } mem.set(k, h); return n; }
    case 'HGET': { const h = alive(k) ? mem.get(k) : {}; return a[1] in h ? String(h[a[1]]) : null; }
    case 'SADD': { const s = alive(k) ? mem.get(k) : new Set(); let n = 0; for (const x of a.slice(1)) if (!s.has(x)) { s.add(x); n++; } mem.set(k, s); return n; }
    case 'SREM': { const s = alive(k) ? mem.get(k) : new Set(); let n = 0; for (const x of a.slice(1)) if (s.delete(x)) n++; return n; }
    case 'SMEMBERS': return alive(k) ? [...mem.get(k)] : [];
    case 'SCARD': return alive(k) ? mem.get(k).size : 0;
    case 'SISMEMBER': return alive(k) && mem.get(k).has(a[1]) ? 1 : 0;
    default: throw new Error('Comando no soportado en memoria: ' + cmd);
  }
}

async function cmd(...args) {
  if (!configured) return memExec(args.map(String));
  if (TCP_URL) return norm(await (await tcp()).sendCommand(args.map(String)));
  return (await upstash('', args.map(String))).result;
}

async function pipeline(cmds) {
  if (!configured) return cmds.map((c) => memExec(c.map(String)));
  if (TCP_URL) {
    const c = await tcp();
    const out = [];
    for (const x of cmds) out.push(norm(await c.sendCommand(x.map(String))));
    return out;
  }
  const out = await upstash('/pipeline', cmds.map((c) => c.map(String)));
  return out.map((r) => {
    if (r.error) throw new Error('Redis: ' + r.error);
    return r.result;
  });
}

// En Vercel es obligatorio tener la base de datos (si no, los votos se perderían).
function assertReady() {
  if (!configured && process.env.VERCEL) {
    const e = new Error('Falta conectar la base de datos (Upstash Redis) en Vercel.');
    e.status = 503;
    throw e;
  }
}

module.exports = { cmd, pipeline, configured, assertReady };
