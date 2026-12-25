// Convierte MOBI, AZW3, FB2 y TXT a EPUB dentro del teléfono, una sola vez, al importarlos.
import { MOBI } from 'foliate-js/mobi.js';
import { unzlibSync } from 'fflate';
import { call, esc } from './native.js';

const XH = 'http://www.w3.org/1999/xhtml';
const page = (title, body, head = '') => `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="${XH}"><head><title>${esc(title)}</title>${head}</head><body>${body}</body></html>`;
// Caracteres que XML 1.0 no admite y que harían ilegible todo el capítulo.
const clean = s => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
const parseHtml = s => new DOMParser().parseFromString(s, 'text/html');

export async function bytes(b) {
  const parts = [], step = 8 << 20;
  for (let a = 0; a < b.size; a += step) {
    const r = await fetch(`/raw/${b.id}/${a}-${Math.min(b.size, a + step)}`);
    if (!r.ok) throw new Error('lectura');
    parts.push(await r.blob());
  }
  return new Blob(parts);
}
function b64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
  return btoa(s);
}
function sniff(u) {
  const h = String.fromCharCode(...u.subarray(0, 12));
  if (h.startsWith('\xff\xd8')) return ['jpg', 'image/jpeg'];
  if (h.startsWith('\x89PNG')) return ['png', 'image/png'];
  if (h.startsWith('GIF8')) return ['gif', 'image/gif'];
  if (h.startsWith('RIFF') && h.slice(8) === 'WEBP') return ['webp', 'image/webp'];
  if (h.startsWith('BM')) return ['bmp', 'image/bmp'];
  if (h.startsWith('OTTO')) return ['otf', 'font/otf'];
  if (h.startsWith('\0\x01\0\0') || h.startsWith('true')) return ['ttf', 'font/ttf'];
  if (h.startsWith('wOFF')) return ['woff', 'font/woff'];
  return null;
}

class Epub {
  constructor(id) { this.items = []; call('buildStart', { id }); call('buildEntry', { name: 'mimetype', text: 'application/epub+zip' }); }
  text(name, text, type, spine, props = '') { call('buildEntry', { name: 'O/' + name, text }); this.items.push({ name, type, spine, props }); }
  data(name, u8, type, props = '') { call('buildEntry', { name: 'O/' + name, b64: b64(u8) }); this.items.push({ name, type, props }); }
  finish(m, toc) { // toc: [{label, href, kids}]
    const list = l => `<ol>${l.map(t => `<li>${t.href ? `<a href="${esc(t.href)}">${esc(t.label)}</a>` : `<span>${esc(t.label)}</span>`}${t.kids && t.kids.length ? list(t.kids) : ''}</li>`).join('')}</ol>`;
    this.text('nav.xhtml', clean(page('Índice', `<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc">${toc.length ? list(toc) : '<ol></ol>'}</nav>`)), 'application/xhtml+xml', false, 'nav');
    const it = this.items.map((x, i) => `<item id="i${i}" href="${x.name}" media-type="${x.type}"${x.props ? ` properties="${x.props}"` : ''}/>`).join('');
    const sp = this.items.map((x, i) => (x.spine ? `<itemref idref="i${i}"/>` : '')).join('');
    call('buildEntry', { name: 'O/content.opf', text: clean(`<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="u"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="u">hojea</dc:identifier><dc:title>${esc(m.title)}</dc:title>${(m.authors || []).map(a => `<dc:creator>${esc(a)}</dc:creator>`).join('')}<dc:language>${esc(m.lang || 'es')}</dc:language></metadata><manifest>${it}</manifest><spine>${sp}</spine></package>`) });
    call('buildEntry', { name: 'META-INF/container.xml', text: '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="O/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>' });
    call('buildEnd');
  }
}

export async function convert(b) {
  const blob = await bytes(b);
  try {
    if (b.type === 'mobi') return await mobi(b, blob);
    const raw = new Uint8Array(await blob.arrayBuffer());
    return b.type === 'fb2' ? fb2(b, raw) : txt(b, raw);
  } catch (e) { call('buildAbort'); throw e; }
}

// ---------------------------------------------------------------- MOBI y AZW3
async function mobi(b, blob) {
  const u32 = async o => new DataView(await blob.slice(o, o + 4).arrayBuffer()).getUint32(0);
  if (await u32(await u32(78) + 12) >>> 16) throw new Error('drm');
  const bk = await new MOBI({ unzlib: async a => unzlibSync(a) }).open(blob);
  const kf8 = !!bk.mobi.headers.kf8, out = new Epub(b.id), files = new Map();

  // Recursos: el analizador los entrega como blob:, aquí pasan a archivos del EPUB.
  const relink = async (text, cssOnly) => {
    for (const u of new Set(text.match(/blob:[^\s"'()<>&\\]+/g) || [])) text = text.split(u).join(await store(u));
    return cssOnly ? text : text;
  };
  const store = async u => {
    if (files.has(u)) return files.get(u);
    const f = await (await fetch(u)).blob(), n = 'r' + files.size;
    let name;
    if (f.type === 'text/css') { name = n + '.css'; files.set(u, name); out.text(name, clean(await relink(await f.text(), true)), 'text/css'); }
    else if (f.type === 'image/svg+xml') { name = n + '.svg'; files.set(u, name); out.text(name, await relink(await f.text()), 'image/svg+xml'); }
    else {
      const d = new Uint8Array(await f.arrayBuffer()), k = sniff(d) || ['bin', 'application/octet-stream'];
      name = `${n}.${k[0]}`; files.set(u, name); out.data(name, d, k[1]);
    }
    return name;
  };

  const docs = [];
  for (const s of bk.sections) {
    if (!s.load) { docs.push(null); continue; }
    const f = await (await fetch(await s.load())).blob(), t = clean(await f.text());
    let d = new DOMParser().parseFromString(t, 'application/xhtml+xml');
    if (d.querySelector('parsererror') || !d.body) d = parseHtml(t);
    docs.push(d);
  }
  // Las secciones vacías se omiten; sus enlaces caen en la siguiente con contenido.
  const full = docs.map(d => !!d && !!(d.body.textContent.trim() || d.querySelector('img,svg,image')));
  const at = i => { while (i < docs.length && !full[i]) i++; return i < docs.length ? i : full.lastIndexOf(true); };
  if (!full.some(Boolean)) throw new Error('vacío');
  let ids = 0;
  const link = async href => {
    try {
      const r = await bk.resolveHref(href);
      if (!r || r.index < 0 || !docs[r.index]) return null;
      const i = at(r.index); let frag = '';
      if (i === r.index) {
        let el = null; try { el = r.anchor(docs[i]); } catch (e) { /* ancla rota: va al inicio */ }
        if (el) { if (!el.id) el.setAttribute('id', 'hj' + ids++); frag = '#' + encodeURIComponent(el.id); }
      }
      return `s${i}.xhtml${frag}`;
    } catch (e) { return null; }
  };
  for (const d of docs) if (d) for (const a of Array.from(d.querySelectorAll('a[href]'))) {
    const h = a.getAttribute('href');
    if (/^(kindle:pos|filepos):/.test(h)) { const l = await link(h); if (l) a.setAttribute('href', l); else a.removeAttribute('href'); a.removeAttribute('filepos'); }
  }
  const walk = async l => { const r = []; for (const t of l || []) r.push({ label: (t.label || '').trim() || '·', href: await link(t.href), kids: await walk(t.subitems) }); return r; };
  let toc = await walk(bk.toc);
  const SZ = [0, 0.63, 0.82, 1, 1.13, 1.5, 2, 3];
  for (let i = 0; i < docs.length; i++) {
    const d = docs[i]; if (!full[i]) continue;
    for (const f of Array.from(d.querySelectorAll('font[size]'))) { // <font size> es absoluto y no obedecería al control de letra
      const v = f.getAttribute('size'), n = /^[+-]/.test(v) ? 3 + +v : +v;
      f.removeAttribute('size'); if (n) f.style.fontSize = SZ[Math.min(7, Math.max(1, n))] + 'em';
    }
    for (const x of Array.from(d.querySelectorAll('script,guide'))) x.remove();
    let html = await relink(new XMLSerializer().serializeToString(d));
    if (!/^<\?xml/.test(html)) html = '<?xml version="1.0" encoding="utf-8"?>\n' + html;
    out.text(`s${i}.xhtml`, html, 'application/xhtml+xml', true);
  }
  if (!toc.length) toc = docs.map((d, i) => { const h = full[i] && d.querySelector('h1,h2,h3'); return h && h.textContent.trim() ? { label: h.textContent.trim(), href: `s${i}.xhtml` } : null; }).filter(Boolean);
  try {
    const c = await bk.getCover(), d = c && new Uint8Array(await c.arrayBuffer()), k = d && sniff(d);
    if (k) out.data('cover.' + k[0], d, k[1], 'cover-image');
  } catch (e) { /* sin portada */ }
  const m = bk.metadata, a = m.author ? [].concat(m.author) : [];
  out.finish({ title: m.title || b.title, authors: a, lang: [].concat(m.language || 'es')[0] }, toc);
  bk.destroy();
  return kf8 ? 'AZW3' : 'MOBI';
}

// ---------------------------------------------------------------- FB2
const FB2CSS = 'p{margin:0;text-indent:1.3em}h2 p,h3 p,h4 p,h5 p,.v,.ta,.e{text-indent:0}h2,h3,h4,h5{text-align:center;margin:1.2em 0 .8em}.st{text-align:center;font-weight:bold;margin:1em 0}.poem{margin:1em 0 1em 2em}.stanza{margin-bottom:.8em}.ta{text-align:right;font-style:italic}.ep{margin:1em 0 1.5em 25%;font-style:italic}blockquote{margin:1em 1.5em}img{display:block;margin:1em auto}td,th{border:1px solid;padding:.2em .5em}table{border-collapse:collapse;margin:1em 0}';
function decodeXml(u) {
  if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder('utf-16le').decode(u);
  if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder('utf-16be').decode(u);
  const m = /encoding=["']([\w.:-]+)["']/i.exec(String.fromCharCode(...u.subarray(0, 200)));
  let d; try { d = new TextDecoder(m ? m[1] : 'utf-8'); } catch (e) { d = new TextDecoder('utf-8'); }
  return d.decode(u);
}
function fb2(b, raw) {
  const src = clean(decodeXml(raw)).replace(/^\ufeff/, '').replace(/&nbsp;/g, '\u00a0');
  let x = new DOMParser().parseFromString(src, 'application/xml');
  if (x.querySelector('parsererror')) { // el error más común es un & suelto
    x = new DOMParser().parseFromString(src.replace(/&(?!(#\d+|#x[\da-f]+|amp|lt|gt|quot|apos);)/gi, '&amp;'), 'application/xml');
    if (x.querySelector('parsererror')) throw new Error('fb2');
  }
  const kids = (n, t) => (n ? Array.from(n.children).filter(c => !t || c.localName === t) : []);
  const all = (n, t) => Array.from(n.getElementsByTagNameNS('*', t));
  const href = n => { const a = Array.from(n.attributes).find(q => q.localName === 'href'); return a ? a.value : ''; };
  const plain = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
  const out = new Epub(b.id);
  const ti = all(x, 'title-info')[0], img = {};
  const coverId = ti && all(ti, 'coverpage')[0] ? href(all(all(ti, 'coverpage')[0], 'image')[0] || ti).replace(/^#/, '') : '';
  all(x, 'binary').forEach((n, i) => {
    try {
      const s = atob(n.textContent.replace(/[^A-Za-z0-9+/=]/g, '')), u = new Uint8Array(s.length);
      for (let k = 0; k < s.length; k++) u[k] = s.charCodeAt(k);
      const k = sniff(u); if (!k) return;
      const id = n.getAttribute('id'); img[id] = `i${i}.${k[0]}`; out.data(img[id], u, k[1], id === coverId ? 'cover-image' : '');
    } catch (e) { /* imagen dañada */ }
  });
  out.text('e.css', FB2CSS, 'text/css');

  const parts = [], where = {}; // where: id del FB2 → archivo
  const TAG = { emphasis: 'em', strong: 'strong', strikethrough: 's', sub: 'sub', sup: 'sup', code: 'code', style: 'span', table: 'table', tr: 'tr', td: 'td', th: 'th' };
  const conv = (n, lvl) => {
    if (n.nodeType === 3 || n.nodeType === 4) return esc(n.data);
    if (n.nodeType !== 1) return '';
    const id = n.getAttribute('id'), I = id ? ` id="${esc(id)}"` : '', t = n.localName;
    const inner = (l = lvl) => Array.from(n.childNodes).map(c => conv(c, l)).join('');
    const blocks = (l = lvl) => kids(n).map(c => conv(c, l)).join('');
    if (TAG[t]) return `<${TAG[t]}${I}>${t === 'table' || t === 'tr' ? blocks() : inner()}</${TAG[t]}>`;
    switch (t) {
      case 'p': return `<p${I}>${inner()}</p>`;
      case 'title': { const h = 'h' + Math.min(5, lvl + 2); return `<${h}${I}>${kids(n).map(c => (c.localName === 'empty-line' ? '' : `<span>${Array.from(c.childNodes).map(q => conv(q, lvl)).join('')}</span>`)).filter(Boolean).join('<br/>')}</${h}>`; }
      case 'subtitle': return `<p class="st"${I}>${inner()}</p>`;
      case 'empty-line': return '<p class="e">\u00a0</p>';
      case 'image': { const f = img[href(n).replace(/^#/, '')]; return f ? `<img${I} src="${f}" alt="${esc(n.getAttribute('alt') || '')}"/>` : ''; }
      case 'a': { const h = href(n), note = n.getAttribute('type') === 'note'; const a = `<a href="${h[0] === '#' ? '@@' + esc(h.slice(1)) + '@@' : esc(h)}">${inner()}</a>`; return note ? `<sup>${a}</sup>` : a; }
      case 'poem': return `<div class="poem"${I}>${blocks()}</div>`;
      case 'stanza': return `<div class="stanza">${blocks()}</div>`;
      case 'v': return `<p class="v">${inner()}</p>`;
      case 'text-author': case 'date': return `<p class="ta">${inner()}</p>`;
      case 'epigraph': return `<blockquote class="ep"${I}>${blocks()}</blockquote>`;
      case 'cite': return `<blockquote${I}>${blocks()}</blockquote>`;
      case 'annotation': return `<div${I}>${blocks()}</div>`;
      case 'section': return `<div${I}>${blocks(lvl + 1)}</div>`;
      default: return inner();
    }
  };
  const add = (html, nodes, title) => {
    const f = `s${parts.length}.xhtml`;
    for (const n of nodes) { if (n.getAttribute('id')) where[n.getAttribute('id')] = f; for (const q of Array.from(n.querySelectorAll('[id]'))) where[q.getAttribute('id')] = f; }
    parts.push({ f, html, title }); return f;
  };
  // Cada sección con hijas se parte: primero su entrada, luego cada hija en su archivo.
  const split = (sec, lvl) => {
    const subs = kids(sec, 'section'), label = plain(kids(sec, 'title')[0]);
    if (!subs.length || lvl >= 3) return { label, href: add(conv(sec, lvl), [sec], label) };
    const own = kids(sec).filter(c => c.localName !== 'section');
    const html = own.map(c => conv(c, lvl)).join('');
    let h = null;
    if (html) { h = add(`<div${sec.getAttribute('id') ? ` id="${esc(sec.getAttribute('id'))}"` : ''}>${html}</div>`, own, label); if (sec.getAttribute('id')) where[sec.getAttribute('id')] = h; }
    const ks = subs.map(s => split(s, lvl + 1));
    return { label, href: h || (ks[0] && ks[0].href), kids: ks.filter(k => k.label) };
  };
  const toc = [];
  if (coverId && img[coverId]) add(`<img src="${img[coverId]}" alt=""/>`, [], '');
  for (const body of kids(x.documentElement, 'body')) {
    const notes = /notes|comments/i.test(body.getAttribute('name') || '');
    const pre = kids(body).filter(c => c.localName !== 'section');
    const secs = kids(body, 'section');
    if (notes) { const l = plain(kids(body, 'title')[0]) || 'Notas'; toc.push({ label: l, href: add(kids(body).map(c => conv(c, 1)).join(''), kids(body), l) }); continue; }
    if (pre.length) add(pre.map(c => conv(c, 0)).join(''), pre, '');
    for (const s of secs) { const t = split(s, 0); if (t.label) toc.push(t); else if (t.kids) toc.push(...t.kids); }
  }
  if (!parts.length) throw new Error('vacío');
  for (const p of parts) out.text(p.f, page(p.title || b.title, p.html.replace(/@@([^@]*)@@/g, (_, id) => (where[id] ? `${where[id]}#${id}` : '#')), '<link rel="stylesheet" href="e.css"/>'), 'application/xhtml+xml', true);
  const authors = ti ? kids(ti, 'author').map(a => ['first-name', 'middle-name', 'last-name'].map(k => plain(kids(a, k)[0])).filter(Boolean).join(' ') || plain(kids(a, 'nickname')[0])).filter(Boolean) : [];
  out.finish({ title: (ti && plain(all(ti, 'book-title')[0])) || b.title, authors, lang: ti && plain(kids(ti, 'lang')[0]) }, toc);
  return 'FB2';
}

// ---------------------------------------------------------------- TXT
function decodeTxt(u) {
  if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder('utf-16le').decode(u);
  if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder('utf-16be').decode(u);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u); } catch (e) { return new TextDecoder('windows-1252').decode(u); }
}
const HEAD = /^(?:(?:cap[ií]tulo|chapter|parte|part|libro|book|acto|escena|canto)\s+(?:[\divxlc]+|[a-záéíóúñ]+)\b.{0,70}|(?:pr[óo]logo|ep[íi]logo|introducci[óo]n|prefacio|pr[óo]logue|prologue|epilogue|introduction|preface)\b.{0,50}|[IVXLC]{1,7}\.?)$/i;
export function txtBlocks(s) {
  const lines = clean(s).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/\s+$/, ''));
  const full = lines.filter(Boolean), max = Math.max(1, ...full.map(l => l.length));
  const blank = lines.length - full.length;
  // Texto con saltos de línea fijos (tipo Gutenberg): se vuelven a unir los renglones del párrafo.
  const wrapped = max <= 100 && full.length > 5 && full.filter(l => l.length > max * 0.7).length > full.length * 0.35;
  const out = []; let cur = '';
  const flush = () => { if (cur.trim()) out.push(cur.trim()); cur = ''; };
  let prev = '';
  for (const l of lines) {
    const t = l.trim();
    if (!t) { flush(); prev = ''; continue; }
    if (!wrapped || HEAD.test(t) || /^[—–]/.test(t) || (blank < full.length * 0.02 && /^\s{2,}/.test(l)) || (prev.length < max * 0.6 && /[.!?…:»”"]$/.test(prev))) flush();
    cur = cur ? (/[a-záéíóúüñ]-$/.test(cur) ? cur.slice(0, -1) + t : cur + ' ' + t) : t;
    prev = l;
    if (HEAD.test(t)) { flush(); prev = ''; }
  }
  flush();
  return out;
}
function txt(b, raw) {
  const blocks = txtBlocks(decodeTxt(raw));
  if (!blocks.length) throw new Error('vacío');
  const out = new Epub(b.id), parts = []; let cur = { title: '', body: [], n: 0 };
  const push = () => { if (cur.title || cur.body.length) parts.push(cur); };
  for (const p of blocks) {
    const h = HEAD.test(p);
    if (h || cur.n > 60000) { push(); cur = { title: h ? p : '', body: [], n: 0 }; if (h) continue; }
    cur.body.push(p); cur.n += p.length;
  }
  push();
  // Un título sin texto ("PARTE I" seguido de "Capítulo 1") se junta con lo que sigue.
  for (let i = parts.length - 2; i >= 0; i--) if (!parts[i].body.length) { parts[i + 1].pre = [parts[i].title].concat(parts[i + 1].pre || []); parts.splice(i, 1); }
  const heads = parts.some(p => p.title);
  out.text('e.css', 'p{margin:0;text-indent:1.3em}h2{margin:1em 0}', 'text/css');
  parts.forEach((p, i) => out.text(`s${i}.xhtml`, page(p.title || b.title, (p.pre || []).map(t => `<h2>${esc(t)}</h2>`).join('') + (p.title ? `<h2>${esc(p.title)}</h2>` : '') + p.body.map(t => `<p>${esc(t)}</p>`).join('\n'), '<link rel="stylesheet" href="e.css"/>'), 'application/xhtml+xml', true));
  const toc = parts.map((p, i) => ({ label: p.title ? (p.pre || []).concat(p.title).join(' · ') : heads ? (i ? 'Continuación' : 'Inicio') : `Parte ${i + 1}`, href: `s${i}.xhtml` }));
  // Sin declaración de idioma: se decide por las palabras más comunes.
  const w = blocks.slice(0, 400).join(' ').toLowerCase(), n = re => (w.match(re) || []).length;
  out.finish({ title: b.title, authors: [], lang: n(/\b(the|and|of|was|with)\b/g) > n(/\b(el|los|que|una|con)\b/g) ? 'en' : 'es' }, parts.length > 1 ? toc : []);
  return 'TXT';
}
