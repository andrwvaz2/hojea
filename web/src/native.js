// Puente con la parte nativa (Kotlin). Todas las llamadas son síncronas y locales.
export function call(method, args = {}) {
  const r = JSON.parse(window.Native.call(method, JSON.stringify(args)));
  if (r.err !== undefined) throw new Error(r.err);
  return r.ok;
}
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const pct = p => Math.round(p * 100) + ' %';
