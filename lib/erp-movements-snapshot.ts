/**
 * Snapshot de movimentos ERP em erp_snapshots. A mesma tabela guarda o
 * snapshot de produtos ("Omie produtos", Precificação): quem lê
 * movimentos filtra pelo source_label de movimentos, senão o snapshot
 * mais recente pode ser o de produtos e a leitura volta vazia/errada.
 * Labels criados em: sync-titles mode=movements e POST /api/erp-movements
 * (manual, fora de workspace Omie).
 */
import { MANUAL_ERP_SOURCE_LABEL } from "./manual-import-gate";

export const OMIE_MOVEMENTS_SOURCE_LABEL_PREFIX = "Omie movimentos ";

export function omieMovementsSourceLabel(from: string, to: string): string {
  return `${OMIE_MOVEMENTS_SOURCE_LABEL_PREFIX}${from} a ${to}`;
}

export function isErpMovementsSnapshotLabel(label: string | null | undefined): boolean {
  return label === MANUAL_ERP_SOURCE_LABEL ||
    (typeof label === "string" && label.startsWith(OMIE_MOVEMENTS_SOURCE_LABEL_PREFIX));
}

/** Filtro PostgREST `or` equivalente a isErpMovementsSnapshotLabel. */
export const ERP_MOVEMENTS_SNAPSHOT_OR_FILTER =
  `source_label.eq.${MANUAL_ERP_SOURCE_LABEL},source_label.like."${OMIE_MOVEMENTS_SOURCE_LABEL_PREFIX}%"`;
