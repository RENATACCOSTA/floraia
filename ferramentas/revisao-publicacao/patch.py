#!/usr/bin/env python3
"""Aplica as mudanças desta thread (revisão + plano comercial) sobre o index.html vivo do artefato.
Uso: patch.py entrada.html saida.html  — falha se algum trecho não existir exatamente uma vez."""
import sys, re, os
src = open(sys.argv[1], encoding='utf-8').read()
novo_planos = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'bloco-ofertas.html'), encoding='utf-8').read().rstrip('\n')
edits = []

def rep(old, new, cnt=1):
    global src
    n = src.count(old)
    if n != cnt:
        sys.exit(f'ERRO: {n} ocorrências de: {old[:90]!r}')
    edits.append((old, new))
    src = src.replace(old, new)

# 1. bloco de planos inteiro (do comentário até o fim do <script id="planos-cfg">)
i = src.index('<!-- ============ PLANOS e PÁGINA DE ENTRADA')
j = src.index('</script>', src.index('<script id="planos-cfg">')) + len('</script>')
rep(src[i:j], novo_planos)

# 2. descrição para busca
m = re.search(r'<meta name="claude:search" content="[^"]*">', src)
rep(m.group(0), '<meta name="claude:search" content="FloraIA, aplicativo para aprender bordado livre do zero com a Flora, professora virtual criada com IA: trilha guiada, vídeo-aulas, nove pontos passo a passo, biblioteca de riscos autorais (Coleção Botânica) e Laboratório de cores. Ofertas: Primeiro Ponto grátis, Flora Essencial (pagamento único, 12 meses) e Kit Jardim de Pontos em pré-venda. Visual de linho com rosa antigo e verde botânico.">')

# 3. cabeçalho: "Planos" -> "Ofertas"
rep('<a class="hdrplan" href="#planos">Planos</a>', '<a class="hdrplan" href="#planos">Ofertas</a>')

# 4. rotas: tela legal, página de venda na 1ª visita, gerador por foto fora do site
rep("const VIEWS=['planos','inicio',", "const VIEWS=['planos','legal','inicio',")
rep("function route(){const h=location.hash.slice(1),v=VIEWS.includes(h)?h:(!h&&window.PLANO&&!PLANO.atual()?'planos':'inicio');",
    "function route(){const h=location.hash.slice(1);let visto=true;try{visto=!!localStorage.getItem('flora-visitou');localStorage.setItem('flora-visitou','1')}catch(e){}\n"
    "  if(h==='risco'&&window.PLANO&&!PLANO.criarRisco()){location.replace('#planos');setTimeout(()=>PLANO.lista('gerador-foto'),120);return}\n"
    "  if(h==='prompt'&&window.PLANO&&!PLANO.dona()){location.replace('#inicio');return}\n"
    "  const v=VIEWS.includes(h)?h:(!h&&!visto&&window.PLANO&&!PLANO.completo()?'planos':'inicio');")
rep("document.querySelectorAll('.fbub').forEach(b=>b.style.display=(v==='tutor'||v==='prompt'||v==='inicio')?'none':'');",
    "document.querySelectorAll('.fbub').forEach(b=>b.style.display=(v==='tutor'||v==='prompt'||v==='inicio'||v==='planos'||v==='legal')?'none':'');")
rep("['#tutor','#prompt','#inicio','']", "['#tutor','#prompt','#inicio','','#planos','#legal']")

rep("fd.style.display=(v==='tutor'||v==='prompt')?'none':''", "fd.style.display=(v==='tutor'||v==='prompt'||v==='planos'||v==='legal')?'none':''")

# 5. rodapé com termos, privacidade e ofertas
rep('<footer>Jardim de Pontos · Cultive sua criatividade, um ponto de cada vez.</footer>',
    '<footer>Jardim de Pontos · Cultive sua criatividade, um ponto de cada vez.<span class="lg-links"><a href="#planos">Ofertas</a><a href="#legal" data-lg="termos">Termos de uso</a><a href="#legal" data-lg="privacidade">Privacidade</a></span></footer>')

# 6. subnavegação: esconde "Prompt da Flora" de quem não é a dona e "Criar meu risco" no site
rep("const sn=$('#subnav'), items=SUB[ar];",
    "const sn=$('#subnav'), P=window.PLANO, items=SUB[ar]&&SUB[ar].filter(([k])=>!(k==='prompt'&&!(P&&P.dona()))&&!(k==='risco'&&P&&!P.criarRisco()));")
rep("if(to&&a.dataset.area!==ar)a.setAttribute('href','#'+to);else a.setAttribute('href','#'+a.dataset.home)});",
    "const home=a.dataset.home==='risco'&&window.PLANO&&!PLANO.criarRisco()?'cores':a.dataset.home;if(to&&a.dataset.area!==ar&&!(to==='risco'&&home!=='risco'))a.setAttribute('href','#'+to);else a.setAttribute('href','#'+home)});")
rep("['sep','Ferramentas da criadora']", "['sep','Ferramentas']")
rep('<div class="af-sec"><h2>Ferramentas da criadora</h2></div>', '<div class="af-sec"><h2>Ferramentas</h2></div>')
rep('<a class="af-card" href="#prompt" style="text-decoration:none;color:var(--ink)">', '<a class="af-card hide" href="#prompt" style="text-decoration:none;color:var(--ink)">')

# 7. trilha: etapas fora do plano grátis mostram o selo e abrem a oferta
rep("async function abrir(id,rolar){\n  const e=ETAPAS.find(x=>x.id===id); if(!e) return;",
    "async function abrir(id,rolar){\n  const e=ETAPAS.find(x=>x.id===id); if(!e) return; if(window.PLANO&&!PLANO.etapa(id)){PLANO.upsell('etapa');return}")
rep('<span class="tr-n">${F.has(e.id)?\'✓\':i}</span><span><b>${esc(e.t)}</b><small>${esc(e.sub)}</small></span></button></li>`',
    '<span class="tr-n">${F.has(e.id)?\'✓\':i}</span><span><b>${esc(e.t)}</b><small>${esc(e.sub)}</small></span>${window.PLANO&&!PLANO.etapa(e.id)?\'<span class="tr-lock">Essencial</span>\':\'\'}</button></li>`')

# 8. pontos passo a passo: só o nó francês no plano grátis
rep("async function open(id,scroll){const p=P.find(x=>x.id===id);if(!p)return;",
    "async function open(id,scroll){const p=P.find(x=>x.id===id);if(!p)return;if(window.PLANO&&!PLANO.ponto(id)){PLANO.upsell('ponto');return}")

# 9. acessibilidade: nomes nos controles deslizantes, seletores e busca
for k, lab in [('rkDet', 'Detalhe'), ('rkClean', 'Limpeza'), ('rkZoom', 'Zoom'), ('rkW', 'Traço'), ('tIn', 'Início do corte'), ('tOut', 'Fim do corte'), ('fB', 'Brilho'), ('fC', 'Contraste'), ('fS', 'Saturação'), ('fW', 'Calor')]:
    rep(f'id="{k}" min=', f'id="{k}" aria-label="{lab}" min=')
rep('<select id="speed">', '<select id="speed" aria-label="Velocidade">')
rep('<select id="fit">', '<select id="fit" aria-label="Enquadrar">')
rep('<input id="rBusca" type="search"', '<input id="rBusca" type="search" aria-label="Buscar risco pelo nome"')

open(sys.argv[2], 'w', encoding='utf-8').write(src)
print('ok', len(edits), 'edições')
