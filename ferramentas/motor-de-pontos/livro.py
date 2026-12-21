"""Prévia "Como pode ficar" dos riscos do livro com o motor de pontos.

Lê a geometria do Laboratório (app/riscos/lab/*.json: formas 'f', linhas 's', nervuras 'v' e pontos 'c', em pt da página
do livro) e a ficha do risco (app/riscos/biblioteca.json), converte para milímetros (círculo do risco = 14,4 cm) e borda
cada parte com o motor, seguindo a regra da versão preenchida:
  formas fechadas em ponto cheio; formas largas (> 8 mm) em cheio longo e curto; miolos em nós franceses;
  folhas da ficha em espinha de peixe usam a nervura como eixo; linhas e caules no ponto da ficha.
Uso: python3 livro.py PASTA_APP N [N ...] --saida PASTA
"""
import json, math, re, sys, os, time
import numpy as np
from shapely.geometry import Polygon, LineString, Point
from motor import Tela, st_atras, st_haste, st_corrente, st_paralelo, st_cheio, st_longo_curto, st_espinha, st_no_frances, st_margarida, hexrgb, thread_w, _scan

HOOP, PPMM, TECIDO = 150, 10.0, '#efe6d2'
ORDEM = {'caule': 0, 'folha': 1, 'fundo': 1, 'flor': 2, 'detalhe': 3, 'miolo': 4}


def caminho(d):
    return [tuple(map(float, p)) for p in re.findall(r'(-?[\d.]+),(-?[\d.]+)', d)]


def clarear(h, f):
    c = hexrgb(h); return '#%02x%02x%02x' % tuple(int(v) for v in c + (255 - c) * f)


def largura_mm(poly):
    c = list(poly.minimum_rotated_rectangle.exterior.coords)
    return min(math.dist(c[0], c[1]), math.dist(c[1], c[2]))


def nos_na_forma(t, poly, cor, gap=1.4):
    x0, y0, x1, y1 = poly.bounds; inner = poly.buffer(-0.5)
    if inner.is_empty: st_no_frances(t, (poly.centroid.x, poly.centroid.y), cor); return
    y, row = y0, 0
    while y <= y1:
        x = x0 + (gap / 2 if row % 2 else 0)
        while x <= x1:
            if inner.contains(Point(x, y)): st_no_frances(t, (x, y), cor)
            x += gap
        y += gap * 0.87; row += 1


def rosa(t, poly, cor):
    """Rosa tecida aproximada: voltas de ponto haste de fora para dentro."""
    k = 0
    while True:
        g = poly.buffer(-k * 0.75)
        if g.is_empty or g.area < 0.6: break
        for r in getattr(g, 'geoms', [g]): st_haste(t, list(r.exterior.coords), cor, fios=3, comprimento_mm=2.2)
        k += 1
    st_no_frances(t, (poly.centroid.x, poly.centroid.y), clarear(cor, -0.0))


def longo_curto_fileiras(t, poly, cor, cor2=None, comprimento=4.2):
    """Cheio longo e curto em uma direção: fileiras paralelas, pontos de ~4 mm com as emendas desencontradas."""
    c = list(poly.minimum_rotated_rectangle.exterior.coords); e1 = (c[1][0] - c[0][0], c[1][1] - c[0][1]); e2 = (c[2][0] - c[1][0], c[2][1] - c[1][1])
    mj = e1 if math.hypot(*e1) >= math.hypot(*e2) else e2; ang = math.atan2(mj[1], mj[0]) + math.pi / 2   # atravessa o lado curto
    w = thread_w(t, 2); gap = (w / t.ppmm) * 0.85
    rng = np.random.default_rng(int(abs(poly.centroid.x * 31 + poly.centroid.y * 17)) + 1)
    linhas = _scan(poly.buffer(-0.05), ang, gap)
    sombra = 0.16 if hexrgb(cor).mean() > 215 else 0.26
    for i, (a, b, f) in enumerate(linhas):
        L = math.dist(a, b)
        if L < 0.3: continue
        ux, uy = (b[0] - a[0]) / L, (b[1] - a[1]) / L
        pos = 0.0; primeiro = comprimento * (0.5 if i % 2 else 1.0) * (0.8 + 0.4 * rng.random())
        seg = primeiro
        while pos < L - 0.05:
            fim = min(L, pos + seg); q0 = (a[0] + ux * pos, a[1] + uy * pos); q1 = (a[0] + ux * fim, a[1] + uy * fim)
            col = cor
            if cor2 is not None:
                k = (pos + fim) / 2 / L; col = '#%02x%02x%02x' % tuple(int(v) for v in hexrgb(cor2) * (1 - k) + hexrgb(cor) * k)
            t.fio(t.P(q0), t.P(q1), col, w, relevo=0.25, sombra=sombra, hl=0.97 + 0.05 * rng.random())
            pos = fim; seg = comprimento * (0.85 + 0.3 * rng.random())


def eixo(poly, nervuras):
    """Nervura da folha (se houver) ou o eixo longo da forma: (base, ponta)."""
    v = [n for n in nervuras if poly.buffer(0.6).contains(Point(n[0])) and poly.buffer(0.6).contains(Point(n[-1]))]
    if v:
        a, b = v[0][0], v[0][-1]
    else:
        c = list(poly.minimum_rotated_rectangle.exterior.coords); m = lambda p, q: ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
        a, b = (m(c[0], c[1]), m(c[2], c[3])) if math.dist(c[1], c[2]) >= math.dist(c[0], c[1]) else (m(c[1], c[2]), m(c[3], c[0]))
    pa, pb = poly.exterior.distance(Point(a)), poly.exterior.distance(Point(b))
    return (a, b) if pa >= pb else (b, a)


def folha_dividida(t, poly, cor, base, ponta, inclinacao=50):
    """Cheio dividido: a folha é cortada na nervura e cada metade é bordada com pontos inclinados em direção a ela."""
    from shapely.ops import split
    ux, uy = ponta[0] - base[0], ponta[1] - base[1]; L = math.hypot(ux, uy) or 1; ux, uy = ux / L, uy / L
    corte = LineString([(base[0] - ux * 40, base[1] - uy * 40), (ponta[0] + ux * 40, ponta[1] + uy * 40)])
    try: partes = list(split(poly, corte).geoms)
    except Exception: partes = [poly]
    if len(partes) < 2: st_cheio(t, list(poly.exterior.coords), cor, enchimento=0.45); return
    ang = math.degrees(math.atan2(uy, ux))
    for q in partes:
        if q.area < 0.1: continue
        lado = (q.centroid.x - base[0]) * -uy + (q.centroid.y - base[1]) * ux
        st_cheio(t, list(q.exterior.coords), cor, angulo=ang + (inclinacao if lado > 0 else -inclinacao), enchimento=0.45)
    escuro = '#%02x%02x%02x' % tuple(int(v) for v in hexrgb(cor) * 0.78)
    st_atras(t, [base, ponta], escuro, fios=1, comprimento_mm=2.0)


def preencher(t, poly, cor, ponto, nervuras, cat):
    if poly.is_empty or poly.area < 0.15: return
    if 'Nó francês' in ponto: nos_na_forma(t, poly, cor); return
    if 'Rosa tecida' in ponto: rosa(t, poly, cor); return
    if 'espinha' in ponto.lower():
        base, pontaf = eixo(poly, nervuras)
        st_espinha(t, list(poly.exterior.coords), cor, base=base, ponta=pontaf, passo_mm=0.55); return
    lw = largura_mm(poly)
    if cat == 'folha' and lw > 3.5:
        base, pontaf = eixo(poly, nervuras); folha_dividida(t, poly, cor, base, pontaf); return
    if 'degradê' in ponto and cat == 'flor' and lw <= 14:
        st_cheio(t, list(poly.exterior.coords), '#%02x%02x%02x' % tuple(int(v) for v in hexrgb(cor) * 0.92), enchimento=0.2)  # base: não deixa o tecido aparecer
        st_longo_curto(t, list(poly.exterior.coords), cor, cor2=clarear(cor, 0.35))
    elif 'degradê' in ponto or lw > 8:
        longo_curto_fileiras(t, poly, cor, cor2=clarear(cor, 0.3) if 'degradê' in ponto else None)
    else:
        st_cheio(t, list(poly.exterior.coords), cor, enchimento=0.5)


def base_da_petala(poly, vizinhas):
    """Extremidades do eixo; a base é a que encosta em mais pétalas vizinhas (fica no centro da flor)."""
    a, b = eixo(poly, [])
    conta = lambda p: sum(1 for q in vizinhas if q is not poly and q.distance(Point(p)) < 2.0)
    return (a, b) if conta(a) >= conta(b) else (b, a)


def livro_forma(t, poly, cor, ponto, nervuras, todas):
    """Pontos exatamente como na ficha do livro."""
    p = ponto.lower()
    if poly.is_empty or poly.area < 0.15: return
    if 'pétala' in p or 'margarida' in p:
        base, ponta = base_da_petala(poly, todas)
        larg = max(1.0, min(largura_mm(poly) * 0.9, 4.0))
        st_margarida(t, base, ponta, cor, largura_mm=larg, cheia=largura_mm(poly) > 2.6); return
    if 'nó francês' in p: nos_na_forma(t, poly, cor); return
    if 'rosa tecida' in p: rosa(t, poly, cor); return
    if 'espinha' in p or 'degradê' in p or p.strip() == 'ponto cheio': preencher(t, poly, cor, ponto, nervuras, 'flor'); return
    contorno = list(poly.exterior.coords)
    if 'haste' in p: st_haste(t, contorno, cor)
    elif 'corrente' in p: st_corrente(t, contorno, cor)
    else: st_atras(t, contorno, cor)   # ponto atrás, caseado, mosca, pesponto: contorno marcado


def linha(t, pts, cor, ponto):
    if len(pts) < 2: return
    p = ponto.lower()
    if 'corrente' in p: st_corrente(t, pts, cor)
    elif 'paralelo' in p: st_paralelo(t, pts, cor)
    elif 'nó francês' in p:
        ls = LineString(pts); n = max(1, int(ls.length / 1.8))
        for i in range(n + 1): q = ls.interpolate(i / n, normalized=True); st_no_frances(t, (q.x, q.y), cor)
    elif 'atrás' in p or 'preso' in p or 'zigue' in p: st_atras(t, pts, cor)
    elif 'cheio' in p: st_haste(t, pts, cor, fios=3)
    else: st_haste(t, pts, cor)


def bordar_risco(app, n, saida, tam=640, modo='preenchido'):
    lib = {r['n']: r for r in json.load(open(f'{app}/riscos/biblioteca.json'))['riscos']}
    ficha = lib[n]; hexes = {c['nome']: c['hex'] for c in ficha['cores']}
    parte = 'flores' if n <= 37 else 'natal' if n <= 53 else 'bichinhos'
    G = json.load(open(f'{app}/riscos/lab/{parte}.json')); geo = G['riscos'][str(n)]
    cx, cy, R = G['circle']; k = 72.1 / R
    mm = lambda p: ((p[0] - cx) * k, (p[1] - cy) * k)
    els = geo['els']; por_el = {i: {'f': [], 's': [], 'v': [], 'c': []} for i in range(len(els))}
    for s in geo['shapes']:
        i, tipo = s[0], s[1]
        if tipo == 'c': por_el[i]['c'].append(mm((s[2], s[3])))
        else: por_el[i][tipo].append([mm(p) for p in caminho(s[2])])
    T = Tela(HOOP, PPMM, TECIDO); t0 = time.time()
    ordem = sorted(range(len(els)), key=lambda i: (ORDEM.get(els[i].get('cat'), 3), i))
    for i in ordem:
        e = els[i]; cor = hexes.get(e['cor']) or (e['cor'] if str(e['cor']).startswith('#') else '#6f9a52'); ponto = e['ponto']; g = por_el[i]
        for pts in g['s']: linha(T, pts, cor, ponto)
        formas = sorted((Polygon(p).buffer(0) for p in g['f'] if len(p) >= 3), key=lambda q: -q.area)
        for poly in formas:
            for q in getattr(poly, 'geoms', [poly]):
                if modo == 'livro': livro_forma(T, q, cor, ponto, g['v'], formas)
                else: preencher(T, q, cor, ponto, g['v'], e.get('cat'))
        if modo == 'livro' and not any(x in ponto.lower() for x in ('espinha', 'pétala', 'margarida', 'cheio')):
            for pts in g['v']: linha(T, pts, cor, ponto)
        for c in g['c']:
            if 'Rosa tecida' in ponto: rosa(T, Point(c).buffer(2.6), cor)
            else: st_no_frances(T, c, cor)
    T.save(saida, hoop=True, size=tam)
    return time.time() - t0


if __name__ == '__main__':
    a = sys.argv[1:]; app = a[0]; out = a[a.index('--saida') + 1]; ns = [int(x) for x in a[1:a.index('--saida')]]
    os.makedirs(out, exist_ok=True)
    for n in ns:
        s1 = bordar_risco(app, n, f'{out}/{n:02d}-f.jpg', tam=640)
        s2 = bordar_risco(app, n, f'{out}/{n:02d}-s.jpg', tam=640, modo='livro')
        from PIL import Image
        Image.open(f'{out}/{n:02d}-f.jpg').resize((320, 320), Image.LANCZOS).save(f'{out}/{n:02d}-p.jpg', quality=85)
        print(f'risco {n:02d}: {s1:.1f} s + {s2:.1f} s')
