import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { runDailyAudits } from "@/lib/rubi-whatsapp-daily-audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Auditoria diária da Rubi do Workspace — 1x/dia após o despertar da Rubi Central.
 * Horário por workspace é respeitado como piso (config local_time);
 * dedupe por organização/dia no evento de auditoria. Fail-closed sem
 * CRON_SECRET. Nada executa.
 */
export async function GET(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const results = await runDailyAudits();
  return NextResponse.json(
    { ok: true, results: results.map((r) => ({ outcome: r.outcome, recipients: r.recipients, anomalies: r.anomalies.length })), executes: false },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
