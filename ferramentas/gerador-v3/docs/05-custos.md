# 5. Estimativa de custos

Preços conferidos nas páginas oficiais em **05/12/2026**. Os valores mudam: confira antes de definir o preço do produto.

## 5.1 Preços conferidos

| Serviço | Preço oficial | Fonte |
|---|---|---|
| OpenAI `gpt-image-2.6-sunburst` / `-flare` (tabela Standard) | texto de entrada US$ 5 · imagem de entrada US$ 8 · imagem de saída US$ 30 por **milhão de tokens** | developers.openai.com/api/docs/pricing |
| OpenAI `gpt-image-2.5-sunburst` / `-flare` | texto US$ 2,50 · imagem de entrada US$ 4 · imagem de saída US$ 15 por milhão | idem |
| Claude Sonnet 5.5 | US$ 2 entrada · US$ 10 saída por milhão de tokens | platform.claude.com/docs/en/about-claude/pricing |
| Claude Opus 5.5 | US$ 4 · US$ 20 por milhão | idem |
| FLUX.2 [pro] (BFL) | **não publicado** na página de preços (só "a partir de", com calculadora); 1 crédito = US$ 0,01 | docs.bfl.ml/quick_start/pricing |
| Supabase | conforme o plano escolhido | supabase.com/pricing |

## 5.2 Custo por risco: estimativa (ainda não medida)

A OpenAI cobra o modelo de imagem por tokens e não publica quantos tokens uma imagem 1024×1024 de qualidade alta gasta nos modelos 2.6. O sistema usa o **custo real devolvido em `usage`** a cada chamada e grava em `risco_attempts.cost_usd`. A tabela abaixo é uma **hipótese** para planejar, a confirmar nas primeiras gerações reais:

| Etapa | Hipótese de tokens | Custo estimado |
|---|---|---|
| Flora Vision (1 foto, ~3 mil tokens de entrada e 1 mil de saída) | Sonnet 5.5 | ≈ US$ 0,016 |
| Art Director (~3 mil / 0,6 mil) | Sonnet 5.5 | ≈ US$ 0,012 |
| Imagem (foto + 1 referência: ~2–4 mil tokens de imagem na entrada; saída alta: ~4–6 mil tokens) | gpt-image-2.6 | ≈ US$ 0,14 a 0,21 |
| Quality (2 imagens, ~4 mil / 0,8 mil) | Sonnet 5.5 | ≈ US$ 0,016 |
| **Uma tentativa completa** | | **≈ US$ 0,16 a 0,23** |
| **Risco aprovado com 1,5 tentativa em média (hipótese)** | | **≈ US$ 0,27 a 0,38** |
| **Pior caso: 3 tentativas sem aprovação** | | **≈ US$ 0,50 a 0,70** (limitado por `RISCO_MAX_COST_USD`, padrão US$ 1,50) |

Em reais, multiplique pelo câmbio do dia. O que importa é o **custo por risco aprovado**, que inclui as tentativas reprovadas. A tabela `risco_generations` já guarda o custo acumulado por geração para esse cálculo.

## 5.3 Alavancas de custo

- `quality: 'medium'` no modelo de imagem nas tentativas 1 e 2 e `high` só na final (economia estimada de 60 a 70% por imagem; precisa ser validada no conjunto de referência).
- `gpt-image-2.5-*` custa metade do 2.6 por token.
- Avaliador em Sonnet; Opus só se a calibração mostrar ganho.
- Checagens determinísticas antes do avaliador (já implementado): uma imagem colorida ou cortada não gasta avaliação.
