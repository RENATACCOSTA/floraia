// Jardim de Pontos · IA de traço no aparelho (Informative Drawings, estilo contorno, ONNX quantizado)
// Recebe o modelo e o runtime já baixados (a página mostra o progresso) e devolve o mapa de linhas 512x512.
import * as ort from './ort.wasm.bundle.min.mjs';

let session = null;
self.onmessage = async e => {
  const { id, op, a } = e.data;
  try {
    if (op === 'load') {
      if (!session) {
        ort.env.wasm.numThreads = 1;           // a página não é cross-origin isolated: sem threads
        ort.env.wasm.wasmBinary = a.wasm;      // já baixado pela página
        session = await ort.InferenceSession.create(new Uint8Array(a.model), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      }
      self.postMessage({ id, ok: true, r: { input: session.inputNames[0], output: session.outputNames[0] } });
    } else if (op === 'run') {
      if (!session) throw new Error('modelo não carregado');
      const t = performance.now();
      const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', a.input, [1, 3, a.n, a.n]) });
      const prob = new Float32Array(out[session.outputNames[0]].data);
      self.postMessage({ id, ok: true, r: { prob, ms: Math.round(performance.now() - t) } }, [prob.buffer]);
    }
  } catch (err) { self.postMessage({ id, ok: false, err: String(err && err.message || err) }); }
};
