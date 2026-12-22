"""Ilustração plana (cores chapadas) -> prévia realista de bordado, no mesmo padrão das demais (linho, relevo, bastidor)."""
import sys, math, numpy as np, cv2
sys.path.insert(0, '/home/claude/cb/tools')
import bordado_real as R
from PIL import Image
S = 1200

def conteudo(img, aro=True):
    a = np.asarray(img.convert('RGB')).astype(np.uint8); H, W = a.shape[:2]
    hsv = cv2.cvtColor(a, cv2.COLOR_RGB2HSV)
    # fundo = cor mais comum na borda interna (creme)
    amostra = np.concatenate([a[H//2, :W//6], a[H//2, -W//6:], a[:H//8, W//2], a[-H//8:, W//2]]).reshape(-1, 3).astype(np.float32)
    fundo = np.median(amostra, 0)
    dif = np.abs(a.astype(np.float32) - fundo).sum(2)
    m = (dif > 45).astype(np.uint8)
    yy, xx = np.mgrid[:H, :W]
    if aro: m[np.hypot(xx - W/2, yy - H/2) > min(H, W) * 0.44] = 0   # fora do aro (só quando a ilustração tem círculo-guia)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    keep = np.zeros_like(m)
    for i in range(1, n):
        x, y, w, h, ar = st[i]
        if ar < 30: continue
        if max(w, h) > min(H, W) * 0.6 and ar / (w * h) < 0.06: continue          # anel do círculo-guia
        keep[lab == i] = 1
    return a, keep, fundo

def converter(img, k=7, seed=3, aro=True):
    a, m, fundo = conteudo(img, aro)
    ys, xs = np.nonzero(m); x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    # cabe inteiro no tecido visível do aro (raio ~580 de 1200): círculo mínimo que envolve o desenho -> raio 515
    pts = np.column_stack([xs, ys]).astype(np.float32)
    (cx, cy), rr = cv2.minEnclosingCircle(pts)
    esc = min(515 / max(rr, 1), 920 / max(x1 - x0, y1 - y0, 1))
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

def gerar(src, seed=3, aro=True):
    d = converter(Image.open(src), aro=aro)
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
    # raio interno do aro: em cada raio a partir do centro, primeiro pixel de madeira (tom quente e saturado)
    hsv = cv2.cvtColor(a, cv2.COLOR_RGB2HSV)
    madeira = (hsv[..., 0] >= 6) & (hsv[..., 0] <= 30) & (hsv[..., 1] > 70) & (hsv[..., 2] > 110)
    madeira = cv2.morphologyEx(madeira.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0
    ds = []
    for t in np.linspace(0, 2 * np.pi, 240, endpoint=False):
        for rr in np.arange(r * 0.75, r * 1.25, 1.0):
            x = int(cx + rr * np.cos(t)); y = int(cy + rr * np.sin(t))
            if not (0 <= x < W and 0 <= y < H): break
            if madeira[y, x] and madeira[min(H-1, y+1), x]:
                ds.append(rr); break
    rin = float(np.percentile(ds, 60)) if len(ds) > 40 else r * 0.92
    k = 584 / rin
    M = np.float32([[k, 0, 600 - cx * k], [0, k, 600 - cy * k]])
    img = cv2.warpAffine(a, M, (S, S), flags=cv2.INTER_AREA, borderValue=(236, 226, 205)).astype(np.float32)
    return R.bastidor(img)

def foto_cartao(src, N=480):
    """Cartão a partir da foto de bastidor: a foto inteira (nada cortado), com o fundo claro de fora do aro trocado pelo creme dos cartões."""
    im = Image.open(src).convert('RGB'); w, h = im.size; s = min(w, h)
    im = im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s)).resize((N, N), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32); hsv = cv2.cvtColor(a.astype(np.uint8), cv2.COLOR_RGB2HSV)
    y, x = np.mgrid[:N, :N]; d = np.hypot(x - N / 2, y - N / 2)
    claro = (hsv[..., 2] > 215) & (hsv[..., 1] < 40)
    n, lab = cv2.connectedComponents(claro.astype(np.uint8))
    canto = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    fora = np.isin(lab, list(canto)) & (d > N * 0.40)
    m = cv2.GaussianBlur(fora.astype(np.float32), (0, 0), 1.2)[..., None]
    bg = np.array([243, 236, 226], np.float32)
    return (a * (1 - m) + bg * m).clip(0, 255).astype(np.uint8)
