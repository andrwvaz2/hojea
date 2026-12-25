"""Imprime una hoja de contactos de las capturas como base64 entre marcas."""
import sys, io, glob, base64
from PIL import Image, ImageDraw
f = sorted(glob.glob(sys.argv[1] + '/*.png')); H = 520
if f:
    ims = []
    for x in f:
        i = Image.open(x).convert('RGB'); i = i.resize((max(1, i.width * H // i.height), H)); ImageDraw.Draw(i).text((6, H - 14), x.split('/')[-1][:-4], fill='red'); ims.append(i)
    rows = [ims[k:k + 8] for k in range(0, len(ims), 8)]; W = max(sum(i.width + 6 for i in r) for r in rows)
    o = Image.new('RGB', (W, len(rows) * (H + 6)), 'magenta')
    for y, r in enumerate(rows):
        x = 0
        for i in r: o.paste(i, (x, y * (H + 6))); x += i.width + 6
    b = io.BytesIO(); o.save(b, 'JPEG', quality=55); s = base64.b64encode(b.getvalue()).decode()
    print('@@INICIO'); [print('@@' + s[k:k + 4000]) for k in range(0, len(s), 4000)]; print('@@FIN')
