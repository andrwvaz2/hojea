// Corre dentro de la ventana real (HOJEA_PRUEBA, función "prueba" de Cargo) con los libros de libros.py ya importados.
(async () => {
  const $ = s => document.querySelector(s), all = s => Array.from(document.querySelectorAll(s)), w = ms => new Promise(r => setTimeout(r, ms));
  const call = (m, a = {}) => JSON.parse(window.Native.call(m, JSON.stringify(a))).ok;
  const until = async (f, n) => { for (let i = 0; i < 150; i++) { const v = f(); if (v) return v; await w(100); } throw new Error('se agotó el tiempo: ' + n); };
  let bad = 0; const T = (n, c, x) => { if (!c) bad++; call('prueba', { text: `${c ? '  ok   ' : ' FALLA '}${n}${c || x === undefined ? '' : ' → ' + JSON.stringify(x)}` }); };
  const errs = []; addEventListener('error', e => errs.push(e.message)); addEventListener('unhandledrejection', e => errs.push(String(e.reason)));
  try {
    await until(() => all('.card').length === 2 && !/Preparando/.test($('#main').innerText), 'importar');
    const db = () => call('state'), book = t => Object.values(db().books).find(b => b.title.includes(t));
    T('EPUB con autor y portada', book('prueba').author === 'Nadie' && !!book('prueba').cover, book('prueba'));
    T('TXT convertido a EPUB', book('camino') && book('camino').type === 'epub' && book('camino').label === 'TXT', book('camino'));
    await until(() => { const i = $('.card .cover img'); return i && i.naturalWidth; }, 'portada'); T('portada visible', true);

    const open = async t => { all('.card').find(c => c.innerText.includes(t)).click(); await until(() => $('#reader') && !$('.loading'), 'abrir ' + t); await w(400); };
    const doc = () => $('.stage iframe').contentDocument, foot = () => $('.foot').innerText, key = k => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    const at = (el, type, o = {}) => { const r = el.getClientRects()[0]; el.dispatchEvent(new (doc().defaultView.MouseEvent)(type, Object.assign({ bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }, o))); };
    await open('prueba');
    T('el libro no ejecuta código', window.HACK === undefined && !doc().documentElement.hasAttribute('data-hack'), window.HACK);
    at(doc().querySelector('#js'), 'click'); await w(200); T('los enlaces javascript: no hacen nada', window.HACK === undefined);
    T('ningún recurso salió de Hojea', performance.getEntriesByType('resource').every(r => r.name.startsWith(location.origin) || /^(blob|data):/.test(r.name)));
    let out = 'sin respuesta'; try { await fetch('http://hojea-fuga.example/'); out = 'respondió'; } catch (e) { out = 'bloqueado'; } T('la interfaz tampoco puede usar la red', out === 'bloqueado', out);

    const f0 = foot(); key('ArrowRight'); await w(500); const f1 = foot(); T('la flecha pasa de página', f1 !== f0, [f0, f1]);
    at(doc().body, 'click', { clientX: innerWidth - 4, clientY: 300 }); await w(500); const f2 = foot(); T('un clic en el margen pasa de página', f2 !== f1, [f1, f2]);
    doc().dispatchEvent(new (doc().defaultView.WheelEvent)('wheel', { deltaY: -100, bubbles: true, cancelable: true })); await w(500); T('la rueda regresa', foot() === f1, foot());
    key('ArrowLeft'); await w(500);

    const link = Array.from(doc().links).pop(), late = doc().createElement('a'); late.href = '#'; late.textContent = 'fin'; doc().body.appendChild(late);
    late.focus(); await w(400); T('Tab a otra página la deja alineada', doc().defaultView.scrollX > 0 && doc().defaultView.scrollX % innerWidth === 0, doc().defaultView.scrollX);
    link.focus(); await w(400); T('y de regreso', doc().defaultView.scrollX === 0, doc().defaultView.scrollX); late.remove();

    const word = doc().querySelector('#w'), sel = doc().defaultView.getSelection(); sel.selectAllChildren(word); at(word, 'dblclick');
    await until(() => $('.dict'), 'diccionario'); T('doble clic abre el diccionario con sinónimos', /Definición/.test($('.dict').innerText) && /Sinónimos/.test($('.dict').innerText) && /ventana/.test($('.dict').innerText), $('.dict').innerText.slice(0, 200));
    key('Escape'); await until(() => !$('.dict') && $('.float .swt'), 'barra de selección'); $('.float .swt').click(); await w(300);
    const mark = Object.values(db().marks)[0]; T('resaltado guardado', mark && mark.snippet === 'Ventanas' && mark.kind === 'hl', mark);
    T('sin voz ni compartir en la barra', !$('[data-act=listen],[data-act=listenhere]'));

    const px = () => parseFloat(getComputedStyle(doc().querySelector('p')).fontSize), p0 = px();
    $('[data-act=look]').click(); await w(300); $('[data-k=size][data-d="1"]').click(); await w(200); T('tamaño de letra', px() > p0, [p0, px()]);
    const l0 = getComputedStyle(doc().querySelector('p')).lineHeight; $('[data-k=lh][data-d="1"]').click(); await w(200); T('interlineado', getComputedStyle(doc().querySelector('p')).lineHeight !== l0);
    for (const [k, c] of [['sepia', 'rgb(244, 232, 210)'], ['dark', 'rgb(23, 24, 28)'], ['light', 'rgb(253, 252, 249)']]) { $(`[data-k=reader][data-v=${k}]`).click(); await w(200); const bg = getComputedStyle(doc().documentElement).backgroundColor; T('tema ' + k, bg === c, bg); }
    key('Escape'); await w(400);
    // el resaltado debe quedar sobre su palabra, también después de cambiar la letra y el tamaño de la ventana
    const gap = () => { const r = doc().createRange(); r.selectNodeContents(doc().querySelector('#w')); return Math.abs(r.getBoundingClientRect().right - doc().querySelector('[data-k=hl] > div').getBoundingClientRect().right); };
    T('resaltado alineado', gap() < 4, gap());
    T('tipografía cargada al medir', doc().fonts.check('16px "Hj Literata"'));
    call('full'); await w(900); T('pantalla completa', gap() < 4 && doc().fonts.check('16px "Hj Literata"'), gap()); call('full', { off: true }); await w(900);
    $('[data-act=toc]').click(); await w(300); all('.tc')[1].click(); await w(900); T('el índice salta de capítulo', /Capítulo dos/.test(foot()), foot());
    key('Escape'); await until(() => !$('#reader'), 'cerrar'); const pr = book('prueba').progress; T('avance guardado', pr >= 0.5, pr);
    await open('prueba'); T('reabre donde iba', /Capítulo dos/.test(foot()), foot()); key('Escape'); await until(() => !$('#reader'), 'cerrar');
    await open('camino'); key('ArrowRight'); await w(900); T('TXT con acentos y capítulos', /niño/.test(doc().body.innerText) && /CAPÍTULO I/.test(doc().body.innerText)); key('Escape'); await until(() => !$('#reader'), 'cerrar');
    T('sin errores', !errs.length, errs);
  } catch (e) { T('CORTE ' + e.message + ' ' + (e.stack || '').slice(0, 300), false); }
  call('prueba', { text: bad ? `${bad} mal` : 'todo bien', exit: bad ? 1 : 0 });
})();
