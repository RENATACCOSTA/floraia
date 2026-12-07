"""Testes automáticos de qualidade dos pilotos. Cada teste devolve ok, valor medido e critério.
O que depende de olhar humano (beleza, naturalidade fina) é marcado como 'revisão humana'."""
import math, os, json
import numpy as np, cv2
from shapely.geometry import Polygon, LineString, Point
from shapely.ops import unary_union
import pymupdf as fitz
from motor import Tela, CATALOGO, RENDER, hexrgb

def _geoms(el):
    k = RENDER[el['ponto']][0]
    return [(k, (g['poly'] if isinstance(g, dict) else g) if k == 'forma' else g) for g in el['geom']]
def _shape(el, kd, g, grow=0.0):
    w = (0.16 * el['fios'] + 0.10) / 2
    if kd == 'linha':
        if el['ponto'] == 'corrente' and grow <= 0:   # corrente: só o anel das alças, o meio da alça fica vazio
            hw = el.get('params', {}).get('largura_mm', 1.6) / 2; L = LineString(g)
            return L.buffer(hw * 0.9 + w * 0.3).difference(L.buffer(max(0.05, hw * 0.9 - w * 0.6)))
        return LineString(g).buffer(max(0.06, (w * 0.6 if grow == 0 else w) + grow))
    if kd == 'forma': return Polygon(g).buffer(grow)
    if kd == 'margarida':
        lw = el.get('params', {}).get('largura_mm', 1.6) / 2
        return LineString([g[0], g[1]]).buffer((lw * 0.5 if grow == 0 else lw + w) + grow)
    return Point(g).buffer(0.8 + grow)
def _raster(geom, T):
    m = np.zeros((T.size, T.size), np.uint8)
    for g in getattr(geom, 'geoms', [geom]):
        if g.is_empty: continue
        pts = np.array([T.P(p) for p in g.exterior.coords], np.int32); cv2.fillPoly(m, [pts], 1)
        for h in g.interiors: cv2.fillPoly(m, [np.array([T.P(p) for p in h.coords], np.int32)], 0)
    return m.astype(bool)

def rodar(comp, T, pdf, outdir):
    R = {}; els = comp['elementos']
    thread = T.cov                                              # cobertura exata registrada pelo motor a cada fio
    # 1. fidelidade risco ↔ simulação
    need = unary_union([_shape(e, k, g, -0.25 if k == 'forma' else 0) for e in els for k, g in _geoms(e) if e['ponto'] != 'paralelo' and not (k == 'margarida' and not e.get('params', {}).get('cheia'))])
    allow = unary_union([_shape(e, k, g, 0.9) for e in els for k, g in _geoms(e)])
    mn, ma = _raster(need, T), _raster(allow, T)
    recall = float((thread & mn).sum() / max(1, mn.sum())); precision = float((thread & ma).sum() / max(1, thread.sum()))
    R['fidelidade'] = dict(ok=recall >= 0.85 and precision >= 0.97, valor=f'cobertura do risco {recall:.0%} · fios fora do risco {1 - precision:.1%}',
                           criterio='≥ 85% das áreas do risco bordadas (o ponto paralelo deixa vãos de propósito e fica fora da conta) e ≤ 3% de fio fora do traço (com 0,9 mm de folga)')
    # 2. cores ↔ elementos (no espaço Lab, ignorando o brilho que a sombra muda)
    lab = cv2.cvtColor(np.clip(T.img, 0, 255).astype(np.uint8), cv2.COLOR_RGB2LAB).astype(np.float32)
    def ab(h): return cv2.cvtColor(np.uint8([[hexrgb(h)]]), cv2.COLOR_RGB2LAB)[0, 0].astype(np.float32)
    bad = []; own = {}
    for e in els:
        m = _raster(unary_union([_shape(e, k, g, -0.15) for k, g in _geoms(e)]), T) & thread
        if m.sum() < 12: bad.append(f"{e['nome']}: pouca área medida"); continue
        px = lab[m]; px = px[px[:, 0] >= np.percentile(px[:, 0], 60)]   # o miolo iluminado do fio mostra a cor; as bordas são sombra
        med = np.median(px, axis=0); tgt = ab(e['cor'])
        def hc(v): a, b = v[1] - 128, v[2] - 128; return math.degrees(math.atan2(b, a)) % 360, math.hypot(a, b)
        hm, cm = hc(med); ht, ct = hc(tgt)
        if ct < 10: err = 0 if cm < 14 else cm - 14      # cor neutra (branco, grafite): tem de continuar neutra
        else:
            dh = abs((hm - ht + 180) % 360 - 180); err = dh if 0.45 <= cm / ct <= 1.6 else 99
        own[e['id']] = round(err, 1)
        if err > 15: bad.append(f"{e['nome']}: matiz desviou {err:.0f}°")
    R['cores'] = dict(ok=not bad, valor='; '.join(bad) if bad else 'todas as partes na cor da ficha (maior desvio de matiz %.0f°)' % max(own.values()), criterio='matiz do fio a ≤ 15° da cor da ficha (brancos e cinzas continuam neutros), medido no miolo iluminado do fio')
    # 3. pontos ↔ instruções
    logged = dict(T.log); prob = [e['id'] for e in els if logged.get(e['id']) != e['ponto'] or e['ponto'] not in CATALOGO]
    R['pontos'] = dict(ok=not prob, valor='o ponto desenhado de cada parte é o mesmo do passo a passo' if not prob else 'divergências: ' + ', '.join(prob),
                       criterio='registro do motor = ponto do passo a passo, para cada parte')
    # 4. linhas auxiliares no risco (PDF)
    doc = fitz.open(pdf); aux = []; tiny = 0
    for pi, pg in enumerate(doc):
        cx, cy = pg.rect.width / 2, pg.rect.height / 2 + 20; circ = (140, 190)[pi] / 2 * 72 / 25.4
        for dw in pg.get_drawings():
            gray = dw.get('color') and abs(dw['color'][0] - dw['color'][1]) < .01 and dw['color'][0] > .4
            if gray: continue
            for it in dw['items']:
                if it[0] == 'l':
                    a, b = it[1], it[2]
                    if math.dist((a.x, a.y), (b.x, b.y)) < 0.25 * 72 / 25.4 and (dw.get('width') or 0) > 0.1: tiny += 1
                    for p in (a, b):
                        if math.dist((p.x, p.y), (cx, cy)) > circ + 0.5 and p.y < 760: aux.append(1)
    R['linhas_auxiliares'] = dict(ok=not aux, valor=f'{len(aux)} traços fora do círculo · {tiny} micro-segmentos (normais em curvas)', criterio='nenhum traço preto fora do círculo do risco; o círculo pontilhado é o único guia')
    # 5. sobreposições indevidas entre formas de partes diferentes
    shapes = [(e['id'], Polygon(g).buffer(0)) for e in els for k, g in _geoms(e) if k == 'forma']
    ov = []
    for i in range(len(shapes)):
        for j in range(i + 1, len(shapes)):
            (a, A), (b, B) = shapes[i], shapes[j]
            if a == b: continue
            inter = A.intersection(B).area
            if inter / max(1e-6, min(A.area, B.area)) > 0.03: ov.append(f'{a}×{b}')
    R['sobreposicoes'] = dict(ok=not ov, valor='nenhuma' if not ov else ', '.join(sorted(set(ov))[:6]), criterio='formas preenchidas de partes diferentes não se cobrem mais de 3%')
    # 6. composição (aproximação automática; a naturalidade fina é revisão humana)
    allg = unary_union([_shape(e, k, g) for e in els for k, g in _geoms(e)]); minx, miny, maxx, maxy = allg.bounds
    margin = 70 - max(math.hypot(x, y) for g in getattr(allg, 'geoms', [allg]) for x, y in g.exterior.coords)
    cen = math.hypot(allg.centroid.x, allg.centroid.y)
    R['composicao'] = dict(ok=margin >= 5 and cen <= 14, valor=f'margem até o círculo {margin:.1f} mm · centro visual a {cen:.1f} mm do centro', criterio='≥ 5 mm de margem e equilíbrio a ≤ 14 mm do centro; naturalidade: revisão humana')
    # 7–8. impressão A4 e dimensões reais
    dims = []
    for pi, pg in enumerate(doc):
        a4 = abs(pg.rect.width - 595.28) < 1 and abs(pg.rect.height - 841.89) < 1; diam = None
        for dw in pg.get_drawings():
            if dw.get('dashes') and dw.get('dashes') != '[] 0': diam = dw['rect'].width / (72 / 25.4)
        dims.append((a4, diam))
    okd = all(a for a, _ in dims) and dims[0][1] and abs(dims[0][1] - 140) < 0.6 and dims[1][1] and abs(dims[1][1] - 190) < 0.6
    R['impressao_a4'] = dict(ok=bool(okd), valor=f"A4 nas 2 páginas · círculo medido {dims[0][1]:.1f} mm (bastidor 15) e {dims[1][1]:.1f} mm (bastidor 20)", criterio='página A4; círculo de 140 ± 0,6 mm e 190 ± 0,6 mm medido no PDF')
    # 9. viabilidade manual
    issues = []
    for e in els:
        for k, g in _geoms(e):
            if k == 'forma' and e['ponto'] == 'cheio':
                c = list(Polygon(g).minimum_rotated_rectangle.exterior.coords); wmin = min(math.dist(c[0], c[1]), math.dist(c[1], c[2]))
                if wmin > CATALOGO['cheio']['params']['largura_max_mm'] + 0.5: issues.append(f"{e['nome']}: cheio com {wmin:.1f} mm de largura")
            if k == 'forma' and Polygon(g).area < 1.2: issues.append(f"{e['nome']}: forma pequena demais")
        if e['ponto'] == 'no_frances':
            pts = [g for k, g in _geoms(e)]; dmin = min((math.dist(a, b) for i, a in enumerate(pts) for b in pts[i + 1:]), default=9)
            if dmin < 1.4: issues.append(f"{e['nome']}: nós a {dmin:.1f} mm")
    ncol = len({e['cor'] for e in els})
    if ncol > 8: issues.append(f'{ncol} cores')
    R['execucao_manual'] = dict(ok=not issues, valor=('; '.join(issues) if issues else f'cheio até 8 mm, nós ≥ 1,4 mm, {ncol} cores'), criterio='cheio ≤ 8 mm de largura, nós espaçados ≥ 1,4 mm, formas ≥ 1,2 mm², até 8 cores')
    # 10. desempenho no celular
    sizes = {f: os.path.getsize(os.path.join(outdir, f)) for f in os.listdir(outdir) if f.endswith(('.jpg', '.pdf'))}
    big = {f: s for f, s in sizes.items() if s > 600_000}
    R['celular'] = dict(ok=not big, valor=', '.join(f'{f} {s // 1024} KB' for f, s in sorted(sizes.items())), criterio='cada imagem ou PDF ≤ 600 KB')
    return R
