// Orquestração: Vision -> Art Director -> (Image Engine -> checagens -> Quality) x até N tentativas.
// Nunca entrega como "aprovado" um risco que não passou nos critérios; sem aprovação, vai para revisão humana.
import type { ArtDirection, AttemptRecord, GenerationInput, GenerationResult, GenerationStatus, ImageProvider, RawImage, VisionAnalysis, VisionLLM } from './types.ts';
import { PROMPT_VERSION, DIRECTOR_SYSTEM, QUALITY_SYSTEM, VISION_SYSTEM, directorPrompt, imagePrompt, qualityPrompt, visionPrompt } from './prompts.ts';
import { ValidationError, extractJson, validateDirection, validateQuality, validateVision, type CriteriaWeights } from './validate.ts';
import { deterministicChecks, type CheckLimits } from './checks.ts';
import { ProviderError } from './providers.ts';
import { STYLES } from './styles.ts';

export interface PipelineConfig { promptVariant?: 'A' | 'B'; criteriaWeights?: CriteriaWeights; maxAttempts: number; maxCostUsd: number; approvalThreshold: number; imageSize: string; imageQuality: 'low' | 'medium' | 'high'; limits?: CheckLimits }
export const DEFAULT_CONFIG: PipelineConfig = { maxAttempts: 3, maxCostUsd: 1.5, approvalThreshold: 85, imageSize: '1024x1024', imageQuality: 'high' };

export interface PipelineDeps {
  vision: VisionLLM; image: ImageProvider; decodePng(png: Uint8Array): RawImage;
  onStatus?(s: GenerationStatus, info?: Record<string, unknown>): Promise<void> | void;
  onAttempt?(a: AttemptRecord): Promise<void> | void;
  isCancelled?(): Promise<boolean> | boolean;
  signal?: AbortSignal;
  now?: () => number;
}

export class Cancelled extends Error {}

/* ---- etapas independentes: cada uma cabe numa chamada da função do servidor ---- */
export interface StepCtx { input: GenerationInput; deps: PipelineDeps; cfg: PipelineConfig; cost: { usd: number; complete: boolean } }
const addCost = (ctx: StepCtx, c: number | null) => { if (c == null) ctx.cost.complete = false; else ctx.cost.usd += c; };
async function check(ctx: StepCtx) { if (ctx.deps.signal?.aborted || (ctx.deps.isCancelled && await ctx.deps.isCancelled())) throw new Cancelled(); }

/* agente de JSON com uma nova tentativa se o JSON vier inválido */
async function agent<T>(ctx: StepCtx, system: string, prompt: string, images: GenerationInput['photo'][], parse: (x: unknown) => T, maxTokens = 2500): Promise<T> {
  let last: unknown;
  for (let k = 0; k < 2; k++) {
    await check(ctx);
    const r = await ctx.deps.vision.complete({ system, prompt: k ? `${prompt}\n\nSua resposta anterior era inválida (${(last as Error).message}). Responda somente com o JSON pedido.` : prompt, images, maxTokens, signal: ctx.deps.signal });
    addCost(ctx, r.costUsd);
    try { return parse(extractJson(r.text)); } catch (e) { if (!(e instanceof ValidationError)) throw e; last = e; }
  }
  throw last;
}

export async function stepAnalyze(ctx: StepCtx): Promise<VisionAnalysis> {
  await ctx.deps.onStatus?.('analyzing');
  return agent(ctx, VISION_SYSTEM, visionPrompt(ctx.input), [ctx.input.photo], validateVision);
}
export async function stepDirect(ctx: StepCtx, analysis: VisionAnalysis): Promise<ArtDirection> {
  await ctx.deps.onStatus?.('directing', { people: analysis.people_count, animals: analysis.animals_count });
  return agent(ctx, DIRECTOR_SYSTEM, directorPrompt(ctx.input, analysis), [ctx.input.photo], validateDirection);
}
export interface AttemptOutcome { record: AttemptRecord; nextCorrections: string[]; stop: 'approved' | 'budget' | 'fatal' | null; fatal?: unknown }
/* uma tentativa: gera, checa sem IA, avalia com IA. Nunca aprova sem nota mínima e sem zero erro crítico. */
export async function stepAttempt(ctx: StepCtx, analysis: VisionAnalysis, direction: ArtDirection, n: number, corrections: string[]): Promise<AttemptOutcome> {
  const { input, deps, cfg } = ctx, now = deps.now || (() => Date.now());
  await check(ctx);
  const prompt = imagePrompt(input, analysis, direction, corrections, cfg.promptVariant || 'A');
  const req = { prompt, images: [input.photo, ...input.brandRefs], size: cfg.imageSize, quality: cfg.imageQuality, signal: deps.signal, idempotencyKey: `${input.generationId}-a${n}` };
  const rec: AttemptRecord = { n, provider: deps.image.id, model: deps.image.model, promptVersion: PROMPT_VERSION, prompt, approved: false, costUsd: null, durationMs: 0 };
  const est = deps.image.estimateCostUsd(req);
  if (est != null && ctx.cost.usd + est > cfg.maxCostUsd) { rec.costUsd = 0; rec.error = 'limite de custo atingido'; return { record: rec, nextCorrections: corrections, stop: 'budget' }; }
  await deps.onStatus?.('generating', { attempt: n });
  const t0 = now(); let next = corrections;
  try {
    const g = await deps.image.generate(req);
    rec.png = g.png; rec.costUsd = g.costUsd; addCost(ctx, g.costUsd);
    rec.deterministic = deterministicChecks(deps.decodePng(g.png), cfg.limits);
    if (!rec.deterministic.ok) next = rec.deterministic.failures.map(f => 'Problema técnico: ' + f);
    else {
      await deps.onStatus?.('evaluating', { attempt: n });
      const q = await agent(ctx, QUALITY_SYSTEM, qualityPrompt(input, analysis, input.difficulty), [input.photo, { bytes: g.png, mime: 'image/png', name: `risco-${n}.png` }], x => validateQuality(x, cfg.criteriaWeights));
      const crit = [...q.critical_errors];
      // falhas críticas decididas pelo código a partir da checagem por sujeito
      const faceless = STYLES[input.styleId].faceless;
      for (const c of q.subject_checks) {
        if (!c.present) crit.push(`${c.id} não aparece no risco`);
        if (faceless && c.face_empty === false) crit.push(`${c.id} tem feições no rosto (o estilo pede rosto vazio)`);
      }
      if (q.people_count_in_drawing !== analysis.people_count) crit.push(`pessoas: ${q.people_count_in_drawing} no risco, ${analysis.people_count} na foto`);
      if (q.animals_count_in_drawing !== analysis.animals_count) crit.push(`animais: ${q.animals_count_in_drawing} no risco, ${analysis.animals_count} na foto`);
      q.critical_errors = crit; rec.quality = q; rec.score = q.overall_score;
      rec.approved = q.overall_score >= cfg.approvalThreshold && crit.length === 0;
      next = [...crit.map(c => 'Erro crítico: ' + c), ...q.corrections].slice(0, 10);
    }
  } catch (e) {
    if (e instanceof Cancelled) throw e;
    rec.error = e instanceof Error ? e.message : String(e);
    rec.durationMs = now() - t0;
    if (e instanceof ProviderError && !e.retriable) return { record: rec, nextCorrections: next, stop: 'fatal', fatal: e };
    if (e instanceof ValidationError) return { record: rec, nextCorrections: next, stop: null };
  }
  rec.durationMs = now() - t0;
  return { record: rec, nextCorrections: next, stop: rec.approved ? 'approved' : null };
}

/* execução completa numa só chamada (testes e servidores sem limite de tempo) */
export async function runGeneration(input: GenerationInput, deps: PipelineDeps, cfg: PipelineConfig = DEFAULT_CONFIG): Promise<GenerationResult> {
  const ctx: StepCtx = { input, deps, cfg, cost: { usd: 0, complete: true } };
  const attempts: AttemptRecord[] = []; let analysis: VisionAnalysis | undefined, direction: ArtDirection | undefined, best: GenerationResult['best'];
  const done = (status: GenerationResult['status'], error?: string): GenerationResult => ({ status, analysis, direction, attempts, best, costUsd: ctx.cost.usd, costComplete: ctx.cost.complete, promptVersion: PROMPT_VERSION, error });
  try {
    analysis = await stepAnalyze(ctx);
    direction = await stepDirect(ctx, analysis);
    let corrections: string[] = [];
    for (let n = 1; n <= cfg.maxAttempts; n++) {
      const o = await stepAttempt(ctx, analysis, direction, n, corrections);
      attempts.push(o.record); await deps.onAttempt?.(o.record);
      if (o.record.png && o.record.score != null && (!best || o.record.score > best.score)) best = { attempt: n, png: o.record.png, score: o.record.score };
      if (o.stop === 'approved') { best = { attempt: n, png: o.record.png!, score: o.record.score! }; return done('approved'); }
      if (o.stop === 'fatal') return done('failed', (o.fatal as Error).message);
      if (o.stop === 'budget') break;
      corrections = o.nextCorrections;
    }
    return attempts.some(a => a.png) ? done('needs_review') : done('failed', 'nenhuma tentativa produziu um risco avaliável');
  } catch (e) {
    if (e instanceof Cancelled) return done('cancelled');
    return done('failed', e instanceof Error ? e.message : String(e));
  }
}

export function styleExists(id: string): id is GenerationInput['styleId'] { return Object.prototype.hasOwnProperty.call(STYLES, id); }
