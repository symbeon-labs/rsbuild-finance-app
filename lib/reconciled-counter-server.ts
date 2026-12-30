import { resolvedRecordIds } from "./reconciled-counter";

/**
 * Contador único de conciliados no servidor (lote 4 auditoria
 * 2026-12-28): a MESMA união da mesa — decisão ativa ∪ status
 * `conciliado` ∪ agregado reconhecido, sem duplicar movimento.
 *
 * Antes cada superfície Rubi contava um universo: transparência só
 * status, WhatsApp/auditoria status+agregado, ferramenta status+
 * agregado — decisão ativa sem status sincronizado sumia da conta e
 * os números divergiam da mesa. Agora todas leem daqui.
 *
 * Leitura paginada completa (sem teto silencioso): ids/status/categoria
 * dos movimentos do recorte + decisões em ordem de sequência para
 * derivar a decisão vigente de cada movimento (última manda; revertida
 * sai da conta, como na mesa).
 */

type QueryBuilder = {
  select: (columns: string) => QueryBuilder;
  eq: (column: string, value: string) => QueryBuilder;
  gte: (column: string, value: string) => QueryBuilder;
  lt: (column: string, value: string) => QueryBuilder;
  order: (column: string, options: { ascending: boolean }) => QueryBuilder;
  range: (from: number, to: number) => PromiseLike<{
    data: Array<Record<string, unknown>> | null;
    error: { message?: string } | null;
  }>;
};

export type ReconciledCounterDb = {
  from: (table: string) => QueryBuilder;
};

export type ReconciledCounts = {
  pending: number;
  reconciled: number;
  ignored: number;
  total: number;
};

const PAGE_SIZE = 1000;

async function readAll(
  build: () => QueryBuilder
): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await build().range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(error.message ?? "reconciled_counter_read_failed");
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

/** Decisões vigentes ativas: última decisão por movimento manda. */
export function activeDecisionRecordIds(
  decisions: ReadonlyArray<{ financial_record_id?: unknown; decision_type?: unknown }>
): Set<string> {
  const latest = new Map<string, string>();
  for (const decision of decisions) {
    const recordId = typeof decision.financial_record_id === "string"
      ? decision.financial_record_id : null;
    if (!recordId || latest.has(recordId)) continue;
    latest.set(recordId, String(decision.decision_type ?? ""));
  }
  const active = new Set<string>();
  for (const [recordId, type] of latest) {
    if (type === "manual_match" || type === "erp_match") active.add(recordId);
  }
  return active;
}

export async function reconciledCounts(
  db: ReconciledCounterDb,
  organizationId: string,
  scope: { start?: string; end?: string } = {}
): Promise<ReconciledCounts> {
  const [recordRows, decisionRows] = await Promise.all([
    readAll(() => {
      let query = db.from("financial_records")
        .select("id, status, category, description")
        .eq("organization_id", organizationId);
      if (scope.start) query = query.gte("transaction_date", scope.start);
      if (scope.end) query = query.lt("transaction_date", scope.end);
      return query.order("id", { ascending: true });
    }),
    readAll(() => db.from("reconciliation_decisions")
      .select("financial_record_id, decision_type, decision_sequence")
      .eq("organization_id", organizationId)
      .order("decision_sequence", { ascending: false })),
  ]);

  const records = recordRows.map((row) => ({
    id: String(row.id),
    description: typeof row.description === "string" ? row.description : "",
    amount: 0,
    direction: "entrada",
    date: "",
    status: typeof row.status === "string" ? row.status : undefined,
    category: typeof row.category === "string" ? row.category : undefined,
  }));
  const resolved = resolvedRecordIds(records, activeDecisionRecordIds(decisionRows));
  let pending = 0;
  let ignored = 0;
  for (const record of records) {
    if (resolved.has(record.id)) continue;
    if (record.status === "pendente") pending += 1;
    else if (record.status === "ignorado") ignored += 1;
  }
  return { pending, reconciled: resolved.size, ignored, total: records.length };
}
