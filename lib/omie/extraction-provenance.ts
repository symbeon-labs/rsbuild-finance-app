/**
 * Proveniência da extração Omie de títulos (sucessora da PR #274).
 *
 * Os valores escritos em `integration_runs`/`integration_records` precisam
 * respeitar os checks reais do schema
 * (supabase/migrations/20261104210850_d02_managed_persistence.sql):
 *   integration_runs.status    in ('pending','running','succeeded','partial','failed','cancelled')
 *   integration_records.outcome in ('matched','unmatched','rejected','error')
 * A PR #274 escrevia 'completed' e 'accepted', que o banco rejeita — o run
 * nunca fecharia e a evidência nunca gravaria. Aqui o sucesso é 'succeeded'
 * e o título sincronizado usa 'matched' com disposition='accepted' em
 * details, sem exigir migration prévia para o código funcionar.
 */
import { createHash } from "node:crypto";
import type { OmieTitleSide, SyncedTitleRow } from "./title-sync";

export const OMIE_PROVENANCE_ADAPTER_VERSION = "omie-title-sync-v2";

export type ProvenanceRunStatus = "running" | "succeeded" | "partial" | "failed";
export const PROVENANCE_RECORD_OUTCOME = "matched" as const;

/** Status final do run: leitura completa dos dois lados = succeeded. */
export function provenanceRunStatus(complete: boolean): "succeeded" | "partial" {
  return complete ? "succeeded" : "partial";
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

/**
 * SHA-256 da representação normalizada do título (não do payload HTTP bruto,
 * que o cliente read-only descarta após o parse). Chaves ordenadas para o
 * hash não depender da ordem de construção do objeto.
 */
export function hashNormalizedTitle(row: SyncedTitleRow): string {
  return createHash("sha256").update(stableStringify(row)).digest("hex");
}

export type ProvenanceEvidenceRow = {
  organization_id: string;
  integration_run_id: string;
  external_record_id: string;
  outcome: typeof PROVENANCE_RECORD_OUTCOME;
  payload_hash: string;
  details: {
    side: OmieTitleSide;
    disposition: "accepted";
    deduplication_key: string;
    source_system: string;
  };
};

export function buildProvenanceEvidence(
  organizationId: string,
  extractionId: string,
  side: OmieTitleSide,
  rows: SyncedTitleRow[]
): ProvenanceEvidenceRow[] {
  return rows.map((row) => ({
    organization_id: organizationId,
    integration_run_id: extractionId,
    external_record_id: row.source_reference,
    outcome: PROVENANCE_RECORD_OUTCOME,
    payload_hash: hashNormalizedTitle(row),
    details: {
      side,
      disposition: "accepted",
      deduplication_key: row.deduplication_key,
      source_system: row.source_system,
    },
  }));
}

/**
 * Erro de coluna ausente no PostgREST/Postgres. Permite o código subir antes
 * da migration de `source_extraction_id` sem quebrar o sync operacional:
 * o vínculo título→run é adiado (e sinalizado no resumo), a evidência em
 * integration_records — tabela que já existe — grava normalmente.
 */
export function isMissingColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "PGRST204" || error.code === "42703") return true;
  return /source_extraction_id/.test(error.message ?? "") &&
    /(column|schema cache)/i.test(error.message ?? "");
}
