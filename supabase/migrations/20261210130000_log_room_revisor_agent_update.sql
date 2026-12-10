-- Registra no changelog (system_updates) o Revisor, primeiro agente de IA das Salas Virtuais.
INSERT INTO public.system_updates (type, status, title, description, category, priority, implemented_at)
VALUES (
  'update',
  'done',
  'Agentes de IA nas Salas Virtuais: Revisor (Fase 1)',
  'Em Salas Virtuais o grupo justifica cada resposta do Modo Desafio antes de ver o resultado; se o professor ligar o Revisor na sala, o grupo recebe feedback do percurso ao fim do caso, e o professor vê a qualidade das justificativas no Analytics (card "Raciocínio dos grupos").',
  'Salas Virtuais',
  'high',
  now()
);
