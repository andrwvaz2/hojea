// Diccionario sin conexión: definiciones y sinónimos en español, español-inglés y definiciones en inglés.
import { esc } from './native.js';
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const files = new Map();
async function load(path) { // {palabra normalizada: [[palabra, datos]]}
  if (!files.has(path)) files.set(path, (async () => {
    const r = await fetch('/dict/' + path + '.txt'), m = new Map();
    if (r.ok) for (const l of (await r.text()).split('\n')) { const [w, ...v] = l.split('\t'), k = norm(w); if (!m.has(k)) m.set(k, []); m.get(k).push([w].concat(v)); }
    return m;
  })());
  return files.get(path);
}
const shard = w => { const c = norm(w)[0] || '_'; return /[a-z]/.test(c) ? c : '_'; };
async function find(dict, w) {
  const l = (await load(`${dict}/${shard(w)}`)).get(norm(w)) || [];
  const exact = l.filter(x => x[0].toLowerCase() === w.toLowerCase()); // "papá" no es "papa"
  return exact.length ? exact : l;
}
let rules;
async function suffixes() {
  if (!rules) { rules = new Map(); for (const l of (await (await fetch('/dict/es-sufijos.txt')).text()).split('\n')) { const [add, strip, cond] = l.split('\t'); if (!rules.has(add)) rules.set(add, []); rules.get(add).push([strip, cond ? new RegExp(cond + '$') : null]); } }
  return rules;
}
// Las formas más frecuentes de los verbos irregulares no salen de las reglas de terminación.
const IRR = {};
for (const [v, f] of Object.entries({ ser: 'soy eres es somos son era eras éramos eran sido siendo sea seas seamos sean', ir: 'voy vas va vamos van iba ibas íbamos iban ido yendo vaya vayas vayamos vayan fui fue fuimos fueron fuera fuese', haber: 'he has ha hemos han había habías habíamos habían hubo hubiera hubiese hubieron haya hayas hayan habría habrían habrá habrán', estar: 'estoy está están estuvo estuve estuvieron esté estén', tener: 'tengo tiene tienes tienen tuvo tuve tuvieron tenga tengan tendrá tendría', hacer: 'hago hizo hice hicieron haga hagan hecho hará haría', decir: 'digo dice dicen dijo dije dijeron diga digan dicho diciendo dirá diría', poder: 'puedo puede pueden pudo pude pudieron pueda puedan podrá podría pudiendo', querer: 'quiero quiere quieren quiso quise quisieron quiera querría querrá', saber: 'sé supo supe supieron sepa sepan sabrá sabría', venir: 'vengo viene vienen vino vine vinieron venga vengan viniendo vendrá vendría', poner: 'pongo puso puse pusieron ponga pongan puesto pondrá pondría', ver: 'veo ve ven vio vi vieron vea vean visto veía veían', dar: 'doy dio di dieron dé den diera', salir: 'salgo salga salgan saldrá saldría', traer: 'traigo trajo traje trajeron traiga trayendo', oír: 'oigo oye oyen oyó oyeron oiga oyendo', caer: 'caigo cayó cayeron caiga cayendo', morir: 'muere mueren murió murieron muerto muriendo', dormir: 'duerme duermen durmió durmieron durmiendo', pedir: 'pide piden pidió pidieron pidiendo', sentir: 'siente sienten sintió sintieron sintiendo', volver: 'vuelve vuelven vuelto', seguir: 'sigue siguen siguió siguieron siguiendo' })) for (const w of f.split(' ')) IRR[w] = v;

async function spanish(w) { // posibles formas base
  const c = [w]; if (IRR[w]) c.push(IRR[w]);
  const r = await suffixes();
  const strip = x => { for (let k = 0; k <= Math.min(12, x.length - 1); k++) for (const [s, cond] of r.get(x.slice(x.length - k)) || []) { const b = x.slice(0, x.length - k) + s; if (b.length > 1 && (!cond || cond.test(b)) && !c.includes(b)) c.push(b); } };
  strip(w);
  // pronombres pegados: "mirándola" → "mirando" → "mirar"
  const m = /^(.{3,}(?:r|ndo|[aeiou]))(?:me|te|se|nos)?(?:l[aeo]s?|me|te|se|nos)$/.exec(w);
  if (m) { const b = m[1].normalize('NFD').replace(/\u0301/g, '').normalize('NFC'); if (!c.includes(b)) c.push(b); strip(b); }
  return c;
}
async function english(w) {
  const c = [w], irr = (await load('en-irregular')).get(w); if (irr) c.push(irr[0][1]);
  for (const [re, s] of [[/ies$/, 'y'], [/ves$/, 'f'], [/(s|x|z|ch|sh)es$/, '$1'], [/s$/, ''], [/ied$/, 'y'], [/(.)\1ed$/, '$1'], [/ed$/, 'e'], [/ed$/, ''], [/(.)\1ing$/, '$1'], [/ing$/, 'e'], [/ing$/, ''], [/(.)\1er$/, '$1'], [/er$/, ''], [/er$/, 'e'], [/est$/, ''], [/est$/, 'e'], [/'s$/, '']]) if (re.test(w)) c.push(w.replace(re, s));
  return Array.from(new Set(c)).filter(x => x.length > 1);
}
async function first(dict, forms) { for (const f of forms) { const r = await find(dict, f); if (r.length) return r; } return []; }

export async function lookup(text, lang) {
  const w = text.trim().toLowerCase().replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
  if (!w) return { word: '', html: '' };
  const es = await spanish(w), en = await english(w);
  const [def, sin, esen, enes, defs] = await Promise.all([first('es', es), first('sin', es), first('es-en', es), first('en-es', en), first('en', en)]);
  const uniq = l => Array.from(new Set(l.map(x => x[1]).join('|').split('|'))).filter(Boolean);
  const sec = (t, l, n) => (l.length ? `<section><h3>${t}${norm(l[0][0]) !== norm(w) ? ` · <b>${esc(l[0][0])}</b>` : ''}</h3><ol>${uniq(l).slice(0, n).map(x => `<li>${esc(x)}</li>`).join('')}</ol></section>` : '');
  const A = sec('Definición', def, 6) + sec('Sinónimos', sin, 6) + sec('Español a inglés', esen, 6), B = sec('Inglés a español', enes, 6) + sec('Definición en inglés', defs, 6);
  return { word: w, html: /^en/i.test(lang) ? B + A : A + B };
}
