"""Simulação digital de como fica o bordado, a partir do risco (linhas) e da ficha de pontos e cores da Renata.
Não é foto: é uma prévia desenhada por computador, rotulada como tal no app."""
import sys, re, math, json
sys.path.insert(0, '/home/claude/cb/tools')
import numpy as np, cv2
from PIL import Image
import cartao as C

FLOR = r'flor|p[ée]tal|rosa|margarid|tulip|lavand|hort[êe]n|papoul|girass|bot[ãa]o|bot[õo]es|cam[ée]lia|lírio|lirio|cerejeira|peônia|peonia|violet|campânul|buqu|guirlanda de flores|coroa de flores'
FOLHA = r'folh|caule|haste|ramo|galho|grama|eucalip|talo|cabo|vegeta|samambai|capim|pinheir|azevinho|cact|agave|suculent|trevo|musgo'
MIOLO = r'miolo|centro|n[óo]|bolinh|semente|frutinh|pólen|polen|ponto de luz|pingo|estrel'

def rgb(h): h = h.lstrip('#'); return np.array([int(h[i:i+2], 16) for i in (0, 2, 4)], np.float32)

def simular(risco_png, elementos, cores_hex, overrides=None, dados=False):
    g = np.asarray(Image.open(risco_png).convert('L').resize((1200, 1200), Image.LANCZOS))
    S = 1200; yy, xx = np.mgrid[:S, :S]; dentro = np.hypot(xx - 600, yy - 600) < 565
    tinta = (g < 170) & dentro
    tinta = cv2.morphologyEx(tinta.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    for pl in (overrides or {}).get('fechar', []):   # fecha a base de folhas abertas no risco (só na simulação)
        cv2.polylines(tinta, [np.array(pl, np.int32)], False, 1, 4, cv2.LINE_AA)
    # cores da ficha
    els = [(e.get('nome', ''), cores_hex.get(e.get('cor', ''), None)) for e in elementos]
    def cor_de(rx, padrao):
        for n, c in els:
            if c is not None and re.search(rx, n.lower()): return c
        return padrao
    tem_bot = any(re.search(FLOR, n.lower()) or re.search(FOLHA, n.lower()) for n, _ in els)
    c_folha = cor_de(FOLHA, rgb('#6f9a52')); c_miolo = cor_de(MIOLO, rgb('#f2d16b'))
    # sem flor na ficha (trevos, samambaia, eucalipto...): o que não for classificado fica verde, nunca rosa inventado
    c_flor = cor_de(FLOR, c_folha)
    c_caule = cor_de(r'caule|haste|ramo|talo|galho', c_folha)
    lista = [c for _, c in els if c is not None] or [rgb('#c56a48'), rgb('#6f9a52'), rgb('#f2d16b')]
    escura = min(lista, key=lambda c: c.sum())
    # regiões fechadas
    livre = ((cv2.dilate(tinta, np.ones((3, 3), np.uint8)) == 0) & dentro).astype(np.uint8)
    n, lab, st, cen = cv2.connectedComponentsWithStats(livre, connectivity=4)
    borda = set(np.unique(lab[(np.hypot(xx - 600, yy - 600) > 555) & (np.hypot(xx - 600, yy - 600) < 565)]))
    incl = {int(lab[y, x]) for x, y in (overrides or {}).get('incluir', [])}   # áreas abertas junto ao aro que são desenho
    reg = []
    for i in range(1, n):
        a = st[i, 4]
        if (i in borda and i not in incl) or a < 60 or a > 450000: continue
        m = (lab == i).astype(np.uint8)
        cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE); p = cv2.arcLength(cs[0], True)
        circ = 4 * math.pi * a / (p * p + 1e-6)
        mu = cv2.moments(m, True); th = 0.5 * math.atan2(2 * mu['mu11'], mu['mu20'] - mu['mu02'])
        l1 = mu['mu20'] + mu['mu02']; l2 = math.sqrt(4 * mu['mu11'] ** 2 + (mu['mu20'] - mu['mu02']) ** 2)
        el = math.sqrt((l1 + l2) / max(l1 - l2, 1e-6))
        tipo = 'no' if (a < 1400 and circ > 0.5) else 'cheio'
        reg.append(dict(i=i, a=a, th=th, el=el, tipo=tipo))
    # áreas grandes que "vazam" para o fundo por pequenas falhas no traço (corpo da vela, da meia, da joaninha...):
    # fecha as falhas com um traço mais grosso, acha as áreas fechadas e devolve a elas o tamanho original
    ocup = np.isin(lab, [r['i'] for r in reg]) | (tinta > 0)
    for kk in (9, 15):
        selo = ((cv2.dilate(tinta, np.ones((kk, kk), np.uint8)) == 0) & dentro & ~ocup).astype(np.uint8)
        n2, lab2, st2, _ = cv2.connectedComponentsWithStats(selo, connectivity=4)
        borda2 = set(np.unique(lab2[(np.hypot(xx - 600, yy - 600) > 540) & dentro]))
        for j in range(1, n2):
            if j in borda2 or st2[j, 4] < 2500: continue
            mm = cv2.dilate((lab2 == j).astype(np.uint8), np.ones((kk, kk), np.uint8)) > 0
            mm &= ~ocup & dentro & (tinta == 0)
            # não pode ser o fundo: precisa estar cercada de traço em quase toda a volta
            anel = cv2.dilate(mm.astype(np.uint8), np.ones((kk + 6, kk + 6), np.uint8)) > 0
            anel &= ~mm
            if (tinta[anel] > 0).mean() < 0.35: continue
            novo = lab.max() + 1; lab[mm] = novo; ocup |= mm
            a = int(mm.sum()); mu = cv2.moments(mm.astype(np.uint8), True); th = 0.5 * math.atan2(2 * mu['mu11'], mu['mu20'] - mu['mu02'])
            l1 = mu['mu20'] + mu['mu02']; l2 = math.sqrt(4 * mu['mu11'] ** 2 + (mu['mu20'] - mu['mu02']) ** 2)
            reg.append(dict(i=novo, a=a, th=th, el=math.sqrt((l1 + l2) / max(l1 - l2, 1e-6)), tipo='cheio', selado=True))
    # sementes manuais: áreas abertas no traço (folhas abertas na base, caules de traço duplo)
    for sx, sy, scor, kk0 in (overrides or {}).get("sementes", []):
        ocup = np.isin(lab, [r['i'] for r in reg]) | (tinta > 0)
        mm = None
        for kk in (kk0, kk0 + 6, kk0 + 12, kk0 + 18, kk0 + 26):
            selo = ((cv2.dilate(tinta, np.ones((kk, kk), np.uint8)) == 0) & dentro & ~ocup).astype(np.uint8)
            n2, lab2 = cv2.connectedComponents(selo, connectivity=4)
            win = lab2[max(0, sy - 25):sy + 26, max(0, sx - 25):sx + 26]
            cand = [j for j in np.unique(win) if j]
            if not cand: break
            j = max(cand, key=lambda j: (win == j).sum())
            if (lab2 == j).sum() > 70000: continue   # ainda vaza para o fundo: fecha mais
            mm = cv2.dilate((lab2 == j).astype(np.uint8), np.ones((kk, kk), np.uint8)) > 0
            mm &= ~ocup & dentro & (tinta == 0); break
        if mm is None or mm.sum() < 300: continue
        novo = lab.max() + 1; lab[mm] = novo; a = int(mm.sum())
        mu = cv2.moments(mm.astype(np.uint8), True); th = 0.5 * math.atan2(2 * mu['mu11'], mu['mu20'] - mu['mu02'])
        l1 = mu['mu20'] + mu['mu02']; l2 = math.sqrt(4 * mu['mu11'] ** 2 + (mu['mu20'] - mu['mu02']) ** 2)
        reg.append(dict(i=novo, a=a, th=th, el=math.sqrt((l1 + l2) / max(l1 - l2, 1e-6)), tipo='cheio', selado=True, semente=scor))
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
    pts_cor = {int(lab[y, x]): c for x, y, c in OV.get('pontos', [])}   # cor forçada para a área que contém o ponto
    k = 0
    for r in sorted(reg, key=lambda r: -r['a']):
        if r['i'] in pts_cor:
            h0 = pts_cor[r['i']]; r['cor'] = rgb(h0) if h0.startswith('#') else (c_folha if h0 == 'folha' else els[int(h0[1:])][1]); continue
        if r.get('semente'):
            h0 = r['semente']; r['cor'] = rgb(h0) if h0.startswith('#') else els[int(h0[1:])][1]; continue
        m = lab == r['i']
        cy_, cx_ = np.argwhere(m).mean(0)
        hit = [c[3] for c in OV.get('c', []) if math.hypot(cx_ - c[0], cy_ - c[1]) <= c[2] and (r['a'] <= 52000 or c[3] in ('baga', 'animal') or str(c[3])[:1] in '#e')]
        if r['tipo'] == 'no':
            h0 = hit[0] if hit else OV.get(str(r['i']))
            if isinstance(h0, str) and (h0.startswith('#') or re.fullmatch(r'e\d+', h0)):
                r['cor'] = rgb(h0) if h0.startswith('#') else (els[int(h0[1:])][1] if els[int(h0[1:])][1] is not None else c_folha)
            else: r['cor'] = c_miolo if tem_bot else lista[-1]
            continue
        if hit and isinstance(hit[0], str) and (hit[0].startswith('#') or re.fullmatch(r'e\d+', hit[0])):
            h0 = hit[0]; r['cor'] = rgb(h0) if h0.startswith('#') else (els[int(h0[1:])][1] if els[int(h0[1:])][1] is not None else c_folha)
            continue
        if hit:
            r['cor'] = {'flor': c_flor, 'folha': c_folha, 'baga': c_baga, 'animal': c_animal if c_animal is not None else c_flor, 'miolo': c_miolo, 'escura': escura}[hit[0]]
            continue
        if r['a'] > 52000: r['cor'] = None; continue
        if str(r['i']) in OV and isinstance(OV[str(r['i'])], str) and (OV[str(r['i'])].startswith('#') or re.fullmatch(r'e\d+', OV[str(r['i'])])):
            h0 = OV[str(r['i'])]; r['cor'] = rgb(h0) if h0.startswith('#') else (els[int(h0[1:])][1] if els[int(h0[1:])][1] is not None else c_folha)
            continue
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
    padrao = c_caule if tem_bot else escura
    if isinstance(OV.get('linha'), str):
        h0 = OV['linha']; padrao = rgb(h0) if h0.startswith('#') else els[int(h0[1:])][1]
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
