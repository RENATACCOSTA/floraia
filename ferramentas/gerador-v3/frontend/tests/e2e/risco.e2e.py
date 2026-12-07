"""Testes de ponta a ponta do "Criar meu risco" v3 (Playwright + Chromium).
Rodar: python3 tests/e2e/risco.e2e.py dist/index.html
O servidor do motor artístico é simulado aqui (rotas falsas): o teste confere o comportamento do app, não a IA."""
import sys, os, io, json, time, pathlib
from playwright.sync_api import sync_playwright
from pypdf import PdfReader
from PIL import Image

APP = pathlib.Path(sys.argv[1]).resolve().as_uri() + '#risco'
FX = pathlib.Path(__file__).resolve().parents[1] / 'fixtures'
ART_PNG = (FX / 'risco-artistico-simulado.png').read_bytes()
results = []
def check(name, cond, info=''):
    results.append((name, bool(cond), info)); print(('ok    ' if cond else 'FALHOU ') + name + (f'  [{info}]' if info else ''), flush=True)

MOCK = """window.JP_RISCO_API = { baseUrl: 'https://motor.test/functions/v1/risco', getToken: async () => 'jwt-teste',
  uploadPhoto: async (blob) => { window.__uploads = (window.__uploads||0)+1; window.__lastUpload = blob.type + ':' + blob.size; return 'user-1/foto-' + Date.now() + '.jpg'; } };"""

def mock_server(page, scenario):
    state = {'polls': 0, 'cancel': 0, 'created': 0, 'keys': []}
    def handle(route):
        url, m = route.request.url, route.request.method
        if m == 'POST' and url.endswith('/generations'):
            state['created'] += 1; state['keys'].append(route.request.headers.get('idempotency-key'))
            return route.fulfill(status=202, content_type='application/json', body=json.dumps({'id': 'g1', 'status': 'queued'}))
        if m == 'POST' and url.endswith('/cancel'):
            state['cancel'] += 1; return route.fulfill(status=200, content_type='application/json', body='{"id":"g1","status":"cancelled"}')
        if m == 'POST' and url.endswith('/approve'):
            return route.fulfill(status=200, content_type='application/json', body='{"client_approved":true}')
        if m == 'GET' and '/generations/g1' in url:
            state['polls'] += 1
            seq = scenario['statuses']; st = seq[min(state['polls'] - 1, len(seq) - 1)]
            body = {'id': 'g1', 'status': st, 'score': scenario.get('score', 91), 'attempts': [{'n': 1}]}
            if st in ('approved', 'needs_review'): body['result_url'] = 'https://storage.test/riscos/g1.png'
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(body))
        if url.startswith('https://storage.test/'):
            return route.fulfill(status=200, content_type='image/png', body=ART_PNG)
        return route.fulfill(status=404, body='{}')
    page.route('https://motor.test/**', handle); page.route('https://storage.test/**', handle)
    return state

def new_page(b, mock=None):
    ctx = b.new_context(viewport={'width': 1200, 'height': 1000}, accept_downloads=True)
    if mock: ctx.add_init_script(mock)
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(APP); pg.wait_for_timeout(500)
    return pg, errs

def wait(pg, js, timeout=60000):
    pg.wait_for_function(js, timeout=timeout)

def versions(pg): return pg.evaluate("window.__rk3.versions.map(v=>({kind:v.kind,label:v.label,review:!!v.review,paths:v.paths?v.paths.length:0,f1:v.fid?v.fid.f1:null}))")

with sync_playwright() as p:
    b = p.chromium.launch()

    # 1) desenho: risco automático fiel, círculo próprio, aprovar, PDF/PNG/SVG
    pg, errs = new_page(b)
    pg.set_input_files('#rkFile', str(FX / 'familia-risco.jpg'))
    wait(pg, "window.__rk3.versions.length===1 && window.__rk3.versions[0].paths && window.__rk3.versions[0].paths.length>50")
    v = versions(pg)[0]
    check('desenho gera risco automático com muitas linhas', v['paths'] > 100, v['paths'])
    check('reconhece o círculo próprio do desenho e desliga o do sistema', not pg.is_checked('#rkCircle'))
    pg.click('#rkApprove'); check('aprovação marcada', pg.evaluate("window.__rk3.approved") is not None)
    with pg.expect_download() as d: pg.click('#rkPdf')
    pdf = PdfReader(d.value.path()); txt = pdf.pages[0].extract_text()
    check('PDF: 1 página A4 com instrução de 100% e quadrado de calibração', len(pdf.pages) == 1 and round(float(pdf.pages[0].mediabox.width)) == 595 and 'calibração' in txt and '100%' in txt)
    with pg.expect_download() as d: pg.click('#rkPng')
    im = Image.open(d.value.path()); check('PNG com 300 dpi e tamanho do bastidor', round(im.info['dpi'][0]) == 300 and im.size[0] >= 1771, f"{im.info.get('dpi')} {im.size}")
    with pg.expect_download() as d: pg.click('#rkSvg')
    svg = open(d.value.path()).read(); check('SVG com cm e sem script', 'cm"' in svg and '<script' not in svg)
    # cores: trocar a cor de uma área não muda a geometria
    before = pg.evaluate("JSON.stringify(window.__rk3.versions[0].paths)")
    wait(pg, "window.__rk3.versions[0].regions")
    # escolhe o centro da maior área fechada (que não encosta no bastidor) e clica nela
    tx, ty = pg.evaluate("""()=>{const v=window.__rk3.versions[0], r=v.regions, N=720; let best=-1,ba=0; r.regs.forEach((g,i)=>{if(!g.touchesHoop&&g.area>ba){ba=g.area;best=i}});
      for(let k=0;k<N*N;k++){ if(r.R[k]===best){ const x=k%N,y=(k/N)|0; let ok=true; for(let d=-3;d<=3;d++) if(r.R[(y+d)*N+x]!==best||r.R[y*N+x+d]!==best) ok=false; if(ok) return [x/N,y/N]; } } return [0.5,0.5]}""")
    box = pg.locator('#rkColor').bounding_box(); pg.locator('#rkColor').click(position={'x': box['width'] * tx, 'y': box['height'] * ty})
    pg.wait_for_timeout(300)
    picked = pg.evaluate("window.__rk3.pick")
    if picked >= 0: pg.locator('#rkSw button[data-hex]').nth(3).click(); pg.wait_for_timeout(200)
    after = pg.evaluate("JSON.stringify(window.__rk3.versions[0].paths)")
    check('trocar cor não altera o desenho', picked >= 0 and before == after and pg.evaluate("window.__rk3.palette") == 'personalizada', f'pick={picked}')
    # 25 cm: várias folhas
    pg.click('#rkHoop button[data-v="25"]')
    with pg.expect_download() as d: pg.click('#rkPdf')
    check('PDF 25 cm sai em várias folhas', len(PdfReader(d.value.path()).pages) >= 3)
    check('sem erros de página (desenho)', not errs, errs[:2])
    pg.context.close()

    # 2) foto sem servidor configurado: aviso claro, sem fingir geração
    pg, errs = new_page(b)
    pg.set_input_files('#rkFile', str(FX / 'kit-foto.jpg'))
    wait(pg, "window.__rk3.versions.length===1 && window.__rk3.versions[0].paths")
    pg.click('#rkArt'); pg.wait_for_timeout(200)
    check('sem servidor: avisa que o motor artístico não está conectado', 'não está conectado' in pg.inner_text('#rkStatus'))
    check('sem servidor: nenhuma versão artística inventada', all(x['kind'] == 'auto' for x in versions(pg)))
    pg.context.close()

    # 3) servidor simulado: geração aprovada, vetorização com fidelidade, aprovação
    pg, errs = new_page(b, MOCK); st = mock_server(pg, {'statuses': ['analyzing', 'generating', 'evaluating', 'approved'], 'score': 92})
    pg.set_input_files('#rkFile', str(FX / 'kit-foto.jpg'))
    wait(pg, "window.__rk3.versions.length===1")
    pg.click('#rkArt')
    wait(pg, "window.__rk3.versions.some(v=>v.kind==='art' && v.fid)", 90000)
    art = [x for x in versions(pg) if x['kind'] == 'art'][0]
    check('servidor: versão artística chega com nota e fidelidade medida', art['f1'] is not None and not art['review'], f"f1={art['f1']:.3f}")
    check('servidor: foto enviada normalizada em JPEG', pg.evaluate("window.__lastUpload||''").startswith('image/jpeg'))
    check('servidor: pedido com Idempotency-Key', st['created'] == 1 and st['keys'][0] and len(st['keys'][0]) >= 8)
    n_before = len(versions(pg))
    pg.click('#rkAutoOpts summary'); pg.fill('#rkZoom', '180'); pg.dispatch_event('#rkZoom', 'input'); pg.fill('#rkW', '4'); pg.dispatch_event('#rkW', 'input'); pg.check('#rkMirror')
    pg.wait_for_timeout(2500)
    check('zoom, traço e espelho não apagam o risco artístico', len(versions(pg)) == n_before and any(x['kind'] == 'art' for x in versions(pg)))
    pg.click('#rkApprove'); check('risco artístico aprovado pela cliente', pg.evaluate("window.__rk3.versions.find(v=>v.id===window.__rk3.approved).kind") == 'art')
    with pg.expect_download() as d: pg.click('#rkPdf')
    check('PDF do risco artístico abre', len(PdfReader(d.value.path()).pages) >= 1)
    check('sem erros de página (servidor)', not errs, errs[:2])
    pg.context.close()

    # 4) troca de foto durante a geração: cancela e descarta a resposta antiga
    pg, errs = new_page(b, MOCK); st = mock_server(pg, {'statuses': ['generating'] * 3 + ['approved']})
    pg.set_input_files('#rkFile', str(FX / 'kit-foto.jpg')); wait(pg, "window.__rk3.versions.length===1")
    pg.click('#rkArt'); wait(pg, "window.__rk3.art && window.__rk3.art.genId==='g1'", 20000)
    pg.set_input_files('#rkFile', str(FX / 'flora-foto.png')); wait(pg, "window.__rk3.versions.length===1 && !window.__rk3.art", 30000)
    pg.wait_for_timeout(9000)
    check('troca de foto cancela a geração no servidor', st['cancel'] >= 1, st)
    check('resposta da foto antiga nunca entra na foto nova', all(x['kind'] == 'auto' for x in versions(pg)))
    pg.context.close()

    # 5) reprovado pelo controle de qualidade: vai para revisão e não pode ser aprovado nem baixado
    pg, errs = new_page(b, MOCK); st = mock_server(pg, {'statuses': ['generating', 'needs_review'], 'score': 71})
    pg.set_input_files('#rkFile', str(FX / 'kit-foto.jpg')); wait(pg, "window.__rk3.versions.length===1")
    pg.click('#rkArt'); wait(pg, "window.__rk3.versions.some(v=>v.kind==='art') && document.querySelector('#rkStatus').textContent.includes('revisão')", 60000)
    check('risco em revisão aparece marcado', any(x['review'] for x in versions(pg)) and 'revisão' in pg.inner_text('#rkStatus'))
    check('botão aprovar desativado para risco em revisão', pg.is_disabled('#rkApprove'))
    pg.click('#rkPdf'); pg.wait_for_timeout(300)
    check('PDF recusado para risco em revisão', 'revisão' in pg.inner_text('#rkStatus'))
    # 6) cancelamento pela cliente
    pg.context.close()
    pg, errs = new_page(b, MOCK); st = mock_server(pg, {'statuses': ['generating'] * 50})
    pg.set_input_files('#rkFile', str(FX / 'kit-foto.jpg')); wait(pg, "window.__rk3.versions.length===1")
    pg.click('#rkArt'); wait(pg, "window.__rk3.art && window.__rk3.art.genId", 20000); pg.click('#rkArt'); pg.wait_for_timeout(500)
    check('cliente cancela: chama /cancel e libera o botão', st['cancel'] == 1 and pg.inner_text('#rkArt') == 'Gerar risco artístico')
    pg.context.close()

    # 7) arquivo inválido e grande
    pg, errs = new_page(b)
    bad = pathlib.Path('/tmp/nao-e-imagem.png'); bad.write_bytes(b'isto nao e imagem' * 10)
    pg.set_input_files('#rkFile', str(bad)); pg.wait_for_timeout(300)
    check('arquivo que não é imagem é recusado pelo conteúdo, não pelo nome', 'Formato não suportado' in pg.inner_text('#rkStatus'))
    pg.context.close()

    # 8) ciência de dados: métricas, prompt externo versionado, avaliação da cliente e CSV
    ctx = b.new_context(viewport={'width': 1200, 'height': 1000}, accept_downloads=True); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.goto(APP); pg.wait_for_timeout(400)
    pg.click('#rkStyles button[data-v="memorias_pets"]'); pg.click('#rkHoop button[data-v="12"]')
    pg.evaluate("navigator.clipboard && (navigator.clipboard.writeText = async t => { window.__clip = t; })")
    pg.click('#rkCopyPrompt'); pg.wait_for_timeout(200)
    box = pg.input_value('#rkPromptBox')
    check('prompt externo usa estilo e bastidor escolhidos', 'focinho' in box and '12 cm' in box and 'não desenhe o círculo' in box)
    pg.click('#rkFixes button[data-i="0"]'); pg.wait_for_timeout(100)
    check('pedido de correção copiado', 'sem olhos' in pg.input_value('#rkPromptBox'))
    pg.set_input_files('#rkFile', str(FX / 'familia-risco.jpg'))
    wait(pg, "!document.querySelector('#rkMetrics').classList.contains('hide') && window.__rk3.versions[0].metrics")
    m12 = pg.evaluate("window.__rk3.versions[0].metrics.score")
    check('painel de métricas aparece com bordabilidade', 0 <= m12 <= 100 and '/100' in pg.inner_text('#rkMetricsBody'), m12)
    pg.click('#rkHoop button[data-v="25"]'); wait(pg, "window.__rk3.versions[0].metrics.key.endsWith(':25')")
    m25 = pg.evaluate("window.__rk3.versions[0].metrics.score")
    check('bastidor maior melhora a bordabilidade do mesmo risco', m25 > m12, f'{m12} -> {m25}')
    check('cores começam desligadas', pg.evaluate("window.__rk3.palette") == 'personalizada' and pg.evaluate("(window.__rk3.versions[0].colors||[]).filter(Boolean).length") == 0)
    pg.click('#rkFbNo'); pg.locator('#rkFbWhy button[data-r="linhas coladas"]').click(); pg.wait_for_timeout(300)
    saved = pg.evaluate("JSON.parse(localStorage.getItem('jp-risco-aval')||'[]')")
    check('avaliação guardada com motivo, origem externa e versão do prompt', len(saved) == 1 and saved[0]['aprovado_humano'] == 0 and 'linhas coladas' in saved[0]['motivos'] and saved[0]['origem'] == 'externo' and saved[0]['prompt_versao'] == 'ext-1.0', saved[:1])
    pg.click('#rkFeedback summary')
    with pg.expect_download() as d: pg.click('#rkFbCsv')
    csv = open(d.value.path(), encoding='utf-8-sig').read().splitlines()
    check('CSV pronto para a calibração (aprovado_humano e nota_sistema)', 'aprovado_humano' in csv[0] and 'nota_sistema' in csv[0] and len(csv) == 2)
    check('sem erros de página (dados)', not errs, errs[:2])
    ctx.close()
    b.close()

ok = sum(1 for r in results if r[1]); print(f'\n{ok}/{len(results)} verificações passaram')
json.dump([{'teste': n, 'ok': o, 'info': str(i)} for n, o, i in results], open('/tmp/e2e-result.json', 'w'), ensure_ascii=False, indent=1)
sys.exit(0 if ok == len(results) else 1)
