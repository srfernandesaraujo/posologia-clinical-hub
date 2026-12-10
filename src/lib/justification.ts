// Justificativa do grupo + revisão por IA (agentes nas Salas Virtuais, Fase 1).
//
// O grupo escolhe uma alternativa, confirma e, antes de ver o resultado, escreve por quê.
// Esse texto vira a "camada 2" do analytics. A edge function `challenge-reviewer` classifica
// cada justificativa e devolve o feedback do Revisor ("camada 3"); ambos ficam em
// room_submissions.actions (questions[].justification e actions.review).

export const JUSTIFICATION_MIN_CHARS = 40;
export const JUSTIFICATION_MAX_CHARS = 600;

export interface Justification {
  /** Texto normalizado (espaços colapsados). */
  text: string;
  /** Tempo, em ms, entre confirmar a alternativa e enviar a justificativa. */
  timeMs: number;
}

export type JustificationQuality = "solid" | "partial" | "weak";

export interface JustificationRating {
  /** Índice da questão (QuestionResult.index). */
  index: number;
  quality: JustificationQuality;
  citesCaseData: boolean;
  linksToDecision: boolean;
  considersRisk: boolean;
  note: string;
}

export interface ChallengeReview {
  strengths: string;
  blindSpots: string;
  discussion: string;
  ratings: JustificationRating[];
  generatedAt: string;
}

export function normalizeJustification(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

export function isJustificationValid(raw: string): boolean {
  const n = normalizeJustification(raw).length;
  return n >= JUSTIFICATION_MIN_CHARS && n <= JUSTIFICATION_MAX_CHARS;
}

export function ratingFor(review: ChallengeReview | null | undefined, index: number): JustificationRating | null {
  return review?.ratings?.find((r) => r.index === index) ?? null;
}

export type Quadrant = "correct_reasoned" | "correct_guess" | "wrong_reasoned" | "wrong_unreasoned";

/** "Com raciocínio" = justificativa sólida ou parcial; só a fraca conta como sem raciocínio. */
export function quadrantFor(correct: boolean, quality: JustificationQuality): Quadrant {
  const reasoned = quality !== "weak";
  if (correct) return reasoned ? "correct_reasoned" : "correct_guess";
  return reasoned ? "wrong_reasoned" : "wrong_unreasoned";
}

export interface InsightSubmission {
  actions?: {
    type?: string;
    questions?: Array<{ index: number; correct: boolean; justification?: Justification }>;
    review?: ChallengeReview;
  } | null;
}

export interface ReasoningInsights {
  /** Respostas com justificativa e classificação disponíveis. */
  rated: number;
  /** Respostas com justificativa, mas ainda sem classificação (IA desligada ou falhou). */
  unrated: number;
  quadrants: Record<Quadrant, number>;
  /** Por questão: quantas justificativas classificadas não citaram nenhum dado do caso. */
  blindSpots: Array<{ index: number; rated: number; missingCaseData: number }>;
}

export function buildReasoningInsights(submissions: InsightSubmission[]): ReasoningInsights {
  const quadrants: Record<Quadrant, number> = {
    correct_reasoned: 0, correct_guess: 0, wrong_reasoned: 0, wrong_unreasoned: 0,
  };
  const perQuestion = new Map<number, { rated: number; missingCaseData: number }>();
  let rated = 0;
  let unrated = 0;
  for (const s of submissions) {
    const a = s.actions;
    if (!a || a.type !== "challenge_results" || !Array.isArray(a.questions)) continue;
    for (const q of a.questions) {
      if (!q.justification?.text) continue;
      const rating = ratingFor(a.review, q.index);
      if (!rating) { unrated += 1; continue; }
      rated += 1;
      quadrants[quadrantFor(q.correct, rating.quality)] += 1;
      const cur = perQuestion.get(q.index) ?? { rated: 0, missingCaseData: 0 };
      cur.rated += 1;
      if (!rating.citesCaseData) cur.missingCaseData += 1;
      perQuestion.set(q.index, cur);
    }
  }
  const blindSpots = [...perQuestion.entries()]
    .map(([index, v]) => ({ index, ...v }))
    .sort((a, b) => b.missingCaseData / b.rated - a.missingCaseData / a.rated || a.index - b.index);
  return { rated, unrated, quadrants, blindSpots };
}
