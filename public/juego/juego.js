// 🎄 ¿Quién conoce más a quién? — Navidad 2026 · Tabernas y Bodegón
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const TIENDA = { taberna: 'La Taberna', bodegon: 'Bodegón' };
let token = localStorage.getItem('jg_token');
let E = null; // estado
let candidato = null;
let fotoNinoNueva = null; // data URL lista para enviar

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path, data) {
  const r = await fetch('/api/juego/' + path, {
    method: data ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { 'x-token': token } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  });
  const j = await r.json().catch(() => ({ error: 'Sin conexión. Intenta de nuevo.' }));
  if (r.status === 401 && token) salir();
  if (!r.ok) { const e = new Error(j.error || 'Error'); e.data = j; throw e; }
  return j;
}

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 3200);
}

function ver(v) {
  $$('.view').forEach((s) => (s.hidden = s.id !== 'v-' + v));
  $$('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.v === v || (v === 'ronda' && b.dataset.v === 'inicio')));
  window.scrollTo(0, 0);
  if (v !== 'ronda') pararReloj();
  if (v === 'ranking') cargarRanking();
}

// ---------- Entrar ----------
$('#f-nombre').onsubmit = async (e) => {
  e.preventDefault();
  const btn = e.submitter; btn.disabled = true;
  try {
    candidato = await api('entrar', { nombre: $('#nombre').value });
    $('#p-foto').src = candidato.foto;
    $('#p-nombre').textContent = candidato.nombre;
    $('#p-tienda').textContent = candidato.local || TIENDA[candidato.tienda];
    $('#pin-label').textContent = candidato.registrado ? 'Escribe tu PIN' : 'Crea un PIN de 4 números';
    $('#pin-ayuda').textContent = candidato.registrado
      ? 'Si olvidaste tu PIN, avísale al organizador.'
      : '🔐 Guárdalo bien: con él entras desde cualquier celular y nadie más podrá usar tu nombre.';
    $('#f-nombre').hidden = true; $('#f-pin').hidden = false; $('#pin').value = ''; $('#pin').focus();
  } catch (err) { toast(err.message); }
  btn.disabled = false;
};
$('#no-soy').onclick = () => { $('#f-pin').hidden = true; $('#f-nombre').hidden = false; };
$('#f-pin').onsubmit = async (e) => {
  e.preventDefault();
  const btn = e.submitter; btn.disabled = true;
  try {
    const r = await api('entrar', { nombre: $('#nombre').value, pin: $('#pin').value });
    token = r.token; localStorage.setItem('jg_token', token);
    await cargar();
  } catch (err) { toast(err.message); }
  btn.disabled = false;
};
function salir() {
  token = null; E = null; localStorage.removeItem('jg_token');
  $('#salir').hidden = true; $('#nav').hidden = true;
  $('#f-pin').hidden = true; $('#f-nombre').hidden = false;
  ver('entrar');
}
$('#salir').onclick = salir;

// ---------- Estado ----------
async function cargar() {
  E = await api('estado');
  $('#salir').hidden = false; $('#nav').hidden = false;
  $$('.yo-nombre').forEach((x) => (x.textContent = E.yo.nombre.split(' ')[0]));
  $$('.yo-foto').forEach((x) => (x.src = E.yo.foto));
  $$('.yo-tienda').forEach((x) => (x.textContent = E.yo.local || TIENDA[E.yo.tienda]));
  if ((!E.respuestas || (!E.fotoNino && E.fase === 'preguntas')) && E.fase !== 'cerrado') return cuestionario();
  if (E.ronda) return mostrarRonda(E.ronda, E.ronda.paso > 0 || E.ronda.restante !== null);
  inicio();
}

// ---------- Cuestionario ----------
function cuestionario() {
  const R = E.respuestas || {};
  fotoNinoNueva = null;
  $('#f-preguntas').innerHTML = `
    <div class="card q nino">
      <label><span class="num">👶</span>Sube una foto tuya de cuando eras niño</label>
      <p class="ayuda">Tus compañeros tendrán que adivinar quién eres 😂. <b>Es obligatoria</b>: todos participamos.</p>
      <label class="subir">
        <img id="nino-preview" alt="" ${E.fotoNino ? `src="${E.fotoNino}"` : 'hidden'} />
        <span id="nino-txt">${E.fotoNino ? '✅ Ya subiste tu foto · toca para cambiarla' : '📷 Toca aquí para elegir la foto'}</span>
        <input type="file" id="nino" accept="image/*" hidden />
      </label>
    </div>` + E.preguntas.map((q, i) => `
    <div class="card q">
      <label for="q-${q.id}"><span class="num">${i + 1}</span>${esc(q.texto)}</label>
      <input id="q-${q.id}" name="${q.id}" maxlength="40" required value="${esc(R[q.id] || '')}" placeholder="Escribe o toca una opción" />
      <div class="chips">${q.sugerencias.map((s) => `<button type="button" data-q="${q.id}">${esc(s)}</button>`).join('')}</div>
    </div>`).join('') + '<button class="btn grande">💾 Guardar mis respuestas</button>';
  $('#nino').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      fotoNinoNueva = await achicar(f);
      $('#nino-preview').src = fotoNinoNueva; $('#nino-preview').hidden = false;
      $('#nino-txt').textContent = '👍 ¡Qué ternura! Se guarda al tocar "Guardar"';
    } catch { toast('No pudimos leer esa foto. Prueba con otra.'); }
  };
  ver('preguntas');
}
// Achica la foto en el celular (máx. 600 px) para que suba rápido.
function achicar(file) {
  return new Promise((ok, mal) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      ok(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = mal;
    img.src = URL.createObjectURL(file);
  });
}
$('#f-preguntas').onclick = (e) => {
  const b = e.target.closest('.chips button'); if (!b) return;
  const inp = $('#q-' + b.dataset.q); inp.value = b.textContent;
  b.parentNode.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
};
$('#f-preguntas').onsubmit = async (e) => {
  e.preventDefault();
  const btn = e.submitter; btn.disabled = true;
  const respuestas = Object.fromEntries([...new FormData(e.target)].filter(([k]) => k !== 'nino'));
  if (!fotoNinoNueva && !E.fotoNino) { toast('👶 Falta tu foto de cuando eras niño.'); $('.q.nino').scrollIntoView({ behavior: 'smooth', block: 'center' }); btn.disabled = false; return; }
  try {
    await api('respuestas', { respuestas, ...(fotoNinoNueva ? { fotoNino: fotoNinoNueva } : {}) });
    toast('✅ ¡Respuestas guardadas!');
    await cargar();
  } catch (err) { toast(err.message); }
  btn.disabled = false;
};
$('#editar').onclick = cuestionario;
$('#ver-ranking').onclick = () => ver('ranking');
$('#otra-vez').onclick = () => $('#girar').click();

// ---------- Inicio ----------
function inicio() {
  $('#aviso-prueba').hidden = !E.prueba;
  $('#inicio-preguntas').hidden = E.fase !== 'preguntas' || E.prueba;
  $('#inicio-juego').hidden = !E.puedeJugar || E.terminado;
  $('#inicio-fin').hidden = !E.terminado;
  $('#otra-vez').hidden = !E.prueba;
  if (E.terminado) {
    $('#f-puntos').textContent = E.puntos;
    if (E.prueba) $('#f-lugar').textContent = '🧪'; else api('ranking').then((r) => { const i = r.jugadores.findIndex((j) => j.nombre === E.yo.nombre); $('#f-lugar').textContent = i >= 0 ? `#${i + 1}` : '–'; }).catch(() => {});
  }
  $('#inicio-cerrado').hidden = E.fase !== 'cerrado';
  $('#m-puntos').textContent = E.puntos;
  $('#m-jugados').textContent = `${E.respondidas}/${E.total}`;
  $('#m-comodines').textContent = '🃏'.repeat(E.comodines) || '—';
  const quedan = E.total - E.respondidas;
  $('#girar').disabled = false;
  $('#girar-ayuda').innerHTML = `Un solo giro y respondes todo seguido: <b>6 secciones</b> con compañeros 👥, fotos de niños 👶, Ecuador 🇪🇨 y licores 🍷.<br>⏱️ <b>15 segundos</b> por pregunta. ¡No hay segunda oportunidad!`;
  ver('inicio');
  cargarParticipacion();
}
async function cargarParticipacion() {
  try {
    const r = await api('ranking');
    const cerca = new Set([...E.companeros, E.yo.nombre]);
    const mios = r.jugadores.filter((j) => cerca.has(j.nombre)).sort((a, b) => b.listo - a.listo || a.nombre.localeCompare(b.nombre));
    const listos = mios.filter((j) => j.listo).length;
    $('#participacion').innerHTML = `<p class="ayuda">${listos} de ${mios.length} ya respondieron</p>` + mios.map((j) =>
      `<div class="carita ${j.listo ? 'ok' : ''}"><img src="${j.foto}" alt="" loading="lazy" /><span>${esc(j.nombre.split(' ')[0])}</span><i>${j.listo ? '✅' : j.registrado ? '✏️' : '⏳'}</i></div>`).join('');
  } catch {}
}

// ---------- Ruleta ----------
$('#girar').onclick = async () => {
  $('#girar').disabled = true;
  try {
    const r = await api('girar', {});
    if (!r.ronda) { toast('¡Ya respondiste todo! 🎉'); await cargar(); return; }
    await mostrarRonda(r.ronda, r.ronda.paso > 0 || r.ronda.restante !== null);
  } catch (err) { toast(err.message); $('#girar').disabled = false; }
};

function precargar(urls) { return Promise.all(urls.map((u) => new Promise((ok) => { const i = new Image(); i.onload = i.onerror = ok; i.src = u; }))); }

// Tarjetas de categoría (estilo Preguntados) dibujadas como imagen.
const CATS = [
  { emoji: '🗺️', color: '#0ea5e9' }, { emoji: '🍲', color: '#f97316' },
  { emoji: '📜', color: '#a16207' }, { emoji: '⚽', color: '#16a34a' }, { emoji: '👶', color: '#ec4899', txt: 'DE NIÑO' }, { emoji: '🍷', color: '#7f1d1d', txt: 'LICORES' },
];
function catImg(c) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="${c.color}"/>` +
    `<text x="100" y="128" font-size="96" text-anchor="middle">${c.emoji}</text><text x="100" y="178" font-size="26" text-anchor="middle" fill="#fff" font-family="sans-serif" font-weight="700">${c.txt || 'ECUADOR'}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

const SECC = ['', '👤 Adivina quién es', '🇪🇨 Ecuador', '🏠 Tu compañero de local', '🇪🇨 Ecuador', '👶 Foto de niño', '🇪🇨 Ecuador'];
async function mostrarRonda(ronda, sinAnimacion, corta) {
  ver('ronda');
  $('#r-seccion').innerHTML = `<span>Sección <b>${ronda.seccion}</b> de ${ronda.secciones}</span>` +
    `<div>${Array.from({ length: ronda.secciones }, (_, i) => `<i class="${i + 1 < ronda.seccion ? 'hecho' : i + 1 === ronda.seccion ? 'actual' : ''}"></i>`).join('')}</div>`;
  $('#r-pregunta').hidden = true;
  $('#r-nombre').textContent = ronda.trivia ? `${ronda.cat.id === 'licores' ? ronda.cat.emoji : '🇪🇨'} ${ronda.cat.nombre}` : ronda.bebe ? '👶 ¿Quién es de chiquito?' : ronda.nombre || '???';
  pintarProgreso(ronda);
  const foto = $('#r-foto');
  if (!sinAnimacion) {
    $('#ruleta').classList.add('girando');
    await precargar(ronda.ruleta);
    const fotos = [...ronda.ruleta, ...CATS.map(catImg)].sort(() => Math.random() - 0.5);
    const pasos = corta ? 14 : 26;
    for (let i = 0; i < pasos; i++) {
      foto.src = fotos[i % fotos.length];
      if (navigator.vibrate && i % 3 === 0) navigator.vibrate(8);
      await espera(50 + Math.pow(i / pasos, 3) * 380);
    }
    $('#ruleta').classList.remove('girando');
  }
  foto.onerror = ronda.img ? () => { foto.onerror = null; foto.src = catImg(ronda.cat); } : null;
  foto.src = ronda.img || (ronda.trivia ? catImg(ronda.cat) : ronda.foto);
  $('#ruleta').classList.toggle('bebe', !!ronda.bebe);
  $('#ruleta').classList.add('cayo');
  setTimeout(() => $('#ruleta').classList.remove('cayo'), 700);
  pintarPregunta(ronda);
}

function pintarProgreso(r) {
  $('#r-progreso').innerHTML = Array.from({ length: r.total }, (_, i) => `<i class="${i < r.paso ? 'hecho' : i === r.paso ? 'actual' : ''}"></i>`).join('');
}

// ---------- Contrarreloj ----------
let reloj = null;
function pararReloj() { clearInterval(reloj); reloj = null; }
async function arrancarReloj(r) {
  pararReloj();
  let restante = r.segundos || 15;
  try { const a = await api('responder', { accion: 'abrir', paso: r.paso }); if (a.restante !== null) restante = a.restante; } catch {}
  const fin = Date.now() + restante * 1000;
  const pintar = () => {
    const s = Math.max(0, (fin - Date.now()) / 1000);
    const el = $('#reloj'); if (!el) return pararReloj();
    el.querySelector('b').textContent = Math.ceil(s);
    el.querySelector('i').style.width = `${(s / (r.segundos || 15)) * 100}%`;
    el.classList.toggle('poco', s <= 5);
    if (s <= 0) { pararReloj(); responder(r, { accion: 'tiempo' }); }
  };
  pintar();
  reloj = setInterval(pintar, 200);
}

const extras = () => `<div class="extras">
  <button type="button" class="nose">🤷 No sé<small>pasa sin puntos</small></button>
  <button type="button" class="comodin" ${E.comodines > 0 ? '' : 'disabled'}>🃏 Comodín<small>${E.comodines > 0 ? `te quedan ${E.comodines}` : 'ya no tienes'}</small></button></div>`;

function pintarPregunta(r) {
  const q = r.pregunta, box = $('#r-pregunta');
  box.hidden = false;
  const reloj = `<div id="reloj" class="reloj"><span>⏱️ <b>15</b> s</span><div><i></i></div></div>`;
  if (q.tipo === 'nombre' || q.tipo === 'escribir') {
    box.innerHTML = `${reloj}<h3>${esc(q.texto)}</h3>
      <form id="f-adivina"><input id="adivina" maxlength="40" placeholder="${q.tipo === 'nombre' ? 'Nombre o apellido' : 'Escribe tu respuesta'}" autocomplete="off" required />
      <button class="btn">Responder</button></form>${q.tipo === 'nombre' ? '<p class="ayuda">Vale el nombre, el apellido o ambos.</p>' : ''}${extras()}`;
    $('#f-adivina').onsubmit = (e) => { e.preventDefault(); responder(r, { respuesta: $('#adivina').value }, e.submitter); };
  } else if (q.tipo === 'lista') {
    box.innerHTML = `${reloj}<h3>${esc(q.texto)}</h3>
      <form id="f-adivina" class="lista">${Array.from({ length: q.n }, (_, i) =>
        `<input class="item" maxlength="40" placeholder="${i + 1}." autocomplete="off" required />`).join('')}
      <button class="btn">Responder</button></form><p class="ayuda">Tienen que estar las ${q.n} bien y ser distintas.</p>${extras()}`;
    $('#f-adivina').onsubmit = (e) => { e.preventDefault(); responder(r, { respuesta: $$('#f-adivina .item').map((x) => x.value) }, e.submitter); };
  } else {
    box.innerHTML = `${reloj}<h3>${esc(q.texto)}</h3><div class="opciones">${q.opciones.map((o, i) => `<button data-i="${i}">${esc(o)}</button>`).join('')}</div>${extras()}`;
    box.querySelectorAll('.opciones button').forEach((b) => (b.onclick = () => responder(r, { respuesta: Number(b.dataset.i) }, b)));
  }
  box.querySelector('.nose').onclick = () => responder(r, { accion: 'nose' });
  box.querySelector('.comodin').onclick = () => {
    if (confirm(`🃏 ¿Usar un comodín?\n\nTe damos la respuesta y ganas el punto, pero te toca cumplir un RETO y mandar el video al grupo 😈\n\nTe quedan ${E.comodines}.`)) responder(r, { accion: 'comodin' });
  };
  arrancarReloj(r);
}

let respondiendo = false;
async function responder(r, datos, btn) {
  if (respondiendo) return;
  respondiendo = true;
  pararReloj();
  const box = $('#r-pregunta');
  box.querySelectorAll('button,input').forEach((x) => (x.disabled = true));
  try {
    const res = await api('responder', { ...datos, paso: r.paso });
    if (res.reto) E.comodines--;
    if (!res.trivia) $('#r-nombre').textContent = res.nombre;
    if (res.reto && $('#adivina')) $('#adivina').value = res.correctaTxt;
    if (res.validas) $$('#f-adivina .item').forEach((x, i) => x.classList.add(res.validas[i] ? 'bien' : 'mal'));
    if (r.pregunta.tipo === 'opciones') {
      box.querySelectorAll('.opciones button').forEach((b, i) => {
        if (i === res.correcta) b.classList.add('bien');
        else if (b === btn) b.classList.add('mal');
      });
    }
    const fb = document.createElement('div');
    fb.className = 'feedback ' + (res.correcto ? 'bien' : 'mal');
    fb.innerHTML = res.reto ? `🃏 Comodín: era <b>${esc(res.correctaTxt)}</b> · +1`
      : res.correcto ? '✅ ¡Correcto! +1'
      : res.tarde ? `⏱️ ¡Se acabó el tiempo! Era <b>${esc(res.correctaTxt)}</b>`
      : datos.accion === 'nose' ? `🤷 Era <b>${esc(res.correctaTxt)}</b>`
      : r.pregunta.tipo === 'nombre' ? `❌ Es <b>${esc(res.nombre)}</b>`
      : r.pregunta.tipo === 'opciones' ? '❌ Fallaste' : `❌ Respuesta: <b>${esc(res.correctaTxt)}</b>`;
    box.appendChild(fb);
    if (res.reto) fb.insertAdjacentHTML('afterend', `<div class="reto"><small>TU RETO 😈</small><b>${esc(res.reto)}</b></div>`);
    if (navigator.vibrate) navigator.vibrate(res.correcto ? 30 : [60, 40, 60]);
    pintarProgreso({ total: res.total, paso: r.paso + 1 });
    const sig = document.createElement('button');
    sig.className = 'btn';
    if (res.fin) {
      sig.textContent = res.siguiente ? 'Siguiente sección ➜' : '🏁 Ver mi resultado';
      const sobre = res.trivia ? (r.cat && r.cat.id === 'licores' ? 'en la pregunta de licores 🍷' : 'en la pregunta de Ecuador 🇪🇨') : res.bebe ? `con la foto de ${esc(res.nombre.split(' ')[0])} 👶` : 'con ' + esc(res.nombre.split(' ')[0]);
      box.lastElementChild.insertAdjacentHTML('afterend', `<div class="resumen">Acertaste <b>${res.aciertos} de ${res.total}</b> ${sobre} ${['😬', '😅', '🙂', '😎', '🤩'][Math.round((res.aciertos / res.total) * 4)]}</div>`);
      if (res.aciertos === res.total && !res.reto) nevada();
      sig.onclick = res.siguiente ? () => mostrarRonda(res.siguiente, false, true) : () => { nevada(); cargar(); };
    } else {
      sig.textContent = 'Siguiente ➜';
      sig.onclick = () => { pintarProgreso(res.ronda); pintarPregunta(res.ronda); };
    }
    box.appendChild(sig);
    sig.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (err) {
    toast(err.message);
    if (err.data?.ronda) pintarPregunta(err.data.ronda); else cargar();
  }
  respondiendo = false;
}

// ---------- Ranking (uno solo para todos) ----------
async function cargarRanking() {
  try {
    const r = await api('ranking');
    const medalla = ['🥇', '🥈', '🥉'];
    const jugando = r.fase !== 'preguntas';
    const top = (j, i) => jugando && j.respondidas && i < 3;
    $('#ranking').innerHTML = r.jugadores.map((j, i) => `
      <li class="${top(j, i) ? 'podio' : ''} ${j.desglose ? 'abre' : ''}">
        <span class="pos">${top(j, i) ? medalla[i] : i + 1}</span>
        <img src="${j.foto}" alt="" loading="lazy" />
        <div class="info"><b>${esc(j.nombre)}</b><small>${jugando
          ? `${esc(j.local)} · ${j.respondidas}/${j.total} preguntas${j.comodines ? ' · ' + '🃏'.repeat(j.comodines) : ''}`
          : `${esc(j.local)} · ${j.listo ? '✅ Ya respondió' : j.registrado ? '✏️ Respondiendo…' : '⏳ No ha entrado'}`}</small>
          ${j.desglose ? '<em>👆 Toca para ver por qué</em>' : ''}</div>
        ${jugando ? `<span class="pts">${j.puntos}<small>pts</small></span>` : ''}
      </li>
      ${j.desglose ? `<li class="desglose" hidden>${j.desglose.map((d) => `
        <div class="d ${d.ok ? 'ok' : 'no'}"><span>${d.ok ? '+1' : '0'}</span><div><small>${esc(d.a)} · ${esc(d.p)}</small>
        <b>${esc(d.d)}</b>${d.m === 'comodin' ? ' 🃏' : ''}${!d.ok && d.m !== 'nose' ? `<small>Correcta: ${esc(d.c)}</small>` : ''}</div></div>`).join('')}</li>` : ''}`).join('');
    $$('#ranking li.abre').forEach((li) => (li.onclick = () => { const d = li.nextElementSibling; d.hidden = !d.hidden; }));
  } catch (err) { toast(err.message); }
}

$$('#nav button').forEach((b) => (b.onclick = () => (b.dataset.v === 'inicio' ? cargar() : ver(b.dataset.v))));

// ---------- Nevada de festejo ----------
function nevada() {
  const c = document.createElement('canvas'); c.className = 'confeti'; document.body.appendChild(c);
  const x = c.getContext('2d'); c.width = innerWidth; c.height = innerHeight;
  const P = Array.from({ length: 90 }, () => ({ x: Math.random() * c.width, y: -30 - Math.random() * c.height / 2, v: 2 + Math.random() * 3, r: Math.random() * 6, e: ['❄️', '🎄', '⭐', '🎁', '✨'][Math.floor(Math.random() * 5)] }));
  x.font = '22px serif';
  let f = 0;
  (function loop() {
    x.clearRect(0, 0, c.width, c.height);
    P.forEach((p) => { p.y += p.v; p.x += Math.sin((f + p.r * 10) / 15); x.fillText(p.e, p.x, p.y); });
    if (++f < 170) requestAnimationFrame(loop); else c.remove();
  })();
}

// ---------- Contador de respuestas (lo ven todos) ----------
async function contador() {
  try {
    const r = await api('ranking');
    const n = r.listos, t = r.participantes, todos = n >= t;
    $('#contador').hidden = r.fase === 'cerrado';
    $('#contador').classList.toggle('lleno', todos);
    $('#c-txt').textContent = todos ? '🎉 ¡Todos respondieron! Ruleta abierta' : '🎁 Ya respondieron sus preguntas';
    $('#c-num').textContent = `${n}/${t}`;
    $('#c-barra').style.width = `${Math.round((n / t) * 100)}%`;
    if (E && E.fase !== r.fase && !$('#v-inicio').hidden) cargar(); // se abrió la ruleta: refrescar
  } catch {}
}
contador();
setInterval(contador, 15000);

// ---------- Inicio ----------
(async () => {
  if (!token) return ver('entrar');
  try { await cargar(); } catch (err) { toast(err.message); if (!token) ver('entrar'); }
})();
