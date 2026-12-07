"""Desenha um risco nos 4 modos com um renderizador JS e salva uma folha PNG. Uso: render.py renderizador.js risco.json saida.png"""
import sys, json, pathlib
from playwright.sync_api import sync_playwright
js, dado, saida = [str(pathlib.Path(a).resolve()) for a in sys.argv[1:4]]
html = f"""<!doctype html><meta charset=utf-8><style>body{{margin:0;font:16px sans-serif;display:grid;grid-template-columns:repeat(4,400px);gap:8px;padding:8px}}
svg{{width:400px;height:400px;border:1px solid #ccc}}</style>
<div><b>Risco</b><svg id=risco></svg></div><div><b>Cores</b><svg id=cores></svg></div>
<div><b>Bordado preenchido</b><svg id=preenchido></svg></div><div><b>Bordado em contorno</b><svg id=contorno></svg></div>
<script>{pathlib.Path(js).read_text()}</script><script>
const D={pathlib.Path(dado).read_text()};
for (const m of ['risco','cores','preenchido','contorno']) {{ try {{ renderizarRisco(document.getElementById(m), D, m) }} catch(e) {{ document.getElementById(m).outerHTML='<p>ERRO: '+e.message+'</p>' }} }}
</script>"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1650, 'height': 440})
    erros = []; pg.on('pageerror', lambda e: erros.append(str(e)))
    import http.server, threading, socketserver, os
    pathlib.Path('/tmp/rt.html').write_text(html)
    os.chdir('/tmp'); srv = socketserver.TCPServer(('127.0.0.1', 0), http.server.SimpleHTTPRequestHandler); threading.Thread(target=srv.serve_forever, daemon=True).start()
    pg.goto(f'http://localhost:{srv.server_address[1]}/rt.html'); pg.wait_for_timeout(400); pg.screenshot(path=saida); b.close()
print('erros:', erros or 'nenhum')
