"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { formatCurrency } from "@/lib/finance";
import { batchFlowCounters, batchQueueProgress, batchScopeRecords, selectAllFiltered, selectedInScopeCount, selectionScopeText, toggleBatchSelection } from "@/lib/batch-reconciliation-selection";
import { batchPreparerGroups, buildBatchPreparer, exactReadyCounts, exactReadyDispositions, type BatchPreparer } from "@/lib/batch-match-plan";
import { formatDatePtBr } from "@/lib/date-format";
import { canConfirmBankLinkedSettlement, canUseTransactionalBankAllocation } from "@/lib/title-settlement";
import { QUICK_JUSTIFICATIONS } from "./shared";
import { matchMemory, isExactMatch, readyFirst, titleComparisonAmount } from "@/lib/match-memory";
import type { ConciliacaoCtx } from "./use-conciliacao";
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog";
import { createBatchPauseControl, initialBatchProcess, type BatchPauseControl, type BatchProcessState, type BatchStepStatus } from "@/lib/batch-process";
import { Icon, type IconName } from "@/app/components/ui/rs-icon";
import { classifyMatchSituation } from "@/lib/reconciliation-journey";
import { canApproveBatchSettlement, canApproveDiscrepantMatch } from "@/lib/permissions";
import { findDdaCandidateSets, isDdaAggregateMovement } from "@/lib/dda-candidate-sets";
import { candidateInterest, compositionLabel, explainInterest } from "@/lib/settlement-composition";

const SITUATION_CHIPS = [
  { id: "all", label: "Todas", icon: "matching" },
  { id: "exact", label: "Exatos prontos", icon: "check" },
  { id: "partial", label: "Parcial", icon: "warning" },
  { id: "none", label: "Sem sugestão", icon: "search" }
] as const;
const NATURE_LABELS: Record<string, string> = {
  pix: "PIX", boleto: "Boleto", ted_doc: "TED/DOC", cheque: "Cheque",
  tarifa_bancaria: "Tarifa bancária", resumo_cartao: "Resumo de cartão",
  lote_pagamento: "Lote de pagamento", transferencia_interna: "Transferência interna",
  rendimento: "Rendimento", outro: "Outro"
};

const STEP_ICON: Record<BatchStepStatus, string> = {
  pendente: "○", executando: "◐", pausado: "❚❚", concluido: "✓", com_erros: "!", vazio: "—"
};
const GROUP_ICONS: Record<string, IconName> = {
  prontos: "check",
  revisao: "warning"
};
const GROUP_HINTS: Record<string, string> = {
  revisao: "Fora do lote — item a item"
};

export function UnmatchedTab({ ctx }: { ctx: ConciliacaoCtx }) {
  const {
    author, role, bankRecords, omieRecords, batchQueue, searchQuery, setSearchQuery,
    directionFilter, setDirectionFilter, sortBy, setSortBy,
    natureFilter, setNatureFilter, bankAccountKeyFilter, setBankAccountKeyFilter, bankAccountOptions,
    dateFromFilter, setDateFromFilter, dateToFilter, setDateToFilter,
    situationFilter, setSituationFilter, interestFilter, setInterestFilter, amountMinFilter, setAmountMinFilter,
    amountMaxFilter, setAmountMaxFilter, clearDeskFilters,
    selectedBankAccountFilter, setSelectedBankAccountFilter,
    filteredUnmatchedBank, unmatchedBank, suggestionsByBankId,
    titleCandidatesByBankId, onConfirmSingleTitleSettlement, setSelectedTab,
    expandedBankId, setExpandedBankId,
    selectedBankId, setSelectedBankId, selectedOmieId, setSelectedOmieId,
    selectedBankCandidateMap, selectedBankRecord,
    filteredUnmatchedOmie, unmatchedOmie, selectedOmieRecord,
    roleMeta, manualJustification, setManualJustification,
    handleClearSelection, handleManualMatch, handleConfirmExactConference, handleConfirmDdaCandidateSet, handleConfirmBatchPreparer, canMatch, canApproveDiscrepancy,
    titles = [], onConfirmSettlementInSession
  } = ctx;
  const [settlingTitleId, setSettlingTitleId] = useState<string | null>(null);
  const [pendingConference, setPendingConference] = useState<{
    record: (typeof unmatchedBank)[number];
    title: (typeof titles)[number];
  } | null>(null);
  const [conferenceError, setConferenceError] = useState("");
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchResult, setBatchResult] = useState("");
  const [batchSelectedIds, setBatchSelectedIds] = useState<string[]>([]);
  const batchSelectedSet = new Set(batchSelectedIds);
  const batchScope = batchScopeRecords(filteredUnmatchedBank, batchSelectedIds);
  // Seleção real (interseção com o recorte), nunca batchScope: sem seleção
  // o lote cobre o recorte inteiro, mas selecionadas continua 0.
  const counters = batchFlowCounters({ period: bankRecords.length, pending: unmatchedBank.length, filtered: filteredUnmatchedBank.length, selectedInScope: selectedInScopeCount(filteredUnmatchedBank, batchSelectedIds), selectedTotal: batchSelectedIds.length });
  const preparer = buildBatchPreparer(batchScope, titleCandidatesByBankId);
  const preparerGroups = batchPreparerGroups(preparer);
  const executableCount = preparer.conferir.items.length + preparer.baixar.items.length + preparer.agregados.length;
  // Alçada única: lote com baixa exige Owner/Admin (mesma régua do servidor);
  // conferência/agregado sem baixa segue o papel operacional.
  const batchNeedsExecutive = preparer.baixar.items.length > 0 && !canApproveBatchSettlement(role);
  const [pendingPreparer, setPendingPreparer] = useState<BatchPreparer | null>(null);
  const [batchProcess, setBatchProcess] = useState<BatchProcessState | null>(null);
  const pauseRef = useRef<BatchPauseControl | null>(null);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState<string>("prontos");
  const activeFilterCount = [searchQuery, situationFilter !== "all", interestFilter, directionFilter !== "all",
    bankAccountKeyFilter !== "all", natureFilter !== "all", dateFromFilter, dateToFilter,
    amountMinFilter, amountMaxFilter, selectedBankAccountFilter].filter(Boolean).length;
  const [manualTitleQuery, setManualTitleQuery] = useState("");
  const [ddaBusyKey, setDdaBusyKey] = useState<string | null>(null);
  const [ddaError, setDdaError] = useState("");
  const [showManualTitleSearch, setShowManualTitleSearch] = useState(false);
  const PAGE_SIZE = 100;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  useEffect(() => { setVisibleCount(PAGE_SIZE); }, [searchQuery, directionFilter, sortBy, selectedBankAccountFilter, natureFilter, bankAccountKeyFilter, dateFromFilter, dateToFilter, situationFilter, interestFilter, amountMinFilter, amountMaxFilter]);
  const selectedRecordRef = useRef<HTMLDivElement>(null);

  // Auto-scroll para o extrato selecionado
  useEffect(() => {
    if (selectedBankId && selectedRecordRef.current) {
      selectedRecordRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [selectedBankId]);

  const suggestedBankIds = [...new Set([...titleCandidatesByBankId.keys(), ...suggestionsByBankId.keys()])];
  const batchProgress = batchQueueProgress(
    batchQueue,
    unmatchedBank.map((record) => record.id),
    suggestedBankIds
  );
  const totalItems = batchQueue.length > 0 ? batchProgress.pendingCount : unmatchedBank.length;
  const withSuggestions = batchQueue.length > 0 ? batchProgress.suggestedCount : suggestedBankIds.length;
  // Fonte única da lista: disposição exata de cada linha filtrada (mesma
  // régua do lote: confiança, duplicado e agregado fora). Título, dica e
  // selo da linha leem daqui — contagem do título = linhas seladas.
  const exactDispositions = exactReadyDispositions(filteredUnmatchedBank, titleCandidatesByBankId);
  const exactCounts = exactReadyCounts(exactDispositions);
  const exactConferenceCount = exactCounts.conferir;
  const exactReadyCount = exactCounts.total;
  const progress = totalItems > 0 ? Math.round((withSuggestions / totalItems) * 100) : 0;
  // Chips de situação com contagem real, mesma régua do filtro.
  const situationCounts = { all: unmatchedBank.length, exact: 0, partial: 0, none: 0 };
  let interestCount = 0;
  let interestTotal = 0;
  for (const record of unmatchedBank) {
    situationCounts[classifyMatchSituation(record, titleCandidatesByBankId.get(record.id))] += 1;
    const found = (titleCandidatesByBankId.get(record.id) ?? [])
      .map((c) => candidateInterest({
        bankAmount: record.amount,
        principal: c.title.status === "baixado" ? c.title.amount : titleComparisonAmount(c.title),
        settled: c.title.status === "baixado",
        dueDate: c.title.dueDate, recordDate: record.date,
        interest: c.title.interest, fine: c.title.fine, discount: c.title.discount,
      }))
      .find((v) => v !== null);
    if (found) { interestCount += 1; interestTotal += found.interest; }
  }
  const advancedActiveCount = [directionFilter !== "all", natureFilter !== "all",
    dateFromFilter, dateToFilter, amountMinFilter, amountMaxFilter].filter(Boolean).length;
  const currentStep = batchResult ? 6 : executableCount ? 3 : 1;
  const journeySteps: { label: string; state: string; icon: IconName }[] = [
    // Títulos e lançamentos ERP são universos distintos: rótulos
    // separados, nunca soma rotulada "títulos" (8.705 × 6.705, lote 4).
    { label: "Entradas", state: `${counters.period} mov. · ${titles.length} títulos · ${omieRecords.length} lançamentos ERP`, icon: "import" },
    { label: "Filtro", state: `${counters.filtered} de ${counters.pending}`, icon: "search" },
    { label: "Seleção", state: batchSelectedIds.length ? `${counters.selectedInScope} no recorte` : "opcional", icon: "check" },
    { label: "Preparador", state: `${executableCount} executáveis`, icon: "matching" },
    { label: "Confirmação", state: batchResult ? "registrada" : "aguardando você", icon: "approval" },
    { label: "Baixas / planilha", state: "modelo da empresa", icon: "document" },
    { label: "Fechamento", state: "resumo do ciclo", icon: "analytics" }
  ];
  const activeChips: { key: string; label: string; clear: () => void }[] = [
    ...(searchQuery ? [{ key: "search", label: `“${searchQuery}”`, clear: () => setSearchQuery("") }] : []),
    ...(bankAccountKeyFilter !== "all" ? [{ key: "bank", label: bankAccountOptions.find((o) => o.key === bankAccountKeyFilter)?.label ?? "Conta", clear: () => setBankAccountKeyFilter("all") }] : []),
    ...(directionFilter !== "all" ? [{ key: "direction", label: directionFilter === "entrada" ? "Só entradas" : "Só saídas", clear: () => setDirectionFilter("all") }] : []),
    ...(natureFilter !== "all" ? [{ key: "nature", label: NATURE_LABELS[natureFilter] ?? natureFilter, clear: () => setNatureFilter("all") }] : []),
    ...(dateFromFilter ? [{ key: "from", label: `desde ${formatDatePtBr(dateFromFilter)}`, clear: () => setDateFromFilter("") }] : []),
    ...(dateToFilter ? [{ key: "to", label: `até ${formatDatePtBr(dateToFilter)}`, clear: () => setDateToFilter("") }] : []),
    ...(amountMinFilter ? [{ key: "min", label: `≥ R$ ${amountMinFilter}`, clear: () => setAmountMinFilter("") }] : []),
    ...(amountMaxFilter ? [{ key: "max", label: `≤ R$ ${amountMaxFilter}`, clear: () => setAmountMaxFilter("") }] : []),
    ...(interestFilter ? [{ key: "interest", label: "Com juros", clear: () => setInterestFilter(false) }] : [])
  ];

  return (
    <section className="panel">
      {/* Jornada como trilha: onde estou, estado de cada etapa, próximo passo */}
      <nav className="desk-journey" aria-label="Fluxo completo da conciliação">
        <ol className="desk-journey-trail">
          {journeySteps.map((step, i) => (
            <li key={step.label} className={`desk-journey-step${i < currentStep ? " is-done" : i === currentStep ? " is-current" : ""}`}
              aria-current={i === currentStep ? "step" : undefined}>
              <span className="desk-journey-node" aria-hidden="true">
                <Icon name={i < currentStep ? "check" : step.icon} size={15} />
              </span>
              <span className="desk-journey-text">
                <strong>{step.label}</strong>
                <small>{step.state}</small>
              </span>
            </li>
          ))}
        </ol>
        <div className="desk-journey-next">
          <span role="status">
            <strong>Próximo passo:</strong> {batchResult ? "conferir Baixas, gerar a planilha no modelo da empresa e fechar o ciclo." : executableCount ? "preparar o lote e confirmar na prévia." : "filtrar ou selecionar movimentações com match pronto."}
          </span>
          <span className="desk-journey-progress" role="status" aria-label={`${totalItems} movimentos pendentes, ${withSuggestions} com sugestão (${progress}%)`}>
            <strong>{withSuggestions}</strong>/{totalItems} com sugestão
            <span className="desk-journey-bar" aria-hidden="true"><span style={{ width: `${progress}%` }} /></span>
          </span>
          {batchQueue.length > 0 && (
            <button type="button" className="text-button" onClick={() => setExpandedBankId(expandedBankId === "batch" ? null : "batch")}>
              {expandedBankId === "batch" ? "Ocultar fila" : `Fila (${batchQueue.length})`}
            </button>
          )}
          {batchResult && <button type="button" className="secondary-button desk-journey-close" onClick={() => setSelectedTab("summary")}>Ver fechamento</button>}
        </div>
        {exactReadyCount > 0 ? (
          <p className="desk-journey-hint">
            <Icon name="zap" size={14} /> {exactReadyCount} exato(s) pronto(s): <strong>Confirmar conferência</strong> ({exactConferenceCount} já liquidado(s)) ou <strong>Baixar agora</strong> na linha.
          </p>
        ) : (
          <p className="desk-journey-hint">
            <Icon name="info" size={14} /> Nenhum item exato pronto para baixar agora — toque numa linha para revisar candidatos.
          </p>
        )}
      </nav>

      {/* Batch Queue Colapsável */}
      {batchQueue.length > 0 && expandedBankId === "batch" && (
        <div className="panel" style={{ marginBottom: 16, padding: 12, border: "1px solid var(--border)", background: "var(--surface)" }}>
          <div style={{ fontSize: "12px", color: "var(--muted)", marginBottom: 8 }}>
            Fila do Centro de Operações - prossiga sequencialmente
          </div>
          <div style={{ display: "grid", gap: 4 }}>
            {batchQueue.map((id, index) => {
              const record = bankRecords.find((item) => item.id === id);
              if (!record) return null;
              const active = selectedBankId === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setSelectedBankId(id);
                    setSelectedOmieId(null);
                    setManualJustification("");
                    setExpandedBankId(null);
                  }}
                  style={{
                    display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8,
                    padding: "6px 8px", textAlign: "left", border: active ? "1px solid var(--accent-action)" : "1px solid var(--border)",
                    borderRadius: 4, background: active ? "var(--accent-soft)" : "transparent", cursor: "pointer"
                  }}
                >
                  <span style={{ fontSize: "12px" }}>
                    <span style={{ color: "var(--muted)", marginRight: 4 }}>{index + 1}.</span>
                    {record.description}
                  </span>
                  <strong style={{ fontSize: "12px" }}>{formatCurrency(record.amount)}</strong>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Filtro primeiro: monta o recorte; o lote nasce dele, logo abaixo. */}
      <div className="desk-filters" aria-label="Filtros da mesa de conciliação">
        <div className="desk-filters-head">
          <span className="desk-filters-title"><Icon name="search" size={16} /> Recorte</span>
          <span className="desk-filters-count" role="status">
            <strong>{filteredUnmatchedBank.length}</strong> de {unmatchedBank.length} pendentes
            {activeFilterCount > 0 ? <> · <strong>{activeFilterCount}</strong> filtro(s)</> : null}
          </span>
          <button type="button" className="text-button desk-filters-clear" onClick={clearDeskFilters} disabled={activeFilterCount === 0}>
            <Icon name="x" size={15} /> Limpar{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
          </button>
        </div>
        <label className={`desk-search${searchQuery ? " is-active" : ""}`}>
          <Icon name="search" size={18} />
          <span className="sr-only">Buscar pendentes</span>
          <input type="search" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Contraparte, documento, descrição ou valor" />
          {searchQuery && (
            <button type="button" aria-label="Limpar busca" onClick={() => setSearchQuery("")}>
              <Icon name="x" size={16} />
            </button>
          )}
        </label>
        <div className="desk-chips" role="group" aria-label="Situação do match">
          {SITUATION_CHIPS.map((chip) => (
            <button key={chip.id} type="button" aria-pressed={situationFilter === chip.id}
              className={`desk-chip is-${chip.id}${situationFilter === chip.id ? " is-selected" : ""}`}
              onClick={() => setSituationFilter(chip.id)}>
              <Icon name={chip.icon} size={15} /> {chip.label}
              <strong>{situationCounts[chip.id]}</strong>
            </button>
          ))}
          <button type="button" aria-pressed={interestFilter}
            className={`desk-chip${interestFilter ? " is-selected" : ""}`}
            onClick={() => setInterestFilter(!interestFilter)}
            title="Boletos pagos com juros: juros da Omie (liquidado) ou presumido (aberto pago atrasado)">
            Com juros <strong>{interestCount}</strong>
            {interestTotal > 0 ? <span>· {formatCurrency(interestTotal)} de juros</span> : null}
          </button>
          <label className={`desk-chip-select${bankAccountKeyFilter !== "all" ? " is-active" : ""}`}>
            <span className="sr-only">Banco / conta</span>
            <select value={bankAccountKeyFilter} onChange={(e) => setBankAccountKeyFilter(e.target.value)} aria-label="Banco / conta">
              <option value="all">Banco / conta · todos</option>
              {bankAccountOptions.map((option) => <option key={option.key} value={option.key}>{option.label} ({option.count})</option>)}
            </select>
          </label>
          <button type="button" className="desk-chip desk-chip-more" aria-expanded={showMoreFilters}
            onClick={() => setShowMoreFilters((v) => !v)}>
            Mais filtros{advancedActiveCount > 0 ? <strong>{advancedActiveCount}</strong> : null}
            <Icon name="chevron-down" size={15} className={showMoreFilters ? "desk-filters-chevron is-open" : "desk-filters-chevron"} />
          </button>
        </div>
        <div className={`desk-filters-more${showMoreFilters ? " is-open" : ""}`}>
          <div className="desk-filters-grid">
            <div className="desk-field">
              <span>Direção</span>
              <div className="desk-chips desk-chips-small" role="group" aria-label="Direção">
                {([["all", "Entradas e saídas"], ["entrada", "Entradas"], ["saída", "Saídas"]] as const).map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={directionFilter === id}
                    className={`desk-chip${directionFilter === id ? " is-selected" : ""}`}
                    onClick={() => setDirectionFilter(id)}>{label}</button>
                ))}
              </div>
            </div>
            <label className={`desk-field${natureFilter !== "all" ? " is-active" : ""}`}>
              <span>Natureza</span>
              <select value={natureFilter} onChange={(e) => setNatureFilter(e.target.value as typeof natureFilter)}>
                <option value="all">Todas</option>
                {Object.entries(NATURE_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <label className="desk-field">
              <span>Ordenar por</span>
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
                <option value="suggestions">Sugestões primeiro</option>
                <option value="amount_desc">Maior valor</option>
                <option value="date_asc">Mais antigo</option>
              </select>
            </label>
          </div>
          <div className="desk-filters-grid">
            <label className={`desk-field${dateFromFilter ? " is-active" : ""}`}>
              <span>Data inicial</span>
              <input type="date" value={dateFromFilter} onChange={(e) => setDateFromFilter(e.target.value)} />
            </label>
            <label className={`desk-field${dateToFilter ? " is-active" : ""}`}>
              <span>Data final</span>
              <input type="date" value={dateToFilter} onChange={(e) => setDateToFilter(e.target.value)} />
            </label>
            <label className={`desk-field${amountMinFilter ? " is-active" : ""}`}>
              <span>Valor mínimo (R$)</span>
              <input inputMode="decimal" value={amountMinFilter} onChange={(e) => setAmountMinFilter(e.target.value)} placeholder="0,00" />
            </label>
            <label className={`desk-field${amountMaxFilter ? " is-active" : ""}`}>
              <span>Valor máximo (R$)</span>
              <input inputMode="decimal" value={amountMaxFilter} onChange={(e) => setAmountMaxFilter(e.target.value)} placeholder="Sem teto" />
            </label>
          </div>
        </div>
        <div className="desk-filters-actions">
          <span role="status">
            {activeFilterCount > 0 ? "Recorte ativo: o lote abaixo já reflete este filtro." : "Sem filtro: o lote abaixo cobre todos os pendentes."}
          </span>
          {activeChips.length > 0 && (
            <span className="desk-active-chips">
              {activeChips.map((chip) => (
                <button key={chip.key} type="button" className="desk-active-chip" onClick={chip.clear}
                  aria-label={`Remover filtro ${chip.label}`}>
                  {chip.label} <Icon name="x" size={13} />
                </button>
              ))}
            </span>
          )}
        </div>
      </div>

      {/* Lote logo abaixo do filtro: ordem de processo filtrar → preparar
          lote → lista. Barra fixa ao rolar a lista, sem cobrir o filtro. */}
      <div className="desk-batch" aria-label="Conciliação em lote por tipo de match">
        <div className="desk-batch-head">
          <strong>Lote do recorte</strong>
          <span role="status">
            Período <strong>{counters.period}</strong> · Pendentes <strong>{counters.pending}</strong> · Filtradas <strong>{counters.filtered}</strong> · Selecionadas <strong>{counters.selectedTotal}</strong>
            {batchSelectedIds.length > 0 ? <> · lote em <strong>{counters.scope}</strong> selecionada(s) dentro do recorte</> : <> · lote no recorte filtrado</>}
          </span>
        </div>
        <div className="bulk-selection-bar">
          <span aria-live="polite">{selectionScopeText(counters)}</span>
          <div className="bulk-selection-actions">
            <button type="button" className="secondary-button" disabled={!filteredUnmatchedBank.length}
              onClick={() => setBatchSelectedIds((cur) => selectAllFiltered(cur, filteredUnmatchedBank.map((r) => r.id)))}>
              Selecionar visíveis ({filteredUnmatchedBank.length})
            </button>
            <button type="button" className="text-button" disabled={!batchSelectedIds.length} onClick={() => setBatchSelectedIds([])}>Limpar seleção</button>
          </div>
        </div>
        <div className="desk-batch-actions" role="group" aria-label="Grupos do lote">
          {preparerGroups.map((group) => {
            const selected = selectedGroup === group.id;
            return (
              <button key={group.id} type="button" aria-pressed={selected}
                className={`desk-batch-group is-${group.id}${selected ? " is-selected" : ""}${group.count === 0 ? " is-empty" : ""}`}
                aria-label={`${group.label}: ${group.count} item(ns), ${formatCurrency(group.total)}`}
                onClick={() => setSelectedGroup(group.id)}>
                <span className="desk-batch-group-icon" aria-hidden="true">
                  <Icon name={GROUP_ICONS[group.id] ?? "check"} size={18} />
                </span>
                <span className="desk-batch-group-main">
                  <span className="desk-batch-group-label">{group.label}</span>
                  <small>{GROUP_HINTS[group.id] ?? group.reason}</small>
                </span>
                <span className="desk-batch-group-numbers">
                  <strong>{group.count}</strong>
                  <small>{formatCurrency(group.total)}</small>
                </span>
                {selected && <span className="desk-batch-group-check" aria-hidden="true"><Icon name="check" size={12} /></span>}
              </button>
            );
          })}
          <button type="button" className="primary-button desk-batch-button"
            disabled={!executableCount || batchNeedsExecutive}
            onClick={() => { setBatchResult(""); setBatchProcess(initialBatchProcess(preparer)); setPendingPreparer(preparer); }}>
            <span className="desk-batch-button-icon" aria-hidden="true"><Icon name="matching" size={20} /></span>
            <span className="desk-batch-button-text">
              <strong>Preparar lote ({executableCount})</strong>
              <small>{batchNeedsExecutive ? "Baixa em lote exige Owner ou Admin" : "Prévia por grupo antes de confirmar"}</small>
            </span>
            <Icon name="arrow-right" size={18} className="desk-batch-button-arrow" />
          </button>
        </div>
        {batchResult && <span role="status" className="desk-batch-result">{batchResult}</span>}
      </div>

      <p className="tx-origin-legend" aria-label="Origem de cada lado da conciliação">
        <span className="tx-bank">Banco</span> = movimento do extrato importado · <span className="tx-omie">Omie</span> = título do registro local sincronizado. Conciliar é ligar os dois lados.
      </p>
      <h3 style={{ margin: "4px 0 8px", fontSize: 14 }}>{exactReadyCount > 0 ? `Exatos primeiro (${exactReadyCount}: ${exactConferenceCount} para conferir, ${exactReadyCount - exactConferenceCount} para baixar)` : "Pendentes para revisar"}</h3>
      {/* Lista Compacta de Matches */}
      <div style={{ display: "grid", gap: 8 }}>
        {filteredUnmatchedBank.length === 0 ? (
          <div style={{ padding: 24, textAlign: "center", color: "var(--muted)", fontSize: "12px" }}>
            Nenhum registro corresponde aos filtros.
          </div>
        ) : (
          readyFirst(filteredUnmatchedBank, new Set([...titleCandidatesByBankId.keys()])).slice(0, visibleCount).map((record) => {
            const candidates = suggestionsByBankId.get(record.id) ?? [];
            const titleCandidates = titleCandidatesByBankId?.get(record.id) ?? [];
            const hasMatch = candidates.length > 0 || titleCandidates.length > 0;
            const quickTitle = titleCandidates.length === 1 ? titleCandidates[0] : null;
            const quickIsExact = Boolean(quickTitle && isExactMatch(record.amount, titleComparisonAmount(quickTitle.title)));
            const canQuickSettle = Boolean(
              quickTitle &&
              onConfirmSingleTitleSettlement &&
              canConfirmBankLinkedSettlement(role) &&
              // Parcial/divergente não fura a alçada executiva pela linha.
              (quickIsExact || canApproveDiscrepantMatch(role)) &&
              canUseTransactionalBankAllocation(quickTitle.title, record)
            );
            const isSelected = selectedBankId === record.id;
            const isExpanded = expandedBankId === record.id;

            return (
              <Fragment key={record.id}>
                <div
                  ref={isSelected ? selectedRecordRef : undefined}
                  onClick={() => {
                    setSelectedBankId(isSelected ? null : record.id);
                    setSelectedOmieId(null);
                    setExpandedBankId(isSelected ? null : record.id);
                  }}
                  style={{
                    padding: "10px 12px", border: isSelected ? "2px solid var(--accent-action)" : canQuickSettle && quickTitle && isExactMatch(record.amount, titleComparisonAmount(quickTitle.title)) ? "1px solid var(--success)" : "1px solid var(--border)",
                    borderRadius: 8, background: isSelected ? "var(--accent-soft)" : "var(--surface)", cursor: "pointer",
                    transition: "all 0.16s ease"
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4, flexWrap: "wrap" }}>
                        <input type="checkbox" aria-label={`Selecionar ${record.description} para o lote`}
                          checked={batchSelectedSet.has(record.id)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setBatchSelectedIds((cur) => toggleBatchSelection(cur, record.id, e.target.checked))}
                          style={{ width: 20, height: 20, flexShrink: 0 }} />
                        <span style={{ fontSize: "13px", fontWeight: 600 }}>{formatDatePtBr(record.date)}</span>
                        <span className="tx-bank" title="Origem: extrato bancário">{record.bankName || record.source}</span>
                        {hasMatch && (
                          <span className={quickTitle && !exactDispositions.has(record.id) ? "badge badge-yellow" : "badge badge-green"} style={{ fontSize: "12.5px", padding: "2px 6px" }}>
                            {quickTitle ? <>{exactDispositions.get(record.id) === "conferir" ? "Exato · conferir" : exactDispositions.get(record.id) === "baixar" ? "Pronto · baixar" : isExactMatch(record.amount, titleComparisonAmount(quickTitle.title)) ? "Exato · revisar" : "Parcial · conferir"} · <span className="tx-omie" title="Origem: título Omie">{quickTitle.title.customerName}</span></> : candidates.length > 0 ? `${candidates.length} matches` : `${titleCandidates.length} títulos`}
                          </span>
                        )}
                      </div>
                      <div className="tx-bank-desc" title="Transação do extrato bancário">{record.description}</div>
                      {quickTitle ? (
                        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 6, fontSize: "12.5px" }} aria-label="Transação e título associado">
                          <span className="tx-bank">Banco · {formatCurrency(record.amount)} · {formatDatePtBr(record.date)}</span>
                          <span aria-hidden="true">↔</span>
                          <span>Omie · <span className="tx-omie">{quickTitle.title.customerName}</span> · {formatCurrency(titleComparisonAmount(quickTitle.title))} · venc. {formatDatePtBr(quickTitle.title.dueDate)}</span>
                          {isExactMatch(record.amount, titleComparisonAmount(quickTitle.title)) ? <span className="badge badge-green">match exato</span> : <span className="badge badge-yellow">parcial · requer conferência</span>}
                          <span style={{ width: "100%", color: "var(--muted)" }}>{matchMemory(record, quickTitle.title)}</span>
                        </div>
                      ) : hasMatch ? (
                        <div style={{ marginTop: 6, fontSize: "12.5px", color: "var(--muted)" }}>Toque para revisar {titleCandidates.length + candidates.length} candidato(s) associados</div>
                      ) : (
                        <div style={{ marginTop: 6, fontSize: "12.5px", color: "var(--muted)" }}>
                          {isDdaAggregateMovement(record.description, record.direction)
                            ? "Boleto DDA agregado — sem título único associado. "
                            : "Sem título associado — revisão humana. "}
                          <button
                            type="button"
                            className="text-button"
                            onClick={(e) => { e.stopPropagation(); setSelectedBankId(record.id); setExpandedBankId(record.id); setManualTitleQuery(""); }}
                          >
                            {isDdaAggregateMovement(record.description, record.direction) ? "Ver conjuntos candidatos" : "Indicar título manualmente"}
                          </button>
                        </div>
                      )}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <strong style={{ fontSize: "14px", fontWeight: 700 }}>{formatCurrency(record.amount)}</strong>
                      {canQuickSettle && quickTitle && (
                        <button
                          type="button"
                          className="primary-button"
                          style={{ fontSize: "12px", padding: "6px 12px" }}
                          disabled={settlingTitleId === quickTitle.title.id}
                          onClick={async (e) => {
                            e.stopPropagation();
                            if (settlingTitleId) return;
                            setSettlingTitleId(quickTitle.title.id);
                            try {
                              await onConfirmSingleTitleSettlement!(quickTitle.title.id, record.id);
                            } finally {
                              setSettlingTitleId(null);
                            }
                          }}
                        >
                          {settlingTitleId === quickTitle.title.id ? "Baixando..." : isExactMatch(record.amount, titleComparisonAmount(quickTitle.title)) ? "✓ Baixar agora" : "Baixar parcial · conferir"}
                        </button>
                      )}
                      {!canQuickSettle && quickTitle && quickTitle.title.status === "baixado" && isExactMatch(record.amount, titleComparisonAmount(quickTitle.title)) && (
                        <button
                          type="button"
                          className="primary-button"
                          style={{ fontSize: "12px", padding: "6px 12px", minHeight: 44 }}
                          disabled={settlingTitleId === quickTitle.title.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (settlingTitleId) return;
                            setConferenceError("");
                            setPendingConference({ record, title: quickTitle.title });
                          }}
                        >
                          {settlingTitleId === quickTitle.title.id ? "Confirmando..." : "✓ Confirmar conferência"}
                        </button>
                      )}
                      <span style={{ fontSize: "16px", color: "var(--muted)" }}>{isExpanded ? "▼" : "▶"}</span>
                    </div>
                  </div>
                </div>

                {/* Sugestões Expandidas */}
                {isExpanded && (
                  <div style={{ marginTop: 8, padding: 12, background: "var(--surface-muted, rgba(0,0,0,.04))", borderRadius: 6, border: "1px solid var(--border)" }}>
                    {!(quickTitle && quickIsExact) && (
                      <div role="note" aria-label="Próximo passo da revisão humana" style={{ marginBottom: 12, fontSize: "12.5px", display: "grid", gap: 4 }}>
                        <strong>Revisão humana — próximo passo</strong>
                        <span>
                          {isDdaAggregateMovement(record.description, record.direction) && titleCandidates.length === 0
                            ? "Boleto DDA é um lançamento agregado: vários boletos num débito só. O caminho é o conjunto de títulos Omie que fecha o valor — montado abaixo —, não indicar um título manualmente."
                            : titleCandidates.length === 0
                            ? "Nenhum título Omie casou com esta transação do banco. Indique o título manualmente abaixo ou melhore a descrição na fonte Omie (contraparte, documento e observação do título) e sincronize de novo — nada é escrito no Omie automaticamente."
                            : titleCandidates.length > 1
                              ? "Mais de um título Omie pode ser o par desta transação. Escolha o vínculo correto abaixo; se nenhum for, melhore a descrição na fonte Omie e sincronize de novo — sem escrita automática no Omie."
                              : "O título Omie existe, mas valor ou contraparte divergem da transação do banco. Confira a diferença: baixe parcial só se for pagamento parcial/agrupado; senão, corrija a descrição/valor na fonte Omie e sincronize — sem escrita automática no Omie."}
                        </span>
                      </div>
                    )}
                    {/* Títulos */}
                    {titleCandidates.length > 0 && (
                      <div style={{ marginBottom: candidates.length > 0 ? 12 : 0 }}>
                        <div style={{ fontSize: "12.5px", fontWeight: 700, color: "var(--muted)", marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.5px" }}>
                          {titleCandidates.length === 1 ? "Título Relacionado" : `Títulos Relacionados (${titleCandidates.length})`}
                        </div>
                        {titleCandidates.map((cand) => {
                          const isPayable = cand.title.category === "payable";
                          const candIsExact = isExactMatch(record.amount, titleComparisonAmount(cand.title));
                          const canSettle = canConfirmBankLinkedSettlement(role) && (candIsExact || canApproveDiscrepantMatch(role)) && canUseTransactionalBankAllocation(cand.title, record);
                          const duplicateOfRowAction = Boolean(canQuickSettle && quickTitle && quickTitle.title.id === cand.title.id);
                          const isBestMatch = titleCandidates.length === 1 || titleCandidates.indexOf(cand) === 0;
                          return (
                            <div
                              key={cand.title.id}
                              style={{
                                display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12,
                                padding: "8px", marginBottom: 4, background: isBestMatch ? "var(--accent-soft)" : "var(--surface)",
                                borderRadius: 4, border: isBestMatch ? "2px solid var(--accent-action)" : "1px solid var(--line)"
                              }}
                            >
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                  <span className={`badge ${isPayable ? "badge-red" : "badge-green"}`} style={{ fontSize: "12.5px" }}>
                                    {isPayable ? "Pagar" : "Receber"}
                                  </span>
                                  <span style={{ fontSize: "12px", fontWeight: 600 }}>{formatCurrency(titleComparisonAmount(cand.title))}</span>
                                  <span style={{ fontSize: "12.5px", color: "var(--muted)" }}>Venc: {formatDatePtBr(cand.title.dueDate)}</span>
                                  {cand.amountDifference !== 0 && (
                                    <span className="badge badge-amber" style={{ fontSize: "12.5px" }}>
                                      dif. {formatCurrency(cand.amountDifference)}
                                    </span>
                                  )}
                                </div>
                                <div style={{ fontSize: "12.5px", color: "var(--muted)", marginTop: 2 }}>
                                  <span className="tx-omie" title="Origem: título Omie">{cand.title.customerName}</span> · {cand.title.documentNumber || "S/N"}
                                </div>
                                {(() => {
                                  const explanation = explainInterest({
                                    bankAmount: record.amount,
                                    principal: cand.title.status === "baixado" ? cand.title.amount : titleComparisonAmount(cand.title),
                                    settled: cand.title.status === "baixado",
                                    dueDate: cand.title.dueDate, recordDate: record.date,
                                    interest: cand.title.interest, fine: cand.title.fine, discount: cand.title.discount,
                                  });
                                  if (explanation.kind === "omie") return (
                                    <div style={{ fontSize: "12.5px", marginTop: 4 }}>
                                      <span className="tx-omie">OMIE</span> {compositionLabel({ principal: cand.title.amount, interest: explanation.interest, fine: explanation.fine, discount: explanation.discount, source: "omie" })} — exato com juros, conferir sem nova baixa.
                                    </div>
                                  );
                                  if (explanation.kind === "presumed" && cand.amountDifference !== 0) return (
                                    <div style={{ fontSize: "12.5px", marginTop: 4 }}>
                                      <span className="tx-omie">OMIE</span> {compositionLabel({ principal: titleComparisonAmount(cand.title), interest: explanation.interest, source: "presumed" })} — confirme a composição na baixa; o retorno leva o juros na coluna própria.
                                    </div>
                                  );
                                  return cand.amountDifference !== 0
                                    ? <div style={{ fontSize: "12.5px", marginTop: 4 }}>Valor divergente sem explicação de juros: confira se é pagamento parcial/agrupado. Você pode baixar parcial (saldo permanece) ou não baixar e deixar pendente para revisão.</div>
                                    : null;
                                })()}
                                <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: 4 }} aria-label="Evidências do match">
                                  Evidências: {(cand.evidence ?? cand.notes ?? [cand.confidence === "exato" ? "Correspondência exata" : "Correspondência aproximada"]).join(" · ")}
                                </div>
                              </div>
                              {onConfirmSingleTitleSettlement && !duplicateOfRowAction && (
                                <span style={{ display: "grid", gap: 4, justifyItems: "end" }}>
                                <button
                                  type="button"
                                  className="primary-button"
                                  style={{ fontSize: "12.5px", padding: "4px 8px", opacity: canSettle ? 1 : 0.55 }}
                                  disabled={!canSettle || settlingTitleId === cand.title.id}
                                  title={!canConfirmBankLinkedSettlement(role)
                                    ? "Ação permitida para Owner, Admin ou Operador."
                                    : !candIsExact && !canApproveDiscrepantMatch(role)
                                      ? "Baixa parcial/divergente exige Owner ou Admin."
                                      : !canUseTransactionalBankAllocation(cand.title, record)
                                      ? "O movimento não pode ser alocado ao saldo atual deste título."
                                      : "Confirmar a baixa vinculada a este movimento bancário."}
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    if (settlingTitleId) return;
                                    setSettlingTitleId(cand.title.id);
                                    try {
                                      await onConfirmSingleTitleSettlement(cand.title.id, record.id);
                                      // Feedback visual de sucesso
                                      setTimeout(() => {
                                        setSettlingTitleId(null);
                                      }, 1000);
                                    } catch (error) {
                                      setSettlingTitleId(null);
                                      console.error("Erro ao baixar título:", error);
                                    }
                                  }}
                                >
                                  {settlingTitleId === cand.title.id ? "Baixando..." : "✓ Baixar"}
                                </button>
                                {!canSettle && (
                                  <span style={{ fontSize: "12.5px", color: "var(--muted)", maxWidth: 220, textAlign: "right" }}>
                                    {!canConfirmBankLinkedSettlement(role)
                                      ? "Baixa permitida para Owner, Admin ou Operador."
                                      : !candIsExact && !canApproveDiscrepantMatch(role)
                                        ? "Baixa parcial/divergente exige Owner ou Admin."
                                        : "O valor deste movimento não cabe no saldo atual do título."}
                                  </span>
                                )}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Lançamentos Omie */}
                    {candidates.length > 0 && (
                      <div>
                        <div style={{ fontSize: "12.5px", fontWeight: 700, color: "var(--muted)", marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.5px" }}>
                          Lançamentos Conta-Corrente ({candidates.length})
                        </div>
                        {candidates.map((candidate) => {
                          const isSelected = selectedOmieId === candidate.omieRecord.id;
                          return (
                            <div
                              key={candidate.omieRecord.id}
                              onClick={() => setSelectedOmieId(isSelected ? null : candidate.omieRecord.id)}
                              style={{
                                display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12,
                                padding: "8px", marginBottom: 4, background: isSelected ? "var(--accent-soft)" : "var(--surface)",
                                borderRadius: 4, border: isSelected ? "1px solid var(--accent-action)" : "1px solid var(--line)", cursor: "pointer"
                              }}
                            >
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                  <span style={{ fontSize: "12px", fontWeight: 600 }}>{formatCurrency(candidate.omieRecord.amount)}</span>
                                  <span style={{ fontSize: "12.5px", color: "var(--muted)" }}>{formatDatePtBr(candidate.omieRecord.date)}</span>
                                  {candidate.amountDifference !== 0 && (
                                    <span className="badge badge-blue" style={{ fontSize: "12.5px" }}>
                                      dif. {formatCurrency(candidate.amountDifference)}
                                    </span>
                                  )}
                                  <span className="badge badge-green" style={{ fontSize: "12.5px" }}>
                                    {candidate.score} pts
                                  </span>
                                </div>
                                <div style={{ fontSize: "12.5px", color: "var(--muted)", marginTop: 2 }}>
                                  {candidate.omieRecord.description}
                                  {candidate.omieRecord.documentNumber && (
                                    <span style={{ color: "var(--muted)" }}> · doc {candidate.omieRecord.documentNumber}</span>
                                  )}
                                </div>
                              </div>
                              <input
                                type="radio"
                                name="omieSelection"
                                checked={isSelected}
                                onChange={() => setSelectedOmieId(candidate.omieRecord.id)}
                                style={{ cursor: "pointer" }}
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Sem sugestões */}
                    {candidates.length === 0 && titleCandidates.length === 0 && (
                      <div style={{ display: "grid", gap: 8 }}>
                        {isDdaAggregateMovement(record.description, record.direction) && (() => {
                          const result = findDdaCandidateSets(record, titles);
                          return (
                            <div style={{ display: "grid", gap: 8 }} aria-label="Conjuntos candidatos DDA">
                              <strong style={{ fontSize: "13px" }}>Conjuntos candidatos que fecham {formatCurrency(record.amount)}</strong>
                              {result.sets.length === 0 ? (
                                <p role="status" style={{ margin: 0, fontSize: "13px" }}>
                                  Nenhum conjunto de títulos Omie fecha este valor ao centavo na janela de 14 dias
                                  {result.truncated ? " dentro dos tetos de busca" : ""} ({result.poolSize} título(s) avaliado(s)).
                                  Este item fica na <strong>trilha de agregado DDA</strong>: peça o detalhamento do banco
                                  (arquivo DDA/CNAB, boleto a boleto) para casar automaticamente — não force um título único.
                                </p>
                              ) : result.sets.map((set, setIndex) => {
                                const busyKey = `${record.id}:${setIndex}`;
                                return (
                                  <div key={busyKey} style={{ display: "grid", gap: 6, padding: 10, background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8 }}>
                                    <span style={{ fontSize: "13px" }}>
                                      <strong>Conjunto {setIndex + 1}</strong> · {set.titles.length} título(s) · soma {formatCurrency(set.totalMinor / 100)} · diferença {formatCurrency(set.differenceMinor / 100)}
                                    </span>
                                    {set.titles.map((title) => (
                                      <span key={title.id} style={{ fontSize: "13px" }}>
                                        Omie · <span className="tx-omie" title="Origem: título Omie">{title.customerName}</span>
                                        {" "}· {formatCurrency(titleComparisonAmount(title))} · venc. {formatDatePtBr(title.dueDate)}
                                        {" "}· {title.documentNumber || "sem documento"} · {title.status === "baixado" ? "já liquidado" : "aberto"}
                                      </span>
                                    ))}
                                    <span style={{ fontSize: "12.5px", color: "var(--muted)" }}>{set.reason}</span>
                                    <button
                                      type="button"
                                      className="primary-button"
                                      style={{ justifySelf: "start", minHeight: 44 }}
                                      disabled={ddaBusyKey === busyKey}
                                      onClick={async (e) => {
                                        e.stopPropagation();
                                        if (ddaBusyKey) return;
                                        setDdaBusyKey(busyKey);
                                        setDdaError("");
                                        try { await handleConfirmDdaCandidateSet(record.id, set); }
                                        catch (error) { setDdaError(error instanceof Error ? error.message : "Não foi possível confirmar o conjunto DDA."); }
                                        finally { setDdaBusyKey(null); }
                                      }}
                                    >
                                      {ddaBusyKey === busyKey
                                        ? "Confirmando..."
                                        : set.confirmableAsConference
                                          ? "Confirmar conferência do conjunto"
                                          : `Baixar conjunto: ${set.openCount} aberto(s)${set.settledCount ? ` + conferir ${set.settledCount} liquidado(s)` : ""}`}
                                    </button>
                                  </div>
                                );
                              })}
                              {ddaError && <p role="alert" style={{ margin: 0, fontSize: "13px" }}>{ddaError}</p>}
                            </div>
                          );
                        })()}
                        {isDdaAggregateMovement(record.description, record.direction) ? (
                          <details onToggle={(e) => setShowManualTitleSearch(e.currentTarget.open)}>
                            <summary style={{ fontSize: "13px", cursor: "pointer", minHeight: 44 }}>Busca manual de título (último recurso)</summary>
                        <p style={{ margin: "8px 0 0", fontSize: "13px" }}>
                          Só se o conjunto não resolver: busque o título pelo nome, documento ou valor.
                        </p>
                          </details>
                        ) : (
                        <p style={{ margin: 0, fontSize: "13px" }}>
                          Nenhuma sugestão automática para este movimento. Busque o título pelo nome, documento ou valor e baixe vinculado a ele:
                        </p>
                        )}
                        {(!isDdaAggregateMovement(record.description, record.direction) || showManualTitleSearch) && (<>
                        <input
                          type="search"
                          value={manualTitleQuery}
                          onChange={(e) => setManualTitleQuery(e.target.value)}
                          placeholder="Nome, documento ou valor do título"
                          aria-label="Indicar título manualmente"
                          style={{ minHeight: 44, padding: "8px 12px", border: "1px solid var(--border-control)", borderRadius: 8, fontSize: 16, background: "var(--surface)", color: "var(--ink)" }}
                        />
                        {manualTitleQuery.trim() && (() => {
                          const query = manualTitleQuery.trim().toLocaleLowerCase("pt-BR");
                          const found = titles.filter((title) =>
                            title.customerName.toLocaleLowerCase("pt-BR").includes(query) ||
                            (title.customerLegalName ?? "").toLocaleLowerCase("pt-BR").includes(query) ||
                            (title.documentNumber ?? "").toLocaleLowerCase("pt-BR").includes(query) ||
                            String(title.balance ?? title.amount).includes(query.replace(",", "."))
                          ).slice(0, 8);
                          if (!found.length) return <p role="status" style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Nenhum título encontrado com esse termo. Confira o nome/documento ou sincronize os títulos em Entradas.</p>;
                          return found.map((title) => {
                            const canSettle = canConfirmBankLinkedSettlement(role) && (isExactMatch(record.amount, titleComparisonAmount(title)) || canApproveDiscrepantMatch(role)) && canUseTransactionalBankAllocation(title, record);
                            const reason = !canConfirmBankLinkedSettlement(role)
                              ? "Baixa permitida para Owner, Admin ou Operador."
                              : !isExactMatch(record.amount, titleComparisonAmount(title)) && !canApproveDiscrepantMatch(role)
                                ? "Baixa parcial/divergente exige Owner ou Admin."
                                : !canUseTransactionalBankAllocation(title, record)
                                ? "O valor deste movimento não cabe no saldo atual do título."
                                : null;
                            return (
                              <div key={title.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", padding: 8, background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8 }}>
                                <span style={{ fontSize: 13 }}>
                                  <strong>{title.customerName}</strong> · {formatCurrency(title.balance ?? title.amount)} · venc. {formatDatePtBr(title.dueDate)} · {title.documentNumber || "sem documento"}
                                  {reason && <span style={{ display: "block", color: "var(--muted)", marginTop: 2 }}>{reason}</span>}
                                </span>
                                {onConfirmSingleTitleSettlement && (
                                  <button
                                    type="button"
                                    className="primary-button"
                                    disabled={!canSettle || settlingTitleId === title.id}
                                    title={reason ?? "Confirmar a baixa vinculada a este movimento bancário."}
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      if (settlingTitleId) return;
                                      setSettlingTitleId(title.id);
                                      try { await onConfirmSingleTitleSettlement(title.id, record.id); }
                                      finally { setSettlingTitleId(null); }
                                    }}
                                  >
                                    {settlingTitleId === title.id ? "Baixando..." : "Baixar vinculado"}
                                  </button>
                                )}
                              </div>
                            );
                          });
                        })()}
                        </>)}
                      </div>
                    )}
                  </div>
                )}
              </Fragment>
            );
          })
        )}
      </div>

      {filteredUnmatchedBank.length > visibleCount && (
        <div style={{ display: "flex", justifyContent: "center", marginTop: 12 }}>
          <button type="button" className="secondary-button" onClick={() => setVisibleCount(c => c + PAGE_SIZE)}>
            Mostrar mais · {visibleCount} de {filteredUnmatchedBank.length}
          </button>
        </div>
      )}

      {/* Dock de Ação */}
      {selectedBankRecord && selectedOmieRecord && (() => {
        const amountDiff = Math.abs(selectedBankRecord.amount - selectedOmieRecord.amount);
        const isExactDiff = amountDiff <= 0.01 && selectedBankRecord.direction === selectedOmieRecord.direction;
        return (
          <div style={{ marginTop: 16, padding: 12, background: "var(--accent-soft)", borderRadius: 8, border: "1px solid var(--accent-action)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <span style={{ fontSize: "12px", fontWeight: 600 }}>
                {formatCurrency(selectedBankRecord.amount)} → {formatCurrency(selectedOmieRecord.amount)}
              </span>
              <span className={`badge ${isExactDiff ? "badge-green" : "badge-amber"}`} style={{ fontSize: "12.5px" }}>
                {isExactDiff ? "Valor exato" : "Diferença: " + formatCurrency(amountDiff)}
              </span>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <select
                value={manualJustification}
                onChange={(e) => setManualJustification(e.target.value)}
                style={{ flex: 1, padding: "6px 10px", border: "1px solid var(--border)", borderRadius: 6, fontSize: "12px" }}
              >
                <option value="">Selecione justificativa...</option>
                {QUICK_JUSTIFICATIONS.map((j) => (
                  <option key={j} value={j}>{j}</option>
                ))}
              </select>
              <button
                type="button"
                className="primary-button"
                disabled={!manualJustification || !canMatch}
                onClick={() => handleManualMatch()}
                style={{ fontSize: "12px", padding: "6px 12px" }}
              >
                ✓ Confirmar
              </button>
              {(!manualJustification || !canMatch) && (
                <span role="status" style={{ fontSize: "12.5px", color: "var(--muted)", alignSelf: "center" }}>
                  {!canMatch ? "Seu perfil não pode confirmar conciliação manual." : "Escolha uma justificativa para liberar o Confirmar."}
                </span>
              )}
              <button
                type="button"
                className="secondary-button"
                onClick={handleClearSelection}
                style={{ fontSize: "12px", padding: "6px 12px" }}
              >
                Cancelar
              </button>
            </div>
          </div>
        );
      })()}
      {unmatchedOmie.length > 0 && (
        <details style={{ marginTop: 16 }}>
          <summary className="disclosure-summary">Lançamentos Omie sem match ({unmatchedOmie.length})</summary>
          <p style={{ fontSize: 13, color: "var(--muted)" }}>
            São lançamentos da conta-corrente do Omie ainda sem movimento bancário casado. Eles aparecem como candidatos ao abrir um movimento pendente acima; aqui você confere a lista.
          </p>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, display: "grid", gap: 4 }}>
            {unmatchedOmie.slice(0, 20).map((movement) => (
              <li key={movement.id}>{formatDatePtBr(movement.date)} · {movement.description} · {formatCurrency(movement.amount)}</li>
            ))}
          </ul>
          {unmatchedOmie.length > 20 && <p style={{ fontSize: 13, color: "var(--muted)" }}>Mostrando 20 de {unmatchedOmie.length}. Use a busca da mesa para encontrar um lançamento específico.</p>}
        </details>
      )}
      <ConfirmDialog
        open={pendingConference !== null}
        title="Confirmar conferência exata"
        description="O título já está liquidado no Omie. Confirmar registra a conferência e a memória do match, sem gerar nova baixa."
        confirmLabel={settlingTitleId ? "Confirmando..." : "Confirmar conferência"}
        cancelLabel="Cancelar"
        destructive={false}
        busy={settlingTitleId !== null}
        error={conferenceError}
        onClose={() => { setPendingConference(null); setConferenceError(""); }}
        onConfirm={async () => {
          if (!pendingConference || settlingTitleId) return;
          setConferenceError("");
          setSettlingTitleId(pendingConference.title.id);
          try {
            await handleConfirmExactConference(pendingConference.record.id, pendingConference.title);
            setPendingConference(null);
          } catch (error) {
            setConferenceError(error instanceof Error ? error.message : "Não foi possível confirmar a conferência. Tente de novo.");
          } finally {
            setSettlingTitleId(null);
          }
        }}
      >
        {pendingConference ? (
          <dl style={{ display: "grid", gap: 10, margin: "14px 0 0", fontSize: 13.5, lineHeight: 1.55 }}>
            <div>
              <dt style={{ fontWeight: 700 }}>Movimento bancário</dt>
              <dd style={{ margin: 0, color: "var(--muted)" }}>
                {formatDatePtBr(pendingConference.record.date)} · {pendingConference.record.bankName || pendingConference.record.source} · {formatCurrency(pendingConference.record.amount)}
                <br />{pendingConference.record.description}
              </dd>
            </div>
            <div>
              <dt style={{ fontWeight: 700 }}>Título já liquidado no Omie</dt>
              <dd style={{ margin: 0, color: "var(--muted)" }}>
                {pendingConference.title.customerName} · documento {pendingConference.title.documentNumber || "S/N"} · venc. {formatDatePtBr(pendingConference.title.dueDate)} · {formatCurrency(titleComparisonAmount(pendingConference.title))}
              </dd>
            </div>
            <div>
              <dt style={{ fontWeight: 700 }}>Memória do match</dt>
              <dd style={{ margin: 0, color: "var(--muted)" }}>{matchMemory(pendingConference.record, pendingConference.title)}</dd>
            </div>
          </dl>
        ) : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={pendingPreparer !== null}
        title="Processo do lote"
        description="Fluxo etapa a etapa: uma confirmação executa conferências, reconhecimentos e baixas dentro dos padrões, cada decisão gravada individualmente. Revisão humana fica fora. Pausar não perde o que já entrou; retomar continua de onde parou, sem duplicar."
        confirmLabel={batchProcess?.finished ? "Fechar" : batchBusy ? (batchProcess?.paused ? "Pausado" : "Executando…") : pendingPreparer ? `Confirmar lote (${pendingPreparer.conferir.items.length + pendingPreparer.baixar.items.length + pendingPreparer.agregados.length})` : "Confirmar"}
        cancelLabel={batchBusy || batchProcess?.finished ? undefined : "Cancelar"}
        destructive={false}
        busy={batchBusy}
        onClose={() => { if (!batchBusy) { setPendingPreparer(null); setBatchProcess(null); } }}
        onConfirm={async () => {
          if (batchProcess?.finished) { setPendingPreparer(null); setBatchProcess(null); return; }
          if (!pendingPreparer || batchBusy) return;
          const pause = createBatchPauseControl((paused) =>
            setBatchProcess((s) => (s ? { ...s, paused } : s)));
          pauseRef.current = pause;
          setBatchBusy(true);
          try {
            const summary = await handleConfirmBatchPreparer(pendingPreparer, {
              emit: (fn) => setBatchProcess((s) => (s ? fn(s) : s)),
              pause
            });
            setBatchResult(summary);
          } catch (error) {
            setBatchResult(error instanceof Error ? error.message : "Não foi possível confirmar o lote.");
          } finally { setBatchBusy(false); pauseRef.current = null; }
        }}
      >
        {pendingPreparer ? (
          <div style={{ fontSize: 13.5, lineHeight: 1.55, display: "grid", gap: 10 }}>
            {batchProcess ? (
              <ol aria-label="Etapas do processo do lote" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
                {batchProcess.steps.map((step) => (
                  <li key={step.id} style={{ display: "grid", gap: 3, opacity: step.status === "vazio" ? 0.55 : 1 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                      <strong>{STEP_ICON[step.status]} {step.label}</strong>
                      <span style={{ color: "var(--muted)" }}>
                        {step.total > 1 || step.done > 0 ? `${step.done} de ${step.total}` : step.status === "vazio" ? "nada neste recorte" : ""}
                      </span>
                    </div>
                    <div style={{ color: "var(--muted)", fontSize: 12.5 }}>{step.detail}</div>
                    {(step.status === "executando" || step.status === "pausado") && step.total > 1 ? (
                      <div role="progressbar" aria-valuenow={step.done} aria-valuemin={0} aria-valuemax={step.total}
                        style={{ height: 6, borderRadius: 3, background: "var(--line)", overflow: "hidden" }}>
                        <div style={{ height: "100%", width: `${Math.round((step.done / step.total) * 100)}%`, background: "var(--accent, #b4552d)", transition: "width .3s" }} />
                      </div>
                    ) : null}
                    {step.errors.length > 0 ? (
                      <ul style={{ margin: 0, paddingLeft: 18, color: "var(--red, #b42318)", fontSize: 12.5 }}>
                        {step.errors.map((error, i) => <li key={i}>{error}</li>)}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ol>
            ) : null}
            {batchBusy ? (
              <button type="button" className="secondary-button" style={{ minHeight: 44 }}
                onClick={() => (batchProcess?.paused ? pauseRef.current?.resume() : pauseRef.current?.pause())}>
                {batchProcess?.paused ? "Retomar lote" : "Pausar lote"}
              </button>
            ) : null}
            {batchProcess?.finished ? (
              <p role="status" style={{ margin: 0 }}><strong>Resultado:</strong> {batchProcess.summary}</p>
            ) : null}
            {batchPreparerGroups(pendingPreparer).map((group) => (
              <div key={group.id}>
                <strong>{group.label} ({group.count}) · {formatCurrency(group.total)}</strong>
                <div style={{ color: "var(--muted)" }}>{group.reason}</div>
              </div>
            ))}
            {pendingPreparer.revisao.length > 0 && (
              <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
                {pendingPreparer.revisao.slice(0, 5).map((item) => (
                  <li key={item.record.id} style={{ color: "var(--muted)" }}>
                    Revisão: {formatDatePtBr(item.record.date)} · {formatCurrency(item.record.amount)} — {item.reason}
                  </li>
                ))}
                {pendingPreparer.revisao.length > 5 && <li style={{ color: "var(--muted)" }}>… e mais {pendingPreparer.revisao.length - 5} em revisão, fora do lote.</li>}
              </ul>
            )}
          </div>
        ) : null}
      </ConfirmDialog>
    </section>
  );
}
