// Validação de upload: tipo real pelos primeiros bytes, tamanho, dimensões e remoção de metadados (EXIF/XMP) de JPEG.
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const MAX_PIXELS = 40_000_000;

export function sniffMime(b: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 12 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

export function imageSize(b: Uint8Array): { w: number; h: number } | null {
  const m = sniffMime(b);
  if (m === 'image/png') return { w: (b[16] << 24 | b[17] << 16 | b[18] << 8 | b[19]) >>> 0, h: (b[20] << 24 | b[21] << 16 | b[22] << 8 | b[23]) >>> 0 };
  if (m === 'image/jpeg') {
    let p = 2;
    while (p + 9 < b.length) {
      if (b[p] !== 0xff) return null; const mk = b[p + 1], len = b[p + 2] << 8 | b[p + 3];
      if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) return { h: b[p + 5] << 8 | b[p + 6], w: b[p + 7] << 8 | b[p + 8] };
      p += 2 + len;
    }
    return null;
  }
  if (m === 'image/webp') {
    const t = String.fromCharCode(...b.subarray(12, 16));
    if (t === 'VP8X') return { w: 1 + (b[24] | b[25] << 8 | b[26] << 16), h: 1 + (b[27] | b[28] << 8 | b[29] << 16) };
    if (t === 'VP8 ') return { w: (b[26] | b[27] << 8) & 0x3fff, h: (b[28] | b[29] << 8) & 0x3fff };
    if (t === 'VP8L') { const v = b[21] | b[22] << 8 | b[23] << 16 | b[24] << 24; return { w: (v & 0x3fff) + 1, h: ((v >>> 14) & 0x3fff) + 1 }; }
  }
  return null;
}

/* remove segmentos APP1..APP15 (EXIF, XMP, GPS...) e comentários; mantém APP0 (JFIF) e APP2 com perfil ICC */
export function stripJpegMetadata(b: Uint8Array): Uint8Array {
  if (sniffMime(b) !== 'image/jpeg') return b;
  const out: Uint8Array[] = [b.subarray(0, 2)]; let p = 2;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) break;
    const mk = b[p + 1];
    if (mk === 0xda) { out.push(b.subarray(p)); break; } // início dos dados da imagem: copia o resto
    const len = b[p + 2] << 8 | b[p + 3], seg = b.subarray(p, p + 2 + len);
    const isIcc = mk === 0xe2 && String.fromCharCode(...seg.subarray(4, 15)) === 'ICC_PROFILE';
    const drop = (mk >= 0xe1 && mk <= 0xef && !isIcc) || mk === 0xfe;
    if (!drop) out.push(seg);
    p += 2 + len;
  }
  const n = out.reduce((a, c) => a + c.length, 0), r = new Uint8Array(n); let o = 0; for (const c of out) { r.set(c, o); o += c.length; }
  return r;
}

export function validateUpload(b: Uint8Array): { ok: true; mime: 'image/jpeg' | 'image/png' | 'image/webp'; w: number; h: number } | { ok: false; error: string } {
  if (b.length > MAX_UPLOAD_BYTES) return { ok: false, error: 'arquivo maior que 15 MB' };
  const mime = sniffMime(b); if (!mime) return { ok: false, error: 'formato não suportado (use JPG, PNG ou WebP)' };
  const s = imageSize(b); if (!s || !s.w || !s.h) return { ok: false, error: 'não consegui ler as dimensões da imagem' };
  if (s.w * s.h > MAX_PIXELS) return { ok: false, error: 'imagem com resolução alta demais' };
  if (Math.min(s.w, s.h) < 512) return { ok: false, error: 'imagem pequena demais (mínimo 512 px no menor lado)' };
  return { ok: true, mime, ...s };
}
