import { AGGREGATE_CATEGORY_PREFIX, isAcknowledgedAggregate, type AggregateRecord } from "./aggregate-trail";

/** Padrão SQL da marca de agregado reconhecido, p/ contadores no servidor. */
export const ACKNOWLEDGED_AGGREGATE_CATEGORY_LIKE = `${AGGREGATE_CATEGORY_PREFIX}:%`;

/**
 * Fonte única do contador "Conciliado" (mesa, Central e Rubi).
 *
 * Resolvido = movimentos distintos na união de:
 *  - decisões ativas (conferência/baixa registrada e não revertida);
 *  - reconhecimentos de agregados ativos (trilha de agregados);
 *  - status `conciliado` no registro (inclui legado sem decisão associada).
 *
 * Contar só decisões escondia os agregados reconhecidos: pendentes caíam,
 * mas o "Conciliado" não se mexia. Reversão sai da conta porque a decisão
 * deixa de ser ativa / o agregado volta a pendente sem a marca da trilha.
 */
export type ReconciledRecord = AggregateRecord;

export function resolvedRecordIds(
  records: ReconciledRecord[],
  activeDecisionRecordIds: Iterable<string> = []
): Set<string> {
  const active = new Set(activeDecisionRecordIds);
  const resolved = new Set<string>();
  for (const record of records) {
    if (
      active.has(record.id) ||
      record.status === "conciliado" ||
      isAcknowledgedAggregate(record)
    ) {
      resolved.add(record.id);
    }
  }
  return resolved;
}

/** Pendente é o complemento honesto de resolvido: mesma fonte da mesa e da Torre. */
export function pendingRecordIds(
  records: ReconciledRecord[],
  activeDecisionRecordIds: Iterable<string> = []
): Set<string> {
  const resolved = resolvedRecordIds(records, activeDecisionRecordIds);
  return new Set(records.filter((r) => !resolved.has(r.id) && r.status !== "ignorado").map((r) => r.id));
}

export function reconciledCounter(
  records: ReconciledRecord[],
  activeDecisionRecordIds: Iterable<string> = []
): { count: number; total: number; percentage: number; amount: number; resolvedIds: Set<string> } {
  const resolvedIds = resolvedRecordIds(records, activeDecisionRecordIds);
  const amount = records
    .filter((record) => resolvedIds.has(record.id))
    .reduce((acc, record) => acc + record.amount, 0);
  return {
    count: resolvedIds.size,
    total: records.length,
    percentage: records.length > 0 ? Math.round((resolvedIds.size / records.length) * 100) : 0,
    amount,
    resolvedIds
  };
}
