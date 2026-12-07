# 3. Agentes, estilos e controle de qualidade

Os textos completos estão em `backend/supabase/functions/_shared/core/prompts.ts`, versão `PROMPT_VERSION = v3.1.0` (mudanças da v3.1 em `08-ciencia-de-dados.md`: dupla contagem, rubrica com âncoras, checagem por pessoa e variantes A/B), gravada em cada geração e tentativa.

| Agente | Modelo | Entrada | Saída | Validação |
|---|---|---|---|---|
| 01 Flora Vision | Claude | foto + estilo, nível, bastidor | JSON: categoria, nº de pessoas e animais, lista de sujeitos (posição, pose, cabelo, roupa, acessórios), elementos essenciais e removíveis, dificuldades, óculos, fundo | `validateVision`: tipos, limites e **coerência entre a contagem e a lista**. Não identifica ninguém pelo nome |
| 02 Flora Art Director | Claude | foto + análise + regras do estilo + orçamento de detalhe | JSON: composição, nível de simplificação, o que preservar e remover, decoração, enquadramento no bastidor, riscos | `validateDirection` |
| 03 Flora Image Engine | GPT Image ou FLUX | foto (1ª imagem) + até 2 referências da marca + prompt montado por código | imagem PNG quadrada | checagens determinísticas |
| 04 Flora Quality | Claude | foto + risco gerado | JSON com 10 critérios (0–10), contagem de pessoas e animais **no desenho**, erros críticos, correções | `validateQuality`: a nota final é **recalculada** pela média dos critérios × 10, e a contagem é comparada com a análise |
| 05 Flora Vector | código (navegador) | risco aprovado | caminhos vetoriais + fidelidade (F1) | SVG só com F1 ≥ 0,90 |
| 06 Embroidery Expert | — | — | — | **Fase 5** (paleta semântica, mapa de pontos, guia) |
| 07 Flora Tutora | Claude | — | — | já existe no app; integração com o risco aprovado na Fase 5 |

## 3.1 Prompt do motor de imagem

Montado por `imagePrompt()` a partir da análise e da direção, sempre com:

- papel (ilustradora de riscos do Ateliê Flora) e "reinterprete, não aplique filtro de contorno";
- papel das imagens: a 1ª é o conteúdo; as referências da marca são só estilo;
- saída: quadrada, fundo branco puro, traço preto contínuo e uniforme, centralizada para caber no bastidor, **sem desenhar o círculo** (o sistema acrescenta na exportação);
- **quantidade exata** de pessoas e animais, posição, pose e interação;
- estilos sem rosto: sem olhos, nariz, boca, sobrancelhas ou expressão;
- óculos, acessórios, preservar e remover, nível de simplificação, orçamento de detalhe pelo tamanho do bastidor;
- decoração só se autorizada (o pedido da cliente tem prioridade sobre a sugestão do diretor);
- lista de proibições (sombras, degradês, hachuras, textura, lápis, linhas tremidas ou duplicadas, áreas pretas, marca-d'água, texto, tecido, bastidor de madeira, membros inventados);
- a partir da 2ª tentativa, as **correções** da tentativa anterior.

## 3.2 Estilos (versão 1.0 de cada)

Retrato afetivo sem rosto · Contorno minimalista · Retrato botânico · Memórias de pets · Jardim romântico · Mar e surf · Bordado e aquarela · Memórias especiais. Cada estilo tem um prompt próprio, regras, critérios de qualidade, se o rosto fica vazio, referências da marca (pasta `marca/<estilo>/` no Storage) e um ajuste por nível de dificuldade. O orçamento de detalhe considera o bastidor: em 12 cm ou menos, nenhuma linha a menos de 3 mm de outra; em 20 cm ou mais, um pouco mais de detalhe.

## 3.3 Aprovação

1. **Checagens determinísticas** (`checks.ts`), antes de qualquer avaliação paga: menor lado ≥ 1024 px e quadrada, fundo branco ≥ 70%, tinta entre 0,8% e 22%, área preta sólida ≤ 3% (o que sobra depois de uma erosão), tinta na borda ≤ 0,4% (risco de corte), colorido médio ≤ 18. Se falhar, nem chama o avaliador: as falhas viram correções técnicas para a próxima tentativa.
2. **Avaliação multimodal**: 10 critérios de 0 a 10 (fidelidade, quantidade de personagens, composição, anatomia, qualidade artística, fluidez, limpeza, adequação ao nível, viabilidade manual, identidade visual). Nota = média × 10.
3. **Falhas críticas**: tudo o que o avaliador listar, mais **pessoas ou animais em número diferente da foto** (comparação feita pelo código).
4. **Aprovado** = nota ≥ 85 (`RISCO_APPROVAL_THRESHOLD`) e nenhuma falha crítica.
5. **Tentativas**: até 3 (`RISCO_MAX_ATTEMPTS`, máximo de 5). Antes de cada geração, o custo estimado é somado ao acumulado. Se passar de `RISCO_MAX_COST_USD` (padrão US$ 1,50), para.
6. **Sem aprovação**: fica `needs_review` com a melhor tentativa guardada. A cliente vê, mas não pode aprovar nem baixar como final.
7. **Erros de provedor**: 4xx (exceto 408, 409 e 429) param na hora (não repete e não gasta de novo); 429 e 5xx contam como tentativa e tentam outra vez. JSON inválido de um agente ganha uma nova chance com a mensagem do erro; se falhar de novo, a geração fica como falha técnica.

**Calibração pendente:** o limite 85 e os limites das checagens são pontos de partida. Precisam ser ajustados com riscos avaliados por bordadeiras e ilustradoras (conjunto de referência, `07-pendencias-e-riscos.md`).
