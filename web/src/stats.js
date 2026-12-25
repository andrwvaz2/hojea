import { call, esc } from './native.js';
export const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const back = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return d; };
export const dur = s => { const m = Math.round(s / 60); return s > 0 && m < 1 ? '<1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
const cap = s => s[0].toUpperCase() + s.slice(1);

export class Stats {
  constructor(db) { this.db = db; this.dirty = 0; }
  day(k = dayKey()) { return this.db.days[k] || { s: 0, p: 0, b: {} }; }
  add(book, sec, pages) {
    const k = dayKey(), d = this.db.days[k] || (this.db.days[k] = { s: 0, p: 0, b: {} });
    d.s += sec; d.p += pages; d.b[book] = (d.b[book] || 0) + sec; this.last = k; this.dirty += sec + pages;
    if (this.dirty > 45) this.flush();
  }
  flush() { if (!this.dirty) return; this.dirty = 0; call('putDay', { day: this.last, data: this.db.days[this.last] }); }
  streak() { // días seguidos con al menos un minuto; hoy todavía no rompe la racha
    let n = 0, i = this.day().s >= 60 ? 0 : 1;
    while (this.day(dayKey(back(i))).s >= 60) { n++; i++; }
    return n;
  }
  best() { let b = 0, n = 0, prev = null; for (const k of Object.keys(this.db.days).sort()) { if (this.db.days[k].s < 60) continue; const t = Date.parse(k + 'T12:00:00Z'); n = prev !== null && Math.round((t - prev) / 864e5) === 1 ? n + 1 : 1; prev = t; b = Math.max(b, n); } return b; }
  series(range) {
    const f = o => new Intl.DateTimeFormat('es-MX', o);
    if (range === 'year') return Array.from({ length: 12 }, (_, i) => {
      const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(1); d.setMonth(d.getMonth() - 11 + i); const k = dayKey(d).slice(0, 7);
      return { s: Object.keys(this.db.days).filter(x => x.startsWith(k)).reduce((a, x) => a + this.db.days[x].s, 0), tick: f({ month: 'narrow' }).format(d), name: cap(f({ month: 'long', year: 'numeric' }).format(d)) };
    });
    const n = range === 'month' ? 30 : 7;
    return Array.from({ length: n }, (_, i) => { const d = back(n - 1 - i); return { s: this.day(dayKey(d)).s, tick: n === 7 ? f({ weekday: 'short' }).format(d).replace('.', '') : (n - 1 - i) % 7 === 0 ? String(d.getDate()) : '', name: cap(f({ weekday: 'long', day: 'numeric', month: 'short' }).format(d)) }; });
  }
}
// Barras de una sola serie: un color, línea base, meta punteada y valor de la barra elegida.
export function chart(list, sel, goal) {
  const top = Math.max(goal || 0, ...list.map(x => x.s), 60) * 1.08;
  return `<div class="chart" role="group" aria-label="Tiempo de lectura">${goal ? `<div class="goal" style="bottom:${goal / top * 100}%"><span>Meta</span></div>` : ''}
    ${list.map((x, i) => `<button class="bar${i === sel ? ' on' : ''}" data-act="bar" data-i="${i}" aria-label="${esc(x.name)}: ${x.s ? dur(x.s) : 'sin lectura'}"><i style="height:${x.s ? Math.max(1.5, x.s / top * 100) : 0}%"></i></button>`).join('')}</div>
    <div class="ticks" aria-hidden="true">${list.map(x => `<span>${esc(x.tick)}</span>`).join('')}</div>`;
}
