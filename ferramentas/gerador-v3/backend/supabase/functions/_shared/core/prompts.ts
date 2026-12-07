// Prompts versionados dos agentes. Mudou o texto? Suba a versão: ela é gravada em cada geração.
import type { ArtDirection, Difficulty, GenerationInput, VisionAnalysis } from './types.ts';
import { STYLES, detailBudget } from './styles.ts';

export const PROMPT_VERSION = 'v3.1.0';
/* Mudanças da v3.1 (ver docs/08):
 * - Vision conta duas vezes (cabeças e depois corpos); se as contagens divergirem, a resposta é recusada e o agente refaz.
 * - Quality ganha rubrica com âncoras (0, 5, 8, 10) e uma checagem por pessoa/animal; o CÓDIGO transforma a checagem
 *   em falhas críticas (pessoa ausente, rosto com feições no estilo sem rosto), em vez de confiar no julgamento livre.
 * - Prompt do motor de imagem tem duas variantes (A detalhada, B compacta) para teste A/B no conjunto de referência. */

/* ---------- AGENTE 01 · FLORA VISION ---------- */
export const VISION_SYSTEM = `Você é a Flora Vision, especialista em compreensão visual do Ateliê Flora (Jardim de Pontos).
Analise a fotografia para transformá-la num risco de bordado livre. Não identifique pessoas pelo nome nem tente adivinhar quem são.
Conte com cuidado: o número de pessoas e de animais é usado para reprovar riscos errados.
Responda SOMENTE com JSON válido, sem texto antes ou depois.`;
export function visionPrompt(input: GenerationInput): string {
  return `Fotografia da cliente em anexo. Estilo escolhido: ${STYLES[input.styleId].name}. Nível: ${input.difficulty}. Bastidor: ${input.hoopCm} cm.
Devolva este JSON:
{"category":"retrato|casal|familia|pet|flores|paisagem|construcao|objeto|outro",
 "people_count":0,"animals_count":0,
 "subjects":[{"id":"p1","kind":"pessoa|animal|objeto|planta","position":"posição relativa na foto","pose":"postura","hair":"comprimento, volume, estilo","clothing":"roupa principal","accessories":["..."],"notable":["traço visual relevante para reconhecer"]}],
 "composition":"como os elementos se organizam","essential_elements":["..."],"removable_elements":["..."],
 "difficulties":["o que pode dar errado na transformação"],"simplification_strategy":["..."],"has_glasses":false,"background":"descrição curta do fundo",
 "count_check":{"heads":0,"bodies":0,"confidence":"alta|media|baixa"}}
Antes de responder, conte as pessoas duas vezes: primeiro pelas cabeças, depois pelos corpos. Preencha count_check com as duas contagens.
Se uma pessoa estiver cortada ou de costas, conte mesmo assim e explique em difficulties.`;
}

/* ---------- AGENTE 02 · FLORA ART DIRECTOR ---------- */
export const DIRECTOR_SYSTEM = `Você é a Flora Art Director, diretora de arte do Jardim de Pontos: estética delicada, romântica, minimalista e sofisticada.
A fotografia é a referência de conteúdo; as referências da marca definem só o estilo. Responda SOMENTE com JSON válido.`;
export function directorPrompt(input: GenerationInput, a: VisionAnalysis): string {
  const st = STYLES[input.styleId];
  return `Análise visual: ${JSON.stringify(a)}
Estilo: ${st.name} — ${st.prompt}. Regras do estilo: ${st.rules.join(' ')}
${st.difficulty[input.difficulty]} ${detailBudget(input.difficulty, input.hoopCm)}
Elementos decorativos ${input.decorations.allowed ? `autorizados: ${input.decorations.items.join(', ') || 'à sua escolha, discretos'}` : 'NÃO autorizados'}.
Preferências da cliente: ${JSON.stringify(input.preferences)}.
Defina a direção artística em JSON:
{"composition":"...","simplification_level":"alta|media|baixa","preserve":["..."],"remove":["..."],"decorations":["..."],
 "framing":"como a composição cabe num bastidor redondo, sem desenhar o círculo","detail_budget":"...","style_notes":"...","risks":["..."]}`;
}

/* ---------- AGENTE 03 · FLORA IMAGE ENGINE (prompt do modelo de imagem) ---------- */
// Montado de forma determinística a partir da análise e da direção: o modelo de linguagem não escreve o prompt final sozinho.
export type PromptVariant = 'A' | 'B';
export function imagePrompt(input: GenerationInput, a: VisionAnalysis, d: ArtDirection, corrections: string[] = [], variant: PromptVariant = 'A'): string {
  return variant === 'B' ? imagePromptB(input, a, d, corrections) : imagePromptA(input, a, d, corrections);
}
/* Variante A: detalhada (padrão) */
function imagePromptA(input: GenerationInput, a: VisionAnalysis, d: ArtDirection, corrections: string[]): string {
  const st = STYLES[input.styleId];
  const people = a.people_count, animals = a.animals_count;
  const subjects = a.subjects.map(s => `${s.id} (${s.kind}, ${s.position}; pose: ${s.pose}${s.hair ? '; hair: ' + s.hair : ''}${s.clothing ? '; clothing: ' + s.clothing : ''}${s.accessories?.length ? '; accessories: ' + s.accessories.join(', ') : ''})`).join('; ');
  const faceless = st.faceless && people > 0;
  // o que a cliente pediu tem prioridade; a direção de arte só refina
  const decor = !input.decorations.allowed ? [] : (input.decorations.items.length ? input.decorations.items : d.decorations);
  const lines = [
    'You are a professional illustrator of hand-embroidery patterns (free embroidery "risco") for the brand Ateliê Flora — Jardim de Pontos.',
    'Redraw the FIRST input image (the customer photo) as an original line illustration. Do not apply an edge filter: interpret it like a human artist would.',
    input.brandRefs.length ? `The other ${input.brandRefs.length} input image(s) are brand style references: copy only their line language (stroke weight, simplicity, elegance), never their content.` : '',
    `Style: ${st.prompt}`,
    `Output: square image, pure white background, black smooth continuous lines of uniform weight, organic curves, balanced composition with generous negative space, centered so it fits inside a round embroidery hoop (do NOT draw the hoop circle).`,
    `Keep exactly ${people} ${people === 1 ? 'person' : 'people'}${animals ? ` and ${animals} animal(s)` : ''}. Subjects: ${subjects || 'see photo'}. Keep their relative positions, poses, interaction and overall proportions.`,
    faceless ? 'Faces are empty outlines: no eyes, no nose, no mouth, no eyebrows, no facial expression. Recognition comes from composition, silhouettes, hair, clothing and accessories.' : '',
    input.preferences.removeGlasses || (faceless && a.has_glasses && input.preferences.removeGlasses !== false) ? 'Remove glasses.' : '',
    input.preferences.keepAccessories ? 'Keep the main accessories (simplified).' : 'Simplify accessories.',
    `Preserve: ${d.preserve.join('; ')}. Remove: ${[...d.remove, 'photographic background'].join('; ')}.`,
    `Simplification: ${d.simplification_level}. ${d.detail_budget}. ${STYLES[input.styleId].difficulty[input.difficulty]}`,
    decor.length ? `Decorative botanical elements allowed (delicate, not competing with the subject): ${decor.join(', ')}.` : 'No decorative elements.',
    `Framing: ${d.framing}. ${d.style_notes}`,
    'Forbidden: shading, gradients, hatching, photographic texture, pencil effect, shaky lines, duplicated lines, visual noise, micro-details, large solid black areas, watermarks, any text, fabric texture, wooden hoop or frame, invented limbs or anatomy.',
    corrections.length ? `Fix these problems from the previous attempt: ${corrections.join(' | ')}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

/* Variante B: compacta, conteúdo primeiro, mesmas regras obrigatórias (para teste A/B) */
function imagePromptB(input: GenerationInput, a: VisionAnalysis, d: ArtDirection, corrections: string[]): string {
  const st = STYLES[input.styleId], faceless = st.faceless && a.people_count > 0;
  const decor = !input.decorations.allowed ? [] : (input.decorations.items.length ? input.decorations.items : d.decorations);
  return [
    `Redraw the first image as a hand-embroidery line pattern. Exactly ${a.people_count} people${a.animals_count ? ` and ${a.animals_count} animals` : ''}, same positions and poses.`,
    faceless ? 'Empty faces (no eyes, nose, mouth, brows).' : '',
    `Style: ${st.prompt} Keep: ${d.preserve.join(', ')}. Drop: ${[...d.remove, 'background'].join(', ')}.`,
    `${STYLES[input.styleId].difficulty[input.difficulty]} ${detailBudget(input.difficulty, input.hoopCm)}`,
    decor.length ? `Small delicate ${decor.join(', ')}.` : 'No decorations.',
    'Square, pure white background, thin uniform black continuous lines, centered for a round hoop, no circle, no shading, no hatching, no fills, no text.',
    input.preferences.removeGlasses ? 'No glasses.' : '',
    corrections.length ? `Fix: ${corrections.join(' | ')}` : '',
  ].filter(Boolean).join('\n');
}

/* ---------- AGENTE 04 · FLORA QUALITY ---------- */
export const QUALITY_SYSTEM = `Você é a Flora Quality, avaliadora artística e técnica de riscos de bordado do Jardim de Pontos.
Compare a FOTOGRAFIA (primeira imagem) com o RISCO GERADO (segunda imagem). Seja rigorosa: um risco ruim não pode chegar à cliente.
Conte pessoas e animais no risco. Responda SOMENTE com JSON válido.`;
export const RUBRIC = `Rubrica (use as âncoras; notas intermediárias são permitidas):
- fidelidade: 0 não lembra a foto · 5 lembra, mas perdeu traços que identificam · 8 reconhecível por quem conhece · 10 inconfundível só pela silhueta, cabelo e roupa
- quantidade_personagens: 0 errou a quantidade · 10 exata (qualquer erro aqui também é falha crítica)
- composicao: 0 outra cena · 5 posições trocadas ou cortadas · 8 mesma cena, pequenas diferenças · 10 mesma disposição e interação
- anatomia: 0 membros inventados ou deformados · 5 proporções estranhas · 8 natural · 10 natural e elegante
- qualidade_artistica: 0 parece filtro de contorno · 5 correto, sem charme · 8 parece de ilustradora · 10 peça de portfólio
- fluidez: 0 traços tremidos ou picados · 5 alguns trechos tremidos · 8 contínuo · 10 contínuo, curvas orgânicas e espessura uniforme
- limpeza: 0 sombras, hachuras ou ruído · 5 alguns excessos · 8 limpo · 10 só o essencial, espaço negativo bonito
- adequacao_dificuldade: 0 muito acima ou abaixo do nível pedido · 10 exatamente o nível pedido para o tamanho do bastidor
- viabilidade_manual: 0 linhas coladas, áreas pretas, detalhes menores que 3 mm · 10 tudo bordável com pontos básicos
- identidade_visual: 0 fora do estilo da marca · 10 delicado, romântico, minimalista, como as referências`;

export function qualityPrompt(input: GenerationInput, a: VisionAnalysis, difficulty: Difficulty): string {
  const st = STYLES[input.styleId];
  const subjects = a.subjects.filter(s => s.kind === 'pessoa' || s.kind === 'animal').map(s => `${s.id} (${s.kind}, ${s.position}${s.hair ? ', cabelo: ' + s.hair : ''})`).join('; ');
  return `Análise da foto: ${a.people_count} pessoa(s), ${a.animals_count} animal(is): ${subjects || 'nenhum'}. Estilo: ${st.name} (${st.faceless ? 'rostos SEM feições' : 'feições permitidas'}). Nível pedido: ${difficulty}. Bastidor: ${input.hoopCm} cm.
Decoração ${input.decorations.allowed ? 'autorizada' : 'NÃO autorizada'}. Critérios do estilo: ${st.quality.join(' ')}
${RUBRIC}
Passo 1: para CADA pessoa/animal da lista, confira no risco: está presente? o rosto está vazio (sem olhos, nariz e boca)? o cabelo/pelagem corresponde?
Passo 2: conte pessoas e animais no risco.
Passo 3: dê as notas pela rubrica e liste falhas críticas (membros inventados, deformações, composição muito alterada, cortes, decoração não autorizada, linhas complexas demais para o nível, perda de características essenciais, desenho incompatível com o bastidor).
JSON:
{"subject_checks":[{"id":"p1","present":true,"face_empty":true,"hair_ok":true,"note":"..."}],
 "people_count_in_drawing":0,"animals_count_in_drawing":0,
 "criteria":{"fidelidade":0,"quantidade_personagens":0,"composicao":0,"anatomia":0,"qualidade_artistica":0,"fluidez":0,"limpeza":0,"adequacao_dificuldade":0,"viabilidade_manual":0,"identidade_visual":0},
 "approved":false,"overall_score":0,"critical_errors":["..."],"corrections":["instrução específica de correção para o gerador"],
 "estimated_difficulty":"iniciante|intermediario|avancado","retry_recommended":true,"recommendation":"..."}`;
}
