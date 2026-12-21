"""Monta os 150 moldes da Renata (Jardim de Pontos, 20/12/2026) no formato da biblioteca."""
import sys, os, json, re, io
sys.path.insert(0,'/home/claude/cb/tools')
import numpy as np, cv2, pymupdf as fitz
from PIL import Image
import cartao as C
SRC='/tmp/jp150/src.pdf'; X='/tmp/jp150/out'; OUT='/home/claude/floraia/app/riscos/jardim150'
os.makedirs(OUT,exist_ok=True)
d=fitz.open(SRC); m=json.load(open(f'{X}/meta.json'))
FORA={3:'cf-margarida',5:'cf-lavanda',7:'cf-cacto',10:'cf-eucalipto',14:'001',16:'af-girassol',29:'fl-rosa',42:'111',76:'cf-coracao',79:'091',90:'cf-margarida'}
def cat(n):
    if n<=42 or 81<=n<=98 or n in (128,129,130): return 'Flores e folhas'
    if 43<=n<=61: return 'Natal'
    if 62<=n<=80 or n==123: return 'Bichinhos e afetos'
    if 99<=n<=110 or n in (122,124,125): return 'Paisagens'
    if n in (111,112): return 'Amostruários de pontos'
    if 113<=n<=127: return 'Frases'
    return 'Contemporâneos'
def nivel(t):
    t=t.lower()
    if t.startswith('inic'): return 'Fácil',1
    if t.startswith('interm'): return 'Intermediário',2
    return 'Avançado',3
TEMPO={1:'1 a 3 h (estimativa)',2:'4 a 6 h (estimativa)',3:'8 a 12 h (estimativa)'}
HEX={'amarelo-manteiga':'#f2d16b','azul-céu':'#8cbbe0','branco':'#fbfaf6','creme':'#f3e6c8','grafite':'#4a4a4f','lilás':'#b9a0d2','marrom':'#7a5236',
     'rosa-antigo':'#d79a9e','terracota':'#c56a48','verde-folha':'#6f9a52','verde-musgo':'#5e6b3a','vermelho':'#c8362f'}
NOMES={'marfim':(243,236,220),'creme':(240,228,200),'amarelo':(236,196,70),'mostarda':(205,160,50),'laranja':(230,130,60),'terracota':(190,100,70),'coral':(235,120,100),
 'rosa':(230,140,160),'rosa-claro':(245,195,200),'vinho':(130,40,60),'vermelho':(200,50,50),'lilás':(185,160,210),'lavanda':(150,130,200),'roxo':(110,70,140),
 'azul-claro':(150,190,225),'azul':(70,120,180),'azul-marinho':(35,50,90),'turquesa':(70,170,170),'verde-claro':(170,200,140),'sálvia':(150,170,130),'verde':(100,140,80),
 'oliva':(110,120,60),'verde-escuro':(50,80,50),'marrom':(120,80,55),'castanho':(90,60,40),'cinza':(150,150,150),'grafite':(70,70,75),'preto':(30,30,30),'branco':(250,250,248),'bege':(215,195,165)}
def nome_cor(rgb):
    return min(NOMES,key=lambda k:sum((a-b)**2 for a,b in zip(NOMES[k],rgb)))
def paleta(img,k=6):
    a=np.asarray(img.convert('RGB').resize((200,200))).reshape(-1,3).astype(np.float32)
    hsv=cv2.cvtColor(a.reshape(1,-1,3).astype(np.uint8),cv2.COLOR_RGB2HSV).reshape(-1,3)
    keep=~((hsv[:,1]<40)&(hsv[:,2]>170))     # tira tecido/fundo claro
    a=a[keep]
    if len(a)<50: return []
    _,lab,cen=cv2.kmeans(a,k,None,(cv2.TERM_CRITERIA_EPS+cv2.TERM_CRITERIA_MAX_ITER,30,1),3,cv2.KMEANS_PP_CENTERS)
    cnt=np.bincount(lab.ravel(),minlength=k); out=[]; usados=set()
    for i in np.argsort(-cnt):
        if cnt[i]<len(a)*0.03: continue
        c=tuple(int(v) for v in cen[i]); nm=nome_cor(c)
        if nm in usados: continue
        usados.add(nm); out.append({'nome':nm,'hex':'#%02x%02x%02x'%c})
    return out[:6]
itens=[]; rel=[]
for k,v in sorted(m.items(),key=lambda x:int(x[0])):
    n=int(k); nid=f'jp-{n:03d}'
    if n in FORA: rel.append(f'{n:03d} {v["titulo"]} → fica fora (repete {FORA[n]})'); continue
    base=f'{n:03d}'
    # PDF de uma página, como está no livro
    if not os.path.exists(f'{OUT}/{base}.pdf'):
     one=fitz.open(); one.insert_pdf(d,from_page=v['pag'],to_page=v['pag']); one.set_metadata({'title':f'Jardim de Pontos · Molde {base} · {v["titulo"]}','author':'Renata Cerqueira da Costa'})
     one.save(f'{OUT}/{base}.pdf',garbage=4,deflate=True)
    # risco 1200 px (escala de cinza, 16 tons)
    r=Image.open(f'{X}/{base}-risco.png').convert('L').resize((1200,1200),Image.LANCZOS)
    r.quantize(16).save(f'{OUT}/{base}-risco.png',optimize=False)
    ref=f'{X}/{base}-ref.png'; arq={'pdf':f'riscos/jardim150/{base}.pdf','risco':f'riscos/jardim150/{base}-risco.png'}
    cores=[{'nome':e['cor'],'hex':HEX.get(e['cor'],'#6f9a52')} for e in v.get('elementos',[]) if e.get('cor')]
    cores=list({c['nome']:c for c in cores}.values())
    if os.path.exists(ref):
        im=Image.open(ref).convert('RGB'); w,h=im.size
        if w>1.8*h: im=im.crop((0,0,w//2,h)); w,h=im.size   # página com simulação + risco lado a lado: fica a simulação
        if max(w,h)>1000: im.thumbnail((1000,1000),Image.LANCZOS)
        im.save(f'{OUT}/{base}-s.jpg',quality=84); arq['simulacao']=f'riscos/jardim150/{base}-s.jpg'
        foto=v.get('ref_tipo')=='simulacao' and n<=103
        try: card=C.montar(C.de_foto(im) if foto else C.de_branco(im))
        except Exception: card=C.montar(C.de_branco(im))
        if not cores: cores=paleta(im)
    else:
        card=C.montar(C.de_branco(r.point(lambda x:int(255*(x/255)**2.4)).convert('RGB')))   # traço mais firme no cartão
    Image.fromarray(card).save(f'{OUT}/{base}-b.jpg',quality=86); arq['previa']=f'riscos/jardim150/{base}-b.jpg'
    nv,nn=nivel(v['nivel_txt'])
    el=[dict(e,pag='') for e in v.get('elementos',[])]
    if not el:
        for ln in v.get('ref_pontos',[]):
            for part in ln.split('|'):
                if ':' in part:
                    a,b=part.split(':',1); el.append({'nome':a.strip(),'ponto':b.strip().capitalize(),'cor':'','fios':'2 fios','pag':''})
                elif part.strip(): el.append({'nome':'Desenho','ponto':part.strip(),'cor':'','fios':'2 fios','pag':''})
    tipo=v.get('ref_tipo')
    rot={'risco':f'Risco para transferir · bastidor de {v["bastidor"]} cm, círculo-guia de {v["guia"]} cm · baixe o PDF em tamanho real'}
    if 'simulacao' in arq: rot['sim']='Simulação digital, não é foto de peça bordada' if tipo=='simulacao' else 'Estudo de cor (ilustração), não é foto de peça bordada'
    itens.append({'id':nid,'n':0,'titulo':v['titulo'],'categoria':cat(n),'nivel':nv,'nivel_n':nn,
        'tempo':v.get('tempo') or TEMPO[nn],'tempo_estimado':not v.get('tempo'),'elementos':el,'cores':cores,
        'dica':v.get('dica') or '', 'arquivos':arq,'rotulos':rot,'selo':'Novo','rotulo':f'Molde {base}',
        'origem':f'Jardim de Pontos · 150 moldes, de Renata Cerqueira da Costa (2026). Molde {base}, bastidor de {v["bastidor"]} cm',
        'colecao':'Jardim de Pontos · 150 moldes','bastidor_cm':v['bastidor'],'circulo_mm':v['circ_mm']})
json.dump(itens,open(f'{X}/itens.json','w'),ensure_ascii=False,indent=1)
open(f'{X}/fora.txt','w').write('\n'.join(rel))
print(len(itens),'itens;',len(rel),'fora')
