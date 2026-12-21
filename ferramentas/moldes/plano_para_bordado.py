"""Ilustração plana (cores chapadas) -> prévia realista de bordado, no mesmo padrão das demais (linho, relevo, bastidor)."""
import sys, math, numpy as np, cv2
sys.path.insert(0, '/home/claude/cb/tools')
import bordado_real as R
from PIL import Image
S = 1200

def conteudo(img):
    a = np.asarray(img.convert('RGB')).astype(np.uint8); H, W = a.shape[:2]
    hsv = cv2.cvtColor(a, cv2.COLOR_RGB2HSV)
    # fundo = cor mais comum na borda interna (creme)
    amostra = np.concatenate([a[H//2, :W//6], a[H//2, -W//6:], a[:H//8, W//2], a[-H//8:, W//2]]).reshape(-1, 3).astype(np.float32)
    fundo = np.median(amostra, 0)
    dif = np.abs(a.astype(np.float32) - fundo).sum(2)
    m = (dif > 45).astype(np.uint8)
    yy, xx = np.mgrid[:H, :W]; m[np.hypot(xx - W/2, yy - H/2) > min(H, W) * 0.44] = 0   # fora do aro
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    keep = np.zeros_like(m)
    for i in range(1, n):
        x, y, w, h, ar = st[i]
        if ar < 30: continue
        if max(w, h) > min(H, W) * 0.6 and ar / (w * h) < 0.06: continue          # anel do círculo-guia
        keep[lab == i] = 1
    return a, keep, fundo

def converter(img, k=7, seed=3):
    a, m, fundo = conteudo(img)
    ys, xs = np.nonzero(m); x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2; esc = 920 / max(x1 - x0, y1 - y0, 1)
    esc = min(esc, 1080 / math.hypot(x1 - x0, y1 - y0) * 1.25)
    M = np.float32([[esc, 0, 600 - cx * esc], [0, esc, 600 - cy * esc]])
    A = cv2.warpAffine(a, M, (S, S), flags=cv2.INTER_AREA, borderValue=tuple(int(v) for v in fundo))
    Mm = cv2.warpAffine(m * 255, M, (S, S), flags=cv2.INTER_LINEAR) > 127
    lab_c = cv2.cvtColor(A, cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)
    px = lab_c[Mm.ravel()]
    k = min(k, max(2, len(px) // 400))
    _, lbl, cen = cv2.kmeans(px, k, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 30, 1), 3, cv2.KMEANS_PP_CENTERS)
    q = np.full(S * S, -1, np.int32); q[Mm.ravel()] = lbl.ravel(); q = q.reshape(S, S)
    q = cv2.medianBlur(cv2.medianBlur((q + 1).astype(np.uint8), 9), 7).astype(np.int32) - 1
    cores = cv2.cvtColor(cen.reshape(1, -1, 3).astype(np.uint8), cv2.COLOR_LAB2RGB).reshape(-1, 3).astype(np.float32)
    lab = np.zeros((S, S), np.int32); reg = []; nid = 1
    for c in range(k):
        mc = (q == c).astype(np.uint8)
        n, l, st, _ = cv2.connectedComponentsWithStats(mc, connectivity=8)
        for i in range(1, n):
            if st[i, 4] < 120: continue
            sel = l == i; lab[sel] = nid
            mu = cv2.moments(sel.astype(np.uint8), True); th = 0.5 * math.atan2(2 * mu['mu11'], mu['mu20'] - mu['mu02'])
            reg.append(dict(i=nid, cor=cores[c], th=th, tipo='cheio', a=int(st[i, 4]))); nid += 1
    vaz = (lab == 0) & cv2.erode(Mm.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    if vaz.any():
        _, idx = cv2.distanceTransformWithLabels((lab == 0).astype(np.uint8), cv2.DIST_L2, 3, labelType=cv2.DIST_LABEL_PIXEL)
        ys0, xs0 = np.nonzero(lab > 0); tabl = np.zeros(idx.max() + 1, np.int32); tabl[idx[ys0, xs0]] = lab[ys0, xs0]
        lab[vaz] = tabl[idx[vaz]]
    # contornos: fronteira entre regiões e com o tecido, na cor escurecida da região
    er = cv2.erode((lab > 0).astype(np.uint8), np.ones((3, 3), np.uint8))
    borda = np.zeros((S, S), bool)
    tabc = np.zeros((nid, 3), np.float32)
    for r in reg: tabc[r['i']] = r['cor']
    for dy, dx in ((0, 1), (1, 0)):
        sh = np.roll(np.roll(lab, dy, 0), dx, 1)
        dc = np.abs(tabc[sh] - tabc[lab]).sum(2)
        borda |= (sh != lab) & (lab > 0) & (sh > 0) & (dc > 70)
    borda |= (lab > 0) & (er == 0)
    ly, lx = np.nonzero(borda)
    tab = np.zeros((nid, 3), np.float32)
    for r in reg: tab[r['i']] = r['cor']
    lc = tab[lab[ly, lx]] * 0.62
    return dict(lab=lab, reg=reg, ly=ly, lx=lx, cores=lc)

def gerar(src, seed=3):
    d = converter(Image.open(src))
    return R.bastidor(R.render(d, seed))

def foto_no_bastidor(src):
    """Foto de bastidor (simulação fotográfica): recorta o tecido de dentro do aro e põe no bastidor padrão."""
    a = np.asarray(Image.open(src).convert('RGB')); H, W = a.shape[:2]; g = cv2.cvtColor(a, cv2.COLOR_RGB2GRAY)
    best = None
    for p2 in (60, 45, 35, 25):
        cs = cv2.HoughCircles(cv2.medianBlur(g, 7), cv2.HOUGH_GRADIENT, 1.2, min(H, W), param1=90, param2=p2,
                              minRadius=int(min(H, W) * .25), maxRadius=int(min(H, W) * .52))
        if cs is not None: best = cs[0][0]; break
    if best is None: return None
    cx, cy, r = best
    # anda para dentro até sair da madeira (tom mais saturado/escuro que o tecido)
    hsv = cv2.cvtColor(a, cv2.COLOR_RGB2HSV).astype(np.float32)
    rin = r * 0.90
    for f in np.linspace(0.98, 0.80, 40):
        t = np.linspace(0, 2 * np.pi, 120); xs = np.clip(cx + r * f * np.cos(t), 0, W - 1).astype(int); ys = np.clip(cy + r * f * np.sin(t), 0, H - 1).astype(int)
        sat = np.median(hsv[ys, xs, 1])
        if sat < 60: rin = r * (f - 0.02); break
    k = 580 / (rin * 0.95)
    M = np.float32([[k, 0, 600 - cx * k], [0, k, 600 - cy * k]])
    img = cv2.warpAffine(a, M, (S, S), flags=cv2.INTER_AREA, borderValue=(236, 226, 205)).astype(np.float32)
    return R.bastidor(img)
