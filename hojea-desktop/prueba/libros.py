#!/usr/bin/env python3
"""Crea los libros de prueba en la carpeta indicada: un EPUB que intenta ejecutar código y salir a la red, y un TXT."""
import sys, zipfile
out = sys.argv[1]
C = '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="O/c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
P = '<p>Las ventanas de la casa daban al río y nadie recordaba cuándo se habían abierto por última vez.</p>' * 40
X = '''<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title>
<link rel="preconnect" href="http://hojea-fuga.example/"/><link rel="dns-prefetch" href="http://hojea-fuga.example/"/><link rel="stylesheet" href="http://hojea-fuga.example/a.css"/>
<script>parent.HACK = 1; document.documentElement.setAttribute('data-hack', 1)</script></head>
<body onload="parent.HACK = 2"><h1>Capítulo %d</h1><p id="w">Ventanas</p><img src="http://hojea-fuga.example/a.png" onerror="parent.HACK = 3" alt=""/><img src="/__call" alt=""/>
<p><a id="js" href="javascript:parent.HACK=4">enlace</a></p><iframe src="http://hojea-fuga.example/"></iframe>%s</body></html>'''
SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#a8482b"/></svg>'
OPF = '''<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">p</dc:identifier><dc:title>Libro de prueba</dc:title><dc:creator>Nadie</dc:creator><dc:language>es</dc:language></metadata>
<manifest><item id="n" href="n.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="v" href="v.svg" media-type="image/svg+xml" properties="cover-image"/><item id="a" href="cap%20uno.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>'''
NAV = '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="cap%20uno.xhtml">Capítulo uno</a></li><li><a href="b.xhtml">Capítulo dos</a></li></ol></nav></body></html>'
with zipfile.ZipFile(f'{out}/prueba.epub', 'w', zipfile.ZIP_DEFLATED) as z:
    for n, s in {'mimetype': 'application/epub+zip', 'META-INF/container.xml': C, 'O/c.opf': OPF, 'O/n.xhtml': NAV, 'O/v.svg': SVG, 'O/cap uno.xhtml': X % (1, P), 'O/b.xhtml': X % (2, P)}.items(): z.writestr(n, s)
with open(f'{out}/camino.txt', 'wb') as f:
    f.write(('El camino\n\n' + ''.join(f'CAPÍTULO {n}\n\n' + 'El niño miró el camino. ' * 300 + '\n\n' for n in ('I', 'II'))).encode('cp1252'))
