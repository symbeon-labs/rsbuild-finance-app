/**
 * Estado da Entradas a partir do registro local permanente.
 *
 * Abrir a tela nunca chama a API Omie: o que aparece é o que já foi
 * sincronizado e persistido (contagens do registro + último sync com
 * sucesso + última tentativa). A Omie só entra quando o operador pede
 * sincronizar — e aí só o incremental (novos/alterados desde o watermark).
 *
 * Rate limit vira backoff exponencial registrado: tentativa limitada
 * espera antes da próxima, em vez de repetir chamada e piorar o limite.
 */

export type OmieSyncAttempt = {
  /** ISO da tentativa (sucesso ou falha). */
  at: string;
  outcome: "success" | "failed";
  /** Código da falha (ex.: omie_rate_limited); null no sucesso. */
  failureCode: string | null;
  mode: string | null;
  /** Chamadas HTTP à Omie nessa tentativa (inclui retries); null se não registrado. */
  omieCalls?: number | null;
};

export type LocalRegistryStatus = {
  source: "local_registry";
  /** Credencial verificada no cofre (sem descriptografar, sem chamar a Omie). */
  credentialsConfigured: boolean;
  registry: {
    payables: number;
    receivables: number;
    total: number;
    hasData: boolean;
  };
  lastSync: {
    at: string;
    mode: string | null;
    payablesSynced: number | null;
    receivablesSynced: number | null;
  } | null;
  /** Última tentativa quando ela falhou depois do último sucesso. */
  lastFailure: { at: string; failureCode: string | null; rateLimited: boolean } | null;
  /** Aviso honesto para a tela; null quando está tudo em dia. */
  warning: string | null;
  /** Antes deste instante, sincronizar de novo só piora o limite. */
  syncAllowedAt: string | null;
  /** Consumo registrado por sincronização (governança): últimas tentativas. */
  consumption: {
    lastSyncCalls: number | null;
    recent: Array<{ at: string; outcome: "success" | "failed"; mode: string | null; omieCalls: number | null }>;
  };
  readOnly: true;
};

const BACKOFF_BASE_MS = 60_000;
const BACKOFF_MAX_MS = 30 * 60_000;

/**
 * Backoff após falhas consecutivas de rate limit (mais recentes primeiro,
 * parando no primeiro sucesso): 1min, 2min, 4min… teto 30min.
 * Retorna o instante em que a próxima sincronização é permitida, ou null.
 */
export function omieSyncBackoffUntil(attempts: OmieSyncAttempt[], now: Date): Date | null {
  let consecutiveRateLimited = 0;
  let lastFailureAt: Date | null = null;
  for (const attempt of attempts) {
    if (attempt.outcome === "success") break;
    if (attempt.failureCode !== "omie_rate_limited") break;
    consecutiveRateLimited += 1;
    if (!lastFailureAt) {
      const at = new Date(attempt.at);
      if (Number.isFinite(at.getTime())) lastFailureAt = at;
    }
  }
  if (!consecutiveRateLimited || !lastFailureAt) return null;
  const waitMs = Math.min(BACKOFF_BASE_MS * 2 ** (consecutiveRateLimited - 1), BACKOFF_MAX_MS);
  const until = new Date(lastFailureAt.getTime() + waitMs);
  return until.getTime() > now.getTime() ? until : null;
}

export function buildLocalRegistryStatus(input: {
  credentialsConfigured: boolean;
  payablesCount: number;
  receivablesCount: number;
  lastSync: LocalRegistryStatus["lastSync"];
  /** Tentativas recentes, mais recente primeiro (sucessos e falhas). */
  attempts: OmieSyncAttempt[];
  now?: Date;
}): LocalRegistryStatus {
  const now = input.now ?? new Date();
  const total = input.payablesCount + input.receivablesCount;
  const syncAllowedAt = omieSyncBackoffUntil(input.attempts, now);

  const latest = input.attempts[0] ?? null;
  const lastFailure = latest && latest.outcome === "failed"
    ? {
        at: latest.at,
        failureCode: latest.failureCode,
        rateLimited: latest.failureCode === "omie_rate_limited",
      }
    : null;

  let warning: string | null = null;
  if (lastFailure?.rateLimited) {
    warning = total > 0
      ? "A última sincronização foi limitada pela Omie. O registro local abaixo continua válido para conciliar; sincronize as alterações quando o limite liberar."
      : "A Omie limitou o consumo na última sincronização e ainda não há títulos no registro local. Aguarde o limite liberar para sincronizar.";
  } else if (lastFailure) {
    warning = total > 0
      ? "A última sincronização não concluiu. O registro local abaixo continua válido para conciliar."
      : "A última sincronização não concluiu e ainda não há títulos no registro local.";
  } else if (!input.credentialsConfigured) {
    warning = "Credenciais Omie ainda não configuradas neste workspace. Configure em Governança & Identidade → Integrações ERP para sincronizar.";
  } else if (total === 0) {
    warning = "Nenhum título sincronizado ainda. Sincronize para trazer os títulos abertos ao registro local.";
  }

  return {
    source: "local_registry",
    credentialsConfigured: input.credentialsConfigured,
    registry: {
      payables: input.payablesCount,
      receivables: input.receivablesCount,
      total,
      hasData: total > 0,
    },
    lastSync: input.lastSync,
    lastFailure,
    warning,
    syncAllowedAt: syncAllowedAt ? syncAllowedAt.toISOString() : null,
    consumption: {
      lastSyncCalls: input.attempts.find((a) => a.outcome === "success")?.omieCalls ?? null,
      recent: input.attempts.slice(0, 5).map((a) => ({
        at: a.at,
        outcome: a.outcome,
        mode: a.mode,
        omieCalls: a.omieCalls ?? null,
      })),
    },
    readOnly: true,
  };
}
