"""Versão 'preenchida': formas fechadas em ponto cheio (formas largas em cheio longo e curto),
miolos em nós franceses bem juntos, linhas abertas no ponto da ficha. Não altera render.py nem as saídas originais."""
import json, math, os, sys
import numpy as np, cv2
from PIL import Image, ImageDraw
from shapely.geometry import Polygon, LineString, Point
from assign import assign
import render as R
from render import COR, OUTLINE, P, T, S, K, RR, stitch_line, lighten, merged, obj_el, d_of, svg_doc

OUT = '/home/claude/lib/out'
for d in ('cheio', 'cheio-cor'): os.makedirs(f'{OUT}/{d}', exist_ok=True)
class TC(T):
    soft = False
    def seg(s, p, q, col, w, tw=True):
        if not s.soft: return T.seg(s, p, q, col, w, tw)
        # ponto cheio: fios deitados lado a lado, brilho mais uniforme (sem o cinza das bordas de cada fio)
        c = R.hexrgb(col); p = np.array(p, np.float32); q = np.array(q, np.float32); d = q - p; L = float(np.hypot(*d)) + 1e-6; u = d / L; n = np.array([-u[1], u[0]])
        x0, y0 = np.floor(np.minimum(p, q) - w * 2).astype(int); x1, y1 = np.ceil(np.maximum(p, q) + w * 2).astype(int)
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, S - 1), min(y1, S - 1)
        if x1 <= x0 or y1 <= y0: return
        yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32); t = np.clip((xx - p[0]) * u[0] + (yy - p[1]) * u[1], 0, L)
        px, py = p[0] + u[0] * t, p[1] + u[1] * t; dist = np.hypot(xx - px, yy - py); side = (xx - px) * n[0] + (yy - py) * n[1]; r = w / 2
        m = np.clip(r + .5 - dist, 0, 1); k = np.clip(side / r, -1, 1)
        tl = t / L; arch = 0.90 + 0.12 * np.sin(np.clip(tl, 0, 1) * math.pi)  # o cheio estufa no meio
        light = c.mean() > 225
        shade = ((0.86 if light else 0.80) + (0.14 if light else 0.24) * np.sqrt(np.clip(1 - k * k, 0, 1))) * arch
        shade = shade * (0.95 + 0.05 * np.cos((t + side * 1.5) / max(1.6, w * .5) * 2 * math.pi))
        reg = s.img[y0:y1, x0:x1]; s.img[y0:y1, x0:x1] = reg * (1 - m[..., None]) + c[None, None] * shade[..., None] * m[..., None]
    def shadow(s, poly, amt=.80, off=(1.2, 1.8), grow=2.2):
        # sombra macia por fora da forma: separa pétalas que se sobrepõem e dá volume
        g = poly.buffer(grow)
        if g.is_empty: return
        x0, y0, x1, y1 = [int(v) for v in g.bounds]; x0 -= 4; y0 -= 4; x1 += 6; y1 += 6
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, S - 1), min(y1, S - 1)
        if x1 <= x0 or y1 <= y0: return
        mk = np.zeros((y1 - y0, x1 - x0), np.float32)
        for gg in getattr(g, 'geoms', [g]):
            pts = np.array([[(x - x0 + off[0]) * 4, (y - y0 + off[1]) * 4] for x, y in gg.exterior.coords], np.int32)
            cv2.fillPoly(mk, [pts], 1.0, lineType=cv2.LINE_AA, shift=2)
        mk = cv2.GaussianBlur(mk, (0, 0), 1.6)
        s.img[y0:y1, x0:x1] *= (1 - (1 - amt) * mk)[..., None]

FOLHAGEM = dict(nome='Folhagem', ponto='Ponto cheio', cor='verde-folha', fios='2 fios')

def fios(e):
    m = [int(x) for x in e['fios'].split() if x.isdigit()]; return m[0] if m else 2

def short_side(poly):
    c = list(poly.minimum_rotated_rectangle.exterior.coords)
    return min(math.dist(c[0], c[1]), math.dist(c[1], c[2])), max(math.dist(c[0], c[1]), math.dist(c[1], c[2]))

def satin(th, poly_px, col, w, ang=None, maxlen=None, col2=None, petal=False):
    """ponto cheio: pontos paralelos bem juntos atravessando a forma; maxlen>0 vira cheio longo e curto"""
    poly = poly_px
    if poly.is_empty or poly.area < 4: return
    th.shadow(poly); th.soft = True
    try: _satin(th, poly, col, w, ang, maxlen, col2, petal)
    finally: th.soft = False

def _satin(th, poly, col, w, ang, maxlen, col2, petal):
    c = list(poly.minimum_rotated_rectangle.exterior.coords)
    e1 = (c[1][0] - c[0][0], c[1][1] - c[0][1]); e2 = (c[2][0] - c[1][0], c[2][1] - c[1][1])
    major = e1 if math.hypot(*e1) >= math.hypot(*e2) else e2
    a = (math.atan2(major[1], major[0]) + (0.08 if petal else math.pi / 2)) if ang is None else ang  # pétala: fios no comprimento
    ux, uy = math.cos(a), math.sin(a); nx, ny = -uy, ux
    cx, cy = poly.centroid.x, poly.centroid.y; Rr = max(poly.bounds[2] - poly.bounds[0], poly.bounds[3] - poly.bounds[1])
    gap = w * .62; k = -Rr; row = 0
    rim = poly.buffer(-w * .15)
    if rim.is_empty: rim = poly
    while k <= Rr:
        ln = LineString([(cx + nx * k - ux * Rr, cy + ny * k - uy * Rr), (cx + nx * k + ux * Rr, cy + ny * k + uy * Rr)])
        inter = rim.intersection(ln)
        for g in getattr(inter, 'geoms', [inter]):
            if g.is_empty or g.geom_type != 'LineString': continue
            p, q = g.coords[0], g.coords[-1]; L = math.dist(p, q)
            if maxlen and L > maxlen:  # longo e curto: pedaços desencontrados a cada fileira
                off = (row % 2) * maxlen * .5; t = 0; cuts = [0]
                t = off if off else maxlen
                while t < L - 2: cuts.append(t); t += maxlen
                cuts.append(L)
                for s0, s1 in zip(cuts[:-1], cuts[1:]):
                    A = (p[0] + (q[0] - p[0]) * s0 / L, p[1] + (q[1] - p[1]) * s0 / L); B = (p[0] + (q[0] - p[0]) * s1 / L, p[1] + (q[1] - p[1]) * s1 / L)
                    th.seg(A, B, col, w * 1.05)
            else:
                if col2:
                    m = ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2); th.seg(p, m, col2, w * 1.05); th.seg(m, q, col, w * 1.05)
                else: th.seg(p, q, col, w * 1.05)
        k += gap; row += 1

def knots_fill(th, poly_pt, col, w):
    x0, y0, x1, y1 = poly_pt.bounds; stp = 2.6
    for yy in np.arange(y0, y1 + .1, stp):
        for xx in np.arange(x0 + (stp / 2 if int((yy - y0) / stp) % 2 else 0), x1 + .1, stp):
            if poly_pt.buffer(.6).contains(Point(xx, yy)): th.knot(P((xx, yy)), col, max(2.0, w * 1.05))

def to_px(pts): return Polygon([P(p) for p in pts]).buffer(0)

def simulate(rk, rs, A, vein_el, path, ov=None):
    img = R.fabric(); th = TC(img); els = rk['elementos'] + [FOLHAGEM]; ops = []
    for i, r in enumerate(rs):
        mg = merged(r) if els[A[i]]['ponto'] in OUTLINE else None
        objs = [dict(kind='shape', pts=m, size=100, details=[], mg=True) for m in mg] if mg else r['objs']
        for o in objs:
            e = els[obj_el(i, o, A[i], ov)]; st = e['ponto']; col = COR.get(e['cor'], '#999'); w = (0.23 * fios(e) + 0.1) / 0.3528 * K
            if o['kind'] == 'dot':
                x = sum(p[0] for p in o['pts']) / len(o['pts']); y = sum(p[1] for p in o['pts']) / len(o['pts'])
                ops.append((4, 0, lambda x=x, y=y, col=col, w=w: th.knot(P((x, y)), col, max(2.2, w * 1.25)))); continue
            if o['kind'] == 'line' or len(o['pts']) < 3:
                ops.append((-1, 0, lambda o=o, st=st, col=col, w=w: stitch_line(th, o['pts'], st if st in OUTLINE else 'Ponto haste', col, w))); continue  # linhas por baixo do cheio
            pp = Polygon(o['pts']).buffer(0)
            if pp.is_empty: continue
            ss, ls = short_side(pp)
            if o['size'] > 300 and not o.get('mg'):  # forma enorme (moldura, copa grande): só contorno
                ops.append((2, 0, lambda o=o, col=col, w=w: stitch_line(th, o['pts'] + [o['pts'][0]], 'Ponto haste', col, w))); continue
            if st == 'Nó francês':
                ops.append((3, -pp.area, lambda pp=pp, col=col, w=w: knots_fill(th, pp, col, w))); continue
            if st == 'Rosa tecida (roda)':
                def rosa(pp=pp, col=col, w=w):
                    cx, cy = pp.centroid.x, pp.centroid.y; Rr = math.sqrt(pp.area / math.pi)
                    pts = [P((cx + math.cos(t) * Rr * t / 30, cy + math.sin(t) * Rr * t / 30)) for t in np.linspace(0.5, 30, 260)]
                    for a, b in zip(pts[:-1], pts[1:]): th.seg(a, b, col, w * 1.15)
                ops.append((1, -pp.area, rosa)); continue
            # tudo o mais que é forma fechada: ponto cheio (largo = longo e curto)
            px = to_px(o['pts']); maxlen = 9.5 / .3528 * K if ss > 28 else None  # forma com mais de ~1 cm de largura
            c2 = lighten(col) if 'degradê' in st else None
            petal = ('pétala' in st.lower() or 'margarida' in st.lower()) and ls < 40 and ls > 1.7 * ss
            ops.append((0, -pp.area if not petal else -1e9 + i, lambda px=px, col=col, w=w, maxlen=maxlen, c2=c2, petal=petal: satin(th, px, col, w, maxlen=None if petal else maxlen, col2=c2, petal=petal)))
            for dpts in o.get('details', []):
                ve = els[vein_el] if vein_el is not None else None
                vc = COR.get(ve['cor'], col) if ve else lighten(col, -.0)
                if not ve:  # nervura da mesma cor: um tom mais escuro para aparecer sobre o cheio
                    c = R.hexrgb(col) * .72; vc = '#%02x%02x%02x' % tuple(int(v) for v in c)
                ops.append((2.5, 0, lambda dpts=dpts, vc=vc, w=w: stitch_line(th, dpts, 'Ponto haste', vc, w * .75)))
    for _, _, f in sorted(ops, key=lambda t: (t[0], t[1])): f()
    out = np.clip(th.img, 0, 255)
    W2 = S + 80; can = np.zeros((W2, W2, 3), np.float32) + np.array([247, 242, 234], np.float32); o = 40
    yy, xx = np.mgrid[0:W2, 0:W2].astype(np.float32); d = np.hypot(xx - W2 / 2, yy - W2 / 2); Rin = (RR + 9) * K; ring = 16
    inner = d <= Rin; can[o:o + S, o:o + S][inner[o:o + S, o:o + S]] = out[inner[o:o + S, o:o + S]]
    ang = np.arctan2(yy - W2 / 2, xx - W2 / 2); wob = np.sin(ang * 3) * 4; grain = (np.sin((d + wob) / 1.6) * .35 + np.sin((d + wob * 1.7) / 4) * .65) * .5 + .5
    band = (d > Rin) & (d < Rin + ring); rr = (d - Rin) / ring
    wood = np.array([196, 160, 118], np.float32)[None, None] * (0.86 + 0.14 * grain[..., None]) * (0.82 + 0.25 * np.cos((rr - .5) * math.pi))[..., None]
    can[band] = wood[band]; ins = np.clip(1 - (Rin - d) / 7, 0, 1) * inner; can = can * (1 - 0.2 * ins[..., None])
    im = Image.fromarray(np.clip(can, 0, 255).astype(np.uint8)); dr = ImageDraw.Draw(im)
    dr.rounded_rectangle([W2 / 2 - 18, 8, W2 / 2 + 18, 30], 6, fill=(176, 148, 96))
    im.resize((640, 640), Image.LANCZOS).save(path, quality=84)

def flat(rk, rs, A, vein_el, ov=None):
    """mapa de cores da versão preenchida"""
    co = []; els = rk['elementos'] + [FOLHAGEM]; items = []
    for i, r in enumerate(rs):
        mg = merged(r) if els[A[i]]['ponto'] in OUTLINE else None
        objs = [dict(kind='shape', pts=m, size=100, details=[], mg=True) for m in mg] if mg else r['objs']
        for o in objs:
            e = els[obj_el(i, o, A[i], ov)]; c = COR.get(e['cor'], '#999')
            if o['kind'] == 'dot':
                x = sum(p[0] for p in o['pts']) / len(o['pts']); y = sum(p[1] for p in o['pts']) / len(o['pts'])
                items.append((3, 0, f'<circle cx="{x:.1f}" cy="{y:.1f}" r="2.4" fill="{c}"/>')); continue
            closed = o['kind'] == 'shape' and len(o['pts']) > 2 and (o['size'] <= 300 or o.get('mg'))
            if closed:
                a = Polygon(o['pts']).buffer(0).area
                items.append((0, -a, f'<path d="{d_of(o["pts"], True)}" fill="{c}" stroke="{c}" stroke-width="1.2" stroke-linejoin="round"/>'))
                vc = COR.get(els[vein_el]['cor'], c) if vein_el is not None else '#00000045'
                for dp in o.get('details', []): items.append((1, 0, f'<path d="{d_of(dp, False)}" fill="none" stroke="{vc}" stroke-width="1.3"/>'))
            else:
                items.append((2, 0, f'<path d="{d_of(o["pts"], o["kind"] == "shape")}" fill="none" stroke="{c}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>'))
    return svg_doc(''.join(s for _, _, s in sorted(items, key=lambda t: (t[0], t[1]))), bg='#f6efe3')

if __name__ == '__main__':
    RK = json.load(open('/home/claude/lib/riscos.json')); OV = json.load(open('/home/claude/lib/overrides.json'))
    sel = [int(x) for x in sys.argv[1:] if x.isdigit()] or [r['n'] for r in RK]
    for rk in RK:
        if rk['n'] not in sel: continue
        ov = OV.get(str(rk['n'])); rs, A, v = assign(rk, ov); n = f"{rk['n']:02d}"
        open(f'{OUT}/cheio-cor/{n}.svg', 'w').write(flat(rk, rs, A, v, ov))
        if '--nosim' not in sys.argv: simulate(rk, rs, A, v, f'{OUT}/cheio/{n}.jpg', ov)
    print('ok', len(sel))
