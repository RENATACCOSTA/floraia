"""Jornadas da trilha inicial no celular e no computador:
  A) primeira vez bordando e sem materiais; B) primeira vez com o kit; C) quem volta para continuar.
Confere também a ordem das etapas e se cada projeto abre o risco, os materiais e o PDF certos.
Uso: python3 testes/trilha_jornadas.py ../app [pasta_capturas]"""
import sys, os, http.server, socketserver, threading, functools
from playwright.sync_api import sync_playwright

APP = sys.argv[1]; OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/trilha'; os.makedirs(OUT, exist_ok=True)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def handle(self):
        try: super().handle()
        except (ConnectionResetError, BrokenPipeError): pass
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=APP)); threading.Thread(target=srv.serve_forever, daemon=True).start()
B = f'http://localhost:{srv.server_address[1]}/index.html'
BAIXA = "window.claude={use:async k=>k==='downloads'?{save:async o=>{window.__baixado=(window.__baixado||[]).concat(o.filename)}}:null};"
falhas = []
def ok(cond, msg):
    print(('  ok   ' if cond else '  FALHA ') + msg)
    if not cond: falhas.append(msg)

ORDEM = ['Materiais', 'Nó francês', 'Ponto cheio', 'Ponto haste', 'Ponto atrás', 'Projeto guiado: Jardim de Pontos', 'Projeto guiado: Regador florido']
with sync_playwright() as p:
    b = p.chromium.launch()
    for disp, vp in [('celular', (390, 844)), ('computador', (1280, 860))]:
        print(f'== {disp}')
        ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}); pg = ctx.new_page(); err = []
        pg.add_init_script(BAIXA); pg.on('pageerror', lambda e: err.append(str(e)[:200]))
        # ---------- A) primeira vez, sem materiais
        pg.goto(B + '#inicio'); pg.wait_for_selector('#hiTrilha .tr-home')
        ok('Flora IA' in pg.text_content('#hiTrilha'), 'A: Início apresenta a Flora IA e o Jardim de Pontos')
        ok(pg.locator('#hiTrilha [data-exp]').count() == 3 and pg.locator('#hiTrilha [data-matq]').count() == 0, 'A: primeira pergunta sozinha (experiência)')
        pg.click('#hiTrilha [data-exp="Nunca bordei"]')
        ok(pg.locator('#hiTrilha [data-matq]').count() == 3 and pg.locator('#hiTrilha [data-exp]').count() == 0, 'A: depois, só a pergunta dos materiais')
        pg.click('#hiTrilha [data-matq="zero"]')
        b1 = pg.locator('#hiTrilha .acts .btn').first.text_content().strip()
        ok(b1 == 'Ver a lista de materiais', f'A: próximo passo para quem não tem nada: “{b1}”')
        pg.screenshot(path=f'{OUT}/{disp}-A-inicio.png', full_page=True)
        pg.locator('#hiTrilha .acts .btn').first.click(); pg.wait_for_selector('#trDet .tr-det')
        ok(pg.evaluate('location.hash') == '#trilha', 'A: abre a trilha na etapa Materiais')
        ok(pg.locator('#trDet [data-modo="zero"][aria-pressed="true"]').count() == 1, 'A: lista ajustada para “começar do zero”')
        n_itens = pg.locator('#trDet [data-mat]').count(); ok(n_itens == 10, f'A: lista marcável com {n_itens} itens')
        ok('Ainda falta (10)' in pg.text_content('#trFalta'), 'A: lista de compras mostra os 10 itens que faltam')
        pg.check('#trDet [data-mat="bastidor"]'); pg.check('#trDet [data-mat="agulha"]')
        ok('Ainda falta (8)' in pg.text_content('#trFalta'), 'A: marcar 2 itens atualiza a lista de compras')
        ok(pg.locator('#trDet video').count() == 3, 'A: instruções com 3 vídeos (bastidor, linha, risco)')
        ok(pg.evaluate("[...document.querySelectorAll('#trLista .tr-item b')].map(x=>x.textContent)") == ORDEM, 'A: etapas na ordem pedida')
        pg.screenshot(path=f'{OUT}/{disp}-A-materiais.png', full_page=True)
        pg.click('#trDet [data-concluir="materiais"]'); pg.wait_for_timeout(300)
        nb = pg.locator('#trNext .btn').text_content().strip(); ok(nb == 'Praticar nó francês', f'A: botão do próximo passo: “{nb}”')
        # aula de ponto
        pg.click('#trNext .btn'); pg.wait_for_selector('#trDet .tr-movs')
        t = pg.text_content('#trDet')
        ok(all(k in t for k in ['Para que serve', 'Erro comum', 'Exercício']), 'A: aula do nó francês tem finalidade, erro comum e exercício')
        ok(pg.locator('#trDet .tr-mov svg').count() == 4, 'A: 4 ilustrações dos movimentos da agulha')
        pg.screenshot(path=f'{OUT}/{disp}-A-no.png', full_page=True)
        pg.click('#trDet [data-concluir="no"]'); pg.wait_for_timeout(200)
        ok(pg.locator('#trNext .btn').text_content().strip() == 'Praticar ponto cheio', 'A: depois do nó, “Praticar ponto cheio”')
        # ---------- C) quem volta: recarrega a página e continua
        pg.reload(); pg.goto(B + '#inicio'); pg.wait_for_selector('#hiTrilha .tr-home')
        ok('Continue a trilha' in pg.text_content('#hiTrilha'), 'C: Início mostra “Continue a trilha”')
        nb = pg.locator('#hiTrilha .acts .btn').first.text_content().strip(); ok(nb == 'Praticar ponto cheio', f'C: botão retoma no ponto certo: “{nb}”')
        ok('2 de 7' in pg.text_content('#hiTrilha'), 'C: mostra 2 de 7 etapas concluídas')
        pg.screenshot(path=f'{OUT}/{disp}-C-inicio.png', full_page=True)
        pg.locator('#hiTrilha .acts .btn').first.click(); pg.wait_for_selector('#trDet .tr-movs')
        ok('Ponto cheio' in pg.text_content('#trDet h2'), 'C: abre a aula de ponto cheio')
        for e in ['cheio', 'haste', 'atras']:
            pg.click(f'#trLista [data-ir="{e}"]'); pg.wait_for_selector(f'#trDet [data-concluir="{e}"]'); pg.click(f'#trDet [data-concluir="{e}"]'); pg.wait_for_timeout(150)
        ok(pg.locator('#trNext .btn').text_content().strip() == 'Começar o Jardim de Pontos', 'C: depois das 4 aulas, “Começar o Jardim de Pontos”')
        # projetos: risco, cores, prévia, materiais, PDF e links para as aulas
        pg.click('#trNext .btn'); pg.wait_for_selector('#trDet #trImg')
        imgs = []
        for k in ['risco', 'cor', 'sim']:
            pg.click(f'#trDet [data-img="{k}"]'); pg.wait_for_function("(k)=>{const i=document.querySelector('#trImg');return i.complete&&i.naturalWidth>0&&i.getAttribute('src').includes(k)}", arg={'risco':'pontos.jpg','cor':'-c.jpg','sim':'-s.jpg'}[k], timeout=8000)
            imgs.append(pg.get_attribute('#trImg', 'src'))
        ok(all(imgs) and 'jardim-dos-pontos' in ''.join(imgs), f'P5: risco, cores e prévia do Jardim dos Pontos carregam ({len(imgs)})')
        pg.click('#trDet [data-matp]'); ok(pg.is_visible('#trDet .tr-pmatbox'), 'P5: “Materiais deste projeto” abre a lista do projeto')
        pg.click('#trDet [data-pdf]'); pg.wait_for_function("()=>(window.__baixado||[]).length>0", timeout=10000)
        ok('jardim-dos-pontos.pdf' in (pg.evaluate('window.__baixado') or []), 'P5: PDF do risco baixado')
        links = pg.eval_on_selector_all('#trDet .tr-tab [data-ir]', 'e=>[...new Set(e.map(x=>x.dataset.ir))]')
        ok(set(links) >= {'no', 'cheio', 'haste', 'atras'}, f'P5: ficha liga às aulas {sorted(links)}')
        pg.screenshot(path=f'{OUT}/{disp}-P5.png', full_page=True)
        pg.locator('#trDet .tr-tab [data-ir="no"]').first.click(); pg.wait_for_selector('#trDet .tr-movs')
        ok('Nó francês' in pg.text_content('#trDet h2'), 'P5: link da ficha abre a aula do nó francês')
        pg.click('#trLista [data-ir="p-jardim"]'); pg.wait_for_selector('#trDet [data-concluir="p-jardim"]'); pg.click('#trDet [data-concluir="p-jardim"]'); pg.wait_for_timeout(200)
        ok(pg.locator('#trNext .btn').text_content().strip() == 'Começar o Regador florido', 'P6: botão “Começar o Regador florido”')
        pg.click('#trNext .btn'); pg.wait_for_selector('#trDet #trSvg path')
        for k in ['risco', 'cores', 'preenchido']:
            pg.click(f'#trDet [data-svg="{k}"]'); pg.wait_for_timeout(150)
        ok(pg.locator('#trDet #trSvg path').count() > 50, 'P6: risco, cores e prévia do Regador desenhados')
        pg.click('#trDet [data-pdf]'); pg.wait_for_function("()=>(window.__baixado||[]).includes('regador-florido.pdf')", timeout=10000)
        ok('regador-florido.pdf' in (pg.evaluate('window.__baixado') or []), 'P6: PDF do risco baixado')
        links = pg.eval_on_selector_all('#trDet [data-ir]', 'e=>[...new Set(e.map(x=>x.dataset.ir))]')
        ok(set(links) >= {'no', 'haste', 'atras'}, f'P6: ficha e ordem ligam às aulas {sorted(links)}')
        pg.screenshot(path=f'{OUT}/{disp}-P6.png', full_page=True)
        ctx.close()
        # ---------- B) primeira vez com o kit (aparelho novo)
        ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}); pg = ctx.new_page(); pg.add_init_script(BAIXA); pg.on('pageerror', lambda e: err.append(str(e)[:200]))
        pg.goto(B + '#inicio'); pg.wait_for_selector('#hiTrilha [data-exp]')
        pg.click('#hiTrilha [data-exp="Nunca bordei"]'); pg.click('#hiTrilha [data-matq="kit"]')
        b1 = pg.locator('#hiTrilha .acts .btn').first.text_content().strip(); ok(b1 == 'Conferir o kit', f'B: próximo passo com o kit: “{b1}”')
        pg.locator('#hiTrilha .acts .btn').first.click(); pg.wait_for_selector('#trDet .tr-det')
        hs = pg.eval_on_selector_all('#trDet h4', 'e=>e.map(x=>x.textContent)')
        ok(hs == ['No seu kit', 'Separe também (não vem no kit)'], f'B: lista separa o kit do que não vem nele {hs}')
        ok(pg.locator('#trDet [data-mat]').count() == 10 and pg.locator('#trDet .tr-meadas i').count() == 7, 'B: lista real do kit com as 7 cores de meada')
        ok(pg.locator('#trFalta').count() == 0, 'B: sem lista de compras para quem tem o kit')
        pg.screenshot(path=f'{OUT}/{disp}-B-materiais.png', full_page=True)
        # acesso direto às aulas pelo Início
        pg.goto(B + '#inicio'); pg.wait_for_selector('#hiTrilha .tr-atalhos'); pg.click('#hiTrilha .tr-atalhos [data-ir="haste"]'); pg.wait_for_selector('#trDet .tr-movs')
        ok('Ponto haste' in pg.text_content('#trDet h2'), 'B: atalho do Início abre direto a aula de ponto haste')
        ok(pg.evaluate("document.documentElement.scrollWidth<=innerWidth+2"), 'B: nada sai da largura da tela')
        print('  erros de script:', err or 'nenhum');
        if err: falhas.append('erros de script')
        ctx.close()
    b.close()
print('RESULTADO:', 'tudo certo' if not falhas else f'{len(falhas)} falha(s)')
sys.exit(1 if falhas else 0)
