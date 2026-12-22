import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildFeeScheduleGovernanceRow } from "@/lib/bank-fees";

export const dynamic = "force-dynamic";

/**
 * Governança das taxas bancárias contratadas (bank_fee_schedules).
 * Leitura da trilha fica em aggregate-trail (operador); aqui só owner/admin
 * informa ou retira o percentual contratado. Sem percentual a linha volta
 * a observed e a conferência automática desliga — nunca inventar taxa.
 * Escrita via service role: authenticated não tem insert/update na tabela.
 */
export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin"], "finance");
  if (!guard.ok) return guard.response;
  const { data, error } = await guard.ctx.supabase
    .from("bank_fee_schedules")
    .select("institution_code,institution_name,operation,fee_kind,fee_amount_minor,fee_percent,fee_cap_minor,source,notes,updated_at")
    .eq("organization_id", organizationId)
    .eq("is_active", true);
  if (error) return NextResponse.json({ error: "fee_schedules_unavailable" }, { status: 502 });
  return NextResponse.json(
    {
      schedules: (data ?? []).map((row: any) => ({
        institutionCode: row.institution_code,
        institutionName: row.institution_name,
        operation: row.operation,
        feeKind: row.fee_kind,
        feeAmountMinor: row.fee_amount_minor,
        feePercent: row.fee_percent === null ? null : Number(row.fee_percent),
        feeCapMinor: row.fee_cap_minor,
        source: row.source,
        notes: row.notes,
        updatedAt: row.updated_at
      }))
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export async function PUT(request: Request) {
  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const organizationId = typeof body?.organizationId === "string" ? body.organizationId : "";
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin"], "finance");
  if (!guard.ok) return guard.response;

  const row = buildFeeScheduleGovernanceRow({
    institutionCode: body?.institutionCode,
    operation: body?.operation,
    feePercent: body?.feePercent ?? null,
    notes: body?.notes
  });
  if (!row) return NextResponse.json({ error: "invalid_fee_schedule" }, { status: 400 });

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("bank_fee_schedules")
    .upsert(
      { organization_id: organizationId, ...row, updated_at: new Date().toISOString() },
      { onConflict: "organization_id,institution_code,operation" }
    )
    .select("institution_code,operation,fee_kind,fee_percent,source,notes,updated_at")
    .single();
  if (error || !data) {
    return NextResponse.json({ error: "fee_schedule_save_failed" }, { status: 502 });
  }

  await recordAuditEvent({
    organizationId,
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.userEmail,
    eventType:
      row.source === "contract"
        ? "reconciliation.fee_schedule_contracted"
        : "reconciliation.fee_schedule_observed",
    entityType: "bank_fee_schedule",
    entityId: `${row.institution_code}:${row.operation}`,
    metadata: {
      institutionCode: row.institution_code,
      operation: row.operation,
      feeKind: row.fee_kind,
      feePercent: row.fee_percent,
      source: row.source,
      notes: row.notes
    }
  }).catch(() => undefined);

  return NextResponse.json({
    schedule: {
      institutionCode: data.institution_code,
      operation: data.operation,
      feeKind: data.fee_kind,
      feePercent: data.fee_percent === null ? null : Number(data.fee_percent),
      source: data.source,
      notes: data.notes,
      updatedAt: data.updated_at
    }
  });
}
