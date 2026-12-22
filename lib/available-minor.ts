/**
 * Régua única de `availableMinor`: quanto de um movimento bancário ainda pode
 * ser alocado a um título.
 *
 * Mesa de conciliação (rota bank-suggestions) e Rubi (auditoria governada)
 * calculam por aqui — mesma entrada, mesmo número, sem cópia da fórmula.
 *
 * Regra conservadora: subtrai tudo que já consumiu o movimento —
 * alocações a pagar confirmadas e baixas a receber confirmadas/exportadas,
 * estas ligadas por `financial_record_id` ou, em registros legados, por
 * `source_record_id` apontando para o movimento. Nunca abaixo de zero.
 *
 * Divergência conhecida (shadow URO 2026-12-22): a RPC transacional da
 * baixa (`confirm_bank_title_allocation`) subtrai só a tabela da direção e
 * ignora `source_record_id`. Em lote sem alocações/baixas legadas as réguas
 * coincidem; alinhar a RPC a esta regra é decisão separada (migration no
 * caminho do dinheiro), registrada em docs/architecture/URO-V1-SHADOW-MODE.md.
 */
export type AllocationUsageRow = {
  financialRecordId: string | null;
  amountMinor: number;
};

export type SettlementUsageRow = {
  financialRecordId: string | null;
  sourceRecordId: string | null;
  amountMinor: number;
};

/** Soma, por movimento, o valor já consumido por alocações e baixas. */
export function buildUsedMinorByMovement(
  allocations: AllocationUsageRow[],
  settlements: SettlementUsageRow[]
): Map<string, number> {
  const used = new Map<string, number>();
  const add = (id: string | null, amountMinor: number) => {
    if (!id || !Number.isFinite(amountMinor)) return;
    used.set(id, (used.get(id) ?? 0) + amountMinor);
  };
  for (const allocation of allocations) add(allocation.financialRecordId, allocation.amountMinor);
  for (const settlement of settlements) {
    add(settlement.financialRecordId ?? settlement.sourceRecordId, settlement.amountMinor);
  }
  return used;
}

/** Disponível do movimento: valor menos o já consumido, com piso zero. */
export function availableMinorFor(
  amountMinor: number,
  movementId: string,
  usedByMovement: Map<string, number>
): number {
  if (!Number.isFinite(amountMinor)) return 0;
  return Math.max(0, amountMinor - (usedByMovement.get(movementId) ?? 0));
}
