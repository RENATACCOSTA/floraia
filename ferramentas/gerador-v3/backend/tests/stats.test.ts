// Testes das ferramentas de ciência de dados. Os dados aqui são SINTÉTICOS, gerados com semente fixa,
// só para conferir que as contas estão certas; não representam resultados do produto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { auc, bootstrap, chooseThreshold, cohenKappa, logistic, mcnemar, parseCsv, rng, toCsv, wilson } from '../tools/stats.ts';
import { calibrate } from '../tools/calibrate.ts';
import { runExperiment, summarize, fakeDeps } from '../tools/experiment.ts';

test('AUC: separação perfeita = 1, invertida = 0, empates = 0,5', () => {
  assert.equal(auc([1, 2, 3, 4], [0, 0, 1, 1]), 1); assert.equal(auc([4, 3, 2, 1], [0, 0, 1, 1]), 0); assert.equal(auc([5, 5, 5, 5], [0, 1, 0, 1]), 0.5);
});
test('kappa: concordância total = 1; independência ≈ 0', () => {
  assert.equal(cohenKappa([1, 0, 1, 0], [1, 0, 1, 0]), 1);
  const r = rng(1), a = Array.from({ length: 4000 }, () => r() < .5 ? 1 : 0), b = Array.from({ length: 4000 }, () => r() < .5 ? 1 : 0);
  assert.ok(Math.abs(cohenKappa(a, b)) < 0.05);
});
test('Wilson e McNemar: valores de referência', () => {
  const [lo, hi] = wilson(80, 100); assert.ok(Math.abs(lo - 0.711) < 0.002 && Math.abs(hi - 0.867) < 0.002, `${lo} ${hi}`);
  const m = mcnemar([1, 1, 1, 1, 1, 1, 0, 0, 0, 0], [0, 0, 0, 0, 0, 1, 0, 0, 0, 1]); assert.equal(m.b10, 5); assert.equal(m.b01, 1); assert.ok(Math.abs(m.p - 0.21875) < 1e-9);
});
test('CSV: aspas, vírgulas e ponto e vírgula', () => {
  const rows = parseCsv('a;b\n"x;y";2\n"com ""aspas""";3\n'); assert.deepEqual(rows, [{ a: 'x;y', b: '2' }, { a: 'com "aspas"', b: '3' }]);
  assert.deepEqual(parseCsv(toCsv([{ a: 'x,y', b: 1 }])), [{ a: 'x,y', b: '1' }]);
});
test('limiar: escolhe o menor com precisão ≥ meta; sem meta possível, maior F1', () => {
  const r = rng(3), s: number[] = [], y: number[] = [];
  for (let i = 0; i < 600; i++) { const good = r() < .5 ? 1 : 0; y.push(good); s.push(Math.max(0, Math.min(100, (good ? 82 : 66) + (r() - .5) * 30))); }
  const c = chooseThreshold(s, y, 0.9); assert.ok(c.point.precision >= 0.9 && c.point.t > 70 && c.point.t < 95, JSON.stringify(c.point));
  const noise = s.map(() => r() * 100); assert.match(chooseThreshold(noise, y, 0.99).rule, /F1/);
});
test('regressão logística recupera qual critério importa', () => {
  const r = rng(5), X: number[][] = [], y: number[] = [];
  for (let i = 0; i < 800; i++) { const a = r() * 10, b = r() * 10; X.push([a, b]); y.push(1 / (1 + Math.exp(-(a - 5) * 1.5)) > r() ? 1 : 0); } // só "a" decide
  const m = logistic(X, y); assert.ok(m.w[0] > 1 && Math.abs(m.w[1]) < 0.3, JSON.stringify(m.w));
});
test('bootstrap: intervalo contém a média real', () => {
  const r = rng(9), xs = Array.from({ length: 300 }, () => r()); const [lo, hi] = bootstrap(xs, s => s.reduce((a, b) => a + b, 0) / s.length);
  assert.ok(lo < 0.5 && hi > 0.5 && hi - lo < 0.1);
});
test('calibrate: relatório completo com pesos quando há os 10 critérios', () => {
  const r = rng(11), rows = [];
  for (let i = 0; i < 300; i++) {
    const human = r() < .55 ? 1 : 0, c: Record<string, number> = {};
    for (const k of ['fidelidade', 'quantidade_personagens', 'composicao', 'anatomia', 'qualidade_artistica', 'fluidez', 'limpeza', 'adequacao_dificuldade', 'viabilidade_manual', 'identidade_visual'])
      c[k] = Math.round(Math.max(0, Math.min(10, (k === 'fidelidade' ? (human ? 8.5 : 5) : 7.5) + (r() - .5) * 3)));
    const nota = Math.round(Object.values(c).reduce((a, b) => a + b, 0) * 1);
    rows.push({ aprovado_humano: String(human), nota_sistema: String(nota), ...Object.fromEntries(Object.entries(c).map(([k, v]) => [k, String(v)])) });
  }
  const rep = calibrate(rows, { current: 85 });
  assert.ok(rep.auc > 0.7, String(rep.auc)); assert.ok(rep.weightsAuc! > rep.auc, "pesos calibrados separam melhor que a média simples"); assert.ok(rep.weights && rep.weights.fidelidade > 2, JSON.stringify(rep.weights)); assert.ok(rep.kappaAtCurrent !== undefined);
  assert.ok(rep.precisionCI[0] <= rep.precision && rep.precision <= rep.precisionCI[1] + 1e-9);
});
test('experimento em modo ensaio: tabela, custos, McNemar e categorias', async () => {
  const items = [1, 2, 3, 4, 5, 6].map(i => ({ id: 'f' + i, foto: `p${(i % 3) + 1}.jpg`, categoria: i % 2 ? 'familia' : 'casal', estilo: 'retrato_sem_rosto' as const, nivel: 'iniciante' as const, bastidor: 15 }));
  const rows = await runExperiment(items, [{ nome: 'A', promptVariant: 'A' }, { nome: 'B', promptVariant: 'B' }], fakeDeps, () => new Uint8Array([0xff, 0xd8, 0xff]));
  assert.equal(rows.length, 12); assert.ok(rows.filter(r => r.variante === 'B').every(r => r.aprovado_1a === 1));
  assert.ok(rows.filter(r => r.variante === 'A').every(r => r.tentativas === 2 && r.aprovado === 1));
  const md = summarize(rows); assert.match(md, /A × B/); assert.match(md, /familia/); assert.match(md, /US\$ /);
});
