"""Lê o risco vetorial de cada página do livro e agrupa as formas em 'trechos' (runs), na ordem em que foram desenhadas."""
import pymupdf as fitz, json, math

DOC = fitz.open('/home/claude/lib/livro.pdf')

def path_pts(d, n=10):
    """pontos amostrados do caminho (curvas de Bézier amostradas)"""
    pts = []
    for it in d['items']:
        if it[0] == 'l': a, b = it[1], it[2]; pts += [(a.x, a.y), (b.x, b.y)]
        elif it[0] == 'c':
            p0, p1, p2, p3 = it[1:5]
            for k in range(n + 1):
                t = k / n; u = 1 - t
                pts.append((u ** 3 * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t ** 3 * p3.x, u ** 3 * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t ** 3 * p3.y))
        elif it[0] == 're': r = it[1]; pts += [(r.x0, r.y0), (r.x1, r.y0), (r.x1, r.y1), (r.x0, r.y1), (r.x0, r.y0)]
        elif it[0] == 'qu': q = it[1]; pts += [(q.ul.x, q.ul.y), (q.ur.x, q.ur.y), (q.lr.x, q.lr.y), (q.ll.x, q.ll.y), (q.ul.x, q.ul.y)]
    # tira repetidos consecutivos
    out = []
    for p in pts:
        if not out or math.dist(out[-1], p) > 0.05: out.append(p)
    return out

def objects(pno):
    """objetos do risco: shape (fechado, com detalhes internos), line (aberto), dot (pontinho)"""
    dr = DOC[pno - 1].get_drawings(); objs = []
    for d in dr:
        r = d['rect']; w = d.get('width') or 0
        if r.width > 380 and r.height > 380: continue  # círculo do bastidor
        pts = path_pts(d)
        if not pts: continue
        filled = bool(d.get('fill')); size = max(r.width, r.height)
        if filled and d['type'] == 'f' and size < 5:
            objs.append(dict(kind='dot', pts=pts, rect=tuple(r), size=size)); continue
        closed = filled or (len(pts) > 2 and math.dist(pts[0], pts[-1]) < 0.8)
        if not closed and w < 1.2 and objs and objs[-1]['kind'] == 'shape':
            R = objs[-1]['rect']
            if r.x0 >= R[0] - 2 and r.y0 >= R[1] - 2 and r.x1 <= R[2] + 2 and r.y1 <= R[3] + 2:
                objs[-1]['details'].append(pts); continue
        objs.append(dict(kind='shape' if closed else 'line', pts=pts, rect=tuple(r), size=size, details=[], w=w))
    return objs

def runs(objs):
    """trechos: objetos seguidos do mesmo tipo e tamanho parecido (a autora desenhou elemento por elemento)"""
    R = []
    for o in objs:
        if R:
            last = R[-1]; p = last['objs'][-1]
            same = o['kind'] == p['kind'] and (o['kind'] == 'dot' or 0.4 < (o['size'] + 1) / (p['size'] + 1) < 2.5) and bool(o.get('details')) == bool(p.get('details'))
            if same: last['objs'].append(o); continue
        R.append(dict(kind=o['kind'], objs=[o]))
    for r in R:
        xs = [x for o in r['objs'] for x, _ in o['pts']]; ys = [y for o in r['objs'] for _, y in o['pts']]
        r['bbox'] = (min(xs), min(ys), max(xs), max(ys)); r['n'] = len(r['objs']); r['size'] = sum(o['size'] for o in r['objs']) / r['n']
        r['veins'] = any(o.get('details') for o in r['objs'])
    return R

if __name__ == '__main__':
    import sys
    R = json.load(open('/home/claude/lib/riscos.json'))
    for rk in R[:int(sys.argv[1]) if len(sys.argv) > 1 else 10]:
        rs = runs(objects(rk['pagina_risco']))
        print(f"\n{rk['n']:02d} {rk['titulo']} | " + ' / '.join(f"{e['nome']}={e['ponto'].split(' (')[0]}" for e in rk['elementos']))
        print('   ', ' | '.join(f"{r['kind']}x{r['n']}{' v' if r['veins'] else ''} s{r['size']:.0f}" for r in rs))
