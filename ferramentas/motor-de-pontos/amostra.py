import math, time, numpy as np, cv2
from motor import *
from PIL import Image, ImageDraw, ImageFont
t0=time.time(); T=Tela(hoop_mm=120, ppmm=10, fabric='#efe6d2')
cells=[(-40,-40),(0,-40),(40,-40),(-40,0),(0,0),(40,0),(-40,40),(0,40),(40,40)]
def wave(cx,cy): return [(cx-14+i*0.5, cy+3*math.sin(i*0.5/4)) for i in range(57)]
def leaf(cx,cy,L=26,W=11,ang=-90):
    pts=[]
    for s in np.linspace(0,1,24): pts.append((s*L, W/2*math.sin(math.pi*s)**0.85))
    pts+= [(x,-y) for x,y in pts[::-1]][1:]
    a=math.radians(ang); return [(cx+x*math.cos(a)-y*math.sin(a)-0, cy+x*math.sin(a)+y*math.cos(a)) for x,y in pts]
C=dict(); col='#a9566a'
items=[('atras',lambda c:{'geom':[wave(*c)]}),('haste',lambda c:{'geom':[wave(*c)]}),('corrente',lambda c:{'geom':[wave(*c)]}),
 ('paralelo',lambda c:{'geom':[wave(*c)]}),('cheio',lambda c:{'geom':[[(c[0]+8*math.cos(a),c[1]+8*math.sin(a)) for a in np.linspace(0,6.28,40)]]}),
 ('longo_curto',lambda c:{'geom':[{'poly':[(c[0]+11*math.cos(a)*(1 if a<3.14 else .6),c[1]-4+9*math.sin(a)) for a in np.linspace(0,6.28,50)],'origem':(c[0],c[1]+6),'cor2':'#f2c6cc'}]}),
 ('espinha',lambda c:{'geom':[{'poly':leaf(c[0],c[1]+13),'base':(c[0],c[1]+13),'ponta':(c[0],c[1]-13)}]}),
 ('margarida',lambda c:{'geom':[((c[0],c[1]),(c[0]+9*math.cos(a),c[1]+9*math.sin(a))) for a in np.linspace(0,6.28,7)[:-1]]}),
 ('no_frances',lambda c:{'geom':[(c[0]+dx,c[1]+dy) for dx in (-4,-1.5,1,3.5) for dy in (-3,0,3)]})]
for (k,f),c in zip(items,cells):
    el={'id':k,'ponto':k,'cor':'#6375cc' if k in('atras','haste','corrente','paralelo') else '#4f7a45' if k=='espinha' else col,**f(c)}
    bordar(T,el)
T.save('out/amostra.jpg',hoop=False,size=900)
im=Image.open('out/amostra.jpg'); dr=ImageDraw.Draw(im); f=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',17)
S=900/T.size
for (k,_),c in zip(items,cells):
    x,y=T.P((c[0],c[1]+15)); dr.text((x*S-60,y*S),CATALOGO[k]['nome'][:22],fill=(70,55,45),font=f)
im.save('out/amostra.jpg',quality=88); print('s',round(time.time()-t0,1))
