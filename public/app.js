// =========================================================
// Tabernas y Bodegón 2026 · Elección del Mejor Compañero
// =========================================================
const $ = (s) => document.querySelector(s);
const COLORS = ['#0f6e8c', '#d94f70', '#12a150', '#e07a2e', '#3b5bdb', '#8e44ad', '#c0392b', '#16a085'];

let candidatos = [];

// Tienda a la que pertenece cada candidato (va en lugar del partido político).
const TIENDAS = {
  taberna: { nombre: 'La Taberna', logo: '/logos/taberna.png', prefijo: 'T' },
  bodegon: { nombre: 'Bodegón', logo: '/logos/bodegon.jpg', prefijo: 'B' },
};
// Silueta gris, como en las papeletas, cuando aún no hay foto.
const SILUETA = `<svg class="silueta" viewBox="0 0 100 108" aria-hidden="true"><rect width="100" height="108" fill="#d9d9d9"/><circle cx="50" cy="40" r="20" fill="#8c8c8c"/><path d="M14 108c2-24 17-36 36-36s34 12 36 36Z" fill="#8c8c8c"/></svg>`;

let token = sessionStorage.getItem('token2');
let votante = JSON.parse(sessionStorage.getItem('votante2') || 'null'); // { nombre, cedula }
let certificado = JSON.parse(localStorage.getItem('certificado2') || 'null'); // ya votó en este equipo
let vistaActual = '';
let ultimoTotal = null;
let cerrada = false; // urnas cerradas → se muestra el ganador

// ---------- Navegación ----------
function show(view) {
  vistaActual = view;
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
  const tab = view === 'resultados' ? 'resultados' : view === 'ganador' ? 'ganador' : 'votar';
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === tab));
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (view === 'resultados') cargarResultados();
}
function pasoVotar() {
  if (cerrada) return 'ganador';
  if (certificado) return 'gracias';
  if (token) return 'votar';
  return 'registro';
}
document.querySelectorAll('.nav-btn').forEach((b) =>
  b.addEventListener('click', () => show(b.dataset.view === 'resultados' ? 'resultados' : b.dataset.view === 'ganador' ? 'ganador' : pasoVotar()))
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
// Oculta la cédula dejando solo los últimos 4 dígitos: ******6789
const ocultar = (c) => { c = String(c || ''); return c.includes('*') || c.length <= 4 ? c : '*'.repeat(c.length - 4) + c.slice(-4); };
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
  if (nombre.split(/\s+/).filter((w) => w.length >= 2).length < 2) return fallo('Escribe tu nombre y apellido.');
  if (cedula.length < 6) return fallo('Escribe un número de cédula válido.');

  const btn = form.querySelector('.btn');
  btn.disabled = true;
  btn.firstChild.textContent = 'Verificando… ';
  try {
    const r = await api('/api/registro', { nombre, cedula });
    token = r.token;
    votante = { nombre: r.nombre, cedula: r.cedula, bloqueados: r.bloqueados || [] };
    sessionStorage.setItem('token2', token);
    sessionStorage.setItem('votante2', JSON.stringify(votante));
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
  const nb = (votante.bloqueados || []).length;
  $('#aviso-bloqueo').textContent = nb ? `🚫 No puedes votar por ti mismo ni por quien tenga tu mismo nombre o apellido (${nb} casillero${nb > 1 ? 's' : ''} bloqueado${nb > 1 ? 's' : ''}).` : '';
  $('#folio').textContent = String(Math.floor(Math.random() * 999999)).padStart(6, '0');
  $('#pap-fecha').textContent = new Date().toLocaleDateString('es-EC', { day: 'numeric', month: 'long', year: 'numeric' }).toUpperCase();
  const pap = $('#papeleta');
  pap.classList.remove('depositar');
  $('#cards').classList.remove('bloqueado');
  $('#cards').innerHTML = candidatos
    .map((c, i) => {
      const t = TIENDAS[c.tienda];
      const bloq = (votante.bloqueados || []).includes(c.id);
      const foto = c.foto
        ? `<img class="foto" src="${esc(c.foto)}" alt="${esc(c.nombre)}" loading="lazy" onerror="this.outerHTML=SILUETA">`
        : SILUETA;
      return `
      <button class="casillero${bloq ? ' no-disponible' : ''}" data-id="${esc(c.id)}" style="animation-delay:${120 + i * 60}ms" ${bloq ? 'disabled aria-disabled="true"' : ''} aria-label="${bloq ? 'No puedes votar por' : 'Votar por'} ${esc(c.nombre)}${t ? ', ' + t.nombre : ''}">
        ${bloq ? '<span class="sello-bloqueo">🚫 No puedes votar aquí</span>' : ''}
        <div class="cas-top">
          <span class="codigo">${esc(c.codigo)}</span>
          ${t ? `<img class="tienda-logo ${esc(c.tienda)}" src="${t.logo}" alt="${t.nombre}">` : ''}
        </div>
        <div class="marco">${foto}</div>
        <span class="cas-nombre">${esc(c.nombre)}</span>
        <div class="cas-voto">
          <span class="recuadro"><svg viewBox="0 0 60 50" preserveAspectRatio="none"><path d="M12 8 L48 42"/><path d="M48 8 L12 42"/></svg></span>
        </div>
      </button>`;
    })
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
  if (!cas || enviando || cas.disabled) return;
  enviando = true;
  $('#error-voto').textContent = '';
  const id = cas.dataset.id;
  cas.classList.add('marcado');
  $('#cards').classList.add('bloqueado');
  vibrar(30);
  try {
    const [r] = await Promise.all([api('/api/votar', { token, candidato: id }), new Promise((ok) => setTimeout(ok, 650))]);
    certificado = { nombre: r.nombre, cedula: ocultar(r.cedula), fecha: r.votoEn };
    localStorage.setItem('certificado2', JSON.stringify(certificado));
    sessionStorage.removeItem('token2');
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
      sessionStorage.removeItem('token2');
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
  certificado.cedula = ocultar(certificado.cedula);
  $('#cert-cedula').textContent = certificado.cedula;
  $('#cert-fecha').textContent = new Date(certificado.fecha).toLocaleString('es-EC', { dateStyle: 'medium', timeStyle: 'short' });
  // reinicia animaciones (urna, sello)
  const v = $('#view-gracias');
  v.querySelectorAll('.urna, .certificado, .sello').forEach((el) => { el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; });
  show('gracias');
}

$('#otra-persona').addEventListener('click', () => {
  localStorage.removeItem('certificado2');
  sessionStorage.clear();
  certificado = null;
  token = null;
  $('#form-registro').reset();
  $('#error-registro').textContent = '';
  show('registro');
});

// ---------- Compartir certificado por WhatsApp ----------
// Dibuja el certificado como imagen (formato vertical, ideal para WhatsApp).
async function imagenCertificado() {
  await Promise.all(['500 30px Poppins', '600 34px Poppins', '700 44px Poppins', '400 56px "Archivo Black"', '700 46px "Roboto Mono"']
    .map((f) => document.fonts.load(f).catch(() => {})));
  const W = 1080, H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  const navy = '#0b1f4b', azul = '#0033a0', ink = '#18223a', muted = '#64708a', ok = '#12a150';

  // fondo
  const g = x.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#0d2a6b'); g.addColorStop(1, navy);
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // franja tricolor
  x.fillStyle = '#ffd100'; x.fillRect(0, 0, W / 2, 18);
  x.fillStyle = azul; x.fillRect(W / 2, 0, W / 4, 18);
  x.fillStyle = '#ef3340'; x.fillRect((W * 3) / 4, 0, W / 4, 18);

  x.textAlign = 'center'; x.fillStyle = '#fff';
  x.font = '120px sans-serif'; x.fillText('🗳️', W / 2, 190);
  x.font = '400 64px "Archivo Black"'; x.fillText('TABERNAS Y BODEGÓN', W / 2, 300);
  x.fillStyle = '#ffd100'; x.font = '400 64px "Archivo Black"'; x.fillText('2026', W / 2, 375);
  x.fillStyle = 'rgba(255,255,255,.8)'; x.font = '600 34px Poppins'; x.fillText('Elección del Mejor Compañero', W / 2, 430);

  // tarjeta
  const cx = 70, cy = 490, cw = W - 140, ch = 700;
  x.save();
  x.beginPath(); x.roundRect(cx, cy, cw, ch, 36); x.clip();
  x.fillStyle = '#fbfaf5'; x.fillRect(cx, cy, cw, ch);
  x.strokeStyle = 'rgba(0,51,160,.05)'; x.lineWidth = 8;
  for (let i = -ch; i < cw; i += 26) { x.beginPath(); x.moveTo(cx + i, cy + ch); x.lineTo(cx + i + ch, cy); x.stroke(); }
  x.fillStyle = '#ffd100'; x.fillRect(cx, cy, cw / 2, 26);
  x.fillStyle = azul; x.fillRect(cx + cw / 2, cy, cw / 4, 26);
  x.fillStyle = '#ef3340'; x.fillRect(cx + (cw * 3) / 4, cy, cw / 4, 26);
  x.restore();

  x.textAlign = 'left';
  const L = cx + 60;
  x.fillStyle = azul; x.font = '400 56px "Archivo Black"';
  x.fillText('CERTIFICADO', L, cy + 120); x.fillText('DE VOTACIÓN', L, cy + 185);

  const fila = (label, val, y, mono) => {
    x.fillStyle = muted; x.font = '500 30px Poppins'; x.fillText(label, L, y);
    x.fillStyle = ink; x.font = mono ? '700 46px "Roboto Mono"' : '700 44px Poppins';
    // ajusta el tamaño si el nombre es muy largo
    let size = mono ? 46 : 44;
    while (x.measureText(val).width > cw - 120 && size > 26) { size -= 2; x.font = `700 ${size}px ${mono ? '"Roboto Mono"' : 'Poppins'}`; }
    x.fillText(val, L, y + 56);
  };
  fila('Nombre', certificado.nombre, cy + 270);
  fila('Cédula', certificado.cedula, cy + 400, true);
  fila('Fecha', new Date(certificado.fecha).toLocaleString('es-EC', { dateStyle: 'long', timeStyle: 'short' }), cy + 530);

  // sello
  x.save();
  x.translate(cx + cw - 210, cy + 175); x.rotate(-0.2);
  x.strokeStyle = ok; x.lineWidth = 7; x.fillStyle = 'rgba(251,250,245,.9)';
  x.beginPath(); x.roundRect(-170, -62, 340, 124, 18); x.fill(); x.stroke();
  x.fillStyle = ok; x.textAlign = 'center';
  x.font = '400 58px "Archivo Black"'; x.fillText('SUFRAGÓ', 0, 16);
  x.font = '700 20px Poppins'; x.fillText('✔ VOTO REGISTRADO', 0, 46);
  x.restore();

  x.textAlign = 'center'; x.fillStyle = '#fff'; x.font = '700 40px Poppins';
  x.fillText('¡Ya voté! ¿Y tú? 🙌', W / 2, 1270);

  return new Promise((ok) => cv.toBlob(ok, 'image/png'));
}

$('#compartir').addEventListener('click', async () => {
  const btn = $('#compartir');
  btn.disabled = true;
  const texto = `✅ ¡Ya voté! Elección del Mejor Compañero · Tabernas y Bodegón 2026 🗳️\n¡Vota tú también! 👉 ${location.origin}`;
  try {
    const blob = await imagenCertificado();
    const file = new File([blob], 'certificado-votacion.png', { type: 'image/png' });
    // En el celular se abre el menú para compartir: eliges WhatsApp y el grupo.
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], text: texto, title: 'Certificado de votación' });
    } else {
      // Computadora / navegador sin soporte: descarga la imagen y abre WhatsApp con el mensaje.
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = file.name;
      a.click();
      toast('📥 Imagen descargada: adjúntala en el chat de WhatsApp');
      window.open('https://wa.me/?text=' + encodeURIComponent(texto), '_blank');
    }
  } catch (e) {
    if (e.name !== 'AbortError') window.open('https://wa.me/?text=' + encodeURIComponent(texto), '_blank');
  } finally {
    btn.disabled = false;
  }
});

// ---------- 4. Escrutinio (se actualiza cada pocos segundos) ----------
// ---------- Urnas cerradas: ganador ----------
const nombreDe = (id) => (candidatos.find((c) => c.id === id) || {}).nombre || id;

// Lista pública de votos, agrupada por candidato (solo con urnas cerradas)
function renderVotosPublicos(data, ganadoresIds) {
  const grupos = {};
  for (const v of data.votantes) if (v.votoPor) (grupos[v.votoPor] ||= []).push(v);
  const orden = Object.keys(grupos).sort((a, b) => grupos[b].length - grupos[a].length);
  const fila = (v) => `<li><span class="v-ini">${esc(iniciales(v.nombre))}</span><div><div class="v-nombre">${esc(v.nombre)}</div><div class="v-det">CI ${esc(v.cedula)}</div></div><span class="v-hora">${esc(fecha(v.votoEn))}</span></li>`;
  const bloque = (id, titulo) => `
    <div class="grupo-votos ${ganadoresIds.includes(id) ? 'del-ganador' : ''}">
      <h4>${titulo} <span>${grupos[id].length} voto${grupos[id].length > 1 ? 's' : ''}</span></h4>
      <ul class="voters">${grupos[id].map(fila).join('')}</ul>
    </div>`;
  $('#votos-publicos').innerHTML = orden.length
    ? `<h3 class="sub">🔓 Votos públicos: quién votó por quién</h3>` +
      orden.map((id) => bloque(id, `${ganadoresIds.includes(id) ? '🏆 ' : ''}Votaron por ${esc(nombreDe(id))}`)).join('')
    : '';
}

function renderGanador(data) {
  const max = Math.max(0, ...Object.values(data.counts));
  const ganadores = max > 0 ? candidatos.map((c, i) => ({ c, i })).filter(({ c }) => (data.counts[c.id] || 0) === max) : [];
  $('#g-total').textContent = data.total;
  renderVotosPublicos(data, ganadores.map(({ c }) => c.id));
  $('.g-pre').textContent = ganadores.length > 1
    ? `¡EMPATE! Los Mejores Compañeros de Tabernas y Bodegón 2026 son…`
    : 'El Mejor Compañero de Tabernas y Bodegón 2026 es…';
  $('#ganadores').innerHTML = ganadores.length
    ? ganadores.map(({ c }) => {
        const t = TIENDAS[c.tienda];
        const pct = data.total ? Math.round((max / data.total) * 100) : 0;
        return `
        <article class="ganador">
          <div class="g-corona">🏆</div>
          ${c.fotoGanador
            ? `<div class="g-foto especial"><img src="${esc(c.fotoGanador)}" alt="${esc(c.nombre)}"></div>`
            : `<div class="g-foto">${c.foto ? `<img src="${esc(c.foto)}" alt="${esc(c.nombre)}" onerror="this.outerHTML=SILUETA">` : SILUETA}</div>`}
          <h2 class="g-nombre">${esc(c.nombre)}</h2>
          ${t ? `<img class="g-tienda ${esc(c.tienda)}" src="${t.logo}" alt="${t.nombre}">` : ''}
          <div class="g-votos"><b>${max}</b> votos · ${pct}%</div>
        </article>`;
      }).join('')
    : '<p class="center">No hubo votos.</p>';
}

function activarCierre(data) {
  if (cerrada) return;
  cerrada = true;
  document.body.classList.add('urnas-cerradas');
  const b = $('.nav-btn[data-view="votar"]');
  b.dataset.view = 'ganador';
  b.innerHTML = '<span>🏆</span>Ganador';
  renderGanador(data);
  show('ganador');
  setTimeout(confeti, 400);
}

function renderResultados(data) {
  if (data.cerrada) { activarCierre(data); renderGanador(data); }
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
          <div class="fila-nombre">${esc(c.nombre)}${TIENDAS[c.tienda] ? `<img class="mini-tienda ${esc(c.tienda)}" src="${TIENDAS[c.tienda].logo}" alt="${TIENDAS[c.tienda].nombre}">` : ''}</div>
          <div class="barra"><i data-w="${(n / max) * 100}"></i></div>
        </div>
        <div class="votos">${n}<small>${pct}%</small></div>
      </div>`;
    })
    .join('');
  requestAnimationFrame(() => requestAnimationFrame(() =>
    document.querySelectorAll('.barra i').forEach((b) => (b.style.width = b.dataset.w + '%'))
  ));

  const nuevos = ultimoTotal === null ? 0 : data.total - ultimoTotal;
  $('#voters').innerHTML = data.votantes.length
    ? data.votantes
        .map(
          (v, idx) => `
        <li class="${idx < nuevos ? 'nuevo' : ''}">
          <span class="v-ini">${esc(iniciales(v.nombre))}</span>
          <div>
            <div class="v-nombre">${esc(v.nombre)}</div>
            <div class="v-det">CI ${esc(v.cedula)} · ${v.votoPor ? `votó por <b>${esc(nombreDe(v.votoPor))}</b>` : '<b>✔ Ya sufragó</b>'}</div>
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
    const cuenta = {};
    candidatos.forEach((c) => {
      const pre = TIENDAS[c.tienda]?.prefijo || 'C';
      cuenta[pre] = (cuenta[pre] || 0) + 1;
      c.codigo = c.codigo || pre + cuenta[pre];
    });
  } catch {
    toast('No se pudo conectar con el servidor.');
  }
  try {
    const r = await api('/api/resultados');
    if (r.cerrada) return renderResultados(r);
  } catch {}
  if (certificado) mostrarCertificado();
  else if (token && votante && votante.bloqueados) entregarPapeleta();
  else show('registro');
})();
