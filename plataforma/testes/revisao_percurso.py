"""Percurso de revisão: abre cada tela e as jornadas obrigatórias no celular e no computador e registra o que falha.
Uso: python3 percurso.py PASTA_APP SAIDA"""
import sys, os, json, http.server, socketserver, threading, functools
from playwright.sync_api import sync_playwright

APP, OUT = sys.argv[1], sys.argv[2]; os.makedirs(OUT, exist_ok=True)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def handle(self):
        try: super().handle()
        except (ConnectionResetError, BrokenPipeError): pass
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=APP)); threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://localhost:{srv.server_address[1]}/index.html'
DONA = "window.claude={use:async k=>k==='user'?{isOwner:async()=>true,id:async()=>'dona'}:k==='downloads'?{save:async o=>{window.__baixado=o.filename}}:null};"
VIEWS = ['inicio', 'ateli', 'meadas', 'aula', 'tutor', 'cores', 'risco', 'video', 'aulas', 'riscos']
R = {}

def nota(chave, valor): R.setdefault(chave, []).append(valor); print(chave, '|', valor)

with sync_playwright() as p:
    b = p.chromium.launch()
    for nome, vp in [('celular', (390, 844)), ('computador', (1280, 860))]:
        ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, accept_downloads=True); pg = ctx.new_page(); err = []
        pg.add_init_script(DONA); pg.on('pageerror', lambda e: err.append(str(e)[:200]))
        pg.on('console', lambda m: m.type == 'error' and err.append('console: ' + m.text[:160]))
        # 1. todas as telas
        for v in VIEWS:
            pg.goto(BASE + '#' + v); pg.wait_for_timeout(900)
            info = pg.evaluate("""()=>({vis:[...document.querySelectorAll('section.view')].filter(s=>!s.classList.contains('hide')).map(s=>s.id),
              larg:document.documentElement.scrollWidth>innerWidth+2,
              quebradas:[...document.images].filter(i=>i.complete&&i.naturalWidth===0&&i.getAttribute('src')).map(i=>i.getAttribute('src')),
              pequenos:[...document.querySelectorAll('section.view:not(.hide) button, section.view:not(.hide) a.btn')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&r.height<32}).map(e=>e.textContent.trim().slice(0,30)).slice(0,6)})""")
            nota(f'{nome}:tela:{v}', info)
            pg.screenshot(path=f'{OUT}/{nome}-{v}.png', full_page=False)
        # 2. biblioteca: filtro de nível e busca afetam a coleção?
        pg.goto(BASE + '#riscos'); pg.wait_for_selector('#rGrid .rcard'); pg.wait_for_timeout(1000)
        pg.locator('#rNiv button', has_text='Avançado').first.click(); pg.wait_for_timeout(300)
        nota(f'{nome}:filtro Avançado', {'biblioteca': pg.locator('#rGrid .rcard').count(), 'coleção visível': pg.is_visible('#colBox'), 'cartões coleção': pg.locator('#colBox .rcard').count()})
        pg.locator('#rNiv button').first.click(); pg.fill('#rBusca', 'regador'); pg.wait_for_timeout(300)
        nota(f'{nome}:busca regador', {'biblioteca': pg.locator('#rGrid .rcard').count(), 'coleção': pg.eval_on_selector_all('#colBox .rcard b', 'e=>e.map(x=>x.textContent)')})
        pg.fill('#rBusca', ''); pg.wait_for_timeout(200)
        # 3. caso Margarida iniciante: abrir, trocar cor de uma folha, alternar acabamentos, PDF
        pg.locator('#colBox .rcard', has_text='Margarida').first.click(); pg.wait_for_selector('#colSvg')
        recolor = pg.evaluate("()=>!!document.querySelector('#rBox [data-cor], #rBox .col-pal, #rBox input[type=color]')")
        nota(f'{nome}:margarida trocar cor de uma folha', 'há controle de cor' if recolor else 'NÃO há como trocar a cor de uma peça')
        for m in ['preenchido', 'contorno']:
            pg.click(f'#rBox .tabs button[data-m="{m}"]'); pg.wait_for_timeout(150)
        pg.click('#colPdf'); pg.wait_for_timeout(800)
        nota(f'{nome}:margarida PDF', pg.evaluate('window.__baixado||null'))
        pg.screenshot(path=f'{OUT}/{nome}-margarida.png'); pg.click('#rBox .x')
        # 4. regador: ficha do contorno às flores
        pg.locator('#colBox .rcard', has_text='Regador florido').first.click(); pg.wait_for_selector('#colSvg')
        nota(f'{nome}:regador ordem', pg.eval_on_selector_all('#rBox ol li', 'e=>e.map(x=>x.textContent)'))
        pg.click('#rBox .x')
        # 5. risco da biblioteca -> Laboratório -> recolorir -> voltar
        pg.click('#rGrid .rcard[data-id="jp-04"]'); pg.wait_for_selector('#rLab'); pg.click('#rLab'); pg.wait_for_timeout(1500)
        nota(f'{nome}:lab aberto', pg.evaluate("location.hash"))
        pg.screenshot(path=f'{OUT}/{nome}-lab.png')
        # 6. gerador por desenho: abelha e flor
        for img in ['abelha', 'flor']:
            pg.goto(BASE + '#risco'); pg.wait_for_timeout(800)
            try:
                pg.set_input_files('#rkFile', f'' + os.path.join(os.path.dirname(os.path.abspath(__file__)), 'imagens', img + '.png') + ''); pg.wait_for_timeout(500)
                d = pg.locator('#rkModes [data-m="desenho"]')
                if d.count() and d.is_visible(): d.click()
                pg.wait_for_timeout(6000)
                st = pg.text_content('#rkStatus') or ''
                nota(f'{nome}:gerador {img}', {'status': st.strip()[:160], 'linha visível': pg.is_visible('#rkLine')})
                if pg.is_visible('#rkLine'): pg.locator('#rkLine').screenshot(path=f'{OUT}/{nome}-gerador-{img}.png')
            except Exception as e:
                nota(f'{nome}:gerador {img}', 'falhou: ' + str(e)[:160])
        nota(f'{nome}:erros', err[:12] or 'nenhum'); ctx.close()
    b.close()
json.dump(R, open(f'{OUT}/achados.json', 'w'), ensure_ascii=False, indent=1)
