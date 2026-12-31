// Puente con Rust: ofrece a la interfaz lo mismo que MainActivity.kt en Android. Las llamadas son síncronas y locales.
if (window.top === window) {
  const rust = (m, j) => { const x = new XMLHttpRequest(); x.open('POST', '/__call', false); x.send(m + '\n' + j); return x.responseText; };
  const dark = matchMedia('(prefers-color-scheme: dark)');
  let env;
  const own = {
    ready: () => (env = Object.assign({ dark: dark.matches, insets: { t: 0, b: 0, l: 0, r: 0 }, fontScale: 1 }, JSON.parse(rust('ready', '{}')).ok)),
    back: () => true, bars: () => true, tts: () => true,
    copy: a => { const t = document.createElement('textarea'), f = document.activeElement; t.value = a.text; document.body.appendChild(t); t.select(); const ok = document.execCommand('copy'); t.remove(); if (f) f.focus(); return ok; },
  };
  dark.addEventListener('change', () => { if (env) window.onNative('config', Object.assign(env, { dark: dark.matches })); });
  window.Native = { pc: true, webkit: !window.chrome, call: (m, j) => (own[m] ? JSON.stringify({ ok: own[m](JSON.parse(j)) }) : rust(m, j)) };
}
