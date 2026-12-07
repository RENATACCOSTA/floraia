// Validação dos JSON dos agentes (sem dependências). Nada que vem de um modelo é usado sem passar por aqui.
import { CRITERIA, type ArtDirection, type Difficulty, type QualityReport, type VisionAnalysis } from './types.ts';

export class ValidationError extends Error { issues: string[]; constructor(issues: string[]) { super('JSON inválido: ' + issues.join('; ')); this.issues = issues; } }

/* tira o primeiro objeto JSON de um texto (o modelo às vezes embrulha em ```json) */
export function extractJson(text: string): unknown {
  if (typeof text !== 'string' || text.length > 200_000) throw new ValidationError(['resposta ausente ou grande demais']);
  const s = text.indexOf('{'); if (s < 0) throw new ValidationError(['sem objeto JSON']);
  let depth = 0, inStr = false, esc = false;
  for (let i = s; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) {
      try { return JSON.parse(text.slice(s, i + 1)); } catch { throw new ValidationError(['JSON malformado']); }
    }
  }
  throw new ValidationError(['JSON incompleto']);
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max = 600) => typeof v === 'string' ? v.slice(0, max) : '';
const strArr = (v: unknown, maxItems = 30, max = 300) => Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, maxItems).map(x => (x as string).slice(0, max)) : [];
const int = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi) ? v : NaN;
const oneOf = <T extends string>(v: unknown, opts: readonly T[]): T | null => (typeof v === 'string' && (opts as readonly string[]).includes(v)) ? v as T : null;

const CATS = ['retrato', 'casal', 'familia', 'pet', 'flores', 'paisagem', 'construcao', 'objeto', 'outro'] as const;
export function validateVision(raw: unknown): VisionAnalysis {
  const issues: string[] = [];
  if (!isObj(raw)) throw new ValidationError(['não é objeto']);
  const category = oneOf(raw.category, CATS); if (!category) issues.push('category');
  const people = int(raw.people_count, 0, 50), animals = int(raw.animals_count, 0, 50);
  if (Number.isNaN(people)) issues.push('people_count'); if (Number.isNaN(animals)) issues.push('animals_count');
  const subjects = Array.isArray(raw.subjects) ? raw.subjects.filter(isObj).slice(0, 60).map((s, i) => ({
    id: str(s.id, 20) || `s${i + 1}`, kind: oneOf(s.kind, ['pessoa', 'animal', 'objeto', 'planta'] as const) || 'objeto',
    position: str(s.position, 200), pose: str(s.pose, 200), hair: str(s.hair, 200) || undefined, clothing: str(s.clothing, 200) || undefined,
    accessories: strArr(s.accessories, 10, 80), notable: strArr(s.notable, 10, 120),
  })) : (issues.push('subjects'), []);
  // coerência: as contagens têm de bater com a lista
  if (!issues.length) {
    const p = subjects.filter(s => s.kind === 'pessoa').length, a = subjects.filter(s => s.kind === 'animal').length;
    if (p !== people) issues.push(`people_count (${people}) diferente da lista (${p})`);
    if (a !== animals) issues.push(`animals_count (${animals}) diferente da lista (${a})`);
  }
  // dupla contagem (v3.1): se cabeças e corpos não batem com people_count, o agente refaz
  if (!issues.length && isObj(raw.count_check)) {
    const h = int(raw.count_check.heads, 0, 50), b = int(raw.count_check.bodies, 0, 50);
    if (!Number.isNaN(h) && !Number.isNaN(b) && (h !== people || b !== people)) issues.push(`contagem inconsistente: cabeças ${h}, corpos ${b}, people_count ${people}. Conte de novo com cuidado`);
  }
  if (issues.length) throw new ValidationError(issues);
  const conf = isObj(raw.count_check) ? oneOf(raw.count_check.confidence, ['alta', 'media', 'baixa'] as const) : null;
  return { count_confidence: conf || undefined, category: category!, people_count: people, animals_count: animals, subjects, composition: str(raw.composition), essential_elements: strArr(raw.essential_elements),
    removable_elements: strArr(raw.removable_elements), difficulties: strArr(raw.difficulties), simplification_strategy: strArr(raw.simplification_strategy),
    has_glasses: raw.has_glasses === true, background: str(raw.background, 300) };
}

export function validateDirection(raw: unknown): ArtDirection {
  if (!isObj(raw)) throw new ValidationError(['não é objeto']);
  const lvl = oneOf(raw.simplification_level, ['alta', 'media', 'baixa'] as const);
  const issues: string[] = []; if (!lvl) issues.push('simplification_level'); if (!str(raw.composition)) issues.push('composition');
  if (issues.length) throw new ValidationError(issues);
  return { composition: str(raw.composition), simplification_level: lvl!, preserve: strArr(raw.preserve), remove: strArr(raw.remove), decorations: strArr(raw.decorations, 8, 60),
    framing: str(raw.framing, 300), detail_budget: str(raw.detail_budget, 300), style_notes: str(raw.style_notes, 400), risks: strArr(raw.risks) };
}

const DIFFS = ['iniciante', 'intermediario', 'avancado'] as const;
/* A nota final é recalculada a partir dos critérios (média ponderada; pesos vêm da calibração).
 * Não confiamos no overall_score do modelo. */
export type CriteriaWeights = Partial<Record<(typeof CRITERIA)[number], number>>;
export function validateQuality(raw: unknown, weights?: CriteriaWeights): QualityReport {
  if (!isObj(raw) || !isObj(raw.criteria)) throw new ValidationError(['criteria ausente']);
  const issues: string[] = []; const criteria = {} as QualityReport['criteria'];
  for (const k of CRITERIA) { const v = (raw.criteria as Record<string, unknown>)[k]; if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 10) issues.push('criteria.' + k); else criteria[k] = v; }
  const pc = int(raw.people_count_in_drawing, 0, 50), ac = int(raw.animals_count_in_drawing, 0, 50);
  if (Number.isNaN(pc)) issues.push('people_count_in_drawing'); if (Number.isNaN(ac)) issues.push('animals_count_in_drawing');
  const est = oneOf(raw.estimated_difficulty, DIFFS) as Difficulty | null; if (!est) issues.push('estimated_difficulty');
  if (issues.length) throw new ValidationError(issues);
  const w = CRITERIA.map(k => (weights && typeof weights[k] === 'number' && weights[k]! >= 0 ? weights[k]! : 1)), ws = w.reduce((a, b) => a + b, 0) || 1;
  const overall = Math.round(CRITERIA.reduce((a, k, i) => a + criteria[k] * w[i], 0) / ws * 10);
  // checagem por sujeito (v3.1): vira dado estruturado; o pipeline decide as falhas críticas
  const subject_checks = Array.isArray(raw.subject_checks) ? raw.subject_checks.filter(isObj).slice(0, 60).map(c => ({ id: str(c.id, 20), present: c.present !== false,
    face_empty: typeof c.face_empty === 'boolean' ? c.face_empty : null, hair_ok: typeof c.hair_ok === 'boolean' ? c.hair_ok : null, note: str(c.note, 200) })) : [];
  return { subject_checks, approved: raw.approved === true, overall_score: overall, criteria, people_count_in_drawing: pc, animals_count_in_drawing: ac,
    critical_errors: strArr(raw.critical_errors, 20), corrections: strArr(raw.corrections, 12, 400), estimated_difficulty: est!,
    retry_recommended: raw.retry_recommended !== false, recommendation: str(raw.recommendation, 600) };
}
