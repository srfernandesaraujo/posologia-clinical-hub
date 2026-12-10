-- Registra no changelog (system_updates) o Paciente reativo, terceiro agente de IA das Salas Virtuais (piloto em Hepatopatia).
INSERT INTO public.system_updates (type, status, title, description, category, priority, implemented_at)
VALUES (
  'update',
  'done',
  'Agentes de IA nas Salas Virtuais: Paciente reativo (Fase 3, piloto)',
  'Se o professor ligar o Paciente reativo na sala, o paciente do simulador de Hepatopatia abre o caso contando a queixa e reage, depois de cada desafio, à conduta do grupo (e às vezes faz uma pergunta leiga que precisa ser respondida para avançar), falando só do caso e de números calculados pelo motor, validados em código e sem dizer se a conduta está certa; reação e resposta ficam visíveis só ao professor no Analytics.',
  'Salas Virtuais',
  'high',
  now()
);
