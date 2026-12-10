// Servidor SOLO para probar en tu computador:  npm run dev  →  http://localhost:3000
// En Vercel no se usa: Vercel sirve /public y ejecuta las funciones de /api.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const m = url.pathname.match(/^\/api\/([a-z]+(?:\/[a-z]+)?)$/);
  if (m) {
    const file = path.join(__dirname, 'api', m[1] + '.js');
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    // Adaptador mínimo al formato de Vercel (req.body, req.query, res.status().json()).
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
      req.query = Object.fromEntries(url.searchParams);
      res.status = (s) => { res.statusCode = s; return res; };
      res.json = (d) => { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(d)); };
      res.send = (d) => res.end(d);
      require(file)(req, res);
    });
    return;
  }
  let f = path.normalize(path.join(PUBLIC_DIR, decodeURIComponent(url.pathname)));
  if (!f.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  if (url.pathname.endsWith('/')) f = path.join(f, 'index.html');
  else if (!path.extname(f) && fs.existsSync(path.join(f, 'index.html'))) f = path.join(f, 'index.html');
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(process.env.PORT || 3000, () => console.log(`🗳️  http://localhost:${process.env.PORT || 3000}`));
