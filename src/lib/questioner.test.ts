import { describe, expect, it } from "vitest";
import { detectQuestionerSignals, isQuestionerAnswerValid, shouldOpenQuestioner } from "./questioner";

describe("Questionador", () => {
  it("marca resposta rápida e justificativa sem números", () => {
    expect(detectQuestionerSignals({ responseTimeMs: 8000, justificationText: "É a opção mais segura para a paciente." }))
      .toEqual(["fast_answer", "generic_justification"]);
  });
  it("não marca resposta lenta com número citado", () => {
    expect(detectQuestionerSignals({ responseTimeMs: 60000, justificationText: "A Hb de 8,2 g/dL pede reposição." })).toEqual([]);
  });
  it("respeita o teto de três aberturas por caso", () => {
    expect(shouldOpenQuestioner(["fast_answer"], 2)).toBe(true);
    expect(shouldOpenQuestioner(["fast_answer"], 3)).toBe(false);
    expect(shouldOpenQuestioner([], 0)).toBe(false);
  });
  it("exige resposta com tamanho mínimo", () => {
    expect(isQuestionerAnswerValid("não sei")).toBe(false);
    expect(isQuestionerAnswerValid("Talvez precise manter o ferro por mais tempo.")).toBe(true);
  });
});
