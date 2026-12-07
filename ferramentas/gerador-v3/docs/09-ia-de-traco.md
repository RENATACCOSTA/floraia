# 09 · IA de traço no aparelho (v3.2)

## Avaliação das três fontes indicadas

| Fonte | Licença | Pesos | Roda no celular? | Decisão |
|---|---|---|---|---|
| Informative Drawings (Chan, Durand, Isola · CVPR 2022) / image-to-line-art-js | MIT (código e pesos) | ONNX público, 17,9 MB (8 bits: 6,1 MB) | Sim, ONNX Runtime Web | **Integrada** |
| ArtLine (vijishmadhavan) | Código MIT | Pickle do fastai 1.0.61 (formato que executa código ao abrir); treinado com APDrawing, cujos termos de uso não confirmei | Não: precisa de servidor com PyTorch antigo | Fora |
| PhotoSketch (mtli · WACV 2019) | BSD-3 | Google Drive, PyTorch 0.4 | Não | Fora: o próprio Informative Drawings já é a evolução (estilo "contour" treinado no mesmo conjunto de contornos) |

## Como funciona

1. Recorte quadrado da foto (o mesmo do risco automático, com o Zoom) em 512×512.
2. Rede "contour style" no navegador (Web Worker, ONNX Runtime Web 1.31.1, wasm, 1 thread): cerca de 5 s.
3. Pós-processamento (`neuralMask` em `src/vector.js`):
   - limiar com histerese;
   - manchas cheias viram só contorno;
   - hachura medida pela densidade do esqueleto (Limpeza);
   - áreas apagadas;
   - tracinhos removidos.
4. Modo "sem rosto": o face-api (MIT) acha 68 pontos do rosto. A envoltória dos pontos 17–67 (sobrancelhas, olhos, nariz e boca), ampliada 12%, é apagada. O contorno do rosto (pontos 0–16) e o cabelo ficam. Usa WebGL quando há; senão, o processador.
5. O mesmo vetorizador v3 gera os caminhos: métricas, PDF, SVG e cores funcionam igual.

## Arquivos (`frontend/ia/`)

- O servidor de artifacts não serve `.onnx` nem `.bin`, então o modelo e os pesos do detector vão em base64 (`*.b64.txt`) e são decodificados no aparelho.
- Download na primeira vez: cerca de 23 MB (modelo de 8,2 MB em base64 e motor wasm de 14,8 MB). Depois disso, só o cache do navegador.
- Licenças e créditos estão em `ia/LEIA-ME.txt`.

## Testes

- `tests/core.test.cjs`: 5 casos novos.
  - Círculo vira 1 caminho.
  - Mancha vira borda.
  - Sobrancelha grossa não some.
  - Hachura some com Limpeza alta.
  - Área do rosto fica vazia.
- `tests/e2e/ia.e2e.py`: modelo real no Chromium, com política de segurança restrita. 16 verificações.
- Também conferido no visualizador real de artifacts: o modelo rodou em 6 s e o rosto foi apagado.

## Limites conhecidos

- Rosto de perfil, coberto (máscara) ou pequeno demais não é detectado. O app avisa.
- Cabelo volumoso ainda sai com muitas linhas: suba a Limpeza.
- A rede trabalha em 512 px. Detalhes muito finos de uma foto de grupo se perdem.
- Tempo em celular real ainda não medido (no teste: cerca de 5 s num processador de servidor, com 1 thread).
