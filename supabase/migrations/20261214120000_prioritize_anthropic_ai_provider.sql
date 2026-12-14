-- Anthropic passa a ser o provedor primário; Google (e os demais) ficam como fallback.
-- O modelo da Anthropic é escolhido por complexidade da tarefa em _shared/ai-provider.ts.
UPDATE public.ai_api_keys SET priority = 0 WHERE provider = 'anthropic';
UPDATE public.ai_api_keys SET priority = 10 WHERE provider = 'google';
UPDATE public.ai_api_keys SET priority = 20 WHERE provider = 'groq';
UPDATE public.ai_api_keys SET priority = 30 WHERE provider = 'openai';
UPDATE public.ai_api_keys SET priority = 40 WHERE provider = 'openrouter';
