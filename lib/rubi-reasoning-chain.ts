/**
 * Cadeia de raciocínio honesta da Rubi mãe: Fato → Decisão → Proposta →
 * Humano, derivada só de estado/eventos reais (último despertar, proposta
 * registrada, fila pendente, próxima revisão). Sem despertar, a cadeia diz
 * isso; aprovado nunca vira executado; nada aqui finge pensamento em curso.
 */

export type ReasoningStepState = "done" | "current" | "waiting";

export type ReasoningStep = {
  id: "fato" | "decisao" | "proposta" | "humano";
  label: string;
  detail: string;
  state: ReasoningStepState;
};

export type ReasoningChain = {
  steps: ReasoningStep[];
  /** Pacote viajando só quando há evento recente real (< 26h) ou fila viva. */
  live: boolean;
  summary: string;
};

export type ReasoningChainInput = {
  lastWakeAt: string | null | undefined;
  lastOutcome: string | null | undefined;
  lastProposalStatus: string | null | undefined;
  pendingProposals: number | null | undefined;
  nextWakeAt: string | null | undefined;
  childrenOperating?: number | null;
  childrenTotal?: number | null;
  now?: Date;
};

const OUTCOME_LABEL: Record<string, string> = {
  proposal_created: "proposta criada",
  proposal_reused: "proposta já aguardando",
  no_change: "sem mudança no fato",
  no_actionable_signal: "sem sinal acionável",
  rejected: "despertar recusado"
};

export function formatChainTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Bahia",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

export function buildReasoningChain(input: ReasoningChainInput): ReasoningChain {
  const now = (input.now ?? new Date()).getTime();
  const wakeTime = input.lastWakeAt ? new Date(input.lastWakeAt).getTime() : NaN;
  const hasWake = Number.isFinite(wakeTime);
  const recentWake = hasWake && now - wakeTime <= 26 * 60 * 60 * 1000;
  const pending = input.pendingProposals ?? null;
  const wakeLabel = formatChainTime(input.lastWakeAt);
  const nextLabel = formatChainTime(input.nextWakeAt);
  const outcome = input.lastOutcome ? OUTCOME_LABEL[input.lastOutcome] ?? input.lastOutcome : null;
  const children =
    input.childrenOperating != null && input.childrenTotal != null
      ? ` · ${input.childrenOperating}/${input.childrenTotal} Rubis de workspace operando`
      : "";

  if (!hasWake) {
    return {
      live: false,
      summary: `Rubi Central ainda sem despertar registrado${nextLabel ? ` · próxima revisão ${nextLabel}` : ""}${children}`,
      steps: [
        { id: "fato", label: "Fato", detail: "aguardando primeiro despertar", state: "current" },
        { id: "decisao", label: "Decisão", detail: "só depois do fato", state: "waiting" },
        { id: "proposta", label: "Proposta", detail: "nenhuma criada pela Rubi Central", state: "waiting" },
        { id: "humano", label: "Humano", detail: pending ? `${pending} aguardando você` : "você decide", state: pending ? "current" : "waiting" }
      ]
    };
  }

  const proposalStatus = input.lastProposalStatus ?? null;
  const decided = proposalStatus === "approved" || proposalStatus === "rejected";
  const proposalPending = proposalStatus === "pending";
  const noProposal = !proposalStatus || input.lastOutcome === "no_change" || input.lastOutcome === "no_actionable_signal";

  const steps: ReasoningStep[] = [
    {
      id: "fato",
      label: "Fato",
      detail: `despertou ${wakeLabel}${outcome ? ` · ${outcome}` : ""}`,
      state: "done"
    },
    {
      id: "decisao",
      label: "Decisão",
      detail: noProposal ? "observou, sem propor" : "propôs próximo passo",
      state: "done"
    },
    {
      id: "proposta",
      label: "Proposta",
      detail: noProposal
        ? "nenhuma nova"
        : proposalPending
          ? "aguardando na fila"
          : decided
            ? proposalStatus === "approved"
              ? "aprovada · nada executado"
              : "rejeitada · nada executado"
            : (proposalStatus ?? "registrada"),
      state: proposalPending ? "current" : "done"
    },
    {
      id: "humano",
      label: "Humano",
      detail: pending && pending > 0
        ? `${pending} ${pending === 1 ? "proposta aguardando" : "propostas aguardando"} você`
        : decided
          ? "você decidiu"
          : nextLabel
            ? `próxima revisão ${nextLabel}`
            : "você decide",
      state: pending && pending > 0 ? "current" : decided ? "done" : "waiting"
    }
  ];

  return {
    live: recentWake || (pending ?? 0) > 0,
    summary: `${recentWake ? "Rubi Central ativa" : "Rubi Central em repouso"} · último despertar ${wakeLabel}${nextLabel ? ` · próxima revisão ${nextLabel}` : ""}${children}`,
    steps
  };
}
