# Roteiro de testes do fluxo completo

Siga as partes em ordem. Cada uma só começa quando a anterior passou. Marque cada item conferido.

Fluxo vendido: **compra confirmada → acesso → escolha de um risco autoral → simulação de cores → download do molde A4 no tamanho anunciado.**

## Parte 1 · No computador, sem nenhuma conta (modo teste)

Automático:

```bash
cd plataforma && npm install
npm test                              # esperado: 17 passam
python3 testes/moldes_a4.py ../app    # esperado: 0 falhas
python3 testes/e2e_fluxo.py           # esperado: "RESULTADO: tudo certo"
```

Manual (`npm run dev`, com `ADMIN_EMAILS=seu@email.com` no `.env`):

- [ ] `http://localhost:3000` abre a página de compra. `/app/` sem login manda para **Entrar**.
- [ ] Comprar com um e-mail novo → **Simular pagamento aprovado** → a página diz que o acesso foi liberado.
- [ ] **Reenviar o último evento (duplicado)** → o registro diz "duplicado" e nenhum segundo e-mail aparece no terminal.
- [ ] **Entrar** com esse e-mail → o link abre o app. Usar o mesmo link de novo → "Este link expirou ou já foi usado".
- [ ] Na biblioteca, escolher um risco autoral → **Baixar risco (PDF)**.
- [ ] **Colorir no Laboratório** → pintar duas partes → exportar o PDF.
- [ ] Meu Ateliê mostra **Flora Essencial**. **Sair da conta** fecha o app.
- [ ] Entrar com o e-mail da dona (sem comprar) → aparece **Editar app**. Renomear um risco e salvar → numa janela anônima, como aluna, o nome novo aparece.

## Parte 2 · No computador, com o Stripe de teste (nada é cobrado)

Precisa de: conta Stripe em modo teste, um produto com preço (`price_...`) e o Stripe CLI.

```bash
# .env: CHECKOUT_PROVIDER=stripe, STRIPE_SECRET_KEY=sk_test_..., STRIPE_PRICE_ID=price_...
stripe listen --forward-to localhost:3000/api/webhooks/stripe   # copie o whsec_... para STRIPE_WEBHOOK_SECRET
npm run dev
```

- [ ] Comprar com o cartão `4242 4242 4242 4242` (qualquer data futura e CVC) → o terminal do `stripe listen` mostra `checkout.session.completed` com resposta 200 → **Entrar** funciona.
- [ ] Cartão recusado `4000 0000 0000 0002` → o acesso **não** é liberado.
- [ ] No painel do Stripe, **reenviar** o mesmo evento → resposta 200 com "duplicado"; nenhum segundo e-mail.
- [ ] Reembolsar o pagamento no painel → `charge.refunded` → o app volta a mandar para **Comprar**.
- [ ] Se for vender com Pix ou boleto: ativar no Stripe, pagar em modo teste e conferir que o acesso só abre depois de `checkout.session.async_payment_succeeded`.

## Parte 3 · Publicado, ainda com chaves de teste

Precisa de: domínio, hospedagem com disco persistente, Resend com domínio verificado. Variáveis de produção com `PERMITIR_STRIPE_TESTE=1`.

- [ ] `https://SEU-DOMINIO/saude` responde `{"ok":true,"checkout":"stripe"}`.
- [ ] O webhook do Stripe aponta para `https://SEU-DOMINIO/api/webhooks/stripe` com os 6 eventos do README.
- [ ] Compra de teste → o **e-mail chega** (confira se não caiu no spam) → o link abre o app.
- [ ] No celular: escolher um risco, pintar no Laboratório, baixar o molde.
- [ ] **Impressão real:** imprimir o molde em A4, escala 100% ("tamanho real", sem "ajustar à página"). Medir com régua:
  - [ ] a régua do pé da página mede **5,0 cm**;
  - [ ] o círculo do bastidor mede **14,5 cm** de diâmetro (moldes do livro: 14,4 cm).
  - Se a régua não medir 5 cm, a impressora está reduzindo: ajuste a escala e repita.
- [ ] Reiniciar o serviço (deploy novo) → a aluna continua com acesso, as meadas continuam lá e as edições da dona continuam lá (prova de que o disco persiste).
- [ ] Entrar como dona e publicar um risco novo pelo Editar app → a aluna vê o risco e baixa o PDF; imprimir e medir a régua.

## Parte 4 · Virada para a venda real

- [ ] Trocar para `sk_live_...`, o `price_...` de produção e o `whsec_...` do endpoint de produção. Apagar `PERMITIR_STRIPE_TESTE`.
- [ ] Preço, prazo de 12 meses e textos aprovados (`precosAprovados:true` no app) e dados da empresa preenchidos nos Termos e na Privacidade.
- [ ] Uma compra real de valor baixo (um preço de teste em produção, ou a primeira venda) seguida de reembolso, conferindo que o acesso abre e depois fecha.
- [ ] Backup do disco ligado e um teste de restauração feito.

## Se algo falhar

| Sintoma | Onde olhar |
|---|---|
| Pagou e não recebeu acesso | Stripe › Webhooks › tentativas do evento; a resposta do servidor diz o motivo. Liberar à mão: `npm run liberar -- email` |
| E-mail não chega | Resend › Logs; domínio verificado; tabela `emails_enviados` |
| Molde sai menor | Impressão não está em 100%; peça para conferir a régua de 5 cm |
| Edição da dona não aparece | A dona está em `ADMIN_EMAILS`? A aluna recarregou a página? |
