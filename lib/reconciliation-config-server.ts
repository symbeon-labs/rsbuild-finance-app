/**
 * Config da régua no servidor (lote 5), sem quebrar a fachada congelada
 * do lote 4: janela/tolerância/limite/tokens continuam os da fachada
 * (lib/reconciliation-rule) em toda superfície — personalizar esses campos
 * é recusado nomeado, não aceito e ignorado. O único recorte
 * personalizável, includeSettledTitles, mora no servidor por organização
 * (organization_reconciliation_config), não mais só no navegador: mesa,
 * Central e Rubi leem a mesma config, e nada vaza entre workspaces.
 */
import {
  resolveTenantReconciliationConfig,
  type TenantReconciliationConfig
} from "./reconciliation-candidates";

export const FROZEN_RULE_FIELDS = [
  "windowDays",
  "approxTolerancePercent",
  "approxToleranceFloor",
  "candidateLimit",
  "ignoredIdentityTokens"
] as const;

export type ReconciliationConfigRow = {
  organization_id: string;
  include_settled_titles: boolean;
  updated_by: string | null;
  updated_at: string;
};

/** Config resolvida: fachada congelada + recorte do servidor. */
export function resolveServerReconciliationConfig(
  row: Pick<ReconciliationConfigRow, "include_settled_titles"> | null | undefined
): TenantReconciliationConfig {
  return resolveTenantReconciliationConfig(
    row ? { includeSettledTitles: row.include_settled_titles } : undefined
  );
}

/**
 * Valida um PUT de config. Campo congelado presente = recusa nomeada
 * (a fachada do lote 4 não se redefine por workspace). Só
 * includeSettledTitles (boolean) é aceito.
 */
export function parseReconciliationConfigUpdate(
  body: unknown
): { ok: true; includeSettledTitles: boolean } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "invalid_payload" };
  const raw = body as Record<string, unknown>;
  for (const field of FROZEN_RULE_FIELDS) {
    if (field in raw) return { ok: false, error: `frozen_rule_field:${field}` };
  }
  if (typeof raw.includeSettledTitles !== "boolean") {
    return { ok: false, error: "include_settled_titles_must_be_boolean" };
  }
  return { ok: true, includeSettledTitles: raw.includeSettledTitles };
}
