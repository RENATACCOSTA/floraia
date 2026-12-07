"""Desenha cada risco nos 4 modos (com o renderizador do app) e salva uma folha PNG. Uso: ver.py saida.png risco.json [...]"""
import sys, json, pathlib, http.server, socketserver, threading, functools, os
from playwright.sync_api import sync_playwright
saida = str(pathlib.Path(sys.argv[1]).resolve()); arqs = [pathlib.Path(a).resolve() for a in sys.argv[2:]]
js = pathlib.Path('/home/claude/gerador-teste/renderizador.js').read_text()
dados = [json.loads(a.read_text()) for a in arqs]
html = """<!doctype html><meta charset=utf-8><style>body{margin:0;font:15px sans-serif;padding:6px}.l{display:grid;grid-template-columns:130px repeat(4,300px);gap:6px;margin-bottom:6px;align-items:center}
svg{width:300px;height:300px;border:1px solid #ccc}</style><div id=c></div><script>""" + js + """</script><script>
const D=""" + json.dumps(dados) + """;const c=document.getElementById('c');
D.forEach((d,i)=>{const l=document.createElement('div');l.className='l';l.innerHTML='<b>'+d.codigo+'<br>'+d.titulo+'</b>'+['risco','cores','preenchido','contorno'].map(m=>'<svg id="s'+i+m+'"></svg>').join('');c.append(l);
 for(const m of ['risco','cores','preenchido','contorno']) try{renderizarRisco(document.getElementById('s'+i+m),d,m)}catch(e){l.append('ERRO '+e.message)}});
</script>"""
d = '/tmp/ver'; os.makedirs(d, exist_ok=True); pathlib.Path(d + '/v.html').write_text(html)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(Q, directory=d)); threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1360, 'height': 400}); err = []
    pg.on('pageerror', lambda e: err.append(str(e)))
    pg.goto(f'http://localhost:{srv.server_address[1]}/v.html'); pg.wait_for_timeout(500); pg.screenshot(path=saida, full_page=True); b.close()
print('erros:', err or 'nenhum')
