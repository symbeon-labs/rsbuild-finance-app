import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Fila única Omie no banco (lote 3 auditoria 2026-12-28).
 *
 * Antes: Map em processo + leitura de run "running" — corrida entre
 * instâncias passava, e modos sem run (history/movements/products/…)
 * não seguravam nada. Agora todo modo/rota que chama o Omie reivindica
 * o lock no banco antes da primeira chamada: índice único parcial
 * (um run omie "running" por organização) + RPC que expira lock velho
 * (>15 min, rota morre em 60s) e recusa concorrente com nome.
 * Sem lock durável, nenhuma consulta sai para o Omie (fail-closed).
 */
export type OmieLockMode =
  | "incremental"
  | "full"
  | "history"
  | "movements"
  | "products"
  | "products-costs"
  | "products-price-tables"
  | "products-prices"
  | "credential_validation"
  | "omie_mcp_query";

export type OmieLockResult =
  | { ok: true; runId: string }
  | { ok: false; status: number; error: string; detail: string };

type Admin = ReturnType<typeof createAdminClient>;

export async function claimOmieSyncLock(
  admin: Admin,
  input: {
    organizationId: string;
    mode: OmieLockMode;
    actorId: string;
    adapterVersion: string;
    summary?: Record<string, unknown>;
  }
): Promise<OmieLockResult> {
  const { data, error } = await admin.rpc("claim_omie_sync_run", {
    p_organization_id: input.organizationId,
    p_mode: input.mode,
    p_actor_id: input.actorId,
    p_adapter_version: input.adapterVersion,
    p_summary: input.summary ?? {},
  });
  if (error) {
    if (/omie_sync_in_progress/.test(error.message ?? "")) {
      return {
        ok: false,
        status: 409,
        error: "omie_sync_in_progress",
        detail:
          "Já há uma sincronização Omie em andamento neste workspace. Aguarde ela concluir; o registro local segue válido para conciliar.",
      };
    }
    console.error(JSON.stringify({
      event: "omie_sync_lock_claim_failed",
      organizationId: input.organizationId,
      mode: input.mode,
      code: error.code ?? "unknown",
    }));
    return {
      ok: false,
      status: 503,
      error: "omie_sync_lock_unavailable",
      detail:
        "Não foi possível garantir a fila única Omie no banco. Nenhuma consulta foi enviada ao Omie.",
    };
  }
  const runId = typeof data === "string" ? data : String((data as { id?: unknown } | null)?.id ?? "");
  if (!runId) {
    return {
      ok: false,
      status: 503,
      error: "omie_sync_lock_unavailable",
      detail:
        "Não foi possível garantir a fila única Omie no banco. Nenhuma consulta foi enviada ao Omie.",
    };
  }
  return { ok: true, runId };
}

/**
 * Fecha o run do lock. Só transiciona de "running" (RPC no banco);
 * chamar duas vezes não reabre nem sobrescreve desfecho.
 */
export async function finishOmieSyncLock(
  admin: Admin,
  input: {
    organizationId: string;
    runId: string;
    status: "succeeded" | "partial" | "failed";
    summary?: Record<string, unknown>;
  }
): Promise<boolean> {
  const { data, error } = await admin.rpc("finish_omie_sync_run", {
    p_organization_id: input.organizationId,
    p_run_id: input.runId,
    p_status: input.status,
    p_summary: input.summary ?? {},
  });
  if (error) {
    console.error(JSON.stringify({
      event: "omie_sync_lock_finish_failed",
      organizationId: input.organizationId,
      runId: input.runId,
      code: error.code ?? "unknown",
    }));
    return false;
  }
  return data === true;
}
