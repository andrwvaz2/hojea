// Buscar dentro del libro: sin distinguir mayúsculas ni acentos, conservando las posiciones del texto.
const fold = s => s.replace(/[\s\S]/g, c => (/\s/.test(c) ? ' ' : c.normalize('NFD')[0].toLowerCase()[0]));
export const LIMIT = 100;
export function matches(text, query, max = LIMIT) {
  const q = fold(query).trim().replace(/ +/g, ' ');
  if (q.length < 2) return [];
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, ' +'), 'g'), hay = fold(text), out = [];
  const tidy = s => s.replace(/\s+/g, ' ');
  let m;
  while (out.length < max && (m = re.exec(hay))) {
    const a = m.index, b = a + m[0].length;
    out.push({ c: a, len: b - a, before: tidy(text.slice(Math.max(0, a - 40), a)), hit: tidy(text.slice(a, b)), after: tidy(text.slice(b, b + 60)) });
  }
  return out;
}
