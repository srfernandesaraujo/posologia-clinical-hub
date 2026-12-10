// Questionador (agente de IA das Salas Virtuais, Fase 2).
//
// Depois que o grupo vê o resultado de um desafio, o Questionador pode fazer UMA pergunta de
// provocação ("sem certo ou errado", não conta na nota) e o grupo precisa responder para seguir.
// Esta parte decide, só com dados que o cliente já tem, se vale provocar. O terceiro sinal da
// proposta (dado-chave do enunciado não citado) é avaliado pela IA ao escrever a pergunta.

/** No máximo três aberturas por caso. */
export const QUESTIONER_MAX_PER_CASE = 3;
/** Abaixo disso, entre mostrar o desafio e confirmar a alternativa, a resposta pode ter sido palpite. */
export const QUESTIONER_FAST_MS = 15_000;
export const QUESTIONER_ANSWER_MIN_CHARS = 15;
export const QUESTIONER_ANSWER_MAX_CHARS = 600;

export type QuestionerSignal = "fast_answer" | "generic_justification";

export interface QuestionerExchange {
  question: string;
  /** Texto original do grupo. */
  answer: string;
  signals: QuestionerSignal[];
  /** Tempo, em ms, entre a pergunta aparecer e o grupo responder. */
  timeMs: number;
}

export function detectQuestionerSignals(input: { responseTimeMs?: number; justificationText?: string }): QuestionerSignal[] {
  const signals: QuestionerSignal[] = [];
  if (typeof input.responseTimeMs === "number" && input.responseTimeMs < QUESTIONER_FAST_MS) signals.push("fast_answer");
  const text = (input.justificationText ?? "").trim();
  // Genérica: não cita nenhum número do caso ou do simulador.
  if (text && !/\d/.test(text)) signals.push("generic_justification");
  return signals;
}

export function shouldOpenQuestioner(signals: QuestionerSignal[], openedSoFar: number): boolean {
  return signals.length > 0 && openedSoFar < QUESTIONER_MAX_PER_CASE;
}

export function isQuestionerAnswerValid(raw: string): boolean {
  const n = raw.replace(/\s+/g, " ").trim().length;
  return n >= QUESTIONER_ANSWER_MIN_CHARS && n <= QUESTIONER_ANSWER_MAX_CHARS;
}

export const SIGNAL_LABELS: Record<QuestionerSignal, string> = {
  fast_answer: "resposta rápida",
  generic_justification: "justificativa sem números",
};
