"""Card da biblioteca no formato da Coleção Botânica: bastidor de madeira clara sobre fundo creme.
Uso: python3 cartao.py ENTRADA SAIDA [foto]  (foto = a imagem já é um bastidor fotografado)"""
import sys, math, numpy as np, cv2
from PIL import Image
N = 480
def fundo():
    rng = np.random.default_rng(3); y, x = np.mgrid[:N, :N].astype(np.float32)
    bg = np.zeros((N, N, 3), np.float32) + np.array([243, 236, 226], np.float32)
    return bg + rng.normal(0, 1.2, (N, N, 1))
def tecido():
    rng = np.random.default_rng(5); y, x = np.mgrid[:N, :N].astype(np.float32); p = 2.6
    wv = (np.sin(x / p * math.pi) ** 2 + np.sin(y / p * math.pi) ** 2) * .5
    t = np.array([241, 233, 216], np.float32)[None, None] * (0.96 + 0.04 * wv[..., None])
    return t + cv2.GaussianBlur(rng.normal(0, 1, (N, N)).astype(np.float32), (0, 0), 1.5)[..., None] * 2.5
def montar(conteudo_rgb, mascara_fio=None):
    c = N / 2; R_in = N * 0.462; ring = N * 0.028
    y, x = np.mgrid[:N, :N].astype(np.float32); d = np.hypot(x - c, y - c)
    out = fundo(); inner = d <= R_in
    out[inner] = conteudo_rgb[inner]
    out *= (1 - 0.16 * np.clip(1 - (R_in - d) / (N * 0.02), 0, 1) * inner)[..., None]      # sombra do aro
    band = (d > R_in) & (d < R_in + ring); rr = (d - R_in) / ring
    wood = np.array([222, 190, 140], np.float32)[None, None] * (0.86 + 0.2 * np.cos((rr - .4) * math.pi))[..., None]
    out[band] = wood[band]
    sh = (d >= R_in + ring) & (d < R_in + ring + N * 0.012)
    out[sh] *= (0.9 + 0.1 * ((d[sh] - R_in - ring) / (N * 0.012)))[..., None]
    o = out.clip(0, 255).astype(np.uint8)
    top = int(c - R_in - ring)
    cv2.rectangle(o, (int(c - N * .03), top - int(N * .035)), (int(c + N * .03), top + 2), (196, 164, 104), -1)
    cv2.rectangle(o, (int(c - N * .045), top - int(N * .022)), (int(c + N * .045), top - int(N * .010)), (170, 138, 80), -1)
    return o
def de_branco(img):
    """Ilustração em fundo branco: multiplica sobre o tecido, encaixada em 84% do diâmetro."""
    a = np.asarray(img.convert('RGB')).astype(np.float32)
    g8 = cv2.cvtColor(a.astype(np.uint8), cv2.COLOR_RGB2GRAY); H, W = g8.shape
    cs = cv2.HoughCircles(cv2.medianBlur(g8, 5), cv2.HOUGH_GRADIENT, 1.2, W, param1=80, param2=60, minRadius=int(W * .4), maxRadius=int(W * .52))
    if cs is not None:
        cx, cy, r = cs[0][0]; t = np.linspace(0, 2 * np.pi, 360)
        px = np.clip((cx + r * np.cos(t)).astype(int), 0, W - 1); py = np.clip((cy + r * np.sin(t)).astype(int), 0, H - 1)
        dark = np.mean([g8[max(0, y - 8):y + 9, max(0, x - 8):x + 9].min() < 120 for x, y in zip(px, py)])
        if dark > 0.85:                                      # o desenho traz o próprio círculo: o aro de madeira o substitui
            yy, xx = np.mgrid[:H, :W]; a[np.hypot(xx - cx, yy - cy) > r * 0.95] = 255
    g = a.min(2); ys, xs = np.nonzero(g < 235)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    crop = a[y0:y1 + 1, x0:x1 + 1]; h, w = crop.shape[:2]
    D = N * 0.462 * 2 * 0.86; k = D / math.hypot(w, h) * 1.18; k = min(k, D / max(w, h))
    nw, nh = int(w * k), int(h * k); crop = cv2.resize(crop, (nw, nh), interpolation=cv2.INTER_AREA)
    lay = np.full((N, N, 3), 255, np.float32); ox, oy = (N - nw) // 2, (N - nh) // 2
    lay[oy:oy + nh, ox:ox + nw] = crop
    yy, xx = np.mgrid[:N, :N]; lay[np.hypot(xx - N / 2, yy - N / 2) > N * 0.45] = 255   # não invade o aro
    return tecido() * (lay / 255)
def de_foto(img):
    """Bastidor fotografado: acha o aro e usa só o tecido de dentro."""
    a = np.asarray(img.convert('RGB')); g = cv2.cvtColor(a, cv2.COLOR_RGB2GRAY); H, W = g.shape
    cs = cv2.HoughCircles(cv2.medianBlur(g, 5), cv2.HOUGH_GRADIENT, 1.2, W, param1=80, param2=40, minRadius=int(W * .38), maxRadius=int(W * .52))
    cx, cy, r = cs[0][0]
    r_in = r * 0.95; s = (N * 0.462) / r_in
    M = np.float32([[s, 0, N / 2 - cx * s], [0, s, N / 2 - cy * s]])
    return cv2.warpAffine(a.astype(np.float32), M, (N, N), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REFLECT)
if __name__ == '__main__':
    im = Image.open(sys.argv[1]); foto = len(sys.argv) > 3
    Image.fromarray(montar(de_foto(im) if foto else de_branco(im))).save(sys.argv[2], quality=88)
