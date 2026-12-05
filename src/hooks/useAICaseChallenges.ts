import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { ChallengeSet, MCQChallenge } from "@/components/simulators/SimulatorChallengeMode";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Aceita só desafios de múltipla escolha bem formados (o servidor já valida; aqui é a última barreira antes da tela). */
export function desafiosValidos(raw: unknown): MCQChallenge[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((c: any) =>
    c && c.type === "mcq" && typeof c.question === "string" && c.question.length > 20
    && Array.isArray(c.options) && c.options.length >= 3 && c.options.every((o: any) => typeof o === "string" && o.trim())
    && Number.isInteger(c.correctIndex) && c.correctIndex >= 0 && c.correctIndex < c.options.length
    && typeof c.explanation === "string",
  ) as MCQChallenge[];
}

/**
 * Desafios do Modo Desafio de um caso criado por IA (gravados em case_data.challenges pela função generate-case).
 * Funciona para qualquer caminho de entrada (card do caso, Sala Virtual, embed) porque busca pelo id do caso.
 * Devolve null para casos nativos ou sem desafios: a página cai no conjunto padrão.
 */
export function useAICaseChallenges(activeCase: { id?: string; title?: string; isAI?: boolean } | null | undefined): ChallengeSet | null {
  const id = activeCase?.isAI && activeCase.id && UUID.test(activeCase.id) ? activeCase.id : null;
  const { data } = useQuery({
    queryKey: ["ai-case-challenges", id],
    enabled: !!id,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.from("simulator_cases" as any).select("case_data").eq("id", id!).single();
      if (error) return null;
      const lista = desafiosValidos((data as any)?.case_data?.challenges);
      return lista.length >= 3 ? lista : null;
    },
  });
  if (!id || !data) return null;
  return {
    title: `Desafio: ${activeCase?.title ?? "caso clínico"}`,
    description: "Desafios gerados para este caso clínico: leia os dados, teste condutas no simulador e decidam em grupo.",
    challenges: data,
  };
}
