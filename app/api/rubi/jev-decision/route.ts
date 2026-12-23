import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { consumeRateLimit } from "@/lib/api/rate-limit";
import { parseExecutionEnvironment } from "@/lib/rubi-execution/policy";
import { createRubiPort, readRubiGrant, type RubiUserDb } from "@/lib/rubi-execution/supabase-port";
import { consultJevAfterDeterministic } from "@/lib/rubi-execution/jev-decisor";
import { resolveOrgJevCredential } from "@/lib/agent-api-credentials-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Jev depois do motor determinístico, nas mãos da Rubi (QA primeiro).
 *
 * O diagnóstico determinístico roda no servidor (contagens da mesa); o Jev
 * recebe só esse resumo anonimizado e propõe a próxima ação. Nada executa:
 * a proposta volta para o operador aprovar na mesa. Fail-closed sem chave
 * verificada no cofre, fora do QA ou sem capability no grant.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  }
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  if (!consumeRateLimit(`${user.id}:/api/rubi/jev-decision`, 20)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const body = await request.json().catch(() => null) as {
    organizationId?: unknown;
    month?: unknown;
  } | null;
  const organizationId = String(body?.organizationId ?? "");
  const month = String(body?.month ?? "");
  if (!UUID.test(organizationId) || !MONTH.test(month)) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }

  const membership = await supabase
    .from("organization_memberships")
    .select("role, organizations!inner(slug, execution_environment)")
    .eq("organization_id", organizationId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (membership.error || !membership.data) {
    return NextResponse.json({ error: "organization_forbidden" }, { status: 403 });
  }
  const relation = membership.data.organizations as unknown as
    | { slug?: string; execution_environment?: string }
    | Array<{ slug?: string; execution_environment?: string }>;
  const organization = Array.isArray(relation) ? relation[0] : relation;
  const environment = parseExecutionEnvironment(organization?.execution_environment);

  const db = supabase as unknown as RubiUserDb;
  const grant = await readRubiGrant(db, organizationId).catch(() => null);
  const capabilities = grant?.status === "active" ? grant.capabilities : [];

  // Motor determinístico primeiro: contagens reais da mesa, no servidor.
  const port = createRubiPort(db, organizationId);
  const audit = await port.reconciliationAudit(month).catch(() => null);
  if (!audit) {
    return NextResponse.json(
      { ok: false, reason: "diagnostico_indisponivel", proposal: null },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const credential = await resolveOrgJevCredential(organizationId);
  const decision = await consultJevAfterDeterministic({
    apiKey: credential?.apiKey ?? null,
    model: credential?.model,
    environment,
    capabilities,
    summary: { month, ...audit },
    signal: AbortSignal.timeout(15_000)
  });

  // Auditoria da consulta (sem conteúdo financeiro): quem, onde, desfecho.
  try {
    await supabase.rpc("record_rubi_tool_audit", {
      p_organization_id: organizationId,
      p_event_type: decision.ok ? "rubi.tool.read" : "rubi.tool.rejected",
      p_tool_name: "jev_decisor",
      p_metadata: {
        params: { month },
        result: decision.ok
          ? { action: decision.proposal.action, confidence: decision.proposal.confidence }
          : { reason: decision.reason }
      }
    });
  } catch {
    // Auditoria é best-effort aqui; a proposta continua só proposta.
  }

  return NextResponse.json(
    {
      ok: decision.ok,
      model: decision.model,
      proposal: decision.ok ? decision.proposal : null,
      reason: decision.ok ? null : decision.reason,
      deterministic: audit
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
