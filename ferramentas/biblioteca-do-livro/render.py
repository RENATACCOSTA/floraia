"""Desenha cada risco: SVG limpo (P&B), SVG colorido (cores da ficha) e a simulação de como fica pronto."""
import json, math, os, sys
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont
from shapely.geometry import Polygon, LineString
from assign import assign

OUT = '/home/claude/lib/out'; os.makedirs(OUT + '/svg', exist_ok=True); os.makedirs(OUT + '/cor', exist_ok=True); os.makedirs(OUT + '/sim', exist_ok=True)
COR = {'verde-folha': '#6f9a52', 'amarelo-manteiga': '#efcf6e', 'verde-musgo': '#66773c', 'rosa-antigo': '#c4878d', 'vermelho': '#b8353a', 'grafite': '#4b4b52',
       'branco': '#fdfcf8', 'marrom': '#7b5135', 'azul-céu': '#86b3d6', 'lilás': '#ab90c8', 'terracota': '#c26f4d', 'creme': '#efe2c2'}
OUTLINE = ('Ponto atrás', 'Ponto haste', 'Ponto corrente', 'Ponto preso', 'Pesponto enlaçado', 'Ponto zigue-zague (chevron)')
CX, CY, RR = 292.5, 288.0, 204.4  # centro e raio do círculo do risco (pt); 1 pt = 0,3528 mm

def d_of(pts, closed):
    return 'M' + ' L'.join(f'{x:.1f},{y:.1f}' for x, y in pts) + (' Z' if closed else '')

def svg_doc(body, bg='#fff', frame=True):
    v = f'{CX - RR - 6:.1f} {CY - RR - 6:.1f} {2 * RR + 12:.1f} {2 * RR + 12:.1f}'
    fr = f'<circle cx="{CX}" cy="{CY}" r="{RR}" fill="none" stroke="#9a9086" stroke-width="1" stroke-dasharray="5 4"/>' if frame else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{v}"><rect x="{CX - RR - 6}" y="{CY - RR - 6}" width="{2 * RR + 12}" height="{2 * RR + 12}" fill="{bg}"/>{fr}{body}</svg>'

def obj_el(i, o, a, ov):
    for k, j in (ov or {}).items():
        if '>' in k:
            ri, th = k.split('>')
            if int(ri) == i and o['size'] > float(th): return j
    return a

def merged(r):
    """trecho de muitas formas sobrepostas (contorno feito de círculos): vira uma silhueta só"""
    from shapely.ops import unary_union
    if r['n'] < 20: return None
    polys = [Polygon(o['pts']).buffer(0) for o in r['objs'] if len(o['pts']) > 2]
    u = unary_union(polys); tot = sum(p.area for p in polys)
    if u.is_empty or u.area > 0.6 * tot: return None
    gs = getattr(u, 'geoms', [u]); return [list(g.exterior.coords) for g in gs if g.area > 20]

def flat(rk, rs, A, vein_el, label=False, ov=None):
    """bw = risco limpo; cor = elementos pintados com a cor da ficha"""
    bw, co, lab = [], [], []
    els = rk['elementos'] + [dict(nome='Folhagem', ponto='Ponto cheio', cor='verde-folha', fios='2 fios')]
    for i, (r, a0) in enumerate(zip(rs, A)):
        mg = merged(r) if els[a0]['ponto'] in OUTLINE else None
        objs = [dict(kind='shape', pts=m, size=100, details=[]) for m in mg] if mg else r['objs']
        for o in objs:
            a = obj_el(i, o, a0, ov); e = els[a]; c = COR.get(e['cor'], '#999'); outline = e['ponto'] in OUTLINE or r['size'] > 300 or bool(mg)
            vc = COR.get(els[vein_el]['cor'], '#999') if vein_el is not None else c
            if o['kind'] == 'dot':
                x = sum(p[0] for p in o['pts']) / len(o['pts']); y = sum(p[1] for p in o['pts']) / len(o['pts'])
                bw.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="1.3" fill="#1a1a1a"/>'); co.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="2.4" fill="{c}"/>'); continue
            closed = o['kind'] == 'shape'
            bw.append(f'<path d="{d_of(o["pts"], closed)}" fill="none" stroke="#1a1a1a" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"/>')
            for dpts in o.get('details', []): bw.append(f'<path d="{d_of(dpts, False)}" fill="none" stroke="#1a1a1a" stroke-width="0.9"/>')
            if closed and not outline:
                co.append(f'<path d="{d_of(o["pts"], True)}" fill="{c}" stroke="{c}" stroke-width="1.6" stroke-linejoin="round"/>')
            else:
                co.append(f'<path d="{d_of(o["pts"], closed)}" fill="none" stroke="{c}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>')
            for dpts in o.get('details', []): co.append(f'<path d="{d_of(dpts, False)}" fill="none" stroke="{vc if vein_el is not None else "#00000040"}" stroke-width="1.4"/>')
        if label:
            x0, y0, x1, y1 = r['bbox']; lab.append(f'<text x="{(x0 + x1) / 2:.0f}" y="{(y0 + y1) / 2:.0f}" font-size="16" font-family="sans-serif" font-weight="700" fill="#000" stroke="#fff" stroke-width="3" paint-order="stroke">{i}</text>')
    return svg_doc(''.join(bw)), svg_doc(''.join(co) + ''.join(lab), bg='#f6efe3')

# ---------------- simulação ----------------
S = 900; K = S / (2 * RR + 30)  # px por pt
def P(p): return (S / 2 + (p[0] - CX) * K, S / 2 + (p[1] - CY) * K)
rng = np.random.default_rng(3)
def hexrgb(h): h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32)

def fabric():
    y, x = np.mgrid[0:S, 0:S].astype(np.float32)
    weave = (np.sin(x / 1.6 * math.pi) + np.sin(y / 1.6 * math.pi)) * .25 + .5
    slub = cv2.GaussianBlur(rng.normal(0, 1, (S, S)).astype(np.float32), (0, 0), 3) * 5
    img = np.array([239, 231, 214], np.float32)[None, None] + (weave[..., None] - .5) * 10 + slub[..., None] + rng.normal(0, 2.5, (S, S, 1))
    light = 1.03 - 0.08 * np.hypot(x - S * .3, y - S * .25) / S
    return np.clip(img * light[..., None], 0, 255)

class T:
    def __init__(s, img): s.img = img; s.sh = np.zeros(img.shape[:2], np.float32)
    def seg(s, p, q, col, w, tw=True):
        col = hexrgb(col); p = np.array(p, np.float32); q = np.array(q, np.float32); d = q - p; L = float(np.hypot(*d)) + 1e-6; u = d / L; n = np.array([-u[1], u[0]])
        x0, y0 = np.floor(np.minimum(p, q) - w * 2).astype(int); x1, y1 = np.ceil(np.maximum(p, q) + w * 2).astype(int)
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, S - 1), min(y1, S - 1)
        if x1 <= x0 or y1 <= y0: return
        yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32); t = np.clip((xx - p[0]) * u[0] + (yy - p[1]) * u[1], 0, L)
        px, py = p[0] + u[0] * t, p[1] + u[1] * t; dist = np.hypot(xx - px, yy - py); side = (xx - px) * n[0] + (yy - py) * n[1]; r = w / 2
        m = np.clip(r + .5 - dist, 0, 1); sd = np.hypot(xx - px - w * .3, yy - py - w * .4)
        s.sh[y0:y1, x0:x1] = np.maximum(s.sh[y0:y1, x0:x1], np.clip((r * 1.3 - sd) / (r * 1.3), 0, 1) * .5)
        k = np.clip(side / r, -1, 1); light_c = col.mean() > 225
        shade = (0.60 + 0.44 * np.sqrt(np.clip(1 - k * k, 0, 1)) if light_c else 0.74 + 0.34 * np.sqrt(np.clip(1 - k * k, 0, 1))) + 0.1 * k * (n[0] * .6 + n[1] * .8)
        if tw: shade = shade * (0.92 + 0.08 * np.cos((t + side * 1.5) / max(1.6, w * .5) * 2 * math.pi))
        reg = s.img[y0:y1, x0:x1]; s.img[y0:y1, x0:x1] = reg * (1 - m[..., None]) + col[None, None] * shade[..., None] * m[..., None]
    def knot(s, c, col, r):
        col = hexrgb(col); cx, cy = c; x0, y0, x1, y1 = int(cx - r * 2), int(cy - r * 2), int(cx + r * 2) + 1, int(cy + r * 2) + 1
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, S - 1), min(y1, S - 1)
        yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32); dx, dy = xx - cx, yy - cy; d = np.hypot(dx, dy)
        s.sh[y0:y1, x0:x1] = np.maximum(s.sh[y0:y1, x0:x1], np.clip((r * 1.4 - np.hypot(dx - r * .35, dy - r * .45)) / (r * 1.4), 0, 1) * .55)
        m = np.clip(r + .6 - d, 0, 1); z = np.sqrt(np.clip(1 - (d / r) ** 2, 0, 1)); lam = np.clip(.55 + .55 * z + .22 * (-dx * .6 - dy * .8) / r, .35, 1.3)
        sw = .9 + .1 * np.cos(np.arctan2(dy, dx) * 2 + d / r * 5); reg = s.img[y0:y1, x0:x1]; s.img[y0:y1, x0:x1] = reg * (1 - m[..., None]) + col[None, None] * (lam * sw)[..., None] * m[..., None]

def along(pts, step):
    """pontos ao longo da polilinha a cada 'step' px"""
    out = [pts[0]]; acc = 0
    for a, b in zip(pts[:-1], pts[1:]):
        L = math.dist(a, b); t = step - acc
        while t <= L: out.append((a[0] + (b[0] - a[0]) * t / L, a[1] + (b[1] - a[1]) * t / L)); t += step
        acc = (acc + L) % step
    return out

def stitch_line(th, pts, st, col, w):
    pts = [P(p) for p in pts]
    if len(pts) < 2: return
    if st == 'Ponto atrás':
        q = along(pts, w * 3.2)
        for a, b in zip(q[:-1], q[1:]): th.seg(a, b, col, w * .9)
    elif st == 'Ponto corrente':
        q = along(pts, w * 3.0)
        for a, b in zip(q[:-1], q[1:]):
            m = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); dx, dy = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dy) or 1; nx, ny = -dy / L * w * .7, dx / L * w * .7
            th.seg(a, (m[0] + nx, m[1] + ny), col, w * .7); th.seg((m[0] + nx, m[1] + ny), b, col, w * .7); th.seg(a, (m[0] - nx, m[1] - ny), col, w * .7); th.seg((m[0] - nx, m[1] - ny), b, col, w * .7)
    else:  # haste e demais contornos: pontos sobrepostos, com leve inclinação
        q = along(pts, w * 1.6)
        for i in range(len(q) - 2):
            a, b = np.array(q[i]), np.array(q[i + 2]); d = b - a; L = np.linalg.norm(d) or 1; n = np.array([-d[1], d[0]]) / L
            th.seg(a - n * w * .25, b + n * w * .25, col, w * .95)

def stitch_fill(th, pts, st, col, w, col2=None):
    poly = Polygon([P(p) for p in pts]).buffer(0)
    if poly.is_empty or poly.area < 4: return
    # direção: atravessando o lado mais curto da forma
    mrr = poly.minimum_rotated_rectangle; c = list(mrr.exterior.coords)
    e1 = (c[1][0] - c[0][0], c[1][1] - c[0][1]); e2 = (c[2][0] - c[1][0], c[2][1] - c[1][1])
    major = e1 if math.hypot(*e1) >= math.hypot(*e2) else e2; ang = math.atan2(major[1], major[0])
    if st == 'Ponto espinha de peixe': ang += 0.55
    elif st == 'Ponto de mosca': ang += 0.75
    else: ang += math.pi / 2
    ux, uy = math.cos(ang), math.sin(ang); nx, ny = -uy, ux
    cx, cy = poly.centroid.x, poly.centroid.y; R = max(poly.bounds[2] - poly.bounds[0], poly.bounds[3] - poly.bounds[1])
    gap = w * .82; k = -R
    while k <= R:
        ln = LineString([(cx + nx * k - ux * R, cy + ny * k - uy * R), (cx + nx * k + ux * R, cy + ny * k + uy * R)]); inter = poly.intersection(ln)
        geoms = getattr(inter, 'geoms', [inter])
        for g in geoms:
            if g.is_empty or g.geom_type != 'LineString': continue
            (a, b) = g.coords[0], g.coords[-1]
            cc = col
            if col2 is not None:  # degradê: metade de fora na cor clara
                th.seg(a, ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), col2, w); a = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            th.seg(a, b, cc, w)
        k += gap

def lighten(h, f=.45):
    c = hexrgb(h); c = c + (255 - c) * f; return '#%02x%02x%02x' % tuple(int(v) for v in c)

def simulate(rk, rs, A, vein_el, path, ov=None):
    img = fabric(); th = T(img); els = rk['elementos'] + [dict(nome='Folhagem', ponto='Ponto cheio', cor='verde-folha', fios='2 fios')]
    def fios(e):
        m = [int(x) for x in e['fios'].split() if x.isdigit()]; return m[0] if m else 2
    order = sorted(range(len(rs)), key=lambda i: (0 if els[A[i]]['ponto'] in ('Ponto cheio', 'Ponto espinha de peixe', 'Ponto cheio degradê (longo e curto)', 'Ponto caseado') else 1 if els[A[i]]['ponto'] in OUTLINE else 2 if els[A[i]]['ponto'] != 'Nó francês' else 3, i))
    for i in order:
        r = rs[i]; mg = merged(r) if els[A[i]]['ponto'] in OUTLINE else None
        objs = [dict(kind='shape', pts=m, size=100, details=[]) for m in mg] if mg else r['objs']
        for o in objs:
            e = els[obj_el(i, o, A[i], ov)]; st = e['ponto'] if not mg else 'Ponto atrás'; col = COR.get(e['cor'], '#999'); w = (0.23 * fios(e) + 0.1) / 0.3528 * K
            if o['kind'] == 'dot' or (st == 'Nó francês' and o['size'] < 16):
                x = sum(p[0] for p in o['pts']) / len(o['pts']); y = sum(p[1] for p in o['pts']) / len(o['pts'])
                th.knot(P((x, y)), col, max(2.2, w * 1.25)); continue
            if st == 'Nó francês':  # forma maior preenchida de nós
                poly = Polygon(o['pts']).buffer(0); x0, y0, x1, y1 = poly.bounds; stp = 3.2
                for yy in np.arange(y0, y1, stp):
                    for xx in np.arange(x0 + (stp / 2 if int((yy - y0) / stp) % 2 else 0), x1, stp):
                        from shapely.geometry import Point
                        if poly.contains(Point(xx, yy)): th.knot(P((xx, yy)), col, max(2.0, w * 1.1))
                continue
            if o['kind'] == 'line' or st in OUTLINE or o['size'] > 300:
                stitch_line(th, o['pts'] + ([o['pts'][0]] if o['kind'] == 'shape' else []), st, col, w)
            elif st == 'Pontinho pétala (margarida)':
                q = [P(p) for p in o['pts']] + [P(o['pts'][0])]
                for a, b in zip(q[:-1], q[1:]): th.seg(a, b, col, w * .95)
            elif st == 'Rosa tecida (roda)':
                poly = Polygon(o['pts']).buffer(0); cx, cy = poly.centroid.x, poly.centroid.y; R = math.sqrt(poly.area / math.pi)
                pts = [P((cx + math.cos(t) * R * t / 30, cy + math.sin(t) * R * t / 30)) for t in np.linspace(0.5, 30, 240)]
                for a, b in zip(pts[:-1], pts[1:]): th.seg(a, b, col, w * 1.1)
            else:
                stitch_fill(th, o['pts'], st, col, w, lighten(col) if 'degradê' in st else None)
            for dpts in o.get('details', []):
                ve = els[vein_el] if vein_el is not None else e
                stitch_line(th, dpts, 'Ponto atrás' if vein_el is not None else 'Ponto haste', lighten(COR.get(ve['cor'], col), .0) if vein_el is not None else lighten(col, -0.0) if False else COR.get(ve['cor'], col), w * .8)
    sh = cv2.GaussianBlur(th.sh, (0, 0), 1.8)
    out = np.clip(th.img * (1 - 0.0 * sh[..., None]), 0, 255)
    # bastidor
    W2 = S + 80; can = np.zeros((W2, W2, 3), np.float32) + np.array([247, 242, 234], np.float32); o = 40
    yy, xx = np.mgrid[0:W2, 0:W2].astype(np.float32); d = np.hypot(xx - W2 / 2, yy - W2 / 2); Rin = (RR + 9) * K; ring = 16
    inner = d <= Rin; can[o:o + S, o:o + S][inner[o:o + S, o:o + S]] = out[inner[o:o + S, o:o + S]]
    ang = np.arctan2(yy - W2 / 2, xx - W2 / 2); wob = np.sin(ang * 3) * 4; grain = (np.sin((d + wob) / 1.6) * .35 + np.sin((d + wob * 1.7) / 4) * .65) * .5 + .5
    band = (d > Rin) & (d < Rin + ring); rr = (d - Rin) / ring
    wood = np.array([196, 160, 118], np.float32)[None, None] * (0.86 + 0.14 * grain[..., None]) * (0.82 + 0.25 * np.cos((rr - .5) * math.pi))[..., None]
    can[band] = wood[band]; ins = np.clip(1 - (Rin - d) / 7, 0, 1) * inner; can = can * (1 - 0.2 * ins[..., None])
    im = Image.fromarray(np.clip(can, 0, 255).astype(np.uint8)); dr = ImageDraw.Draw(im)
    dr.rounded_rectangle([W2 / 2 - 18, 8, W2 / 2 + 18, 30], 6, fill=(176, 148, 96))
    im = im.resize((640, 640), Image.LANCZOS); im.save(path, quality=84)

def build(rk, overrides=None, sim=True, label=False):
    rs, A, v = assign(rk, overrides)
    bw, co = flat(rk, rs, A, v, label, overrides)
    n = f"{rk['n']:02d}"
    open(f'{OUT}/svg/{n}.svg', 'w').write(bw); open(f'{OUT}/cor/{n}.svg', 'w').write(co)
    if sim: simulate(rk, rs, A, v, f'{OUT}/sim/{n}.jpg', overrides)
    return rs, A

if __name__ == '__main__':
    R = json.load(open('/home/claude/lib/riscos.json')); OV = json.load(open('/home/claude/lib/overrides.json')) if os.path.exists('/home/claude/lib/overrides.json') else {}
    sel = [int(x) for x in sys.argv[1:] if x.isdigit()] or [r['n'] for r in R]
    for rk in R:
        if rk['n'] in sel: build(rk, OV.get(str(rk['n'])), sim='--nosim' not in sys.argv, label='--label' in sys.argv)
    print('ok', len(sel))
