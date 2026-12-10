-- Agentes de IA nas Salas Virtuais (Fase 1): configuração por sala.
--
-- agents_config guarda quais agentes o professor convidou para a sala. Hoje só existe a chave
-- "revisor": quando true, ao fim de cada caso o Revisor devolve ao grupo um feedback do percurso
-- (alternativas + justificativas) e a IA classifica a qualidade de cada justificativa para o
-- analytics do professor. Salas existentes ficam com tudo desligado (custo de IA é opt-in).

ALTER TABLE public.virtual_rooms
  ADD COLUMN IF NOT EXISTS agents_config jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.virtual_rooms.agents_config IS
  'Agentes de IA convidados pelo professor, ex.: {"revisor": true}. Lido pela edge function challenge-reviewer.';
