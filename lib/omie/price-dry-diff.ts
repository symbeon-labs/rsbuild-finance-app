/**
 * Lote A da automação de preço desatualizado (JX, 2026-12-30):
 * probe + diff seco produtos/custo Omie × registro local.
 *
 * Somente leitura, sem alerta, sem cron, sem mudar preço: mede quantos
 * itens mudaram na janela e quanto custa detectar. Webhook Omie de
 * alteração de produto/preço não está provado; o filtro por data de
 * alteração de ListarProdutos/ListarPosEstoque também não — o probe
 * testa o candidato filtrar_por_data_de/ate (provado só para títulos)
 * contra a resposta real e nomeia o veredito, sem inventar campo.
 */

export type PriceFingerprint = {
  omie_code: string;
  unit_price_minor: number | null;
  cost_cmc_minor: number | null;
  last_purchase_minor: number | null;
};

export type PriceChange = {
  omieCode: string;
  fields: Array<"unit_price_minor" | "cost_cmc_minor" | "last_purchase_minor">;
  before: PriceFingerprint;
  after: PriceFingerprint;
};

/** Hash determinístico (FNV-1a) da impressão preço/custo: mesma
 * entrada, mesmo hash — re-execução do diff seco é idempotente. */
export function hashPriceFingerprint(row: PriceFingerprint): string {
  const text = [row.omie_code, row.unit_price_minor, row.cost_cmc_minor, row.last_purchase_minor]
    .map((value) => (value == null ? "null" : String(value)))
    .join("|");
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

const FIELDS = ["unit_price_minor", "cost_cmc_minor", "last_purchase_minor"] as const;

/**
 * Diff de uma página remota contra o registro local. Só compara campos
 * presentes dos dois lados: campo ausente na página (ex.: página de
 * produtos não traz custo) nunca vira "mudou para null".
 */
export function diffPricePage(
  localByCode: Map<string, PriceFingerprint>,
  remotePage: PriceFingerprint[],
  comparedFields: ReadonlyArray<(typeof FIELDS)[number]>
): { changed: PriceChange[]; newCodes: string[]; unchanged: number; seenCodes: string[] } {
  const changed: PriceChange[] = [];
  const newCodes: string[] = [];
  const seenCodes: string[] = [];
  let unchanged = 0;
  for (const remote of remotePage) {
    seenCodes.push(remote.omie_code);
    const local = localByCode.get(remote.omie_code);
    if (!local) {
      newCodes.push(remote.omie_code);
      continue;
    }
    const fields = comparedFields.filter((field) => local[field] !== remote[field]);
    if (!fields.length) {
      unchanged += 1;
      continue;
    }
    changed.push({ omieCode: remote.omie_code, fields: [...fields], before: local, after: remote });
  }
  return { changed, newCodes, unchanged, seenCodes };
}

/** Removidos = códigos locais que a varredura completa não viu. Só
 * vale com varredura completa; parcial nomeia, não conclui. */
export function removedCodes(localCodes: string[], seenCodes: string[]): string[] {
  const seen = new Set(seenCodes);
  return localCodes.filter((code) => !seen.has(code));
}

export type ProbeShape = {
  totalRecords: number | null;
  totalPages: number | null;
  itemFields: Array<{ name: string; type: string }>;
  dateLikeFields: string[];
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Forma da resposta do probe: só nomes/tipos de campo, nunca valores
 * de cliente. Campos com cara de data/alteração são nomeados para o
 * Lote B decidir o watermark com evidência. */
export function probeShape(payload: unknown, listKey: string): ProbeShape {
  const root = asRecord(payload);
  const list = Array.isArray(root?.[listKey]) ? (root[listKey] as unknown[]) : [];
  const first = asRecord(list[0]);
  const itemFields = first
    ? Object.entries(first).map(([name, value]) => ({
        name,
        type: Array.isArray(value) ? "array" : value === null ? "null" : typeof value,
      }))
    : [];
  const dateLikeFields = itemFields
    .map((field) => field.name)
    .filter((name) => /data|dt_|_dt|alter|inclu|atualiz/i.test(name));
  const totalRecords = Number(root?.total_de_registros ?? root?.nTotRegistros);
  const totalPages = Number(root?.total_de_paginas ?? root?.nTotPaginas);
  return {
    totalRecords: Number.isFinite(totalRecords) ? totalRecords : null,
    totalPages: Number.isFinite(totalPages) ? totalPages : null,
    itemFields,
    dateLikeFields,
  };
}

export type FilterVerdict = "proven" | "ignored_or_inconclusive" | "rejected";

/** Veredito do filtro candidato: erro = recusado; total filtrado menor
 * que o total geral = filtro mordeu; igual/maior = ignorado ou janela
 * sem alteração — inconclusivo, nunca "provado" por esperança. */
export function filterVerdict(input: {
  unfilteredTotal: number | null;
  filteredTotal: number | null;
  filteredError: boolean;
}): FilterVerdict {
  if (input.filteredError) return "rejected";
  if (
    input.unfilteredTotal != null &&
    input.filteredTotal != null &&
    input.filteredTotal < input.unfilteredTotal
  ) {
    return "proven";
  }
  return "ignored_or_inconclusive";
}
