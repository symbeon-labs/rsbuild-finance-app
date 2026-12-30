"use client";

import { useState, type ReactNode } from "react";
import { FinancialRecord, formatCurrency } from "@/lib/finance";
import { formatDatePtBr } from "@/lib/date-format";
import { DataTable } from "@/app/components/ui/data-table";
import { categoryLabel } from "@/lib/category-label";

/** Returns badge CSS modifier for a financial direction value */
export function directionBadgeClass(direction: string): string {
  if (direction === "entrada") return "fin-direction-badge--entrada";
  if (direction === "saída" || direction === "saida") return "fin-direction-badge--saida";
  return "";
}

/** Returns badge CSS modifier for a financial status value */
export function statusBadgeClass(status: string): string {
  const s = status?.toLowerCase() ?? "";
  if (s === "pendente") return "fin-status-badge--pendente";
  if (s === "conciliado" || s === "reconciliado") return "fin-status-badge--conciliado";
  if (s === "reclassificado") return "fin-status-badge--reclassificado";
  if (s === "erro" || s === "cancelado") return "fin-status-badge--erro";
  return "fin-status-badge--pendente";
}

/** Returns human label for direction */
export function directionLabel(direction: string): string {
  if (direction === "entrada") return "↑ entrada";
  if (direction === "saída" || direction === "saida") return "↓ saída";
  return direction;
}

/** Returns human label for status */
export function statusLabel(status: string): string {
  const map: Record<string, string> = {
    pendente: "pendente",
    conciliado: "conciliado",
    reconciliado: "conciliado",
    reclassificado: "reclassificado",
    erro: "erro",
    cancelado: "cancelado",
  };
  return map[status?.toLowerCase()] ?? status ?? "pendente";
}

/** Returns the first 1–2 uppercase letters for a bank monogram */
export function bankMonogram(name: string): string {
  if (!name) return "?";
  const words = name.trim().split(/\s+/);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

export function Metric({
  label,
  value,
  tone,
  detail,
  icon
}: {
  label: string;
  value: string;
  tone: string;
  detail: string;
  icon: ReactNode;
}) {
  return (
    <div className="metric-card">
      <div className="metric-top">
        <span>{label}</span>
        <span className={`metric-icon ${tone}`}>{icon}</span>
      </div>
      <strong className="metric-value">{value}</strong>
      <span className="metric-detail">{detail}</span>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  text,
  action,
  onAction
}: {
  icon: string;
  title: string;
  text: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <strong>{title}</strong>
      <p>{text}</p>
      {action && onAction && (
        <button className="text-button" onClick={onAction}>
          {action} →
        </button>
      )}
    </div>
  );
}

function CopyableReference({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  }
  return (
    <span className="traceability-code">
      <span><b>{label}</b> <code title={value}>{value.length > 20 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value}</code></span>
      <button type="button" onClick={() => void copy()} aria-label={`Copiar ${label}`} title={`Copiar ${label}`}>{copied ? "Copiado" : "Copiar"}</button>
    </span>
  );
}

export function RecordTable({ records, compact = false, rangeLabel }: { records: FinancialRecord[]; compact?: boolean; rangeLabel?: string }) {
  return (
    <>
      {!compact && (<details className="traceability-legend">
        <summary className="disclosure-summary">Entenda os códigos de rastreabilidade</summary>
        <div className="traceability-legend-grid">
          <p><b>ID RSBUILD</b><span>Identificador único interno do registro financeiro na plataforma.</span></p>
          <p><b>Código de origem</b><span>Código da transação recebido da instituição financeira no extrato, quando fornecido.</span></p>
          <p><b>ID do lote</b><span>Identifica a importação que originou o registro e permite agrupar itens do mesmo arquivo.</span></p>
        </div>
      </details>)}
      <DataTable
        rangeLabel={rangeLabel}
        caption="Lançamentos financeiros do período"
        rows={records}
        rowKey={(record) => record.id}
        columns={[
          { id: "date", header: "Data", sortValue: (record) => record.date, cell: (record) => formatDatePtBr(record.date) },
          {
            id: "description",
            header: "Descrição",
            sortValue: (record) => record.description,
            cell: (record) => (
              <div className="description-cell">
                <div>{record.description}</div>
                <div className="record-origin-mobile"><span>ORIGEM / INSTITUIÇÃO</span><strong>{record.bankName || record.source || "Origem não identificada"}</strong></div>
                <details className="traceability-details">
                  <summary aria-label="Ver código de rastreabilidade">Rastreabilidade</summary>
                  <div className="traceability-stack">
                    <CopyableReference label="RSBUILD" value={record.id} />
                    {record.sourceRecordId && <CopyableReference label="ORIGEM" value={record.sourceRecordId} />}
                    {record.importBatchId && <CopyableReference label="LOTE" value={record.importBatchId} />}
                  </div>
                </details>
              </div>
            )
          },
          { id: "category", header: "Categoria", sortValue: (record) => categoryLabel(record.category), cell: (record) => categoryLabel(record.category) },
          {
            id: "origin",
            header: "Origem / instituição",
            sortValue: (record) => record.bankName || record.source || "",
            cell: (record) => (
              <span className="fin-origin-cell">
                <span className="fin-origin-monogram">{bankMonogram(record.bankName || record.source || "")}</span>
                <span>{record.bankName || record.source || "Não identificada"}</span>
              </span>
            )
          },
          {
            id: "direction",
            header: "Direção",
            sortValue: (record) => record.direction,
            cell: (record) => (
              <span className={`fin-direction-badge ${directionBadgeClass(record.direction)}`}>
                {directionLabel(record.direction)}
              </span>
            )
          },
          {
            id: "status",
            header: "Status",
            sortValue: (record) => record.status ?? "",
            cell: (record) => (
              <span className={`fin-status-badge ${statusBadgeClass(record.status ?? "")}`}>
                {statusLabel(record.status ?? "")}
              </span>
            )
          },
          {
            id: "amount",
            header: "Valor",
            numeric: true,
            align: "end",
            sortValue: (record) => record.direction === "entrada" ? record.amount : -Math.abs(record.amount),
            cell: (record) => (
              <span className={record.direction === "entrada" ? "fin-value--entrada" : "fin-value--saida"}>
                {record.direction === "entrada" ? "+" : "−"} {formatCurrency(record.amount)}
              </span>
            )
          }
        ]}
      />
    </>
  );
}

export function Placeholder({ title, eyebrow, text }: { title: string; eyebrow: string; text: string }) {
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">{eyebrow}</div>
          <h1>{title}</h1>
          <p>{text}</p>
        </div>
      </div>
      <section className="panel placeholder-panel">
        <div className="empty-icon">◌</div>
        <strong>Configuração em preparação</strong>
        <p>Esta área será disponibilizada após a definição dos dados e regras operacionais correspondentes.</p>
      </section>
    </>
  );
}

