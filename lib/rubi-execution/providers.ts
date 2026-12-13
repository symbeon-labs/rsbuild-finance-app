import type { RubiToolDefinition } from "./catalog";
import { toGeminiParameters } from "./schema";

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

export function resolveFreeLlmProvider(env: Record<string, string | undefined>): ProviderSpec | null {
  const geminiKey = env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    return {
      provider: "gemini",
      apiKey: geminiKey,
      model: env.GEMINI_MODEL?.trim() || "gemini-2.5-flash",
      supportsTools: true
    };
  }
  const groqKey = env.GROQ_API_KEY?.trim();
  if (groqKey) {
    return {
      provider: "groq",
      apiKey: groqKey,
      model: env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile",
      supportsTools: false
    };
  }
  const openRouterKey = env.OPENROUTER_API_KEY?.trim();
  if (openRouterKey) {
    return {
      provider: "openrouter",
      apiKey: openRouterKey,
      model: env.OPENROUTER_MODEL?.trim() || "meta-llama/llama-3.3-70b-instruct:free",
      supportsTools: false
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
    return await generateOpenAiCompatible(input.spec, input.system, input.turns, input.signal, fetchImpl, input.maxOutputTokens ?? 480);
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
  signal: AbortSignal,
  fetchImpl: typeof fetch,
  maxOutputTokens: number
): Promise<ProviderTurnResult | null> {
  const endpoint = spec.provider === "groq"
    ? "https://api.groq.com/openai/v1/chat/completions"
    : "https://openrouter.ai/api/v1/chat/completions";
  const messages = [
    { role: "system", content: system },
    ...turns
      .filter((turn) => turn.text && !turn.calls && !turn.results)
      .map((turn) => ({ role: turn.role === "model" ? "assistant" : "user", content: turn.text ?? "" }))
  ];
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${spec.apiKey}` },
    body: JSON.stringify({ model: spec.model, temperature: 0.35, max_tokens: maxOutputTokens, messages }),
    signal
  });
  if (!response.ok) return null;
  const json = await response.json() as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { total_tokens?: number };
  };
  const text = json.choices?.[0]?.message?.content?.trim() ?? "";
  if (!text) return null;
  return { text, calls: [], tokens: json.usage?.total_tokens ?? estimateTokens(system + text) };
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}
