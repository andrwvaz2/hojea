const { start, B } = require('./lib.js'); const fs = require('fs');
let ok = 0, bad = 0; const T = (n, c, x) => { c ? ok++ : bad++; console.log((c ? '  ok   ' : ' FALLA ') + n + (c || x === undefined ? '' : ' → ' + JSON.stringify(x))); };
const id = (s, t) => Object.values(s.books).find(b => b.title.toLowerCase().includes(t)).id;
(async () => {
  let t = await start({ rm: true }); let { page, shot, state, swipe, touch } = t; const w = ms => page.waitForTimeout(ms);
  await t.imp(['trenes.epub', 'jardin.epub', 'marea.epub', 'viejo.epub', 'manual.pdf', 'clave.pdf', 'grande.pdf', 'sin_datos_2024.pdf', 'drm.epub']);
  await w(2500);
  const foot = () => page.$eval('.foot', e => e.innerText.replace(/\n/g, ' | '));
  const openT = async n => { await page.click(`.card:has-text("${n}")`); await page.waitForSelector('.loading', { state: 'detached', timeout: 15000 }); await w(300); };
  const menu = async () => { await page.touchscreen.tap(200, 450); await w(450); };
  const close = async () => { await page.evaluate(() => onBack()); await w(350); };
  const chars = () => page.evaluate(() => { const f = document.querySelector('.stage iframe'), d = f.contentDocument; const r = d.caretRangeFromPoint(40, 120); return r ? r.startContainer.data.slice(Math.max(0, r.startOffset), r.startOffset + 30) : null; });

  console.log('EPUB'); await openT('trenes');
  T('primera vez muestra controles', await page.$eval('#reader', e => e.classList.contains('chrome'))); await menu();
  await page.touchscreen.tap(390, 450); await w(500);
  const c1 = await foot(); T('toque a la derecha avanza', /Capítulo 1/.test(c1), c1);
  await swipe(350, 500, 60, 505); await w(400); const p2 = await foot(); T('deslizar avanza', p2 !== c1, p2);
  await swipe(60, 500, 350, 505); await w(400); T('deslizar regresa', await foot() === c1);
  await swipe(300, 500, 250, 505, 14); await w(100); T('arrastre corto no cambia de página', await foot() === c1, await foot());
  for (let i = 0; i < 4; i++) { await page.touchscreen.tap(390, 450); await w(120); }
  await w(350); const before = await chars();
  await menu(); await page.click('[data-act=mark]'); await w(200);
  let s = await state(); let m = Object.values(s.marks)[0]; T('marcador guardado con fragmento', m && m.snippet.length > 40, m); console.log('      ', m && m.section, '|', m && m.snippet);
  const size0 = await page.evaluate(() => getComputedStyle(document.querySelector('.stage iframe').contentDocument.querySelector('p')).fontSize);
  await page.click('[data-act=look]'); await w(350); for (let i = 0; i < 6; i++) await page.click('[data-k=size][data-d="1"]'); await w(300);
  const size1 = await page.evaluate(() => getComputedStyle(document.querySelector('.stage iframe').contentDocument.querySelector('p')).fontSize);
  T('letra crece aunque el libro fije px', parseFloat(size1) > parseFloat(size0) * 1.25, [size0, size1]); await shot('07-letra-grande');
  T('el marcador sigue en la página tras cambiar letra', await page.$eval('#reader', e => e.classList.contains('marked')));
  for (let i = 0; i < 6; i++) await page.click('[data-k=size][data-d="-1"]'); await close(); await w(200);
  T('al volver al tamaño original vuelve al mismo texto', await chars() === before, [before, await chars()]);
  await page.click('[data-act=night]'); await w(300); await close.call; 
  const col = await page.evaluate(() => { const d = document.querySelector('.stage iframe').contentDocument; return [getComputedStyle(d.documentElement).backgroundColor, getComputedStyle(d.querySelector('p')).color, getComputedStyle(d.body).backgroundColor]; });
  T('modo noche', col[0] === 'rgb(23, 24, 28)' && col[1] === 'rgb(207, 205, 200)', col); await shot('08-noche-menu'); await menu(); await shot('09-noche');
  T('barras oscuras y ocultas', (() => { const b = t.native.filter(x => x[0] === 'bars').pop()[1]; return b.dark && b.hidden && b.awake; })());
  // girar pantalla
  const tx = (await state()).books; await page.setViewportSize({ width: 915, height: 412 }); await w(600); await shot('10-horizontal');
  T('girar conserva el marcador en la página', await page.$eval('#reader', e => e.classList.contains('marked'))); await page.setViewportSize({ width: 412, height: 915 }); await w(500);
  T('regresar a vertical: mismo texto', await chars() === before, [before, await chars()]);
  await menu(); await page.click('[data-act=toc]'); await w(400); await shot('11-indice'); T('panel oscuro sobre página oscura', (await page.$eval('.scrim.in .sheet', e => getComputedStyle(e).backgroundColor)).match(/\d+/g).every(n => +n < 60)); T('índice con subniveles', await page.$$eval('.tc', e => e.length) === 12, await page.$$eval('.tc', e => e.length));
  await page.click('.tc >> nth=7'); await w(600); const f3 = await foot(); T('índice salta a la subsección', /Segunda parte/.test(f3), f3);
  const al = () => page.evaluate(() => { const w = document.querySelector('.stage iframe').contentWindow; return w.scrollX % w.innerWidth; }); T('última página alineada', await al() === 0, await al()); await shot('12b-ultima');
  // enlace interno y externo
  const lk = async sel => { const b = await page.evaluate(s => { const a = document.querySelector('.stage iframe').contentDocument.querySelector(s); const r = a.getClientRects()[0]; return [r.left + 6, r.top + r.height / 2]; }, sel); return b; };
  let b = await lk('#ref'); if (b[0] > 412) { await page.touchscreen.tap(390, 450); await w(300); b = await lk('#ref'); }
  await page.touchscreen.tap(...b); await w(700); const f4 = await foot(); T('enlace interno', f4 !== f3 && await page.$eval('.return', e => !e.hidden), f4); await shot('12-regresar'); await page.click('.return'); await w(600); 
  b = await lk('a[href^="https"]'); if (b[0] > 412) { await page.touchscreen.tap(390, 450); await w(300); b = await lk('a[href^="https"]'); }
  if (b[0] < 0) { await page.touchscreen.tap(10, 450); await w(300); b = await lk('a[href^="https"]'); }
  await page.touchscreen.tap(...b); await w(400); T('enlace externo pide confirmar', /example\.org/.test(await page.$eval('.dialog', e => e.innerText).catch(() => ''))); await close();
  // deslizador
  await menu(); await page.$eval('.sl input', e => { e.value = 500; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }); await w(700);
  const mid = parseInt((await foot()).match(/(\d+) %/)[1]); T('deslizador al 50 %', Math.abs(mid - 50) <= 2, mid); await shot('13-deslizador');
  await close(); await w(300); s = await state(); const tr = s.books[id(s, 'trenes')]; T('avance guardado', Math.abs(tr.progress - .5) < .03, tr.progress); await shot('14-biblioteca-leyendo');
  // reinicio completo de la app y del "teléfono"
  await t.ctx.request.post(B + '/__reboot'); await page.reload(); await w(600); await page.click('.hero'); await page.waitForSelector('.loading', { state: 'detached' }); await w(300);
  T('tras reiniciar abre donde iba', Math.abs(parseInt((await foot()).match(/(\d+) %/)[1]) - mid) <= 1, await foot());
  await menu(); await page.$eval('.sl input', e => { e.value = 1000; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }); await w(700); await close();
  s = await state(); T('llegar al final lo marca terminado', s.books[tr.id].finished === true && s.books[tr.id].progress === 1);
  await openT('Cuentos'); T('EPUB 2 mal formado abre', /Parte uno/.test(await foot()), await foot()); await menu(); await page.click('[data-act=toc]'); await w(300); T('índice NCX', (await page.$$eval('.tc', e => e.map(x => x.innerText))).join() === 'Parte uno,Parte dos & final'); await page.click('.tc >> nth=1'); await w(500); T('salta a parte dos', /Parte dos/.test(await foot())); await close();
  await page.click('.card:has-text("DRM")'); await w(700); T('avisa del DRM', /DRM/.test(await page.$eval('.dialog', e => e.innerText).catch(() => ''))); await close();

  { const n = t.errs.length; await openT('Cuentos'); await page.evaluate(() => { document.querySelector('.stage iframe').contentDocument.body.style.display = 'none'; });
    await page.keyboard.press('ArrowRight'); await w(900); await close(); await close(); await w(300);
    T('guardar la posición con el texto sin dibujar no falla', t.errs.length === n && !(await page.$('#reader')), t.errs.slice(n)); }

  console.log('BUSCAR Y BLOQUEAR'); await openT('trenes'); await menu();
  T('controles con nombre', (await page.$$eval('.tool span', e => e.map(x => x.innerText))).join() === 'Índice,Escuchar,Noche,Texto' || (await page.$$eval('.tool span', e => e.map(x => x.innerText))).join() === 'Índice,Escuchar,Día,Texto', await page.$$eval('.tool span', e => e.map(x => x.innerText)));
  await page.click('[data-act=search]'); await w(500); await page.fill('#fq', 'CANA'); await w(1500);
  const hits = await page.$$eval('[data-act=hit] mark', e => e.map(x => x.innerText)); T('busca sin acentos ni mayúsculas', hits.length > 0 && hits.every(h => h.toLowerCase() === 'caña'), hits.slice(0, 3)); await shot('50-buscar');
  await page.locator('[data-act=hit]').last().click(); await w(700);
  const seen = await page.evaluate(() => { const f = document.querySelector('.stage iframe'), i = f.contentDocument.querySelector('[data-k=find] > div'); if (!i) return null; const r = i.getBoundingClientRect(); return [r.left, r.right, innerWidth]; });
  T('salta al resultado y lo marca en pantalla', seen && seen[0] >= 0 && seen[1] <= seen[2] && !(await page.$('.scrim.in')), seen); await shot('51-resultado');
  await page.click('[data-act=search]').catch(async () => { await menu(); await page.click('[data-act=search]'); }); await w(500); await page.fill('#fq', 'zzzz'); await w(1500); T('avisa si no hay resultados', /Sin resultados/.test(await page.innerText('#hits'))); await close();
  if (!await page.$('#reader.chrome')) await menu(); await page.click('[data-act=lock]'); await w(400);
  const at = await foot(); await page.touchscreen.tap(390, 450); await w(400); await swipe(60, 500, 350, 505); await w(400); await page.keyboard.press('ArrowLeft'); await w(400);
  T('bloqueada: ni toques ni deslizar ni teclas cambian la página', await foot() === at, [at, await foot()]); await shot('52-bloqueada');
  await page.click('[data-act=unlock]'); await w(300); await page.keyboard.press('ArrowLeft'); await w(500); T('al desbloquear vuelve a pasar', await foot() !== at, [at, await foot()]);
  await menu(); await page.click('[data-act=lock]'); await w(300); await page.evaluate(() => onBack()); await w(300); T('Atrás desbloquea sin salir del libro', !!(await page.$('#reader')) && await page.$eval('.lock', e => e.hidden)); await close(); await w(300);
  await openT('trenes'); await menu(); await page.$eval('.sl input', e => { e.value = 1000; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }); await w(700); await close(); await w(300); // lo deja terminado, como estaba
  await openT('Manual'); await menu(); await page.click('[data-act=search]'); await w(500); await page.fill('#fq', 'coyotes'); await w(2500);
  T('busca en PDF', (await page.$$('[data-act=hit]')).length > 0, await page.innerText('#hits')); await page.locator('[data-act=hit]').nth(1).click(); await w(800); T('PDF: salta a la página del resultado', !(await page.$('.scrim.in')) && !(await page.$eval('.return', e => e.hidden))); await close(); await w(300);

  console.log('PDF'); await page.evaluate(() => 0); await openT('Manual'); await w(700); await shot('15-pdf-noche'); 
  T('una página pintada', await page.$$eval('.page canvas', e => e.length) >= 1);
  await menu(); await page.click('[data-act=night]'); await w(300); await page.click('[data-act=toc]'); await w(400); T('índice del PDF', await page.$$eval('.tc', e => e.length) === 8, await page.$$eval('.tc', e => e.length)); await page.click('.tc >> nth=3'); await w(900);
  T('salta a la página 16', /^.*16 \/ 40/.test(await foot()), await foot()); await shot('16-pdf-dia');
  await swipe(200, 700, 200, 300); await w(900); const pf = await foot(); T('desplazar avanza', !/16 \/ 40/.test(pf), pf);
  const pg = () => page.$eval('.page', e => e.offsetWidth); const w0 = await pg();
  await touch('touchStart', [[150, 450], [260, 450]]); for (let i = 1; i <= 8; i++) { await touch('touchMove', [[150 - i * 8, 450], [260 + i * 8, 450]]); await w(20); } await touch('touchEnd', []); await w(900);
  const w1 = await pg(); T('pellizcar acerca', w1 > w0 * 1.5, [w0, w1]); await shot('17-pdf-zoom');
  await page.touchscreen.tap(200, 400); await page.waitForTimeout(90); await page.touchscreen.tap(200, 400); await w(700); T('doble toque regresa a ancho completo', await pg() === w0, await pg());
  await menu(); await w(200); await page.click('[data-act=mark]'); await w(300); s = await state(); m = Object.values(s.marks).find(x => x.pos.page); T('marcador de PDF', !!m, s.marks); await close(); await w(300);
  await openT('Manual'); T('PDF reabre donde iba', await foot() === pf || Math.abs(parseInt((await foot()).match(/(\d+) \//)[1]) - m.pos.page) <= 1, [await foot(), pf]); await close();
  await openT('Enciclopedia'); await menu(); await page.$eval('.sl input', e => { e.value = 800; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }); const t0 = Date.now(); await page.waitForFunction(() => document.querySelectorAll('.page canvas').length > 0); await w(500);
  T('PDF de 1500 páginas', /1200 \/ 1500/.test(await foot()), await foot()); T('memoria acotada', await page.$$eval('.page', e => e.length) <= 6, await page.$$eval('.page', e => e.length)); await close();
  await page.click('.card:has-text("clave")'); await page.waitForSelector('.dialog'); await page.fill('.field', 'mala'); await page.click('.dialog .txt:last-child'); await page.waitForFunction(() => /no es correcta/.test(document.body.innerText)); await shot('18-clave'); await page.fill('.scrim.in .field', 'abc123'); await page.click('.scrim.in .txt:last-child'); await page.waitForSelector('.loading', { state: 'detached' }); await w(500); T('PDF con contraseña', /1 \/ 3/.test(await foot()), await foot()); await close();
  await page.click('.card:has-text("clave")'); await page.waitForSelector('.dialog'); await close(); await w(600); T('cancelar contraseña regresa a la biblioteca', !(await page.$('#reader')) && !(await page.$('.scrim.in')));

  console.log('BIBLIOTECA'); await page.click('[data-act=find]'); await page.fill('#q', 'jardin tac'.slice(0, 6)); await w(200); T('búsqueda sin acentos', (await page.$$eval('.card h3', e => e.map(x => x.innerText))).join() === 'El jardín de Tacubaya'); await close();
  await page.click('.chip:has-text("Terminados")'); await w(150); T('filtro terminados', (await page.$$('.card')).length === 1); await shot('19-terminados'); await close();
  await page.click('[data-act=view]'); await w(300); await shot('20-lista'); await page.click('.row:has-text("Manual") [data-act=detail]'); await w(450); await shot('21-detalle');
  { const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.it[data-act=cover]')]);
    await fc.setFiles({ name: 'p.png', mimeType: 'image/png', buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 200, height: 300 } }) }); await w(600);
    T('se puede cambiar la portada', await page.locator('.row:has-text("Manual") .cover img').count() === 1 && /Portada cambiada/.test(await page.innerText('#toast')));
    await shot('21b-portada'); await page.click('.row:has-text("Manual") [data-act=detail]'); await w(450); }
  await page.click('[data-act=rename]'); await w(300); await page.fill('[name=title]', 'Riego "a mano" <b>'); await page.click('.scrim.in .txt:last-child'); await w(300); T('editar título (escapado)', (await page.$$eval('.row h3', e => e.map(x => x.innerText))).includes('Riego "a mano" <b>'));
  await page.click('.row:has-text("Riego") [data-act=detail]'); await w(400); await page.click('.it[data-act=delete]'); await w(400); await shot('22-borrar'); await page.click('.scrim.in .txt:last-child'); await w(300); s = await state();
  T('borrar quita libro, marcadores y archivo', !Object.values(s.books).some(b => /Riego/.test(b.title)) && Object.values(s.marks).length === 1 && !fs.readdirSync('/tmp/hd/books').some(f => f.startsWith(m.book)));
  await page.click('[data-act=view]'); await w(150); { const bx = await (await page.$('.card:has-text("jardín")')).boundingBox(); await touch('touchStart', [[bx.x + 40, Math.min(bx.y + 60, 700)]]); await w(650); await touch('touchCancel', []); await w(500); T('mantener presionado abre opciones', !!(await page.$('.scrim.in .dh')) && !(await page.$('#reader')));
    const r = await (await page.$('.scrim.in [data-act=rename]')).boundingBox(); await touch('touchStart', [[r.x + 40, r.y + r.height / 2]]); await touch('touchEnd', []); await w(500); T('el primer toque después de mantener presionado funciona', !!(await page.$('[name=title]'))); await close(); }
  await page.click('[data-act=tab][data-k=marks]'); await w(300); await shot('23-marcadores'); await page.click('.it[data-act=gomark]'); await page.waitForSelector('.loading', { state: 'detached' }); await w(400); T('abrir desde marcador', await page.$eval('#reader', e => e.classList.contains('marked')) && await chars() === before, await chars()); await close();
  await page.click('[data-act=delmark]'); await w(200); T('quitar marcador', Object.keys((await state()).marks).length === 0); await page.click('#toast button'); await w(200); T('deshacer', Object.keys((await state()).marks).length === 1);
  await page.click('[data-act=tab][data-k=settings]'); await w(300); await shot('24-ajustes'); await page.click('.kofi'); await w(100); T('Ko-fi abre el enlace correcto', t.native.some(x => x[0] === 'openUrl' && x[1].url === 'https://ko-fi.com/andrwv'));
  T('fuentes con latín extendido', await page.evaluate(() => Promise.all(['Hj', 'HjL', 'HjA'].map(f => document.fonts.load('16px ' + f, 'łčșğ'))).then(r => r.every(x => x.some(y => /U\+100-/i.test(y.unicodeRange))))));
  await page.click('.seg [data-v=dark]'); await w(300); await page.click('.pal[data-v="#a8482b"]'); await w(300); await shot('25-ajustes-oscuro'); await page.evaluate(() => document.querySelector('#main').scrollTo(0, 600)); await w(200); await shot('26-ajustes-abajo');
  const atras = () => t.native.filter(x => x[0] === 'back').pop()[1].on;
  T('Atrás predictivo: activo fuera de la biblioteca', atras() === true);
  T('Atrás: ajustes → biblioteca → salir', await page.evaluate(() => onBack()) === true && await page.evaluate(() => onBack()) === false); await w(300); await shot('27-biblioteca-oscura');
  T('Atrás predictivo: libre en la biblioteca', atras() === false);
  // colores del sistema
  await page.evaluate(() => { onNative('config', Object.assign({}, __env, { palette: { accent1: '#3f6900', accent2: '#576249', accent3: '#386665', neutral1: '#5d5f58', neutral2: '#5c6054' } })); }); await page.click('[data-act=tab][data-k=settings]'); await page.click('.pal[data-v=system]'); await page.click('.seg [data-v=light]'); await w(300); T('usa la paleta del fondo de pantalla', (await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary').trim())).toLowerCase().match(/^#[34]/) !== null); await page.evaluate(() => onBack()); await w(300); await shot('28-material-you');
  // abrir con… desde otra app
  const r = await t.imp(['marea.epub'], true); await page.waitForSelector('#reader'); T('"Abrir con" un libro repetido lo abre', r.dup === 1); await w(700); await page.evaluate(() => onBack());
  { const vp = page.viewportSize(); await page.setViewportSize({ width: 360, height: 780 }); await page.evaluate(() => { onNative('config', Object.assign({}, __env, { fontScale: 1.3 })); onNative('tts', { err: 'idioma' }); }); await w(700);
    const h = await page.$$eval('.scrim.in .txt', e => e.map(x => x.offsetHeight)); T('botones de diálogo en un renglón con letra grande', h.length === 2 && h.every(x => x === h[0] && x < 70), h); await shot('26-dialogo-grande');
    const r = await page.$$eval('.big .ib', e => Math.max(...e.map(x => x.getBoundingClientRect().right))); T('iconos del título dentro de la pantalla con letra grande', r <= 360, r);
    await page.evaluate(() => onBack()); await page.setViewportSize(vp); await w(400); }
  await page.evaluate(() => onNative('config', Object.assign({}, __env, { fontScale: 1.3 }))); await w(300); await shot('29-letra-sistema');
  const errs = t.errs.filter(e => !/allow-scripts|abrir Error: drm|abrir PasswordException/.test(e)); T('sin errores de consola', !errs.length, errs); T('cero peticiones externas', !t.ext.length, t.ext);
  console.log(`\n${ok} bien, ${bad} mal`); await t.br.close(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('CRASH', e.message.slice(0, 900)); process.exit(2); });
