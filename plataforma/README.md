# Plataforma de venda do FloraIA

Servidor que vende e entrega o app: página de compra, pagamento, login por link no e-mail, acesso aos arquivos, dados de cada aluna e o conteúdo editado pela dona. O app em `../app` é o mesmo do artefato no Claude e não foi reescrito. Uma ponte (`public/claude-shim.js`) faz o papel do ambiente do Claude.

Fluxo da v1: **compra confirmada → acesso → escolha do risco → simulação de cores → molde A4 no tamanho real.**

A auditoria completa (o que roda fora do Claude, o que depende dele, o que é simulado e o que persiste) está em [`../AUDITORIA.md`](../AUDITORIA.md). O roteiro para testar tudo antes de vender está em [`ROTEIRO-DE-TESTES.md`](ROTEIRO-DE-TESTES.md).

## Rodar no computador (modo teste, sem cobrança)

Requisitos: Node 22.13 ou mais novo. Nenhuma conta externa é necessária no modo teste.

```bash
cd plataforma
npm install
cp .env.example .env        # já vem com CHECKOUT_PROVIDER=teste
# opcional: ADMIN_EMAILS=seu@email.com no .env, para entrar como dona
npm run dev                 # abre em http://localhost:3000
```

Para ensaiar o fluxo:

1. Abra `http://localhost:3000`, digite um e-mail e toque em **Comprar e acessar**.
2. Na página amarela de teste, toque em **Simular pagamento aprovado** (e, se quiser, em **Reenviar o último evento (duplicado)** para ver o duplicado ser ignorado).
3. Vá em **Entrar**, digite o mesmo e-mail e toque no link que aparece na tela. Em desenvolvimento, o e-mail também é impresso no terminal.

Para entrar como dona: coloque seu e-mail em `ADMIN_EMAILS` e peça o link em **Entrar**. A dona entra sem compra e vê o botão **Editar app**.

## Testes

```bash
npm test                              # 17 testes do servidor
python3 testes/moldes_a4.py ../app    # escala de todos os moldes visíveis na biblioteca e das aulas
python3 testes/e2e_fluxo.py           # navegador, celular e computador, do pagamento ao PDF (inclui o Editar app)
```

O teste de ponta a ponta precisa de `pip install playwright pymupdf numpy pillow` e `playwright install chromium`.

| Teste | O que confere |
|---|---|
| `servidor.test.js` | configuração de produção, app fechado sem login, link de uso único, Pix pendente, reembolso e contestação, webhook assinado, eventos duplicados e simultâneos, checkout do Stripe, origem, Range de vídeo, limite de pedidos |
| `acesso.test.js` | 12 meses de acesso, acesso vencido fecha o app, nova compra renova, lista de espera, ativação por código |
| `conteudo.test.js` | conteúdo editado pela dona (só ela grava, alunas leem), envio de imagens (tipo e assinatura conferidos), semente do Claude |
| `moldes_a4.py` | página A4, círculo do bastidor entre 143,7 e 145,6 mm e régua de 50 mm medidos dentro de cada PDF |
| `e2e_fluxo.py` | a dona renomeia um risco e publica um risco novo (PDF gerado no navegador medido); a aluna compra, entra, vê a edição, baixa o molde, pinta no Laboratório, exporta e recupera as meadas do servidor |

## Variáveis de ambiente

Veja `.env.example`. Em produção o servidor **não inicia** se faltar algo obrigatório, e explica o que falta.

| Variável | Obrigatória em produção | Para quê |
|---|---|---|
| `NODE_ENV` | sim (`production`) | Liga as travas de produção |
| `BASE_URL` | sim (https) | Endereço público, usado nos links |
| `DB_FILE` | sim (disco persistente) | Banco SQLite (compras, acessos, dados das alunas, conteúdo editado) |
| `CHECKOUT_PROVIDER` | sim (`stripe`) | `teste` é recusado em produção |
| `STRIPE_SECRET_KEY` | sim | Cria o checkout |
| `STRIPE_WEBHOOK_SECRET` | sim | Confere a assinatura dos avisos de pagamento |
| `STRIPE_PRICE_ID` | sim | Preço do produto no Stripe |
| `RESEND_API_KEY`, `EMAIL_FROM` | sim | Envia o link de acesso |
| `ADMIN_EMAILS` | não, mas recomendado | Quem entra sem compra e edita o app |
| `ACESSO_DIAS` | não (padrão 365) | Prazo do acesso depois da compra |
| `ASSETS_DIR` | não | Imagens enviadas no Editar app (padrão: ao lado do banco, no disco persistente) |
| `SEED_DIR` | não | Conteúdo exportado do Claude (padrão: `seed/`) |
| `PRODUTO_PRECO_TEXTO` | não | Texto do preço na página (o valor cobrado é o do Stripe) |

## Pagamento (Stripe)

- **O acesso só é liberado no servidor**, quando chega o aviso assinado do Stripe (webhook). A página de sucesso não libera nada.
- **Eventos usados:**
  - `checkout.session.completed`: libera se estiver pago; se for Pix ou boleto, espera.
  - `checkout.session.async_payment_succeeded`: libera (confirmação do Pix ou boleto).
  - `checkout.session.async_payment_failed` e `checkout.session.expired`: registra.
  - `charge.refunded` (reembolso total) e `charge.dispute.created`: revogam o acesso.
- **Eventos duplicados:** cada evento é gravado pelo id antes de agir, dentro de uma transação. Um evento repetido, mesmo chegando ao mesmo tempo, é processado uma vez só e não manda um segundo e-mail.
- **Prazo:** cada compra libera `ACESSO_DIAS` dias (12 meses por padrão). Uma compra nova recomeça a contagem.

Para ensaiar com o Stripe de teste, sem cobrança real, siga a parte 2 do [roteiro de testes](ROTEIRO-DE-TESTES.md).

## Conteúdo editado pela dona

O botão **Editar app** (biblioteca, Comece por aqui, riscos novos, textos e fotos) grava no servidor:

- `conteudo/biblioteca` e `conteudo/textos` na tabela `conteudo`: todas as alunas com acesso leem; só e-mails de `ADMIN_EMAILS` gravam.
- Imagens e PDFs enviados em `ASSETS_DIR`, servidos em `/_blob/<id>` só para quem tem acesso. Só PNG, JPG, WebP e PDF, até 20 MB, com o conteúdo conferido pelos primeiros bytes.
- `seed/`: o que a dona já tinha editado dentro do Claude, exportado em 10/12/2026. Entra no banco na primeira subida e nunca sobrescreve edições feitas depois (veja `seed/LEIA-ME.md`).

**Atenção:** depois de publicar, edite pelo site. O que for editado dentro do Claude não chega ao site sozinho; é preciso exportar de novo para `seed/`.

## Publicação (Render, com Docker)

1. **Crie o serviço:** no Render, escolha **New › Blueprint** e aponte para este repositório. O `render.yaml` cria o serviço com um disco de 1 GB em `/data` (banco e imagens enviadas).
2. **Preencha as variáveis** marcadas como secretas: `BASE_URL`, as chaves do Stripe e do Resend, `EMAIL_FROM` e `ADMIN_EMAILS`.
3. **Configure o webhook no Stripe:** em **Developers › Webhooks**, crie um endpoint `https://SEU-DOMINIO/api/webhooks/stripe` com os 6 eventos acima e copie o `whsec_...` para `STRIPE_WEBHOOK_SECRET`.
4. **Verifique o domínio de envio** no Resend, para que o link não caia no spam.
5. **Ensaie em produção antes de vender:** use chaves de teste com `PERMITIR_STRIPE_TESTE=1` e siga a parte 3 do roteiro. Depois troque para as chaves `sk_live_...` e apague essa variável.
6. **Backup:** o disco `/data` guarda tudo o que não está no Git (compras, acessos, dados das alunas e edições). Ative os snapshots do disco no Render ou copie `atelie.sqlite` e a pasta `assets` regularmente.

Qualquer serviço que rode Docker com disco persistente serve (Railway, Fly.io, um VPS).

## Suporte

```bash
npm run liberar -- maria@exemplo.com             # libera o acesso por ACESSO_DIAS e envia o link
npm run liberar -- maria@exemplo.com --revogar   # revoga
```

## O que fica fora da v1

- **Flora com IA:** a ponte devolve `sample: null`, e o app mostra o aviso que já existia. Para ligar, é preciso uma rota no servidor com `ANTHROPIC_API_KEY` e um limite de uso por aluna.
- **Gerador de risco por foto:** continua em teste e fica desligado no site (o app mostra a lista de espera). O código está preservado. Veja a seção 6 de `../AUDITORIA.md`.
- **Ativação do kit por código:** `/api/ativar` responde que a ativação abre com o lote 1.
- **Planos grátis e kit:** na v1 só existe o Flora Essencial. A página de ofertas do app mostra o kit e o presente como lista de espera.
