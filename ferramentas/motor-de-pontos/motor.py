"""Motor de pontos do Ateliê Flora (v1 dos pilotos).

Cada ponto tem um módulo próprio, com parâmetros técnicos em milímetros (comprimento, fios, espaçamento, direção).
O fio é desenhado como um cilindro torcido (dois cabos de 1 fio aparecem como faixas diagonais), com sombra própria
projetada sobre o tecido e sobre os fios de baixo. O enchimento (relevo) do ponto cheio é um parâmetro.
Coordenadas de entrada: milímetros, com (0,0) no centro do bastidor; y cresce para baixo.
"""
import math, json
import numpy as np, cv2
from shapely.geometry import Polygon, LineString, Point
from shapely.affinity import rotate

def hexrgb(h): h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32)

# ---------------------------------------------------------------- tela
class Tela:
    def __init__(s, hoop_mm=150, ppmm=9.0, fabric='#efe6d2', kind='algodao', seed=7):
        s.ppmm = ppmm; s.hoop = hoop_mm; s.size = int(round((hoop_mm + 24) * ppmm)); s.c = s.size / 2
        s.rng = np.random.default_rng(seed); s.img = s._fabric(fabric, kind); s.log = []; s.cov = np.zeros((s.size, s.size), bool)  # onde há fio de verdade
    def P(s, p): return (s.c + p[0] * s.ppmm, s.c + p[1] * s.ppmm)
    def _fabric(s, col, kind):
        n = s.size; y, x = np.mgrid[0:n, 0:n].astype(np.float32); pitch = (0.42 if kind == 'linho' else 0.32) * s.ppmm
        rows = s.rng.normal(0, 1, int(n / pitch) + 3).astype(np.float32); cols = s.rng.normal(0, 1, int(n / pitch) + 3).astype(np.float32)
        ri = (y / pitch).astype(int); ci = (x / pitch).astype(int)
        wv = np.sin(x / pitch * math.pi) ** 2 * .5 + np.sin(y / pitch * math.pi) ** 2 * .5          # trama e urdume
        slub = rows[ri] * (0.9 if kind == 'linho' else .45) + cols[ci] * (0.9 if kind == 'linho' else .45)  # fios irregulares
        noise = cv2.GaussianBlur(s.rng.normal(0, 1, (n, n)).astype(np.float32), (0, 0), 2.5 * s.ppmm / 9)
        base = hexrgb(col)[None, None]
        img = base * (0.93 + 0.07 * wv[..., None]) + (slub[..., None] * 2.2 + noise[..., None] * 3.0)
        light = 1.04 - 0.07 * np.hypot(x - n * .32, y - n * .28) / n
        return np.clip(img * light[..., None], 0, 255)
    # ---- primitiva: um ponto (um lance de fio de A até B)
    def fio(s, A, B, col, w, twist=True, relevo=0.0, sombra=0.42, taper=True, hl=1.0):
        c = hexrgb(col); A = np.array(A, np.float32); B = np.array(B, np.float32); d = B - A; L = float(np.hypot(*d))
        if L < 0.6: return
        u = d / L; nrm = np.array([-u[1], u[0]], np.float32); r = w / 2
        pad = w * 1.6 + 2
        x0, y0 = np.floor(np.minimum(A, B) - pad).astype(int); x1, y1 = np.ceil(np.maximum(A, B) + pad).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, s.size - 1), min(y1, s.size - 1)
        if x1 <= x0 or y1 <= y0: return
        yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
        t = (xx - A[0]) * u[0] + (yy - A[1]) * u[1]; tc = np.clip(t, 0, L)
        side = (xx - A[0]) * nrm[0] + (yy - A[1]) * nrm[1]
        # o fio afina ao entrar no tecido
        rr = r * (np.clip(np.minimum(tc, L - tc) / (r * 1.2), 0.55, 1.0) if taper else 1.0)
        dist = np.hypot(xx - (A[0] + u[0] * tc), yy - (A[1] + u[1] * tc))
        m = np.clip(rr + .5 - dist, 0, 1) * (t > -r) * (t < L + r)
        if m.max() <= 0: return
        # sombra projetada (luz de cima à esquerda)
        off = np.array([0.45, 0.7]) * w
        ds = np.hypot(xx - (A[0] + u[0] * tc) - off[0], yy - (A[1] + u[1] * tc) - off[1])
        sh = np.clip((rr * 1.5 - ds) / (rr * 1.5), 0, 1) * sombra
        s.img[y0:y1, x0:x1] *= (1 - sh * (1 - m))[..., None]
        k = np.clip(side / np.maximum(rr, .1), -1, 1)
        light_c = c.mean() > 215
        cyl = np.sqrt(np.clip(1 - k * k, 0, 1))
        shade = (0.80 if light_c else 0.60) + (0.24 if light_c else 0.46) * cyl - 0.10 * k * (nrm[0] * .6 + nrm[1] * .8)
        shade *= 1 + relevo * 0.18 * math.sin(math.pi * 0.5)          # enchimento: mais luz no topo
        if twist:  # dois cabos torcidos: faixas diagonais finas
            per = max(1.8, w * 0.95)
            stripe = np.sin((t * 0.8 + side * 1.9) / per * 2 * math.pi)
            shade = shade * (0.93 + 0.08 * stripe)
        endd = np.clip(np.minimum(t, L - t) / (w * 0.8), 0, 1)        # pontas um pouco mais escuras (furo no tecido)
        shade *= 0.86 + 0.14 * endd
        shade = shade * hl
        reg = s.img[y0:y1, x0:x1]
        s.img[y0:y1, x0:x1] = reg * (1 - m[..., None]) + c[None, None] * shade[..., None] * m[..., None]
        s.cov[y0:y1, x0:x1] |= m > 0.5
    def save(s, path, hoop=True, size=None, label=None):
        img = np.clip(s.img, 0, 255).astype(np.uint8)
        if hoop: img = s._hoop(img)
        if size: img = cv2.resize(img, (size, size), interpolation=cv2.INTER_AREA)
        if label:
            from PIL import Image, ImageDraw, ImageFont
            im = Image.fromarray(img); dr = ImageDraw.Draw(im); W = im.width
            try: f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', max(12, W // 52))
            except Exception: f = None
            bb = dr.textbbox((0, 0), label, font=f); tw, th = bb[2] - bb[0], bb[3] - bb[1]
            dr.rounded_rectangle([W / 2 - tw / 2 - 12, W - th - 30, W / 2 + tw / 2 + 12, W - 10], 8, fill=(255, 255, 255, 230))
            dr.text((W / 2 - tw / 2, W - th - 22), label, fill=(90, 70, 54), font=f); img = np.array(im)
        cv2.imwrite(path, cv2.cvtColor(img, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 86])
    def _hoop(s, img):
        n = s.size; y, x = np.mgrid[0:n, 0:n].astype(np.float32); d = np.hypot(x - s.c, y - s.c)
        Rin = (s.hoop / 2) * s.ppmm; ring = 7.5 * s.ppmm
        out = np.zeros_like(img, np.float32) + np.array([246, 241, 233], np.float32)
        inner = d <= Rin; out[inner] = img[inner]
        out *= (1 - 0.22 * np.clip(1 - (Rin - d) / (2.2 * s.ppmm), 0, 1) * inner)[..., None]   # sombra do aro sobre o tecido
        ang = np.arctan2(y - s.c, x - s.c); wob = np.sin(ang * 3) * 4
        grain = (np.sin((d + wob) / 1.4) * .35 + np.sin((d + wob * 1.7) / 3.6) * .65) * .5 + .5
        band = (d > Rin) & (d < Rin + ring); rr = (d - Rin) / ring
        wood = np.array([200, 163, 118], np.float32)[None, None] * (0.85 + 0.15 * grain[..., None]) * (0.80 + 0.27 * np.cos((rr - .45) * math.pi))[..., None]
        out[band] = wood[band]
        out = out.astype(np.uint8)
        cv2.rectangle(out, (int(s.c - 3 * s.ppmm), int(s.c - Rin - ring - 5.5 * s.ppmm)), (int(s.c + 3 * s.ppmm), int(s.c - Rin - ring + 1 * s.ppmm)), (184, 156, 98), -1)
        cv2.rectangle(out, (int(s.c - 5.5 * s.ppmm), int(s.c - Rin - ring - 3.5 * s.ppmm)), (int(s.c + 5.5 * s.ppmm), int(s.c - Rin - ring - 1.5 * s.ppmm)), (160, 130, 70), -1)
        return out

# ---------------------------------------------------------------- utilidades geométricas
def resample(pts, step):
    out = [tuple(pts[0])]; acc = 0.0
    for a, b in zip(pts[:-1], pts[1:]):
        L = math.dist(a, b); t = step - acc
        while t <= L + 1e-9: out.append((a[0] + (b[0] - a[0]) * t / L, a[1] + (b[1] - a[1]) * t / L)); t += step
        acc = (acc + L) % step
    if math.dist(out[-1], pts[-1]) > step * .35: out.append(tuple(pts[-1]))
    return out
def normal_at(pts, i):
    a = pts[max(i - 1, 0)]; b = pts[min(i + 1, len(pts) - 1)]; dx, dy = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dy) or 1
    return (-dy / L, dx / L)
def thread_w(t, fios): return (0.16 * fios + 0.10) * t.ppmm   # largura aparente de n fios de meada (mm → px)

# ---------------------------------------------------------------- biblioteca de pontos
CATALOGO = {
 'atras':      dict(nome='Ponto atrás', grupo='linha', pagina_ebook=20, params=dict(comprimento_mm=2.5, fios=2), regra='Contornos finos e linhas retas ou suaves. Pontos iguais, encostados.'),
 'haste':      dict(nome='Ponto haste', grupo='linha', pagina_ebook=22, params=dict(comprimento_mm=3.5, fios=2, sobreposicao=0.5), regra='Caules e curvas. Sempre do mesmo lado da linha; pontos menores nas curvas fechadas.'),
 'corrente':   dict(nome='Ponto corrente', grupo='linha', pagina_ebook=23, params=dict(comprimento_mm=3.0, fios=2, largura_mm=1.6), regra='Linhas grossas e decorativas, contornos marcados.'),
 'paralelo':   dict(nome='Ponto paralelo (alinhavo)', grupo='linha', pagina_ebook=19, params=dict(comprimento_mm=3.0, intervalo_mm=1.6, fios=2), regra='Linhas leves, movimento, espuma, trajetos.'),
 'cheio':      dict(nome='Ponto cheio', grupo='preenchimento', pagina_ebook=24, params=dict(fios=2, espacamento_fios=0.9, largura_max_mm=8, enchimento=0.6), regra='Formas pequenas e médias. Pontos paralelos encostados, sempre na mesma direção; acima de 8 mm de largura, usar cheio longo e curto.'),
 'longo_curto':dict(nome='Ponto cheio longo e curto', grupo='preenchimento', pagina_ebook=24, params=dict(fios=1, comprimento_mm=4.5, desencontro=0.5), regra='Formas largas e degradês. Pontos longos e curtos alternados seguindo a direção natural da forma.'),
 'espinha':    dict(nome='Ponto espinha de peixe', grupo='preenchimento', pagina_ebook=None, params=dict(fios=2, passo_mm=0.9, cruzamento_mm=0.6), regra='Folhas. Pontos alternados da borda até depois da nervura central; forma uma nervura natural.'),
 'margarida':  dict(nome='Pontinho pétala (margarida)', grupo='decorativo', pagina_ebook=25, params=dict(fios=2, largura_mm=1.6), regra='Pétalas e botões pequenos. Uma alça presa na ponta por um pontinho.'),
 'no_frances': dict(nome='Nó francês', grupo='decorativo', pagina_ebook=26, params=dict(fios=3, voltas=2, diametro_mm=1.6), regra='Miolos, frutinhas e textura. Duas voltas; espaçar pelo menos 1,5 mm entre nós.'),
}

def st_atras(t, pts, col, fios=2, comprimento_mm=2.5, **k):
    w = thread_w(t, fios); q = resample(pts, comprimento_mm)
    for a, b in zip(q[:-1], q[1:]):
        A, B = t.P(a), t.P(b); g = 0.10 * t.ppmm; d = (B[0] - A[0], B[1] - A[1]); L = math.hypot(*d) or 1
        t.fio((A[0] + d[0] / L * g, A[1] + d[1] / L * g), (B[0] - d[0] / L * g, B[1] - d[1] / L * g), col, w)
def st_haste(t, pts, col, fios=2, comprimento_mm=3.5, sobreposicao=0.5, **k):
    w = thread_w(t, fios); step = comprimento_mm * (1 - sobreposicao); q = resample(pts, step)
    for i in range(len(q) - 2):
        n = normal_at(q, i + 1); a, b = q[i], q[i + 2]; o = 0.18 * fios * 0.5
        t.fio(t.P((a[0] - n[0] * o, a[1] - n[1] * o)), t.P((b[0] + n[0] * o, b[1] + n[1] * o)), col, w)
def st_corrente(t, pts, col, fios=2, comprimento_mm=3.0, largura_mm=1.6, **k):
    """Ponto corrente: elos em gota, a ponta presa atrás e a curva redonda à frente, cada elo saindo de dentro do anterior."""
    w = thread_w(t, fios) * 1.0; q = resample(pts, comprimento_mm); hw = largura_mm / 2
    for i in range(len(q) - 1):
        a, b = q[i], q[i + 1]; dx, dy = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dy) or 1; ux, uy = dx / L, dy / L; nx, ny = -uy, ux
        side = lambda sg: [(a[0] + ux * L * s + nx * hw * sg * math.sin(math.pi * s * 0.62) ** 0.7, a[1] + uy * L * s + ny * hw * sg * math.sin(math.pi * s * 0.62) ** 0.7) for s in np.linspace(0.04, 0.92, 6)]
        R_, L_ = side(1), side(-1); fx, fy = a[0] + ux * L * 0.92, a[1] + uy * L * 0.92; rr = math.dist(R_[-1], (fx, fy))
        a0 = math.atan2(R_[-1][1] - fy, R_[-1][0] - fx)
        cap = [(fx + math.cos(a0 - th) * rr + ux * rr * 0.55 * math.sin(th), fy + math.sin(a0 - th) * rr + uy * rr * 0.55 * math.sin(th)) for th in np.linspace(0, math.pi, 6)]
        loop = R_ + cap[1:-1] + L_[::-1]
        for p1, p2 in zip(loop[:-1], loop[1:]): t.fio(t.P(p1), t.P(p2), col, w, taper=False, sombra=0.32)
        t.fio(t.P((b[0] - ux * 0.25, b[1] - uy * 0.25)), t.P((b[0] + ux * 0.35, b[1] + uy * 0.35)), col, w * 0.85)   # pontinho que prende o elo
def st_paralelo(t, pts, col, fios=2, comprimento_mm=3.0, intervalo_mm=1.6, **k):
    w = thread_w(t, fios); q = resample(pts, 0.25); acc = 0; on = True; seg = [q[0]]
    for a, b in zip(q[:-1], q[1:]):
        acc += math.dist(a, b); seg.append(b)
        if on and acc >= comprimento_mm: t.fio(t.P(seg[0]), t.P(seg[-1]), col, w); on = False; acc = 0; seg = [b]
        elif not on and acc >= intervalo_mm: on = True; acc = 0; seg = [b]
def _scan(poly, ang, gap):
    ux, uy = math.cos(ang), math.sin(ang); nx, ny = -uy, ux; cx, cy = poly.centroid.x, poly.centroid.y
    R = max(poly.bounds[2] - poly.bounds[0], poly.bounds[3] - poly.bounds[1]); k = -R; out = []
    while k <= R:
        ln = LineString([(cx + nx * k - ux * R, cy + ny * k - uy * R), (cx + nx * k + ux * R, cy + ny * k + uy * R)])
        it = poly.intersection(ln)
        for g in getattr(it, 'geoms', [it]):
            if not g.is_empty and g.geom_type == 'LineString': out.append((g.coords[0], g.coords[-1], k / R))
        k += gap
    return out
def st_cheio(t, poly_pts, col, fios=2, angulo=None, espacamento_fios=0.9, enchimento=0.6, **k):
    """Ponto cheio: fios paralelos encostados atravessando a forma em 'angulo' (graus); enchimento dá relevo."""
    poly = Polygon(poly_pts).buffer(0)
    if poly.is_empty: return
    if angulo is None:  # atravessa o lado curto
        c = list(poly.minimum_rotated_rectangle.exterior.coords); e1 = (c[1][0] - c[0][0], c[1][1] - c[0][1]); e2 = (c[2][0] - c[1][0], c[2][1] - c[1][1])
        mj = e1 if math.hypot(*e1) >= math.hypot(*e2) else e2; ang = math.atan2(mj[1], mj[0]) + math.pi / 2
    else: ang = math.radians(angulo)
    w = thread_w(t, fios); gap = (w / t.ppmm) * espacamento_fios
    for a, b, f in _scan(poly.buffer(-0.05), ang, gap):
        bump = (1 - abs(f) ** 2)  # relevo maior no meio da forma
        t.fio(t.P(a), t.P(b), col, w, relevo=enchimento * bump, sombra=(0.16 if hexrgb(col).mean() > 215 else 0.30), hl=0.92 + 0.14 * enchimento * bump)
    # borda viva: sombra fina por fora
def st_longo_curto(t, poly_pts, col, fios=1, comprimento_mm=4.5, desencontro=0.5, origem=None, cor2=None, **k):
    """Cheio longo e curto: fileiras que acompanham a borda, pontos longos e curtos apontando para 'origem'.
    cor2 = cor da borda (degradê: borda clara, centro na cor principal)."""
    poly = Polygon(poly_pts).buffer(0)
    if poly.is_empty: return
    if origem is None: origem = (poly.centroid.x, poly.centroid.y)
    w = thread_w(t, fios) * 1.15; gap = (w / t.ppmm) * 0.62; rng = np.random.default_rng(len(poly_pts) + abs(int(origem[0] * 7)))
    far = max(Point(origem).distance(Point(p)) for p in poly.exterior.coords); rows = max(1, int(math.ceil(far / (comprimento_mm * 0.72))))
    for row in range(rows):
        inner = poly.buffer(-row * comprimento_mm * 0.72)
        if inner.is_empty: break
        for ring in [g.exterior for g in getattr(inner, 'geoms', [inner])]:
            n = int(ring.length / gap)
            for i in range(n):
                p = ring.interpolate(i * gap + rng.random() * gap * .5); dx, dy = origem[0] - p.x, origem[1] - p.y; dd = math.hypot(dx, dy) or 1
                ln = comprimento_mm * (1.0 if (i + row) % 2 == 0 else (1 - desencontro)) * (0.85 + 0.3 * rng.random())
                if row == 0: ln *= 1.0
                q = (p.x + dx / dd * min(ln, dd), p.y + dy / dd * min(ln, dd))
                seg = LineString([(p.x, p.y), q]).intersection(poly)
                if seg.is_empty or seg.geom_type != 'LineString' or seg.length < 0.35: continue
                c = col
                if cor2 is not None:
                    f = min(1, (row + rng.random() * .9) / max(1, rows - 1)); c = '#%02x%02x%02x' % tuple(int(v) for v in hexrgb(cor2) * (1 - f) + hexrgb(col) * f)
                t.fio(t.P(seg.coords[0]), t.P(seg.coords[-1]), c, w, relevo=0.3, sombra=0.22)
def st_espinha(t, poly_pts, col, fios=2, base=None, ponta=None, passo_mm=0.9, cruzamento_mm=0.6, **k):
    """Espinha de peixe: da ponta para a base, alternando lados; cada ponto vai da borda até passar da nervura."""
    poly = Polygon(poly_pts).buffer(0); w = thread_w(t, fios)
    bx, by = base; px, py = ponta; L = math.hypot(px - bx, py - by); ux, uy = (bx - px) / L, (by - py) / L; nx, ny = -uy, ux
    s = 0.0; side = 1
    while s < L * 0.98:
        ax, ay = px + ux * s, py + uy * s
        far = LineString([(ax, ay), (ax + nx * side * 30, ay + ny * side * 30)]).intersection(poly)
        if not far.is_empty:
            g = far if far.geom_type == 'LineString' else max(getattr(far, 'geoms', []), key=lambda q: q.length, default=None)
            if g is not None and g.geom_type == 'LineString':
                e = g.coords[-1]
                hwid = math.dist((ax, ay), e); c = (ax + ux * (passo_mm + hwid * 0.75) - nx * side * cruzamento_mm, ay + uy * (passo_mm + hwid * 0.75) - ny * side * cruzamento_mm)
                t.fio(t.P(e), t.P(c), col, w * 1.05, sombra=0.32)
        s += passo_mm * 0.55; side = -side
def st_margarida(t, base, ponta, col, fios=2, largura_mm=1.6, cheia=False, **k):
    """Pontinho pétala: alça presa na ponta; 'cheia' acrescenta um ponto reto dentro da alça (botão encorpado)."""
    w = thread_w(t, fios) * 1.15; bx, by = base; px, py = ponta; L = math.hypot(px - bx, py - by)
    if L < 0.8: return
    ux, uy = (px - bx) / L, (py - by) / L; nx, ny = -uy, ux; hw = largura_mm / 2
    if cheia: t.fio(t.P((bx + ux * L * .12, by + uy * L * .12)), t.P((bx + ux * L * .86, by + uy * L * .86)), col, w * 1.45, sombra=0.3, hl=0.95)
    for sgn in (1, -1):
        pts = [(bx + ux * L * s + nx * hw * sgn * (math.sin(math.pi * min(1, s * 1.05)) ** .75), by + uy * L * s + ny * hw * sgn * (math.sin(math.pi * min(1, s * 1.05)) ** .75)) for s in np.linspace(0.02, 0.97, 9)]
        for a2, b2 in zip(pts[:-1], pts[1:]): t.fio(t.P(a2), t.P(b2), col, w, taper=False, sombra=0.4)
    tip = (bx + ux * L, by + uy * L); t.fio(t.P((tip[0] - ux * 0.25, tip[1] - uy * 0.25)), t.P((tip[0] + ux * 0.55, tip[1] + uy * 0.55)), col, w * 0.9)
def st_no_frances(t, centro, col, fios=3, voltas=2, diametro_mm=1.6, **k):
    """Nó francês: um botãozinho redondo com as voltas do fio aparentes."""
    cx, cy = centro; r = diametro_mm / 2; rot = (cx * 13.1 + cy * 7.7) % 6.28; w = thread_w(t, fios) * 0.75
    dark = '#%02x%02x%02x' % tuple(int(v) for v in hexrgb(col) * 0.80)
    # base escura (o fio enrolado por baixo) e sombra
    t.fio(t.P((cx - r * .06, cy)), t.P((cx + r * .06, cy)), dark, r * 1.75 * t.ppmm, twist=False, taper=False, sombra=0.5)
    for j in range(voltas + 1):  # voltas: arcos de ~200 graus girados
        a0 = rot + j * 2.1; rr = r * (0.62 - 0.1 * j)
        arc = [(cx + math.cos(a0 + q) * rr, cy + math.sin(a0 + q) * rr) for q in np.linspace(0, 3.6, 7)]
        for p1, p2 in zip(arc[:-1], arc[1:]): t.fio(t.P(p1), t.P(p2), col, w, taper=False, sombra=0.12)
    t.fio(t.P((cx - r * .2, cy - r * .25)), t.P((cx + r * .15, cy - r * .1)), col, w * 0.9, taper=False, sombra=0.05, hl=1.12)

RENDER = {'atras': ('linha', st_atras), 'haste': ('linha', st_haste), 'corrente': ('linha', st_corrente), 'paralelo': ('linha', st_paralelo),
          'cheio': ('forma', st_cheio), 'longo_curto': ('forma', st_longo_curto), 'espinha': ('forma', st_espinha),
          'margarida': ('margarida', st_margarida), 'no_frances': ('ponto', st_no_frances)}

def bordar(t, el):
    """Borda um elemento da composição e registra no log qual ponto foi realmente usado."""
    kind, fn = RENDER[el['ponto']]; p = dict(CATALOGO[el['ponto']]['params']); p.update(el.get('params', {})); p['fios'] = el.get('fios', p.get('fios', 2))
    for g in el['geom']:
        if kind == 'linha': fn(t, g, el['cor'], **p)
        elif kind == 'forma': fn(t, g['poly'] if isinstance(g, dict) else g, el['cor'], **{**p, **({k: v for k, v in g.items() if k != 'poly'} if isinstance(g, dict) else {})})
        elif kind == 'margarida': fn(t, g[0], g[1], el['cor'], **p)
        elif kind == 'ponto': fn(t, g, el['cor'], **p)
    t.log.append((el['id'], el['ponto']))
