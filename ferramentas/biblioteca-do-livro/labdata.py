"""Gera a geometria editável dos 72 riscos para o Laboratório de Cores: cada forma ligada a um elemento da ficha."""
import json, re
from shapely.geometry import Polygon, LineString
from assign import assign
from render import merged, obj_el, OUTLINE, CX, CY, RR
R=json.load(open('riscos.json')); OV=json.load(open('overrides.json'))
FOLHAGEM=dict(nome='Folhagem',ponto='Ponto cheio',cor='verde-folha',fios='2 fios')
def cat(e):
    t=(e['nome']+' ').lower()
    if re.search(r'miolo|centro|n[úu]cleo',t): return 'miolo'
    if re.search(r'folh|alga|samambaia|ramo verde|folhagem',t): return 'folha'
    if re.search(r'caule|haste|talo|cabo|galho|ramo',t): return 'caule'
    if re.search(r'letra|frase|nome|palavra|texto',t): return 'letra'
    if re.search(r'p[ée]tala|flor|rosa|margarida|bot[ãa]o|tulipa|lavanda|girassol|lírio|lirio|copo|hortên|violeta|cravo|papoula',t): return 'flor'
    return 'detalhe'
def d(pts,closed): return 'M'+'L'.join(f'{x:.1f},{y:.1f}' for x,y in pts)+('Z' if closed else '')
def simp(pts,closed):
    try:
        g=(Polygon(pts) if closed else LineString(pts)).simplify(0.25,preserve_topology=True)
        c=list(g.exterior.coords) if closed else list(g.coords)
        return c if len(c)>=(4 if closed else 2) else pts
    except Exception: return pts
out={}
for rk in R:
    ov=OV.get(str(rk['n'])); rs,A,vein=assign(rk,ov); els=rk['elementos']+[FOLHAGEM]
    used=set(); shapes=[]
    for i,r in enumerate(rs):
        mg=merged(r) if els[A[i]]['ponto'] in OUTLINE else None
        objs=[dict(kind='shape',pts=m,size=100,details=[],mg=True) for m in mg] if mg else r['objs']
        for o in objs:
            e=obj_el(i,o,A[i],ov); used.add(e)
            if o['kind']=='dot':
                x=sum(p[0] for p in o['pts'])/len(o['pts']); y=sum(p[1] for p in o['pts'])/len(o['pts']); shapes.append([e,'c',round(x,1),round(y,1)]); continue
            closed=o['kind']=='shape' and len(o['pts'])>2
            fill=closed and (o['size']<=300 or o.get('mg'))
            shapes.append([e,'f' if fill else 's',d(simp(o['pts'],closed),closed)])
            for dp in o.get('details',[]):
                ve=vein if vein is not None else e; used.add(ve); shapes.append([ve,'v',d(simp(dp,False),False)])
    E=[dict(nome=x['nome'],ponto=x['ponto'],cor=x['cor'] or 'verde-folha',fios=x.get('fios',''),cat=cat(x)) for x in els]
    if len(els)-1 not in used: E=E[:-1]
    out[rk['n']]=dict(n=rk['n'],titulo=rk['titulo'],els=E,shapes=shapes)
vb=[round(CX-RR-6,1),round(CY-RR-6,1),round(2*RR+12,1),round(2*RR+12,1)]
parts={'flores':[r['n'] for r in R if r['parte']=='FLORES E FOLHAGENS'],'natal':[r['n'] for r in R if r['parte']=='NATAL'],'bichinhos':[r['n'] for r in R if r['parte'].startswith('BICH')]}
import os; os.makedirs('/home/claude/mvp/riscos/lab',exist_ok=True)
for k,ns in parts.items():
    json.dump(dict(viewBox=vb,circle=[CX,CY,RR],riscos={n:out[n] for n in ns}),open(f'/home/claude/mvp/riscos/lab/{k}.json','w'),ensure_ascii=False,separators=(',',':'))
print({k:len(v) for k,v in parts.items()})
from collections import Counter; print(Counter(e['cat'] for r in out.values() for e in r['els']))
