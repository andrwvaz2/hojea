// Usa la app instalada en un emulador: toques reales con adb y revisión del WebView por DevTools.
const { execFileSync } = require('child_process'); const fs = require('fs'); const path = require('path');
const PKG = 'io.github.andrwvaz2.hojea', OUT = path.join(__dirname, 'emulador'), ROOT = path.join(__dirname, '..'); fs.mkdirSync(OUT, { recursive: true });
let ok = 0, bad = 0; const T = (n, c, x) => { c ? ok++ : bad++; console.log((c ? '  ok   ' : ' FALLA ') + n + (c || x === undefined ? '' : ' → ' + JSON.stringify(x))); return !!c; };
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1 << 28, timeout: 120000 }).toString(), sh = c => adb('shell', c), w = ms => new Promise(r => setTimeout(r, ms));
const shot = n => fs.writeFileSync(path.join(OUT, n + '.png'), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }));
const until = async (f, ms = 20000) => { const t = Date.now(); let r; do { try { r = await f(); } catch (e) { r = null; } if (r) return r; await w(400); } while (Date.now() - t < ms); return r; };
const pid = () => { try { return sh(`pidof ${PKG}`).trim(); } catch (e) { return ''; } };
const front = () => (sh('dumpsys activity activities').match(/(?:mResumedActivity|topResumedActivity|ResumedActivity)[^\n]*/) || [''])[0];
function nodes() { // pantalla vista por accesibilidad (selector de archivos y diálogos del sistema)
  sh('uiautomator dump /data/local/tmp/ui.xml >/dev/null 2>&1 || true'); const x = sh('cat /data/local/tmp/ui.xml');
  return Array.from(x.matchAll(/<node [^>]*>/g), m => { const g = k => (new RegExp(` ${k}="([^"]*)"`).exec(m[0]) || [, ''])[1], b = g('bounds').match(/\d+/g).map(Number); return { text: g('text'), desc: g('content-desc'), pkg: g('package'), x: (b[0] + b[2]) >> 1, y: (b[1] + b[3]) >> 1 }; });
}
const tapText = async (re, ms) => { const n = await until(() => nodes().find(n => re.test(n.text) || re.test(n.desc)), ms); if (!n) throw new Error('no aparece ' + re); sh(`input tap ${n.x} ${n.y}`); await w(700); };
let ws, seq = 0; const calls = new Map();
// Conexión directa al protocolo de DevTools: funciona igual en WebViews viejos y nuevos.
const page = { evaluate: (f, a) => new Promise((ok, no) => {
  if (!ws || ws.readyState !== 1) return no(new Error('sin conexión con la app'));
  const id = ++seq, t = setTimeout(() => { calls.delete(id); no(new Error('la app no responde')); }, 15000);
  calls.set(id, m => { clearTimeout(t); const r = m.result; if (m.error || r.exceptionDetails) no(new Error(m.error ? m.error.message : (r.exceptionDetails.exception || {}).description || r.exceptionDetails.text)); else ok(r.result.value); });
  ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(${f})(${JSON.stringify(a === undefined ? null : a)})`, returnByValue: true, awaitPromise: true } }));
}) };
async function attach() {
  if (ws) ws.close();
  const target = await until(async () => {
    const p = pid(); if (!p) return null; adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${p}`);
    return (await (await fetch('http://127.0.0.1:9333/json')).json()).find(t => t.type === 'page' && /appassets/.test(t.url));
  }, 40000);
  if (!target) throw new Error('no hay DevTools en el WebView');
  ws = new WebSocket(`ws://127.0.0.1:9333/devtools/page/${target.id}`); ws.onmessage = e => { const m = JSON.parse(e.data), c = calls.get(m.id); if (c) { calls.delete(m.id); c(m); } };
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('DevTools rechazó la conexión')); });
  await until(() => page.evaluate(() => !!document.querySelector('#main'))); lastPid = pid();
}
let lastPid = '';
const js = async (f, a) => { // si Android cerró o recreó la app en segundo plano, se vuelve a conectar y queda anotado
  if (!ws || ws.readyState !== 1) { const p = pid(); console.log(`        (reconexión: proceso ${lastPid} → ${p || 'ninguno'})`); if (!p) { console.log(sh('logcat -d -v brief | grep -iE "io.github.andrwvaz2|FATAL|lowmemory|am_kill|am_proc_died" | tail -15')); launch(); } await attach(); }
  return page.evaluate(f, a);
}, text = s => js(s => (document.querySelector(s) || {}).innerText || '', s);
const tapEl = async s => { // toque real en pantalla sobre un elemento de la interfaz
  const p = await until(() => js(s => { const e = document.querySelector(s); if (!e) return null; e.scrollIntoView({ block: e.matches('.card,.row') ? 'center' : 'nearest' }); const r = e.getBoundingClientRect(); return r.width ? [(r.left + r.width / 2) * devicePixelRatio, (r.top + r.height / 2) * devicePixelRatio] : null; }, s));
  if (!p) throw new Error('no está ' + s); await w(350); sh(`input tap ${Math.round(p[0])} ${Math.round(p[1])}`); await w(700);
};
const size = () => js(() => [innerWidth * devicePixelRatio, innerHeight * devicePixelRatio]);
const back = async () => { sh('input keyevent 4'); await w(900); };
const picker = () => until(() => /documentsui/i.test(front()) && nodes().some(n => /documentsui/i.test(n.pkg)), 30000);
const launch = () => sh(`am start -W -n ${PKG}/.MainActivity`);
const home = async () => { for (let i = 0; i < 6 && front().includes('documentsui'); i++) await back(); };
const section = async (n, f) => { console.log(n); try { await f(); } catch (e) { bad++; console.log(' FALLA ' + n + ' → ' + e.message.split('\n')[0]); try { shot('falla-' + n.replace(/\W+/g, '-')); await home(); } catch (x) {} } };
const centre = async () => { const [W, H] = await size(); sh(`input tap ${W / 2 | 0} ${H * 0.62 | 0}`); await w(800); };

(async () => {
  const api = +sh('getprop ro.build.version.sdk'); console.log('Android API', api, '| WebView', (sh('dumpsys webviewupdate').match(/Current WebView package[^\n]*/) || [''])[0]);
  // Avisos de otras apps que no responden; los fallos de Hojea se buscan en el registro.
  sh('settings put global hide_error_dialogs 1');
  // Recién creado, el emulador actualiza los servicios de Google y eso reinicia apps ajenas a media prueba.
  sh('cmd connectivity airplane-mode enable 2>/dev/null; svc wifi disable; svc data disable; true');
  { let last = '', since = Date.now(); await until(() => { let p = ''; try { p = sh('pidof com.google.android.gms.persistent').trim(); } catch (e) {} if (p !== last) { last = p; since = Date.now(); } return Date.now() - since > 45000; }, 240000); }
  for (let i = 0; i < 4; i++) { const n = nodes().find(n => /^(close app|cerrar app)$/i.test(n.text)); if (!n) break; console.log('        (se cierra un aviso del emulador)'); sh(`input tap ${n.x} ${n.y}`); await w(3000); }
  sh('logcat -c'); sh('settings put system screen_off_timeout 1800000'); sh('svc power stayon true'); sh('settings put secure immersive_mode_confirmations confirmed');
  await until(() => { sh('mkdir -p /sdcard/Download /sdcard/Documents/Libros/sub && touch /sdcard/Download/x && rm /sdcard/Download/x'); return true; }, 60000);
  const files = ['trenes.epub', 'kindle_nuevo.azw3', 'kindle_viejo.mobi', 'faro.fb2', 'camino.txt', 'comic.cbz', 'manual.pdf', 'english.txt'];
  for (const f of files) { adb('push', path.join(__dirname, 'files', f), '/sdcard/Download/' + f); if (!/trenes|english/.test(f)) sh(`cp /sdcard/Download/${f} /sdcard/Documents/Libros/${/manual/.test(f) ? 'sub/' : ''}`); }
  try { sh('content call --method scan_volume --uri content://media --arg external_primary'); } catch (e) {}

  await section('Instalación', async () => {
    T('el APK normal se instala', /Success/.test(adb('install', '-r', path.join(ROOT, 'dist/Hojea-1.2.0.apk')))); launch(); await w(6000);
    T('abre y sigue viva', !!pid() && front().includes(PKG), front()); shot('01-apk-normal');
    T('no tiene permiso de internet', !/android\.permission\.INTERNET/.test(sh(`dumpsys package ${PKG}`)));
    adb('uninstall', PKG); adb('install', path.join(ROOT, 'dist/Hojea-debug.apk')); launch(); await attach();
    T('la interfaz carga', /Tu librero está vacío/.test(await until(() => text('#main'))), await text('#main')); console.log('       ', await js(() => navigator.userAgent.match(/Chrome\/\S+/)[0]));
    T('márgenes del sistema recibidos', await js(() => parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sat'))) > 10);
    const pal = await js(() => JSON.parse(Native.call('ready', '{}')).ok.palette); T('colores de Android 12+', api < 31 ? !pal : !!pal && /^#/.test(pal.accent1), pal);
  });
  await section('Selector de archivos', async () => {
    await tapEl('[data-act=files]'); T('abre el selector del sistema', await picker(), front()); shot('02-selector');
    if (!await until(() => nodes().some(n => /^trenes/.test(n.text)), 12000)) { await tapText(/show roots|mostrar ra/i, 5000).catch(() => {}); await tapText(/^downloads$|^descargas$/i, 5000).catch(() => {}); }
    for (let i = 0; i < 4 && /documentsui/i.test(front()); i++) { // algunos selectores ignoran un toque instantáneo
      const n = nodes().find(n => /^trenes/.test(n.text)); if (n) sh(`input swipe ${n.x} ${n.y} ${n.x} ${n.y} ${60 + i * 40}`); await w(2500);
    }
    if (/documentsui/i.test(front())) { const n = nodes().filter(n => /trenes/.test(n.text + n.desc)); console.log('        selector sin respuesta:', JSON.stringify(n), sh('logcat -d -v brief | grep -iE "documentsui|DocsUI" | tail -8')); }
    T('importa el EPUB elegido', await until(() => js(() => document.querySelector('.card .cover img') && /Los trenes de caña/.test(document.body.innerText))), await text('#main')); shot('03-biblioteca');
  });
  const cards = () => js(() => document.querySelectorAll('.card').length);
  const openWith = async f => { // "Abrir con Hojea" desde otra app
    const id = (sh(`content query --uri content://media/external/file --projection _id:_data --where "_data='/storage/emulated/0/Download/${f}'"`).match(/_id=(\d+)/) || [])[1];
    const type = { epub: 'application/epub+zip', pdf: 'application/pdf', cbz: 'application/vnd.comicbook+zip', mobi: 'application/x-mobipocket-ebook', azw3: 'application/vnd.amazon.ebook', fb2: 'application/x-fictionbook+xml', txt: 'text/plain' }[f.split('.').pop()];
    return sh(`am start -a android.intent.action.VIEW -t ${type} -d content://media/external/file/${id} --grant-read-uri-permission -n ${PKG}/.MainActivity 2>&1`);
  };
  const closeAll = async () => { await js(() => { let i = 0; while ((document.querySelector('.scrim.in') || document.querySelector('#reader.in')) && i++ < 8) onBack(); }); await w(700); };
  await section('Abrir con Hojea', async () => {
    const had = await cards(); const out = await openWith('trenes.epub'); T('el libro se agrega si falta y se abre', await until(() => js(() => document.querySelector('#reader') && !document.querySelector('.loading') && /trenes/.test(document.querySelector('.tt').innerText)), 25000), [out.slice(0, 300), had]); shot('03b-abrir-con'); await closeAll(); T('no se duplica', await until(async () => await cards() === 1, 4000), await cards());
  });
  await section('Importar carpeta', async () => {
    if (await js(() => !!document.querySelector('#reader'))) await back();
    await tapEl('#fab'); await tapEl('.scrim.in [data-act=folder]'); await picker(); shot('04-carpeta');
    // Android 11+ no deja elegir Descargas ni la raíz: se elige una carpeta propia, como haría una persona.
    if (!await until(() => nodes().some(n => /^Documents$/.test(n.text)), 5000)) { await tapText(/show roots|mostrar ra/i, 8000); shot('04b-raices'); const d = nodes().filter(n => n.text && n.x < 700 && !/^(open from|recent|images|videos|audio|documents|downloads|drive|bug reports)/i.test(n.text)); console.log('        raíces:', d.map(n => n.text).join(' | ')); const t = d.find(n => /sdk|android|pixel|google|storage|emulator/i.test(n.text)) || d[0]; sh(`input tap ${t.x} ${t.y}`); await w(2000); }
    await tapText(/^Documents$/); await w(1000); await tapText(/^Libros$/); await w(1000); shot('05-libros'); await tapText(/use this folder|usar esta carpeta/i); await tapText(/^(allow|permitir)$/i);
    const n = await until(() => js(() => { const t = document.querySelector('#main').innerText; return document.querySelectorAll('.card').length >= 6 && !/Preparando/.test(t) && document.querySelectorAll('.card').length; }), 60000);
    T('encuentra 5 libros más, también en subcarpetas y sin el TXT', n === 6, [n, await text('#main')]); shot('06-todos');
    const kinds = await js(() => Object.values(JSON.parse(Native.call('state', '{}')).ok.books).map(b => (b.label || b.type) + (b.broken ? '!' : '')).sort().join()); T('todos los formatos convertidos', kinds === 'AZW3,FB2,MOBI,cbz,epub,pdf', kinds);
  });
  if (await cards() < 6) { console.log('        (se completan los libros con "Abrir con" para seguir probando)'); await home(); launch(); await w(1000); for (const f of files.filter(f => !/txt$/.test(f))) { await openWith(f); await until(() => js(() => document.querySelector('#reader') && !document.querySelector('.loading')), 25000); await closeAll(); } }
  const openBook = async t => { const i = await js(t => Object.values(JSON.parse(Native.call('state', '{}')).ok.books).find(b => b.title.includes(t)).id, t); await tapEl(`#shelf .card[data-id="${i}"]`); if (!await until(() => js(() => document.querySelector('#reader') && !document.querySelector('.loading')))) throw new Error('no abre ' + t); await w(900); if (await js(() => document.querySelector('#reader').classList.contains('chrome'))) await centre(); };
  const foot = () => text('.foot');
  await section('Leer EPUB', async () => {
    await openBook('Los trenes'); const [W, H] = await size(); sh(`input tap ${W * 0.92 | 0} ${H / 2 | 0}`); await w(1200); T('tocar a la derecha avanza', /Capítulo 1/.test(await foot()), await foot()); const a = await foot();
    sh(`input swipe ${W * 0.85 | 0} ${H / 2 | 0} ${W * 0.15 | 0} ${H / 2 | 0} 180`); await w(900); T('deslizar avanza', await foot() !== a, await foot()); shot('07-epub');
    T('barras del sistema ocultas', await until(() => { const d = sh('dumpsys window'); return /statusBars[^\n]*visible=false|mStatusBar[^\n]*isVisible=false|type=statusBars[^\n]*visible=false|ITYPE_STATUS_BAR[^\n]*visible=false/.test(d); }, 5000));
    sh('settings put system accelerometer_rotation 0'); sh('settings put system user_rotation 1'); await w(3000); T('girar no reinicia la app', /Capítulo 1/.test(await foot()) && await js(() => innerWidth > innerHeight), await foot()); shot('08-horizontal'); sh('settings put system user_rotation 0'); await w(2500);
  });
  await section('Seleccionar texto', async () => {
    const [W, H] = await size(); sh(`input swipe ${W / 2 | 0} ${H * 0.4 | 0} ${W / 2 | 0} ${H * 0.4 | 0} 900`); await w(1500); shot('09-seleccion');
    const s = await js(() => { const f = document.querySelector('.stage iframe').contentWindow.getSelection().toString(); return [f, !document.querySelector('.float').hidden]; }); T('mantener presionado selecciona y muestra la barra', s[0].trim().length > 0 && s[1], s);
    T('el menú de Android no se encima', !nodes().some(n => /^(copy|share|select all|copiar|compartir)$/i.test(n.text) && !new RegExp(PKG).test(n.pkg)), nodes().filter(n => /^(copy|share|select all)$/i.test(n.text)));
    await tapEl('.float [data-act=dict]'); T('diccionario sin conexión', /Wikcionario/.test(await until(() => text('.scrim.in .sheet')))); shot('10-diccionario'); await back(); T('Atrás cierra el panel y no el libro', await js(() => !!document.querySelector('#reader') && !document.querySelector('.scrim.in')));
    await tapEl('.float .swt'); T('subrayado guardado', await js(() => Object.values(JSON.parse(Native.call('state', '{}')).ok.marks).some(m => m.kind === 'hl'))); shot('11-subrayado');
  });
  await section('Voz', async () => {
    const eng = sh('pm list packages').match(/package:\S*tts\S*/g); console.log('        motores:', eng && eng.join(' '));
    await js(() => { while (document.querySelector('.scrim.in')) onBack(); if (document.querySelector('.float .swt')) onBack(); }); await w(500);
    await js(() => { window.__v = []; const o = window.onNative; window.onNative = (t, d) => { if (t === 'tts') __v.push(d); o(t, d); }; });
    const listen = async () => { await js(() => { __v.length = 0; }); await centre(); await tapEl('[data-act=listen]'); return until(() => js(() => __v.find(d => d.start || d.err)), 40000); };
    const names = () => js(() => (__v.find(d => d.voices) || { voices: [] }).voices.map(v => v.name).join(' '));
    // El emulador está en modo avión: si una voz funciona, funciona sin internet.
    const es = await listen(); shot('12-voz'); console.log('        voces en español sin internet:', await names() || 'ninguna');
    T('español: lee sin internet o explica qué voz falta', !!es && (!!es.start || (es.err === 'idioma' && /descargada/.test(await text('.dialog')))), [es, await js(() => __v.slice(0, 4))]); await closeAll();
    if (!es || !es.start) { console.log('        (el emulador no trae voz en español: se sigue con un libro en inglés)'); await openWith('english.txt'); }
    else await openBook('Los trenes');
    await until(() => js(() => document.querySelector('#reader') && !document.querySelector('.loading')), 25000); await w(1000); if (await js(() => document.querySelector('#reader').classList.contains('chrome'))) await centre();
    const st = await listen(); shot('12b-voz'); console.log('        voces usadas:', await names());
    T('la voz empieza', !!st && !!st.start, [st, await js(() => __v.slice(0, 5))]); if (!st || !st.start) return;
    T('servicio en primer plano', /isForeground=true/.test(sh(`dumpsys activity services ${PKG}`)), sh(`dumpsys activity services ${PKG}`).slice(0, 600)); T('controles multimedia activos', sh('dumpsys media_session').includes(PKG));
    const starts = () => js(() => __v.filter(d => d.start).length), n0 = await starts(); sh('svc power stayon false'); sh('input keyevent 223'); await w(25000); const n1 = await starts().catch(() => -1); sh('input keyevent 224'); sh('wm dismiss-keyguard'); await w(2000); T('sigue leyendo con la pantalla apagada', n1 > n0 + 1, [n0, n1]);
    const quiet = async () => { await w(1500); const a = await js(() => __v.length); await w(4000); return await js(() => __v.length) === a; };
    sh('input keyevent 127'); T('pausa desde audífonos con la app en pantalla', await quiet() && await js(() => __v.some(d => d.cmd === 'pause')), await js(() => __v.slice(-4)));
    let m0 = await starts(); sh('input keyevent 126'); T('y seguir', await until(async () => await starts() > m0, 8000));
    sh('input keyevent 3'); await w(1500); sh('cmd media_session dispatch pause'); T('pausa desde audífonos con la app en segundo plano', await quiet(), await js(() => __v.slice(-4)));
    m0 = await starts(); sh('cmd media_session dispatch play'); T('y seguir en segundo plano', await until(async () => await starts() > m0, 8000)); launch(); await w(1500);
    // Con internet disponible es cuando el motor podría elegir una voz en línea.
    const online = () => { try { sh('ping -c 1 -W 2 8.8.8.8 >/dev/null || dumpsys connectivity | grep -q "Active default network: [0-9]"'); return true; } catch (e) { return false; } };
    sh('cmd connectivity airplane-mode disable'); sh('svc wifi enable; svc data enable'); const net = await until(online, 40000); m0 = await starts(); await w(12000);
    const disp = [...new Set((sh('logcat -d -v brief').match(/TTS dispatch: \S+/g) || []))]; console.log('        red:', !!net, '| voces usadas por el motor:', disp.join(', ') || '(no las registra)');
    T('con internet encendido tampoco usa voces en línea', !!net && await starts() > m0 && !disp.some(d => /server|network/i.test(d)), [net, disp]);
    sh('cmd connectivity airplane-mode enable; svc wifi disable; svc data disable');
    await tapEl('[data-act=vstop]'); await w(800); T('al terminar se quita el servicio', !/SpeechService/.test(sh(`dumpsys activity services ${PKG}`)));
  });
  await section('PDF, cómic y AZW3', async () => {
    await js(() => { if (document.querySelector('#reader')) { while (document.querySelector('#reader.in')) onBack(); } }); await w(900);
    await openBook('Manual'); T('el PDF pinta sus páginas y su texto', await until(() => js(() => { const c = document.querySelector('.page canvas'); return c && c.width > 300 && document.querySelectorAll('.textLayer span').length > 5; })), await text('.stage')); shot('13-pdf'); await back();
    T('Atrás regresa a la biblioteca', await until(() => js(() => !document.querySelector('#reader')))); await openBook('Axolote'); T('el cómic muestra sus páginas', await until(() => js(() => { const i = document.querySelector('.page img'); return i && i.naturalWidth > 300; }))); shot('14-comic'); await back(); await w(500);
    await openBook('Kindle nuevo'); T('el AZW3 abre', await until(() => js(() => document.querySelector('.stage iframe').contentDocument.body.childElementCount > 0))); shot('15-azw3'); await back(); await w(500);
  });
  await section('Compartir mi lectura', async () => {
    await js(() => { if (document.querySelector('#reader')) { while (document.querySelector('#reader.in')) onBack(); } }); await w(900);
    const id = await js(() => Object.values(JSON.parse(Native.call('state', '{}')).ok.books).find(b => b.title.includes('Manual')).id);
    const hold = await until(() => js(id => { const e = document.querySelector(`#shelf [data-id="${id}"]`); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [(r.x + r.width / 2) * devicePixelRatio, (r.y + r.height / 3) * devicePixelRatio]; }, id));
    await w(500); sh(`input swipe ${hold[0] | 0} ${hold[1] | 0} ${hold[0] | 0} ${hold[1] | 0} 900`); await w(900);
    await tapEl('.scrim.in [data-act=shareread]'); await w(2500); shot('19-elegir');
    await tapEl('.scrim.in [data-act=sharesend]');
    const chooser = await until(() => /chooser|resolver|intentresolver/i.test(front()), 15000); await w(6000); shot('19-compartir');
    T('se abre el menú de compartir de Android', chooser, front());
    T('la imagen se generó', +sh(`run-as ${PKG} stat -c %s cache/mi-lectura.png`).trim() > 10000);
    const denied = sh('content read --uri content://io.github.andrwvaz2.hojea.share/mi-lectura.png 2>&1 | head -c 300; true'); T('otra app sin permiso no puede leerla', !/PNG/.test(denied), denied.slice(0, 200));
    await back(); launch(); await w(1000);
  });
  await section('Persistencia y salida', async () => {
    const p = await js(() => JSON.stringify(Object.values(JSON.parse(Native.call('state', '{}')).ok.books).map(b => [b.id, b.progress]).sort())); sh(`am force-stop ${PKG}`); await w(800); launch(); await attach(); await until(() => js(() => document.querySelectorAll('.card').length >= 6));
    T('todo sigue ahí al reabrir', await js(() => JSON.stringify(Object.values(JSON.parse(Native.call('state', '{}')).ok.books).map(b => [b.id, b.progress]).sort())) === p); shot('16-reabierta');
    await tapEl('[data-act=tab][data-k=stats]'); shot('17-estadisticas'); await tapEl('[data-act=tab][data-k=settings]'); shot('18-ajustes'); await tapEl('.kofi'); T('Ko-fi sale a otra app', await until(() => !front().includes(PKG + '/'), 8000), front()); shot('19-kofi');
    launch(); await w(1500); await back(); await back(); T('Atrás desde la biblioteca sale de la app', await until(() => !front().includes(PKG + '/'), 5000), front());
  });
  await section('Modo oscuro del sistema', async () => { sh('cmd uimode night yes'); launch(); await attach(); await w(1200); T('la app se oscurece', (await js(() => getComputedStyle(document.body).backgroundColor)).match(/\d+/g).every(n => +n < 50)); shot('20-oscuro'); sh('cmd uimode night no'); });

  const log = adb('logcat', '-d', '-v', 'brief'); fs.writeFileSync(path.join(OUT, 'logcat.txt'), log);
  // Solo cuentan los cierres de Hojea; los de otras apps del emulador se listan aparte.
  const L = log.split('\n'), falls = L.map((l, i) => (/FATAL EXCEPTION/.test(l) ? L.slice(i, i + 14) : null)).filter(Boolean), mine = falls.filter(f => f.some(l => l.includes(PKG)));
  const errs = L.filter(l => /^E\/Hojea|ANR in io\.github|VerifyError/.test(l)); T('sin cierres ni errores de la app en el registro', !mine.length && !errs.length, [mine[0], errs.slice(0, 8)]);
  for (const f of falls) if (!mine.includes(f)) console.log('        (otra app se cerró: ' + f.slice(1, 4).map(l => l.replace(/^\S+\s*\(?\s*\d+\):\s*/, '')).join(' / ').slice(0, 260) + ')');
  const kills = L.filter(l => /(am_kill|am_proc_died|Killing|has died|lowmemorykiller)/.test(l) && l.includes(PKG) && !/sandboxed/.test(l)); if (kills.length) console.log('        (procesos terminados por el sistema: ' + kills.slice(0, 6).join(' / ').slice(0, 700) + ')');
  console.log(`\n${ok} bien, ${bad} mal`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('CRASH', e.stack.slice(0, 900)); try { fs.writeFileSync(path.join(OUT, 'logcat.txt'), adb('logcat', '-d')); shot('crash'); } catch (x) {} process.exit(2); });
