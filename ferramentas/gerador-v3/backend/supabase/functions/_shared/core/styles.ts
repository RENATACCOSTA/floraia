// Biblioteca de estilos versionada. Cada estilo: prompt próprio, regras, critérios e ajustes por dificuldade.
import type { Difficulty, StyleId } from './types.ts';

export interface Style {
  id: StyleId; version: string; name: string; useFor: string;
  prompt: string; rules: string[]; quality: string[]; faceless: boolean;
  refs: string[]; // caminhos no bucket 'marca' das referências aprovadas (preenchidos pela marca)
  difficulty: Record<Difficulty, string>;
}

const D_COMMON: Record<Difficulty, string> = {
  iniciante: 'Nível iniciante: apenas contornos essenciais, poucas linhas internas, áreas amplas, no máximo 3 a 5 mechas por cabeleira, poucos ou nenhum elemento decorativo. Nada de texturas.',
  intermediario: 'Nível intermediário: contornos mais ricos, algumas mechas extras, dobras principais das roupas, elementos botânicos moderados.',
  avancado: 'Nível avançado: composição mais detalhada, texturas estilizadas com linhas (nunca sombras), mais elementos botânicos, ainda limpo e bordável.',
};

export const STYLES: Record<StyleId, Style> = {
  retrato_sem_rosto: {
    id: 'retrato_sem_rosto', version: '1.0', name: 'Retrato afetivo sem rosto', useFor: 'Pessoas, famílias, amizades, casais, mães e filhos.',
    prompt: 'Retrato afetivo minimalista sem feições: rostos como contornos vazios, reconhecimento pela composição, silhuetas, cabelos, roupas e acessórios.',
    rules: ['Sem olhos, nariz, boca, sobrancelhas ou expressões.', 'Preservar comprimento, volume e estilo de cada cabelo.', 'Simplificar roupas a contornos e poucas dobras.', 'Óculos removidos quando pedido.'],
    quality: ['Quantidade exata de pessoas.', 'Rostos vazios.', 'Cabelos distinguíveis entre as pessoas.'], faceless: true, refs: [], difficulty: D_COMMON,
  },
  contorno_minimalista: {
    id: 'contorno_minimalista', version: '1.0', name: 'Contorno minimalista', useFor: 'Qualquer foto, com foco em facilidade.',
    prompt: 'Contorno minimalista com linhas essenciais, poucos detalhes e alta facilidade de execução.',
    rules: ['Somente as linhas que definem as formas.', 'Linhas longas e contínuas.'], quality: ['Baixa densidade de linhas.'], faceless: true, refs: [], difficulty: D_COMMON,
  },
  retrato_botanico: {
    id: 'retrato_botanico', version: '1.0', name: 'Retrato botânico', useFor: 'Retratos acompanhados de flores e folhagens.',
    prompt: 'Retrato afetivo sem feições, acompanhado por uma moldura parcial de flores delicadas e folhagens finas.',
    rules: ['Flores só se autorizadas.', 'Elementos botânicos não competem com as pessoas.'], quality: ['Flores bem espaçadas e bordáveis.'], faceless: true, refs: [], difficulty: D_COMMON,
  },
  memorias_pets: {
    id: 'memorias_pets', version: '1.0', name: 'Memórias de pets', useFor: 'Animais de estimação.',
    prompt: 'Retrato de animal de estimação em linha: silhueta, postura, formato das orelhas e do focinho, marcas relevantes da pelagem, pelos simplificados.',
    rules: ['Não desenhar cada fio de pelo.', 'Manter proporções e postura.'], quality: ['Orelhas e focinho fiéis.', 'Marcas da pelagem reconhecíveis.'], faceless: false, refs: [], difficulty: D_COMMON,
  },
  jardim_romantico: {
    id: 'jardim_romantico', version: '1.0', name: 'Jardim romântico', useFor: 'Flores, vasos, guirlandas e arranjos.',
    prompt: 'Ilustração botânica romântica: pétalas delicadas, folhas simples, caules orgânicos, composição equilibrada com espaços negativos.',
    rules: ['Formas botânicas reconhecíveis.', 'Espaçamento adequado entre elementos.'], quality: ['Sem amontoados de linhas.'], faceless: false, refs: [], difficulty: D_COMMON,
  },
  mar_e_surf: {
    id: 'mar_e_surf', version: '1.0', name: 'Mar e surf', useFor: 'Praias, pranchas, ondas, coqueiros.',
    prompt: 'Paisagem litorânea simplificada: ondas estilizadas, prancha, coqueiros, sol, poucas linhas no mar e no céu.',
    rules: ['Evitar muitas linhas repetidas no oceano e no céu.', 'Preservar os elementos que caracterizam o lugar.'], quality: ['Ondas legíveis e bordáveis.'], faceless: false, refs: [], difficulty: D_COMMON,
  },
  bordado_aquarela: {
    id: 'bordado_aquarela', version: '1.0', name: 'Bordado e aquarela', useFor: 'Ilustrações para combinar pontos e pintura.',
    prompt: 'Ilustração em linha com áreas amplas e fechadas, pensadas para receber aquarela, e contornos para bordar.',
    rules: ['Regiões fechadas e amplas.', 'Contornos fortes e contínuos.'], quality: ['Regiões fechadas.'], faceless: true, refs: [], difficulty: D_COMMON,
  },
  memorias_especiais: {
    id: 'memorias_especiais', version: '1.0', name: 'Memórias especiais', useFor: 'Casamentos, viagens, casas, celebrações.',
    prompt: 'Memória afetiva em linha: pessoas sem feições quando houver, construções e cenários simplificados, poucos elementos que contem a história.',
    rules: ['Construções com poucas linhas.', 'Pessoas sem feições.'], quality: ['Elemento-chave da memória preservado.'], faceless: true, refs: [], difficulty: D_COMMON,
  },
};

/* o tamanho do bastidor limita o detalhe: o que cabe em 25 cm pode ser demais para 10 cm */
export function detailBudget(d: Difficulty, hoopCm: number): string {
  const small = hoopCm <= 12, large = hoopCm >= 20;
  const base = { iniciante: 'muito baixo', intermediario: 'moderado', avancado: 'alto' }[d];
  const adj = small ? ' Bastidor pequeno: reduza ainda mais o detalhe, nenhuma linha a menos de 3 mm de outra no tamanho final.' :
    large ? ' Bastidor grande: pode manter um pouco mais de detalhe sem amontoar linhas.' : '';
  return `Orçamento de detalhe ${base} para bastidor de ${hoopCm} cm.${adj}`;
}
