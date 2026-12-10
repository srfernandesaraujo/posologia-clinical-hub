import { describe, it, expect } from "vitest";
import {
  buildReasoningInsights,
  isJustificationValid,
  normalizeJustification,
  quadrantFor,
  ratingFor,
  JUSTIFICATION_MAX_CHARS,
  JUSTIFICATION_MIN_CHARS,
  type ChallengeReview,
} from "./justification";

describe("justification", () => {
  it("normaliza espaços e quebras de linha", () => {
    expect(normalizeJustification("  a   b\n\nc  ")).toBe("a b c");
  });

  it("exige o mínimo de caracteres depois de normalizar", () => {
    expect(isJustificationValid("porque sim")).toBe(false);
    expect(isJustificationValid("x".repeat(JUSTIFICATION_MIN_CHARS - 1))).toBe(false);
    expect(isJustificationValid("x".repeat(JUSTIFICATION_MIN_CHARS))).toBe(true);
    // espaços não contam para o mínimo
    expect(isJustificationValid(" ".repeat(60) + "curta")).toBe(false);
  });

  it("recusa texto acima do máximo", () => {
    expect(isJustificationValid("x".repeat(JUSTIFICATION_MAX_CHARS + 1))).toBe(false);
  });

  it("classifica os quatro quadrantes; parcial conta como raciocínio", () => {
    expect(quadrantFor(true, "solid")).toBe("correct_reasoned");
    expect(quadrantFor(true, "partial")).toBe("correct_reasoned");
    expect(quadrantFor(true, "weak")).toBe("correct_guess");
    expect(quadrantFor(false, "partial")).toBe("wrong_reasoned");
    expect(quadrantFor(false, "weak")).toBe("wrong_unreasoned");
  });

  const review = (ratings: ChallengeReview["ratings"]): ChallengeReview => ({
    strengths: "", blindSpots: "", discussion: "", ratings, generatedAt: "2026-12-10T00:00:00Z",
  });
  const rating = (index: number, quality: "solid" | "partial" | "weak", citesCaseData: boolean) => ({
    index, quality, citesCaseData, linksToDecision: true, considersRisk: false, note: "",
  });
  const j = { text: "x".repeat(50), timeMs: 1000 };

  it("encontra a nota de uma questão", () => {
    const r = review([rating(2, "solid", true)]);
    expect(ratingFor(r, 2)?.quality).toBe("solid");
    expect(ratingFor(r, 1)).toBeNull();
    expect(ratingFor(undefined, 0)).toBeNull();
  });

  it("agrega quadrantes e pontos cegos, separando o que ainda não foi classificado", () => {
    const subs = [
      {
        actions: {
          type: "challenge_results",
          questions: [
            { index: 0, correct: true, justification: j },
            { index: 1, correct: false, justification: j },
          ],
          review: review([rating(0, "solid", true), rating(1, "weak", false)]),
        },
      },
      {
        actions: {
          type: "challenge_results",
          questions: [
            { index: 0, correct: true, justification: j },
            { index: 1, correct: true, justification: j },
          ],
          review: review([rating(0, "weak", false), rating(1, "partial", false)]),
        },
      },
      // sem classificação (IA desligada): conta como "unrated"
      { actions: { type: "challenge_results", questions: [{ index: 0, correct: true, justification: j }] } },
      // sem justificativa e outro formato: ignorados
      { actions: { type: "challenge_results", questions: [{ index: 0, correct: true }] } },
      { actions: { type: "simulator_decisions" } },
      { actions: null },
    ];
    const out = buildReasoningInsights(subs as any);
    expect(out.rated).toBe(4);
    expect(out.unrated).toBe(1);
    expect(out.quadrants).toEqual({
      correct_reasoned: 2, // q0 sólida + q1 parcial (acertou)
      correct_guess: 1,    // q0 fraca (acertou)
      wrong_reasoned: 0,
      wrong_unreasoned: 1, // q1 fraca (errou)
    });
    // q1: 2 classificadas, 2 sem dado do caso (100%) vem antes de q0: 2 classificadas, 1 sem dado (50%)
    expect(out.blindSpots).toEqual([
      { index: 1, rated: 2, missingCaseData: 2 },
      { index: 0, rated: 2, missingCaseData: 1 },
    ]);
  });
});
