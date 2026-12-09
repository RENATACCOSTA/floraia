"""Teste de ponta a ponta no navegador (Playwright), com o checkout de teste:
compra → evento de pagamento → link por e-mail → app → escolhe risco → baixa molde A4 → Laboratório de cores → PDF do projeto,
conferindo a escala dos PDFs, a gravação dos dados no servidor e erros na página. Roda em celular e computador.
Uso: python3 testes/e2e_fluxo.py   (precisa de: pip install playwright pymupdf numpy pillow; playwright install chromium)"""
import os, sys, json, time, socket, subprocess, tempfile, signal
import numpy as np
from PIL import Image
import pymupdf as fitz
from playwright.sync_api import sync_playwright

AQUI = os.path.dirname(os.path.abspath(__file__)); RAIZ = os.path.dirname(AQUI)
sys.path.insert(0, AQUI); from moldes_a4 import medir

def porta_livre():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p

def regua_lab(pdf):
    """Rasteriza a 1ª página a 150 dpi e mede a régua de 5 cm desenhada pelo Laboratório (esperado: 295 px)."""
    pg = fitz.open(pdf)[0]; pix = pg.get_pixmap(dpi=150, colorspace=fitz.csGRAY)
    a = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width)
    melhor = 0
    for y in range(int(pix.height * .88), pix.height):
        escuro = a[y] < 90; run = m = 0
        for v in escuro: run = run + 1 if v else 0; m = max(m, run)
        melhor = max(melhor, m)
    return pg.rect, melhor

def main():
    porta = porta_livre(); base = f'http://127.0.0.1:{porta}'; banco = tempfile.mktemp(suffix='.sqlite')
    env = dict(os.environ, NODE_ENV='development', PORT=str(porta), BASE_URL=base, DB_FILE=banco, CHECKOUT_PROVIDER='teste')
    srv = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'src/server.js'], cwd=RAIZ, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    for _ in range(50):
        try: socket.create_connection(('127.0.0.1', porta), .2).close(); break
        except OSError: time.sleep(.1)
    res = {}; ok = True
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            for nome, vp in [('celular', dict(width=390, height=844)), ('computador', dict(width=1280, height=900))]:
                email = f'aluna-{nome}@exemplo.com'
                ctx = b.new_context(viewport=vp, accept_downloads=True); pg = ctx.new_page(); erros = []
                pg.on('pageerror', lambda e: erros.append(str(e)))
                pg.add_init_script("try{localStorage.setItem('jp-bub','1')}catch(e){}")
                # 1. compra
                pg.goto(base + '/'); assert 'primeiro bordado' in pg.title()
                pg.click('[data-acao=essencial]'); pg.fill('#dlgE', email); pg.check('#dlgOk'); pg.click('#dlgB'); pg.wait_for_url('**/compra/teste**')
                pg.click('#pagar'); pg.wait_for_function("document.querySelector('#log').textContent.includes('liberado')")
                pg.click('#dup'); pg.wait_for_function("document.querySelector('#log').textContent.includes('duplicado')")
                pg.click('#seguir'); pg.wait_for_function("document.querySelector('#st').textContent.includes('confirmado')")
                # 2. login pelo link (em desenvolvimento o link aparece na tela; em produção chega por e-mail)
                pg.goto(base + '/entrar'); pg.fill('#email', email); pg.click('button[type=submit]'); pg.click('#devLink')
                pg.wait_for_url('**/app/**'); pg.wait_for_timeout(1500)
                # 3. biblioteca: escolhe um risco e baixa o molde A4
                pg.goto(base + '/app/#riscos'); pg.wait_for_selector('.rcard')
                niveis = pg.evaluate("JP_LIB.load().then(L=>{const c={};L.filter(r=>r.n>0).forEach(r=>c[r.nivel]=(c[r.nivel]||0)+1);return {total:L.length,c,cards:document.querySelectorAll('#rGrid .rcard').length}})")
                res[f'{nome}: seleção da biblioteca'] = f"{niveis['cards']} riscos na tela · por nível {niveis['c']}"
                assert niveis['cards'] == 12 and niveis['c'] == {'Fácil': 3, 'Intermediário': 5, 'Avançado': 3}, niveis
                bad = pg.evaluate("Promise.all([...document.querySelectorAll('#rGrid .rcard img')].map(i=>fetch(i.src).then(r=>r.ok?0:1))).then(a=>a.reduce((x,y)=>x+y,0))")
                assert bad == 0, f'{bad} prévias sem arquivo'
                pg.click('.rcard[data-id="jp-04"]'); pg.wait_for_selector('#rPdf')
                with pg.expect_download() as d: pg.click('#rPdf')
                f = tempfile.mktemp(suffix='.pdf'); d.value.save_as(f); a4, circ, regua = medir(f)
                res[f'{nome}: molde baixado'] = f'{d.value.suggested_filename} · A4={a4} · círculo {circ:.1f} mm · régua {regua:.2f} mm'
                assert a4 and abs(circ - 144.2) <= .5 and abs(regua - 50) <= .2
                # 4. Laboratório: abre o mesmo risco, pinta uma parte e exporta
                pg.click('#rLab'); pg.wait_for_selector('#lbFig [data-i]')
                pg.click('#lbEls .lb-el >> nth=0'); pg.click('#lbKit button >> nth=0')
                cor = pg.evaluate("document.querySelector('#lbEls .lb-el i').style.background")
                pg.click('#lb [data-m=bordado]'); pg.wait_for_timeout(300)
                with pg.expect_download(timeout=60000) as d: pg.click('#lbPdf')
                f2 = tempfile.mktemp(suffix='.pdf'); d.value.save_as(f2); rect, px = regua_lab(f2); n = len(fitz.open(f2))
                res[f'{nome}: PDF do Laboratório'] = f'{n} páginas · {rect.width:.1f}×{rect.height:.1f} pt · régua {px} px a 150 dpi (esperado 295 = 5,0 cm) · cor aplicada {cor}'
                assert n == 3 and abs(rect.width - 595.28) < 1 and abs(px - 295) <= 3
                # 5. dados da aluna gravados no servidor e lidos de volta depois de recarregar
                pg.goto(base + '/app/#meadas'); pg.wait_for_selector('#mdKit'); pg.click('#mdKit'); pg.wait_for_timeout(1500)
                eu = pg.evaluate("fetch('/api/eu').then(r=>r.json())")
                srv_meadas = pg.evaluate(f"fetch('/api/dados?caminho=data/users/{eu['id']}/meadas').then(r=>r.ok?r.json():null)")
                assert srv_meadas and len(srv_meadas['items']) == 7, srv_meadas
                pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(2500)
                n_md = pg.evaluate("window.JP_MEADAS?JP_MEADAS.count():0")
                res[f'{nome}: meadas no servidor'] = f"{len(srv_meadas['items'])} gravadas; {n_md} de volta após limpar o aparelho e recarregar"
                assert n_md == 7
                # 6. sair encerra o acesso
                pg.goto(base + '/app/#ateli'); pg.wait_for_selector('#afSair'); pg.click('#afSair'); pg.wait_for_url('**/entrar')
                r = pg.goto(base + '/app/'); assert '/entrar' in pg.url
                res[f'{nome}: erros de script na página'] = erros or 'nenhum'
                ok = ok and not erros
                ctx.close()
            b.close()
    finally:
        srv.send_signal(signal.SIGTERM); saida = srv.communicate(timeout=5)[0]
    for k, v in res.items(): print(f'· {k}: {v}')
    print('RESULTADO:', 'tudo certo' if ok else 'com erros'); sys.exit(0 if ok else 1)

if __name__ == '__main__':
    main()
