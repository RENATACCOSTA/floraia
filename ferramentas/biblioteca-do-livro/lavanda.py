"""Risco 03 Lavanda, versão enriquecida (inspirada no estilo dos exemplos enviados, sem copiar nenhum):
botões mais cheios (um botão extra no centro de cada par), folhinhas em ponto cheio nas hastes de baixo,
dois tons de lilás (lilás puro embaixo, lilás mesclado com branco nas pontas)."""
import json, math, os
import numpy as np
import pymupdf as fitz
from PIL import Image, ImageDraw
from shapely.geometry import Polygon, LineString, Point
from shapely.affinity import rotate, translate, scale
from assign import assign
import render as R
from render import COR, P, S, K, RR, CX, CY, stitch_line, lighten, d_of, svg_doc
from render_cheio import TC, satin, fios

OUT = '/home/claude/lib/out/v03'; os.makedirs(OUT, exist_ok=True)
rk = [x for x in json.load(open('/home/claude/lib/riscos.json')) if x['n'] == 3][0]
ov = json.load(open('/home/claude/lib/overrides.json')).get('3')
rs, A, _ = assign(rk, ov)
stems = [o['pts'] for i, r in enumerate(rs) if A[i] == 0 for o in r['objs']]
buds = [o['pts'] for i, r in enumerate(rs) if A[i] == 1 and r['n'] == 15 for o in r['objs']]
bow = [o['pts'] for i, r in enumerate(rs) if A[i] == 2 for o in r['objs']]
small = [o['pts'] for i, r in enumerate(rs) if A[i] == 1 and r['n'] != 15 for o in r['objs']]  # brilhinhos e miolo do laço
bowU = Polygon(bow[0]).buffer(0)
for b in bow[1:]: bowU = bowU.union(Polygon(b).buffer(0))
bowU = bowU.union(Polygon(small[0]).buffer(0))

def x_at(st, y):
    ls = LineString(st); h = LineString([(0, y), (600, y)]); p = ls.intersection(h)
    return (p.x if p.geom_type == 'Point' else list(p.geoms)[0].x) if not p.is_empty else None

def leaf(base, ang, L=25, W=7.4):
    """folhinha amendoada saindo da haste; ang em graus (0 = direita, cresce no sentido horário na tela)"""
    t = np.linspace(0, math.pi, 14)
    top = [(L * (1 - math.cos(a)) / 2, W / 2 * math.sin(a) ** 0.9) for a in t]
    pts = top + [(x, -y) for x, y in top[::-1]][1:]
    pg = Polygon(pts); pg = rotate(pg, ang, origin=(0, 0)); pg = translate(pg, *base)
    return pg

# folhas: hastes de fora só para o lado de fora enquanto o laço está perto; abaixo do laço, dos dois lados
leaves = []
stems_sorted = sorted(stems, key=lambda s: np.mean([p[0] for p in s]))
for si, st in enumerate(stems_sorted):
    ys = [398, 428, 458] if si != 1 else [462]
    for k, y in enumerate(ys):
        x = x_at(st, y)
        if x is None: continue
        for side in (-1, 1):
            # inclinação: folhas apontando para cima (como nos ramos de lavanda), alternando um pouco
            ang = -90 + side * (52 if k % 2 == 0 else 46)
            lf = leaf((x + side * .8, y - 1 + (2 if side > 0 else 0)), ang)
            if lf.intersects(bowU.buffer(3)): continue
            if any(lf.intersects(o.buffer(1.5)) for o in leaves): continue
            leaves.append(lf)

# botão extra no centro de cada par (fica sobre a haste, apontando para cima)
def bud_axis(pg):
    c = list(pg.minimum_rotated_rectangle.exterior.coords)
    e = [(c[i], c[i + 1]) for i in range(4)]; a, b = max(e[:2], key=lambda s: math.dist(*s))
    m1 = ((c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2)
    return math.atan2(b[1] - a[1], b[0] - a[0]), math.dist(a, b)
extra = []
for st in stems_sorted:
    bb = [Polygon(b).buffer(0) for b in buds if LineString(st).distance(Polygon(b)) < 8]
    rows = {}
    for b in bb: rows.setdefault(round(b.centroid.y / 6), []).append(b)
    for key, grp in rows.items():
        if len(grp) != 2: continue
        y = min(g.bounds[1] for g in grp) - 1.5; x = x_at(st, y + 8)
        if x is None: continue
        L, W = 12.5, 6.0; t = np.linspace(0, math.pi, 12)
        top = [(L * (1 - math.cos(a)) / 2, W / 2 * math.sin(a)) for a in t]; pts = top + [(xx, -yy) for xx, yy in top[::-1]][1:]
        # inclina junto com a haste
        ys = [p[1] for p in st]; top_pt = st[int(np.argmin(ys))]; bot = st[int(np.argmax(ys))]
        sa = math.degrees(math.atan2(top_pt[1] - bot[1], top_pt[0] - bot[0]))
        extra.append(translate(rotate(Polygon(pts), sa, origin=(0, 0)), x, y + 9))

new_shapes = leaves + extra
json.dump(dict(folhas=[list(l.exterior.coords) for l in leaves], botoes=[list(e.exterior.coords) for e in extra]), open(f'{OUT}/acrescimos.json', 'w'))

# ---------- risco limpo (SVG) e PDF com os acréscimos ----------
def bw_svg():
    s = []
    for st in stems: s.append(f'<path d="{d_of(st, False)}" fill="none" stroke="#1a1a1a" stroke-width="1.3" stroke-linecap="round"/>')
    for pg in [Polygon(b) for b in buds + bow + small] + new_shapes:
        s.append(f'<path d="{d_of(list(pg.exterior.coords), True)}" fill="none" stroke="#1a1a1a" stroke-width="1.3" stroke-linejoin="round"/>')
    return svg_doc(''.join(s))
open(f'{OUT}/03-v2.svg', 'w').write(bw_svg())

src = fitz.open('/home/claude/lib/livro.pdf'); doc = fitz.open(); doc.insert_pdf(src, from_page=rk['pagina_risco'] - 1, to_page=rk['pagina_risco'] - 1); pg = doc[0]
for sh in new_shapes:
    pts = [fitz.Point(x, y) for x, y in sh.exterior.coords]
    pg.draw_polyline(pts, color=(0, 0, 0), fill=(1, 1, 1), width=1.4, closePath=True)
x0, y = 36, 548; Lr = 141.732
pg.draw_line((x0, y), (x0 + Lr, y), color=(0, 0, 0), width=.8)
for k in range(6): pg.draw_line((x0 + k * Lr / 5, y), (x0 + k * Lr / 5, y - (6 if k in (0, 5) else 3)), color=(0, 0, 0), width=.6)
pg.insert_text((x0, y - 9), 'Confira: este traço tem 5 cm', fontsize=7, fontname='helv')
pg.insert_text((x0 + Lr + 14, y - 2), 'Jardim de Pontos · Risco 03 · Lavanda (versão enriquecida: folhinhas e botões extras) · imprima em escala 100%', fontsize=6.5, fontname='helv')
doc.save(f'{OUT}/03-v2.pdf', garbage=4, deflate=True)

# ---------- simulação ----------
LIL = COR['lilás']; LIL_MIX = lighten(LIL, .38)  # 1 fio lilás + 1 fio branco na mesma agulha
VM = COR['verde-musgo']
def lazy_daisy(th, pg_pt, col, w, base_hint):
    """pontinho pétala (margarida) cheio: alça grossa + ponto reto no meio, com sombra"""
    c = list(pg_pt.minimum_rotated_rectangle.exterior.coords)
    s1, s2 = (c[0], c[1]), (c[1], c[2]); maj = s1 if math.dist(*s1) >= math.dist(*s2) else s2
    ang = math.atan2(maj[1][1] - maj[0][1], maj[1][0] - maj[0][0]); L = math.dist(*maj)
    cx, cy = pg_pt.centroid.x, pg_pt.centroid.y; ux, uy = math.cos(ang), math.sin(ang)
    a = (cx - ux * L / 2, cy - uy * L / 2); b = (cx + ux * L / 2, cy + uy * L / 2)
    if math.dist(a, base_hint) > math.dist(b, base_hint): a, b = b, a  # a = base (perto da haste)
    ux, uy = (b[0] - a[0]) / L, (b[1] - a[1]) / L; nx, ny = -uy, ux
    Wd = min(math.dist(*s1), math.dist(*s2)) * .5
    px = Polygon([P(p) for p in pg_pt.exterior.coords]).buffer(0)
    satin(th, px, col, w * .8, petal=True)  # o miolo da alça bem cheio (ponto reto + enchimento)
    dk = '#%02x%02x%02x' % tuple(int(v) for v in R.hexrgb(col) * .80)
    loop = [(a[0] + ux * L * t + nx * Wd * math.sin(math.pi * t) ** .8 * sd, a[1] + uy * L * t + ny * Wd * math.sin(math.pi * t) ** .8 * sd)
            for sd in (1, -1) for t in (np.linspace(0, 1, 9) if sd == 1 else np.linspace(1, 0, 9))]
    q = [P(p) for p in loop]
    th.soft = True
    for p1, p2 in zip(q[:-1], q[1:]): th.seg(p1, p2, dk, w * .7)  # a alça do pontinho pétala
    th.soft = False
    tip = P((a[0] + ux * L * 1.0, a[1] + uy * L * 1.0)); th.seg(P((a[0] + ux * L * .9, a[1] + uy * L * .9)), tip, dk, w * .7)

def simulate(path):
    img = R.fabric(); th = TC(img); w2 = (0.23 * 2 + .1) / .3528 * K; w3 = (0.23 * 3 + .1) / .3528 * K
    for st in stems: stitch_line(th, st, 'Ponto haste', VM, w2)
    for lf in leaves: satin(th, Polygon([P(p) for p in lf.exterior.coords]).buffer(0), VM, w2, petal=True)
    for b in bow: satin(th, Polygon([P(p) for p in b]).buffer(0), COR['rosa-antigo'], w2)
    allb = [(Polygon(b).buffer(0), False) for b in buds] + [(e, True) for e in extra]
    ytop = min(p.bounds[1] for p, _ in allb); ybot = max(p.bounds[3] for p, _ in allb)
    rng = np.random.default_rng(7)
    for pgb, ex in sorted(allb, key=lambda t: -t[0].centroid.y):  # de baixo para cima: os de cima ficam por cima
        st = min(stems, key=lambda s: LineString(s).distance(pgb)); bh = LineString(st).interpolate(LineString(st).project(pgb.centroid))
        f = (pgb.centroid.y - ytop) / (ybot - ytop)  # 0 = ponta, 1 = base
        col = LIL_MIX if (f < .32 or (f < .5 and rng.random() < .5)) else LIL
        lazy_daisy(th, pgb, col, w3 if not ex else w2 * 1.05, (bh.x, bh.y - (6 if ex else 0)) if not ex else (pgb.centroid.x, pgb.bounds[3]))
    for sm in small:
        pp = Polygon(sm).buffer(0); x, y = pp.centroid.x, pp.centroid.y
        if pp.area > 150: th.knot(P((x, y)), LIL, w3 * 1.8)  # miolo do laço
        else:  # brilhinho em ponto cheio
            satin(th, Polygon([P(p) for p in sm]).buffer(0), LIL_MIX, w2 * .8)
    out = np.clip(th.img, 0, 255)
    W2 = S + 80; can = np.zeros((W2, W2, 3), np.float32) + np.array([247, 242, 234], np.float32); o = 40
    yy, xx = np.mgrid[0:W2, 0:W2].astype(np.float32); d = np.hypot(xx - W2 / 2, yy - W2 / 2); Rin = (RR + 9) * K; ring = 16
    inner = d <= Rin; can[o:o + S, o:o + S][inner[o:o + S, o:o + S]] = out[inner[o:o + S, o:o + S]]
    ang = np.arctan2(yy - W2 / 2, xx - W2 / 2); wob = np.sin(ang * 3) * 4; grain = (np.sin((d + wob) / 1.6) * .35 + np.sin((d + wob * 1.7) / 4) * .65) * .5 + .5
    band = (d > Rin) & (d < Rin + ring); rr = (d - Rin) / ring
    wood = np.array([196, 160, 118], np.float32)[None, None] * (0.86 + 0.14 * grain[..., None]) * (0.82 + 0.25 * np.cos((rr - .5) * math.pi))[..., None]
    can[band] = wood[band]; ins = np.clip(1 - (Rin - d) / 7, 0, 1) * inner; can = can * (1 - 0.2 * ins[..., None])
    im = Image.fromarray(np.clip(can, 0, 255).astype(np.uint8)); ImageDraw.Draw(im).rounded_rectangle([W2 / 2 - 18, 8, W2 / 2 + 18, 30], 6, fill=(176, 148, 96))
    im.resize((640, 640), Image.LANCZOS).save(path, quality=86)

def color_svg():
    s = []
    for st in stems: s.append(f'<path d="{d_of(st, False)}" fill="none" stroke="{VM}" stroke-width="2.4" stroke-linecap="round"/>')
    for lf in leaves: s.append(f'<path d="{d_of(list(lf.exterior.coords), True)}" fill="{VM}"/>')
    for b in bow: s.append(f'<path d="{d_of(b, True)}" fill="{COR["rosa-antigo"]}" stroke="{COR["rosa-antigo"]}" stroke-width="1"/>')
    allb = [Polygon(b) for b in buds] + extra; ytop = min(p.bounds[1] for p in allb); ybot = max(p.bounds[3] for p in allb)
    for pgb in allb:
        f = (pgb.centroid.y - ytop) / (ybot - ytop); c = LIL_MIX if f < .4 else LIL
        s.append(f'<path d="{d_of(list(pgb.exterior.coords), True)}" fill="{c}" stroke="#7d6596" stroke-width=".5"/>')
    for sm in small: s.append(f'<path d="{d_of(sm, True)}" fill="{LIL}"/>')
    return svg_doc(''.join(s), bg='#f6efe3')

if __name__ == '__main__':
    simulate(f'{OUT}/03-v2.jpg'); open(f'{OUT}/03-v2-c.svg', 'w').write(color_svg())
    print('folhas', len(leaves), 'botões extras', len(extra))
