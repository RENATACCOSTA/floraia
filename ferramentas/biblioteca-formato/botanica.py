"""Coleção Botânica: do recorte de 155 px ao formato padrão da biblioteca.
Para cada cb-xxx: risco vetorial (SVG, círculo limpo r=480 num viewBox 1000), risco PNG 1200 px,
mapa de cores plano (cores tiradas da prévia colorida da prancha) e molde A4 1:1 (bastidor de 15 cm, régua de 5 cm).
Uso: python3 botanica.py SRC OUT [ids...]"""
import sys, os, json, glob
import numpy as np, cv2, potrace
from PIL import Image
from scipy import ndimage as ndi
import pymupdf as fitz

S = 8
THR = 0.36
def fit_circle(g):
    h, w = g.shape; yy, xx = np.nonzero(g < 140)
    c = np.array([w / 2, h / 2]); d = np.hypot(xx - c[0], yy - c[1])
    m = d > 0.42 * w; x, y = xx[m].astype(float), yy[m].astype(float)
    A = np.c_[2 * x, 2 * y, np.ones_like(x)]; b = x * x + y * y
    cx, cy, k = np.linalg.lstsq(A, b, rcond=None)[0]; R = np.sqrt(k + cx * cx + cy * cy)
    return cx, cy, R

def trace(bw):
    pl = potrace.Bitmap(bw).trace(turdsize=int(S * S * 1.2), alphamax=1.1, opticurve=True, opttolerance=0.3)
    d = []
    for c in pl:
        s = c.start_point; d.append(f"M{s.x:.1f},{s.y:.1f}")
        for seg in c.segments:
            if seg.is_corner: d.append(f"L{seg.c.x:.1f},{seg.c.y:.1f}L{seg.end_point.x:.1f},{seg.end_point.y:.1f}")
            else: d.append(f"C{seg.c1.x:.1f},{seg.c1.y:.1f} {seg.c2.x:.1f},{seg.c2.y:.1f} {seg.end_point.x:.1f},{seg.end_point.y:.1f}")
        d.append("Z")
    return "".join(d)

def vetor(src_r, thr=None):
    thr = thr or THR
    g = np.asarray(Image.open(src_r).convert('L'), np.float32)
    cx, cy, R = fit_circle(g)
    h, w = g.shape; yy, xx = np.mgrid[:h, :w]
    g[np.hypot(xx - cx, yy - cy) > R - 3.6] = 255           # tira o aro desenhado (vem quebrado no recorte)
    big = cv2.resize(g / 255, (w * S, h * S), interpolation=cv2.INTER_CUBIC)
    big = cv2.GaussianBlur(big, (0, 0), 0.6 * S)
    d = trace(~(big < thr))
    k = 480 / (R * S); tx, ty = 500 - cx * S * k, 500 - cy * S * k
    return d, (k, tx, ty), (cx, cy, R)

def svg(d, T, fundo=True):
    k, tx, ty = T
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">'
            + ('<rect width="1000" height="1000" fill="#fff"/>' if fundo else '')
            + '<circle cx="500" cy="500" r="480" fill="none" stroke="#2a2522" stroke-width="2.2"/>'
            + f'<g transform="matrix({k:.6f} 0 0 {k:.6f} {tx:.3f} {ty:.3f})"><path d="{d}" fill="#2a2522" fill-rule="nonzero"/></g></svg>')

def png(svgtxt, out, N=1200):
    doc = fitz.open('svg', svgtxt.encode()); pg = doc[0]
    pix = pg.get_pixmap(matrix=fitz.Matrix(N / pg.rect.width, N / pg.rect.width), alpha=False); pix.save(out)

def cores(risco_png, src_p, circ, out, fino_png=None):
    r = np.asarray(Image.open(risco_png).convert('L')); N = r.shape[0]
    cx, cy, R = circ
    # prévia no mesmo enquadramento do risco: mesmo recorte da prancha, mesma transformação
    p0 = np.asarray(Image.open(src_p).convert('RGB')).astype(np.float32)
    s = N / 1000 * 480 / R; M = np.float32([[s, 0, N / 2 - cx * s], [0, s, N / 2 - cy * s]])
    p = cv2.warpAffine(p0, M, (N, N), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    linha = r < 140
    yy, xx = np.mgrid[:N, :N]; dentro = np.hypot(xx - N / 2, yy - N / 2) < N * 0.48 - 3
    fech = cv2.dilate(linha.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))) > 0   # fecha frestas
    n, lab = cv2.connectedComponents(((~fech) & dentro).astype(np.uint8), connectivity=4)
    sizes = np.bincount(lab.ravel()); fundo_k = np.argmax(np.r_[0, sizes[1:]])
    out_rgb = np.full((N, N, 3), 255, np.uint8); paleta = []
    anel = (np.hypot(xx - N / 2, yy - N / 2) > N * 0.40) & dentro & ~fech
    tec_lab = np.median(cv2.cvtColor(p[anel].reshape(-1, 1, 3).clip(0, 255).astype(np.uint8), cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(float), 0)
    for k in range(1, n):
        if k == fundo_k or sizes[k] < 150: continue
        m = lab == k
        mm = cv2.erode(m.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
        if mm.sum() < 15: mm = m
        med = np.median(p[mm], axis=0)
        hsv = cv2.cvtColor(med.reshape(1, 1, 3).astype(np.uint8), cv2.COLOR_RGB2HSV)[0, 0]
        if hsv[1] < 34 and hsv[2] > 200: continue          # tecido: fica sem cor
        lm = cv2.cvtColor(med.reshape(1, 1, 3).astype(np.uint8), cv2.COLOR_RGB2LAB)[0, 0].astype(float)
        if np.abs(lm[1:] - tec_lab[1:]).sum() < 12 and abs(lm[0] - tec_lab[0]) < 25: continue
        out_rgb[m] = med.astype(np.uint8)
    # pixels sob a dilatação (fora da linha) herdam a cor da região vizinha
    pint = (~linha) & dentro & (~((out_rgb != 255).any(2) | (lab == fundo_k)))
    lab2 = np.where(lab > 0, lab, 0)
    _, (iy, ix) = ndi.distance_transform_edt(lab2 == 0, return_indices=True)
    viz = out_rgb[iy, ix]; viz_fundo = lab2[iy, ix] == fundo_k
    sel = pint & fech & ~linha
    out_rgb[sel & ~viz_fundo] = viz[sel & ~viz_fundo]
    # partes de contorno aberto (caem no fundo): fecha frestas maiores, só onde ainda é fundo
    area_disco = dentro.sum()
    borda = np.hypot(xx - N / 2, yy - N / 2) > N * 0.452
    for ker in (19, 31, 45):
        fz = (lab == fundo_k) & ~(out_rgb != 255).any(2)
        f2 = cv2.dilate(linha.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (ker, ker))) > 0
        n2, l2 = cv2.connectedComponents(((~f2) & dentro).astype(np.uint8), connectivity=4)
        sz = np.bincount(l2.ravel()); big = np.argmax(np.r_[0, sz[1:]])
        for k in range(1, n2):
            if k == big or sz[k] < 400 or sz[k] > 0.2 * area_disco: continue
            m = l2 == k
            if (m & borda).any(): continue
            if (m & fz).sum() < 0.8 * m.sum(): continue
            med = np.median(p[m], axis=0)
            hsv = cv2.cvtColor(med.reshape(1, 1, 3).astype(np.uint8), cv2.COLOR_RGB2HSV)[0, 0]
            if hsv[1] < 34 and hsv[2] > 200: continue
            labm = cv2.cvtColor(p[m].reshape(-1, 1, 3).clip(0, 255).astype(np.uint8), cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(float)
            crit = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 1.0)
            _, lb, cen = cv2.kmeans(labm.astype(np.float32), 3, None, crit, 2, cv2.KMEANS_PP_CENTERS)
            cnt = np.bincount(lb.ravel(), minlength=3); j = int(np.argmax(cnt)); frac = cnt[j] / cnt.sum()
            dt = np.abs(cen[j][1:] - tec_lab[1:]).sum()
            if os.environ.get("DBG"): print(ker, int(m.sum()), round(frac, 2), round(dt, 1), med.astype(int))
            if frac < (0.43 if ker >= 45 else 0.39) or dt < 16: continue
            # cresce até as linhas, sem passar para o fundo de verdade
            grow = cv2.dilate(m.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (ker + 4, ker + 4))) > 0
            out_rgb[grow & fz & ~linha] = med.astype(np.uint8)
    # halos brancos junto às linhas: herdam a cor colorida mais próxima (até 14 px)
    col = (out_rgb != 255).any(2) & ~linha
    dist, (iy, ix) = ndi.distance_transform_edt(~col, return_indices=True)
    perto_linha = ndi.distance_transform_edt(~linha) < 8
    halo = ~col & ~linha & perto_linha & (dist < 14) & dentro
    out_rgb[halo] = out_rgb[iy[halo], ix[halo]]
    if fino_png:
        fino = np.asarray(Image.open(fino_png).convert('L')) < 140
        sob = linha & ~fino                                   # entre o traço grosso e o fino: cor vizinha
        col = (out_rgb != 255).any(2) & ~linha
        dist, (iy, ix) = ndi.distance_transform_edt(~col, return_indices=True)
        ok = sob & (dist < 16); out_rgb[ok] = out_rgb[iy[ok], ix[ok]]; out_rgb[sob & ~ok] = 255
        linha = fino
    out_rgb[linha] = (52, 44, 40)
    Image.fromarray(out_rgb).save(out)
    return out_rgb

def molde(titulo, colecao, svgtxt, out):
    MM = 72 / 25.4; A4 = fitz.paper_rect('a4'); doc = fitz.open(); pg = doc.new_page(width=A4.width, height=A4.height)
    cor = (0x6b / 255, 0x52 / 255, 0x47 / 255)
    pg.insert_text((56.7, 52), titulo, fontsize=15, fontname='hebo', color=cor)
    pg.insert_text((56.7, 70), 'FloraIA · Jardim de Pontos  ·  bastidor de 15 cm  ·  imprima em escala 100% (tamanho real)', fontsize=9.5, fontname='helv', color=cor)
    lado = 1000 / 960 * 145 * MM                      # círculo r=480 → 14,5 cm
    x0 = (A4.width - lado) / 2; y0 = 120
    src = fitz.open('svg', svgtxt.encode()); pdf = fitz.open('pdf', src.convert_to_pdf())
    pg.show_pdf_page(fitz.Rect(x0, y0, x0 + lado, y0 + lado), pdf, 0)
    rx, ry, L = 56.69, 776.69, 50 * MM
    sh = pg.new_shape(); sh.draw_rect(fitz.Rect(rx, ry, rx + L, ry + 14.17))
    for i in range(6): sh.draw_line((rx + i * 10 * MM, ry), (rx + i * 10 * MM, ry + 14.17))
    sh.finish(color=(0, 0, 0), width=0.6); sh.commit()
    pg.insert_text((56.7, 803), 'Confira: esta régua deve medir 5 cm. Se não medir, ajuste a impressão para 100%.', fontsize=8.5, fontname='helv', color=cor)
    pg.insert_text((56.7, 814), f'{colecao} · uso pessoal de quem assina o FloraIA', fontsize=8.5, fontname='helv', color=cor)
    doc.save(out, garbage=4, deflate=True)

if __name__ == '__main__':
    SRC, OUT = sys.argv[1], sys.argv[2]; os.makedirs(OUT, exist_ok=True)
    bib = json.load(open('/home/claude/live/biblioteca.json'))
    tit = {r['id']: r['titulo'] for r in bib['riscos']}
    ids = sys.argv[3:] or sorted(os.path.basename(f)[:6] for f in glob.glob(f'{SRC}/cb-*-r.webp'))
    for i in ids:
        d, T, circ = vetor(f'{SRC}/{i}-r.webp')
        sv = svg(d, T); open(f'{OUT}/{i}.svg', 'w').write(sv)
        png(sv, f'{OUT}/{i}-risco.png')
        d2, T2, _ = vetor(f'{SRC}/{i}-r.webp', 0.52); png(svg(d2, T2), f'/tmp/{i}-grosso.png')
        cores(f'/tmp/{i}-grosso.png', f'{SRC}/{i}-p.webp', circ, f'{OUT}/{i}-cores.png', f'{OUT}/{i}-risco.png')
        molde(tit[i], 'Coleção Botânica', sv, f'{OUT}/{i}.pdf')
        print(i, 'ok', flush=True)
