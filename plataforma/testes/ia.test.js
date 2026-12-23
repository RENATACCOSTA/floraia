// Motor de riscos por IA: regra do avaliador (média 9, nenhum critério abaixo de 8), conferência técnica e "nada publica sozinho".
// O modelo aqui é falso: os testes conferem a regra e o fluxo, não a qualidade do desenho.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { julgar, categoriaFinal, CRITERIOS } from '../src/ia/agentes.js';
import { criarMotor, conferirTecnico, svgSeguro, extrairJson } from '../src/ia/motor.js';
import { openDb } from '../src/db.js';
import { criarServidor } from '../src/server.js';
import { loadConfig } from '../src/config.js';

const notas = (v, troca = {}) => ({ ...Object.fromEntries(CRITERIOS.map(([k]) => [k, v])), ...troca });
const RISCO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000"><circle cx="500" cy="500" r="470" fill="none" stroke="#c8c8c8" stroke-dasharray="8 8" stroke-width="2" id="guia"/>'
  + '<path id="p1" d="M 500 300 C 560 360 560 440 500 500 C 440 440 440 360 500 300 Z" fill="none" stroke="#000" stroke-width="3"/><path id="p2" d="M 500 500 L 500 760" fill="none" stroke="#000" stroke-width="3"/></svg>';
const ESTUDO = RISCO.replace('id="p1" d="M 500 300 C 560 360 560 440 500 500 C 440 440 440 360 500 300 Z" fill="none"', 'id="p1" d="M 500 300 C 560 360 560 440 500 500 C 440 440 440 360 500 300 Z" fill="#d79a9e"');
const FICHA = { titulo: 'Botão de rosa', categoria: 'Flores e folhas', nivel: 'Fácil', tempo: '2 a 3 horas', bastidor_cm: 15, elementos: [{ nome: 'Botão', ponto: 'cheio', cor: 'rosa' }],
  paleta: [{ nome: 'rosa antigo', hex: '#d79a9e', dmc: '3727' }], risco_svg: RISCO, estudo_svg: ESTUDO };

test('regra do avaliador: média mínima 9 e nenhum critério abaixo de 8', () => {
  assert.equal(julgar(notas(9)).aprovado, true);
  assert.equal(julgar(notas(10, { anatomia: 7.5 })).aprovado, false, 'um critério abaixo de 8 reprova mesmo com média alta');
  assert.equal(julgar(notas(8.9)).aprovado, false, 'média 8,9 não passa');
  assert.equal(julgar({ ...notas(9), duplicidade: undefined }).aprovado, false, 'nota faltando reprova');
  assert.equal(categoriaFinal('Premium', julgar(notas(9.1))), 'Comercial', 'Premium só com média 9,3 ou mais');
  assert.equal(categoriaFinal('Premium', julgar(notas(9.5))), 'Premium');
  assert.equal(categoriaFinal('Premium', julgar(notas(8.5))), 'Revisão', 'o avaliador não consegue promover o que a regra reprova');
  assert.equal(categoriaFinal('Comercial', julgar(notas(6))), 'Reprovado');
});

test('conferência técnica: SVG seguro, guia, margem, só traço no risco e estudo com os mesmos traços', () => {
  assert.deepEqual(conferirTecnico(FICHA), []);
  assert.match(svgSeguro(RISCO.replace('</svg>', '<script>alert(1)</script></svg>')), /proibido/);
  assert.match(svgSeguro(RISCO.replace('<path id="p2"', '<path onclick="x()" id="p2"')), /proibido/);
  assert.ok(conferirTecnico({ ...FICHA, risco_svg: RISCO.replace(' id="guia"', '') }).some(e => /guia/.test(e)));
  assert.ok(conferirTecnico({ ...FICHA, risco_svg: RISCO.replace('L 500 760', 'L 500 990'), estudo_svg: ESTUDO.replace('L 500 760', 'L 500 990') }).some(e => /margem/.test(e)));
  assert.ok(conferirTecnico({ ...FICHA, estudo_svg: ESTUDO.replace('L 500 760', 'L 520 760') }).some(e => /mesmos traços/.test(e)), 'estudo que muda o desenho é recusado');
  assert.ok(conferirTecnico({ ...FICHA, risco_svg: ESTUDO }).some(e => /preenchimento/.test(e)));
  assert.ok(conferirTecnico({ ...FICHA, bastidor_cm: 16 }).some(e => /bastidor/.test(e)));
  assert.deepEqual(extrairJson('Aqui está:\n```json\n{"a":"}{","b":1}\n```'), { a: '}{', b: 1 });
});

function modeloFalso(roteiro) {
  const chamadas = [];
  const chamar = async ({ sistema, mensagem }) => {
    chamadas.push({ quem: /designer de riscos/.test(sistema) ? 'designer' : 'avaliador', mensagem });
    const passo = roteiro.shift(); if (!passo) throw new Error('roteiro acabou');
    return typeof passo === 'string' ? passo : JSON.stringify(passo);
  };
  return { chamar, chamadas };
}
const aval = (v, troca, problemas = []) => ({ notas: notas(v, troca), categoria: 'Premium', problemas, comercial: { pagaria: 'sim', diferencial: 'traço próprio', publico: 'iniciantes', direitos: 'sem semelhança conhecida' } });

test('aprovado pelo avaliador vai para a fila da dona, não para a biblioteca', async () => {
  const { chamar } = modeloFalso([FICHA, aval(9.6)]);
  const m = criarMotor({ db: openDb(':memory:'), chamar });
  const r = await m.gerar({ pedido: 'um botão de rosa delicado', autor: 'dona@x.com', existentes: ['Rosa'] });
  assert.equal(r.status, 'aguardando_dona'); assert.equal(r.categoria, 'Premium'); assert.equal(r.tentativas, 1);
  assert.equal(m.fila('aguardando_dona').length, 1);
});

test('devolvido pelo avaliador: a designer refaz com as correções; se não passar em 3 tentativas, fica reprovado', async () => {
  const prob = [{ criterio: 'anatomia', problema: 'caule solto', correcao: 'ligar o caule ao botão' }];
  const { chamar, chamadas } = modeloFalso([FICHA, aval(9.4, { conexao: 7 }, prob), FICHA, aval(9.4, { conexao: 7 }, prob), FICHA, aval(8.2, {}, prob)]);
  const m = criarMotor({ db: openDb(':memory:'), chamar });
  const r = await m.gerar({ pedido: 'rosa', existentes: [] });
  assert.equal(r.status, 'reprovado_avaliador'); assert.equal(r.categoria, 'Revisão'); assert.equal(r.tentativas, 3);
  assert.match(chamadas[2].mensagem, /ligar o caule ao botão/, 'a correção do avaliador volta para a designer');
  assert.throws(() => m.decidir(r.id, 'aprovar', 'dona@x.com'), /não está aguardando/, 'reprovado não pode ser aprovado na fila: precisa ser refeito');
});

test('erro técnico nem chega ao avaliador e conta como tentativa', async () => {
  const ruim = { ...FICHA, risco_svg: RISCO.replace('</svg>', '<image href="http://x"/></svg>') };
  const { chamar, chamadas } = modeloFalso([ruim, FICHA, aval(9.2)]);
  const r = await criarMotor({ db: openDb(':memory:'), chamar }).gerar({ pedido: 'rosa' });
  assert.equal(r.status, 'aguardando_dona'); assert.equal(r.tentativas, 2);
  assert.deepEqual(chamadas.map(c => c.quem), ['designer', 'designer', 'avaliador']);
});

let srv, base;
before(async () => {
  const cfg = loadConfig({ NODE_ENV: 'test', BASE_URL: 'http://localhost:1', DB_FILE: ':memory:', CHECKOUT_PROVIDER: 'teste', ADMIN_EMAILS: 'dona@exemplo.com' });
  srv = await criarServidor({ cfg, db: openDb(':memory:') });   // sem chave: a IA fica desligada
  await new Promise(r => srv.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.server.address().port}`; cfg.baseUrl = base;
});
after(() => srv.server.close());

test('sem ANTHROPIC_API_KEY o servidor diz que a IA não está ligada (e nunca finge um resultado)', async () => {
  const pedir = async email => { const b = await (await fetch(base + '/api/auth/link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) })).json();
    return ((await fetch(b.devLink, { redirect: 'manual' })).headers.get('set-cookie') || '').split(';')[0]; };
  const semLogin = await fetch(base + '/api/ia/risco', { method: 'POST', body: '{}' });
  assert.equal(semLogin.status, 401);
  const dona = await pedir('dona@exemplo.com');
  const r = await fetch(base + '/api/ia/risco', { method: 'POST', headers: { cookie: dona, 'Content-Type': 'application/json' }, body: JSON.stringify({ pedido: 'rosa' }) });
  assert.equal(r.status, 503); assert.match((await r.json()).erro, /ANTHROPIC_API_KEY/);
});
