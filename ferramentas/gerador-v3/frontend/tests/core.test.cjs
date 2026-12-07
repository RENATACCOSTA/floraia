// Testes do núcleo do app: vetorização, SVG seguro e exportação. Rodar: node --test tests/
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path'); const zlib = require('zlib'); const { execFileSync } = require('child_process');
const { RiscoVectorFactory } = require('../src/vector.js');
const { RiscoSvgFactory } = require('../src/svgsafe.js');
const { RiscoExportFactory } = require('../src/exporters.js');
const V = RiscoVectorFactory(), Svg = RiscoSvgFactory(), X = RiscoExportFactory(Svg);
const deflate = async b => new Uint8Array(zlib.deflateSync(b));

test('RDP: caminho fechado com primeiro = último não some (bug da v2)', () => {
  const ring = []; for (let i = 0; i <= 60; i++) { const a = i / 60 * 2 * Math.PI; ring.push([100 + 50 * Math.cos(a), 100 + 50 * Math.sin(a)]); }
  ring[ring.length - 1] = ring[0].slice();
  const s = V.rdp(ring, 0.9, true);
  assert.ok(s.length >= 8, 'círculo simplificado deve manter forma, veio ' + s.length);
  assert.deepEqual(s[0], s[s.length - 1]);
});
test('RDP usa distância ao segmento (ponto além da ponta conta)', () => {
  // ponto colinear mas fora do segmento: a distância à reta é 0, ao segmento é 10
  assert.equal(V.segDist([20, 0], [0, 0], [10, 0]), 10);
  const s = V.rdpOpen([[0, 0], [20, 0], [10, 0]], 1);
  assert.equal(s.length, 3);
});
test('suavização preserva cantos (quadrado continua com 4 cantos)', () => {
  const sq = [[0, 0], [50, 0], [50, 50], [0, 50], [0, 0]];
  const sm = V.smooth(sq, true, 2, 62);
  for (const c of [[50, 0], [50, 50], [0, 50]]) assert.ok(sm.some(p => Math.hypot(p[0] - c[0], p[1] - c[1]) < 0.01), 'canto ' + c);
});
test('grafo do esqueleto: cruz vira 4 braços ligados no centro', () => {
  const S = 41, M = new Uint8Array(S * S);
  for (let i = 5; i < 36; i++) { M[20 * S + i] = 1; M[i * S + 20] = 1; }
  const G = V.skeletonGraph(M, S); const paths = V.graphToPaths(G, { spur: 3, minLen: 3, minLoop: 5 });
  assert.equal(paths.length, 4, 'quatro braços');
  const ends = paths.flatMap(p => [p.pts[0], p.pts[p.pts.length - 1]]);
  const atCenter = ends.filter(e => Math.hypot(e[0] - 20, e[1] - 20) < 1.5).length;
  assert.equal(atCenter, 4, 'todos os braços se encontram no mesmo ponto central');
});
test('grafo: anel isolado vira caminho fechado', () => {
  const S = 60, M = new Uint8Array(S * S);
  for (let a = 0; a < 720; a++) { const t = a / 720 * 2 * Math.PI; M[Math.round(30 + 20 * Math.sin(t)) * S + Math.round(30 + 20 * Math.cos(t))] = 1; }
  const sk = V.destair(V.thin(M, S), S); const p = V.graphToPaths(V.skeletonGraph(sk, S), { spur: 3, minLen: 3, minLoop: 5 });
  assert.equal(p.length, 1); assert.ok(p[0].closed);
});
test('poda remove espinho curto sem cortar a linha principal', () => {
  const S = 80, M = new Uint8Array(S * S);
  for (let x = 5; x < 75; x++) M[40 * S + x] = 1;
  for (let y = 36; y < 40; y++) M[y * S + 40] = 1; // espinho de 4 px
  const p = V.graphToPaths(V.skeletonGraph(V.destair(V.thin(M, S), S), S), { spur: 8, minLen: 5, minLoop: 5 });
  assert.equal(p.length, 1); assert.ok(V.plen(p[0].pts) > 65);
});

test('SVG: comandos completos, relativos e arcos', () => {
  const s = Svg.parsePathData('M10 10 h20 v20 H10 Z m40 0 c0 10 10 10 10 0 s10 -10 10 0 q5 5 10 0 t10 0 a5 5 0 0 1 10 0');
  assert.equal(s.length, 2); assert.ok(s[0].closed);
  assert.ok(s[1].segs.every(g => g.pts.every(Number.isFinite)));
});
test('SVG: números depois de Z não travam (bug da v2: laço infinito)', () => {
  assert.throws(() => Svg.parsePathData('M0 0 L10 10 Z 5 5'), Svg.SvgError);
});
test('SVG: rejeita NaN, Infinity, argumentos faltando e lixo', () => {
  for (const d of ['M0 0 L10', 'M0 0 L1e999 2', 'M0 0 L10 10 x', 'L10 10', 'M0 0 Linfinity 2']) assert.throws(() => Svg.parsePathData(d), Svg.SvgError, d);
});
test('SVG: documento com script, href, imagem ou entidade é recusado', () => {
  const bad = ['<svg><script>alert(1)</script><path d="M0 0L1 1"/></svg>', '<svg><path d="M0 0L1 1" onload="x()"/></svg>',
    '<svg><image href="http://x/a.png"/></svg>', '<!DOCTYPE svg [<!ENTITY a "b">]><svg><path d="M0 0L1 1"/></svg>', '<svg><path style="fill:url(http://x)" d="M0 0L1 1"/></svg>'];
  for (const b of bad) assert.throws(() => Svg.parseSvgDocument(b), Svg.SvgError, b);
});
test('SVG: documento válido com grupos e transform vira polilinhas na escala certa', () => {
  const doc = '<svg viewBox="0 0 100 100"><g transform="translate(10,0)"><circle cx="40" cy="50" r="20"/></g><line x1="0" y1="0" x2="100" y2="100"/></svg>';
  const r = Svg.parseSvgDocument(doc); const f = Svg.flatten(r.subpaths, r.viewBox, 720);
  assert.equal(f.length, 2); const c = f[0].pts; const cx = c.reduce((a, p) => a + p[0], 0) / c.length;
  assert.ok(Math.abs(cx - 360) < 8, 'centro do círculo deslocado pelo transform: ' + cx);
});

test('PNG recebe 300 dpi (pHYs = 11811 px/m) com CRC correto', () => {
  const png = execFileSync('python3', ['-c', 'import sys,io;from PIL import Image;b=io.BytesIO();Image.new("L",(10,10),255).save(b,"PNG");sys.stdout.buffer.write(b.getvalue())']);
  const out = X.pngWithDpi(new Uint8Array(png));
  const meta = execFileSync('python3', ['-c', 'import sys,io;from PIL import Image;im=Image.open(io.BytesIO(sys.stdin.buffer.read()));print(round(im.info["dpi"][0]))'], { input: Buffer.from(out) }).toString().trim();
  assert.equal(meta, '300');
});

async function pdfOf(hoop, extra = {}) {
  const N = 720, sub = Svg.polyToBezier([[100, 360], [360, 100], [620, 360], [360, 620], [100, 360]], true);
  return X.buildPdf({ N, hoopCm: hoop, mirror: false, vector: [sub], deflate, ...extra });
}
test('PDF 15 cm: 1 página A4, quadrado de calibração de exatamente 5 cm, círculo com 15 cm', async () => {
  const pdf = Buffer.from(await pdfOf(15)); const s = pdf.toString('latin1');
  assert.match(s, /^%PDF-1\.5/); assert.match(s, /\/Count 1/); assert.match(s, /MediaBox \[0 0 595\.276 841\.89\]/);
  assert.match(s, /\/PrintScaling \/None/);
  const sq = (5 * 72 / 2.54).toFixed(3).replace(/0+$/, '');
  assert.ok(s.includes(` ${sq} ${sq} re S`), 'quadrado de 5 cm = ' + sq + ' pt');
  // erro de escala do círculo do bastidor (meta: <= 1 mm)
  const blk = s.slice(s.indexOf('[3 2] 0 d\n') + 10); const nums = blk.slice(0, blk.indexOf('S\n')).match(/-?[\d.]+/g).map(Number);
  const diamPt = nums[0] - nums[12], errMm = Math.abs(diamPt - 15 * 72 / 2.54) / (72 / 25.4);
  assert.ok(errMm <= 1, 'erro de escala ' + errMm + ' mm');
  // PDF válido segundo um leitor externo
  const info = execFileSync('python3', ['-c', 'import sys,io\nfrom pypdf import PdfReader\nr=PdfReader(io.BytesIO(sys.stdin.buffer.read()));p=r.pages[0];print(len(r.pages),float(p.mediabox.width),float(p.mediabox.height))'], { input: pdf }).toString().trim();
  assert.equal(info, '1 595.276 841.89');
});
test('PDF 25 cm: várias folhas com sobreposição e página de instruções', async () => {
  const pdf = Buffer.from(await pdfOf(25)); const s = pdf.toString('latin1');
  const count = +s.match(/\/Count (\d+)/)[1]; assert.ok(count >= 3, 'folhas: ' + count);
  assert.ok(s.includes('Folha A1'));
});
test('PDF com risco raster (escala de cinza comprimida) abre num leitor externo', async () => {
  const w = 300, h = 300, gray = new Uint8Array(w * h).fill(255); for (let i = 0; i < w; i++) gray[150 * w + i] = 0;
  const pdf = Buffer.from(await pdfOf(15, { vector: null, raster: { w, h, gray } }));
  const out = execFileSync('python3', ['-c', 'import sys,io\nfrom pypdf import PdfReader\nr=PdfReader(io.BytesIO(sys.stdin.buffer.read()));im=list(r.pages[0].images);print(len(im),im[0].image.size)'], { input: pdf }).toString().trim();
  assert.equal(out, '1 (300, 300)');
});
test('SVG exportado tem tamanho físico e nada além de geometria', () => {
  const sub = Svg.polyToBezier([[100, 100], [200, 300], [300, 100]], false);
  const svg = X.buildSvg({ N: 720, hoopCm: 15, subpaths: [sub] });
  assert.match(svg, /width="15\.9\d\dcm"/);
  const back = Svg.parseSvgDocument(svg); assert.ok(back.subpaths.length >= 2);
});

test('vetorização dos riscos de referência (desenho fotografado e risco da família)', () => {
  for (const [f, minPaths] of [['praia-desenho-fotografado.jpg', 60], ['familia-risco.jpg', 120]]) {
    const raw = execFileSync('python3', ['-c', `
import sys
from PIL import Image
S=720;im=Image.open(sys.argv[1]).convert('RGB');c=Image.new('RGB',(S,S),'white');m=max(im.size)/0.9;sc=S/m
w,h=round(im.size[0]*sc),round(im.size[1]*sc);c.paste(im.resize((w,h)),((S-w)//2,(S-h)//2));sys.stdout.buffer.write(c.convert('RGBA').tobytes())`, path.join(__dirname, 'fixtures', f)], { maxBuffer: 1 << 26 });
    const r = V.buildAuto({ rgba: new Uint8Array(raw), size: 720, params: { mode: 'desenho', det: 5, clean: 5, k: 5, circle: false } });
    assert.ok(r.paths.length >= minPaths, f + ': ' + r.paths.length);
    assert.ok(r.ownCircle, f + ': deveria reconhecer o círculo próprio');
    for (const p of r.paths) for (const q of p.pts) assert.ok(Number.isFinite(q[0]) && Number.isFinite(q[1]));
  }
});

/* ---------- métricas objetivas ---------- */
function parallel(gapPx, n = 8) { const ps = []; for (let k = 0; k < n; k++) { const y = 200 + k * gapPx; ps.push({ pts: [[150, y], [570, y]], closed: false, isolated: true }); } return ps; }
test('métricas: linhas a menos de 3 mm contam como aglomeração; espaçadas não', () => {
  // bastidor de 15 cm: 1 px ≈ 0,21 mm. 1 mm ≈ 5 px; 8 mm ≈ 38 px
  const tight = V.metrics(parallel(5), 720, 15), loose = V.metrics(parallel(38), 720, 15);
  assert.ok(tight.crowdingRatio > 0.9, 'apertadas: ' + tight.crowdingRatio);
  assert.ok(loose.crowdingRatio < 0.05, 'espaçadas: ' + loose.crowdingRatio);
  assert.ok(tight.score < loose.score);
});
test('métricas: o mesmo desenho fica mais fácil em bastidor maior', () => {
  const ps = parallel(14, 14), m10 = V.metrics(ps, 720, 10), m25 = V.metrics(ps, 720, 25);
  assert.ok(m25.crowdingRatio < m10.crowdingRatio && m25.score >= m10.score);
  const rank = { iniciante: 0, intermediario: 1, avancado: 2 };
  assert.ok(rank[m25.difficulty] <= rank[m10.difficulty]);
  assert.ok(Math.abs(m25.totalLengthCm / m10.totalLengthCm - 2.5) < 0.01, 'comprimento escala com o bastidor');
});
test('métricas: comprimento, pontos e tempo em unidades físicas', () => {
  const R = 720 / 2 - 6, line = [{ pts: [[360 - R, 360], [360 + R, 360]], closed: false, isolated: true }]; // um diâmetro inteiro
  const m = V.metrics(line, 720, 20);
  assert.ok(Math.abs(m.totalLengthCm - 20) < 0.01, m.totalLengthCm);
  assert.equal(m.stitches, 80); // 200 mm / 2,5 mm
});

/* ---------------- IA de traço (pós-processamento do mapa da rede) ---------------- */
function probWith(draw, n = 512) { const p = new Float32Array(n * n).fill(1); draw((x, y, v = 0) => { if (x >= 0 && y >= 0 && x < n && y < n) p[y * n + x] = v; }); return p; }
test('IA: um círculo desenhado pela rede vira um caminho fechado único', () => {
  const prob = probWith(set => { for (let a = 0; a < 6.3; a += 0.002) for (let w = -1; w <= 1; w++) set(Math.round(256 + (120 + w) * Math.cos(a)), Math.round(256 + (120 + w) * Math.sin(a))); });
  const r = V.buildNeural({ prob, n: 512, size: 720, params: { det: 5, clean: 5, circle: false } });
  assert.equal(r.paths.length, 1); assert.ok(r.paths[0].closed);
});
test('IA: mancha preta cheia vira só o contorno (não bolhas do esqueleto)', () => {
  const prob = probWith(set => { for (let y = 180; y < 330; y++) for (let x = 180; x < 330; x++) set(x, y); });
  const r = V.buildNeural({ prob, n: 512, size: 720, params: { det: 5, clean: 5, circle: false } });
  assert.equal(r.paths.length, 1); assert.ok(r.paths[0].closed, 'borda fechada');
  const L = V.plen(r.paths[0].pts), side = 150 * 720 / 512; assert.ok(L > side * 3.2 && L < side * 4.4, 'perímetro ' + L);
});
test('IA: traço grosso isolado (sobrancelha) não é apagado como textura', () => {
  const prob = probWith(set => { for (let x = 150; x < 260; x++) for (let w = -6; w <= 6; w++) set(x, 250 + w); });
  const r = V.buildNeural({ prob, n: 512, size: 720, params: { det: 5, clean: 8, circle: false } });
  assert.equal(r.paths.length, 1);
});
test('IA: hachura densa some com Limpeza alta e fica com Limpeza zero', () => {
  const prob = probWith(set => { for (let k = 0; k < 14; k++) for (let y = 200; y < 240; y++) set(150 + k * 4 + ((y / 6) | 0) % 2, y); });
  const lo = V.buildNeural({ prob, n: 512, size: 720, params: { det: 5, clean: 0, circle: false } });
  const hi = V.buildNeural({ prob, n: 512, size: 720, params: { det: 5, clean: 9, circle: false } });
  assert.ok(lo.paths.length >= 5, 'sem limpeza: ' + lo.paths.length); assert.equal(hi.paths.length, 0);
});
test('IA: a área do rosto apagada não deixa linhas, o contorno fora dela fica', () => {
  const prob = probWith(set => { for (let a = 0; a < 6.3; a += 0.002) for (let w = -1; w <= 1; w++) set(Math.round(256 + (150 + w) * Math.cos(a)), Math.round(256 + (190 + w) * Math.sin(a)));
    for (let x = 200; x < 230; x++) for (let w = -1; w <= 1; w++) { set(x, 220 + w); set(x + 82, 220 + w); } for (let x = 225; x < 290; x++) for (let w = -1; w <= 1; w++) set(x, 320 + w); });
  const k = 720 / 512, face = [[180 * k, 190 * k], [330 * k, 190 * k], [330 * k, 345 * k], [180 * k, 345 * k]];
  const all = V.buildNeural({ prob, n: 512, size: 720, params: { det: 5, clean: 3, circle: false } });
  const nf = V.buildNeural({ prob, n: 512, size: 720, params: { det: 5, clean: 3, circle: false }, erase: [face] });
  assert.equal(all.paths.length, 4); assert.equal(nf.paths.length, 1); assert.ok(nf.paths[0].closed);
});
