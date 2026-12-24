/**
 * Transporte HTTP do Omie. Só roda no servidor.
 * Toda chamada passa pela allowlist antes do fetch. Credenciais não são logadas.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import {
  OMIE_API_ORIGIN,
  OmieClientError,
  assertOmieReadOnlyCall,
  isOmieRateLimit,
  normalizeOmiePath,
  rateLimitDelayMs,
  OMIE_REQUEST_TIMEOUT_MS,
  redactSecrets,
  type OmieEnvCredentials,
} from "./read-only-policy";

if (typeof window !== "undefined") {
  throw new OmieClientError("O cliente Omie só pode ser usado no servidor.", "omie_client_browser_forbidden");
}

export type OmieFetch = (url: string, init: RequestInit) => Promise<Response>;

export type ExecuteOmieCallOptions = {
  credentials: OmieEnvCredentials;
  path: string;
  call: string;
  param: Record<string, unknown>[];
  fetchImpl?: OmieFetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  maxRetries?: number;
  /** Epoch ms. A chamada encerra antes desse instante. */
  deadlineAt?: number;
  /** Se o Omie pedir uma espera maior, responde limite em vez de dormir. */
  maxRateLimitDelayMs?: number;
  now?: () => number;
};

/**
 * Contabilidade de consumo por sincronização: cada fetch à Omie conta,
 * inclusive retry. O sync lê o total e grava na auditoria/governança —
 * orçamento de chamadas visível, sem estimativa.
 */
export type OmieCallAccounting = {
  calls: number;
  rateLimited: number;
  byCall: Record<string, number>;
};

const accountingStorage = new AsyncLocalStorage<OmieCallAccounting>();

export function runWithOmieCallAccounting<T>(fn: () => Promise<T>): Promise<T> {
  return accountingStorage.run({ calls: 0, rateLimited: 0, byCall: {} }, fn);
}

export function omieCallAccountingSnapshot(): OmieCallAccounting | null {
  const current = accountingStorage.getStore();
  return current ? { calls: current.calls, rateLimited: current.rateLimited, byCall: { ...current.byCall } } : null;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => {
  setTimeout(resolve, ms);
});

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

function faultOf(payload: unknown): { message: string; code: string } | null {
  if (!payload || typeof payload !== "object") return null;
  const body = payload as Record<string, unknown>;
  const faultstring = typeof body.faultstring === "string" ? body.faultstring : "";
  const faultcode = typeof body.faultcode === "string" ? body.faultcode : "";
  const fail = body.omie_fail;
  const description = fail && typeof fail === "object" && typeof (fail as Record<string, unknown>).description === "string"
    ? String((fail as Record<string, unknown>).description)
    : "";
  const message = faultstring || description;
  if (!message) return null;
  return { message, code: faultcode || "omie_fault" };
}

export async function executeOmieCall<T>(options: ExecuteOmieCallOptions): Promise<T> {
  assertOmieReadOnlyCall(options.path, options.call);
  const secrets = [options.credentials.appKey, options.credentials.appSecret];
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const maxRetries = options.maxRetries ?? 3;
  const now = options.now ?? Date.now;
  const url = `${OMIE_API_ORIGIN}${normalizeOmiePath(options.path)}/`;
  const body = JSON.stringify({
    call: options.call.trim(),
    app_key: options.credentials.appKey,
    app_secret: options.credentials.appSecret,
    param: options.param,
  });

  const waitForRateLimit = async (attempt: number, faultstring: string) => {
    const accounting = accountingStorage.getStore();
    if (accounting) accounting.rateLimited += 1;
    const wanted = rateLimitDelayMs(attempt, faultstring);
    const cap = options.maxRateLimitDelayMs;
    const exceedsCap = cap !== undefined && wanted > cap;
    const exceedsDeadline = options.deadlineAt !== undefined && now() + wanted > options.deadlineAt;
    if (exceedsCap || exceedsDeadline) {
      throw new OmieClientError("A API Omie limitou o consumo. Tente de novo em instantes.", "omie_rate_limited");
    }
    await sleep(wanted);
  };

  let lastFault = "";
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const requestedTimeout = options.timeoutMs ?? OMIE_REQUEST_TIMEOUT_MS;
    let timeoutMs = requestedTimeout;
    if (options.deadlineAt !== undefined) {
      const remaining = options.deadlineAt - now() - 1_000;
      if (remaining < 1_000) {
        throw new OmieClientError("A API Omie não respondeu dentro do tempo limite.", "TIMEOUT");
      }
      timeoutMs = Math.min(requestedTimeout, remaining);
    }
    let response: Response;
    const accounting = accountingStorage.getStore();
    if (accounting) {
      accounting.calls += 1;
      const name = options.call.trim();
      accounting.byCall[name] = (accounting.byCall[name] ?? 0) + 1;
    }
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (isTimeout(error)) {
        throw new OmieClientError("A API Omie não respondeu dentro do tempo limite.", "TIMEOUT");
      }
      const detail = error instanceof Error ? error.message : "falha de rede";
      throw new OmieClientError(
        `Falha de rede ao consultar o Omie: ${redactSecrets(detail, secrets)}`,
        "NETWORK_ERROR"
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      if (isOmieRateLimit(response.status, "", "")) {
        lastFault = "";
        if (attempt < maxRetries) {
          await waitForRateLimit(attempt, "");
          continue;
        }
        throw new OmieClientError("A API Omie limitou o consumo. Tente de novo em instantes.", "omie_rate_limited");
      }
      throw new OmieClientError(
        `Resposta inválida da API Omie (HTTP ${response.status}).`,
        "INVALID_RESPONSE"
      );
    }

    const fault = faultOf(payload);
    if (fault) {
      const safeMessage = redactSecrets(fault.message, secrets);
      if (isOmieRateLimit(response.status, fault.message, fault.code) && attempt < maxRetries) {
        lastFault = fault.message;
        await waitForRateLimit(attempt, fault.message);
        continue;
      }
      if (isOmieRateLimit(response.status, fault.message, fault.code)) {
        throw new OmieClientError("A API Omie limitou o consumo. Tente de novo em instantes.", "omie_rate_limited");
      }
      throw new OmieClientError(`Omie recusou a consulta: ${safeMessage}`, fault.code || "omie_fault");
    }

    if (!response.ok) {
      if (isOmieRateLimit(response.status, "", "") && attempt < maxRetries) {
        await waitForRateLimit(attempt, lastFault);
        continue;
      }
      throw new OmieClientError(`A API Omie respondeu HTTP ${response.status}.`, `HTTP_${response.status}`);
    }

    return payload as T;
  }

  throw new OmieClientError("A API Omie limitou o consumo. Tente de novo em instantes.", "omie_rate_limited");
}
