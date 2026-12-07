# Jardim de Pontos · Gerador de riscos v3

Transforma fotos em riscos de bordado livre. Um modelo generativo de imagem desenha, um modelo multimodal analisa, dirige e avalia, e o código confere tudo antes de entregar. Para desenhos e riscos já prontos, o risco automático (sem IA) continua rápido e fiel.

**Estado (05/12/2026):** fases 1 a 4 implementadas e testadas sem rede. O motor artístico **ainda não rodou de verdade**: depende das suas contas (Supabase, OpenAI ou BFL, e Claude). Não está pronto para produção.

| Pasta | O que é |
|---|---|
| `docs/` | 1 diagnóstico · 2 arquitetura, decisões, API, banco · 3 agentes e qualidade · 4 implantação · 5 custos · 6 relatório de testes · 7 pendências · 8 ciência de dados |
| `frontend/` | módulos do app (vetorização, SVG seguro, exportação, interface), `build.mjs`, `dist/index.html` e testes |
| `backend/` | Edge Function `risco`, núcleo do motor (`_shared/core`), migração SQL, testes e `.env.example` |

## Rodar os testes

```bash
cd frontend && node --test tests/*.test.cjs                          # 20 testes
cd backend && npm install && npm run typecheck && npm test           # 32 testes
cd backend/supabase/functions/risco && deno check index.ts && deno lint index.ts ../_shared/core/
python3 frontend/tests/e2e/risco.e2e.py frontend/dist/index.html     # 33 verificações (precisa de playwright, pypdf, pillow)
```

## Calibrar e experimentar

```bash
cd backend
node tools/calibrate.ts avaliacoes-riscos.csv --precisao 0.9 --atual 85     # CSV baixado no app
node tools/experiment.ts manifesto.json variantes.json --ensaio            # tire --ensaio quando houver chaves
```

## Montar o app

```bash
cd frontend && node build.mjs <index.html atual do Ateliê Flora> dist/index.html
```
