// Calibração do avaliador com avaliações humanas.
// Uso: node tools/calibrate.ts avaliacoes.csv [--rotulo aprovado_humano] [--nota nota_sistema] [--precisao 0.9] [--saida calibracao.json]
// O CSV precisa de uma coluna 0/1 com a decisão humana e da nota do sistema (0–100). Se tiver as colunas dos 10 critérios,
// também calcula pesos por critério (regressão logística) para RISCO_CRITERIA_WEIGHTS.
import fs from 'node:fs';
import { CRITERIA } from '../supabase/functions/_shared/core/types.ts';
import { auc, bootstrap, chooseThreshold, cohenKappa, logistic, parseCsv, sweep, type Row } from './stats.ts';

export interface CalibrationReport {
  n: number; positives: number; auc: number; threshold: number; rule: string;
  precision: number; precisionCI: [number, number]; recall: number; approvalRate: number;
  kappaAtCurrent?: number; currentThreshold?: number;
  weights?: Record<string, number>; weightsAuc?: number; warnings: string[];
}

export function calibrate(rows: Row[], o: { label?: string; score?: string; minPrecision?: number; current?: number } = {}): CalibrationReport {
  const label = o.label || 'aprovado_humano', score = o.score || 'nota_sistema', minP = o.minPrecision ?? 0.9, warnings: string[] = [];
  const data = rows.map(r => ({ y: Number(r[label]), s: Number(r[score]), r })).filter(d => (d.y === 0 || d.y === 1) && Number.isFinite(d.s));
  if (data.length < rows.length) warnings.push(`${rows.length - data.length} linhas ignoradas (sem rótulo 0/1 ou sem nota)`);
  if (data.length < 50) warnings.push(`amostra pequena (${data.length}); recomendo pelo menos 100 avaliações, com 30 ou mais de cada classe`);
  const ys = data.map(d => d.y), ss = data.map(d => d.s), pos = ys.filter(Boolean).length;
  if (pos < 10 || data.length - pos < 10) warnings.push('poucos exemplos de uma das classes; o limiar fica instável');
  const ch = chooseThreshold(ss, ys, minP);
  const t = ch.point.t;
  const precisionCI = bootstrap(data, s => { const a = s.filter(d => d.s >= t); return a.length ? a.filter(d => d.y).length / a.length : NaN; });
  const rep: CalibrationReport = { n: data.length, positives: pos, auc: auc(ss, ys), threshold: t, rule: ch.rule, precision: ch.point.precision, precisionCI, recall: ch.point.recall, approvalRate: ch.point.approvalRate, warnings };
  if (o.current != null) { rep.currentThreshold = o.current; rep.kappaAtCurrent = cohenKappa(ss.map(s => s >= o.current! ? 1 : 0), ys); }
  // pesos por critério, se as colunas existirem
  const crit = CRITERIA.filter(c => data.every(d => Number.isFinite(Number(d.r[c]))));
  if (crit.length === CRITERIA.length && data.length >= 30) {
    const X = data.map(d => crit.map(c => Number(d.r[c]))), m = logistic(X, ys, { l2: 1 });
    // coeficientes padronizados -> pesos não negativos com média 1 (critério que não ajuda a prever fica com peso pequeno)
    const pos = m.w.map(v => Math.max(0.05, v)), mean = pos.reduce((a, b) => a + b, 0) / pos.length;
    rep.weights = Object.fromEntries(crit.map((c, i) => [c, Math.round(pos[i] / mean * 100) / 100]));
    rep.weightsAuc = auc(X.map(x => m.predict(x)), ys);
    warnings.push('AUC dos pesos medida nos mesmos dados do ajuste (otimista); confirme num lote novo antes de usar em produção');
  }
  return rep;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2), file = args[0];
  if (!file) { console.error('uso: node tools/calibrate.ts avaliacoes.csv [--rotulo col] [--nota col] [--precisao 0.9] [--atual 85] [--saida calibracao.json]'); process.exit(1); }
  const opt = (k: string) => { const i = args.indexOf(k); return i > 0 ? args[i + 1] : undefined; };
  const rep = calibrate(parseCsv(fs.readFileSync(file, 'utf8')), { label: opt('--rotulo'), score: opt('--nota'), minPrecision: opt('--precisao') ? Number(opt('--precisao')) : undefined, current: opt('--atual') ? Number(opt('--atual')) : 85 });
  const pct = (v: number) => (v * 100).toFixed(1) + '%';
  console.log(`Avaliações: ${rep.n} (${rep.positives} aprovadas por humanos)`);
  console.log(`AUC da nota do sistema: ${rep.auc.toFixed(3)}  (0,5 = acaso; 1 = separa perfeitamente)`);
  console.log(`Limiar recomendado: ${rep.threshold}  [${rep.rule}]`);
  console.log(`  precisão ${pct(rep.precision)} (IC 95%: ${pct(rep.precisionCI[0])} a ${pct(rep.precisionCI[1])}) · cobertura ${pct(rep.recall)} · aprovaria ${pct(rep.approvalRate)} dos riscos`);
  if (rep.kappaAtCurrent != null) console.log(`Concordância (kappa) com humanos no limiar atual ${rep.currentThreshold}: ${rep.kappaAtCurrent.toFixed(2)}`);
  if (rep.weights) console.log(`RISCO_CRITERIA_WEIGHTS=${JSON.stringify(rep.weights)}  (AUC ${rep.weightsAuc!.toFixed(3)})`);
  for (const w of rep.warnings) console.log('Atenção: ' + w);
  const out = opt('--saida'); if (out) { fs.writeFileSync(out, JSON.stringify({ ...rep, curve: sweep(parseCsv(fs.readFileSync(file, 'utf8')).map(r => Number(r[opt('--nota') || 'nota_sistema'])), parseCsv(fs.readFileSync(file, 'utf8')).map(r => Number(r[opt('--rotulo') || 'aprovado_humano']))) }, null, 1)); console.log('Relatório salvo em ' + out); }
}
