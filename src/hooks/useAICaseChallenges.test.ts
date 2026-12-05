import { describe, it, expect } from "vitest";
import { desafiosValidos } from "./useAICaseChallenges";

const ok = { type: "mcq", question: "Paciente de 62 anos com INR de 4,2: qual a conduta?", options: ["a1", "b2", "c3", "d4"], correctIndex: 2, explanation: "x" };

describe("desafiosValidos", () => {
  it("mantém só múltipla escolha bem formada", () => {
    expect(desafiosValidos([ok, { ...ok, correctIndex: 9 }, { ...ok, type: "adjust" }, { ...ok, options: ["só", "dois"] }, null])).toEqual([ok]);
  });
  it("devolve lista vazia para entrada que não é array", () => {
    expect(desafiosValidos(undefined)).toEqual([]);
    expect(desafiosValidos({})).toEqual([]);
  });
});
