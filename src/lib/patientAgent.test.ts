import { describe, expect, it } from "vitest";
import { numbersIn, validatePatientSpeech } from "../../supabase/functions/_shared/patient-speech";

describe("validador do Paciente reativo", () => {
  it("normaliza decimais e milhares", () => {
    expect(numbersIn("ALT 3.500 e bilirrubina 4,0 e INR 2.1")).toEqual(["3500", "4", "2.1"]);
  });
  it("aceita fala sem números ou só com números das fontes", () => {
    const fontes = ["Homem 22 anos, ingestão há 10h."];
    expect(validatePatientSpeech("Estou enjoado desde ontem, doutor.", fontes).ok).toBe(true);
    expect(validatePatientSpeech("Tenho 22 anos e tomei os comprimidos há 10 horas.", fontes).ok).toBe(true);
  });
  it("recusa número que o motor não calculou", () => {
    const r = validatePatientSpeech("Meu exame caiu para 800 depois de 3 dias.", ["ALT inicial 3500, projetada 900 em 7 dias"]);
    expect(r.ok).toBe(false);
    expect(r.unknownNumbers).toEqual(["800", "3"]);
  });
  it("recusa fala vazia ou longa demais", () => {
    expect(validatePatientSpeech("  ", []).reason).toBe("empty");
    expect(validatePatientSpeech("a".repeat(500), []).reason).toBe("too_long");
  });
});
