# 2. Arquitetura atual e proposta

## 2.1 Antes (v2)

```
navegador: foto → k-means / bordas → esqueleto → traço guloso → canvas
           (opcional) Claude via window.claude.sample → coordenadas SVG escritas à mão
```
Tudo rodava no navegador, sem servidor, sem histórico, sem avaliação e sem custo controlado.

## 2.2 Depois (v3)

```
APP (Ateliê Flora)                                SERVIDOR (Supabase Edge Function "risco", Deno)
┌──────────────────────────────┐   HTTPS + JWT   ┌──────────────────────────────────────────────┐
│ 1 foto (normalizada: JPEG,   │ ──────────────▶ │ POST /generations (Idempotency-Key)          │
│   ≤2048 px, sem EXIF)        │                 │   valida → cria linha → dispara etapa        │
│ 2–5 estilo, nível, bastidor, │                 │ etapa 1  Flora Vision   (Claude) → JSON      │
│   decoração, ajustes         │                 │ etapa 2  Art Director   (Claude) → JSON      │
│ 6 gerar → acompanha status   │ ◀── polling ─── │ etapa 3+ Image Engine   (GPT Image ou FLUX)  │
│ 7 aprovar (só se aprovado    │                 │          checagens determinísticas           │
│   pelo controle de qualidade)│                 │          Flora Quality  (Claude) → nota 0–100│
│ 8 cores pela geometria       │                 │          até 3 tentativas / teto de custo    │
│ 9 PDF/PNG/SVG em escala real │                 │ fim: approved | needs_review | failed        │
│ Web Worker: vetorização,     │                 └──────────────────────────────────────────────┘
│ regiões, fidelidade          │                   Postgres (RLS) · Storage privado (fotos, riscos, marca)
└──────────────────────────────┘
```

**Princípios**

- **A IA generativa desenha e o código confere.** O modelo de imagem reinterpreta a foto. Checagens sem IA (resolução, fundo branco, cor, manchas pretas, cortes na borda) e um avaliador multimodal decidem se o risco passa. A nota final é recalculada pelo sistema a partir dos critérios, e a contagem de pessoas e animais é comparada com a análise da foto.
- **O risco aprovado é a fonte de verdade.** Cores, áreas e exportações usam a geometria dele. A referência colorida nunca redesenha.
- **Nada reprovado é entregue como aprovado.** Sem aprovação depois das tentativas, o risco vai para revisão humana (`needs_review`), e o app não deixa aprovar nem baixar.
- **Processamento em etapas.** Uma Edge Function do Supabase tem limite de 150 s (grátis) ou 400 s (pago) e 2 s de CPU por chamada (conferido em 05/12/2026). Por isso cada etapa (análise, direção, cada tentativa) roda numa chamada própria, e o estado fica no banco (`attempts_done`, `next_corrections`, `locked_until`).
- **Provedores trocáveis.** `ImageProvider` e `VisionLLM` são interfaces. Trocar de modelo é mudar `IMAGE_PROVIDER` e `IMAGE_MODEL`.

## 2.3 Decisões técnicas e por quê

| Decisão | Alternativas avaliadas | Motivo |
|---|---|---|
| **OpenAI GPT Image (`gpt-image-2.6-sunburst`, endpoint `/v1/images/edits`) como provedor padrão** | FLUX.2 [pro] (BFL), Stable Diffusion + ControlNet | Edição a partir de foto com várias imagens de referência (até 16), boa obediência a instruções negativas ("sem olhos, sem sombras") e custo informado em `usage` (custo real por chamada). A documentação recomenda a família *sunburst* quando a precisão de edição importa. |
| **FLUX.2 [pro] como segundo provedor** | — | Até 8 referências pela API e resultado assíncrono por `polling_url`. O preço por imagem não está publicado na página de preços da BFL (consultada em 05/12/2026): é preciso configurar `FLUX_PRICE_USD`. |
| **SD + ControlNet fica fora por enquanto** | — | Exigiria hospedar GPUs ou um serviço de terceiros e calibrar modelos. Fica para uma comparação no conjunto de referência (golden dataset). |
| **Claude (`claude-sonnet-5-5`) para análise, direção e avaliação** | Opus 5.5 | Sonnet custa metade do Opus por token (US$ 2/10 contra 4/20 por milhão, conferido em 05/12/2026). O avaliador pode subir para Opus em `VISION_MODEL` se a calibração pedir. O Claude não gera imagens raster e não é usado para isso. |
| **Prompt do modelo de imagem montado por código** | Deixar o diretor de arte escrever o prompt inteiro | As regras críticas (número de pessoas, rosto sem feições, proibições, sem círculo) entram sempre, mesmo que o diretor esqueça. Foi assim que o teste achou o erro das flores pedidas que sumiam. |
| **Vetorização no navegador (Web Worker)** | No servidor | Não consome a cota de 2 s de CPU da função. O risco artístico já sai limpo, e o modo "desenho" vetoriza com fidelidade medida (F1 de 0,986 no teste). |
| **SVG só quando a fidelidade é ≥ 0,90** | Sempre oferecer SVG | Se o vetor perder detalhes, o PDF e o PNG usam o raster de alta resolução. |
| **PDF escrito à mão (sem biblioteca)** | jsPDF, pdf-lib | Zero dependências e controle total da escala. A validação foi feita com leitor externo (pypdf, pdftoppm). |
| **Supabase** (Auth, Postgres com RLS, Storage privado, Edge Functions) | Servidor próprio | Já cobre autenticação, arquivos privados com URL temporária e funções. O limite de tempo foi resolvido com as etapas. |

## 2.4 Estrutura dos arquivos

```
jardim-de-pontos-v3/
├── README.md
├── docs/                       diagnóstico, arquitetura, agentes, implantação, custos, testes, pendências
├── frontend/
│   ├── src/vector.js           visão e vetorização (grafo do esqueleto, RDP, suavização, regiões, fidelidade)
│   ├── src/svgsafe.js          leitura segura de SVG/dados de caminho (sem scripts, sem refs externas)
│   ├── src/exporters.js        PDF A4 em escala real, PNG 300 dpi, SVG em cm
│   ├── src/ui-risco.js         interface "Criar meu risco" v3 (estado, worker, servidor, cores, exportação)
│   ├── src/section.html        HTML/CSS da seção
│   ├── build.mjs               monta o index.html único do Ateliê Flora
│   ├── dist/index.html         app montado (publicado no artefato)
│   └── tests/                  unitários (node --test) e ponta a ponta (Playwright)
└── backend/
    ├── supabase/migrations/20261205000000_riscos_v3.sql
    ├── supabase/functions/risco/index.ts          rotas HTTP e máquina de etapas
    ├── supabase/functions/_shared/core/
    │   ├── types.ts        contratos
    │   ├── styles.ts       biblioteca de estilos versionada + orçamento de detalhe por bastidor
    │   ├── prompts.ts      prompts versionados dos agentes (PROMPT_VERSION)
    │   ├── providers.ts    OpenAI, BFL/FLUX, Anthropic + fábrica por variável de ambiente
    │   ├── pipeline.ts     etapas (análise, direção, tentativa) e execução completa
    │   ├── validate.ts     validação dos JSON dos agentes
    │   ├── checks.ts       checagens determinísticas da imagem
    │   └── image-safety.ts tipo real, dimensões e remoção de EXIF/GPS
    ├── tests/core.test.ts
    └── .env.example
```

O prompt pedia pastas separadas (`agents/`, `providers/`, `quality/`, `billing/`…). Mantive tudo num só `_shared/core/` com um arquivo por responsabilidade, porque é o formato que as Edge Functions do Supabase importam sem configuração extra. `billing/` e `analytics/` ficam para a Fase 6.

## 2.5 Contrato da API

Base: `https://<projeto>.supabase.co/functions/v1/risco`. Todas as rotas da cliente exigem `Authorization: Bearer <JWT do Supabase Auth>`.

| Método e rota | Corpo / cabeçalhos | Resposta |
|---|---|---|
| `POST /generations` | `Idempotency-Key` (8–80 caracteres `[A-Za-z0-9_-]`); JSON `{photo_path, style_id, difficulty, hoop_cm, decorations:{allowed, items[]}, preferences:{removeGlasses, keepAccessories, simplifyHair, removeBackground, notes}}` | `202 {id, status}`. Chave repetida devolve `200 {id, status, reused:true}`. Erros: `400` (validação), `401`, `429` (limite por hora) |
| `GET /generations/:id` | — | `{id, status, score, approved_by_system, client_approved_at, result_url (assinada, 10 min), attempts:[{n, score, approved, error, failures[], critical_errors[], corrections[]}], error, prompt_version}` |
| `POST /generations/:id/cancel` | — | `{id, status:'cancelled'}` (sem efeito se já terminou) |
| `POST /generations/:id/approve` | — | `{client_approved:true}`. Devolve `409` se o controle de qualidade não aprovou |
| `DELETE /generations/:id` | — | apaga foto, tentativas e registro (LGPD) |
| `POST /purge` | `Authorization: Bearer CRON_SECRET` | apaga fotos com mais de 30 dias |
| `POST /internal/step` | `Authorization: Bearer INTERNAL_SECRET` | uso interno (próxima etapa) |

`status`: `queued → analyzing → directing → generating ⇄ evaluating → approved | needs_review | failed | cancelled`.

A foto é enviada antes, pelo próprio app, para `fotos/<user_id>/<arquivo>` no Storage (as políticas de RLS só deixam gravar na pasta da própria usuária). O app manda uma foto já normalizada: orientação aplicada, até 2048 px e JPEG sem metadados. O servidor ainda remove EXIF/XMP por garantia.

## 2.6 Banco de dados

Arquivo `supabase/migrations/20261205000000_riscos_v3.sql`:

- **`risco_generations`**: pedido, configuração, análise, direção, melhor resultado, versão do prompt, provedor e modelos, custo acumulado (`cost_complete` = todos os provedores informaram custo), erro, estado das etapas (`attempts_done`, `next_corrections`, `locked_until`). `unique(user_id, idempotency_key)`.
- **`risco_attempts`**: cada tentativa, com prompt exato, imagem, checagens, avaliação, nota, custo e duração. `unique(generation_id, n)`.
- **RLS**: a cliente só **lê** o que é dela. Toda escrita passa pela função (service role).
- **Buckets privados**: `fotos` (15 MB, JPG/PNG/WebP), `riscos`, `marca` (referências de estilo aprovadas, por pasta de estilo).
- **Funções**: `risco_recent_count` (limite por hora), `risco_claim` e `risco_release` (trava curta por geração) e a view `risco_photos_to_purge` (retenção de 30 dias).
