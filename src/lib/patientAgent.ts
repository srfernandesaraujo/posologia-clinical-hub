// Paciente reativo (agente de IA das Salas Virtuais, Fase 3): tipos e limites do lado do cliente.
// A fala é gerada pela edge function `challenge-patient`, que valida em código que nenhum número
// fica fora do texto do caso e dos fatos calculados pelo motor do simulador.

/** Reações do paciente por caso (uma chamada de IA cada, por grupo). */
export const PATIENT_MAX_REACTIONS_PER_CASE = 3;
/** Perguntas bloqueantes do paciente por caso. */
export const PATIENT_MAX_QUESTIONS_PER_CASE = 2;

/**
 * O que um simulador entrega para o paciente existir nele. Sem isso o agente não abre, mesmo com a
 * chave ligada na sala (a proposta começou no piloto de Hepatopatia e hoje cobre os 8 de Farmacoterapia Laboratorial e 4 de Farmacologia Clínica (Dor, AINEs, Infecções, Asma)).
 */
export interface PatientContext {
  name: string;
  age: number;
  sex: string;
  /** Texto do caso (queixa, história). É a única fonte de sintomas e de história do paciente. */
  scenario: string;
  /** Fatos que o motor calculou para a conduta que está na tela agora (uma frase por item). */
  buildFacts: () => string[];
}

export interface PatientExchange {
  /** O que o paciente disse depois da decisão do grupo. */
  speech: string;
  /** Pergunta leiga, quando houve. */
  question?: string;
  /** Resposta do grupo à pergunta (texto original). */
  answer?: string;
  timeMs?: number;
}
