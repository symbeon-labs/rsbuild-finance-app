/**
 * Apresentação forense da auditoria: ator nomeado quando o registro
 * permite, processo nomeado quando é agente/sistema e detalhe legível
 * sem despejar metadata crua. Evento antigo sem ator é dito como tal,
 * nunca vira travessão mudo.
 */
export type AuditActorInput = {
  actorId?: string | null;
  actorEmail?: string | null;
  actorName?: string | null;
  actorKind?: string | null;
  agentName?: string | null;
  metadata?: Record<string, unknown> | null;
};

export function auditActorLabel(input: AuditActorInput): string {
  const meta = input.metadata ?? {};
  const metaName = typeof meta.actorName === "string" ? meta.actorName.trim() : "";
  const metaEmail = typeof meta.actorEmail === "string" ? meta.actorEmail.trim() : "";
  const name = input.actorName?.trim() || metaName;
  const email = input.actorEmail?.trim() || metaEmail;
  if (input.actorKind === "agent") {
    return `${input.agentName?.trim() || "Rubi"} · agente`;
  }
  if (input.actorKind === "system") return "Sistema · rotina automática";
  if (name && email && name !== email) return `${name} · ${email}`;
  if (name) return name;
  if (email) return email;
  if (input.actorId) return `Pessoa da equipe · registro ${input.actorId.slice(0, 8)}`;
  if (meta.actorType === "system") return "Sistema · rotina automática";
  return "Ator não registrado neste evento antigo";
}

const OUTCOME_LABEL: Record<string, string> = {
  proposal_created: "proposta criada, aguardando humano",
  proposal_reused: "proposta existente reaproveitada",
  rejected: "recusado, nada executado",
  approved: "aprovado, execução separada",
  executed: "executado e registrado",
  pending: "aguardando decisão",
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
function number(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Detalhe seguro e legível; campos sensíveis/crus não entram. */
export function auditDetailSummary(eventType: string, metadata: Record<string, unknown> | null | undefined): string {
  const meta = metadata ?? {};
  const parts: string[] = [];
  const outcome = text(meta.outcome) ?? text(meta.decision) ?? text(meta.status);
  if (outcome) parts.push(`Resultado: ${OUTCOME_LABEL[outcome] ?? outcome}`);
  if (meta.executes === false) parts.push("Nada executado sozinho");
  if (meta.executes === true) parts.push("Execução registrada");
  const confidence = number(meta.confidence);
  if (confidence !== null) {
    const pct = Math.round(confidence <= 1 ? confidence * 100 : confidence);
    parts.push(`Confiança da Decisão: ${pct}%${meta.lowConfidence === true ? " (baixa)" : ""}`);
  }
  const action = text(meta.action);
  if (action) parts.push(`Ação proposta: ${action.replaceAll("_", " ")}`);
  const code = text(meta.code);
  if (code) parts.push(`Código: ${code}`);
  const reason = text(meta.reason) ?? text(meta.decisionReason);
  if (reason) parts.push(`Motivo: ${reason}`);
  const scope = text(meta.scope);
  if (scope) parts.push(`Escopo: ${scope === "workspace" ? "este workspace" : scope === "central" ? "Rubi Central" : scope}`);
  const origin = text(meta.origin);
  if (origin) parts.push(`Origem: ${origin === "cron" ? "programada" : origin === "manual" ? "manual" : origin}`);
  for (const [key, label] of [
    ["pendingMovements", "movimentos pendentes"],
    ["reconciledMovements", "movimentos conciliados"],
    ["pendingProposals", "propostas aguardando humano"],
    ["documentsToReview", "documentos a conferir"],
    ["insertedCount", "registros inseridos"],
    ["receivedCount", "registros recebidos"],
    ["count", "registros"],
  ] as const) {
    const value = number(meta[key]);
    if (value !== null) parts.push(`${value} ${label}`);
  }
  if (typeof meta.allowed === "boolean") parts.push(meta.allowed ? "Chamada permitida" : "Chamada recusada");
  const refusal = text(meta.refusal);
  if (refusal) parts.push(`Recusa: ${refusal.replaceAll("_", " ")}`);
  if (parts.length) return parts.join(" · ");
  if (eventType === "rubi.routine.check") return "Verificação determinística registrada; nada executado sozinho";
  if (eventType.endsWith(".wake")) return "Despertar registrado; observação e proposta, sem execução automática";
  return "Evento registrado sem detalhe adicional gravado";
}

export function isRoutineAuditEvent(eventType: string): boolean {
  return eventType === "rubi.routine.check";
}
