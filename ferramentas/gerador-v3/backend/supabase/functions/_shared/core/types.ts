// Jardim de Pontos · contratos do motor de riscos (v3)
export type Difficulty = 'iniciante' | 'intermediario' | 'avancado';
export type StyleId =
  | 'retrato_sem_rosto' | 'contorno_minimalista' | 'retrato_botanico' | 'memorias_pets'
  | 'jardim_romantico' | 'mar_e_surf' | 'bordado_aquarela' | 'memorias_especiais';

export interface ImageInput { bytes: Uint8Array; mime: 'image/png' | 'image/jpeg' | 'image/webp'; name: string }

export interface GenerationInput {
  generationId: string;
  photo: ImageInput;
  styleId: StyleId;
  difficulty: Difficulty;
  hoopCm: number;
  decorations: { allowed: boolean; items: string[] };
  preferences: { removeGlasses?: boolean; keepAccessories?: boolean; simplifyHair?: boolean; removeBackground?: boolean; notes?: string };
  brandRefs: ImageInput[];          // referências de estilo aprovadas pela marca (nunca conteúdo)
}

/* ---------- saída dos agentes ---------- */
export interface VisionAnalysis {
  category: 'retrato' | 'casal' | 'familia' | 'pet' | 'flores' | 'paisagem' | 'construcao' | 'objeto' | 'outro';
  people_count: number;
  animals_count: number;
  subjects: Array<{ id: string; kind: 'pessoa' | 'animal' | 'objeto' | 'planta'; position: string; pose: string; hair?: string; clothing?: string; accessories?: string[]; notable?: string[] }>;
  composition: string;
  essential_elements: string[];
  removable_elements: string[];
  difficulties: string[];
  simplification_strategy: string[];
  has_glasses: boolean;
  background: string;
  count_confidence?: 'alta' | 'media' | 'baixa';
}
export interface ArtDirection {
  composition: string;
  simplification_level: 'alta' | 'media' | 'baixa';
  preserve: string[];
  remove: string[];
  decorations: string[];
  framing: string;            // como caber no bastidor (círculo), sem desenhar o círculo
  detail_budget: string;      // quantidade de detalhe para o nível e o tamanho do bastidor
  style_notes: string;
  risks: string[];
}
export const CRITERIA = ['fidelidade', 'quantidade_personagens', 'composicao', 'anatomia', 'qualidade_artistica', 'fluidez', 'limpeza',
  'adequacao_dificuldade', 'viabilidade_manual', 'identidade_visual'] as const;
export type Criterion = typeof CRITERIA[number];
export interface SubjectCheck { id: string; present: boolean; face_empty: boolean | null; hair_ok: boolean | null; note: string }
export interface QualityReport {
  subject_checks: SubjectCheck[];
  approved: boolean;
  overall_score: number;               // 0-100 (recalculado pelo sistema a partir de criteria)
  criteria: Record<Criterion, number>; // 0-10
  people_count_in_drawing: number;
  animals_count_in_drawing: number;
  critical_errors: string[];
  corrections: string[];
  estimated_difficulty: Difficulty;
  retry_recommended: boolean;
  recommendation: string;
}

/* ---------- verificações determinísticas ---------- */
export interface RawImage { width: number; height: number; data: Uint8Array /* RGBA */ }
export interface DeterministicReport {
  ok: boolean;
  failures: string[];
  metrics: { width: number; height: number; whiteRatio: number; inkRatio: number; maxBlobRatio: number; borderInkRatio: number; colorfulness: number };
}

/* ---------- provedores ---------- */
export interface Usage { inputTokens?: number; outputTokens?: number; imageInputTokens?: number; imageOutputTokens?: number; textInputTokens?: number }
export interface ImageGenRequest { prompt: string; images: ImageInput[]; size: string; quality: 'low' | 'medium' | 'high'; signal?: AbortSignal; idempotencyKey?: string }
export interface ImageGenResult { png: Uint8Array; provider: string; model: string; usage: Usage; costUsd: number | null; costVerified: boolean; revisedPrompt?: string }
export interface ImageProvider { id: string; model: string; estimateCostUsd(req: ImageGenRequest): number | null; generate(req: ImageGenRequest): Promise<ImageGenResult> }

export interface VisionRequest { system: string; prompt: string; images: ImageInput[]; maxTokens: number; signal?: AbortSignal }
export interface VisionResult { text: string; model: string; usage: Usage; costUsd: number | null }
export interface VisionLLM { id: string; model: string; complete(req: VisionRequest): Promise<VisionResult> }

/* ---------- pipeline ---------- */
export type GenerationStatus = 'queued' | 'analyzing' | 'directing' | 'generating' | 'evaluating' | 'approved' | 'needs_review' | 'failed' | 'cancelled';
export interface AttemptRecord {
  n: number; provider: string; model: string; promptVersion: string; prompt: string;
  png?: Uint8Array; deterministic?: DeterministicReport; quality?: QualityReport; score?: number; approved: boolean;
  costUsd: number | null; durationMs: number; error?: string;
}
export interface GenerationResult {
  status: Extract<GenerationStatus, 'approved' | 'needs_review' | 'failed' | 'cancelled'>;
  analysis?: VisionAnalysis; direction?: ArtDirection; attempts: AttemptRecord[];
  best?: { attempt: number; png: Uint8Array; score: number };
  costUsd: number; costComplete: boolean; error?: string; promptVersion: string;
}
