-- Registra no changelog (system_updates) a expansão do Paciente reativo para os 8 simuladores de Farmacoterapia Laboratorial.
INSERT INTO public.system_updates (type, status, title, description, category, priority, implemented_at)
VALUES (
  'update',
  'done',
  'Paciente reativo agora funciona nos 8 simuladores de Farmacoterapia Laboratorial',
  'O Paciente reativo das Salas Virtuais, antes só no simulador de Hepatopatia, passa a funcionar também em Função Renal, Infecção, Ácido-Base, Hemograma, Coagulação, Dislipidemia e Glicemia, sempre falando só do caso e de números calculados pelo motor de cada simulador.',
  'Salas Virtuais',
  'medium',
  now()
);
