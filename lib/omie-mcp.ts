/**
 * MCP oficial da Omie — fundação governada (somente leitura).
 *
 * Servidor oficial: https://api.omie.com.br/mcp (OAuth 2.1 com PKCE pelo
 * login da conta Omie; integração própria exige client ID solicitado ao
 * Suporte da Omie). Nunca usar MCP de terceiros.
 *
 * Governança RSBUILD: fail-closed sem client ID/token, escrita recusada no
 * nosso lado antes de chamar, allowlist fechada de leitura, teto diário por
 * organização e auditoria por chamada. O MCP é consulta pontual da Rubi —
 * nunca substitui o registro permanente nem alimenta tela/sincronização.
 */
import { createHash, randomBytes } from "node:crypto";

export const OMIE_MCP_URL = "https://api.omie.com.br/mcp";
export const OMIE_MCP_CAPABILITY = "omie_mcp_read";
export const OMIE_MCP_DAILY_LIMIT = 100;

/**
 * Operações de leitura permitidas: allowlist FECHADA, nome exato — nunca
 * prefixo livre ("ListarQualquerCoisa" não entra). Mesmas operações de
 * leitura validadas para a API REST, sem o legado ListarResumo.
 */
export const OMIE_MCP_READ_OPERATIONS = [
  "ListarEmpresas",
  "ListarContasCorrentes",
  "ListarContasReceber",
  "ListarContasPagar",
  "ListarClientes",
  "ListarCategorias",
  "ListarMovimentos",
  "ListarProdutos",
  "ListarPosEstoque",
  "ListarTabelasPreco",
  "ListarTabelaItens",
] as const;

const READ_OPERATIONS = new Set<string>(OMIE_MCP_READ_OPERATIONS);

/** Tool MCP única, fixa do servidor: o cliente nunca escolhe a tool. */
export const OMIE_MCP_TOOL_NAME = "execute_operation";

export function isReadOnlyOmieOperation(operation: string): boolean {
  return READ_OPERATIONS.has(operation.trim());
}

const OPERATION_KEYS = new Set(["operation", "toolname", "tool_name", "call"]);
const TOP_LEVEL_OPERATION_KEYS = new Set(["method", "name", "action"]);
const CREDENTIAL_KEYS = /^(app_key|app_secret|access_token|refresh_token|authorization|password|secret|token)$/i;

/**
 * Amarra validação = execução: a operação validada é a única que pode
 * sair, na tool fixa do servidor. toolName/arguments do cliente que
 * tentem executar outra operação (bypass valida-uma-executa-outra) são
 * recusados; chaves de operação são removidas e substituídas pela
 * operação validada, credenciais nunca atravessam nos argumentos.
 */
export function bindOmieMcpExecution(input: {
  operation: string;
  toolName?: unknown;
  arguments?: unknown;
}): { toolName: string; arguments: Record<string, unknown> } | null {
  const operation = input.operation.trim();
  if (!isReadOnlyOmieOperation(operation)) return null;
  if (
    input.toolName !== undefined &&
    input.toolName !== null &&
    String(input.toolName) !== OMIE_MCP_TOOL_NAME
  ) {
    return null;
  }
  const raw =
    input.arguments && typeof input.arguments === "object" && !Array.isArray(input.arguments)
      ? (input.arguments as Record<string, unknown>)
      : {};
  let mismatch = false;
  const sanitize = (value: unknown, depth = 0): unknown => {
    if (Array.isArray(value)) return value.map((item) => sanitize(item, depth + 1));
    if (value && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
        const normalized = key.toLowerCase();
        if (CREDENTIAL_KEYS.test(key)) continue;
        if (OPERATION_KEYS.has(normalized) || (depth === 0 && TOP_LEVEL_OPERATION_KEYS.has(normalized))) {
          if (typeof item === "string" && item.trim() !== operation) mismatch = true;
          continue;
        }
        out[key] = sanitize(item, depth + 1);
      }
      return out;
    }
    return value;
  };
  const sanitized = sanitize(raw) as Record<string, unknown>;
  if (mismatch) return null;
  return {
    toolName: OMIE_MCP_TOOL_NAME,
    arguments: { ...sanitized, operation },
  };
}

export interface OmieMcpConfig {
  clientId: string;
  authorizeUrl: string;
  tokenUrl: string;
}

/** Fail-closed: sem client ID e endpoints OAuth configurados, nada liga. */
export function resolveOmieMcpConfig(env: NodeJS.ProcessEnv = process.env): OmieMcpConfig | null {
  const clientId = env.OMIE_MCP_CLIENT_ID?.trim();
  const authorizeUrl = env.OMIE_MCP_AUTHORIZE_URL?.trim();
  const tokenUrl = env.OMIE_MCP_TOKEN_URL?.trim();
  if (!clientId || !authorizeUrl || !tokenUrl) return null;
  try {
    for (const url of [authorizeUrl, tokenUrl]) {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" || !parsed.hostname.endsWith("omie.com.br")) return null;
    }
  } catch {
    return null;
  }
  return { clientId, authorizeUrl, tokenUrl };
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function buildAuthorizeUrl(input: {
  config: OmieMcpConfig;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(input.config.authorizeUrl);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.config.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("resource", OMIE_MCP_URL);
  return url.toString();
}

export type OmieMcpRefusal =
  | "not_configured"
  | "not_connected"
  | "write_refused"
  | "daily_limit"
  | "capability_missing"
  | "environment_refused";

export interface OmieMcpCallDecision {
  allowed: boolean;
  refusal?: OmieMcpRefusal;
}

/** Porta única de decisão antes de qualquer chamada ao MCP. */
export function decideOmieMcpCall(input: {
  config: OmieMcpConfig | null;
  connected: boolean;
  operation: string;
  toolName?: unknown;
  arguments?: unknown;
  callsToday: number;
  dailyLimit?: number;
  hasCapability: boolean;
  environment: string | null;
}): OmieMcpCallDecision {
  if (!input.config) return { allowed: false, refusal: "not_configured" };
  if (input.environment !== "qa") return { allowed: false, refusal: "environment_refused" };
  if (!input.hasCapability) return { allowed: false, refusal: "capability_missing" };
  if (!isReadOnlyOmieOperation(input.operation)) return { allowed: false, refusal: "write_refused" };
  // Valida-uma-executa-outra é recusa, não execução da validada.
  if (!bindOmieMcpExecution(input)) return { allowed: false, refusal: "write_refused" };
  if (!input.connected) return { allowed: false, refusal: "not_connected" };
  if (input.callsToday >= (input.dailyLimit ?? OMIE_MCP_DAILY_LIMIT)) {
    return { allowed: false, refusal: "daily_limit" };
  }
  return { allowed: true };
}

/** Remove qualquer eco de token/segredo de respostas e erros. */
export function redactOmieMcpSecrets(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replace(/Bearer\s+[A-Za-z0-9._\-~+/=]+/gi, "Bearer [redigido]");
  }
  if (Array.isArray(value)) return value.map(redactOmieMcpSecrets);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = /token|secret|authorization|password/i.test(key)
        ? "[redigido]"
        : redactOmieMcpSecrets(item);
    }
    return out;
  }
  return value;
}

/**
 * Chamada JSON-RPC streamable HTTP ao MCP oficial. Só é alcançada depois de
 * decideOmieMcpCall permitir; o token nunca aparece em retorno ou erro.
 */
export async function callOmieMcpTool(input: {
  accessToken: string;
  toolName: string;
  arguments: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<unknown> {
  // Defesa em profundidade: mesmo chamado direto, só executa a operação
  // validada, na tool fixa — qualquer desvio morre antes do fetch.
  const bound = bindOmieMcpExecution({
    operation: String(
      (input.arguments as Record<string, unknown> | undefined)?.operation ?? ""
    ),
    toolName: input.toolName,
    arguments: input.arguments,
  });
  if (!bound) throw new Error("omie_mcp_execution_refused");
  const fetchImpl = input.fetchImpl ?? fetch;
  const response = await fetchImpl(OMIE_MCP_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${input.accessToken}`,
      "MCP-Protocol-Version": "2025-03-26"
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: randomBytes(8).toString("hex"),
      method: "tools/call",
      params: { name: bound.toolName, arguments: bound.arguments }
    })
  });
  if (!response.ok) throw new Error(`omie_mcp_http_${response.status}`);
  const payload = await response.json().catch(() => null);
  return redactOmieMcpSecrets(payload);
}
