import assert from "node:assert/strict";
import test from "node:test";
import type { RubiToolDefinition } from "../lib/rubi-execution/catalog";
import { generateProviderTurn, resolveFreeLlmProvider } from "../lib/rubi-execution/providers";

const TOOL: RubiToolDefinition = {
  name: "listar_lancamentos_sem_classificacao",
  skillId: "conciliacao",
  capability: "listar_lancamentos_sem_classificacao",
  risk: "read",
  description: "Lista lançamentos sem classificação.",
  schema: {
    type: "object",
    properties: { limite: { type: "integer", minimum: 1, maximum: 50 } },
    required: [],
    additionalProperties: false
  },
  approvalRoles: ["owner", "admin", "operator"],
  blocksOperator: false,
  status: "implementada"
};

test("provedor é escolha explícita: Gemini nunca entra só porque a chave existe", () => {
  assert.equal(resolveFreeLlmProvider({ GEMINI_API_KEY: "k" }), null);
  const groq = resolveFreeLlmProvider({ GEMINI_API_KEY: "k", GROQ_API_KEY: "g" });
  assert.equal(groq?.provider, "groq");
  assert.equal(groq?.supportsTools, true);
  const explicit = resolveFreeLlmProvider({ RUBI_LLM_PROVIDER: "gemini", GEMINI_API_KEY: "k", GROQ_API_KEY: "g" });
  assert.equal(explicit?.provider, "gemini");
  assert.equal(resolveFreeLlmProvider({ RUBI_LLM_PROVIDER: "groq" }), null);
});

test("Groq recebe tools no formato OpenAI e devolve tool_calls parseadas", async () => {
  let sentBody: Record<string, unknown> = {};
  const fetchImpl = (async (_url: string, init: { body: string }) => {
    sentBody = JSON.parse(init.body) as Record<string, unknown>;
    return {
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: null,
            tool_calls: [{
              id: "call_1",
              type: "function",
              function: { name: TOOL.name, arguments: JSON.stringify({ limite: 10 }) }
            }]
          }
        }],
        usage: { total_tokens: 321 }
      })
    };
  }) as unknown as typeof fetch;

  const result = await generateProviderTurn({
    spec: { provider: "groq", apiKey: "g", model: "openai/gpt-oss-120b", supportsTools: true },
    system: "sistema",
    turns: [{ role: "user", text: "o que está sem classificação?" }],
    tools: [TOOL],
    signal: new AbortController().signal,
    fetchImpl
  });

  assert.equal(result?.calls.length, 1);
  assert.equal(result?.calls[0]?.name, TOOL.name);
  assert.deepEqual(result?.calls[0]?.args, { limite: 10 });
  assert.equal(result?.tokens, 321);
  const tools = sentBody?.tools as Array<{ function: { name: string; parameters: { additionalProperties: boolean } } }>;
  assert.equal(tools[0]?.function.name, TOOL.name);
  assert.equal(tools[0]?.function.parameters.additionalProperties, false);
});

test("resultados de ferramenta voltam como mensagens tool com o mesmo call id", async () => {
  let sentBody: { messages: Array<Record<string, unknown>> } = { messages: [] };
  const fetchImpl = (async (_url: string, init: { body: string }) => {
    sentBody = JSON.parse(init.body) as { messages: Array<Record<string, unknown>> };
    return {
      ok: true,
      json: async () => ({
        choices: [{ message: { content: "Encontrei 3 lançamentos sem classificação." } }],
        usage: { total_tokens: 100 }
      })
    };
  }) as unknown as typeof fetch;

  const result = await generateProviderTurn({
    spec: { provider: "groq", apiKey: "g", model: "openai/gpt-oss-120b", supportsTools: true },
    system: "sistema",
    turns: [
      { role: "user", text: "o que está sem classificação?" },
      { role: "model", calls: [{ name: TOOL.name, args: { limite: 10 } }] },
      { role: "user", results: [{ name: TOOL.name, summary: "3 lançamentos" }] }
    ],
    tools: [TOOL],
    signal: new AbortController().signal,
    fetchImpl
  });

  assert.match(result?.text ?? "", /3 lançamentos/);
  const messages = sentBody?.messages ?? [];
  const assistant = messages.find((message) => message.role === "assistant");
  const toolMessage = messages.find((message) => message.role === "tool");
  const toolCalls = assistant?.tool_calls as Array<{ id: string }>;
  assert.equal(toolMessage?.tool_call_id, toolCalls[0]?.id);
  assert.equal(toolMessage?.content, "3 lançamentos");
});

test("falha do provedor é fail-closed: retorna null, nunca inventa resposta", async () => {
  const fetchImpl = (async () => ({ ok: false, json: async () => ({}) })) as unknown as typeof fetch;
  const result = await generateProviderTurn({
    spec: { provider: "groq", apiKey: "g", model: "openai/gpt-oss-120b", supportsTools: true },
    system: "sistema",
    turns: [{ role: "user", text: "oi" }],
    tools: [TOOL],
    signal: new AbortController().signal,
    fetchImpl
  });
  assert.equal(result, null);
});

test("teste de conexão usa listagem de modelos e classifica chave recusada", async () => {
  const { testProviderConnection } = await import("../lib/rubi-execution/providers");
  const okFetch = (async () => ({ ok: true, status: 200 })) as unknown as typeof fetch;
  const deniedFetch = (async () => ({ ok: false, status: 401 })) as unknown as typeof fetch;
  const spec = { provider: "groq" as const, apiKey: "g", model: "openai/gpt-oss-120b", supportsTools: true };
  assert.deepEqual(await testProviderConnection(spec, okFetch), { ok: true });
  assert.deepEqual(await testProviderConnection(spec, deniedFetch), { ok: false, error: "chave_recusada" });
});
