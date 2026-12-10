-- Registra no changelog (system_updates) o Colega questionador, segundo agente de IA das Salas Virtuais.
INSERT INTO public.system_updates (type, status, title, description, category, priority, implemented_at)
VALUES (
  'update',
  'done',
  'Agentes de IA nas Salas Virtuais: Colega questionador (Fase 2)',
  'Se o professor ligar o Colega questionador na sala, o grupo que responde rápido (menos de 15 s) ou justifica sem citar números recebe uma pergunta de provocação, sem certo ou errado e fora da nota, que precisa responder para avançar; pergunta e resposta ficam visíveis só ao professor no Analytics.',
  'Salas Virtuais',
  'high',
  now()
);
