// Experimentos no conjunto de referência (golden dataset).
// Uso: node tools/experiment.ts manifesto.json variantes.json [--saida pasta] [--ensaio]
//  manifesto.json: [{ "id": "f001", "foto": "fotos/f001.jpg", "categoria": "familia", "estilo": "retrato_sem_rosto", "nivel": "iniciante", "bastidor": 15, "pessoas": 3, "animais": 0 }]
//  variantes.json: [{ "nome": "A-2.6-high", "promptVariant": "A", "IMAGE_PROVIDER": "openai", "IMAGE_MODEL": "gpt-image-2.6-sunburst", "imageQuality": "high" }, ...]
//  --ensaio: usa provedores falsos (sem custo, sem rede) para conferir a montagem do experimento.
// Saída: resultados.csv (uma linha por foto × variante) e resumo.md (taxa de aprovação com IC de Wilson, custo por risco aprovado,
// tempo P50/P95, erro de contagem por categoria, comparação pareada A×B com McNemar).
import fs from 'node:fs';
import path from 'node:path';
import { runGeneration, DEFAULT_CONFIG, type PipelineConfig, type PipelineDeps } from '../supabase/functions/_shared/core/pipeline.ts';
import { imageProviderFromEnv, visionFromEnv } from '../supabase/functions/_shared/core/providers.ts';
import type { GenerationInput, RawImage } from '../supabase/functions/_shared/core/types.ts';
import { mcnemar, quantile, toCsv, wilson } from './stats.ts';

export interface Item { id: string; foto: string; categoria: string; estilo: GenerationInput['styleId']; nivel: GenerationInput['difficulty']; bastidor: number; pessoas?: number; animais?: number }
export interface Variant { nome: string; promptVariant?: 'A' | 'B'; imageQuality?: 'low' | 'medium' | 'high'; maxAttempts?: number; [env: string]: unknown }
export interface RunRow { foto: string; categoria: string; variante: string; status: string; aprovado: number; aprovado_1a: number; tentativas: number; nota: number | ''; custo_usd: number; custo_completo: number; segundos: number; pessoas_esperadas: number | ''; pessoas_no_risco: number | ''; erro: string }

export async function runExperiment(items: Item[], variants: Variant[], make: (v: Variant) => Pick<PipelineDeps, 'vision' | 'image' | 'decodePng'>, readPhoto: (p: string) => Uint8Array, now = () => Date.now()): Promise<RunRow[]> {
  const rows: RunRow[] = [];
  for (const it of items) for (const v of variants) {
    const cfg: PipelineConfig = { ...DEFAULT_CONFIG, promptVariant: v.promptVariant || 'A', imageQuality: v.imageQuality || 'high', maxAttempts: v.maxAttempts || DEFAULT_CONFIG.maxAttempts };
    const bytes = readPhoto(it.foto), mime = it.foto.toLowerCase().endsWith('.png') ? 'image/png' as const : 'image/jpeg' as const;
    const input: GenerationInput = { generationId: `${it.id}-${v.nome}`, photo: { bytes, mime, name: path.basename(it.foto) }, styleId: it.estilo, difficulty: it.nivel, hoopCm: it.bastidor,
      decorations: { allowed: false, items: [] }, preferences: { removeGlasses: true }, brandRefs: [] };
    const t0 = now(); const r = await runGeneration(input, make(v), cfg); const sec = (now() - t0) / 1000;
    const last = [...r.attempts].reverse().find(a => a.quality);
    rows.push({ foto: it.id, categoria: it.categoria, variante: v.nome, status: r.status, aprovado: r.status === 'approved' ? 1 : 0,
      aprovado_1a: r.status === 'approved' && r.attempts.length === 1 ? 1 : 0, tentativas: r.attempts.length, nota: r.best?.score ?? '',
      custo_usd: Math.round(r.costUsd * 10000) / 10000, custo_completo: r.costComplete ? 1 : 0, segundos: Math.round(sec * 10) / 10,
      pessoas_esperadas: it.pessoas ?? r.analysis?.people_count ?? '', pessoas_no_risco: last?.quality?.people_count_in_drawing ?? '', erro: r.error || '' });
  }
  return rows;
}

export function summarize(rows: RunRow[]): string {
  const vs = [...new Set(rows.map(r => r.variante))], pct = (x: number) => (x * 100).toFixed(1) + '%';
  let md = '# Resumo do experimento\n\n| Variante | n | Aprovação (IC 95%) | Aprovação na 1ª | Custo por risco aprovado | Tempo P50 / P95 | Erro de contagem |\n|---|---|---|---|---|---|---|\n';
  for (const v of vs) {
    const R = rows.filter(r => r.variante === v), k = R.reduce((a, r) => a + r.aprovado, 0), [lo, hi] = wilson(k, R.length);
    const cost = R.reduce((a, r) => a + r.custo_usd, 0), secs = R.map(r => r.segundos);
    const cnt = R.filter(r => r.pessoas_esperadas !== '' && r.pessoas_no_risco !== ''), err = cnt.filter(r => r.pessoas_esperadas !== r.pessoas_no_risco).length;
    md += `| ${v} | ${R.length} | ${pct(k / R.length)} (${pct(lo)}–${pct(hi)}) | ${pct(R.reduce((a, r) => a + r.aprovado_1a, 0) / R.length)} | ${k ? 'US$ ' + (cost / k).toFixed(3) : '—'}${R.every(r => r.custo_completo) ? '' : ' (parcial)'} | ${quantile(secs, .5).toFixed(0)} s / ${quantile(secs, .95).toFixed(0)} s | ${cnt.length ? pct(err / cnt.length) : '—'} |\n`;
  }
  md += '\n## Por categoria (aprovação)\n\n| Categoria | ' + vs.join(' | ') + ' |\n|' + '---|'.repeat(vs.length + 1) + '\n';
  for (const c of [...new Set(rows.map(r => r.categoria))]) md += `| ${c} | ` + vs.map(v => { const R = rows.filter(r => r.variante === v && r.categoria === c); return R.length ? pct(R.reduce((a, r) => a + r.aprovado, 0) / R.length) + ` (n=${R.length})` : '—'; }).join(' | ') + ' |\n';
  if (vs.length >= 2) {
    md += '\n## Comparações pareadas (mesmas fotos, teste exato de McNemar)\n\n';
    for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) {
      const fotos = [...new Set(rows.map(r => r.foto))].filter(f => rows.some(r => r.foto === f && r.variante === vs[i]) && rows.some(r => r.foto === f && r.variante === vs[j]));
      const a = fotos.map(f => rows.find(r => r.foto === f && r.variante === vs[i])!.aprovado), b = fotos.map(f => rows.find(r => r.foto === f && r.variante === vs[j])!.aprovado);
      const m = mcnemar(a, b);
      md += `- **${vs[i]} × ${vs[j]}** (${fotos.length} fotos): só ${vs[j]} aprovou ${m.b01}, só ${vs[i]} aprovou ${m.b10}, p = ${m.p.toFixed(3)}${m.p < 0.05 ? ' → diferença significativa' : ' → sem evidência de diferença'}\n`;
    }
  }
  md += '\nObservação: "aprovação" aqui é a do avaliador automático. A decisão de produto deve usar a avaliação humana do mesmo lote (veja tools/calibrate.ts).\n';
  return md;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [mf, vf] = process.argv.slice(2); const args = process.argv.slice(2);
  if (!mf || !vf) { console.error('uso: node tools/experiment.ts manifesto.json variantes.json [--saida pasta] [--ensaio]'); process.exit(1); }
  const out = args.includes('--saida') ? args[args.indexOf('--saida') + 1] : 'experimento'; fs.mkdirSync(out, { recursive: true });
  const base = path.dirname(path.resolve(mf)); const items: Item[] = JSON.parse(fs.readFileSync(mf, 'utf8')), variants: Variant[] = JSON.parse(fs.readFileSync(vf, 'utf8'));
  const dry = args.includes('--ensaio');
  const { PNG } = dry ? { PNG: null } : await import('pngjs');
  const make = (v: Variant) => {
    if (dry) return fakeDeps(v);
    const env = { ...process.env, ...Object.fromEntries(Object.entries(v).filter(([k]) => /^[A-Z_]+$/.test(k)).map(([k, x]) => [k, String(x)])) };
    return { vision: visionFromEnv(env), image: imageProviderFromEnv(env), decodePng: (png: Uint8Array): RawImage => { const p = PNG!.sync.read(Buffer.from(png)); return { width: p.width, height: p.height, data: new Uint8Array(p.data) }; } };
  };
  const rows = await runExperiment(items, variants, make, p => new Uint8Array(fs.readFileSync(path.resolve(base, p))));
  fs.writeFileSync(path.join(out, 'resultados.csv'), toCsv(rows as unknown as Record<string, unknown>[])); fs.writeFileSync(path.join(out, 'resumo.md'), summarize(rows));
  console.log(summarize(rows)); console.log(`Arquivos em ${out}/`);
}

/* provedores falsos e deterministas para o modo --ensaio (sem rede e sem custo; NÃO medem qualidade) */
export function fakeDeps(v: Variant): Pick<PipelineDeps, 'vision' | 'image' | 'decodePng'> {
  const crit = (x: number) => Object.fromEntries(['fidelidade', 'quantidade_personagens', 'composicao', 'anatomia', 'qualidade_artistica', 'fluidez', 'limpeza', 'adequacao_dificuldade', 'viabilidade_manual', 'identidade_visual'].map(k => [k, x]));
  let lastPeople = 1, calls = 0;
  return {
    vision: { id: 'ensaio', model: 'ensaio', async complete(req) {
      if (req.system.includes('Flora Vision')) { const p = Number((req.images[0].name.match(/p(\d)/) || [0, 1])[1]); lastPeople = p; return { text: JSON.stringify({ category: 'familia', people_count: p, animals_count: 0, subjects: Array.from({ length: p }, (_, i) => ({ id: 'p' + (i + 1), kind: 'pessoa' })) }), model: 'ensaio', usage: {}, costUsd: 0.01 }; }
      if (req.system.includes('Art Director')) return { text: '{"composition":"x","simplification_level":"alta"}', model: 'ensaio', usage: {}, costUsd: 0.01 };
      calls++; const score = v.promptVariant === 'B' ? 9 : (calls % 2 ? 7 : 9); // B aprova sempre; A aprova na 2ª
      return { text: JSON.stringify({ criteria: crit(score), people_count_in_drawing: lastPeople, animals_count_in_drawing: 0, estimated_difficulty: 'iniciante' }), model: 'ensaio', usage: {}, costUsd: 0.02 };
    } },
    image: { id: 'ensaio', model: 'ensaio', estimateCostUsd: () => 0.18, async generate() { return { png: new Uint8Array([1]), provider: 'ensaio', model: 'ensaio', usage: {}, costUsd: 0.18, costVerified: false }; } },
    decodePng: () => { const S = 1024, d = new Uint8Array(S * S * 4).fill(255); for (let k = 0; k < 10; k++) for (let x = 200; x < 820; x++) for (let w = -2; w <= 2; w++) { const i = ((250 + k * 55 + w) * S + x) * 4; d[i] = d[i + 1] = d[i + 2] = 0; } return { width: S, height: S, data: d }; },
  };
}
