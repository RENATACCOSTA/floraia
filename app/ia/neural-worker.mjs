// Jardim de Pontos · IA de traço no aparelho (ONNX). Guarda um modelo por motor:
//   contorno = Informative Drawings, estilo contorno (quantizado);  teed = TEED, traço fino com detalhes.
// Recebe o modelo e o runtime já baixados (a página mostra o progresso) e devolve o mapa de linhas.
import * as ort from './ort.wasm.bundle.min.mjs';

const sessions = new Map();
self.onmessage = async e => {
  const { id, op, a } = e.data;
  try {
    const key = (a && a.key) || 'contorno';
    if (op === 'load') {
      if (!sessions.has(key)) {
        ort.env.wasm.numThreads = 1;                    // a página não é cross-origin isolated: sem threads
        if (a.wasm) ort.env.wasm.wasmBinary = a.wasm;   // já baixado pela página (só na primeira vez)
        sessions.set(key, await ort.InferenceSession.create(new Uint8Array(a.model), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }));
      }
      const s = sessions.get(key);
      self.postMessage({ id, ok: true, r: { input: s.inputNames[0], output: s.outputNames[0] } });
    } else if (op === 'run') {
      const s = sessions.get(key); if (!s) throw new Error('modelo não carregado');
      const t = performance.now();
      const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', a.input, [1, 3, a.n, a.n]) });
      const prob = new Float32Array(out[s.outputNames[0]].data);
      self.postMessage({ id, ok: true, r: { prob, ms: Math.round(performance.now() - t) } }, [prob.buffer]);
    }
  } catch (err) { self.postMessage({ id, ok: false, err: String(err && err.message || err) }); }
};
