import fitz, json, re, sys, os, io
import numpy as np
from PIL import Image
sys.path.insert(0,'/home/claude/cb/tools')
SRC='/tmp/jp150/src.pdf'; OUT='/tmp/jp150/out'
d=fitz.open(SRC)
meta={}
for i in range(4,154):
    p=d[i]; t=p.get_text().split('\n')
    n=int(re.search(r'MOLDE (\d+)',t[0]).group(1))
    titulo=t[1].strip(); info=t[2]
    m=re.search(r'Bastidor (\d+) cm\s*•\s*círculo-guia (\d+) cm\s*•\s*(.+)',info)
    circ=[dr['rect'] for dr in p.get_drawings() if abs(dr['rect'].width-dr['rect'].height)<1 and dr['rect'].width>300]
    c=max(circ,key=lambda r:r.width)
    meta[n]=dict(n=n,pag=i,titulo=titulo,bastidor=int(m.group(1)),guia=int(m.group(2)),nivel_txt=m.group(3).strip(),circ_mm=round(c.width/72*25.4,1),circ=[c.x0,c.y0,c.x1,c.y1])
# orientação
for i in range(184,264):
    t=[x.strip() for x in d[i].get_text().split('\n') if x.strip()]
    n=int(t[1].split('|')[0]); el=[]; k=t.index('PONTOS E CORES SUGERIDOS')+1
    while not t[k].startswith('DICA'):
        nome=t[k]; parts=[x.strip() for x in re.split('[•·]',t[k+1])]
        cor=parts[1] if len(parts)>1 else ''; cor=re.sub(r'^fio\s+','',cor)
        el.append(dict(nome=nome,ponto=parts[0],cor=cor,fios=parts[2] if len(parts)>2 else ''))
        k+=3 if re.match(r'(Guia p\.|pág\.)',t[k+2]) else 2
    j=k; stop=('VOLTAR','TEMPO','O risco está')
    dl=[]
    for x in t[j+1:]:
        if x.startswith(stop) or x.isdigit(): break
        dl.append(x)
    dica=' '.join(dl); extra={}
    if 'TEMPO' in t:
        q=t.index('TEMPO'); extra=dict(tempo=t[q+2], nivel_orig=t[q+3])
    meta[n].update(**extra)
    meta[n].update(elementos=el,dica=dica)
# referência visual 81-130
for i in range(264,314):
    p=d[i]; t=[x.strip() for x in p.get_text().split('\n') if x.strip()]
    n=int(t[1].split('|')[0]); full=p.get_text()
    ims=sorted(p.get_image_info(xrefs=True),key=lambda m:-(m['width']*m['height']))
    if ims:
        pix=fitz.Pixmap(d,ims[0]['xref'])
        if pix.n-pix.alpha>3: pix=fitz.Pixmap(fitz.csRGB,pix)
        Image.open(io.BytesIO(pix.tobytes('png'))).convert('RGB').save(f'{OUT}/{n:03d}-ref.png')
    else:
        pix=p.get_pixmap(matrix=fitz.Matrix(3,3),clip=fitz.Rect(20,172,575,650))
        im=Image.frombytes('RGB',(pix.width,pix.height),pix.samples)
        a=np.asarray(im).min(2); ys,xs=np.nonzero(a<245)
        im.crop((xs.min(),ys.min(),xs.max()+1,ys.max()+1)).save(f'{OUT}/{n:03d}-ref.png')
    # cores: pequenos círculos preenchidos
    dots=[dr for dr in p.get_drawings() if dr.get('fill') and 4<dr['rect'].width<20 and abs(dr['rect'].width-dr['rect'].height)<1 and dr['rect'].y0>620]
    dots.sort(key=lambda dr:dr['rect'].x0)
    names=[]
    for b in p.get_text('blocks'):
        if 650<b[1]<700 and '\n' in b[4] and 'ponto' not in b[4].lower(): names=[x for x in b[4].split('\n') if x.strip()]
    cores=[dict(nome=nm,hex='#%02x%02x%02x'%tuple(int(v*255) for v in dr['fill'])) for nm,dr in zip(names,dots)]
    pontos=[ln for ln in full.split('\n') if ':' in ln and ('ponto' in ln.lower() or 'nó' in ln.lower())]
    dif=re.search(r'Dificuldade:\s*([^|\n]+)',full)
    meta[n].update(ref_cores=cores,ref_pontos=pontos,ref_dif=dif.group(1).strip() if dif else '',ref_tipo=('estudo' if 'Estudo de cor' in full else 'simulacao'))
# paletas 131-150
for i in range(314,319):
    p=d[i]
    for b in p.get_text('blocks'):
        mm=re.match(r'(\d{3})\s+(.+)',b[4])
        if mm and 130<int(mm.group(1))<=150:
            n=int(mm.group(1)); x0,y0=b[0],b[1]
            cr=[dr['rect'] for dr in p.get_drawings() if dr['rect'].width>120 and abs(dr['rect'].width-dr['rect'].height)<3 and dr['rect'].x0-60<x0<dr['rect'].x1 and 0<y0-dr['rect'].y1<12]
            clip=cr[0]
            pix=p.get_pixmap(matrix=fitz.Matrix(4,4),clip=clip)
            im=Image.frombytes('RGB',(pix.width,pix.height),pix.samples)
            a=np.asarray(im).min(2); ys,xs=np.nonzero(a<245)
            im=im.crop((xs.min(),ys.min(),xs.max()+1,ys.max()+1)); im.save(f'{OUT}/{n:03d}-ref.png')
            # pontos linha seguinte
            nxt=[bb[4].strip() for bb in p.get_text('blocks') if abs(bb[1]-(y0+20))<6 and abs(bb[0]-x0)<40]
            meta[n].update(ref_pontos=nxt,ref_tipo='paleta')
json.dump(meta,open(f'{OUT}/meta.json','w'),ensure_ascii=False,indent=1)
print(len(meta), sum('elementos' in v for v in meta.values()), sum('ref_tipo' in v for v in meta.values()))
