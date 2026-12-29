// Tarjeta de apoyo (cuándo sale y cuándo no) e imagen de "Compartir mi lectura".
const fs = require('fs'); const { start } = require('./lib');
let ok = 0, bad = 0; const T = (n, c, x) => { c ? ok++ : bad++; console.log((c ? '  ok   ' : ' FALLA ') + n + (c || x === undefined ? '' : ' → ' + JSON.stringify(x))); };
(async () => {
  const t = await start(), { page } = t; const w = ms => page.waitForTimeout(ms), card = () => page.$('.support');
  const S = async () => (await t.state()).settings, put = p => page.evaluate(p => Native.call('settings', JSON.stringify(p)), p);
  const reload = async () => { await page.reload(); await page.waitForSelector('#main h1'); await w(300); };
  await t.imp(['trenes.epub']); await w(900);
  T('primer arranque: sin tarjeta', !(await card()));
  await put({ sessions: 9, chapterDone: true, launches: 0 }); await reload(); T('primer arranque: nunca, aunque haya motivos', !(await card()));
  await put({ sessions: 2, chapterDone: false, launches: 2 }); await reload(); T('con 2 sesiones no sale', !(await card()));
  // tercera sesión de verdad: un libro abierto más de un minuto
  await page.click('.card:has-text("trenes")'); await page.waitForSelector('.loading', { state: 'detached' });
  await w(66000); T('leyendo no aparece nada encima', !(await card()));
  await page.evaluate(() => onBack()); await w(600);
  T('un minuto de lectura cuenta como sesión (3)', (await S()).sessions === 3, (await S()).sessions);
  T('tras 3 sesiones sale en Biblioteca', !!(await card()) && /un café ayuda a mantenerla así/.test(await page.innerText('.support')));
  await t.shot('70-apoyo');
  await page.click('[data-act=later]'); await w(300); T('«Ahora no» la quita', !(await card()));
  await reload(); T('sigue oculta al reabrir', !(await card()));
  await put({ supportHide: Date.now() - 29 * 864e5 }); await reload(); T('a los 29 días sigue oculta', !(await card()));
  await put({ supportHide: Date.now() - 31 * 864e5 }); await reload(); T('a los 31 días vuelve', !!(await card()));
  await page.click('[data-act=donate]'); await w(300); T('«Apoyar en Ko-fi» abre el enlace y la oculta', t.native.some(x => x[0] === 'openUrl' && x[1].url === 'https://ko-fi.com/andrwv') && !(await card()));
  // terminar un capítulo pasando páginas; saltar desde el índice no cuenta
  await put({ sessions: 0, chapterDone: false, supportHide: 0 }); await reload();
  await page.click('.card:has-text("trenes")'); await page.waitForSelector('.loading', { state: 'detached' }); await w(500);
  const sec = () => page.$eval('.foot span', e => e.textContent), menu = async () => { if (!await page.$('#reader.chrome')) await page.touchscreen.tap(206, 450); await w(400); };
  await menu(); await page.click('[data-act=toc]'); await w(400); await page.click('.tc >> nth=1'); await w(1200);
  T('saltar de capítulo desde el índice no cuenta', !(await S()).chapterDone);
  const from = await sec(); let turns = 0;
  while (await sec() === from && turns++ < 150) { await page.keyboard.press('ArrowRight'); await w(350); }
  await w(600); T('terminar un capítulo leyendo cuenta', (await S()).chapterDone === true, [from, await sec(), turns]);
  await page.evaluate(() => onBack()); await w(600); T('y entonces sale la tarjeta', !!(await card()));
  // compartir: portada y cita, con y sin portada, con y sin subrayados
  const book = async () => Object.values((await t.state()).books)[0], native = (m, a) => page.evaluate(([m, a]) => Native.call(m, JSON.stringify(a)), [m, a]);
  const QUOTES = ['La abuela contaba los trenes que pasaban cargados de caña.', 'Nadie vio los coyotes.', 'Disciplina y paciencia: con eso se aprende a escuchar el río. '.repeat(20), 'Palabrota' + 'x'.repeat(300)];
  const open = async () => { if (!await page.$('.row')) { await page.click('[data-act=view]'); await w(300); } await page.click('.row [data-act=detail]'); await w(500); await page.click('[data-act=shareread]'); await w(1500); };
  const send = async name => { const n = t.native.length; await page.click('[data-act=sharesend]'); await w(900); const sent = t.native.slice(n).filter(x => x[0] === 'shareImage').pop(), png = sent && Buffer.from(sent[1].data, 'base64');
    T(name + ': PNG de 1080×1350', !!png && png.slice(1, 4).toString() === 'PNG' && png.readUInt32BE(16) === 1080 && png.readUInt32BE(20) === 1350);
    if (png) fs.writeFileSync(__dirname + '/shots/72-' + name + '.png', png);
    T(name + ': nada se sale por los lados', !!png && await page.evaluate(async b64 => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); const c = document.createElement('canvas'); c.width = 1080; c.height = 1350; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
      const bg = g.getImageData(0, 0, 1, 1).data.join(); for (const x of [0, 40, 1040, 1079]) { const d = g.getImageData(x, 0, 1, 1350).data; for (let y = 0; y < d.length; y += 4) if (Array.from(d.slice(y, y + 4)).join() !== bg) return false; } return true; }, sent[1].data)); };
  const marks = l => Promise.all(l.map((q, i) => native('putMark', { id: 'q' + i, kind: 'hl', color: 'y', book: id, snippet: q, pos: { i: 0, c: 0, c1: 1 }, progress: 0, created: 1000 - i })));
  const id = (await book()).id, cover = (await book()).cover;
  for (const k of Object.keys((await t.state()).marks)) await native('deleteMark', { id: k });
  for (const [name, hasCover] of [['con-portada', true], ['sin-portada', false]]) {
    await native('updateBook', { id, patch: { cover: hasCover ? cover : 0 } }); await reload(); await open();
    T(name + ': Portada elegida de inicio', await page.$eval('.tpl.on', e => e.dataset.k) === 'cover' && !!(await page.$('[data-pv=cover] canvas')));
    T(name + ' sin subrayados: Cita apagada con su pista', await page.$eval('.tpl[data-k=quote]', e => e.disabled) && /Resalta una frase para usar esta tarjeta/.test(await page.innerText('.scrim.in')) && !(await page.$('.qnav')));
    await t.shot('71-elegir-' + name); await send(name);
  }
  await native('updateBook', { id, patch: { cover } }); await marks([QUOTES[0]]); await reload(); await open();
  T('con un subrayado: Cita activa y sin flechas', !(await page.$eval('.tpl[data-k=quote]', e => e.disabled)) && !(await page.$('.qnav')) && await page.$eval('.tpl.on', e => e.dataset.k) === 'cover');
  await page.click('.tpl[data-k=quote]'); await send('cita-corta');
  await marks(QUOTES); await reload(); await open();
  const count = () => page.innerText('.qnav output'), pixels = () => page.$eval('[data-pv=quote] canvas', c => c.toDataURL());
  T('varios subrayados: empieza en el más reciente', await count() === '1 de 4'); const first = await pixels();
  await page.click('[data-act=qnext]'); await w(600); T('la flecha cambia de cita y elige Cita', await count() === '2 de 4' && await pixels() !== first && await page.$eval('.tpl.on', e => e.dataset.k) === 'quote');
  await page.click('[data-act=qprev]'); await w(600); await page.click('[data-act=qprev]'); await w(600); T('la flecha atrás da la vuelta', await count() === '4 de 4');
  const bx = await (await page.$('[data-pv=quote]')).boundingBox(); await t.swipe(bx.x + bx.width - 15, bx.y + 80, bx.x + 15, bx.y + 80); await w(600); T('deslizar cambia de cita', await count() === '1 de 4', await count());
  await t.shot('71-elegir-citas'); await send('cita-elegida');
  await open(); await page.click('[data-act=qnext]'); await w(300); await page.click('[data-act=qnext]'); await w(600); await send('cita-larga');
  await open(); await page.click('[data-act=qprev]'); await w(600); await send('cita-sin-espacios');
  await put({ reader: 'black' }); await native('updateBook', { id, patch: { cover: 0, title: 'Un título larguísimo que no cabe en dos renglones ni de casualidad porque sigue y sigue contando cosas del libro' } }); await reload(); await open(); await send('oscuro-titulo-largo');
  await open(); await page.click('.tpl[data-k=quote]'); await send('oscuro-cita');
  T('nada salió a la red', t.ext.length === 0, t.ext); const errs = t.errs.filter(e => !/Blocked script execution/.test(e)); T('sin errores', errs.length === 0, errs.slice(0, 4)); // el libro de prueba trae un script, bloqueado a propósito
  console.log(`${ok} bien, ${bad} mal`); await t.br.close(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('CRASH', e.message.slice(0, 600)); process.exit(2); });
