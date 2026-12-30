import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  omieCallAccountingSnapshot,
  runWithOmieCallAccounting,
} from "@/lib/omie/read-only-client";
import { claimOmieSyncLock, finishOmieSyncLock } from "@/lib/api/omie-sync-lock";
import { OMIE_PROVENANCE_ADAPTER_VERSION } from "@/lib/omie/extraction-provenance";

/**
 * Chamada Omie fora da sincronização só existe como exceção declarada e
 * auditada (lote 2 auditoria 2026-12-28): validação de credencial antes
 * de ela existir salva — sem credencial salva não há sync que a valide.
 * Mesmo assim: fila (sync em andamento segura), cooldown, auditoria
 * fail-closed ANTES da chamada e desfecho auditado com contabilidade.
 * Sem trilha durável, nenhuma consulta sai para o Omie.
 */
export const OMIE_CREDENTIAL_VALIDATION_EXCEPTION =
  "credential_validation_before_storage";

const VALIDATION_COOLDOWN_MS = 60_000;

type Admin = ReturnType<typeof createAdminClient>;

async function insertAuditFailClosed(
  admin: Admin,
  input: {
    organizationId: string;
    actorId: string;
    actorEmail?: string | null;
    eventType: string;
    metadata: Record<string, unknown>;
  }
): Promise<boolean> {
  const { error } = await admin.from("audit_events").insert({
    organization_id: input.organizationId,
    actor_id: input.actorId,
    event_type: input.eventType,
    entity_type: "organization_erp_credentials",
    entity_id: `${input.organizationId}:omie`,
    actor_kind: "user",
    metadata: {
      ...input.metadata,
      ...(input.actorEmail ? { actorEmail: input.actorEmail } : {}),
    },
  });
  if (error) {
    console.error(JSON.stringify({
      event: "omie_call_audit_write_failed",
      organizationId: input.organizationId,
      eventType: input.eventType,
      code: error.code,
    }));
    return false;
  }
  return true;
}

export type AuditedOmieCallResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: number; error: string; detail: string; cause?: unknown };

/**
 * Executa uma chamada Omie de exceção declarada com fila/cooldown/auditoria.
 * `call` é a única consulta permitida (somente leitura, allowlist do cliente).
 */
export async function runAuditedOmieExceptionCall<T>(input: {
  organizationId: string;
  actorId: string;
  actorEmail?: string | null;
  exception: string;
  operation: string;
  call: () => Promise<T>;
}): Promise<AuditedOmieCallResult<T>> {
  const admin = createAdminClient();
  const startedAt = new Date();

  // Fila única no banco: sincronização em andamento (qualquer modo,
  // qualquer instância) segura a chamada lateral, e vice-versa.
  const claim = await claimOmieSyncLock(admin, {
    organizationId: input.organizationId,
    mode: "credential_validation",
    actorId: input.actorId,
    adapterVersion: OMIE_PROVENANCE_ADAPTER_VERSION,
    summary: { exception: input.exception, operation: input.operation },
  });
  if (!claim.ok) {
    return { ok: false, status: claim.status, error: claim.error, detail: claim.detail };
  }
  const lockRunId = claim.runId;
  const finishLock = async (status: "succeeded" | "failed") => {
    await finishOmieSyncLock(admin, {
      organizationId: input.organizationId,
      runId: lockRunId,
      status,
      summary: { exception: input.exception, operation: input.operation },
    });
  };

  // Cooldown da exceção: validar de novo em seguida só consome a Omie.
  const { data: lastValidation, error: lastError } = await admin
    .from("audit_events")
    .select("occurred_at")
    .eq("organization_id", input.organizationId)
    .eq("event_type", "integration.omie_credential_validation_started")
    .order("occurred_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lastError) {
    await finishLock("failed");
    return {
      ok: false, status: 503, error: "omie_call_audit_unavailable",
      detail: "Não foi possível confirmar a auditoria Omie. Nenhuma consulta foi enviada ao Omie.",
    };
  }
  if (
    lastValidation?.occurred_at &&
    startedAt.getTime() - new Date(String(lastValidation.occurred_at)).getTime() <
      VALIDATION_COOLDOWN_MS
  ) {
    await finishLock("failed");
    return {
      ok: false, status: 429, error: "omie_validation_cooldown",
      detail: "Validação Omie feita há menos de 1 minuto. Aguarde para validar de novo.",
    };
  }

  const audited = await insertAuditFailClosed(admin, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    eventType: "integration.omie_credential_validation_started",
    metadata: { exception: input.exception, operation: input.operation },
  });
  if (!audited) {
    await finishLock("failed");
    return {
      ok: false, status: 503, error: "omie_call_audit_unavailable",
      detail: "Não foi possível gravar a auditoria da validação. Nenhuma consulta foi enviada ao Omie.",
    };
  }

  let failureAccounting: ReturnType<typeof omieCallAccountingSnapshot> = null;
  try {
    const value = await runWithOmieCallAccounting(async () => {
      let result: T;
      try {
        result = await input.call();
      } catch (err) {
        failureAccounting = omieCallAccountingSnapshot();
        throw err;
      }
      const outcomeAudited = await insertAuditFailClosed(admin, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        actorEmail: input.actorEmail,
        eventType: "integration.omie_credential_validation_succeeded",
        metadata: {
          exception: input.exception,
          operation: input.operation,
          omieCalls: omieCallAccountingSnapshot(),
        },
      });
      if (!outcomeAudited) {
        throw new Error("omie_call_audit_unavailable");
      }
      return result;
    });
    await finishLock("succeeded");
    return { ok: true, value };
  } catch (cause) {
    await finishLock("failed");
    await insertAuditFailClosed(admin, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      actorEmail: input.actorEmail,
      eventType: "integration.omie_credential_validation_failed",
      metadata: {
        exception: input.exception,
        operation: input.operation,
        code: cause instanceof Error ? cause.message.slice(0, 200) : "unknown",
        omieCalls: failureAccounting,
      },
    });
    if (cause instanceof Error && cause.message === "omie_call_audit_unavailable") {
      return {
        ok: false, status: 503, error: "omie_call_audit_unavailable",
        detail: "A validação respondeu, mas a auditoria do desfecho falhou; nada foi salvo como verificado.",
        cause,
      };
    }
    return {
      ok: false, status: 422, error: "omie_verification_failed",
      detail: "Falha ao validar credenciais na API Omie.", cause,
    };
  }
}
