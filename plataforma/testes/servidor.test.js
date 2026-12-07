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
  for (const re of [/teste não é permitido/, /https/, /RESEND_API_KEY/]) assert.throws(() => loadConfig({ NODE_ENV: 'production', CHECKOUT_PROVIDER: 'teste', BASE_URL: 'http://x' }), re);
  assert.throws(() => loadConfig({ NODE_ENV: 'production', CHECKOUT_PROVIDER: 'stripe', BASE_URL: 'https://x', RESEND_API_KEY: 'r', STRIPE_SECRET_KEY: 'sk_test_1', STRIPE_WEBHOOK_SECRET: 'w', STRIPE_PRICE_ID: 'p' }), /chave de teste/);
  assert.ok(loadConfig({ NODE_ENV: 'production', CHECKOUT_PROVIDER: 'stripe', BASE_URL: 'https://x', RESEND_API_KEY: 'r', STRIPE_SECRET_KEY: 'sk_live_1', STRIPE_WEBHOOK_SECRET: 'w', STRIPE_PRICE_ID: 'p' }).prod);
  assert.equal(loadConfig({ NODE_ENV: 'production', CHECKOUT_PROVIDER: 'stripe', BASE_URL: 'https://x', RESEND_API_KEY: 'r', STRIPE_SECRET_KEY: 'sk_live_1', STRIPE_WEBHOOK_SECRET: 'w', STRIPE_PRICE_ID: 'p' }).devLinks, false);
});

test('sem login, o app e os moldes ficam fechados', async () => {
  for (const p of ['/app/', '/app/index.html', '/app/riscos/livro/01.pdf', '/app/videos/aula1.mp4']) {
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
  const depois = await fetch(base + '/app/', { headers: { cookie: ck }, redirect: 'manual' });
  assert.equal(depois.status, 303); assert.equal(depois.headers.get('location'), '/comprar');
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
  const pdf = await fetch(base + '/app/riscos/livro/01.pdf', { headers: { cookie: ck } });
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
