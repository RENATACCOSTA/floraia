"""Prévia realista (luz, relevo e sombra dos fios sobre linho) a partir dos dados de simula_bordado.simular(..., dados=True).
Continua sendo simulação digital: o app mostra o aviso."""
import math, numpy as np, cv2
S = 1200
LUZ = np.array([-0.45, -0.55, 0.70], np.float32); LUZ /= np.linalg.norm(LUZ)

def linho(rng):
    y, x = np.mgrid[:S, :S].astype(np.float32)
    lin = rng.normal(0, 1, S).astype(np.float32); col = rng.normal(0, 1, S).astype(np.float32)
    lin = cv2.GaussianBlur(lin[:, None], (1, 0), 0.8).ravel() if False else lin
    tr = 0.5 + 0.5 * np.sin(x * math.pi / 2.1); ur = 0.5 + 0.5 * np.sin(y * math.pi / 2.1)
    trama = 0.94 + 0.035 * tr * (1 + 0.6 * col[None, :]) + 0.035 * ur * (1 + 0.6 * lin[:, None])
    slub = cv2.GaussianBlur(rng.normal(0, 1, (S, S)).astype(np.float32), (0, 0), 6) * 0.03
    base = np.array([236, 226, 205], np.float32)
    return base[None, None] * (trama + slub)[..., None]

def render(d, seed=3):
    rng = np.random.default_rng(seed); lab = d['lab']
    yy, xx = np.mgrid[:S, :S].astype(np.float32)
    H = np.zeros((S, S), np.float32); Cc = np.zeros((S, S, 3), np.float32); A = np.zeros((S, S), np.float32)
    for r in d['reg']:
        m = lab == r['i']
        if not m.any(): continue
        base = np.asarray(r['cor'], np.float32)
        if r['tipo'] == 'no':
            ys, xs = np.nonzero(m); n = max(1, len(xs) // 22)
            for _ in range(n):
                j = rng.integers(len(xs)); cx, cy = xs[j], ys[j]; rad = rng.uniform(3.6, 4.6)
                x0, x1, y0, y1 = int(cx - 6), int(cx + 7), int(cy - 6), int(cy + 7)
                sub = (slice(max(y0, 0), y1), slice(max(x0, 0), x1))
                dd = np.hypot(xx[sub] - cx, yy[sub] - cy); h = np.sqrt(np.clip(rad * rad - dd * dd, 0, None)) / rad * 3.2
                h += 0.5 * np.cos(np.arctan2(yy[sub] - cy, xx[sub] - cx) * 5) * (h > 0)
                sel = h > H[sub]; H[sub][sel] = h[sel]; Cc[sub][sel] = base * rng.uniform(.88, 1.06); A[sub][sel | (A[sub] > 0)] = 1
            continue
        th = r['th'] + math.pi / 2                           # pontos atravessam a forma (ponto cheio)
        u = xx * math.cos(th) + yy * math.sin(th); v = -xx * math.sin(th) + yy * math.cos(th)
        per = 4.6; k = np.floor(u / per); fr = u / per - k
        jit = (np.sin(k * 12.9898 + 78.233) * 43758.5453) % 1.0
        perfil = np.sin(np.clip(fr, 0, 1) * math.pi) ** 0.6
        fio = 0.5 + 0.5 * np.cos((v * 0.35 + u * 1.9) * math.pi / 1.2)     # fiozinhos de cada meada
        dist = cv2.distanceTransform(m.astype(np.uint8), cv2.DIST_L2, 5); mx = dist.max() + 1e-6
        acolch = np.sqrt(np.clip(dist / mx, 0, 1)) * 2.2
        h = acolch + perfil * 1.1 + fio * 0.18
        vv = v[m]; t = (vv - vv.min()) / (np.ptp(vv) + 1e-6)
        tom = (0.84 + 0.26 * t)[:, None]
        cor = np.clip(base[None] * tom * (0.93 + 0.12 * jit[m])[:, None], 0, 255)
        H[m] = h[m]; Cc[m] = cor; A[m] = 1
    # contornos em ponto haste: cordão torcido e arredondado
    lm = np.zeros((S, S), np.uint8); lm[d['ly'], d['lx']] = 1
    lm = cv2.dilate(lm, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (4, 4)))
    src = np.ones((S, S), np.uint8); src[d['ly'], d['lx']] = 0
    _, idx = cv2.distanceTransformWithLabels(src, cv2.DIST_L2, 3, labelType=cv2.DIST_LABEL_PIXEL)
    tab = np.zeros((idx.max() + 1, 3), np.float32); tab[idx[d['ly'], d['lx']]] = d['cores']
    lc = tab[idx]
    dl = cv2.distanceTransform(lm, cv2.DIST_L2, 3)
    tor = 0.5 + 0.5 * np.cos((xx + yy) * math.pi / 3.2)
    hl = np.sqrt(np.clip(dl / 3.0, 0, 1)) * 2.4 + tor * 0.6
    sel = lm > 0
    H[sel] = np.maximum(H[sel], hl[sel] + 0.4); Cc[sel] = lc[sel]; A[sel] = 1
    # luz
    Hs = cv2.GaussianBlur(H, (0, 0), 0.7)
    gx = cv2.Sobel(Hs, cv2.CV_32F, 1, 0, ksize=3); gy = cv2.Sobel(Hs, cv2.CV_32F, 0, 1, ksize=3)
    n = np.dstack([-gx, -gy, np.full_like(gx, 4.0)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    lam = np.clip((n * LUZ).sum(2), 0, 1)
    rz = 2 * lam * n[..., 2] - LUZ[2]; spec = np.clip(rz, 0, 1) ** 24
    fio = Cc * (0.45 + 0.70 * lam)[..., None] + (spec * 45)[..., None]
    # tecido + sombra dos fios
    tec = linho(rng)
    sh = cv2.GaussianBlur(np.roll(np.roll(A, 4, 0), 3, 1), (0, 0), 3.2)
    tec = tec * (1 - 0.32 * sh)[..., None]
    a = cv2.GaussianBlur(A, (0, 0), 0.6)[..., None]
    out = tec * (1 - a) + fio * a
    return out.clip(0, 255)

def bastidor(img1200, N=1000, seed=5):
    """Põe o tecido bordado num bastidor de madeira, na proporção real: o círculo-guia fica dentro do aro."""
    rng = np.random.default_rng(seed)
    c = N / 2; Rin = N * 0.445; ring = N * 0.032
    y, x = np.mgrid[:N, :N].astype(np.float32); d = np.hypot(x - c, y - c); ang = np.arctan2(y - c, x - c)
    bg = np.zeros((N, N, 3), np.float32) + np.array([243, 236, 226], np.float32)
    bg += cv2.GaussianBlur(rng.normal(0, 1, (N, N)).astype(np.float32), (0, 0), 2)[..., None] * 1.5
    # sombra do bastidor no fundo
    sd = np.clip(1 - np.abs(d - (Rin + ring * 0.5) - N * 0.012) / (N * 0.05), 0, 1)
    bg *= (1 - 0.18 * sd * (d > Rin))[..., None]
    k = (Rin * 1.035) / 600.0                              # 600 px do risco = raio do tecido visível
    M = np.float32([[k, 0, c - 600 * k], [0, k, c - 600 * k]])
    tec = cv2.warpAffine(img1200.astype(np.float32), M, (N, N), flags=cv2.INTER_AREA, borderValue=(236, 226, 205))
    dentro = d <= Rin
    out = bg.copy(); out[dentro] = tec[dentro]
    vin = np.clip((d - Rin * 0.80) / (Rin * 0.20), 0, 1) * dentro
    out *= (1 - 0.14 * vin)[..., None]                    # o tecido afunda junto ao aro
    rr = (d - Rin) / ring; band = (rr >= 0) & (rr <= 1)
    veio = 0.5 + 0.5 * np.sin(rr * 9 + np.sin(ang * 3) * 2.5 + np.sin(ang * 11) * 0.8)
    madeira = np.array([214, 178, 124], np.float32)[None, None] * (0.80 + 0.12 * veio + 0.22 * np.cos((rr - 0.35) * math.pi))[..., None]
    out[band] = madeira[band]
    o = out.clip(0, 255).astype(np.uint8)
    top = int(c - Rin - ring)
    for (w, hh, col) in [(0.034, 0.048, (190, 160, 104)), (0.05, 0.016, (168, 138, 84))]:
        pass
    cv2.rectangle(o, (int(c - N * .028), top - int(N * .04)), (int(c + N * .028), top + 3), (176, 150, 102), -1)
    cv2.rectangle(o, (int(c - N * .028), top - int(N * .04)), (int(c - N * .012), top + 3), (205, 182, 136), -1)
    cv2.circle(o, (int(c), top - int(N * .028)), int(N * .012), (150, 128, 86), -1, cv2.LINE_AA)
    cv2.circle(o, (int(c - N * .004), top - int(N * .032)), int(N * .004), (230, 214, 172), -1, cv2.LINE_AA)
    return o
