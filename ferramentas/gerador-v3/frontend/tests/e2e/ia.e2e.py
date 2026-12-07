"""Teste de ponta a ponta da IA de traço no aparelho (modelo real, Chromium real).
Rodar: python3 tests/e2e/ia.e2e.py <pasta do app montado> <foto de retrato> [foto sem rosto visível]
Serve a pasta por HTTP com uma política de segurança parecida com a dos artifacts (só arquivos próprios)."""
import sys, time, pathlib, threading, functools, http.server
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(sys.argv[1]).resolve(); PHOTO = sys.argv[2]; OTHER = sys.argv[3] if len(sys.argv) > 3 else None
CSP = ("default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net; "
       "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; "
       "media-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:")
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream'}
    def end_headers(self): self.send_header('Content-Security-Policy', CSP); super().end_headers()
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8799), functools.partial(H, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()

results = []
def check(name, cond, info=''):
    results.append(bool(cond)); print(('ok    ' if cond else 'FALHOU ') + name + (f'  [{info}]' if info else ''), flush=True)

import base64
def save_canvas(page, path):
    d = page.evaluate("() => document.querySelector('#rkLine').toDataURL('image/png')"); open(path, 'wb').write(base64.b64decode(d.split(',')[1]))

def wait_ia(page, timeout=240):
    t = time.time()
    while time.time() - t < timeout:
        st = page.eval_on_selector('#rkStatus', 'e => e.textContent')
        if 'Risco da IA pronto' in st or 'não rodou' in st: return st, time.time() - t
        time.sleep(0.5)
    return page.eval_on_selector('#rkStatus', 'e => e.textContent'), time.time() - t

with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1280, 'height': 1600}); page = ctx.new_page()
    errors, csp = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: (csp.append(m.text) if 'Content Security Policy' in m.text else None))
    page.goto('http://127.0.0.1:8799/index.html#risco'); page.wait_for_timeout(800)
    page.set_input_files('#rkFile', PHOTO); page.wait_for_function("() => window.__rk3 && window.__rk3.versions.some(v => v.kind === 'auto')", timeout=60000)
    check('foto carregada e risco automático feito', True)
    check('"Sem rosto" ligado no estilo retrato sem rosto', page.is_checked('#rkFaceless'))
    page.evaluate("() => { window.__st = []; new MutationObserver(() => window.__st.push(document.querySelector('#rkStatus').textContent)).observe(document.querySelector('#rkStatus'), { childList: true, characterData: true, subtree: true }); }")
    page.click('#rkIA')
    st, dt = wait_ia(page)
    seen_progress = page.evaluate("() => window.__st.some(t => t.includes('Baixando a IA'))")
    check('mostra o progresso do download da IA', seen_progress)
    check('IA gerou o risco', 'Risco da IA pronto' in st, f'{dt:.1f} s · {st[:140]}')
    v = page.evaluate("() => { const v = window.__rk3.versions.find(x => x.kind === 'ia'); return v && { n: v.paths.length, faces: v.faces, sel: window.__rk3.selected === v.id, ms: window.__rk3.nn && window.__rk3.nn.ms } }")
    check('versão "IA · contorno" criada e selecionada', v and v['sel'], str(v))
    check('risco com quantidade razoável de linhas', v and 20 <= v['n'] <= 2000, str(v and v['n']))
    check('achou o rosto e apagou as feições', v and v['faces'] >= 1, str(v and v['faces']))
    save_canvas(page, '/tmp/ia_sem_rosto.png')
    # métricas e SVG liberados (é vetor de verdade)
    page.wait_for_function("() => !document.querySelector('#rkMetrics').classList.contains('hide')", timeout=30000)
    check('métricas aparecem para o risco da IA', True, page.eval_on_selector('#rkMetricsBody', 'e => e.innerText.replace(/\\n/g, " ")')[:120])
    check('SVG liberado (vetor)', not page.is_disabled('#rkSvg'))
    # desligar "sem rosto" refaz só o pós-processamento (sem rodar a rede de novo)
    nn_before = page.evaluate('() => window.__rk3.nn.prob.length'); page.uncheck('#rkFaceless')
    page.wait_for_function("() => { const v = window.__rk3.versions.find(x => x.kind === 'ia'); return v && v.faces === 0 }", timeout=30000)
    v2 = page.evaluate("() => window.__rk3.versions.find(x => x.kind === 'ia').paths.length")
    check('com rosto: mais linhas que sem rosto', v2 > v['n'], f"{v2} > {v['n']}")
    save_canvas(page, '/tmp/ia_com_rosto.png')
    # Limpeza alta simplifica
    page.fill('#rkClean', '9'); page.dispatch_event('#rkClean', 'input'); page.wait_for_timeout(2500)
    v3 = page.evaluate("() => window.__rk3.versions.find(x => x.kind === 'ia').paths.length")
    check('Limpeza alta deixa o risco mais simples', v3 < v2, f'{v3} < {v2}')
    # aprovar e exportar PDF
    page.click('#rkApprove'); check('aprovação do risco da IA', page.evaluate("() => window.__rk3.approved === window.__rk3.selected"))
    with page.expect_download(timeout=30000) as d: page.click('#rkPdf')
    pdf = d.value.path().read_bytes(); check('PDF gerado', pdf[:5] == b'%PDF-' and len(pdf) > 2000, f'{len(pdf)} bytes')
    # segunda foto: a IA já está carregada e roda sozinha
    if OTHER:
        page.set_input_files('#rkFile', OTHER); st2, dt2 = wait_ia(page, 120)
        check('segunda foto: IA roda direto (já baixada)', 'Risco da IA pronto' in st2, f'{dt2:.1f} s')
    check('sem erros de script', not errors, '; '.join(errors)[:300])
    check('sem bloqueio da política de segurança', not csp, '; '.join(csp)[:300])
    b.close()
srv.shutdown()
print(f'\n{sum(results)}/{len(results)} verificações ok'); sys.exit(0 if all(results) else 1)
