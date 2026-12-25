// Divide un párrafo en frases para la lectura en voz alta: [[inicio, fin]]
const ABBR = /(?:^|[\s(¿¡«"])(?:Sr|Sra|Srta|Dr|Dra|Lic|Ing|Arq|Prof|Gral|Cap|Tte|Mtro|Mtra|Mr|Mrs|Ms|St|Dña|Ud|Uds|Vd|EE|UU|pág|págs|núm|vol|fig|art|cf|vs|[A-ZÁÉÍÓÚÑ])\.\s*$/;
export function sentences(text) {
  let cuts = [];
  if (window.Intl && Intl.Segmenter) for (const s of new Intl.Segmenter('es', { granularity: 'sentence' }).segment(text)) cuts.push(s.index);
  else { cuts = [0]; const re = /[.!?…]+["»”')\]]*\s+/g; let m; while ((m = re.exec(text))) cuts.push(m.index + m[0].length); }
  cuts = cuts.filter((c, i) => i === 0 || !ABBR.test(text.slice(cuts[i - 1], c)));
  const out = [];
  cuts.forEach((c, i) => {
    let a = c; const b = i + 1 < cuts.length ? cuts[i + 1] : text.length;
    while (b - a > 500) { // frases larguísimas: se cortan en una pausa natural
      const w = text.slice(a, a + 450); let k = Math.max(w.lastIndexOf('; '), w.lastIndexOf(', '), w.lastIndexOf(': ')); if (k < 120) k = w.lastIndexOf(' '); if (k < 1) k = 449;
      out.push([a, a + k + 1]); a += k + 1;
    }
    if (/[\p{L}\p{N}]/u.test(text.slice(a, b))) out.push([a, b]);
  });
  return out;
}
export const spoken = s => s.replace(/\s+/g, ' ').trim();
// Posición en el texto original que corresponde a la posición `at` del texto hablado.
export function rawIndex(raw, at) {
  let i = raw.length - raw.trimStart().length, n = 0;
  while (i < raw.length && n < at) { if (/\s/.test(raw[i])) { while (i + 1 < raw.length && /\s/.test(raw[i + 1])) i++; } i++; n++; }
  return i;
}
