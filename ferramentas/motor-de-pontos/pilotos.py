"""Gera, para cada piloto: simulação (motor novo), ilustração colorida, mapa de pontos, risco em PDF A4 (bastidor 15 e 20 cm),
comparação com o motor anterior, geometria para o Laboratório e o registro do golden dataset (com testes de qualidade)."""
import json, math, os, sys, time
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont
from shapely.geometry import Polygon, LineString, Point
import pymupdf as fitz
from motor import Tela, bordar, CATALOGO, hexrgb, thread_w
from composicoes import PILOTOS

OUT = '/home/claude/motor/out'
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'; FONTB = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
def F(sz, b=False): return ImageFont.truetype(FONTB if b else FONT, sz)
HOOP = 150; CIRC_R = 70  # círculo do risco: 14 cm para bastidor de 15 cm
PPMM = 10.0

def kind(el): return {'linha': 'linha'}.get(None, None)
def geoms(el):
    """Normaliza a geometria: ('linha', pts) | ('forma', poly) | ('margarida', (base, ponta)) | ('ponto', c)"""
    from motor import RENDER
    k = RENDER[el['ponto']][0]; out = []
    for g in el['geom']:
        if k == 'forma': out.append(('forma', g['poly'] if isinstance(g, dict) else g))
        else: out.append((k, g))
    return out

# ---------------------------------------------------------------- simulação (motor novo)
def simular(comp, path, ppmm=PPMM, fabric=None):
    t0 = time.time(); T = Tela(HOOP, ppmm, fabric or comp['tecido'])
    for el in sorted(comp['elementos'], key=lambda e: e['ordem']): bordar(T, el)
    T.save(path, hoop=True, size=1400, label='Simulação digital · não é foto de peça bordada')
    return T, time.time() - t0

# ---------------------------------------------------------------- ilustração colorida (vetor, supersample)
def ilustrar(comp, path, size=1400, light=False):
    SS = 3; W = size * SS; s = W / (HOOP + 24); c = W / 2; P = lambda p: (c + p[0] * s, c + p[1] * s)
    bg = (250, 247, 241); im = Image.new('RGB', (W, W), bg); dr = ImageDraw.Draw(im)
    fab = tuple(int(v) for v in hexrgb(comp['tecido'])); R = HOOP / 2 * s
    dr.ellipse([c - R, c - R, c + R, c + R], fill=fab)
    def col(h, f=1.0, a=0):
        v = hexrgb(h) * f
        if light: v = v * .35 + np.array([255, 255, 255]) * .65
        return tuple(int(x) for x in np.clip(v, 0, 255))
    for el in sorted(comp['elementos'], key=lambda e: e['ordem']):
        h = el['cor']; wline = (0.16 * el['fios'] + 0.18) * s * (1.6 if el['ponto'] == 'corrente' else 1.0)
        for k, g in geoms(el):
            if k == 'linha':
                pts = [P(p) for p in g]
                if el['ponto'] == 'paralelo':
                    for i in range(0, len(pts) - 1, 4): dr.line(pts[i:i + 3], fill=col(h), width=max(1, int(wline)))
                else: dr.line(pts, fill=col(h), width=max(1, int(wline)), joint='curve')
            elif k == 'forma':
                pts = [P(p) for p in g]; dr.polygon(pts, fill=col(h)); dr.line(pts + [pts[0]], fill=col(h, .82), width=max(1, int(s * .18)))
            elif k == 'margarida':
                (bx, by), (tx, ty) = g; L = math.dist(g[0], g[1]); ux, uy = (tx - bx) / L, (ty - by) / L; nx, ny = -uy, ux; hw = 0.85
                poly = [P((bx + ux * L * q + nx * hw * math.sin(math.pi * q) ** .7, by + uy * L * q + ny * hw * math.sin(math.pi * q) ** .7)) for q in np.linspace(0, 1, 12)]
                poly += [P((bx + ux * L * q - nx * hw * math.sin(math.pi * q) ** .7, by + uy * L * q - ny * hw * math.sin(math.pi * q) ** .7)) for q in np.linspace(1, 0, 12)]
                dr.polygon(poly, fill=col(h), outline=col(h, .8))
            else:
                x, y = P(g); r = 0.82 * s; dr.ellipse([x - r, y - r, x + r, y + r], fill=col(h), outline=col(h, .78))
    im = im.resize((size, size), Image.LANCZOS)
    if path: im.save(path, quality=88)
    return im

# ---------------------------------------------------------------- mapa de pontos
def mapa(comp, path):
    base = ilustrar(comp, None, 1100, light=True); W = 1100; s = W / (HOOP + 24); c = W / 2; P = lambda p: (c + p[0] * s, c + p[1] * s)
    els = sorted(comp['elementos'], key=lambda e: e['ordem'])
    legend_h = 70 + 64 * len(els)
    im = Image.new('RGB', (W, W + legend_h), (250, 247, 241)); im.paste(base, (0, 0)); dr = ImageDraw.Draw(im)
    used = []
    for i, el in enumerate(els, 1):
        # âncora: um ponto da primeira geometria, longe de outras etiquetas
        cands = []
        for k, g in geoms(el):
            if k == 'linha': cands += [g[len(g) // 2], g[len(g) // 3]]
            elif k == 'forma': pc = Polygon(g).representative_point(); cands.append((pc.x, pc.y))
            elif k == 'margarida': cands.append(g[1])
            else: cands.append(g)
        best = max(cands[:12], key=lambda q: min([math.dist(q, u) for u in used] + [99]))
        used.append(best); x, y = P(best); r = 17
        dr.ellipse([x - r, y - r, x + r, y + r], fill=(169, 86, 106), outline=(255, 255, 255), width=3)
        tw = dr.textlength(str(i), font=F(18, True)); dr.text((x - tw / 2, y - 12), str(i), fill='white', font=F(18, True))
    y0 = W + 20; dr.text((40, y0), 'Mapa de pontos', fill=(63, 44, 39), font=F(30, True)); y0 += 50
    for i, el in enumerate(els, 1):
        cat = CATALOGO[el['ponto']]; yy = y0 + (i - 1) * 64
        dr.ellipse([40, yy, 74, yy + 34], fill=(169, 86, 106)); tw = dr.textlength(str(i), font=F(18, True)); dr.text((57 - tw / 2, yy + 6), str(i), fill='white', font=F(18, True))
        dr.rounded_rectangle([90, yy + 2, 120, yy + 32], 6, fill=tuple(int(v) for v in hexrgb(el['cor'])), outline=(0, 0, 0, 60))
        pg = f" · e-book p. {cat['pagina_ebook']}" if cat['pagina_ebook'] else ''
        dr.text((136, yy - 2), f"{el['nome']} — {cat['nome']}", fill=(63, 44, 39), font=F(21, True))
        dr.text((136, yy + 24), f"{el['nome_cor']} · {el['fios']} {'fio' if el['fios'] == 1 else 'fios'}{pg}", fill=(122, 98, 89), font=F(17))
    im.save(path, quality=88)

# ---------------------------------------------------------------- risco em PDF A4 (15 e 20 cm)
def risco_pdf(comp, path):
    doc = fitz.open(); mm = 72 / 25.4
    for hoop, circ in ((15, 140), (20, 190)):
        pg = doc.new_page(width=595.28, height=841.89); k = circ / 140.0; cx, cy = 595.28 / 2, 841.89 / 2 + 20
        P = lambda p: fitz.Point(cx + p[0] * k * mm, cy + p[1] * k * mm)
        pg.insert_text((40, 50), f"Ateliê Flora · {comp['titulo']}", fontsize=15, fontname='helv')
        pg.insert_text((40, 68), f"Risco para bastidor de {hoop} cm · círculo de {circ // 10} cm · imprima em escala 100% (sem \"ajustar à página\")", fontsize=9, fontname='helv')
        sh = pg.new_shape(); sh.draw_circle(fitz.Point(cx, cy), circ / 2 * mm); sh.finish(color=(.6, .6, .6), width=.6, dashes='[4 3] 0'); sh.commit()
        sh = pg.new_shape()
        for el in comp['elementos']:
            for kd, g in geoms(el):
                if kd == 'linha': sh.draw_polyline([P(p) for p in g])
                elif kd == 'forma': sh.draw_polyline([P(p) for p in g] + [P(g[0])])
                elif kd == 'margarida':
                    (bx, by), (tx, ty) = g; L = math.dist(g[0], g[1]); ux, uy = (tx - bx) / L, (ty - by) / L; nx, ny = -uy, ux; hw = 0.8
                    loop = [(bx + ux * L * q + nx * hw * math.sin(math.pi * q) ** .7, by + uy * L * q + ny * hw * math.sin(math.pi * q) ** .7) for q in np.linspace(0, 1, 10)]
                    loop += [(bx + ux * L * q - nx * hw * math.sin(math.pi * q) ** .7, by + uy * L * q - ny * hw * math.sin(math.pi * q) ** .7) for q in np.linspace(1, 0, 10)]
                    sh.draw_polyline([P(p) for p in loop])
        sh.finish(color=(0, 0, 0), width=0.7, lineCap=1, lineJoin=1); sh.commit()
        sh = pg.new_shape()
        for el in comp['elementos']:
            for kd, g in geoms(el):
                if kd == 'ponto': sh.draw_circle(P(g), 0.45 * k * mm)
        sh.finish(color=(0, 0, 0), fill=(0, 0, 0), width=0); sh.commit()
        x0, y = 40, 800; L = 50 * mm; sh = pg.new_shape(); sh.draw_line((x0, y), (x0 + L, y))
        for i in range(6): sh.draw_line((x0 + i * L / 5, y), (x0 + i * L / 5, y - (6 if i in (0, 5) else 3)))
        sh.finish(color=(0, 0, 0), width=.8); sh.commit()
        pg.insert_text((x0, y - 10), 'Confira: este traço tem 5 cm', fontsize=7.5, fontname='helv')
        pg.insert_text((x0 + L + 16, y - 1), 'Pontilhado = limite do bastidor, não se borda. Pontos cheios = nós franceses.', fontsize=7.5, fontname='helv')
    doc.save(path, garbage=4, deflate=True)

# ---------------------------------------------------------------- motor anterior (para comparação honesta)
def anterior(comp, path):
    """Desenha a mesma composição com o motor usado hoje na aba 'Como pode ficar' (render.py + render_cheio.py)."""
    sys.path.insert(0, '/home/claude/lib'); import render as R, render_cheio as RC
    S = R.S; s = S / (HOOP + 24); c = S / 2; P = lambda p: (c + p[0] * s, c + p[1] * s)
    old = R.P; R.P = lambda p: p
    try:
        img = R.fabric(); th = RC.TC(img); img[:] = np.clip(img * (hexrgb(comp['tecido']) / np.array([239, 231, 214], np.float32))[None, None], 0, 255)
        for el in sorted(comp['elementos'], key=lambda e: e['ordem']):
            w = (0.23 * el['fios'] + 0.1) * s; col = el['cor']
            for kd, g in geoms(el):
                if kd == 'linha': R.stitch_line(th, [P(p) for p in g], 'Ponto haste' if el['ponto'] != 'atras' else 'Ponto atrás', col, w)
                elif kd == 'forma': RC.satin(th, Polygon([P(p) for p in g]).buffer(0), col, w)
                elif kd == 'margarida':
                    (bx, by), (tx, ty) = g; L = math.dist(g[0], g[1]); ux, uy = (tx - bx) / L, (ty - by) / L; nx, ny = -uy, ux; hw = .8
                    poly = [(bx + ux * L * q + nx * hw * math.sin(math.pi * q), by + uy * L * q + ny * hw * math.sin(math.pi * q)) for q in np.linspace(0, 1, 10)] + [(bx + ux * L * q - nx * hw * math.sin(math.pi * q), by + uy * L * q - ny * hw * math.sin(math.pi * q)) for q in np.linspace(1, 0, 10)]
                    RC.satin(th, Polygon([P(p) for p in poly]).buffer(0), col, w * .8, petal=True)
                else: th.knot(P(g), col, max(2.0, w * 1.1))
    finally: R.P = old
    out = np.clip(th.img, 0, 255).astype(np.uint8); yy, xx = np.mgrid[0:S, 0:S]; mask = np.hypot(xx - c, yy - c) > HOOP / 2 * s
    out[mask] = (246, 241, 233); cv2.imwrite(path, cv2.cvtColor(out, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 86])

def comparacao(panels, path):
    H = 620; ims = []
    for title, p in panels:
        im = Image.open(p).convert('RGB'); im = im.resize((H, H), Image.LANCZOS); canvas = Image.new('RGB', (H, H + 54), (250, 247, 241)); canvas.paste(im, (0, 54))
        dr = ImageDraw.Draw(canvas); dr.text((14, 12), title, fill=(63, 44, 39), font=F(24, True)); ims.append(canvas)
    W = sum(i.width for i in ims) + 16 * (len(ims) - 1); out = Image.new('RGB', (W, H + 54), (250, 247, 241)); x = 0
    for i in ims: out.paste(i, (x, 0)); x += i.width + 16
    out.save(path, quality=84)

# ---------------------------------------------------------------- geometria para o Laboratório
def lab_geo(comp):
    def d(pts, closed): return 'M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in pts) + ('Z' if closed else '')
    els = sorted(comp['elementos'], key=lambda e: e['ordem']); E = []; shapes = []
    for i, el in enumerate(els):
        E.append(dict(nome=el['nome'], ponto=CATALOGO[el['ponto']]['nome'], cor=el['cor'], fios=f"{el['fios']} fios", cat=el['categoria']))
        for kd, g in geoms(el):
            if kd == 'linha': shapes.append([i, 's', d(g, False)])
            elif kd == 'forma': shapes.append([i, 'f', d(g, True)])
            elif kd == 'margarida':
                (bx, by), (tx, ty) = g; L = math.dist(g[0], g[1]); ux, uy = (tx - bx) / L, (ty - by) / L; nx, ny = -uy, ux; hw = .85
                loop = [(bx + ux * L * q + nx * hw * math.sin(math.pi * q) ** .7, by + uy * L * q + ny * hw * math.sin(math.pi * q) ** .7) for q in np.linspace(0, 1, 9)] + [(bx + ux * L * q - nx * hw * math.sin(math.pi * q) ** .7, by + uy * L * q - ny * hw * math.sin(math.pi * q) ** .7) for q in np.linspace(1, 0, 9)]
                shapes.append([i, 'f', d(loop, True)])
            else: shapes.append([i, 'c', round(g[0], 1), round(g[1], 1)])
    return dict(n=comp['id'], titulo=comp['titulo'], els=E, shapes=shapes)

if __name__ == '__main__':
    import qa
    res = {}; os.makedirs(OUT, exist_ok=True)
    for fn in PILOTOS:
        comp = fn(); d = f"{OUT}/{comp['id']}"; os.makedirs(d, exist_ok=True)
        T, secs = simular(comp, f'{d}/simulacao.jpg')
        ilustrar(comp, f'{d}/ilustracao.jpg'); mapa(comp, f'{d}/mapa.jpg'); risco_pdf(comp, f'{d}/risco.pdf')
        anterior(comp, f'{d}/anterior.jpg')
        panels = [('Motor anterior', f'{d}/anterior.jpg'), ('Motor novo', f'{d}/simulacao.jpg')]
        lib = {'p1': ('Biblioteca hoje: risco 03', '/home/claude/mvp/riscos/livro/03-f.jpg'), 'p2': ('Biblioteca hoje: risco 01', '/home/claude/mvp/riscos/livro/01-f.jpg')}.get(comp['id'])
        if lib: panels = [lib] + panels
        comparacao(panels, f'{d}/comparacao.jpg')
        q = qa.rodar(comp, T, f'{d}/risco.pdf', d)
        res[comp['id']] = dict(segundos=round(secs, 1), qa=q, comp=comp, lab=lab_geo(comp))
        print(comp['id'], 'ok', round(secs, 1), 's', {k: v['ok'] for k, v in q.items()})
    json.dump({k: dict(segundos=v['segundos'], qa=v['qa']) for k, v in res.items()}, open(f'{OUT}/qa.json', 'w'), ensure_ascii=False, indent=1)
    import pickle; pickle.dump(res, open(f'{OUT}/res.pkl', 'wb'))
