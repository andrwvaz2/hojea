// Pruebas de cuidado visual: A− / A+ en lectura, filtro cálido nocturno y recordatorio 20-20-20.
const { start } = require('./lib.js');
let ok = 0, bad = 0;
const T = (n, c, x) => { c ? ok++ : bad++; console.log((c ? '  ok   ' : ' FALLA ') + n + (c || x === undefined ? '' : ' → ' + JSON.stringify(x))); };

function lum(r, g, b) {
  const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrast(a, b) { const l1 = lum(...a), l2 = lum(...b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); }
const mul = (c, f) => c.map((v, i) => Math.round(v * f[i] / 255));
const rgb = s => s.match(/\d+/g).slice(0, 3).map(Number);

(async () => {
  const t = await start({ rm: true }), { page, shot, state } = t;
  const w = ms => page.waitForTimeout(ms);
  await t.imp(['trenes.epub', 'manual.pdf']);
  await w(1800);

  const openT = async n => {
    await page.click(`.card:has-text("${n}")`);
    await page.waitForSelector('.loading', { state: 'detached', timeout: 15000 });
    await w(300);
  };
  const menu = async () => { await page.touchscreen.tap(200, 450); await w(350); };
  const close = async () => { await page.evaluate(() => onBack()); await w(350); };
  const foot = () => page.$eval('.foot', e => e.innerText.replace(/\n/g, ' | '));
  const chars = () => page.evaluate(() => {
    const f = document.querySelector('.stage iframe'), d = f.contentDocument;
    const r = d.caretRangeFromPoint(40, 120);
    return r && r.startContainer.data ? r.startContainer.data.slice(Math.max(0, r.startOffset), r.startOffset + 40) : null;
  });

  console.log('1. TAMAÑO DE LETRA EN LECTURA (A− / A+)');
  await openT('trenes');
  if (await page.$('#reader.chrome')) await menu();
  // Avanzar a mitad del capítulo 1
  for (let i = 0; i < 6; i++) { await page.touchscreen.tap(390, 450); await w(150); }
  await w(350);
  const beforeFoot = await foot();
  const beforeChars = await chars();
  await menu();
  // Guardar marcador para comprobar conservación de línea independientemente
  await page.click('[data-act=mark]'); await w(250);
  const qbtns = await page.$$eval('.qbtn', els => els.map(e => {
    const r = e.getBoundingClientRect();
    return { text: e.innerText.trim(), w: Math.round(r.width), h: Math.round(r.height), dis: e.disabled };
  }));
  T('botones A− / A+ grandes y usables con una mano', qbtns.length === 2 && qbtns[0].text === 'A−' && qbtns[1].text === 'A+' && qbtns.every(b => b.h >= 50 && b.w >= 150), qbtns);
  T('herramientas existentes intactas', (await page.$$eval('.tool span', e => e.map(x => x.innerText))).join() === 'Índice,Escuchar,Noche,Texto');

  const size0 = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.stage iframe').contentDocument.querySelector('p')).fontSize));
  for (let i = 0; i < 5; i++) { await page.click('[data-act=qsize][data-d="1"]'); await w(80); }
  const hudOn = await page.$eval('.size-hud', e => [e.classList.contains('in'), e.textContent]);
  T('muestra brevemente el tamaño al cambiar', hudOn[0] === true && hudOn[1] === '24', hudOn);
  await shot('80-qsize-hud');
  const size1 = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.stage iframe').contentDocument.querySelector('p')).fontSize));
  T('A+ aumenta la letra en el lugar', size1 > size0 * 1.2, [size0, size1]);
  T('conserva la posición de lectura (mismo marcador y capítulo)', await page.$eval('#reader', e => e.classList.contains('marked')) && (await foot()).split('|')[0] === beforeFoot.split('|')[0], [beforeFoot, await foot()]);
  await w(1400);
  T('el número de tamaño se oculta solo', await page.$eval('.size-hud', e => !e.classList.contains('in')));
  let s = await state();
  T('sincronizado con el ajuste de tamaño (24)', s.settings.size === 24, s.settings.size);

  for (let i = 0; i < 5; i++) { await page.click('[data-act=qsize][data-d="-1"]'); await w(80); }
  await w(250);
  T('A− regresa al tamaño y al mismo texto exacto', (await state()).settings.size === 19 && (await chars()) === beforeChars, [beforeChars, await chars()]);

  // Comprobar límites (12 a 36)
  for (let i = 0; i < 10; i++) await page.click('[data-act=qsize][data-d="-1"]', { force: true });
  await w(150);
  T('tope mínimo en 12 deshabilita A−', (await state()).settings.size === 12 && await page.$eval('[data-act=qsize][data-d="-1"]', e => e.disabled));
  for (let i = 0; i < 26; i++) await page.click('[data-act=qsize][data-d="1"]', { force: true });
  await w(150);
  T('tope máximo en 36 deshabilita A+', (await state()).settings.size === 36 && await page.$eval('[data-act=qsize][data-d="1"]', e => e.disabled));
  // Restaurar a 19
  for (let i = 0; i < 17; i++) await page.click('[data-act=qsize][data-d="-1"]');
  await w(200);
  await close();

  // PDF no muestra A− / A+
  await openT('Manual'); await menu();
  T('PDF conserva Alejar/Acercar y no muestra A− / A+', !(await page.$('.qsize')) && !!(await page.$('[data-act=zoomin]')));
  await close();

  console.log('2. FILTRO CÁLIDO NOCTURNO');
  await page.click('[data-act=tab][data-k=settings]'); await w(250);
  T('en Ajustes > Lectura inicia apagado', /Filtro cálido/.test(await page.innerText('#main')) && (await page.innerText('.wval')) === 'Apagado' && await page.$eval('.wov', e => e.hidden));
  // Ajustar al máximo con vista previa en vivo
  await page.$eval('.wrange', e => { e.value = 100; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
  await w(200);
  const prevState = await page.$eval('.wov', e => [!e.hidden, getComputedStyle(e).backgroundColor, getComputedStyle(e).mixBlendMode]);
  T('vista previa en vivo al ajustar', (await page.innerText('.wval')) === 'Fuerte (100 %)' && prevState[0] && prevState[2] === 'multiply', prevState);
  await shot('81-ajustes-filtro');
  T('capa cálida NO se aplica fuera del lector', !(await page.$('.warmth')));

  // Reinicio para comprobar persistencia entre sesiones
  await page.reload(); await w(400);
  T('filtro cálido se guarda entre sesiones', (await state()).settings.warmth === 100, (await state()).settings.warmth);

  await openT('trenes');
  const warmInfo = await page.$eval('.warmth', e => [!e.hidden, getComputedStyle(e).backgroundColor, getComputedStyle(e).mixBlendMode, getComputedStyle(e).pointerEvents]);
  T('capa cálida activa dentro del lector sin bloquear toques', warmInfo[0] && warmInfo[2] === 'multiply' && warmInfo[3] === 'none', warmInfo);
  await shot('82-filtro-claro-max');

  // Comprobar legibilidad (contraste WCAG) al máximo en los 4 colores de página
  const filterRgb = rgb(warmInfo[1]);
  const themes = [['light', [253, 252, 249], [29, 27, 24]], ['sepia', [244, 232, 210], [70, 56, 42]], ['dark', [23, 24, 28], [207, 205, 200]], ['black', [0, 0, 0], [185, 183, 178]]];
  const ratios = themes.map(([k, bg, fg]) => [k, +contrast(mul(bg, filterRgb), mul(fg, filterRgb)).toFixed(2)]);
  T('al máximo sigue legible en Claro, Sepia, Noche y Negro (WCAG AA+)', ratios.every(([, r]) => r >= 4.5), ratios);

  // Probar vista en vivo dentro del lector sin mover la posición del libro
  const footWarm = await foot();
  await menu(); await page.click('[data-act=night]'); await w(250);
  await menu(); await shot('83-filtro-noche-max'); await menu();
  await page.click('[data-act=look]'); await w(300);
  await page.$eval('.scrim.in .wrange', e => { e.value = 40; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
  await w(200);
  T('ajustar filtro en el lector actualiza en vivo y no mueve el avance', (await state()).settings.warmth === 40 && (await foot()) === footWarm && await page.$eval('.warmth', e => !e.hidden));
  await page.$eval('.scrim.in .wrange', e => { e.value = 0; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
  await w(150);
  T('apagar filtro oculta la capa cálida', await page.$eval('.warmth', e => e.hidden));
  await close(); await close();

  console.log('3. RECORDATORIO DE DESCANSO 20-20-20');
  await page.click('[data-act=tab][data-k=settings]'); await w(250);
  T('apagado por defecto en Ajustes > Lectura', await page.$eval('[data-act=toggle][data-k=rest] .sw', e => e.getAttribute('aria-checked') === 'false'));

  // Simular paso del tiempo monotónico y lectura activa en tick() sin esperar 20 minutos reales
  await page.evaluate(() => {
    window.__realNow = Date.now;
    window.__clockOff = 0;
    Date.now = () => window.__realNow() + window.__clockOff;
  });
  const fastForward = async (minutes) => {
    for (let i = 0; i < minutes; i++) {
      await page.evaluate(() => {
        window.__clockOff += 60000;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      // Simular lectura activa (alternar página derecha/izquierda cada 2 min)
      if (i % 2 === 1) await page.keyboard.press(i % 4 === 1 ? 'ArrowRight' : 'ArrowLeft');
    }
    await w(250);
  };

  // Apagado: 25 min no muestra aviso
  await page.click('[data-act=tab][data-k=library]'); await w(200);
  await openT('trenes');
  await fastForward(25);
  T('apagado: tras 25 min no aparece el recordatorio', await page.$eval('.rest', e => e.hidden));
  await close();

  // Encender en Ajustes > Lectura
  await page.click('[data-act=tab][data-k=settings]'); await w(200);
  await page.click('[data-act=toggle][data-k=rest]'); await w(200);
  T('encender interruptor se guarda', (await state()).settings.rest === true && await page.$eval('[data-act=toggle][data-k=rest] .sw', e => e.getAttribute('aria-checked') === 'true'));
  await page.reload(); await w(400);
  T('interruptor persiste tras reiniciar', (await state()).settings.rest === true);

  await openT('trenes');
  if (await page.$('#reader.chrome')) await menu();
  await fastForward(18);
  T('antes de 20 min aún no aparece', await page.$eval('.rest', e => e.hidden));
  await fastForward(3);
  const restText = await page.$eval('.rest', e => [!e.hidden, e.classList.contains('in'), e.querySelector('p').innerText.trim()]);
  T('a los 20 min aparece con el texto exacto', restText[0] && restText[1] && restText[2] === 'Descansa la vista: mira algo lejos por 20 segundos.', restText);
  await shot('84-recordatorio');

  // Nunca bloquea la lectura: pasar página funciona mientras el aviso está visible
  const beforeTurn = await foot();
  await page.touchscreen.tap(390, 450); await w(450);
  T('no bloquea la lectura (se puede pasar página con el aviso visible)', (await foot()) !== beforeTurn, [beforeTurn, await foot()]);

  // Cerrar el aviso reinicia el temporizador
  await page.click('[data-act=restclose]'); await w(350);
  T('se puede cerrar el aviso', await page.$eval('.rest', e => e.hidden));
  await fastForward(12);
  T('al cerrar reinicia el temporizador (a los 12 min no vuelve)', await page.$eval('.rest', e => e.hidden));
  await fastForward(9);
  T('vuelve a salir tras otros 20 min', await page.$eval('.rest', e => !e.hidden));

  // Cerrar el libro reinicia el temporizador
  await close(); await w(300);
  await openT('trenes');
  if (await page.$('#reader.chrome')) await menu();
  T('cerrar el libro reinicia el temporizador', await page.$eval('.rest', e => e.hidden));
  await fastForward(15);
  T('libro reabierto: a los 15 min no sale todavía', await page.$eval('.rest', e => e.hidden));
  await close();

  // Verificar ajustes existentes siguen intactos
  await page.click('[data-act=tab][data-k=settings]'); await w(250);
  const setTxt = await page.innerText('#main');
  const existingOk = ['Color de la página', 'Automático', 'Claro', 'Sepia', 'Noche', 'Negro', 'Tamaño de letra', 'Tipografía', 'Literata', 'Sans', 'Atkinson', 'La del libro', 'Interlineado', 'Márgenes', 'Justificar texto', 'Mantener pantalla encendida', 'Filtro cálido', 'Recordatorio de descanso'].every(x => setTxt.includes(x));
  T('todos los ajustes existentes y nuevos están presentes', existingOk);
  T('sin mencionar IA en la interfaz', !/\b(IA|inteligencia artificial|AI)\b/i.test(setTxt));

  const errs = t.errs.filter(e => !/allow-scripts/.test(e));
  T('sin errores de consola', !errs.length, errs);
  T('cero peticiones externas', !t.ext.length, t.ext);

  console.log(`\n${ok} bien, ${bad} mal`);
  await t.br.close();
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error('CRASH', e.stack ? e.stack.slice(0, 900) : e); process.exit(2); });
