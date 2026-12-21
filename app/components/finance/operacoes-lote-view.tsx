"use client";

import { useEffect, useMemo, useState } from "react";
import type { FinancialRecord } from "@/lib/finance";
import { BATCH_TABLE_PAGE_SIZE, batchSelectionIds, planBatchOpen, visibleBatchRows } from "@/lib/batch-reconciliation-selection";
import { GuideBalloon } from "@/app/components/guide/guide-balloon";
import { getGuide } from "@/lib/guides";
import { PageHelpBanner } from "@/app/components/shell/page-help-banner";
import {
  bankMonogram,
  directionBadgeClass,
  directionLabel,
  statusBadgeClass,
  statusLabel
} from "./common";

type Props = {
  records: FinancialRecord[];
  ledgerRecords?: FinancialRecord[];
  onOpenReconciliation: (recordIds: string[]) => void;
  canOpenReconciliation: boolean;
};
const money = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function OperacoesLoteView({ records, ledgerRecords, onOpenReconciliation, canOpenReconciliation }: Props) {
  const [status, setStatus] = useState("pendente");
  const [direction, setDirection] = useState("todos");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [visibleLimit, setVisibleLimit] = useState(BATCH_TABLE_PAGE_SIZE);
  const [opening, setOpening] = useState(false);
  const [openFeedback, setOpenFeedback] = useState("");
  useEffect(() => { setVisibleLimit(BATCH_TABLE_PAGE_SIZE); }, [status, direction, query]);

  const filtered = useMemo(() => records.filter((record) =>
    (status === "todos" || record.status === status) &&
    (direction === "todos" || record.direction === direction) &&
    (!query.trim() || [record.description, record.bankName, record.source, record.importBatchId]
      .some((value) => String(value ?? "").toLowerCase().includes(query.trim().toLowerCase())))
  ), [records, status, direction, query]);

  const selectionRecords = ledgerRecords ?? records;
  const chosen = useMemo(() => {
    const ids = new Set(batchSelectionIds(selected, selectionRecords.map((record) => record.id)));
    return selectionRecords.filter((record) => ids.has(record.id));
  }, [selectionRecords, selected]);
  const incoming = chosen.filter((record) => record.direction === "entrada").reduce((sum, record) => sum + record.amount, 0);
  const outgoing = chosen.filter((record) => record.direction === "saída").reduce((sum, record) => sum + record.amount, 0);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const visibleRows = visibleBatchRows(filtered, visibleLimit);
  const all = filtered.length > 0 && filtered.every((record) => selectedSet.has(record.id));
  const visibleSelectedCount = filtered.filter((record) => selectedSet.has(record.id)).length;
  const hasFilters = Boolean(query.trim() || status !== "pendente" || direction !== "todos");
  const clearFilters = () => { setQuery(""); setStatus("pendente"); setDirection("todos"); };
  const openReconciliation = () => {
    const plan = planBatchOpen({
      selectedIds: selected,
      ledgerIds: selectionRecords.map((record) => record.id),
      canOpenReconciliation
    });
    setOpenFeedback(plan.feedback);
    if (plan.status !== "open") return;
    setOpening(true);
    onOpenReconciliation(plan.ids);
    window.setTimeout(() => setOpening(false), 1200);
  };
  const toggleAll = () => setSelected((current) => all
    ? current.filter((id) => !filtered.some((record) => record.id === id))
    : Array.from(new Set([...current, ...filtered.map((record) => record.id)])));

  return (
    <div className="bulk-operations-page">
      <header className="page-heading">
        <div>
          <h2>Lote</h2>
          <p>Selecione movimentações do período escolhido no topo, confira os valores e encaminhe o conjunto para conciliação. A mesa Pendentes conta todas as movimentações carregadas — por isso os totais podem diferir.</p>
        </div>
      </header>

      <PageHelpBanner
        storageKey="operacoes_lote"
        title="Guia Operacional: Centro de Operações em Lote"
        tips={[
          "Selecione múltiplas movimentações utilizando os checkboxes para analisar o impacto conjunto no caixa.",
          "A seleção é uma prévia operacional segura — nenhum registro financeiro é alterado nesta etapa de conferência.",
          "Utilize 'Selecionar visíveis' para marcar rapidamente todos os itens filtrados na exibição atual.",
          "Clique em 'Abrir conciliação' para encaminhar o lote à Mesa de Conciliação Bancária contra títulos do ERP."
        ]}
      />

      <section className="stats-grid">
        <article className="stat-card" style={{ borderTop: "3px solid var(--line)" }}><span>Movimentações (período)</span><strong>{records.length}</strong></article>
        <article className="stat-card" style={{ borderTop: "3px solid #D97706" }}><span>Pendentes (período)</span><strong>{records.filter((record) => record.status === "pendente").length}</strong></article>
        <article className="stat-card" style={{ borderTop: "3px solid var(--rsbuild-terracotta)" }}><span>Selecionadas</span><strong>{chosen.length}</strong></article>
      </section>

      <section className="bulk-sticky-summary" aria-label="Resumo da seleção">
        <div className="bulk-sticky-summary__copy">
          <span className="bulk-sticky-summary__eyebrow">RESUMO DO LOTE</span>
          <strong>{chosen.length} movimentação(ões) selecionada(s)</strong>
          <div className="bulk-sticky-summary__totals">
            <span>Entradas <b>{money(incoming)}</b></span>
            <span>Saídas <b>{money(outgoing)}</b></span>
            <span>Saldo líquido <b>{money(incoming - outgoing)}</b></span>
          </div>
        </div>
        <button type="button" className="primary-button" onClick={openReconciliation}
          disabled={!chosen.length || opening} aria-describedby="lote-abrir-feedback" style={{ minHeight: 44 }}>
          {opening ? "Abrindo conciliação…" : `Abrir conciliação ${chosen.length > 0 ? `(${chosen.length})` : ""}`}
        </button>
      </section>
      {(openFeedback || !canOpenReconciliation) && (
        <p id="lote-abrir-feedback" role="status" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55 }}>
          {openFeedback || "O módulo de conciliação não está liberado neste workspace. Peça a liberação para abrir a mesa."}
        </p>
      )}

      <section className="panel bulk-composition-panel">
        <div className="panel-heading">
          <div><h2>Composição do lote</h2><p>A seleção é uma prévia. Nenhum registro é alterado nesta etapa.</p></div>
          <span className="bulk-selection-total">{selected.length} selecionado(s)</span>
        </div>

        <div className="bulk-filter-panel">
          <div className="bulk-filters">
            <label>Buscar<input value={query} onChange={(event) => setQuery(event.target.value)}
              placeholder="Descrição, banco ou lote" aria-label="Buscar movimentações do lote" /></label>
            <label>Status<select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="pendente">Pendentes</option><option value="conciliado">Conciliados</option><option value="todos">Todos</option>
            </select></label>
            <label>Direção<select value={direction} onChange={(event) => setDirection(event.target.value)}>
              <option value="todos">Entradas e saídas</option><option value="entrada">Entradas</option><option value="saída">Saídas</option>
            </select></label>
          </div>
          {hasFilters && <button type="button" className="text-button" onClick={clearFilters}>Restaurar filtros padrão</button>}
        </div>

        <div className="bulk-selection-bar">
          <div className="bulk-selection-status">
            <strong aria-live="polite">{visibleSelectedCount} de {filtered.length}</strong>
            <span>registros visíveis selecionados</span>
            <small>{selected.length} selecionado(s) no total, incluindo itens fora dos filtros atuais</small>
          </div>
          <div className="bulk-selection-actions">
            <button type="button" className="secondary-button" onClick={toggleAll} disabled={!filtered.length}>
              {all ? "Desmarcar visíveis" : "Selecionar visíveis"}
            </button>
            <button type="button" className="text-button" onClick={() => setSelected([])} disabled={!selected.length}>Limpar seleção</button>
          </div>
        </div>

        <div className="bulk-table-wrap" role="region" aria-label="Movimentações filtradas para o lote" tabIndex={0}>
          <table className="data-table">
            <thead><tr><th></th><th>Data</th><th>Movimentação</th><th>Origem</th><th>Direção</th><th className="align-right">Valor</th><th>Status</th></tr></thead>
            <tbody>
              {visibleRows.map((record) => (
                <tr key={record.id} className={`bulk-row bulk-row--${record.direction === "entrada" ? "incoming" : "outgoing"}`}>
                  <td className="bulk-check-cell"><input type="checkbox" aria-label={`Selecionar ${record.description}`}
                    checked={selectedSet.has(record.id)}
                    onChange={(event) => setSelected((current) => event.target.checked
                      ? Array.from(new Set([...current, record.id])) : current.filter((id) => id !== record.id))} /></td>
                  <td className="bulk-date-cell">{record.date}</td>
                  <td className="bulk-description-cell">{record.description}</td>
                  <td>
                    <span className="fin-origin-cell">
                      <span className="fin-origin-monogram">{bankMonogram(record.bankName || record.source || "")}</span>
                      <span>{record.bankName || record.source || "Origem não identificada"}</span>
                    </span>
                  </td>
                  <td>
                    <span className={`fin-direction-badge ${directionBadgeClass(record.direction)}`}>
                      {directionLabel(record.direction)}
                    </span>
                  </td>
                  <td className="align-right">
                    <span className={record.direction === "entrada" ? "fin-value--entrada" : "fin-value--saida"}>
                      {record.direction === "entrada" ? "+" : "−"} {money(record.amount)}
                    </span>
                  </td>
                  <td>
                    <span className={`fin-status-badge ${statusBadgeClass(record.status ?? "")}`}>
                      {statusLabel(record.status ?? "")}
                    </span>
                  </td>
                </tr>
              ))}
              {!filtered.length && <tr><td colSpan={7} style={{ textAlign: "center", padding: 28 }}>Nenhuma movimentação corresponde aos filtros.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {filtered.length > visibleRows.length && (
        <div className="bulk-selection-bar">
          <span>Mostrando {visibleRows.length} de {filtered.length} movimentações</span>
          <button type="button" className="secondary-button" style={{ minHeight: 44 }}
            onClick={() => setVisibleLimit((current) => current + BATCH_TABLE_PAGE_SIZE)}>
            Mostrar mais
          </button>
        </div>
      )}

      <section className="panel" style={{ padding: 18, display: "grid", gap: 14 }}>
        <div><h2>Prévia e governança</h2><p>O encaminhamento abre a conciliação; não altera o status financeiro nem liquida títulos.</p></div>
        <div className="stats-grid">
          <article className="stat-card"><span>Entradas</span><strong>{money(incoming)}</strong></article>
          <article className="stat-card"><span>Saídas</span><strong>{money(outgoing)}</strong></article>
          <article className="stat-card"><span>Saldo líquido</span><strong>{money(incoming - outgoing)}</strong></article>
        </div>
        <div className="bulk-selection-bar">
          <small>Revise as movimentações selecionadas. A aprovação de decisões exige as permissões e evidências previstas no fluxo.</small>
          <button type="button" className="primary-button" onClick={openReconciliation} disabled={!chosen.length || opening} style={{ minHeight: 44 }}>
            {opening ? "Abrindo conciliação…" : `Abrir conciliação (${chosen.length})`}
          </button>
        </div>
      </section>

      {getGuide("operacoes_lote") && <GuideBalloon guideId="operacoes_lote" steps={getGuide("operacoes_lote")!.steps} />}
    </div>
  );
}
