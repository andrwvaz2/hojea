"""Genera libros de prueba originales, incluidos casos difíciles."""
import os, zipfile, io, random
os.chdir(os.path.dirname(os.path.abspath(__file__))); os.makedirs("files", exist_ok=True)
from PIL import Image, ImageDraw
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A5, landscape
from reportlab.lib import pdfencrypt
random.seed(7)
W="la casa junto al río guardaba un silencio antiguo cuando María abrió la ventana y vio pasar los trenes cargados de caña hacia el norte mientras su abuela contaba historias de pájaros coyotes y maíz que nadie más quería escuchar porque el pueblo entero había aprendido a olvidar con paciencia y disciplina".split()
def sent():
    s=[random.choice(W) for _ in range(random.randint(8,22))]; return " ".join(s).capitalize()+"."
def para(): return " ".join(sent() for _ in range(random.randint(3,6)))
def cover(t,bg,fg,shape):
    im=Image.new("RGB",(600,900),bg); d=ImageDraw.Draw(im); shape(d); b=io.BytesIO()
    from PIL import ImageFont
    f=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",64)
    y=80
    for l in t.split("|"): d.text((50,y),l,font=f,fill=fg); y+=80
    im.save(b,"JPEG",quality=88); return b.getvalue()
C='<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="%s" media-type="application/oebps-package+xml"/></rootfiles></container>'
def epub(fn,opfpath,opf,files,extra={}):
    with zipfile.ZipFile("files/"+fn,"w",zipfile.ZIP_DEFLATED) as z:
        z.writestr("mimetype","application/epub+zip",zipfile.ZIP_STORED); z.writestr("META-INF/container.xml",C%opfpath); z.writestr(opfpath,opf)
        for k,v in {**files,**extra}.items(): z.writestr(k,v)
X='<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="es"><head><title>x</title><link rel="stylesheet" href="../Estilo%%20uno.css"/></head><body>%s</body></html>'
def book3(fn,title,author,cov,n=6,paras=30):
    f={}; man=''; sp=''; nav=''
    for i in range(1,n+1):
        ps="".join(f"<p>{para()}</p>" for _ in range(paras))
        body=f'<h1 id="t">Capítulo {i}</h1>{ps[:len(ps)//2 - 0] if 0 else ps}<h2 id="s2">Segunda parte</h2><p>{para()} Ver <a href="capitulo%20{1 if i>1 else 2}.xhtml#s2" id="ref">la otra parte</a> o <a href="https://example.org/x">un sitio</a>.</p><script>document.title="HACK";document.body.innerHTML="HACK"; parent.HACK=1</script>'
        f[f"OEBPS/Text/capitulo {i}.xhtml"]=X%body
        man+=f'<item id="c{i}" href="Text/capitulo%20{i}.xhtml" media-type="application/xhtml+xml"/>'; sp+=f'<itemref idref="c{i}"/>'
        nav+=f'<li><a href="Text/capitulo%20{i}.xhtml">Capítulo {i}: {sent()[:28]}</a><ol><li><a href="Text/capitulo%20{i}.xhtml#s2">Segunda parte</a></li></ol></li>'
    f["OEBPS/Estilo uno.css"]="body{margin:5%;color:#000;background:#fff;font-family:serif} p{font-size:14px;text-indent:1.2em;margin:0} h1{font-size:28px;color:#800}"
    f["OEBPS/nav.xhtml"]=X%f'<nav epub:type="toc"><ol>{nav}</ol></nav>'
    f["OEBPS/img/c.jpg"]=cov
    f["OEBPS/Text/cov.xhtml"]=X%'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100%" height="100%" viewBox="0 0 600 900"><image width="600" height="900" xlink:href="../img/c.jpg"/></svg>'
    opf=f'<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">{fn}</dc:identifier><dc:title>{title}</dc:title><dc:creator>{author}</dc:creator><dc:language>es</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="Estilo%20uno.css" media-type="text/css"/><item id="cv" href="img/c.jpg" media-type="image/jpeg" properties="cover-image"/><item id="cp" href="Text/cov.xhtml" media-type="application/xhtml+xml"/>{man}</manifest><spine><itemref idref="cp"/>{sp}</spine></package>'
    epub(fn,"OEBPS/content.opf",opf,f)
book3("trenes.epub","Los trenes de caña","Elena Villaseñor",cover("Los trenes|de caña","#c4552d","#ffeccf",lambda d:[d.ellipse((150,350,650,850),fill="#f0a63c"),d.rectangle((0,700,600,900),fill="#5b2414")]))
book3("jardin.epub","El jardín de Tacubaya","Rodrigo Santibáñez",cover("El jardín de|Tacubaya","#1f5c46","#e9f5d0",lambda d:[d.ellipse((x,400+x//2,x+180,580+x//2),fill="#7fb069") for x in range(0,600,140)]),4)
book3("marea.epub","Marea baja","Inés Quintanar",cover("Marea|baja","#214a8a","#dff0ff",lambda d:[d.arc((-100,300+k*70,700,800+k*70),180,360,fill="#9cc7f2",width=16) for k in range(6)]),3)
# EPUB 2: ncx, HTML mal formado, sin portada, chars raros en href
bad='<html><head><title>x</title></head><body><h2>Parte uno</h2><p>Texto con &nbsp;entidad y <br> sin cerrar <b>negritas</p>'+"".join(f"<p>{para()}" for _ in range(25))+'</body></html>'
ncx='<?xml version="1.0"?><!DOCTYPE ncx PUBLIC "-//NISO//DTD ncx 2005-1//EN" "http://www.daisy.org/z3986/2005/ncx-2005-1.dtd"><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap><navPoint id="a" playOrder="1"><navLabel><text>Parte uno</text></navLabel><content src="a+1.xhtml"/></navPoint><navPoint id="b" playOrder="2"><navLabel><text>Parte dos &amp; final</text></navLabel><content src="b.html"/></navPoint></navMap></ncx>'
opf='<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Cuentos &lt;viejos&gt; &amp; rotos</dc:title><dc:creator>Anónimo</dc:creator></metadata><manifest><item id="a" href="a+1.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.html" media-type="application/xhtml+xml"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/></manifest><spine toc="ncx"><itemref idref="a"/><itemref idref="falta"/><itemref idref="b"/></spine></package>'
epub("viejo.epub","content.opf",opf,{"a+1.xhtml":bad,"b.html":bad.replace("uno","dos"),"toc.ncx":ncx})
epub("drm.epub","content.opf",opf.replace("Cuentos","DRM"),{"a+1.xhtml":b"\x00\x99garbage","b.html":"x","toc.ncx":ncx,"META-INF/encryption.xml":'<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/></enc:EncryptedData></encryption>'})
open("files/falso.epub","wb").write(b"PK\x03\x04 no es un zip"); open("files/nota.txt","w").write("hola")
def pdf(fn,title,author,n,enc=None,mixed=False,toc=True):
    c=canvas.Canvas("files/"+fn,pagesize=A5,encrypt=enc); 
    if title: c.setTitle(title); c.setAuthor(author)
    for i in range(1,n+1):
        sz=landscape(A5) if mixed and i%4==0 else A5; c.setPageSize(sz); w,h=sz
        if i==1: c.setFillColorRGB(.42,.23,.5); c.rect(0,0,w,h,fill=1); c.setFillColorRGB(1,.9,.95); c.setFont("Helvetica-Bold",28); c.drawString(36,h-110,title or "Sin datos")
        else:
            c.setFont("Helvetica",11); y=h-60; c.drawString(40,y,f"Página {i}")
            while y>70: y-=16; c.drawString(40,y," ".join(random.choice(W) for _ in range(9))[:int(w/6.2)])
        if toc and i%5==1: c.bookmarkPage(f"p{i}"); c.addOutlineEntry(f"Sección {i//5+1}",f"p{i}",0)
        if i==2 and toc: c.linkRect("",f"p{11 if n>11 else 1}",(40,h-64,120,h-48))
        c.showPage()
    c.save()
pdf("manual.pdf","Manual de riego","Cooperativa Atoyac",40,mixed=True)
pdf("clave.pdf","Informe reservado","X",3,enc=pdfencrypt.StandardEncryption("abc123",canPrint=0),toc=False)
pdf("grande.pdf","Enciclopedia","",1500)
pdf("sin_datos_2024.pdf",None,None,1,toc=False)

# ---------- formatos de la versión 1.1
import subprocess, base64
def font(sz):
    from PIL import ImageFont
    return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",sz)
os_ok=lambda *a: subprocess.run(a,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
import shutil; shutil.copy("files/jardin.epub","files/_k.epub")
os_ok("ebook-convert","files/_k.epub","files/kindle_viejo.mobi","--mobi-file-type","old","--title","Kindle viejo")
os_ok("ebook-convert","files/_k.epub","files/kindle_doble.mobi","--mobi-file-type","both","--title","Kindle doble")
os_ok("ebook-convert","files/_k.epub","files/kindle_nuevo.azw3","--title","Kindle nuevo")
d=bytearray(open("files/kindle_nuevo.azw3","rb").read()); r0=int.from_bytes(d[78:82],"big"); d[r0+13]=2; d[-3]^=1; open("files/kindle_drm.azw3","wb").write(d)
img=base64.b64encode(cover("Libro|FB2","#5b2a86","#ffe",lambda d:d.ellipse((100,400,500,800),fill="#c9f"))).decode()
fb=f"""<?xml version="1.0" encoding="windows-1252"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink"><description><title-info><genre>prose</genre><author><first-name>Tomás</first-name><last-name>Ibáñez</last-name></author><book-title>El faro &amp; la niebla</book-title><coverpage><image l:href="#c.jpg"/></coverpage><lang>es</lang></title-info></description><body><title><p>El faro</p></title><epigraph><p>Un epígrafe.</p><text-author>Alguien</text-author></epigraph><section id="uno"><title><p>Primera parte</p></title><section><title><p>Capítulo A</p></title><p>Texto con <strong>negritas</strong>, <emphasis>cursivas</emphasis> y una nota<a l:href="#n1" type="note">[1]</a>.</p><poem><stanza><v>Verso uno</v><v>Verso dos</v></stanza></poem>{"".join("<p>"+para()+"</p>" for _ in range(12))}</section><section id="b"><title><p>Capítulo B</p></title><p>Ir a <a l:href="#uno">la primera</a>.</p><image l:href="#c.jpg"/></section></section></body><body name="notes"><title><p>Notas</p></title><section id="n1"><title><p>1</p></title><p>Nota al pie con acentos: ñandú.</p></section></body><binary id="c.jpg" content-type="image/jpeg">{img}</binary></FictionBook>"""
open("files/faro.fb2","wb").write(fb.encode("cp1252"))
with zipfile.ZipFile("files/niebla.fb2.zip","w",zipfile.ZIP_DEFLATED) as z: z.writestr("niebla.fb2",fb.replace("El faro &amp; la niebla","La niebla").encode("cp1252"))
import textwrap
t="El camino largo\n\n"
for i in range(1,5): t+=f"\n\nCAPÍTULO {['I','II','III','IV'][i-1]}\n\n"+"\n\n".join(textwrap.fill(para(),72) for _ in range(8))+"\n\n—Vámonos —dijo Inés.\n—Todavía no —contestó él."
open("files/camino.txt","wb").write(t.encode("cp1252"))
open("files/english.txt","w").write("\n".join("The house by the river was quiet and the children were running with their dogs. "*6 for _ in range(30)))
with zipfile.ZipFile("files/comic.cbz","w") as z:
    for i in [1,2,3,10,11,12]:
        w,h=(1600,1100) if i==3 else (900,1350); im=Image.new("RGB",(w,h),(40+i*15,80,160)); dr=ImageDraw.Draw(im); dr.rectangle((40,40,w-40,h//2),fill="#fff7dd"); dr.text((90,120),f"Pag {i}",font=font(120),fill="#222"); b=io.BytesIO(); im.save(b,"JPEG",quality=85); z.writestr(f"cap/pag{i}.jpg",b.getvalue())
    z.writestr("ComicInfo.xml","<?xml version='1.0'?><ComicInfo><Series>Axolote</Series><Number>2</Number><Writer>L. Cruz</Writer></ComicInfo>"); z.writestr("__MACOSX/cap/._pag1.jpg",b"x")
open("files/palabras.txt","w").write("\n".join(x+" resto de la frase." for x in ["Ventanas","escuchaban","hizo","mirándola","children","running","xqzt","dominatriz","la casa vieja junto al río grande"]))
