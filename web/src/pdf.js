import { clamp } from './native.js';
import { sentences } from './sentences.js';
import { matches, LIMIT } from './find.js';

let lib;
async function pdfjs() {
  if (lib) return lib;
  const src = '/pdf/pdf.min.mjs';
  lib = await import(src);
  // El worker va como blob para no depender de cómo cada WebView intercepta los workers.
  const code = await (await fetch('/pdf/pdf.worker.min.mjs')).blob();
  lib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  return lib;
}

export async function openPdf(book, onPassword) {
  const L = await pdfjs();
  class Local extends L.PDFDataRangeTransport { // lee solo los trozos necesarios del archivo
    async requestDataRange(a, b) {
      const r = await fetch(`/raw/${book.id}/${a}-${b}`);
      this.onDataRange(a, new Uint8Array(await r.arrayBuffer()));
    }
  }
  const task = L.getDocument({ range: new Local(book.size, null), length: book.size, rangeChunkSize: 262144,
    disableAutoFetch: true, disableStream: true, isEvalSupported: false, useWorkerFetch: false, enableXfa: false,
    cMapUrl: '/pdf/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdf/standard_fonts/' });
  if (onPassword) task.onPassword = (set, reason) => onPassword(set, reason === L.PasswordResponses.INCORRECT_PASSWORD, () => task.destroy());
  return task.promise;
}

export async function pdfMeta(book) {
  const doc = await openPdf(book);
  try {
    const m = await doc.getMetadata().catch(() => ({ info: {} }));
    const page = await doc.getPage(1), v = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 480 / v.width });
    const c = document.createElement('canvas');
    c.width = 480; c.height = Math.min(960, Math.round(vp.height));
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    const clean = s => (typeof s === 'string' ? s.replace(/\0/g, '').trim() : '');
    let title = clean(m.info && m.info.Title);
    if (/^(untitled|sin t[ií]tulo|document\d*|microsoft word)|\.(docx?|indd|qxd|tex|dvi|pdf)$/i.test(title) || title.length < 3) title = '';
    let author = clean(m.info && m.info.Author);
    if (/^(anonymous|unknown|user|admin)$/i.test(author)) author = '';
    return { title, author, canvas: c, pages: doc.numPages };
  } finally { doc.loadingTask.destroy(); }
}

const GAP = 10;
export class PdfView {
  constructor(stage, book, hooks) { this.stage = stage; this.book = book; this.hooks = hooks; this.z = 1; this.toc = []; this.live = new Map(); }

  async start() { // devuelve la proporción de la primera página
    this.doc = await openPdf(this.book, this.hooks.password);
    this.n = this.doc.numPages;
    const v = (await this.doc.getPage(1)).getViewport({ scale: 1 });
    return v.height / v.width;
  }

  async open(pos) {
    const first = await this.start();
    this.sizes = new Array(this.n).fill(first); // se corrige al llegar a cada página
    this.known = new Set([0]);
    this.box = document.createElement('div'); this.box.className = 'pdf';
    this.strip = document.createElement('div'); this.strip.className = 'strip';
    this.box.appendChild(this.strip); this.stage.appendChild(this.box);
    this.layout();
    this.listen();
    this.goto(pos || { page: 1 });
    this.outline().then(() => this.hooks.move(true));
  }

  destroy() { this.dead = true; clearTimeout(this.timer); for (const k of Array.from(this.live.keys())) this.drop(k); if (this.box) this.box.remove(); if (this.doc && this.doc.loadingTask) this.doc.loadingTask.destroy(); if (this.onSel) document.removeEventListener('selectionchange', this.onSel); }

  async outline() {
    const raw = await this.doc.getOutline().catch(() => null), out = [];
    const walk = async (l, depth) => {
      for (const o of l) {
        if (this.dead || out.length > 1500) return;
        try {
          const d = typeof o.dest === 'string' ? await this.doc.getDestination(o.dest) : o.dest;
          if (d) {
            const page = typeof d[0] === 'number' ? d[0] + 1 : await this.doc.getPageIndex(d[0]) + 1;
            out.push({ label: o.title.trim(), depth: Math.min(depth, 3), page });
          }
        } catch (e) { /* destino roto */ }
        if (o.items && o.items.length) await walk(o.items, depth + 1);
      }
    };
    if (raw) await walk(raw, 0);
    this.toc = out;
  }

  layout() {
    const o = this.hooks.style();
    this.W = this.stage.clientWidth; this.H = this.stage.clientHeight;
    this.box.style.background = o.bg;
    this.box.classList.toggle('night', o.night && !this.plain);
    this.w = Math.round(Math.min(this.W, 1100) * this.z);
    this.padT = o.top; this.tops = []; let y = this.padT;
    for (let i = 0; i < this.n; i++) { this.tops.push(y); y += Math.round(this.sizes[i] * this.w) + GAP; }
    this.strip.style.height = y + o.bottom + 'px';
    this.strip.style.width = Math.max(this.W, this.w) + 'px';
    this.x0 = Math.max(0, (this.W - this.w) / 2);
    for (const [i, p] of this.live) this.place(i, p.el);
  }
  place(i, el) { el.style.cssText = `top:${this.tops[i]}px;left:${this.x0}px;width:${this.w}px;height:${Math.round(this.sizes[i] * this.w)}px;--scale-factor:${this.pt && this.pt[i] ? this.w / this.pt[i] : 1}`; }

  at(y) { let lo = 0, hi = this.n - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.tops[m] <= y) lo = m; else hi = m - 1; } return lo; }

  draw() {
    if (this.dead) return;
    const a = this.at(this.box.scrollTop - this.H * 0.6), b = this.at(this.box.scrollTop + this.H * 1.8);
    for (const k of Array.from(this.live.keys())) if (k < a || k > b) this.drop(k);
    for (let i = a; i <= b; i++) this.show(i);
  }
  drop(i) { const p = this.live.get(i); if (!p) return; this.live.delete(i); if (p.task) p.task.cancel(); p.el.remove(); for (const c of p.el.querySelectorAll('canvas')) c.width = c.height = 0; }

  async show(i) {
    let p = this.live.get(i);
    if (!p) { const el = document.createElement('div'); el.className = 'page'; p = { el, w: 0 }; this.live.set(i, p); this.place(i, el); this.strip.appendChild(el); }
    if (p.w === this.w) return;
    const w = p.w = this.w;
    try { await this.paint(i, p, w); this.paintPage(i); } catch (e) {
      if (e && e.name === 'RenderingCancelledException') return;
      if (!this.dead) { console.warn('página', i + 1, e && e.message); p.el.classList.add('broken'); }
    }
  }
  fix(i, r) { if (this.known.has(i)) return; this.known.add(i); if (Math.abs(r - this.sizes[i]) > 0.002) this.keep(() => { this.sizes[i] = r; }); }

  async paint(i, p, w) {
      const page = await this.doc.getPage(i + 1);
      if (this.live.get(i) !== p || p.w !== w) return;
      const v = page.getViewport({ scale: 1 }), r = v.height / v.width;
      (this.pt = this.pt || {})[i] = v.width;
      this.fix(i, r); this.place(i, p.el);
      // Tope de ~12 MP por página: más que eso puede agotar la memoria del teléfono.
      const px = Math.min(w * (window.devicePixelRatio || 1), Math.sqrt(12e6 / r), 4096 / Math.max(1, r));
      const vp = page.getViewport({ scale: px / v.width }), c = document.createElement('canvas');
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      if (p.task) p.task.cancel();
      p.task = page.render({ canvasContext: c.getContext('2d', { alpha: false }), viewport: vp });
      await p.task.promise;
      p.task = null;
      if (this.live.get(i) !== p || p.w !== w) return;
      const old = p.el.querySelector('canvas');
      if (old) { old.replaceWith(c); old.width = old.height = 0; } else p.el.insertBefore(c, p.el.firstChild);
      this.links(page, p.el);
      if (!p.text) { // capa invisible de texto: permite seleccionar, subrayar y buscar en el diccionario
        p.text = true; const t = document.createElement('div'); t.className = 'textLayer'; p.el.appendChild(t);
        await new lib.TextLayer({ textContentSource: page.streamTextContent(), container: t, viewport: v }).render();
      }
  }

  // ---------- subrayados y selección (rectángulos en proporción de la página)
  paintPage(i) {
    const p = this.live.get(i); if (!p) return;
    for (const o of Array.from(p.el.querySelectorAll('.hl'))) o.remove();
    for (const m of this.hooks.marks()) if (m.kind === 'hl') for (const a of m.areas) if (a.page === i + 1) {
      const g = document.createElement('div'); g.className = 'hl'; g.style.color = this.hooks.color(m.color);
      for (const [x, y, w, h] of a.r) { const d = document.createElement('i'); d.style.cssText = `left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%`; g.appendChild(d); }
      const c = p.el.querySelector('canvas'); p.el.insertBefore(g, c ? c.nextSibling : null);
    }
  }
  paintMarks() { for (const i of this.live.keys()) this.paintPage(i); }
  readSelection() {
    const g = window.getSelection(); if (!g || g.isCollapsed || !g.rangeCount || !this.box.contains(g.anchorNode)) return null;
    const text = g.toString().replace(/-\n(?=[a-záéíóúñ])/g, '').replace(/\s+/g, ' ').trim(), r = g.getRangeAt(0); if (!text) return null;
    const areas = [], q = document.createRange();
    for (const [i, p] of Array.from(this.live).sort((a, b) => a[0] - b[0])) {
      const t = p.el.querySelector('.textLayer'); if (!t || !r.intersectsNode(t)) continue;
      const o = p.el.getBoundingClientRect(), l = [], w = document.createTreeWalker(t, 4); let n;
      while ((n = w.nextNode())) {
        if (!r.intersectsNode(n) || !n.data.trim()) continue;
        q.selectNodeContents(n); if (n === r.startContainer) q.setStart(n, r.startOffset); if (n === r.endContainer) q.setEnd(n, r.endOffset);
        for (const c of q.getClientRects()) if (c.width > 0.5) l.push([(c.left - o.left) / o.width, (c.top - o.top) / o.height, c.width / o.width, c.height / o.height].map(z => +z.toFixed(4)));
      }
      if (l.length) areas.push({ page: i + 1, r: l });
    }
    if (!areas.length) return null;
    const page = areas[0].page;
    return { text, areas, low: r.getBoundingClientRect().bottom > this.H - 170, pos: { page, y: Math.max(0, areas[0].r[0][1] - 0.05) }, progress: this.n === 1 ? 1 : (page - 1) / (this.n - 1) };
  }
  clearSelection() { window.getSelection().removeAllRanges(); this.sel = null; this.hooks.select(null); }

  // ---------- lectura en voz alta, página por página
  async units() {
    const n = this.voicePage = this.voicePage || this.page();
    const t = await (await this.doc.getPage(n)).getTextContent();
    const s = t.items.map(x => (x.str || '') + (x.hasEOL ? '\n' : '')).join('').replace(/-\n(?=[a-záéíóúñ])/g, '').replace(/([.!?:])\n/g, '$1 \n').replace(/\n/g, ' ');
    return sentences(s).map(([a, b]) => ({ text: s.slice(a, b), page: n }));
  }
  unitHere() { return 0; }
  async search(q, add, alive) {
    let n = 0;
    for (let i = 1; i <= this.n && n < LIMIT && alive(); i++) {
      const t = await (await this.doc.getPage(i)).getTextContent();
      const hits = matches(t.items.map(x => (x.str || '') + (x.hasEOL ? '\n' : '')).join('').replace(/-\n(?=[a-záéíóúñ])/g, ''), q, LIMIT - n);
      n += hits.length;
      add(hits.map(h => Object.assign(h, { where: 'Página ' + i, pos: { page: i } })), i / this.n);
    }
  }
  reveal(h) { this.goto(h.pos); }
  async nextPart() { if (this.voicePage >= this.n) return false; this.voicePage++; return true; }
  showUnit(u) { if (!u) { this.voicePage = 0; return; } if (u.page !== this.shownVoice) { this.shownVoice = u.page; if (this.page() !== u.page) this.goto({ page: u.page }); } }
  lang() { return 'es-MX'; }

  async links(page, el) {
    const old = el.querySelectorAll('a'); for (const a of old) a.remove();
    const v = page.getViewport({ scale: 1 });
    for (const an of await page.getAnnotations().catch(() => [])) {
      if (an.subtype !== 'Link' || !(an.url || an.dest)) continue;
      const [x1, y1, x2, y2] = v.convertToViewportRectangle(an.rect), a = document.createElement('a');
      a.style.cssText = `left:${Math.min(x1, x2) / v.width * 100}%;top:${Math.min(y1, y2) / v.height * 100}%;width:${Math.abs(x2 - x1) / v.width * 100}%;height:${Math.abs(y2 - y1) / v.height * 100}%`;
      a.addEventListener('click', async e => {
        e.stopPropagation();
        if (an.url) { this.hooks.external(an.url); return; }
        try {
          const d = typeof an.dest === 'string' ? await this.doc.getDestination(an.dest) : an.dest;
          const n = typeof d[0] === 'number' ? d[0] : await this.doc.getPageIndex(d[0]);
          this.hooks.jumped(this.pos()); this.goto({ page: n + 1 });
        } catch (x) { /* destino roto */ }
      });
      el.appendChild(a);
    }
  }

  // Ejecuta un cambio de medidas conservando el punto (fx, fy) de la pantalla en su lugar.
  keep(change, fx = this.W / 2, fy = this.padT + 1) {
    const y = this.box.scrollTop + fy, i = this.at(y), h = this.sizes[i] * this.w;
    const ry = (y - this.tops[i]) / h, rx = (this.box.scrollLeft + fx - this.x0) / this.w;
    change(); this.layout();
    this.box.scrollTop = this.tops[i] + ry * this.sizes[i] * this.w - fy;
    this.box.scrollLeft = this.x0 + rx * this.w - fx;
  }
  zoom(z, fx = this.W / 2, fy = this.H / 2) { this.keep(() => { this.z = clamp(z, 1, 5); }, fx, fy); this.later(); this.hooks.move(true); }
  later() { clearTimeout(this.timer); this.timer = setTimeout(() => this.draw(), 90); }

  listen() {
    const b = this.box; let last = 0, tap = null, pinch = null, st, had = false;
    this.onSel = () => { clearTimeout(st); st = setTimeout(() => { if (this.dead) return; const was = this.sel; this.sel = this.readSelection(); if (this.sel || was) this.hooks.select(this.sel); }, 180); };
    document.addEventListener('selectionchange', this.onSel);
    b.addEventListener('touchstart', () => { const g = window.getSelection(); had = !!g && !g.isCollapsed; }, { passive: true });
    b.addEventListener('scroll', () => {
      if (pinch) return;
      if (performance.now() - last > 60) { last = performance.now(); this.draw(); } else this.later();
      this.hooks.move();
    }, { passive: true });
    const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    b.addEventListener('touchstart', e => { if (e.touches.length === 2) pinch = { d: dist(e.touches), z: this.z }; }, { passive: true });
    b.addEventListener('touchmove', e => {
      if (!pinch || e.touches.length !== 2) return;
      if (e.cancelable) e.preventDefault();
      const t = e.touches;
      this.keep(() => { this.z = clamp(pinch.z * dist(t) / pinch.d, 1, 5); }, (t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2);
    }, { passive: false });
    const end = e => { if (pinch && e.touches.length < 2) { pinch = null; this.pinched = performance.now(); this.draw(); this.hooks.move(); } };
    b.addEventListener('touchend', end); b.addEventListener('touchcancel', end);
    b.addEventListener('click', e => {
      if (performance.now() - (this.pinched || -1e9) < 350) return;
      const g = window.getSelection(); if (g && !g.isCollapsed) return;
      if (had) { had = false; return; }
      for (const [i, p] of this.live) {
        const o = p.el.getBoundingClientRect(), x = (e.clientX - o.left) / o.width, y = (e.clientY - o.top) / o.height;
        if (x < 0 || y < 0 || x > 1 || y > 1) continue;
        const m = this.hooks.marks().find(k => k.kind === 'hl' && k.areas.some(a => a.page === i + 1 && a.r.some(q => x >= q[0] - 0.005 && x <= q[0] + q[2] + 0.005 && y >= q[1] && y <= q[1] + q[3])));
        if (m) { this.hooks.highlight(m.id); return; }
      }
      if (tap) { clearTimeout(tap); tap = null; this.zoom(this.z > 1.05 ? 1 : 2.2, e.clientX, e.clientY); return; }
      tap = setTimeout(() => { tap = null; this.hooks.tap(0); }, 260);
    });
  }

  turn(d) { this.box.scrollTo({ top: this.box.scrollTop + d * (this.H - this.padT - 40), behavior: 'smooth' }); }
  page() {
    if (this.box.scrollTop + this.H >= this.strip.offsetHeight - 4) return this.n;
    return this.at(this.box.scrollTop + this.padT + this.H * 0.2) + 1;
  }
  pos() { const i = this.at(this.box.scrollTop + this.padT + 1); return { page: i + 1, y: Math.max(0, (this.box.scrollTop + this.padT - this.tops[i]) / (this.sizes[i] * this.w)) }; }
  goto(t) {
    const i = clamp(t.page, 1, this.n) - 1;
    this.box.scrollTop = this.tops[i] + (t.y || 0) * this.sizes[i] * this.w - this.padT;
    this.draw(); this.hooks.move();
  }
  progress() { return this.n === 1 ? 1 : (this.page() - 1) / (this.n - 1); }
  target(p) { return 1 + Math.round(p * (this.n - 1)); }
  seek(p) { this.goto({ page: this.target(p) }); }
  tocIndex() { let r = -1; const p = this.page(); this.toc.forEach((t, k) => { if (t.page <= p) r = k; }); return r; }
  section() { const t = this.toc[this.tocIndex()]; return t ? t.label : ''; }
  label() { return `Página ${this.page()} de ${this.n}`; }
  seekLabel(p) { return `Página ${this.target(p)}`; }
  hasMark(m) { return m.pos.page === this.page(); }
  markPos() { const p = this.page(), q = this.pos(); return q.page === p ? q : { page: p, y: 0 }; }
  snippet() { return ''; }
  restyle() { this.keep(() => {}); this.draw(); this.hooks.move(true); }
}
