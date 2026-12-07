import json, pickle, shutil, os, math
from motor import CATALOGO
res = pickle.load(open('out/res.pkl', 'rb'))
M = '/home/claude/mvp/riscos/pilotos'; os.makedirs(M, exist_ok=True)
PT = 1 / 0.3528  # mm → pt (mesma unidade dos riscos do livro no Laboratório)
def to_pt(lab):
    import re
    sc = lambda m: f"{float(m.group(0)) * PT:.1f}"
    out = dict(lab); out['shapes'] = []
    for s in lab['shapes']:
        if s[1] == 'c': out['shapes'].append([s[0], 'c', round(s[2] * PT, 1), round(s[3] * PT, 1)])
        else: out['shapes'].append([s[0], s[1], re.sub(r'-?\d+(?:\.\d+)?', sc, s[2])])
    return out
LIM = {
 'p1': ['Os botões de lavanda usam pontinho pétala com ponto reto dentro; um cheio sobre bolinha (bullion) daria mais volume, mas ainda não existe no motor.',
        'As folhinhas são estreitas (2,3 mm): pedem 2 fios e pontos curtos; com 3 fios ficam grossas.'],
 'p2': ['As pétalas que se tocam perto do miolo fazem uma sombra mais forte em uma ou duas pétalas; na mão, a bordadeira resolve bordando pétalas alternadas.',
        'A espinha de peixe da simulação é mais regular do que a de uma peça feita à mão.'],
 'p3': ['O mar usa só linhas: é proposital para iniciantes, mas a peça fica mais leve que as referências cheias.',
        'O ponto corrente é simulado elo por elo; a tensão real do fio muda o tamanho dos elos.']}
dados = dict(versao='1.0-piloto', status_geral='Pilotos em aprovação: não substituem a biblioteca atual.',
  catalogo={k: dict(id=k, **v) for k, v in CATALOGO.items()},
  lab=dict(viewBox=[round(-77 * PT, 1), round(-77 * PT, 1), round(154 * PT, 1), round(154 * PT, 1)], circle=[0, 0, round(70 * PT, 1)], riscos={}),
  pilotos=[])
for pid, r in res.items():
    c = r['comp']; d = f'out/{pid}'
    for f in ('simulacao.jpg', 'ilustracao.jpg', 'mapa.jpg', 'risco.pdf', 'comparacao.jpg'): shutil.copy(f'{d}/{f}', f'{M}/{pid}-{f}')
    els = sorted(c['elementos'], key=lambda e: e['ordem'])
    def direcao(e):
        if e['ponto'] in ('haste', 'atras', 'corrente', 'paralelo'): return 'ao longo da linha'
        if e['ponto'] == 'espinha': return 'da ponta para a base, alternando os lados'
        if e['ponto'] == 'margarida': return 'da base para a ponta do botão'
        if e['ponto'] == 'no_frances': return 'nós de duas voltas'
        g = e['geom'][0]; a = g.get('angulo') if isinstance(g, dict) else None
        return 'atravessando a forma' + (f' (cerca de {round(a) % 180}°)' if a is not None and e['id'] in ('amarracao', 'prancha') else '')
    dados['lab']['riscos'][pid] = to_pt(r['lab'])
    dados['pilotos'].append(dict(
        id=pid, titulo=c['titulo'], tema=c['tema'], nivel=c['nivel'], tempo=c['tempo'], tecido=c['tecido_nome'], tecido_hex=c['tecido'],
        bastidores=[15, 20],
        autoria='Ateliê Flora (Renata Cerqueira da Costa). Composição autoral desenhada em vetor pelo motor do app; nenhuma imagem de terceiros foi usada ou copiada.',
        permissao='Uso comercial exclusivo do Ateliê Flora.',
        arquivos={k: f'riscos/pilotos/{pid}-{k}.{"pdf" if k == "risco" else "jpg"}' for k in ('simulacao', 'ilustracao', 'mapa', 'risco', 'comparacao')},
        elementos=[dict(id=e['id'], nome=e['nome'], categoria=e['categoria'], ponto=e['ponto'], ponto_nome=CATALOGO[e['ponto']]['nome'], pagina_ebook=CATALOGO[e['ponto']]['pagina_ebook'],
                        cor=e['cor'], nome_cor=e['nome_cor'], fios=e['fios'], direcao=direcao(e), formas=len(e['geom'])) for e in els],
        passos=[dict(n=i + 1, parte=e['nome'], ponto=CATALOGO[e['ponto']]['nome'], ponto_id=e['ponto'], cor=e['nome_cor'], fios=e['fios'], texto=e['dica']) for i, e in enumerate(els)],
        segmentacao={e['id']: e['categoria'] for e in els},
        testes=r['qa'], custo=dict(segundos_render=r['segundos'], usd_api=0.0, nota='Renderização local, sem chamada a modelos de imagem.'),
        limitacoes=LIM[pid], status='aguardando aprovação'))
shutil.copy('out/amostra.jpg', f'{M}/pontos.jpg')
json.dump(dados, open(f'{M}/dados.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(os.path.getsize(f'{M}/dados.json') // 1024, 'KB', len(os.listdir(M)), 'arquivos')
