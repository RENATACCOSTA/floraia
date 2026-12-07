"""Liga cada trecho do desenho a um elemento da ficha (nome, ponto, cor), por regras + correções manuais."""
import json, re, math
from vec import objects, runs

LINE = r'caule|haste|galho|ramo|talo|tronco|raio|fio$|rastro|contorno|braço|fita|listra|cabinho|nome|cauda|antena|pernas|bico|corda|arame'
LEAF = r'folh|cacto|pinheir|alga'
SMALL = r'miolo|centro|olho|pinta|bolinha|brilho|luz|luzes|neve|grão|frutinha|botõe|botão|enfeite|semente|gota|estrelinha'
PETAL = r'pétala|flor|rosa|grão|asa'
OUTLINE_ST = ('Ponto atrás', 'Ponto haste', 'Ponto corrente', 'Ponto preso', 'Pesponto enlaçado', 'Ponto zigue-zague (chevron)')
FILL_ST = ('Ponto cheio', 'Ponto espinha de peixe', 'Ponto cheio degradê (longo e curto)', 'Ponto caseado', 'Rosa tecida (roda)', 'Pontinho pétala (margarida)', 'Ponto de mosca')

def score(r, e):
    st, nm = e['ponto'], e['nome'].lower(); k = r['kind']; s = 0
    small = r['size'] < 15
    if st == 'Nó francês':
        s = 4 if k == 'dot' else (3.5 if k == 'shape' and small else 0.2)
    elif st in OUTLINE_ST:
        s = 3 if k == 'line' else (1.5 if k == 'shape' else 0)
    else:
        s = 3 if k == 'shape' else ((2 if st == 'Ponto de mosca' else 0.3) if k == 'line' else 0)
        if st == 'Rosa tecida (roda)' and k == 'shape' and r['size'] < 60: s += 1
    if re.search(LINE, nm): s += 2 if k == 'line' else -1
    if re.search(LEAF, nm): s += 2.5 if (k == 'shape' and r['veins']) else (0.5 if k == 'shape' else 0)
    if re.search(SMALL, nm): s += 2.5 if (k == 'dot' or small) else -1
    if re.search(PETAL, nm) and k == 'shape' and not r['veins']: s += 1.5
    if not any(re.search(p, nm) for p in (LINE, LEAF, SMALL, PETAL)) and k == 'shape' and r['size'] > 70: s += 1.5
    if 'nervura' in nm: s -= 5  # nervuras são os detalhes internos, não trechos
    return s

def assign(rk, overrides=None):
    rs = runs(objects(rk['pagina_risco'])); els = rk['elementos']
    A = []
    for r in rs:
        sc = [score(r, e) for e in els]; A.append(max(range(len(els)), key=lambda i: sc[i]))
    # todo elemento (menos nervuras) precisa de ao menos um trecho
    for j, e in enumerate(els):
        if 'nervura' in e['nome'].lower() or j in A: continue
        cands = [(score(r, e), i) for i, r in enumerate(rs) if A.count(A[i]) > 1]
        if cands: A[max(cands)[1]] = j
    # folhas sem cor própria na ficha: verde-folha (elemento extra, só para a prévia)
    has_leaf = any(re.search(LEAF, e['nome'].lower()) for e in els)
    G = len(els)
    for i, r in enumerate(rs):
        from shapely.geometry import Polygon
        def elong(o):
            try:
                c = list(Polygon(o['pts']).buffer(0).minimum_rotated_rectangle.exterior.coords); a = math.dist(c[0], c[1]); b = math.dist(c[1], c[2]); return max(a, b) / max(1e-6, min(a, b))
            except Exception: return 2
        roundish = sum(elong(o) for o in r['objs']) / r['n'] < 1.35  # flor redonda com raios não é folha
        if r['kind'] == 'shape' and r['veins'] and r['size'] < 70 and not has_leaf and not roundish: A[i] = G
    if overrides:
        for i, j in overrides.items():
            if i.isdigit(): A[int(i)] = G if j == 'G' else j
    vein_el = next((j for j, e in enumerate(els) if 'nervura' in e['nome'].lower()), None)
    return rs, A, vein_el

if __name__ == '__main__':
    R = json.load(open('/home/claude/lib/riscos.json'))
    for rk in R[:5]:
        rs, A, v = assign(rk)
        print(rk['n'], rk['titulo'], [(r['kind'], r['n'], rk['elementos'][a]['nome']) for r, a in zip(rs, A)])
