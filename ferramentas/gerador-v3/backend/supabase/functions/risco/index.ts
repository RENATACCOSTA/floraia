// deno-lint-ignore-file no-explicit-any no-import-prefix
// Supabase Edge Function "risco" (Deno). Rotas:
//  POST   /risco/generations                 cria (Idempotency-Key obrigatório) e processa em segundo plano
//  GET    /risco/generations/:id             status, tentativas e URL temporária do resultado
//  POST   /risco/generations/:id/cancel      cancela
//  POST   /risco/generations/:id/approve     a cliente aprova o risco (só se o sistema aprovou ou um humano liberou)
//  DELETE /risco/generations/:id             apaga foto, riscos e registros (LGPD)
//  POST   /risco/purge                        retenção: apaga fotos vencidas (chamar por agendamento, com CRON_SECRET)
//  POST   /risco/internal/step                processa a próxima etapa (só a própria função chama, com INTERNAL_SECRET)
// Limites do Supabase (conferidos em 05/12/2026): 150 s (grátis) ou 400 s (pago) por execução e 2 s de CPU por chamada.
// Por isso cada etapa (análise, direção, cada tentativa) roda numa chamada separada e o estado fica no banco.
// Chaves de API só existem aqui (variáveis de ambiente do Supabase), nunca no app.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { PNG } from 'npm:pngjs@7';
import { DEFAULT_CONFIG, styleExists, stepAnalyze, stepDirect, stepAttempt, Cancelled, type PipelineConfig, type StepCtx } from '../_shared/core/pipeline.ts';
import { imageProviderFromEnv, visionFromEnv } from '../_shared/core/providers.ts';
import { validateUpload, stripJpegMetadata } from '../_shared/core/image-safety.ts';
import type { GenerationInput, RawImage } from '../_shared/core/types.ts';

const env = (k: string) => Deno.env.get(k) || '';
const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const CFG: PipelineConfig = {
  ...DEFAULT_CONFIG,
  maxAttempts: Math.min(5, Number(env('RISCO_MAX_ATTEMPTS')) || 3),
  maxCostUsd: Number(env('RISCO_MAX_COST_USD')) || DEFAULT_CONFIG.maxCostUsd,
  approvalThreshold: Number(env('RISCO_APPROVAL_THRESHOLD')) || 85,
  promptVariant: env('RISCO_PROMPT_VARIANT') === 'B' ? 'B' : 'A',
  criteriaWeights: (() => { try { return env('RISCO_CRITERIA_WEIGHTS') ? JSON.parse(env('RISCO_CRITERIA_WEIGHTS')) : undefined; } catch { return undefined; } })(),
};
const MAX_PER_HOUR = Number(env('RISCO_MAX_PER_HOUR')) || 6;
const ALLOWED_ORIGINS = env('ALLOWED_ORIGINS').split(',').map(s => s.trim()).filter(Boolean);

function cors(req: Request): Record<string, string> {
  const o = req.headers.get('origin') || '';
  return { 'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(o) ? o : (ALLOWED_ORIGINS[0] || ''), 'Access-Control-Allow-Headers': 'authorization, content-type, idempotency-key, apikey',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', Vary: 'Origin' };
}
const reply = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...cors(req) } });

function decodePng(png: Uint8Array): RawImage { const p = PNG.sync.read(png as unknown as Buffer); return { width: p.width, height: p.height, data: new Uint8Array(p.data) }; }
const DIFF = new Set(['iniciante', 'intermediario', 'avancado']);

async function userFrom(req: Request) {
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) return null;
  const { data } = await admin.auth.getUser(jwt);
  return data.user || null;
}

/* dispara a próxima etapa numa chamada nova (cada uma com seu próprio limite de tempo) */
function next(id: string) {
  const p = fetch(`${env('SUPABASE_URL')}/functions/v1/risco/internal/step`, { method: 'POST', headers: { authorization: `Bearer ${env('INTERNAL_SECRET')}`, 'content-type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => {});
  (globalThis as any).EdgeRuntime?.waitUntil?.(p);
}

async function loadInput(g: Record<string, any>): Promise<GenerationInput> {
  const { data: photoBlob, error } = await admin.storage.from('fotos').download(g.photo_path);
  if (error || !photoBlob) throw new Error('foto não encontrada');
  let bytes: Uint8Array = new Uint8Array(await photoBlob.arrayBuffer());
  const v = validateUpload(bytes); if (!v.ok) throw new Error(v.error);
  if (v.mime === 'image/jpeg') bytes = stripJpegMetadata(bytes);
  const refs: GenerationInput['brandRefs'] = [];
  const { data: list } = await admin.storage.from('marca').list(g.style_id, { limit: 2 });
  for (const f of list || []) {
    const { data } = await admin.storage.from('marca').download(`${g.style_id}/${f.name}`);
    if (data) refs.push({ bytes: new Uint8Array(await data.arrayBuffer()), mime: f.name.endsWith('.png') ? 'image/png' : 'image/jpeg', name: f.name });
  }
  return { generationId: g.id, photo: { bytes, mime: v.mime, name: 'foto' }, styleId: g.style_id, difficulty: g.difficulty, hoopCm: Number(g.hoop_cm), decorations: g.decorations, preferences: g.preferences, brandRefs: refs };
}

/* uma etapa por chamada: análise -> direção -> tentativa 1..N -> fim */
async function step(id: string) {
  const { data: claimed } = await admin.rpc('risco_claim', { gid: id, seconds: 420 });
  if (!claimed) return; // outra chamada já está nesta geração, ou ela terminou
  const { data: g } = await admin.from('risco_generations').select('*').eq('id', id).single();
  const set = (patch: Record<string, unknown>) => admin.from('risco_generations').update(patch).eq('id', id);
  const finish = (patch: Record<string, unknown>) => set({ ...patch, locked_until: null, finished_at: new Date().toISOString() });
  let more = false;
  try {
    const input = await loadInput(g);
    const image = imageProviderFromEnv(Deno.env.toObject()), vision = visionFromEnv(Deno.env.toObject());
    const ctx: StepCtx = { input, cfg: CFG, cost: { usd: Number(g.cost_usd) || 0, complete: g.cost_complete !== false }, deps: {
      vision, image, decodePng,
      onStatus: async s => { await set({ status: s }); },
      isCancelled: async () => (await admin.from('risco_generations').select('status').eq('id', id).single()).data?.status === 'cancelled',
    } };
    const saveCost = { get cost_usd() { return ctx.cost.usd; }, get cost_complete() { return ctx.cost.complete; } };
    if (!g.analysis) {
      const analysis = await stepAnalyze(ctx);
      await set({ analysis, image_provider: image.id, image_model: image.model, vision_model: vision.model, cost_usd: saveCost.cost_usd, cost_complete: saveCost.cost_complete });
      more = true;
    } else if (!g.direction) {
      const direction = await stepDirect(ctx, g.analysis);
      await set({ direction, cost_usd: saveCost.cost_usd, cost_complete: saveCost.cost_complete });
      more = true;
    } else {
      const n = (g.attempts_done || 0) + 1;
      const o = await stepAttempt(ctx, g.analysis, g.direction, n, g.next_corrections || []);
      const a = o.record; let path: string | null = null;
      if (a.png) { path = `${g.user_id}/${id}/tentativa-${n}.png`; await admin.storage.from('riscos').upload(path, a.png, { contentType: 'image/png', upsert: true }); }
      await admin.from('risco_attempts').upsert({ generation_id: id, n, provider: a.provider, model: a.model, prompt_version: a.promptVersion, prompt: a.prompt, image_path: path,
        deterministic: a.deterministic ?? null, quality: a.quality ?? null, score: a.score ?? null, approved: a.approved, cost_usd: a.costUsd, duration_ms: a.durationMs, error: a.error ?? null }, { onConflict: 'generation_id,n' });
      const better = a.png && a.score != null && (g.result_score == null || a.score > g.result_score);
      const patch: Record<string, unknown> = { attempts_done: n, next_corrections: o.nextCorrections, cost_usd: saveCost.cost_usd, cost_complete: saveCost.cost_complete, prompt_version: a.promptVersion,
        ...(better || o.stop === 'approved' ? { result_path: path, result_attempt: n, result_score: a.score } : {}) };
      if (o.stop === 'approved') await finish({ ...patch, status: 'approved' });
      else if (o.stop === 'fatal') await finish({ ...patch, status: 'failed', error: a.error });
      else if (o.stop === 'budget' || n >= CFG.maxAttempts) {
        // sem aprovação: vai para revisão humana se houver algum risco gerado; nunca é entregue como aprovado
        const { count } = await admin.from('risco_attempts').select('n', { count: 'exact', head: true }).eq('generation_id', id).not('image_path', 'is', null);
        await finish({ ...patch, status: (count || 0) > 0 ? 'needs_review' : 'failed', error: (count || 0) > 0 ? null : 'nenhuma tentativa produziu um risco avaliável' });
      } else { await set(patch); more = true; }
    }
  } catch (e) {
    if (e instanceof Cancelled) await finish({ status: 'cancelled' });
    else await finish({ status: 'failed', error: e instanceof Error ? e.message : String(e) });
    more = false;
  }
  if (more) { await admin.rpc('risco_release', { gid: id }); next(id); }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });
  const url = new URL(req.url), parts = url.pathname.split('/').filter(Boolean); // ['risco','generations',id?,acao?]
  const i = parts.indexOf('risco'), route = parts.slice(i + 1);

  if (route[0] === 'purge' && req.method === 'POST') {
    if (!env('CRON_SECRET') || req.headers.get('authorization') !== `Bearer ${env('CRON_SECRET')}`) return reply(req, { error: 'não autorizado' }, 401);
    const { data } = await admin.from('risco_photos_to_purge').select('*').limit(500);
    for (const r of data || []) { await admin.storage.from('fotos').remove([r.photo_path]); await admin.from('risco_generations').update({ photo_path: null }).eq('id', r.id); }
    return reply(req, { purged: data?.length || 0 });
  }

  if (route[0] === 'internal' && route[1] === 'step' && req.method === 'POST') {
    if (!env('INTERNAL_SECRET') || req.headers.get('authorization') !== `Bearer ${env('INTERNAL_SECRET')}`) return reply(req, { error: 'não autorizado' }, 401);
    const { id: gid } = await req.json().catch(() => ({}));
    if (typeof gid !== 'string') return reply(req, { error: 'id' }, 400);
    (globalThis as any).EdgeRuntime?.waitUntil?.(step(gid)) ?? step(gid);
    return reply(req, { accepted: true }, 202);
  }

  const user = await userFrom(req); if (!user) return reply(req, { error: 'faça login' }, 401);
  if (route[0] !== 'generations') return reply(req, { error: 'rota desconhecida' }, 404);
  const id = route[1], action = route[2];

  if (!id && req.method === 'POST') {
    const key = req.headers.get('idempotency-key') || '';
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(key)) return reply(req, { error: 'Idempotency-Key ausente ou inválida' }, 400);
    const { data: prev } = await admin.from('risco_generations').select('id,status').eq('user_id', user.id).eq('idempotency_key', key).maybeSingle();
    if (prev) return reply(req, { id: prev.id, status: prev.status, reused: true }); // mesmo pedido: devolve o existente, sem nova geração
    let body: Record<string, unknown>; try { body = await req.json(); } catch { return reply(req, { error: 'JSON inválido' }, 400); }
    const style = String(body.style_id || ''), diff = String(body.difficulty || ''), hoop = Number(body.hoop_cm), photo = String(body.photo_path || '');
    if (!styleExists(style)) return reply(req, { error: 'estilo inválido' }, 400);
    if (!DIFF.has(diff)) return reply(req, { error: 'nível inválido' }, 400);
    if (!(hoop >= 8 && hoop <= 40)) return reply(req, { error: 'bastidor entre 8 e 40 cm' }, 400);
    if (!photo.startsWith(user.id + '/') || photo.includes('..')) return reply(req, { error: 'foto inválida' }, 400);
    const { data: n } = await admin.rpc('risco_recent_count', { uid: user.id, minutes: 60 });
    if ((n ?? 0) >= MAX_PER_HOUR) return reply(req, { error: 'limite de gerações por hora atingido' }, 429);
    const dec = body.decorations as { allowed?: unknown; items?: unknown } | undefined;
    const decorations = { allowed: dec?.allowed === true, items: Array.isArray(dec?.items) ? (dec!.items as unknown[]).filter(x => typeof x === 'string').slice(0, 6).map(x => (x as string).slice(0, 40)) : [] };
    const pr = (body.preferences || {}) as Record<string, unknown>;
    const preferences = { removeGlasses: pr.removeGlasses === true, keepAccessories: pr.keepAccessories === true, simplifyHair: pr.simplifyHair === true, removeBackground: pr.removeBackground !== false, notes: typeof pr.notes === 'string' ? pr.notes.slice(0, 300) : undefined };
    const { data: row, error } = await admin.from('risco_generations').insert({ user_id: user.id, idempotency_key: key, style_id: style, difficulty: diff, hoop_cm: hoop, decorations, preferences, photo_path: photo }).select('id,status').single();
    if (error) { // corrida entre dois pedidos iguais: a restrição única garante um só
      const { data: again } = await admin.from('risco_generations').select('id,status').eq('user_id', user.id).eq('idempotency_key', key).maybeSingle();
      if (again) return reply(req, { id: again.id, status: again.status, reused: true });
      return reply(req, { error: 'não consegui criar a geração' }, 500);
    }
    next(row.id); // a primeira etapa roda numa chamada própria
    return reply(req, { id: row.id, status: row.status }, 202);
  }

  if (!id) return reply(req, { error: 'rota desconhecida' }, 404);
  const { data: g } = await admin.from('risco_generations').select('*').eq('id', id).eq('user_id', user.id).maybeSingle();
  if (!g) return reply(req, { error: 'não encontrada' }, 404);

  if (req.method === 'GET' && !action) {
    const { data: att } = await admin.from('risco_attempts').select('n,score,approved,error,deterministic,quality,created_at').eq('generation_id', id).order('n');
    let result_url: string | null = null;
    if (g.result_path) result_url = (await admin.storage.from('riscos').createSignedUrl(g.result_path, 600)).data?.signedUrl || null;
    return reply(req, { id, status: g.status, score: g.result_score, approved_by_system: g.status === 'approved', client_approved_at: g.client_approved_at,
      result_url, attempts: (att || []).map(a => ({ n: a.n, score: a.score, approved: a.approved, error: a.error, failures: a.deterministic?.failures || [], critical_errors: a.quality?.critical_errors || [], corrections: a.quality?.corrections || [] })),
      error: g.error, prompt_version: g.prompt_version });
  }
  if (req.method === 'POST' && action === 'cancel') {
    if (['approved', 'needs_review', 'failed', 'cancelled'].includes(g.status)) return reply(req, { id, status: g.status });
    await admin.from('risco_generations').update({ status: 'cancelled' }).eq('id', id);
    return reply(req, { id, status: 'cancelled' });
  }
  if (req.method === 'POST' && action === 'approve') {
    if (g.status !== 'approved') return reply(req, { error: 'este risco ainda não foi aprovado pelo controle de qualidade' }, 409);
    await admin.from('risco_generations').update({ client_approved_at: new Date().toISOString() }).eq('id', id);
    return reply(req, { id, client_approved: true });
  }
  if (req.method === 'DELETE' && !action) {
    const { data: att } = await admin.from('risco_attempts').select('image_path').eq('generation_id', id);
    const files = (att || []).map(a => a.image_path).filter(Boolean) as string[];
    if (files.length) await admin.storage.from('riscos').remove(files);
    if (g.photo_path) await admin.storage.from('fotos').remove([g.photo_path]);
    await admin.from('risco_generations').delete().eq('id', id);
    return reply(req, { id, deleted: true });
  }
  return reply(req, { error: 'método não permitido' }, 405);
});
