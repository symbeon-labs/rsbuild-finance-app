import "server-only";
import { getAdminClient } from "./supabase/admin";
import { createWhatsAppPorts } from "./rubi-whatsapp-service";
import { ACKNOWLEDGED_AGGREGATE_CATEGORY_LIKE } from "./reconciled-counter";
import { dailyAuditAnomalies, formatDailyAuditSummary, isDailyAuditDue, whatsappConfigFromEnv, type DailyAuditFacts } from "./rubi-whatsapp";

/**
 * Auditoria diária determinística da Rubi do Workspace: fato primeiro, sem gastar
 * inteligência. Grava na auditoria/memória do workspace, escalona anomalia
 * à Rubi Central como agregado e envia resumo curto só a telefones ativos com escopo
 * auditoria_diaria. Nada executa; achado vira proposta/revisão na plataforma.
 * QA primeiro: organização fora de QA é recusada.
 */

export interface DailyAuditRunResult {
  organizationId: string;
  outcome: "sent" | "recorded" | "already_ran" | "refused_environment" | "not_due" | "disabled" | "failed";
  recipients: number;
  anomalies: string[];
}

export async function runDailyAudits(now: Date = new Date()): Promise<DailyAuditRunResult[]> {
  const admin = getAdminClient();
  if (!admin) return [];
  const { data: configs } = await admin.from("rubi_whatsapp_daily_audit_config")
    .select("organization_id, enabled, local_time, timezone, organizations!inner(slug, execution_environment)")
    .limit(100);
  const results: DailyAuditRunResult[] = [];
  const dayKey = now.toISOString().slice(0, 10);
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const config = whatsappConfigFromEnv(process.env);
  const ports = config ? createWhatsAppPorts(config) : null;

  for (const row of configs ?? []) {
    const organizationId = row.organization_id as string;
    const org = Array.isArray(row.organizations) ? row.organizations[0] : row.organizations;
    const slug = String(org?.slug ?? "");
    const isQa = slug.endsWith("_qa") || slug.startsWith("rsbuild_qa_") || org?.execution_environment === "qa";
    if (!row.enabled) { results.push({ organizationId, outcome: "disabled", recipients: 0, anomalies: [] }); continue; }
    if (!isQa) { results.push({ organizationId, outcome: "refused_environment", recipients: 0, anomalies: [] }); continue; }
    if (!isDailyAuditDue(now, String(row.local_time ?? "09:30"), String(row.timezone ?? "America/Bahia"))) {
      results.push({ organizationId, outcome: "not_due", recipients: 0, anomalies: [] }); continue;
    }
    // Dedupe: um evento por organização/dia — sem duplicar despertar.
    const { data: already } = await admin.from("audit_events")
      .select("id").eq("organization_id", organizationId)
      .eq("event_type", "rubi.whatsapp.daily_audit")
      .eq("entity_id", `auditoria_diaria_${dayKey}`).limit(1).maybeSingle();
    if (already) { results.push({ organizationId, outcome: "already_ran", recipients: 0, anomalies: [] }); continue; }

    const count = async (table: string, apply: (q: any) => any) => {
      const { count: total } = await apply(
        admin.from(table).select("id", { count: "exact", head: true }).eq("organization_id", organizationId)
      );
      return total ?? 0;
    };
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const [questions, refusals, archived, duplicated, proposalsPending, proposalsOld,
      decisions, pendingMovements, reconciledStatus, aggregates] = await Promise.all([
      count("rubi_whatsapp_messages", (q) => q.gte("created_at", since).eq("status", "answered")),
      count("rubi_whatsapp_messages", (q) => q.gte("created_at", since).like("status", "refused%")),
      count("rubi_whatsapp_messages", (q) => q.gte("created_at", since).eq("status", "archived")),
      count("rubi_whatsapp_messages", (q) => q.gte("created_at", since).eq("status", "duplicate")),
      count("agent_action_proposals", (q) => q.eq("status", "pending")),
      count("agent_action_proposals", (q) => q.eq("status", "pending").lt("requested_at", sevenDaysAgo)),
      count("reconciliation_decisions", (q) => q.gte("created_at", since)),
      count("financial_records", (q) => q.eq("status", "pendente")),
      count("financial_records", (q) => q.eq("status", "conciliado")),
      count("financial_records", (q) => q.eq("status", "ignorado").like("category", ACKNOWLEDGED_AGGREGATE_CATEGORY_LIKE))
    ]);
    const reconciledMovements = reconciledStatus + aggregates;
    const facts: DailyAuditFacts = {
      dateLabel: dayKey, whatsappQuestions: questions, whatsappRefusals: refusals,
      filesArchived: archived, filesDuplicated: duplicated,
      proposalsPending, proposalsOlderThan7Days: proposalsOld,
      operatorDecisions: decisions, pendingMovements, reconciledMovements
    };
    const anomalies = dailyAuditAnomalies(facts);
    const summary = formatDailyAuditSummary(facts);

    const { error: auditError } = await admin.from("audit_events").insert({
      organization_id: organizationId, actor_id: null,
      event_type: "rubi.whatsapp.daily_audit", entity_type: "rubi_whatsapp",
      entity_id: `auditoria_diaria_${dayKey}`,
      metadata: { ...facts, anomalies, executes: false }, actor_kind: "agent"
    });
    if (auditError) { results.push({ organizationId, outcome: "failed", recipients: 0, anomalies }); continue; }

    // Escalação à Rubi Central como agregado, sem detalhe cru do cliente.
    if (anomalies.length) {
      const { data: mother } = await admin.from("organizations")
        .select("id").eq("slug", "rsbuild").maybeSingle();
      if (mother) {
        await admin.from("audit_events").insert({
          organization_id: mother.id, actor_id: null,
          event_type: "rubi.workspace.escalation", entity_type: "rubi_whatsapp",
          entity_id: `auditoria_diaria_${dayKey}`,
          metadata: { workspaceSlug: slug, anomalyCount: anomalies.length, executes: false },
          actor_kind: "agent"
        });
      }
    }

    let recipients = 0;
    if (ports) {
      const { data: identities } = await admin.from("rubi_whatsapp_identities")
        .select("phone_e164, scopes").eq("organization_id", organizationId)
        .eq("status", "active").limit(50);
      for (const identity of identities ?? []) {
        if (!Array.isArray(identity.scopes) || !identity.scopes.includes("auditoria_diaria")) continue;
        if (await ports.sendText(identity.phone_e164, summary)) recipients += 1;
      }
    }
    results.push({ organizationId, outcome: recipients ? "sent" : "recorded", recipients, anomalies });
  }
  return results;
}
