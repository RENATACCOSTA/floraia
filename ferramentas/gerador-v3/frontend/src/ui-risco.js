/* Jardim de Pontos · "Criar meu risco" v3 (interface)
 * Estado separado (foto, versões automáticas e artísticas, aprovada, vetor, cores, configurações),
 * processamento pesado num Web Worker, ficha por foto (respostas antigas nunca sobrescrevem uma foto nova),
 * cancelamento das gerações e exportação em escala real.
 * O motor artístico roda no servidor (backend/). Este app só fala com ele se window.JP_RISCO_API estiver configurado.
 */
(() => {
  'use strict';
  const V = RiscoVectorFactory(), Svg = RiscoSvgFactory(), X = RiscoExportFactory(Svg);
  const N = 720, MAX_BYTES = 15 * 1024 * 1024, MAX_PIXELS = 40e6;
  const $ = s => document.querySelector(s), esc = (s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  // atenção: window.toast seria o elemento #toast (acesso por id), não a função do app
  const APP = window.JP_APP || {};
  const say = typeof APP.toast === 'function' ? APP.toast : () => {};
  const flora = s => { if (typeof APP.setFlora === 'function') APP.setFlora(s); };

  const STYLES = [
    ['retrato_sem_rosto', 'Retrato afetivo sem rosto', 'Pessoas, famílias, casais'], ['contorno_minimalista', 'Contorno minimalista', 'Poucas linhas, fácil'],
    ['retrato_botanico', 'Retrato botânico', 'Retrato com flores'], ['memorias_pets', 'Memórias de pets', 'Seu bichinho'],
    ['jardim_romantico', 'Jardim romântico', 'Flores e arranjos'], ['mar_e_surf', 'Mar e surf', 'Praia e ondas'],
    ['bordado_aquarela', 'Bordado e aquarela', 'Áreas para pintar'], ['memorias_especiais', 'Memórias especiais', 'Casamentos, viagens, casas']];
  const HOOPS = [10, 12, 15, 18, 20, 25];
  const DECOR = ['margaridas', 'flores silvestres', 'lavandas', 'folhinhas', 'ramos', 'estrelinhas'];
  const PREF_OPTS = [['removeGlasses', 'Remover óculos'], ['keepAccessories', 'Manter acessórios'], ['simplifyHair', 'Simplificar cabelos']];
  const KITC = (APP.KIT || [['framboesa', '#b71f43'], ['azul-lavanda', '#6375cc'], ['rosa', '#f07f95'], ['pêssego', '#fbab8e'], ['mostarda', '#d48a1a'], ['verde-claro', '#9cbf3e'], ['verde-escuro', '#1f4f24']]).map(([n, h]) => ({ name: 'meada ' + n + ' do kit', hex: h, kit: true }));
  const EXTRA = [['preto (aprox. DMC 310)', '#1b1b1b'], ['rosa antigo (aprox. DMC 3687)', '#c06a80'], ['lilás (aprox. DMC 210)', '#c3a6dc'], ['azul (aprox. DMC 798)', '#3a5fae'],
    ['azul-bebê (aprox. DMC 3755)', '#93b4dd'], ['turquesa (aprox. DMC 3810)', '#3f9aa6'], ['verde-oliva (aprox. DMC 3347)', '#71894a'], ['amarelo (aprox. DMC 307)', '#f5dc4a'],
    ['laranja (aprox. DMC 741)', '#f39a1e'], ['terracota (aprox. DMC 3776)', '#c26a46'], ['marrom (aprox. DMC 434)', '#8a5a2b'], ['marrom-escuro (aprox. DMC 3371)', '#3b2418'],
    ['bege (aprox. DMC 739)', '#ecd9b8'], ['cinza (aprox. DMC 415)', '#c3c3c3']].map(([name, hex]) => ({ name, hex, kit: false }));
  const THREADS = KITC.concat(EXTRA), byHex = h => THREADS.find(t => t.hex === h);
  const K = n => (KITC.find(t => t.name.includes(n)) || {}).hex, E = n => (EXTRA.find(t => t.name.startsWith(n)) || {}).hex;
  const PALETTES = {
    original: { name: 'Cores da foto' }, romantica: { name: 'Romântica', c: [K('framboesa'), K(' rosa'), K('pêssego'), K('verde-claro'), K('verde-escuro')] },
    botanica: { name: 'Botânica', c: [K('verde-escuro'), K('verde-claro'), K('azul-lavanda'), K('mostarda'), E('verde-oliva')] },
    pasteis: { name: 'Tons pastéis', c: [K('pêssego'), K(' rosa'), E('lilás'), E('azul-bebê'), E('bege')] },
    terrosos: { name: 'Tons terrosos', c: [E('terracota'), E('marrom ('), K('mostarda'), E('verde-oliva'), E('bege')] },
    tropical: { name: 'Tropical', c: [E('turquesa'), K('mostarda'), E('laranja'), K('verde-claro'), K('framboesa')] },
    minimalista: { name: 'Minimalista', c: [E('preto'), E('cinza'), K('framboesa')] },
    personalizada: { name: 'Personalizada' },
  };

  /* ---------------- estado ---------------- */
  const S = {
    token: 0, photo: null, versions: [], selected: null, approved: null, seq: 0,
    set: { style: 'retrato_sem_rosto', level: 'iniciante', hoop: 15, decor: false, decorItems: ['margaridas'], prefs: { removeGlasses: true }, mode: 'foto', det: 5, clean: 5, zoom: 1, w: 2, circle: true, mirror: false, faceless: true },
    palette: 'original', pick: -1, art: null, nn: null,
  };
  window.__rk3 = S; // usado pelos testes de ponta a ponta

  /* ---------------- worker ---------------- */
  let worker = null, wseq = 0; const waiting = new Map();
  function getWorker() {
    if (worker !== null) return worker;
    try {
      const src = `${RiscoVectorFactory.toString()}\nconst V = RiscoVectorFactory();\nself.onmessage = e => { const { id, op, a } = e.data; try {
        let r, tr = [];
        if (op === 'auto') r = V.buildAuto(a);
        else if (op === 'neural') r = V.buildNeural(a);
        else if (op === 'regions') { const out = a.mask ? V.regionsFromMask(a.mask, a.size) : V.regionsFromRisco(a.paths, a.size, { lineW: a.lineW }); r = out; tr = [out.R.buffer]; }
        else if (op === 'fidelity') r = V.fidelity(V.inkMask(a.rgba, a.size, 150), a.paths, a.size, a.lineW);
        else if (op === 'metrics') r = V.metrics(a.paths, a.size, a.hoopCm);
        self.postMessage({ id, ok: true, r }, tr);
      } catch (err) { self.postMessage({ id, ok: false, err: String(err && err.message || err) }); } };`;
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      worker = new Worker(url); setTimeout(() => URL.revokeObjectURL(url), 30000); // revogar cedo demais impede o worker de carregar
      worker.onmessage = e => { const w = waiting.get(e.data.id); if (!w) return; waiting.delete(e.data.id); e.data.ok ? w.res(e.data.r) : w.rej(new Error(e.data.err)); };
      worker.onerror = () => { for (const w of waiting.values()) w.rej(new Error('worker')); waiting.clear(); worker = false; };
    } catch { worker = false; }
    return worker;
  }
  function job(op, a, transfer = []) {
    const w = getWorker();
    if (!w) { // sem Worker: roda aqui mesmo (mais lento, mas funciona)
      return new Promise((res, rej) => setTimeout(() => { try {
        if (op === 'auto') res(V.buildAuto(a)); else if (op === 'neural') res(V.buildNeural(a)); else if (op === 'regions') res(a.mask ? V.regionsFromMask(a.mask, a.size) : V.regionsFromRisco(a.paths, a.size, { lineW: a.lineW }));
        else if (op === 'metrics') res(V.metrics(a.paths, a.size, a.hoopCm));
        else res(V.fidelity(V.inkMask(a.rgba, a.size, 150), a.paths, a.size, a.lineW)); } catch (e) { rej(e); } }, 0));
    }
    return new Promise((res, rej) => { const id = ++wseq; waiting.set(id, { res, rej }); w.postMessage({ id, op, a }, transfer);
      setTimeout(() => { if (waiting.has(id)) { waiting.delete(id); rej(new Error('o processamento demorou demais')); } }, 90000); });
  }

  /* ---------------- utilidades ---------------- */
  const status = (msg, err) => { const el = $('#rkStatus'); el.textContent = msg || ''; el.classList.toggle('err', !!err); };
  function sniff(bytes) {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
    if (String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
    return null;
  }
  async function decode(blob) {
    if (window.createImageBitmap) { try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { /* cai no <img> */ } }
    const url = URL.createObjectURL(blob);
    try { return await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; }); } finally { URL.revokeObjectURL(url); }
  }
  const dims = b => ({ w: b.width || b.naturalWidth, h: b.height || b.naturalHeight });
  /* fit: 'contain' (desenho inteiro, com margem), 'cover' (recorte quadrado da foto) ou
   * 'contain09' (imagem quadrada do risco artístico ocupando exatamente o quadrado do bastidor) */
  function pixels(bitmap, size, fit, zoom) {
    const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#fff'; x.fillRect(0, 0, size, size);
    if (fit === 'contain09') { const R = size / 2 - 6 * size / N, off = size / 2 - R; x.drawImage(bitmap, off, off, 2 * R, 2 * R); return x.getImageData(0, 0, size, size).data; }
    const { w, h } = dims(bitmap);
    const m = (fit === 'contain' ? Math.max(w, h) / 0.9 : Math.min(w, h)) / (zoom || 1), sc = size / m;
    x.imageSmoothingQuality = 'high'; x.drawImage(bitmap, (size - w * sc) / 2, (size - h * sc) / 2, w * sc, h * sc);
    return x.getImageData(0, 0, size, size).data;
  }
  const isDrawing = bitmap => { const d = pixels(bitmap, 64, 'contain', 1); let sat = 0, light = 0; for (let i = 0; i < d.length; i += 4) { sat += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); light += (d[i] + d[i + 1] + d[i + 2]) / 3 > 200 ? 1 : 0; } return sat / (d.length / 4) < 28 && light / (d.length / 4) > 0.55; };
  const cur = () => S.versions.find(v => v.id === S.selected) || null;
  const vecOK = v => v && v.paths && (v.kind === 'auto' || v.kind === 'ia' || (v.fid && v.fid.f1 >= 0.9));

  /* ---------------- foto ---------------- */
  async function loadFile(f) {
    if (!f) return;
    if (f.size > MAX_BYTES) return status('A imagem passa de 15 MB. Envie uma versão menor.', true);
    const head = new Uint8Array(await f.slice(0, 16).arrayBuffer()); const mime = sniff(head);
    if (!mime) return status('Formato não suportado. Use JPG, PNG ou WebP.', true);
    const tk = ++S.token; cancelArt('nova foto');
    let bm; try { bm = await decode(f); } catch { return status('Não consegui abrir essa imagem.', true); }
    if (tk !== S.token) return; // outra foto chegou enquanto esta abria
    const { w, h } = dims(bm);
    if (w * h > MAX_PIXELS) return status('A imagem tem resolução alta demais.', true);
    clearVersions();
    S.photo = { file: f, bitmap: bm, w, h, mime }; S.nn = null; S.palette = 'personalizada'; S.fb = null; // cores começam desligadas: a cliente escolhe área por área
    const ext = S.lastExternal && Date.now() - S.lastExternal.at < 60 * 60 * 1000 ? S.lastExternal : null; S.origin = ext ? 'externo' : null; S.originPrompt = ext ? ext.version : null;
    const drawing = isDrawing(bm); S.set.mode = drawing ? 'desenho' : 'foto'; S.set.circle = true; $('#rkCircle').checked = true;
    syncControls();
    $('#rkViews').classList.remove('hide');
    status(drawing ? 'Parece um desenho: fiz o risco automático, que costuma ficar fiel nesses casos.' : 'Foto recebida. Escolha o estilo e toque em "Gerar risco artístico". Fiz também um risco automático rápido para você ver.');
    await runAuto(true);
    if (!drawing && NNA.ready && tk === S.token) runIA(); // a IA já está no aparelho: roda direto
    flora('celebrating');
  }
  function clearVersions() { for (const v of S.versions) if (v.thumb) URL.revokeObjectURL(v.thumb); S.versions = []; S.selected = S.approved = null; renderVersions(); }

  /* ---------------- risco automático ---------------- */
  let autoTimer = 0;
  function scheduleAuto() { clearTimeout(autoTimer); autoTimer = setTimeout(() => { runAuto(false); if (S.nn && S.versions.some(x => x.kind === 'ia')) runIA(true); }, 120); }
  async function runAuto(first) {
    if (!S.photo) return;
    const tk = S.token, p = { mode: S.set.mode, det: S.set.det, clean: S.set.clean, k: 5, circle: S.set.circle };
    const rgba = pixels(S.photo.bitmap, N, p.mode === 'desenho' ? 'contain' : 'cover', S.set.zoom);
    status('Gerando o risco automático…');
    let r; try { r = await job('auto', { rgba, size: N, params: p }, [rgba.buffer]); } catch (e) { if (tk === S.token) status('Não consegui gerar o risco automático.', true); return; }
    if (tk !== S.token) return; // resposta de uma foto anterior: descarta
    if (first && p.mode === 'desenho' && r.ownCircle && S.set.circle) { S.set.circle = false; $('#rkCircle').checked = false; say('Seu desenho já tem o círculo: usei o dele'); return runAuto(false); }
    let v = S.versions.find(x => x.kind === 'auto');
    if (!v) { v = { id: 'v' + (++S.seq), kind: 'auto', label: 'Automático' }; S.versions.unshift(v); }
    Object.assign(v, { paths: r.paths, params: p, zoom: S.set.zoom, regions: null, colors: null, fid: null });
    if (S.approved === v.id) S.approved = null; // o risco mudou: a aprovação anterior não vale mais
    v.thumb && URL.revokeObjectURL(v.thumb); v.thumb = await thumbOf(v);
    if (!S.selected || S.selected === v.id) S.selected = v.id;
    status(r.paths.length ? (p.mode === 'desenho' ? 'Risco automático pronto.' : 'Risco automático pronto. Para fotos de pessoas, o risco artístico fica bem melhor.') : 'Não achei linhas. Suba o Detalhe ou troque o tipo de imagem.', !r.paths.length);
    renderVersions(); await refresh();
  }

  /* ---------------- risco artístico (servidor) ---------------- */
  function artConfigured() { const c = window.JP_RISCO_API; return !!(c && c.baseUrl && typeof c.getToken === 'function' && typeof c.uploadPhoto === 'function'); }
  function cancelArt(reason) {
    if (!S.art) return; S.art.ctrl.abort();
    const { genId } = S.art; S.art = null; setArtButton();
    if (genId && artConfigured()) api('POST', `/generations/${genId}/cancel`).catch(() => {});
    if (reason) status('Geração cancelada' + (reason === 'nova foto' ? ' (foto trocada).' : '.'));
  }
  function setArtButton() { $('#rkArt').textContent = S.art ? 'Cancelar geração' : 'Gerar risco artístico'; }
  async function api(method, path, body, extra = {}, signal) {
    const c = window.JP_RISCO_API, token = await c.getToken();
    const res = await fetch(c.baseUrl.replace(/\/$/, '') + path, { method, signal, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...extra }, body: body ? JSON.stringify(body) : undefined });
    const j = await res.json().catch(() => ({})); if (!res.ok) throw Object.assign(new Error(j.error || 'HTTP ' + res.status), { status: res.status }); return j;
  }
  /* foto normalizada: orientação aplicada, no máximo 2048 px, JPEG novo (sem EXIF/GPS) */
  async function normalizedPhoto() {
    const { w, h } = S.photo, k = Math.min(1, 2048 / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext('2d').drawImage(S.photo.bitmap, 0, 0, c.width, c.height);
    return new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
  }
  const LABEL = { queued: 'Na fila…', analyzing: 'A Flora está analisando a foto…', directing: 'Definindo a direção artística…', generating: 'Desenhando o risco…', evaluating: 'Conferindo a qualidade…' };
  async function runArt() {
    if (S.art) return cancelArt('cliente');
    if (!S.photo) return status('Escolha uma foto primeiro.', true);
    if (!artConfigured()) { status('O motor artístico ainda não está conectado neste protótipo: ele roda no servidor do Jardim de Pontos (veja a documentação). Use o risco automático por enquanto.', true); return; }
    const tk = S.token, ctrl = new AbortController(), key = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()).replace(/[^A-Za-z0-9_-]/g, '');
    S.art = { ctrl, genId: null, key }; setArtButton();
    try {
      status('Enviando a foto com segurança…');
      const blob = await normalizedPhoto(); const path = await window.JP_RISCO_API.uploadPhoto(blob, 'foto.jpg', ctrl.signal);
      if (tk !== S.token || ctrl.signal.aborted) return;
      const s = S.set, body = { photo_path: path, style_id: s.style, difficulty: s.level, hoop_cm: s.hoop, decorations: { allowed: s.decor, items: s.decor ? s.decorItems : [] }, preferences: s.prefs };
      const g = await api('POST', '/generations', body, { 'Idempotency-Key': key }, ctrl.signal); // repetir o pedido com a mesma chave nunca gera duas vezes
      S.art.genId = g.id;
      for (let i = 0; i < 400; i++) {
        await new Promise(r => setTimeout(r, i < 3 ? 1500 : 3000)); if (tk !== S.token || ctrl.signal.aborted) return;
        const st = await api('GET', `/generations/${g.id}`, null, {}, ctrl.signal); if (tk !== S.token || ctrl.signal.aborted) return;
        if (LABEL[st.status]) { status(LABEL[st.status] + (st.attempts?.length ? ` (tentativa ${st.attempts.length + (st.status === 'generating' ? 1 : 0)})` : '')); continue; }
        if (st.status === 'cancelled') { status('Geração cancelada.'); break; }
        if (st.status === 'failed') { status('Não consegui gerar o risco desta vez. Nada foi cobrado por esta falha. Tente de novo em instantes.', true); break; }
        if (st.result_url) {
          const png = await (await fetch(st.result_url, { signal: ctrl.signal })).blob(); if (tk !== S.token) return;
          await addArtVersion(png, st, tk);
        } else status('A geração terminou sem um risco para mostrar. Vamos revisar e te avisar.', true);
        break;
      }
    } catch (e) { if (e.name !== 'AbortError' && tk === S.token) status(e.status === 429 ? 'Você chegou ao limite de gerações por hora. Tente mais tarde.' : 'Não consegui falar com o servidor: ' + e.message, true); }
    finally { if (S.art && S.art.ctrl === ctrl) { S.art = null; setArtButton(); } }
  }
  async function addArtVersion(png, st, tk) {
    const bm = await decode(png); if (tk !== S.token) return;
    const v = { id: 'v' + (++S.seq), kind: 'art', label: `Artístico ${S.versions.filter(x => x.kind === 'art').length + 1}`, png, bitmap: bm, score: st.score,
      review: st.status !== 'approved', genId: st.id, paths: null, fid: null, regions: null, colors: null };
    // vetoriza o risco artístico (ele é um desenho limpo) e mede a fidelidade antes de oferecer SVG
    const rgba = pixels(bm, N, 'contain09', 1);
    const r = await job('auto', { rgba: rgba.slice(), size: N, params: { mode: 'desenho', det: 6, clean: 3, k: 5, circle: false } });
    if (tk !== S.token) return;
    v.paths = r.paths; v.fid = await job('fidelity', { rgba, size: N, paths: r.paths, lineW: 3 });
    v.thumb = URL.createObjectURL(png);
    S.versions.push(v); S.selected = v.id; renderVersions(); await refresh();
    status(v.review ? 'O risco não passou em todos os critérios de qualidade e foi para revisão da equipe. Você pode ver, mas ainda não aprovar.' : `Risco artístico pronto (nota ${st.score}). Confira e aprove.`, v.review);
  }


  /* ---------------- IA de traço no aparelho (Informative Drawings, MIT) ----------------
   * Rede neural treinada para desenhar contornos a partir de fotos. Roda no navegador da cliente
   * (ONNX Runtime Web, num Worker): sem servidor, sem custo por uso, a foto não sai do aparelho.
   * A saída (mapa de linhas 512×512) passa pelo mesmo vetorizador do risco automático. */
  const NN_MODEL_ID = 'informative-drawings-contour-q8';
  const NN_FILES = { model: 'ia/contorno-q8.onnx.b64.txt', wasm: 'ia/ort-wasm-simd-threaded.wasm', worker: 'ia/neural-worker.mjs', face: 'ia/face-api.js', faceModels: 'ia/face' };
  const NN_SIZE = 512, FACELESS = ['retrato_sem_rosto', 'retrato_botanico', 'memorias_especiais'];
  const NNA = { ready: false, loading: null, worker: null, seq: 0, wait: new Map(), face: null };
  const mb = n => (n / 1048576).toFixed(1).replace('.', ',');
  async function fetchBytes(url, onProgress) {
    const res = await fetch(url); if (!res.ok) throw new Error(`não achei ${url} (${res.status})`);
    const total = +res.headers.get('content-length') || 0;
    if (!res.body || !res.body.getReader) { const b = new Uint8Array(await res.arrayBuffer()); onProgress(b.length, total || b.length); return b.buffer; }
    const rd = res.body.getReader(), parts = []; let got = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onProgress(got, total); }
    const out = new Uint8Array(got); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out.buffer;
  }
  // o servidor dos artifacts não serve .onnx nem .bin: esses binários vão como texto base64 e são decodificados aqui
  function unb64(buf) {
    const t = new TextDecoder().decode(buf).trim();
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(t).buffer;
    const bin = atob(t), out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out.buffer;
  }
  function nnCall(op, a, tr = []) {
    return new Promise((res, rej) => { const id = ++NNA.seq; NNA.wait.set(id, { res, rej }); NNA.worker.postMessage({ id, op, a }, tr);
      setTimeout(() => { if (NNA.wait.has(id)) { NNA.wait.delete(id); rej(new Error('a IA demorou demais neste aparelho')); } }, 180000); });
  }
  function loadNN() {
    if (NNA.ready) return Promise.resolve();
    if (NNA.loading) return NNA.loading;
    NNA.loading = (async () => {
      const got = { model: 0, wasm: 0 }, tot = { model: 8.2e6, wasm: 14.8e6 };
      const show = () => status(`Baixando a IA de traço (só na primeira vez): ${mb(got.model + got.wasm)} de ${mb(tot.model + tot.wasm)} MB…`);
      const [model64, wasm] = await Promise.all([
        fetchBytes(NN_FILES.model, (g, t) => { got.model = g; if (t) tot.model = t; show(); }),
        fetchBytes(NN_FILES.wasm, (g, t) => { got.wasm = g; if (t) tot.wasm = t; show(); })]);
      status('Preparando a IA…'); const model = unb64(model64);
      NNA.worker = new Worker(NN_FILES.worker, { type: 'module' });
      NNA.worker.onmessage = e => { const w = NNA.wait.get(e.data.id); if (!w) return; NNA.wait.delete(e.data.id); e.data.ok ? w.res(e.data.r) : w.rej(new Error(e.data.err)); };
      NNA.worker.onerror = ev => { for (const w of NNA.wait.values()) w.rej(new Error('o motor da IA não abriu neste navegador' + (ev && ev.message ? ': ' + ev.message : ''))); NNA.wait.clear(); };
      await nnCall('load', { model, wasm }, [model, wasm]);
      NNA.ready = true;
    })();
    NNA.loading.catch(() => { NNA.loading = null; if (NNA.worker) { NNA.worker.terminate(); NNA.worker = null; } });
    return NNA.loading;
  }
  /* rosto: acha olhos, nariz e boca (68 pontos) e devolve a área a apagar, nas coordenadas do risco */
  function hull(P) { P = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const lo = [], up = [];
    for (const p of P) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (const p of P.slice().reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); } return lo.slice(0, -1).concat(up.slice(0, -1)); }
  function faceErase(points) { // pontos 17–67: sobrancelhas, nariz, olhos e boca. O contorno do rosto (0–16) fica.
    const H = hull(points.slice(17)), cx = H.reduce((a, p) => a + p[0], 0) / H.length, cy = H.reduce((a, p) => a + p[1], 0) / H.length;
    return H.map(([x, y]) => [cx + (x - cx) * 1.12, cy + (y - cy) * 1.12]);
  }
  async function loadFace() {
    if (NNA.face) return NNA.face;
    NNA.face = (async () => {
      if (!window.faceapi) await new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = NN_FILES.face; sc.onload = res; sc.onerror = () => rej(new Error('não consegui abrir o detector de rosto')); document.head.appendChild(sc); });
      // WebGL quando houver; sem ele (aparelhos simples, alguns navegadores), processador: é mais lento, mas funciona
      const tf = faceapi.tf; let okBk = false; try { okBk = await tf.setBackend('webgl'); } catch { okBk = false; }
      if (!okBk) await tf.setBackend('cpu'); await tf.ready();
      // pesos lidos daqui (o .bin vai como base64) e entregues prontos ao detector
      const loadNet = async (net, name) => {
        const man = await (await fetch(`${NN_FILES.faceModels}/${name}-weights_manifest.json`)).json();
        const res = await fetch(`${NN_FILES.faceModels}/${name}.bin.b64.txt`); if (!res.ok) throw new Error('pesos do detector de rosto');
        net.loadFromWeightMap(faceapi.tf.io.decodeWeights(unb64(await res.arrayBuffer()), man.flatMap(g => g.weights)));
      };
      await loadNet(faceapi.nets.tinyFaceDetector, 'tiny_face_detector_model'); await loadNet(faceapi.nets.faceLandmark68Net, 'face_landmark_68_model');
      return faceapi;
    })();
    NNA.face.catch(() => { NNA.face = null; });
    return NNA.face;
  }
  async function detectFaces(zoom) {
    const fa = await loadFace(), c = document.createElement('canvas'); c.width = c.height = N;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels(S.photo.bitmap, N, 'cover', zoom)), N, N), 0, 0);
    const r = await fa.detectAllFaces(c, new fa.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: .4 })).withFaceLandmarks();
    return r.map(f => faceErase(f.landmarks.positions.map(p => [p.x, p.y])));
  }
  let iaBusy = 0;
  async function runIA(rerun) {
    if (!S.photo) return status('Escolha uma foto primeiro.', true);
    const tk = S.token, zoom = S.set.zoom, my = ++iaBusy;
    try {
      if (!S.nn || S.nn.tk !== tk || S.nn.zoom !== zoom) {
        if (rerun && !S.nn) return;
        await loadNN(); if (tk !== S.token || my !== iaBusy) return;
        status('A IA está desenhando os contornos… (alguns segundos)');
        const rgba = pixels(S.photo.bitmap, NN_SIZE, 'cover', zoom), plane = NN_SIZE * NN_SIZE, input = new Float32Array(3 * plane);
        for (let i = 0; i < plane; i++) { input[i] = rgba[i * 4]; input[plane + i] = rgba[i * 4 + 1]; input[2 * plane + i] = rgba[i * 4 + 2]; } // RGB 0–255, como no treino
        const out = await nnCall('run', { input, n: NN_SIZE }, [input.buffer]); if (tk !== S.token || my !== iaBusy) return;
        S.nn = { tk, zoom, prob: out.prob, ms: out.ms, faces: null };
      }
      let erase = [];
      if (S.set.faceless) {
        if (!S.nn.faces) { status('Procurando os rostos para apagar olhos, nariz e boca…'); try { S.nn.faces = await detectFaces(zoom); } catch (e) { S.nn.faces = []; console.warn('rosto:', e); say('Não consegui procurar os rostos neste aparelho'); } }
        if (tk !== S.token || my !== iaBusy) return; erase = S.nn.faces;
      }
      const p = { mode: 'neural', det: S.set.det, clean: S.set.clean, circle: S.set.circle };
      const r = await job('neural', { prob: S.nn.prob.slice(), n: NN_SIZE, size: N, params: p, erase }); if (tk !== S.token || my !== iaBusy) return;
      let v = S.versions.find(x => x.kind === 'ia');
      if (!v) { v = { id: 'v' + (++S.seq), kind: 'ia', label: 'IA · contorno' }; S.versions.push(v); }
      Object.assign(v, { paths: r.paths, params: p, zoom, regions: null, colors: null, fid: null, metrics: null, faces: erase.length });
      if (S.approved === v.id) S.approved = null;
      v.thumb && URL.revokeObjectURL(v.thumb); v.thumb = await thumbOf(v); S.selected = v.id;
      const fl = S.set.faceless ? (erase.length ? ` Apaguei olhos, nariz e boca de ${erase.length} rosto${erase.length > 1 ? 's' : ''}.` : ' Não achei rostos de frente para apagar: confira o desenho.') : '';
      status(`Risco da IA pronto.${fl} Ajuste Detalhe e Limpeza para simplificar (cabelo e fundo).`);
      if (!rerun) $('#rkAutoOpts').open = true;
      renderVersions(); await refresh();
    } catch (e) { if (tk === S.token) status('A IA de traço não rodou neste aparelho: ' + e.message + '. O risco automático continua disponível.', true); }
  }

  /* ---------------- desenho ---------------- */
  function lineWidthPx(size) { return (0.9 + S.set.w * 0.75) * size / 640; }
  function paintRisco(cv, v, opt = {}) {
    const x = cv.getContext('2d'), W = cv.width, m = opt.margin || 0, inner = W - 2 * m, sc = inner / N;
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, cv.height); x.save(); if (S.set.mirror) { x.translate(W, 0); x.scale(-1, 1); }
    if (v && v.kind === 'art' && !(opt.forceVector && vecOK(v))) {
      // o risco artístico aparece como foi aprovado (raster), sem refazer o traço
      const R = N / 2 - 6, side = inner * (2 * R) / N, off = m + (inner - side) / 2; x.drawImage(v.bitmap, off, off, side, side);
    } else if (v && v.paths) {
      x.translate(m, m); x.scale(sc, sc); x.lineWidth = lineWidthPx(inner) / sc; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = opt.color || '#1f2f6e';
      x.beginPath(); for (const q of v.paths) { x.moveTo(q.pts[0][0], q.pts[0][1]); for (let i = 1; i < q.pts.length; i++) x.lineTo(q.pts[i][0], q.pts[i][1]); } x.stroke();
    }
    x.restore();
    if (S.set.circle) { x.strokeStyle = opt.circleColor || '#b9a98f'; x.setLineDash([W / 90, W / 120]); x.lineWidth = Math.max(1.2, W / 500); x.beginPath(); x.arc(W / 2, m + inner / 2, inner / 2 * (1 - 12 / N), 0, 7); x.stroke(); x.setLineDash([]); }
  }
  async function thumbOf(v) { const c = document.createElement('canvas'); c.width = c.height = 160; paintRisco(c, v); return URL.createObjectURL(await new Promise(r => c.toBlob(r, 'image/png'))); }

  /* regiões e cores: sempre a partir da geometria do risco */
  async function ensureRegions(v) {
    if (v.regions) return v.regions;
    const tk = S.token; let r;
    if (v.kind === 'art' && !vecOK(v)) { const m = V.inkMask(pixels(v.bitmap, N, 'contain09', 1), N, 160); r = await job('regions', { mask: m, size: N }, [m.buffer]); }
    else r = await job('regions', { paths: v.paths, size: N, lineW: lineWidthPx(N) + 1 });
    if (tk !== S.token) return null; v.regions = r; return r;
  }
  function photoColorsPerRegion(v, reg) {
    if (!(v.kind === 'auto' || v.kind === 'ia') || v.params.mode === 'desenho') return null; // risco artístico é recomposto e desenho não tem cor: as cores da foto não servem
    const d = pixels(S.photo.bitmap, N, v.params.mode === 'desenho' ? 'contain' : 'cover', v.zoom), sum = reg.regs.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < N * N; i++) { const r = reg.R[i]; if (r < 0) continue; const s = sum[r]; s[0] += d[i * 4]; s[1] += d[i * 4 + 1]; s[2] += d[i * 4 + 2]; s[3]++; }
    return sum.map(s => s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : [255, 255, 255]);
  }
  const lab = c => V.rgb2lab(...c);
  function nearestThread(rgb) { const l = lab(rgb); let best = THREADS[0], bd = 1e9; for (const t of THREADS) { const h = t.hex, d = Math.hypot(...lab([1, 3, 5].map(i => parseInt(h.substr(i, 2), 16))).map((v, i) => v - l[i])) * (t.kit ? 0.8 : 1); if (d < bd) { bd = d; best = t; } } return best; }
  function applyPalette(v) {
    const reg = v.regions; if (!reg) return; const big = reg.regs.map((r, i) => i).filter(i => reg.regs[i].area > 60);
    v.colors = new Array(reg.regs.length).fill(null);
    const pc = photoColorsPerRegion(v, reg);
    if (S.palette === 'original' && pc) { for (const i of big) { const c = pc[i], l = lab(c)[0]; v.colors[i] = l > 88 || reg.regs[i].touchesHoop && l > 75 ? null : nearestThread(c).hex; } return; }
    const pal = PALETTES[S.palette]?.c; if (!pal) return;
    if (pc) { // mantém a lógica de claro/escuro da foto: região mais escura recebe a cor mais escura da paleta
      const pl = pal.map(h => [h, lab([1, 3, 5].map(k => parseInt(h.substr(k, 2), 16)))[0]]).sort((a, b) => a[1] - b[1]);
      const lums = big.map(i => [i, lab(pc[i])[0]]).filter(([, l]) => l <= 88).sort((a, b) => a[1] - b[1]);
      lums.forEach(([i], k) => { v.colors[i] = pl[Math.min(pl.length - 1, Math.floor(k / Math.max(1, lums.length) * pl.length))][0]; });
    }
    // sem cores de referência (desenho ou risco artístico) não pinto às cegas: a cliente toca nas áreas e escolhe
    // entre as linhas da paleta. Nomear as áreas (cabelo, blusa…) é tarefa do especialista em bordado (próxima fase).
  }
  function paintColor(v) {
    const cv = $('#rkColor'), x = cv.getContext('2d'), Sz = cv.width, reg = v && v.regions;
    const id = x.createImageData(Sz, Sz), fab = [239, 231, 218], k = N / Sz;
    const cols = v && v.colors ? v.colors.map(h => h ? [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16)) : null) : [];
    for (let y = 0; y < Sz; y++) for (let xx = 0; xx < Sz; xx++) {
      const o = (y * Sz + xx) * 4, r = reg ? reg.R[Math.floor(y * k) * N + Math.floor(xx * k)] : -1, c = r >= 0 ? cols[r] : null, w = ((xx * 7 + y * 13) % 9) / 9 * 6 - 3;
      let rgb = c ? c.map(vv => vv * (0.9 + 0.1 * Math.sin((xx + y * (r % 2 ? 1 : -1)) * 0.9)) + w) : fab.map(vv => vv + w * 0.6);
      if (r >= 0 && r === S.pick) rgb = rgb.map(vv => vv * 0.75 + 255 * 0.25);
      id.data[o] = rgb[0]; id.data[o + 1] = rgb[1]; id.data[o + 2] = rgb[2]; id.data[o + 3] = 255;
    }
    x.putImageData(id, 0, 0);
    if (v) { // contorno por cima (mesma geometria do risco)
      const t = document.createElement('canvas'); t.width = t.height = Sz; paintRisco(t, v, { color: 'rgba(70,50,45,.85)' });
      x.save(); x.globalCompositeOperation = 'multiply'; x.drawImage(t, 0, 0); x.restore();
    }
    x.save(); x.globalCompositeOperation = 'destination-in'; x.beginPath(); x.arc(Sz / 2, Sz / 2, Sz / 2 - 12, 0, 7); x.fill(); x.restore();
    x.lineWidth = 14; x.strokeStyle = '#d9b77a'; x.beginPath(); x.arc(Sz / 2, Sz / 2, Sz / 2 - 8, 0, 7); x.stroke();
    renderSwatches(v);
  }
  function renderSwatches(v) {
    const used = new Map(); if (v && v.colors) v.colors.forEach((h, i) => { if (h) used.set(h, (used.get(h) || 0) + 1); });
    const pickTxt = S.pick >= 0 ? `<p class="rk-note">Área selecionada: escolha a linha abaixo${'<button class="ghost" type="button" data-hex="" style="margin-left:6px;padding:3px 10px;font-size:12px">deixar tecido</button>'}</p>` : '';
    const palHex = PALETTES[S.palette]?.c || [], order = [...THREADS.filter(t => palHex.includes(t.hex)), ...THREADS.filter(t => !palHex.includes(t.hex))];
    const hint = v && !((v.kind === 'auto' || v.kind === 'ia') && v.params.mode !== 'desenho') && !used.size && S.pick < 0 ? '<p class="rk-note">Este risco não tem cores de referência: toque numa área da referência colorida e escolha a linha (as da paleta aparecem primeiro).</p>' : '';
    $('#rkSw').innerHTML = hint + pickTxt + (S.pick >= 0 ? `<div class="rk-chips">${order.map(t => `<button class="ghost" type="button" data-hex="${t.hex}" title="${esc(t.name)}" style="padding:4px;border-radius:50%"><i style="display:block;width:22px;height:22px;border-radius:50%;background:${t.hex}"></i></button>`).join('')}</div>` : '') +
      (hint ? '' : used.size ? [...used].map(([h, n]) => { const t = byHex(h) || { name: 'cor ' + h }; return `<div class="rk-row"><i style="background:${h}"></i><span>${esc(t.name)}<small>${n} área${n > 1 ? 's' : ''}${t.kit ? '' : ' · código aproximado'}</small></span><span></span></div>`; }).join('') : '<p class="rk-note">Nenhuma área colorida: escolha uma paleta ou toque nas áreas.</p>');
  }

  async function refresh() {
    const v = cur(); paintRisco($('#rkLine'), v);
    $('#rkLineCap').innerHTML = v ? `${esc(v.label)}${v.kind === 'auto' ? ' <span class="rk-badge warn">automático · sem IA</span>' : v.kind === 'ia' ? ' <span class="rk-badge ok">IA no aparelho</span>' : v.review ? ' <span class="rk-badge warn">em revisão</span>' : ` <span class="rk-badge ok">nota ${v.score}</span>`}${S.approved === v.id ? ' <span class="rk-badge ok">aprovado</span>' : ''}` : 'Risco';
    $('#rkSvg').disabled = !vecOK(v);
    $('#rkExportNote').textContent = v && v.kind === 'art' && !vecOK(v) ? 'Este risco sai em alta resolução (raster) no PDF e no PNG: a versão vetorial perderia detalhes.' : 'O PDF sai em tamanho real, com um quadrado de 5 cm para conferir a impressão.';
    $('#rkApprove').disabled = !v || v.review || S.approved === v.id; $('#rkUnapprove').disabled = !v || S.approved !== v.id;
    if (v) { const tk = S.token; await ensureRegions(v); if (tk !== S.token || cur() !== v) return; if (!v.colors) applyPalette(v); }
    paintColor(v); renderSteps(); renderMetrics(v); renderFeedback(v);
  }
  function renderVersions() {
    $('#rkVersionsCard').classList.toggle('hide', !S.versions.length);
    $('#rkVersions').innerHTML = S.versions.map(v => `<button type="button" class="ghost" data-id="${v.id}" aria-pressed="${v.id === S.selected}">${v.thumb ? `<img src="${v.thumb}" alt="">` : ''}${esc(v.label)}${S.approved === v.id ? ' ✓' : ''}</button>`).join('');
  }
  function renderSteps() {
    const v = cur(), done = { foto: !!S.photo, estilo: !!S.photo, nivel: !!S.photo, bastidor: !!S.photo, decor: !!S.photo, gerar: S.versions.length > 0, aprovar: !!S.approved, cores: !!S.approved, baixar: false };
    let on = Object.keys(done).find(k => !done[k]) || 'baixar'; if (v && S.approved && on === 'cores') on = 'cores';
    document.querySelectorAll('#rkSteps li').forEach(li => li.classList.toggle('on', li.dataset.s === on));
  }

  /* ---------------- exportação ---------------- */
  async function deflate(bytes) {
    if (typeof CompressionStream === 'undefined') throw new Error('Este navegador não gera PDF compactado.');
    const cs = new CompressionStream('deflate'); const out = new Blob([bytes]).stream().pipeThrough(cs); return new Uint8Array(await new Response(out).arrayBuffer());
  }
  function exportVersion() { const v = S.versions.find(x => x.id === S.approved) || cur(); if (!v) { status('Gere um risco primeiro.', true); return null; } if (v.review) { status('Este risco está em revisão e ainda não pode ser baixado como final.', true); return null; } return v; }
  async function save(blob, name) {
    const dl = APP.downloads; if (dl) { try { await dl.save({ filename: name, data: blob }); say('Arquivo enviado para salvar'); return; } catch { /* segue */ } }
    const a = document.createElement('a'), url = URL.createObjectURL(blob); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  function grayRaster(v, px) { const c = document.createElement('canvas'); c.width = c.height = px; c.getContext('2d').drawImage(v.bitmap, 0, 0, px, px); const d = c.getContext('2d').getImageData(0, 0, px, px).data, g = new Uint8Array(px * px); for (let i = 0; i < px * px; i++) g[i] = Math.round(.299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2]); return g; }
  async function doPdf() {
    const v = exportVersion(); if (!v) return; const hoop = S.set.hoop;
    try {
      const opts = { N, hoopCm: hoop, mirror: S.set.mirror, circle: S.set.circle, deflate, lineWidthPt: 0.6 + S.set.w * 0.2 };
      if (vecOK(v)) opts.vector = v.paths.map(q => Svg.polyToBezier(q.pts, q.closed));
      else { const px = Math.min(3000, Math.round(hoop / 2.54 * 300)); opts.raster = { w: px, h: px, gray: grayRaster(v, px) }; }
      const pdf = await X.buildPdf(opts); await save(new Blob([pdf], { type: 'application/pdf' }), `risco-${String(hoop).replace('.', ',')}cm${S.set.mirror ? '-espelhado' : ''}.pdf`);
    } catch (e) { status('Não consegui gerar o PDF: ' + e.message, true); }
  }
  async function doPng() {
    const v = exportVersion(); if (!v) return; const px = Math.round(S.set.hoop / 2.54 * 300), m = Math.round(px * 0.06), c = document.createElement('canvas');
    c.width = c.height = px + 2 * m; paintRisco(c, v, { margin: m, color: '#1d1d1d', circleColor: '#999' });
    const blob = await new Promise(r => c.toBlob(r, 'image/png')); const png = X.pngWithDpi(new Uint8Array(await blob.arrayBuffer()), 300);
    await save(new Blob([png], { type: 'image/png' }), `risco-${S.set.hoop}cm${S.set.mirror ? '-espelhado' : ''}.png`);
  }
  async function doSvg() {
    const v = exportVersion(); if (!v) return; if (!vecOK(v)) return status('A versão vetorial deste risco perderia detalhes. Use o PDF ou o PNG.', true);
    const svg = X.buildSvg({ N, hoopCm: S.set.hoop, subpaths: v.paths.map(q => Svg.polyToBezier(q.pts, q.closed)), mirror: S.set.mirror, circle: S.set.circle, lineWidth: lineWidthPx(N) });
    await save(new Blob([svg], { type: 'image/svg+xml' }), `risco-${S.set.hoop}cm.svg`);
  }

  /* ---------------- controles ---------------- */
  function chips(el, items, isOn, onClick) { el.innerHTML = items.map(([v, label, small]) => `<button type="button" class="ghost" data-v="${esc(v)}" aria-pressed="${isOn(v)}">${esc(label)}${small ? `<small>${esc(small)}</small>` : ''}</button>`).join(''); el.onclick = e => { const b = e.target.closest('button'); if (b) { onClick(b.dataset.v); } }; }
  function syncControls() {
    const s = S.set;
    chips($('#rkStyles'), STYLES, v => v === s.style, v => { s.style = v; const fl = FACELESS.includes(v); if (fl !== s.faceless) { s.faceless = fl; if (S.nn) runIA(true); } syncControls(); });
    $('#rkFaceless').checked = s.faceless;
    document.querySelectorAll('#rkLevel button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === s.level)); if (typeof renderMetrics === 'function' && cur()) renderMetrics(cur());
    chips($('#rkHoop'), HOOPS.map(h => [h, h + ' cm']), v => +v === s.hoop, v => { s.hoop = +v; $('#rkHoopCustom').value = ''; syncControls(); const c = cur(); if (c) renderMetrics(c); });
    $('#rkDecor').checked = s.decor;
    chips($('#rkDecorItems'), DECOR.map(d => [d, d]), v => s.decorItems.includes(v), v => { s.decorItems = s.decorItems.includes(v) ? s.decorItems.filter(x => x !== v) : [...s.decorItems, v]; s.decor = s.decor || s.decorItems.length > 0; syncControls(); });
    $('#rkDecorItems').style.opacity = s.decor ? 1 : .5;
    chips($('#rkPrefs'), PREF_OPTS, v => !!s.prefs[v], v => { s.prefs[v] = !s.prefs[v]; syncControls(); });
    document.querySelectorAll('#rkModes button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === s.mode));
    chips($('#rkPalettes'), Object.entries(PALETTES).map(([k, p]) => [k, p.name]), v => v === S.palette, v => { S.palette = v; const c = cur(); if (c) { if (v !== 'personalizada') applyPalette(c); paintColor(c); } syncControls(); });
    $('#rkArtNote').textContent = artConfigured() ? 'A Flora analisa a foto, desenha o risco e confere a qualidade (até 3 tentativas). Leva cerca de 1 a 3 minutos.' :
      'Motor artístico: ainda não conectado neste protótipo (depende do servidor e de uma conta no provedor de imagens). Para fotos, use o "Risco com IA no aparelho": funciona agora, sem custo.';
  }

  $('#rkFile').onchange = e => { loadFile(e.target.files[0]); e.target.value = ''; };
  const dz = $('#rkDrop'); ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('on'); }));
  ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('on'); }));
  dz.addEventListener('drop', e => loadFile(e.dataTransfer.files[0]));
  $('#rkLevel').onclick = e => { const b = e.target.closest('button'); if (b) { S.set.level = b.dataset.v; syncControls(); } };
  $('#rkHoopCustom').onchange = e => { const v = +e.target.value; if (v >= 8 && v <= 40) { S.set.hoop = Math.round(v * 2) / 2; syncControls(); const c = cur(); if (c) renderMetrics(c); } else if (e.target.value) status('Bastidor entre 8 e 40 cm.', true); };
  $('#rkDecor').onchange = e => { S.set.decor = e.target.checked; syncControls(); };
  $('#rkModes').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.set.mode = b.dataset.m; syncControls(); scheduleAuto(); };
  [['rkDet', 'det'], ['rkClean', 'clean']].forEach(([id, k]) => $('#' + id).oninput = e => { S.set[k] = +e.target.value; $('#' + id + 'O').textContent = e.target.value; scheduleAuto(); });
  $('#rkZoom').oninput = e => { S.set.zoom = +e.target.value / 100; $('#rkZoomO').textContent = S.set.zoom.toFixed(1).replace('.', ',') + '×'; scheduleAuto(); };
  // visualização: só redesenha, nunca refaz nem apaga versões
  $('#rkW').oninput = e => { S.set.w = +e.target.value; $('#rkWO').textContent = e.target.value; const v = cur(); if (v && (v.kind === 'auto' || v.kind === 'ia')) v.regions = v.colors = null; refresh(); };
  $('#rkMirror').onchange = e => { S.set.mirror = e.target.checked; refresh(); };
  $('#rkCircle').onchange = e => { S.set.circle = e.target.checked; const a = S.versions.find(x => x.kind === 'auto'); if (a) scheduleAuto(); else refresh(); };
  $('#rkVersions').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.selected = b.dataset.id; S.pick = -1; renderVersions(); refresh(); };
  $('#rkApprove').onclick = () => { const v = cur(); if (!v || v.review) return; S.approved = v.id; renderVersions(); refresh(); say('Risco aprovado'); if (v.kind === 'art' && v.genId && artConfigured()) api('POST', `/generations/${v.genId}/approve`).catch(() => {}); };
  $('#rkUnapprove').onclick = () => { S.approved = null; renderVersions(); refresh(); };
  $('#rkIA').onclick = () => runIA(false); $('#rkFaceless').onchange = e => { S.set.faceless = e.target.checked; if (S.nn) runIA(true); };
  $('#rkArt').onclick = runArt; $('#rkAuto').onclick = () => { if (!S.photo) return status('Escolha uma foto primeiro.', true); runAuto(false); };
  $('#rkPdf').onclick = doPdf; $('#rkPng').onclick = doPng; $('#rkSvg').onclick = doSvg;
  $('#rkColor').onclick = e => { const v = cur(); if (!v || !v.regions) return; const r = e.target.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * N), y = Math.floor((e.clientY - r.top) / r.height * N);
    S.pick = v.regions.R[Math.max(0, Math.min(N - 1, y)) * N + Math.max(0, Math.min(N - 1, x))]; paintColor(v); };
  $('#rkSw').onclick = e => { const b = e.target.closest('button[data-hex]'); const v = cur(); if (!b || !v || S.pick < 0) return; v.colors = v.colors || []; v.colors[S.pick] = b.dataset.hex || null; S.palette = 'personalizada'; syncControls(); paintColor(v); };
  $('#rkAsk').onclick = () => { const v = cur(); if (!v) return status('Gere um risco primeiro.', true); location.hash = 'tutor';
    const used = [...new Set((v.colors || []).filter(Boolean))].map(h => (byHex(h) || {}).name || h);
    $('#q').value = `Criei um risco (${STYLES.find(s => s[0] === S.set.style)[1]}, nível ${S.set.level}) para bastidor de ${S.set.hoop} cm. Por onde começo e quais pontos você indica?${used.length ? '\nLinhas escolhidas: ' + used.join(', ') : ''}`;
    if (S.photo && 'photo' in APP) { try { APP.photo = S.photo.file; const t = $('#thumb img'); if (t) { t.src = URL.createObjectURL(S.photo.file); $('#thumb').classList.remove('hide'); } } catch { /* sem tutor */ } } $('#q').focus(); };


  /* ---------------- métricas na tela ---------------- */
  const fmtN = (x, d = 0) => x.toLocaleString('pt-BR', { maximumFractionDigits: d, minimumFractionDigits: d });
  const LEVEL = { iniciante: 'Iniciante', intermediario: 'Intermediário', avancado: 'Avançado' };
  const TIPS = { aglomeracao: 'Há linhas muito próximas (menos de 3 mm): num bastidor maior ou no nível Iniciante fica mais fácil de bordar.',
    densidade: 'Tem muita linha para o tamanho do bastidor: escolha um bastidor maior ou peça um desenho mais simples.',
    fragmentos: 'Há tracinhos soltos: aumente a Limpeza ou peça "linhas contínuas" no prompt.',
    areasMinusculas: 'Há áreas pequenas demais para preencher: borde só o contorno delas.',
    continuidade: 'Os traços estão curtos e picados: peça linhas mais contínuas.' };
  let metricsSeq = 0;
  async function renderMetrics(v) {
    const card = $('#rkMetrics'); if (!v || !v.paths || !v.paths.length) { card.classList.add('hide'); return; }
    const my = ++metricsSeq, tk = S.token, key = v.id + ':' + S.set.hoop;
    if (!v.metrics || v.metrics.key !== key) { try { v.metrics = Object.assign(await job('metrics', { paths: v.paths, size: N, hoopCm: S.set.hoop }), { key }); } catch { return; } }
    if (my !== metricsSeq || tk !== S.token) return;
    const m = v.metrics; card.classList.remove('hide');
    $('#rkMetricsBody').innerHTML = [
      [m.score + '/100', 'bordabilidade'], [LEVEL[m.difficulty], 'nível sugerido'], [fmtN(m.totalLengthCm / 100, 1) + ' m', 'de contorno'],
      [fmtN(m.stitches), 'pontos (ponto atrás de 2,5 mm)'], [m.hours < 1 ? 'menos de 1 h' : '≈ ' + fmtN(m.hours, m.hours < 10 ? 1 : 0) + ' h', 'para bordar o contorno'],
      [fmtN(m.crowdingRatio * 100) + '%', 'do traço com outro a < 3 mm']].map(([b, sm]) => `<div><b>${esc(b)}</b><small>${esc(sm)}</small></div>`).join('');
    const worst = Object.entries(m.penalties).sort((a, b) => b[1] - a[1])[0];
    const lvlMismatch = { iniciante: 0, intermediario: 1, avancado: 2 }[m.difficulty] > { iniciante: 0, intermediario: 1, avancado: 2 }[S.set.level];
    $('#rkMetricsTip').textContent = (worst && worst[1] >= 5 ? TIPS[worst[0]] + ' ' : 'Desenho bem espaçado e contínuo para o bastidor escolhido. ') +
      (lvlMismatch ? `Para o seu nível (${LEVEL[S.set.level]}), este risco está um pouco acima.` : '') + ' Bordabilidade mede facilidade de execução, não beleza.';
  }

  /* ---------------- prompt para ChatGPT/Gemini (versionado) ---------------- */
  const EXT_PROMPT_VERSION = 'ext-1.0';
  const EXT_STYLE = {
    retrato_sem_rosto: 'retrato afetivo minimalista sem rosto: rostos só com o contorno, sem olhos, nariz, boca ou sobrancelhas',
    contorno_minimalista: 'contorno minimalista, só as linhas essenciais, poucos detalhes',
    retrato_botanico: 'retrato afetivo sem rosto acompanhado de flores e folhagens delicadas',
    memorias_pets: 'retrato do animal em linha: silhueta, postura, orelhas e focinho fiéis, pelos simplificados (não desenhe cada fio)',
    jardim_romantico: 'ilustração botânica romântica: pétalas delicadas, folhas simples, caules orgânicos',
    mar_e_surf: 'paisagem litorânea simplificada, poucas linhas no mar e no céu',
    bordado_aquarela: 'ilustração em linha com áreas amplas e fechadas, boas para pintar com aquarela',
    memorias_especiais: 'memória afetiva em linha: pessoas sem feições, cenário e construções com poucas linhas' };
  const EXT_LEVEL = { iniciante: 'Nível iniciante: só contornos essenciais, poucas linhas internas, no máximo 3 a 5 mechas por cabelo.',
    intermediario: 'Nível intermediário: algumas mechas e dobras principais das roupas.', avancado: 'Nível avançado: mais detalhes, ainda limpo e sem sombras.' };
  function externalPrompt() {
    const s = S.set, faceless = !['memorias_pets', 'jardim_romantico', 'mar_e_surf'].includes(s.style);
    return [
      'Transforme a foto anexada num risco de bordado livre, como uma ilustradora profissional faria (não aplique filtro de contorno).',
      `Estilo: ${EXT_STYLE[s.style]}.`,
      faceless ? 'Mantenha exatamente a mesma quantidade de pessoas, as posições, as poses e o formato dos cabelos.' : 'Mantenha a composição e as proporções da foto.',
      EXT_LEVEL[s.level] + ` O risco vai para um bastidor de ${String(s.hoop).replace('.', ',')} cm: nenhuma linha a menos de 3 mm de outra nesse tamanho.`,
      'Simplifique roupas e acessórios. Remova o fundo da foto.' + (s.prefs.removeGlasses ? ' Remova os óculos.' : '') + (s.prefs.keepAccessories ? ' Mantenha os acessórios principais, simplificados.' : '') + (s.prefs.simplifyHair ? ' Simplifique bem os cabelos.' : ''),
      'Imagem quadrada, fundo branco puro, linhas pretas finas, contínuas e de espessura uniforme, curvas suaves.',
      'Sem sombras, degradês, hachuras, texturas, áreas pretas preenchidas, texto ou marca-d\'água.',
      'Composição centralizada para caber num bastidor redondo; não desenhe o círculo.',
      s.decor && s.decorItems.length ? `Pode acrescentar, delicadamente e sem competir com o tema: ${s.decorItems.join(', ')}.` : 'Não acrescente elementos decorativos.',
    ].join('\n');
  }
  const FIXES = [['Tirar olhos e boca', 'Refaça sem olhos, nariz, boca e sobrancelhas: os rostos devem ser só o contorno.'],
    ['Menos linhas', 'Simplifique: menos linhas internas, cabelo com no máximo 4 mechas, nenhuma linha muito próxima de outra.'],
    ['Linhas contínuas', 'Refaça com linhas pretas contínuas, de espessura uniforme, sem tracejados nem traços tremidos.'],
    ['Conferir pessoas', 'Confira: o desenho precisa ter exatamente a mesma quantidade de pessoas da foto, nas mesmas posições.'],
    ['Tirar sombras', 'Remova todas as sombras, hachuras e áreas preenchidas: só linhas pretas sobre fundo branco.']];
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch { const box = $('#rkPromptBox'); box.value = t; box.classList.remove('hide'); box.focus(); box.select(); try { return document.execCommand('copy'); } catch { return false; } }
  }
  $('#rkCopyPrompt').onclick = async () => { const t = externalPrompt(); const ok = await copyText(t); S.lastExternal = { version: EXT_PROMPT_VERSION, at: Date.now() };
    $('#rkPromptBox').value = t; $('#rkPromptBox').classList.remove('hide'); status(ok ? 'Prompt copiado. Cole no ChatGPT ou no Gemini junto com a foto e depois envie aqui a imagem gerada.' : 'Selecione o texto abaixo e copie.'); };
  $('#rkFixes').innerHTML = FIXES.map(([l], i) => `<button type="button" class="ghost" data-i="${i}" title="Copia um pedido de correção">${esc(l)}</button>`).join('');
  $('#rkFixes').onclick = async e => { const b = e.target.closest('button'); if (!b) return; const t = FIXES[+b.dataset.i][1]; await copyText(t); $('#rkPromptBox').value = t; $('#rkPromptBox').classList.remove('hide'); status('Pedido de correção copiado: cole na mesma conversa do ChatGPT ou do Gemini.'); };

  /* ---------------- avaliação da cliente (dados para calibrar) ---------------- */
  const REASONS = ['muitas linhas', 'linhas coladas', 'rosto com feições', 'pessoa a mais ou a menos', 'cabelo não parece', 'traço tremido ou picado', 'fundo sobrando', 'desenho cortado'];
  let fbStore = null;
  async function store() {
    if (fbStore) return fbStore;
    try { if (window.claude && claude.use) { const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]); const id = db && user ? await user.id() : null;
      if (id) { const ref = db.doc('data/users/' + id + '/riscos-avaliacoes'); fbStore = { async load() { const sn = await ref.get(); return sn && sn.exists ? (sn.data().items || []) : []; }, async save(items) { await ref.set({ items, updatedAt: new Date().toISOString() }); }, kind: 'conta' }; return fbStore; } } } catch { /* sem banco */ }
    fbStore = { async load() { try { return JSON.parse(localStorage.getItem('jp-risco-aval') || '[]'); } catch { return []; } }, async save(items) { try { localStorage.setItem('jp-risco-aval', JSON.stringify(items)); } catch { /* sem armazenamento */ } }, kind: 'aparelho' };
    return fbStore;
  }
  function renderFeedback(v) {
    const card = $('#rkFeedback'); card.classList.toggle('hide', !v);
    if (!v) return; const fb = v.fb || {};
    $('#rkFbYes').setAttribute('aria-pressed', fb.ok === 1); $('#rkFbNo').setAttribute('aria-pressed', fb.ok === 0);
    $('#rkFbWhy').classList.toggle('hide', fb.ok !== 0);
    $('#rkFbWhy').innerHTML = REASONS.map(r => `<button type="button" class="ghost" data-r="${esc(r)}" aria-pressed="${!!(fb.why || []).includes(r)}">${esc(r)}</button>`).join('');
  }
  function record(v) {
    const m = v.metrics || {}, s = S.set, origin = v.kind === 'art' ? 'motor' : v.kind === 'ia' ? 'ia_aparelho' : (S.origin || 'automatico');
    return { id: v.id + '-' + (S.photo ? S.photo.file.size : 0), data: new Date().toISOString(), origem: origin, prompt_versao: v.kind === 'art' ? 'servidor' : v.kind === 'ia' ? NN_MODEL_ID : (S.originPrompt || ''), modo: v.params ? v.params.mode : 'desenho',
      estilo: s.style, nivel: s.level, bastidor: s.hoop, aprovado_humano: v.fb.ok, motivos: (v.fb.why || []).join('|'),
      nota_sistema: v.kind === 'art' && v.score != null ? v.score : m.score, bordabilidade: m.score, nivel_sugerido: m.difficulty, densidade_cm_cm2: m.densityCmPerCm2 && +m.densityCmPerCm2.toFixed(3),
      aglomeracao: m.crowdingRatio && +m.crowdingRatio.toFixed(3), fragmentos: m.fragmentsRatio != null ? +m.fragmentsRatio.toFixed(3) : '', areas_pequenas: m.tinyRegionsRatio != null ? +m.tinyRegionsRatio.toFixed(3) : '',
      contorno_cm: m.totalLengthCm && Math.round(m.totalLengthCm), caminhos: m.paths, fidelidade_vetor: v.fid ? +v.fid.f1.toFixed(3) : '' };
  }
  async function saveFeedback(v) {
    const st = await store(); let items = await st.load().catch(() => []); const r = record(v);
    items = items.filter(x => x.id !== r.id).concat([r]).slice(-300); await st.save(items).catch(() => {});
    $('#rkFbNote').textContent = 'Obrigada! Avaliação guardada ' + (st.kind === 'conta' ? 'na sua conta.' : 'neste aparelho.'); updateFbCount(items.length);
  }
  async function updateFbCount(n) { if (n == null) { const st = await store(); n = (await st.load().catch(() => [])).length; } $('#rkFbCount').textContent = `${n} avaliação(ões) guardada(s). O CSV abre no Excel e serve para calibrar a nota (docs/08).`; }
  $('#rkFbYes').onclick = () => { const v = cur(); if (!v) return; v.fb = { ok: 1, why: [] }; renderFeedback(v); saveFeedback(v); flora('celebrating'); };
  $('#rkFbNo').onclick = () => { const v = cur(); if (!v) return; v.fb = { ok: 0, why: (v.fb && v.fb.why) || [] }; renderFeedback(v); saveFeedback(v); };
  $('#rkFbWhy').onclick = e => { const b = e.target.closest('button'); const v = cur(); if (!b || !v || !v.fb) return; const r = b.dataset.r; v.fb.why = v.fb.why.includes(r) ? v.fb.why.filter(x => x !== r) : [...v.fb.why, r]; renderFeedback(v); saveFeedback(v); };
  $('#rkFbCsv').onclick = async () => { const st = await store(), items = await st.load().catch(() => []); if (!items.length) return status('Ainda não há avaliações.', true);
    const cols = [...new Set(items.flatMap(o => Object.keys(o)))], q = x => { const t = x == null ? '' : String(x); return /[",;\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    await save(new Blob(['﻿' + [cols.join(','), ...items.map(o => cols.map(c => q(o[c])).join(','))].join('\n')], { type: 'text/csv' }), 'avaliacoes-riscos.csv'); };
  updateFbCount();
  syncControls(); renderSteps();
})();
