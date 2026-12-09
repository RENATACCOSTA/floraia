# Revisão para publicação + plano comercial v1 (09/12/2026)

- `bloco-ofertas.html`: bloco que substitui os antigos planos mensais (Broto, Flor, Jardim) no `app/index.html`.
  A configuração comercial (preços, o que é grátis, dados do responsável) fica no objeto `CFG` do `<script id="planos-cfg">`.
- `patch.py entrada.html saida.html`: reaplica todas as mudanças sobre uma versão nova do index.html do artefato
  (falha se algum trecho não existir exatamente uma vez). Útil se outra pessoa publicar no artefato ao mesmo tempo.
- `fluxos.js`: 26 verificações no navegador (Playwright) do grátis x pago, lista de espera, termos, prompt fechado e modo site simulado.
  `APP_DIR=../../app node fluxos.js`
- `e2e_site.js`: ponta a ponta com o servidor real (venda → cadastro grátis → app → compra do Essencial no modo teste),
  em celular e computador. Suba o servidor em http://localhost:3999 com `APP_DIR` apontando para `app/`.
