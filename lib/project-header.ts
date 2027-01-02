export type ProjectHeaderChipTone = "scope" | "money" | "paid" | "balance" | "proposal" | "status";

export type ProjectHeaderChip = {
  label: string;
  value: string;
  tone: ProjectHeaderChipTone;
};

export type ProjectHeaderInput = {
  description?: string | null;
  status?: string | null;
  budgetMinor?: number | null;
  currency?: string | null;
  sprintTitles?: string[];
};

export type ProjectHeaderSummary = {
  chips: ProjectHeaderChip[];
  technicalState: string | null;
  details: string | null;
};

function parseBrlMinor(value: string | undefined): number | null {
  if (!value) return null;
  const normalized = value.replace(/\./g, "").replace(",", ".");
  const amount = Number(normalized);
  return Number.isFinite(amount) ? Math.round(amount * 100) : null;
}

function money(amountMinor: number, currency?: string | null) {
  const candidate = typeof currency === "string" ? currency.trim().toUpperCase() : "";
  const code = /^[A-Z]{3}$/.test(candidate) ? candidate : "BRL";
  try {
    return (amountMinor / 100).toLocaleString("pt-BR", { style: "currency", currency: code });
  } catch {
    return (amountMinor / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }
}

function clean(value: string | undefined | null) {
  return value?.replace(/\s+/g, " ").trim() || null;
}

export function summarizeProjectHeader(input: ProjectHeaderInput): ProjectHeaderSummary {
  const description = clean(input.description);
  const chips: ProjectHeaderChip[] = [];

  const scopeMatch = description?.match(
    /Escopo contratado:\s*somente\s+([^,.]+)(?:,\s*entregue\s+(.+?)(?=\.\s+[A-ZÁÉÍÓÚ]|$))?/i
  );
  if (scopeMatch) {
    const scope = clean(scopeMatch[1]);
    const delivered = clean(scopeMatch[2]);
    if (scope) {
      chips.push({
        label: "Escopo contratado",
        value: delivered ? `${scope} · entregue ${delivered}` : scope,
        tone: "scope"
      });
    }
  } else if (input.status) {
    const statusLabels: Record<string, string> = {
      planning: "Planejamento",
      active: "Em andamento",
      blocked: "Bloqueado",
      completed: "Concluído",
      archived: "Arquivado"
    };
    chips.push({ label: "Status", value: statusLabels[input.status] ?? input.status, tone: "status" });
  }

  const contractedMinor =
    parseBrlMinor(description?.match(/Valor contratado\s+R\$\s*([\d.]+,\d{2})/i)?.[1]) ??
    (typeof input.budgetMinor === "number" && input.budgetMinor > 0 ? input.budgetMinor : null);
  const paidMinor = parseBrlMinor(description?.match(/já pagos\s+R\$\s*([\d.]+,\d{2})/i)?.[1]);
  const balanceMinor =
    parseBrlMinor(description?.match(/saldo\s+R\$\s*([\d.]+,\d{2})/i)?.[1]) ??
    (contractedMinor !== null && paidMinor !== null ? Math.max(contractedMinor - paidMinor, 0) : null);

  if (contractedMinor !== null) {
    chips.push({ label: "Contratado", value: money(contractedMinor, input.currency), tone: "money" });
  }
  if (paidMinor !== null) {
    chips.push({ label: "Pago", value: money(paidMinor, input.currency), tone: "paid" });
  }
  if (balanceMinor !== null) {
    chips.push({ label: "Saldo", value: money(balanceMinor, input.currency), tone: "balance" });
  }

  const proposalSprints = (input.sprintTitles ?? []).filter((title) =>
    /proposta não contratada/i.test(title)
  ).length;
  if (proposalSprints > 0 || /proposta de próximo ciclo,\s*não contratados/i.test(description ?? "")) {
    chips.push({
      label: "Próximo ciclo",
      value: proposalSprints > 0 ? `Proposta não contratada · ${proposalSprints} sprints` : "Proposta não contratada",
      tone: "proposal"
    });
  }

  const technicalState = clean(description?.match(/Estado técnico de referência:\s*(.+)$/i)?.[1]);

  return {
    chips,
    technicalState,
    details: description
  };
}
