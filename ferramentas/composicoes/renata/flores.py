"""Seção Flores: ilustração plana (da Renata) → risco de traço fino, PDF A4 1:1, card em bastidor.
Uso: python3 flores.py SRC OUT [nomes]"""
import sys, os, glob, json
sys.path.insert(0, '/home/claude/cb/tools')
import numpy as np, cv2
from PIL import Image
from scipy import ndimage as ndi
from skimage.morphology import skeletonize
import botanica as B
from cartao import montar, de_branco

def rotulos(rgb):
    a = rgb.astype(np.float32)
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB).astype(np.float32)
    fundo = (a.min(2) > 238) & (np.ptp(a, 2) < 14)
    px = lab[~fundo].reshape(-1, 3)
    crit = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 30, 0.5)
    _, lb, cen = cv2.kmeans(px, 10, None, crit, 3, cv2.KMEANS_PP_CENTERS)
    # junta centros parecidos
    k = len(cen); par = list(range(k))
    def f(x):
        while par[x] != x: x = par[x]
        return x
    for i in range(k):
        for j in range(i + 1, k):
            if np.linalg.norm(cen[i] - cen[j]) < float(os.environ.get('JUNTA','12')): par[f(j)] = f(i)
    lb = np.array([f(x) for x in lb.ravel()])
    L = np.full(rgb.shape[:2], -1, np.int32); L[~fundo] = lb
    # pequenos grupos (antisserrilhado) viram vizinhos
    cnt = np.bincount(lb, minlength=k); peq = cnt < 0.004 * len(lb)
    for c in np.nonzero(peq)[0]: L[L == c] = -2
    L = cv2.medianBlur((L + 3).astype(np.uint8), int(os.environ.get('MED','5'))).astype(np.int32) - 3
    sem = L == -2
    if sem.any():
        _, (iy, ix) = ndi.distance_transform_edt(sem, return_indices=True); L[sem] = L[iy[sem], ix[sem]]
    # regiões conexas minúsculas somem
    out = L.copy()
    for c in np.unique(L):
        n, cc = cv2.connectedComponents((L == c).astype(np.uint8))
        for q in range(1, n):
            m = cc == q
            if m.sum() < int(os.environ.get('MINA','120')): out[m] = -9
    sem = out == -9
    if sem.any():
        _, (iy, ix) = ndi.distance_transform_edt(sem, return_indices=True); out[sem] = out[iy[sem], ix[sem]]
    return out

def traco(rgb, larg_px=3.4):
    L = rotulos(rgb); H, W = L.shape
    S = 2; Lb = cv2.resize(L.astype(np.float32), (W * S, H * S), interpolation=cv2.INTER_NEAREST).astype(np.int32)
    Lb = cv2.medianBlur((Lb + 3).astype(np.uint8), 5).astype(np.int32)
    fg = Lb >= 3
    R = int(os.environ.get('FINO', '0'))
    if R:   # partes finas (letras, ramos, galhinhos) viram uma linha só, pelo meio
        grosso = cv2.morphologyEx(fg.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * R * S + 1, 2 * R * S + 1))) > 0
        grosso = cv2.morphologyEx(grosso.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0
        Lg = np.where(grosso, Lb, 0)
        borda = np.zeros_like(Lb, bool)
        borda[:-1] |= Lg[:-1] != Lg[1:]; borda[:, :-1] |= Lg[:, :-1] != Lg[:, 1:]
        fino_m = fg & ~cv2.dilate(grosso.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
        fino_m = cv2.morphologyEx(fino_m.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)) > 0
        centro = skeletonize(fino_m)
        sk = skeletonize(cv2.dilate(borda.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0) | centro
    else:
        borda = np.zeros_like(Lb, bool)
        borda[:-1] |= Lb[:-1] != Lb[1:]; borda[:, :-1] |= Lb[:, :-1] != Lb[:, 1:]
        sk = skeletonize(cv2.dilate(borda.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0)
    ys, xs = np.nonzero(L >= 0); x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    w, h = x1 - x0, y1 - y0; cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    k = min(0.80 * 960 / max(w, h), 0.92 * 960 / np.hypot(w, h)) / S       # unidades por px grande
    rad = (larg_px / 1.2) / k / 2
    fino = ndi.distance_transform_edt(~sk) <= rad
    fino = cv2.GaussianBlur(fino.astype(np.float32), (0, 0), 0.8) > 0.5
    d = B.trace(~fino)
    T = (k, 500 - cx * S * k, 500 - cy * S * k)
    return d, T

if __name__ == '__main__':
    SRC, OUT = sys.argv[1:3]; os.makedirs(OUT, exist_ok=True)
    tit = json.load(open('fichas.json')) if os.path.exists('fichas.json') else {}
    nomes = sys.argv[3:] or sorted(os.path.basename(f)[:-4] for f in glob.glob(f'{SRC}/*.png'))
    for n in nomes:
        rgb = np.asarray(Image.open(f'{SRC}/{n}.png').convert('RGB'))
        d, T = traco(rgb); sv = B.svg(d, T)
        B.png(sv, f'{OUT}/{n}-risco.png')
        B.molde((tit.get(n) or {}).get('titulo', n.title()), 'Composições · Jardim de Pontos', sv, f'{OUT}/{n}.pdf')
        Image.fromarray(montar(de_branco(Image.open(f'{SRC}/{n}.png')))).save(f'{OUT}/{n}-b.jpg', quality=88)
        print(n, flush=True)
