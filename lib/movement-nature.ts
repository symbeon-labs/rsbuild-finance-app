/**
 * Natureza do movimento bancário — o sistema precisa saber o que cada
 * linha do extrato é antes de tentar casar com título.
 *
 * Diagnóstico Mundo do Sabor QA (2026-12-20): de 4.085 movimentos
 * pendentes, 995 eram tarifa PIX QR, 382 resumo de vendas de cartão e
 * boa parte era lote/agregado. Movimento agregado não corresponde a um
 * título único; ele entra em trilha própria (conferência de tarifa,
 * liquidação de cartão, lote) e sai da fila de casamento título a título.
 */

export type MovementNature =
  | "tarifa_bancaria"
  | "resumo_cartao"
  | "lote_pagamento"
  | "transferencia_interna"
  | "rendimento"
  | "pix"
  | "boleto"
  | "ted_doc"
  | "cheque"
  | "outro";

/** Naturezas que nunca casam título a título — trilha própria. */
export const AGGREGATE_NATURES: ReadonlySet<MovementNature> = new Set([
  "tarifa_bancaria",
  "resumo_cartao",
  "lote_pagamento",
  "transferencia_interna",
  "rendimento"
]);

function normalize(description: string): string {
  return description
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function classifyMovementNature(description: string): MovementNature {
  const d = normalize(description ?? "");
  if (!d) return "outro";
  if (
    /^(TAR|TARIFA)\b/.test(d) ||
    /^(TAXA)\b.*\b(SAFRAPAY|REDE)\b/.test(d) ||
    d.includes("TAR/CUSTAS") ||
    d.includes("TARIFA BANCARIA")
  ) {
    return "tarifa_bancaria";
  }
  if (
    d.includes("RESUMO VENDAS") ||
    d.includes("RECEBIMENTO REDE") ||
    d.includes("LIQUIDACAO CARTAO") ||
    d.includes("VENDAS CARTAO")
  ) {
    return "resumo_cartao";
  }
  if (
    d.includes("SISPAG") ||
    d.includes("FOLHA") ||
    d.includes("SALARIOS") ||
    d.includes("PAGAMENTO DE BOLETO DDA") ||
    /BOLETOS RECEBIDOS/.test(d)
  ) {
    return "lote_pagamento";
  }
  if (d.includes("RENDIMENTO") || d.includes("REND PAGO") || d.includes("APLIC AUT")) {
    return "rendimento";
  }
  if (
    d.includes("TRANSFERENCIA ENTRE CONTAS") ||
    d.includes("TRANSF ENTRE CONTAS") ||
    d.includes("TRANSFERENCIA MESMA TITULARIDADE")
  ) {
    return "transferencia_interna";
  }
  if (d.includes("PIX")) return "pix";
  if (d.includes("BOLETO")) return "boleto";
  if (/\b(TED|DOC)\b/.test(d)) return "ted_doc";
  if (d.includes("CHEQUE")) return "cheque";
  return "outro";
}

export function isAggregateNature(nature: MovementNature): boolean {
  return AGGREGATE_NATURES.has(nature);
}

export interface NatureSummary {
  nature: MovementNature;
  count: number;
  aggregate: boolean;
}

export function summarizeMovementNatures(descriptions: string[]): NatureSummary[] {
  const counts = new Map<MovementNature, number>();
  for (const description of descriptions) {
    const nature = classifyMovementNature(description);
    counts.set(nature, (counts.get(nature) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([nature, count]) => ({ nature, count, aggregate: isAggregateNature(nature) }))
    .sort((a, b) => b.count - a.count);
}
