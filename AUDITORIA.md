# Auditoria técnica do FloraIA (Ateliê Flora / Jardim de Pontos)

Data: 10/12/2026. Base auditada: este repositório (branch `v1-comercial`), conferido arquivo por arquivo com o artefato publicado no Claude (468 arquivos, versão de 10/12, 17h50).

## 1. O que foi auditado e o que estava faltando

| Parte | Onde | Situação encontrada |
|---|---|---|
| App (página única, 540 KB, 40 scripts) | `app/index.html` | Igual ao artefato. |
| Biblioteca, moldes, imagens, vídeos, modelos de IA | `app/riscos`, `app/videos`, `app/ia`, `app/materiais` | **16 arquivos só existiam no artefato** (PDFs do Ateliê Flora, PDF do Regador, risco das pétalas, Trio de tulipas, modelo de traço fino). Copiados para o repositório. Agora o repositório e o artefato têm os mesmos arquivos. |
| Edições da dona no Claude (botão Editar app) | banco do artefato: `conteudo/biblioteca`, `conteudo/textos` | Ficavam só no Claude. Exportados para `plataforma/seed/` (2 documentos e as 5 imagens enviadas). |
| Servidor de venda | `plataforma/` | Já existia (Stripe, login por link, acesso, dados das alunas), mas não atendia recursos que o app ganhou depois: conteúdo editável, envio de imagens, plano do site, lista de espera e prazo de 12 meses. |
| Gerador de risco por foto | `app/` (parte no navegador) e `ferramentas/gerador-v3/` (servidor) | Código preservado. 32 testes do servidor do gerador passam. Não há contas configuradas. |

Nada mais precisa ser enviado para rodar fora do Claude. O que falta são **contas e chaves externas** (seção 7).

## 2. Mapa de recursos: onde cada coisa roda

Legenda: **Fora** = funciona fora do Claude, no site. **Claude** = depende do ambiente do artefato. **Ponte** = no site, a ponte `plataforma/public/claude-shim.js` faz o papel do Claude.

| Recurso | Fora do Claude | Depende do Artifact | Como roda no site |
|---|---|---|---|
| Biblioteca de riscos, filtros, fichas, favoritos | Sim | Não | Arquivos estáticos + `riscos/biblioteca.json` |
| Simulador de cores (Laboratório) | Sim | Não | Canvas e SVG no navegador |
| Molde A4 dos riscos | Sim | Não | PDFs estáticos, servidos só a quem tem acesso |
| PDF do Laboratório (passo a passo de cores) | Sim | Não | Gerado no navegador |
| Trilha, aulas dos 3 kits, pontos passo a passo, vídeo-aulas | Sim | Não | Estáticos; vídeos com Range |
| Meu Ateliê, Minhas meadas, progresso | Sim | `db` | Ponte → `/api/dados` (só a própria aluna) |
| Editar app (biblioteca, textos, fotos, riscos novos) | Sim | `db` compartilhado e `assets` | Ponte → `/api/conteudo` e `/api/assets` (só `ADMIN_EMAILS` grava) |
| Quem é a dona | Sim | `user.isOwner` | `ADMIN_EMAILS` |
| Plano e paywall do app | Sim | `user` | Modo site do app (`window.FLORA_PLATAFORMA`) → `/api/eu` |
| Compra | Só no site | — | Stripe Checkout + webhook |
| Lista de espera (kit, presente, gerador) | Sim | `db` | `/api/lista` |
| Download de arquivos | Sim | `downloads` | Download comum do navegador |
| Voz da Flora | Parcial | `tts` (voz do Claude) | Voz do próprio navegador, quando existe (qualidade varia por aparelho) |
| **Flora, a tutora com IA** (texto e foto do bordado) | **Não** | `sample` | Desligada; o app mostra o aviso. Precisa de rota no servidor com chave da Anthropic e limite por aluna |
| **Gerador de risco por foto** | **Em teste** | `sample` (parte de IA) | Desligado no site; a rota abre a lista de espera |
| Comentários no artefato | Não | Claude | Não existe no site (não é necessário para a venda) |

## 3. Dados simulados ou provisórios

| Item | Onde | Situação |
|---|---|---|
| Imagens "Como pode ficar" | biblioteca | Simulações digitais, rotuladas na tela ("Simulação digital · não é foto"). |
| Acesso completo no Claude | `CFG.pilotoNoClaude` | No Claude, todas as pessoas do piloto têm acesso completo. No site, o plano vem do servidor. |
| Simular plano (dona) | painel de planos | Só para a dona testar como a aluna vê. |
| Checkout de teste | `CHECKOUT_PROVIDER=teste` | Página amarela que simula o Stripe. Recusado em produção. |
| Link de login na tela | `DEV_MOSTRAR_LINKS` | Só em desenvolvimento. Nunca em produção. |
| Preços e ofertas | `CFG.ofertas`, `precosAprovados:false` | R$ 97 e "12 meses" estão no app, mas não foram aprovados. O valor cobrado é sempre o do preço no Stripe. |
| Dados da empresa nos Termos | `CFG.empresa` | Razão social, CNPJ, e-mail e endereço estão vazios. |
| Kit e Kit Presente | ofertas | Pré-venda, só lista de espera. Ativação por código responde que abre com o lote 1. |

## 4. O que persiste depois de recarregar

| Dado | No Claude | No site |
|---|---|---|
| Progresso, meadas, favoritos, projetos do Laboratório, aulas dos kits | Aparelho (localStorage) e conta (banco do artefato) | Aparelho e servidor (SQLite, tabela `dados_usuario`). Testado: limpar o aparelho e recarregar traz as meadas de volta. |
| Edições da dona | Banco do artefato | SQLite (`conteudo`) e disco (`assets`) |
| Compras, acessos e prazo, eventos de pagamento | — | SQLite |
| Conversa com a Flora | Só no aparelho | Não se aplica (Flora com IA desligada) |
| Rascunho de um risco novo no Editar app | Não persiste (some ao recarregar antes de publicar) | Igual |

Em produção, tudo o que está no SQLite e em `assets` fica no disco `/data`. **Esse disco precisa de backup** (veja `plataforma/README.md`).

## 5. O que foi corrigido nesta etapa

1. **Repositório completo:** 16 arquivos que só existiam no artefato foram copiados. O app roda inteiro a partir do Git.
2. **Moldes A4 com escala verificável:** o teste antigo conferia só 19 PDFs. Agora confere os 30 moldes visíveis e os das aulas, medindo dentro do PDF o círculo do bastidor (143,7 a 145,6 mm) e a régua de 5 cm. Sete moldes reprovaram:
   - 5 do Ateliê Flora (círculo de 139 a 140 mm, desenhado só na imagem) e o do Kit 03 (138 mm, sem régua) foram refeitos em vetor com círculo de 145 mm e régua.
   - O do Kit 02 (Regador) é um mostruário com os nomes dos pontos e uma folha-guia. Ficou como exceção documentada no teste, com o título atualizado.
   - O PDF gerado pelo Editar app saía com 172,8 mm e sem círculo vetorial. Agora sai com 145 mm (medido: 144,8 mm).
3. **Ponte completa:** conteúdo editável, envio de imagens (com tipo e assinatura conferidos), plano do site, lista de espera e ativação.
4. **Conta da dona:** e-mails de `ADMIN_EMAILS` entram sem compra e veem o Editar app.
5. **Prazo de 12 meses:** cada compra libera `ACESSO_DIAS` dias (padrão 365); acesso vencido fecha o app; nova compra renova.
6. **Edições do Claude levadas para o site:** pasta `seed/`, carregada uma vez, sem sobrescrever edições posteriores.

## 6. Gerador de risco por foto (recurso em teste)

**Estado:** o código está preservado em duas partes. No site, a rota do gerador abre a lista de espera (`PLANO.criarRisco()` é falso), então nenhuma aluna usa sem validação.

| Parte | Onde | O que faz | Custo |
|---|---|---|---|
| v2 no navegador | `app/index.html` (Criar meu risco) e `app/ia/` (modelos ONNX de contorno e traço fino) | Limpa e vetoriza desenhos e riscos fotografados | Zero (roda no aparelho) |
| v3 no servidor | `ferramentas/gerador-v3/` (Supabase Edge Function) | Foto → análise (Claude) → direção de arte (Claude) → imagem (GPT Image ou FLUX) → avaliação de qualidade, até 3 tentativas | Estimado em US$ 0,27 a 0,38 por risco aprovado (`docs/05-custos.md`), **ainda não medido** |

**O que falta para validar:**

- **Qualidade:** montar o conjunto de referência (100 fotos autorizadas por categoria, plano em `docs/07-pendencias-e-riscos.md`), gerar com o motor e com a v2, e calibrar o limite de aprovação com avaliação humana. Sem isso, não há como afirmar a taxa de riscos bons.
- **Custo por geração:** contas na OpenAI (ou BFL) e na Anthropic, primeira execução real para confirmar o formato de `usage` e o custo por imagem, e definir `RISCO_MAX_COST_USD`.
- **Tratamento das imagens enviadas:** a v3 já limita tamanho (15 MB, 40 MP), confere o tipo pelos primeiros bytes, remove o EXIF e guarda as fotos em armazenamento privado por 30 dias. Faltam o termo de consentimento, a política de privacidade com essas regras (LGPD), a exclusão a pedido pela interface e a regra para fotos de crianças.
- **Integração com o site:** hoje a v3 usa login do Supabase. Para entrar no site, a rota precisa aceitar a sessão da plataforma (ou o servidor da plataforma chamar a função), e o custo precisa de limite por aluna ou créditos.

## 7. O que depende de você (contas e decisões)

| Item | Para quê | Bloqueia |
|---|---|---|
| Conta Stripe, produto e preço (`price_...`), chaves de teste e de produção | Cobrar e liberar o acesso | Venda real |
| Conta Resend e domínio de envio verificado | Mandar o link de acesso | Venda real |
| Domínio próprio e conta de hospedagem (Render ou similar) com disco persistente | Publicar | Venda real |
| Aprovar preço, prazo de 12 meses e ofertas; preencher `CFG.empresa` (razão social, CNPJ, e-mail, endereço) | Termos, Privacidade e página de compra | Venda real |
| Chave da Anthropic e limite de uso por aluna | Ligar a Flora com IA | Só a Flora |
| Contas de IA de imagem e o conjunto de fotos de referência | Validar o gerador por foto | Só o gerador |

## 8. Testes executados nesta etapa

| Teste | Resultado |
|---|---|
| `npm test` (servidor) | 17 de 17 passam |
| `python3 testes/moldes_a4.py ../app` | 30 moldes, 0 falhas (círculo 144,7 mm; régua 50,00 mm; Regador como exceção documentada) |
| `python3 testes/e2e_fluxo.py` (celular e computador) | Tudo certo: dona edita e publica risco (PDF 144,8 mm); aluna compra, entra, vê a edição, baixa o molde (144,7 mm, régua 50,00 mm), pinta no Laboratório e exporta (régua 5,0 cm), meadas voltam do servidor; nenhum erro de script |
| Subida em modo produção com variáveis falsas | Recusa configuração incompleta com a lista do que falta; com tudo preenchido, sobe, carrega a semente, fecha o app sem login, recusa webhook sem assinatura e não expõe o evento de teste |
| Gerador v3 (`ferramentas/gerador-v3/backend`, `npm test`) | 32 de 32 passam (sem chamar provedores) |
| Construção da imagem Docker | **Não executada:** o ambiente desta sessão não tem o serviço do Docker. Faça no seu computador ou no Render (parte 3 do roteiro). |
