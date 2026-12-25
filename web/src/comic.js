// Cómics CBZ: las páginas son imágenes; comparte desplazamiento, zoom y marcadores con el visor de PDF.
import { call } from './native.js';
import { url } from './epub.js';
import { PdfView } from './pdf.js';
const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
export const pages = id => Object.keys(call('entries', { id })).filter(n => /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(n) && !/(^|\/)(\.|__MACOSX)/.test(n)).sort(collator.compare);
export async function comicMeta(b) {
  const l = pages(b.id), im = new Image(); im.src = url(b.id, l[0]); await im.decode();
  let title = '', author = '';
  const x = Object.keys(call('entries', { id: b.id })).find(n => /(^|\/)ComicInfo\.xml$/i.test(n));
  if (x) try {
    const d = new DOMParser().parseFromString(await (await fetch(url(b.id, x))).text(), 'application/xml'), g = t => { const e = d.querySelector(t); return e ? e.textContent.trim() : ''; };
    title = [g('Series') + (g('Number') ? ' #' + g('Number') : ''), g('Title')].filter(Boolean).join(': '); author = g('Writer');
  } catch (e) { /* sin datos */ }
  return { title, author, img: im };
}
export class ComicView extends PdfView {
  async start() {
    this.list = pages(this.book.id); this.n = this.list.length; this.doc = {}; this.plain = true;
    if (!this.n) throw new Error('vacío');
    const im = await this.image(0); return im.naturalHeight / im.naturalWidth;
  }
  async image(i) { const im = new Image(); im.src = url(this.book.id, this.list[i]); await im.decode(); return im; }
  async paint(i, p) {
    if (p.el.firstChild) return;
    const im = await this.image(i); if (this.live.get(i) !== p) return;
    this.fix(i, im.naturalHeight / im.naturalWidth); im.alt = `Página ${i + 1}`; im.draggable = false; p.el.appendChild(im);
  }
  async outline() {}
  async units() { return []; }
}
