# Coleção FloraIA (riscos originais)

Riscos originais desenhados por geometria, no formato de peças do gerador (regiões fechadas e linhas abertas,
uma geometria para Risco, Cores, Bordado preenchido e Bordado em contorno). `prompt-catalogo.txt` é o prompt
com o catálogo dos 30 riscos (INI, INT, AVA).

| Arquivo | O que faz |
| --- | --- |
| `gerar.py` | Desenha os riscos e grava `INI-xx.json` e `indice.json`: `python3 gerar.py PASTA` |
| `moldes.py` | Gera o molde A4 de cada risco (1:1, círculo de 14,4 cm, régua de 5 cm, ficha): `python3 moldes.py PASTA` |
| `ver.py` | Folha com os 4 modos de cada risco, para conferir: `python3 ver.py saida.png PASTA/INI-01.json ...` |

Conferência: `node ../gerador-riscos/validar.js PASTA/INI-01.json` e `python3 plataforma/testes/moldes_a4.py app`.

## Aprovação

No app, os riscos aparecem no topo da Biblioteca. A dona vê todos, com o selo "Em aprovação"; as alunas veem só
os que têm `"aprovado": true` em `app/riscos/colecao/indice.json`.

Feito: Iniciante. Na biblioteca: INI-01, 02, 03, 04, 07, 08, 11 (Regador florido, aprovado em 07/12/2026; é o "Bule" da trilha inicial) e 12 (Praia tropical). Retirados a pedido (em `acervo/colecao-fora`): INI-05, 06, 09 e 10. Falta: Intermediário e Avançado.
