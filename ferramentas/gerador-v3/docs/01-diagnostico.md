# 1. Diagnóstico do gerador de riscos v2

Revisão do arquivo `gerador-de-risco.js` (v2, publicado em 05/12/2026) feita na Fase 1. Cada item diz o que estava errado, o efeito para a cliente e o que foi feito na v3.

## 1.1 Limitação de arquitetura (a causa principal da qualidade baixa)

O v2 transforma fotos com processamento tradicional: suavização, agrupamento de cores (k-means), bordas entre as cores e vetorização. Esse caminho **não entende a cena**. Ele não sabe o que é rosto, cabelo, roupa ou fundo, então não consegue:

- tirar olhos, nariz e boca e manter o contorno do rosto (estilo "retrato sem rosto");
- simplificar o cabelo em poucas mechas bonitas;
- descartar o fundo e manter as pessoas;
- recompor a cena com equilíbrio para o bastidor.

O botão "Flora, redesenhe" pedia a um modelo de linguagem que escrevesse coordenadas SVG à mão. Isso não substitui um modelo de imagem: as proporções saem imprecisas e o desenho não parece de ilustradora.

**Conclusão:** o v2 continua bom para **desenhos e riscos já prontos** (fotografados ou digitais), em que o trabalho é limpar e vetorizar. Para **fotos**, é preciso reinterpretação semântica feita por um modelo generativo de imagem, com análise, direção e avaliação por um modelo multimodal. É isso que a v3 implementa (veja `02-arquitetura.md`).

## 1.2 Erros encontrados no código

| # | Onde | Problema | Efeito | Correção na v3 |
|---|---|---|---|---|
| 1 | `rdp` | Quando o 1º e o último ponto eram iguais (caminho fechado), a distância de todos os pontos dava 0 e o caminho virava um segmento sem comprimento | Círculos e laços fechados podiam sumir do risco | Caminho fechado é cortado no ponto mais distante e cada metade é simplificada (`vector.js › rdp`); teste "RDP: caminho fechado…" |
| 2 | `rdp` | Media a distância até a **reta infinita**, não até o **segmento** | Pontos além das pontas eram descartados por engano | `segDist` mede até o segmento; teste dedicado |
| 3 | `parsePaths` | Números depois de `Z` deixavam o leitor parado no mesmo token para sempre | A página travava (laço infinito) com uma resposta malformada | Novo leitor `svgsafe.js` com limite de iterações, contagem de argumentos e erro explícito; teste "números depois de Z" |
| 4 | `parsePaths` | Aceitava `NaN`, argumentos faltando e coordenadas absurdas | Desenhos quebrados ou travamento | Validação de cada número (finito, limite de magnitude) e de cada comando |
| 5 | `trace` | Rastreamento guloso, pixel a pixel, sem modelo das junções | Linhas partidas em junções, trechos duplicados e pequenas bolhas | Grafo do esqueleto: nós de ponta e de junção, arestas como cadeias, poda pelo grau real e fusão de nós de grau 2 (`skeletonGraph` e `graphToPaths`) |
| 6 | poda | A poda rodava 2 vezes sem recalcular os graus, e a 2ª passada não fazia nada | Espinhos sobravam | A poda recalcula os graus a cada rodada no grafo |
| 7 | `chaikin` | Suavizava todo o caminho por igual | Cantos de folhas, pétalas e letras ficavam arredondados | Suavização que preserva cantos acima de 62° (`smooth`); teste do quadrado |
| 8 | estado | Qualquer ajuste (zoom, limpeza, nº de cores, círculo) chamava `build()` e apagava o risco redesenhado pela IA | Resultado de IA perdido sem aviso | Estado separado: foto, versões (automática e artísticas), aprovada, vetor, cores e configurações. Zoom, traço e espelho nunca apagam versões; teste de ponta a ponta |
| 9 | concorrência | Respostas da IA sem identificador da foto | Trocar a foto durante a geração aplicava o resultado antigo à foto nova | Ficha por foto (`S.token`), `AbortController`, cancelamento no servidor e descarte de respostas antigas; teste de ponta a ponta |
| 10 | concorrência | Sem chave de idempotência | Clique duplo ou repetição de rede podiam gerar e cobrar duas vezes | `Idempotency-Key` em cada pedido, com restrição única no banco |
| 11 | desempenho | Todo o processamento rodava na thread principal (0,5 a 9 s com fotos) | A interface congelava | Web Worker criado a partir do próprio módulo, com retorno para a thread principal se o worker falhar |
| 12 | memória | `URL.createObjectURL` nunca era liberado | Vazamento de memória a cada imagem | Todas as URLs temporárias são revogadas |
| 13 | upload | Sem limite de tamanho nem de resolução; o tipo era conferido pela extensão | Travamento com fotos enormes e arquivos falsos aceitos | Até 15 MB e 40 MP, tipo conferido pelos primeiros bytes; teste |
| 14 | cores | A prévia colorida recalculava as áreas pela foto, não pelo risco | Cores fora das linhas do risco aprovado | As áreas vêm da geometria do risco (`regionsFromRisco`/`regionsFromMask`); trocar cor não muda o desenho (teste) |
| 15 | exportação | PNG sem metadado de dpi, impressão por CSS sem calibração, sem PDF | O risco podia sair em tamanho errado | PDF A4 em escala real com quadrado de 5 cm, várias folhas acima da área útil e PNG com 300 dpi; testes medem a escala |
| 16 | bastidores | Faltavam 12 cm, 25 cm e tamanho personalizado | — | 10, 12, 15, 18, 20, 25 cm e personalizado (8 a 40 cm) |
| 17 | dependência | Toda a IA dependia de `window.claude.sample` | Inviável como produto comercial | IA no servidor, com chaves só no servidor |
| 18 | integração | O app acessava `KIT`, `toast` e `photo` como globais, mas o script principal fica dentro de um bloco `{ }` | Paleta vazia e erro "say is not a function" (encontrado nos testes da v3) | Ponte explícita `window.JP_APP` |

## 1.3 O que foi preservado

- A vetorização de desenhos, que já dava bons resultados com os riscos da praia e da família, agora com o grafo do esqueleto.
- Detecção do círculo próprio do desenho.
- Combinação com as meadas do kit (com peso de preferência) e códigos DMC sempre marcados como aproximados.
- A interface do Ateliê Flora e a integração com a Tutora.
