/**
 * POST /api/pricing/proposals/[id] { organizationId, action, note? }
 * action: approve | reject | cancel | execute
 *
 * Decisão por alçada com segregação (quem propôs não decide), pela regra
 * única de lib/pricing/price-approval. Aprovado ≠ executado: aprovar
 * registra decisão + auditoria e não muda preço em lugar nenhum — nem no
 * Omie (nunca escrevemos lá), nem no registro local. "execute" só marca
 * que o preço aprovado foi aplicado manualmente no Omie.
 * Transição guardada pelo status atual (update condicional): duas
 * decisões simultâneas não passam as duas.
 */
import "server-only";
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditEvent } from "@/lib/api/audit";
import {
  proposalActionAllowed,
  serializeProposal,
  type ProposalAction,
  type PriceProposalStatus,
  type ApproverRole,
} from "@/lib/pricing/price-approval";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };
const ACTIONS: ProposalAction[] = ["approve", "reject", "cancel", "execute"];
const NEXT_STATUS: Record<ProposalAction, PriceProposalStatus> = {
  approve: "approved",
  reject: "rejected",
  cancel: "cancelled",
  execute: "executed",
};
const EVENT_TYPE: Record<ProposalAction, string> = {
  approve: "pricing.price_proposal_approved",
  reject: "pricing.price_proposal_rejected",
  cancel: "pricing.price_proposal_cancelled",
  execute: "pricing.price_proposal_executed",
};

function jsonError(status: number, error: string, detail: string) {
  return NextResponse.json({ error, detail }, { status, headers: noStore });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const organizationId = String(body?.organizationId ?? "");
  const action = String(body?.action ?? "") as ProposalAction;
  const note = body?.note ? String(body.note).trim() : null;
  if (!ACTIONS.includes(action)) {
    return jsonError(400, "invalid_action", "Ação inválida: use approve, reject, cancel ou execute.");
  }
  const guard = await requireOrgContext(
    request, organizationId,
    ["owner", "admin", "operator"], "finance"
  );
  if (!guard.ok) return guard.response;

  const admin = createAdminClient();
  const { data: proposal, error: readError } = await admin
    .from("price_change_proposals")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("id", id)
    .maybeSingle();
  if (readError) return jsonError(500, "proposal_read_failed", "Não foi possível ler a proposta.");
  if (!proposal) return jsonError(404, "proposal_not_found", "Proposta não encontrada nesta organização.");

  const verdict = proposalActionAllowed(
    action,
    {
      status: String(proposal.status) as PriceProposalStatus,
      proposedBy: String(proposal.proposed_by),
      requiredRole: String(proposal.required_role) as ApproverRole,
    },
    { userId: guard.ctx.userId, role: guard.ctx.role }
  );
  if (!verdict.allowed) return jsonError(403, "action_not_allowed", verdict.reason);

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status: NEXT_STATUS[action] };
  if (action === "approve" || action === "reject") {
    patch.decided_by = guard.ctx.userId;
    patch.decided_at = now;
    patch.decision_note = note;
  } else if (action === "execute") {
    patch.executed_by = guard.ctx.userId;
    patch.executed_at = now;
    patch.execution_note = note;
  } else if (note) {
    patch.decision_note = note;
  }

  // Update condicional no status lido: corrida de decisão perde com 409.
  const { data: updated, error: updateError } = await admin
    .from("price_change_proposals")
    .update(patch)
    .eq("organization_id", organizationId)
    .eq("id", id)
    .eq("status", String(proposal.status))
    .select("*")
    .maybeSingle();
  if (updateError) return jsonError(500, "proposal_update_failed", "Não foi possível registrar a decisão.");
  if (!updated) {
    return jsonError(409, "proposal_state_changed",
      "A proposta mudou de estado enquanto você decidia: recarregue a fila antes de decidir de novo.");
  }

  await recordAuditEvent({
    organizationId,
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.userEmail,
    eventType: EVENT_TYPE[action],
    entityType: "price_change_proposal",
    entityId: id,
    metadata: {
      omieCode: String(proposal.omie_code),
      tableCode: proposal.table_code == null ? null : String(proposal.table_code),
      tableName: proposal.table_name == null ? null : String(proposal.table_name),
      currentPriceMinor: Number(proposal.current_price_minor),
      proposedPriceMinor: Number(proposal.proposed_price_minor),
      requiredRole: String(proposal.required_role),
      actorRole: guard.ctx.role,
      proposedBy: String(proposal.proposed_by),
      fromStatus: String(proposal.status),
      toStatus: NEXT_STATUS[action],
      note,
      omieWrite: false,
      priceChangedBySystem: false,
    },
  });

  return NextResponse.json(
    { proposal: serializeProposal(updated as Record<string, unknown>) },
    { headers: noStore }
  );
}
