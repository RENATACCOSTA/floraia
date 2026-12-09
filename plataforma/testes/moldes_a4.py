"""Confere a escala dos moldes: página A4, círculo do risco com 144,2 mm e régua de 50 mm, medidos dentro do PDF.
Uso: python3 testes/moldes_a4.py ../app   (sai com erro se algum molde falhar)"""
import sys, glob, os
import pymupdf as fitz

MM = 72 / 25.4
def medir(caminho):
    doc = fitz.open(caminho); pg = doc[0]; ds = pg.get_drawings()
    a4 = len(doc) == 1 and abs(pg.rect.width - 595.28) < .5 and abs(pg.rect.height - 841.89) < .5
    circ = [d['rect'] for d in ds if 380 < d['rect'].width < 440 and abs(d['rect'].width - d['rect'].height) < 3]
    circ_mm = (circ[0].width - (max((d.get('width') or 0) for d in ds if d['rect'] == circ[0]) or 0)) / MM if circ else None
    reguas = [it for d in ds for it in d['items'] if it[0] == 'l' and it[1].y > 690 and abs(it[1].y - it[2].y) < .01 and abs(abs(it[2].x - it[1].x) - 50 * MM) < 2]
    regua_mm = abs(reguas[0][2].x - reguas[0][1].x) / MM if reguas else None
    return a4, circ_mm, regua_mm

if __name__ == '__main__':
    app = sys.argv[1] if len(sys.argv) > 1 else '../app'
    falhas = 0; arquivos = sorted(glob.glob(os.path.join(app, 'riscos/livro/[0-9][0-9].pdf'))) + sorted(glob.glob(os.path.join(app, 'riscos/colecao/*.pdf')))
    for f in arquivos:
        a4, c, r = medir(f)
        ok = a4 and c is not None and abs(c - 144.2) <= 0.5 and r is not None and abs(r - 50) <= 0.2
        if not ok: falhas += 1; print('FALHOU', os.path.basename(f), a4, c, r)
    print(f'{len(arquivos)} moldes conferidos · {falhas} falhas · círculo esperado 144,2 mm (± 0,5) · régua 50 mm (± 0,2)')
    if c: print(f'exemplo ({os.path.basename(f)}): círculo {c:.1f} mm, régua {r:.2f} mm')
    sys.exit(1 if falhas or not arquivos else 0)
