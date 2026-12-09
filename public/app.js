// =========================================================
// Elección Interna 2026 · Mejor Compañero
// =========================================================
const $ = (s) => document.querySelector(s);
const COLORS = ['#0f6e8c', '#d94f70', '#12a150', '#e07a2e', '#3b5bdb', '#8e44ad', '#c0392b', '#16a085'];

let candidatos = [];
let token = sessionStorage.getItem('token');
let votante = JSON.parse(sessionStorage.getItem('votante') || 'null'); // { nombre, cedula }
let certificado = JSON.parse(localStorage.getItem('certificado') || 'null'); // ya votó en este equipo
let vistaActual = '';
let ultimoTotal = null;

// ---------- Navegación ----------
function show(view) {
  vistaActual = view;
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
  const tab = view === 'resultados' ? 'resultados' : 'votar';
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === tab));
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (view === 'resultados') cargarResultados();
}
function pasoVotar() {
  if (certificado) return 'gracias';
  if (token) return 'votar';
  return 'registro';
}
document.querySelectorAll('.nav-btn').forEach((b) =>
  b.addEventListener('click', () => show(b.dataset.view === 'resultados' ? 'resultados' : pasoVotar()))
);
document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => show(b.dataset.goto)));

// ---------- Utilidades ----------
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 3000);
}
const vibrar = (p) => navigator.vibrate && navigator.vibrate(p);
const iniciales = (n) => n.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fecha = (iso) => new Date(iso).toLocaleString('es-EC', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

// Foto; si no existe el archivo, muestra las iniciales sobre un color.
function foto(c, i, cls, fbCls) {
  const fb = `<div class="${fbCls}" style="background:${COLORS[i % COLORS.length]}">${esc(iniciales(c.nombre))}</div>`;
  if (!c.foto) return fb;
  return `<img class="${cls}" src="${esc(c.foto)}" alt="${esc(c.nombre)}" loading="lazy" onerror="this.outerHTML=this.dataset.fb" data-fb="${esc(fb)}">`;
}

async function api(url, data) {
  const res = await fetch(url, {
    method: data ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
    cache: 'no-store',
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || 'Sin conexión. Intenta de nuevo.'), { status: res.status });
  return json;
}

// ---------- 1. Registro ----------
$('#cedula').addEventListener('input', (e) => (e.target.value = e.target.value.replace(/\D/g, '')));

$('#form-registro').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const err = $('#error-registro');
  err.textContent = '';
  const nombre = $('#nombre').value.trim();
  const cedula = $('#cedula').value.trim();
  const fallo = (m) => {
    err.textContent = m;
    form.classList.remove('shake');
    void form.offsetWidth;
    form.classList.add('shake');
    vibrar([60, 40, 60]);
  };
  if (nombre.length < 3) return fallo('Escribe tu nombre completo.');
  if (cedula.length < 6) return fallo('Escribe un número de cédula válido.');

  const btn = form.querySelector('.btn');
  btn.disabled = true;
  btn.firstChild.textContent = 'Verificando… ';
  try {
    const r = await api('/api/registro', { nombre, cedula });
    token = r.token;
    votante = { nombre: r.nombre, cedula: r.cedula };
    sessionStorage.setItem('token', token);
    sessionStorage.setItem('votante', JSON.stringify(votante));
    $('#nombre').blur();
    $('#cedula').blur();
    entregarPapeleta();
  } catch (ex) {
    fallo(ex.message);
  } finally {
    btn.disabled = false;
    btn.firstChild.textContent = 'Recibir mi papeleta ';
  }
});

// ---------- 2. Papeleta ----------
function entregarPapeleta() {
  $('#saludo').textContent = votante.nombre.split(' ')[0];
  $('#folio').textContent = String(Math.floor(Math.random() * 999999)).padStart(6, '0');
  $('.microtexto').textContent = 'ELECCION INTERNA 2026 MEJOR COMPAÑERO VOTO UNICO '.repeat(400);
  const pap = $('#papeleta');
  pap.classList.remove('depositar');
  $('#cards').classList.remove('bloqueado');
  $('#cards').innerHTML = candidatos
    .map(
      (c, i) => `
      <button class="casillero" data-id="${esc(c.id)}" style="animation-delay:${120 + i * 60}ms" aria-label="Votar por ${esc(c.nombre)}">
        <div class="cas-top">
          <span class="lista">LISTA<b>${esc(c.lista ?? i + 1)}</b></span>
          <span class="area">${esc(c.cargo || '')}</span>
        </div>
        ${foto(c, i, 'foto', 'avatar')}
        <div class="cas-bottom">
          <span class="cas-nombre">${esc(c.nombre)}</span>
          <span class="recuadro"><svg viewBox="0 0 50 50"><path d="M10 10 L40 40"/><path d="M40 10 L10 40"/></svg></span>
        </div>
      </button>`
    )
    .join('');
  // Reinicia la animación de entrega
  pap.style.animation = 'none';
  void pap.offsetWidth;
  pap.style.animation = '';
  show('votar');
}

let enviando = false;
$('#cards').addEventListener('click', async (e) => {
  const cas = e.target.closest('.casillero');
  if (!cas || enviando) return;
  enviando = true;
  $('#error-voto').textContent = '';
  const id = cas.dataset.id;
  cas.classList.add('marcado');
  $('#cards').classList.add('bloqueado');
  vibrar(30);
  try {
    const [r] = await Promise.all([api('/api/votar', { token, candidato: id }), new Promise((ok) => setTimeout(ok, 650))]);
    const c = candidatos.find((x) => x.id === id);
    certificado = { nombre: r.nombre, cedula: r.cedula, fecha: r.votoEn, votoPor: c ? c.nombre : id };
    localStorage.setItem('certificado', JSON.stringify(certificado));
    sessionStorage.removeItem('token');
    token = null;
    $('#papeleta').classList.add('depositar');
    vibrar([40, 60, 120]);
    setTimeout(() => {
      mostrarCertificado();
      confeti();
    }, 850);
  } catch (ex) {
    cas.classList.remove('marcado');
    $('#cards').classList.remove('bloqueado');
    $('#error-voto').textContent = ex.message;
    vibrar([60, 40, 60]);
    if (ex.status === 401 || ex.status === 409) {
      sessionStorage.removeItem('token');
      token = null;
      setTimeout(() => show('registro'), 2000);
    }
  } finally {
    enviando = false;
  }
});

// ---------- 3. Certificado ----------
function mostrarCertificado() {
  $('#cert-nombre').textContent = certificado.nombre;
  $('#cert-cedula').textContent = certificado.cedula;
  $('#cert-fecha').textContent = new Date(certificado.fecha).toLocaleString('es-EC', { dateStyle: 'medium', timeStyle: 'short' });
  $('#voto-por').textContent = certificado.votoPor;
  // reinicia animaciones (urna, sello)
  const v = $('#view-gracias');
  v.querySelectorAll('.urna, .certificado, .sello').forEach((el) => { el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; });
  show('gracias');
}

$('#otra-persona').addEventListener('click', () => {
  localStorage.removeItem('certificado');
  sessionStorage.clear();
  certificado = null;
  token = null;
  $('#form-registro').reset();
  $('#error-registro').textContent = '';
  show('registro');
});

// ---------- 4. Escrutinio (se actualiza cada pocos segundos) ----------
function renderResultados(data) {
  $('#total-votos').textContent = data.total;
  $('#badge-total').textContent = data.total;

  const max = Math.max(1, ...Object.values(data.counts));
  const orden = candidatos.map((c, i) => ({ c, i, n: data.counts[c.id] || 0 })).sort((a, b) => b.n - a.n);
  const medallas = ['🥇', '🥈', '🥉'];
  $('#ranking').innerHTML = orden
    .map(({ c, i, n }, pos) => {
      const pct = data.total ? Math.round((n / data.total) * 100) : 0;
      return `
      <div class="fila ${pos === 0 && n > 0 ? 'primero' : ''}">
        <div class="pos">${n > 0 && medallas[pos] ? medallas[pos] : pos + 1}</div>
        ${foto(c, i, 'mini', 'mini')}
        <div>
          <div class="fila-nombre">${esc(c.nombre)}</div>
          <div class="barra"><i data-w="${(n / max) * 100}"></i></div>
        </div>
        <div class="votos">${n}<small>${pct}%</small></div>
      </div>`;
    })
    .join('');
  requestAnimationFrame(() => requestAnimationFrame(() =>
    document.querySelectorAll('.barra i').forEach((b) => (b.style.width = b.dataset.w + '%'))
  ));

  const nombres = Object.fromEntries(candidatos.map((c) => [c.id, c.nombre]));
  const nuevos = ultimoTotal === null ? 0 : data.total - ultimoTotal;
  $('#voters').innerHTML = data.votantes.length
    ? data.votantes
        .map(
          (v, idx) => `
        <li class="${idx < nuevos ? 'nuevo' : ''}">
          <span class="v-ini">${esc(iniciales(v.nombre))}</span>
          <div>
            <div class="v-nombre">${esc(v.nombre)}</div>
            <div class="v-det">CI ${esc(v.cedula)} · votó por <b>${esc(nombres[v.votoPor] || v.votoPor)}</b></div>
          </div>
          <span class="v-hora">${esc(fecha(v.votoEn))}</span>
        </li>`
        )
        .join('')
    : '<li class="vacio">Aún no hay votos. ¡Sé el primero! 🙌</li>';

  if (nuevos > 0 && data.votantes[0]) toast(`🗳️ ${data.votantes[0].nombre} acaba de votar`);
  ultimoTotal = data.total;
}

let cargando = false;
async function cargarResultados() {
  if (cargando || document.hidden) return;
  cargando = true;
  try {
    renderResultados(await api('/api/resultados'));
  } catch (e) {
    if (e.status === 503) toast('⚠️ ' + e.message);
  } finally {
    cargando = false;
  }
}
// Más rápido cuando se está viendo el escrutinio.
(function ciclo() {
  cargarResultados();
  setTimeout(ciclo, vistaActual === 'resultados' ? 4000 : 12000);
})();
document.addEventListener('visibilitychange', () => !document.hidden && cargarResultados());

// ---------- Confeti (colores de la bandera) ----------
function confeti() {
  const cv = $('#confetti');
  const ctx = cv.getContext('2d');
  const dpr = Math.min(devicePixelRatio || 1, 2);
  cv.width = innerWidth * dpr;
  cv.height = innerHeight * dpr;
  ctx.scale(dpr, dpr);
  const cols = ['#ffd100', '#ffd100', '#0033a0', '#ef3340', '#ffffff'];
  const p = Array.from({ length: 140 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 80, y: innerHeight * 0.35,
    vx: (Math.random() - 0.5) * 13, vy: Math.random() * -14 - 3,
    s: Math.random() * 7 + 4, r: Math.random() * 6, c: cols[(Math.random() * cols.length) | 0],
  }));
  let f = 0;
  (function tick() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const q of p) {
      q.vy += 0.38; q.vx *= 0.99; q.x += q.vx; q.y += q.vy; q.r += 0.18;
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.r); ctx.fillStyle = q.c;
      ctx.fillRect(-q.s / 2, -q.s / 4, q.s, q.s / 2); ctx.restore();
    }
    if (++f < 160) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, innerWidth, innerHeight);
  })();
}

// ---------- Inicio ----------
(async function init() {
  try {
    candidatos = await api('/api/candidatos');
  } catch {
    toast('No se pudo conectar con el servidor.');
  }
  if (certificado) mostrarCertificado();
  else if (token && votante) entregarPapeleta();
  else show('registro');
})();
