"""Formato B (o da Tulipa delicada do Ateliê Flora) para a Coleção Botânica:
risco de traço fino e uniforme, PDF A4 1:1, ilustração plana colorida ("Como pode ficar") e card em bastidor.
Uso: python3 formato_b.py SRC OUT3 SAIDA [ids]"""
import sys, os, glob
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np, cv2
from PIL import Image
from scipy import ndimage as ndi
from skimage.morphology import skeletonize
import botanica as B
from cartao import montar, de_branco

def vetor_fino(src_r, larg_px=3.4):
    g = np.asarray(Image.open(src_r).convert('L'), np.float32)
    cx, cy, R = B.fit_circle(g); h, w = g.shape; yy, xx = np.mgrid[:h, :w]
    g[np.hypot(xx - cx, yy - cy) > R - 3.6] = 255
    S = B.S; big = cv2.GaussianBlur(cv2.resize(g / 255, (w * S, h * S), interpolation=cv2.INTER_CUBIC), (0, 0), 0.6 * S)
    bw = big < 0.52
    sk = skeletonize(bw)
    k = 480 / (R * S)                                   # unidades do viewBox por px grande
    rad = (larg_px / 1.2) / k / 2                        # meia largura em px grandes (1000 un = 1200 px)
    fino = ndi.distance_transform_edt(~sk) <= rad
    fino |= bw & (ndi.distance_transform_edt(bw) <= rad) & ~ndi.binary_dilation(sk, iterations=int(rad * 3))  # pontinhos isolados
    fino = cv2.GaussianBlur(fino.astype(np.float32), (0, 0), 1.2) > 0.5
    d = B.trace(~fino)
    return d, (k, 500 - cx * S * k, 500 - cy * S * k)

def ilustracao(cores_png, risco_png, out_png):
    c = np.asarray(Image.open(cores_png).convert('RGB')).copy(); N = c.shape[0]
    lc = (np.abs(c.astype(int) - (52, 44, 40)).sum(2) < 6)
    _, (iy, ix) = ndi.distance_transform_edt(lc, return_indices=True)
    base = c[iy, ix]                                     # tira o contorno grosso: cada parte fica só cor
    fino = np.asarray(Image.open(risco_png).convert('L')) < 150
    yy, xx = np.mgrid[:N, :N]; r = np.hypot(xx - N / 2, yy - N / 2)
    fino &= r < N * 0.47                                 # sem o círculo do bastidor
    # regiões fechadas pelo traço fino: uma cor só (a mais frequente), borda limpa
    dentro = r < N * 0.47
    fech = cv2.dilate(fino.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    n, lab = cv2.connectedComponents(((~fech) & dentro).astype(np.uint8), connectivity=4)
    sz = np.bincount(lab.ravel()); fundo = int(np.argmax(np.r_[0, sz[1:]]))
    key = base[..., 0].astype(np.int64) * 65536 + base[..., 1].astype(np.int64) * 256 + base[..., 2]
    for k in range(1, n):
        if k == fundo: continue
        m = lab == k; v, cnt = np.unique(key[m], return_counts=True); top = v[np.argmax(cnt)]
        base[m] = (top >> 16, (top >> 8) & 255, top & 255)
    # no fundo (contornos abertos): tira franjas finas, fica só mancha grande
    mf = lab == fundo; col = ~(base > 245).all(2) & mf
    lim = cv2.morphologyEx(col.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))) > 0
    base[mf & ~lim] = 255
    # buracos claros dentro de manchas (reflexos da prancha): fecha
    cl = cv2.morphologyEx(lim.astype(np.uint8), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))) > 0
    buraco = cl & ~lim & mf
    _, (jy, jx) = ndi.distance_transform_edt(~lim, return_indices=True); base[buraco] = base[jy[buraco], jx[buraco]]
    branco = (base > 245).all(2)
    tinta = (base * 0.62).astype(np.uint8); tinta[branco] = (150, 128, 116)
    out = base.copy(); out[fino] = tinta[fino]
    out[r > N * 0.475] = 255
    Image.fromarray(out).save(out_png)

if __name__ == '__main__':
    SRC, O3, OUT = sys.argv[1:4]; os.makedirs(OUT, exist_ok=True)
    import json
    tit = {r['id']: r['titulo'] for r in json.load(open('/home/claude/live/biblioteca.json'))['riscos']}
    ids = sys.argv[4:] or sorted(os.path.basename(f)[:6] for f in glob.glob(f'{SRC}/cb-*-r.webp'))
    for i in ids:
        d, T = vetor_fino(f'{SRC}/{i}-r.webp'); sv = B.svg(d, T)
        B.png(sv, f'{OUT}/{i}-risco.png'); B.molde(tit[i], 'Coleção Botânica', sv, f'{OUT}/{i}.pdf')
        ilustracao(f'{O3}/{i}-cores.png', f'{OUT}/{i}-risco.png', f'{OUT}/{i}-s.png')
        Image.fromarray(montar(de_branco(Image.open(f'{OUT}/{i}-s.png')))).save(f'{OUT}/{i}-b.jpg', quality=88)
        print(i, flush=True)
