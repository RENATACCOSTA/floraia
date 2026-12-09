"""Formato único da biblioteca: todo risco visível tem card, Como pode ficar, Risco e PDF; a Coleção Botânica abre com
3 abas (Como pode ficar, Cores, Risco) e baixa o PDF. Uso: python3 testes/biblioteca_formato.py PASTA_APP [lista_de_arquivos_publicados]"""
import sys, os, json, http.server, socketserver, threading, functools
from playwright.sync_api import sync_playwright
APP = sys.argv[1]; extra = set(open(sys.argv[2]).read().split()) if len(sys.argv) > 2 else set()
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=APP)); threading.Thread(target=srv.serve_forever, daemon=True).start()
B = f'http://localhost:{srv.server_address[1]}/index.html'
falhas = []
def ok(c, m):
    print(('  ok   ' if c else '  FALHA ') + m)
    if not c: falhas.append(m)
d = json.load(open(f'{APP}/riscos/biblioteca.json')); vis = [r for r in d['riscos'] if not r.get('oculto')]
for r in vis:
    a = r['arquivos']; falta = [k for k in ('previa', 'simulacao', 'risco', 'pdf') if not a.get(k)]
    if not (a.get('cor') or a.get('cor_preenchido')): falta.append('cores')
    ok(not falta, f"{r['id']}: formato completo" + (f' (falta {falta})' if falta else ''))
    for k, f in a.items():
        ok(os.path.exists(f'{APP}/{f}') or f in extra, f"{r['id']}: arquivo {k} existe ({f})")
    ok(not r.get('baixa_res'), f"{r['id']}: sem aviso de baixa resolução")
BAIXA = "window.claude={use:async k=>k==='downloads'?{save:async o=>{window.__baixado=(window.__baixado||[]).concat(o.filename)}}:null};"
with sync_playwright() as p:
    b = p.chromium.launch()
    for disp, vp in [('celular', (390, 844)), ('computador', (1280, 860))]:
        print('==', disp); pg = b.new_context(viewport={'width': vp[0], 'height': vp[1]}).new_page(); err = []
        pg.add_init_script(BAIXA); pg.on('pageerror', lambda e: err.append(str(e)[:200]))
        pg.goto(B + '#riscos'); pg.wait_for_selector('#rGrid .rcard'); pg.wait_for_timeout(800)
        n = pg.locator('#rGrid .rcard').count(); ok(n >= 38, f'{n} cards na biblioteca')
        pg.screenshot(path=f'/tmp/bib-{disp}-grade.png')
        for rid in ('cb-i06', 'cb-a03', 'af-tulipa'):
            pg.evaluate(f"document.querySelector('#rGrid .rcard[data-id=\"{rid}\"]').click()"); pg.wait_for_selector('#rBox .tabs button')
            abas = pg.eval_on_selector_all('#rBox .tabs button', 'e=>e.map(x=>x.textContent)')
            if rid.startswith('cb'): ok(abas == ['Como pode ficar', 'Cores', 'Risco'], f'{rid}: abas {abas}')
            for i in range(len(abas)):
                pg.locator('#rBox .tabs button').nth(i).click(); pg.wait_for_timeout(250)
                pg.wait_for_function("()=>{const i=document.querySelector('#rImg');return i.complete}")
                w = pg.evaluate("document.querySelector('#rImg').naturalWidth")
                ok(w >= 900, f'{rid}: aba {abas[i]} com imagem de {w}px · “{pg.text_content("#rLbl")}”')
                if rid == 'cb-i06': pg.screenshot(path=f'/tmp/bib-{disp}-{rid}-{i}.png')
            ok(pg.locator('#rPdf').count() == 1, f'{rid}: botão Baixar risco (PDF)')
            ok('miniatura' not in pg.text_content('#rBox'), f'{rid}: sem texto de miniatura')
            if rid.startswith('cb'):
                pg.click('#rPdf'); pg.wait_for_timeout(1200)
                ok(bool(pg.evaluate('window.__baixado')), f'{rid}: PDF baixado {pg.evaluate("window.__baixado")}')
            pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
            if pg.locator('#rBox .tabs button').count() and pg.is_visible('#rBox .tabs button'): pg.goto(B + '#riscos'); pg.wait_for_selector('#rGrid .rcard')
        ok(not err, f'sem erros de script {err[:2]}')
print('FALHAS:', len(falhas)); sys.exit(1 if falhas else 0)
