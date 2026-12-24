import { AGGREGATE_CATEGORY_PREFIX } from "./aggregate-trail";
import { AGGREGATE_NATURES, classifyMovementNature, type MovementNature } from "./movement-nature";

/**
 * Reconhecimento de agregados em lote com naturezas MISTAS.
 *
 * Causa raiz do lote QA 2026-12-24 (0/1.546): a rota exigia uma única
 * natureza por chamada (`natures.size === 1`) e elegibilidade
 * tudo-ou-nada, mas o preparador manda blocos de 500 com tarifa, resumo
 * de cartão, lote e rendimento misturados — o primeiro bloco já
 * recusava o grupo inteiro com 422 e nada entrava. Aqui cada item é
 * julgado sozinho: elegível entra agrupado pela sua natureza, inelegível
 * volta nomeado, e retomar só traz o que continua pendente.
 */

export type AggregateBatchRecord = {
  id: string;
  description: string | null;
  status: string;
  category: string | null;
  amount_minor?: number | null;
};

export type AggregateItemFailure = { recordId: string; error: string };

export type AggregateBatchPartition = {
  /** Elegíveis agrupados por natureza (categoria da trilha é por natureza). */
  byNature: Map<MovementNature, AggregateBatchRecord[]>;
  failures: AggregateItemFailure[];
};

export function partitionAggregateBatch(
  records: readonly AggregateBatchRecord[],
  decision: "acknowledge" | "reopen"
): AggregateBatchPartition {
  const byNature = new Map<MovementNature, AggregateBatchRecord[]>();
  const failures: AggregateItemFailure[] = [];
  for (const record of records) {
    const nature = classifyMovementNature(record.description ?? "");
    if (!AGGREGATE_NATURES.has(nature)) {
      failures.push({ recordId: record.id, error: `Natureza ${nature} não é agregado reconhecível.` });
      continue;
    }
    if (nature === "transferencia_interna") {
      failures.push({ recordId: record.id, error: "Transferência interna se decide na aba de transferências, não no reconhecimento de agregados." });
      continue;
    }
    if (decision === "acknowledge" && record.status !== "pendente") {
      failures.push({ recordId: record.id, error: `Movimento já está ${record.status} — nada a reconhecer (retomada não duplica).` });
      continue;
    }
    if (
      decision === "reopen" &&
      !(record.status === "ignorado" && String(record.category ?? "").startsWith(AGGREGATE_CATEGORY_PREFIX))
    ) {
      failures.push({ recordId: record.id, error: "Movimento não está reconhecido na trilha de agregados — nada a reabrir." });
      continue;
    }
    const group = byNature.get(nature) ?? [];
    group.push(record);
    byNature.set(nature, group);
  }
  return { byNature, failures };
}
