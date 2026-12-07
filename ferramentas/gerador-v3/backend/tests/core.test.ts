// Testes do motor (sem rede): node --test tests/*.test.ts
// Os provedores aqui são falsos de propósito: os testes conferem o pipeline e o formato exato das chamadas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { extractJson, validateQuality, validateVision, ValidationError } from '../supabase/functions/_shared/core/validate.ts';
import { deterministicChecks } from '../supabase/functions/_shared/core/checks.ts';
import { AnthropicVision, FluxProvider, OpenAIImageProvider, ProviderError } from '../supabase/functions/_shared/core/providers.ts';
import { runGeneration, DEFAULT_CONFIG } from '../supabase/functions/_shared/core/pipeline.ts';
import { imagePrompt } from '../supabase/functions/_shared/core/prompts.ts';
import { sniffMime, imageSize, stripJpegMetadata, validateUpload } from '../supabase/functions/_shared/core/image-safety.ts';
import type { GenerationInput, ImageGenRequest, ImageProvider, RawImage, VisionLLM, VisionRequest } from '../supabase/functions/_shared/core/types.ts';

/* ---------- imagens sintéticas ---------- */
function canvas(S = 1024, fill = 255): RawImage { const d = new Uint8Array(S * S * 4).fill(fill); for (let i = 3; i < d.length; i += 4) d[i] = 255; return { width: S, height: S, data: d }; }
function line(img: RawImage, x0: number, y0: number, x1: number, y1: number, w = 3, rgb = [0, 0, 0]) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
  for (let t = 0; t <= n; t++) { const x = Math.round(x0 + (x1 - x0) * t / n), y = Math.round(y0 + (y1 - y0) * t / n);
    for (let dy = -w; dy <= w; dy++) for (let dx = -w; dx <= w; dx++) { const i = ((y + dy) * img.width + (x + dx)) * 4; img.data[i] = rgb[0]; img.data[i + 1] = rgb[1]; img.data[i + 2] = rgb[2]; } }
}
function goodRisco(): RawImage { const im = canvas(); for (let k = 0; k < 12; k++) { line(im, 200 + k * 50, 200, 260 + k * 40, 820); line(im, 220, 250 + k * 45, 800, 300 + k * 40); } return im; }

test('extractJson tira o objeto mesmo com ```json e texto em volta', () => {
  assert.deepEqual(extractJson('Claro!\n```json\n{"a":{"b":"}"}}\n```'), { a: { b: '}' } });
  assert.throws(() => extractJson('sem json'), ValidationError);
});
test('Vision: contagem diferente da lista de pessoas é recusada', () => {
  const base = { category: 'familia', people_count: 3, animals_count: 0, subjects: [{ id: 'p1', kind: 'pessoa' }, { id: 'p2', kind: 'pessoa' }] };
  assert.throws(() => validateVision(base), /people_count/);
  const ok = validateVision({ ...base, subjects: [...base.subjects, { id: 'p3', kind: 'pessoa' }] }); assert.equal(ok.people_count, 3);
});
test('Quality: a nota final é recalculada pelos critérios (o modelo não decide sozinho)', () => {
  const crit = { fidelidade: 6, quantidade_personagens: 6, composicao: 6, anatomia: 6, qualidade_artistica: 6, fluidez: 6, limpeza: 6, adequacao_dificuldade: 6, viabilidade_manual: 6, identidade_visual: 6 };
  const q = validateQuality({ approved: true, overall_score: 99, criteria: crit, people_count_in_drawing: 1, animals_count_in_drawing: 0, estimated_difficulty: 'iniciante' });
  assert.equal(q.overall_score, 60);
  assert.throws(() => validateQuality({ criteria: { ...crit, limpeza: 11 }, people_count_in_drawing: 1, animals_count_in_drawing: 0, estimated_difficulty: 'iniciante' }), /limpeza/);
});

test('checagens determinísticas: risco limpo passa; mancha preta, cor, borda e baixa resolução reprovam', () => {
  assert.equal(deterministicChecks(goodRisco()).ok, true, JSON.stringify(deterministicChecks(goodRisco()).failures));
  const blob = goodRisco(); for (let y = 400; y < 600; y++) for (let x = 400; x < 600; x++) { const i = (y * 1024 + x) * 4; blob.data[i] = blob.data[i + 1] = blob.data[i + 2] = 0; }
  assert.ok(deterministicChecks(blob).failures.some(f => /sólida/.test(f)));
  const color = canvas(); for (let i = 0; i < color.data.length; i += 4) { color.data[i] = 250; color.data[i + 1] = 200; color.data[i + 2] = 200; } line(color, 100, 500, 900, 500);
  assert.ok(deterministicChecks(color).failures.some(f => /colorida/.test(f)));
  const edge = goodRisco(); line(edge, 0, 10, 1023, 10, 4);
  assert.ok(deterministicChecks(edge).failures.some(f => /borda/.test(f)));
  assert.ok(deterministicChecks(canvas(512)).failures.some(f => /resolução/.test(f)));
});

/* ---------- formato das chamadas aos provedores ---------- */
const PNG1 = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
function mockFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) { const calls: Array<{ url: string; init: RequestInit }> = []; const f = (async (u: string | URL, init: RequestInit = {}) => { calls.push({ url: String(u), init }); return handler(String(u), init); }) as typeof fetch; return { f, calls }; }
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const photo = { bytes: Uint8Array.from([0xff, 0xd8, 0xff, 1]), mime: 'image/jpeg' as const, name: 'foto.jpg' };

test('OpenAI: multipart em /v1/images/edits com image[], png, fundo opaco e custo pelo usage', async () => {
  const { f, calls } = mockFetch(() => json({ data: [{ b64_json: btoa(String.fromCharCode(...PNG1)) }], usage: { input_tokens: 2000, output_tokens: 6000, input_tokens_details: { image_tokens: 1800, text_tokens: 200 }, output_tokens_details: { image_tokens: 6000 } } }));
  const p = new OpenAIImageProvider('sk-test', 'gpt-image-2.6-sunburst', { fetch: f });
  const r = await p.generate({ prompt: 'x', images: [photo, { ...photo, name: 'ref.jpg' }], size: '1024x1024', quality: 'high', idempotencyKey: 'g1-a1' });
  assert.equal(calls[0].url, 'https://api.openai.com/v1/images/edits');
  const fd = calls[0].init.body as FormData;
  assert.equal(fd.getAll('image[]').length, 2); assert.equal(fd.get('model'), 'gpt-image-2.6-sunburst'); assert.equal(fd.get('output_format'), 'png'); assert.equal(fd.get('background'), 'opaque');
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, 'Bearer sk-test');
  assert.deepEqual([...r.png], [...PNG1]);
  assert.equal(r.costUsd!.toFixed(4), ((200 * 5 + 1800 * 8 + 6000 * 30) / 1e6).toFixed(4));
});
test('Provedores: 400 não é repetível (não cobra de novo), 429 e 5xx são', async () => {
  for (const [status, retriable] of [[400, false], [429, true], [503, true]] as const) {
    const { f } = mockFetch(() => json({ error: { message: 'x' } }, status));
    await assert.rejects(new OpenAIImageProvider('k', undefined, { fetch: f }).generate({ prompt: 'x', images: [photo], size: '1024x1024', quality: 'low' }),
      (e: unknown) => e instanceof ProviderError && e.retriable === retriable);
  }
});
test('FLUX: POST, polling até Ready, download do sample; polling_url fora da BFL é recusada', async () => {
  let polls = 0;
  const { f, calls } = mockFetch((url) => {
    if (url === 'https://api.bfl.ai/v1/flux-2-pro') return json({ id: '1', polling_url: 'https://api.bfl.ai/v1/get_result?id=1' });
    if (url.startsWith('https://api.bfl.ai/v1/get_result')) return json(++polls < 3 ? { status: 'Pending' } : { status: 'Ready', result: { sample: 'https://delivery.bfl.ai/x.png' } });
    if (url === 'https://delivery.bfl.ai/x.png') return new Response(PNG1);
    return json({}, 404);
  });
  const r = await new FluxProvider('bfl-key', 'flux-2-pro', { fetch: f, sleep: async () => {} }).generate({ prompt: 'x', images: [photo, photo], size: '1024x1024', quality: 'high' });
  const body = JSON.parse(calls[0].init.body as string); assert.ok(body.input_image && body.input_image_2); assert.equal(body.output_format, 'png');
  assert.equal((calls[0].init.headers as Record<string, string>)['x-key'], 'bfl-key'); assert.equal(polls, 3); assert.deepEqual([...r.png], [...PNG1]);
  const evil = mockFetch(() => json({ polling_url: 'https://evil.example/steal' }));
  await assert.rejects(new FluxProvider('k', 'flux-2-pro', { fetch: evil.f, sleep: async () => {} }).generate({ prompt: 'x', images: [photo], size: '1024x1024', quality: 'high' }), /polling_url/);
});
test('Claude: imagens em base64 antes do texto, cabeçalhos e custo', async () => {
  const { f, calls } = mockFetch(() => json({ content: [{ type: 'text', text: '{"ok":1}' }], usage: { input_tokens: 1000, output_tokens: 200 } }));
  const r = await new AnthropicVision('ak', 'claude-sonnet-5-5', { fetch: f }).complete({ system: 's', prompt: 'p', images: [photo], maxTokens: 100 });
  const b = JSON.parse(calls[0].init.body as string);
  assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages'); assert.equal(b.messages[0].content[0].type, 'image'); assert.equal(b.messages[0].content[1].type, 'text');
  assert.equal((calls[0].init.headers as Record<string, string>)['anthropic-version'], '2023-06-01');
  assert.equal(r.text, '{"ok":1}'); assert.equal(r.costUsd, (1000 * 2 + 200 * 10) / 1e6);
});

/* ---------- pipeline com provedores falsos ---------- */
const analysis = { category: 'familia', people_count: 3, animals_count: 0, subjects: [1, 2, 3].map(i => ({ id: 'p' + i, kind: 'pessoa', position: 'x', pose: 'y', hair: 'longo' })), composition: 'trio', essential_elements: [], removable_elements: [], difficulties: [], simplification_strategy: [], has_glasses: true, background: 'sala' };
const direction = { composition: 'trio centralizado', simplification_level: 'alta', preserve: ['cabelos'], remove: ['fundo'], decorations: [], framing: 'centro', detail_budget: 'baixo', style_notes: '', risks: [] };
const crit = (v: number) => Object.fromEntries(['fidelidade', 'quantidade_personagens', 'composicao', 'anatomia', 'qualidade_artistica', 'fluidez', 'limpeza', 'adequacao_dificuldade', 'viabilidade_manual', 'identidade_visual'].map(k => [k, v]));
function fakeVision(qualities: Array<object | string>, extra: Partial<{ visionText: string[] }> = {}): VisionLLM & { calls: VisionRequest[] } {
  const calls: VisionRequest[] = []; let q = 0; const vt = extra.visionText ? [...extra.visionText] : null;
  return { id: 'fake', model: 'fake', calls, async complete(req) {
    calls.push(req);
    if (req.system.includes('Flora Vision')) return { text: vt ? vt.shift()! : JSON.stringify(analysis), model: 'fake', usage: {}, costUsd: 0.01 };
    if (req.system.includes('Art Director')) return { text: JSON.stringify(direction), model: 'fake', usage: {}, costUsd: 0.01 };
    const r = qualities[Math.min(q++, qualities.length - 1)]; return { text: typeof r === 'string' ? r : JSON.stringify(r), model: 'fake', usage: {}, costUsd: 0.02 };
  } };
}
function fakeImage(opts: { fail?: Error[]; est?: number } = {}): ImageProvider & { reqs: ImageGenRequest[] } {
  const reqs: ImageGenRequest[] = []; const fails = [...(opts.fail || [])];
  return { id: 'fakeimg', model: 'm', reqs, estimateCostUsd: () => opts.est ?? 0.2, async generate(req) { reqs.push(req); const e = fails.shift(); if (e) throw e; return { png: PNG1, provider: 'fakeimg', model: 'm', usage: {}, costUsd: 0.2, costVerified: true }; } };
}
const input: GenerationInput = { generationId: 'g1', photo, styleId: 'retrato_sem_rosto', difficulty: 'iniciante', hoopCm: 15, decorations: { allowed: true, items: ['margaridas'] }, preferences: { removeGlasses: true }, brandRefs: [] };
const good = { approved: true, overall_score: 90, criteria: crit(9), people_count_in_drawing: 3, animals_count_in_drawing: 0, critical_errors: [], corrections: [], estimated_difficulty: 'iniciante', retry_recommended: false, recommendation: 'ok' };
const decode = () => goodRisco();

test('pipeline: aprova na primeira tentativa quando a nota passa e não há erro crítico', async () => {
  const r = await runGeneration(input, { vision: fakeVision([good]), image: fakeImage(), decodePng: decode });
  assert.equal(r.status, 'approved'); assert.equal(r.attempts.length, 1); assert.equal(r.best!.score, 90);
});
test('pipeline: pessoa faltando reprova mesmo com nota alta; a correção entra no prompt seguinte', async () => {
  const wrong = { ...good, people_count_in_drawing: 2 };
  const img = fakeImage(); const r = await runGeneration(input, { vision: fakeVision([wrong, good]), image: img, decodePng: decode });
  assert.equal(r.status, 'approved'); assert.equal(r.attempts.length, 2); assert.equal(r.attempts[0].approved, false);
  assert.match(img.reqs[1].prompt, /pessoas: 2 no risco, 3 na foto/);
});
test('pipeline: sem aprovação em 3 tentativas vai para revisão humana (nunca entrega como aprovado)', async () => {
  const meh = { ...good, criteria: crit(7) };
  const r = await runGeneration(input, { vision: fakeVision([meh]), image: fakeImage(), decodePng: decode });
  assert.equal(r.status, 'needs_review'); assert.equal(r.attempts.length, 3); assert.ok(r.attempts.every(a => !a.approved)); assert.equal(r.best!.score, 70);
});
test('pipeline: teto de custo interrompe antes de nova geração', async () => {
  const meh = { ...good, criteria: crit(7) };
  const r = await runGeneration(input, { vision: fakeVision([meh]), image: fakeImage({ est: 0.5 }), decodePng: decode }, { ...DEFAULT_CONFIG, maxCostUsd: 0.7 });
  assert.equal(r.attempts.filter(a => a.png).length, 1); assert.match(r.attempts[r.attempts.length - 1].error!, /custo/);
});
test('pipeline: cancelamento no meio devolve cancelled e não gera mais', async () => {
  let n = 0; const img = fakeImage();
  const r = await runGeneration(input, { vision: fakeVision([{ ...good, criteria: crit(5) }]), image: img, decodePng: decode, isCancelled: () => ++n > 4 });
  assert.equal(r.status, 'cancelled'); assert.ok(img.reqs.length <= 1);
});
test('pipeline: JSON inválido uma vez é recuperado; duas vezes vira falha técnica', async () => {
  const ok = await runGeneration(input, { vision: fakeVision([good], { visionText: ['não sei', JSON.stringify(analysis)] }), image: fakeImage(), decodePng: decode });
  assert.equal(ok.status, 'approved');
  const bad = await runGeneration(input, { vision: fakeVision([good], { visionText: ['x', 'y'] }), image: fakeImage(), decodePng: decode });
  assert.equal(bad.status, 'failed'); assert.match(bad.error!, /JSON/);
});
test('pipeline: erro definitivo do provedor para na hora; erro temporário tenta de novo', async () => {
  const hard = await runGeneration(input, { vision: fakeVision([good]), image: fakeImage({ fail: [new ProviderError('400', false)] }), decodePng: decode });
  assert.equal(hard.status, 'failed'); assert.equal(hard.attempts.length, 1);
  const soft = await runGeneration(input, { vision: fakeVision([good]), image: fakeImage({ fail: [new ProviderError('503', true)] }), decodePng: decode });
  assert.equal(soft.status, 'approved'); assert.equal(soft.attempts.length, 2);
});
test('pipeline: falha determinística (imagem colorida) não gasta chamada de avaliação', async () => {
  const vis = fakeVision([good]); const colored = () => { const c = canvas(); for (let i = 0; i < c.data.length; i += 4) c.data[i] = 120; return c; };
  const r = await runGeneration(input, { vision: vis, image: fakeImage(), decodePng: colored });
  assert.equal(vis.calls.filter(c => c.system.includes('Quality')).length, 0); assert.equal(r.status, 'needs_review');
});
test('prompt do motor: rosto sem feições, quantidade de pessoas, sem círculo, decoração autorizada', () => {
  const p = imagePrompt(input, analysis as never, direction as never);
  assert.match(p, /exactly 3 people/); assert.match(p, /no eyes, no nose, no mouth/); assert.match(p, /do NOT draw the hoop circle/); assert.match(p, /Remove glasses/); assert.match(p, /margaridas|Decorative/);
});

test('upload: tipo real, dimensões e remoção de EXIF/GPS do JPEG', () => {
  const jpg = execFileSync('python3', ['-c', `
import sys,io
from PIL import Image
im=Image.new('RGB',(800,600),(200,180,160));ex=Image.Exif();ex[0x010F]='CameraX';ex[0x0112]=1
b=io.BytesIO();im.save(b,'JPEG',exif=ex.tobytes(),comment=b'segredo');sys.stdout.buffer.write(b.getvalue())`]);
  const b = new Uint8Array(jpg);
  assert.equal(sniffMime(b), 'image/jpeg'); assert.deepEqual(imageSize(b), { w: 800, h: 600 });
  assert.ok(Buffer.from(b).includes('CameraX'));
  const clean = stripJpegMetadata(b);
  assert.ok(!Buffer.from(clean).includes('CameraX') && !Buffer.from(clean).includes('segredo'));
  const ok = execFileSync('python3', ['-c', 'import sys,io\nfrom PIL import Image\nim=Image.open(io.BytesIO(sys.stdin.buffer.read()));im.load();print(im.size, "exif" in im.info)'], { input: Buffer.from(clean) }).toString().trim();
  assert.equal(ok, '(800, 600) False');
  assert.equal(validateUpload(Uint8Array.from([1, 2, 3])).ok, false);
});

test('etapas retomáveis: análise, direção e tentativas em chamadas separadas, com estado salvo em JSON', async () => {
  const { stepAnalyze, stepDirect, stepAttempt } = await import('../supabase/functions/_shared/core/pipeline.ts');
  const db: Record<string, unknown> = { cost: 0, attempts: 0, corrections: [] };
  const call = () => ({ input, cfg: DEFAULT_CONFIG, cost: { usd: db.cost as number, complete: true }, deps: { vision: fakeVision([{ ...good, people_count_in_drawing: 2 }, good]), image: fakeImage(), decodePng: decode } });
  // chamada 1
  let ctx = call(); db.analysis = JSON.parse(JSON.stringify(await stepAnalyze(ctx))); db.cost = ctx.cost.usd;
  // chamada 2
  ctx = call(); db.direction = JSON.parse(JSON.stringify(await stepDirect(ctx, db.analysis as never))); db.cost = ctx.cost.usd;
  // chamadas 3 e 4 (cada uma com um avaliador novo: a 1ª conta 2 pessoas, a 2ª acerta)
  const v = fakeVision([{ ...good, people_count_in_drawing: 2 }, good]);
  for (let n = 1; n <= 2; n++) {
    ctx = { ...call(), deps: { vision: v, image: fakeImage(), decodePng: decode } };
    const o = await stepAttempt(ctx, db.analysis as never, db.direction as never, n, db.corrections as string[]);
    db.corrections = JSON.parse(JSON.stringify(o.nextCorrections)); db.cost = ctx.cost.usd; db.attempts = n;
    if (n === 1) { assert.equal(o.stop, null); assert.match((db.corrections as string[])[0], /pessoas/); }
    else assert.equal(o.stop, 'approved');
  }
  assert.ok((db.cost as number) > 0.4);
});

/* ---------- v3.1 ---------- */
test('v3.1 Vision: cabeças e corpos diferentes da contagem fazem o agente refazer', async () => {
  assert.throws(() => validateVision({ ...analysis, count_check: { heads: 3, bodies: 2, confidence: 'media' } }), /contagem inconsistente/);
  const ok = validateVision({ ...analysis, count_check: { heads: 3, bodies: 3, confidence: 'alta' } }); assert.equal(ok.count_confidence, 'alta');
  const r = await runGeneration(input, { vision: fakeVision([good], { visionText: [JSON.stringify({ ...analysis, count_check: { heads: 3, bodies: 2 } }), JSON.stringify(analysis)] }), image: fakeImage(), decodePng: decode });
  assert.equal(r.status, 'approved');
});
test('v3.1 Quality: rosto com feições no estilo sem rosto é falha crítica decidida pelo código, mesmo com nota 90', async () => {
  const withFace = { ...good, subject_checks: [{ id: 'p1', present: true, face_empty: true }, { id: 'p2', present: true, face_empty: false }, { id: 'p3', present: true, face_empty: true }] };
  const r = await runGeneration(input, { vision: fakeVision([withFace, good]), image: fakeImage(), decodePng: decode });
  assert.equal(r.attempts[0].approved, false); assert.match(r.attempts[0].quality!.critical_errors.join(), /p2 tem feições/);
  const missing = { ...good, subject_checks: [{ id: 'p3', present: false }] };
  const r2 = await runGeneration(input, { vision: fakeVision([missing, good]), image: fakeImage(), decodePng: decode });
  assert.match(r2.attempts[0].quality!.critical_errors.join(), /p3 não aparece/);
});
test('v3.1 pesos da calibração mudam a nota final', () => {
  const c = { ...crit(9), fidelidade: 4 };
  const base = validateQuality({ criteria: c, people_count_in_drawing: 1, animals_count_in_drawing: 0, estimated_difficulty: 'iniciante' });
  const heavy = validateQuality({ criteria: c, people_count_in_drawing: 1, animals_count_in_drawing: 0, estimated_difficulty: 'iniciante' }, { fidelidade: 5 });
  assert.equal(base.overall_score, 85); assert.ok(heavy.overall_score < base.overall_score, String(heavy.overall_score));
});
test('v3.1 variante B do prompt mantém as regras obrigatórias', () => {
  const b = imagePrompt(input, analysis as never, direction as never, ['Erro crítico: x'], 'B');
  for (const re of [/Exactly 3 people/, /Empty faces/, /no circle/, /No glasses/, /margaridas/, /Fix: Erro crítico/]) assert.match(b, re);
  assert.ok(b.length < imagePrompt(input, analysis as never, direction as never, [], 'A').length);
});
