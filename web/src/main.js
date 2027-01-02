import { call, esc, clamp, pct, PC } from './native.js';
import { icon } from './icons.js';
import { LIMIT } from './find.js';
import { coverCard, quoteCard } from './card.js';
import { scheme, cssVars, colorOf } from './theme.js';
import { EpubView, info, url } from './epub.js';
import { PdfView, pdfMeta } from './pdf.js';
import { ComicView, comicMeta } from './comic.js';
import { convert } from './convert.js';
import { lookup } from './dict.js';
import { Speaker } from './speech.js';
import { Stats, chart, dur } from './stats.js';

const $ = (s, r = document) => r.querySelector(s);
const KOFI = 'https://ko-fi.com/andrwv';
const DEFAULTS = { mode: 'auto', black: false, palette: 'system', reader: 'auto', font: 'literata', size: 19, lh: 1.6, margin: 24,
  justify: true, view: 'grid', sort: 'recent', awake: true, goal: 20, rate: 1, voices: {}, hl: 'y', warmth: 0, rest: false };
const REST_SECS = 1200; // 20 minutos de lectura continua (regla 20-20-20)
const HL = { y: ['#f2c230', 'Amarillo'], g: ['#5fbf78', 'Verde'], b: ['#5ea7ee', 'Azul'], r: ['#ee7fa8', 'Rosa'] };
const ERR = { drm: 'Este libro tiene protección DRM de la tienda donde se compró. Hojea solo abre libros sin DRM.', error: 'El archivo está dañado o usa un formato que Hojea no entiende.' };
const SEEDS = [['#4a5c92', 'Tinta'], ['#2e7d5b', 'Jade'], ['#a8482b', 'Barro'], ['#8a6d00', 'Maíz'], ['#8e4a86', 'Bugambilia'], ['#1f7a8c', 'Cenote']];
const HERE = PC ? 'tu computadora' : 'tu teléfono';
const collator = new Intl.Collator('es-MX', { sensitivity: 'base', numeric: true });
const fmtDate = t => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }).format(t);
const fmtSize = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';

let env = { dark: false, insets: { t: 24, b: 16, l: 0, r: 0 }, fontScale: 1 };
let db, S, stats, tab = 'library', filter = 'all', query = null, R = null;
let noteFilter = 'all', range = 'week', bar = -1;

const books = () => Object.values(db.books);
const isDark = () => S.mode === 'dark' || (S.mode === 'auto' && env.dark);
const source = () => (S.palette === 'system' ? env.palette || SEEDS[0][0] : S.palette);
const set = patch => { Object.assign(S, patch); call('settings', patch); };
const patchBook = (id, patch) => { if (!db.books[id]) return; Object.assign(db.books[id], patch); call('updateBook', { id, patch }); };
const kind = b => b.label || b.type.toUpperCase();
const reflow = b => b.type === 'epub';
const status = b => (b.finished ? 'done' : b.opened ? 'reading' : 'new');

// ---------------------------------------------------------------- tema
function applyTheme() {
  const r = document.documentElement;
  r.style.cssText = cssVars(scheme(source(), isDark(), S.black)) +
    `;--sat:${env.insets.t}px;--sab:${env.insets.b}px;--sal:${env.insets.l}px;--sar:${env.insets.r}px;font-size:${16 * clamp(env.fontScale, 0.85, 1.35)}px;color-scheme:${isDark() ? 'dark' : 'light'}`;
  bars();
}
function bars() {
  placeToast(); syncBack();
  const rd = R && readerColors();
  call('bars', { dark: rd ? rd.dark : isDark(), hidden: !!(R && !R.chrome), awake: !!(R && S.awake), own: !!(R && !layers.length) });
}
function placeToast() { // en el lector depende de qué hay abajo: menú, controles de voz o nada
  const t = $('#toast'); if (t) t.style.bottom = R ? `calc(var(--sab) + ${R.chrome ? (reflow(db.books[R.id]) ? 242 : 176) : R.root.classList.contains('floating') ? 104 : 56}px)` : '';
}
let backOn = false;
function syncBack() { // lo mismo que atiende onBack(): así Android sabe si Atrás es de Hojea o sale de la app
  const on = !!(layers.length || R || query !== null || tab !== 'library' || filter !== 'all');
  if (on !== backOn) { backOn = on; call('back', { on }); }
}
const bookVars = b => cssVars(scheme(b.color || source(), isDark(), false));

const RT = { light: { bg: '#fdfcf9', fg: '#1d1b18', dark: false }, sepia: { bg: '#f4e8d2', fg: '#46382a', dark: false },
  dark: { bg: '#17181c', fg: '#cfcdc8', dark: true }, black: { bg: '#000000', fg: '#b9b7b2', dark: true } };
function readerColors() {
  const k = S.reader === 'auto' ? (isDark() ? (S.black ? 'black' : 'dark') : 'light') : S.reader;
  return Object.assign({ key: k }, RT[k]);
}

// ---------------------------------------------------------------- piezas
const wave = (p, live) => `<span class="wave${live ? ' live' : ''}${p >= 0.995 ? ' full' : ''}" style="--p:${p < 0.005 ? 0 : p}" role="progressbar" aria-valuenow="${Math.round(p * 100)}" aria-valuemin="0" aria-valuemax="100"><i></i><b></b></span>`;
const tool = (act, ic, label, short) => `<button class="tool" data-act="${act}" aria-label="${label}" title="${label}">${icon(ic)}<span>${short}</span></button>`;
const btn = (act, ic, label, cls = '') => `<button class="ib ${cls}" data-act="${act}" aria-label="${label}" title="${label}">${icon(ic)}</button>`;
function cover(b, cls = '') {
  if (b.cover) return `<div class="cover ${cls}"><img src="/covers/${b.id}.jpg?${b.cover}" alt="" loading="lazy" decoding="async"></div>`;
  return `<div class="cover gen ${cls}" style="${bookVars(b)}"><span>${esc(b.title)}</span><em>${kind(b)}</em></div>`;
}

// ---------------------------------------------------------------- apoyo
// Solo después de haber sacado provecho: 3 sesiones de lectura o un capítulo terminado, y nunca en el primer arranque.
const MONTH = 30 * 864e5;
const askSupport = () => S.launches >= 2 && (S.sessions >= 3 || !!S.chapterDone) && Date.now() - (S.supportHide || 0) >= MONTH;
const supportHtml = () => `<section class="support" aria-label="Apoyar Hojea"><p>Hojea es gratis y sin anuncios. Si te ha servido, un café ayuda a mantenerla así.</p>
  <div class="acts"><button class="txt" data-act="later">Ahora no</button><button class="btn tonal" data-act="donate">Apoyar en Ko-fi</button></div></section>`;
function hideSupport() { set({ supportHide: Date.now() }); render(true); }

// ---------------------------------------------------------------- pantallas
function visible() {
  let l = books();
  if (filter !== 'all') l = l.filter(b => status(b) === filter);
  if (query) { const q = norm(query); l = l.filter(b => norm(b.title + ' ' + b.author).includes(q)); }
  const by = { recent: (a, b) => Math.max(b.opened, b.added) - Math.max(a.opened, a.added), title: (a, b) => collator.compare(a.title, b.title),
    author: (a, b) => collator.compare(a.author || '\uffff', b.author || '\uffff') || collator.compare(a.title, b.title), added: (a, b) => b.added - a.added };
  return l.sort(by[S.sort]);
}
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function libraryHtml() {
  const l = books();
  if (!l.length) return `<header class="big"><h1>Biblioteca</h1></header>
    <div class="empty"><div class="cookie">${icon('book')}</div><h2>Tu librero está vacío</h2>
    <p>${PC ? 'Agrega libros EPUB, MOBI, AZW3 o TXT que ya tengas en la computadora.' : 'Agrega libros EPUB, PDF, MOBI, AZW3, FB2 o TXT y cómics CBZ que ya tengas en el teléfono.'} Se quedan aquí, sin cuentas ni anuncios.</p>
    <button class="btn" data-act="files">${icon('file')}Elegir archivos</button>
    <button class="btn tonal" data-act="folder">${icon('folder')}Importar una carpeta</button></div>`;
  const cur = l.filter(b => status(b) === 'reading').sort((a, b) => b.opened - a.opened)[0];
  const chips = [['all', 'Todos'], ['reading', 'Leyendo'], ['new', 'Sin empezar'], ['done', 'Terminados']];
  const head = query !== null
    ? `<header class="find"><label>${icon('search')}<input id="q" type="search" enterkeyhint="search" placeholder="Buscar por título o autor" value="${esc(query)}" autocomplete="off" spellcheck="false"></label>${btn('unfind', 'close', 'Cerrar búsqueda')}</header>`
    : `<header class="big"><h1>Biblioteca</h1><div>${btn('find', 'search', 'Buscar')}${btn('sort', 'sort', 'Ordenar')}${btn('view', S.view === 'grid' ? 'list' : 'grid', S.view === 'grid' ? 'Ver como lista' : 'Ver como cuadrícula')}</div></header>`;
  const hero = cur && query === null && filter === 'all' ? `<section class="hero" style="${bookVars(cur)}" data-act="open" data-id="${cur.id}" role="button" tabindex="0">
    ${cover(cur)}<div><small>Sigue leyendo</small><h2>${esc(cur.title)}</h2><p>${esc(cur.where || cur.author)}</p>
    <div class="pr">${wave(cur.progress, true)}<span>${pct(cur.progress)}</span></div></div></section>` : '';
  return head + hero + (query === null && filter === 'all' && askSupport() ? supportHtml() : '') + `<nav class="chips">${chips.map(([k, t]) => `<button class="chip${filter === k ? ' on' : ''}" data-act="filter" data-k="${k}" aria-pressed="${filter === k}">${filter === k ? icon('check') : ''}${t}</button>`).join('')}</nav><div id="shelf">${shelfHtml()}</div>`;
}
function shelfHtml() {
  const l = visible();
  if (!l.length) return `<p class="none">${query ? `No hay nada que coincida con “${esc(query)}”.` : filter === 'reading' ? 'No tienes lecturas empezadas.' : filter === 'done' ? 'Todavía no terminas ningún libro.' : 'Ya empezaste todos tus libros.'}</p>`;
  const st = b => (!b.ready ? 'Preparando…' : b.finished ? 'Terminado' : b.opened ? pct(b.progress) : 'Sin empezar');
  if (S.view === 'list') return `<div class="rows">${l.map(b => `<div class="row" data-act="open" data-id="${b.id}" data-hold="detail" role="button" tabindex="0">${cover(b)}
    <div><h3>${esc(b.title)}</h3><p>${esc(b.author || kind(b))}</p>${b.opened && !b.finished ? `<div class="pr">${wave(b.progress)}<span>${pct(b.progress)}</span></div>` : `<p class="st">${st(b)}</p>`}</div>
    <button class="ib" data-act="detail" data-id="${b.id}" aria-label="Opciones de ${esc(b.title)}"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg></button></div>`).join('')}</div>`;
  return `<div class="grid">${l.map(b => `<div class="card" data-act="open" data-id="${b.id}" data-hold="detail" role="button" tabindex="0" aria-label="${esc(b.title)}, ${st(b)}">${cover(b)}
    ${b.finished ? `<span class="badge">${icon('check')}</span>` : ''}<h3>${esc(b.title)}</h3><p>${esc(b.ready ? b.author || kind(b) : 'Preparando…')}</p>${PC ? `<button class="ib opt" data-act="detail" data-id="${b.id}" aria-label="Opciones de ${esc(b.title)}" title="Opciones">${icon('more')}</button>` : ''}${b.opened && !b.finished ? wave(b.progress) : ''}</div>`).join('')}</div>`;
}

const nk = m => (m.kind !== 'hl' ? 'mark' : m.note ? 'note' : 'hl');
function marksHtml() {
  const g = {}, all = Object.values(db.marks).filter(m => db.books[m.book]);
  for (const m of all) if (noteFilter === 'all' || nk(m) === noteFilter || (noteFilter === 'hl' && m.kind)) (g[m.book] = g[m.book] || []).push(m);
  const ids = Object.keys(g).sort((a, b) => Math.max(...g[b].map(m => m.created)) - Math.max(...g[a].map(m => m.created)));
  const head = '<header class="big"><h1>Notas</h1></header>';
  if (!all.length) return `${head}<div class="empty"><div class="cookie">${icon('notes')}</div><h2>Aún no hay notas</h2><p>${PC ? 'Selecciona un texto mientras lees para subrayarlo o escribir una nota.' : 'Mantén presionada una palabra mientras lees para subrayar, escribir una nota o buscarla en el diccionario.'}</p></div>`;
  const chips = [['all', 'Todo'], ['hl', 'Subrayados'], ['note', 'Con nota'], ['mark', 'Marcadores']];
  return head + `<nav class="chips">${chips.map(([k, t]) => `<button class="chip${noteFilter === k ? ' on' : ''}" data-act="notef" data-k="${k}" aria-pressed="${noteFilter === k}">${noteFilter === k ? icon('check') : ''}${t}</button>`).join('')}</nav>` +
    (ids.length ? ids.map(id => `<section class="group"><h2 class="gt row2"><span>${esc(db.books[id].title)}</span>${g[id].some(m => m.kind) ? `<button class="ib" data-act="sharenotes" data-id="${id}" aria-label="${PC ? 'Exportar' : 'Compartir'} las notas de este libro" title="${PC ? 'Exportar' : 'Compartir'} las notas de este libro">${icon(PC ? 'save' : 'share')}</button>` : ''}</h2><div class="set">${markRows(g[id])}</div></section>`).join('') : '<p class="none">No hay nada de este tipo.</p>');
}
function markRows(l) {
  return l.sort((a, b) => a.progress - b.progress).map(m => `<div class="it${m.kind ? ' q' : ''}" data-act="gomark" data-id="${m.id}" role="button" tabindex="0"${m.kind ? ` style="--q:${HL[m.color][0]}"` : ''}>${m.kind ? '' : icon('bookmark')}
    <div>${m.kind ? `<p class="quote">${esc(m.snippet)}</p>${m.note ? `<p class="nt">${esc(m.note)}</p>` : ''}` : `<b>${esc(m.section || m.label)}</b>${m.snippet ? `<p>${esc(m.snippet)}</p>` : ''}`}<p class="dim">${m.kind && m.section ? esc(m.section) + ' · ' : ''}${m.pos.page ? 'Página ' + m.pos.page + ' · ' : ''}${pct(m.progress)} · ${fmtDate(m.created)}</p></div>
    <button class="ib" data-act="delmark" data-id="${m.id}" aria-label="Quitar">${icon('del')}</button></div>`).join('');
}
function shareNotes(id) {
  const b = db.books[id], l = Object.values(db.marks).filter(m => m.book === id && m.kind).sort((x, y) => x.progress - y.progress);
  let sec = null, body = '';
  for (const m of l) {
    if (m.section && m.section !== sec) { sec = m.section; body += `\n## ${sec}\n`; }
    body += `\n> ${m.snippet}\n${m.note ? `\n${m.note}\n` : ''}`;
  }
  call('share', { subject: b.title, text: `# ${b.title}\n${b.author ? b.author + '\n' : ''}${body}` });
}

// ---------------------------------------------------------------- estadísticas
// Estima lo que falta según el ritmo real en ese libro; calla si todavía hay pocos datos.
const secsLeft = (b, p = b.progress) => (b.time > 90 && b.gain > 0.01 && p < 1 ? b.time * (1 - p) / b.gain : 0);
const left = (b, p) => { const s = secsLeft(b, p); return s ? `faltan ~${dur(s)} · ` : ''; };
function statsHtml() {
  const all = Object.values(db.days), t = stats.day(), goal = S.goal * 60, k = Math.min(1, t.s / goal), l = stats.series(range), i = bar < 0 ? l.length - 1 : bar, st = stats.streak();
  const total = all.reduce((a, d) => a + d.s, 0), days = all.filter(d => d.s > 0).length, done = books().filter(b => b.finished).length, pages = all.reduce((a, d) => a + d.p, 0);
  const bl = books().filter(b => b.time >= 60).sort((a, b) => b.time - a.time).slice(0, 12), sum = l.reduce((a, x) => a + x.s, 0);
  const tiles = [[total ? dur(total) : '0 min', 'Tiempo total'], [days ? dur(total / days) : '0 min', 'Promedio por día leído'], [pages.toLocaleString('es-MX'), 'Páginas pasadas'], [done, done === 1 ? 'Libro terminado' : 'Libros terminados'], [stats.best(), 'Mejor racha, en días'], [Object.values(db.marks).filter(m => m.kind).length, 'Subrayados']];
  return `<header class="big"><h1>Lectura</h1></header>
  <section class="today"><div class="ring" style="--k:${k}"><div>${icon(k >= 1 ? 'check' : 'book')}</div></div><div><small>Hoy</small><h2>${t.s ? dur(t.s) : '0 min'}</h2><p>${k >= 1 ? 'Cumpliste tu meta de' : 'Meta de'} ${S.goal} min</p></div>
    <div class="fire${st ? ' on' : ''}">${icon('fire')}<b>${st}</b><small>${st === 1 ? 'día' : 'días'}</small></div></section>
  <section class="group"><div class="set"><div class="it col"><div class="seg" role="group">${[['week', '7 días'], ['month', '30 días'], ['year', '12 meses']].map(([o, n]) => `<button class="${o === range ? 'on' : ''}" data-act="range" data-k="${o}" aria-pressed="${o === range}"><span>${n}</span></button>`).join('')}</div>
    <div class="sum"><div><b>${l[i].s ? dur(l[i].s) : 'Sin lectura'}</b><small>${esc(l[i].name)}</small></div><div><b>${sum ? dur(sum) : '0 min'}</b><small>En total</small></div></div><div>${chart(l, i, range === 'year' ? 0 : goal)}</div></div>
    <div class="it"><div><b>Meta diaria</b><p>Minutos de lectura al día</p></div>${stepper('goal', S.goal, 'Bajar la meta', 'Subir la meta')}</div></div></section>
  <section class="group tiles">${tiles.map(([v, n]) => `<div><b>${v}</b><small>${n}</small></div>`).join('')}</section>
  ${bl.length ? `<section class="group"><h2 class="gt">Tiempo por libro</h2><div class="rows">${bl.map(b => `<div class="row" data-act="detail" data-id="${b.id}" role="button" tabindex="0">${cover(b)}<div><h3>${esc(b.title)}</h3><p>${dur(b.time)}${b.finished ? ' · Terminado' : secsLeft(b) ? ` · faltan ~${dur(secsLeft(b))}` : ` · ${pct(b.progress)}`}</p></div></div>`).join('')}</div></section>` : `<p class="none">Tu tiempo se cuenta solo mientras lees${PC ? '' : ' o escuchas'}. Nada sale de ${HERE}.</p>`}`;
}
function tick() {
  if (!R || !R.opened) return;
  const now = Date.now(), dt = Math.min(90, (now - R.tick) / 1000); R.tick = now;
  // Se detiene el conteo a los 3 minutos sin pasar página ni tocar la pantalla.
  const vis = R.vis !== false && !document.hidden, active = vis && now - R.act < 180000;
  const on = (R.voice && R.voice.playing) || active; R.vis = !document.hidden;
  if (!on || dt <= 0) return;
  const b = db.books[R.id]; b.time = (b.time || 0) + dt; stats.add(R.id, dt, R.pages); R.pages = 0;
  R.secs = (R.secs || 0) + dt; if (R.secs >= 60 && !R.counted) { R.counted = true; set({ sessions: (S.sessions || 0) + 1 }); }
  R.unsaved = (R.unsaved || 0) + dt; if (R.unsaved > 45) { R.unsaved = 0; patchBook(R.id, { time: b.time }); }
  if (S.rest && active && !R.restShown) {
    R.restSecs = (R.restSecs || 0) + dt;
    if (R.restSecs >= REST_SECS) showRest();
  }
}

// ---------------------------------------------------------------- voz
const vlang = () => { const l = (R && R.view && R.view.lang && R.view.lang()) || 'es'; return /^es$/i.test(l) || !/^[a-z]{2,3}(-|$)/i.test(l) ? 'es-MX' : l; };
let voiceList = null;
const vopt = () => { const l = vlang(), b = db.books[R.id]; return { lang: l, rate: S.rate, voice: S.voices[l.slice(0, 2)] || '', title: b.title, author: b.author }; };
const revoice = () => { if (R && R.voice && R.voice.playing) R.voice.play(); };
async function listen(c) {
  const r = R;
  if (r.voice && c == null) { chrome(false); return; }
  if (r.voice) r.voice.stop();
  chrome(false);
  const v = r.voice = new Speaker(r.view, vopt, {
    change: () => { if (R !== r) return; const end = r.voice && r.voice.over; if (end) { r.voice = null; r.timer = 0; } float(); tick(); if (end && reflow(db.books[r.id])) r.view.restyle(); },
    end: () => toast(v.spoke ? 'Fin del libro' : 'No hay texto que leer desde aquí'),
    spoke: () => { v.spoke = true; }, timeUp: () => toast('Se acabó el tiempo: lectura en pausa'), error: voiceError });
  float(); if (reflow(db.books[r.id])) r.view.restyle();
  voiceList = null; call('tts', { cmd: 'voices', lang: vlang() });
  try { await v.start(c); } catch (e) { console.error('voz', e); v.stop(); voiceError('voz'); }
}
function voiceError(k) {
  if (R && R.voice) R.voice.stop();
  dialog('No se pudo leer en voz alta', `<p>${k === 'idioma' ? 'Tu teléfono no tiene descargada una voz para el idioma de este libro. Descárgala en los ajustes de voz de Android: Hojea no usa voces en línea, porque enviarían el texto del libro a internet.' : 'Tu teléfono no tiene un motor de voz disponible. Revisa los ajustes de voz de Android.'}</p>`, 'Abrir ajustes de voz', 'Ahora no').then(ok => ok && call('tts', { cmd: 'settings' }));
}
function onVoice(d) {
  if (d.voices) { voiceList = d.voices; refreshVoice(); return; }
  if (d.err) { voiceError(d.err); return; }
  if (R && R.voice) R.voice.event(d);
}
function voiceRows() {
  return `<div class="it"><div><b>Velocidad</b></div>${stepper('rate', S.rate.toFixed(1) + '×', 'Más lento', 'Más rápido')}</div>
    <div class="it" data-act="voiceset" role="button" tabindex="0">${icon('voice')}<div><b>Voces del teléfono</b><p>Descarga o cambia voces en los ajustes de Android. Hojea solo usa las que funcionan sin internet.</p></div>${icon('open')}</div>`;
}
function voiceHtml() {
  const cur = S.voices[vlang().slice(0, 2)], t = String(R.timer || 0), known = voiceList && voiceList.some(x => x.name === cur);
  return `<h2>Lectura en voz alta</h2><div class="set">${voiceRows()}${voiceList && voiceList.length > 1 ? `<div class="it col"><b>Voz</b><div class="fonts">${voiceList.map((v, i) => { const on = known ? v.name === cur : !i; return `<button class="chip${on ? ' on' : ''}" data-act="vvoice" data-k="${esc(v.name)}" aria-pressed="${on}">${esc(v.place || 'Voz')} ${i + 1}</button>`; }).join('')}</div></div>` : ''}
    <div class="it col"><b>Detener en</b><div class="fonts">${[['0', 'Nunca'], ['15', '15 min'], ['30', '30 min'], ['60', '1 hora'], ['end', 'Fin del capítulo']].filter(x => x[0] !== 'end' || reflow(db.books[R.id])).map(([k, n]) => `<button class="chip${t === k ? ' on' : ''}" data-act="vtimer" data-k="${k}" aria-pressed="${t === k}">${n}</button>`).join('')}</div></div></div>`;
}
function refreshVoice() { const l = layers[layers.length - 1]; if (l && l.voice && R) $('.body', l).innerHTML = voiceHtml(); }

// ---------------------------------------------------------------- selección, notas y diccionario
function float() { // barra inferior: acciones sobre la selección o controles de voz
  if (!R) return; const f = $('.float', R.root); let h = '';
  if (R.sel) h = `<div class="cols">${Object.entries(HL).map(([k, [c, n]]) => `<button class="swt" style="--q:${c}" data-act="hl" data-k="${k}" aria-label="Subrayar en ${n.toLowerCase()}"></button>`).join('')}</div>
    <div class="acts2">${[['hlnote', 'note', 'Nota'], ['dict', 'dict', 'Diccionario'], ['listenhere', 'headphones', 'Escuchar'], ['copy', 'copy', 'Copiar']].filter(x => x[0] !== 'listenhere' || (!PC && reflow(db.books[R.id]))).map(([a, i, t]) => `<button data-act="${a}">${icon(i)}<span>${t}</span></button>`).join('')}</div>`;
  else if (R.voice) h = `<div class="vc">${btn('vopts', 'timer', 'Velocidad, voz y temporizador')}${btn('vprev', 'prev', 'Frase anterior')}<button class="big2" data-act="vtoggle" aria-label="${R.voice.playing ? 'Pausar' : 'Seguir'}">${icon(R.voice.playing ? 'pause' : 'play')}</button>${btn('vnext', 'next', 'Frase siguiente')}${btn('vstop', 'close', 'Terminar lectura en voz alta')}</div>`;
  f.hidden = !h; if (h !== R.floatHtml) { f.innerHTML = h; R.floatHtml = h; }
  R.root.classList.toggle('floating', !!h); placeToast(); f.classList.toggle('up', !!(R.sel && R.sel.low));
}
function addHighlight(color) {
  const s = R.sel; if (!s) return null;
  const m = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kind: 'hl', book: R.id, color, pos: s.pos, snippet: s.text.slice(0, 4000), section: R.view.section(), label: R.view.label(), progress: s.progress, created: Date.now() };
  if (s.areas) m.areas = s.areas;
  db.marks[m.id] = m; call('putMark', m); if (S.hl !== color) set({ hl: color });
  R.view.paintMarks(); R.view.clearSelection(); return m;
}
async function editNote(id) {
  const m = db.marks[id], f = await dialog('Nota', `<p class="cut">${esc(m.snippet)}</p><textarea class="field" name="note" rows="4" aria-label="Tu nota" placeholder="Escribe tu nota">${esc(m.note || '')}</textarea>`, 'Guardar');
  if (!f) return;
  m.note = f.note.trim(); call('putMark', m); if (!R) render(true); toast(m.note ? 'Nota guardada' : 'Queda solo el subrayado');
}
function markSheet(id) {
  const m = db.marks[id]; chrome(false);
  sheet(`<div class="hq" style="--q:${HL[m.color][0]}"><p>${esc(m.snippet)}</p></div>${m.note ? `<p class="nt pad">${esc(m.note)}</p>` : ''}
    <div class="cols pad">${Object.entries(HL).map(([k, [c, n]]) => `<button class="swt${m.color === k ? ' on' : ''}" style="--q:${c}" data-act="hlcolor" data-id="${id}" data-k="${k}" aria-label="${n}" aria-pressed="${m.color === k}">${m.color === k ? icon('check') : ''}</button>`).join('')}</div>
    <div class="set">${[['editnote', 'note', m.note ? 'Editar nota' : 'Agregar nota'], ['copy', 'copy', 'Copiar'], ['sharesel', 'share', 'Compartir']].filter(x => !PC || x[0] !== 'sharesel').map(([a, i, t]) => `<div class="it" data-act="${a}" data-id="${id}" role="button" tabindex="0">${icon(i)}<div><b>${t}</b></div></div>`).join('')}
    <div class="it err" data-act="hldel" data-id="${id}" role="button" tabindex="0">${icon('del')}<div><b>Quitar subrayado</b></div></div></div>`);
}
async function define(text) {
  const words = text.match(/[\p{L}\p{M}'’-]+/gu) || [], r = R;
  const d = words.length && words.length <= 4 ? await lookup(text, vlang()) : { html: '' };
  if (R !== r) return;
  if (words.length > 1 && !d.html) { sheet(`<h2>¿Qué palabra buscas?</h2><div class="fonts">${Array.from(new Set(words.map(x => x.toLowerCase()))).filter(x => x.length > 2).slice(0, 40).map(x => `<button class="chip" data-act="word" data-w="${esc(x)}">${esc(x)}</button>`).join('')}</div>`, 'look'); return; }
  const w = words.join(' ') || text.slice(0, 60);
  sheet(`<h2 class="dw">${esc(w)}</h2><div class="dict">${d.html || '<p class="none">Esta palabra no está en los diccionarios sin conexión.</p>'}</div>
    <div class="set">${PC ? '' : `<div class="it" data-act="otherdict" data-w="${esc(w)}" role="button" tabindex="0">${icon('dict')}<div><b>Buscar en otra app</b><p>Diccionarios o traductores que tengas instalados</p></div></div>`}
    <div class="it" data-act="wikt" data-w="${esc(w.toLowerCase())}" role="button" tabindex="0">${icon('web')}<div><b>Definición en Wikcionario</b><p>Se abre en tu navegador</p></div></div></div>`);
}

const sw = (k, on) => `<span class="sw" role="switch" aria-checked="${!!on}"><i>${on ? icon('check') : ''}</i></span>`;
const seg = (k, opts, v) => `<div class="seg" role="group">${opts.map(([o, t, ic]) => `<button class="${o === v ? 'on' : ''}" data-act="set" data-k="${k}" data-v="${o}" aria-pressed="${o === v}">${ic ? icon(ic) : ''}<span>${t}</span></button>`).join('')}</div>`;
function settingsHtml() {
  const pals = (env.palette ? [['system', 'Fondo de pantalla']] : []).concat(SEEDS);
  const curPal = S.palette === 'system' && !env.palette ? SEEDS[0][0] : S.palette;
  return `<header class="big"><h1>Ajustes</h1></header>
  <section class="group"><button class="kofi" data-act="kofi"><span class="cup">${icon('coffee')}</span><span><b>Invítame un café</b><small>Hojea es gratis y sin anuncios. Si te sirve, puedes apoyar en Ko-fi.</small></span>${icon('open')}</button></section>
  <section class="group"><h2 class="gt">Apariencia</h2><div class="set">
    <div class="it col"><b>Tema de la app</b>${seg('mode', [['auto', 'Sistema', 'auto'], ['light', 'Claro', 'sun'], ['dark', 'Oscuro', 'moon']], S.mode)}</div>
    <div class="it" data-act="toggle" data-k="black" role="button" tabindex="0">${icon('contrast')}<div><b>Negro puro</b><p>Fondo negro real en modo oscuro, para pantallas OLED</p></div>${sw('black', S.black)}</div>
    <div class="it col"><b>Color</b><div class="pals">${pals.map(([v, n]) => { const c = scheme(v === 'system' ? env.palette : v, isDark(), false);
      return `<button class="pal${v === curPal ? ' on' : ''}" data-act="set" data-k="palette" data-v="${v}" aria-pressed="${v === curPal}"><i style="background:conic-gradient(${c.primary} 50%,${c['tertiary-container']} 0 75%,${c['secondary-container']} 0)">${v === curPal ? `<u>${icon('check')}</u>` : ''}</i>${n}</button>`; }).join('')}</div></div>
  </div></section>
  <section class="group"><h2 class="gt">Lectura</h2><div class="set">${readingRows()}
    <div class="it" data-act="toggle" data-k="rest" role="button" tabindex="0">${icon('eye')}<div><b>Recordatorio de descanso</b><p>Cada 20 minutos de lectura continua</p></div>${sw('rest', S.rest)}</div>${PC ? '' : `
    <div class="it" data-act="toggle" data-k="awake" role="button" tabindex="0">${icon('awake')}<div><b>Mantener pantalla encendida</b><p>Solo mientras tienes un libro abierto</p></div>${sw('awake', S.awake)}</div>`}</div></section>
  ${PC ? '' : `<section class="group"><h2 class="gt">Voz</h2><div class="set">${voiceRows()}</div></section>`}
  <section class="group"><h2 class="gt">Acerca de</h2><div class="set">
    <div class="it">${icon('shield')}<div><b>Privacidad</b><p>${PC ? `Hojea no se conecta a internet. Tus libros, notas y estadísticas solo existen en esta computadora, en ${esc(env.dir)}` : 'Hojea no pide permiso de internet. Tus libros, notas y estadísticas solo existen en este teléfono; si desinstalas la app, se borran.'}</p></div></div>
    <div class="it">${icon('book')}<div><b>Hojea ${esc(env.version || '')}</b><p class="long">Usa ${PC ? 'Tauri' : 'PDF.js'}, foliate-js, fflate, Material Color Utilities, Material Symbols y las tipografías Literata, Google Sans Flex y Atkinson Hyperlegible. Diccionarios: FreeDict, Wikcionario (CC BY-SA 4.0), sinónimos de RLA-ES y WordNet.</p></div></div></div></section>`;
}
const stepper = (k, v, dn, up) => `<div class="stp"><button class="ib tonal" data-act="step" data-k="${k}" data-d="-1" aria-label="${dn}">${icon('minus')}</button><output>${v}</output><button class="ib tonal" data-act="step" data-k="${k}" data-d="1" aria-label="${up}">${icon('add')}</button></div>`;
function themeDots() {
  return `<div class="dots">${[['auto', 'Automático'], ['light', 'Claro'], ['sepia', 'Sepia'], ['dark', 'Noche'], ['black', 'Negro']].map(([k, n]) => {
    const c = k === 'auto' ? null : RT[k];
    return `<button class="${S.reader === k ? 'on' : ''}" data-act="set" data-k="reader" data-v="${k}" aria-pressed="${S.reader === k}"><i style="${c ? `background:${c.bg};color:${c.fg}` : 'background:linear-gradient(135deg,#fdfcf9 50%,#17181c 0);color:#888'}">${c ? 'Aa' : ''}</i>${n}</button>`; }).join('')}</div>`;
}
const warmColor = w => { const t = clamp(+w || 0, 0, 100) / 100; return `rgb(255,${Math.round(255 - 60 * t)},${Math.round(255 - 140 * t)})`; };
const warmLabel = w => { const v = clamp(Math.round(+w || 0), 0, 100); return !v ? 'Apagado' : v <= 30 ? `Suave (${v} %)` : v <= 70 ? `Medio (${v} %)` : `Fuerte (${v} %)`; };
function warmthRow(preview) {
  const v = clamp(Math.round(+S.warmth || 0), 0, 100), c = readerColors();
  const ff = S.font === 'literata' ? ';font-family:HjL,serif' : S.font === 'atkinson' ? ';font-family:HjA,sans-serif' : '';
  return `<div class="it col"><div class="whead"><b>Filtro cálido</b><output class="wval">${warmLabel(v)}</output></div>
    <input class="wrange" type="range" min="0" max="100" step="5" value="${v}" aria-label="Intensidad del filtro cálido" aria-valuetext="${warmLabel(v)}">
    <div class="wscale"><span>Apagado</span><span>Fuerte</span></div>${preview ? `
    <div class="wprev" style="background:${c.bg};color:${c.fg}${ff}"><span>Así se verá la página mientras lees de noche.</span><i class="wov"${v ? ` style="background:${warmColor(v)}"` : ' hidden'}></i></div>` : ''}</div>`;
}
function readingRows() {
  return `<div class="it col"><b>Color de la página</b>${themeDots()}</div>
  ${warmthRow(!R)}
  <div class="it"><div><b>Tamaño de letra</b></div>${stepper('size', S.size, 'Letra más chica', 'Letra más grande')}</div>
  <div class="it col"><b>Tipografía</b><div class="fonts">${[['literata', 'Literata'], ['sans', 'Sans'], ['atkinson', 'Atkinson'], ['original', 'La del libro']].map(([k, n]) => `<button class="chip f-${k}${S.font === k ? ' on' : ''}" data-act="set" data-k="font" data-v="${k}" aria-pressed="${S.font === k}">${n}</button>`).join('')}</div></div>
  <div class="it"><div><b>Interlineado</b></div>${stepper('lh', S.lh.toFixed(1), 'Menos espacio', 'Más espacio')}</div>
  <div class="it"><div><b>Márgenes</b></div>${stepper('margin', S.margin, 'Márgenes más angostos', 'Márgenes más anchos')}</div>
  <div class="it" data-act="toggle" data-k="justify" role="button" tabindex="0"><div><b>Justificar texto</b></div>${sw('justify', S.justify)}</div>`;
}

const TABS = [['library', 'Biblioteca', 'library'], ['marks', 'Notas', 'notes'], ['stats', 'Lectura', 'stats'], ['settings', 'Ajustes', 'settings']];
function render(keep) {
  const m = $('#main'), y = m.scrollTop;
  m.innerHTML = tab === 'library' ? libraryHtml() : tab === 'marks' ? marksHtml() : tab === 'stats' ? statsHtml() : settingsHtml();
  m.dataset.tab = tab;
  m.scrollTop = keep ? y : 0;
  $('#nav').innerHTML = TABS.map(([k, t, ic]) => `<button class="${tab === k ? 'on' : ''}" data-act="tab" data-k="${k}" aria-current="${tab === k ? 'page' : 'false'}"><i>${icon(tab === k ? ic : ic + 'O')}</i>${t}</button>`).join('');
  const ch = $('.chip.on', m); if (ch && tab === 'library') ch.parentNode.scrollLeft = ch.offsetLeft - ch.parentNode.offsetLeft - 60;
  $('#fab').hidden = tab !== 'library' || !books().length || query !== null;
  syncBack();
}

// ---------------------------------------------------------------- hojas, diálogos, avisos
const layers = [];
function sheet(html, cls = '') {
  const el = document.createElement('div'); el.className = 'scrim ' + cls;
  el.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div><div class="body">${html}</div></div>`;
  push(el); drag(el);
  return el;
}
function drag(el) { // se cierra al arrastrar hacia abajo desde la manija
  const s = $('.sheet', el), g = $('.grab', el); let y0 = null, dy = 0;
  g.addEventListener('touchstart', e => { y0 = e.touches[0].clientY; s.style.transition = 'none'; }, { passive: true });
  g.addEventListener('touchmove', e => { dy = Math.max(0, e.touches[0].clientY - y0); s.style.transform = `translateY(${dy}px)`; }, { passive: true });
  g.addEventListener('touchend', () => { s.style.transition = s.style.transform = ''; if (dy > 80) pop(); dy = 0; });
}
function dialog(title, body, ok, cancel = 'Cancelar') {
  return new Promise(done => {
    const el = document.createElement('div'); el.className = 'scrim dlg';
    el.innerHTML = `<form class="dialog" role="alertdialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2>${body}<div class="acts">${cancel ? `<button type="button" class="txt" data-x>${cancel}</button>` : ''}<button class="txt">${ok}</button></div></form>`;
    push(el);
    let r = null;
    $('form', el).addEventListener('submit', e => { e.preventDefault(); r = Object.fromEntries(new FormData(e.target)); pop(el); });
    const x = $('[data-x]', el); if (x) x.addEventListener('click', () => pop(el));
    el.closed = () => done(r);
    const f = $('input,textarea', el); if (f) f.focus();
  });
}
function push(el) { layers.push(el); document.body.classList.add('layered'); tint(el); document.body.appendChild(el); el.addEventListener('click', e => { if (e.target === el) pop(el); }); requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in'))); bars(); }
// Sobre un libro abierto, los paneles siguen el color de la página y no el de la app.
function tint(el) { if (R) { const c = readerColors(); el.style.cssText = cssVars(scheme(source(), c.dark, false)) + `;color:var(--on-surface);color-scheme:${c.dark ? 'dark' : 'light'}`; } }
function pop(el = layers[layers.length - 1]) {
  const i = layers.indexOf(el); if (i < 0) return false;
  layers.splice(i, 1); document.body.classList.toggle('layered', layers.length > 0); el.classList.remove('in'); el.style.pointerEvents = 'none'; setTimeout(() => el.remove(), 260); bars();
  if (el.closed) el.closed();
  return true;
}
const popAll = () => { while (layers.length) pop(); };
let toastT;
function toast(text, action, fn) {
  const t = $('#toast'); clearTimeout(toastT);
  placeToast();
  t.innerHTML = `<span>${esc(text)}</span>${action ? `<button>${action}</button>` : ''}`;
  if (action) $('button', t).onclick = () => { t.className = ''; fn(); };
  t.className = 'in'; toastT = setTimeout(() => { t.className = ''; }, action ? 5000 : 3200);
}

function detail(id) {
  const b = db.books[id]; if (!b) return;
  const el = sheet(`<div class="dh" style="${bookVars(b)}">${cover(b)}<div><h2>${esc(b.title)}</h2><p>${esc(b.author || 'Autor desconocido')}</p>
    <p class="dim">${kind(b)} · ${fmtSize(b.size)}${b.time >= 60 ? ` · ${dur(b.time)} leídos` : ''}</p><div class="pr">${wave(b.finished ? 1 : b.progress)}<span>${pct(b.finished ? 1 : b.progress)}</span></div></div></div>
    <button class="btn wide" data-act="open" data-id="${id}">${icon('book')}${b.opened && !b.finished ? 'Seguir leyendo' : 'Leer'}</button>
    <div class="set"><div class="it" data-act="finish" data-id="${id}" role="button" tabindex="0">${icon('done')}<div><b>${b.finished ? 'Marcar como no terminado' : 'Marcar como terminado'}</b></div></div>
    ${PC ? '' : `<div class="it" data-act="shareread" data-id="${id}" role="button" tabindex="0">${icon('share')}<div><b>Compartir mi lectura</b></div></div>`}
    <div class="it" data-act="restart" data-id="${id}" role="button" tabindex="0">${icon('restart')}<div><b>Empezar desde cero</b></div></div>
    <div class="it" data-act="rename" data-id="${id}" role="button" tabindex="0">${icon('edit')}<div><b>Editar título y autor</b></div></div>
    <div class="it" data-act="cover" data-id="${id}" role="button" tabindex="0">${icon('image')}<div><b>Cambiar portada</b></div></div>
    <div class="it err" data-act="delete" data-id="${id}" role="button" tabindex="0">${icon('del')}<div><b>Quitar de la biblioteca</b></div></div></div>`);
  return el;
}

// Elegir tarjeta: las vistas previas son las mismas imágenes que se van a enviar.
let share = null;
function shareReading(id) {
  const b = db.books[id];
  const quotes = Object.values(db.marks).filter(m => m.book === id && m.kind && (m.snippet || '').trim()).sort((x, y) => y.created - x.created).map(m => m.snippet);
  pop();
  const rc = readerColors(), c = scheme(b.color || source(), rc.dark, false);
  const st = share = { quotes, k: 0, pick: 'cover', cards: {}, data: { title: b.title, author: b.author || '', p: b.finished ? 1 : b.progress || 0, cover: b.cover ? `/covers/${b.id}.jpg?${b.cover}` : '' },
    colors: { bg: rc.bg, fg: rc.fg, accent: c.primary, soft: c['primary-container'], onSoft: c['on-primary-container'] } };
  const tpl = (k, name, off) => `<button class="tpl${k === 'cover' ? ' on' : ''}" data-act="sharepick" data-k="${k}" aria-pressed="${k === 'cover'}"${off ? ' disabled' : ''}><span class="pv" data-pv="${k}"></span><b>${name}</b></button>`;
  st.el = sheet(`<h2>Compartir mi lectura</h2><div class="tpls">${tpl('cover', 'Portada')}${tpl('quote', 'Cita', !quotes.length)}</div>
    ${!quotes.length ? '<p class="dim pad">Resalta una frase para usar esta tarjeta</p>' : ''}
    ${quotes.length > 1 ? `<div class="qnav">${btn('qprev', 'back', 'Cita anterior', 'tonal')}<output></output>${btn('qnext', 'back', 'Cita siguiente', 'tonal flip')}</div>` : ''}
    <button class="btn wide" data-act="sharesend">Compartir</button>`, 'share');
  const pv = $('[data-pv=quote]', st.el);
  let x0 = null; // deslizar sobre la cita cambia de frase
  pv.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  pv.addEventListener('touchend', e => { const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) stepQuote(dx < 0 ? 1 : -1); });
  drawShare('cover'); if (quotes.length) drawShare('quote');
}
function drawShare(k) {
  const st = share, q = st.quotes[st.k];
  const card = st.cards[k] = k === 'cover' ? coverCard(st.data, st.colors) : quoteCard(st.data, q, st.colors);
  if (k === 'quote' && st.quotes.length > 1) $('.qnav output', st.el).textContent = `${st.k + 1} de ${st.quotes.length}`;
  card.then(cv => { if (st.cards[k] === card) $(`[data-pv=${k}]`, st.el).replaceChildren(cv); }).catch(e => console.error('compartir', e));
}
function pickShare(k) {
  share.pick = k;
  share.el.querySelectorAll('.tpl').forEach(t => { const on = t.dataset.k === k; t.classList.toggle('on', on); t.setAttribute('aria-pressed', on); });
}
function stepQuote(d) { const n = share.quotes.length; if (n < 2) return; share.k = (share.k + d + n) % n; pickShare('quote'); drawShare('quote'); }
async function sendShare() {
  const st = share;
  try { const cv = await st.cards[st.pick]; call('shareImage', { data: cv.toDataURL('image/png').split(',')[1] }); if (layers[layers.length - 1] === st.el) pop(); }
  catch (e) { console.error('compartir', e); toast('No se pudo crear la imagen'); }
}

// ---------------------------------------------------------------- lector
async function openBook(id, pos) {
  const b = db.books[id]; if (!b || R) return;
  if (!b.ready) { toast('Este libro se está preparando'); return; }
  popAll();
  if (b.broken) { dialog('No se pudo abrir', `<p>${ERR[b.broken]}</p>`, 'Entendido', ''); return; }
  const root = document.createElement('div'); root.id = 'reader';
  root.innerHTML = `<div class="stage"></div><div class="foot"><span></span><span></span></div><div class="warmth" hidden></div><div class="loading"><div class="cookie spin"></div></div>
    <div class="top">${btn('closebook', 'back', 'Volver a la biblioteca')}<div class="tt"><b>${esc(b.title)}</b><small></small></div>${b.type === 'cbz' ? '' : btn('search', 'search', 'Buscar en el libro')}${PC ? btn('full', 'full', 'Pantalla completa (F11)') : btn('lock', 'lockOpen', 'Bloquear la página')}${btn('mark', 'bookmarkO', 'Agregar marcador')}</div>
    <div class="size-hud" role="status" aria-live="polite"></div>
    <div class="rest" role="status" aria-live="polite" hidden>${icon('eye')}<p>Descansa la vista: mira algo lejos por 20 segundos.</p><button class="ib" data-act="restclose" aria-label="Cerrar recordatorio">${icon('close')}</button></div>
    <button class="return" data-act="return" hidden>${icon('undo')}Regresar a donde estabas</button>
    <div class="bot"><div class="pl"><span></span><span></span></div><label class="sl">${wave(0, true)}<input type="range" min="0" max="1000" value="0" aria-label="Avance del libro"></label>
      ${reflow(b) ? `<div class="qsize" role="group" aria-label="Tamaño de letra"><button class="qbtn" data-act="qsize" data-d="-1" aria-label="Letra más chica">A−</button><button class="qbtn" data-act="qsize" data-d="1" aria-label="Letra más grande">A+</button></div>` : ''}
      <div class="tools">${tool('toc', 'toc', 'Índice y marcadores', 'Índice')}${reflow(b) ? '' : tool('zoomout', 'zoomout', 'Alejar', 'Alejar') + tool('zoomin', 'zoomin', 'Acercar', 'Acercar')}${PC || b.type === 'cbz' ? '' : tool('listen', 'headphones', 'Leer en voz alta', 'Escuchar')}${tool('night', 'moon', 'Modo noche', 'Noche')}${tool('look', reflow(b) ? 'text' : 'palette', reflow(b) ? 'Texto y apariencia' : 'Color de la página', reflow(b) ? 'Texto' : 'Color')}</div></div>
    <div class="lock" data-act="locked" hidden><button class="ib tonal" data-act="unlock" aria-label="Desbloquear la página" title="Desbloquear la página">${icon('lock')}</button></div>
    <div class="float" hidden></div>`;
  document.body.appendChild(root);
  requestAnimationFrame(() => root.classList.add('in'));
  const r = R = { id, root, chrome: false, first: true, view: null, restSecs: 0, restShown: false };
  paint();
  const stage = $('.stage', root);
  const hooks = {
    style: () => { const c = readerColors(), i = env.insets, dark = c.dark;
      return { bg: c.bg, fg: c.fg, night: dark, recolor: c.key !== 'light', link: dark ? '#a9c0ff' : '#3a5bb8', font: S.font, size: S.size, lh: S.lh, margin: S.margin, justify: S.justify,
        left: i.l, right: i.r, top: reflow(b) ? Math.max(i.t, 20) + 16 : i.t + 4, bottom: reflow(b) ? (r.voice ? i.b + 108 : 46) : 40 }; }, // con voz, el texto deja libre su barra
    marks: () => Object.values(db.marks).filter(m => m.book === id), color: k => (HL[k] || HL.y)[0], voice: () => (readerColors().dark ? '#7f9cf0' : '#7ea0ff'),
    select: x => { if (R === r) { r.sel = x; if (x) { r.act = Date.now(); if (r.chrome) chrome(false); } float(); } }, highlight: m => { if (R === r) markSheet(m); }, word: w => { if (R === r) define(w); },
    move: quiet => { if (R === r) moved(quiet); }, tap: z => { if (R !== r) return; r.act = Date.now(); if (z === 0 || (r.chrome && !PC)) chrome(!r.chrome); else r.view.turn(z); },
    end: () => { chrome(true); }, external: u => confirmLink(u), jumped: p => { r.ret = p; $('.return', root).hidden = false; clearTimeout(r.retT); r.retT = setTimeout(() => { $('.return', root).hidden = true; }, 9000); }, key: onKey,
    password: async (send, wrong, cancel) => {
      const f = await dialog('PDF protegido', `<p>${wrong ? 'Esa contraseña no es correcta. Inténtalo de nuevo.' : 'Escribe la contraseña del documento. Hojea no la guarda.'}</p><input class="field" name="pw" type="password" autocomplete="off" aria-label="Contraseña">`, 'Abrir');
      if (f) send(f.pw); else { r.cancelled = true; cancel(); }
    } };
  r.act = r.tick = Date.now(); r.pages = 0;
  r.view = new (b.type === 'pdf' ? PdfView : b.type === 'cbz' ? ComicView : EpubView)(stage, b, hooks);
  try {
    await r.view.open(pos || b.pos);
    if (R !== r) return;
    $('.loading', root).remove();
    patchBook(id, { opened: Date.now() });
    r.opened = true; save();
    if (!db.settings.hinted) { chrome(true); set({ hinted: true }); if (PC) toast('Pasa de página con las flechas, la rueda o un clic en los márgenes. Doble clic en una palabra abre el diccionario.'); }
  } catch (e) {
    if (R !== r) return;
    console.error('abrir', e);
    closeBook();
    if (r.cancelled) return;
    dialog('No se pudo abrir', `<p>${ERR[e.message] || ERR.error}</p>`, 'Entendido', '');
  }
}
function confirmLink(u) {
  dialog('¿Abrir enlace?', `<p class="brk">${esc(u)}</p><p>Se abrirá fuera de Hojea.</p>`, 'Abrir').then(ok => ok && call('openUrl', { url: u }));
}
function paintWarmth() {
  if (!R) return;
  const w = $('.warmth', R.root); if (!w) return;
  const v = clamp(+S.warmth || 0, 0, 100);
  w.hidden = !v;
  if (v) w.style.backgroundColor = warmColor(v);
}
function showSizeHud() {
  if (!R) return;
  const h = $('.size-hud', R.root); if (!h) return;
  h.textContent = String(S.size);
  h.classList.add('in');
  clearTimeout(R.hudT);
  R.hudT = setTimeout(() => h.classList.remove('in'), 1200);
}
function showRest() {
  if (!R || R.restShown) return;
  R.restShown = true;
  const el = $('.rest', R.root); if (!el) return;
  el.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
}
function paint() {
  if (!R) return;
  const c = readerColors();
  R.root.style.cssText = `--rbg:${c.bg};--rfg:${c.fg};` + cssVars(scheme(source(), c.dark, false));
  const n = $('[data-act=night]', R.root); n.innerHTML = icon(c.dark ? 'sun' : 'moon') + `<span>${c.dark ? 'Día' : 'Noche'}</span>`; n.setAttribute('aria-label', c.dark ? 'Modo día' : 'Modo noche');
  const dn = $('[data-act=qsize][data-d="-1"]', R.root), up = $('[data-act=qsize][data-d="1"]', R.root);
  if (dn) dn.disabled = S.size <= LIM.size[0];
  if (up) up.disabled = S.size >= LIM.size[1];
  paintWarmth();
  bars();
}
function chrome(on) { R.chrome = on; R.root.classList.toggle('chrome', on); if (on) moved(true); bars(); }
function moved(quiet) {
  const v = R.view, q = s => $(s, R.root); if (!v || (!v.doc)) return;
  const p = v.progress();
  if (!quiet) { const k = v.i !== undefined ? v.i + '.' + v.page : v.page(); if (R.key !== undefined && k !== R.key) { R.pages++; if (!(R.voice && R.voice.playing)) R.act = Date.now(); } R.key = k; }
  const ch = v.tocIndex ? v.tocIndex() : -1;
  if (!quiet && !S.chapterDone && p > R.p && p - R.p < 0.05 && ((R.ch >= 0 && ch === R.ch + 1) || p >= 0.999)) set({ chapterDone: true });
  R.p = p; R.ch = ch;
  const sec = v.section();
  q('.foot').children[0].textContent = sec; q('.foot').children[1].textContent = v instanceof PdfView ? v.label().replace('Página ', '').replace(' de ', ' / ') : pct(p);
  q('.tt small').textContent = sec;
  if (!R.sliding) { q('.sl input').value = Math.round(p * 1000); q('.sl .wave').style.setProperty('--p', p); q('.pl').children[0].textContent = v.label(); q('.pl').children[1].textContent = left(db.books[R.id], p) + pct(p); }
  const m = currentMark(), mb = q('[data-act=mark]');
  if (R.marked !== !!m) { R.marked = !!m; mb.innerHTML = icon(m ? 'bookmark' : 'bookmarkO'); mb.setAttribute('aria-label', m ? 'Quitar marcador' : 'Agregar marcador'); R.root.classList.toggle('marked', !!m); }
  if (R.opened) { clearTimeout(R.saveT); R.saveT = setTimeout(save, 350); }
}
function save() {
  if (!R || !R.opened) return;
  clearTimeout(R.saveT);
  const b = db.books[R.id], p = R.view.progress(), patch = { pos: R.view.pos(), progress: p, where: R.view.section() || (R.view instanceof PdfView ? R.view.label() : ''), opened: Date.now() };
  const d = p - (b.progress || 0); if (d > 0 && d < 0.05) patch.gain = (b.gain || 0) + d; // solo cuenta lo leído de corrido
  if (p >= 0.999 && !b.finished) { patch.finished = true; patch.finishedAt = Date.now(); }
  if (p < 0.95 && b.finished) patch.finished = false;
  patchBook(R.id, patch);
}
const currentMark = () => Object.values(db.marks).find(m => m.book === R.id && !m.kind && R.view.hasMark(m));
function toggleMark() {
  const m = currentMark();
  if (m) { delMark(m.id); return; }
  const v = R.view, x = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), book: R.id, pos: v.markPos ? v.markPos() : v.pos(), section: v.section(), label: v.label(), snippet: v.snippet(), progress: v.progress(), created: Date.now() };
  db.marks[x.id] = x; call('putMark', x); moved(true); toast('Marcador agregado');
}
function delMark(id) {
  const m = db.marks[id]; if (!m) return;
  delete db.marks[id]; call('deleteMark', { id });
  const show = () => { if (R) { moved(true); R.view.paintMarks(); } else render(true); }; show();
  toast(m.kind ? 'Subrayado quitado' : 'Marcador quitado', 'Deshacer', () => { db.marks[id] = m; call('putMark', m); show(); });
}
function closeBook() {
  if (!R) return;
  tick(); if (R.voice) R.voice.stop();
  save(); clearTimeout(R.saveT); clearTimeout(R.retT); clearTimeout(R.hudT);
  patchBook(R.id, { time: db.books[R.id].time || 0 }); stats.flush();
  const r = R; R = null;
  try { r.view.destroy(); } catch (e) { console.error(e); }
  r.root.classList.remove('in', 'chrome'); setTimeout(() => r.root.remove(), 250);
  bars(); render(true);
}
function tocSheet(which = 'toc') {
  const v = R.view, cur = v.tocIndex ? v.tocIndex() : -1, ms = Object.values(db.marks).filter(m => m.book === R.id);
  const el = sheet(`<div class="seg"><button class="${which === 'toc' ? 'on' : ''}" data-act="toctab" data-k="toc"><span>Índice</span></button><button class="${which === 'marks' ? 'on' : ''}" data-act="toctab" data-k="marks"><span>Notas y marcadores</span></button></div>
    <div class="scroll">${which === 'toc' ? (v.toc.length ? v.toc.map((t, k) => `<button class="tc d${t.depth}${k === cur ? ' on' : ''}" data-act="gotoc" data-k="${k}"><span>${esc(t.label)}</span>${t.page ? `<em>${t.page}</em>` : ''}</button>`).join('') : '<p class="none">Este archivo no trae índice.</p>')
      : ms.length ? `<div class="set">${markRows(ms)}</div>` : `<p class="none">No tienes notas ni marcadores en este libro. ${PC ? 'Selecciona un texto' : 'Mantén presionada una palabra'} para subrayar.</p>`}</div>`, 'tall');
  const on = $('.tc.on', el); if (on) on.scrollIntoView({ block: 'center' });
}
const lookHtml = () => (!reflow(db.books[R.id]) ? `<h2>Color de la página</h2><div class="set"><div class="it col">${themeDots()}</div>${warmthRow(false)}</div><p class="dim pad">${db.books[R.id].type === 'cbz' ? 'En un cómic solo cambia el fondo, no los colores del dibujo.' : 'En un PDF el tamaño de letra es fijo.'} Acerca con dos dedos o con doble toque.</p>` : `<h2>Texto y apariencia</h2><div class="set">${readingRows()}</div>`);

// ---------------------------------------------------------------- buscar y bloquear
function lockPage(on) {
  R.locked = on; $('.lock', R.root).hidden = !on;
  if (on) { chrome(false); toast('Página bloqueada'); }
}
const hitsHtml = f => (f.hits.length ? `<div class="set">${f.hits.map((h, k) => `<div class="it" data-act="hit" data-k="${k}" role="button" tabindex="0"><div><p>${esc(h.before)}<mark>${esc(h.hit)}</mark>${esc(h.after)}</p><p class="dim">${esc(h.where)}</p></div></div>`).join('')}</div>` : '')
  + `<p class="none" role="status">${f.q.trim().length < 2 ? 'Escribe al menos dos letras.' : f.busy ? `Buscando… ${pct(f.done)}` : !f.hits.length ? 'Sin resultados.' : f.hits.length >= LIMIT ? `Se muestran los primeros ${LIMIT}.` : `${f.hits.length} resultado${f.hits.length > 1 ? 's' : ''}.`}</p>`;
async function runSearch(q) {
  const r = R, f = r.find = { q, hits: [], done: 0, busy: q.trim().length >= 2 };
  const alive = () => R === r && r.find === f && !!$('#fq');
  const draw = () => { if (alive()) $('#hits').innerHTML = hitsHtml(f); };
  draw(); if (!f.busy) return;
  try { await r.view.search(q, (hits, done) => { f.done = done; f.hits.push(...hits); draw(); }, alive); } catch (e) { console.warn('buscar', e && e.message); }
  f.cut = !alive(); f.busy = false; draw();
}
let findT;
function searchSheet() {
  const f = R.find || { q: '', hits: [] };
  sheet(`<input id="fq" class="field" type="search" enterkeyhint="search" autocomplete="off" aria-label="Buscar en el libro" placeholder="Buscar en el libro" value="${esc(f.q)}"><div class="scroll" id="hits">${hitsHtml(f)}</div>`, 'tall');
  if (!f.q) $('#fq').focus(); else if (f.cut) runSearch(f.q);
}

// ---------------------------------------------------------------- acciones
const LIM = { size: [12, 36, 1], lh: [1.2, 2.2, 0.1], margin: [8, 56, 4], goal: [5, 180, 5], rate: [0.5, 2.5, 0.1] };
function settingChanged(k) {
  if (k === 'rate') { revoice(); refreshVoice(); if (!R) render(true); return; }
  applyTheme();
  if (R) {
    paint(); layers.forEach(tint); if (R.view) R.view.restyle();
    const l = layers[layers.length - 1]; if (l && $('.body', l) && l.look) { const b = $('.body', l), y = b.scrollTop; b.innerHTML = lookHtml(); b.scrollTop = y; }
  } else render(true);
}
const ACT = {
  tab: d => { tab = d.k; query = null; render(); },
  files: () => { popAll(); call('pickFiles'); }, folder: () => { popAll(); call('pickFolder'); },
  add: () => sheet(`<h2>Agregar libros</h2><div class="set"><div class="it" data-act="files" role="button" tabindex="0">${icon('file')}<div><b>Elegir archivos</b><p>${PC ? 'EPUB, MOBI, AZW3 o TXT' : 'EPUB, PDF, MOBI, AZW3, FB2, TXT o CBZ'}</p></div></div>
    <div class="it" data-act="folder" role="button" tabindex="0">${icon('folder')}<div><b>Importar una carpeta</b><p>Busca todos los libros que haya dentro. Los TXT se agregan uno por uno.</p></div></div></div>`),
  filter: d => { filter = d.k; render(true); },
  find: () => { query = ''; render(); $('#q').focus(); }, unfind: () => { query = null; render(); },
  view: () => { set({ view: S.view === 'grid' ? 'list' : 'grid' }); render(true); },
  sort: () => sheet(`<h2>Ordenar por</h2><div class="set">${[['recent', 'Más recientes'], ['title', 'Título'], ['author', 'Autor'], ['added', 'Fecha en que se agregó']].map(([k, t]) => `<div class="it" data-act="sortby" data-k="${k}" role="button" tabindex="0"><div><b>${t}</b></div>${S.sort === k ? icon('check') : ''}</div>`).join('')}</div>`),
  sortby: d => { set({ sort: d.k }); pop(); render(true); },
  open: d => openBook(d.id), detail: d => detail(d.id),
  finish: d => { const b = db.books[d.id]; patchBook(d.id, b.finished ? { finished: false } : { finished: true, opened: b.opened || Date.now() }); pop(); render(true); },
  restart: d => { patchBook(d.id, { finished: false, progress: 0, opened: 0, pos: null, where: '' }); pop(); render(true); toast('Listo, empieza desde la primera página'); },
  rename: async d => { pop(); const b = db.books[d.id];
    const f = await dialog('Editar datos', `<input class="field" name="title" value="${esc(b.title)}" aria-label="Título" placeholder="Título"><input class="field" name="author" value="${esc(b.author)}" aria-label="Autor" placeholder="Autor">`, 'Guardar');
    if (f && f.title.trim()) { patchBook(d.id, { title: f.title.trim(), author: f.author.trim() }); render(true); } },
  cover: d => { if (!db.books[d.id].ready) return toast('Este libro se está preparando'); pickCover(d.id); },
  delete: async d => { pop(); const b = db.books[d.id], n = Object.values(db.marks).filter(m => m.book === d.id).length;
    if (!await dialog('¿Quitar este libro?', `<p>Se borrarán la copia de “${esc(b.title)}”, tu avance${n ? ` y ${n} nota${n > 1 ? 's' : ''} o marcador${n > 1 ? 'es' : ''}` : ''}. El archivo original ${PC ? '' : 'de tu teléfono '}no se toca.</p>`, 'Quitar')) return;
    call('deleteBook', { id: d.id }); delete db.books[d.id]; for (const k in db.marks) if (db.marks[k].book === d.id) delete db.marks[k];
    render(true); toast('Libro quitado'); },
  set: d => { set({ [d.k]: d.v }); settingChanged(d.k); },
  toggle: d => { set({ [d.k]: !S[d.k] }); settingChanged(d.k); },
  step: d => { const [a, b, s] = LIM[d.k]; set({ [d.k]: clamp(+(S[d.k] + s * d.d).toFixed(1), a, b) }); settingChanged(d.k); },
  qsize: d => { const [a, b, s] = LIM.size, next = clamp(+(S.size + s * d.d).toFixed(1), a, b); if (next !== S.size) { set({ size: next }); settingChanged('size'); } showSizeHud(); },
  restclose: () => { if (!R) return; R.restShown = false; R.restSecs = 0; const el = $('.rest', R.root); if (el) { el.classList.remove('in'); setTimeout(() => { if (R && !R.restShown) el.hidden = true; }, 220); } },
  notef: d => { noteFilter = d.k; render(true); }, sharenotes: d => shareNotes(d.id),
  range: d => { range = d.k; bar = -1; render(true); }, bar: d => { bar = +d.i; render(true); },
  hl: d => addHighlight(d.k), hlnote: () => { const m = addHighlight(S.hl); if (m) editNote(m.id); },
  copy: d => { if (d.id) { call('copy', { text: db.marks[d.id].snippet }); pop(); } else { call('copy', { text: R.sel.text }); R.view.clearSelection(); } toast('Copiado'); },
  sharesel: d => { const m = db.marks[d.id], b = db.books[m.book]; call('share', { subject: b.title, text: `“${m.snippet}”\n— ${b.title}${b.author ? ', ' + b.author : ''}${m.note ? '\n\n' + m.note : ''}` }); },
  hlcolor: d => { const m = db.marks[d.id]; m.color = d.k; set({ hl: d.k }); call('putMark', m); if (R) R.view.paintMarks(); pop(); markSheet(m.id); },
  editnote: d => { pop(); editNote(d.id); }, hldel: d => { pop(); delMark(d.id); },
  dict: () => define(R.sel.text), otherdict: d => call('define', { text: d.w }), wikt: d => confirmLink('https://es.wiktionary.org/wiki/' + encodeURIComponent(d.w)), word: d => { pop(); define(d.w); },
  listen: () => listen(), listenhere: () => { const c = R.sel.pos.c; R.view.clearSelection(); listen(c); },
  vtoggle: () => R.voice.toggle(), vnext: () => R.voice.step(1), vprev: () => R.voice.step(-1), vstop: () => R.voice.stop(), vopts: () => { sheet(voiceHtml(), 'look').voice = true; },
  vtimer: d => { if (R && R.voice) { R.voice.stopAtEnd = d.k === 'end'; R.voice.until = +d.k ? Date.now() + d.k * 60000 : 0; R.timer = d.k; } pop(); toast(d.k === '0' ? 'Sin temporizador' : d.k === 'end' ? 'Se detendrá al terminar el capítulo' : `Se detendrá en ${d.k} minutos`); },
  vvoice: d => { set({ voices: Object.assign({}, S.voices, { [vlang().slice(0, 2)]: d.k }) }); revoice(); refreshVoice(); },
  voiceset: () => call('tts', { cmd: 'settings' }),
  kofi: () => call('openUrl', { url: KOFI }),
  donate: () => { call('openUrl', { url: KOFI }); hideSupport(); }, later: hideSupport,
  shareread: d => shareReading(d.id), sharepick: d => pickShare(d.k), qprev: () => stepQuote(-1), qnext: () => stepQuote(1), sharesend: sendShare,
  gomark: d => { const m = db.marks[d.id]; if (R) { popAll(); chrome(false); R.view.goto(m.pos.page ? m.pos : { i: m.pos.i, c: m.pos.c, f: m.pos.f }); } else openBook(m.book, m.pos); },
  delmark: d => { delMark(d.id); if (R && layers.length) { pop(); tocSheet('marks'); } },
  search: searchSheet, lock: () => lockPage(true), unlock: () => { lockPage(false); toast('Página desbloqueada'); }, locked: () => toast('Toca el candado para desbloquear'),
  hit: d => { const h = R.find.hits[d.k], from = R.view.pos(); popAll(); chrome(false); R.ret = from; $('.return', R.root).hidden = false; clearTimeout(R.retT); const r = R; r.retT = setTimeout(() => { $('.return', r.root).hidden = true; }, 9000); R.view.reveal(h); },
  full: () => call('full'), closebook: closeBook, mark: toggleMark, toc: () => tocSheet(), toctab: d => { pop(); tocSheet(d.k); },
  gotoc: d => { popAll(); chrome(false); R.view.goto(R.view.toc[d.k]); },
  return: () => { $('.return', R.root).hidden = true; if (R.ret) R.view.goto(R.ret); },
  night: () => { set({ reader: readerColors().dark ? 'light' : (S.black ? 'black' : 'dark') }); settingChanged('reader'); },
  look: () => { sheet(lookHtml(), 'look').look = true; },
  zoomin: () => R.view.zoom(R.view.z * 1.35), zoomout: () => R.view.zoom(R.view.z / 1.35),
};
let held = 0;
document.addEventListener('click', e => {
  if (held && performance.now() - held < 700) { held = 0; e.preventDefault(); return; }
  const t = e.target.closest('[data-act]'); if (!t) return;
  if (R && !R.opened && t.dataset.act !== 'closebook') return;
  if (R) R.act = Date.now();
  ACT[t.dataset.act](t.dataset);
});
{ // mantener presionado abre las opciones del libro
  let t; const stop = () => clearTimeout(t);
  document.addEventListener('touchstart', e => { const c = e.target.closest('[data-hold]'); stop(); held = 0; // un toque nuevo no hereda la pulsación larga anterior
    if (c && e.touches.length === 1) t = setTimeout(() => { held = performance.now(); detail(c.dataset.id); }, 480); }, { passive: true });
  document.addEventListener('touchmove', stop, { passive: true }); document.addEventListener('touchend', () => { stop(); if (held) held = performance.now(); }); document.addEventListener('touchcancel', stop);
  document.addEventListener('contextmenu', e => { const c = PC && e.target.closest('[data-hold]'); if (c) detail(c.dataset.id); if (!/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && !(e.target.closest && e.target.closest('.textLayer'))) e.preventDefault(); });
}
document.addEventListener('input', e => {
  if (e.target.id === 'fq') { clearTimeout(findT); const q = e.target.value; findT = setTimeout(() => runSearch(q), 300); return; }
  if (e.target.id === 'q') { query = e.target.value; $('#shelf').innerHTML = shelfHtml(); return; }
  if (e.target.classList.contains('wrange')) {
    const v = clamp(+e.target.value, 0, 100), box = e.target.closest('.it');
    S.warmth = v; e.target.setAttribute('aria-valuetext', warmLabel(v));
    const out = $('.wval', box); if (out) out.textContent = warmLabel(v);
    const ov = $('.wov', box); if (ov) { ov.hidden = !v; if (v) ov.style.backgroundColor = warmColor(v); }
    paintWarmth(); return;
  }
  if (R && e.target.closest('.sl')) {
    R.sliding = true; const p = e.target.value / 1000;
    $('.sl .wave', R.root).style.setProperty('--p', p); $('.pl', R.root).children[0].textContent = R.view.seekLabel(p); $('.pl', R.root).children[1].textContent = pct(p);
  }
});
document.addEventListener('change', e => {
  if (e.target.classList.contains('wrange')) { const v = clamp(+e.target.value, 0, 100); set({ warmth: v }); paintWarmth(); return; }
  if (R && e.target.closest('.sl')) { R.sliding = false; R.view.seek(e.target.value / 1000); }
});
function pcKey(e) { // teclas de ventana; las del navegador (recargar, imprimir) no aplican en una app
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (k === 'f11') call('full');
  else if (k === 'escape') { if (layers.length || !call('full', { off: true })) window.onBack(); }
  else if (ctrl && k === 'f') { if (!layers.length) { if (R) { if (R.opened) searchSheet(); } else if (tab === 'library' && books().length) ACT.find(); } }
  else if (!(k === 'f5' || k === 'f3' || k === 'f7' || (ctrl && /^[rpgju]$/.test(k)))) return false;
  e.preventDefault(); return true;
}
function onKey(e) {
  if (PC && pcKey(e)) return;
  if (!R || !R.opened || R.locked || layers.length) return;
  const d = { ArrowRight: 1, PageDown: 1, ' ': 1, ArrowLeft: -1, PageUp: -1 }[e.key];
  if (d && e.target.tagName !== 'INPUT') { e.preventDefault(); R.view.turn(d); }
}
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('div[data-act],section[data-act]')) { e.preventDefault(); e.target.click(); return; } onKey(e); });
let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (R && R.opened && !(document.activeElement && document.activeElement.matches('input:not([type=range])'))) R.view.restyle(); }, 120); });
document.addEventListener('visibilitychange', () => { tick(); if (document.hidden) { save(); stats.flush(); } });

// ---------------------------------------------------------------- importación
function shrink(img, w, h) {
  const W = Math.min(480, w), H = Math.min(960, Math.round(h * W / w)), c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(img, 0, 0, W, H); return c;
}
const saveCover = (id, c) => { call('setCover', { id, data: c.toDataURL('image/jpeg', 0.86).split(',')[1] }); return { cover: Date.now(), color: colorOf(c) }; };
function pickCover(id) {
  const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/*';
  input.onchange = async () => {
    const src = input.files[0] && URL.createObjectURL(input.files[0]); if (!src) return;
    try { const im = new Image(); im.src = src; await im.decode(); patchBook(id, saveCover(id, shrink(im, im.naturalWidth || 480, im.naturalHeight || 720))); pop(); render(true); toast('Portada cambiada'); }
    catch (e) { toast('No se pudo leer esa imagen'); }
    URL.revokeObjectURL(src);
  };
  input.click();
}
let chain = Promise.resolve();
const prepare = id => (chain = chain.then(() => meta(id)).catch(e => console.error('datos', e)));
async function meta(id) {
  const b = db.books[id]; if (!b || b.ready) return;
  const patch = { ready: true }; let c = null;
  if (b.type === 'mobi' || b.type === 'fb2' || b.type === 'txt') {
    try { patch.label = await convert(b); b.format = b.type; b.type = 'epub'; }
    catch (e) { console.warn('conversión', e && e.message); patchBook(id, { ready: true, broken: e.message === 'drm' ? 'drm' : 'error' }); if (!R) render(true); return; }
  }
  try {
    if (b.type === 'cbz') { const m = await comicMeta(b); if (m.title) patch.title = m.title; if (m.author) patch.author = m.author; c = shrink(m.img, m.img.naturalWidth, m.img.naturalHeight); }
    else if (b.type === 'pdf') { const m = await pdfMeta(b); if (m.title) patch.title = m.title; if (m.author) patch.author = m.author; c = m.canvas; }
    else {
      const m = await info(id); if (m.title) patch.title = m.title; if (m.author) patch.author = m.author;
      if (m.cover) try { const im = new Image(); im.src = url(id, m.cover); await im.decode(); c = shrink(im, im.naturalWidth || 480, im.naturalHeight || 720); } catch (e) { /* portada ilegible */ }
    }
    if (c) Object.assign(patch, saveCover(id, c));
  } catch (e) { console.warn('sin datos del libro', e && e.name, e && e.message); }
  patchBook(id, patch);
  if (!R) render(true);
}
window.onNative = (type, d) => {
  if (type === 'config') { env = d; applyTheme(); if (R) { paint(); if (R.opened) R.view.restyle(); } else if (tab === 'settings') render(true); }
  else if (type === 'toast') toast(d.text);
  else if (type === 'tts') onVoice(d);
  else if (type === 'import') { const p = $('#busy'); p.hidden = false; $('span', p).textContent = d.n > 1 ? `Agregando ${d.i} de ${d.n}…` : 'Agregando…'; }
  else if (type === 'book') { db.books[d.id] = d; prepare(d.id); }
  else if (type === 'importDone') {
    $('#busy').hidden = true;
    const s = [];
    if (d.added) s.push(d.added === 1 ? 'Se agregó 1 libro' : `Se agregaron ${d.added} libros`);
    if (d.dup && !d.open) s.push(d.dup === 1 ? '1 ya estaba en tu biblioteca' : `${d.dup} ya estaban en tu biblioteca`);
    if (d.bad) s.push(d.bad === 1 ? '1 archivo no se pudo leer' : `${d.bad} archivos no se pudieron leer`);
    if (!s.length && !d.open) s.push('No se encontraron libros');
    if (s.length) toast(s.join('. ') + '.');
    if (!R) render(true);
    if (d.open) chain = chain.then(() => { closeBook(); openBook(d.open); });
  }
};
window.onBack = () => {
  if (pop()) return true;
  if (R && R.sel) { R.view.clearSelection(); return true; }
  if (R && R.locked) { ACT.unlock(); return true; }
  if (R) { closeBook(); return true; }
  if (query !== null) { query = null; render(); return true; }
  if (tab !== 'library') { tab = 'library'; render(); return true; }
  if (filter !== 'all') { filter = 'all'; render(); return true; }
  return false;
};

// ---------------------------------------------------------------- arranque
document.body.innerHTML = `<main id="main"></main><button id="fab" data-act="add" hidden>${icon('add')}Agregar</button><nav id="nav"></nav><div id="busy" hidden><div class="cookie spin"></div><span></span></div><div id="toast" role="status"></div>`;
document.body.classList.toggle('pc', PC);
db = call('state'); S = Object.assign({}, DEFAULTS, db.settings); stats = new Stats(db); setInterval(tick, 5000);
env = Object.assign(env, call('ready'));
if (!(S.launches >= 2)) set({ launches: (S.launches || 0) + 1 });
applyTheme(); render();
for (const b of books()) if (!b.ready) prepare(b.id);
