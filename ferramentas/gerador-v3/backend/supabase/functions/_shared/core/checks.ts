// Verificações determinísticas do risco gerado (não dependem da opinião de um modelo).
import type { DeterministicReport, RawImage } from './types.ts';

export interface CheckLimits { minSide: number; minWhite: number; minInk: number; maxInk: number; maxBlob: number; maxBorderInk: number; maxColorfulness: number }
export const DEFAULT_LIMITS: CheckLimits = { minSide: 1024, minWhite: 0.70, minInk: 0.008, maxInk: 0.22, maxBlob: 0.03, maxBorderInk: 0.004, maxColorfulness: 18 };

export function deterministicChecks(img: RawImage, L: CheckLimits = DEFAULT_LIMITS): DeterministicReport {
  const { width: W, height: H, data } = img, n = W * H, failures: string[] = [];
  if (data.length !== n * 4) throw new Error('imagem RGBA inconsistente');
  const ink = new Uint8Array(n); let white = 0, inkN = 0, chroma = 0, borderInk = 0, borderN = 0;
  const bw = Math.max(2, Math.round(Math.min(W, H) * 0.015));
  for (let i = 0; i < n; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], a = data[i * 4 + 3] / 255;
    const R = r * a + 255 * (1 - a), G = g * a + 255 * (1 - a), B = b * a + 255 * (1 - a); // transparência vira branco
    const l = 0.299 * R + 0.587 * G + 0.114 * B;
    if (l > 235) white++;
    if (l < 128) { ink[i] = 1; inkN++; }
    chroma += Math.max(R, G, B) - Math.min(R, G, B);
    const x = i % W, y = (i / W) | 0;
    if (x < bw || y < bw || x >= W - bw || y >= H - bw) { borderN++; if (ink[i]) borderInk++; }
  }
  // áreas pretas sólidas (não bordáveis como contorno): o que sobra depois de uma erosão
  const solid = solidArea(ink, W, H);
  const m = { width: W, height: H, whiteRatio: white / n, inkRatio: inkN / n, maxBlobRatio: solid / n, borderInkRatio: borderN ? borderInk / borderN : 0, colorfulness: chroma / n };
  if (Math.min(W, H) < L.minSide) failures.push(`resolução baixa (${W}x${H}, mínimo ${L.minSide})`);
  if (Math.abs(W - H) > 2) failures.push('imagem não é quadrada');
  if (m.whiteRatio < L.minWhite) failures.push('fundo não é branco o bastante');
  if (m.inkRatio < L.minInk) failures.push('quase sem traço');
  if (m.inkRatio > L.maxInk) failures.push('traço demais (denso para bordar)');
  if (m.maxBlobRatio > L.maxBlob) failures.push('área preta sólida grande');
  if (m.borderInkRatio > L.maxBorderInk) failures.push('desenho encosta na borda (risco de corte)');
  if (m.colorfulness > L.maxColorfulness) failures.push('imagem colorida (deveria ser preto e branco)');
  return { ok: !failures.length, failures, metrics: m };
}

/* área de tinta que sobrevive a uma erosão de raio r: traços finos somem, áreas sólidas ficam */
function solidArea(ink: Uint8Array, W: number, H: number): number {
  const r = Math.max(3, Math.round(Math.min(W, H) / 170));
  // erosão separável com contagem por linha/coluna (janela 2r+1)
  const tmp = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) { let run = 0; for (let x = 0; x < W; x++) { run = ink[y * W + x] ? run + 1 : 0; if (run >= 2 * r + 1) tmp[y * W + x - r] = 1; } }
  let area = 0;
  for (let x = 0; x < W; x++) { let run = 0; for (let y = 0; y < H; y++) { run = tmp[y * W + x] ? run + 1 : 0; if (run >= 2 * r + 1) area++; } }
  return area;
}
