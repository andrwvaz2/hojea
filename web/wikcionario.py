#!/usr/bin/env python3
"""Rehace es-def.tsv.gz (definiciones en español de Wikcionario, CC BY-SA 4.0).
Solo hace falta para actualizar los datos; la compilación usa el archivo ya generado.
  curl -O https://kaikki.org/eswiktionary/raw-wiktextract-data.jsonl.gz && python3 wikcionario.py raw-wiktextract-data.jsonl.gz"""
import gzip, json, os, sys
D = {}
for l in gzip.open(sys.argv[1], 'rt', encoding='utf8'):
    if '"es"' not in l: continue
    e = json.loads(l); w = e.get('word', '')
    if e.get('lang_code') != 'es' or not w or ' ' in w or e.get('pos') == 'name': continue
    for s in e.get('senses', []):
        if 'form-of' in s.get('tags', []) or s.get('form_of'): continue  # conjugaciones y plurales: la app busca la forma base
        for g in s.get('glosses', [])[:1]:
            g = ' '.join(g.replace('|', '/').split())
            if g and g not in D.setdefault(w, []): D[w].append(g)
data = ''.join(f"{w}\t{'|'.join(g)}\n" for w, g in sorted(D.items()) if g)
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'es-def.tsv.gz')
with open(out, 'wb') as f: f.write(gzip.compress(data.encode(), 9, mtime=0))
print(len(data.splitlines()), 'palabras')
