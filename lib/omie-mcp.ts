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

/** Operações de leitura permitidas nesta fatia (allowlist fechada). */
const READ_PREFIXES = ["Listar", "Consultar", "Pesquisar", "Obter", "Buscar"] as const;
const WRITE_HINTS = [
  "Incluir", "Alterar", "Excluir", "Lancar", "Cancelar", "Baixar", "Emitir",
  "Atualizar", "Cadastrar", "Remover", "Aprovar", "Rejeitar", "Enviar"
] as const;

export function isReadOnlyOmieOperation(operation: string): boolean {
  const name = operation.trim();
  if (!name || WRITE_HINTS.some((hint) => name.startsWith(hint))) return false;
  return READ_PREFIXES.some((prefix) => name.startsWith(prefix));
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
  callsToday: number;
  dailyLimit?: number;
  hasCapability: boolean;
  environment: string | null;
}): OmieMcpCallDecision {
  if (!input.config) return { allowed: false, refusal: "not_configured" };
  if (input.environment !== "qa") return { allowed: false, refusal: "environment_refused" };
  if (!input.hasCapability) return { allowed: false, refusal: "capability_missing" };
  if (!isReadOnlyOmieOperation(input.operation)) return { allowed: false, refusal: "write_refused" };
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
      params: { name: input.toolName, arguments: input.arguments }
    })
  });
  if (!response.ok) throw new Error(`omie_mcp_http_${response.status}`);
  const payload = await response.json().catch(() => null);
  return redactOmieMcpSecrets(payload);
}
