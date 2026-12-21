import fitz, json, numpy as np
from PIL import Image
import imagehash
d=fitz.open('/tmp/jp150/src.pdf'); m=json.load(open('/tmp/jp150/out/meta.json'))
H={}
for k,v in m.items():
    p=d[v['pag']]; r=fitz.Rect(v['circ']); s=1200/r.width
    pix=p.get_pixmap(matrix=fitz.Matrix(s,s),clip=r,colorspace=fitz.csGRAY)
    im=Image.frombytes('L',(pix.width,pix.height),pix.samples)
    im.save(f'/tmp/jp150/out/{int(k):03d}-risco.png')
    H[k]=str(imagehash.phash(im.resize((256,256))))
json.dump(H,open('/tmp/jp150/out/hash.json','w'))
