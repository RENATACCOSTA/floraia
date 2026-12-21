"""Simulação digital de como fica o bordado, a partir do risco (linhas) e da ficha de pontos e cores da Renata.
Não é foto: é uma prévia desenhada por computador, rotulada como tal no app."""
import sys, re, math, json
sys.path.insert(0, '/home/claude/cb/tools')
import numpy as np, cv2
from PIL import Image
import cartao as C

FLOR = r'flor|p[ée]tal|rosa|margarid|tulip|lavand|hort[êe]n|papoul|girass|bot[ãa]o|bot[õo]es|cam[ée]lia|lírio|lirio|cerejeira|peônia|peonia|violet|campânul|buqu|guirlanda de flores|coroa de flores'
FOLHA = r'folh|caule|haste|ramo|galho|grama|eucalip|talo|cabo|vegeta|samambai|capim|pinheir|azevinho'
MIOLO = r'miolo|centro|n[óo]|bolinh|semente|frutinh|pólen|polen|ponto de luz|pingo|estrel'

def rgb(h): h = h.lstrip('#'); return np.array([int(h[i:i+2], 16) for i in (0, 2, 4)], np.float32)

def simular(risco_png, elementos, cores_hex, overrides=None, dados=False):
    g = np.asarray(Image.open(risco_png).convert('L').resize((1200, 1200), Image.LANCZOS))
    S = 1200; yy, xx = np.mgrid[:S, :S]; dentro = np.hypot(xx - 600, yy - 600) < 565
    tinta = (g < 170) & dentro
    tinta = cv2.morphologyEx(tinta.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    # cores da ficha
    els = [(e.get('nome', ''), cores_hex.get(e.get('cor', ''), None)) for e in elementos]
    def cor_de(rx, padrao):
        for n, c in els:
            if c is not None and re.search(rx, n.lower()): return c
        return padrao
    tem_bot = any(re.search(FLOR, n.lower()) or re.search(FOLHA, n.lower()) for n, _ in els)
    c_flor = cor_de(FLOR, rgb('#d79a9e')); c_folha = cor_de(FOLHA, rgb('#6f9a52')); c_miolo = cor_de(MIOLO, rgb('#f2d16b'))
    lista = [c for _, c in els if c is not None] or [rgb('#c56a48'), rgb('#6f9a52'), rgb('#f2d16b')]
    escura = min(lista, key=lambda c: c.sum())
    # regiões fechadas
    livre = ((cv2.dilate(tinta, np.ones((3, 3), np.uint8)) == 0) & dentro).astype(np.uint8)
    n, lab, st, cen = cv2.connectedComponentsWithStats(livre, connectivity=4)
    borda = set(np.unique(lab[(np.hypot(xx - 600, yy - 600) > 555) & (np.hypot(xx - 600, yy - 600) < 565)]))
    reg = []
    for i in range(1, n):
        a = st[i, 4]
        if i in borda or a < 60 or a > 160000: continue
        m = (lab == i).astype(np.uint8)
        cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE); p = cv2.arcLength(cs[0], True)
        circ = 4 * math.pi * a / (p * p + 1e-6)
        mu = cv2.moments(m, True); th = 0.5 * math.atan2(2 * mu['mu11'], mu['mu20'] - mu['mu02'])
        l1 = mu['mu20'] + mu['mu02']; l2 = math.sqrt(4 * mu['mu11'] ** 2 + (mu['mu20'] - mu['mu02']) ** 2)
        el = math.sqrt((l1 + l2) / max(l1 - l2, 1e-6))
        tipo = 'no' if (a < 1400 and circ > 0.5) else 'cheio'
        reg.append(dict(i=i, a=a, th=th, el=el, tipo=tipo))
    nos = np.isin(lab, [r['i'] for r in reg if r['tipo'] == 'no']).astype(np.uint8)
    dist_no = cv2.distanceTransform(1 - nos, cv2.DIST_L2, 5) if nos.any() else np.full((S, S), 999, np.float32)
    # pontas de traço soltas dentro de uma região = nervura de folha
    from skimage.morphology import skeletonize
    sk = skeletonize(tinta > 0).astype(np.uint8)
    viz = cv2.filter2D(sk, -1, np.ones((3, 3), np.float32)) * sk
    ey, ex = np.nonzero(viz == 2)
    dil = cv2.dilate(lab.astype(np.float32), np.ones((7, 7), np.uint8)).astype(np.int32)
    nerv = {}
    for y, x in zip(ey, ex):
        v = dil[y, x]
        if v: nerv[v] = nerv.get(v, 0) + 1
    ANIMAL = r'p[áa]ssar|borbolet|abelh|gat|coelh|peix|joaninh|raposa|urso|cachorr|ave|beija|coruja|caracol|libélula|libelula|baleia|cavalo|ovelh|asa'
    c_animal = cor_de(ANIMAL, None)
    c_baga = cor_de(r'frut|baga|cereja|berr|bolinh|semente', c_miolo)
    for r in reg:
        m = (lab == r['i']).astype(np.uint8)
        cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE); c0 = max(cs, key=cv2.contourArea)
        r['sol'] = r['a'] / (cv2.contourArea(cv2.convexHull(c0)) + 1e-6); r['nerv'] = nerv.get(r['i'], 0)
    OV = overrides or {}
    k = 0
    for r in sorted(reg, key=lambda r: -r['a']):
        if r['tipo'] == 'no': r['cor'] = c_miolo if tem_bot else lista[-1]; continue
        m = lab == r['i']
        cy_, cx_ = np.argwhere(m).mean(0)
        hit = [c[3] for c in OV.get('c', []) if math.hypot(cx_ - c[0], cy_ - c[1]) <= c[2] and (r['a'] <= 52000 or c[3] in ('baga', 'animal'))]
        if hit:
            r['cor'] = {'flor': c_flor, 'folha': c_folha, 'baga': c_baga, 'animal': c_animal if c_animal is not None else c_flor, 'miolo': c_miolo, 'escura': escura}[hit[0]]
            continue
        if r['a'] > 52000: r['cor'] = None; continue
        if str(r['i']) in OV:
            r['cor'] = OV[str(r['i'])] if not isinstance(OV[str(r['i'])], str) else {'flor': c_flor, 'folha': c_folha, 'baga': c_baga, 'animal': c_animal if c_animal is not None else escura, 'miolo': c_miolo, 'escura': escura, 'nada': None}[OV[str(r['i'])]]
            if isinstance(OV[str(r['i'])], int): r['cor'] = lista[OV[str(r['i'])] % len(lista)]
            continue
        if tem_bot:
            if dist_no[m].min() < 45: cl = 'flor'
            elif r['nerv'] and r['el'] > 1.4 and r['a'] > 800: cl = 'folha'
            elif r['el'] >= 2.2 and r['sol'] > 0.85: cl = 'folha'
            elif c_animal is not None and r['a'] > 9000 and r['sol'] > 0.6: cl = 'animal'
            else: cl = OV.get('padrao', 'flor')
            r['cor'] = {'flor': c_flor, 'folha': c_folha, 'baga': c_baga, 'animal': c_animal}[cl]
        else:
            r['cor'] = lista[k % len(lista)]; k += 1
    # desenho
    out = np.full((S, S, 3), 255, np.float32); rng = np.random.default_rng(7)
    reg = [r for r in reg if r.get('cor') is not None]
    for r in reg:
        m = lab == r['i']; base = r['cor']
        if r['tipo'] == 'no':
            ys, xs = np.nonzero(m)
            for _ in range(max(1, len(xs) // 26)):
                j = rng.integers(len(xs)); c = tuple(float(v) for v in base * rng.uniform(.82, 1.0))
                cv2.circle(out, (int(xs[j]), int(ys[j])), 4, tuple(float(v) for v in base * .6), -1, cv2.LINE_AA)
                cv2.circle(out, (int(xs[j]), int(ys[j])), 3, c, -1, cv2.LINE_AA)
            continue
        th = r['th']; u = xx * math.cos(th) + yy * math.sin(th)
        listra = 0.5 + 0.5 * np.cos(u * 2 * math.pi / 4.2)
        d = cv2.distanceTransform(m.astype(np.uint8), cv2.DIST_L2, 3); borda_esc = np.clip(d / 6, 0, 1)
        f = (0.70 + 0.22 * listra) * (0.86 + 0.14 * borda_esc)
        out[m] = (base[None, :] * f[m][:, None])
    # linhas em ponto haste: cor da região vizinha, ou caule/escura
    rotulo_cor = np.zeros((S, S, 3), np.float32); tem = np.zeros((S, S), np.uint8)
    for r in reg:
        if r['tipo'] == 'no': continue
        m = (lab == r['i']).astype(np.uint8); rotulo_cor[m > 0] = r['cor']; tem |= m
    # propaga a cor das regiões para as linhas próximas (até 7 px)
    dist, idx = cv2.distanceTransformWithLabels(1 - tem, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    pos = np.zeros((idx.max() + 1, 2), np.int32); ys, xs = np.nonzero(tem == 1)
    pos[idx[ys, xs]] = np.stack([ys, xs], 1)
    linha = cv2.dilate(tinta, np.ones((2, 2), np.uint8)) > 0
    ly, lx = np.nonzero(linha)
    viz = dist[ly, lx] < 7
    padrao = c_folha if tem_bot else escura
    cores = np.tile(padrao, (len(ly), 1))
    py, px = pos[idx[ly, lx]].T
    cores[viz] = rotulo_cor[py[viz], px[viz]] * 0.72
    if dados:
        return dict(lab=lab, reg=reg, ly=ly, lx=lx, cores=cores, tinta=tinta)
    torc = 0.82 + 0.18 * (0.5 + 0.5 * np.cos((lx + ly) * 2 * math.pi / 7.0))
    out[ly, lx] = cores * torc[:, None]
    img = Image.fromarray(out.clip(0, 255).astype(np.uint8))
    return img

def cartoes(img):
    """Prévia grande (simulação) e cartão da grade, no mesmo bastidor dos demais."""
    o = C.montar(C.de_branco(img))
    return Image.fromarray(o)
