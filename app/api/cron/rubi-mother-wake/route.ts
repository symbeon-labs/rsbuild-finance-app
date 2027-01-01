import { NextResponse } from "next/server";
import { guardCronRequest } from "@/lib/cron-auth";
import { runMotherDecisionFlow } from "@/lib/mother-decision-flow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Despertar programado da Rubi mãe — 1x/dia às 11:40 UTC (08:40
 * America/Bahia), frequência válida e barata para o plano atual: fato
 * igual ao último despertar não chama inteligência nenhuma. Protegido
 * por CRON_SECRET, fail-closed se ausente/divergente.
 */
export async function GET(request: Request) {
  if (guardCronRequest(request, "/api/cron/rubi-mother-wake")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const result = await runMotherDecisionFlow({ origin: "cron" });
  return NextResponse.json(
    {
      ok: result.ok,
      outcome: result.outcome,
      reason: result.reason,
      consultedIntelligences: result.consultedIntelligences,
      proposalId: result.proposalRecord?.id ?? null,
      executes: false
    },
    { status: result.ok ? 200 : 502, headers: { "Cache-Control": "no-store" } }
  );
}
