/**
 * Memória viva do filho — linha do tempo auditável por workspace, montada
 * só de fontes reais já persistidas (sem tabela nova, sem duplicar verdade):
 *
 * - audit_events (append-only por trigger): observação/proposta/decisão da Rubi
 * - reconciliation_decisions (insert-only): decisão do operador + justificativa
 *   onde a memória do match do motor persiste na baixa
 * - settlements.observation / payable_payment_allocations.observation:
 *   raciocínio do motor gravado no desfecho
 * - dre_classifications (+events): raciocínio, confiança e regra/versão
 * - agent_action_proposals: proposta, confiança/risco, fingerprint/hash,
 *   decisão do operador e desfecho (aprovado ≠ executado)
 * - agent_organization_grants: fato de governança do filho
 *
 * Elo faltante (próximo gate, não fingido aqui): a observação/raciocínio do
 * motor ANTES da decisão do operador (sugestões da mesa/URO) hoje vive só em
 * memória de tela — não é persistida. Persisti-la exige instrumentar os
 * motores com escrita append-only governada; até lá a linha do tempo mostra
 * o raciocínio que de fato pousou (justificativa, observação da baixa, DRE,
 * proposta). Aprendizado só vira regra após revisão humana; esta memória
 * nunca altera o motor nem executa.
 *
 * Isolamento: cada item nasce preso a uma organization_id (workspace =
 * empresa+ambiente). QA e operacional são organizações distintas — memória
 * de teste nunca entra na linha do tempo do operacional. A mãe recebe só
 * agregados e escalações (motherMemoryAggregate), nunca o detalhe cru.
 * Provedor/modelo nunca aparece: texto é sanitizado na montagem.
 */

import { auditEventLabel, capabilityLabel } from "./agent-layer";

export type ChildMemoryCategory =
  | "observacao"
  | "raciocinio"
  | "proposta"
  | "decisao"
  | "escalacao";

export const CHILD_MEMORY_FILTERS: Array<{ key: ChildMemoryCategory | "todos"; label: string }> = [
  { key: "todos", label: "Todos" },
  { key: "observacao", label: "Observações" },
  { key: "raciocinio", label: "Raciocínios" },
  { key: "proposta", label: "Propostas" },
  { key: "decisao", label: "Decisões" },
  { key: "escalacao", label: "Escalações" }
];

export const CHILD_MEMORY_CATEGORY_LABEL: Record<ChildMemoryCategory, string> = {
  observacao: "Observação",
  raciocinio: "Raciocínio",
  proposta: "Proposta",
  decisao: "Decisão",
  escalacao: "Escalação"
};

/** Janela honesta de leitura por filho; retenção nas fontes é a do banco. */
export const CHILD_MEMORY_ITEM_CAP = 200;

export interface ChildMemoryItem {
  id: string;
  organizationId: string;
  category: ChildMemoryCategory;
  /** Filtros que também alcançam o item (ex.: decisão com raciocínio). */
  tags: ChildMemoryCategory[];
  title: string;
  occurredAt: string;
  /** Fato determinístico observado, quando a fonte o registra. */
  fact: string | null;
  ruleVersion: string | null;
  reasoning: string | null;
  confidence: number | null;
  risk: number | null;
  proposalRef: string | null;
  operatorDecision: string | null;
  outcome: string | null;
  escalation: string | null;
  fingerprint: string | null;
  /** Elo fato→raciocínio→proposta→decisão→desfecho quando a fonte liga. */
  chainKey: string | null;
  source: string;
}

export interface ChildMemorySources {
  auditEvents?: Array<Record<string, unknown>>;
  reconciliationDecisions?: Array<Record<string, unknown>>;
  settlements?: Array<Record<string, unknown>>;
  allocations?: Array<Record<string, unknown>>;
  dreClassifications?: Array<Record<string, unknown>>;
  dreEvents?: Array<Record<string, unknown>>;
  proposals?: Array<Record<string, unknown>>;
  grants?: Array<Record<string, unknown>>;
}

const PROVIDER_PATTERN = /\b(jev|groq|gpt-oss|openai|llama|mixtral)[\w.-]*/gi;

/** Cliente (e a linha do tempo) vê função, nunca provedor/modelo. */
export function sanitizeMemoryText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.replace(PROVIDER_PATTERN, "inteligência").trim();
  return clean ? clean.slice(0, 2000) : null;
}

function str(row: Record<string, unknown>, key: string): string | null {
  const value = row[key];
  return typeof value === "string" && value.trim() ? value : null;
}

function num(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

function base(
  row: Record<string, unknown>,
  organizationId: string,
  source: string,
  category: ChildMemoryCategory,
  title: string,
  occurredAt: string | null
): ChildMemoryItem | null {
  if (row.organization_id !== organizationId && row.organizationId !== organizationId) return null;
  if (!occurredAt || !Number.isFinite(new Date(occurredAt).getTime())) return null;
  return {
    id: `${source}:${String(row.id ?? occurredAt)}`,
    organizationId,
    category,
    tags: [category],
    title,
    occurredAt,
    fact: null,
    ruleVersion: null,
    reasoning: null,
    confidence: null,
    risk: null,
    proposalRef: null,
    operatorDecision: null,
    outcome: null,
    escalation: null,
    fingerprint: null,
    chainKey: null,
    source
  };
}

const AUDIT_CATEGORY: Record<string, ChildMemoryCategory> = {
  "rubi.tool.proposed": "proposta",
  "rubi.tool.approved": "decisao",
  "rubi.tool.rejected": "decisao",
  "rubi.tool.confirmed": "decisao",
  "rubi.tool.executed": "decisao",
  "rubi.tool.failed": "decisao"
};

const REC_DECISION_LABEL: Record<string, string> = {
  manual_match: "Conciliação confirmada pelo operador",
  erp_match: "Conciliação com título do ERP confirmada",
  unmatch: "Conciliação desfeita pelo operador"
};

const PROPOSAL_STATUS_DECISION: Record<string, string> = {
  approved: "Aprovada pelo operador (não executada)",
  rejected: "Rejeitada pelo operador",
  executed: "Confirmada e executada",
  expired: "Expirada sem decisão"
};

/**
 * Linha do tempo de UM filho. Filtro de organização é estrito: registro de
 * outra organização (inclusive o QA da mesma empresa) nunca entra.
 */
export function buildChildMemory(
  sources: ChildMemorySources,
  organizationId: string
): { items: ChildMemoryItem[]; truncated: boolean } {
  const items: ChildMemoryItem[] = [];
  const push = (item: ChildMemoryItem | null) => {
    if (item) items.push(item);
  };

  for (const row of sources.auditEvents ?? []) {
    const eventType = str(row, "event_type") ?? "";
    const category: ChildMemoryCategory = /escalat/i.test(eventType)
      ? "escalacao"
      : AUDIT_CATEGORY[eventType] ?? "observacao";
    const item = base(row, organizationId, "audit_events", category, auditEventLabel(eventType), str(row, "occurred_at"));
    if (!item) continue;
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    item.proposalRef = str(meta, "proposalId");
    item.chainKey = item.proposalRef ?? str(row, "correlation_id");
    item.fact = sanitizeMemoryText(meta.outcome) ?? str(row, "entity_type");
    if (category === "escalacao") item.escalation = "Escalado para a Rubi Central";
    if (eventType === "rubi.tool.executed") item.outcome = "Executado e registrado";
    if (eventType === "rubi.tool.failed") item.outcome = "Falhou e ficou registrado";
    push(item);
  }

  for (const row of sources.reconciliationDecisions ?? []) {
    const item = base(
      row, organizationId, "reconciliation_decisions", "decisao",
      REC_DECISION_LABEL[str(row, "decision_type") ?? ""] ?? "Decisão de conciliação",
      str(row, "created_at")
    );
    if (!item) continue;
    item.reasoning = sanitizeMemoryText(row.justification);
    if (item.reasoning) item.tags.push("raciocinio");
    item.operatorDecision = item.title;
    item.outcome = str(row, "decision_type") === "unmatch" ? "Vínculo desfeito" : "Vínculo registrado";
    item.chainKey = str(row, "financial_record_id");
    item.fact = item.chainKey ? "Movimento bancário relacionado a título" : null;
    push(item);
  }

  for (const [rows, source, title] of [
    [sources.settlements ?? [], "settlements", "Baixa registrada com memória do motor"],
    [sources.allocations ?? [], "payable_payment_allocations", "Alocação registrada com memória do motor"]
  ] as const) {
    for (const row of rows) {
      const reasoning = sanitizeMemoryText(row.observation);
      if (!reasoning) continue;
      const item = base(row, organizationId, source, "decisao", title, str(row, "created_at"));
      if (!item) continue;
      item.reasoning = reasoning;
      item.tags.push("raciocinio");
      item.outcome = str(row, "status") === "estornada" || str(row, "status") === "reversed"
        ? "Baixa estornada" : "Baixa confirmada";
      item.chainKey = str(row, "financial_record_id") ?? str(row, "receivable_title_id") ?? str(row, "payable_title_id");
      item.fingerprint = str(row, "idempotency_key");
      push(item);
    }
  }

  for (const row of sources.dreClassifications ?? []) {
    const item = base(
      row, organizationId, "dre_classifications", "raciocinio",
      str(row, "source") === "manual" ? "Classificação registrada por humano" : "Classificação sugerida pela regra",
      str(row, "updated_at") ?? str(row, "created_at")
    );
    if (!item) continue;
    item.reasoning = sanitizeMemoryText(row.reason);
    item.ruleVersion = sanitizeMemoryText(row.rule_version);
    item.confidence = num(row.confidence);
    item.fact = sanitizeMemoryText(row.account_code)
      ? `Conta ${sanitizeMemoryText(row.account_code)} · ${sanitizeMemoryText(row.treatment) ?? ""}`.trim()
      : null;
    item.operatorDecision = str(row, "reviewed_at")
      ? `Revisado em ${str(row, "reviewed_at")}` : null;
    item.outcome = str(row, "status");
    item.chainKey = str(row, "financial_record_id");
    push(item);
  }

  for (const row of sources.dreEvents ?? []) {
    const eventType = str(row, "event_type") ?? "";
    const category: ChildMemoryCategory = eventType === "suggested" ? "raciocinio" : "decisao";
    const item = base(row, organizationId, "dre_classification_events", category,
      eventType === "suggested" ? "Classificação sugerida" : `Classificação: ${eventType}`,
      str(row, "created_at"));
    if (!item) continue;
    item.reasoning = sanitizeMemoryText(row.reason);
    if (item.reasoning && category !== "raciocinio") item.tags.push("raciocinio");
    item.chainKey = str(row, "financial_record_id");
    push(item);
  }

  for (const row of sources.proposals ?? []) {
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    const isEscalation = payload.source === "escalacao";
    const item = base(
      row, organizationId, "agent_action_proposals",
      isEscalation ? "escalacao" : "proposta",
      sanitizeMemoryText(row.title) ?? "Proposta registrada",
      str(row, "requested_at") ?? str(row, "requestedAt")
    );
    if (!item) continue;
    item.fact = sanitizeMemoryText(row.summary);
    item.reasoning = sanitizeMemoryText(payload.reasoning) ?? sanitizeMemoryText(payload.reason);
    if (item.reasoning) item.tags.push("raciocinio");
    item.confidence = num(payload.confidence);
    item.risk = num(payload.governanceRisk) ?? num(payload.risk);
    item.proposalRef = str(row, "id");
    item.chainKey = item.proposalRef ?? str(row, "correlation_id");
    item.fingerprint = str(row, "input_fingerprint") ?? str(row, "inputFingerprint")
      ?? str(row, "payload_hash") ?? str(row, "payloadHash");
    const status = str(row, "status") ?? "pending";
    item.operatorDecision = PROPOSAL_STATUS_DECISION[status] ?? null;
    if (item.operatorDecision) item.tags.push("decisao");
    item.outcome = status === "executed"
      ? "Executada e registrada"
      : status === "approved" ? "Aprovado ≠ executado" : null;
    if (isEscalation) item.escalation = "Workspace escalou para a Rubi Central";
    const capability = str(row, "capability");
    if (capability) item.ruleVersion = capabilityLabel(capability);
    push(item);
  }

  for (const row of sources.grants ?? []) {
    const item = base(row, organizationId, "agent_organization_grants", "observacao",
      "Concessão do workspace registrada", str(row, "created_at") ?? str(row, "createdAt"));
    if (!item) continue;
    const caps = Array.isArray(row.capabilities) ? row.capabilities : [];
    item.fact = caps.length
      ? caps.map((c) => capabilityLabel(String(c))).join(" · ")
      : "Sem capacidade concedida";
    item.outcome = str(row, "status");
    push(item);
  }

  items.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id));
  return { items: items.slice(0, CHILD_MEMORY_ITEM_CAP), truncated: items.length > CHILD_MEMORY_ITEM_CAP };
}

export function filterChildMemory(
  items: ChildMemoryItem[],
  filter: ChildMemoryCategory | "todos",
  search: string
): ChildMemoryItem[] {
  const term = search.trim().toLowerCase();
  return items.filter((item) => {
    if (filter !== "todos" && !item.tags.includes(filter)) return false;
    if (!term) return true;
    const haystack = [item.title, item.fact, item.reasoning, item.ruleVersion, item.outcome, item.source]
      .filter(Boolean).join(" ").toLowerCase();
    return haystack.includes(term);
  });
}

export interface MotherMemoryAggregate {
  totals: Record<ChildMemoryCategory, number>;
  /** Só título/status/workspace — nenhum raciocínio ou fato cru do cliente. */
  escalations: Array<{ organizationId: string; title: string; occurredAt: string; pending: boolean }>;
}

/** O que a Rubi Central vê: contagens e escalações. Detalhe fica no filho. */
export function motherMemoryAggregate(
  byOrganization: Record<string, ChildMemoryItem[]>
): MotherMemoryAggregate {
  const totals: Record<ChildMemoryCategory, number> = {
    observacao: 0, raciocinio: 0, proposta: 0, decisao: 0, escalacao: 0
  };
  const escalations: MotherMemoryAggregate["escalations"] = [];
  for (const [organizationId, items] of Object.entries(byOrganization)) {
    for (const item of items) {
      totals[item.category] += 1;
      if (item.category === "escalacao") {
        escalations.push({
          organizationId,
          title: item.title,
          occurredAt: item.occurredAt,
          pending: !item.operatorDecision
        });
      }
    }
  }
  escalations.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  return { totals, escalations: escalations.slice(0, 20) };
}

/** Etapas do elo presentes numa cadeia (fato→raciocínio→proposta→decisão→desfecho). */
export function chainStages(items: ChildMemoryItem[], chainKey: string | null): string[] {
  if (!chainKey) return [];
  const chain = items.filter((i) => i.chainKey === chainKey);
  const stages: string[] = [];
  if (chain.some((i) => i.fact || i.category === "observacao")) stages.push("fato");
  if (chain.some((i) => i.reasoning)) stages.push("raciocínio");
  if (chain.some((i) => i.category === "proposta" || i.proposalRef)) stages.push("proposta");
  if (chain.some((i) => i.operatorDecision)) stages.push("decisão");
  if (chain.some((i) => i.outcome)) stages.push("desfecho");
  return stages;
}

export function childMemoryToJson(input: {
  organizationName: string;
  environment: string | null;
  filter: string;
  items: ChildMemoryItem[];
  exportedAt?: Date;
}): string {
  return JSON.stringify({
    memoriaVivaDoFilho: {
      workspace: input.organizationName,
      ambiente: input.environment,
      filtro: input.filter,
      exportadoEm: (input.exportedAt ?? new Date()).toISOString(),
      registros: input.items.length,
      retencao: "Fontes append-only no banco; exportação é cópia do que está em tela, sem apagar nem alterar a memória.",
      itens: input.items
    }
  }, null, 2);
}

function csvCell(value: string | number | null): string {
  const text = value === null ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export function childMemoryToCsv(items: ChildMemoryItem[]): string {
  const header = "quando;categoria;titulo;fato;regra_versao;raciocinio;confianca;risco;proposta;decisao_operador;desfecho;escalacao;fingerprint;fonte";
  const lines = items.map((i) => [
    i.occurredAt, CHILD_MEMORY_CATEGORY_LABEL[i.category], i.title, i.fact, i.ruleVersion,
    i.reasoning, i.confidence, i.risk, i.proposalRef, i.operatorDecision, i.outcome,
    i.escalation, i.fingerprint, i.source
  ].map(csvCell).join(";"));
  return [header, ...lines].join("\n");
}
