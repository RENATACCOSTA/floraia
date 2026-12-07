"""Gera os 72 moldes do livro em PDF A4, no tamanho real.

A página do risco do livro (576 × 576 pt) é colocada no centro de uma folha A4 em escala 1:1, como vetor (sem perda).
O círculo do risco mede 14,4 cm (para bastidor de 15 cm). Cada folha leva título, instrução de impressão e uma régua de 5 cm.
Uso: python3 moldes_a4.py CAMINHO/livro.pdf CAMINHO/riscos.json PASTA_SAIDA
"""
import json, sys
import pymupdf as fitz

MM = 72 / 25.4
A4 = fitz.paper_rect('a4')                  # 595,28 × 841,89 pt
CIRCULO_MM = 144.2                          # medido no livro: 410 pt de caixa com 1,2 pt de traço → 408,8 pt


def molde(src, rk, saida):
    pg_src = src[rk['pagina_risco'] - 1]
    w, h = pg_src.rect.width, pg_src.rect.height
    doc = fitz.open(); pg = doc.new_page(width=A4.width, height=A4.height)
    x0 = (A4.width - w) / 2; y0 = 120
    pg.show_pdf_page(fitz.Rect(x0, y0, x0 + w, y0 + h), src, rk['pagina_risco'] - 1)   # escala 1:1
    n = f"{rk['n']:02d}"
    pg.insert_text((40, 52), 'Ateliê Flora · Jardim de Pontos', fontsize=10, fontname='helv', color=(.66, .34, .42))
    pg.insert_text((40, 74), f"Risco {n} · {rk['titulo']}", fontsize=17, fontname='helv')
    pg.insert_text((40, 94), f"{rk['nivel']} · círculo de 14,4 cm, para bastidor de 15 cm", fontsize=10, fontname='helv', color=(.35, .3, .28))
    pg.insert_text((40, y0 + h + 34), 'Imprima em papel A4, escala 100% ("tamanho real"). Não use "ajustar à página".', fontsize=10, fontname='helv')
    pg.insert_text((40, y0 + h + 50), 'Depois de imprimir, meça a régua abaixo com uma régua comum: ela deve ter exatamente 5 cm.', fontsize=10, fontname='helv')
    rx, ry, L = 40, y0 + h + 96, 50 * MM
    sh = pg.new_shape(); sh.draw_line((rx, ry), (rx + L, ry))
    for k in range(51):
        t = 9 if k % 10 == 0 else 6 if k % 5 == 0 else 3
        sh.draw_line((rx + k * MM, ry), (rx + k * MM, ry - t))
    sh.finish(color=(0, 0, 0), width=0.7); sh.commit()
    for k in range(6): pg.insert_text((rx + k * 10 * MM - 2, ry + 12), str(k), fontsize=8, fontname='helv')
    pg.insert_text((rx + L + 12, ry - 2), '5 cm', fontsize=10, fontname='helv')
    pg.insert_text((40, A4.height - 30), '© 2026 Renata Cerqueira da Costa · Ateliê Flora. Uso pessoal da compradora; venda e distribuição proibidas.', fontsize=7.5, fontname='helv', color=(.45, .4, .38))
    doc.set_metadata({'title': f"Risco {n} · {rk['titulo']}", 'author': 'Renata Cerqueira da Costa', 'subject': 'Molde A4 em tamanho real'})
    doc.save(saida, garbage=4, deflate=True)


if __name__ == '__main__':
    livro, riscos, pasta = sys.argv[1:4]
    src = fitz.open(livro)
    R = json.load(open(riscos))
    for rk in R: molde(src, rk, f"{pasta}/{rk['n']:02d}.pdf")
    print(len(R), 'moldes A4 gerados em', pasta)
