/**
 * POST /api/omie/settlement-events { organizationId, side, from, to }
 *
 * L2 — probe somente leitura da forma real de ListarMovimentos:
 * devolve só nomes/tipos de chave, contagens e cobertura dos eventos
 * parseados com campo provado. Não grava evento, não confirma baixa,
 * não escreve na Omie. É o passo que prova ID/conta/forma/total do
 * evento antes de congelar a extração (Plano Omie v2 §3.1).
 * Owner/admin apenas; gate Omie e auditoria como no sync de títulos.
 */
import "server-only";
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { requireOmieGate } from "@/lib/api/omie-gate";
import { resolveStoredOrgOmieCredentials } from "@/lib/erp-credentials-store";
import { recordAuditEvent } from "@/lib/api/audit";
import { executeOmieCall, omieCallAccountingSnapshot, runWithOmieCallAccounting } from "@/lib/omie/read-only-client";
import { OMIE_READ_ENDPOINTS } from "@/lib/omie/read-only-policy";
import {
  assignSettlementEventKeys,
  parseSettlementEvent,
  probeMovementShape,
  type SettlementSide,
} from "@/lib/omie/settlement-events";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function jsonError(status: number, error: string, detail: string) {
  return NextResponse.json({ error, detail }, { status, headers: { "Cache-Control": "no-store" } });
}

async function handleProbe(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return jsonError(403, "origin_forbidden", "Origem não autorizada.");
  }
  const body = await request.json().catch(() => null);
  const organizationId = String(body?.organizationId ?? "");
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin"], "reconciliation");
  if (!guard.ok) return guard.response;
  const gate = await requireOmieGate(guard.ctx, organizationId);
  if (gate) return gate;

  const side: SettlementSide = body?.side === "payable" ? "payable" : "receivable";
  const from = String(body?.from ?? "01/11/2026");
  const to = String(body?.to ?? "31/12/2026");
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(from) || !/^\d{2}\/\d{2}\/\d{4}$/.test(to)) {
    return jsonError(400, "invalid_period", "Período deve ser dd/mm/aaaa.");
  }

  let credentials: Awaited<ReturnType<typeof resolveStoredOrgOmieCredentials>>;
  try {
    credentials = await resolveStoredOrgOmieCredentials(organizationId);
  } catch {
    return jsonError(503, "omie_credentials_unavailable", "Não foi possível acessar as credenciais Omie deste workspace.");
  }
  if (!credentials) {
    return jsonError(503, "omie_credentials_not_configured", "Configure e valide as credenciais Omie em Governança & Identidade → Integrações ERP.");
  }

  // Probe enxuto: até 3 páginas do recorte bastam para a forma da
  // resposta; consumo Omie é recurso escasso e fica auditado.
  const movements: unknown[] = [];
  let totalPages = 1;
  for (let page = 1; page <= Math.min(3, totalPages); page++) {
    const payload = await executeOmieCall<Record<string, unknown>>({
      credentials,
      path: OMIE_READ_ENDPOINTS.movements.path,
      call: OMIE_READ_ENDPOINTS.movements.call,
      param: [{
        nPagina: page,
        nRegPorPagina: 100,
        cNatureza: side === "payable" ? "P" : "R",
        cTpLancamento: side === "payable" ? "CP" : "CR",
        dDtPagtoDe: from,
        dDtPagtoAte: to,
      }],
    });
    const list = Array.isArray(payload.movimentos) ? payload.movimentos : [];
    movements.push(...list);
    totalPages = Math.max(1, Math.trunc(Number(payload.nTotPaginas ?? payload.total_de_paginas)) || 1);
    if (!list.length) break;
  }

  const probe = probeMovementShape(movements);
  const events = assignSettlementEventKeys(
    movements
      .map((movement) => parseSettlementEvent(side, movement))
      .filter((event) => event !== null)
  );
  const coverage = {
    movements: movements.length,
    events: events.length,
    eventsWithDate: events.filter((event) => event.settlementDate).length,
    titlesWithEvent: new Set(events.map((event) => event.omieTitleId)).size,
    withInterest: events.filter((event) => event.interestMinor > 0).length,
    withFine: events.filter((event) => event.fineMinor > 0).length,
    withDiscount: events.filter((event) => event.discountMinor > 0).length,
    distinctEventKeys: new Set(events.map((event) => event.eventKey)).size,
    totalPages,
    pagesRead: Math.min(3, totalPages),
  };

  await recordAuditEvent({
    organizationId,
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.userEmail,
    eventType: "integration.omie_settlement_events_probe",
    entityType: "organization_erp_credentials",
    entityId: `${organizationId}:omie`,
    metadata: { side, period: { de: from, ate: to }, coverage, candidates: probe.candidates, omieCalls: omieCallAccountingSnapshot() },
  });

  return NextResponse.json(
    { ok: true, mode: "settlement-events-probe", side, period: { de: from, ate: to }, coverage, probe },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  return runWithOmieCallAccounting(() => handleProbe(request));
}
