// Tarjetas de "Compartir mi lectura" (1080×1350): se dibujan en el teléfono, con las tipografías de la app.
import { pct } from './native.js';
const W = 1080, H = 1350, PHRASE = 'Leído con Hojea, gratis y sin anuncios', QUOTE_MAX = 420;

function lines(g, text, width, max) { // parte en renglones; las palabras larguísimas se cortan por letra
  const out = [''];
  for (const word of text.trim().split(/\s+/)) {
    const last = out[out.length - 1], joined = last ? last + ' ' + word : word;
    if (g.measureText(joined).width <= width) { out[out.length - 1] = joined; continue; }
    if (last) out.push('');
    for (const ch of word) { if (g.measureText(out[out.length - 1] + ch).width > width) out.push(''); out[out.length - 1] += ch; }
  }
  if (out.length > max) {
    out.length = max;
    let l = out[max - 1];
    while (l && g.measureText(l + '…').width > width) l = Array.from(l).slice(0, -1).join('');
    out[max - 1] = l.replace(/[\s,;:.]+$/, '') + '…';
  }
  return out;
}
function block(g, list, x, y, lh) { list.forEach((l, i) => g.fillText(l, x, y + i * lh)); return y + list.length * lh; }
function round(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

async function canvas(c, sample) {
  await Promise.all([['700 56px HjL', sample], ['400 56px HjL', sample], ['500 34px Hj', sample + PHRASE + '0123456789 %']].map(([f, t]) => document.fonts.load(f, t)));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'); g.fillStyle = c.bg; g.fillRect(0, 0, W, H); g.textAlign = 'center';
  return [cv, g];
}
function muted(g, c, font, text, y) { g.save(); g.globalAlpha = 0.72; g.fillStyle = c.fg; g.font = font; g.fillText(text, W / 2, y); g.restore(); }
function foot(g, c, p) { // barra delgada con el porcentaje en chico, y la línea de Hojea
  const x = 190, w = 600, y = 1188;
  const bar = (len, color) => { g.fillStyle = color; round(g, x, y, len, 10, 5); g.fill(); };
  bar(w, c.soft); if (p > 0) bar(Math.max(10, w * Math.min(1, p)), c.accent);
  g.save(); g.textAlign = 'left'; g.fillStyle = c.fg; g.globalAlpha = 0.8; g.font = '500 32px Hj, sans-serif'; g.fillText(pct(p), x + w + 24, y + 16); g.restore();
  muted(g, c, '500 32px Hj, sans-serif', PHRASE, 1285);
}
async function image(src) { // sin portada o si no se puede leer, devuelve null y se dibuja una tipográfica
  if (!src) return null;
  try { const im = new Image(); im.src = src; await im.decode(); return im.naturalWidth && im.naturalHeight ? im : null; } catch (e) { return null; }
}

export async function coverCard({ title, author, p, cover }, c) {
  const [cv, g] = await canvas(c, title + author), im = await image(cover);
  g.font = '700 56px HjL, serif';
  const head = lines(g, title, 900, 2), below = head.length * 66 + (author ? 52 : 0);
  const room = 1140 - 80 - 90 - below; // alto que queda para la portada
  let w = 500, h = 750;
  if (im) { w = im.naturalWidth; h = im.naturalHeight; }
  const k = Math.min(600 / w, room / h); w *= k; h *= k;
  const x = (W - w) / 2, y = 80;
  g.save(); g.shadowColor = 'rgba(0,0,0,.38)'; g.shadowBlur = 48; g.shadowOffsetY = 22; g.fillStyle = c.soft; round(g, x, y, w, h, 20); g.fill(); g.restore();
  g.save(); round(g, x, y, w, h, 20); g.clip();
  if (im) g.drawImage(im, x, y, w, h);
  else {
    g.fillStyle = c.onSoft; g.font = `700 ${w * 0.11}px HjL, serif`;
    const t = lines(g, title, w * 0.82, 5), lh = w * 0.135, top = y + h / 2 - (t.length * lh + (author ? lh : 0)) / 2 + lh * 0.8;
    const end = block(g, t, W / 2, top, lh);
    if (author) { g.font = `500 ${w * 0.064}px Hj, sans-serif`; g.fillText(lines(g, author, w * 0.82, 1)[0], W / 2, end + lh * 0.35); }
  }
  g.restore();
  g.fillStyle = c.fg; g.font = '700 56px HjL, serif';
  const end = block(g, head, W / 2, y + h + 100, 66);
  if (author) { g.font = '500 34px Hj, sans-serif'; muted(g, c, g.font, lines(g, author, 900, 1)[0], end + 2); }
  foot(g, c, p);
  return cv;
}

export async function quoteCard({ title, author, p }, quote, c) {
  let q = quote.replace(/\u00ad/g, '').replace(/\s+/g, ' ').trim();
  if (q.length > QUOTE_MAX) q = q.slice(0, QUOTE_MAX).replace(/\s+\S*$/, '').replace(/[\s,;:.]+$/, '') + '…';
  const [cv, g] = await canvas(c, q + title + author);
  let size, t;
  for (size of [68, 60, 52, 46]) { g.font = `400 ${size}px HjL, serif`; t = lines(g, `“${q}”`, 880, 99); if (t.length * size * 1.42 <= 800) break; }
  const lh = size * 1.42, max = Math.floor(800 / lh);
  if (t.length > max) { t = lines(g, `“${q}`, 860, max); t[max - 1] = t[max - 1].replace(/…?$/, '…”'); }
  g.fillStyle = c.fg;
  block(g, t, W / 2, 500 - (t.length * lh) / 2 + size * 0.9, lh); // centrada en la zona alta
  g.fillStyle = c.accent; round(g, W / 2 - 40, 955, 80, 6, 3); g.fill();
  g.fillStyle = c.fg; g.font = '700 40px HjL, serif';
  const end = block(g, lines(g, title, 880, 2), W / 2, 1035, 50);
  if (author) { g.font = '500 32px Hj, sans-serif'; muted(g, c, g.font, lines(g, author, 880, 1)[0], end + 2); }
  foot(g, c, p);
  return cv;
}
