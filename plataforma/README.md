# Plataforma de venda do FloraIA

Servidor que vende e entrega o app: página de compra, pagamento, login por link no e-mail, acesso aos arquivos e gravação dos dados de cada aluna. O app em `../app` não foi reescrito. Uma ponte (`public/claude-shim.js`) faz o papel do ambiente do Claude.

Fluxo da v1: **compra confirmada → acesso → escolha do risco → simulação de cores → molde A4 no tamanho real.**

## Plano comercial v1 (dez/2026)

| Oferta | Como vende | O que libera |
|---|---|---|
| Primeiro Ponto (grátis) | `/api/cadastro` (e-mail + aceite dos termos) | Materiais, nó francês, 3 vídeo-aulas de preparação, 5 moldes e 1 passo a passo (controle no app) |
| Flora Essencial | Stripe (`STRIPE_PRICE_ESSENCIAL`) | App inteiro por `ACESSO_MESES` (12). Recompra soma ao prazo |
| Kit Jardim de Pontos + Flora | Stripe com endereço e frete, **só se** `STRIPE_PRICE_KIT` existir; sem isso, lista de espera | Acesso de 12 meses para quem compra |
| Kit Presente | Stripe (`STRIPE_PRICE_PRESENTE`) ou lista de espera | Gera um código FLORA-XXXX-XXXX enviado a quem compra |

- **Página de venda pública** em `/` e `/comprar` (`public/venda.html`), Termos e Privacidade em `/termos` e `/privacidade`. Imagens públicas só da lista `VITRINE` em `src/server.js`.
- **Código do kit:** `npm run codigos -- --lote L1 --qtd 50 > codigos-L1.csv` gera os códigos dos cartões (no banco fica só o hash). A aluna digita em Ofertas › Ganhou ou comprou um kit? (`/api/ativar`).
- **Lista de espera** (`/api/lista`): gerador por foto, kit e presente; exige consentimento; tabela `lista_espera`. Para exportar: `sqlite3 $DB_FILE "select * from lista_espera"`.
- **Vídeo-aulas pagas** (aula5–12, jp*) só são entregues pelo servidor com acesso pago. Os limites de moldes e de passo a passo do plano grátis são controlados no app (limitação conhecida).
- **Criar meu risco** fica fora do site (aparece "em breve" com lista de espera); continua no artefato do Claude para o piloto.

## Rodar no computador (modo teste, sem cobrança)

Requisitos: Node 22.13 ou mais novo.

```bash
cd plataforma
npm install
cp .env.example .env        # já vem com CHECKOUT_PROVIDER=teste
npm run dev                 # abre em http://localhost:3000
```

Para ensaiar o fluxo:

1. Abra `http://localhost:3000` (página de venda), toque em **Quero o Essencial**, digite um e-mail, aceite os termos e siga para o pagamento. Para o plano grátis, use **Começar grátis**.
2. Na página amarela de teste, toque em **Simular pagamento aprovado**.
3. Vá em **Entrar**, digite o mesmo e-mail e toque no link que aparece na tela. Em desenvolvimento, o e-mail também é impresso no terminal.

## Testes

```bash
npm test                          # 20 testes do servidor: acesso, login, webhooks, ofertas, validade, código do kit, lista de espera, migração
python3 testes/moldes_a4.py ../app   # confere os 72 moldes: A4, círculo de 144,2 mm, régua de 50 mm
python3 testes/e2e_fluxo.py       # navegador (celular e computador): compra → login → risco → molde → Laboratório → PDF
```

O teste de ponta a ponta precisa de `pip install playwright pymupdf numpy pillow` e `playwright install chromium`.

## Variáveis de ambiente

Veja `.env.example`. Em produção o servidor **não inicia** se faltar algo obrigatório, e explica o que falta.

| Variável | Obrigatória em produção | Para quê |
|---|---|---|
| `NODE_ENV` | sim (`production`) | Liga as travas de produção |
| `BASE_URL` | sim (https) | Endereço público, usado nos links |
| `DB_FILE` | sim (disco persistente) | Banco SQLite (compras, acessos, dados das alunas) |
| `CHECKOUT_PROVIDER` | sim (`stripe`) | `teste` é recusado em produção |
| `STRIPE_SECRET_KEY` | sim | Cria o checkout |
| `STRIPE_WEBHOOK_SECRET` | sim | Confere a assinatura dos avisos de pagamento |
| `STRIPE_PRICE_ESSENCIAL` | sim | Preço do Flora Essencial no Stripe (aceita o nome antigo `STRIPE_PRICE_ID`) |
| `STRIPE_PRICE_KIT`, `STRIPE_PRICE_PRESENTE` | não | Sem eles, kit e presente ficam em pré-venda (lista de espera) |
| `STRIPE_SHIPPING_RATE` | não | Frete do kit cadastrado no Stripe |
| `CONTATO_EMAIL` | sim | Contato nos Termos, na Privacidade e para pedidos da LGPD |
| `EMPRESA_NOME`, `EMPRESA_CNPJ` | não (recomendado) | Responsável nos Termos e na Privacidade |
| `ACESSO_MESES` | não | Validade do acesso pago (padrão 12) |
| `RESEND_API_KEY`, `EMAIL_FROM` | sim | Envia o link de acesso |
| `ADMIN_EMAILS` | não | Quem vê a aprovação dos pilotos |
| `PRECO_ESSENCIAL_TEXTO`, `PRECO_KIT_TEXTO`, `PRECO_PRESENTE_TEXTO` | não | Texto dos preços na página (o valor cobrado é o do Stripe) |

## Pagamento (Stripe)

- **O acesso só é liberado no servidor**, quando chega o aviso assinado do Stripe (webhook). A página de sucesso não libera nada.
- **Eventos usados:**
  - `checkout.session.completed`: libera se estiver pago; se for Pix ou boleto, espera.
  - `checkout.session.async_payment_succeeded`: libera (confirmação do Pix ou boleto).
  - `checkout.session.async_payment_failed` e `checkout.session.expired`: registra.
  - `charge.refunded` (reembolso total) e `charge.dispute.created`: revogam o acesso.
- **Eventos duplicados:** cada evento é gravado pelo id antes de agir, dentro de uma transação. Um evento repetido, mesmo chegando ao mesmo tempo, é processado uma vez só e não manda um segundo e-mail.

Para ensaiar com o Stripe de teste, sem cobrança real:

```bash
# .env: CHECKOUT_PROVIDER=stripe, STRIPE_SECRET_KEY=sk_test_..., STRIPE_PRICE_ID=price_...
stripe listen --forward-to localhost:3000/api/webhooks/stripe   # mostra o whsec_... para STRIPE_WEBHOOK_SECRET
npm run dev
# pague com o cartão de teste 4242 4242 4242 4242, qualquer data futura e qualquer CVC
stripe trigger checkout.session.completed                      # opcional: evento avulso
```

## Publicação (Render, com Docker)

1. **Crie o serviço:** no Render, escolha **New › Blueprint** e aponte para este repositório. O `render.yaml` cria o serviço com um disco de 1 GB em `/data`.
2. **Preencha as variáveis** marcadas como secretas: `BASE_URL`, as chaves do Stripe e do Resend, `EMAIL_FROM` e `ADMIN_EMAILS`.
3. **Configure o webhook no Stripe:** em **Developers › Webhooks**, crie um endpoint `https://SEU-DOMINIO/api/webhooks/stripe` com os 6 eventos acima e copie o `whsec_...` para `STRIPE_WEBHOOK_SECRET`.
4. **Verifique o domínio de envio** no Resend, para que o link não caia no spam.
5. **Ensaie em produção antes de vender:** use chaves de teste com `PERMITIR_STRIPE_TESTE=1`. Depois troque para as chaves `sk_live_...` e apague essa variável.

Qualquer serviço que rode Docker com disco persistente serve (Railway, Fly.io, um VPS).

## Suporte

```bash
npm run liberar -- maria@exemplo.com             # libera o acesso manualmente e envia o link
npm run liberar -- maria@exemplo.com --revogar   # revoga
```

## O que fica fora da v1

- **Flora com IA:** a ponte devolve `sample: null`, e o app mostra o aviso que já existia. Para ligar, é preciso uma rota no servidor com `ANTHROPIC_API_KEY` e um limite de uso por aluna.
- **Gerador de risco por foto:** continua em teste. A parte que roda no aparelho funciona. A parte com IA no servidor está em `../ferramentas/gerador-v3` e ainda não tem contas.
