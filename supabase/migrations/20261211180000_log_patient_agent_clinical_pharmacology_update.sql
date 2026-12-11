-- Registra no changelog (system_updates) a expansão do Paciente reativo para 4 simuladores de Farmacologia Clínica.
INSERT INTO public.system_updates (type, status, title, description, category, priority, implemented_at)
VALUES (
  'update',
  'done',
  'Paciente reativo agora funciona em 4 simuladores de Farmacologia Clínica',
  'O Paciente reativo das Salas Virtuais passa a funcionar também em Manejo da Dor e Analgesia, Inflamação e Anti-inflamatórios, Infecções e Antibioticoterapia e Tratamento da Asma, sempre falando só do caso e de números calculados pelo motor de cada simulador. Interações Medicamentosas não tem caso clínico e fica de fora.',
  'Salas Virtuais',
  'medium',
  now()
);
