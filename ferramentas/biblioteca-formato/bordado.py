"""'Como pode ficar' da Coleção Botânica com o motor de pontos.
Regiões do mapa de cores → ponto cheio (largas: longo e curto); traço do risco → ponto atrás em marrom.
Uso: python3 bordado.py PASTA_OUT3 SAIDA [ids]"""
import sys, os, glob, math, time
sys.path.insert(0, '/home/claude/motor')
import numpy as np, cv2
from PIL import Image
from skimage.morphology import skeletonize
from shapely.geometry import Polygon
from motor import Tela, st_atras, st_haste, st_no_frances
from livro import preencher

PX = 1200
def mm(x, y): return ((x / PX * 1000 - 500) * 0.15, (y / PX * 1000 - 500) * 0.15)

def caminhos(sk):
    H, W = sk.shape; on = set(zip(*np.nonzero(sk)))
    nb = lambda p: [(p[0] + dy, p[1] + dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if (dy or dx) and (p[0] + dy, p[1] + dx) in on]
    deg = {p: len(nb(p)) for p in on}; usados = set(); out = []
    def andar(a, b):
        path = [a, b]; usados.add(frozenset((a, b)))
        while True:
            cur = path[-1]
            if deg[cur] != 2: break
            nx = [q for q in nb(cur) if frozenset((cur, q)) not in usados]
            if not nx: break
            usados.add(frozenset((cur, nx[0]))); path.append(nx[0])
        return path
    for p in on:
        if deg[p] != 2:
            for q in nb(p):
                if frozenset((p, q)) not in usados: out.append(andar(p, q))
    for p in on:                                   # ciclos
        for q in nb(p):
            if frozenset((p, q)) not in usados: out.append(andar(p, q))
    return out

def bordar(dirp, i, saida):
    cor = np.asarray(Image.open(f'{dirp}/{i}-cores.png').convert('RGB'))
    lin = np.asarray(Image.open(f'{dirp}/{i}-risco.png').convert('L')) < 140
    yy, xx = np.mgrid[:PX, :PX]; aro = np.hypot(xx - PX / 2, yy - PX / 2) > PX * 0.475
    lin = lin & ~aro
    T = Tela(150, 9.0, '#efe6d2')
    q = cor.reshape(-1, 3).astype(np.int64); chave = q[:, 0].astype(int) * 65536 + q[:, 1] * 256 + q[:, 2]
    cores_u, cont = np.unique(chave, return_counts=True)
    regs = []
    for c, n in zip(cores_u, cont):
        rgb = (c >> 16, (c >> 8) & 255, c & 255)
        if rgb in ((255, 255, 255), (52, 44, 40)) or n < 120: continue
        m = (chave == c).reshape(PX, PX).astype(np.uint8)
        m = cv2.dilate(m, np.ones((5, 5), np.uint8))         # encosta no traço: sem fresta de tecido
        cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        for ct in cs:
            if cv2.contourArea(ct) < 150: continue
            pts = [mm(float(p[0][0]), float(p[0][1])) for p in ct]
            poly = Polygon(pts).buffer(0).simplify(0.2).buffer(-0.1)
            for g in getattr(poly, 'geoms', [poly]):
                if g.area > 0.4: regs.append((g.area, g, '#%02x%02x%02x' % rgb))
    for _, g, h in sorted(regs, key=lambda r: -r[0]): preencher(T, g, h, 'Ponto cheio', [], 'flor')
    sk = skeletonize(lin)
    for p in caminhos(sk):
        pts = [mm(x, y) for y, x in p]
        L = sum(math.dist(a, b) for a, b in zip(pts[:-1], pts[1:]))
        if L < 0.5: continue
        if L < 1.6: st_no_frances(T, pts[len(pts) // 2], '#4a3a30', fios=1, voltas=1, diametro_mm=0.9); continue
        st_haste(T, pts[::3] + [pts[-1]], '#4a3a30', fios=2, comprimento_mm=2.2)
    T.save(saida, hoop=True, size=1000)

if __name__ == '__main__':
    d, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True)
    ids = sys.argv[3:] or sorted(os.path.basename(f)[:6] for f in glob.glob(f'{d}/cb-*-cores.png'))
    for i in ids:
        t0 = time.time(); bordar(d, i, f'{out}/{i}-s.jpg'); print(i, round(time.time() - t0, 1), flush=True)
