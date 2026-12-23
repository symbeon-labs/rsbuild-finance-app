"use client";

import { formatDateTimePtBr } from "@/lib/date-format";
import { RubiCommandCenter } from "@/app/components/ai/rubi-command-center";
import { AGENT_BRAIN_STATE_LABEL, consumptionRatio, deriveAgentBrainState } from "@/lib/agent-brain";
import {
  AGENT_CREDENTIAL_DEFAULT_MODELS,
  credentialSaveNotice,
  nextCredentialModel
} from "@/lib/agent-credential-form";

import { useCallback, useEffect, useState } from "react";

type Agent = {
  id: string;
  slug: string;
  displayName: string;
  description: string | null;
  kind: string;
  status: string;
  version: string;
  capabilities: string[];
  protocol: string;
  createdAt: string;
};

type Grant = {
  id: string;
  agentId: string;
  agentName: string | null;
  organizationId: string;
  organizationName: string | null;
  capabilities: string[];
  status: string;
  dailyTokenBudget?: number | null;
  expiresAt?: string | null;
  accessMode?: string | null;
  entitledEnvironments?: string[] | null;
  createdAt: string;
};

type Brain = {
  usageByOrganization: Record<string, { today: number; last7d: number }>;
  memoryByOrganization: Record<string, { total: number; lastAt: string | null }>;
  recentEvents: Array<{ organizationId: string; eventType: string; occurredAt: string; actorKind: string | null; agentId: string | null }>;
} | null;

type Proposal = {
  id: string;
  agentId: string;
  agentName: string | null;
  organizationId: string;
  organizationName: string | null;
  actionType: string;
  title: string;
  summary: string | null;
  payload: Record<string, unknown>;
  status: "pending" | "approved" | "rejected" | "expired" | "executed";
  requestedAt: string;
  decidedAt: string | null;
  decisionReason: string | null;
};

type Organization = {
  id: string;
  slug: string;
  displayName: string;
  environment: string | null;
};

type ApiCredential = {
  organizationId: string;
  agentSlug: string;
  provider: string;
  model: string;
  status: string;
  apiKeyHint: string;
  lastVerifiedAt: string | null;
  lastError: string | null;
};

type MotherDecisionResult = {
  ok: boolean;
  outcome?: string;
  proposal: {
    action: string;
    confidence: number;
    lowConfidence?: boolean;
    governanceRisk: number | null;
    priority: number | null;
    requiresOperatorApproval: true;
    executes: false;
  } | null;
  proposalRecord?: {
    id: string;
    created: boolean;
    reused: boolean;
    status: string;
    title: string;
    summary: string;
    expiresAt: string;
    nextStep: string;
    redactedByConversation: boolean;
  } | null;
  reason: string | null;
  deterministic: {
    organizations: { total: number; production: number; qa: number; sandbox: number };
    intelligenceAssignments: { active: number; expiringWithin30Days: number; expiredButActive: number };
    credentials: { expected: number; verified: number; missingOrUnverified: number };
    agentGrants: { active: number; expiringWithin30Days: number; expiredButActive: number; withoutExpiry: number };
    proposals: { pending: number; pendingOlderThan7Days: number };
    recentGovernanceAuditEvents7Days: number;
  } | null;
};

const MOTHER_DECISION_ACTION_LABEL: Record<string, string> = {
  revisar_concessoes: "Revisar concessões",
  revisar_propostas_pendentes: "Revisar propostas pendentes",
  completar_credenciais: "Completar credenciais",
  aguardar: "Aguardar"
};

const MOTHER_DECISION_REASON_LABEL: Record<string, string> = {
  jev_mother_only: "Disponível só na Rubi mãe RSBUILD operacional.",
  jev_sem_grant: "Concessão de governança da Rubi mãe ausente ou fora do escopo.",
  jev_sem_atribuicao: "Decisão ainda não atribuída à Rubi mãe.",
  jev_not_configured: "Decisão ainda não verificada.",
  proposta_indisponivel: "Decisão respondeu, mas a proposta não pousou no fluxo. Tente de novo.",
  jev_unreachable: "Decisão inalcançável agora; nenhuma proposta foi criada.",
  jev_rejected: "Consulta recusada; nenhuma proposta foi criada.",
  jev_invalid_response: "Resposta fora do contrato; nenhuma proposta foi criada.",
  diagnostico_indisponivel: "Resumo indisponível; decisão não consultada.",
  auditoria_indisponivel: "Auditoria indisponível; decisão não consultada."
};

type AgentsData = {
  agents: Agent[];
  grants: Grant[];
  proposals: Proposal[];
  organizations?: Organization[];
  brain?: Brain;
  motherWake?: {
    awake: boolean;
    lastWakeAt: string | null;
    lastOutcome: string | null;
    lastOrigin: string | null;
    nextWakeAt: string;
    lastProposal: { id: string; title: string; status: string; requestedAt: string } | null;
  } | null;
  role: string;
};

const STATUS_LABEL: Record<string, { label: string; color: string; bg: string }> = {
  active: { label: "Ativo", color: "#059669", bg: "rgba(16,185,129,0.12)" },
  suspended: { label: "Suspenso", color: "#D97706", bg: "rgba(245,158,11,0.12)" },
  retired: { label: "Aposentado", color: "#6B7280", bg: "rgba(107,114,128,0.12)" },
  pending: { label: "Pendente", color: "#7C3AED", bg: "rgba(124,58,237,0.12)" },
  approved: { label: "Aprovado", color: "#059669", bg: "rgba(16,185,129,0.12)" },
  rejected: { label: "Rejeitado", color: "#DC2626", bg: "rgba(220,38,38,0.12)" },
  expired: { label: "Expirado", color: "#6B7280", bg: "rgba(107,114,128,0.12)" },
  executed: { label: "Executado", color: "#2563EB", bg: "rgba(37,99,235,0.12)" },
  revoked: { label: "Revogado", color: "#DC2626", bg: "rgba(220,38,38,0.12)" }
};

function StatusBadge({ status }: { status: string }) {
  const s = STATUS_LABEL[status] ?? { label: status, color: "#6B7280", bg: "rgba(107,114,128,0.12)" };
  return (
    <span style={{ fontSize: 12.5, fontWeight: 700, padding: "2px 8px", borderRadius: 6, background: s.bg, color: s.color }}>
      {s.label}
    </span>
  );
}

export function AgentsGovernanceView({ canDecide }: { canDecide: boolean }) {
  const [data, setData] = useState<AgentsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [credentials, setCredentials] = useState<ApiCredential[]>([]);
  const [credOrg, setCredOrg] = useState("");
  const [credProvider, setCredProvider] = useState("groq");
  const [credModel, setCredModel] = useState(AGENT_CREDENTIAL_DEFAULT_MODELS.groq);
  const [credKey, setCredKey] = useState("");
  const [credBusy, setCredBusy] = useState(false);
  const [motherDecisionBusy, setMotherJevBusy] = useState(false);
  const [motherDecisionResult, setMotherDecisionResult] = useState<MotherDecisionResult | null>(null);
  const [motherDecisionError, setMotherJevError] = useState("");
  const [highlightProposalId, setHighlightProposalId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/agents", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Erro ${res.status}`);
      setData(json);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao carregar governança de agentes.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCredentials = useCallback(async () => {
    try {
      const res = await fetch("/api/agents/api-credentials", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.ok) setCredentials(json.credentials ?? []);
    } catch {
      // Seção de credenciais é complementar; o painel principal já carregou.
    }
  }, []);

  useEffect(() => { load(); loadCredentials(); }, [load, loadCredentials]);

  async function saveCredential() {
    if (!credOrg || !credKey.trim()) {
      setNotice("Escolha a organização e informe a chave da API.");
      return;
    }
    setCredBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/agents/api-credentials", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId: credOrg, provider: credProvider, model: credModel, apiKey: credKey })
      });
      const json = await res.json().catch(() => ({}));
      setCredKey("");
      setNotice(credentialSaveNotice(res.status, json));
      if (json.credential) await loadCredentials();
    } catch {
      setNotice("Falha ao salvar a credencial.");
    } finally {
      setCredBusy(false);
    }
  }

  async function removeCredential(organizationId: string, agentSlug = "rubi") {
    setCredBusy(true);
    try {
      await fetch(`/api/agents/api-credentials?organizationId=${organizationId}&agentSlug=${agentSlug}`, { method: "DELETE" });
      setNotice("Credencial removida do cofre.");
      await loadCredentials();
    } finally {
      setCredBusy(false);
    }
  }

  async function consultMotherDecision() {
    setMotherJevBusy(true);
    setMotherJevError("");
    try {
      const res = await fetch("/api/rubi/mother-jev-decision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}"
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Erro ${res.status}`);
      setMotherDecisionResult(json as MotherDecisionResult);
      await load();
    } catch (e) {
      setMotherJevError(e instanceof Error ? e.message : "Falha ao consultar a decisão.");
    } finally {
      setMotherJevBusy(false);
    }
  }

  async function decide(proposalId: string, decision: "approved" | "rejected", proposal?: Proposal) {
    setBusyId(proposalId);
    setNotice("");
    try {
      const res = await fetch(`/api/agent-proposals/${proposalId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Erro ${res.status}`);
      await load();
      if (decision === "approved") {
        setNotice("Proposta aprovada. Nada foi executado — abrindo a seção alvo para você agir.");
        const action = typeof proposal?.payload?.action === "string" ? proposal.payload.action : "";
        const target = json.nextStep ?? ({
          revisar_propostas_pendentes: "agents-proposals",
          revisar_concessoes: "agents-grants",
          completar_credenciais: "agents-configuration",
          aguardar: "agents-brain"
        } as Record<string, string>)[action];
        if (target) openSection(target);
      } else {
        setNotice("Proposta rejeitada e registrada.");
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Falha ao registrar decisão.");
    } finally {
      setBusyId(null);
    }
  }

  function openSection(id: string) {
    const target = document.getElementById(id);
    if (target instanceof HTMLDetailsElement) target.open = true;
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function openProposal(proposalId: string) {
    setHighlightProposalId(proposalId);
    openSection("agents-proposals");
    window.setTimeout(() => {
      document.getElementById(`proposal-${proposalId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
  }

  if (loading) {
    return (
      <div className="card cockpit-card" style={{ padding: 40, textAlign: "center", color: "var(--muted)" }}>
        Carregando governança de agentes…
      </div>
    );
  }

  if (error) {
    return (
      <div className="card cockpit-card" style={{ padding: 24, borderLeft: "4px solid #DC2626" }}>
        <div style={{ fontWeight: 700, color: "#DC2626", marginBottom: 8 }}>Agentes indisponíveis</div>
        <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>{error}</p>
      </div>
    );
  }

  if (!data) return null;

  const pending = data.proposals.filter((p) => p.status === "pending");
  const decided = data.proposals.filter((p) => p.status !== "pending");
  const activeAgents = data.agents.filter((a) => a.status === "active");
  const activeGrants = data.grants.filter((g) => g.status === "active");
  const motherOrganization = (data.organizations ?? []).find(
    (org) => org.slug === "rsbuild" && org.environment === "production"
  );
  const credentialOrganization = (data.organizations ?? []).find((org) => org.id === credOrg);
  const jevCredentialLabel = credentialOrganization?.environment === "qa"
    ? "Jev (decisor, QA)"
    : "Jev (decisor)";
  const motherCredentials = motherOrganization
    ? credentials.filter((cred) => cred.organizationId === motherOrganization.id)
    : [];
  const decisionReady = motherCredentials.some((cred) => cred.agentSlug === "rubi-jev" && cred.status === "verified");
  const conversationReady = motherCredentials.some((cred) => cred.agentSlug === "rubi" && cred.status === "verified");
  const auditEventCount = motherDecisionResult?.deterministic?.recentGovernanceAuditEvents7Days
    ?? data.brain?.recentEvents.length
    ?? null;
  const centralState = motherDecisionBusy
    ? "pensando"
    : motherDecisionResult?.ok && motherDecisionResult.proposal
      ? "propondo"
      : pending.length > 0
        ? "aguardando"
        : "observando";
  const wake = data.motherWake;
  const wakeOutcomeLabel: Record<string, string> = {
    proposal_created: "proposta criada",
    proposal_reused: "proposta já aguardando",
    no_change: "sem mudança no fato",
    no_actionable_signal: "observação sem sinal acionável",
    rejected: "despertar recusado"
  };
  const wakeLine = wake
    ? `Mãe acordada · ${wake.lastWakeAt ? `último despertar ${formatDateTimePtBr(wake.lastWakeAt)}${wake.lastOrigin === "cron" ? " (programado)" : wake.lastOrigin === "manual" ? " (manual)" : ""}` : "ainda sem despertar registrado"} · próxima revisão ${formatDateTimePtBr(wake.nextWakeAt)}`
    : "Mãe acordada · despertar programado 1x ao dia";
  const centralLine = motherDecisionBusy
    ? "Consultando a decisão…"
    : `${activeAgents.length} agentes · ${activeGrants.length} concessões · ${pending.length} propostas`;
  const record = motherDecisionResult?.proposalRecord;
  const candidate = motherDecisionResult?.proposal;
  const centralResult = motherDecisionError ? (
    <div role="alert" style={{ color: "#f0a08a", fontSize: 13.5, lineHeight: 1.5 }}>{motherDecisionError}</div>
  ) : motherDecisionResult ? (
    <div role="status" style={{ display: "grid", gap: 6, justifyItems: "center", color: "#ece1cf", fontSize: 13.5, lineHeight: 1.5, maxWidth: 640 }}>
      <strong>
        {record
          ? candidate?.lowConfidence
            ? `Confiança baixa (${Math.round(candidate.confidence * 100)}%) — proposta de revisão ${record.created ? "criada" : "já aguardando"} para você decidir`
            : `Proposta ${record.created ? "criada" : "já aguardando"}: ${candidate ? MOTHER_DECISION_ACTION_LABEL[candidate.action] ?? "Revisar" : record.title}${candidate ? ` · ${Math.round(candidate.confidence * 100)}%` : ""}`
          : motherDecisionResult.outcome === "no_change"
            ? "Sem mudança no fato — observação registrada, nenhuma proposta nova."
            : motherDecisionResult.outcome === "no_actionable_signal"
              ? "Observação registrada — nenhum sinal acionável agora."
              : MOTHER_DECISION_REASON_LABEL[motherDecisionResult.reason ?? ""] ?? "Nenhuma proposta foi criada."}
      </strong>
      {record?.summary && <span style={{ color: "rgba(236,225,207,.82)", fontSize: 12.5 }}>{record.summary}</span>}
      {motherDecisionResult.deterministic && (
        <span style={{ color: "rgba(236,225,207,.72)", fontSize: 12.5 }}>
          {motherDecisionResult.deterministic.organizations.total} empresas · {motherDecisionResult.deterministic.credentials.verified}/{motherDecisionResult.deterministic.credentials.expected} inteligências verificadas · {pending.length} propostas aguardando
        </span>
      )}
      <span style={{ color: "rgba(236,225,207,.72)", fontSize: 12.5 }}>{wakeLine}</span>
      {record && (
        <button
          type="button"
          onClick={() => openProposal(record.id)}
          style={{ minHeight: 44, padding: "10px 18px", borderRadius: 999, border: "1px solid rgba(236,225,207,.45)", background: "rgba(236,225,207,.1)", color: "#ece1cf", fontWeight: 700, cursor: "pointer" }}
        >
          Abrir proposta
        </button>
      )}
      <span style={{ color: "#8fd0c2", fontWeight: 700, fontSize: 12.5 }}>Nada executado.</span>
    </div>
  ) : (
    <div role="status" style={{ display: "grid", gap: 4, justifyItems: "center", color: "rgba(236,225,207,.82)", fontSize: 12.5, lineHeight: 1.5 }}>
      <span>{wakeLine}</span>
      {wake?.lastOutcome && <span>Última observação: {wakeOutcomeLabel[wake.lastOutcome] ?? wake.lastOutcome}{wake.lastProposal ? ` · ${wake.lastProposal.title}` : ""}</span>}
    </div>
  );

  return (
    <section style={{ display: "grid", gap: 16 }}>
      <RubiCommandCenter
        eyebrow="Central de Neurônios · Rubi mãe"
        line={centralLine}
        state={centralState}
        primaryLabel={motherDecisionBusy ? "Consultando…" : "Consultar decisão"}
        primaryDisabled={!motherOrganization || motherDecisionBusy}
        onPrimary={() => void consultMotherDecision()}
        result={centralResult}
        honestMotion
        ariaLabel="Central de Neurônios da Rubi mãe"
        modules={[
          {
            label: "Decisão",
            icon: "analytics",
            status: decisionReady ? "verificada" : "aguardando",
            hint: decisionReady ? "Decisão verificada" : "Decisão aguardando verificação",
            onClick: () => motherOrganization && !motherDecisionBusy ? void consultMotherDecision() : openSection("agents-configuration")
          },
          {
            label: "Conversa",
            icon: "integration",
            status: conversationReady ? "verificada" : "aguardando",
            hint: conversationReady ? "Conversa verificada" : "Conversa aguardando verificação",
            onClick: () => openSection("agents-configuration")
          },
          {
            label: "Concessões",
            icon: "guardian",
            badge: activeGrants.length,
            status: `${activeGrants.length} ativas`,
            hint: `${activeGrants.length} concessões ativas`,
            onClick: () => openSection("agents-grants")
          },
          {
            label: "Propostas",
            icon: "approval",
            badge: pending.length,
            status: pending.length ? `${pending.length} aguardando` : "em dia",
            hint: pending.length ? `${pending.length} propostas aguardando` : "Nenhuma proposta pendente",
            onClick: () => openSection("agents-proposals")
          },
          {
            label: "Auditoria",
            icon: "audit",
            badge: auditEventCount ?? 0,
            status: auditEventCount === null ? "sem leitura" : `${auditEventCount} eventos`,
            hint: auditEventCount === null ? "Auditoria sem leitura" : `${auditEventCount} eventos recentes`,
            onClick: () => openSection("agents-brain")
          },
          {
            label: "Empresas",
            icon: "users",
            badge: data.organizations?.length ?? 0,
            status: `${data.organizations?.length ?? 0} conectadas`,
            hint: `${data.organizations?.length ?? 0} empresas conectadas`,
            onClick: () => openSection("agents-grants")
          }
        ]}
      />

      {notice && (
        <div className="notice" role="status" style={{ margin: 0 }}>
          {notice}
          <button onClick={() => setNotice("")}>×</button>
        </div>
      )}

      <details id="agents-brain" className="card cockpit-card" style={{ padding: "6px 20px 20px" }}>
        <summary style={{ minHeight: 44, display: "flex", alignItems: "center", cursor: "pointer", fontSize: 15, fontWeight: 700, color: "var(--ink)" }}>
          Cérebro e memória
        </summary>
        <div style={{ display: "grid", gap: 12 }}>
          {data.agents.map((agent) => {
            const agentGrants = data.grants.filter((g) => g.agentId === agent.id);
            const rows = agentGrants.length ? agentGrants : [null];
            const agentProposals = data.proposals.filter((pr) => pr.agentId === agent.id);
            const pendingCount = agentProposals.filter((pr) => pr.status === "pending").length;
            return (
              <div key={agent.id} style={{ padding: "14px 16px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--surface-raised)" }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 14, color: "var(--ink)" }}>{agent.displayName}</strong>
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>
                    alma: {agent.kind} · v{agent.version} · {agent.protocol.toUpperCase()} · {agent.capabilities.length} capacidade(s)
                  </span>
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>
                    memória: {agentProposals.length} proposta(s) registrada(s), {pendingCount} aguardando humano
                  </span>
                </div>
                {agent.description && (
                  <p style={{ margin: "6px 0 0", fontSize: 12.5, color: "var(--muted)", lineHeight: 1.55 }}>{agent.description}</p>
                )}
                <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
                  {rows.map((grant, idx) => {
                    const orgId = grant?.organizationId ?? "";
                    const layers = credentials.filter(
                      (c) => c.organizationId === orgId && (c.agentSlug === agent.slug || c.agentSlug.startsWith(`${agent.slug}-`))
                    );
                    const mainCred = layers.find((c) => c.agentSlug === agent.slug) ?? layers[0] ?? null;
                    const state = deriveAgentBrainState({
                      agentStatus: agent.status,
                      grant: grant ? {
                        agentId: grant.agentId, organizationId: grant.organizationId, status: grant.status,
                        capabilities: grant.capabilities, dailyTokenBudget: grant.dailyTokenBudget ?? null,
                        expiresAt: grant.expiresAt ?? null, accessMode: grant.accessMode ?? null,
                        entitledEnvironments: grant.entitledEnvironments ?? null
                      } : null,
                      credential: mainCred
                    });
                    const usage = data.brain?.usageByOrganization[orgId];
                    const memory = data.brain?.memoryByOrganization[orgId];
                    const ratio = usage ? consumptionRatio(usage.today, grant?.dailyTokenBudget ?? null) : null;
                    const lastEvent = data.brain?.recentEvents.find(
                      (e) => e.organizationId === orgId && (e.agentId === agent.id || e.eventType.startsWith(`${agent.slug}.`))
                    );
                    return (
                      <div key={grant?.id ?? `sem-grant-${idx}`} style={{ padding: "10px 12px", borderRadius: 6, border: "1px solid var(--line)", background: "var(--surface)", display: "grid", gap: 6 }}>
                        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                          <strong style={{ fontSize: 13, color: "var(--ink)" }}>{grant?.organizationName ?? "Sem organização"}</strong>
                          <span style={{ fontSize: 12.5, fontWeight: 700, color: state === "operando" ? "#059669" : "#D97706" }}>
                            {AGENT_BRAIN_STATE_LABEL[state]}
                          </span>
                          {grant?.accessMode && <span style={{ fontSize: 12, color: "var(--muted)" }}>{grant.accessMode}</span>}
                          {grant?.entitledEnvironments?.length ? (
                            <span style={{ fontSize: 12, color: "var(--muted)" }}>{grant.entitledEnvironments.join(" · ")}</span>
                          ) : null}
                          {grant?.expiresAt && (
                            <span style={{ fontSize: 12, color: "var(--muted)" }}>concessão até {formatDateTimePtBr(grant.expiresAt)}</span>
                          )}
                        </div>
                        <div style={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.6 }}>
                          Provedor: {layers.length
                            ? layers.map((c) => `${c.provider === "jev" ? "Jev decisor" : c.provider} ${c.model} (${c.status === "verified" ? "chave verificada" : c.status})`).join(" · ")
                            : "nenhuma chave no cofre — cadastre abaixo"}
                          {" · "}Consumo: {usage
                            ? `${usage.today.toLocaleString("pt-BR")} tokens hoje${grant?.dailyTokenBudget ? ` de ${grant.dailyTokenBudget.toLocaleString("pt-BR")}/dia` : ""} · ${usage.last7d.toLocaleString("pt-BR")} em 7 dias`
                            : "sem leitura"}
                          {" · "}Memória da organização: {memory
                            ? `${memory.total} decisão(ões) de conciliação${memory.lastAt ? `, última em ${formatDateTimePtBr(memory.lastAt)}` : ""}`
                            : "sem leitura"}
                          {" · "}Último evento: {lastEvent ? `${lastEvent.eventType} em ${formatDateTimePtBr(lastEvent.occurredAt)}` : "nenhum registrado"}
                        </div>
                        {ratio !== null && (
                          <div aria-label="Consumo do dia contra o teto" style={{ height: 6, borderRadius: 3, background: "var(--line)", overflow: "hidden" }}>
                            <div style={{ height: "100%", width: `${Math.round(ratio * 100)}%`, background: ratio > 0.85 ? "#DC2626" : "#0F766E" }} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {data.agents.length === 0 && (
            <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Nenhum agente registrado — o cérebro nasce com o primeiro registro.</p>
          )}
        </div>
        {data.brain && data.brain.recentEvents.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <strong style={{ fontSize: 13, color: "var(--ink)" }}>Eventos recentes dos agentes</strong>
            <div style={{ display: "grid", gap: 4, marginTop: 8 }}>
              {data.brain.recentEvents.slice(0, 8).map((e, i) => (
                <div key={`${e.occurredAt}-${i}`} style={{ fontSize: 12.5, color: "var(--muted)" }}>
                  {formatDateTimePtBr(e.occurredAt)} · {e.eventType} · {data.organizations?.find((o) => o.id === e.organizationId)?.displayName ?? "organização"}
                </div>
              ))}
            </div>
          </div>
        )}
      </details>

      <details className="card cockpit-card" style={{ padding: "6px 20px 20px" }}>
        <summary style={{ minHeight: 44, display: "flex", alignItems: "center", cursor: "pointer", fontSize: 15, fontWeight: 700, color: "var(--ink)" }}>
          Agentes
        </summary>
        <div style={{ display: "grid", gap: 12 }}>
          {data.agents.map((agent) => (
            <div key={agent.id} style={{ padding: "14px 16px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--surface-raised)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 14, color: "var(--ink)" }}>{agent.displayName}</strong>
                    <StatusBadge status={agent.status} />
                    <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 6px", borderRadius: 4, background: "rgba(124,58,237,0.1)", color: "#7C3AED", textTransform: "uppercase", letterSpacing: "0.4px" }}>
                      {agent.kind}
                    </span>
                    <span style={{ fontSize: 12, color: "var(--muted)" }}>v{agent.version} · {agent.protocol.toUpperCase()}</span>
                  </div>
                  {agent.description && (
                    <p style={{ margin: "6px 0 0", fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>{agent.description}</p>
                  )}
                </div>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
                {agent.capabilities.map((cap) => (
                  <code key={cap} style={{ fontSize: 12, padding: "2px 7px", borderRadius: 4, background: "var(--surface)", border: "1px solid var(--line)", color: "var(--ink)" }}>
                    {cap}
                  </code>
                ))}
              </div>
            </div>
          ))}
          {data.agents.length === 0 && (
            <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Nenhum agente registrado.</p>
          )}
        </div>
      </details>

      <details id="agents-grants" className="card cockpit-card" style={{ padding: "6px 20px 20px" }}>
        <summary style={{ minHeight: 44, display: "flex", alignItems: "center", cursor: "pointer", fontSize: 15, fontWeight: 700, color: "var(--ink)" }}>
          Concessões
        </summary>
        <div style={{ display: "grid", gap: 10 }}>
          {data.grants.map((grant) => (
            <div key={grant.id} style={{ padding: "12px 16px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--surface-raised)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <div>
                <strong style={{ fontSize: 13, color: "var(--ink)" }}>{grant.agentName ?? "—"}</strong>
                <span style={{ margin: "0 8px", color: "var(--muted)" }}>→</span>
                <strong style={{ fontSize: 13, color: "var(--ink)" }}>{grant.organizationName ?? "—"}</strong>
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 6 }}>
                  {grant.capabilities.map((cap) => (
                    <code key={cap} style={{ fontSize: 12, padding: "1px 6px", borderRadius: 4, background: "var(--surface)", border: "1px solid var(--line)", color: "var(--muted)" }}>
                      {cap}
                    </code>
                  ))}
                </div>
              </div>
              <StatusBadge status={grant.status} />
            </div>
          ))}
          {data.grants.length === 0 && (
            <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Nenhuma concessão de agente registrada.</p>
          )}
        </div>
      </details>

      <details id="agents-configuration" className="card cockpit-card" style={{ padding: "6px 20px 20px" }}>
        <summary style={{ minHeight: 44, display: "flex", alignItems: "center", cursor: "pointer", fontSize: 15, fontWeight: 700, color: "var(--ink)" }}>
          Configuração RSBUILD
        </summary>
        <p style={{ margin: "0 0 16px", fontSize: 12.5, color: "var(--muted)" }}>
          Provedor, modelo e chave ficam só nesta área administrativa.
        </p>
        <div style={{ display: "grid", gap: 10, marginBottom: 16 }}>
          {credentials.map((cred) => {
            const org = data.organizations?.find((o) => o.id === cred.organizationId);
            return (
              <div key={`${cred.organizationId}-${cred.agentSlug}`} style={{ padding: "12px 16px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--surface-raised)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <div>
                  <strong style={{ fontSize: 13, color: "var(--ink)" }}>{org?.displayName ?? cred.organizationId}</strong>
                  <span style={{ fontSize: 12.5, color: "var(--muted)", marginLeft: 8 }}>
                    {cred.provider === "jev" ? "Jev decisor" : cred.provider} · {cred.model} · chave {cred.apiKeyHint}
                    {cred.lastVerifiedAt ? ` · verificada em ${formatDateTimePtBr(cred.lastVerifiedAt)}` : ""}
                    {cred.lastError ? ` · erro: ${cred.lastError}` : ""}
                  </span>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <StatusBadge status={cred.status === "verified" ? "active" : cred.status === "error" ? "rejected" : "pending"} />
                  {canDecide && (
                    <button className="secondary-button" disabled={credBusy} onClick={() => removeCredential(cred.organizationId, cred.agentSlug)} style={{ fontSize: 12, padding: "6px 12px", borderColor: "#DC2626", color: "#DC2626" }}>
                      Remover
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {credentials.length === 0 && (
            <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Nenhuma credencial de API configurada. A Rubi usa a configuração do ambiente até a primeira ser salva aqui.</p>
          )}
        </div>
        {canDecide && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <select value={credOrg} onChange={(e) => setCredOrg(e.target.value)} style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 13 }}>
              <option value="">Organização…</option>
              {(data.organizations ?? []).map((org) => (
                <option key={org.id} value={org.id}>{org.displayName}{org.environment ? ` (${org.environment})` : ""}</option>
              ))}
            </select>
            <select value={credProvider} onChange={(e) => { const nextProvider = e.target.value; setCredModel(nextCredentialModel({ currentProvider: credProvider, nextProvider, currentModel: credModel })); setCredProvider(nextProvider); }} style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 13 }}>
              <option value="groq">Groq</option>
              <option value="gemini">Gemini</option>
              <option value="openrouter">OpenRouter</option>
              <option value="jev">{jevCredentialLabel}</option>
            </select>
            <input value={credModel} onChange={(e) => setCredModel(e.target.value)} placeholder="Modelo" style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 13, minWidth: 200 }} />
            <input type="password" value={credKey} onChange={(e) => setCredKey(e.target.value)} placeholder="Chave da API" autoComplete="off" style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 13, minWidth: 220 }} />
            <button className="secondary-button" disabled={credBusy} onClick={saveCredential} style={{ fontSize: 12.5, padding: "8px 14px", borderColor: "#059669", color: "#059669" }}>
              {credBusy ? "Testando…" : "Salvar e testar"}
            </button>
          </div>
        )}
      </details>

      <details id="agents-proposals" className="card cockpit-card" style={{ padding: "6px 20px 20px" }} open={pending.length > 0}>
        <summary style={{ minHeight: 44, display: "flex", alignItems: "center", cursor: "pointer", fontSize: 15, fontWeight: 700, color: "var(--ink)" }}>
          Propostas{pending.length ? ` · ${pending.length}` : ""}
        </summary>
        <p style={{ margin: "0 0 16px", fontSize: 12.5, color: "var(--muted)" }}>
          Aprovar não executa.
        </p>
        <div style={{ display: "grid", gap: 12 }}>
          {pending.map((p) => (
            <div key={p.id} id={`proposal-${p.id}`} style={{ padding: "14px 16px", borderRadius: 8, border: highlightProposalId === p.id ? "2px solid #C05621" : "1px solid var(--line)", background: "var(--surface-raised)", boxShadow: highlightProposalId === p.id ? "0 0 0 4px rgba(192,86,33,.15)" : undefined }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 260 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13.5, color: "var(--ink)" }}>{p.title}</strong>
                    <StatusBadge status={p.status} />
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 4 }}>
                    {p.agentName ?? "Agente"} → {p.organizationName ?? "—"} · {p.actionType} · {formatDateTimePtBr(p.requestedAt)}
                  </div>
                  {p.payload?.source === "decisao" && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "rgba(192,86,33,.12)", color: "#9C4221" }}>Origem: Decisão</span>
                      {typeof p.payload.confidence === "number" && (
                        <span style={{ fontSize: 12, padding: "2px 8px", borderRadius: 999, background: "var(--surface)", border: "1px solid var(--line)", color: "var(--ink)" }}>
                          Confiança {Math.round(p.payload.confidence * 100)}%{p.payload.lowConfidence ? " · baixa" : ""}
                        </span>
                      )}
                      {typeof p.payload.priority === "number" && (
                        <span style={{ fontSize: 12, padding: "2px 8px", borderRadius: 999, background: "var(--surface)", border: "1px solid var(--line)", color: "var(--ink)" }}>
                          Prioridade {p.payload.priority.toFixed(2)}
                        </span>
                      )}
                      {typeof p.payload.governanceRisk === "number" && (
                        <span style={{ fontSize: 12, padding: "2px 8px", borderRadius: 999, background: "var(--surface)", border: "1px solid var(--line)", color: "var(--ink)" }}>
                          Risco {Math.round(p.payload.governanceRisk * 100)}%
                        </span>
                      )}
                    </div>
                  )}
                  {p.summary && (
                    <p style={{ margin: "8px 0 0", fontSize: 12.5, color: "var(--ink)", lineHeight: 1.55 }}>{p.summary}</p>
                  )}
                </div>
                {canDecide && (
                  <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
                    <button
                      className="secondary-button"
                      disabled={busyId === p.id}
                      onClick={() => decide(p.id, "approved", p)}
                      style={{ borderColor: "#059669", color: "#059669", fontSize: 12, padding: "6px 12px" }}
                    >
                      Aprovar
                    </button>
                    <button
                      className="secondary-button"
                      disabled={busyId === p.id}
                      onClick={() => decide(p.id, "rejected", p)}
                      style={{ borderColor: "#DC2626", color: "#DC2626", fontSize: 12, padding: "6px 12px" }}
                    >
                      Rejeitar
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {pending.length === 0 && (
            <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Nenhuma proposta pendente.</p>
          )}
        </div>
      </details>

      {decided.length > 0 && (
        <details id="agents-history" className="card cockpit-card" style={{ padding: "6px 20px 20px" }}>
          <summary style={{ minHeight: 44, display: "flex", alignItems: "center", cursor: "pointer", fontSize: 15, fontWeight: 700, color: "var(--ink)" }}>
            Histórico
          </summary>
          <div style={{ display: "grid", gap: 10 }}>
            {decided.slice(0, 10).map((p) => (
              <div key={p.id} style={{ padding: "10px 14px", borderRadius: 6, background: "var(--surface)", border: "1px solid var(--line)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <div>
                  <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ink)" }}>{p.title}</span>
                  <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>
                    {p.agentName ?? "Agente"} → {p.organizationName ?? "—"}
                    {p.decisionReason ? ` · Motivo: ${p.decisionReason}` : ""}
                  </div>
                </div>
                <StatusBadge status={p.status} />
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
