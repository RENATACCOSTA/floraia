// Checkout e confirmação de pagamento. O acesso só é liberado aqui, no servidor, a partir do evento do provedor.
// Cada evento é gravado pelo id antes de agir: um evento repetido é reconhecido e ignorado.
import { tx, now, novoId, garantirUsuario, liberarAcesso, revogarAcesso, criarCodigo } from './db.js';
import { htmlCodigoPresente } from './email.js';

export function criarPagamentos(cfg, db, auth, enviarEmail, stripe = null) {
  const produto = cfg.produto.id;

  /* oferta à venda: no Stripe, precisa de preço cadastrado; no modo teste, o kit só com VENDER_KIT_TESTE=1 */
  function vendavel(id) {
    const o = cfg.ofertas[id]; if (!o) return false;
    if (cfg.checkout === 'stripe') return !!o.priceId;
    return id === 'essencial' || cfg.venderKitNoTeste;
  }
  const ofertasAVenda = () => Object.keys(cfg.ofertas).filter(vendavel);

  /* ---------- criação do checkout ---------- */
  async function criarCheckout(emailInformado, ofertaId = 'essencial') {
    const o = cfg.ofertas[ofertaId];
    if (!o || !vendavel(ofertaId)) throw Object.assign(new Error('Esta oferta ainda não está à venda. Entre na lista de espera para ser avisada.'), { status: 400 });
    const metadata = { produto, oferta: ofertaId };
    if (cfg.checkout === 'stripe') {
      const p = {
        mode: 'payment',
        line_items: [{ price: o.priceId, quantity: 1 }],
        customer_email: emailInformado || undefined,
        success_url: `${cfg.baseUrl}/compra/sucesso?sid={CHECKOUT_SESSION_ID}`,
        cancel_url: `${cfg.baseUrl}/?cancelado=1#ofertas`,
        metadata,
        payment_intent_data: { metadata },
        locale: 'pt-BR',
      };
      if (o.fisico) {   // kit: endereço de entrega e telefone; frete pelo valor cadastrado no Stripe (STRIPE_SHIPPING_RATE)
        p.shipping_address_collection = { allowed_countries: ['BR'] };
        p.phone_number_collection = { enabled: true };
        if (cfg.freteId) p.shipping_options = [{ shipping_rate: cfg.freteId }];
      }
      const s = await stripe.checkout.sessions.create(p);
      registrarPendente(s.id, 'stripe', emailInformado, s.amount_total, s.currency, ofertaId);
      return { url: s.url, id: s.id };
    }
    // modo teste: nada é cobrado; a página de teste dispara os mesmos eventos que o Stripe enviaria
    const id = 'cs_teste_' + novoId().replace(/-/g, '');
    registrarPendente(id, 'teste', emailInformado, o.valorTeste, 'brl', ofertaId);
    return { url: `${cfg.baseUrl}/compra/teste?id=${id}`, id };
  }

  function registrarPendente(id, provedor, email, valor, moeda, oferta) {
    db.prepare(`INSERT OR IGNORE INTO compras (id, provedor, email, produto, oferta, status, valor, moeda, criado_em, atualizado_em)
      VALUES (?, ?, ?, ?, ?, 'pendente', ?, ?, ?, ?)`).run(id, provedor, email || null, produto, oferta || 'essencial', valor ?? null, moeda ?? null, now(), now());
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
    for (const m of aEnviar) {
      try {
        if (m.codigo) await enviarEmail({ para: m.email, assunto: 'Seu Kit Presente FloraIA: código de ativação', html: htmlCodigoPresente(cfg, m.codigo, cfg.acessoMeses) });
        else await auth.enviarLink(m, 'compra');
      } catch (e) { /* o acesso já foi liberado; a pessoa pode pedir o link em /entrar */ }
    }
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
    const ja = db.prepare('SELECT status FROM compras WHERE id = ?').get(o.id);
    if (ja && ja.status === 'paga') return 'já confirmada antes: nada a fazer';   // ex.: completed e depois async_payment_succeeded
    const oferta = (o.metadata && o.metadata.oferta) || 'essencial';
    const u = garantirUsuario(db, email);
    registrarSessao(o, 'paga');
    db.prepare('UPDATE compras SET usuario_id = ?, oferta = ? WHERE id = ?').run(u.id, oferta, o.id);
    if (cfg.ofertas[oferta] && cfg.ofertas[oferta].presente) {   // presente: quem compra recebe um código para dar a quem vai usar
      const codigo = criarCodigo(db, 'presente', cfg.acessoMeses, 'compra ' + o.id);
      aEnviar.push({ email: u.email, codigo });
      return 'código de presente enviado para ' + u.email;
    }
    liberarAcesso(db, u.id, produto, 'compra ' + o.id, cfg.acessoMeses);
    aEnviar.push(u);
    return 'acesso liberado para ' + u.email;
  }

  function cancelarPorPagamento(pagamentoId, status) {
    if (!pagamentoId) return 'sem pagamento associado';
    const c = db.prepare('SELECT * FROM compras WHERE pagamento_id = ?').get(pagamentoId);
    if (!c) return 'pagamento não encontrado (nada a revogar)';
    db.prepare('UPDATE compras SET status = ?, atualizado_em = ? WHERE id = ?').run(status, now(), c.id);
    if (c.oferta && cfg.ofertas[c.oferta] && cfg.ofertas[c.oferta].presente) {   // presente: anula o código; se já foi usado, revoga quem usou
      const cod = db.prepare('SELECT * FROM codigos WHERE origem = ?').get('compra ' + c.id);
      if (cod && cod.usado_por) revogarAcesso(db, cod.usado_por, c.produto, `${status} ${c.id}`);
      if (cod && !cod.usado_por) db.prepare('DELETE FROM codigos WHERE hash = ?').run(cod.hash);
      return `código de presente anulado (${status})`;
    }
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
          amount_total: c.valor, currency: c.moeda, customer_details: { email }, customer_email: email, metadata: { produto, oferta: c.oferta || 'essencial' }, payment_intent: pi };
    return { id: evId, type: tipo, data: { object: obj } };
  }

  function statusCompra(id) {
    const c = db.prepare('SELECT status, email FROM compras WHERE id = ?').get(id);
    return c ? { status: c.status, email: c.email } : null;
  }

  return { criarCheckout, processarEvento, webhookStripe, eventoTeste, statusCompra, vendavel, ofertasAVenda };
}
