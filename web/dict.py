#!/usr/bin/env python3
"""Arma los diccionarios sin conexión en web/www/dict a partir de paquetes de Ubuntu:
dict-freedict-spa-eng, dict-freedict-eng-spa, mythes-es, hunspell-es, wordnet-base.
Las definiciones en español vienen de es-def.tsv.gz (ver wikcionario.py)."""
import gzip, os, re, sys, zlib, unicodedata, shutil, collections
out = sys.argv[1]; shutil.rmtree(out, ignore_errors=True); os.makedirs(out)
norm = lambda s: ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn').lower()
def shard(name, rows):
    d = collections.defaultdict(list)
    for w, v in rows:
        k = norm(w); c = k[:1] if k[:1].isascii() and k[:1].isalpha() else '_'
        d[c].append(f'{w}\t{v}')
    os.makedirs(f'{out}/{name}')
    for c, l in d.items(): open(f'{out}/{name}/{c}.txt', 'w').write('\n'.join(l))
    print(name, sum(map(len, d.values())))
def freedict(f):
    raw = zlib.decompress(open(f'/usr/share/dictd/freedict-{f}.dict.dz', 'rb').read(), 31)
    A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    num = lambda s: sum(A.index(c) * 64 ** i for i, c in enumerate(reversed(s)))
    for l in open(f'/usr/share/dictd/freedict-{f}.index', encoding='utf8'):
        w, o, n = l.rstrip('\n').split('\t')
        if w.startswith('00'): continue
        e = raw[num(o):num(o) + num(n)].decode().strip().split('\n')
        head = re.sub(r'\s*/.*$', '', e[0]).strip()
        body = [re.sub(r'^\d+\.\s*', '', x.strip()) for x in e[1:] if x.strip()]
        if head and body: yield head, '|'.join(body)
shard('es-en', sorted(set(freedict('spa-eng')))); shard('en-es', sorted(set(freedict('eng-spa'))))
def thes():
    L = open('/usr/share/mythes/th_es_MX_v2.dat', encoding='latin-1').read().split('\n'); i = 1
    while i < len(L) and '|' in L[i]:
        w, n = L[i].split('|'); g = [', '.join(x.split('|')[1:]).replace(' (NoRAE)', '') for x in L[i + 1:i + 1 + int(n)]]; i += 1 + int(n)
        yield w, '|'.join(g)
shard('sin', thes())
here = os.path.dirname(os.path.abspath(__file__))
shard('es', (l.split('\t', 1) for l in gzip.open(here + '/es-def.tsv.gz', 'rt', encoding='utf8').read().splitlines()))
S = '/usr/share/wordnet/'; defs = {}
for pos in 'noun verb adj adv'.split():
    for l in open(S + 'data.' + pos):
        if l[0] != ' ':
            g = l.split(' | ', 1)[1].strip(); defs[pos, l[:8]] = re.split(r';\s*"', g)[0]
W = collections.OrderedDict()
for pos, ab in ('noun', 'n.'), ('verb', 'v.'), ('adj', 'adj.'), ('adv', 'adv.'):
    for l in open(S + 'index.' + pos):
        if l[0] == ' ': continue
        p = l.split(); w = p[0]
        if '_' in w or not w[0].isalpha(): continue
        n = int(p[2]); W.setdefault(w, []).extend(f'{ab} {defs[pos, o]}' for o in p[-n:][:4 if pos != 'noun' else 5])
shard('en', sorted((w, '|'.join(v[:9])) for w, v in W.items()))
exc = {}
for pos in 'noun verb adj adv'.split():
    for l in open(S + pos + '.exc'):
        a = l.split()
        if '_' not in l: exc.setdefault(a[0], a[1])
open(out + '/en-irregular.txt', 'w').write('\n'.join(f'{a}\t{b}' for a, b in exc.items()))
rules = set()
for l in open('/usr/share/hunspell/es_MX.aff', encoding='utf8', errors='replace'):
    p = l.split()
    if p[:1] == ['SFX'] and len(p) >= 5:
        add = p[3].split('/')[0]; rules.add((('' if add == '0' else add), '' if p[2] == '0' else p[2], '' if p[4] == '.' else p[4]))
open(out + '/es-sufijos.txt', 'w').write('\n'.join('\t'.join(r) for r in sorted(rules)))
print('reglas', len(rules))
os.makedirs(out + '/licencias')
for f in 'dict-freedict-spa-eng dict-freedict-eng-spa mythes-es hunspell-es wordnet-base'.split():
    shutil.copyfile(f'/usr/share/doc/{f}/copyright', f'{out}/licencias/{f}.txt')
open(out + '/licencias/wikcionario.txt', 'w').write('Definiciones en español: Wikcionario (https://es.wiktionary.org), de sus colaboradores, '
    'extraídas con Wiktextract (https://kaikki.org) y filtradas para Hojea.\nLicencia Creative Commons Atribución-CompartirIgual 4.0: https://creativecommons.org/licenses/by-sa/4.0/deed.es\n')
