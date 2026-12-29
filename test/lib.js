const { chromium } = require('playwright');
const B = process.env.BASE || 'http://localhost:8765', F = __dirname + '/files/';
exports.B = B;
exports.start = async (opt = {}) => {
  const br = await chromium.launch(); const ctx = await br.newContext({ viewport: opt.vp || { width: 412, height: 915 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'es-MX', reducedMotion: opt.rm && !process.env.ANIM ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage(); const errs = [], native = [], ext = [];
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text() + ' @' + (m.location().url || '')); }); page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  page.on('request', r => { if (!/^(blob:|data:)/.test(r.url()) && !r.url().startsWith(B)) ext.push(r.url()); });
  await page.exposeFunction('__log', (m, j) => native.push([m, JSON.parse(j)]));
  await page.addInitScript(env => { if (window.top !== window) { return; }
    window.__env = env; window.__said = [];
    // Motor de voz simulado: emite los mismos eventos que Speech.kt
    let q = [], run = 0; const say = d => window.onNative('tts', d);
    const loop = async g => { while (g === run) { const u = q.shift(); if (!u) { await new Promise(r => setTimeout(r, 5)); continue; } say({ start: u.id }); window.__said.push(u.text); for (let a = 0; a < u.text.length && g === run; a += 40) { await new Promise(r => setTimeout(r, window.__slow || 6)); if (g === run) say({ range: u.id, at: a }); } if (g === run) say({ done: u.id }); } };
    const tts = a => setTimeout(() => {
      if (a.cmd === 'voices') { if (window.__nottss) say({ err: 'motor' }); else say({ voices: [{ name: 'v1', place: 'México' }, { name: 'v2', place: 'Estados Unidos' }], lang: a.lang }); }
      else if (a.cmd === 'speak') { if (window.__nottss) return; if (a.flush) { q = a.items; loop(++run); } else q.push(...a.items); }
      else if (a.cmd !== 'settings') { run++; q = []; } }, 0);
    window.Native = { call(m, j) { if (['pickFiles', 'pickFolder', 'openUrl', 'bars', 'back', 'tts', 'copy', 'share', 'shareImage', 'define'].includes(m)) { window.__log(m, j); if (m === 'tts') tts(JSON.parse(j)); return '{"ok":true}'; } if (m === 'ready') return JSON.stringify({ ok: window.__env });
      const x = new XMLHttpRequest(); x.open('POST', '/__call', false); x.send(m + '\n' + j); return x.responseText; } };
  }, Object.assign({ dark: false, insets: { t: 32, b: 20, l: 0, r: 0 }, fontScale: 1, version: '1.0.0' }, opt.env));
  await page.goto(B + '/');
  const imp = async (files, open) => { let added = 0, dup = 0, bad = 0, last;
    for (const f of files) { const r = await (await ctx.request.post(B + '/__import', { data: F + f })).json(); if (r.book) { added++; last = r.book.id; await page.evaluate(b => onNative('book', b), r.book); } else if (r.dup) { dup++; last = r.dup; } else bad++; }
    await page.evaluate(d => onNative('importDone', d), Object.assign({ added, dup, bad }, open ? { open: last } : {})); return { added, dup, bad, last }; };
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i })) });
  const swipe = async (x1, y1, x2, y2, n = 8) => { await touch('touchStart', [[x1, y1]]); for (let i = 1; i <= n; i++) { await touch('touchMove', [[x1 + (x2 - x1) * i / n, y1 + (y2 - y1) * i / n]]); await page.waitForTimeout(12); } await touch('touchEnd', []); };
  const shot = n => page.screenshot({ path: __dirname + '/shots/' + n + '.png' });
  const state = async () => (await (await ctx.request.post(B + '/__call', { data: 'state\n{}' })).json()).ok;
  return { br, ctx, page, errs, native, ext, imp, touch, swipe, shot, state };
};
