// Prazo do acesso (Flora Essencial: 12 meses), resposta de /api/eu usada pelo app no modo site, lista de espera e ativação por código.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarServidor } from '../src/server.js';
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';

let srv, base;
before(async () => {
  const cfg = loadConfig({ NODE_ENV: 'test', BASE_URL: 'http://localhost:1', DB_FILE: ':memory:', CHECKOUT_PROVIDER: 'teste', SEED_DIR: '/nao-existe' });
  srv = await criarServidor({ cfg, db: openDb(':memory:') });
  await new Promise(r => srv.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.server.address().port}`; cfg.baseUrl = base;
});
after(() => srv.server.close());
const j = (url, corpo, h = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(corpo), redirect: 'manual' });

test('compra libera 12 meses; /api/eu diz o plano; acesso vencido fecha o app', async () => {
  const c = await (await j(base + '/api/checkout', { email: 'prazo@exemplo.com' })).json();
  await j(base + '/api/teste/evento', { compra: c.id, tipo: 'checkout.session.completed' });
  const { devLink } = await (await j(base + '/api/auth/link', { email: 'prazo@exemplo.com' })).json();
  const ck = ((await fetch(devLink, { redirect: 'manual' })).headers.get('set-cookie') || '').split(';')[0];
  const eu = await (await fetch(base + '/api/eu', { headers: { cookie: ck } })).json();
  assert.equal(eu.plano, 'essencial'); assert.equal(eu.acesso, true);
  const dias = (eu.expira - Date.now()) / 864e5; assert.ok(dias > 364.9 && dias <= 365, 'expira em 365 dias: ' + dias);
  srv.db.prepare('UPDATE acessos SET expira_em = ? WHERE usuario_id = ?').run(Date.now() - 1000, eu.id);
  const r = await fetch(base + '/app/', { headers: { cookie: ck }, redirect: 'manual' });
  assert.equal(r.status, 303); assert.equal(r.headers.get('location'), '/comprar');
  const eu2 = await (await fetch(base + '/api/eu', { headers: { cookie: ck } })).json();
  assert.equal(eu2.plano, 'gratis'); assert.equal(eu2.acesso, false);
  // nova compra recomeça o prazo
  const c2 = await (await j(base + '/api/checkout', { email: 'prazo@exemplo.com' })).json();
  await j(base + '/api/teste/evento', { compra: c2.id, tipo: 'checkout.session.completed' });
  assert.equal((await fetch(base + '/app/', { headers: { cookie: ck }, redirect: 'manual' })).status, 200);
});

test('lista de espera: precisa de e-mail válido e aceite; repetir não duplica', async () => {
  assert.equal((await j(base + '/api/lista', { email: 'x', interesse: 'kit', aceite: true })).status, 400);
  assert.equal((await j(base + '/api/lista', { email: 'lu@exemplo.com', interesse: 'kit' })).status, 400);
  assert.equal((await j(base + '/api/lista', { email: 'lu@exemplo.com', interesse: '<x>', aceite: true })).status, 400);
  for (let i = 0; i < 2; i++) assert.equal((await j(base + '/api/lista', { email: 'Lu@Exemplo.com', interesse: 'kit', aceite: true })).status, 200);
  assert.equal(srv.db.prepare("SELECT COUNT(*) n FROM lista_espera WHERE email = 'lu@exemplo.com'").get().n, 1);
});

test('ativação por código ainda não existe e responde com mensagem clara', async () => {
  const r = await j(base + '/api/ativar', { codigo: 'ABCDEF' }); assert.equal(r.status, 409); assert.match((await r.json()).erro, /lote 1/);
});
