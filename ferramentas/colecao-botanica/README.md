# Coleção Botânica (30 riscos)

Scripts que recortaram as duas pranchas da "Biblioteca de Riscos · Coleção Botânica" (traço e versão colorida, 1536 × 1024 px) e cadastraram os 30 riscos em `app/riscos/biblioteca.json` (ids `cb-i01` a `cb-a10`).

- `detect.py`: acha o centro e o raio de cada um dos 30 círculos.
- `crop.py`: recorta cada círculo (traço → `NN-r.webp`, colorida → `NN-p.webp`). Espera as pranchas em `/tmp/cb/in/linha.png` e `/tmp/cb/in/cor.png`.
- `entries.py`: ficha de cada risco (nome, nível da prancha, tempo, elementos, pontos, cores, dica).
- `build.py`: grava as fichas no `biblioteca.json`, com as imagens embutidas como data URI, e a capa da coleção (prancha em estilo de foto, 1000 px, em `/tmp/cb/capa1000.webp`).

As imagens vão dentro do JSON porque o artefato do app está no limite de 512 arquivos (511 em uso).

## Limitações

- Cada círculo tem cerca de 150 px na prancha. Serve como miniatura e prévia, não para impressão. O PDF A4 e os tamanhos para bastidores de 15 e 20 cm dependem dos arquivos-fonte em alta resolução ou SVG.
- Pontos, cores e tempos são sugestões, a validar pela Renata.
- O nível "Iniciante" da prancha aparece como "Fácil" no app, para manter o filtro da biblioteca.
