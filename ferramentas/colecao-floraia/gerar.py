"""Coleção FloraIA, nível Iniciante: riscos originais desenhados por geometria (viewBox 1000, área útil r=480).

Cada risco vira um JSON no formato do gerador (peças "regiao" fechadas e "linha" abertas, uma geometria para os
quatro modos) mais a ficha (nível, bastidor, paleta, pontos por parte e ordem de execução).
Uso: python3 gerar.py PASTA_SAIDA
"""
import json, math, os, random, re, sys
from shapely.geometry import Polygon

K = 0.5523  # constante do círculo em cúbicas
COR = {
    'branco': '#F6F1E6', 'amarelo': '#F2C14E', 'dourado': '#D9A23A', 'mel': '#C9822E', 'castanho': '#7A4B2A',
    'verde-folha': '#6F9A52', 'verde-musgo': '#4F7A3E', 'verde-claro': '#93B872', 'rosa': '#D9707F',
    'rosa-claro': '#EBA3AE', 'lilas': '#9B7BC2', 'azul': '#7FA7CF', 'terracota': '#C96A4A', 'cinza': '#5B5B66',
}
NOME_PONTO = {'atras': 'Ponto atrás', 'haste': 'Ponto haste', 'margarida': 'Pontinho pétala (margarida)',
              'no-frances': 'Nó francês', 'cheio': 'Ponto cheio', 'corrido': 'Ponto corrido',
              'espinha-de-peixe': 'Ponto espinha de peixe', 'longo-e-curto': 'Ponto cheio longo e curto', 'nenhum': 'Sem preenchimento'}


def n(v): return f'{v:.1f}'.replace('.0', '') if abs(v - round(v)) < 0.05 else f'{v:.1f}'


def pt(p): return f'{n(p[0])} {n(p[1])}'


def rot(p, c, a, sy=1.0):
    """Gira p em torno de c por a graus, com achatamento sy no eixo y local (flor inclinada)."""
    x, y = p[0] - c[0], (p[1] - c[1]) * sy
    ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
    return (c[0] + x * ca - y * sa, c[1] + x * sa + y * ca)


def circulo(c, r):
    x, y = c; k = r * K
    return (f'M{pt((x + r, y))} C{pt((x + r, y + k))} {pt((x + k, y + r))} {pt((x, y + r))} '
            f'C{pt((x - k, y + r))} {pt((x - r, y + k))} {pt((x - r, y))} '
            f'C{pt((x - r, y - k))} {pt((x - k, y - r))} {pt((x, y - r))} '
            f'C{pt((x + k, y - r))} {pt((x + r, y - k))} {pt((x + r, y))} Z')


def elipse(c, rx, ry, a=0):
    x, y = c; kx, ky = rx * K, ry * K
    P = lambda q: pt(rot((x + q[0], y + q[1]), c, a))
    return (f'M{P((rx, 0))} C{P((rx, ky))} {P((kx, ry))} {P((0, ry))} C{P((-kx, ry))} {P((-rx, ky))} {P((-rx, 0))} '
            f'C{P((-rx, -ky))} {P((-kx, -ry))} {P((0, -ry))} C{P((kx, -ry))} {P((rx, -ky))} {P((rx, 0))} Z')


def bez(p0, p1, p2, p3, t):
    u = 1 - t
    return (u**3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t**3 * p3[0],
            u**3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t**3 * p3[1])


def bez_tan(p0, p1, p2, p3, t):
    u = 1 - t
    dx = 3 * u * u * (p1[0] - p0[0]) + 6 * u * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0])
    dy = 3 * u * u * (p1[1] - p0[1]) + 6 * u * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1])
    return math.degrees(math.atan2(dy, dx))


def curva(*p): return f'M{pt(p[0])} C{pt(p[1])} {pt(p[2])} {pt(p[3])}'


def folha(base, ang, L, W, curva_=0.0, assim=0.0, ponta=0.9):
    """Folha com nervura curva: lados diferentes (assim), dobra da nervura (curva_), ponta mais ou menos fina."""
    loc = lambda x, y: rot((base[0] + x, base[1] + y), base, ang)
    b = curva_ * L
    wl, wr = W * (1 + assim), W * (1 - assim)
    tip = loc(L, b * 0.6)
    d = (f'M{pt(base)} C{pt(loc(L * 0.18, -wl * 0.9 + b * 0.1))} {pt(loc(L * (0.62 + 0.1 * ponta), -wl * 0.95 + b * 0.5))} {pt(tip)} '
         f'C{pt(loc(L * (0.62 + 0.1 * ponta), wr * 0.95 + b * 0.5))} {pt(loc(L * 0.18, wr * 0.9 + b * 0.1))} {pt(base)} Z')
    nerv = f'M{pt(loc(L * 0.08, b * 0.01))} Q{pt(loc(L * 0.5, b * 0.45))} {pt(loc(L * 0.86, b * 0.55))}'
    return d, nerv


def petala(c, ang, r0, r1, w, ponta=False, sy=1.0, tilt=0.0):
    d = r1 - r0
    if ponta:
        loc = [(r0, -w * 0.35), (r0 + d * 0.35, -w), (r1 - d * 0.28, -w * 0.62), (r1, 0), (r1 - d * 0.28, w * 0.62), (r0 + d * 0.35, w), (r0, w * 0.35)]
    else:
        loc = [(r0, -w * 0.3), (r0 + d * 0.3, -w * 1.05), (r1 + d * 0.02, -w * 0.95), (r1 + d * 0.04, 0), (r1 + d * 0.02, w * 0.95), (r0 + d * 0.3, w * 1.05), (r0, w * 0.3)]
    q = [rot(rot((c[0] + x, c[1] + y), c, ang), c, tilt, sy) for x, y in loc]
    return f'M{pt(q[0])} C{pt(q[1])} {pt(q[2])} {pt(q[3])} C{pt(q[4])} {pt(q[5])} {pt(q[6])} Z'


def coracao(c, s):
    x, y = c
    return (f'M{pt((x, y + s * 0.85))} C{pt((x - s * 0.15, y + s * 0.65))} {pt((x - s, y + s * 0.25))} {pt((x - s * 0.95, y - s * 0.25))} '
            f'C{pt((x - s * 0.9, y - s * 0.85))} {pt((x - s * 0.15, y - s * 0.85))} {pt((x, y - s * 0.35))} '
            f'C{pt((x + s * 0.15, y - s * 0.85))} {pt((x + s * 0.9, y - s * 0.85))} {pt((x + s * 0.95, y - s * 0.25))} '
            f'C{pt((x + s, y + s * 0.25))} {pt((x + s * 0.15, y + s * 0.65))} {pt((x, y + s * 0.85))} Z')


class Risco:
    def __init__(s, codigo, titulo, nota, seed):
        s.codigo, s.titulo, s.nota = codigo, titulo, nota; s.pecas = []; s.rng = random.Random(seed); s.ordem = []
    def j(s, a=0.06): return 1 + s.rng.uniform(-a, a)
    def add(s, id_, nome, tipo, d, cor, cheio, contorno, risco=None):
        if tipo == 'regiao' and cheio == 'cheio':
            nums = [float(v) for v in re.findall(r'-?\d+\.?\d*', d)]
            poly = Polygon(list(zip(nums[0::2], nums[1::2]))).buffer(0)
            c = list(poly.minimum_rotated_rectangle.exterior.coords)
            larg_mm = min(math.dist(c[0], c[1]), math.dist(c[1], c[2])) * 0.9 * 0.15
            if larg_mm > 8: cheio = 'espinha-de-peixe' if 'folha' in id_ else 'longo-e-curto'
        p = {'id': id_, 'nome': nome, 'tipo': tipo, 'd': d, 'cor': COR[cor], 'corNome': cor, 'cheio': cheio, 'contorno': contorno}
        if risco is not None: p['risco'] = risco
        s.pecas.append(p)

    # ---- motivos reutilizáveis, sempre com variação própria
    def margarida(s, pre, nome, c, n_, r0, r1, w, cor='branco', miolo='amarelo', tilt=0, sy=1.0, ponto='atras', cheio='cheio', nos=True):
        w = min(w, 1.02 * math.pi * (r0 * 0.9 + 0.3 * (r1 - r0 * 0.9)) / n_ / 1.1)   # pétalas lado a lado, quase sem sobrepor
        a0 = s.rng.uniform(0, 360 / n_)
        for i in range(n_):
            a = a0 + i * 360 / n_ + s.rng.uniform(-4, 4)
            s.add(f'{pre}-petala-{i + 1}', f'{nome}: pétala {i + 1}', 'regiao', petala(c, a, r0 * 0.9, r1 * s.j(0.07), w * s.j(0.1), sy=sy, tilt=tilt), cor, cheio, ponto)
        mr = r0 * 1.02
        s.add(f'{pre}-miolo', f'{nome}: miolo', 'regiao', elipse(c, mr, mr * sy, tilt), miolo, 'no-frances' if nos else 'cheio', 'atras')

    def girassol(s, pre, nome, c, n_, r0, r1, w, miolo_r):
        w = min(w, 0.92 * math.pi * (r0 + 0.35 * (r1 - r0)) / n_ / 1.06)
        a0 = s.rng.uniform(0, 360 / n_)
        for i in range(n_):
            a = a0 + i * 360 / n_ + s.rng.uniform(-3, 3)
            s.add(f'{pre}-petala-{i + 1}', f'{nome}: pétala {i + 1}', 'regiao', petala(c, a, r0, r1 * s.j(0.06), w * s.j(0.08), ponta=True), 'dourado', 'cheio', 'atras')
        s.add(f'{pre}-miolo', f'{nome}: miolo', 'regiao', circulo(c, miolo_r), 'castanho', 'no-frances', 'atras')

    def flor5(s, pre, nome, c, r, cor='rosa', miolo='amarelo', n_=5, ponto='atras'):
        a0 = s.rng.uniform(0, 72)
        for i in range(n_):
            a = a0 + i * 360 / n_ + s.rng.uniform(-5, 5)
            s.add(f'{pre}-petala-{i + 1}', f'{nome}: pétala {i + 1}', 'regiao', petala(c, a, r * 0.22, r * s.j(0.06), r * 0.5 * s.j(0.08)), cor, 'cheio', ponto)
        s.add(f'{pre}-miolo', f'{nome}: miolo', 'regiao', circulo(c, r * 0.27), miolo, 'no-frances', 'atras')

    def tulipa(s, pre, nome, c, h, cor='rosa'):
        x, y = c; w = h * 0.42
        s.add(f'{pre}-lateral-esq', f'{nome}: pétala da esquerda', 'regiao',
              f'M{pt((x - w * 0.15, y + h * 0.45))} C{pt((x - w * 1.25, y + h * 0.35))} {pt((x - w * 1.2, y - h * 0.25))} {pt((x - w * 0.95, y - h * 0.5))} '
              f'C{pt((x - w * 0.55, y - h * 0.2))} {pt((x - w * 0.3, y))} {pt((x - w * 0.15, y + h * 0.1))} Z', cor, 'cheio', 'atras')
        s.add(f'{pre}-lateral-dir', f'{nome}: pétala da direita', 'regiao',
              f'M{pt((x + w * 0.15, y + h * 0.45))} C{pt((x + w * 1.2, y + h * 0.32))} {pt((x + w * 1.15, y - h * 0.2))} {pt((x + w * 0.9, y - h * 0.45))} '
              f'C{pt((x + w * 0.5, y - h * 0.18))} {pt((x + w * 0.3, y))} {pt((x + w * 0.15, y + h * 0.1))} Z', cor, 'cheio', 'atras')
        s.add(f'{pre}-central', f'{nome}: pétala do meio', 'regiao',
              f'M{pt((x, y - h * 0.62))} C{pt((x + w * 0.75, y - h * 0.35))} {pt((x + w * 0.85, y + h * 0.3))} {pt((x, y + h * 0.48))} '
              f'C{pt((x - w * 0.85, y + h * 0.3))} {pt((x - w * 0.75, y - h * 0.35))} {pt((x, y - h * 0.62))} Z', cor, 'cheio', 'atras')

    def folha_em(s, id_, nome, base, ang, L, W, cor='verde-folha', nervura=True, cheio='cheio', ponto='atras'):
        d, v = folha(base, ang, L * s.j(0.05), W * s.j(0.08), curva_=s.rng.uniform(-0.12, 0.12), assim=s.rng.uniform(-0.15, 0.15), ponta=s.rng.uniform(0.6, 1.0))
        s.add(id_, nome, 'regiao', d, cor, cheio, ponto)
        if nervura: s.add(id_ + '-nervura', nome + ': nervura', 'linha', v, 'verde-musgo', 'atras', 'atras')

    def ramo(s, pre, nome, p, folhas, cor='verde-musgo', fcor='verde-folha', L=110, W=34, ponta=True, nervura=False, lados=None):
        """Ramo curvo (cúbica p) com folhas em t, alternando lados; folha na ponta se pedido."""
        s.add(f'{pre}-ramo', f'{nome}: ramo', 'linha', curva(*p), cor, 'haste', 'haste')
        for i, t in enumerate(folhas):
            q = bez(*p, t); tg = bez_tan(*p, t); lado = (lados[i] if lados else (1 if i % 2 == 0 else -1))
            ang = tg + lado * s.rng.uniform(38, 58)
            esc = 1 - 0.35 * t
            s.folha_em(f'{pre}-folha-{i + 1}', f'{nome}: folha {i + 1}', q, ang, L * esc, W * esc, cor=fcor, nervura=nervura)
        if ponta:
            q = p[3]; tg = bez_tan(*p, 1.0)
            s.folha_em(f'{pre}-folha-ponta', f'{nome}: folha da ponta', q, tg + s.rng.uniform(-8, 8), L * 0.7, W * 0.7, cor=fcor, nervura=nervura)

    def json(s, extra):
        paleta = []
        for p in s.pecas:
            if p['corNome'] not in [c['nome'] for c in paleta]: paleta.append({'nome': p['corNome'], 'hex': p['cor']})
        partes = {}
        for p in s.pecas:
            base = p['nome'].split(':')[0]
            k = (base, p['corNome'], p['contorno'], p['cheio'] if p['tipo'] == 'regiao' else '')
            partes.setdefault(k, 0); partes[k] += 1
        ficha = [{'parte': b, 'cor': c, 'contorno': NOME_PONTO[ct], 'preenchimentoOpcional': (NOME_PONTO[ch] if ch else '')} for (b, c, ct, ch) in partes]
        return {'codigo': s.codigo, 'titulo': s.titulo, 'nivel': 'Iniciante', 'viewBox': [0, 0, 1000, 1000], 'diametroCm': 15,
                'areaUtil': {'raio': 480}, 'nota': s.nota, 'ficha': ficha, 'ordem': s.ordem, 'paleta': paleta,
                'pecas': [{k: v for k, v in p.items() if k != 'corNome'} for p in s.pecas], **extra}


# ------------------------------------------------------------------ os 10 riscos
def ini01():
    r = Risco('INI-01', 'Margarida', 'Flor levemente inclinada, pétalas arredondadas, miolo amplo e duas folhas em alturas diferentes.', 101)
    r.add('caule', 'Caule', 'linha', curva((512, 430), (545, 580), (440, 720), (478, 880)), 'verde-musgo', 'haste', 'haste')
    r.folha_em('folha-esq', 'Folha da esquerda', bez((512, 430), (545, 580), (440, 720), (478, 880), 0.56), 198, 205, 62)
    r.folha_em('folha-dir', 'Folha da direita', bez((512, 430), (545, 580), (440, 720), (478, 880), 0.78), -28, 175, 52)
    r.margarida('flor', 'Margarida', (520, 320), 9, 70, 185, 40, tilt=-12, sy=0.9)
    r.ordem = ['Caule (haste)', 'Folhas e nervuras (atrás)', 'Pétalas (atrás)', 'Miolo (atrás; nós franceses opcionais)']
    return r


def ini02():
    r = Risco('INI-02', 'Girassol', 'Uma camada de pétalas pontudas, miolo grande e duas folhas.', 202)
    r.add('caule', 'Caule', 'linha', curva((500, 470), (492, 620), (515, 760), (498, 885)), 'verde-musgo', 'haste', 'haste')
    r.folha_em('folha-esq', 'Folha da esquerda', (496, 700), 196, 225, 78)
    r.folha_em('folha-dir', 'Folha da direita', (503, 775), -22, 205, 70)
    r.girassol('flor', 'Girassol', (500, 350), 14, 98, 238, 40, 104)
    r.ordem = ['Caule (haste)', 'Folhas (atrás)', 'Pétalas em contorno dourado (atrás)', 'Contorno do miolo; nós castanhos opcionais']
    return r


def ini03():
    r = Risco('INI-03', 'Raminho', 'Cinco folhas abertas ao longo de um ramo curvo, com ângulos variados.', 303)
    p = ((415, 880), (375, 655), (585, 430), (600, 175))
    r.ramo('r', 'Raminho', p, [0.26, 0.43, 0.6, 0.77], L=185, W=58, nervura=True, lados=[-1, 1, -1, 1])
    r.ordem = ['Ramo (haste)', 'Folhas, de baixo para cima (atrás)', 'Nervuras (atrás)']
    return r


def ini04():
    r = Risco('INI-04', 'Regador floral', 'Regador arredondado com bico, alça e coração; três flores simples saindo da abertura.', 404)
    for i, (a, b) in enumerate([((490, 520), (488, 300)), ((470, 520), (378, 360)), ((515, 520), (618, 350))]):
        mx = (a[0] + b[0]) / 2
        r.add(f'haste-{i + 1}', f'Haste {i + 1}', 'linha', curva(a, (a[0], a[1] - 80), (b[0] + (mx - b[0]) * 0.3, b[1] + 70), b), 'verde-musgo', 'haste', 'haste')
    r.folha_em('folha-1', 'Folha da haste esquerda', (440, 455), 205, 95, 30, nervura=False)
    r.folha_em('folha-2', 'Folha da haste direita', (560, 440), -30, 90, 28, nervura=False)
    r.margarida('flor-c', 'Flor do meio', (488, 262), 8, 34, 92, 24, cor='branco', miolo='amarelo')
    r.flor5('flor-e', 'Flor da esquerda', (372, 335), 62, cor='rosa')
    r.flor5('flor-d', 'Flor da direita', (622, 322), 58, cor='lilas', n_=6)
    r.add('bico', 'Bico', 'regiao', 'M338 650 L195 488 L214 470 L344 600 Z', 'azul', 'nenhum', 'atras')
    r.add('crivo', 'Crivo do bico', 'regiao', 'M168 470 C178 440 205 420 232 428 L216 503 C190 505 170 492 168 470 Z', 'azul', 'nenhum', 'atras')
    r.add('alca', 'Alça', 'regiao', 'M650 575 C770 545 800 735 666 772 L662 738 C750 712 742 600 652 612 Z', 'azul', 'nenhum', 'atras')
    r.add('corpo', 'Corpo do regador', 'regiao', 'M335 535 L650 535 C672 615 684 710 672 795 Q668 822 642 822 L362 822 Q336 822 332 795 C320 710 316 615 335 535 Z', 'azul', 'nenhum', 'atras')
    r.add('borda', 'Borda da abertura', 'regiao', 'M322 512 Q322 500 336 500 L652 500 Q666 500 666 512 L666 524 Q666 538 652 538 L336 538 Q322 538 322 524 Z', 'azul', 'nenhum', 'atras')
    r.add('coracao', 'Coração', 'regiao', coracao((500, 682), 62), 'rosa', 'cheio', 'atras')
    r.ordem = ['Hastes e folhas (haste)', 'Flores (atrás; miolos com nós opcionais)', 'Contorno do regador: corpo, borda, bico e alça (atrás)', 'Coração (atrás ou cheio)']
    return r


def ini05():
    r = Risco('INI-05', 'Coroa aberta', 'Arco baixo com um girassol, duas margaridas e poucas folhas; centro e alto livres.', 505)
    pe = ((470, 790), (300, 760), (205, 620), (215, 400))
    pd = ((535, 790), (700, 765), (805, 630), (790, 405))
    r.ramo('re', 'Ramo esquerdo', pe, [0.35, 0.62, 0.84], L=128, W=40, lados=[1, -1, 1])
    r.ramo('rd', 'Ramo direito', pd, [0.3, 0.55, 0.8], L=124, W=38, lados=[-1, 1, -1])
    r.margarida('m1', 'Margarida da esquerda', (290, 650), 8, 30, 96, 24, tilt=10, sy=0.95)
    r.margarida('m2', 'Margarida da direita', (712, 640), 8, 29, 92, 24, tilt=-14, sy=0.93)
    r.girassol('g', 'Girassol', (502, 735), 12, 60, 152, 26, 62)
    r.ordem = ['Ramos (haste)', 'Folhas (atrás)', 'Margaridas (atrás)', 'Girassol (atrás; poucos nós no miolo)']
    return r


def ini06():
    r = Risco('INI-06', 'Jardim de quatro hastes', 'Margarida, tulipa, ramo folhoso e haste com botões, em alturas variadas.', 606)
    # 1. haste com botões (umbela)
    r.add('h1', 'Haste com botões: haste', 'linha', curva((250, 880), (262, 720), (228, 560), (240, 430)), 'verde-musgo', 'haste', 'haste')
    for i, a in enumerate([-150, -118, -90, -62, -32]):
        L = 88 * r.j(0.15); e = (240 + L * math.cos(math.radians(a)), 430 + L * math.sin(math.radians(a)))
        r.add(f'h1-pedicelo-{i + 1}', f'Haste com botões: cabinho {i + 1}', 'linha', f'M240 430 Q{pt(((240 + e[0]) / 2 + 4, (430 + e[1]) / 2 - 6))} {pt(e)}', 'verde-musgo', 'atras', 'atras')
        r.add(f'h1-botao-{i + 1}', f'Haste com botões: botão {i + 1}', 'regiao', circulo(e, 19 * r.j(0.12)), 'lilas', 'no-frances', 'atras')
    # 2. margarida
    p2 = ((415, 880), (402, 720), (432, 520), (418, 380))
    r.add('h2', 'Margarida: caule', 'linha', curva(*p2), 'verde-musgo', 'haste', 'haste')
    r.folha_em('h2-folha-1', 'Margarida: folha 1', bez(*p2, 0.35), 205, 125, 40, nervura=False)
    r.folha_em('h2-folha-2', 'Margarida: folha 2', bez(*p2, 0.58), -25, 110, 34, nervura=False)
    r.margarida('h2-flor', 'Margarida', (418, 300), 9, 34, 108, 26, tilt=8, sy=0.92)
    # 3. tulipa
    p3 = ((585, 880), (598, 780), (570, 680), (585, 590))
    r.add('h3', 'Tulipa: caule', 'linha', curva(*p3), 'verde-musgo', 'haste', 'haste')
    r.folha_em('h3-folha', 'Tulipa: folha', bez(*p3, 0.45), -62, 140, 38, nervura=False)
    r.tulipa('h3-flor', 'Tulipa', (585, 530), 140)
    # 4. ramo folhoso
    p4 = ((755, 880), (742, 700), (790, 520), (760, 330))
    r.ramo('h4', 'Ramo folhoso', p4, [0.2, 0.34, 0.48, 0.62, 0.76], L=100, W=31)
    r.ordem = ['Caules e ramo (haste)', 'Folhas (atrás)', 'Flores e botões (atrás; botões com nó francês opcional)']
    return r


def ini07():
    r = Risco('INI-07', 'Mini buquê', 'Três flores simples, poucas folhas e um laço de duas alças.', 707)
    hastes = [((488, 640), (450, 520), (390, 430), (380, 345)), ((500, 640), (502, 520), (496, 380), (500, 300)),
              ((512, 640), (560, 520), (620, 430), (630, 350))]
    for i, p in enumerate(hastes): r.add(f'haste-{i + 1}', f'Haste {i + 1}', 'linha', curva(*p), 'verde-musgo', 'haste', 'haste')
    for i, p in enumerate([((485, 660), (470, 740), (455, 800), (440, 870)), ((500, 660), (500, 760), (503, 820), (505, 878)), ((515, 660), (532, 740), (548, 800), (566, 868))]):
        r.add(f'base-{i + 1}', f'Hastes abaixo do laço {i + 1}', 'linha', curva(*p), 'verde-musgo', 'haste', 'haste')
    r.folha_em('folha-1', 'Folha da esquerda', bez(*hastes[0], 0.4), 200, 92, 30, nervura=False)
    r.folha_em('folha-2', 'Folha da direita', bez(*hastes[2], 0.35), -15, 98, 30, nervura=False)
    r.flor5('flor-e', 'Flor da esquerda', (372, 305), 88, cor='rosa')
    r.tulipa('tulipa', 'Tulipa', (500, 245), 125, cor='rosa-claro')
    r.margarida('flor-d', 'Margarida', (636, 305), 9, 30, 92, 22, tilt=-10, sy=0.94)
    r.add('laco-esq', 'Laço: alça esquerda', 'regiao', 'M496 646 C440 600 372 596 368 640 C364 684 440 680 496 650 Z', 'lilas', 'cheio', 'atras')
    r.add('laco-dir', 'Laço: alça direita', 'regiao', 'M504 646 C556 594 636 598 638 642 C640 690 556 682 504 652 Z', 'lilas', 'cheio', 'atras')
    r.add('fita-esq', 'Laço: ponta esquerda', 'regiao', 'M494 656 C470 700 446 738 420 760 L440 772 C462 744 488 708 502 660 Z', 'lilas', 'cheio', 'atras')
    r.add('fita-dir', 'Laço: ponta direita', 'regiao', 'M506 656 C530 704 560 736 588 752 L572 768 C544 742 516 708 498 660 Z', 'lilas', 'cheio', 'atras')
    r.add('no-laco', 'Laço: nó', 'regiao', elipse((500, 649), 17, 14), 'lilas', 'cheio', 'atras')
    r.ordem = ['Hastes (haste)', 'Folhas (atrás)', 'Flores (atrás)', 'Laço por último, por cima das hastes (atrás ou cheio)']
    return r


def ini08():
    r = Risco('INI-08', 'Olhos e coroa floral', 'Dois olhos fechados com poucos cílios; acima, três flores espaçadas e dois raminhos.', 808)
    r.ramo('re', 'Raminho da esquerda', ((228, 440), (192, 462), (160, 478), (120, 480)), [0.45], L=70, W=22, lados=[1])
    r.ramo('rd', 'Raminho da direita', ((772, 436), (810, 455), (842, 470), (880, 470)), [0.5], L=68, W=21, lados=[-1])
    r.flor5('f1', 'Flor da esquerda', (300, 395), 86, cor='rosa-claro', ponto='margarida')
    r.margarida('f2', 'Flor do meio', (500, 330), 8, 34, 108, 28, cor='rosa', ponto='margarida', cheio='margarida')
    r.flor5('f3', 'Flor da direita', (700, 392), 84, cor='rosa-claro', ponto='margarida')
    for lado, x0 in (('esq', 250), ('dir', 560)):
        x1 = x0 + 190
        r.add(f'olho-{lado}', f'Olho {lado}', 'linha', curva((x0, 640), (x0 + 50, 712), (x1 - 50, 712), (x1, 640)), 'cinza', 'atras', 'atras')
        for i in range(5):
            t = 0.18 + i * 0.16; q = bez((x0, 640), (x0 + 50, 712), (x1 - 50, 712), (x1, 640), t); a = bez_tan((x0, 640), (x0 + 50, 712), (x1 - 50, 712), (x1, 640), t) + 90
            L = 46 * r.j(0.12); e = (q[0] + L * math.cos(math.radians(a)), q[1] + L * math.sin(math.radians(a)))
            r.add(f'olho-{lado}-cilio-{i + 1}', f'Olho {lado}: cílio {i + 1}', 'linha', f'M{pt(q)} L{pt(e)}', 'cinza', 'atras', 'atras')
    r.ordem = ['Raminhos (haste) e folhas (atrás)', 'Flores (pontinho margarida nas pétalas)', 'Olhos e cílios (atrás)']
    return r


def ini09():
    r = Risco('INI-09', 'Moldura para nome', 'Dois ramos curvos em lados opostos, com folhas simples e o centro vazio para um nome.', 909)
    r.ramo('re', 'Ramo esquerdo', ((360, 840), (215, 760), (180, 500), (290, 250)), [0.15, 0.3, 0.45, 0.6, 0.75, 0.88], L=92, W=30)
    r.ramo('rd', 'Ramo direito', ((640, 845), (790, 750), (812, 510), (705, 258)), [0.12, 0.27, 0.42, 0.57, 0.72, 0.86], L=95, W=31, lados=[-1, 1, -1, 1, -1, 1])
    r.ordem = ['Ramos (haste)', 'Folhas (atrás)', 'Nome opcional no centro, como projeto separado']
    return r


def ini10():
    r = Risco('INI-10', 'Amostrário botânico', 'Três linhas de treino e três hastes pequenas, com espaço para praticar cada ponto.', 1010)
    r.add('linha-corrido', 'Linha de treino 1: ponto corrido', 'linha', 'M190 240 L810 240', 'castanho', 'corrido', 'corrido')
    r.add('linha-atras', 'Linha de treino 2: ponto atrás', 'linha', 'M175 340 L825 340', 'castanho', 'atras', 'atras')
    r.add('linha-haste', 'Linha de treino 3: ponto haste', 'linha', 'M170 445 C245 395 320 395 390 445 C460 495 540 495 610 445 C680 395 755 395 830 445', 'verde-musgo', 'haste', 'haste')
    r.ramo('h1', 'Haste 1', ((320, 860), (315, 740), (334, 640), (320, 545)), [0.3, 0.55], L=92, W=30, lados=[-1, 1])
    p2 = ((500, 860), (505, 740), (492, 640), (500, 545))
    r.add('h2-haste', 'Haste 2: haste', 'linha', curva(*p2), 'verde-musgo', 'haste', 'haste')
    for i, (t, lado) in enumerate([(0.35, -1), (0.55, 1), (0.75, -1)]):
        q = bez(*p2, t); a = bez_tan(*p2, t) + lado * 45
        r.add(f'h2-petala-{i + 1}', f'Haste 2: pétala margarida {i + 1}', 'regiao', petala(q, a, 4, 82, 18), 'verde-claro', 'margarida', 'margarida')
    r.add('h2-petala-ponta', 'Haste 2: pétala margarida da ponta', 'regiao', petala((500, 545), -90, 4, 76, 18), 'verde-claro', 'margarida', 'margarida')
    p3 = ((680, 860), (672, 740), (692, 640), (680, 545))
    r.add('h3-haste', 'Haste 3: haste', 'linha', curva(*p3), 'verde-musgo', 'haste', 'haste')
    for i, (t, lado) in enumerate([(0.3, 1), (0.5, -1), (0.7, 1), (0.95, 0)]):
        q = bez(*p3, t); a = bez_tan(*p3, t) + lado * 55; L = 44 if lado else 0
        e = (q[0] + L * math.cos(math.radians(a)), q[1] + L * math.sin(math.radians(a)))
        if lado: r.add(f'h3-cabo-{i + 1}', f'Haste 3: cabinho {i + 1}', 'linha', f'M{pt(q)} L{pt(e)}', 'verde-musgo', 'atras', 'atras')
        r.add(f'h3-botao-{i + 1}', f'Haste 3: botão {i + 1}', 'regiao', circulo(e, 20), 'rosa', 'no-frances', 'atras')
    r.ordem = ['Linhas de treino, de cima para baixo: corrido, atrás e haste', 'Hastes (haste)', 'Folhas (atrás), pétalas (margarida) e botões (nó francês)']
    return r


RISCOS = [ini01, ini02, ini03, ini04, ini05, ini06, ini07, ini08, ini09, ini10]

if __name__ == '__main__':
    out = sys.argv[1]; os.makedirs(out, exist_ok=True); idx = []
    for f in RISCOS:
        r = f(); d = r.json({})
        json.dump(d, open(f'{out}/{r.codigo}.json', 'w'), ensure_ascii=False)
        idx.append({'codigo': r.codigo, 'titulo': r.titulo, 'nivel': 'Iniciante', 'nota': r.nota, 'arquivo': f'{r.codigo}.json'})
        print(r.codigo, len(d['pecas']), 'peças')
    json.dump({'colecao': 'Coleção FloraIA', 'riscos': idx}, open(f'{out}/indice.json', 'w'), ensure_ascii=False)
