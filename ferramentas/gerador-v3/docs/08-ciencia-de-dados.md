# 8. Ciência de dados: medir, coletar, calibrar e comparar

Objetivo: parar de julgar a IA no olho e passar a decidir com números. Há quatro camadas: (1) métricas objetivas de cada risco, (2) avaliação humana coletada no app, (3) calibração da nota de aprovação com essas avaliações e (4) experimentos controlados para comparar prompts e modelos.

## 8.1 Métricas objetivas do risco (`frontend/src/vector.js › metrics`)

Calculadas sobre os caminhos vetoriais, **em unidades físicas** do bastidor escolhido. Por isso o mesmo desenho muda de nota quando o bastidor muda.

| Métrica | Definição | Por que importa |
|---|---|---|
| Contorno total (cm) | soma do comprimento dos caminhos | tempo e quantidade de linha |
| Pontos | contorno ÷ 2,5 mm (ponto atrás) | esforço |
| Horas | pontos ÷ 450 por hora (hipótese inicial) | expectativa da cliente |
| Densidade (cm/cm²) | contorno ÷ área do bastidor | excesso de linha |
| Aglomeração | % do traço (amostrado a cada 1,5 mm, ignorando as pontas) com outro traço a menos de 3 mm | linhas coladas se embolam no tecido |
| Fragmentos | % de traços **soltos** (as duas pontas livres) menores que 5 mm | viram nós e pontos perdidos |
| Áreas pequenas | % de áreas fechadas menores que 25 mm² | difíceis de preencher |
| Continuidade | comprimento médio dos caminhos | traço picado |

**Bordabilidade (0–100)** = 100 − penalidades (aglomeração até 30, fragmentos até 25, densidade acima de 2,2 cm/cm² até 20, continuidade até 10, áreas pequenas até 8).
**Nível sugerido**: Avançado se densidade > 3,2, aglomeração > 22% ou mais de 12 h; Intermediário se densidade > 1,9, aglomeração > 10% ou mais de 5 h; senão, Iniciante.

> Bordabilidade mede **facilidade de execução**, não beleza. Os pesos e limites são **heurísticas iniciais**: a seção 8.3 explica como recalibrar com os dados das clientes.

Valores medidos nos testes (risco automático):

| Risco | 10 cm | 15 cm | 25 cm |
|---|---|---|---|
| Praia (desenho fotografado) | 72 · avançado | 92 · iniciante | 97 · iniciante |
| Família (desenho) | 60 · avançado | 70 · intermediário | 85 · iniciante |
| Foto colorida, modo foto | 57 · avançado | 62 · avançado | 75 · intermediário |

O comportamento esperado se confirmou: bastidor maior → mais fácil; foto convertida pelo modo automático → mais aglomerada que um desenho de ilustradora.

## 8.2 Coleta de avaliação humana (no app)

Depois de cada risco: **"Este risco ficou bom para bordar?"**, com Sim ou Não. No Não, a cliente escolhe motivos: muitas linhas, linhas coladas, rosto com feições, pessoa a mais ou a menos, cabelo não parece, traço tremido ou picado, fundo sobrando, desenho cortado.

Cada resposta grava uma linha (na conta da cliente, quando o app está no Claude; senão, no aparelho):

`id, data, origem (automatico | externo | motor), prompt_versao, modo, estilo, nivel, bastidor, aprovado_humano (0/1), motivos, nota_sistema, bordabilidade, nivel_sugerido, densidade_cm_cm2, aglomeracao, fragmentos, areas_pequenas, contorno_cm, caminhos, fidelidade_vetor`

- **origem = externo**: o risco veio do ChatGPT ou do Gemini dentro de 1 hora depois de "Copiar prompt". A versão do prompt (`ext-1.0`) fica registrada, então dá para saber qual texto funciona melhor.
- **"Dados para a equipe" → Baixar avaliações (CSV)**: abre no Excel e entra direto em `tools/calibrate.ts`.
- No servidor, cada tentativa já guarda prompt, versão, notas por critério, checagens, custo e tempo (`risco_attempts`). Somando a decisão final da cliente, isso forma o conjunto de treino do avaliador.

## 8.3 Calibração (`backend/tools/calibrate.ts`)

```bash
node tools/calibrate.ts avaliacoes.csv --precisao 0.9 --atual 85 --saida calibracao.json
```

1. **AUC** da nota do sistema contra a decisão humana: quanto a nota separa riscos bons de ruins (0,5 = acaso).
2. **Limiar recomendado**: o menor limiar cuja **precisão** (riscos aprovados pelo sistema que humanos também aprovam) chega à meta (padrão 90%), com pelo menos 10 aprovados. Se nenhum chega, o de maior F1. Precisão vem primeiro: entregar um risco ruim custa mais do que tentar de novo.
3. **Intervalo de confiança** da precisão por bootstrap (1.000 reamostragens, semente fixa).
4. **Kappa de Cohen** entre a decisão atual (≥ 85) e a humana: concordância além do acaso.
5. **Pesos por critério**: com as 10 colunas da rubrica, uma regressão logística (L2, atributos padronizados) estima o quanto cada critério prevê a aprovação humana. O resultado vira `RISCO_CRITERIA_WEIGHTS`, e o servidor passa a calcular a nota como média ponderada.

**Avisos que a ferramenta dá sozinha**: menos de 50 avaliações, menos de 10 de uma classe e AUC dos pesos medida nos mesmos dados (otimista; confirme num lote novo).

**Tamanho de amostra**: com 100 avaliações e precisão real de 90%, o intervalo de 95% fica com ±6 pontos percentuais; com 300, ±3,5. Para começar, recomendo 100 riscos avaliados por 2 pessoas (bordadeira e ilustradora). O kappa entre as duas mostra o quanto o próprio padrão humano é consistente.

## 8.4 Melhorias nos prompts (v3.1.0)

| Mudança | Hipótese | Como medir |
|---|---|---|
| **Dupla contagem** no Vision (cabeças e corpos; se divergir, o agente refaz) | menos erro de contagem, que é o defeito mais grave | taxa de "pessoas a mais ou a menos" nos motivos e no avaliador |
| **Rubrica com âncoras** (0, 5, 8, 10) por critério | notas mais consistentes entre chamadas e mais alinhadas com humanos | AUC e kappa antes e depois (calibrate) |
| **Checagem por pessoa** (presente? rosto vazio? cabelo confere?) com a falha crítica decidida pelo código | elimina aprovações com rosto desenhado ou pessoa sumida | motivos "rosto com feições" e "pessoa a mais ou a menos" |
| **Variantes A e B** do prompt de imagem (detalhada e compacta) | prompts longos podem diluir regras; prompts curtos podem esquecê-las | experimento A×B (8.5) |
| **Prompt externo versionado** (`ext-1.0`) com correções rápidas | dá resultado bom já, sem servidor | aprovação humana por `prompt_versao` |

Todas as mudanças têm testes. A versão do prompt é gravada em cada geração, então nenhuma comparação mistura versões.

## 8.5 Experimentos (`backend/tools/experiment.ts`)

```bash
node tools/experiment.ts manifesto.json variantes.json --saida exp-2026-12    # real (precisa das chaves)
node tools/experiment.ts manifesto.json variantes.json --ensaio              # confere a montagem, sem custo
```

- **Manifesto**: as fotos do conjunto de referência com categoria, estilo, nível, bastidor e contagem verdadeira de pessoas e animais.
- **Variantes**: qualquer combinação de `promptVariant`, `IMAGE_PROVIDER`, `IMAGE_MODEL`, `imageQuality` e `maxAttempts`.
- **Saída**: `resultados.csv` (foto × variante) e `resumo.md` com taxa de aprovação e **intervalo de Wilson**, aprovação na 1ª tentativa, **custo por risco aprovado**, tempo P50 e P95, erro de contagem, aprovação por categoria e comparação **pareada** entre variantes com **McNemar exato** (as mesmas fotos passam por todas as variantes, o que dá mais poder estatístico com poucas fotos).

**Desenho sugerido para a 1ª rodada** (quando houver chaves): 40 fotos estratificadas (15 retratos e famílias, 10 casais, 10 pets, 5 paisagens) × 4 variantes (A-high, B-high, A-medium, gpt-image-2.5). Custo estimado entre US$ 40 e 60. Os riscos de cada variante vão para avaliação humana às cegas (sem saber a variante) e, em seguida, `calibrate`.

## 8.6 Indicadores para acompanhar

- Aprovação humana (meta inicial ≥ 90%) e aprovação na 1ª tentativa (≥ 80%).
- Precisão do avaliador no limiar escolhido (≥ 90%) e kappa (≥ 0,6 = concordância boa).
- Erro de contagem nos riscos entregues (meta: 0).
- Custo por risco aprovado e tempo P95.
- Bordabilidade média por nível escolhido e % de riscos acima do nível da cliente.

Nenhum desses números foi medido ainda com o motor real: dependem das chaves e do conjunto de referência.
