// Camada de provedores. Trocar de modelo = trocar a configuração, sem reescrever o pipeline.
// Endpoints conferidos na documentação oficial em 05/12/2026:
//  - OpenAI Images API: POST https://api.openai.com/v1/images/edits (multipart, image[] até 16, b64_json na resposta)
//  - Black Forest Labs: POST https://api.bfl.ai/v1/flux-2-pro (x-key, input_image / input_image_2, polling_url, result.sample válido por 10 min)
//  - Anthropic Messages API: POST https://api.anthropic.com/v1/messages (bloco image base64 antes do texto)
import type { ImageGenRequest, ImageGenResult, ImageProvider, Usage, VisionLLM, VisionRequest, VisionResult } from './types.ts';

export type Fetch = typeof fetch;
export class ProviderError extends Error { retriable: boolean; status?: number; constructor(msg: string, retriable: boolean, status?: number) { super(msg); this.retriable = retriable; this.status = status; } }

function b64(bytes: Uint8Array): string {
  let s = ''; const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode(...bytes.subarray(i, i + CH));
  return btoa(s);
}
function unb64(s: string): Uint8Array { const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
/* combina o sinal de cancelamento com um tempo-limite */
function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const t = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, t]) : t;
}
async function failFrom(res: Response, who: string): Promise<never> {
  let msg = ''; try { const j = await res.json(); msg = j?.error?.message || j?.detail || JSON.stringify(j).slice(0, 300); } catch { /* corpo não é JSON */ }
  // 429 e 5xx podem ser repetidos; 4xx (exceto 408/409/429) são erro de pedido e não devem ser cobrados de novo
  const retriable = res.status === 408 || res.status === 409 || res.status === 429 || res.status >= 500;
  throw new ProviderError(`${who}: HTTP ${res.status} ${msg}`, retriable, res.status);
}

/* preço por milhão de tokens, configurável. Valores padrão = tabela "Standard" da OpenAI conferida em 05/12/2026 */
export interface TokenPrices { textIn: number; imageIn: number; imageOut: number; textOut?: number }
export const OPENAI_IMAGE_PRICES: Record<string, TokenPrices> = {
  'gpt-image-2.6-sunburst': { textIn: 5, imageIn: 8, imageOut: 30 },
  'gpt-image-2.6-flare': { textIn: 5, imageIn: 8, imageOut: 30 },
  'gpt-image-2.5-sunburst': { textIn: 2.5, imageIn: 4, imageOut: 15 },
  'gpt-image-2.5-flare': { textIn: 2.5, imageIn: 4, imageOut: 15 },
};

export class OpenAIImageProvider implements ImageProvider {
  id = 'openai'; model: string; private key: string; private opts: { fetch?: Fetch; timeoutMs?: number; prices?: TokenPrices; inputFidelity?: 'high' | 'low' };
  constructor(key: string, model = 'gpt-image-2.6-sunburst', opts: { fetch?: Fetch; timeoutMs?: number; prices?: TokenPrices; inputFidelity?: 'high' | 'low' } = {}) {
    if (!key) throw new Error('OPENAI_API_KEY ausente');
    this.key = key; this.model = model; this.opts = opts;
  }
  estimateCostUsd(req: ImageGenRequest): number | null {
    const p = this.opts.prices || OPENAI_IMAGE_PRICES[this.model]; if (!p) return null;
    // estimativa conservadora antes da chamada; o custo real vem do campo usage da resposta
    const outTok = { low: 400, medium: 1600, high: 6300 }[req.quality] ?? 6300, inTok = req.images.length * 1600 + req.prompt.length / 3;
    return (inTok * p.imageIn + outTok * p.imageOut) / 1e6;
  }
  async generate(req: ImageGenRequest): Promise<ImageGenResult> {
    const f = this.opts.fetch || fetch;
    const form = new FormData();
    form.append('model', this.model);
    form.append('prompt', req.prompt);
    for (const im of req.images) form.append('image[]', new Blob([im.bytes as Uint8Array<ArrayBuffer>], { type: im.mime }), im.name);
    form.append('size', req.size); form.append('quality', req.quality);
    form.append('background', 'opaque'); form.append('output_format', 'png'); form.append('n', '1');
    if (this.opts.inputFidelity) form.append('input_fidelity', this.opts.inputFidelity);
    const res = await f('https://api.openai.com/v1/images/edits', {
      method: 'POST', headers: { Authorization: `Bearer ${this.key}`, ...(req.idempotencyKey ? { 'Idempotency-Key': req.idempotencyKey } : {}) },
      body: form, signal: withTimeout(req.signal, this.opts.timeoutMs ?? 180_000),
    });
    if (!res.ok) await failFrom(res, 'OpenAI');
    const j = await res.json();
    const item = j?.data?.[0]; if (!item?.b64_json) throw new ProviderError('OpenAI: resposta sem imagem', true);
    const u = j.usage || {}; const usage: Usage = { inputTokens: u.input_tokens, outputTokens: u.output_tokens,
      imageInputTokens: u.input_tokens_details?.image_tokens, textInputTokens: u.input_tokens_details?.text_tokens, imageOutputTokens: u.output_tokens_details?.image_tokens ?? u.output_tokens };
    const p = this.opts.prices || OPENAI_IMAGE_PRICES[this.model];
    const cost = p && u.output_tokens != null ? ((usage.textInputTokens || 0) * p.textIn + (usage.imageInputTokens || 0) * p.imageIn + (usage.imageOutputTokens || 0) * p.imageOut) / 1e6 : null;
    return { png: unb64(item.b64_json), provider: this.id, model: this.model, usage, costUsd: cost, costVerified: cost != null, revisedPrompt: item.revised_prompt };
  }
}

export class FluxProvider implements ImageProvider {
  id = 'bfl'; model: string; private key: string; private opts: { fetch?: Fetch; timeoutMs?: number; pricePerImageUsd?: number; sleep?: (ms: number) => Promise<void> };
  constructor(key: string, model = 'flux-2-pro', opts: { fetch?: Fetch; timeoutMs?: number; pricePerImageUsd?: number; sleep?: (ms: number) => Promise<void> } = {}) {
    if (!key) throw new Error('BFL_API_KEY ausente');
    this.key = key; this.model = model; this.opts = opts;
  }
  estimateCostUsd(): number | null { return this.opts.pricePerImageUsd ?? null; } // preço por imagem não publicado na página da BFL: configure FLUX_PRICE_USD
  async generate(req: ImageGenRequest): Promise<ImageGenResult> {
    const f = this.opts.fetch || fetch, sleep = this.opts.sleep || (ms => new Promise(r => setTimeout(r, ms)));
    const signal = withTimeout(req.signal, this.opts.timeoutMs ?? 180_000);
    const body: Record<string, unknown> = { prompt: req.prompt, output_format: 'png' };
    req.images.slice(0, 8).forEach((im, i) => { body[i ? `input_image_${i + 1}` : 'input_image'] = b64(im.bytes); });
    const res = await f(`https://api.bfl.ai/v1/${this.model}`, { method: 'POST', headers: { 'x-key': this.key, 'Content-Type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body), signal });
    if (!res.ok) await failFrom(res, 'FLUX');
    const { polling_url } = await res.json();
    if (typeof polling_url !== 'string' || !/^https:\/\/[a-z0-9.-]*bfl\.ai\//.test(polling_url)) throw new ProviderError('FLUX: polling_url inesperada', false);
    for (let k = 0; k < 600; k++) {
      await sleep(600); if (signal.aborted) throw new ProviderError('FLUX: cancelado ou tempo esgotado', true);
      const r = await f(polling_url, { headers: { 'x-key': this.key, accept: 'application/json' }, signal });
      if (!r.ok) await failFrom(r, 'FLUX polling');
      const j = await r.json();
      if (j.status === 'Ready') {
        const url = j?.result?.sample; if (typeof url !== 'string' || !url.startsWith('https://')) throw new ProviderError('FLUX: sem imagem', true);
        const img = await f(url, { signal }); if (!img.ok) await failFrom(img, 'FLUX download');
        const png = new Uint8Array(await img.arrayBuffer());
        return { png, provider: this.id, model: this.model, usage: {}, costUsd: this.opts.pricePerImageUsd ?? null, costVerified: false };
      }
      if (j.status === 'Error' || j.status === 'Failed' || j.status === 'Content Moderated' || j.status === 'Request Moderated') throw new ProviderError('FLUX: ' + j.status, false);
    }
    throw new ProviderError('FLUX: tempo esgotado', true);
  }
}

/* Claude para análise, direção e avaliação. Preços (US$/1M tokens) conferidos em 05/12/2026. */
export const CLAUDE_PRICES: Record<string, { in: number; out: number }> = { 'claude-opus-5-5': { in: 4, out: 20 }, 'claude-sonnet-5-5': { in: 2, out: 10 } };
export class AnthropicVision implements VisionLLM {
  id = 'anthropic'; model: string; private key: string; private opts: { fetch?: Fetch; timeoutMs?: number };
  constructor(key: string, model = 'claude-sonnet-5-5', opts: { fetch?: Fetch; timeoutMs?: number } = {}) { if (!key) throw new Error('ANTHROPIC_API_KEY ausente'); this.key = key; this.model = model; this.opts = opts; }
  async complete(req: VisionRequest): Promise<VisionResult> {
    const f = this.opts.fetch || fetch;
    const content = [...req.images.map(im => ({ type: 'image', source: { type: 'base64', media_type: im.mime, data: b64(im.bytes) } })), { type: 'text', text: req.prompt }];
    const res = await f('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'x-api-key': this.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: this.model, max_tokens: req.maxTokens, system: req.system, messages: [{ role: 'user', content }] }),
      signal: withTimeout(req.signal, this.opts.timeoutMs ?? 120_000),
    });
    if (!res.ok) await failFrom(res, 'Claude');
    const j = await res.json();
    const text = (j.content || []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('');
    const u = j.usage || {}; const p = CLAUDE_PRICES[this.model];
    return { text, model: this.model, usage: { inputTokens: u.input_tokens, outputTokens: u.output_tokens }, costUsd: p ? ((u.input_tokens || 0) * p.in + (u.output_tokens || 0) * p.out) / 1e6 : null };
  }
}

export interface ProviderEnv { IMAGE_PROVIDER?: string; IMAGE_MODEL?: string; OPENAI_API_KEY?: string; BFL_API_KEY?: string; FLUX_PRICE_USD?: string; ANTHROPIC_API_KEY?: string; VISION_MODEL?: string; OPENAI_INPUT_FIDELITY?: string }
export function imageProviderFromEnv(env: ProviderEnv): ImageProvider {
  const which = (env.IMAGE_PROVIDER || 'openai').toLowerCase();
  if (which === 'openai') return new OpenAIImageProvider(env.OPENAI_API_KEY || '', env.IMAGE_MODEL || 'gpt-image-2.6-sunburst', { inputFidelity: env.OPENAI_INPUT_FIDELITY === 'high' ? 'high' : undefined });
  if (which === 'bfl' || which === 'flux') return new FluxProvider(env.BFL_API_KEY || '', env.IMAGE_MODEL || 'flux-2-pro', { pricePerImageUsd: env.FLUX_PRICE_USD ? Number(env.FLUX_PRICE_USD) : undefined });
  throw new Error('IMAGE_PROVIDER desconhecido: ' + which);
}
export function visionFromEnv(env: ProviderEnv): VisionLLM { return new AnthropicVision(env.ANTHROPIC_API_KEY || '', env.VISION_MODEL || 'claude-sonnet-5-5'); }
