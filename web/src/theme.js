import { Hct, TonalPalette, argbFromHex, hexFromArgb, QuantizerCelebi, Score } from '@material/material-color-utilities';

const pal = (h, c) => TonalPalette.fromHueAndChroma(h, c);

function palettes(src) {
  if (typeof src === 'object') { // colores del sistema (Material You, Android 12+)
    const t = hex => TonalPalette.fromInt(argbFromHex(hex));
    return { p: t(src.accent1), s: t(src.accent2), t: t(src.accent3), n: t(src.neutral1), v: t(src.neutral2) };
  }
  const { hue, chroma } = Hct.fromInt(argbFromHex(src));
  if (chroma < 6) return { p: pal(hue, 6), s: pal(hue, 4), t: pal(hue + 60, 12), n: pal(hue, 2), v: pal(hue, 3) };
  return { p: pal(hue, 40), s: pal(hue, 16), t: pal((hue + 60) % 360, 24), n: pal(hue, 6), v: pal(hue, 8) };
}

const LIGHT = { primary: 'p40', 'on-primary': 'p100', 'primary-container': 'p90', 'on-primary-container': 'p30',
  'secondary-container': 's90', 'on-secondary-container': 's30', 'tertiary-container': 't90', 'on-tertiary-container': 't30',
  surface: 'n98', 'surface-lowest': 'n100', 'surface-low': 'n96', 'surface-c': 'n94', 'surface-high': 'n92', 'surface-highest': 'n90',
  'on-surface': 'n10', 'on-surface-variant': 'v30', outline: 'v50', 'outline-variant': 'v80', 'inverse-surface': 'n20', 'inverse-on-surface': 'n95', 'inverse-primary': 'p80' };
const DARK = { primary: 'p80', 'on-primary': 'p20', 'primary-container': 'p30', 'on-primary-container': 'p90',
  'secondary-container': 's30', 'on-secondary-container': 's90', 'tertiary-container': 't30', 'on-tertiary-container': 't90',
  surface: 'n6', 'surface-lowest': 'n4', 'surface-low': 'n10', 'surface-c': 'n12', 'surface-high': 'n17', 'surface-highest': 'n22',
  'on-surface': 'n90', 'on-surface-variant': 'v80', outline: 'v60', 'outline-variant': 'v30', 'inverse-surface': 'n90', 'inverse-on-surface': 'n20', 'inverse-primary': 'p40' };

const cache = new Map();
export function scheme(src, dark, black) {
  const key = JSON.stringify([src, dark, black]);
  if (cache.has(key)) return cache.get(key);
  const p = palettes(src), out = {};
  for (const [k, v] of Object.entries(dark ? DARK : LIGHT)) out[k] = hexFromArgb(p[v[0]].tone(+v.slice(1)));
  out.error = dark ? '#ffb4ab' : '#ba1a1a';
  if (dark && black) Object.assign(out, { surface: '#000000', 'surface-lowest': '#000000' });
  cache.set(key, out);
  return out;
}
export const cssVars = s => Object.entries(s).map(([k, v]) => `--${k}:${v}`).join(';');

export function colorOf(canvas) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(canvas, 0, 0, 64, 64);
  const d = g.getImageData(0, 0, 64, 64).data, px = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) px.push((255 << 24 | d[i] << 16 | d[i + 1] << 8 | d[i + 2]) >>> 0);
  if (!px.length) return null;
  const q = QuantizerCelebi.quantize(px, 64);
  // Sin color aprovechable (portadas en blanco y negro) se usa la paleta de la app.
  const best = Score.score(q, { desired: 1, fallbackColorARGB: 0xff808080, filter: true })[0];
  return Hct.fromInt(best).chroma < 8 ? null : hexFromArgb(best);
}
