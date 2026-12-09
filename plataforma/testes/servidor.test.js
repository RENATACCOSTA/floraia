// Testes de integração: sobe o servidor de verdade (porta aleatória, banco em memória) e faz pedidos HTTP.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';
import { criarServidor } from '../src/server.js';
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';

const WHSEC = 'whsec_teste_local';
const stripeReal = new Stripe('sk_test_local_sem_rede');
let base, srvT, srvS, baseS, dbS, criados = [];

async function subir(env, extra = {}) {
  const cfg = loadConfig({ NODE_ENV: 'test', BASE_URL: 'http://localhost:1', DB_FILE: ':memory:', ...env });
  const db = openDb(':memory:');
  const s = await criarServidor({ cfg, db, ...extra });
  await new Promise(r => s.server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.server.address().port}`;
  cfg.baseUrl = url;   // links gerados apontam para a porta real
  return { ...s, url };
}

before(async () => {
  srvT = await subir({ CHECKOUT_PROVIDER: 'teste' }); base = srvT.url;
  // Stripe "falso" só para criar sessões de checkout; a assinatura do webhook usa a biblioteca oficial de verdade
  const stripeFake = { checkout: { sessions: { create: async p => { criados.push(p); return { id: 'cs_test_' + criados.length, url: 'https://checkout.stripe.com/c/pay/cs_test_' + criados.length, amount_total: 9700, currency: 'brl' }; } } }, webhooks: stripeReal.webhooks };
  srvS = await subir({ CHECKOUT_PROVIDER: 'stripe', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_PRICE_ID: 'price_x' }, { stripe: stripeFake });
  baseS = srvS.url; dbS = srvS.db;
});
after(() => { srvT.server.close(); srvS.server.close(); });

const j = (url, corpo, h = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(corpo), redirect: 'manual' });
const cookieDe = r => (r.headers.get('set-cookie') || '').split(';')[0];
async function loginComo(baseUrl, email) {
  const r = await j(baseUrl + '/api/auth/link', { email }); const b = await r.json();
  assert.ok(b.devLink, 'link de desenvolvimento devolvido');
  const e = await fetch(b.devLink, { redirect: 'manual' }); assert.equal(e.status, 303);
  return cookieDe(e);
}
function webhook(evt, secret = WHSEC) {
  const payload = JSON.stringify(evt);
  const sig = stripeReal.webhooks.generateTestHeaderString({ payload, secret });
  return fetch(baseS + '/api/webhooks/stripe', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Stripe-Signature': sig }, body: payload });
}
const sessaoStripe = (id, email, extra = {}) => ({ id, object: 'checkout.session', mode: 'payment', payment_status: 'paid', amount_total: 9700, currency: 'brl', customer_details: { email }, metadata: { produto: 'jardim-de-pontos' }, payment_intent: 'pi_' + id, ...extra });

test('configuração: produção recusa checkout de teste e exige https e e-mail', () => {
  for (const re of [/teste não é permitido/, /https/, /RESEND_API_KEY/, /CONTATO_EMAIL/]) assert.throws(() => loadConfig({ NODE_ENV: 'production', CHECKOUT_PROVIDER: 'teste', BASE_URL: 'http://x' }), re);
  assert.throws(() => loadConfig({ NODE_ENV: 'production', CHECKOUT_PROVIDER: 'stripe', BASE_URL: 'https://x', RESEND_API_KEY: 'r', CONTATO_EMAIL: 'c@x.com', STRIPE_SECRET_KEY: 'sk_test_1', STRIPE_WEBHOOK_SECRET: 'w', STRIPE_PRICE_ID: 'p' }), /chave de teste/);
  assert.ok(loadConfig({ NODE_ENV: 'production', CHECKOUT_PROVIDER: 'stripe', BASE_URL: 'https://x', RESEND_API_KEY: 'r', CONTATO_EMAIL: 'c@x.com', STRIPE_SECRET_KEY: 'sk_live_1', STRIPE_WEBHOOK_SECRET: 'w', STRIPE_PRICE_ID: 'p' }).prod);
  assert.equal(loadConfig({ NODE_ENV: 'production', CHECKOUT_PROVIDER: 'stripe', BASE_URL: 'https://x', RESEND_API_KEY: 'r', CONTATO_EMAIL: 'c@x.com', STRIPE_SECRET_KEY: 'sk_live_1', STRIPE_WEBHOOK_SECRET: 'w', STRIPE_PRICE_ID: 'p' }).devLinks, false);
});

test('sem login, o app e os moldes ficam fechados', async () => {
  for (const p of ['/app/', '/app/index.html', '/app/riscos/livro/04.pdf', '/app/videos/aula1.mp4']) {
    const r = await fetch(base + p, { redirect: 'manual' }); assert.equal(r.status, 303, p); assert.match(r.headers.get('location'), /^\/entrar/);
  }
  assert.equal((await fetch(base + '/api/dados?caminho=x')).status, 401);
  assert.equal((await fetch(base + '/comprar')).status, 200);
});

test('pedir link não revela se o e-mail comprou', async () => {
  const r = await j(base + '/api/auth/link', { email: 'ninguem@exemplo.com' }); const b = await r.json();
  assert.equal(r.status, 200); assert.equal(b.devLink, undefined); assert.match(b.mensagem, /Se este e-mail/);
  assert.equal((await j(base + '/api/auth/link', { email: 'invalido' })).status, 400);
});

test('fluxo completo no modo teste: compra → evento → link → app → dados da aluna', async () => {
  const c = await (await j(base + '/api/checkout', { email: 'Maria@Exemplo.com' })).json();
  assert.match(c.url, /\/compra\/teste\?id=cs_teste_/);
  // antes do pagamento: conta não existe, login não gera link
  assert.equal((await (await j(base + '/api/auth/link', { email: 'maria@exemplo.com' })).json()).devLink, undefined);
  const ev = await (await j(base + '/api/teste/evento', { compra: c.id, tipo: 'checkout.session.completed' })).json();
  assert.match(ev.resultado, /acesso liberado para maria@exemplo.com/);
  assert.equal((await (await fetch(base + '/api/compra/status?sid=' + c.id)).json()).status, 'paga');
  const mail = srvT.db.prepare("SELECT * FROM emails_enviados WHERE para = 'maria@exemplo.com'").all();
  assert.equal(mail.length, 1); assert.match(mail[0].corpo, /auth\/entrar\?token=/);
  const ck = await loginComo(base, 'maria@exemplo.com');
  const app = await fetch(base + '/app/', { headers: { cookie: ck } });
  assert.equal(app.status, 200); const html = await app.text();
  assert.ok(html.includes('<script src="/plataforma/claude-shim.js"></script>'), 'ponte injetada'); assert.ok(html.includes('Laboratório de cores'));
  const eu = await (await fetch(base + '/api/eu', { headers: { cookie: ck } })).json();
  assert.equal(eu.email, 'maria@exemplo.com'); assert.equal(eu.acesso, true);
  const cam = `data/users/${eu.id}/meadas`;
  assert.equal((await fetch(base + '/api/dados?caminho=' + cam, { headers: { cookie: ck } })).status, 404);
  assert.equal((await fetch(base + '/api/dados?caminho=' + cam, { method: 'PUT', headers: { cookie: ck, 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [{ h: '#ffffff' }] }) })).status, 200);
  assert.deepEqual(await (await fetch(base + '/api/dados?caminho=' + cam, { headers: { cookie: ck } })).json(), { items: [{ h: '#ffffff' }] });
  // outra aluna não lê nem grava os dados da Maria
  const c2 = await (await j(base + '/api/checkout', { email: 'ana@exemplo.com' })).json();
  await j(base + '/api/teste/evento', { compra: c2.id, tipo: 'checkout.session.completed' });
  const ck2 = await loginComo(base, 'ana@exemplo.com');
  assert.equal((await fetch(base + '/api/dados?caminho=' + cam, { headers: { cookie: ck2 } })).status, 403);
  assert.equal((await fetch(base + '/api/dados?caminho=data/users/' + eu.id + '/../x', { headers: { cookie: ck } })).status, 403);
});

test('link de login vale uma vez só', async () => {
  const c = await (await j(base + '/api/checkout', { email: 'bia@exemplo.com' })).json();
  await j(base + '/api/teste/evento', { compra: c.id, tipo: 'checkout.session.completed' });
  const { devLink } = await (await j(base + '/api/auth/link', { email: 'bia@exemplo.com' })).json();
  assert.equal((await fetch(devLink, { redirect: 'manual' })).status, 303);
  assert.equal((await fetch(devLink, { redirect: 'manual' })).status, 400);
});

test('Pix pendente não libera; confirmação posterior libera; reembolso revoga', async () => {
  const c = await (await j(base + '/api/checkout', { email: 'pix@exemplo.com' })).json();
  const p = await (await j(base + '/api/teste/evento', { compra: c.id, tipo: 'checkout.session.completed', pendente: true })).json();
  assert.match(p.resultado, /aguardando/);
  assert.equal((await (await j(base + '/api/auth/link', { email: 'pix@exemplo.com' })).json()).devLink, undefined);
  await j(base + '/api/teste/evento', { compra: c.id, tipo: 'checkout.session.async_payment_succeeded' });
  const ck = await loginComo(base, 'pix@exemplo.com');
  assert.equal((await fetch(base + '/app/', { headers: { cookie: ck }, redirect: 'manual' })).status, 200);
  const r = await (await j(base + '/api/teste/evento', { compra: c.id, tipo: 'charge.refunded' })).json();
  assert.match(r.resultado, /revogado/);
  // depois do reembolso a conta continua existindo, mas volta ao plano grátis
  const eu = await (await fetch(base + '/api/eu', { headers: { cookie: ck } })).json();
  assert.equal(eu.plano, 'gratis'); assert.equal(eu.acesso, false);
  assert.equal((await fetch(base + '/app/videos/aula5.mp4', { headers: { cookie: ck } })).status, 403);
});

test('webhook Stripe: assinatura válida libera; inválida é recusada; evento repetido não processa de novo', async () => {
  const evt = { id: 'evt_1', type: 'checkout.session.completed', data: { object: sessaoStripe('cs_live_1', 'joana@exemplo.com') } };
  const r1 = await webhook(evt); assert.equal(r1.status, 200); assert.match((await r1.json()).resultado, /liberado/);
  const r2 = await webhook(evt); assert.equal(r2.status, 200); assert.match((await r2.json()).resultado, /duplicado/);
  assert.equal(dbS.prepare("SELECT COUNT(*) n FROM emails_enviados WHERE para = 'joana@exemplo.com'").get().n, 1, 'só um e-mail de acesso');
  assert.equal((await webhook({ ...evt, id: 'evt_2' }, 'whsec_errado')).status, 400);
  const semAss = await fetch(baseS + '/api/webhooks/stripe', { method: 'POST', body: JSON.stringify(evt) }); assert.equal(semAss.status, 400);
  // o mesmo pagamento chegando em outro evento (ex.: async_payment_succeeded depois de completed) não duplica nada
  const r3 = await webhook({ id: 'evt_3', type: 'checkout.session.async_payment_succeeded', data: { object: sessaoStripe('cs_live_1', 'joana@exemplo.com') } });
  assert.equal(r3.status, 200);
  assert.equal(dbS.prepare("SELECT COUNT(*) n FROM acessos").get().n, 1);
  assert.equal(dbS.prepare("SELECT COUNT(*) n FROM compras WHERE id = 'cs_live_1'").get().n, 1);
  // produto de outra loja não libera
  const r4 = await webhook({ id: 'evt_4', type: 'checkout.session.completed', data: { object: sessaoStripe('cs_live_2', 'x@exemplo.com', { metadata: { produto: 'outro' } }) } });
  assert.match((await r4.json()).resultado, /ignorado/);
  // contestação revoga
  const r5 = await webhook({ id: 'evt_5', type: 'charge.dispute.created', data: { object: { id: 'dp_1', payment_intent: 'pi_cs_live_1' } } });
  assert.match((await r5.json()).resultado, /revogado \(contestada\)/);
});

test('webhook Stripe: eventos simultâneos com o mesmo id são processados uma vez', async () => {
  const evt = { id: 'evt_par', type: 'checkout.session.completed', data: { object: sessaoStripe('cs_par', 'par@exemplo.com') } };
  const rs = await Promise.all([webhook(evt), webhook(evt), webhook(evt)]);
  const corpos = await Promise.all(rs.map(r => r.json()));
  assert.equal(corpos.filter(c => /liberado/.test(c.resultado)).length, 1);
  assert.equal(corpos.filter(c => /duplicado/.test(c.resultado)).length, 2);
});

test('checkout Stripe: cria sessão com preço, metadados e retorno corretos', async () => {
  const r = await (await j(baseS + '/api/checkout', { email: 'nova@exemplo.com' })).json();
  assert.match(r.url, /^https:\/\/checkout\.stripe\.com\//);
  const p = criados.at(-1);
  assert.equal(p.mode, 'payment'); assert.equal(p.line_items[0].price, 'price_x'); assert.equal(p.metadata.produto, 'jardim-de-pontos');
  assert.match(p.success_url, /\/compra\/sucesso\?sid=\{CHECKOUT_SESSION_ID\}$/);
  assert.equal((await fetch(baseS + '/api/teste/evento', { method: 'POST', body: '{}' })).status, 404, 'rota de teste não existe com Stripe');
});

test('proteções: outra origem é recusada, caminho fora do app não é servido, vídeo aceita Range', async () => {
  assert.equal((await j(base + '/api/checkout', { email: 'a@b.co' }, { Origin: 'https://golpe.example' })).status, 403);
  const c = await (await j(base + '/api/checkout', { email: 'range@exemplo.com' })).json();
  await j(base + '/api/teste/evento', { compra: c.id, tipo: 'checkout.session.completed' });
  const ck = await loginComo(base, 'range@exemplo.com');
  assert.equal((await fetch(base + '/app/../plataforma/src/config.js', { headers: { cookie: ck } })).status, 404);
  assert.equal((await fetch(base + '/app/%2e%2e/%2e%2e/etc/passwd', { headers: { cookie: ck } })).status, 404);
  const v = await fetch(base + '/app/videos/aula1.mp4', { headers: { cookie: ck, Range: 'bytes=0-99' } });
  assert.equal(v.status, 206); assert.equal((await v.arrayBuffer()).byteLength, 100); assert.match(v.headers.get('content-range'), /^bytes 0-99\//);
  const pdf = await fetch(base + '/app/riscos/livro/04.pdf', { headers: { cookie: ck } });
  assert.equal(pdf.status, 200); assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  const sair = await fetch(base + '/api/auth/sair', { method: 'POST', headers: { cookie: ck } });
  assert.match(sair.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await fetch(base + '/app/', { headers: { cookie: ck }, redirect: 'manual' })).status, 303, 'sessão encerrada');
});

test('limite de pedidos de link por e-mail', async () => {
  let ultimo;
  for (let i = 0; i < 6; i++) ultimo = await j(base + '/api/auth/link', { email: 'limite@exemplo.com' });
  assert.equal(ultimo.status, 429);
});

/* ---------- plano comercial v1: grátis, Essencial por 12 meses, kit, presente, código e lista de espera ---------- */
test('cadastro grátis: pede aceite, cria conta, entra no app só com o conteúdo grátis', async () => {
  assert.equal((await j(base + '/api/cadastro', { email: 'livre@exemplo.com' })).status, 400, 'sem aceite dos termos');
  const r = await (await j(base + '/api/cadastro', { email: 'Livre@Exemplo.com', aceite: true })).json();
  assert.ok(r.devLink); const e = await fetch(r.devLink, { redirect: 'manual' }); const ck = cookieDe(e);
  assert.equal((await fetch(base + '/app/', { headers: { cookie: ck } })).status, 200, 'grátis entra no app');
  const eu = await (await fetch(base + '/api/eu', { headers: { cookie: ck } })).json();
  assert.equal(eu.plano, 'gratis'); assert.equal(eu.expira, null);
  assert.equal((await fetch(base + '/app/videos/aula1.mp4', { headers: { cookie: ck, Range: 'bytes=0-9' } })).status, 206, 'vídeo de preparação aberto');
  for (const v of ['aula5', 'aula12', 'jp1']) assert.equal((await fetch(base + `/app/videos/${v}.mp4`, { headers: { cookie: ck } })).status, 403, v + ' fechado no grátis');
  const mail = srvT.db.prepare("SELECT assunto FROM emails_enviados WHERE para = 'livre@exemplo.com'").all();
  assert.match(mail[0].assunto, /Bem-vinda/);
});

test('Essencial: libera por 12 meses; recompra soma ao prazo; acesso vencido volta ao grátis', async () => {
  const c = await (await j(base + '/api/checkout', { email: 'doze@exemplo.com', oferta: 'essencial' })).json();
  await j(base + '/api/teste/evento', { compra: c.id, tipo: 'checkout.session.completed' });
  const ck = await loginComo(base, 'doze@exemplo.com');
  const eu = await (await fetch(base + '/api/eu', { headers: { cookie: ck } })).json();
  assert.equal(eu.plano, 'essencial');
  const dias = (new Date(eu.expira) - Date.now()) / 864e5; assert.ok(dias > 360 && dias < 370, 'cerca de 12 meses: ' + dias);
  assert.equal((await fetch(base + '/app/videos/aula5.mp4', { headers: { cookie: ck, Range: 'bytes=0-9' } })).status, 206);
  const c2 = await (await j(base + '/api/checkout', { email: 'doze@exemplo.com' })).json();
  await j(base + '/api/teste/evento', { compra: c2.id, tipo: 'checkout.session.completed' });
  const eu2 = await (await fetch(base + '/api/eu', { headers: { cookie: ck } })).json();
  const dias2 = (new Date(eu2.expira) - Date.now()) / 864e5; assert.ok(dias2 > 725 && dias2 < 735, 'recompra soma: ' + dias2);
  srvT.db.prepare('UPDATE acessos SET expira_em = ? WHERE usuario_id = ?').run(Date.now() - 1000, eu.id);
  assert.equal((await (await fetch(base + '/api/eu', { headers: { cookie: ck } })).json()).plano, 'gratis', 'vencido');
});

test('o mesmo pagamento confirmado duas vezes não soma 12 meses a mais', async () => {
  const c = await (await j(base + '/api/checkout', { email: 'duas@exemplo.com' })).json();
  await j(base + '/api/teste/evento', { compra: c.id, tipo: 'checkout.session.completed' });
  const r = await (await j(base + '/api/teste/evento', { compra: c.id, tipo: 'checkout.session.async_payment_succeeded' })).json();
  assert.match(r.resultado, /já confirmada/);
  const ck = await loginComo(base, 'duas@exemplo.com');
  const dias = (new Date((await (await fetch(base + '/api/eu', { headers: { cookie: ck } })).json()).expira) - Date.now()) / 864e5;
  assert.ok(dias < 370);
});

test('kit e presente: sem preço no Stripe ficam fora da venda (lista de espera)', async () => {
  const r = await j(baseS + '/api/checkout', { email: 'k@exemplo.com', oferta: 'kit' });
  assert.equal(r.status, 400); assert.match((await r.json()).erro, /lista de espera/);
  assert.equal((await j(baseS + '/api/checkout', { email: 'k@exemplo.com', oferta: 'nada' })).status, 400);
  const html = await (await fetch(baseS + '/comprar')).text();
  assert.ok(html.includes('data-acao="kit" data-vende="0"'), 'página mostra o kit como pré-venda');
});

test('kit com preço no Stripe: pede endereço no Brasil, telefone e frete; presente gera código e e-mail', async () => {
  const kitCriados = [];
  const fake = { checkout: { sessions: { create: async p => { kitCriados.push(p); return { id: 'cs_test_kit' + kitCriados.length, url: 'https://checkout.stripe.com/c/pay/x', amount_total: 20900, currency: 'brl' }; } } }, webhooks: stripeReal.webhooks };
  const s = await subir({ CHECKOUT_PROVIDER: 'stripe', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_PRICE_ESSENCIAL: 'price_e', STRIPE_PRICE_KIT: 'price_k', STRIPE_PRICE_PRESENTE: 'price_p', STRIPE_SHIPPING_RATE: 'shr_1', PRECO_KIT_TEXTO: 'R$ 209' }, { stripe: fake });
  try {
    await j(s.url + '/api/checkout', { email: 'k@exemplo.com', oferta: 'kit' });
    const p = kitCriados[0];
    assert.equal(p.line_items[0].price, 'price_k'); assert.deepEqual(p.shipping_address_collection, { allowed_countries: ['BR'] });
    assert.equal(p.phone_number_collection.enabled, true); assert.equal(p.shipping_options[0].shipping_rate, 'shr_1'); assert.equal(p.metadata.oferta, 'kit');
    await j(s.url + '/api/checkout', { email: 'e@exemplo.com' }); assert.equal(kitCriados[1].line_items[0].price, 'price_e'); assert.equal(kitCriados[1].shipping_address_collection, undefined);
    assert.ok((await (await fetch(s.url + '/comprar')).text()).includes('R$ 209'));
    // presente pago: quem compra recebe um código; ninguém ganha acesso ainda
    const payload = JSON.stringify({ id: 'evt_pres', type: 'checkout.session.completed', data: { object: { ...sessaoStripe('cs_pres', 'mae@exemplo.com'), metadata: { produto: 'jardim-de-pontos', oferta: 'presente' } } } });
    const r = await fetch(s.url + '/api/webhooks/stripe', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Stripe-Signature': stripeReal.webhooks.generateTestHeaderString({ payload, secret: WHSEC }) }, body: payload });
    assert.match((await r.json()).resultado, /código de presente/);
    assert.equal(s.db.prepare('SELECT COUNT(*) n FROM acessos').get().n, 0);
    const mail = s.db.prepare("SELECT corpo FROM emails_enviados WHERE para = 'mae@exemplo.com'").get();
    const codigo = /FLORA-[0-9A-Z]{4}-[0-9A-Z]{4}/.exec(mail.corpo)[0];
    // a filha cria conta grátis e ativa o código
    const cad = await (await j(s.url + '/api/cadastro', { email: 'filha@exemplo.com', aceite: true })).json();
    const ck = cookieDe(await fetch(cad.devLink, { redirect: 'manual' }));
    const at = await j(s.url + '/api/ativar', { codigo: codigo.toLowerCase() }, { cookie: ck });
    assert.equal(at.status, 200); assert.match((await at.json()).mensagem, /ativado/);
    assert.equal((await (await fetch(s.url + '/api/eu', { headers: { cookie: ck } })).json()).plano, 'essencial');
    // reembolso do presente revoga quem usou o código
    const pl2 = JSON.stringify({ id: 'evt_pres_ref', type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_cs_pres', refunded: true } } });
    await fetch(s.url + '/api/webhooks/stripe', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Stripe-Signature': stripeReal.webhooks.generateTestHeaderString({ payload: pl2, secret: WHSEC }) }, body: pl2 });
    assert.equal((await (await fetch(s.url + '/api/eu', { headers: { cookie: ck } })).json()).plano, 'gratis');
  } finally { s.server.close(); }
});

test('código do kit: vale uma vez, exige login e limita tentativas', async () => {
  const { criarCodigo } = await import('../src/db.js');
  const cod = criarCodigo(srvT.db, 'L1', 12, 'cartão do kit');
  assert.equal((await j(base + '/api/ativar', { codigo: cod })).status, 401);
  const ck = await (async () => { const r = await (await j(base + '/api/cadastro', { email: 'kit1@exemplo.com', aceite: true })).json(); return cookieDe(await fetch(r.devLink, { redirect: 'manual' })); })();
  const ck2 = await (async () => { const r = await (await j(base + '/api/cadastro', { email: 'kit2@exemplo.com', aceite: true })).json(); return cookieDe(await fetch(r.devLink, { redirect: 'manual' })); })();
  assert.equal((await j(base + '/api/ativar', { codigo: cod.replace(/-/g, ' ') }, { cookie: ck })).status, 200, 'aceita espaços e minúsculas');
  const outra = await j(base + '/api/ativar', { codigo: cod }, { cookie: ck2 }); assert.equal(outra.status, 400); assert.match((await outra.json()).erro, /outra conta/);
  let ult; for (let i = 0; i < 10; i++) ult = await j(base + '/api/ativar', { codigo: 'FLORA-AAAA-AAAA' }, { cookie: ck2 });
  assert.equal(ult.status, 429);
});

test('lista de espera: exige consentimento, aceita só listas conhecidas e não duplica', async () => {
  assert.equal((await j(base + '/api/lista', { email: 'espera@exemplo.com', interesse: 'gerador-foto' })).status, 400);
  assert.equal((await j(base + '/api/lista', { email: 'espera@exemplo.com', interesse: 'qualquer', aceite: true })).status, 400);
  assert.equal((await j(base + '/api/lista', { email: 'x', interesse: 'kit', aceite: true })).status, 400);
  for (let i = 0; i < 2; i++) assert.equal((await j(base + '/api/lista', { email: 'Espera@Exemplo.com', interesse: 'gerador-foto', aceite: true })).status, 200);
  await j(base + '/api/lista', { email: 'espera@exemplo.com', interesse: 'kit', aceite: true });
  assert.equal(srvT.db.prepare("SELECT COUNT(*) n FROM lista_espera WHERE email = 'espera@exemplo.com'").get().n, 2);
});

test('página de venda, termos e vitrine são públicos; o resto do app não', async () => {
  const v = await (await fetch(base + '/')).text(); assert.ok(v.includes('Seu primeiro bordado') && v.includes('R$ 97') && v.includes('/termos'));
  const t = await (await fetch(base + '/privacidade')).text(); assert.ok(t.includes('LGPD') && t.includes('art. 49'));
  assert.equal((await fetch(base + '/vitrine/kit-caixa.jpg')).status, 200);
  assert.equal((await fetch(base + '/vitrine/videos/aula5.mp4')).status, 404);
  assert.equal((await fetch(base + '/vitrine/../plataforma/src/config.js')).status, 404);
});

test('banco antigo (sem validade nem oferta) é migrado sem perder acessos', async () => {
  const { DatabaseSync } = await import('node:sqlite'); const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'flora-')), 'velho.sqlite');
  const velho = new DatabaseSync(f);
  velho.exec(`CREATE TABLE usuarios (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, criado_em INTEGER NOT NULL);
    CREATE TABLE acessos (usuario_id TEXT NOT NULL, produto TEXT NOT NULL, ativo INTEGER NOT NULL DEFAULT 1, origem TEXT, atualizado_em INTEGER NOT NULL, PRIMARY KEY (usuario_id, produto));
    CREATE TABLE compras (id TEXT PRIMARY KEY, provedor TEXT NOT NULL, email TEXT, usuario_id TEXT, produto TEXT NOT NULL, status TEXT NOT NULL, valor INTEGER, moeda TEXT, pagamento_id TEXT, criado_em INTEGER NOT NULL, atualizado_em INTEGER NOT NULL);
    INSERT INTO usuarios VALUES ('u1','velha@exemplo.com',1); INSERT INTO acessos VALUES ('u1','jardim-de-pontos',1,'compra',1);`);
  velho.close();
  const { openDb: abrir, temAcesso } = await import('../src/db.js');
  const db = abrir(f); assert.ok(temAcesso(db, 'u1', 'jardim-de-pontos'), 'acesso antigo sem prazo continua valendo');
});
