import type { RubiToolDefinition } from "./catalog";
import { toGeminiParameters, toJsonSchemaParameters } from "./schema";

export type FreeProviderId = "gemini" | "groq" | "openrouter";

export interface ProviderSpec {
  provider: FreeProviderId;
  apiKey: string;
  model: string;
  supportsTools: boolean;
}

export interface ToolCall {
  name: string;
  args: unknown;
}

export interface ProviderTurnResult {
  text: string;
  calls: ToolCall[];
  tokens: number;
}

export interface ConversationTurn {
  role: "user" | "model";
  text?: string;
  calls?: ToolCall[];
  results?: Array<{ name: string; summary: string }>;
}

export const JEV_DECISOR = {
  id: "jev" as const,
  vendor: "TypeSafe",
  model: "jev-1.14.0",
  contract: "state+questions" as const,
  configured: false
};

export interface JevDecisionRequest {
  state: Record<string, unknown>;
  questions: string[];
}

/** Ponto de extensão. Não chama rede e não exige chave. */
export function consultJevDecisor(_request: JevDecisionRequest): { ok: false; reason: "jev_not_configured"; model: string; contract: "state+questions" } {
  return { ok: false, reason: "jev_not_configured", model: JEV_DECISOR.model, contract: JEV_DECISOR.contract };
}

const PROVIDER_ENV: Record<FreeProviderId, { key: string; model: string; defaultModel: string; supportsTools: boolean }> = {
  groq: { key: "GROQ_API_KEY", model: "GROQ_MODEL", defaultModel: "openai/gpt-oss-120b", supportsTools: true },
  gemini: { key: "GEMINI_API_KEY", model: "GEMINI_MODEL", defaultModel: "gemini-2.5-flash", supportsTools: true },
  openrouter: { key: "OPENROUTER_API_KEY", model: "OPENROUTER_MODEL", defaultModel: "meta-llama/llama-3.3-70b-instruct:free", supportsTools: false }
};

/**
 * O provedor é escolha explícita (RUBI_LLM_PROVIDER), nunca efeito colateral
 * de uma chave presente no ambiente: dado financeiro não pode ir para um
 * free tier que treina com prompts só porque a chave existia. Sem seleção
 * explícita, a ordem segura é Groq → OpenRouter; Gemini só entra se for
 * escolhido de propósito.
 */
export function resolveFreeLlmProvider(env: Record<string, string | undefined>): ProviderSpec | null {
  const selected = env.RUBI_LLM_PROVIDER?.trim().toLowerCase();
  const order: FreeProviderId[] = selected === "groq" || selected === "gemini" || selected === "openrouter"
    ? [selected]
    : ["groq", "openrouter"];
  for (const provider of order) {
    const spec = PROVIDER_ENV[provider];
    const apiKey = env[spec.key]?.trim();
    if (!apiKey) continue;
    return {
      provider,
      apiKey,
      model: env[spec.model]?.trim() || spec.defaultModel,
      supportsTools: spec.supportsTools
    };
  }
  return null;
}

export async function generateProviderTurn(input: {
  spec: ProviderSpec;
  system: string;
  turns: ConversationTurn[];
  tools: RubiToolDefinition[];
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
  maxOutputTokens?: number;
}): Promise<ProviderTurnResult | null> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const allowTools = input.spec.supportsTools && input.tools.length > 0;
  try {
    if (input.spec.provider === "gemini") {
      return await generateGemini(input.spec, input.system, input.turns, allowTools ? input.tools : [], input.signal, fetchImpl, input.maxOutputTokens ?? 700);
    }
    return await generateOpenAiCompatible(input.spec, input.system, input.turns, allowTools ? input.tools : [], input.signal, fetchImpl, input.maxOutputTokens ?? 700);
  } catch {
    return null;
  }
}

async function generateGemini(
  spec: ProviderSpec,
  system: string,
  turns: ConversationTurn[],
  tools: RubiToolDefinition[],
  signal: AbortSignal,
  fetchImpl: typeof fetch,
  maxOutputTokens: number
): Promise<ProviderTurnResult | null> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(spec.model)}:generateContent`;
  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: system }] },
    contents: turns.map(toGeminiContent),
    generationConfig: { temperature: tools.length ? 0.2 : 0.35, maxOutputTokens }
  };
  if (tools.length) {
    body.tools = [{
      functionDeclarations: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: toGeminiParameters(tool.schema)
      }))
    }];
  }
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": spec.apiKey },
    body: JSON.stringify(body),
    signal
  });
  if (!response.ok) return null;
  const json = await response.json() as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string; functionCall?: { name?: string; args?: unknown } }> } }>;
    usageMetadata?: { totalTokenCount?: number };
  };
  const parts = json.candidates?.[0]?.content?.parts ?? [];
  const text = parts.map((part) => part.text ?? "").join("").trim();
  const calls = parts.flatMap((part) => {
    const call = part.functionCall;
    if (!call?.name) return [];
    return [{ name: call.name, args: call.args ?? {} }];
  });
  const tokens = json.usageMetadata?.totalTokenCount ?? estimateTokens(system + text);
  return { text, calls, tokens };
}

function toGeminiContent(turn: ConversationTurn): { role: string; parts: Array<Record<string, unknown>> } {
  if (turn.results?.length) {
    return {
      role: "user",
      parts: turn.results.map((result) => ({
        functionResponse: { name: result.name, response: { summary: result.summary } }
      }))
    };
  }
  if (turn.calls?.length) {
    return {
      role: "model",
      parts: turn.calls.map((call) => ({ functionCall: { name: call.name, args: call.args ?? {} } }))
    };
  }
  return { role: turn.role === "model" ? "model" : "user", parts: [{ text: turn.text ?? "" }] };
}

async function generateOpenAiCompatible(
  spec: ProviderSpec,
  system: string,
  turns: ConversationTurn[],
  tools: RubiToolDefinition[],
  signal: AbortSignal,
  fetchImpl: typeof fetch,
  maxOutputTokens: number
): Promise<ProviderTurnResult | null> {
  const endpoint = spec.provider === "groq"
    ? "https://api.groq.com/openai/v1/chat/completions"
    : "https://openrouter.ai/api/v1/chat/completions";
  const messages: Array<Record<string, unknown>> = [{ role: "system", content: system }];
  let callSeq = 0;
  const pendingCallIds: string[] = [];
  for (const turn of turns) {
    if (turn.calls?.length) {
      const toolCalls = turn.calls.map((call) => {
        const id = `call_${++callSeq}`;
        pendingCallIds.push(id);
        return {
          id,
          type: "function",
          function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) }
        };
      });
      messages.push({ role: "assistant", content: turn.text ?? null, tool_calls: toolCalls });
      continue;
    }
    if (turn.results?.length) {
      for (const result of turn.results) {
        messages.push({
          role: "tool",
          tool_call_id: pendingCallIds.shift() ?? `call_${++callSeq}`,
          name: result.name,
          content: result.summary
        });
      }
      continue;
    }
    if (turn.text) {
      messages.push({ role: turn.role === "model" ? "assistant" : "user", content: turn.text });
    }
  }
  const body: Record<string, unknown> = {
    model: spec.model,
    temperature: tools.length ? 0.2 : 0.35,
    max_tokens: maxOutputTokens,
    messages
  };
  if (tools.length) {
    body.tools = tools.map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters: toJsonSchemaParameters(tool.schema)
      }
    }));
    body.tool_choice = "auto";
  }
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${spec.apiKey}` },
    body: JSON.stringify(body),
    signal
  });
  if (!response.ok) return null;
  const json = await response.json() as {
    choices?: Array<{ message?: { content?: string | null; tool_calls?: Array<{ function?: { name?: string; arguments?: string } }> } }>;
    usage?: { total_tokens?: number };
  };
  const message = json.choices?.[0]?.message;
  const text = message?.content?.trim() ?? "";
  const calls = (message?.tool_calls ?? []).flatMap((call) => {
    const name = call.function?.name;
    if (!name) return [];
    let args: unknown = {};
    try {
      args = call.function?.arguments ? JSON.parse(call.function.arguments) : {};
    } catch {
      return [];
    }
    return [{ name, args }];
  });
  if (!text && calls.length === 0) return null;
  return { text, calls, tokens: json.usage?.total_tokens ?? estimateTokens(system + text) };
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/** Teste de conexão barato: lista modelos sem gastar tokens de geração. */
export async function testProviderConnection(
  spec: ProviderSpec,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = spec.provider === "gemini"
      ? await fetchImpl("https://generativelanguage.googleapis.com/v1beta/models", {
          headers: { "x-goog-api-key": spec.apiKey }
        })
      : await fetchImpl(
          spec.provider === "groq"
            ? "https://api.groq.com/openai/v1/models"
            : "https://openrouter.ai/api/v1/models",
          { headers: { Authorization: `Bearer ${spec.apiKey}` } }
        );
    if (response.ok) return { ok: true };
    return { ok: false, error: response.status === 401 || response.status === 403 ? "chave_recusada" : `provedor_${response.status}` };
  } catch {
    return { ok: false, error: "provedor_inalcancavel" };
  }
}
