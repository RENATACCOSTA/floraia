"""Confere os 150 moldes da Renata publicados na biblioteca: círculo-guia no tamanho anunciado e régua de 5 cm."""
import json, sys, os, pymupdf as fitz
APP=os.path.join(os.path.dirname(__file__),'..','..','app')
B=json.load(open(os.path.join(APP,'riscos/biblioteca.json')))
falhas=0; n=0
for r in B['riscos']:
    if not r['id'].startswith('jp-') or len(r['id'])!=6: continue
    n+=1; p=fitz.open(os.path.join(APP,r['arquivos']['pdf']))[0]
    assert abs(p.rect.width-595.3)<1 and abs(p.rect.height-841.9)<1, r['id']+' não é A4'
    dr=p.get_drawings()
    circ=max((d['rect'].width for d in dr if abs(d['rect'].width-d['rect'].height)<1),default=0)/72*25.4
    regua=[d['rect'].width/72*25.4 for d in dr if d['rect'].height<0.5 and 140<d['rect'].width<143]
    alvo=(r['bastidor_cm']-1)*10
    ok=abs(circ-alvo)<1.5 and regua and abs(regua[0]-50)<0.3
    if not ok: falhas+=1; print('FALHA',r['id'],round(circ,1),alvo,regua)
print(n,'moldes conferidos,',falhas,'falhas'); sys.exit(1 if falhas else 0)
