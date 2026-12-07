# Ateliê Flora · Jardim de Pontos

Aplicativo de bordado livre de Renata Cerqueira da Costa: aulas, biblioteca de riscos, Laboratório de cores, Minhas meadas, criador de riscos e a tutora virtual Flora.

## Pastas

| Pasta | O que tem |
|---|---|
| `plataforma/` | Servidor de venda: compra (Stripe), login por link, acesso aos arquivos, dados das alunas. Veja `plataforma/README.md`. |
| `app/` | O aplicativo publicado, igual ao artefato no Claude (versão 1796611674-3959, 511 arquivos). Abra `app/index.html` em um servidor local. |
| `ferramentas/motor-de-pontos/` | Motor de pontos dos pilotos (Python): simulação, risco em PDF A4, mapa de pontos e testes de qualidade. |
| `ferramentas/biblioteca-do-livro/` | Scripts que extraíram e coloriram os 72 riscos do livro (o PDF do livro não está no repositório). |
| `ferramentas/gerador-v3/` | Gerador de riscos v3: código do app, Edge Function do Supabase, testes e documentação. |

## Rodar a versão de venda

Veja `plataforma/README.md` (modo teste local, testes, variáveis de ambiente e publicação).

## Rodar só o app no computador

```bash
cd app
python3 -m http.server 8000
# abra http://localhost:8000
```

Fora do Claude, recursos que dependem dele ficam desligados: a Flora com IA, salvar na conta, voz e downloads pelo Claude. O app avisa quando isso acontece.

## Chaves de API

Nenhuma chave está neste repositório. As chaves do gerador ficam só no servidor (veja `ferramentas/gerador-v3/backend/.env.example`). Nunca coloque um arquivo `.env` no Git.

## Direitos

© 2026 Renata Cerqueira da Costa. Os riscos, textos, imagens e vídeos são de uso exclusivo do Ateliê Flora. Os modelos de IA em `app/ia/` têm as licenças indicadas em `app/ia/LICENSE-*.txt`.
