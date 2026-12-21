"""Composições (nível intermediário): ilustrações planas com 2+ elementos, montadas a partir das flores da Renata."""
import numpy as np, math
from PIL import Image, ImageDraw, ImageFilter
SRC='/home/claude/fl/src/'
N=1254
def corte(nome):
    im=Image.open(SRC+nome+'.png').convert('RGB'); a=np.asarray(im).astype(int)
    branco=(a.min(2)>236)&(np.ptp(a,2)<16)
    al=np.where(branco,0,255).astype(np.uint8)
    rgba=Image.fromarray(np.dstack([a.astype(np.uint8),al]),'RGBA').filter(ImageFilter.SMOOTH)
    bb=Image.fromarray(al).getbbox(); return rgba.crop(bb)
def por(tela,el,altura,base,ang=0,espelho=False):
    """altura em px; base=(x,y) do pé do caule; ang em graus (positivo = inclina p/ direita)"""
    k=altura/el.height; e=el.resize((max(1,int(el.width*k)),int(altura)),Image.LANCZOS)
    if espelho: e=e.transpose(Image.FLIP_LEFT_RIGHT)
    # pivô no pé do caule (centro de baixo)
    W,H=e.size; pad=int(math.hypot(W,H))
    c=Image.new('RGBA',(2*pad,2*pad),(0,0,0,0)); c.paste(e,(pad-W//2,pad-H),e)
    c=c.rotate(-ang,resample=Image.BICUBIC,center=(pad,pad))
    tela.alpha_composite(c,(int(base[0]-pad),int(base[1]-pad)))
def nova(): return Image.new('RGBA',(N,N),(255,255,255,255))
def laco(t,cx,cy,cor=(236,128,160)):
    d=ImageDraw.Draw(t)
    d.polygon([(cx,cy),(cx-120,cy-60),(cx-130,cy+40)],fill=cor); d.polygon([(cx,cy),(cx+120,cy-60),(cx+130,cy+40)],fill=cor)
    d.polygon([(cx-10,cy+5),(cx-70,cy+130),(cx-30,cy+120)],fill=cor); d.polygon([(cx+10,cy+5),(cx+70,cy+130),(cx+30,cy+120)],fill=cor)
    d.ellipse([cx-28,cy-26,cx+28,cy+26],fill=(214,96,132))
def vaso(t,cx,top,w=330,h=300):
    d=ImageDraw.Draw(t); d.rectangle([cx-w//2-25,top,cx+w//2+25,top+55],fill=(196,108,64))
    d.polygon([(cx-w//2,top+55),(cx+w//2,top+55),(cx+w//2-50,top+h),(cx-w//2+50,top+h)],fill=(214,124,78))
def chao(t,y,x0=120,x1=1134):
    d=ImageDraw.Draw(t); d.rounded_rectangle([x0,y,x1,y+34],radius=17,fill=(134,154,66))
F={n:corte(n) for n in ['margarida','lavanda','miosotis','tulipa','girassol','rosa','papoula','narciso','iris','hibisco','camomila']}
C={}
t=nova(); B=(627,1010)
por(t,F['lavanda'],720,B,-34); por(t,F['lavanda'],720,B,33,True); por(t,F['miosotis'],600,B,-15); por(t,F['margarida'],860,B,9); laco(t,627,960); C['buque-campo']=t
t=nova(); por(t,F['tulipa'],880,(470,1120),-10); por(t,F['tulipa'],760,(800,1120),12,True); chao(t,1110,250,1000); C['dupla-tulipas']=t
t=nova(); por(t,F['girassol'],900,(520,1120),-6); por(t,F['margarida'],700,(860,1120),10); chao(t,1110,250,1050); C['girassol-margarida']=t
t=nova(); B=(627,1060); por(t,F['lavanda'],780,B,-28); por(t,F['lavanda'],780,B,28,True); por(t,F['rosa'],900,B,0); laco(t,627,1000,(150,120,200)); C['rosa-lavandas']=t
t=nova(); B=(627,860); por(t,F['papoula'],520,B,-38); por(t,F['miosotis'],500,B,38); por(t,F['margarida'],680,B,0); vaso(t,627,800); C['vaso-flores']=t
t=nova(); por(t,F['narciso'],700,(300,1120),-4); por(t,F['iris'],820,(640,1120),0); por(t,F['tulipa'],640,(960,1120),5); chao(t,1110); C['trio-primavera']=t
t=nova(); por(t,F['hibisco'],760,(500,1120),-8); por(t,F['camomila'],900,(850,1120),6); chao(t,1110,250,1050); C['hibisco-camomila']=t
t=nova(); xs=[250,500,760,1010]; fl=['miosotis','tulipa','margarida','lavanda']; hs=[480,540,600,560]
for x,f,h in zip(xs,fl,hs): por(t,F[f],h,(x,1060))
chao(t,1050,110,1144); C['canteiro']=t
for k,v in C.items(): v.convert('RGB').save(f'src/{k}.png')
print(list(C))
