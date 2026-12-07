/* Jardim de Pontos · exportação em escala física.
 * - PDF A4 (vetorial para riscos vetorizados, raster em escala de cinza para riscos gerados), com quadrado de
 *   calibração de 5 cm, margens de segurança, tamanho do bastidor e divisão em várias páginas com marcas.
 * - PNG com metadado de 300 dpi (chunk pHYs).
 * - SVG limpo com dimensões físicas em cm.
 * Convenção do risco: espaço 0..N; o círculo do bastidor tem centro N/2 e raio R = N/2 - 6.
 */
function RiscoExportFactory(Svg) {
  'use strict';
  const PT_PER_CM = 72 / 2.54;
  const A4 = { w: 595.276, h: 841.89 };
  const MARGIN_CM = 1.0, OVERLAP_CM = 1.0;

  /* ---------- texto WinAnsi para as fontes padrão do PDF ---------- */
  function pdfText(s) {
    const map = { '“': '"', '”': '"', '‘': "'", '’': "'", '–': '-', '—': '-', '…': '...', '·': '\xb7', '×': 'x' };
    let out = '';
    for (const ch of String(s)) {
      const c = map[ch] ?? ch, code = c.charCodeAt(0);
      if (c.length > 1) { out += c; continue; }
      if (code > 255) { out += '?'; continue; }
      out += c === '(' || c === ')' || c === '\\' ? '\\' + c : c;
    }
    return out;
  }
  const n2 = v => (Math.round(v * 1000) / 1000).toString();

  /* ---------- geometria: espaço do risco -> página ---------- */
  function riscoTransform(N, hoopCm, originPt) { // origem = canto superior esquerdo do quadrado do bastidor na página (coordenadas PDF y para cima)
    const R = N / 2 - 6, s = (hoopCm * PT_PER_CM) / (2 * R);
    return { s, map: (x, y) => [originPt[0] + (x - (N / 2 - R)) * s, originPt[1] - (y - (N / 2 - R)) * s] };
  }
  function pathOps(subs, T, mirror, N) {
    let o = '';
    for (const s of subs) {
      for (const sg of s.segs) {
        const P = [];
        for (let k = 0; k < sg.pts.length; k += 2) { const x = mirror ? N - sg.pts[k] : sg.pts[k]; P.push(...T.map(x, sg.pts[k + 1])); }
        if (sg.t === 'M') o += `${n2(P[0])} ${n2(P[1])} m\n`;
        else if (sg.t === 'L') o += `${n2(P[0])} ${n2(P[1])} l\n`;
        else o += `${P.map(n2).join(' ')} c\n`;
      }
      if (s.closed) o += 'h\n';
    }
    return o + 'S\n';
  }
  function circleOps(cx, cy, r) {
    const k = 0.5522847498 * r;
    return `${n2(cx + r)} ${n2(cy)} m ${n2(cx + r)} ${n2(cy + k)} ${n2(cx + k)} ${n2(cy + r)} ${n2(cx)} ${n2(cy + r)} c ` +
      `${n2(cx - k)} ${n2(cy + r)} ${n2(cx - r)} ${n2(cy + k)} ${n2(cx - r)} ${n2(cy)} c ` +
      `${n2(cx - r)} ${n2(cy - k)} ${n2(cx - k)} ${n2(cy - r)} ${n2(cx)} ${n2(cy - r)} c ` +
      `${n2(cx + k)} ${n2(cy - r)} ${n2(cx + r)} ${n2(cy - k)} ${n2(cx + r)} ${n2(cy)} c S\n`;
  }
  function textOps(x, y, size, str, bold) { return `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${n2(x)} ${n2(y)} Td (${pdfText(str)}) Tj ET\n`; }
  function calibration(x, y) { // quadrado de 5 cm com canto inferior esquerdo em (x,y)
    const s = 5 * PT_PER_CM;
    return `q 0.6 w 0 0 0 RG ${n2(x)} ${n2(y)} ${n2(s)} ${n2(s)} re S Q\n` +
      textOps(x + 6, y + s / 2 + 4, 9, 'Quadrado de calibração', true) +
      textOps(x + 6, y + s / 2 - 8, 8, 'Deve medir 5 cm x 5 cm.', false) +
      textOps(x + 6, y + s / 2 - 19, 8, 'Se não medir, imprima de novo', false) +
      textOps(x + 6, y + s / 2 - 29, 8, 'em 100% (tamanho real).', false);
  }
  function cropMark(x, y) { const L = 10; return `q 0.4 w ${n2(x - L)} ${n2(y)} m ${n2(x + L)} ${n2(y)} l S ${n2(x)} ${n2(y - L)} m ${n2(x)} ${n2(y + L)} l S Q\n`; }

  /* ---------- montagem do arquivo PDF ---------- */
  const latin1 = str => { const b = new Uint8Array(str.length); for (let i = 0; i < str.length; i++) b[i] = str.charCodeAt(i) & 255; return b; };
  async function assemble(pages, image, deflate) {
    // pages: [{ops}], image: {w,h,gray:Uint8Array} | null
    const objs = []; const add = s => { objs.push(s); return objs.length; };
    const enc = new TextEncoder();
    const catalog = add(null), pagesObj = add(null);
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    let imgObj = 0;
    if (image) {
      const data = await deflate(image.gray);
      imgObj = add({ dict: `<< /Type /XObject /Subtype /Image /Width ${image.w} /Height ${image.h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${data.length} >>`, data });
    }
    const kids = [];
    for (const p of pages) {
      const content = latin1(p.ops);
      const c = add({ dict: `<< /Length ${content.length} >>`, data: content });
      const res = `<< /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >>${imgObj ? ` /XObject << /Im1 ${imgObj} 0 R >>` : ''} >>`;
      kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${n2(A4.w)} ${n2(A4.h)}] /Resources ${res} /Contents ${c} 0 R >>`));
    }
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R /ViewerPreferences << /PrintScaling /None >> >>`;
    objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
    const chunks = [enc.encode('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n')]; let off = chunks[0].length; const xref = [];
    objs.forEach((o, i) => {
      xref.push(off);
      let parts;
      if (typeof o === 'string') parts = [enc.encode(`${i + 1} 0 obj\n${o}\nendobj\n`)];
      else parts = [enc.encode(`${i + 1} 0 obj\n${o.dict}\nstream\n`), o.data, enc.encode('\nendstream\nendobj\n')];
      for (const p of parts) { chunks.push(p); off += p.length; }
    });
    const xr = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + xref.map(x => String(x).padStart(10, '0') + ' 00000 n \n').join('') +
      `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${off}\n%%EOF\n`;
    chunks.push(enc.encode(xr));
    const total = chunks.reduce((a, c) => a + c.length, 0), out = new Uint8Array(total); let p = 0; for (const c of chunks) { out.set(c, p); p += c.length; }
    return out;
  }

  /* opts: {N, hoopCm, mirror, circle, vector: subpaths | null, raster: {w,h,gray} | null (cobre o quadrado do bastidor),
   *        title, deflate(Uint8Array)->Promise<Uint8Array>} */
  async function buildPdf(opts) {
    const { N, hoopCm, mirror, circle = true } = opts;
    const D = hoopCm * PT_PER_CM, M = MARGIN_CM * PT_PER_CM, printW = A4.w - 2 * M, printH = A4.h - 2 * M;
    const head = (y, extra) => textOps(M, y, 13, opts.title || 'Jardim de Pontos · Risco de bordado', true) +
      textOps(M, y - 15, 9, `Bastidor de ${fmtCm(hoopCm)} cm${mirror ? ' · versão espelhada' : ''} · Imprima em 100% (tamanho real), sem "ajustar à página".${extra || ''}`, false);
    const drawRisco = (originPt, clip) => {
      const T = riscoTransform(N, hoopCm, originPt); let o = 'q\n';
      if (clip) o += `${n2(clip[0])} ${n2(clip[1])} ${n2(clip[2])} ${n2(clip[3])} re W n\n`;
      if (opts.raster) {
        const x0 = originPt[0], y0 = originPt[1] - D; // a imagem raster cobre exatamente o quadrado do bastidor
        o += `q ${n2(mirror ? -D : D)} 0 0 ${n2(D)} ${n2(mirror ? x0 + D : x0)} ${n2(y0)} cm /Im1 Do Q\n`;
      }
      if (opts.vector) o += `1 J 1 j 0 0 0 RG ${n2(opts.lineWidthPt || 0.85)} w\n` + pathOps(opts.vector, T, mirror, N);
      if (circle) o += `0.45 0.45 0.45 RG 0.6 w [3 2] 0 d\n` + circleOps(originPt[0] + D / 2, originPt[1] - D / 2, D / 2) + '[] 0 d\n';
      return o + 'Q\n';
    };
    const pages = [];
    const calibH = 5 * PT_PER_CM;
    if (D <= printW && D + calibH + 60 <= printH) {
      const top = A4.h - M;
      const x0 = (A4.w - D) / 2, y0 = top - 40;
      let ops = head(top - 12) + drawRisco([x0, y0]);
      ops += calibration(M, M + 14);
      ops += textOps(M, M, 7, 'Risco gerado no Ateliê Flora · Jardim de Pontos. Transfira com caneta que apaga com calor ou água.', false);
      pages.push({ ops });
    } else {
      // várias páginas: sobreposição de 1 cm, marcas de alinhamento e rótulo de posição
      const step = { w: printW - OVERLAP_CM * PT_PER_CM, h: printH - 30 - OVERLAP_CM * PT_PER_CM };
      const cols = Math.ceil((D - OVERLAP_CM * PT_PER_CM) / step.w), rows = Math.ceil((D - OVERLAP_CM * PT_PER_CM) / step.h);
      let first = head(A4.h - M - 12, ` Este risco ocupa ${cols * rows} folhas.`);
      first += textOps(M, A4.h - M - 60, 10, `Como montar: imprima todas as folhas em 100%, recorte nas marcas e cole sobrepondo 1 cm,`, false);
      first += textOps(M, A4.h - M - 74, 10, `seguindo as letras (colunas) e números (linhas) do canto de cada folha.`, false);
      first += calibration(M, A4.h - M - 100 - calibH);
      pages.push({ ops: first });
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const top = A4.h - M - 30; // área útil começa abaixo do rótulo
        const ox = M - c * step.w, oy = top + r * step.h; // origem do risco deslocada para mostrar o pedaço (c,r)
        let ops = drawRisco([ox, oy], [M, M, printW, printH - 30]);
        ops += textOps(M, A4.h - M - 12, 11, `Folha ${String.fromCharCode(65 + c)}${r + 1} de ${String.fromCharCode(64 + cols)}${rows} · bastidor ${fmtCm(hoopCm)} cm · imprima em 100%`, true);
        for (const [x, y] of [[M, M], [M + printW, M], [M, M + printH - 30], [M + printW, M + printH - 30]]) ops += cropMark(x, y);
        pages.push({ ops });
      }
    }
    return assemble(pages, opts.raster, opts.deflate);
  }
  const fmtCm = v => String(Math.round(v * 10) / 10).replace('.', ',');

  /* ---------- PNG 300 dpi ---------- */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes) { let c = 0xffffffff; for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function pngWithDpi(png, dpi = 300) {
    const sig = [137, 80, 78, 71, 13, 10, 26, 10]; for (let i = 0; i < 8; i++) if (png[i] !== sig[i]) throw new Error('não é PNG');
    const ihdrLen = (png[8] << 24 | png[9] << 16 | png[10] << 8 | png[11]) >>> 0, after = 8 + 12 + ihdrLen;
    // remove pHYs existente
    const parts = [png.slice(0, after)]; let p = after;
    const ppm = Math.round(dpi / 0.0254), chunk = new Uint8Array(21), dv = new DataView(chunk.buffer);
    dv.setUint32(0, 9); chunk.set([112, 72, 89, 115], 4); dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1;
    dv.setUint32(17, crc32(chunk.subarray(4, 17)));
    parts.push(chunk);
    while (p < png.length) {
      const len = (png[p] << 24 | png[p + 1] << 16 | png[p + 2] << 8 | png[p + 3]) >>> 0, type = String.fromCharCode(...png.subarray(p + 4, p + 8));
      if (type !== 'pHYs') parts.push(png.subarray(p, p + 12 + len));
      p += 12 + len;
    }
    const out = new Uint8Array(parts.reduce((a, c) => a + c.length, 0)); let o = 0; for (const c of parts) { out.set(c, o); o += c.length; }
    return out;
  }

  /* ---------- SVG físico ---------- */
  function buildSvg({ N, hoopCm, subpaths, mirror, circle = true, lineWidth = 2.4 }) {
    const R = N / 2 - 6, pad = R * 0.06, x0 = N / 2 - R - pad, side = 2 * (R + pad), cm = hoopCm * side / (2 * R);
    const d = subpaths.map(s => Svg.subToD(mirror ? mirrorSub(s, N) : s)).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${cm.toFixed(3)}cm" height="${cm.toFixed(3)}cm" viewBox="${x0.toFixed(2)} ${x0.toFixed(2)} ${side.toFixed(2)} ${side.toFixed(2)}">` +
      `<rect x="${x0.toFixed(2)}" y="${x0.toFixed(2)}" width="${side.toFixed(2)}" height="${side.toFixed(2)}" fill="#fff"/>` +
      `<path d="${d}" fill="none" stroke="#1d1d1d" stroke-width="${lineWidth}" stroke-linecap="round" stroke-linejoin="round"/>` +
      (circle ? `<circle cx="${N / 2}" cy="${N / 2}" r="${R}" fill="none" stroke="#777" stroke-width="1.2" stroke-dasharray="6 4"/>` : '') + `</svg>`;
  }
  function mirrorSub(s, N) { return { closed: s.closed, segs: s.segs.map(sg => ({ t: sg.t, pts: sg.pts.map((v, i) => i % 2 ? v : N - v) })) }; }

  return { buildPdf, pngWithDpi, buildSvg, crc32, PT_PER_CM, A4, riscoTransform };
}
if (typeof module !== 'undefined' && module.exports) module.exports = { RiscoExportFactory };
