// Conteúdo editado pela dona (conteudo/biblioteca, conteudo/textos), imagens enviadas (/api/assets, /_blob/<id>) e a semente exportada do Claude.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarServidor } from '../src/server.js';
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';

let srv, base, tmp;
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'af-'));
  const seed = path.join(tmp, 'seed'); fs.mkdirSync(path.join(seed, 'conteudo'), { recursive: true }); fs.mkdirSync(path.join(seed, 'assets'));
  fs.writeFileSync(path.join(seed, 'conteudo', 'textos.json'), JSON.stringify({ t: { 'Olá': 'Oi' }, img: {} }));
  fs.writeFileSync(path.join(seed, 'assets', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png'), PNG);
  const cfg = loadConfig({ NODE_ENV: 'test', BASE_URL: 'http://localhost:1', DB_FILE: ':memory:', CHECKOUT_PROVIDER: 'teste', ADMIN_EMAILS: 'dona@exemplo.com', ASSETS_DIR: path.join(tmp, 'assets'), SEED_DIR: seed });
  srv = await criarServidor({ cfg, db: openDb(':memory:') });
  await new Promise(r => srv.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.server.address().port}`; cfg.baseUrl = base;
});
after(() => { srv.server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const j = (url, corpo) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), redirect: 'manual' });
async function login(email) {
  const b = await (await j(base + '/api/auth/link', { email })).json(); assert.ok(b.devLink, 'link para ' + email);
  const e = await fetch(b.devLink, { redirect: 'manual' }); return (e.headers.get('set-cookie') || '').split(';')[0];
}
async function aluna(email) {
  const c = await (await j(base + '/api/checkout', { email })).json();
  await j(base + '/api/teste/evento', { compra: c.id, tipo: 'checkout.session.completed' });
  return login(email);
}

test('semente: textos e imagem do Claude entram no banco na primeira subida, sem sobrescrever depois', async () => {
  const ck = await aluna('sem@exemplo.com');
  assert.deepEqual(await (await fetch(base + '/api/conteudo?nome=textos', { headers: { cookie: ck } })).json(), { t: { 'Olá': 'Oi' }, img: {} });
  const r = await fetch(base + '/_blob/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', { headers: { cookie: ck } });
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); assert.ok(Buffer.from(await r.arrayBuffer()).equals(PNG));
  const { carregarSemente } = await import('../src/semente.js');
  assert.deepEqual(carregarSemente(srv.cfg, srv.db, { silencioso: true }), { conteudo: 0, assets: 0 }, 'segunda carga não repete');
});

test('conteúdo: a dona entra sem compra e edita; aluna lê mas não grava; sem login não lê', async () => {
  const dona = await login('dona@exemplo.com');
  const eu = await (await fetch(base + '/api/eu', { headers: { cookie: dona } })).json();
  assert.equal(eu.admin, true); assert.equal(eu.acesso, true);
  assert.equal((await fetch(base + '/app/', { headers: { cookie: dona }, redirect: 'manual' })).status, 200);
  const doc = { itens: { 'fl-rosa': { titulo: 'Rosa nova' } }, novos: [], comece: [] };
  const put = (ck, nome, corpo) => fetch(base + '/api/conteudo?nome=' + nome, { method: 'PUT', headers: { cookie: ck, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  assert.equal((await put(dona, 'biblioteca', doc)).status, 200);
  const ck = await aluna('leitora@exemplo.com');
  assert.deepEqual(await (await fetch(base + '/api/conteudo?nome=biblioteca', { headers: { cookie: ck } })).json(), doc);
  assert.equal((await put(ck, 'biblioteca', { itens: {} })).status, 403, 'aluna não grava');
  assert.equal((await put(dona, 'outra-coisa', {})).status, 403, 'só nomes conhecidos');
  assert.equal((await put(dona, 'biblioteca', [1, 2])).status, 400, 'documento precisa ser objeto');
  assert.equal((await fetch(base + '/api/conteudo?nome=biblioteca')).status, 401);
});

test('assets: só a dona envia; tipo e assinatura conferidos; alunas com acesso veem; sem login não', async () => {
  const dona = await login('dona@exemplo.com');
  const ck = await aluna('vera@exemplo.com');
  const up = (c, tipo, corpo) => fetch(base + '/api/assets', { method: 'POST', headers: { cookie: c, 'Content-Type': tipo }, body: corpo });
  assert.equal((await up(ck, 'image/png', PNG)).status, 403, 'aluna não envia');
  assert.equal((await up(dona, 'text/html', Buffer.from('<script>'))).status, 415, 'html recusado');
  assert.equal((await up(dona, 'image/png', Buffer.from('<svg onload=x>'))).status, 415, 'conteúdo que não é PNG recusado');
  const r = await up(dona, 'image/png', PNG); assert.equal(r.status, 200);
  const a = await r.json(); assert.match(a.url, /^\/_blob\/[a-f0-9]{32}$/); assert.equal(a.sizeBytes, PNG.length);
  const g = await fetch(base + a.url, { headers: { cookie: ck } }); assert.equal(g.status, 200); assert.ok(Buffer.from(await g.arrayBuffer()).equals(PNG));
  assert.equal((await fetch(base + a.url)).status, 401);
  assert.equal((await fetch(base + '/_blob/../../etc/passwd', { headers: { cookie: ck } })).status, 404);
  const lista = await (await fetch(base + '/api/assets', { headers: { cookie: dona } })).json(); assert.ok(lista.assets.some(x => x.id === a.id));
});
