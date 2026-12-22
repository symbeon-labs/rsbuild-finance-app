"use client";

import { Fragment, useEffect, useState } from "react";
import { formatCurrency } from "@/lib/finance";
import { formatDatePtBr } from "@/lib/date-format";
import { GuideBalloon } from "@/app/components/guide/guide-balloon";
import { getGuide } from "@/lib/guides";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { useConciliacao } from "./conciliacao/use-conciliacao";
import { summarizeMovementNatures } from "@/lib/movement-nature";
import { administratorTrail, groupAggregates, isAcknowledgedAggregate, AGGREGATE_CATEGORY_PREFIX, type AggregateGroup } from "@/lib/aggregate-trail";
import type { BankFeeSchedule } from "@/lib/bank-fees";
import { UnmatchedTab } from "./conciliacao/tab-unmatched";
import { BaixasView } from "./baixas-view";
import {
  formatCompactAccountId,
  getBankVisualTheme,
  QUICK_JUSTIFICATIONS,
  type ConciliacaoViewProps
} from "./conciliacao/shared";

const NATURE_LABELS: Record<string, string> = {
  tarifa_bancaria: "Tarifas",
  resumo_cartao: "Resumo de cartão",
  lote_pagamento: "Lotes",
  transferencia_interna: "Transf. internas",
  rendimento: "Rendimentos",
  pix: "PIX",
  boleto: "Boletos",
  ted_doc: "TED/DOC",
  cheque: "Cheques",
  outro: "Outros",
};

export function ConciliacaoView(props: ConciliacaoViewProps) {
  const {
    bankRecords, omieRecords, author, role,
    onRecordsUpdated, onImportOmieRecords, onImportOmieRecordsPersist,
    onImportTitlesFile, onReconciliationDecision, initialSelectedBankIds = [],
    onAssistantMatchContextChange
  } = props;
  const ctx = useConciliacao(props);
  const [dismissedTransfers, setDismissedTransfers] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem("rsbuild-dismissed-transfers") ?? "[]"); } catch { return []; } });
  const [transferFeedback, setTransferFeedback] = useState("");
  const decideTransfer = async (transfer: any, decision: "confirm" | "reject") => {
    const label = decision === "confirm" ? "Confirmar como transferência interna? Os dois movimentos saem da fila de conciliação." : "Rejeitar este par? Ele volta para a fila normal de conciliação.";
    if (!window.confirm(label)) return;
    const res = await fetch(`/api/reconciliation/internal-transfers?organizationId=${encodeURIComponent(props.organizationId ?? "")}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ outgoingId: transfer.outgoing.id, incomingId: transfer.incoming.id, decision }) });
    if (!res.ok) { setTransferFeedback("Não foi possível registrar a decisão. Tente de novo."); return; }
    const next = [...dismissedTransfers, transfer.id]; setDismissedTransfers(next);
    localStorage.setItem("rsbuild-dismissed-transfers", JSON.stringify(next));
    if (decision === "confirm") onRecordsUpdated(bankRecords.map(r => [transfer.outgoing.id, transfer.incoming.id].includes(r.id) ? { ...r, status: "ignorado" as any, category: "Transferência interna" } : r));
    setTransferFeedback(decision === "confirm" ? "Transferência interna confirmada e registrada." : "Par rejeitado e registrado.");
  };
  const [feeSchedules, setFeeSchedules] = useState<BankFeeSchedule[]>([]);
  const [aggregateFeedback, setAggregateFeedback] = useState("");
  const [pendingGroup, setPendingGroup] = useState<{ group: AggregateGroup; decision: "acknowledge" | "reopen" } | null>(null);
  const [aggregateJustification, setAggregateJustification] = useState("");
  const [aggregateBusy, setAggregateBusy] = useState(false);
  const [aggregateError, setAggregateError] = useState("");
  useEffect(() => {
    if (!props.organizationId) return;
    let cancelled = false;
    void fetch(`/api/reconciliation/aggregate-trail?organizationId=${encodeURIComponent(props.organizationId)}`, { cache: "no-store" })
      .then(async (res) => { const payload = await res.json().catch(() => ({})); if (!cancelled && res.ok && Array.isArray(payload.schedules)) setFeeSchedules(payload.schedules); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [props.organizationId]);
  const decideAggregateGroup = async () => {
    if (!pendingGroup) return;
    const { group, decision } = pendingGroup;
    setAggregateBusy(true); setAggregateError("");
    try {
      const res = await fetch(`/api/reconciliation/aggregate-trail?organizationId=${encodeURIComponent(props.organizationId ?? "")}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recordIds: group.recordIds, decision, justification: aggregateJustification })
      });
      if (!res.ok) { setAggregateError("Não foi possível registrar a decisão do grupo. Nada foi alterado; tente de novo."); return; }
      const ids = new Set(group.recordIds);
      onRecordsUpdated(bankRecords.map((r) => ids.has(r.id)
        ? decision === "acknowledge"
          ? { ...r, status: "ignorado" as const, category: `${AGGREGATE_CATEGORY_PREFIX}: ${group.nature}` }
          : { ...r, status: "pendente" as const, category: "Não classificado" }
        : r));
      setAggregateFeedback(decision === "acknowledge"
        ? `Grupo reconhecido como agregado: ${group.count} movimento(s) fora da fila título a título. Sem baixa.`
        : `Grupo reaberto: ${group.count} movimento(s) de volta à fila.`);
      setPendingGroup(null); setAggregateJustification("");
    } catch {
      setAggregateError("Não foi possível registrar a decisão do grupo. Nada foi alterado; tente de novo.");
    } finally { setAggregateBusy(false); }
  };
  useEffect(() => {
    const movement = ctx.selectedBankRecord;
    const candidate = movement ? ctx.titleCandidatesByBankId.get(movement.id)?.[0] : undefined;
    onAssistantMatchContextChange?.(movement ? {
      date: movement.date,
      description: movement.description.slice(0, 240),
      amount: Math.abs(movement.amount),
      direction: movement.direction,
      bankName: (movement.bankName || movement.source || "Banco não identificado").slice(0, 80),
      title: candidate ? {
        documentNumber: candidate.title.documentNumber || "sem documento",
        counterparty: candidate.title.customerName.slice(0, 120),
        amount: candidate.title.balance ?? candidate.title.amount,
        dueDate: candidate.title.dueDate,
        confidence: candidate.confidence,
        amountDifference: candidate.amountDifference,
        evidence: (candidate.evidence ?? candidate.notes ?? []).slice(0, 5)
      } : undefined
    } : undefined);
    return () => onAssistantMatchContextChange?.(undefined);
  }, [ctx.selectedBankRecord, ctx.titleCandidatesByBankId, onAssistantMatchContextChange]);
  const {
    selectedTab, setSelectedTab, blockingNotice, setBlockingNotice,
    selectedBankId, setSelectedBankId,
    selectedOmieId, setSelectedOmieId,
    expandedBankId, setExpandedBankId,
    manualJustification, setManualJustification,
    omieImportFeedback, setOmieImportFeedback,
    batchQueue, setBatchQueue, batchSelectionFeedback, setBatchSelectionFeedback,
    selectedBankAccountFilter, setSelectedBankAccountFilter,
    searchQuery, setSearchQuery,
    directionFilter, setDirectionFilter,
    sortBy, setSortBy,
    omieInputRef, titlesInputRef,
    canMatch, canApproveDiscrepancy, roleMeta,
    matched, unmatchedBank, unmatchedOmie,
    decisionHistory, isLoadingDecisionHistory, decisionHistoryError, loadDecisionHistory,
    suggestionsByBankId, internalTransfers, suggestedTransfers, ambiguousTransfers,
    accountTotals, kpis,
    selectedBankRecord, selectedOmieRecord, selectedBankCandidateMap,
    filteredUnmatchedBank, filteredUnmatchedOmie,
    handleClearSelection, handleSelectAccountCard, handleManualMatch, handleUnmatch, handleOmieFile
  } = ctx;
  return (
    <div className="reconciliation-page">
      <div className="page-heading">
        <div>
          <h1>Conciliar</h1>
          <p>Conciliar = casar o extrato com o título e baixar no Omie. Comece pelos prontos na mesa de Pendentes.</p>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "flex-start", flexWrap: "wrap" }}>
          <button
            type="button"
            className="primary-button"
            style={{ minHeight: 48, fontSize: 15 }}
            onClick={() => {
              setSelectedTab("unmatched");
              document.getElementById("mesa-pendentes")?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            Conciliar agora
          </button>
          {onImportTitlesFile && (
            <div>
              <input
                ref={titlesInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                style={{ display: "none" }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportTitlesFile(file);
                  if (e.target) e.target.value = "";
                }}
              />
              <button
                type="button"
                className="secondary-button"
                onClick={() => titlesInputRef.current?.click()}
                title="Importa títulos a receber ou a pagar do Omie ou ERP (.xlsx ou .csv)"
                style={{ fontWeight: 600 }}
              >
                ＋ Importar Títulos (Receber/Pagar)
              </button>
            </div>
          )}

          {(onImportOmieRecords || onImportOmieRecordsPersist) && (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "6px" }}>
              <input
                ref={omieInputRef}
                type="file"
                accept=".csv,.txt,text/csv"
                className="hidden-input"
                onChange={handleOmieFile}
              />
              <button
                type="button"
                className="secondary-button"
                onClick={() => omieInputRef.current?.click()}
                title="Importa exportação de movimentos do Omie (CSV) e persiste como novo snapshot no servidor."
              >
                Importar lançamentos Omie (CSV)
              </button>
              {omieImportFeedback && (
                <span style={{ fontSize: "12px", color: "var(--muted)", maxWidth: "320px", textAlign: "right" }}>
                  {omieImportFeedback}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {batchSelectionFeedback && <div className="panel" role="status" aria-live="polite" style={{ padding: 12, marginBottom: 12 }}>{batchSelectionFeedback}{batchQueue.length > 0 && <strong style={{ display: "block", marginTop: 4 }}>Fila ativa: {batchQueue.length} movimentação(ões).</strong>}</div>}
      {isLoadingDecisionHistory && <div className="panel" role="status" style={{ padding: 12, marginBottom: 12 }}>Carregando histórico de decisões financeiras…</div>}
      {decisionHistoryError && (
        <div className="panel" role="alert" style={{ padding: 12, marginBottom: 12, borderColor: "var(--rsbuild-terracotta)" }}>
          <strong>Não foi possível carregar o histórico de conciliação.</strong>
          <p style={{ margin: "4px 0 8px", color: "var(--muted)" }}>{decisionHistoryError}</p>
          <button type="button" className="secondary-button" onClick={() => void loadDecisionHistory().catch(() => undefined)}>Tentar novamente</button>
        </div>
      )}
      {omieRecords.length === 0 && (ctx.titles?.length ?? 0) === 0 && <div className="panel" role="status" style={{ padding: "10px 14px", marginBottom: 12, fontSize: 13, color: "var(--muted)" }}>Nenhum título do Omie carregado ainda — sincronize em Entradas para cruzar com o extrato. CSV de lançamentos é só um caminho alternativo.</div>}
      <div className="reconciliation-kpi-grid" aria-label="Indicadores de conciliação">
        <button
          type="button"
          className={`reconciliation-kpi-card reconciliation-kpi-card--green${selectedTab === "matched" ? " reconciliation-kpi-card--active" : ""}`}
          onClick={() => setSelectedTab("matched")}
        >
          <span className="reconciliation-kpi-label">
            <span>Total Conciliado ({kpis.matchedPercentage}%)</span>
            <span className="reconciliation-kpi-icon" aria-hidden="true">✓</span>
          </span>
          <strong className="reconciliation-kpi-value">{formatCurrency(kpis.matchedAmount)}</strong>
          <div className="reconciliation-progress-track" aria-hidden="true">
            <div className="reconciliation-progress-fill" style={{ width: `${kpis.matchedPercentage}%` }} />
          </div>
          <span className="reconciliation-kpi-sub">
            {kpis.matchedCount} de {kpis.totalBankCount} lançamento(s) casados
          </span>
          <span className="reconciliation-kpi-cta">
            <span>Ver casados</span>
            <span aria-hidden="true">→</span>
          </span>
        </button>

        <button
          type="button"
          className={`reconciliation-kpi-card reconciliation-kpi-card--terracotta${selectedTab === "unmatched" ? " reconciliation-kpi-card--active" : ""}`}
          onClick={() => setSelectedTab("unmatched")}
        >
          <span className="reconciliation-kpi-label">
            <span>Extratos Pendentes</span>
            <span className="reconciliation-kpi-icon" aria-hidden="true">⏳</span>
          </span>
          <strong className="reconciliation-kpi-value">{kpis.unmatchedBankCount}</strong>
          <span className="reconciliation-kpi-sub">
            {formatCurrency(kpis.unmatchedBankAmount)} aguardando conferência
          </span>
          <span className="reconciliation-kpi-cta">
            <span>Abrir mesa de conferência</span>
            <span aria-hidden="true">→</span>
          </span>
        </button>

        <button
          type="button"
          className="reconciliation-kpi-card reconciliation-kpi-card--blue"
          onClick={() => {
            setSortBy("suggestions");
            setSelectedTab("unmatched");
          }}
        >
          <span className="reconciliation-kpi-label">
            <span>Movimentos com sugestão</span>
            <span className="reconciliation-kpi-icon" aria-hidden="true">✦</span>
          </span>
          <strong className="reconciliation-kpi-value">{kpis.suggestedCount}</strong>
          <span className="reconciliation-kpi-sub">
            Movimento(s) do extrato com título ou lançamento candidato
          </span>
          <span className="reconciliation-kpi-cta">
            <span>Priorizar sugestões</span>
            <span aria-hidden="true">→</span>
          </span>
        </button>

        <button
          type="button"
          className={`reconciliation-kpi-card reconciliation-kpi-card--violet${selectedTab === "transfers" ? " reconciliation-kpi-card--active" : ""}`}
          onClick={() => setSelectedTab("transfers")}
        >
          <span className="reconciliation-kpi-label">
            <span>Transferências entre contas (pares)</span>
            <span className="reconciliation-kpi-icon" aria-hidden="true">⇄</span>
          </span>
          <strong className="reconciliation-kpi-value">{kpis.internalTransfersCount}</strong>
          <span className="reconciliation-kpi-sub">
            {kpis.suggestedTransfersCount} par(es) candidato(s) · {ctx.ambiguousTransfers.length} ambíguo(s)
          </span>
          <span className="reconciliation-kpi-cta">
            <span>Revisar entre contas</span>
            <span aria-hidden="true">→</span>
          </span>
        </button>

        <button
          type="button"
          className={`reconciliation-kpi-card reconciliation-kpi-card--green${selectedTab === "titulos" ? " reconciliation-kpi-card--active" : ""}`}
          onClick={() => setSelectedTab("titulos")}
          style={{ borderColor: selectedTab === "titulos" ? "#059669" : undefined }}
        >
          <span className="reconciliation-kpi-label">
            <span>Títulos Omie (Receber &amp; Pagar)</span>
            <span className="reconciliation-kpi-icon" aria-hidden="true">📑</span>
          </span>
          <strong className="reconciliation-kpi-value">{kpis.titlesCount}</strong>
          <span className="reconciliation-kpi-sub">
            {kpis.titlesReadyCount} exato(s) p/ baixar ({formatCurrency(kpis.titlesReadyAmount)}) · {kpis.titlesConferenceCount} exato(s) p/ conferir, já liquidado ({formatCurrency(kpis.titlesConferenceAmount)})
          </span>
          <span className="reconciliation-kpi-cta">
            <span>Mesa de títulos &amp; baixas</span>
            <span aria-hidden="true">→</span>
          </span>
        </button>
      </div>

      {unmatchedBank.length > 0 && (
        <div aria-label="Filtrar pendentes por natureza do movimento" style={{ display: "flex", gap: 6, flexWrap: "nowrap", overflowX: "auto", alignItems: "center", margin: "10px 0", paddingBottom: 4 }}>
          <span style={{ fontSize: 13, fontWeight: 650 }}>Filtrar por natureza:</span>
          <button
            type="button"
            className={ctx.natureFilter === "all" ? "primary-button" : "secondary-button"}
            aria-pressed={ctx.natureFilter === "all"}
            onClick={() => { ctx.setNatureFilter("all"); setSelectedTab("unmatched"); }}
          >
            Todas · {unmatchedBank.length}
          </button>
          {summarizeMovementNatures(unmatchedBank.map((record) => record.description)).map((item) => (
            <button
              key={item.nature}
              type="button"
              className={ctx.natureFilter === item.nature ? "primary-button" : "secondary-button"}
              aria-pressed={ctx.natureFilter === item.nature}
              title={item.aggregate ? "Movimento agregado: trilha própria de conferência, não casa título a título." : "Filtrar a mesa por esta natureza."}
              onClick={() => { ctx.setNatureFilter(ctx.natureFilter === item.nature ? "all" : item.nature); setSelectedTab("unmatched"); }}
            >
              {NATURE_LABELS[item.nature] ?? item.nature} · {item.count}
            </button>
          ))}
        </div>
      )}


      <ConfirmDialog
        open={pendingGroup !== null}
        title={pendingGroup?.decision === "reopen" ? "Reabrir grupo de agregados?" : "Reconhecer grupo como agregado?"}
        description={pendingGroup
          ? `${NATURE_LABELS[pendingGroup.group.nature] ?? pendingGroup.group.nature}: ${pendingGroup.group.count} movimento(s), ${formatCurrency(pendingGroup.group.total)} (${pendingGroup.group.pattern}). ${pendingGroup.decision === "acknowledge" ? "O grupo sai da fila título a título. Isso não baixa título, não confere taxa contratada e não liquida cartão/lote." : "O grupo volta para a fila de pendentes."}`
          : ""}
        confirmLabel={pendingGroup?.decision === "reopen" ? "Reabrir grupo" : "Reconhecer agregado"}
        destructive={false}
        busy={aggregateBusy}
        error={aggregateError}
        onConfirm={() => void decideAggregateGroup()}
        onClose={() => setPendingGroup(null)}
      >
        {pendingGroup?.decision === "acknowledge" && (
          <label style={{ display: "grid", gap: 6, marginTop: 12, fontSize: 13 }}>
            Justificativa do reconhecimento
            <input
              value={aggregateJustification}
              onChange={(event) => setAggregateJustification(event.target.value)}
              placeholder="Ex.: tarifas PIX QR do período, conferência de taxa pendente de contrato"
              style={{ minHeight: 40, padding: "8px 10px" }}
            />
          </label>
        )}
      </ConfirmDialog>

      <div className="tabs">
        <button
          className={selectedTab === "summary" ? "tab-active" : "tab"}
          onClick={() => setSelectedTab("summary")}
        >
          Resumo por Conta
        </button>
        <button
          className={selectedTab === "matched" ? "tab-active" : "tab"}
          onClick={() => setSelectedTab("matched")}
        >
          Casados / Conciliados ({matched.length})
        </button>
        <button
          className={selectedTab === "unmatched" ? "tab-active" : "tab"}
          onClick={() => setSelectedTab("unmatched")}
        >
          Pendentes ({unmatchedBank.length} movimentos) · Lançamentos Omie sem match ({unmatchedOmie.length})
        </button>
        <button
          className={selectedTab === "titulos" ? "tab-active" : "tab"}
          onClick={() => setSelectedTab("titulos")}
          style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
        >
          <span>📑 Títulos Omie ({ctx.titles?.length ?? 0})</span>
          {kpis.titlesReadyCount > 0 && (
            <span className="badge badge-green" style={{ fontSize: "12px", padding: "1px 6px" }}>
              {kpis.titlesReadyCount} exatos p/ baixar
            </span>
          )}
        </button>
        <button
          className={selectedTab === "transfers" ? "tab-active" : "tab"}
          onClick={() => setSelectedTab("transfers")}
        >
          Transferências sugeridas ({internalTransfers.length} pares)
        </button>
      </div>

      {selectedTab === "summary" && (
        <section className="panel">
          <h2>Totais por Conta Bancária</h2>
          {Object.keys(accountTotals).length > 0 && (
            <div className="reconciliation-account-grid" style={{ marginTop: "12px" }}>
              {Object.entries(accountTotals).map(([key, totals]) => {
                const percentage = totals.total > 0 ? Math.round((totals.matched / totals.total) * 100) : 0;
                const isSelected = selectedBankAccountFilter?.key === key;
                const theme = getBankVisualTheme(totals.bankName);
                return (
                  <button
                    key={key}
                    type="button"
                    className={`reconciliation-account-card${isSelected ? " reconciliation-account-card--active" : ""}`}
                    style={
                      {
                        "--bank-accent": theme.accent,
                        "--bank-soft": theme.soft
                      } as React.CSSProperties
                    }
                    onClick={() =>
                      handleSelectAccountCard({
                        key,
                        bankName: totals.bankName,
                        accountId: totals.accountId
                      })
                    }
                    title={`Filtrar mesa de conciliação para ${totals.bankName} · Conta ${totals.accountId}`}
                  >
                    <div className="reconciliation-account-card-head">
                      <div className="reconciliation-bank-identity">
                        <span className="reconciliation-bank-monogram" aria-hidden="true">
                          {theme.monogram}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <strong>{totals.bankName}</strong>
                          <span>Conta {formatCompactAccountId(totals.accountId)}</span>
                        </div>
                      </div>
                      <span className="badge badge-orange">{totals.unmatchedCount} pend.</span>
                    </div>
                    <div className="reconciliation-progress-track" aria-hidden="true">
                      <div
                        className="reconciliation-progress-fill"
                        style={{ width: `${percentage}%`, background: theme.accent }}
                      />
                    </div>
                    <div className="reconciliation-account-card-metrics">
                      <span>
                        Conciliado: <b>{formatCurrency(totals.matched)}</b>
                      </span>
                      <span>
                        Pendente: <b>{formatCurrency(totals.unmatched)}</b>
                      </span>
                    </div>
                    <div className="reconciliation-account-card-footer">
                      <span>{isSelected ? "✓ Filtro ativo na mesa" : "Filtrar pendentes desta conta"}</span>
                      <span aria-hidden="true">→</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          <div className="reconciliation-table-wrap" role="region" aria-label="Tabela de conciliação bancária" tabIndex={0}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Banco</th>
                <th>Conta / Agência</th>
                <th>Total Movimentado</th>
                <th>Conciliado</th>
                <th>Pendente</th>
                <th>% Conciliado</th>
              </tr>
            </thead>
            <tbody>
              {Object.keys(accountTotals).length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", color: "var(--muted)", padding: "24px" }}>
                    Nenhum registro bancário importado para conciliação.
                  </td>
                </tr>
              ) : (
                Object.entries(accountTotals).map(([key, totals]) => {
                  const percentage = totals.total > 0 ? ((totals.matched / totals.total) * 100).toFixed(1) : "0";

                  return (
                    <tr key={key}>
                      <td><strong>{totals.bankName}</strong></td>
                      <td>{totals.accountId}</td>
                      <td>{formatCurrency(totals.total)}</td>
                      <td style={{ color: "var(--rsbuild-green, #10B981)", fontWeight: 600 }}>{formatCurrency(totals.matched)}</td>
                      <td style={{ color: "var(--rsbuild-terracotta)", fontWeight: 600 }}>{formatCurrency(totals.unmatched)}</td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <div style={{ flex: 1, height: "6px", background: "var(--line)", borderRadius: "3px", overflow: "hidden" }}>
                            <div style={{ height: "100%", width: `${percentage}%`, background: "var(--rsbuild-green, #10B981)" }} />
                          </div>
                          <span style={{ fontSize: "12px", fontWeight: 600 }}>{percentage}%</span>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          </div>
        </section>
      )}

      {selectedTab === "transfers" && (
        <section className="panel">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "16px", flexWrap: "wrap" }}>
            <div>
              <h2>Possíveis transferências entre contas próprias</h2>
              <p style={{ fontSize: "12px", color: "var(--muted)", marginTop: "6px" }}>
                O detector compara saídas e entradas pendentes em contas diferentes, considerando valor e proximidade das datas.
                As correspondências são sugestões; não alteram saldos, classificações ou conciliações.
              </p>
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <span className="badge badge-green">{suggestedTransfers.length} candidatas</span>
              <span className="badge badge-blue">{ambiguousTransfers.length} ambíguas</span>
            </div>
          </div>

          {internalTransfers.length === 0 ? (
            <div style={{ textAlign: "center", color: "var(--muted)", padding: "28px 12px" }}>
              Nenhuma possível transferência encontrada nos movimentos pendentes carregados.
            </div>
          ) : (
            <div style={{ display: "grid", gap: "12px", marginTop: "18px" }}>
              {internalTransfers.filter(t => !dismissedTransfers.includes(t.id)).map((transfer) => {
                const readable = (r: any) => r.accountLabel || [r.bankName || r.bankCode || "Banco não identificado", r.branchId ? `ag. ${r.branchId}` : null].filter(Boolean).join(" · ");
                const outgoingAccount = readable(transfer.outgoing);
                const incomingAccount = readable(transfer.incoming);
                return (
                  <article key={transfer.id} style={{ border: "1px solid var(--line)", borderRadius: "8px", padding: "14px", background: "var(--surface)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap", marginBottom: "12px" }}>
                      <strong style={{ fontSize: "12px" }}>Par de movimentações</strong>
                      <span className={transfer.status === "ambiguous" ? "badge badge-blue" : "badge badge-green"}>
                        {transfer.status === "ambiguous" ? "Revisão necessária · múltiplos pares" : transfer.confidence === "high" ? "Boa aderência" : "Revisar"}
                      </span>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
                      <div style={{ padding: "10px", borderRadius: "6px", background: "var(--surface-raised, rgba(255,255,255,0.04))" }}>
                        <div className="eyebrow">SAÍDA</div>
                        <strong style={{ display: "block", margin: "5px 0" }}>{formatCurrency(transfer.outgoing.amount)}</strong>
                        <div style={{ fontSize: "12px", color: "var(--muted)" }}>{formatDatePtBr(transfer.outgoing.date)} · {outgoingAccount}</div>
                        <div style={{ fontSize: "12px", marginTop: "6px" }}>{transfer.outgoing.description}</div>
                      </div>
                      <div style={{ padding: "10px", borderRadius: "6px", background: "var(--surface-raised, rgba(255,255,255,0.04))" }}>
                        <div className="eyebrow">ENTRADA</div>
                        <strong style={{ display: "block", margin: "5px 0" }}>{formatCurrency(transfer.incoming.amount)}</strong>
                        <div style={{ fontSize: "12px", color: "var(--muted)" }}>{formatDatePtBr(transfer.incoming.date)} · {incomingAccount}</div>
                        <div style={{ fontSize: "12px", marginTop: "6px" }}>{transfer.incoming.description}</div>
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: "14px", flexWrap: "wrap", marginTop: "10px", fontSize: "12px", color: "var(--muted)" }}>
                      <span>Diferença de valor: {formatCurrency(transfer.amountDifference)}</span>
                      <span>Distância entre datas: {transfer.dateDifferenceDays} dia(s)</span>
                    </div>
                    <ul style={{ margin: "10px 0 0", paddingLeft: "18px", fontSize: "12px", color: "var(--muted)" }}>
                      {transfer.reasons.map((reason) => <li key={reason}>{reason}</li>)}
                    </ul>
                    <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                      <button type="button" className="primary-button" onClick={() => decideTransfer(transfer, "confirm")}>✓ É transferência interna</button>
                      <button type="button" className="secondary-button" onClick={() => decideTransfer(transfer, "reject")}>Não é — manter na fila</button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          <div className="inline-note" style={{ marginTop: "16px" }}>
            Confirme só se o dinheiro saiu de uma conta sua e entrou em outra conta sua. Confirmado, o par sai da fila e fica registrado na auditoria.
            {transferFeedback && <strong style={{ display: "block", marginTop: 6 }}>{transferFeedback}</strong>}
          </div>
        </section>
      )}

      {selectedTab === "matched" && (
        <section className="panel">
          <h2>Movimentações Casadas & Auditadas</h2>
          <div className="reconciliation-table-wrap" role="region" aria-label="Tabela de conciliação bancária" tabIndex={0}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Descrição Extrato</th>
                <th>Valor Extrato</th>
                <th>Registro Omie</th>
                <th>Valor Omie</th>
                <th>Tipo</th>
                <th>Score</th>
                <th>Justificativa / Trilha</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {matched.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: "center", color: "var(--muted)", padding: "24px" }}>
                    Nenhum lançamento conciliado até o momento.
                  </td>
                </tr>
              ) : (
                matched.map((m, idx) => (
                  <tr key={idx}>
                    <td>{formatDatePtBr(m.bankRecord.date)}</td>
                    <td>{m.bankRecord.description}</td>
                    <td><strong>{formatCurrency(m.bankRecord.amount)}</strong></td>
                    <td>{m.omieRecord?.description || "-"}</td>
                    <td>{m.omieRecord ? formatCurrency(m.omieRecord.amount) : "—"}</td>
                    <td>
                      <span className={`badge ${m.matchType === "automatic" ? "badge-green" : "badge-blue"}`}>
                        {m.matchType === "automatic" ? "Automático" : "Manual"}
                      </span>
                    </td>
                    <td>{m.matchScore ? `${m.matchScore}%` : "-"}</td>
                    <td className="cell-justify" style={{ fontSize: "12px", color: "var(--muted)" }}>
                      {m.matchReason || m.bankRecord.matchJustification || "-"}
                      {m.bankRecord.matchDate && (
                        <small style={{ display: "block", marginTop: 4 }}>
                          Registrado em {new Date(m.bankRecord.matchDate).toLocaleString("pt-BR")}
                          {m.bankRecord.matchAuthor ? ` · ator ${m.bankRecord.matchAuthor}` : ""}
                        </small>
                      )}
                    </td>
                    <td>
                      <button
                        className="text-button"
                        onClick={() => handleUnmatch(m.bankRecord.id)}
                        title="Desfazer correspondência e retornar a pendente"
                      >
                        Desfazer
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          </div>
          <section className="panel" style={{ marginTop: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <div>
                <h3 style={{ margin: 0 }}>Histórico de decisões</h3>
                <p style={{ margin: "4px 0 0", color: "var(--muted)", fontSize: 12 }}>
                  Trilha append-only recuperada do servidor. Decisões e reversões permanecem visíveis após recarregar a página.
                </p>
              </div>
              <span className="badge badge-blue">{decisionHistory.length} evento(s)</span>
            </div>
            {decisionHistory.length === 0 ? (
              <p style={{ color: "var(--muted)", padding: "12px 0" }}>Nenhuma decisão registrada para esta organização.</p>
            ) : (
              <div className="reconciliation-table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Data / hora</th>
                      <th>Evento</th>
                      <th>Movimento bancário</th>
                      <th>Movimento ERP</th>
                      <th>Responsável</th>
                      <th>Justificativa</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...decisionHistory].reverse().slice(0, 50).map((decision) => {
                      const bank = bankRecords.find((record) => record.id === decision.financialRecordId);
                      const eventLabel = decision.decisionType === "unmatch"
                        ? "Correspondência desfeita"
                        : decision.decisionType === "erp_match" ? "Correspondência ERP" : "Correspondência manual";
                      return (
                        <tr key={decision.id}>
                          <td>{new Date(decision.createdAt).toLocaleString("pt-BR")}</td>
                          <td><span className={`badge ${decision.decisionType === "unmatch" ? "badge-orange" : "badge-blue"}`}>{eventLabel}</span></td>
                          <td>{bank?.description || decision.financialRecordId}</td>
                          <td>{decision.erpMovement?.description || decision.counterpartLabel || "—"}</td>
                          <td>{decision.actorId || "Sistema"}</td>
                          <td className="cell-justify">{decision.justification || "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </section>
      )}

      {selectedTab === "titulos" && (
        <section className="panel" style={{ padding: "8px 0", background: "transparent", border: "none" }}>
          <BaixasView
            titles={ctx.titles || []}
            matches={ctx.matches || []}
            matchStats={ctx.matchStats || { ready: [], divergent: [], pending: [], totalReadyAmount: 0 }}
            proofs={ctx.proofs || []}
            role={role}
            onImportTitlesFile={onImportTitlesFile || (() => {})}
            onConfirmSettlementInSession={ctx.onConfirmSettlementInSession || (() => {})}
            onConfirmSingleTitleSettlement={ctx.onConfirmSingleTitleSettlement}
            onExportBatchSettlement={ctx.onExportBatchSettlement || (() => {})}
            onLoadOperationalData={ctx.onLoadOperationalData}
            onSyncOmieTitles={ctx.onSyncOmieTitles}
            isSyncingOmie={ctx.isSyncingOmie}
            omieApiSyncAvailable={ctx.omieApiSyncAvailable}
          />
        </section>
      )}

      {selectedTab === "unmatched" && <div id="mesa-pendentes"><UnmatchedTab ctx={ctx} /></div>}

      {(() => {
        const groups = groupAggregates(unmatchedBank, feeSchedules, bankRecords);
        const acknowledged = groupAggregates(bankRecords.filter(isAcknowledgedAggregate), feeSchedules, bankRecords);
        if (!groups.length && !acknowledged.length && !aggregateFeedback) return null;
        const totalCount = groups.reduce((acc, g) => acc + g.count, 0);
        const renderGroup = (group: AggregateGroup, decision: "acknowledge" | "reopen") => (
          <div key={`${decision}-${group.key}`} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", borderTop: "1px solid var(--border, #e5e7eb)", paddingTop: 8 }}>
            <div style={{ minWidth: 260, flex: 1 }}>
              <strong style={{ fontSize: 13 }}>{NATURE_LABELS[group.nature] ?? group.nature} · {group.count} movimento(s) · {formatCurrency(group.total)}</strong>
              <span style={{ display: "block", fontSize: 12, color: "var(--muted)" }}>
                {group.pattern} · {group.direction} · {group.administrator ? `Administradora ${group.administrator.name} · extrato ${group.statementBankLabels.join(", ")}` : group.bankLabel} · {formatDatePtBr(group.minDate)} a {formatDatePtBr(group.maxDate)}
              </span>
              <span
                role={group.feeConference?.state === "diverge" ? "alert" : undefined}
                style={{
                  display: "block",
                  fontSize: 12.5,
                  fontWeight: group.feeConference?.state === "diverge" ? 700 : 400,
                  color:
                    group.feeConference?.state === "diverge"
                      ? "var(--rsbuild-terracotta)"
                      : group.feeConference?.state === "confere"
                        ? "#059669"
                        : "var(--muted)"
                }}
              >
                {group.feeConference?.state === "diverge" ? "⚠ " : group.feeConference?.state === "confere" ? "✓ " : ""}
                {group.feeConference ? group.feeConference.label : `Conferência exige: ${group.nextEvidence}.`}
              </span>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {decision === "acknowledge" && (
                <button type="button" className="secondary-button" onClick={() => { ctx.setNatureFilter(group.nature); ctx.setSearchQuery(group.pattern.replaceAll("#", "").trim().split(" ").slice(0, 4).join(" ")); setSelectedTab("unmatched"); }}>
                  Ver grupo na mesa
                </button>
              )}
              {group.decidableHere ? (
                <button type="button" className={decision === "acknowledge" ? "primary-button" : "secondary-button"} onClick={() => { setPendingGroup({ group, decision }); setAggregateJustification(""); setAggregateError(""); }}>
                  {decision === "acknowledge" ? "Reconhecer agregado" : "Reabrir grupo"}
                </button>
              ) : (
                <button type="button" className="secondary-button" onClick={() => setSelectedTab("transfers")}>Decidir pelo par</button>
              )}
            </div>
          </div>
        );
        return (
          <details aria-label="Trilha dos agregados" className="panel" style={{ padding: 14, margin: "12px 0" }}>
            <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 700 }}>Agregados · {totalCount} movimento(s) em {groups.length} grupo(s) — decidir em grupo, fora da mesa</summary>
            <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
                        <span style={{ fontSize: 12, color: "var(--muted)" }}>
              Tarifa, cartão, lote e rendimento não casam título a título. Reconhecer o grupo só tira ele dessa fila e registra a decisão — não é baixa, não confere taxa e não liquida cartão/lote.
            </span>
            {aggregateFeedback && <p role="status" style={{ margin: 0, fontSize: 13 }}>{aggregateFeedback}</p>}
            {administratorTrail(unmatchedBank, feeSchedules).map((trail) => (
              <span key={trail.administrator.id} style={{ display: "block", fontSize: 12.5, color: "var(--muted)" }}>
                {trail.conferenceLabel} · resumo {formatCurrency(trail.summaryTotal)} · tarifa {formatCurrency(trail.feeTotal)} · extrato {trail.statementBankLabels.join(", ")}
              </span>
            ))}
            {groups.map((group) => renderGroup(group, "acknowledge"))}
            {acknowledged.length > 0 && (
              <>
                <strong style={{ fontSize: 13, marginTop: 6 }}>Grupos reconhecidos · {acknowledged.reduce((acc, g) => acc + g.count, 0)} movimento(s)</strong>
                {acknowledged.map((group) => renderGroup(group, "reopen"))}
              </>
            )}
          </div>
          </details>
        );
      })()}

      {/* Guide Balloon */}
      <ConfirmDialog
        open={Boolean(blockingNotice)}
        title="Não foi possível conciliar"
        description={blockingNotice}
        confirmLabel="Entendi"
        cancelLabel=""
        destructive={false}
        onConfirm={() => undefined}
        onClose={() => setBlockingNotice("")}
      />
      {getGuide("conciliacao") && (
        <GuideBalloon
          guideId="conciliacao"
          steps={getGuide("conciliacao")!.steps}
        />
      )}
    </div>
  );
}
