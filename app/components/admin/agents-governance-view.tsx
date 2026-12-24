"use client";

import { formatDateTimePtBr } from "@/lib/date-format";
import { RubiCommandCenter } from "@/app/components/ai/rubi-command-center";
import { RubiPresence } from "@/app/components/ai/rubi-presence";
import { RUBI_EXPRESSIONS, RUBI_EXPRESSION_LABELS } from "@/lib/assistant-motion";
import { OmieMcpPanel } from "@/app/components/admin/omie-mcp-panel";
import { LgpdPrivacyPanel } from "@/app/components/admin/lgpd-privacy-panel";
import { assessAgentGrant, grantIssueSummary } from "@/lib/agent-grant-policy";
import { AGENT_BRAIN_STATE_LABEL, consumptionRatio, deriveAgentBrainState } from "@/lib/agent-brain";
import {
  ACCESS_MODE_LABEL,
  CHILD_STATE_LABEL,
  INTELLIGENCE_FUNCTION_STATUS_LABEL,
  MOTHER_PRESENCE_LABEL,
  accessModeLabel,
  auditEventLabel,
  capabilityLabel,
  deriveChildren,
  deriveIntelligenceFunctionStatus,
  deriveMotherPresence,
  environmentLabel,
  motherPrimaryLabel,
  proposalNextStepLabel,
  proposalOriginLabel,
  proposalTargetSection
} from "@/lib/agent-layer";
import {
  CHILD_MEMORY_CATEGORY_LABEL,
  CHILD_MEMORY_FILTERS,
  chainStages,
  childMemoryToCsv,
  childMemoryToJson,
  filterChildMemory,
  type ChildMemoryCategory,
  type ChildMemoryItem
} from "@/lib/child-memory";
import {
  AGENT_CREDENTIAL_DEFAULT_MODELS,
  credentialSaveNotice,
  nextCredentialModel
} from "@/lib/agent-credential-form";

import { useCallback, useEffect, useState, type ReactNode } from "react";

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

type IntelligenceAssignment = {
  id: string;
  intelligence_id: string;
  organization_id: string;
  status: string;
  access_mode: string;
  environments: string[];
  expires_at: string | null;
};

type IntelligenceCatalogItem = {
  id: string;
  intelligence_type: string;
  status: string;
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
  jev_mother_only: "Disponível só na Rubi Central (RSBUILD operacional).",
  jev_sem_grant: "Concessão de governança da Rubi Central ausente ou fora do escopo.",
  jev_sem_atribuicao: "Decisão ainda não atribuída à Rubi Central.",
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
  childMemory?: {
    byOrganization: Record<string, { items: ChildMemoryItem[]; truncated: boolean }>;
    motherAggregate: {
      totals: Record<ChildMemoryCategory, number>;
      escalations: Array<{ organizationId: string; title: string; occurredAt: string; pending: boolean }>;
    };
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

const summaryStyle = {
  minHeight: 44,
  display: "flex",
  alignItems: "center",
  gap: 8,
  cursor: "pointer",
  fontSize: 15,
  fontWeight: 700,
  color: "var(--ink)"
} as const;

const panelStyle = { padding: "6px 20px 20px" } as const;

const cardStyle = {
  padding: "14px 16px",
  borderRadius: 8,
  border: "1px solid var(--line)",
  background: "var(--surface-raised)",
  display: "grid",
  gap: 6,
  alignContent: "start"
} as const;

const chipStyle = {
  fontSize: 12,
  padding: "2px 8px",
  borderRadius: 999,
  background: "var(--surface)",
  border: "1px solid var(--line)",
  color: "var(--ink)"
} as const;

const mutedStyle = { fontSize: 12.5, color: "var(--muted)", lineHeight: 1.55 } as const;

function PanelSummary({ title, status }: { title: string; status?: string }) {
  return (
    <summary style={summaryStyle}>
      <span>{title}</span>
      {status && <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--muted)" }}>· {status}</span>}
    </summary>
  );
}

const AGENTS_LAYER_CSS = `
.agents-layer summary:focus-visible,
.agents-layer button:focus-visible,
.agents-layer select:focus-visible,
.agents-layer input:focus-visible {
  outline: 2px solid var(--accent, #C05621);
  outline-offset: 2px;
}
.agents-cards {
  display: grid;
  gap: 12px;
  grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
}
.agents-layer .secondary-button { min-height: 44px; }
@media (max-width: 560px) {
  .agents-cards { grid-template-columns: minmax(0, 1fr); }
  .agents-layer details.card { padding-left: 14px !important; padding-right: 14px !important; }
}
@media (prefers-reduced-motion: reduce) {
  .agents-layer * { transition: none !important; animation: none !important; }
}
`;

/**
 * Cérebro operacional de todos os agentes (governança RSBUILD): Central de
 * Neurônios com a Rubi mãe no centro e núcleos curtos que abrem painéis
 * focados. Formulários de configuração (catálogo, atribuição, credenciais,
 * conexões) vivem recolhidos no fim, em Configuração RSBUILD — `children`
 * são os painéis de catálogo/atribuição/conexões vindos da torre.
 */
export function AgentsGovernanceView({ canDecide, children }: { canDecide: boolean; children?: ReactNode }) {
  const [data, setData] = useState<AgentsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [credentials, setCredentials] = useState<ApiCredential[]>([]);
  const [assignments, setAssignments] = useState<IntelligenceAssignment[] | null>(null);
  const [catalog, setCatalog] = useState<IntelligenceCatalogItem[]>([]);
  const [credOrg, setCredOrg] = useState("");
  const [credProvider, setCredProvider] = useState("groq");
  const [credModel, setCredModel] = useState(AGENT_CREDENTIAL_DEFAULT_MODELS.groq);
  const [credKey, setCredKey] = useState("");
  const [credBusy, setCredBusy] = useState(false);
  const [motherDecisionBusy, setMotherJevBusy] = useState(false);
  const [motherDecisionResult, setMotherDecisionResult] = useState<MotherDecisionResult | null>(null);
  const [motherDecisionError, setMotherJevError] = useState("");
  const [highlightProposalId, setHighlightProposalId] = useState<string | null>(null);
  const [memoryChildId, setMemoryChildId] = useState("");
  const [memoryFilter, setMemoryFilter] = useState<ChildMemoryCategory | "todos">("todos");
  const [memorySearch, setMemorySearch] = useState("");
  const [grantDrafts, setGrantDrafts] = useState<Record<string, { expiresAt: string; dailyTokenBudget: string }>>({});
  const [grantBusyId, setGrantBusyId] = useState<string | null>(null);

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

  const loadAssignments = useCallback(async () => {
    try {
      const res = await fetch("/api/intelligence-assignments", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Erro ${res.status}`);
      setAssignments(json.assignments ?? []);
      setCatalog(json.intelligences ?? []);
    } catch {
      // Sem leitura de atribuições, o status derivado diz "sem leitura".
      setAssignments(null);
    }
  }, []);

  useEffect(() => { load(); loadCredentials(); loadAssignments(); }, [load, loadCredentials, loadAssignments]);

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
        const target = json.nextStep ?? (proposal ? proposalTargetSection({ payload: proposal.payload }) : null);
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

  async function regularizeGrant(grant: Grant) {
    const draft = grantDrafts[grant.id] ?? {
      expiresAt: grant.expiresAt ? grant.expiresAt.slice(0, 10) : "",
      dailyTokenBudget: grant.dailyTokenBudget ? String(grant.dailyTokenBudget) : "",
    };
    if (!draft.expiresAt || !draft.dailyTokenBudget) {
      setNotice("Informe validade futura e teto diário para regularizar a concessão.");
      return;
    }
    setGrantBusyId(grant.id); setNotice("");
    try {
      const res = await fetch("/api/agent-grants", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grantId: grant.id,
          expiresAt: new Date(`${draft.expiresAt}T23:59:59-03:00`).toISOString(),
          dailyTokenBudget: Number(draft.dailyTokenBudget),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.detail || json.error || "Falha ao regularizar concessão.");
      setNotice("Concessão regularizada com validade e teto diário; antes/depois auditados.");
      await load();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Falha ao regularizar concessão.");
    } finally { setGrantBusyId(null); }
  }

  function openSection(id: string) {
    const target = document.getElementById(id);
    if (target instanceof HTMLDetailsElement) target.open = true;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }

  function openProposal(proposalId: string) {
    setHighlightProposalId(proposalId);
    openSection("agents-proposals");
    window.setTimeout(() => {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document.getElementById(`proposal-${proposalId}`)?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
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
  const activeGrants = data.grants.filter((g) => assessAgentGrant(g).operational);
  const irregularGrants = data.grants.filter((g) => g.status === "active" && !assessAgentGrant(g).operational);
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
  const decisionCredential = motherCredentials.find((cred) => cred.agentSlug === "rubi-jev") ?? null;
  const conversationCredential = motherCredentials.find((cred) => cred.agentSlug === "rubi") ?? null;

  function functionAssignment(intelligenceType: string): IntelligenceAssignment | null | undefined {
    if (assignments === null || !motherOrganization) return undefined;
    const typeById = new Map(catalog.map((item) => [item.id, item.intelligence_type]));
    return assignments.find(
      (a) =>
        a.status === "active" &&
        a.organization_id === motherOrganization.id &&
        typeById.get(a.intelligence_id) === intelligenceType
    ) ?? null;
  }
  const decisionAssignment = functionAssignment("decision_engine");
  const conversationAssignment = functionAssignment("llm");
  const decisionStatus = deriveIntelligenceFunctionStatus({
    assigned: decisionAssignment === undefined ? null : decisionAssignment !== null,
    credentialVerified: decisionCredential?.status === "verified"
  });
  const conversationStatus = deriveIntelligenceFunctionStatus({
    assigned: conversationAssignment === undefined ? null : conversationAssignment !== null,
    credentialVerified: conversationCredential?.status === "verified"
  });

  const childrenWorkspaces = deriveChildren({
    organizations: data.organizations ?? [],
    grants: data.grants,
    proposals: data.proposals,
    credentials
  });
  const operatingChildren = childrenWorkspaces.filter((c) => c.state === "operando").length;
  const childEscalations = childrenWorkspaces.reduce((sum, c) => sum + c.pendingProposals, 0);

  const auditEventCount = motherDecisionResult?.deterministic?.recentGovernanceAuditEvents7Days
    ?? data.brain?.recentEvents.length
    ?? null;
  const wake = data.motherWake;
  const presence = deriveMotherPresence({ lastWakeAt: wake?.lastWakeAt ?? null });
  const centralState = motherDecisionBusy
    ? "pensando"
    : motherDecisionError
      ? "erro"
    : motherDecisionResult?.ok && motherDecisionResult.proposal
      ? "propondo"
      : pending.length > 0
        ? "aguardando"
        : "observando";
  const wakeOutcomeLabel: Record<string, string> = {
    proposal_created: "proposta criada",
    proposal_reused: "proposta já aguardando",
    no_change: "sem mudança no fato",
    no_actionable_signal: "observação sem sinal acionável",
    rejected: "despertar recusado"
  };
  const wakeLine = wake
    ? `${MOTHER_PRESENCE_LABEL[presence]} · ${wake.lastWakeAt ? `último despertar ${formatDateTimePtBr(wake.lastWakeAt)}${wake.lastOrigin === "cron" ? " (programado)" : wake.lastOrigin === "manual" ? " (manual)" : ""}` : "ainda sem despertar registrado"} · próxima revisão ${formatDateTimePtBr(wake.nextWakeAt)}`
    : `${MOTHER_PRESENCE_LABEL[presence]} · despertar programado 1x ao dia`;
  const centralLine = motherDecisionBusy
    ? presence === "acordada" ? "Consultando a decisão…" : "Despertando a Rubi Central…"
    : `${MOTHER_PRESENCE_LABEL[presence]} · ${pending.length} proposta(s) aguardando · ${operatingChildren}/${childrenWorkspaces.length} Rubis de workspace operando`;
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

  const memoryTimelineTotal = data.childMemory
    ? Object.values(data.childMemory.byOrganization).reduce((sum, v) => sum + v.items.length, 0)
    : null;
  const memoryTotal = memoryTimelineTotal ?? (data.brain
    ? Object.values(data.brain.memoryByOrganization).reduce((sum, m) => sum + m.total, 0)
    : null);
  const selectedMemoryChild = childrenWorkspaces.find((c) => c.organization.id === memoryChildId)
    ?? childrenWorkspaces.find((c) => c.state === "operando")
    ?? childrenWorkspaces[0]
    ?? null;
  const selectedMemory = selectedMemoryChild
    ? data.childMemory?.byOrganization[selectedMemoryChild.organization.id] ?? null
    : null;
  const visibleMemoryItems = selectedMemory
    ? filterChildMemory(selectedMemory.items, memoryFilter, memorySearch)
    : [];

  function exportMemory(format: "json" | "csv") {
    if (!selectedMemoryChild) return;
    const content = format === "json"
      ? childMemoryToJson({
          organizationName: selectedMemoryChild.organization.displayName,
          environment: selectedMemoryChild.organization.environment,
          filter: memoryFilter,
          items: visibleMemoryItems
        })
      : childMemoryToCsv(visibleMemoryItems);
    const url = URL.createObjectURL(new Blob([content], { type: format === "json" ? "application/json" : "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `memoria-viva-${selectedMemoryChild.organization.slug}.${format}`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function functionCard(input: {
    anchorId: string;
    title: string;
    status: typeof decisionStatus;
    assignment: IntelligenceAssignment | null | undefined;
    credential: ApiCredential | null;
  }) {
    const assignment = input.assignment;
    return (
      <article id={input.anchorId} style={cardStyle}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <strong style={{ fontSize: 14, color: "var(--ink)" }}>{input.title}</strong>
          <span style={{ ...chipStyle, fontWeight: 700, color: input.status === "executavel_via_proposta" ? "#059669" : "#D97706" }}>
            {INTELLIGENCE_FUNCTION_STATUS_LABEL[input.status]}
          </span>
        </div>
        <div style={mutedStyle}>
          {assignment
            ? `Atribuída a ${motherOrganization?.displayName ?? "RSBUILD"} · ${assignment.environments.map(environmentLabel).join(", ")} · ${ACCESS_MODE_LABEL[assignment.access_mode] ?? assignment.access_mode}${assignment.expires_at ? ` · até ${formatDateTimePtBr(assignment.expires_at)}` : ""}`
            : assignment === null
              ? "Sem atribuição ativa na Rubi Central."
              : "Atribuição sem leitura agora."}
        </div>
        <div style={mutedStyle}>
          {input.credential?.status === "verified"
            ? `Credencial verificada${input.credential.lastVerifiedAt ? ` em ${formatDateTimePtBr(input.credential.lastVerifiedAt)}` : ""}.`
            : input.credential
              ? "Credencial cadastrada, ainda não verificada."
              : "Credencial ainda não cadastrada."}
        </div>
        <div style={mutedStyle}>Executa via fluxo governado: propõe, humano aprova. Nunca direto.</div>
        <div>
          <button type="button" className="secondary-button" onClick={() => openSection("agents-configuration")} style={{ fontSize: 12.5, padding: "8px 14px" }}>
            Configurar
          </button>
        </div>
      </article>
    );
  }

  return (
    <section className="agents-layer" style={{ display: "grid", gap: 16 }}>
      <style>{AGENTS_LAYER_CSS}</style>
      <RubiCommandCenter
        workspaceKey="rsbuild-central"
        eyebrow="Central de Neurônios · Rubi Central"
        line={centralLine}
        state={centralState}
        primaryLabel={motherPrimaryLabel(presence, motherDecisionBusy)}
        primaryDisabled={!motherOrganization || motherDecisionBusy}
        onPrimary={() => void consultMotherDecision()}
        result={centralResult}
        honestMotion
        ariaLabel="Central de Neurônios da Rubi Central"
        modules={[
          {
            label: "Rubi Central",
            icon: "guardian",
            color: "#d98a68",
            status: presence === "acordada" ? "acordada" : presence === "dormindo" ? "dormindo" : "sem despertar",
            hint: wakeLine,
            onClick: () => openSection("agents-mae")
          },
          {
            label: "Workspaces",
            icon: "users",
            color: "#c98a5a",
            badge: childEscalations,
            status: `${operatingChildren}/${childrenWorkspaces.length} operando`,
            hint: `${childrenWorkspaces.length} Rubis de workspace · ${childEscalations} escalação(ões) aguardando`,
            onClick: () => openSection("agents-workspaces")
          },
          {
            label: "Decisão",
            icon: "analytics",
            status: decisionStatus === "executavel_via_proposta" ? "verificada" : "aguardando",
            hint: `Decisão: ${INTELLIGENCE_FUNCTION_STATUS_LABEL[decisionStatus]}`,
            onClick: () => openSection("agents-inteligencias")
          },
          {
            label: "Conversa",
            icon: "integration",
            status: conversationStatus === "executavel_via_proposta" ? "verificada" : "aguardando",
            hint: `Conversa: ${INTELLIGENCE_FUNCTION_STATUS_LABEL[conversationStatus]}`,
            onClick: () => openSection("agents-inteligencias")
          },
          {
            label: "Propostas",
            icon: "approval",
            badge: pending.length,
            status: pending.length ? `${pending.length} aguardando` : "em dia",
            hint: pending.length ? `${pending.length} propostas aguardando decisão` : "Nenhuma proposta pendente",
            onClick: () => openSection("agents-proposals")
          },
          {
            label: "Concessões",
            icon: "matching",
            color: "#6fb3a6",
            badge: activeGrants.length,
            status: `${activeGrants.length} ativas`,
            hint: `${activeGrants.length} concessões ativas`,
            onClick: () => openSection("agents-grants")
          },
          {
            label: "Memória",
            icon: "document",
            color: "#a58ac2",
            status: memoryTotal === null ? "sem leitura" : `${memoryTotal} registros`,
            hint: memoryTotal === null ? "Memória sem leitura" : `${memoryTotal} registros na memória viva dos workspaces, separados por workspace`,
            onClick: () => openSection("agents-brain")
          },
          {
            label: "Auditoria",
            icon: "audit",
            badge: auditEventCount ?? 0,
            status: auditEventCount === null ? "sem leitura" : `${auditEventCount} eventos`,
            hint: auditEventCount === null ? "Auditoria sem leitura" : `${auditEventCount} eventos recentes dos agentes`,
            onClick: () => openSection("agents-auditoria")
          }
        ]}
      />

      <details className="card cockpit-card" style={panelStyle}>
        <PanelSummary title="Galeria de expressões da Rubi" status="governança RSBUILD" />
        <p style={mutedStyle}>Mesma Rubi da Central e do botão. Cada expressão nasce de estado real; concluído é transitório pós-ação.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))", gap: 12 }}>
          {RUBI_EXPRESSIONS.map((expression) => (
            <figure key={expression} style={{ margin: 0, display: "grid", justifyItems: "center", gap: 6, textAlign: "center" }}>
              <RubiPresence state={expression} size={104} />
              <figcaption style={{ fontSize: 12.5 }}><strong>{expression}</strong><br /><span style={mutedStyle}>{RUBI_EXPRESSION_LABELS[expression]}</span></figcaption>
            </figure>
          ))}
        </div>
      </details>
      {notice && (
        <div className="notice" role="status" style={{ margin: 0 }}>
          {notice}
          <button onClick={() => setNotice("")} style={{ minWidth: 44, minHeight: 44 }}>×</button>
        </div>
      )}

      <details id="agents-mae" className="card cockpit-card" style={panelStyle}>
        <PanelSummary title="Rubi Central" status={MOTHER_PRESENCE_LABEL[presence]} />
        <div className="agents-cards">
          <article style={cardStyle}>
            <strong style={{ fontSize: 13.5, color: "var(--ink)" }}>Despertar</strong>
            <div style={mutedStyle}>
              {wake?.lastWakeAt
                ? `Último: ${formatDateTimePtBr(wake.lastWakeAt)}${wake.lastOrigin === "cron" ? " (programado)" : wake.lastOrigin === "manual" ? " (manual)" : ""}`
                : "Ainda sem despertar registrado."}
            </div>
            <div style={mutedStyle}>
              {wake ? `Próxima revisão: ${formatDateTimePtBr(wake.nextWakeAt)}` : "Despertar programado 1x ao dia."}
            </div>
            {wake?.lastOutcome && (
              <div style={mutedStyle}>Última observação: {wakeOutcomeLabel[wake.lastOutcome] ?? wake.lastOutcome}</div>
            )}
            <div>
              <button
                type="button"
                className="primary-button"
                disabled={!motherOrganization || motherDecisionBusy}
                onClick={() => void consultMotherDecision()}
                style={{ minHeight: 44, fontSize: 12.5, padding: "8px 16px" }}
              >
                {motherPrimaryLabel(presence, motherDecisionBusy)}
              </button>
            </div>
          </article>
          <article style={cardStyle}>
            <strong style={{ fontSize: 13.5, color: "var(--ink)" }}>Fila e workspaces</strong>
            <div style={mutedStyle}>{pending.length} proposta(s) aguardando decisão.</div>
            <div style={mutedStyle}>{operatingChildren}/{childrenWorkspaces.length} Rubis de workspace operando · {childEscalations} escalação(ões) aguardando.</div>
            <div style={mutedStyle}>A Rubi Central observa, propõe e espera aprovação. Nada executa sozinho.</div>
            <div style={mutedStyle}>Despertar e Consultar decisão usam o mesmo fluxo governado: observar, decidir, propor.</div>
            <div style={mutedStyle}>Rubi Central ativa = despertou no último ciclo diário; em repouso, o primário vira Despertar.</div>
            {wake?.lastProposal && (
              <div>
                <button type="button" className="secondary-button" onClick={() => openProposal(wake.lastProposal!.id)} style={{ fontSize: 12.5, padding: "8px 14px" }}>
                  Última proposta: {wake.lastProposal.title}
                </button>
              </div>
            )}
          </article>
        </div>
      </details>

      <details id="agents-workspaces" className="card cockpit-card" style={panelStyle}>
        <PanelSummary title="Rubis de workspace" status={`${operatingChildren}/${childrenWorkspaces.length} operando`} />
        <p style={{ margin: "0 0 12px", ...mutedStyle }}>
          Cliente fala com a própria Rubi; problema escala para a Rubi Central. Cliente nunca fala com a Rubi Central.
        </p>
        <div className="agents-cards">
          {childrenWorkspaces.map((child) => (
            <article key={child.organization.id} style={{ ...cardStyle, borderColor: child.nextToConnect ? "#C05621" : "var(--line)" }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <strong style={{ fontSize: 13.5, color: "var(--ink)" }}>{child.organization.displayName}</strong>
                <span style={chipStyle}>{environmentLabel(child.organization.environment)}</span>
                {child.nextToConnect && (
                  <span style={{ ...chipStyle, fontWeight: 700, color: "#9C4221", borderColor: "#C05621" }}>Próximo a ligar</span>
                )}
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: child.state === "operando" ? "#059669" : "#D97706" }}>
                {CHILD_STATE_LABEL[child.state]}
              </div>
              <div style={mutedStyle}>
                {child.lastProposal
                  ? `Última proposta: ${child.lastProposal.title} · ${formatDateTimePtBr(child.lastProposal.requestedAt)}`
                  : "Sem proposta registrada."}
              </div>
              <div style={mutedStyle}>
                {child.pendingProposals > 0
                  ? `${child.pendingProposals} escalação(ões) aguardando decisão.`
                  : "Sem escalação aguardando."}
              </div>
              <div style={mutedStyle}>{child.promotionGate}</div>
            </article>
          ))}
          {childrenWorkspaces.length === 0 && (
            <p style={{ margin: 0, ...mutedStyle }}>Nenhuma Rubi de workspace registrada.</p>
          )}
        </div>
      </details>

      <details id="agents-inteligencias" className="card cockpit-card" style={panelStyle}>
        <PanelSummary title="Inteligências por função" status="só a Rubi Central vê; cliente vê função" />
        <div className="agents-cards">
          {functionCard({
            anchorId: "agents-decisao",
            title: "Decisão",
            status: decisionStatus,
            assignment: decisionAssignment,
            credential: decisionCredential
          })}
          {functionCard({
            anchorId: "agents-conversa",
            title: "Conversa",
            status: conversationStatus,
            assignment: conversationAssignment,
            credential: conversationCredential
          })}
        </div>
      </details>

      <details id="agents-proposals" className="card cockpit-card" style={panelStyle} open={pending.length > 0}>
        <PanelSummary title="Propostas" status={pending.length ? `${pending.length} aguardando` : "em dia"} />
        <p style={{ margin: "0 0 12px", ...mutedStyle }}>
          Fila de decisão. <strong style={{ color: "var(--ink)" }}>Aprovado ≠ executado</strong> — aprovar abre a seção alvo para você agir.
        </p>
        <div style={{ display: "grid", gap: 12 }}>
          {pending.map((p) => (
            <article key={p.id} id={`proposal-${p.id}`} style={{ ...cardStyle, border: highlightProposalId === p.id ? "2px solid #C05621" : "1px solid var(--line)", boxShadow: highlightProposalId === p.id ? "0 0 0 4px rgba(192,86,33,.15)" : undefined }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 240 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13.5, color: "var(--ink)" }}>{p.title}</strong>
                    <StatusBadge status={p.status} />
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                    <span style={{ ...chipStyle, fontWeight: 700, color: "#9C4221" }}>
                      {p.payload?.source === "decisao"
                        ? "Origem: Decisão da Rubi Central"
                        : `Origem: ${proposalOriginLabel({ payload: p.payload, agentName: p.agentName })}`}
                    </span>
                    <span style={chipStyle}>{p.organizationName ?? "—"}</span>
                    {typeof p.payload?.confidence === "number" && (
                      <span style={chipStyle}>
                        Confiança {Math.round(p.payload.confidence * 100)}%{p.payload.lowConfidence ? " · baixa" : ""}
                      </span>
                    )}
                    <span style={chipStyle}>{formatDateTimePtBr(p.requestedAt)}</span>
                  </div>
                  {p.summary && (
                    <p style={{ margin: "8px 0 0", fontSize: 12.5, color: "var(--ink)", lineHeight: 1.55 }}>{p.summary}</p>
                  )}
                  <div style={{ marginTop: 8, fontSize: 12.5, fontWeight: 600, color: "var(--muted)" }}>
                    {proposalNextStepLabel({ status: p.status, payload: p.payload })}
                  </div>
                </div>
                {canDecide && (
                  <div style={{ display: "flex", gap: 8, flexShrink: 0, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={busyId === p.id}
                      onClick={() => decide(p.id, "approved", p)}
                      style={{ borderColor: "#059669", color: "#059669", fontSize: 12.5, padding: "8px 16px" }}
                    >
                      Aprovar
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={busyId === p.id}
                      onClick={() => decide(p.id, "rejected", p)}
                      style={{ borderColor: "#DC2626", color: "#DC2626", fontSize: 12.5, padding: "8px 16px" }}
                    >
                      Rejeitar
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
          {pending.length === 0 && (
            <p style={{ margin: 0, ...mutedStyle }}>Nenhuma proposta pendente.</p>
          )}
        </div>
        {decided.length > 0 && (
          <details style={{ marginTop: 14 }}>
            <summary style={{ ...summaryStyle, fontSize: 13.5 }}>Decididas · {decided.length}</summary>
            <div style={{ display: "grid", gap: 10, marginTop: 8 }}>
              {decided.slice(0, 10).map((p) => {
                const target = p.status === "approved" ? proposalTargetSection({ payload: p.payload }) : null;
                return (
                  <article key={p.id} id={`proposal-${p.id}`} style={{ padding: "10px 14px", borderRadius: 6, background: "var(--surface)", border: "1px solid var(--line)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ink)" }}>{p.title}</span>
                      <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>
                        {proposalOriginLabel({ payload: p.payload, agentName: p.agentName })} → {p.organizationName ?? "—"} · {proposalNextStepLabel({ status: p.status, payload: p.payload })}
                        {p.decisionReason ? ` · Motivo: ${p.decisionReason}` : ""}
                      </div>
                    </div>
                    <StatusBadge status={p.status} />
                    {target && (
                      <button type="button" className="secondary-button" onClick={() => openSection(target)} style={{ fontSize: 12.5, padding: "8px 14px" }}>
                        Abrir seção alvo
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          </details>
        )}
      </details>

      <details id="agents-grants" className="card cockpit-card" style={panelStyle}>
        <PanelSummary title="Concessões" status={`${activeGrants.length} operacionais${irregularGrants.length ? ` · ${irregularGrants.length} em espera por limite` : ""}`} />
        <p style={{ margin: "0 0 12px", ...mutedStyle }}>Quem pode o quê, onde, até quando e com qual teto diário. Sem validade futura e teto, fica em espera e não opera.</p>
        <div className="agents-cards">
          {data.grants.map((grant) => (
            <article key={grant.id} style={cardStyle}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <strong style={{ fontSize: 13.5, color: "var(--ink)" }}>{grant.agentName ?? "Agente"}</strong>
                <span style={{ color: "var(--muted)" }}>→</span>
                <strong style={{ fontSize: 13.5, color: "var(--ink)" }}>{grant.organizationName ?? "—"}</strong>
                <StatusBadge status={grant.status} />
                {grant.status === "active" && !assessAgentGrant(grant).operational && (
                  <span style={{ ...chipStyle, color: "#B42318" }}>Em espera · {grantIssueSummary(grant)}</span>
                )}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {grant.capabilities.map((cap) => (
                  <span key={cap} style={chipStyle}>{capabilityLabel(cap)}</span>
                ))}
                {grant.capabilities.length === 0 && <span style={mutedStyle}>Sem capacidade concedida.</span>}
              </div>
              <div style={mutedStyle}>
                {[
                  grant.entitledEnvironments?.length
                    ? grant.entitledEnvironments.map(environmentLabel).join(" · ")
                    : null,
                  accessModeLabel(grant.accessMode),
                  grant.expiresAt ? `válida até ${formatDateTimePtBr(grant.expiresAt)}` : "sem validade definida",
                  grant.dailyTokenBudget
                    ? `teto ${grant.dailyTokenBudget.toLocaleString("pt-BR")} tokens/dia`
                    : "sem teto diário"
                ].filter(Boolean).join(" · ")}
              </div>
              {grant.status === "active" && !assessAgentGrant(grant).operational && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 8, alignItems: "end" }}>
                  <label style={{ display: "grid", gap: 4, fontSize: 12.5, fontWeight: 700, color: "var(--ink)" }}>
                    Validade
                    <input type="date" value={(grantDrafts[grant.id]?.expiresAt ?? grant.expiresAt?.slice(0, 10) ?? "")}
                      onChange={(e) => setGrantDrafts((current) => ({ ...current, [grant.id]: { expiresAt: e.target.value, dailyTokenBudget: current[grant.id]?.dailyTokenBudget ?? (grant.dailyTokenBudget ? String(grant.dailyTokenBudget) : "") } }))}
                      style={{ minHeight: 44, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 16 }} />
                  </label>
                  <label style={{ display: "grid", gap: 4, fontSize: 12.5, fontWeight: 700, color: "var(--ink)" }}>
                    Teto diário (tokens)
                    <input type="number" min={1} max={2000000} inputMode="numeric" value={(grantDrafts[grant.id]?.dailyTokenBudget ?? (grant.dailyTokenBudget ? String(grant.dailyTokenBudget) : ""))}
                      onChange={(e) => setGrantDrafts((current) => ({ ...current, [grant.id]: { expiresAt: current[grant.id]?.expiresAt ?? grant.expiresAt?.slice(0, 10) ?? "", dailyTokenBudget: e.target.value } }))}
                      style={{ minHeight: 44, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 16 }} />
                  </label>
                  <button type="button" className="primary-button" disabled={grantBusyId === grant.id} onClick={() => regularizeGrant(grant)} style={{ minHeight: 44 }}>
                    {grantBusyId === grant.id ? "Regularizando…" : "Regularizar limites"}
                  </button>
                </div>
              )}
              <details>
                <summary style={{ ...summaryStyle, fontSize: 12.5, color: "var(--muted)" }}>Detalhe técnico</summary>
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 6 }}>
                  {grant.capabilities.map((cap) => (
                    <code key={cap} style={{ fontSize: 12, padding: "1px 6px", borderRadius: 4, background: "var(--surface)", border: "1px solid var(--line)", color: "var(--muted)" }}>
                      {cap}
                    </code>
                  ))}
                </div>
              </details>
            </article>
          ))}
          {data.grants.length === 0 && (
            <p style={{ margin: 0, ...mutedStyle }}>Nenhuma concessão de agente registrada.</p>
          )}
        </div>
      </details>

      <LgpdPrivacyPanel organizations={data.organizations ?? []} />

      <details id="agents-brain" className="card cockpit-card" style={panelStyle}>
        <PanelSummary title="Memória viva do workspace" status={memoryTotal === null ? "sem leitura" : `${memoryTotal} registros`} />
        <p style={{ margin: "0 0 12px", ...mutedStyle }}>
          O que o motor observou, raciocinou, propôs e o humano decidiu — por workspace, sem vazar entre empresas nem de QA para o operacional.
          A Rubi Central vê só agregados e escalações; o detalhe fica no workspace. Aprendizado só vira regra após revisão humana — memória não altera o motor nem executa.
        </p>
        {data.childMemory ? (
          <div style={{ display: "grid", gap: 12, marginBottom: 16 }}>
            <div style={{ ...cardStyle, gap: 4 }} role="status">
              <strong style={{ fontSize: 13, color: "var(--ink)" }}>O que a Rubi Central vê</strong>
              <span style={mutedStyle}>
                {data.childMemory.motherAggregate.totals.observacao} observações · {data.childMemory.motherAggregate.totals.raciocinio} raciocínios · {data.childMemory.motherAggregate.totals.proposta} propostas · {data.childMemory.motherAggregate.totals.decisao} decisões · {data.childMemory.motherAggregate.escalations.filter((e) => e.pending).length} escalação(ões) aguardando
              </span>
              {data.childMemory.motherAggregate.escalations.slice(0, 3).map((e) => (
                <span key={`${e.organizationId}-${e.occurredAt}-${e.title}`} style={mutedStyle}>
                  Escalação: {e.title} · {data.organizations?.find((o) => o.id === e.organizationId)?.displayName ?? "workspace"} · {formatDateTimePtBr(e.occurredAt)}{e.pending ? " · aguardando" : ""}
                </span>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <label style={{ display: "grid", gap: 4, fontSize: 12.5, fontWeight: 700, color: "var(--ink)" }}>
                Rubi do Workspace
                <select
                  value={selectedMemoryChild?.organization.id ?? ""}
                  onChange={(e) => setMemoryChildId(e.target.value)}
                  style={{ minHeight: 44, padding: "8px 12px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 13.5 }}
                >
                  {childrenWorkspaces.map((child) => (
                    <option key={child.organization.id} value={child.organization.id}>
                      {child.organization.displayName} · {environmentLabel(child.organization.environment)}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ display: "grid", gap: 4, fontSize: 12.5, fontWeight: 700, color: "var(--ink)", flex: 1, minWidth: 200 }}>
                Buscar na memória
                <input
                  type="search"
                  value={memorySearch}
                  onChange={(e) => setMemorySearch(e.target.value)}
                  placeholder="fato, raciocínio, regra…"
                  style={{ minHeight: 44, padding: "8px 12px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 13.5 }}
                />
              </label>
              <div style={{ display: "flex", gap: 8, alignSelf: "end", flexWrap: "wrap" }}>
                <button type="button" className="secondary-button" disabled={visibleMemoryItems.length === 0} onClick={() => exportMemory("json")} style={{ fontSize: 12.5, padding: "8px 14px" }}>Exportar JSON</button>
                <button type="button" className="secondary-button" disabled={visibleMemoryItems.length === 0} onClick={() => exportMemory("csv")} style={{ fontSize: 12.5, padding: "8px 14px" }}>Exportar CSV</button>
              </div>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }} role="group" aria-label="Filtrar memória">
              {CHILD_MEMORY_FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  aria-pressed={memoryFilter === f.key}
                  onClick={() => setMemoryFilter(f.key)}
                  style={{ ...chipStyle, minHeight: 44, padding: "8px 14px", cursor: "pointer", fontWeight: memoryFilter === f.key ? 800 : 600, borderColor: memoryFilter === f.key ? "#C05621" : "var(--line)", color: memoryFilter === f.key ? "#9C4221" : "var(--ink)" }}
                >
                  {f.label}
                </button>
              ))}
            </div>
            {selectedMemory && selectedMemory.items.length === 0 ? (
              <p style={{ margin: 0, ...mutedStyle }} role="status">
                Sem registros de memória neste workspace ainda. Quando o motor observar, propor ou o operador decidir, o registro aparece aqui — nada é inventado.
              </p>
            ) : visibleMemoryItems.length === 0 ? (
              <p style={{ margin: 0, ...mutedStyle }} role="status">Nenhum registro neste filtro/busca.</p>
            ) : (
              <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 8 }}>
                {visibleMemoryItems.map((item) => {
                  const stages = chainStages(selectedMemory?.items ?? [], item.chainKey);
                  return (
                    <li key={item.id} style={{ ...cardStyle, gap: 4 }}>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <span style={{ ...chipStyle, fontWeight: 700 }}>{CHILD_MEMORY_CATEGORY_LABEL[item.category]}</span>
                        <strong style={{ fontSize: 13.5, color: "var(--ink)", flex: 1, minWidth: 200 }}>{item.title}</strong>
                        <span style={mutedStyle}>{formatDateTimePtBr(item.occurredAt)}</span>
                      </div>
                      {item.reasoning && <span style={mutedStyle}>{item.reasoning}</span>}
                      <details>
                        <summary style={{ ...summaryStyle, fontSize: 12.5, color: "var(--muted)" }}>Detalhe do registro</summary>
                        <div style={{ display: "grid", gap: 3, marginTop: 6 }}>
                          {item.fact && <span style={mutedStyle}>Fato: {item.fact}</span>}
                          {item.ruleVersion && <span style={mutedStyle}>Regra/capacidade: {item.ruleVersion}</span>}
                          {item.confidence !== null && <span style={mutedStyle}>Confiança: {Math.round(item.confidence * 100)}%</span>}
                          {item.risk !== null && <span style={mutedStyle}>Risco: {Math.round(item.risk * 100)}%</span>}
                          {item.proposalRef && <span style={mutedStyle}>Proposta: {item.proposalRef}</span>}
                          {item.operatorDecision && <span style={mutedStyle}>Decisão do operador: {item.operatorDecision}</span>}
                          {item.outcome && <span style={mutedStyle}>Desfecho: {item.outcome}</span>}
                          {item.escalation && <span style={mutedStyle}>Escalação: {item.escalation}</span>}
                          {item.fingerprint && <span style={mutedStyle}>Fingerprint/hash: <code style={{ fontSize: 12 }}>{item.fingerprint}</code></span>}
                          {stages.length > 0 && <span style={mutedStyle}>Elo ligado: {stages.join(" → ")}</span>}
                          <span style={mutedStyle}>Fonte: {item.source} · workspace isolado</span>
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ol>
            )}
            <p style={{ margin: 0, ...mutedStyle }}>
              Retenção: registros append-only nas fontes do banco; a tela mostra os mais recentes{selectedMemory?.truncated ? " (janela cheia — exporte para auditar o que está em tela)" : ""} e exportar não apaga nem altera a memória.
              Próximo gate: persistir a observação/raciocínio do motor antes da decisão do operador (hoje só pousa o que a decisão/baixa/proposta registrou).
            </p>
          </div>
        ) : (
          <p style={{ margin: "0 0 12px", ...mutedStyle }} role="status">Memória sem leitura agora — nenhum registro inventado.</p>
        )}
        <details>
          <summary style={{ ...summaryStyle, fontSize: 13.5 }}>Alma e consumo</summary>
          <p style={{ margin: "8px 0 12px", ...mutedStyle }}>
            Alma é o registro do agente; memória é o que ele já decidiu com humanos, separada por empresa.
          </p>
        <div style={{ display: "grid", gap: 12 }}>
          {data.agents.map((agent) => {
            const agentGrants = data.grants.filter((g) => g.agentId === agent.id);
            const rows = agentGrants.length ? agentGrants : [null];
            const agentProposals = data.proposals.filter((pr) => pr.agentId === agent.id);
            const pendingCount = agentProposals.filter((pr) => pr.status === "pending").length;
            return (
              <article key={agent.id} style={cardStyle}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 14, color: "var(--ink)" }}>{agent.displayName}</strong>
                  <StatusBadge status={agent.status} />
                  <span style={mutedStyle}>
                    alma: {agent.kind} · v{agent.version} · {agent.protocol.toUpperCase()}
                  </span>
                  <span style={mutedStyle}>
                    memória: {agentProposals.length} proposta(s), {pendingCount} aguardando humano
                  </span>
                </div>
                {agent.description && (
                  <p style={{ margin: 0, ...mutedStyle }}>{agent.description}</p>
                )}
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {agent.capabilities.map((cap) => (
                    <span key={cap} style={chipStyle}>{capabilityLabel(cap)}</span>
                  ))}
                </div>
                <div style={{ display: "grid", gap: 8 }}>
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
                          {grant?.entitledEnvironments?.length ? (
                            <span style={mutedStyle}>{grant.entitledEnvironments.map(environmentLabel).join(" · ")}</span>
                          ) : null}
                        </div>
                        <div style={mutedStyle}>
                          Memória da organização: {memory
                            ? `${memory.total} decisão(ões) de conciliação${memory.lastAt ? `, última em ${formatDateTimePtBr(memory.lastAt)}` : ""}`
                            : "sem leitura"}
                          {" · "}Consumo: {usage
                            ? `${usage.today.toLocaleString("pt-BR")} tokens hoje${grant?.dailyTokenBudget ? ` de ${grant.dailyTokenBudget.toLocaleString("pt-BR")}/dia` : ""} · ${usage.last7d.toLocaleString("pt-BR")} em 7 dias`
                            : "sem leitura"}
                          {" · "}Último evento: {lastEvent ? `${auditEventLabel(lastEvent.eventType)} em ${formatDateTimePtBr(lastEvent.occurredAt)}` : "nenhum registrado"}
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
                <details>
                  <summary style={{ ...summaryStyle, fontSize: 12.5, color: "var(--muted)" }}>Detalhe técnico</summary>
                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 6 }}>
                    {agent.capabilities.map((cap) => (
                      <code key={cap} style={{ fontSize: 12, padding: "1px 6px", borderRadius: 4, background: "var(--surface)", border: "1px solid var(--line)", color: "var(--muted)" }}>
                        {cap}
                      </code>
                    ))}
                  </div>
                </details>
              </article>
            );
          })}
          {data.agents.length === 0 && (
            <p style={{ margin: 0, ...mutedStyle }}>Nenhum agente registrado — o cérebro nasce com o primeiro registro.</p>
          )}
        </div>
        </details>
      </details>

      <details id="agents-auditoria" className="card cockpit-card" style={panelStyle}>
        <PanelSummary title="Auditoria" status={auditEventCount === null ? "sem leitura" : `${auditEventCount} eventos recentes`} />
        {data.brain && data.brain.recentEvents.length > 0 ? (
          <>
            <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 0 }}>
              {data.brain.recentEvents.slice(0, 12).map((e, i) => (
                <li key={`${e.occurredAt}-${i}`} style={{ display: "flex", gap: 12, padding: "10px 0", borderBottom: "1px solid var(--line)", flexWrap: "wrap" }}>
                  <span style={{ ...mutedStyle, minWidth: 150 }}>{formatDateTimePtBr(e.occurredAt)}</span>
                  <strong style={{ fontSize: 13, color: "var(--ink)", flex: 1, minWidth: 200 }}>{auditEventLabel(e.eventType)}</strong>
                  <span style={mutedStyle}>
                    {data.organizations?.find((o) => o.id === e.organizationId)?.displayName ?? "organização"}
                  </span>
                </li>
              ))}
            </ol>
            <details style={{ marginTop: 10 }}>
              <summary style={{ ...summaryStyle, fontSize: 12.5, color: "var(--muted)" }}>Detalhe técnico</summary>
              <div style={{ display: "grid", gap: 4, marginTop: 6 }}>
                {data.brain.recentEvents.slice(0, 12).map((e, i) => (
                  <code key={`${e.occurredAt}-raw-${i}`} style={{ fontSize: 12, color: "var(--muted)" }}>
                    {formatDateTimePtBr(e.occurredAt)} · {e.eventType}{e.actorKind ? ` · ${e.actorKind}` : ""}
                  </code>
                ))}
              </div>
            </details>
          </>
        ) : (
          <p style={{ margin: 0, ...mutedStyle }}>
            {data.brain ? "Nenhum evento de agente registrado ainda." : "Auditoria sem leitura agora."}
          </p>
        )}
      </details>

      <details id="agents-configuration" className="card cockpit-card" style={panelStyle}>
        <PanelSummary title="Configuração RSBUILD" status="catálogo, atribuição, credenciais e conexões" />
        <p style={{ margin: "0 0 16px", ...mutedStyle }}>
          Provedor, modelo e chave ficam só nesta área administrativa. Cliente nunca vê Jev, Groq ou modelo — só a função.
        </p>
        <h3 style={{ margin: "0 0 10px", fontSize: 14, color: "var(--ink)" }}>Credenciais por organização</h3>
        <div style={{ display: "grid", gap: 10, marginBottom: 16 }}>
          {credentials.map((cred) => {
            const org = data.organizations?.find((o) => o.id === cred.organizationId);
            return (
              <div key={`${cred.organizationId}-${cred.agentSlug}`} style={{ padding: "12px 16px", borderRadius: 8, border: "1px solid var(--line)", background: "var(--surface-raised)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 220 }}>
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
                    <button type="button" className="secondary-button" disabled={credBusy} onClick={() => removeCredential(cred.organizationId, cred.agentSlug)} style={{ fontSize: 12.5, padding: "8px 14px", borderColor: "#DC2626", color: "#DC2626" }}>
                      Remover
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {credentials.length === 0 && (
            <p style={{ margin: 0, ...mutedStyle }}>Nenhuma credencial de API configurada. A Rubi usa a configuração do ambiente até a primeira ser salva aqui.</p>
          )}
        </div>
        {canDecide && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 20 }}>
            <select aria-label="Organização da credencial" value={credOrg} onChange={(e) => setCredOrg(e.target.value)} style={{ minHeight: 44, padding: "8px 10px", borderRadius: 6, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 13 }}>
              <option value="">Organização…</option>
              {(data.organizations ?? []).map((org) => (
                <option key={org.id} value={org.id}>{org.displayName}{org.environment ? ` (${org.environment})` : ""}</option>
              ))}
            </select>
            <select aria-label="Provedor da credencial" value={credProvider} onChange={(e) => { const nextProvider = e.target.value; setCredModel(nextCredentialModel({ currentProvider: credProvider, nextProvider, currentModel: credModel })); setCredProvider(nextProvider); }} style={{ minHeight: 44, padding: "8px 10px", borderRadius: 6, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 13 }}>
              <option value="groq">Groq</option>
              <option value="gemini">Gemini</option>
              <option value="openrouter">OpenRouter</option>
              <option value="jev">{jevCredentialLabel}</option>
            </select>
            <input aria-label="Modelo" value={credModel} onChange={(e) => setCredModel(e.target.value)} placeholder="Modelo" style={{ minHeight: 44, padding: "8px 10px", borderRadius: 6, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 13, minWidth: 200, flex: "1 1 200px" }} />
            <input aria-label="Chave da API" type="password" value={credKey} onChange={(e) => setCredKey(e.target.value)} placeholder="Chave da API" autoComplete="off" style={{ minHeight: 44, padding: "8px 10px", borderRadius: 6, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 13, minWidth: 220, flex: "1 1 220px" }} />
            <button type="button" className="secondary-button" disabled={credBusy} onClick={saveCredential} style={{ fontSize: 12.5, padding: "8px 14px", borderColor: "#059669", color: "#059669" }}>
              {credBusy ? "Testando…" : "Salvar e testar"}
            </button>
          </div>
        )}
        <OmieMcpPanel organizations={(data.organizations ?? []).map((org) => ({ id: org.id, name: org.displayName }))} />
        {children && <div style={{ display: "grid", gap: 20 }}>{children}</div>}
      </details>
    </section>
  );
}
