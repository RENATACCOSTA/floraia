import json,base64,sys
sys.path.insert(0,'/tmp/scripts')
from entries import E,P,HEX,NIV
f='/home/user/floraia/app/riscos/biblioteca.json'
d=json.load(open(f,encoding='utf-8'))
d['riscos']=[r for r in d['riscos'] if not r['id'].startswith('cb-')]
uri=lambda p:'data:image/webp;base64,'+base64.b64encode(open(p,'rb').read()).decode()
for k,(cid,tit,npr,tempo,els,dica) in enumerate(E):
    nivel,nn=NIV[npr]; num=int(cid[1:])
    nomes=[]
    for e in els:
        if e[2] not in nomes: nomes.append(e[2])
    elementos=[{'nome':n,'ponto':P[p][0],'cor':c,'fios':'1 fio' if n=='Pote de vidro' else '2 fios','pag':P[p][1]} for n,p,c in els]
    prev=uri(f'/tmp/cb/out/{k:02d}-p.webp'); risc=uri(f'/tmp/cb/out/{k:02d}-r.webp')
    d['riscos'].append({'id':'cb-'+cid,'n':0,'rotulo':f'{npr} {num}','colecao':'Coleção Botânica','titulo':tit,'categoria':'Coleção Botânica',
      'nivel':nivel,'nivel_n':nn,'nivel_prancha':npr,'tempo':tempo,'tempo_estimado':True,'elementos':elementos,
      'cores':[{'nome':c,'hex':HEX[c]} for c in nomes],'dica':dica,'baixa_res':True,'validacao':'Pontos, cores e tempo são sugestões da Flora IA, ainda em validação pela Renata.',
      'arquivos':{'previa':prev,'risco':risc},
      'origem':'Coleção Botânica do Jardim de Pontos, de Renata Cerqueira da Costa (2026)'})
open(f,'w',encoding='utf-8').write(json.dumps(d,ensure_ascii=False))
print(len(d['riscos']))
# capa da coleção (vitrine em estilo de foto, simulação digital)
d['colecoes']={'Coleção Botânica':{'capa':'data:image/webp;base64,'+base64.b64encode(open('/tmp/cb/capa1000.webp','rb').read()).decode(),
  'alt':'Os 30 riscos da Coleção Botânica bordados em bastidores, organizados por nível',
  'texto':'30 riscos novos em três níveis. Imagem de vitrine: simulação digital, não é foto de peças bordadas.'}}
open(f,'w',encoding='utf-8').write(json.dumps(d,ensure_ascii=False))
