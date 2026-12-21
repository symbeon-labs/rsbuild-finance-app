import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { createAdminClient } from "@/lib/supabase/admin";
import { AGGREGATE_CATEGORY_PREFIX } from "@/lib/aggregate-trail";
import { AGGREGATE_NATURES, classifyMovementNature } from "@/lib/movement-nature";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_GROUP = 2000;

/** Tabelas de tarifa da organização para a conferência da trilha. */
export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(
    request,
    organizationId,
    ["owner", "admin", "operator", "viewer"],
    ["finance", "reconciliation"]
  );
  if (!guard.ok) return guard.response;
  const { data, error } = await guard.ctx.supabase
    .from("bank_fee_schedules")
    .select("institution_code,institution_name,operation,fee_kind,fee_amount_minor,fee_percent,fee_cap_minor,source,notes")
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
        notes: row.notes
      }))
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

/**
 * Decisão do operador sobre um GRUPO de agregados.
 * acknowledge: reconhece a natureza agregada e tira o grupo da fila
 * título a título (status ignorado + categoria da trilha). Não é baixa,
 * não confere taxa, não liquida cartão/lote e não toca em título.
 * reopen: desfaz o reconhecimento e o grupo volta para a fila.
 */
export async function POST(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(
    request,
    organizationId,
    ["owner", "admin", "operator"],
    ["finance", "reconciliation"]
  );
  if (!guard.ok) return guard.response;

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const recordIds: unknown = body?.recordIds;
  const decision: unknown = body?.decision;
  const justification =
    typeof body?.justification === "string" ? body.justification.trim().slice(0, 2000) : "";
  if (
    !Array.isArray(recordIds) ||
    recordIds.length < 1 ||
    recordIds.length > MAX_GROUP ||
    recordIds.some((id) => typeof id !== "string" || !UUID.test(id)) ||
    new Set(recordIds).size !== recordIds.length ||
    (decision !== "acknowledge" && decision !== "reopen") ||
    (decision === "acknowledge" && !justification)
  ) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }

  const admin = createAdminClient();
  const records: any[] = [];
  for (let i = 0; i < recordIds.length; i += 500) {
    const { data, error } = await admin
      .from("financial_records")
      .select("id,description,status,category,amount_minor")
      .eq("organization_id", organizationId)
      .in("id", recordIds.slice(i, i + 500));
    if (error) return NextResponse.json({ error: "records_unavailable" }, { status: 502 });
    records.push(...(data ?? []));
  }
  if (records.length !== recordIds.length) {
    return NextResponse.json({ error: "records_not_found" }, { status: 404 });
  }

  const natures = new Set(records.map((r) => classifyMovementNature(r.description ?? "")));
  const eligible = records.every((record) => {
    const nature = classifyMovementNature(record.description ?? "");
    if (!AGGREGATE_NATURES.has(nature) || nature === "transferencia_interna") return false;
    return decision === "acknowledge"
      ? record.status === "pendente"
      : record.status === "ignorado" &&
          String(record.category ?? "").startsWith(AGGREGATE_CATEGORY_PREFIX);
  });
  if (!eligible || natures.size !== 1) {
    return NextResponse.json({ error: "group_not_eligible" }, { status: 422 });
  }
  const nature = [...natures][0];
  const totalMinor = records.reduce((acc, r) => acc + Math.abs(Number(r.amount_minor ?? 0)), 0);

  for (let i = 0; i < recordIds.length; i += 500) {
    const chunk = recordIds.slice(i, i + 500);
    const { error } =
      decision === "acknowledge"
        ? await admin
            .from("financial_records")
            .update({ status: "ignorado", category: `${AGGREGATE_CATEGORY_PREFIX}: ${nature}` })
            .eq("organization_id", organizationId)
            .in("id", chunk)
            .eq("status", "pendente")
        : await admin
            .from("financial_records")
            .update({ status: "pendente", category: "Não classificado" })
            .eq("organization_id", organizationId)
            .in("id", chunk)
            .eq("status", "ignorado");
    if (error) return NextResponse.json({ error: "update_failed" }, { status: 500 });
  }

  await recordAuditEvent({
    organizationId,
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.userEmail,
    eventType:
      decision === "acknowledge"
        ? "reconciliation.aggregate_acknowledged"
        : "reconciliation.aggregate_reopened",
    entityType: "financial_record",
    entityId: recordIds[0],
    metadata: {
      nature,
      count: records.length,
      totalMinor,
      justification: justification || null,
      recordIds,
      settlementCreated: false
    }
  }).catch(() => undefined);

  return NextResponse.json({ ok: true, decision, nature, count: records.length, totalMinor });
}
