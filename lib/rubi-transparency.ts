/**
 * Transparência da Rubi: traduz registros REAIS (auditoria, propostas,
 * concessões) em linhas legíveis do terminal da Central.
 * Nunca inventa log, nunca expõe provedor/modelo nem metadata crua.
 */

import { RUBI_ROUTINE_EVENT, formatRoutineCheck, sanitizeRoutineFacts } from "./rubi-routines";
import { assessAgentGrant } from "./agent-grant-policy";

export type TransparencyLine = {
  id: string;
  at: string;
  kind: "despertar" | "proposta" | "decisao" | "escalacao" | "auditoria" | "rotina" | "registro";
  text: string;
  /** Camada sintetizada que a linha abre ao clicar. */
  layer: "Auditoria" | "Memória Viva" | "Proposta";
  detail: { label: string; value: string }[];
  /** Mesmo fato vindo de auditoria e da linha da proposta conta uma vez. */
  dedupeKey?: string;
};

const EVENT_LABELS: Record<string, { kind: TransparencyLine["kind"]; text: string }> = {
  "rubi.mother.wake": { kind: "despertar", text: "Despertar · observou o estado e registrou" },
  "rubi.workspace.wake": { kind: "despertar", text: "Despertar · observou o estado e registrou" },
  "rubi.tool.requested": { kind: "decisao", text: "Decisão · consultou uma ferramenta governada" },
  "rubi.workspace.escalation": { kind: "escalacao", text: "Escalação · enviada à Rubi Central" },
  "rubi.whatsapp.daily_audit": { kind: "auditoria", text: "Auditoria Diária · resumo registrado" },
  "rubi.proposal.created": { kind: "proposta", text: "Proposta criada · aguardando humano" },
  "rubi.proposal.approved": { kind: "proposta", text: "Proposta aprovada · aprovado não executa sozinho" },
  "rubi.proposal.rejected": { kind: "proposta", text: "Proposta rejeitada · nada executado" }
};

const PROVIDER_WORDS = /\b(groq|jev|openai|gpt|llm|provider|provedor|modelo)\b/i;

const ACTION_LABELS: Record<string, string> = {
  revisar_propostas_pendentes: "revisar propostas pendentes",
  revisar_concessoes: "revisar concessões",
  observar: "só observar"
};

/**
 * Cadeia real do raciocínio consultado, só do que foi auditado:
 * fato determinístico → Decisão consultada (confiança) → proposta → humano.
 * Nome de provedor/modelo nunca entra; a função é "Decisão".
 */
function decisionChainText(metadata: Record<string, unknown>): string | null {
  if (metadata.consultedIntelligences !== true) return null;
  const confidence = typeof metadata.confidence === "number"
    ? Math.round(metadata.confidence <= 1 ? metadata.confidence * 100 : metadata.confidence)
    : null;
  const action = ACTION_LABELS[String(metadata.action ?? "")] ?? null;
  const outcome = String(metadata.outcome ?? "");
  const parts = ["Fato determinístico", `Decisão consultada${confidence !== null ? ` · confiança ${confidence}%` : ""}${metadata.lowConfidence === true ? " (baixa)" : ""}`];
  if (action) parts.push(`propôs ${action}`);
  if (outcome === "proposal_created") parts.push("proposta criada → humano decide");
  else if (outcome === "proposal_reused") parts.push("proposta existente reaproveitada → humano decide");
  else if (outcome === "rejected") parts.push("sem proposta · nada executado");
  else parts.push("nada executado sozinho");
  return parts.join(" → ");
}

/** Aprendizado registrado: sync incremental vira linha do terminal. */
function syncLearningLine(
  eventType: string,
  metadata: Record<string, unknown>
): { kind: TransparencyLine["kind"]; text: string } {
  if (eventType === "integration.omie_sync_failed") {
    return {
      kind: "registro",
      text: metadata.code === "omie_rate_limited"
        ? "Aprendizado · Omie limitou o consumo; registro local preservado e backoff registrado"
        : "Aprendizado · sincronização não concluiu; registro local preservado",
    };
  }
  const side = (value: unknown) => {
    const synced = (value as { synced?: unknown } | null)?.synced;
    return typeof synced === "number" ? synced : null;
  };
  const payables = side(metadata.payables);
  const receivables = side(metadata.receivables);
  const calls = (metadata.omieCalls as { calls?: unknown } | null)?.calls;
  const counts = payables !== null ? `${payables} a pagar e ${receivables ?? 0} a receber` : "títulos atualizados";
  const mode = metadata.mode === "full" ? "leitura completa" : "só alterações desde a última sincronização";
  return {
    kind: "registro",
    text: `Aprendizado · registro atualizado (${mode}): ${counts}${typeof calls === "number" ? ` · ${calls} chamadas à Omie` : ""}`,
  };
}

export function transparencyLineFromAudit(row: {
  id: number | string;
  event_type?: string | null;
  occurred_at?: string | null;
  metadata?: Record<string, unknown> | null;
}): TransparencyLine | null {
  const eventType = String(row.event_type ?? "");
  const isSync = eventType === "integration.omie_titles_synced" || eventType === "integration.omie_sync_failed";
  if (!eventType.startsWith("rubi.") && !eventType.startsWith("intelligence.") && !isSync) return null;
  const known = EVENT_LABELS[eventType];
  // intelligence.* vira função (Decisão/Conversa), nunca nome de provedor/modelo.
  const fallback = eventType.startsWith("intelligence.")
    ? { kind: "decisao" as const, text: "Inteligência consultada · proposta, não execução" }
    : { kind: "registro" as const, text: "Registro da Rubi gravado na auditoria" };
  const chain = row.metadata ? decisionChainText(row.metadata) : null;
  // Rotina real: a linha nasce das contagens registradas na verificação.
  const routine = eventType === RUBI_ROUTINE_EVENT
    ? { kind: "rotina" as const, text: formatRoutineCheck(sanitizeRoutineFacts(row.metadata)) }
    : null;
  const syncLine = isSync ? syncLearningLine(eventType, row.metadata ?? {}) : null;
  const { kind, text } = syncLine ?? routine ?? (chain
    ? { kind: "decisao" as const, text: chain }
    : known ?? fallback);
  if (PROVIDER_WORDS.test(text)) return null;
  const meta = row.metadata ?? {};
  const detail: TransparencyLine["detail"] = [
    { label: "Camada", value: "Auditoria" },
    { label: "Registro", value: text }
  ];
  if (typeof meta.confidence === "number") {
    const pct = Math.round(meta.confidence <= 1 ? meta.confidence * 100 : meta.confidence);
    detail.push({ label: "Confiança da Decisão", value: `${pct}%${meta.lowConfidence === true ? " (baixa)" : ""}` });
  }
  if (meta.executes === false) detail.push({ label: "Execução", value: "Nada executado sozinho" });
  if (typeof meta.origin === "string") detail.push({ label: "Origem", value: meta.origin === "cron" ? "Despertar programado" : "Despertar manual" });
  if (isSync) {
    const calls = (meta.omieCalls as { calls?: unknown } | null)?.calls;
    if (typeof calls === "number") detail.push({ label: "Chamadas à Omie", value: String(calls) });
    detail.push({ label: "Execução", value: "Sincronização a pedido do operador · registro local permanente" });
  }
  if (eventType === RUBI_ROUTINE_EVENT) {
    const facts = sanitizeRoutineFacts(meta);
    detail.push(
      { label: "Movimentos pendentes", value: String(facts.pendingMovements) },
      { label: "Movimentos conciliados", value: String(facts.reconciledMovements) },
      { label: "Propostas aguardando humano", value: String(facts.pendingProposals) },
      { label: "Documentos a conferir", value: String(facts.documentsToReview) },
      { label: "Execução", value: "Verificação determinística · nada executado sozinho" }
    );
  }
  const proposalId = typeof meta.proposalId === "string" ? meta.proposalId : null;
  const dedupeKey = proposalId && eventType.startsWith("rubi.proposal.")
    ? `proposal:${proposalId}:${eventType.replace("rubi.proposal.", "")}` : undefined;
  return { id: `audit-${row.id}`, at: String(row.occurred_at ?? ""), kind, text, layer: "Auditoria", detail, dedupeKey };
}

export function transparencyLineFromProposal(row: {
  id: string;
  status?: string | null;
  requested_at?: string | null;
  decided_at?: string | null;
}): TransparencyLine {
  const status = String(row.status ?? "pending");
  const text =
    status === "approved" ? "Proposta aprovada · aguardando execução governada"
    : status === "rejected" ? "Proposta rejeitada · nada executado"
    : status === "executed" ? "Proposta executada · registrada e auditável"
    : "Proposta criada · aguardando decisão humana";
  return {
    id: `proposal-${row.id}-${status}`,
    dedupeKey: `proposal:${row.id}:${status === "pending" ? "created" : status}`,
    at: String(row.decided_at ?? row.requested_at ?? ""),
    kind: "proposta",
    text,
    layer: "Proposta",
    detail: [
      { label: "Camada", value: "Proposta · Memória Viva" },
      { label: "Situação", value: text },
      ...(row.requested_at ? [{ label: "Criada em", value: String(row.requested_at) }] : []),
      ...(row.decided_at ? [{ label: "Decidida em", value: String(row.decided_at) }] : []),
      { label: "Regra", value: "Quem propõe não confirma; aprovado não executa sozinho" }
    ]
  };
}

export type GrantRow = {
  organization_id: string;
  status?: string | null;
  expires_at?: string | null;
  daily_token_budget?: number | null;
};

/** Instância operacional = concessão com validade futura e teto diário. */
export function activeInstanceOrganizationIds(grants: GrantRow[], now = new Date()): string[] {
  const ids = new Set<string>();
  for (const grant of grants) {
    if (!assessAgentGrant(grant, now).operational) continue;
    ids.add(grant.organization_id);
  }
  return [...ids];
}

export function mergeTransparencyLines(lines: TransparencyLine[], limit = 30): TransparencyLine[] {
  const seen = new Set<string>();
  const sorted = lines
    .filter((line) => line.at && Number.isFinite(Date.parse(line.at)))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const kept: TransparencyLine[] = [];
  for (const line of sorted) {
    const minute = line.at.slice(0, 16);
    const keys = [line.id, line.dedupeKey, `${line.kind}|${line.text}|${minute}`].filter(Boolean) as string[];
    if (keys.some((key) => seen.has(key))) continue;
    // Repetição idêntica seguida (ex.: syncs iguais) vira só a mais recente.
    const prev = kept[kept.length - 1];
    if (prev && prev.kind === line.kind && prev.text === line.text) continue;
    keys.forEach((key) => seen.add(key));
    kept.push(line);
    if (kept.length >= limit) break;
  }
  return kept;
}
