# 4. Implantação

> Nada disto foi implantado ainda: depende da sua conta no Supabase, de uma chave de API do provedor de imagens e de uma chave da API do Claude. O código do servidor foi conferido com `deno check`, `deno lint` e os testes, mas **não rodou contra os serviços reais**.

## 4.1 O que você precisa criar

1. Projeto no **Supabase**. Para gerações com até 3 tentativas, prefira um plano pago (400 s por execução e mais folga). O plano grátis funciona por causa das etapas, mas com menos margem.
2. Conta na **OpenAI Platform** com faturamento ativo e chave de API. A documentação avisa que algumas organizações precisam ser verificadas para usar os modelos de imagem. Ou, como alternativa, conta na **Black Forest Labs** (FLUX).
3. Conta no **Claude Console** com chave de API.

## 4.2 Variáveis de ambiente (Supabase → Edge Functions → Secrets)

Veja `backend/.env.example`. Nunca coloque essas chaves no app.

| Variável | Obrigatória | Exemplo / padrão |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | sim (o Supabase já fornece) | — |
| `IMAGE_PROVIDER` | não | `openai` (ou `bfl`) |
| `IMAGE_MODEL` | não | `gpt-image-2.6-sunburst` (ou `flux-2-pro`) |
| `OPENAI_API_KEY` | se `openai` | `sk-…` |
| `OPENAI_INPUT_FIDELITY` | não | `high` para preservar mais a foto (custa mais por imagem de entrada) |
| `BFL_API_KEY`, `FLUX_PRICE_USD` | se `bfl` | preço por imagem, tirado da calculadora da BFL |
| `ANTHROPIC_API_KEY` | sim | `sk-ant-…` |
| `VISION_MODEL` | não | `claude-sonnet-5-5` |
| `RISCO_MAX_ATTEMPTS` | não | `3` |
| `RISCO_MAX_COST_USD` | não | `1.5` |
| `RISCO_APPROVAL_THRESHOLD` | não | `85` |
| `RISCO_MAX_PER_HOUR` | não | `6` |
| `ALLOWED_ORIGINS` | sim | domínio(s) do app, separados por vírgula |
| `INTERNAL_SECRET` | sim | texto aleatório longo (encadeia as etapas) |
| `CRON_SECRET` | sim | texto aleatório longo (retenção) |

## 4.3 Passos

```bash
npm i -g supabase            # ou: brew install supabase/tap/supabase
supabase login
supabase link --project-ref <ref-do-projeto>
supabase db push             # aplica supabase/migrations/20261205000000_riscos_v3.sql
supabase secrets set --env-file backend/.env    # depois de preencher a partir do .env.example
supabase functions deploy risco --project-ref <ref-do-projeto>
```

- Em **Authentication**, ative o login por e-mail (link mágico) ou Google.
- Envie as **referências de estilo** aprovadas para o bucket `marca/<id-do-estilo>/` (no máximo 2 por estilo; ex.: `marca/retrato_sem_rosto/familia.png`). O seu risco da família é um bom primeiro exemplo de `retrato_sem_rosto`.
- Agende a retenção uma vez por dia (Supabase → Integrations → Cron, ou qualquer agendador) com `POST https://<projeto>.supabase.co/functions/v1/risco/purge` e o cabeçalho `Authorization: Bearer <CRON_SECRET>`.

## 4.4 Ligar o app ao servidor

O app procura `window.JP_RISCO_API`. Num app próprio com supabase-js:

```html
<script type="module">
  import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
  const sb = createClient('https://<projeto>.supabase.co', '<anon key>');
  window.JP_RISCO_API = {
    baseUrl: 'https://<projeto>.supabase.co/functions/v1/risco',
    getToken: async () => (await sb.auth.getSession()).data.session?.access_token,
    uploadPhoto: async (blob, name) => {
      const { data: { user } } = await sb.auth.getUser();
      const path = `${user.id}/${crypto.randomUUID()}.jpg`;
      const { error } = await sb.storage.from('fotos').upload(path, blob, { contentType: 'image/jpeg' });
      if (error) throw error; return path;
    },
  };
</script>
```

**Atenção:** o protótipo publicado como artefato no Claude não tem login nem servidor. Lá o botão "Gerar risco artístico" avisa que o motor não está conectado. O produto comercial deve rodar num site próprio (que pode reaproveitar `dist/index.html`), não dentro do artefato.

## 4.5 Depois de implantar, antes de abrir para clientes

1. Rodar 10 a 20 fotos de teste (com autorização) e conferir nos logs o tempo de cada etapa e a CPU da função. As checagens decodificam um PNG de 1024 px; se passar de 2 s de CPU, reduza a imagem antes de checar.
2. Confirmar nos registros de `risco_attempts` o formato real de `usage` do modelo de imagem e o custo calculado.
3. Calibrar o limite de aprovação com o conjunto de referência.
