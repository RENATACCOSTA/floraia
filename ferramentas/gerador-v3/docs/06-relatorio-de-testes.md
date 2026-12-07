# 6. Relatório dos testes executados

Executados em 05/12/2026 e atualizados em 06/12/2026 (v3.1), no ambiente de desenvolvimento (Node 22.23, Deno 2.9.6, Chromium via Playwright, pypdf 6.17, poppler).

| Conjunto | Comando | Resultado |
|---|---|---|
| App · núcleo (vetorização, SVG seguro, exportação) | `cd frontend && node --test tests/*.test.cjs` | **20/20** |
| Servidor · tipos | `cd backend && npx tsc -p tsconfig.json` | sem erros |
| Servidor · função Deno | `deno check supabase/functions/risco/index.ts` e `deno lint` | sem erros |
| Servidor · motor e ciência de dados (validação, checagens, provedores, pipeline, upload, v3.1, estatística, calibração, experimentos) | `cd backend && node --test tests/*.test.ts` | **32/32** |
| App · ponta a ponta (navegador real, servidor simulado) | `python3 frontend/tests/e2e/risco.e2e.py frontend/dist/index.html` | **33/33** |

## 6.1 O que cada conjunto prova

**Núcleo do app**
- RDP não apaga mais caminhos fechados; distância medida ao segmento.
- Suavização preserva cantos. Grafo do esqueleto: cruz com 4 braços no mesmo ponto, anel fechado, poda de espinho.
- Leitor de SVG: comandos completos e relativos e arcos; **números depois de `Z` não travam** (bug da v2); recusa `NaN`, `Infinity`, argumentos faltando, `<script>`, `on…=`, `href`, `<image>`, `<!ENTITY>` e `url()`.
- PNG com 300 dpi lido por um leitor externo (PIL).
- PDF: 1 folha A4 para 15 cm, quadrado de calibração de exatamente 5 cm, **erro de escala do círculo ≤ 1 mm**, abre no pypdf. Em 25 cm sai em várias folhas. O PDF raster (escala de cinza comprimida) abre com a imagem certa.
- Medição extra, renderizando o PDF a 300 dpi: o quadrado de calibração mediu 592 px para 591 esperados (≈ 0,1 mm).
- Vetorização dos dois riscos de referência (praia e família): ≥ 60 e ≥ 120 caminhos, círculo próprio reconhecido.

**Motor (servidor), com provedores falsos de propósito**
- `extractJson` com cercas de código; análise com contagem incoerente é recusada; a nota é recalculada (o modelo dizia 99, o sistema calculou 60).
- Checagens: risco limpo passa; mancha preta, imagem colorida, desenho encostando na borda e baixa resolução reprovam.
- **Formato exato das chamadas**, conferido com a documentação: OpenAI (`/v1/images/edits`, multipart `image[]`, `output_format=png`, `background=opaque`, custo pelo `usage`), FLUX (POST, polling até `Ready`, download, recusa `polling_url` fora da BFL) e Claude (imagens antes do texto, `anthropic-version`).
- Erro 400 não é repetido (não cobra de novo); 429 e 5xx são.
- Pipeline: aprova na 1ª; **pessoa faltando reprova mesmo com nota alta** e a correção entra no prompt seguinte; sem aprovação em 3 tentativas vai para revisão; teto de custo; cancelamento; JSON inválido recuperado ou falha técnica; erro definitivo para na hora; falha determinística não gasta avaliação; etapas retomáveis com estado salvo em JSON (como entre chamadas da função).
- Upload: tipo pelos bytes, dimensões e **remoção de EXIF e de comentário** do JPEG (conferido com PIL).
- O teste do prompt **achou um erro real**: as flores pedidas pela cliente sumiam quando o diretor de arte não as repetia. Corrigido.

**Ponta a ponta** (Chromium, app montado, servidor simulado por rotas falsas)
- Desenho: risco automático com 301 caminhos, círculo próprio, aprovação, PDF (1 página, "calibração" e "100%" no texto), PNG de 1984 px a 300 dpi, SVG em cm sem script, trocar cor **não muda o desenho**, PDF de 25 cm em várias folhas.
- Sem servidor configurado: aviso claro e **nenhuma versão artística inventada**.
- Com servidor simulado: a versão artística chega com nota e fidelidade do vetor (F1 = 0,986), a foto sobe como JPEG normalizado e o pedido leva `Idempotency-Key`; **zoom, traço e espelho não apagam o risco artístico**; aprovação e PDF.
- **Troca de foto durante a geração**: chama `/cancel` e a resposta antiga não entra na foto nova.
- Risco reprovado (`needs_review`): marcado, sem botão de aprovar e com PDF recusado.
- Cancelamento pela cliente. Arquivo falso com extensão `.png` recusado pelo conteúdo.

Nos testes também apareceram e foram corrigidos: o Blob URL do worker revogado cedo demais (o worker não carregava) e a ponte com o app (`window.toast` era o elemento `#toast`, não a função).

## 6.1b Adicionados na v3.1 (ciência de dados)
- Métricas: linhas a menos de 3 mm contam como aglomeração e linhas espaçadas não; o mesmo desenho fica mais fácil num bastidor maior; comprimento e pontos batem com a conta à mão (um diâmetro de 20 cm = 20 cm e 80 pontos).
- v3.1: contagem dupla divergente faz o agente refazer; rosto com feições ou pessoa ausente vira falha crítica pelo código mesmo com nota 90; pesos mudam a nota; a variante B mantém todas as regras obrigatórias.
- Estatística: AUC, kappa, Wilson e McNemar com valores de referência, CSV com aspas e ponto e vírgula, escolha de limiar, regressão logística recuperando o critério que importa, bootstrap, relatório de calibração e experimento em modo ensaio. Os dados desses testes são **sintéticos**, só para conferir as contas.
- Ponta a ponta: prompt externo com estilo e bastidor, correção copiada, painel de métricas, bastidor maior melhorando a nota, cores desligadas em fotos, avaliação guardada com motivo e origem "externo/ext-1.0" e CSV com `aprovado_humano` e `nota_sistema`.

## 6.2 O que NÃO foi testado (depende de infraestrutura externa)

- Nenhuma chamada real à OpenAI, à BFL ou ao Claude. Não há chaves aqui, e o pedido foi não simular resultados de IA. A **qualidade artística real** dos riscos gerados ainda é desconhecida.
- A função não rodou no Supabase (banco, Storage, RLS, limites de tempo e CPU, encadeamento das etapas).
- Os testes de imagem ainda não usaram a foto original e o risco esperado da família: as duas imagens de referência não vieram anexadas. Os casos de pessoas com óculos, baixa iluminação, pets, paisagens, fotos verticais e horizontais dependem do motor real e do conjunto de referência.
- Metas da seção 22 (90% de aprovação humana, P95 ≤ 90 s, satisfação ≥ 4,5 etc.) **não foram medidas**.
