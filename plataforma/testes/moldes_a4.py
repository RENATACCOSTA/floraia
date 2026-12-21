"""Confere a escala dos moldes: página A4, um círculo de bastidor medido dentro do PDF e a régua de 5 cm.

Uso:
  python3 testes/moldes_a4.py ../app            # todos os PDFs dos riscos visíveis na biblioteca + PDFs das aulas
  python3 testes/moldes_a4.py ../app arq.pdf    # um ou mais PDFs avulsos

Faixas aceitas:
  círculo do bastidor: 143,7 a 145,6 mm (livro: 144,2 mm; riscos do Ateliê: 145,0 mm; bastidor de 15 cm)
  régua: 50 mm ± 0,2 mm, perto do pé da página
Sai com erro (código 1) se algum molde falhar."""
import sys, os, json
import pymupdf as fitz

MM = 72 / 25.4
CIRC = (143.7, 145.6)
# Exceções conhecidas, com o motivo. O teste confere só a régua e o tamanho da página delas.
EXCECOES = {'riscos/atelie/regador-pontos.pdf': 'mostruário do Kit 02 com nomes dos pontos e folha-guia (2 páginas); o desenho não tem o círculo do bastidor'}
PDFS_AULAS = ['riscos/kit/acredite-no-seu-potencial.pdf', 'riscos/jardim-dos-pontos-A4.pdf', 'riscos/atelie/regador-pontos.pdf']

def medir(caminho):
    doc = fitz.open(caminho); pg = doc[0]; ds = pg.get_drawings()
    a4 = len(doc) == 1 and abs(pg.rect.width - 595.28) < .5 and abs(pg.rect.height - 841.89) < .5
    circs = []
    for d in ds:
        r = d['rect']
        if 380 < r.width < 440 and abs(r.width - r.height) < 3 and d.get('width') and any(it[0] == 'c' for it in d['items']):
            circs.append((r.width - d['width']) / MM)
    circ_mm = min(circs, key=lambda c: abs(c - 144.6)) if circs else None
    regua = None
    for d in ds:
        for it in d['items']:
            if it[0] == 'l' and it[1].y > 690 and abs(it[1].y - it[2].y) < .01 and abs(abs(it[2].x - it[1].x) - 50 * MM) < 2:
                regua = abs(it[2].x - it[1].x) / MM
            if it[0] == 're' and it[1].y0 > 690 and abs(it[1].width - 50 * MM) < 2 and it[1].height < 30:
                regua = it[1].width / MM
    return a4, circ_mm, regua

def pdfs_do_app(app):
    bib = json.load(open(os.path.join(app, 'riscos/biblioteca.json'), encoding='utf-8'))
    L = sorted({r['arquivos']['pdf'] for r in bib['riscos'] if not r.get('oculto') and (r.get('arquivos') or {}).get('pdf')})
    return [os.path.join(app, p) for p in dict.fromkeys(L + PDFS_AULAS)]

if __name__ == '__main__':
    app = sys.argv[1] if len(sys.argv) > 1 else '../app'
    arquivos = sys.argv[2:] or pdfs_do_app(app)
    falhas = 0
    for f in arquivos:
        if not os.path.exists(f): falhas += 1; print('FALTA ', f); continue
        a4, c, r = medir(f); rel = os.path.relpath(f, app)
        if rel in EXCECOES:
            pg = fitz.open(f)[0]; ok = abs(pg.rect.width - 595.28) < .5 and abs(pg.rect.height - 841.89) < .5 and r is not None and abs(r - 50) <= .2
            print('ok*   ' if ok else 'FALHOU', rel, '·', EXCECOES[rel], f'· régua {r:.2f} mm' if r else '· sem régua'); falhas += not ok; continue
        ok = a4 and c is not None and CIRC[0] <= c <= CIRC[1] and r is not None and abs(r - 50) <= .2
        if not ok: falhas += 1
        print('ok    ' if ok else 'FALHOU', os.path.relpath(f, app), '· A4' if a4 else '· NÃO A4', f'· círculo {c:.1f} mm' if c else '· sem círculo vetorial', f'· régua {r:.2f} mm' if r else '· sem régua')
    print(f'\n{len(arquivos)} moldes · {falhas} falhas · círculo {CIRC[0]}–{CIRC[1]} mm · régua 50 ± 0,2 mm')
    sys.exit(1 if falhas or not arquivos else 0)
