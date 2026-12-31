import { call, clamp, PC } from './native.js';
import { sentences } from './sentences.js';
import { matches, LIMIT } from './find.js';

const all = (n, tag) => Array.from(n.getElementsByTagNameNS('*', tag));
const txt = n => (n ? n.textContent : '').replace(/\s+/g, ' ').trim();
const enc = p => p.split('/').map(encodeURIComponent).join('/');
export const url = (id, path) => `/b/${id}/${enc(path)}`;

function safeDecode(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
export function resolve(base, href) { // -> [ruta dentro del zip, fragmento]
  const [p, frag] = href.split('#');
  if (!p) return [base, frag];
  const out = p.startsWith('/') ? [] : base.split('/').slice(0, -1);
  for (const s of safeDecode(p).split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); }
  return [out.join('/'), frag && safeDecode(frag)];
}

async function read(id, path) {
  const r = await fetch(url(id, path));
  if (!r.ok) throw new Error('falta ' + path);
  return r.text();
}
function parse(text, html) {
  let d = new DOMParser().parseFromString(text.replace(/^\uFEFF/, ''), html ? 'application/xhtml+xml' : 'application/xml');
  if (d.querySelector('parsererror')) d = new DOMParser().parseFromString(text, 'text/html');
  return d;
}

export async function info(id) {
  const sizes = call('entries', { id });
  const cont = parse(await read(id, 'META-INF/container.xml'));
  const opfPath = safeDecode(all(cont, 'rootfile')[0].getAttribute('full-path'));
  const opf = parse(await read(id, opfPath));

  let drm = false;
  if (sizes['META-INF/encryption.xml'] !== undefined) {
    const e = parse(await read(id, 'META-INF/encryption.xml'));
    // La ofuscación de tipografías no es DRM; cualquier otro cifrado sí.
    drm = all(e, 'EncryptedData').some(d => {
      const m = all(d, 'EncryptionMethod').find(x => x.parentNode === d);
      return !/obfuscation|adobe\.com\/pdf\/enc#RC/i.test(m ? m.getAttribute('Algorithm') : '');
    });
  }

  const items = {};
  for (const i of all(opf, 'item')) {
    items[i.getAttribute('id')] = { path: resolve(opfPath, i.getAttribute('href') || '')[0],
      type: i.getAttribute('media-type') || '', props: i.getAttribute('properties') || '' };
  }
  const spineEl = all(opf, 'spine')[0];
  const lower = {};
  for (const k in sizes) lower[k.toLowerCase()] = sizes[k];
  const spine = all(spineEl, 'itemref').map(r => items[r.getAttribute('idref')])
    .filter(i => i && lower[i.path.toLowerCase()] !== undefined)
    .map(i => ({ path: i.path, size: Math.max(1, lower[i.path.toLowerCase()]) }));
  if (!spine.length) throw new Error('el libro no tiene capítulos');

  // índice: nav (EPUB 3) o ncx (EPUB 2)
  let toc = [];
  const vals = Object.values(items);
  const nav = vals.find(i => /\bnav\b/.test(i.props));
  const ncx = items[spineEl.getAttribute('toc')] || vals.find(i => i.type === 'application/x-dtbncx+xml');
  try {
    if (nav) {
      const d = parse(await read(id, nav.path), true);
      const navs = all(d, 'nav');
      const el = navs.find(n => /\btoc\b/.test(n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || '')) || navs[0];
      const walk = (ol, depth) => {
        for (const li of Array.from(ol.children)) {
          const a = Array.from(li.children).find(c => /^(a|span)$/i.test(c.localName));
          if (a && txt(a)) toc.push({ label: txt(a), depth, to: a.getAttribute('href') ? resolve(nav.path, a.getAttribute('href')) : null });
          const sub = Array.from(li.children).find(c => /^ol$/i.test(c.localName));
          if (sub) walk(sub, depth + 1);
        }
      };
      const ol = el && all(el, 'ol')[0];
      if (ol) walk(ol, 0);
    }
  } catch (e) { toc = []; }
  try {
    if (!toc.length && ncx) {
      const d = parse(await read(id, ncx.path));
      const walk = (n, depth) => {
        for (const p of Array.from(n.children).filter(c => c.localName === 'navPoint')) {
          const kid = t => Array.from(p.children).find(c => c.localName === t);
          const c = kid('content');
          toc.push({ label: txt(kid('navLabel')), depth, to: c && c.getAttribute('src') ? resolve(ncx.path, c.getAttribute('src')) : null });
          walk(p, depth + 1);
        }
      };
      walk(all(d, 'navMap')[0], 0);
    }
  } catch (e) { toc = []; }
  const idx = p => spine.findIndex(s => s.path.toLowerCase() === p.toLowerCase());
  toc = toc.map(t => ({ label: t.label, depth: Math.min(t.depth, 3), i: t.to ? idx(t.to[0]) : -1, frag: t.to && t.to[1] })).filter(t => t.i >= 0);

  // portada
  let cover = vals.find(i => /\bcover-image\b/.test(i.props));
  if (!cover) {
    const m = all(opf, 'meta').find(x => x.getAttribute('name') === 'cover');
    cover = m && items[m.getAttribute('content')];
  }
  if (!cover || !/^image\//.test(cover.type)) cover = vals.find(i => /^image\//.test(i.type) && /cover|portada|cubierta/i.test(i.path));
  let coverPath = cover && cover.path;
  if (!coverPath) {
    try {
      const d = parse(await read(id, spine[0].path), true);
      const im = all(d, 'img')[0] || all(d, 'image')[0];
      const h = im && (im.getAttribute('src') || im.getAttribute('href') || im.getAttribute('xlink:href'));
      if (h && !/^(data|https?):/.test(h)) coverPath = resolve(spine[0].path, h)[0];
    } catch (e) { /* sin portada */ }
  }
  return { lang: txt(all(opf, 'language')[0]), title: txt(all(opf, 'title')[0]), author: all(opf, 'creator').map(txt).filter(Boolean).join(', '),
    spine, toc, idx, cover: coverPath, drm };
}

const FONTS = `
@font-face{font-family:"Hj Literata";src:url(/fonts/literata-ext.woff2);font-weight:200 900;unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+20A0-20C0,U+2C60-2C7F,U+A720-A7FF}
@font-face{font-family:"Hj Literata";src:url(/fonts/literata-italic-ext.woff2);font-weight:200 900;font-style:italic;unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+20A0-20C0,U+2C60-2C7F,U+A720-A7FF}
@font-face{font-family:"Hj Sans";src:url(/fonts/sans-ext.woff2);font-weight:1 1000;unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+20A0-20C0,U+2C60-2C7F,U+A720-A7FF}
@font-face{font-family:"Hj Atkinson";src:url(/fonts/atkinson-ext.woff2);unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+20A0-20C0,U+2C60-2C7F,U+A720-A7FF}
@font-face{font-family:"Hj Atkinson";src:url(/fonts/atkinson-italic-ext.woff2);font-style:italic;unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+20A0-20C0,U+2C60-2C7F,U+A720-A7FF}
@font-face{font-family:"Hj Atkinson";src:url(/fonts/atkinson-bold-ext.woff2);font-weight:700;unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+20A0-20C0,U+2C60-2C7F,U+A720-A7FF}
@font-face{font-family:"Hj Literata";src:url(/fonts/literata.woff2);font-weight:200 900}
@font-face{font-family:"Hj Literata";src:url(/fonts/literata-italic.woff2);font-weight:200 900;font-style:italic}
@font-face{font-family:"Hj Sans";src:url(/fonts/sans.woff2);font-weight:1 1000}
@font-face{font-family:"Hj Atkinson";src:url(/fonts/atkinson.woff2)}
@font-face{font-family:"Hj Atkinson";src:url(/fonts/atkinson-italic.woff2);font-style:italic}
@font-face{font-family:"Hj Atkinson";src:url(/fonts/atkinson-bold.woff2);font-weight:700}`;
export const FAMILY = { literata: '"Hj Literata",serif', sans: '"Hj Sans",sans-serif', atkinson: '"Hj Atkinson",sans-serif' };

export class EpubView {
  constructor(stage, book, hooks) { this.stage = stage; this.book = book; this.hooks = hooks; this.gen = 0; this.i = 0; this.page = 0; this.pages = 1; }

  async open(pos) {
    this.info = await info(this.book.id);
    if (this.info.drm) throw new Error('drm');
    this.toc = this.info.toc;
    this.total = this.info.spine.reduce((a, s) => a + s.size, 0);
    this.before = []; let acc = 0;
    for (const s of this.info.spine) { this.before.push(acc); acc += s.size; }
    this.frame = document.createElement('iframe');
    // Sin allow-scripts: el contenido del libro no puede ejecutar código.
    // WebKit (Linux y Mac) no entrega clics ni teclas sin allow-scripts; ahí lo impide la CSP con la que se sirve el libro.
    this.frame.setAttribute('sandbox', 'allow-same-origin' + (window.Native.webkit ? ' allow-scripts' : ''));
    this.frame.setAttribute('title', 'Texto del libro');
    this.stage.appendChild(this.frame);
    await this.load(pos ? clamp(pos.i, 0, this.info.spine.length - 1) : 0, pos || {});
  }

  destroy() { this.gen++; cancelAnimationFrame(this.raf); if (this.frame) this.frame.remove(); }

  navigate(src) {
    return new Promise(done => { this.frame.onload = () => done(this.frame.contentDocument); this.frame.contentWindow.location.replace(src); });
  }

  async load(i, target) {
    const gen = ++this.gen;
    cancelAnimationFrame(this.raf);
    this.busy = true;
    this.frame.style.opacity = 0;
    const src = url(this.book.id, this.info.spine[i].path);
    let doc = await this.navigate(src);
    if (gen !== this.gen) return;
    if (!doc || !doc.documentElement || doc.querySelector('parsererror') || !doc.body) doc = await this.navigate(src + '?html');
    if (gen !== this.gen) return;
    this.i = i; this.doc = doc; this.tail = this.layer = this.lit = null; this.sel = null; this.hooks.select(null); this.win = this.frame.contentWindow;
    const html = doc.documentElement; // sin idioma declarado no hay guiones al justificar
    if (this.info.lang && !html.getAttribute('lang') && !html.getAttribute('xml:lang')) html.setAttribute('lang', this.info.lang);
    this.relativeSizes();
    // Las tipografías van aparte: reescribirlas en cada ajuste haría que WebKit las cargue de nuevo y borre el texto mientras.
    const style = css => { const s = doc.createElementNS('http://www.w3.org/1999/xhtml', 'style'); s.textContent = css; (doc.head || doc.documentElement).appendChild(s); return s; };
    style(FONTS); this.styleEl = style('');
    this.css();
    if (doc.fonts) await Promise.race([this.fonts(), new Promise(r => setTimeout(r, 1500))]);
    if (gen !== this.gen) return;
    this.listen();
    this.measure();
    this.scan();
    this.jump(target);
    this.paintMarks();
    this.frame.style.opacity = 1;
    this.busy = false;
    this.moved();
  }

  // Muchos EPUB fijan px o pt; se pasan a rem para que el control de tamaño funcione siempre.
  relativeSizes() {
    const fix = st => {
      const m = /^([\d.]+)(px|pt)$/.exec(st.fontSize || '');
      if (m) st.setProperty('font-size', (m[1] * (m[2] === 'pt' ? 4 / 3 : 1) / 16).toFixed(3) + 'rem', st.getPropertyPriority('font-size'));
    };
    const walk = rules => { for (const r of Array.from(rules)) { if (r.style) fix(r.style); if (r.cssRules) walk(r.cssRules); if (r.styleSheet) try { walk(r.styleSheet.cssRules); } catch (e) {} } };
    for (const s of Array.from(this.doc.styleSheets)) try { walk(s.cssRules); } catch (e) { /* hoja ilegible */ }
    for (const el of Array.from(this.doc.querySelectorAll('[style*="font-size"]'))) fix(el.style);
  }

  faces() { const f = FAMILY[this.hooks.style().font]; return f ? ['', 'italic ', 'bold '].map(s => `${s}16px ${f.split(',')[0]}`) : []; }
  // WebKit da por lista una tipografía que todavía no empieza a cargar; hay que pedirla antes de medir.
  fonts() { return Promise.all(this.faces().map(f => this.doc.fonts.load(f))).catch(() => {}).then(() => this.doc.fonts.ready); }

  css() {
    const o = this.hooks.style();
    const W = this.W = this.stage.clientWidth, H = this.H = this.stage.clientHeight;
    // En pantallas anchas la línea no pasa de ~38em para que se lea cómoda.
    const M = this.M = Math.max(o.margin + Math.max(o.left, o.right), Math.floor((W - o.size * 38) / 2));
    const { top: T, bottom: B } = o;
    const fam = FAMILY[o.font];
    this.styleEl.textContent = `
html{box-sizing:border-box!important;width:${W}px!important;height:${H}px!important;min-height:0!important;max-height:none!important;margin:0!important;
padding:${T}px ${M}px ${B}px!important;column-width:${W - 2 * M}px!important;column-gap:${2 * M}px!important;column-fill:auto!important;
overflow:hidden!important;font-size:${o.size}px!important;background:${o.bg}!important;color:${o.fg}!important;-webkit-text-size-adjust:none;
-webkit-tap-highlight-color:transparent;touch-action:none;position:static!important;border:0!important}
body{margin:0!important;padding:0!important;width:auto!important;max-width:none!important;min-width:0!important;height:auto!important;min-height:0!important;
position:static!important;float:none!important;columns:auto!important;overflow:visible!important;border:0!important;
font-size:1rem!important;line-height:${o.lh}!important;background:none!important;color:inherit!important;overflow-wrap:break-word;hyphens:auto;-webkit-hyphens:auto;
${fam ? `font-family:${fam}!important;` : ''}}
p,li,dd,dt,blockquote,body div{line-height:${o.lh}!important}
${o.justify ? 'p,li,dd{text-align:justify}' : 'p,li,dd,body div{text-align:left!important}'}
${fam ? `body :not(pre):not(code):not(kbd):not(samp):not(tt){font-family:inherit!important}` : ''}
${o.recolor ? `body *{color:inherit!important;background-color:transparent!important;border-color:currentColor!important}` : ''}
a,a *{color:${o.link}!important;text-decoration-color:${o.link}66}
img,svg,video{max-width:100%!important;max-height:${H - T - B}px!important;object-fit:contain;break-inside:avoid;box-sizing:border-box}
table{max-width:100%!important}pre{white-space:pre-wrap!important}
p{orphans:2;widows:2}h1,h2,h3,h4{break-after:avoid;hyphens:manual;text-align:inherit}
::selection{background:${o.link}55}`;
  }

  measure() {
    // El ancho de desplazamiento puede omitir el margen final, por eso se redondea sin él.
    const root = this.doc.documentElement;
    if (this.tail) this.tail.remove();
    this.pages = Math.max(1, Math.ceil((root.scrollWidth - this.M - 2) / this.W));
    // Tope invisible: sin él la última página no alcanza a alinearse con la pantalla.
    const t = this.tail = this.doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
    t.style.cssText = `position:absolute!important;top:0!important;left:${this.pages * this.W - 1}px!important;width:1px!important;height:1px!important;margin:0!important;visibility:hidden!important`;
    root.appendChild(t);
  }

  scan() { // nodos de texto visibles, para guardar la posición por carácter y no por página
    const w = this.doc.createTreeWalker(this.doc.body, 4), r = this.doc.createRange();
    this.nodes = []; this.texts = []; this.base = new Map(); let c = 0, n;
    while ((n = w.nextNode())) {
      if (n.data.trim() && !/^(style|script)$/i.test(n.parentNode.localName)) {
        r.selectNodeContents(n);
        if (r.getClientRects().length) this.nodes.push({ n, c });
      }
      this.texts.push({ n, c }); this.base.set(n, c); c += n.data.length;
    }
  }

  pageAt(node, off) {
    const r = this.doc.createRange(), len = node.data.length;
    for (let k = off; k < len; k++) {
      r.setStart(node, k); r.setEnd(node, k + 1);
      const b = r.getClientRects()[0];
      if (b && (b.width || b.height)) return Math.floor((b.left + this.win.scrollX + 1) / this.W);
    }
    return null;
  }
  lastPage(node) {
    const r = this.doc.createRange(); r.selectNodeContents(node);
    const b = r.getClientRects(); // -1: el texto ya no se dibuja (p. ej. cambió el diseño después de scan)
    return b.length ? Math.floor((b[b.length - 1].left + this.win.scrollX + 1) / this.W) : -1;
  }
  charAt(page) { // primer carácter que empieza en la página (o null si solo hay imagen)
    let lo = 0, hi = this.nodes.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.lastPage(this.nodes[m].n) >= page) hi = m; else lo = m + 1; }
    const e = this.nodes[lo]; if (!e) return null;
    let a = 0, b = e.n.data.length - 1;
    while (a < b) { const m = (a + b) >> 1, p = this.pageAt(e.n, m); if (p === null || p >= page) b = m; else a = m + 1; }
    while (a < e.n.data.length - 1 && /\s/.test(e.n.data[a])) a++;
    return this.pageAt(e.n, a) === page ? e.c + a : null;
  }
  pageOfChar(c) {
    let e = this.nodes[0]; if (!e) return 0;
    for (const x of this.nodes) { if (x.c > c) break; e = x; }
    const p = this.pageAt(e.n, clamp(c - e.c, 0, e.n.data.length - 1));
    return p === null ? this.lastPage(e.n) : p;
  }

  jump(t) {
    let p = 0;
    if (t.last) p = this.pages - 1;
    else if (t.frag) {
      const el = this.doc.getElementById(t.frag) || this.doc.querySelector(`a[name="${CSS.escape(t.frag)}"]`);
      if (el) { const b = el.getClientRects()[0] || el.getBoundingClientRect(); p = Math.floor((b.left + this.win.scrollX + 1) / this.W); }
    } else if (t.c != null) p = this.pageOfChar(t.c);
    else if (t.f != null) p = Math.floor(t.f * this.pages + 1e-6);
    this.page = clamp(p, 0, this.pages - 1);
    this.win.scrollTo(this.page * this.W, 0);
  }

  animate(to) {
    cancelAnimationFrame(this.raf);
    const from = this.win.scrollX, t0 = performance.now(), D = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 240;
    if (document.hidden) { this.win.scrollTo(to, 0); return; } // con la pantalla apagada no hay animaciones
    const step = t => {
      const k = clamp((t - t0) / D, 0, 1), e = 1 - Math.pow(1 - k, 3);
      this.win.scrollTo(from + (to - from) * e, 0);
      if (k < 1) this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  turn(d) {
    if (this.busy) return;
    const p = this.page + d;
    if (p >= 0 && p < this.pages) { this.page = p; this.animate(p * this.W); this.moved(); return; }
    this.animate(this.page * this.W);
    const i = this.i + d;
    if (i < 0) return;
    if (i >= this.info.spine.length) { this.hooks.end(); return; }
    this.load(i, d < 0 ? { last: true } : {});
  }

  moved() { this._c = undefined; this.hooks.move(); }
  char() { if (this._c === undefined) this._c = this.charAt(this.page); return this._c; }
  pos() { return { i: this.i, c: this.char(), f: this.page / this.pages }; }
  progress() {
    if (this.i === this.info.spine.length - 1 && this.page === this.pages - 1) return 1;
    return Math.min(0.999, (this.before[this.i] + this.info.spine[this.i].size * this.page / this.pages) / this.total);
  }
  seek(p) {
    const x = p * this.total; let i = 0;
    while (i < this.info.spine.length - 1 && this.before[i + 1] <= x) i++;
    const f = clamp((x - this.before[i]) / this.info.spine[i].size, 0, 0.9999);
    const t = p >= 1 ? { last: true } : { f };
    if (i === this.i) { this.jump(t); this.moved(); } else this.load(i, t);
  }
  goto(t) { if (t.i === this.i) { this.jump(t); this.moved(); return Promise.resolve(); } return this.load(t.i, t); }

  // Se cuenta el texto igual que en scan(): así cada resultado es una posición de lectura.
  async search(q, add, alive) {
    let n = 0;
    for (let i = 0; i < this.info.spine.length && n < LIMIT && alive(); i++) {
      const src = url(this.book.id, this.info.spine[i].path);
      let text = '';
      try {
        const get = async u => (await (await fetch(u)).text()).replace(/^\uFEFF/, '');
        let d = new DOMParser().parseFromString(await get(src), 'application/xhtml+xml');
        if (d.querySelector('parsererror') || !d.body) d = new DOMParser().parseFromString(await get(src + '?html'), 'text/html');
        const w = d.createTreeWalker(d.body, 4); let t;
        while ((t = w.nextNode())) text += /^(style|script)$/i.test(t.parentNode.localName) ? '\0'.repeat(t.data.length) : t.data;
      } catch (e) { console.warn('buscar', e && e.message); }
      const ch = this.toc[this.tocIndex(i)], hits = matches(text, q, LIMIT - n);
      n += hits.length;
      add(hits.map(h => Object.assign(h, { i, where: ch ? ch.label : '', pos: { i, c: h.c } })), (i + 1) / this.info.spine.length);
    }
  }
  async reveal(h) { // va al resultado y lo marca un momento
    await this.goto(h.pos);
    if (this.i !== h.i) return;
    this.unbox('find'); this.box('find', this.rects(h.c, h.c + h.len), '#ffb300', 0.5);
    clearTimeout(this.findT); this.findT = setTimeout(() => this.unbox('find'), 4000);
  }

  tocIndex(at) { // última entrada del índice que ya empezó
    let r = -1; const i = at === undefined ? this.i : at;
    this.toc.forEach((t, k) => {
      if (t.i < i) r = k;
      else if (t.i === i) {
        if (!t.frag || at !== undefined) { if (r < 0 || this.toc[r].i < i || !t.frag) r = k; return; }
        const el = this.doc.getElementById(t.frag), b = el && el.getBoundingClientRect();
        if (b && b.left + this.win.scrollX < (this.page + 1) * this.W) r = k;
      }
    });
    return r;
  }
  section() { const t = this.toc[this.tocIndex()], l = t ? t.label : ''; return /^([IVXLCDM]+|\d+)\.?$/.test(l) ? 'Capítulo ' + l.replace('.', '') : l; }
  label() { return this.pages > 1 ? `Página ${this.page + 1} de ${this.pages} del capítulo` : 'Capítulo de una página'; }
  seekLabel(p) {
    const x = p * this.total; let i = 0;
    while (i < this.info.spine.length - 1 && this.before[i + 1] <= x) i++;
    const t = this.toc[this.tocIndex(i)]; return t ? t.label : '';
  }

  range() { // caracteres de la página actual
    const a = this.char(); if (a === null) return null;
    let b = null;
    for (let p = this.page + 1; p < this.pages && b === null; p++) b = this.charAt(p);
    return [a, b === null ? Infinity : b];
  }
  hasMark(m) {
    if (m.pos.i !== this.i) return false;
    if (m.pos.c == null) return Math.floor(m.pos.f * this.pages + 1e-6) === this.page;
    const r = this.range(); return !!r && m.pos.c >= r[0] && m.pos.c < r[1];
  }
  snippet() {
    const c = this.char(); if (c === null) return '';
    let s = '';
    for (const e of this.nodes) { if (e.c + e.n.data.length <= c) continue; s += e.n.data.slice(Math.max(0, c - e.c)) + ' '; if (s.length > 200) break; }
    s = s.replace(/\s+/g, ' ').trim();
    return s.length > 120 ? s.slice(0, 120).replace(/\s\S*$/, '') + '…' : s;
  }

  restyle() { // cambia tamaño, tema u orientación sin perder el punto de lectura
    if (this.busy || !this.doc) return;
    cancelAnimationFrame(this.raf);
    const keep = this.pos();
    const gen = this.gen;
    this.css();
    const settle = () => { if (gen !== this.gen) return; this.measure(); this.jump(keep); this.paintMarks(); if (this.lit) this.light(this.lit); this._c = keep.c === null ? undefined : keep.c; this.hooks.move(true); };
    settle();
    if (this.doc.fonts && (this.doc.fonts.status === 'loading' || !this.faces().every(f => this.doc.fonts.check(f)))) this.fonts().then(settle);
  }

  // ---------- subrayados y selección (posición por carácter, sobrevive a cambios de letra)
  charOf(node, off) {
    if (this.base.has(node)) return this.base.get(node) + off;
    const r = this.doc.createRange(); r.setStart(node, off); r.collapse(true);
    for (const t of this.texts) if (r.comparePoint(t.n, 0) >= 0) return t.c;
    const l = this.texts[this.texts.length - 1]; return l ? l.c + l.n.data.length : 0;
  }
  rects(a, b) {
    const out = [], r = this.doc.createRange(), x = this.win.scrollX;
    for (const { n, c } of this.nodes) {
      const s = Math.max(a, c) - c, e = Math.min(b, c + n.data.length) - c;
      if (c >= b) break; if (e <= s) continue;
      r.setStart(n, s); r.setEnd(n, e);
      for (const q of r.getClientRects()) if (q.width > 0.5) out.push({ x: q.left + x, y: q.top, w: q.width, h: q.height });
    }
    return out;
  }
  box(cls, list, color, op) {
    const mk = css => { const d = this.doc.createElementNS('http://www.w3.org/1999/xhtml', 'div'); d.setAttribute('style', css.replace(/;/g, '!important;')); return d; };
    if (!this.layer) { this.layer = mk('position:absolute;top:0;left:0;width:0;height:0;margin:0;padding:0;border:0;pointer-events:none;'); this.doc.documentElement.appendChild(this.layer); }
    const g = mk(`position:absolute;top:0;left:0;margin:0;padding:0;opacity:${op};pointer-events:none;`); g.dataset.k = cls;
    for (const q of list) g.appendChild(mk(`position:absolute;left:${q.x - 1}px;top:${q.y}px;width:${q.w + 2}px;height:${q.h}px;margin:0;padding:0;border-radius:3px;background:${color};`));
    this.layer.appendChild(g);
  }
  unbox(cls) { if (this.layer) for (const g of Array.from(this.layer.children)) if (g.dataset.k === cls) g.remove(); }
  paintMarks() {
    this.unbox('hl'); this.areas = [];
    for (const m of this.hooks.marks()) if (m.kind === 'hl' && m.pos.i === this.i) { const l = this.rects(m.pos.c, m.pos.c1); this.areas.push({ id: m.id, l }); this.box('hl', l, this.hooks.color(m.color), 0.38); }
  }
  readSelection() {
    const g = this.win.getSelection(); if (!g || g.isCollapsed || !g.rangeCount) return null;
    const text = g.toString().replace(/\s+/g, ' ').trim(); if (!text) return null;
    const r = g.getRangeAt(0), c = this.charOf(r.startContainer, r.startOffset), c1 = this.charOf(r.endContainer, r.endOffset);
    if (c1 <= c) return null;
    const before = this.before[this.i], f = this.pageOfChar(c) / this.pages;
    return { text, low: r.getBoundingClientRect().bottom > this.H - 170, pos: { i: this.i, c, c1, f }, progress: Math.min(0.999, (before + this.info.spine[this.i].size * f) / this.total) };
  }
  clearSelection() { if (this.win) this.win.getSelection().removeAllRanges(); this.sel = null; this.hooks.select(null); }

  // ---------- lectura en voz alta
  async units() {
    const BLOCK = /^(p|div|li|h[1-6]|blockquote|td|th|dt|dd|figcaption|pre|section|article|body|aside|header|footer)$/i, shown = new Set(this.nodes.map(x => x.n)), out = [];
    let cur = null, buf = '', c0 = 0;
    const flush = () => { if (buf.trim()) for (const [a, b] of sentences(buf)) out.push({ text: buf.slice(a, b), c: c0 + a, c1: c0 + b }); buf = ''; };
    for (const { n, c } of this.texts) {
      if (n.data.trim() && !shown.has(n)) { flush(); cur = null; continue; }
      let e = n.parentNode; while (e && !BLOCK.test(e.localName || '')) e = e.parentNode;
      if (e !== cur) { flush(); cur = e; }
      if (!buf) c0 = c;
      buf += n.data;
    }
    flush(); return out;
  }
  unitHere(u) { const c = this.char(); if (c === null) return 0; const k = u.findIndex(x => x.c1 > c); return k < 0 ? u.length : k; }
  unitAt(u, c) { const k = u.findIndex(x => x.c1 > c); return k < 0 ? 0 : k; }
  async nextPart() { if (this.i + 1 >= this.info.spine.length) return false; await this.load(this.i + 1, {}); return true; }
  light(u) { this.unbox('voz'); this.box('voz', this.rects(u.c, u.c1), this.hooks.voice(), 0.3); }
  showUnit(u, at) {
    if (!u) { this.lit = null; this.unbox('voz'); return; }
    if (this.lit !== u) { this.lit = u; this.light(u); }
    const p = this.pageOfChar(at ? Math.min(u.c + at, u.c1 - 1) : u.c + (u.text.length - u.text.trimStart().length));
    if (p !== this.page && (at === undefined || p > this.page)) { this.page = clamp(p, 0, this.pages - 1); this.animate(this.page * this.W); this.moved(); }
  }
  lang() { return this.info.lang; }

  listen() {
    const d = this.doc; let s = null;
    let st; d.addEventListener('selectionchange', () => { clearTimeout(st); st = setTimeout(() => {
      if (d !== this.doc) return;
      const was = this.sel; this.sel = this.readSelection();
      // Arrastrar la selección al borde puede mover el texto: se regresa a la página.
      if (this.sel && !this.busy && this.win.scrollX !== this.page * this.W) this.win.scrollTo(this.page * this.W, 0);
      if (this.sel || was) this.hooks.select(this.sel);
    }, 180); });
    const selected = () => { const x = this.win.getSelection(); return x && !x.isCollapsed; };
    d.addEventListener('touchstart', e => {
      if (e.touches.length > 1) { s = null; return; }
      const t = e.touches[0]; this.hadSel = selected(); s = { x: t.screenX, y: t.screenY, t: performance.now(), drag: false, sel: selected() };
    }, { passive: true });
    d.addEventListener('touchmove', e => {
      if (!s || s.sel || selected()) return;
      const t = e.touches[0], dx = t.screenX - s.x, dy = t.screenY - s.y;
      if (!s.drag && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) { s.drag = true; cancelAnimationFrame(this.raf); }
      if (s.drag && !this.busy) { s.dx = dx; this.win.scrollTo(this.page * this.W - dx, 0); }
    }, { passive: true });
    const end = () => {
      if (s && s.drag) {
        const v = s.dx / Math.max(1, performance.now() - s.t);
        this.dragged = performance.now();
        if (s.dx < -this.W * 0.25 || v < -0.35) this.turn(1);
        else if (s.dx > this.W * 0.25 || v > 0.35) this.turn(-1);
        else this.animate(this.page * this.W);
      }
      s = null;
    };
    d.addEventListener('touchend', end);
    d.addEventListener('touchcancel', () => { if (s && s.drag) this.animate(this.page * this.W); s = null; });
    d.addEventListener('click', e => {
      if (performance.now() - (this.dragged || -1e9) < 80) { e.preventDefault(); return; }
      const a = e.target.closest && e.target.closest('a');
      const h = a && (a.getAttribute('href') || a.getAttribute('xlink:href'));
      if (h) { e.preventDefault(); this.link(h); return; }
      if (selected()) return;
      if (this.hadSel) { this.hadSel = false; return; } // este toque solo quitó la selección
      const px = e.clientX + this.win.scrollX, hit = (this.areas || []).find(m => m.l.some(q => px >= q.x - 3 && px <= q.x + q.w + 3 && e.clientY >= q.y && e.clientY <= q.y + q.h));
      if (hit) { this.hooks.highlight(hit.id); return; }
      if (PC) { this.pcClick(e); return; }
      const x = e.clientX / this.W;
      this.hooks.tap(x < 0.28 ? -1 : x > 0.72 ? 1 : 0);
    });
    d.addEventListener('keydown', e => this.hooks.key(e));
    if (PC) this.mouse(d);
  }

  // ---------- ratón (solo en computadora)
  pcClick(e) { // los márgenes pasan página; sobre el texto se espera por si es doble clic
    clearTimeout(this.clickT);
    if (e.clientX < this.M || e.clientX > this.W - this.M) { this.hooks.tap(e.clientX < this.M ? -1 : 1); return; }
    if (e.detail < 2) this.clickT = setTimeout(() => this.hooks.tap(0), 280);
  }
  mouse(d) {
    d.addEventListener('contextmenu', e => e.preventDefault());
    d.addEventListener('focusin', e => requestAnimationFrame(() => { // Tab puede llevar a un enlace de otra página
      const b = d === this.doc && !this.busy && e.target.getClientRects()[0]; if (!b) return;
      const p = clamp(Math.floor((b.left + this.win.scrollX + 1) / this.W), 0, this.pages - 1);
      cancelAnimationFrame(this.raf); this.win.scrollTo(p * this.W, 0);
      if (p !== this.page) { this.page = p; this.moved(); }
    }));
    d.addEventListener('dblclick', e => {
      clearTimeout(this.clickT);
      const w = this.win.getSelection().toString().trim();
      if (w && e.clientX >= this.M && e.clientX <= this.W - this.M) this.hooks.word(w);
    });
    d.addEventListener('wheel', e => { // un gesto de la rueda es una página
      e.preventDefault();
      const v = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX, now = performance.now(), same = now - (this.wheelT || -1e9) < 150;
      this.wheelT = now;
      if (v && !same) this.turn(v > 0 ? 1 : -1);
    }, { passive: false });
  }

  link(h) {
    if (/^(https?|mailto):/i.test(h)) { this.hooks.external(h); return; }
    const [p, frag] = resolve(this.info.spine[this.i].path, h);
    const i = this.info.idx(p);
    if (i < 0) return;
    this.hooks.jumped(this.pos());
    this.goto({ i, frag });
  }
}
