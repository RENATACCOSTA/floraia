import sys,json,base64,io,numpy as np
from PIL import Image,ImageDraw,ImageFilter
sys.path.insert(0,'/tmp/scripts')
from detect import fit
L=fit('/tmp/cb/in/linha.png'); C=fit('/tmp/cb/in/cor.png')
rowy=[246,555,866]
def cut(path,cx,cy,R,bg,out,scale=1,sharpen=False):
    im=Image.open(path).convert('RGB')
    box=(cx-R-2,cy-R-2,cx+R+3,cy+R+3); sq=im.crop(box)
    S=sq.size[0]*scale; sq=sq.resize((S,S),Image.LANCZOS)
    if sharpen: sq=sq.filter(ImageFilter.UnsharpMask(1.2,80,2))
    m=Image.new('L',(S,S),0); ImageDraw.Draw(m).ellipse((2*scale,2*scale,S-3*scale,S-3*scale),fill=255)
    m=m.filter(ImageFilter.GaussianBlur(1))
    base=Image.new('RGB',(S,S),bg); base.paste(sq,(0,0),m); base.save(out,quality=80,method=6)
    return out
sizes=[]
for k in range(30):
    _,lx,ly,lr=L[k]; cut('/tmp/cb/in/linha.png',lx,ly,lr+1,(255,255,255),f'/tmp/cb/out/{k:02d}-r.webp',sharpen=True)
    s,cx,cy,cr=C[k]
    if cr<74: cx,cy=lx+1,rowy[k//10]
    cut('/tmp/cb/in/cor.png',cx,cy,79,(244,239,230),f'/tmp/cb/out/{k:02d}-p.webp')
import os;print(sum(os.path.getsize('/tmp/cb/out/'+f) for f in os.listdir('/tmp/cb/out')))
