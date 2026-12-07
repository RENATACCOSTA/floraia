// Estatística sem dependências para calibrar o avaliador e comparar variantes.
export type Row = Record<string, string>;

/* CSV com aspas, vírgula ou ponto e vírgula */
export function parseCsv(text: string): Row[] {
  const lines: string[][] = []; let cur: string[] = [], f = '', q = false;
  const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; continue; }
    if (c === '"') q = true; else if (c === sep) { cur.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; cur.push(f); f = ''; if (cur.some(x => x !== '')) lines.push(cur); cur = []; } else f += c;
  }
  if (f !== '' || cur.length) { cur.push(f); if (cur.some(x => x !== '')) lines.push(cur); }
  const [head, ...rows] = lines; return rows.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}
export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return ''; const cols = [...new Set(rows.flatMap(r => Object.keys(r)))];
  const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n') + '\n';
}

/* gerador pseudoaleatório com semente (resultados reproduzíveis) */
export function rng(seed = 42) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* área sob a curva ROC pela estatística de Mann-Whitney (empates contam meio) */
export function auc(scores: number[], labels: number[]): number {
  const idx = scores.map((s, i) => [s, labels[i]] as const).sort((a, b) => a[0] - b[0]);
  let rank = 0, sumPos = 0, nPos = 0, nNeg = 0;
  for (let i = 0; i < idx.length;) { let j = i; while (j < idx.length && idx[j][0] === idx[i][0]) j++; const r = (i + j + 1) / 2; for (let k = i; k < j; k++) if (idx[k][1]) { sumPos += r; nPos++; } else nNeg++; i = j; rank = j; }
  void rank; if (!nPos || !nNeg) return NaN;
  return (sumPos - nPos * (nPos + 1) / 2) / (nPos * nNeg);
}

export interface ThresholdPoint { t: number; precision: number; recall: number; f1: number; approvalRate: number; tp: number; fp: number; fn: number; tn: number }
export function sweep(scores: number[], labels: number[], ts = Array.from({ length: 101 }, (_, i) => i)): ThresholdPoint[] {
  return ts.map(t => {
    let tp = 0, fp = 0, fn = 0, tn = 0;
    scores.forEach((s, i) => { const p = s >= t, y = labels[i] === 1; if (p && y) tp++; else if (p) fp++; else if (y) fn++; else tn++; });
    const precision = tp + fp ? tp / (tp + fp) : 1, recall = tp + fn ? tp / (tp + fn) : 0;
    return { t, precision, recall, f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0, approvalRate: (tp + fp) / scores.length, tp, fp, fn, tn };
  });
}
/* Escolha do limiar: o menor limiar cuja precisão (riscos aprovados que humanos também aprovam) atinge a meta;
 * sem nenhum que atinja, o de maior F1. Precisão vem primeiro porque entregar risco ruim custa mais que refazer. */
export function chooseThreshold(scores: number[], labels: number[], minPrecision = 0.9, minSupport = 10): { point: ThresholdPoint; rule: string } {
  const pts = sweep(scores, labels);
  const ok = pts.filter(p => p.precision >= minPrecision && p.tp + p.fp >= minSupport);
  if (ok.length) { const best = ok.reduce((a, b) => (b.recall > a.recall || (b.recall === a.recall && b.t < a.t)) ? b : a); return { point: best, rule: `maior cobertura com precisão ≥ ${minPrecision}` }; }
  return { point: pts.reduce((a, b) => b.f1 > a.f1 ? b : a), rule: 'maior F1 (nenhum limiar atingiu a precisão mínima com amostra suficiente)' };
}

/* concordância além do acaso entre duas decisões binárias */
export function cohenKappa(a: number[], b: number[]): number {
  const n = a.length; let agree = 0, a1 = 0, b1 = 0;
  for (let i = 0; i < n; i++) { if (a[i] === b[i]) agree++; a1 += a[i]; b1 += b[i]; }
  const po = agree / n, pe = (a1 / n) * (b1 / n) + (1 - a1 / n) * (1 - b1 / n);
  return pe === 1 ? 1 : (po - pe) / (1 - pe);
}

/* regressão logística com L2, atributos padronizados (gradiente descendente em lote) */
export function logistic(X: number[][], y: number[], opts: { l2?: number; iters?: number; lr?: number } = {}) {
  const n = X.length, d = X[0].length, l2 = opts.l2 ?? 0.1, iters = opts.iters ?? 3000, lr = opts.lr ?? 0.3;
  const mu = Array.from({ length: d }, (_, j) => X.reduce((a, r) => a + r[j], 0) / n);
  const sd = Array.from({ length: d }, (_, j) => Math.sqrt(X.reduce((a, r) => a + (r[j] - mu[j]) ** 2, 0) / n) || 1);
  const Z = X.map(r => r.map((v, j) => (v - mu[j]) / sd[j]));
  const w = new Array(d).fill(0); let b = 0;
  const sig = (z: number) => 1 / (1 + Math.exp(-z));
  for (let it = 0; it < iters; it++) {
    const gw = new Array(d).fill(0); let gb = 0;
    for (let i = 0; i < n; i++) { const e = sig(Z[i].reduce((a, v, j) => a + v * w[j], b)) - y[i]; for (let j = 0; j < d; j++) gw[j] += e * Z[i][j]; gb += e; }
    for (let j = 0; j < d; j++) w[j] -= lr * (gw[j] / n + l2 * w[j] / n); b -= lr * gb / n;
  }
  const predict = (x: number[]) => sig(x.reduce((a, v, j) => a + ((v - mu[j]) / sd[j]) * w[j], b));
  return { w, b, mu, sd, predict };
}

/* intervalo de confiança por reamostragem (bootstrap percentil) */
export function bootstrap<T>(data: T[], stat: (s: T[]) => number, B = 1000, seed = 7): [number, number] {
  const r = rng(seed), out: number[] = [];
  for (let k = 0; k < B; k++) { const s = Array.from({ length: data.length }, () => data[Math.floor(r() * data.length)]); const v = stat(s); if (Number.isFinite(v)) out.push(v); }
  out.sort((a, b) => a - b); return [out[Math.floor(out.length * 0.025)], out[Math.floor(out.length * 0.975)]];
}
/* intervalo de Wilson para uma proporção (taxa de aprovação) */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (!n) return [0, 1]; const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [(c - m) / d, (c + m) / d];
}
/* McNemar exato (pares discordantes) para comparar duas variantes nas mesmas fotos */
export function mcnemar(a: number[], b: number[]): { b01: number; b10: number; p: number } {
  let b01 = 0, b10 = 0; for (let i = 0; i < a.length; i++) { if (!a[i] && b[i]) b01++; if (a[i] && !b[i]) b10++; }
  const n = b01 + b10, k = Math.min(b01, b10); let p = 0; for (let i = 0; i <= k; i++) p += binom(n, i) * 0.5 ** n;
  return { b01, b10, p: Math.min(1, 2 * p) };
}
function binom(n: number, k: number) { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; }
export function quantile(xs: number[], q: number) { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b), p = (s.length - 1) * q, lo = Math.floor(p); return s[lo] + (s[Math.ceil(p)] - s[lo]) * (p - lo); }
