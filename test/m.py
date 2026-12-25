import sys
from PIL import Image
out,*f=sys.argv[1:]
ims=[Image.open(x+'.png').convert('RGB') for x in f]; h=1000
ims=[i.resize((int(i.width*h/i.height),h)) for i in ims]
W=sum(i.width+12 for i in ims); o=Image.new('RGB',(W,h),'#f0f'); x=0
for i in ims: o.paste(i,(x,0)); x+=i.width+12
o.save(out)
