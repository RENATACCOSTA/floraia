/* Jardim de Pontos · núcleo de visão e vetorização (sem dependências).
 * Roda na thread principal, num Web Worker (via RiscoVectorFactory.toString()) e no Node (testes).
 * Uso: const V = RiscoVectorFactory(); V.buildAuto({rgba, size, mode, params}) -> {paths, regions?}
 */
function RiscoVectorFactory() {
  'use strict';
  const NB8 = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];

  /* ---------------- filtros básicos ---------------- */
  function boxBlur(src, S, r) {
    if (r < 1) return Float32Array.from(src);
    const tmp = new Float32Array(S * S), out = new Float32Array(S * S), w = 2 * r + 1;
    for (let y = 0; y < S; y++) {
      let a = 0; const o = y * S;
      for (let x = -r; x <= r; x++) a += src[o + Math.min(S - 1, Math.max(0, x))];
      for (let x = 0; x < S; x++) { tmp[o + x] = a / w; a += src[o + Math.min(S - 1, x + r + 1)] - src[o + Math.max(0, x - r)]; }
    }
    for (let x = 0; x < S; x++) {
      let a = 0;
      for (let y = -r; y <= r; y++) a += tmp[Math.min(S - 1, Math.max(0, y)) * S + x];
      for (let y = 0; y < S; y++) { out[y * S + x] = a / w; a += tmp[Math.min(S - 1, y + r + 1) * S + x] - tmp[Math.max(0, y - r) * S + x]; }
    }
    return out;
  }
  function gauss(src, S, s) { const r = Math.max(0, Math.round(Math.sqrt(12 * s * s / 3 + 1) / 2 - 0.5)); let a = src; for (let i = 0; i < 3; i++) a = boxBlur(a, S, r); return a; }
  function gray(rgba, S) { const g = new Float32Array(S * S); for (let i = 0; i < S * S; i++) g[i] = .299 * rgba[i * 4] + .587 * rgba[i * 4 + 1] + .114 * rgba[i * 4 + 2]; return g; }
  function dilate(M, S, it) {
    for (let k = 0; k < it; k++) {
      const O = M.slice();
      for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) {
        const i = y * S + x;
        if (!M[i] && (M[i - 1] | M[i + 1] | M[i - S] | M[i + S] | M[i - S - 1] | M[i - S + 1] | M[i + S - 1] | M[i + S + 1])) O[i] = 1;
      }
      M = O;
    }
    return M;
  }
  function erode(M, S, it) {
    for (let k = 0; k < it; k++) {
      const O = M.slice();
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const i = y * S + x; if (!M[i]) continue;
        if (x === 0 || y === 0 || x === S - 1 || y === S - 1 || !(M[i - 1] & M[i + 1] & M[i - S] & M[i + S] & M[i - S - 1] & M[i - S + 1] & M[i + S - 1] & M[i + S + 1])) O[i] = 0;
      }
      M = O;
    }
    return M;
  }
  function otsu(g) {
    const h = new Float64Array(256); for (const v of g) h[Math.max(0, Math.min(255, v | 0))]++;
    const n = g.length; let sum = 0; for (let i = 0; i < 256; i++) sum += i * h[i];
    let sB = 0, wB = 0, best = 0, th = 128;
    for (let t = 0; t < 256; t++) {
      wB += h[t]; if (!wB) continue; const wF = n - wB; if (!wF) break;
      sB += t * h[t]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2;
      if (v > best) { best = v; th = t; }
    }
    return th;
  }
  function components(M, S, fn) {
    const seen = new Uint8Array(S * S), st = new Int32Array(S * S);
    for (let i = 0; i < S * S; i++) {
      if (!M[i] || seen[i]) continue;
      let top = 0; st[top++] = i; seen[i] = 1; const comp = [];
      while (top) {
        const j = st[--top]; comp.push(j); const x = j % S, y = (j / S) | 0;
        for (const [dx, dy] of NB8) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= S || yy >= S) continue; const q = yy * S + xx; if (M[q] && !seen[q]) { seen[q] = 1; st[top++] = q; } }
      }
      fn(comp);
    }
  }
  function dropSmall(M, S, min) { if (min < 2) return M; components(M, S, c => { if (c.length < min) for (const j of c) M[j] = 0; }); return M; }

  /* ---------------- afinamento ---------------- */
  function thin(M, S) {
    M = M.slice(); const del = [];
    for (let x = 0; x < S; x++) { M[x] = 0; M[(S - 1) * S + x] = 0; }
    for (let y = 0; y < S; y++) { M[y * S] = 0; M[y * S + S - 1] = 0; }
    let changed = true;
    while (changed) {
      changed = false;
      for (let pass = 0; pass < 2; pass++) {
        del.length = 0;
        for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) {
          const i = y * S + x; if (!M[i]) continue;
          const p2 = M[i - S], p3 = M[i - S + 1], p4 = M[i + 1], p5 = M[i + S + 1], p6 = M[i + S], p7 = M[i + S - 1], p8 = M[i - 1], p9 = M[i - S - 1];
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9; if (B < 2 || B > 6) continue;
          const A = (!p2 && p3) + (!p3 && p4) + (!p4 && p5) + (!p5 && p6) + (!p6 && p7) + (!p7 && p8) + (!p8 && p9) + (!p9 && p2); if (A !== 1) continue;
          if (pass === 0 ? (p2 && p4 && p6) || (p4 && p6 && p8) : (p2 && p4 && p8) || (p2 && p6 && p8)) continue;
          del.push(i);
        }
        if (del.length) { changed = true; for (const i of del) M[i] = 0; }
      }
    }
    return M;
  }
  /* remove o pixel de canto de uma "escada" (deixa a linha com 1 px em conectividade 8) */
  function destair(M, S) {
    const sides = [[-S, 1, -S + 1], [1, S, S + 1], [S, -1, S - 1], [-1, -S, -S - 1]];
    for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) {
      const i = y * S + x; if (!M[i]) continue;
      for (const [a, b, c] of sides) {
        if (M[i + a] && M[i + b]) {
          let other = 0;
          for (const [dx, dy] of NB8) { const o = dy * S + dx; if (o !== a && o !== b && o !== c && M[i + o]) other++; }
          if (!other) { M[i] = 0; break; }
        }
      }
    }
    return M;
  }

  /* ---------------- esqueleto -> grafo -> caminhos ----------------
   * Nós: pontas (1 vizinho) e grupos de junção (3+ vizinhos, agrupados por vizinhança).
   * Arestas: cadeias de pixels entre nós. Laços sem nó viram caminhos fechados.
   * Depois: poda de ramos curtos pelo grau real do nó, fusão de nós de grau 2 e
   * junções ancoradas no centro do nó (as linhas se encontram num ponto comum). */
  function skeletonGraph(M, S) {
    const n8 = new Uint8Array(S * S);
    for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) {
      const i = y * S + x; if (!M[i]) continue; let d = 0; for (const [dx, dy] of NB8) d += M[i + dy * S + dx]; n8[i] = d;
    }
    const node = new Int32Array(S * S).fill(-1), nodes = [];
    // junções agrupadas
    const J = new Uint8Array(S * S); for (let i = 0; i < S * S; i++) if (M[i] && n8[i] >= 3) J[i] = 1;
    components(J, S, comp => { let sx = 0, sy = 0; for (const j of comp) { node[j] = nodes.length; sx += j % S; sy += (j / S) | 0; } nodes.push({ x: sx / comp.length, y: sy / comp.length, end: false }); });
    for (let i = 0; i < S * S; i++) if (M[i] && n8[i] <= 1 && node[i] < 0) { node[i] = nodes.length; nodes.push({ x: i % S, y: (i / S) | 0, end: true }); }
    const vis = new Uint8Array(S * S), edges = [], seenPair = new Set();
    const xy = i => [i % S, (i / S) | 0];
    for (let p = 0; p < S * S; p++) {
      if (node[p] < 0) continue;
      for (const [dx, dy] of NB8) {
        const q = p + dy * S + dx; if (!M[q]) continue;
        if (node[q] === node[p]) continue;
        if (node[q] >= 0) { // nós vizinhos: aresta curta
          const key = Math.min(p, q) + ':' + Math.max(p, q); if (seenPair.has(key)) continue; seenPair.add(key);
          if (node[q] !== node[p]) edges.push({ a: node[p], b: node[q], pts: [xy(p), xy(q)] });
          continue;
        }
        if (vis[q]) continue;
        const pts = [xy(p)]; let prev = p, cur = q, end = -1;
        while (true) {
          vis[cur] = 1; pts.push(xy(cur));
          let nxt = -1;
          for (const [ex, ey] of NB8) {
            const r = cur + ey * S + ex; if (!M[r] || r === prev) continue;
            if (node[r] >= 0 && !(r === p && pts.length < 3)) { nxt = r; end = r; break; }
            if (node[r] < 0 && !vis[r]) { nxt = r; }
          }
          if (nxt < 0) break;
          if (end >= 0) { pts.push(xy(end)); break; }
          prev = cur; cur = nxt;
        }
        edges.push({ a: node[p], b: end >= 0 ? node[end] : -1, pts });
      }
    }
    // laços isolados (sem nenhum nó)
    for (let i = 0; i < S * S; i++) {
      if (!M[i] || vis[i] || node[i] >= 0) continue;
      const pts = [xy(i)]; vis[i] = 1; let cur = i, prev = -1;
      while (true) {
        let nxt = -1;
        for (const [dx, dy] of NB8) { const r = cur + dy * S + dx; if (M[r] && !vis[r] && r !== prev) { nxt = r; break; } }
        if (nxt < 0) break; vis[nxt] = 1; pts.push(xy(nxt)); prev = cur; cur = nxt;
      }
      pts.push(pts[0]);
      edges.push({ a: -1, b: -1, pts, closed: true });
    }
    return { nodes, edges };
  }
  const plen = p => { let s = 0; for (let i = 1; i < p.length; i++) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return s; };

  function graphToPaths(G, opt) {
    let { nodes, edges } = G;
    const deg = () => { const d = new Int32Array(nodes.length); for (const e of edges) { if (e.a >= 0) d[e.a]++; if (e.b >= 0) d[e.b]++; } return d; };
    // poda: ramos com uma ponta solta, curtos, presos a uma junção
    for (let r = 0; r < 3; r++) {
      const d = deg(); const before = edges.length;
      edges = edges.filter(e => {
        if (e.closed) return plen(e.pts) >= opt.minLoop;
        const da = e.a >= 0 ? d[e.a] : 0, db = e.b >= 0 ? d[e.b] : 0, L = plen(e.pts);
        const freeA = e.a < 0 || da === 1, freeB = e.b < 0 || db === 1;
        if (freeA && freeB) return L >= opt.minLen;          // traço solto
        if ((freeA || freeB) && L < opt.spur) return false;  // espinho
        return true;
      });
      if (edges.length === before) break;
    }
    // ancora as pontas nas junções (centro do nó)
    for (const e of edges) {
      if (e.closed) continue;
      if (e.a >= 0 && !nodes[e.a].end) e.pts[0] = [nodes[e.a].x, nodes[e.a].y];
      if (e.b >= 0 && !nodes[e.b].end) e.pts[e.pts.length - 1] = [nodes[e.b].x, nodes[e.b].y];
    }
    // funde arestas em nós de grau 2 (vira uma curva contínua)
    const d = deg(); const inc = nodes.map(() => []);
    edges.forEach((e, k) => { if (e.a >= 0) inc[e.a].push(k); if (e.b >= 0 && e.b !== e.a) inc[e.b].push(k); });
    const used = new Uint8Array(edges.length), out = [], endSet = new Set(nodes.filter(n => n.end).map(n => n.x + ',' + n.y));
    const orient = (k, from) => { const e = edges[k]; return e.a === from ? { pts: e.pts.slice(), to: e.b } : { pts: e.pts.slice().reverse(), to: e.a }; };
    const extend = (pts, at, last) => {
      let cur = at;
      while (cur >= 0 && d[cur] === 2) {
        const k = inc[cur].find(j => !used[j]); if (k === undefined) break;
        used[k] = 1; const o = orient(k, cur); pts.push(...o.pts.slice(1)); cur = o.to;
        if (cur === last) break;
      }
      return pts;
    };
    edges.forEach((e, k) => {
      if (used[k]) return; used[k] = 1;
      if (e.closed) { out.push({ pts: e.pts, closed: true }); return; }
      let pts = e.pts.slice();
      pts = extend(pts, e.b, e.a);
      pts.reverse(); pts = extend(pts, e.a, e.b); pts.reverse();
      const closed = pts.length > 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1.5;
      const k0 = pts[0][0] + ',' + pts[0][1], k1 = pts[pts.length - 1][0] + ',' + pts[pts.length - 1][1];
      out.push({ pts, closed, isolated: !closed && endSet.has(k0) && endSet.has(k1) }); // traço solto: as duas pontas livres
    });
    return out;
  }

  /* ---------------- simplificação e suavização ---------------- */
  function segDist(p, a, b) {
    const vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy;
    if (L2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    let t = ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L2; t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy);
  }
  function rdpOpen(pts, eps) {
    if (pts.length < 3) return pts.slice();
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [s, e] = stack.pop(); let dm = 0, id = -1;
      for (let i = s + 1; i < e; i++) { const dd = segDist(pts[i], pts[s], pts[e]); if (dd > dm) { dm = dd; id = i; } }
      if (id >= 0 && dm > eps) { keep[id] = 1; stack.push([s, id], [id, e]); }
    }
    return pts.filter((_, i) => keep[i]);
  }
  /* caminho fechado: corta no ponto mais distante do primeiro e simplifica as duas metades */
  function rdp(pts, eps, closed) {
    if (!closed) return rdpOpen(pts, eps);
    const ring = (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) ? pts.slice(0, -1) : pts.slice();
    if (ring.length < 4) return ring.concat([ring[0]]);
    let far = 0, dm = -1;
    for (let i = 1; i < ring.length; i++) { const dd = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]); if (dd > dm) { dm = dd; far = i; } }
    const A = rdpOpen(ring.slice(0, far + 1), eps), B = rdpOpen(ring.slice(far).concat([ring[0]]), eps);
    return A.concat(B.slice(1));
  }
  const turn = (a, b, c) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
    const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy); if (!lu || !lv) return 0;
    return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv))));
  };
  function chaikinRun(pts, it) {
    for (let k = 0; k < it; k++) {
      if (pts.length < 3) return pts;
      const o = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) { const p = pts[i], q = pts[i + 1]; o.push([.75 * p[0] + .25 * q[0], .75 * p[1] + .25 * q[1]], [.25 * p[0] + .75 * q[0], .25 * p[1] + .75 * q[1]]); }
      o.push(pts[pts.length - 1]); pts = o;
    }
    return pts;
  }
  /* suavização que preserva cantos: corta o caminho nos cantos (> cornerDeg) e só suaviza os trechos entre eles */
  function smooth(pts, closed, it, cornerDeg) {
    if (pts.length < 3 || it <= 0) return pts;
    const lim = cornerDeg * Math.PI / 180, n = pts.length;
    if (closed) {
      const ring = pts.slice(0, -1); const m = ring.length; if (m < 3) return pts;
      let c0 = -1; for (let i = 0; i < m; i++) if (turn(ring[(i - 1 + m) % m], ring[i], ring[(i + 1) % m]) > lim) { c0 = i; break; }
      if (c0 < 0) { // sem cantos: Chaikin circular
        let r = ring; for (let k = 0; k < it; k++) { const o = []; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; o.push([.75 * p[0] + .25 * q[0], .75 * p[1] + .25 * q[1]], [.25 * p[0] + .75 * q[0], .25 * p[1] + .75 * q[1]]); } r = o; }
        return r.concat([r[0]]);
      }
      const rot = ring.slice(c0).concat(ring.slice(0, c0)).concat([ring[c0]]);
      return smooth(rot, false, it, cornerDeg);
    }
    const out = [pts[0]]; let s = 0;
    for (let i = 1; i < n; i++) {
      const corner = i < n - 1 && turn(pts[i - 1], pts[i], pts[i + 1]) > lim;
      if (corner || i === n - 1) { const run = chaikinRun(pts.slice(s, i + 1), it); out.push(...run.slice(1)); s = i; }
    }
    return out;
  }

  function vectorize(M, S, p) {
    const sk = destair(thin(M, S), S);
    const G = skeletonGraph(sk, S);
    const draw = p.mode === 'desenho', nn = p.mode === 'neural';
    const opt = nn ? { spur: 4 + p.clean * 1.4, minLen: 8 + p.clean * 2.4, minLoop: 18 + p.clean * 6 } :
      { spur: 4 + p.clean * 1.6, minLen: (draw ? 5 : 14) + p.clean * (draw ? 1.6 : 3.2), minLoop: draw ? 8 : 24 };
    return graphToPaths(G, opt).map(q => {
      const simp = rdp(q.pts, 0.9, q.closed);
      return { pts: smooth(simp, q.closed, 2, 62), closed: q.closed, isolated: !!q.isolated };
    }).filter(q => q.pts.length > 1);
  }

  /* ---------------- máscaras de linha ---------------- */
  function rgb2lab(r, g, b) {
    [r, g, b] = [r, g, b].map(v => { v /= 255; return v > .04045 ? ((v + .055) / 1.055) ** 2.4 : v / 12.92; });
    let x = (r * .4124 + g * .3576 + b * .1805) / .95047, y = r * .2126 + g * .7152 + b * .0722, z = (r * .0193 + g * .1192 + b * .9505) / 1.08883;
    const f = t => t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; x = f(x); y = f(y); z = f(z);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  const dl = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  function kmeans(px, k) {
    let cs = [px[Math.floor(px.length / 2)]];
    while (cs.length < k) { let bi = 0, bd = -1; px.forEach((q, i) => { let d = Infinity; for (const c of cs) d = Math.min(d, (q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2 + (q[2] - c[2]) ** 2); if (d > bd) { bd = d; bi = i; } }); cs.push(px[bi]); }
    cs = cs.map(c => c.slice());
    for (let it = 0; it < 12; it++) {
      const sum = cs.map(() => [0, 0, 0, 0]);
      for (const q of px) { let bi = 0, bd = Infinity; cs.forEach((c, j) => { const d = (q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2 + (q[2] - c[2]) ** 2; if (d < bd) { bd = d; bi = j; } }); const s = sum[bi]; s[0] += q[0]; s[1] += q[1]; s[2] += q[2]; s[3]++; }
      cs = cs.map((c, j) => sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : c);
    }
    return cs;
  }
  function majority(L, S, it) {
    for (let k = 0; k < it; k++) {
      const O = L.slice();
      for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) {
        const cnt = new Uint8Array(256); let best = L[y * S + x], bc = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const v = L[(y + dy) * S + x + dx]; if (++cnt[v] > bc) { bc = cnt[v]; best = v; } }
        O[y * S + x] = best;
      }
      L = O;
    }
    return L;
  }
  function mergeSmall(L, S, min) {
    for (let pass = 0; pass < 3; pass++) {
      const seen = new Uint8Array(S * S), st = new Int32Array(S * S); let changed = false;
      for (let i = 0; i < S * S; i++) {
        if (seen[i]) continue; const lb = L[i]; let top = 0; st[top++] = i; seen[i] = 1; const comp = []; const nb = new Map();
        while (top) {
          const j = st[--top]; comp.push(j); const x = j % S, y = (j / S) | 0;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= S || yy >= S) continue; const q = yy * S + xx;
            if (L[q] === lb) { if (!seen[q]) { seen[q] = 1; st[top++] = q; } } else nb.set(L[q], (nb.get(L[q]) || 0) + 1);
          }
        }
        if (comp.length < min && nb.size) { let bl = lb, bc = -1; nb.forEach((c, l) => { if (c > bc) { bc = c; bl = l; } }); for (const j of comp) L[j] = bl; changed = true; }
      }
      if (!changed) break;
    }
    return L;
  }
  function segmentPhoto(rgba, S, p, strong) {
    const s = (strong ? 3.2 : 2.0) + (10 - p.det) * (strong ? 0.45 : 0.3);
    const ch = [0, 1, 2].map(c => { const a = new Float32Array(S * S); for (let i = 0; i < S * S; i++) a[i] = rgba[i * 4 + c]; return gauss(a, S, s); });
    const st = Math.max(1, Math.round(S / 96)), px = [];
    for (let y = 0; y < S; y += st) for (let x = 0; x < S; x += st) { const i = y * S + x; px.push([ch[0][i], ch[1][i], ch[2][i]]); }
    const k = strong ? Math.max(3, Math.min(5, p.k - 1)) : Math.max(4, Math.min(8, p.k + 1));
    let cs = kmeans(px, k);
    const tm = strong ? 13 : 9 + (10 - p.det) * 1.3, lb = cs.map(c => rgb2lab(...c)), grp = cs.map((c, i) => i);
    const root = i => grp[i] === i ? i : (grp[i] = root(grp[i]));
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) if (dl(lb[i], lb[j]) < tm) grp[root(j)] = root(i);
    const roots = [...new Set(cs.map((c, i) => root(i)))];
    cs = roots.map(r => { const m = cs.filter((c, i) => root(i) === r); return [0, 1, 2].map(k2 => m.reduce((a, c) => a + c[k2], 0) / m.length); });
    let L = new Uint8Array(S * S);
    for (let i = 0; i < S * S; i++) { let bi = 0, bd = Infinity; for (let j = 0; j < cs.length; j++) { const c = cs[j], d = (ch[0][i] - c[0]) ** 2 + (ch[1][i] - c[1]) ** 2 + (ch[2][i] - c[2]) ** 2; if (d < bd) { bd = d; bi = j; } } L[i] = bi; }
    L = majority(L, S, strong ? 6 : 3);
    L = mergeSmall(L, S, Math.round((strong ? 0.012 : 0.003) * S * S * (0.4 + p.clean / 8) * (1.6 - p.det / 10)));
    return { L, cs };
  }
  function lineMask(rgba, S, p) {
    const g = gray(rgba, S); let M;
    if (p.mode === 'desenho') {
      const gs = gauss(g, S, 0.8), th = otsu(gs), bias = (p.det - 5) * 4, bg = gauss(g, S, 18);
      M = new Uint8Array(S * S);
      for (let i = 0; i < S * S; i++) M[i] = (gs[i] < Math.min(th + bias + 10, bg[i] - 6 - (10 - p.det) * 0.8)) ? 1 : 0;
      M = dilate(M, S, 1); dropSmall(M, S, Math.round(4 + p.clean * 4));
    } else {
      const strong = p.mode === 'silhueta', seg = segmentPhoto(rgba, S, p, strong); M = new Uint8Array(S * S);
      for (let y = 0; y < S - 1; y++) for (let x = 0; x < S - 1; x++) { const i = y * S + x, a = seg.L[i]; if (a !== seg.L[i + 1] || a !== seg.L[i + S]) M[i] = 1; }
      if (!strong && p.det >= 6) {
        const s = 0.9 + (10 - p.det) * 0.2, g1 = gauss(g, S, s), g2 = gauss(g, S, s * 1.6), eps = 7 - (p.det - 6) * 1.2, X = new Uint8Array(S * S);
        for (let i = 0; i < S * S; i++) X[i] = (g1[i] - 0.985 * g2[i]) < -eps ? 1 : 0;
        dropSmall(X, S, Math.round(20 + p.clean * 10)); for (let i = 0; i < S * S; i++) M[i] |= X[i];
      }
      M = dilate(M, S, 1);
    }
    if (p.circle) { const c = S / 2, r = S / 2 - 16 * S / 720; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if ((x - c) ** 2 + (y - c) ** 2 > r * r) M[y * S + x] = 0; }
    return M;
  }

  function hasOwnCircle(paths, S) {
    return paths.some(q => {
      if (plen(q.pts) < S * 1.2) return false;
      const r = q.pts.map(([x, y]) => Math.hypot(x - S / 2, y - S / 2)), m = r.reduce((a, b) => a + b, 0) / r.length;
      return m > S * 0.3 && Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / r.length) < S * 0.035;
    });
  }

  /* ---------------- regiões do risco (a referência colorida usa a geometria do risco) ---------------- */
  function rasterLines(paths, S, w) {
    const M = new Uint8Array(S * S), r = Math.max(1, w / 2);
    const dot = (x, y) => { for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) { if (dx * dx + dy * dy > r * r) continue; const xx = Math.round(x + dx), yy = Math.round(y + dy); if (xx >= 0 && yy >= 0 && xx < S && yy < S) M[yy * S + xx] = 1; } };
    for (const q of paths) for (let i = 1; i < q.pts.length; i++) {
      const [a, b] = [q.pts[i - 1], q.pts[i]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
      for (let t = 0; t <= n; t++) dot(a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n);
    }
    return M;
  }
  /* rótulo de região para cada pixel fora das linhas, dentro do círculo */
  function regionsFromRisco(paths, S, opts) { return regionsFromMask(rasterLines(paths, S, (opts && opts.lineW) || 3), S); }
  function regionsFromMask(lines, S) {
    const R = new Int32Array(S * S).fill(-1), st = new Int32Array(S * S), regs = [];
    const c = S / 2, rr = (S / 2 - 6) ** 2;
    for (let i = 0; i < S * S; i++) {
      if (lines[i] || R[i] !== -1) continue;
      const x0 = i % S, y0 = (i / S) | 0; if ((x0 - c) ** 2 + (y0 - c) ** 2 > rr) continue;
      const id = regs.length; let top = 0; st[top++] = i; R[i] = id; let n = 0, sx = 0, sy = 0, border = 0;
      while (top) {
        const j = st[--top]; n++; const x = j % S, y = (j / S) | 0; sx += x; sy += y;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= S || yy >= S) continue; const q = yy * S + xx;
          if ((xx - c) ** 2 + (yy - c) ** 2 > rr) { border++; continue; }
          if (!lines[q] && R[q] === -1) { R[q] = id; st[top++] = q; }
        }
      }
      regs.push({ id, area: n, cx: sx / n, cy: sy / n, touchesHoop: border > 0 });
    }
    return { R, regs };
  }

  /* quão fiel é a versão vetorizada a um risco raster: F1 com tolerância de 2 px (1 = idêntico) */
  function fidelity(ink, paths, S, lineW) {
    const vec = rasterLines(paths, S, lineW || 3), di = dilate(ink, S, 2), dv = dilate(vec, S, 2);
    let nv = 0, ni = 0, tp1 = 0, tp2 = 0;
    for (let i = 0; i < S * S; i++) { if (vec[i]) { nv++; if (di[i]) tp1++; } if (ink[i]) { ni++; if (dv[i]) tp2++; } }
    const precision = nv ? tp1 / nv : 0, recall = ni ? tp2 / ni : 0;
    return { precision, recall, f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0 };
  }
  function inkMask(rgba, S, th) { const M = new Uint8Array(S * S); for (let i = 0; i < S * S; i++) M[i] = (.299 * rgba[i * 4] + .587 * rgba[i * 4 + 1] + .114 * rgba[i * 4 + 2]) < (th || 150) ? 1 : 0; return M; }

  /* ---------------- métricas objetivas do risco ----------------
   * Tudo em unidades físicas do bastidor. Os limites são heurísticas iniciais (documentadas em docs/08)
   * para serem recalibradas com as avaliações das clientes. */
  const METRIC_DEFAULTS = { crowdMm: 3, fragMm: 5, tinyRegionMm2: 25, stitchMm: 2.5, stitchesPerHour: 450 };
  function metrics(paths, S, hoopCm, opt) {
    const o = Object.assign({}, METRIC_DEFAULTS, opt || {});
    const R = S / 2 - 6, mmPerPx = hoopCm * 10 / (2 * R), hoopAreaCm2 = Math.PI * (hoopCm / 2) ** 2;
    const lens = paths.map(q => plen(q.pts) * mmPerPx);           // mm
    const total = lens.reduce((a, b) => a + b, 0);
    const frag = lens.filter((l, k) => l < o.fragMm && paths[k].isolated !== false).length; // só traços soltos curtos (trechos entre junções não contam)
    const closed = paths.filter(q => q.closed).length;
    // aglomeração: pontos de um traço com outro traço a menos de crowdMm (difícil de bordar, os pontos se encostam)
    const id = new Int32Array(S * S).fill(-1), rad = Math.max(1, Math.round(o.crowdMm / mmPerPx));
    paths.forEach((q, k) => { for (let i = 1; i < q.pts.length; i++) { const a = q.pts[i - 1], b = q.pts[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]))); for (let t = 0; t <= n; t++) { const x = Math.round(a[0] + (b[0] - a[0]) * t / n), y = Math.round(a[1] + (b[1] - a[1]) * t / n); if (x >= 0 && y >= 0 && x < S && y < S) id[y * S + x] = k; } } });
    let samples = 0, crowded = 0;
    paths.forEach((q, k) => {
      // amostra a cada ~1,5 mm, ignorando 1,5x o raio perto das pontas (onde traços se encontram de propósito)
      const step = Math.max(1, Math.round(1.5 / mmPerPx)); let acc = 0; const L = plen(q.pts), skip = rad * 1.5;
      for (let i = 1; i < q.pts.length; i++) {
        const a = q.pts[i - 1], b = q.pts[i]; const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let d = 0; d < seg; d += step) {
          const pos = acc + d; if (pos < skip || pos > L - skip) continue;
          const x = Math.round(a[0] + (b[0] - a[0]) * d / seg), y = Math.round(a[1] + (b[1] - a[1]) * d / seg); samples++;
          let near = false;
          for (let dy = -rad; dy <= rad && !near; dy++) for (let dx = -rad; dx <= rad; dx++) {
            if (dx * dx + dy * dy > rad * rad) continue; const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= S || yy >= S) continue;
            const v = id[yy * S + xx]; if (v >= 0 && v !== k) { near = true; break; }
          }
          if (near) crowded++;
        }
        acc += seg;
      }
    });
    const reg = regionsFromRisco(paths, S, { lineW: 3 }), pxArea = mmPerPx * mmPerPx;
    const areas = reg.regs.filter(r => !r.touchesHoop).map(r => r.area * pxArea);
    const tiny = areas.filter(a => a < o.tinyRegionMm2).length;
    const m = {
      hoopCm, totalLengthCm: total / 10, paths: paths.length, meanPathMm: paths.length ? total / paths.length : 0,
      fragmentsRatio: paths.length ? frag / paths.length : 0, closedRatio: paths.length ? closed / paths.length : 0,
      densityCmPerCm2: total / 10 / hoopAreaCm2, crowdingRatio: samples ? crowded / samples : 0,
      regions: areas.length, tinyRegions: tiny, tinyRegionsRatio: areas.length ? tiny / areas.length : 0,
      stitches: Math.round(total / o.stitchMm), hours: total / o.stitchMm / o.stitchesPerHour,
    };
    // bordabilidade 0–100: começa em 100 e perde pontos por problemas que atrapalham quem borda
    const pen = {
      fragmentos: Math.min(25, m.fragmentsRatio * 60),          // tracinhos soltos: viram nós e pontos perdidos
      aglomeracao: Math.min(30, m.crowdingRatio * 90),          // linhas a menos de 3 mm se embolam no tecido
      areasMinusculas: Math.min(8, m.tinyRegionsRatio * 12),    // áreas pequenas demais para preencher (só pesa se for preencher)
      densidade: Math.min(20, Math.max(0, m.densityCmPerCm2 - 2.2) * 8), // excesso de linha por cm²
      continuidade: Math.min(10, Math.max(0, 12 - m.meanPathMm) * 1.0),  // traços muito curtos em média
    };
    m.penalties = pen;
    m.score = Math.max(0, Math.round(100 - Object.values(pen).reduce((a, b) => a + b, 0)));
    // nível: densidade e aglomeração pesam mais que a quantidade de cores (o tamanho do bastidor já está nas unidades)
    const lvl = m.densityCmPerCm2 > 3.2 || m.crowdingRatio > 0.22 || m.hours > 12 ? 'avancado' :
      m.densityCmPerCm2 > 1.9 || m.crowdingRatio > 0.10 || m.hours > 5 ? 'intermediario' : 'iniciante';
    m.difficulty = lvl;
    return m;
  }

  /* ---------------- motor neural (Informative Drawings, MIT) ----------------
   * prob: saída do modelo, n×n, 1 = papel e 0 = linha. Vira máscara de linha S×S com:
   * limiar com histerese (linhas contínuas), remoção de tracinhos, supressão de textura
   * (cabelo, folhagem, tecido viram hachura difícil de bordar) e áreas apagadas (rostos). */
  function resample(prob, n, S) {
    const D = new Float32Array(S * S), k = n / S;
    for (let y = 0; y < S; y++) {
      const fy = Math.min(n - 1.001, Math.max(0, (y + .5) * k - .5)), y0 = fy | 0, ty = fy - y0;
      for (let x = 0; x < S; x++) {
        const fx = Math.min(n - 1.001, Math.max(0, (x + .5) * k - .5)), x0 = fx | 0, tx = fx - x0, i = y0 * n + x0;
        const v = (prob[i] * (1 - tx) + prob[i + 1] * tx) * (1 - ty) + (prob[i + n] * (1 - tx) + prob[i + n + 1] * tx) * ty;
        D[y * S + x] = 1 - Math.min(1, Math.max(0, v));
      }
    }
    return D;
  }
  function inPoly(x, y, P) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
  function neuralMask(prob, n, S, p, erase) {
    const sc = S / 720; let D = resample(prob, n, S);
    // limpeza alta: desfoca antes do limiar, mechas próximas se juntam numa forma só (vira contorno, não hachura)
    if (p.clean > 6) D = gauss(D, S, (p.clean - 6) * .5 * sc);
    const th = Math.min(.8, Math.max(.25, .55 - (p.det - 5) * .045)), lo = th * .62;
    // histerese: pixels fracos só ficam se tocam um pixel forte (fecha falhas sem trazer sujeira)
    let M = new Uint8Array(S * S);
    for (let i = 0; i < S * S; i++) M[i] = D[i] > lo ? 1 : 0;
    components(M, S, c => { if (!c.some(j => D[j] > th)) for (const j of c) M[j] = 0; });
    // manchas cheias (cabelo preto, roupa escura): o esqueleto viraria bolhas; fica só a borda da mancha.
    // Traços grossos (sobrancelha, cílios) não entram: o miolo deles depois da erosão é pequeno.
    const rFill = Math.max(3, Math.round(6 * sc)), core = erode(M, S, rFill), minCore = Math.round(380 * sc * sc);
    components(core, S, c => { if (c.length < minCore) for (const j of c) core[j] = 0; });
    if (core.some(v => v)) {
      const grown = dilate(core, S, rFill), inner = erode(grown, S, Math.max(2, Math.round(2.5 * sc)));
      for (let i = 0; i < S * S; i++) if (inner[i]) M[i] = 0;
    }
    // textura: muitas linhas numa janela pequena = hachura (cabelo, folhas, tecido). Conta o esqueleto,
    // não a tinta, para um traço grosso isolado não parecer textura.
    if (p.clean > 0) {
      const sk = thin(M.slice(), S), dens = boxBlur(Float32Array.from(sk), S, Math.max(4, Math.round(12 * sc)));
      const lim = .15 - p.clean * .008, big = (120 + 50 * (10 - p.clean)) * sc;
      components(M, S, c => {
        let n = 0, t = 0; for (const j of c) if (sk[j]) { n++; if (dens[j] > lim) t++; }
        if (n > big) return;
        if (n && t / n > .6) for (const j of c) M[j] = 0;
      });
    }
    if (erase && erase.length) for (const P of erase) {
      let x0 = S, y0 = S, x1 = 0, y1 = 0; for (const [x, y] of P) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      for (let y = Math.max(0, y0 | 0); y <= Math.min(S - 1, Math.ceil(y1)); y++) for (let x = Math.max(0, x0 | 0); x <= Math.min(S - 1, Math.ceil(x1)); x++) if (inPoly(x + .5, y + .5, P)) M[y * S + x] = 0;
    }
    dropSmall(M, S, Math.round((10 + p.clean * 7) * sc * sc));
    if (p.circle) { const c = S / 2, r = S / 2 - 16 * S / 720; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if ((x - c) ** 2 + (y - c) ** 2 > r * r) M[y * S + x] = 0; }
    return M;
  }
  function buildNeural({ prob, n, size, params, erase }) {
    const M = neuralMask(prob, n, size, params, erase);
    const paths = vectorize(M, size, Object.assign({}, params, { mode: 'neural' }));
    return { paths, ownCircle: false };
  }

  function buildAuto({ rgba, size, params }) {
    const M = lineMask(rgba, size, params);
    const paths = vectorize(M, size, params);
    return { paths, ownCircle: params.mode === 'desenho' ? hasOwnCircle(paths, size) : false };
  }

  return { boxBlur, gauss, otsu, thin, destair, skeletonGraph, graphToPaths, segDist, rdp, rdpOpen, smooth, vectorize, lineMask, segmentPhoto,
    hasOwnCircle, rasterLines, regionsFromRisco, regionsFromMask, fidelity, inkMask, metrics, METRIC_DEFAULTS, buildAuto, buildNeural, neuralMask, resample, inPoly, kmeans, rgb2lab, plen };
}
if (typeof module !== 'undefined' && module.exports) module.exports = { RiscoVectorFactory };
