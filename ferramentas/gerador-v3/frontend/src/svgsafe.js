/* Jardim de Pontos · leitura segura de SVG e de dados de caminho.
 * Nunca insere SVG recebido na página: extrai só geometria (caminhos, círculos, elipses, linhas,
 * polilinhas, polígonos, retângulos), valida cada número e reconstrói um SVG limpo.
 * Rejeita: <script>, <foreignObject>, <image>, <use>, href externos, url(...), on*= e entidades.
 */
function RiscoSvgFactory() {
  'use strict';
  const MAX_TOKENS = 200000, MAX_SEGMENTS = 60000, MAX_ABS = 1e5;
  const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

  class SvgError extends Error {}

  /* d="..." -> subcaminhos absolutos [{closed, segs:[{t:'M'|'L'|'C', pts:[...]}]}]; Q/T/S/A viram C */
  function parsePathData(d, opts = {}) {
    if (typeof d !== 'string') throw new SvgError('d ausente');
    if (d.length > 2_000_000) throw new SvgError('d grande demais');
    const tok = d.match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [];
    const rest = d.replace(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|[\s,]/g, '');
    if (rest.length) throw new SvgError('caracteres inválidos em d');
    if (tok.length > MAX_TOKENS) throw new SvgError('d com tokens demais');
    const lim = opts.maxAbs || MAX_ABS;
    const out = []; let sub = null, segs = 0;
    let i = 0, cmd = '', cx = 0, cy = 0, sx = 0, sy = 0, lc = null, lq = null;
    const isCmd = t => /^[A-Za-z]$/.test(t);
    const num = () => {
      if (i >= tok.length || isCmd(tok[i])) throw new SvgError('argumentos faltando para ' + cmd);
      const v = Number(tok[i++]);
      if (!Number.isFinite(v) || Math.abs(v) > lim) throw new SvgError('número inválido');
      return v;
    };
    const push = (t, pts) => { if (!sub) throw new SvgError('caminho sem M inicial'); if (++segs > MAX_SEGMENTS) throw new SvgError('segmentos demais'); sub.segs.push({ t, pts }); };
    let guard = 0;
    while (i < tok.length) {
      if (++guard > MAX_TOKENS * 2) throw new SvgError('laço de leitura'); // nunca entra em loop infinito
      if (isCmd(tok[i])) cmd = tok[i++];
      else if (!cmd) throw new SvgError('d não começa com comando');
      const C = cmd.toUpperCase(), rel = cmd !== C;
      if (!(C in ARGS)) throw new SvgError('comando desconhecido');
      if (C === 'Z') {
        if (sub) { sub.closed = true; cx = sx; cy = sy; }
        lc = lq = null;
        // depois de Z, números soltos são erro (antes podiam travar o leitor)
        if (i < tok.length && !isCmd(tok[i])) throw new SvgError('números depois de Z');
        continue;
      }
      if (C === 'M') {
        let x = num(), y = num(); if (rel) { x += cx; y += cy; }
        sub = { closed: false, segs: [] }; out.push(sub); push('M', [x, y]); cx = sx = x; cy = sy = y; lc = lq = null;
        cmd = rel ? 'l' : 'L'; // pares seguintes são L implícito
        continue;
      }
      if (C === 'L' || C === 'H' || C === 'V' || C === 'T') {
        let x = cx, y = cy;
        if (C === 'L' || C === 'T') { x = num(); y = num(); if (rel) { x += cx; y += cy; } }
        else if (C === 'H') { x = num() + (rel ? cx : 0); }
        else { y = num() + (rel ? cy : 0); }
        if (C === 'T') {
          const q = lq ? [2 * cx - lq[0], 2 * cy - lq[1]] : [cx, cy];
          push('C', [cx + 2 / 3 * (q[0] - cx), cy + 2 / 3 * (q[1] - cy), x + 2 / 3 * (q[0] - x), y + 2 / 3 * (q[1] - y), x, y]); lq = q; lc = null;
        } else { push('L', [x, y]); lc = lq = null; }
        cx = x; cy = y; continue;
      }
      if (C === 'C' || C === 'S') {
        let x1, y1;
        if (C === 'C') { x1 = num(); y1 = num(); if (rel) { x1 += cx; y1 += cy; } }
        else { [x1, y1] = lc ? [2 * cx - lc[0], 2 * cy - lc[1]] : [cx, cy]; }
        let x2 = num(), y2 = num(), x = num(), y = num();
        if (rel) { x2 += cx; y2 += cy; x += cx; y += cy; }
        push('C', [x1, y1, x2, y2, x, y]); lc = [x2, y2]; lq = null; cx = x; cy = y; continue;
      }
      if (C === 'Q') {
        let qx = num(), qy = num(), x = num(), y = num();
        if (rel) { qx += cx; qy += cy; x += cx; y += cy; }
        push('C', [cx + 2 / 3 * (qx - cx), cy + 2 / 3 * (qy - cy), x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), x, y]); lq = [qx, qy]; lc = null; cx = x; cy = y; continue;
      }
      if (C === 'A') {
        const rx = Math.abs(num()), ry = Math.abs(num()), rot = num(), fa = num(), fs = num(); let x = num(), y = num();
        if (rel) { x += cx; y += cy; }
        for (const c of arcToCubics(cx, cy, rx, ry, rot, fa, fs, x, y)) push('C', c);
        lc = lq = null; cx = x; cy = y; continue;
      }
    }
    return out.filter(s => s.segs.length > 1);
  }

  function arcToCubics(x1, y1, rx, ry, phiDeg, fa, fs, x2, y2) {
    if (!rx || !ry || (x1 === x2 && y1 === y2)) return [[x1, y1, x2, y2, x2, y2]];
    const phi = phiDeg * Math.PI / 180, cp = Math.cos(phi), sp = Math.sin(phi);
    const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
    let l = x1p * x1p / (rx * rx) + y1p * y1p / (ry * ry); if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
    const sign = (fa ? 1 : 0) === (fs ? 1 : 0) ? -1 : 1;
    const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p, den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    const co = sign * Math.sqrt(Math.max(0, num / den));
    const cxp = co * rx * y1p / ry, cyp = -co * ry * x1p / rx;
    const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
    const ang = (ux, uy, vx, vy) => { const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a; };
    let t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry), dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!fs && dt > 0) dt -= 2 * Math.PI; if (fs && dt < 0) dt += 2 * Math.PI;
    const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2))), d = dt / n, k = 4 / 3 * Math.tan(d / 4), out = [];
    const pt = t => [cx + rx * Math.cos(t) * cp - ry * Math.sin(t) * sp, cy + rx * Math.cos(t) * sp + ry * Math.sin(t) * cp];
    const dv = t => [-rx * Math.sin(t) * cp - ry * Math.cos(t) * sp, -rx * Math.sin(t) * sp + ry * Math.cos(t) * cp];
    for (let j = 0; j < n; j++) {
      const a = t1 + j * d, b = a + d, p0 = pt(a), p3 = pt(b), d0 = dv(a), d3 = dv(b);
      out.push([p0[0] + k * d0[0], p0[1] + k * d0[1], p3[0] - k * d3[0], p3[1] - k * d3[1], p3[0], p3[1]]);
    }
    return out;
  }

  /* ---- documento SVG: só geometria ---- */
  const FORBIDDEN = /<\s*(script|foreignObject|image|use|iframe|object|embed|style|link|animate|set|feImage)\b|on[a-z]+\s*=|javascript:|data:|url\s*\(|xlink:href|\bhref\s*=|<!ENTITY|<!DOCTYPE/i;
  function attrs(tag) { const o = {}; tag.replace(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g, (m, k, v, a, b) => { o[k] = a !== undefined ? a : b; return m; }); return o; }
  function nums(s, n) { const v = String(s || '').trim().split(/[\s,]+/).filter(Boolean).map(Number); if (n && v.length !== n) throw new SvgError('lista de números'); if (v.some(x => !Number.isFinite(x) || Math.abs(x) > MAX_ABS)) throw new SvgError('número inválido'); return v; }
  function parseTransform(s) {
    let m = [1, 0, 0, 1, 0, 0]; if (!s) return m;
    const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
    const re = /(matrix|translate|scale|rotate)\s*\(([^)]*)\)/g; let r, seen = 0;
    while ((r = re.exec(s))) {
      seen += r[0].length; const v = nums(r[2]);
      if (r[1] === 'matrix' && v.length === 6) m = mul(m, v);
      else if (r[1] === 'translate') m = mul(m, [1, 0, 0, 1, v[0] || 0, v[1] || 0]);
      else if (r[1] === 'scale') m = mul(m, [v[0], 0, 0, v[1] ?? v[0], 0, 0]);
      else if (r[1] === 'rotate') { const a = (v[0] || 0) * Math.PI / 180, c = Math.cos(a), si = Math.sin(a); const R = [c, si, -si, c, 0, 0]; m = v.length === 3 ? mul(mul(mul(m, [1, 0, 0, 1, v[1], v[2]]), R), [1, 0, 0, 1, -v[1], -v[2]]) : mul(m, R); }
      else throw new SvgError('transform inválido');
    }
    if (s.replace(/\s|,/g, '').length && !seen) throw new SvgError('transform inválido');
    return m;
  }
  const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  function ellipseSub(cx, cy, rx, ry) {
    const k = 0.5522847498, segs = [{ t: 'M', pts: [cx + rx, cy] }];
    segs.push({ t: 'C', pts: [cx + rx, cy + k * ry, cx + k * rx, cy + ry, cx, cy + ry] }, { t: 'C', pts: [cx - k * rx, cy + ry, cx - rx, cy + k * ry, cx - rx, cy] },
      { t: 'C', pts: [cx - rx, cy - k * ry, cx - k * rx, cy - ry, cx, cy - ry] }, { t: 'C', pts: [cx + k * rx, cy - ry, cx + rx, cy - k * ry, cx + rx, cy] });
    return { closed: true, segs };
  }

  /* devolve {viewBox:[x,y,w,h], subpaths} em coordenadas do viewBox; lança SvgError se inseguro */
  function parseSvgDocument(text) {
    if (typeof text !== 'string' || text.length > 8_000_000) throw new SvgError('SVG ausente ou grande demais');
    if (FORBIDDEN.test(text)) throw new SvgError('SVG contém elementos ou referências não permitidos');
    const root = text.match(/<svg\b[^>]*>/i); if (!root) throw new SvgError('sem <svg>');
    const ra = attrs(root[0]); let vb = ra.viewBox ? nums(ra.viewBox, 4) : [0, 0, parseFloat(ra.width) || 1000, parseFloat(ra.height) || 1000];
    if (!(vb[2] > 0 && vb[3] > 0)) throw new SvgError('viewBox inválido');
    const subpaths = []; const stack = [[1, 0, 0, 1, 0, 0]];
    const re = /<\s*(\/?)\s*([a-zA-Z]+)\b([^>]*?)(\/?)\s*>/g; let t;
    while ((t = re.exec(text))) {
      const [, close, name0, body, selfc] = t, name = name0.toLowerCase();
      if (name === 'g') { if (close) { if (stack.length > 1) stack.pop(); } else if (!selfc) { const a = attrs(body); stack.push(mul6(stack[stack.length - 1], parseTransform(a.transform))); } continue; }
      if (close) continue;
      const a = attrs(body); const m = mul6(stack[stack.length - 1], parseTransform(a.transform));
      if (a.fill && a.fill !== 'none' && (!a.stroke || a.stroke === 'none') && name !== 'path') { /* formas preenchidas sem traço: contorno mesmo assim */ }
      let subs = [];
      if (name === 'path') subs = parsePathData(a.d || '');
      else if (name === 'circle') { const [cx, cy, r] = [a.cx, a.cy, a.r].map(v => Number(v || 0)); if (r > 0) subs = [ellipseSub(cx, cy, r, r)]; }
      else if (name === 'ellipse') { const [cx, cy, rx, ry] = [a.cx, a.cy, a.rx, a.ry].map(v => Number(v || 0)); if (rx > 0 && ry > 0) subs = [ellipseSub(cx, cy, rx, ry)]; }
      else if (name === 'line') { const v = [a.x1, a.y1, a.x2, a.y2].map(v => Number(v || 0)); subs = [{ closed: false, segs: [{ t: 'M', pts: [v[0], v[1]] }, { t: 'L', pts: [v[2], v[3]] }] }]; }
      else if (name === 'polyline' || name === 'polygon') { const v = nums(a.points); const segs = []; for (let k = 0; k + 1 < v.length; k += 2) segs.push({ t: k ? 'L' : 'M', pts: [v[k], v[k + 1]] }); subs = [{ closed: name === 'polygon', segs }]; }
      else if (name === 'rect') { const [x, y, w, h] = [a.x, a.y, a.width, a.height].map(v => Number(v || 0)); if (w > 0 && h > 0) subs = [{ closed: true, segs: [{ t: 'M', pts: [x, y] }, { t: 'L', pts: [x + w, y] }, { t: 'L', pts: [x + w, y + h] }, { t: 'L', pts: [x, y + h] }] }]; }
      else continue;
      for (const s of subs) {
        for (const sg of s.segs) for (let k = 0; k < sg.pts.length; k += 2) { const p = apply(m, sg.pts[k], sg.pts[k + 1]); if (!p.every(Number.isFinite)) throw new SvgError('coordenada inválida'); sg.pts[k] = p[0]; sg.pts[k + 1] = p[1]; }
        subpaths.push(s);
      }
    }
    if (!subpaths.length) throw new SvgError('SVG sem traços');
    return { viewBox: vb, subpaths };
  }
  function mul6(a, b) { return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]; }

  /* subcaminhos (com Bézier) -> polilinhas para desenhar/rasterizar; escala para 0..S */
  function flatten(subpaths, vb, S, tol = 0.6) {
    const sx = S / vb[2], sy = S / vb[3], f = (x, y) => [(x - vb[0]) * sx, (y - vb[1]) * sy], out = [];
    for (const s of subpaths) {
      const pts = []; let cur = null;
      for (const sg of s.segs) {
        if (sg.t === 'M' || sg.t === 'L') { cur = f(sg.pts[0], sg.pts[1]); pts.push(cur); continue; }
        const p1 = f(sg.pts[0], sg.pts[1]), p2 = f(sg.pts[2], sg.pts[3]), p3 = f(sg.pts[4], sg.pts[5]);
        const L = Math.hypot(p1[0] - cur[0], p1[1] - cur[1]) + Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) + Math.hypot(p3[0] - p2[0], p3[1] - p2[1]);
        const n = Math.max(2, Math.min(64, Math.ceil(L / (tol * 6))));
        for (let k = 1; k <= n; k++) { const t = k / n, u = 1 - t; pts.push([u * u * u * cur[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * cur[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]); }
        cur = p3;
      }
      if (s.closed && pts.length) pts.push(pts[0]);
      if (pts.length > 1) out.push({ pts, closed: !!s.closed });
    }
    return out;
  }

  /* polilinha -> Bézier cúbicas (Catmull-Rom centrípeto simplificado) para SVG/PDF suaves e compactos */
  function polyToBezier(pts, closed) {
    const P = closed ? pts.slice(0, -1) : pts, n = P.length; if (n < 3) return { closed, segs: P.map((p, i) => ({ t: i ? 'L' : 'M', pts: p.slice() })) };
    const g = i => closed ? P[(i + n) % n] : P[Math.max(0, Math.min(n - 1, i))];
    const segs = [{ t: 'M', pts: P[0].slice() }], last = closed ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
      segs.push({ t: 'C', pts: [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]] });
    }
    return { closed, segs };
  }

  const fmt = v => (Math.round(v * 100) / 100).toString();
  function subToD(s) { return s.segs.map(sg => sg.t + sg.pts.map(fmt).join(' ')).join('') + (s.closed ? 'Z' : ''); }

  return { SvgError, parsePathData, parseSvgDocument, flatten, polyToBezier, subToD, arcToCubics };
}
if (typeof module !== 'undefined' && module.exports) module.exports = { RiscoSvgFactory };
