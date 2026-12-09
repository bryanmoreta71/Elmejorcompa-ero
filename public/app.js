// ---------- Estado ----------
let candidatos = [];
let token = sessionStorage.getItem('token');
let nombreVotante = sessionStorage.getItem('nombre') || '';
let votado = localStorage.getItem('votado'); // id del candidato si ya votó en este dispositivo
let ultimosVotantes = 0;

const $ = (s) => document.querySelector(s);
const COLORS = ['#6c5ce7', '#fd79a8', '#00b894', '#e17055', '#0984e3', '#fdcb6e', '#a29bfe', '#00cec9'];

// ---------- Navegación ----------
function show(view) {
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  $('#view-' + view).classList.add('active');
  const tab = view === 'resultados' ? 'resultados' : 'votar';
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === tab));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function pasoActual() {
  if (votado) return 'gracias';
  if (token) return 'votar';
  return 'registro';
}

document.querySelectorAll('.tab').forEach((t) =>
  t.addEventListener('click', () => show(t.dataset.view === 'resultados' ? 'resultados' : pasoActual()))
);
document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => show(b.dataset.goto)));

// ---------- Utilidades ----------
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 3200);
}

function iniciales(n) {
  return n.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Foto del candidato; si la imagen no existe, muestra un círculo de color con las iniciales.
function fotoHTML(c, i, cls) {
  const color = COLORS[i % COLORS.length];
  const fallback = `<div class="${cls === 'photo' ? 'avatar' : cls}" style="background:${color}">${esc(iniciales(c.nombre))}</div>`;
  if (!c.foto) return fallback;
  return `<img class="${cls}" src="${esc(c.foto)}" alt="${esc(c.nombre)}" loading="lazy"
    onerror="this.outerHTML=this.dataset.fb" data-fb="${esc(fallback)}">`;
}

async function api(url, data) {
  const res = await fetch(url, {
    method: data ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || 'Error de conexión.'), { status: res.status });
  return json;
}

// ---------- Registro ----------
$('#cedula').addEventListener('input', (e) => {
  e.target.value = e.target.value.replace(/\D/g, '');
});

$('#form-registro').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('#error-registro');
  err.textContent = '';
  const nombre = $('#nombre').value.trim();
  const cedula = $('#cedula').value.trim();
  if (nombre.length < 3) return (err.textContent = 'Escribe tu nombre completo.');
  if (cedula.length < 6) return (err.textContent = 'Escribe un número de cédula válido.');

  const btn = e.submitter || $('#form-registro .btn');
  btn.disabled = true;
  try {
    const r = await api('/api/registro', { nombre, cedula });
    token = r.token;
    nombreVotante = r.nombre;
    sessionStorage.setItem('token', token);
    sessionStorage.setItem('nombre', nombreVotante);
    irAVotar();
  } catch (ex) {
    err.textContent = ex.message;
    if (ex.status === 409) $('#form-registro').animate([{ transform: 'translateX(-8px)' }, { transform: 'translateX(8px)' }, { transform: 'none' }], { duration: 300, iterations: 2 });
  } finally {
    btn.disabled = false;
  }
});

// ---------- Votar ----------
function irAVotar() {
  $('#saludo').textContent = nombreVotante.split(' ')[0];
  renderCards();
  show('votar');
}

function renderCards() {
  $('#cards').innerHTML = candidatos
    .map(
      (c, i) => `
      <button class="card" data-id="${esc(c.id)}" style="animation-delay:${i * 70}ms" aria-label="Votar por ${esc(c.nombre)}">
        ${fotoHTML(c, i, 'photo')}
        <div class="info">
          <div class="name">${esc(c.nombre)}</div>
          ${c.cargo ? `<div class="role">${esc(c.cargo)}</div>` : ''}
        </div>
        <span class="cta">Votar ❤️</span>
      </button>`
    )
    .join('');
}

let enviando = false;
$('#cards').addEventListener('click', async (e) => {
  const card = e.target.closest('.card');
  if (!card || enviando) return;
  enviando = true;
  $('#error-voto').textContent = '';
  const id = card.dataset.id;
  card.classList.add('chosen');
  $('#cards').classList.add('locked');
  try {
    await api('/api/votar', { token, candidato: id });
    votado = id;
    localStorage.setItem('votado', id);
    sessionStorage.removeItem('token');
    token = null;
    confetti();
    const c = candidatos.find((x) => x.id === id);
    $('#voto-por').textContent = c ? c.nombre : '';
    setTimeout(() => show('gracias'), 900);
  } catch (ex) {
    card.classList.remove('chosen');
    $('#cards').classList.remove('locked');
    $('#error-voto').textContent = ex.message;
    if (ex.status === 401 || ex.status === 409) {
      sessionStorage.removeItem('token');
      token = null;
      setTimeout(() => show('registro'), 1800);
    }
  } finally {
    enviando = false;
  }
});

// ---------- Resultados en vivo ----------
function renderResultados(data) {
  $('#total-votos').textContent = data.total;
  $('#badge-total').textContent = data.total;

  const max = Math.max(1, ...Object.values(data.counts));
  const orden = candidatos
    .map((c, i) => ({ c, i, n: data.counts[c.id] || 0 }))
    .sort((a, b) => b.n - a.n);
  const medallas = ['🥇', '🥈', '🥉'];

  $('#ranking').innerHTML = orden
    .map(({ c, i, n }, pos) => {
      const pct = data.total ? Math.round((n / data.total) * 100) : 0;
      return `
      <div class="rank-row ${pos === 0 && n > 0 ? 'first' : ''}">
        <div class="rank-pos">${n > 0 && medallas[pos] ? medallas[pos] : pos + 1}</div>
        ${fotoHTML(c, i, 'rank-img')}
        <div>
          <div class="rank-name">${esc(c.nombre)}</div>
          <div class="bar"><i data-w="${(n / max) * 100}"></i></div>
        </div>
        <div class="rank-votes">${n}<small>${pct}%</small></div>
      </div>`;
    })
    .join('');
  requestAnimationFrame(() =>
    document.querySelectorAll('.bar > i').forEach((b) => (b.style.width = b.dataset.w + '%'))
  );

  const nombres = Object.fromEntries(candidatos.map((c) => [c.id, c.nombre]));
  const nuevos = data.total - ultimosVotantes;
  $('#voters').innerHTML = data.votantes.length
    ? data.votantes
        .map(
          (v, idx) => `
        <tr class="${ultimosVotantes && idx < nuevos ? 'new' : ''}">
          <td>${data.total - idx}</td>
          <td>${esc(v.nombre)}</td>
          <td>${esc(v.cedula)}</td>
          <td>${esc(nombres[v.votoPor] || v.votoPor)}</td>
          <td>${new Date(v.votoEn).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })}</td>
        </tr>`
        )
        .join('')
    : '<tr><td colspan="5" class="empty">Aún no hay votos. ¡Sé el primero! 🙌</td></tr>';

  if (ultimosVotantes && nuevos > 0 && data.votantes[0]) {
    toast(`🗳️ ${data.votantes[0].nombre} acaba de votar`);
  }
  ultimosVotantes = data.total;
}

function conectarEnVivo() {
  const es = new EventSource('/api/stream');
  es.onmessage = (e) => renderResultados(JSON.parse(e.data));
  es.onerror = () => {
    es.close();
    setTimeout(conectarEnVivo, 3000);
  };
}

// ---------- Confeti ----------
function confetti() {
  const cv = $('#confetti');
  const ctx = cv.getContext('2d');
  cv.width = innerWidth;
  cv.height = innerHeight;
  const piezas = Array.from({ length: 160 }, () => ({
    x: innerWidth / 2,
    y: innerHeight / 2,
    vx: (Math.random() - 0.5) * 16,
    vy: Math.random() * -16 - 4,
    s: Math.random() * 8 + 4,
    r: Math.random() * Math.PI,
    c: COLORS[(Math.random() * COLORS.length) | 0],
  }));
  let frames = 0;
  (function tick() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    piezas.forEach((p) => {
      p.vy += 0.45;
      p.x += p.vx;
      p.y += p.vy;
      p.r += 0.2;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.6);
      ctx.restore();
    });
    if (++frames < 150) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, cv.width, cv.height);
  })();
}

$('#otra-persona').addEventListener('click', () => {
  localStorage.removeItem('votado');
  votado = null;
  $('#form-registro').reset();
  show('registro');
});

// ---------- Inicio ----------
(async function init() {
  try {
    candidatos = await api('/api/candidatos');
  } catch {
    toast('No se pudo conectar con el servidor.');
  }
  conectarEnVivo();
  if (votado) {
    const c = candidatos.find((x) => x.id === votado);
    $('#voto-por').textContent = c ? c.nombre : '';
    show('gracias');
  } else if (token) {
    irAVotar();
  } else {
    show('registro');
  }
})();
