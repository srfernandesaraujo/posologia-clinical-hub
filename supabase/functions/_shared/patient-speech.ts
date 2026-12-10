// Validador das falas do Paciente reativo (agentes de IA nas Salas Virtuais, Fase 3).
//
// A regra da proposta: o paciente nunca cita número ou desfecho que o motor do simulador não
// calculou. Em vez de confiar só no prompt, o código recusa qualquer fala com número que não
// esteja nas fontes (texto do caso, fatos calculados pelo motor, enunciado e escolha do grupo).
// Sem imports de Deno nem de React: testável com vitest (src/lib/patientAgent.test.ts).

export const PATIENT_SPEECH_MAX_CHARS = 420;

/** Números do texto, normalizados ("8,2" e "8.2" viram "8.2"; "1.000" e "1000" viram "1000"). */
export function numbersIn(text: string): string[] {
  const out: string[] = [];
  for (const raw of String(text ?? "").match(/\d+(?:[.,]\d+)*/g) ?? []) {
    let n = raw;
    // Separador de milhar: grupos de exatamente 3 dígitos depois do separador.
    if (/^\d{1,3}([.,]\d{3})+$/.test(n)) n = n.replace(/[.,]/g, "");
    else n = n.replace(",", ".");
    out.push(String(parseFloat(n)));
  }
  return out;
}

export interface SpeechCheck {
  ok: boolean;
  /** Números da fala que não aparecem em nenhuma fonte. */
  unknownNumbers: string[];
  reason?: "empty" | "too_long" | "unknown_numbers";
}

export function validatePatientSpeech(speech: string, sources: string[]): SpeechCheck {
  const text = String(speech ?? "").trim();
  if (!text) return { ok: false, unknownNumbers: [], reason: "empty" };
  if (text.length > PATIENT_SPEECH_MAX_CHARS) return { ok: false, unknownNumbers: [], reason: "too_long" };
  const allowed = new Set(sources.flatMap((s) => numbersIn(s)));
  const unknown = [...new Set(numbersIn(text).filter((n) => !allowed.has(n)))];
  return unknown.length > 0
    ? { ok: false, unknownNumbers: unknown, reason: "unknown_numbers" }
    : { ok: true, unknownNumbers: [] };
}
