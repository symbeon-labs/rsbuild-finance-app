import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { runMotherDecisionFlow } from "@/lib/mother-decision-flow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Despertar programado da Rubi mãe — 1x/dia às 12:15 UTC (09:15
 * America/Bahia), frequência válida e barata para o plano atual: fato
 * igual ao último despertar não chama inteligência nenhuma. Protegido
 * por CRON_SECRET, fail-closed se ausente/divergente.
 */
export async function GET(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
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
