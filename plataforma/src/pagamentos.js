// Checkout e confirmação de pagamento. O acesso só é liberado aqui, no servidor, a partir do evento do provedor.
// Cada evento é gravado pelo id antes de agir: um evento repetido é reconhecido e ignorado.
import { tx, now, novoId, garantirUsuario, liberarAcesso, revogarAcesso } from './db.js';

export function criarPagamentos(cfg, db, auth, stripe = null) {
  const produto = cfg.produto.id;

  /* ---------- criação do checkout ---------- */
  async function criarCheckout(emailInformado) {
    if (cfg.checkout === 'stripe') {
      const s = await stripe.checkout.sessions.create({
        mode: 'payment',
        line_items: [{ price: cfg.stripe.priceId, quantity: 1 }],
        customer_email: emailInformado || undefined,
        success_url: `${cfg.baseUrl}/compra/sucesso?sid={CHECKOUT_SESSION_ID}`,
        cancel_url: `${cfg.baseUrl}/comprar?cancelado=1`,
        metadata: { produto },
        payment_intent_data: { metadata: { produto } },
        locale: 'pt-BR',
      });
      registrarPendente(s.id, 'stripe', emailInformado, s.amount_total, s.currency);
      return { url: s.url, id: s.id };
    }
    // modo teste: nada é cobrado; a página de teste dispara os mesmos eventos que o Stripe enviaria
    const id = 'cs_teste_' + novoId().replace(/-/g, '');
    registrarPendente(id, 'teste', emailInformado, 9700, 'brl');
    return { url: `${cfg.baseUrl}/compra/teste?id=${id}`, id };
  }

  function registrarPendente(id, provedor, email, valor, moeda) {
    db.prepare(`INSERT OR IGNORE INTO compras (id, provedor, email, produto, status, valor, moeda, criado_em, atualizado_em)
      VALUES (?, ?, ?, ?, 'pendente', ?, ?, ?, ?)`).run(id, provedor, email || null, produto, valor ?? null, moeda ?? null, now(), now());
  }

  /* ---------- processamento de eventos (formato Stripe) ---------- */
  async function processarEvento(evt) {
    if (!evt || typeof evt.id !== 'string' || typeof evt.type !== 'string') return { status: 400, resultado: 'evento malformado' };
    const aEnviar = [];
    const resultado = tx(db, () => {
      const novo = db.prepare('INSERT OR IGNORE INTO eventos (id, tipo, recebido_em) VALUES (?, ?, ?)').run(evt.id, evt.type, now()).changes === 1;
      if (!novo) return 'duplicado: já processado';
      const o = evt.data && evt.data.object || {};
      let r = 'ignorado (tipo não usado)';
      switch (evt.type) {
        case 'checkout.session.completed':
          r = o.payment_status === 'paid' ? confirmar(o, aEnviar) : (registrarSessao(o, 'pendente'), 'aguardando pagamento (Pix/boleto)');
          break;
        case 'checkout.session.async_payment_succeeded': r = confirmar(o, aEnviar); break;
        case 'checkout.session.async_payment_failed': registrarSessao(o, 'falhou'); r = 'pagamento falhou'; break;
        case 'checkout.session.expired': registrarSessao(o, 'expirada'); r = 'checkout expirou'; break;
        case 'charge.refunded': r = o.refunded ? cancelarPorPagamento(o.payment_intent, 'reembolsada') : 'reembolso parcial: acesso mantido'; break;
        case 'charge.dispute.created': r = cancelarPorPagamento(o.payment_intent, 'contestada'); break;
      }
      db.prepare('UPDATE eventos SET resultado = ? WHERE id = ?').run(r, evt.id);
      return r;
    });
    for (const u of aEnviar) { try { await auth.enviarLink(u, 'compra'); } catch (e) { /* o acesso já foi liberado; a pessoa pode pedir o link em /entrar */ } }
    return { status: 200, resultado };
  }

  function registrarSessao(o, status) {
    if (!o.id) return;
    const email = (o.customer_details && o.customer_details.email) || o.customer_email || null;
    db.prepare(`INSERT INTO compras (id, provedor, email, produto, status, valor, moeda, pagamento_id, criado_em, atualizado_em)
      VALUES (?, 'stripe', ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET status = CASE WHEN compras.status IN ('paga','reembolsada','contestada') AND excluded.status IN ('pendente','expirada') THEN compras.status ELSE excluded.status END,
        email = COALESCE(excluded.email, compras.email), pagamento_id = COALESCE(excluded.pagamento_id, compras.pagamento_id),
        valor = COALESCE(excluded.valor, compras.valor), moeda = COALESCE(excluded.moeda, compras.moeda), atualizado_em = excluded.atualizado_em`)
      .run(o.id, email, (o.metadata && o.metadata.produto) || produto, status, o.amount_total ?? null, o.currency ?? null, o.payment_intent || null, now(), now());
  }

  function confirmar(o, aEnviar) {
    if (o.mode && o.mode !== 'payment') return 'ignorado: não é pagamento único';
    if (o.metadata && o.metadata.produto && o.metadata.produto !== produto) return `ignorado: produto ${o.metadata.produto}`;
    const email = (o.customer_details && o.customer_details.email) || o.customer_email;
    if (!email) throw new Error('pagamento confirmado sem e-mail: verificar no painel do Stripe');
    const u = garantirUsuario(db, email);
    registrarSessao(o, 'paga');
    db.prepare('UPDATE compras SET usuario_id = ? WHERE id = ?').run(u.id, o.id);
    liberarAcesso(db, u.id, produto, 'compra ' + o.id, cfg.acessoDias);
    aEnviar.push(u);
    return 'acesso liberado para ' + u.email;
  }

  function cancelarPorPagamento(pagamentoId, status) {
    if (!pagamentoId) return 'sem pagamento associado';
    const c = db.prepare('SELECT * FROM compras WHERE pagamento_id = ?').get(pagamentoId);
    if (!c) return 'pagamento não encontrado (nada a revogar)';
    db.prepare('UPDATE compras SET status = ?, atualizado_em = ? WHERE id = ?').run(status, now(), c.id);
    if (c.usuario_id) revogarAcesso(db, c.usuario_id, c.produto, `${status} ${c.id}`);
    return `acesso revogado (${status})`;
  }

  /* ---------- webhook do Stripe: valida a assinatura com o corpo bruto ---------- */
  async function webhookStripe(corpoBruto, assinatura) {
    let evt;
    try { evt = stripe.webhooks.constructEvent(corpoBruto, assinatura, cfg.stripe.webhookSecret); }
    catch (e) { return { status: 400, resultado: 'assinatura inválida' }; }
    try { return await processarEvento(evt); }
    catch (e) { console.error('erro ao processar evento', evt.id, e.message); return { status: 500, resultado: 'erro; o Stripe vai reenviar' }; }
  }

  /* ---------- modo teste: simula o que o Stripe enviaria ---------- */
  function eventoTeste(compraId, tipo, extra = {}) {
    const c = db.prepare('SELECT * FROM compras WHERE id = ?').get(compraId);
    if (!c || c.provedor !== 'teste') return null;
    const pi = c.pagamento_id || 'pi_teste_' + compraId.slice(-12);
    const email = extra.email || c.email;
    const evId = extra.repetirDe || 'evt_teste_' + novoId().replace(/-/g, '');
    const obj = tipo.startsWith('charge.')
      ? { id: 'ch_teste', object: 'charge', payment_intent: pi, refunded: true }
      : { id: compraId, object: 'checkout.session', mode: 'payment', payment_status: tipo === 'checkout.session.completed' ? (extra.pendente ? 'unpaid' : 'paid') : 'paid',
          amount_total: c.valor, currency: c.moeda, customer_details: { email }, customer_email: email, metadata: { produto }, payment_intent: pi };
    return { id: evId, type: tipo, data: { object: obj } };
  }

  function statusCompra(id) {
    const c = db.prepare('SELECT status, email FROM compras WHERE id = ?').get(id);
    return c ? { status: c.status, email: c.email } : null;
  }

  return { criarCheckout, processarEvento, webhookStripe, eventoTeste, statusCompra };
}
