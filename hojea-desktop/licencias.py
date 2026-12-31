#!/usr/bin/env python3
"""Reúne en src-tauri/licencias-rust.txt los avisos de las bibliotecas de Rust que van dentro de la app, en los tres sistemas.
Se ejecuta a mano al cambiar Cargo.lock."""
import json, pathlib, re, subprocess
here = pathlib.Path(__file__).resolve().parent / 'src-tauri'
m = json.loads(subprocess.check_output(['cargo', 'metadata', '--locked', '--format-version=1', '--manifest-path', here / 'Cargo.toml']))
pk = {p['id']: p for p in m['packages']}; nodes = {n['id']: n for n in m['resolve']['nodes']}
seen, todo = set(), [m['resolve']['root']]
while todo:  # solo lo que se enlaza: sin dependencias de compilación ni de prueba
    i = todo.pop()
    if i in seen: continue
    seen.add(i); todo += [d['pkg'] for d in nodes[i]['deps'] if any(k['kind'] is None for k in d['dep_kinds'])]
seen.discard(m['resolve']['root'])
texts, bare = {}, []
for p in sorted((pk[i] for i in seen), key=lambda p: (p['name'], p['version'])):
    name = f"{p['name']} {p['version']} ({p['license'] or 'ver archivo'})"; d = pathlib.Path(p['manifest_path']).parent
    fs = {f for f in d.iterdir() if f.is_file() and re.match(r'(licen[sc]e|copying|copyright|notice|unlicense)', f.name, re.I)}
    if p['license_file'] and (d / p['license_file']).is_file(): fs.add(d / p['license_file'])
    for f in sorted(fs): texts.setdefault('\n'.join(l.rstrip() for l in f.read_text('utf8', 'replace').strip().splitlines()), []).append(name)
    if not fs: bare.append(f"{name}\n  {', '.join(p['authors']) or 'Autores en el repositorio'}\n  {p['repository'] or 'https://crates.io/crates/' + p['name']}")
rule = '\n\n' + '=' * 78 + '\n\n'
out = ['Hojea para computadora incluye estas bibliotecas de Rust, con sus licencias.'] + ['\n'.join(dict.fromkeys(n)) + '\n\n' + t for t, n in texts.items()]
if bare: out.append('Estas bibliotecas declaran su licencia sin incluir el texto en el paquete:\n\n' + '\n'.join(bare))
(here / 'licencias-rust.txt').write_text(rule.join(out) + '\n', 'utf8')
print(len(seen), 'bibliotecas,', len(texts), 'textos,', len(bare), 'sin texto propio')
