import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveActors } from "@/lib/api/actor-names";
import { formatActorLabel } from "@/lib/actor-label";
import type { OmieRecord } from "@/lib/finance";
import { readAllRows } from "@/lib/api/read-all";

export const dynamic = "force-dynamic";

const DECISION_TYPES = new Set(["manual_match", "unmatch", "erp_match"]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type DecisionInput = {
  financialRecordId?: unknown;
  erpMovementId?: unknown;
  erpEvidenceType?: unknown;
  decisionType?: unknown;
  counterpartLabel?: unknown;
  justification?: unknown;
  evidenceTitleIds?: unknown;
};

export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(
    request,
    organizationId,
    ["owner", "admin", "operator", "viewer"],
    "reconciliation"
  );
  if (!guard.ok) return guard.response;

  // Paginação completa: o limite de 10000 era cortado em 1.000 pelo PostgREST
  // e o histórico acima disso sumia em silêncio (cap nomeado na auditoria
  // de regras). Teto de produto 10.000 com truncated honesto via sentinela.
  let decisions: Array<Record<string, any>> = [];
  let decisionsTruncated = false;
  try {
    const result = await readAllRows((from, to) => guard.ctx.supabase
      .from("reconciliation_decisions")
      .select("id, financial_record_id, erp_movement_id, payable_title_id, receivable_title_id, decision_type, counterpart_label, justification, actor_id, created_at, decision_sequence")
      .eq("organization_id", organizationId)
      .order("decision_sequence", { ascending: false })
      .range(from, to), { maxRows: 10000 });
    decisions = result.rows as Array<Record<string, any>>;
    decisionsTruncated = result.truncated;
  } catch (error) {
    console.error(JSON.stringify({
      event: "rsbuild_reconciliation_history_read_failed",
      organizationId,
      code: (error as { code?: string })?.code
    }));
    return NextResponse.json({ error: "reconciliation_history_unavailable" }, { status: 502 });
  }
  // Evidências em lotes: .in com milhares de ids estoura a URL do PostgREST.
  const chunked = async <T,>(ids: string[], load: (chunk: string[]) => PromiseLike<{ data: T[] | null; error: unknown }>) => {
    const rows: T[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await load(ids.slice(i, i + 200));
      if (error) throw error;
      rows.push(...(data ?? []));
    }
    return rows;
  };

  const erpIds = [...new Set(decisions
    .map((decision) => decision.erp_movement_id)
    .filter((id): id is string => typeof id === "string"))];
  const payableIds = [...new Set(decisions
    .map((decision) => decision.payable_title_id)
    .filter((id): id is string => typeof id === "string"))];
  const receivableIds = [...new Set(decisions
    .map((decision) => decision.receivable_title_id)
    .filter((id): id is string => typeof id === "string"))];

  let movementsById = new Map<string, {
    id: string; date: string; description: string; amount: number;
    direction: string; documentNumber?: string; category?: string;
  }>();

  if (erpIds.length) {
    let movements: Array<Record<string, any>>;
    try {
      movements = await chunked(erpIds, (chunk) => guard.ctx.supabase
        .from("erp_movements")
        .select("id, movement_date, description, amount_minor, direction, document_number, category")
        .eq("organization_id", organizationId)
        .in("id", chunk));
    } catch (movementsError) {
      console.error(JSON.stringify({
        event: "rsbuild_reconciliation_history_erp_read_failed",
        organizationId,
        code: (movementsError as { code?: string })?.code
      }));
      return NextResponse.json({ error: "reconciliation_history_unavailable" }, { status: 502 });
    }

    movementsById = new Map(movements.map((movement) => [movement.id, {
      id: movement.id,
      date: movement.movement_date,
      description: movement.description,
      amount: Number(movement.amount_minor) / 100,
      direction: movement.direction,
      documentNumber: movement.document_number ?? undefined,
      category: movement.category ?? undefined
    }]));
  }

  let payablesRows: Array<Record<string, any>> = [];
  let receivablesRows: Array<Record<string, any>> = [];
  try {
    [payablesRows, receivablesRows] = await Promise.all([
      chunked(payableIds, (chunk) => guard.ctx.supabase.from("payable_titles")
        .select("id, supplier_name, document_number, due_date, settlement_date, amount_minor, paid_amount_minor, category, status")
        .eq("organization_id", organizationId).in("id", chunk)),
      chunked(receivableIds, (chunk) => guard.ctx.supabase.from("receivable_titles")
        .select("id, customer_name, document_number, due_date, settlement_date, amount_minor, paid_amount_minor, category, status")
        .eq("organization_id", organizationId).in("id", chunk))
    ]);
  } catch {
    return NextResponse.json({ error: "reconciliation_history_unavailable" }, { status: 502 });
  }
  const titleEvidenceById = new Map<string, OmieRecord>();
  for (const row of payablesRows) {
    titleEvidenceById.set(row.id, {
      id: "payable_title:" + row.id, evidenceId: row.id, date: row.settlement_date ?? row.due_date,
      description: row.supplier_name || row.document_number || "Título a pagar",
      amount: Number(row.paid_amount_minor && row.paid_amount_minor > 0 ? row.paid_amount_minor : row.amount_minor) / 100,
      direction: "saída", documentNumber: row.document_number ?? undefined,
      category: row.category ?? undefined, evidenceType: "payable_title", status: row.status
    });
  }
  for (const row of receivablesRows) {
    titleEvidenceById.set(row.id, {
      id: "receivable_title:" + row.id, evidenceId: row.id, date: row.settlement_date ?? row.due_date,
      description: row.customer_name || row.document_number || "Título a receber",
      amount: Number(row.paid_amount_minor && row.paid_amount_minor > 0 ? row.paid_amount_minor : row.amount_minor) / 100,
      direction: "entrada", documentNumber: row.document_number ?? undefined,
      category: row.category ?? undefined, evidenceType: "receivable_title", status: row.status
    });
  }

  const actors = await resolveActors(createAdminClient(), organizationId, decisions.map((d) => d.actor_id));
  const history = decisions.map((decision) => ({
    id: decision.id,
    financialRecordId: decision.financial_record_id,
    erpMovementId: decision.erp_movement_id ?? decision.payable_title_id ?? decision.receivable_title_id,
    erpEvidenceType: decision.erp_movement_id ? "movement" : decision.payable_title_id ? "payable_title" : decision.receivable_title_id ? "receivable_title" : null,
    decisionType: decision.decision_type,
    counterpartLabel: decision.counterpart_label,
    justification: decision.justification,
    actorId: decision.actor_id,
    actorName: decision.actor_id ? actors.get(decision.actor_id)?.name ?? null : null,
    actorRole: decision.actor_id ? actors.get(decision.actor_id)?.role ?? null : null,
    actorLabel: decision.actor_id ? actors.get(decision.actor_id)?.label ?? formatActorLabel({}) : "Sistema",
    createdAt: decision.created_at,
    sequence: String(decision.decision_sequence),
    erpMovement: decision.erp_movement_id
      ? movementsById.get(decision.erp_movement_id) ?? null
      : decision.payable_title_id || decision.receivable_title_id
        ? titleEvidenceById.get(decision.payable_title_id ?? decision.receivable_title_id) ?? null
        : null
  }));

  return NextResponse.json({ decisions: history, count: history.length, truncated: decisionsTruncated }, {
    status: 200,
    headers: { "Cache-Control": "private, no-store" }
  });
}

export async function POST(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(
    request,
    organizationId,
    ["owner", "admin", "operator"],
    "reconciliation"
  );
  if (!guard.ok) return guard.response;
  const { userId } = guard.ctx;

  let body: { decisions?: DecisionInput[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const inputs = Array.isArray(body?.decisions) ? body.decisions : null;
  if (!inputs || inputs.length < 1 || inputs.length > 500) {
    return NextResponse.json({ error: "invalid_decisions_payload" }, { status: 400 });
  }

  const invalid = inputs.some((decision) => {
    const recordId = decision.financialRecordId;
    const erpId = decision.erpMovementId;
    const type = String(decision.decisionType);
    return !DECISION_TYPES.has(type)
      || typeof recordId !== "string" || !UUID_PATTERN.test(recordId)
      || (type !== "unmatch" && (
        typeof erpId !== "string" || !UUID_PATTERN.test(erpId)
        || !["movement", "payable_title", "receivable_title"].includes(String(decision.erpEvidenceType ?? "movement"))
      ))
      || (type === "unmatch" && erpId !== undefined && erpId !== null && erpId !== "")
      || (type === "unmatch" && decision.erpEvidenceType !== undefined && decision.erpEvidenceType !== null)
      || (decision.counterpartLabel !== undefined && decision.counterpartLabel !== null
        && typeof decision.counterpartLabel !== "string")
      || (decision.justification !== undefined && decision.justification !== null
        && typeof decision.justification !== "string")
      || (decision.evidenceTitleIds !== undefined && decision.evidenceTitleIds !== null
        && (!Array.isArray(decision.evidenceTitleIds)
          // Conjunto unitário é conjunto (DDA de um boleto só, título
          // liquidado exato): sem o 1, ele não tinha caminho nenhum.
          || decision.evidenceTitleIds.length < 1
          || decision.evidenceTitleIds.length > 50
          || decision.evidenceTitleIds.some(
            (id) => typeof id !== "string" || !UUID_PATTERN.test(id))
          || new Set(decision.evidenceTitleIds).size !== decision.evidenceTitleIds.length
          || type === "unmatch"
          || !["payable_title", "receivable_title"].includes(
            String(decision.erpEvidenceType ?? "movement"))));
  });
  if (invalid) {
    return NextResponse.json({ error: "invalid_decisions_payload" }, { status: 422 });
  }

  const normalized = inputs.map((decision) => ({
    financialRecordId: decision.financialRecordId as string,
    erpMovementId: typeof decision.erpMovementId === "string" ? decision.erpMovementId : null,
    erpEvidenceId: typeof decision.erpMovementId === "string" ? decision.erpMovementId : null,
    erpEvidenceType: typeof decision.erpEvidenceType === "string" ? decision.erpEvidenceType : "movement",
    decisionType: String(decision.decisionType),
    counterpartLabel: typeof decision.counterpartLabel === "string"
      ? decision.counterpartLabel.slice(0, 200)
      : null,
    justification: typeof decision.justification === "string"
      ? decision.justification.slice(0, 2000).trim()
      : null,
    evidenceTitleIds: Array.isArray(decision.evidenceTitleIds)
      ? decision.evidenceTitleIds
      : null
  }));

  const admin = createAdminClient();
  const { data: insertedCount, error } = await admin.rpc(
    "apply_reconciliation_decisions_trusted",
    {
      p_actor_id: userId,
      p_organization_id: organizationId,
      p_decisions: normalized
    }
  );

  if (error || typeof insertedCount !== "number") {
    console.error(JSON.stringify({
      event: "rsbuild_reconciliation_decisions_commit_failed",
      organizationId,
      code: error?.code ?? "invalid_rpc_response"
    }));
    const status = error?.code === "42501" ? 403
      : error?.code === "P0002" ? 404
      : error?.code === "22023" ? 422
      : error?.code === "23505" ? 409
      : 502;
    // Motivo nomeado para a tela: o operador precisa saber se já estava
    // decidido (retomada segura) ou se é falha de verdade.
    const rpcMessage = error?.message ?? "";
    const reason = rpcMessage.includes("title_already_conferenced")
      ? "Título já conferido contra outro movimento — o mesmo título não confere duas vezes. Confira o vínculo anterior ou desfaça a conferência dele."
      : rpcMessage.includes("conference_requires_settled_title")
        ? "Conferência só de título já liquidado no Omie. Título aberto/parcial se resolve executando a baixa, não conferindo."
        : rpcMessage.includes("conference_requires_exact_amount")
          ? "Conferência só exata ao centavo. Valor divergente vai para Revisão humana com direção, nunca vira conferência."
          : rpcMessage.includes("aggregate_movement_requires_set")
            ? "Movimento agregado não casa título a título: reconheça a natureza na trilha de agregados ou confira um conjunto de títulos liquidados somando exato."
            : rpcMessage.includes("movement_not_pending")
              ? "Movimento não está pendente (já conciliado ou ignorado) — decisão nova por cima duplicaria a conciliação. Desfaça a decisão/baixa existente ou reative o movimento antes."
              : rpcMessage.includes("title_has_active_settlement")
              ? "Título já tem baixa ativa registrada — outro movimento não confere contra ele. Confira a baixa existente."
              : error?.code === "23505"
      ? "Movimento já tem decisão ativa — provavelmente entrou numa confirmação anterior. Retomar não duplica."
      : error?.code === "P0002"
        ? "Movimento ou título não encontrado neste workspace."
        : error?.code === "22023"
          ? "Decisão fora dos padrões aceitos (vínculo ou justificativa inválidos)."
          : error?.code === "42501"
            ? "Sem permissão para registrar decisão neste workspace."
            : "Falha ao gravar a decisão no servidor. Retomar não duplica.";
    // Auditoria da falha: só código + quantidade, sem dado sensível
    // (sem ids de movimento/título, contraparte ou justificativa).
    // Fail-safe: recordAuditEvent já não lança, e o try/catch garante que
    // uma falha ao auditar nunca mascara nem troca o erro original.
    try {
      await recordAuditEvent({
        organizationId,
        actorId: userId,
        eventType: "reconciliation.decision_failed",
        entityType: "reconciliation_decision",
        entityId: null,
        metadata: { code: error?.code ?? "invalid_rpc_response", count: normalized.length }
      });
    } catch {
      // Auditoria indisponível: o erro original abaixo é a resposta.
    }
    return NextResponse.json({ error: "decisions_commit_failed", reason }, { status });
  }

  return NextResponse.json({ insertedCount }, {
    status: 201,
    headers: { "Cache-Control": "private, no-store" }
  });
}
