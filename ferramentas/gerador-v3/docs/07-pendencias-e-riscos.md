# 7. Pendências e riscos técnicos

## 7.1 Para ligar o motor (bloqueiam o uso real)

1. **Contas e chaves**: Supabase, OpenAI (ou BFL) e Claude. É uma decisão de custo sua. Estimativa em `05-custos.md`.
2. **Imagens de referência**: a foto original e o risco esperado da família, para o primeiro caso de calibração e para servir de referência de estilo em `marca/retrato_sem_rosto/`.
3. **Primeira execução real**: conferir o formato de `usage` e o custo por imagem do `gpt-image-2.6-sunburst`; tempo e CPU de cada etapa na função; e se `image[]` multipart é aceito por esse modelo (está nos exemplos oficiais, mas não foi testado aqui).
4. **Site próprio com login**: o artefato do Claude é protótipo e não tem login. O produto deve rodar num domínio seu, usando `dist/index.html` e a ponte `window.JP_RISCO_API`.

## 7.2 Riscos técnicos

| Risco | Probabilidade | Mitigação |
|---|---|---|
| O modelo de imagem errar o número de pessoas ou inventar mãos | média | Contagem comparada pelo código, falha crítica, até 3 tentativas com correções e revisão humana |
| Rosto com feições mesmo pedindo "sem rosto" | média | Critério crítico no avaliador e instrução explícita. Se persistir: edição localizada com máscara (`mask` existe no endpoint de edição) |
| Avaliador generoso demais (aprova risco ruim) | média | Nota recalculada pelos critérios, contagem pelo código, checagens determinísticas e **calibração com avaliação humana** |
| Passar de 2 s de CPU na função ao decodificar o PNG | baixa a média | Medir; se precisar, reduzir a imagem antes das checagens ou movê-las para o navegador |
| Mudança de preço ou de modelo do provedor | alta ao longo do tempo | Camada de provedores, preços configuráveis e custo real registrado por tentativa |
| Política de conteúdo do provedor recusar fotos com crianças ou similares | média | Erro tratado como definitivo, sem repetir; mensagem clara para a cliente; revisar os termos de cada provedor |
| Retenção e LGPD | — | Fotos privadas, URL de 10 min, exclusão sob pedido, retenção de 30 dias, EXIF removido. Falta: termo de consentimento e política de privacidade (texto jurídico) |

## 7.3 Próximas fases (fora desta rodada, como combinado)

- **Fase 5 · inteligência de bordado**: o agente Embroidery Expert nomeia as áreas do risco aprovado (cabelo da pessoa 1, blusa, pétalas…) e define ponto, meada, fios, ordem e dificuldade; mapa de pontos; guia em PDF com QR code para as aulas; a Flora acompanha o bordado pela foto. Hoje as cores já respeitam a geometria, mas sem nomes semânticos.
- **Fase 6 · produto comercial**: créditos e cobrança (com estorno automático em falha técnica), painel de revisão humana para `needs_review`, observabilidade, limites por plano, consentimento.
- **Fase 7 · validação**: conjunto de referência com 100 fotos autorizadas (25 retratos, 15 casais, 20 pets, 15 flores, 15 paisagens, 10 casas), comparando o automático, o modelo com foto, com foto mais referência e com análise mais avaliação; avaliação humana e calibração do limite de aprovação.

## 7.4 Pontos do prompt que ajustei ou recusei, e por quê

- **"Não utilize K-means como principal mecanismo"**: atendido para fotos (agora é o motor generativo). O k-means continua só no **risco automático**, identificado na tela como "automático · sem IA". O motivo: ele funciona sem servidor e é ótimo para desenhos.
- **Estrutura de pastas** (`agents/`, `providers/`…): consolidada em `_shared/core/`, um arquivo por responsabilidade, por compatibilidade com as Edge Functions.
- **"Flora, redesenhe o risco"** (coordenadas SVG escritas por modelo de linguagem): **removido**, como o próprio prompt recomenda.
- **Simulação realista do bordado (seção 15)** e **guia personalizado**: Fase 5. A prévia atual está identificada como "simulação ilustrativa".
