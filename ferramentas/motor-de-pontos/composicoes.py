"""As três composições piloto, desenhadas como vetor com semântica desde a origem (mm, centro do bastidor = 0,0).
Desenhos autorais do Ateliê Flora, inspirados em temas e não copiados de nenhuma referência."""
import math
import numpy as np

def bez(p0, p1, p2, p3, n=40):
    return [((1 - t) ** 3 * p0[0] + 3 * (1 - t) ** 2 * t * p1[0] + 3 * (1 - t) * t * t * p2[0] + t ** 3 * p3[0],
             (1 - t) ** 3 * p0[1] + 3 * (1 - t) ** 2 * t * p1[1] + 3 * (1 - t) * t * t * p2[1] + t ** 3 * p3[1]) for t in np.linspace(0, 1, n)]
def point_on(path, f):
    L = [0.0]
    for a, b in zip(path[:-1], path[1:]): L.append(L[-1] + math.dist(a, b))
    target = f * L[-1]
    for i in range(1, len(L)):
        if L[i] >= target:
            a, b = path[i - 1], path[i]; s = (target - L[i - 1]) / ((L[i] - L[i - 1]) or 1); p = (a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s)
            d = (b[0] - a[0], b[1] - a[1]); n = math.hypot(*d) or 1; return p, (d[0] / n, d[1] / n)
    return path[-1], (0, -1)
def leaf(base, tip, width, bend=0.0, n=26, sharp=0.85):
    bx, by = base; tx, ty = tip; L = math.dist(base, tip); ux, uy = (tx - bx) / L, (ty - by) / L; nx, ny = -uy, ux
    up, dn = [], []
    for s in np.linspace(0, 1, n):
        cx = bx + ux * L * s + nx * bend * math.sin(math.pi * s); cy = by + uy * L * s + ny * bend * math.sin(math.pi * s)
        hw = width / 2 * (math.sin(math.pi * s) ** sharp) * (1 - 0.25 * s)
        up.append((cx + nx * hw, cy + ny * hw)); dn.append((cx - nx * hw, cy - ny * hw))
    return up + dn[::-1][1:-1]
def petal(c, ang, r0, r1, width):
    a = math.radians(ang); base = (c[0] + math.cos(a) * r0, c[1] + math.sin(a) * r0); tip = (c[0] + math.cos(a) * r1, c[1] + math.sin(a) * r1)
    return leaf(base, tip, width, 0, 18, 0.6), base, tip
def circle(c, r, n=48): return [(c[0] + r * math.cos(a), c[1] + r * math.sin(a)) for a in np.linspace(0, 2 * math.pi, n, endpoint=False)]
def knots_in(c, r, gap=1.55, rot=0.3):
    out = []
    for y in np.arange(-r, r + .01, gap * .87):
        for x in np.arange(-r, r + .01, gap):
            xx = x + (gap / 2 if int(round((y + r) / (gap * .87))) % 2 else 0)
            if xx * xx + y * y <= (r - .45) ** 2: out.append((c[0] + xx * math.cos(rot) - y * math.sin(rot), c[1] + xx * math.sin(rot) + y * math.cos(rot)))
    return out

# ---------------------------------------------------------------- 1. Jardim de lavandas
def lavandas():
    stems, buds_dark, buds_light, leaves = [], [], [], []
    spec = [(-20, -40, -0.35), (-10, -47, -0.15), (0, -51, 0.0), (10, -45, 0.18), (20, -37, 0.35), (-28, -26, -0.55), (28, -24, 0.55)]
    base = (0, 44)
    for i, (tx, ty, lean) in enumerate(spec):
        p0 = (base[0] + lean * 6, base[1]); p3 = (tx, ty)
        path = bez(p0, (p0[0] + lean * 4, p0[1] - 30), (tx - lean * 8, ty + 30), p3, 50); stems.append(path)
        nb = 7 if i < 5 else 5
        for j in range(nb):  # botões em pares, do alto para baixo
            f = 1 - j * 0.052; p, d = point_on(path, f); nx, ny = -d[1], d[0]
            for side in (1, -1):
                a = math.atan2(d[1], d[0]) + side * math.radians(32)
                L = 3.3 - j * 0.06; tip = (p[0] + math.cos(a) * L, p[1] + math.sin(a) * L)
                (buds_light if j < 3 else buds_dark).append((p, tip))
        topp, d = point_on(path, 1.0); buds_light.append(((topp[0] - d[0] * 0.4, topp[1] - d[1] * 0.4), (topp[0] + d[0] * 3.2, topp[1] + d[1] * 3.2)))
        if i < 5:  # folhinhas estreitas no terço de baixo
            for f, side in ((0.32, 1), (0.42, -1), (0.52, 1)):
                p, d = point_on(path, f); nx, ny = -d[1], d[0]; a = math.atan2(d[1], d[0]) + side * math.radians(28)
                tip = (p[0] + math.cos(a) * 8.5, p[1] + math.sin(a) * 8.5)
                leaves.append(leaf(p, tip, 2.3, side * 0.6))
    # amarração de juta
    band = [(-9.5, 30.5), (9.5, 30.5), (10, 34.5), (-10, 34.5)]
    tails = [bez((-2, 34.5), (-6, 38), (-11, 38), (-14, 42), 18), bez((2, 34.5), (6, 38), (11, 39), (13, 44), 18)]
    E = [
        dict(id='hastes', nome='Hastes', categoria='caule', ponto='haste', cor='#6d7f57', nome_cor='verde-sálvia', fios=2, geom=stems, ordem=1,
             dica='Comece pelas hastes, de baixo para cima, sempre com a linha do mesmo lado.'),
        dict(id='folhas', nome='Folhinhas', categoria='folha', ponto='cheio', cor='#86a06a', nome_cor='verde-folha claro', fios=2, geom=[{'poly': l} for l in leaves], ordem=2,
             dica='Folhas estreitas: pontos curtos atravessando a folha, bem encostados.'),
        dict(id='amarracao', nome='Amarração de juta', categoria='detalhe', ponto='cheio', cor='#b88a5a', nome_cor='caramelo', fios=3, geom=[{'poly': band, 'angulo': 90}], ordem=3,
             dica='Pontos verticais cobrindo as hastes, como uma fita enrolada.'),
        dict(id='pontas', nome='Pontas da fita', categoria='detalhe', ponto='haste', cor='#b88a5a', nome_cor='caramelo', fios=2, geom=tails, ordem=4,
             dica='Duas curvas soltas saindo da amarração.'),
        dict(id='botoes_base', nome='Botões da base', categoria='flor', ponto='margarida', cor='#6f58a8', nome_cor='lilás escuro', fios=3, geom=buds_dark, ordem=5,
             dica='Pontinhos pétala inclinados para cima, em pares, da base da espiga para o alto.'),
        dict(id='botoes_ponta', nome='Botões das pontas', categoria='flor', ponto='margarida', cor='#a48bd0', nome_cor='lilás claro', fios=3, geom=buds_light, ordem=6,
             dica='Termine cada espiga com o tom mais claro: dá luz às pontas.'),
    ]
    return dict(id='p1', titulo='Jardim de lavandas', nivel='Fácil', tempo='3 a 4 h (estimativa)', tecido='#efe6d2', tecido_nome='algodão cru',
                tema='Sete espigas de lavanda amarradas com juta', elementos=E)

# ---------------------------------------------------------------- 2. Ramo de margaridas
def margaridas():
    flowers = [((-15, -24), 13.5, 15), ((15, -12), 11.5, 14), ((-4, 9), 9.5, 13)]
    petals, cores, centers_dark = [], [], []
    for (c, R, n) in flowers:
        rot = (c[0] * 3) % 30
        for k in range(n):
            ang = rot + k * 360 / n + (k % 2) * 3; pp, b, t = petal(c, ang, R * 0.28, R * (0.97 if k % 2 else 0.9), R * 0.27)
            petals.append({'poly': pp, 'angulo': ang + 90})
        rr = R * 0.27
        cores += knots_in(c, rr * 0.6, 1.45); centers_dark += [p for p in knots_in(c, rr, 1.45, 0.9) if math.dist(p, c) > rr * 0.6]
    gather = (2, 50)
    stems = [bez((-15, -24 + 4), (-17, 0), (-6, 30), gather, 40), bez((15, -12 + 3.5), (14, 10), (6, 30), gather, 40), bez((-4, 9 + 3), (-3, 25), (0, 38), gather, 30),
             bez((24, 16), (20, 22), (10, 34), (4, 46), 30)]
    bud = [((24, 16), (25.5, 11.5)), ((24, 16), (22.3, 11.8)), ((24, 16), (27.5, 13.2))]
    leaves = [leaf((-8, 30), (-27, 22), 7.5, -2.5), leaf((5, 34), (25, 30), 7, 2.5), leaf((-14, 15), (-31, 8), 6.5, -2), leaf((9, 22), (22, 4), 6, 2)]
    E = [
        dict(id='caules', nome='Caules', categoria='caule', ponto='haste', cor='#55753f', nome_cor='verde-musgo', fios=2, geom=stems, ordem=1,
             dica='Caules primeiro, do botão de cada flor até o ponto onde o ramo se junta.'),
        dict(id='folhas', nome='Folhas', categoria='folha', ponto='espinha', cor='#6f9a52', nome_cor='verde-folha', fios=2,
             geom=[{'poly': l, 'base': b, 'ponta': t} for l, (b, t) in zip(leaves, [((-8, 30), (-27, 22)), ((5, 34), (25, 30)), ((-14, 15), (-31, 8)), ((9, 22), (22, 4))])], ordem=2,
             dica='Espinha de peixe: comece pela ponta da folha, alternando os lados e cruzando um pouco a nervura.'),
        dict(id='petalas', nome='Pétalas', categoria='flor', ponto='cheio', cor='#fbf9f2', nome_cor='branco', fios=2, geom=petals, ordem=3,
             dica='Cada pétala em ponto cheio, com os pontos atravessando a pétala. Borde pétalas alternadas para manter a roda equilibrada.'),
        dict(id='botao', nome='Botão fechado', categoria='flor', ponto='margarida', cor='#fbf9f2', nome_cor='branco', fios=3, geom=bud, ordem=4,
             dica='Três pontinhos pétala saindo do mesmo furo.'),
        dict(id='miolo_borda', nome='Miolo (borda)', categoria='miolo', ponto='no_frances', cor='#c98d1d', nome_cor='mostarda', fios=3, geom=centers_dark, ordem=5, params={'diametro_mm': 1.9},
             dica='Nós franceses de duas voltas, primeiro na borda do miolo.'),
        dict(id='miolo_centro', nome='Miolo (centro)', categoria='miolo', ponto='no_frances', cor='#e8b93a', nome_cor='amarelo-gema', fios=3, geom=cores, ordem=6, params={'diametro_mm': 1.9},
             dica='Feche o centro com o amarelo mais claro: o miolo fica arredondado.'),
    ]
    return dict(id='p2', titulo='Ramo de margaridas', nivel='Intermediário', tempo='5 a 7 h (estimativa)', tecido='#efe6d2', tecido_nome='algodão cru',
                tema='Três margaridas e um botão em um ramo amarrado', elementos=E)

# ---------------------------------------------------------------- 3. Mar e surf para iniciantes
def surf():
    waves_dark, waves_mid, waves_light, foam, curl = [], [], [], [], []
    for k, (y, amp, ln) in enumerate([(14, 3.2, 1.0), (24, 2.8, 1.0), (34, 2.6, 1.0), (44, 2.0, 0.9)]):
        xs = np.linspace(-58 * ln, 58 * ln, 90); pts = [(x, y + amp * math.sin(x / 7.5 + k * 1.3)) for x in xs]
        pts = [p for p in pts if p[0] ** 2 + p[1] ** 2 < 57 ** 2]
        (waves_dark if k in (1, 3) else waves_mid if k == 2 else waves_light).append(pts)
    # onda que quebra (crista enrolada) à esquerda
    curl.append([(-40 + 13 * math.cos(a) * (1 - a / 12), 6 + 9 * math.sin(a) * (1 - a / 12)) for a in np.linspace(math.pi * 1.05, math.pi * 3.0, 40)])
    curl.append(bez((-53, 14), (-45, 2), (-28, -3), (-18, 8), 30))
    foam += [bez((-24, 10), (-18, 7), (-10, 8), (-4, 11), 20), bez((6, 20), (12, 18), (18, 18), (24, 21), 20)]
    foam_dots = [(-16, 4.5), (-13, 2.5), (-10, 4.2), (-20, 3.0), (-7, 6.3), (-12, 6.8)]
    board = leaf((-2, 6), (26, -4), 7.2, 0.6, 30, 0.55)
    stripe = bez((0.5, 5.2), (8, 2.6), (16, 0.3), (23.5, -2.9), 20)
    sun = circle((22, -30), 9, 60) + [circle((22, -30), 9, 60)[0]]
    rays = []
    for k in range(10):
        a = k * 36 * math.pi / 180; rays.append([(22 + math.cos(a) * 12.5, -30 + math.sin(a) * 12.5), (22 + math.cos(a) * 17.5, -30 + math.sin(a) * 17.5)])
    birds = [bez((-30, -32), (-27.5, -35), (-25.5, -35), (-24, -32.5), 12) + bez((-24, -32.5), (-22.5, -35), (-20.5, -35), (-18, -32), 12)[1:],
             bez((-18, -42), (-16.3, -44), (-15, -44), (-14, -42.3), 10) + bez((-14, -42.3), (-13, -44), (-11.7, -44), (-10, -42), 10)[1:]]
    E = [
        dict(id='ondas_claras', nome='Ondas claras', categoria='detalhe', ponto='haste', cor='#8cc4dc', nome_cor='azul-céu', fios=3, geom=waves_light, ordem=1,
             dica='Linhas de onda em ponto haste, da esquerda para a direita.'),
        dict(id='ondas_medias', nome='Ondas médias', categoria='detalhe', ponto='haste', cor='#4f93c4', nome_cor='azul-mar', fios=3, geom=waves_mid, ordem=2, dica='Mesmo ponto, um tom mais escuro.'),
        dict(id='ondas_fundas', nome='Ondas fundas', categoria='detalhe', ponto='corrente', cor='#2c5f8d', nome_cor='azul-profundo', fios=2, geom=waves_dark, ordem=3,
             dica='Ponto corrente nas ondas mais escuras: dá peso ao mar.'),
        dict(id='crista', nome='Crista da onda', categoria='detalhe', ponto='haste', cor='#2c5f8d', nome_cor='azul-profundo', fios=2, geom=curl, ordem=4, dica='Pontos bem curtos na curva fechada.'),
        dict(id='prancha', nome='Prancha', categoria='detalhe', ponto='cheio', cor='#e0715c', nome_cor='coral', fios=2, geom=[{'poly': board, 'angulo': math.degrees(math.atan2(-10, 28)) + 90}], ordem=5,
             dica='Ponto cheio atravessando a prancha, sempre na mesma inclinação.'),
        dict(id='listra', nome='Listra da prancha', categoria='detalhe', ponto='atras', cor='#fbf9f2', nome_cor='branco', fios=2, geom=[stripe], ordem=6, dica='Uma linha de ponto atrás por cima do cheio.'),
        dict(id='espuma', nome='Espuma', categoria='detalhe', ponto='paralelo', cor='#fbf9f2', nome_cor='branco', fios=3, geom=foam, ordem=7, dica='Ponto paralelo, deixando espaços: parece espuma.'),
        dict(id='respingos', nome='Respingos', categoria='detalhe', ponto='no_frances', cor='#fbf9f2', nome_cor='branco', fios=3, geom=foam_dots, ordem=8, dica='Nós franceses soltos perto da crista.'),
        dict(id='sol', nome='Sol', categoria='detalhe', ponto='corrente', cor='#e9b23a', nome_cor='amarelo-sol', fios=3, geom=[sun], ordem=9, dica='Um círculo em ponto corrente.'),
        dict(id='raios', nome='Raios', categoria='detalhe', ponto='atras', cor='#e9b23a', nome_cor='amarelo-sol', fios=2, geom=rays, ordem=10, dica='Dois pontos atrás em cada raio.'),
        dict(id='gaivotas', nome='Gaivotas', categoria='detalhe', ponto='atras', cor='#4b4b52', nome_cor='grafite', fios=1, geom=birds, ordem=11, dica='Pontos atrás bem pequenos, com 1 fio.'),
    ]
    return dict(id='p3', titulo='Mar e surf para iniciantes', nivel='Fácil', tempo='2 a 3 h (estimativa)', tecido='#f3efe6', tecido_nome='algodão cru claro',
                tema='Onda, prancha, sol e gaivotas só com pontos de iniciante', elementos=E)

PILOTOS = [lavandas, margaridas, surf]


def escala(comp, k, dy=0.0):
    """Amplia a composição em torno do centro (e desloca na vertical) para ocupar melhor o bastidor."""
    def T(p): return (p[0] * k, p[1] * k + dy)
    for e in comp['elementos']:
        G = []
        for g in e['geom']:
            if isinstance(g, dict):
                h = dict(g); h['poly'] = [T(p) for p in g['poly']]
                for kk in ('base', 'ponta', 'origem'):
                    if kk in h: h[kk] = T(h[kk])
                G.append(h)
            elif isinstance(g, tuple) and len(g) == 2 and isinstance(g[0], tuple): G.append((T(g[0]), T(g[1])))
            elif isinstance(g, tuple): G.append(T(g))
            else: G.append([T(p) for p in g])
        e['geom'] = G
        if e['ponto'] == 'margarida': e.setdefault('params', {})['largura_mm'] = round(1.6 * k, 2)
    return comp
_lav, _mar, _surf = lavandas, margaridas, surf
def lavandas():
    c = escala(_lav(), 1.2, 7.0)
    for e in c['elementos']:
        if e['ponto'] == 'margarida': e['params'].update(cheia=True, largura_mm=2.1)
    return c
def margaridas(): return escala(_mar(), 1.25, 2.0)
def surf(): return escala(_surf(), 1.08, 0.0)
PILOTOS = [lavandas, margaridas, surf]
