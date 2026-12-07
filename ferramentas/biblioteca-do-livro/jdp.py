"""Jardim dos Pontos (mostruário de 11 pontos): risco em imagem → versão colorida e simulação de como fica pronto.
Cada pétala recebe uma cor; o contorno das pétalas fica em marrom; o círculo de fora é a guia do bastidor (não se borda)."""
import numpy as np, cv2, math
from PIL import Image, ImageDraw
from scipy import ndimage

COR = {'verde-folha': '#6f9a52', 'amarelo-manteiga': '#e2b94f', 'verde-musgo': '#66773c', 'rosa-antigo': '#c4878d', 'grafite': '#4b4b52',
       'marrom': '#7b5135', 'azul-céu': '#6fa2cc', 'lilás': '#9d7fc0', 'terracota': '#c26f4d', 'vermelho': '#b8353a'}
PETALAS = [  # (componente, ponto, cor) em sentido horário a partir do alto
    (3, 'Ponto atrás', 'grafite'), (4, 'Ponto margarida', 'rosa-antigo'), (12, 'Ponto haste', 'verde-musgo'), (58, 'Nó francês', 'amarelo-manteiga'),
    (97, 'Ponto paralelo', 'azul-céu'), (127, 'Ponto pirulito', 'verde-folha'), (129, 'Ponto cheio', 'lilás'), (126, 'Ponto corrente', 'terracota'),
    (95, 'Ponto tassel', 'rosa-antigo'), (55, 'Ponto rosa', 'vermelho'), (13, 'Ponto folha', 'verde-folha')]
CENTRO = (45, 'rosa-antigo'); CONTORNO = 'marrom'
def rgb(h): h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32)

a = np.array(Image.open('img-000.png').convert('L')).astype(np.float32); H, W = a.shape
ink = a < 150
n, lab = cv2.connectedComponents((~ink).astype(np.uint8), connectivity=4)
# regiões pequenas (miolo das figurinhas) passam a fazer parte da pétala em volta
areas = np.bincount(lab.ravel()); big = areas >= 20000
for i in np.nonzero(~big)[0]:
    if i == 0: continue
    m = lab == i
    if not m.any(): continue
    ring = ndimage.binary_dilation(m, iterations=8) & ~m
    vals = lab[ring & ~ink]; vals = vals[big[vals]]
    if len(vals): lab[m] = np.bincount(vals).argmax()
_, (iy, ix) = ndimage.distance_transform_edt(ink, return_indices=True)
near = lab[iy, ix]  # região mais próxima de cada pixel de tinta
# acha as pétalas pela posição (ângulo em volta do centro), não pelo número do componente
st = [(i, (lab == i).sum()) for i in range(1, n)]
cy0, cx0 = 614, 602
cands = []
for i, area in st:
    if area < 20000: continue
    ys, xs = np.nonzero(lab == i); my, mxx = ys.mean(), xs.mean(); r = math.hypot(mxx - cx0, my - cy0)
    if r < 60 and area < 200000: center = i
    elif 250 < r < 470 and area < 120000: cands.append((math.atan2(my - cy0, mxx - cx0), i))
cands.sort(key=lambda t: (t[0] + math.pi / 2 + 0.35) % (2 * math.pi))  # começa no alto à esquerda, sentido horário
assert len(cands) == 11, len(cands)
PETALAS = [(i, nome, cor) for (_, i), (_, nome, cor) in zip(cands, PETALAS)]
CENTRO = (center, CENTRO[1])
col_of = {c: rgb(COR[k]) for c, _, k in PETALAS}; col_of[CENTRO[0]] = rgb(COR[CENTRO[1]])
inside = set(col_of)
# contorno: tinta que encosta em duas regiões diferentes
mx = ndimage.maximum_filter(np.where(~ink, lab, 0), size=9); mn = ndimage.minimum_filter(np.where(~ink, lab, 10 ** 6), size=9)
edge = ink & (mx != mn)
color = np.zeros((H, W, 3), np.float32); kind = np.zeros((H, W), np.uint8)  # 0 nada, 1 fio, 2 guia do bastidor
for c, cc in col_of.items():
    m = ink & (near == c) & ~edge; color[m] = cc; kind[m] = 1
m = edge & (np.isin(near, list(inside)) | np.isin(mx, list(inside))); color[m] = rgb(COR[CONTORNO]); kind[m] = 1
kind[ink & (kind == 0)] = 2

def colored():
    out = np.full((H, W, 3), (251, 247, 240), np.float32)
    out[kind == 1] = color[kind == 1]; out[kind == 2] = (200, 192, 182)
    Image.fromarray(out.astype(np.uint8)).resize((900, 900), Image.LANCZOS).save('jardim-dos-pontos-cor.png')

def simulate():
    rng = np.random.default_rng(5)
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    weave = (np.sin(x / 1.4 * math.pi) + np.sin(y / 1.4 * math.pi)) * .25 + .5
    fab = np.array([239, 231, 214], np.float32)[None, None] + (weave[..., None] - .5) * 9 + cv2.GaussianBlur(rng.normal(0, 1, (H, W)).astype(np.float32), (0, 0), 3)[..., None] * 5
    th = (kind == 1)
    thick = ndimage.binary_dilation(th, iterations=1)
    dist = ndimage.distance_transform_edt(thick).astype(np.float32); dist = np.clip(dist / 2.6, 0, 1)
    colg = ndimage.grey_dilation(color, size=(3, 3, 1))
    sh = cv2.GaussianBlur(np.roll(np.roll(thick.astype(np.float32), 2, 0), 2, 1), (0, 0), 1.6)
    out = fab * (1 - 0.35 * sh[..., None])
    shade = (0.66 + 0.42 * np.sqrt(dist)) * (0.93 + 0.07 * np.sin((x + y) / 2.2))
    out[thick] = (colg * shade[..., None])[thick]
    # bastidor de madeira
    S = W; cx, cy = W / 2, H / 2; d = np.hypot(x - cx, y - cy); Rin = min(W, H) / 2 - 2
    canvas = np.zeros((S + 120, S + 120, 3), np.float32) + np.array([247, 242, 234], np.float32)
    o = 60; yy, xx = np.mgrid[0:S + 120, 0:S + 120].astype(np.float32); D = np.hypot(xx - (S + 120) / 2, yy - (S + 120) / 2)
    sub = canvas[o:o + H, o:o + W]; msk = d <= Rin; sub[msk] = out[msk]
    ring = (D > Rin) & (D < Rin + 26); ang = np.arctan2(yy - (S + 120) / 2, xx - (S + 120) / 2)
    grain = (np.sin((D + np.sin(ang * 3) * 5) / 2.2) * .35 + .65) * .5 + .5
    canvas[ring] = (np.array([196, 160, 118], np.float32)[None, None] * (0.86 + 0.14 * grain[..., None]) * (0.82 + 0.25 * np.cos(((D - Rin) / 26 - .5) * math.pi))[..., None])[ring]
    im = Image.fromarray(np.clip(canvas, 0, 255).astype(np.uint8)); dr = ImageDraw.Draw(im); c0 = (S + 120) / 2
    dr.rounded_rectangle([c0 - 30, 8, c0 + 30, 44], 8, fill=(176, 148, 96))
    im.resize((900, 900), Image.LANCZOS).save('jardim-dos-pontos-sim.jpg', quality=86)

colored(); simulate(); print('ok')
