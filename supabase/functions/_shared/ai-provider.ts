import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getActiveProviders, type AiProvider } from "./ai-providers-db.ts";

interface AiRequestOptions {
  messages: Array<{ role: string; content: string }>;
  tools?: any[];
  tool_choice?: any;
  temperature?: number;
  model?: string;
  /** Força o nível de complexidade. Se omitido, deriva do promptType. */
  tier?: AiTier;
}

export type AiTier = "simple" | "medium" | "complex";

/** Modelos da Anthropic por nível (sobrescrevíveis por variável de ambiente). */
const ANTHROPIC_TIER_MODELS: Record<AiTier, string> = {
  simple: Deno.env.get("ANTHROPIC_MODEL_SIMPLE") || "claude-haiku-5-5",
  medium: Deno.env.get("ANTHROPIC_MODEL_MEDIUM") || "claude-sonnet-5-5",
  complex: Deno.env.get("ANTHROPIC_MODEL_COMPLEX") || "claude-opus-5-5",
};

/**
 * Nível por tipo de tarefa. simple = diálogo curto/roteamento; medium = análise,
 * feedback e geração moderada; complex = geração estruturada longa (casos, simuladores).
 * promptType desconhecido cai em "medium".
 */
const TIER_BY_PROMPT_TYPE: Record<string, AiTier> = {
  "tool-route": "simple",
  "challenge-patient": "simple",
  "challenge-questioner": "simple",
  "voice-patient-turn": "simple",
  "sales-agent": "simple",
  "game-plan": "simple",
  "challenge-reviewer": "medium",
  "feedback-agent": "medium",
  "feedback-agent-finalize": "medium",
  "voice-patient-eval": "medium",
  "oracle-agent": "medium",
  "lab-context-generation": "medium",
  "simulation-scenario": "medium",
  "modification-analysis": "medium",
  "admet-prediction": "medium",
  "docking-comparativo": "medium",
  "game-generate": "medium",
  "game-update": "medium",
  "case-generate": "complex",
  "tool-generate": "complex",
  "tool-edit": "complex",
  "clinical-audit": "complex",
};

/** Acima deste tamanho de entrada (caracteres) um pedido "simple" sobe para "medium". */
const SIMPLE_MAX_INPUT_CHARS = 12000;

export function pickTier(options: AiRequestOptions, promptType?: string): AiTier {
  let tier: AiTier = options.tier ?? TIER_BY_PROMPT_TYPE[promptType ?? ""] ?? "medium";
  if (!options.tier && tier === "simple") {
    const size = options.messages.reduce((n, m) => n + (m.content?.length ?? 0), 0);
    if (size > SIMPLE_MAX_INPUT_CHARS) tier = "medium";
  }
  return tier;
}

const PROVIDER_CONFIGS: Record<string, { baseUrl: string; defaultModel: string; format: "openai" | "anthropic" }> = {
  groq: { baseUrl: "https://api.groq.com/openai/v1/chat/completions", defaultModel: "llama-3.3-70b-versatile", format: "openai" },
  openai: { baseUrl: "https://api.openai.com/v1/chat/completions", defaultModel: "gpt-4o-mini", format: "openai" },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1/chat/completions", defaultModel: "google/gemini-2.5-flash", format: "openai" },
  anthropic: { baseUrl: "https://api.anthropic.com/v1/messages", defaultModel: "claude-sonnet-4-20250514", format: "anthropic" },
  google: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", defaultModel: "gemini-2.5-flash", format: "openai" },
};

function buildAnthropicRequest(options: AiRequestOptions, apiKey: string, model: string) {
  const systemMsg = options.messages.find(m => m.role === "system");
  const otherMsgs = options.messages.filter(m => m.role !== "system");

  const body: any = {
    model,
    max_tokens: 8192,
    messages: otherMsgs,
  };
  if (systemMsg) body.system = systemMsg.content;
  // Não enviamos "temperature": os modelos Claude 5.x a rejeitam (400 "temperature is deprecated").

  // Convert OpenAI tool_choice to Anthropic format
  if (options.tools && options.tools.length > 0) {
    body.tools = options.tools.map((t: any) => ({
      name: t.function.name,
      description: t.function.description,
      input_schema: t.function.parameters,
    }));
    if (options.tool_choice) {
      body.tool_choice = { type: "tool", name: options.tool_choice.function.name };
    }
  }

  return {
    url: "https://api.anthropic.com/v1/messages",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  };
}

function buildOpenAIRequest(options: AiRequestOptions, apiKey: string, model: string, baseUrl: string) {
  const body: any = {
    model,
    messages: options.messages,
  };
  if (options.temperature !== undefined) body.temperature = options.temperature;
  if (options.tools) body.tools = options.tools;
  if (options.tool_choice) body.tool_choice = options.tool_choice;

  return {
    url: baseUrl,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  };
}

function normalizeAnthropicResponse(data: any): any {
  // Convert Anthropic response to OpenAI format
  const toolUse = data.content?.find((c: any) => c.type === "tool_use");
  const textBlock = data.content?.find((c: any) => c.type === "text");
  const usage = { prompt_tokens: data.usage?.input_tokens ?? 0, completion_tokens: data.usage?.output_tokens ?? 0 };

  if (toolUse) {
    return {
      usage,
      choices: [{
        message: {
          role: "assistant",
          content: textBlock?.text || null,
          tool_calls: [{
            id: toolUse.id,
            type: "function",
            function: {
              name: toolUse.name,
              arguments: JSON.stringify(toolUse.input),
            },
          }],
        },
      }],
    };
  }

  return {
    usage,
    choices: [{
      message: {
        role: "assistant",
        content: textBlock?.text || data.content?.[0]?.text || "",
      },
    }],
  };
}

function resolveModel(provider: AiProvider, tier: AiTier): string {
  // Anthropic: o modelo vem do nível da tarefa (o campo "modelo" da chave é ignorado).
  if (provider.provider === "anthropic") return ANTHROPIC_TIER_MODELS[tier];
  return provider.model || PROVIDER_CONFIGS[provider.provider]?.defaultModel || "unknown";
}

async function tryProvider(provider: AiProvider, options: AiRequestOptions, model: string): Promise<any> {
  const config = PROVIDER_CONFIGS[provider.provider];
  if (!config) throw new Error(`Unknown provider: ${provider.provider}`);

  const baseUrl = provider.base_url || config.baseUrl;

  let req: { url: string; headers: Record<string, string>; body: string };

  if (config.format === "anthropic") {
    req = buildAnthropicRequest(options, provider.api_key, model);
  } else {
    req = buildOpenAIRequest(options, provider.api_key, model, baseUrl);
  }

  console.log(`[AI-PROVIDER] Trying ${provider.display_name} (${provider.provider}/${model})...`);

  const response = await fetch(req.url, {
    method: "POST",
    headers: req.headers,
    body: req.body,
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`${provider.display_name} returned ${response.status}: ${text.slice(0, 200)}`);
  }

  const data = await response.json();

  if (config.format === "anthropic") {
    // Resposta truncada ou vazia = a Anthropic não conseguiu cumprir a tarefa → cai para o próximo provedor.
    if (data.stop_reason === "max_tokens") throw new Error(`${provider.display_name} truncou a resposta (max_tokens)`);
    const normalized = normalizeAnthropicResponse(data);
    const msg = normalized.choices[0].message;
    if (!msg.content && !msg.tool_calls) throw new Error(`${provider.display_name} retornou resposta vazia`);
    return normalized;
  }

  return data;
}

// Cost per 1M tokens (USD) - approximate
const COST_PER_MILLION: Record<string, { input: number; output: number }> = {
  "gpt-4o-mini": { input: 0.15, output: 0.60 },
  "gpt-4o": { input: 2.50, output: 10.00 },
  "llama-3.3-70b-versatile": { input: 0.59, output: 0.79 },
  "claude-sonnet-4-20250514": { input: 3.00, output: 15.00 },
  // Estimativas — ajuste conforme a tabela de preços vigente da Anthropic.
  "claude-haiku-5-5": { input: 1.00, output: 5.00 },
  "claude-sonnet-5-5": { input: 3.00, output: 15.00 },
  "claude-opus-5-5": { input: 15.00, output: 75.00 },
  "gemini-2.5-flash": { input: 0.15, output: 0.60 },
  "google/gemini-2.5-flash": { input: 0.15, output: 0.60 },
};

function estimateCost(model: string, tokensIn: number, tokensOut: number): number {
  const rates = COST_PER_MILLION[model] || { input: 0.50, output: 1.50 };
  return (tokensIn * rates.input + tokensOut * rates.output) / 1_000_000;
}

async function logAiUsage(userId: string | null, providerName: string, model: string, promptType: string, data: any) {
  try {
    if (!userId) return;
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const usage = data?.usage;
    const tokensInput = usage?.prompt_tokens ?? 0;
    const tokensOutput = usage?.completion_tokens ?? 0;
    const cost = estimateCost(model, tokensInput, tokensOutput);

    await supabase.from("ai_usage_log").insert({
      user_id: userId,
      provider: providerName,
      model,
      prompt_type: promptType,
      tokens_input: tokensInput,
      tokens_output: tokensOutput,
      estimated_cost_usd: cost,
    });
  } catch (e) {
    console.warn("[AI-PROVIDER] Failed to log usage:", e);
  }
}

export async function callAI(options: AiRequestOptions & { userId?: string; promptType?: string }): Promise<{ data: any; provider: string }> {
  const providers = await getActiveProviders();
  const userId = options.userId || null;
  const promptType = options.promptType || "unknown";

  if (providers.length === 0) {
    throw new Error("Nenhum provedor de IA configurado. Peça a um administrador para cadastrar uma chave de API em Admin > API Keys.");
  }

  // Anthropic sempre primeiro; os demais (ex.: Google) são fallback, na ordem de prioridade.
  const ordered = [
    ...providers.filter((p) => p.provider === "anthropic"),
    ...providers.filter((p) => p.provider !== "anthropic"),
  ];
  const tier = pickTier(options, promptType);

  let lastError: string | null = null;
  for (const provider of ordered) {
    try {
      const model = resolveModel(provider, tier);
      const data = await tryProvider(provider, options, model);
      console.log(`[AI-PROVIDER] Success with ${provider.display_name} (tier=${tier}, model=${model})`);
      logAiUsage(userId, provider.provider, model, promptType, data);
      return { data, provider: provider.display_name };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      console.warn(`[AI-PROVIDER] ${provider.display_name} failed:`, lastError);
    }
  }

  throw new Error(`Todos os provedores de IA configurados falharam. Último erro: ${lastError}`);
}
