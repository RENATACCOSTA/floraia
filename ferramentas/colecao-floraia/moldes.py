"""Molde A4 de cada risco da Coleção FloraIA: desenho 1:1 (círculo de 14,4 cm para bastidor de 15 cm), linhas escondidas
tapadas, régua de 5 cm fora do desenho e ficha curta (nível, paleta, pontos por parte e ordem de execução).
Uso: python3 moldes.py PASTA (lê PASTA/INI-*.json e grava PASTA/INI-*.pdf)"""
import glob, json, os, sys
import pymupdf as fitz

MM = 72 / 25.4
A4 = fitz.paper_rect('a4')
LADO = 150 * MM                       # viewBox 1000 = 150 mm, então r=480 → 72 mm (círculo de 14,4 cm)
X0, Y0 = (A4.width - LADO) / 2, 100
NOMEPT = {'atras': 'atrás', 'haste': 'haste', 'margarida': 'margarida', 'no-frances': 'nó francês', 'corrido': 'corrido',
          'corrente': 'corrente', 'cheio': 'cheio', 'longo-e-curto': 'longo e curto', 'espinha-de-peixe': 'espinha de peixe', 'nenhum': '—'}


def svg_risco(r):
    """Modo Risco: preto sobre branco; cada região tapa o que está atrás dela."""
    out = []
    for p in r['pecas']:
        traco = p.get('risco', p['d']) if p['tipo'] == 'regiao' else p['d']
        if p['tipo'] == 'regiao':
            out.append(f'<path d="{p["d"]}" fill="#ffffff" fill-rule="evenodd" stroke="none"/>')
        if traco:
            dash = ' stroke-dasharray="10 7"' if (p['tipo'] == 'linha' and p['contorno'] == 'corrido') else ''
            out.append(f'<path d="{traco}" fill="none" stroke="#1e1e1e" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"{dash}/>')
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">{"".join(out)}</svg>'


def molde(r, saida):
    doc = fitz.open(); pg = doc.new_page(width=A4.width, height=A4.height)
    pg.insert_text((40, 46), 'FloraIA · Coleção FloraIA', fontsize=10, fontname='helv', color=(.66, .34, .42))
    pg.insert_text((40, 68), f"{r['codigo']} · {r['titulo']}", fontsize=17, fontname='helv')
    pg.insert_text((40, 86), f"{r['nivel']} · círculo de 14,4 cm, para bastidor de {r['diametroCm']} cm", fontsize=10, fontname='helv', color=(.35, .3, .28))
    src = fitz.open('svg', svg_risco(r).encode()); pdf = fitz.open('pdf', src.convert_to_pdf())
    pg.show_pdf_page(fitz.Rect(X0, Y0, X0 + LADO, Y0 + LADO), pdf, 0)
    c = (X0 + LADO / 2, Y0 + LADO / 2)
    sh = pg.new_shape(); sh.draw_circle(c, 72.1 * MM); sh.finish(color=(.62, .56, .5), width=0.6, dashes='[3 3] 0'); sh.commit()
    # ficha curta
    y = Y0 + LADO + 18
    pg.insert_text((40, y), 'Ficha', fontsize=11, fontname='hebo'); y += 14
    pal = ', '.join(f"{c['nome']}" for c in r['paleta'])
    pg.insert_text((40, y), f'Paleta: {pal}.', fontsize=8.5, fontname='helv'); y += 12
    vistos = []
    for f in r['ficha']:
        k = (f['parte'], f['contorno'])
        if k in vistos: continue
        vistos.append(k)
    linhas = [f"{p} — {c.lower()}" for p, c in vistos]
    col_w = (A4.width - 80) / 2
    for i, t in enumerate(linhas[:16]):
        pg.insert_text((40 + (i % 2) * col_w, y + (i // 2) * 11), t[:62], fontsize=8, fontname='helv', color=(.25, .22, .2))
    y += ((min(len(linhas), 16) + 1) // 2) * 11 + 6
    import textwrap
    for t in textwrap.wrap('Ordem: ' + ' → '.join(r['ordem']), 112)[:3]:
        pg.insert_text((40, y), t, fontsize=8, fontname='helv'); y += 11
    pg.insert_text((40, y + 4), 'Iniciante: borde só o contorno; o preenchimento é opcional.', fontsize=8, fontname='helv', color=(.35, .3, .28))
    # régua de 5 cm, fora do desenho
    pg.insert_text((40, 742), 'Imprima em papel A4, escala 100% ("tamanho real"). Não use "ajustar à página".', fontsize=9, fontname='helv')
    pg.insert_text((40, 755), 'Depois de imprimir, meça a régua abaixo: ela deve ter exatamente 5 cm.', fontsize=9, fontname='helv')
    rx, ry, L = 40, 785, 50 * MM
    sh = pg.new_shape(); sh.draw_line((rx, ry), (rx + L, ry))
    for k in range(51):
        t = 8 if k % 10 == 0 else (5 if k % 5 == 0 else 3); sh.draw_line((rx + k * MM, ry), (rx + k * MM, ry - t))
    sh.finish(color=(0, 0, 0), width=0.6); sh.commit()
    for k in range(6): pg.insert_text((rx + k * 10 * MM - 2, ry + 12), str(k), fontsize=8, fontname='helv')
    pg.insert_text((rx + L + 12, ry - 2), '5 cm', fontsize=10, fontname='helv')
    pg.insert_text((40, A4.height - 26), '© 2026 Renata Cerqueira da Costa · FloraIA. Uso pessoal da compradora; venda e distribuição proibidas.', fontsize=7.5, fontname='helv', color=(.45, .4, .38))
    doc.save(saida, garbage=4, deflate=True)


if __name__ == '__main__':
    pasta = sys.argv[1]
    for f in sorted(glob.glob(os.path.join(pasta, 'INI-*.json'))):
        r = json.load(open(f)); molde(r, f[:-5] + '.pdf'); print(os.path.basename(f[:-5] + '.pdf'))
