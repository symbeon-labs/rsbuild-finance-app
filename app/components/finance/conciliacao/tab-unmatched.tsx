"use client";

import { Fragment } from "react";
import { formatCurrency } from "@/lib/finance";
import { formatDatePtBr } from "@/lib/date-format";
import { QUICK_JUSTIFICATIONS } from "./shared";
import type { ConciliacaoCtx } from "./use-conciliacao";

export function UnmatchedTab({ ctx }: { ctx: ConciliacaoCtx }) {
  const {
    author, bankRecords, omieRecords, batchQueue, searchQuery, setSearchQuery,
    directionFilter, setDirectionFilter, sortBy, setSortBy,
    selectedBankAccountFilter, setSelectedBankAccountFilter,
    filteredUnmatchedBank, unmatchedBank, suggestionsByBankId,
    titleCandidatesByBankId, onConfirmSingleTitleSettlement, setSelectedTab,
    expandedBankId, setExpandedBankId,
    selectedBankId, setSelectedBankId, selectedOmieId, setSelectedOmieId,
    selectedBankCandidateMap, selectedBankRecord,
    filteredUnmatchedOmie, unmatchedOmie, selectedOmieRecord,
    roleMeta, manualJustification, setManualJustification,
    handleClearSelection, handleManualMatch, canMatch,
    titles = [], onConfirmSettlementInSession
  } = ctx;
  return (
        <section className="panel">
          <h2>Registros Pendentes de Conciliação</h2>
          <p style={{ fontSize: "12px", color: "var(--muted)", marginBottom: "14px" }}>
            Selecione uma linha do extrato bancário e uma do Omie ERP para realizar a reconciliação manual com justificativa registrada.
          </p>
          {batchQueue.length > 0 && (
            <div className="panel" style={{ marginBottom: 16, padding: 16, border: "1px solid var(--border)" }}>
              <div className="inline-note" role="status" style={{ marginBottom: 12 }}>
                Lote recebido do Centro de Operações: <strong>{batchQueue.length} movimentação(ões) pendente(s)</strong>. A fila preserva os itens selecionados e avança após cada confirmação individual.
              </div>
              <div style={{ display: "grid", gap: 8 }}>
                <strong style={{ fontSize: 13 }}>Fila de movimentações do lote</strong>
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
                      }}
                      aria-pressed={active}
                      className={active ? "tab-active" : "tab"}
                      style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "10px 12px", textAlign: "left", border: active ? "1px solid var(--primary)" : "1px solid var(--border)", borderRadius: 8 }}
                    >
                      <span style={{ minWidth: 0 }}>
                        <strong>{index + 1}. {record.description}</strong>
                        <small style={{ display: "block", color: "var(--muted)", marginTop: 3 }}>{record.date} · {record.bankName || record.source || "Origem não identificada"}</small>
                      </span>
                      <strong style={{ whiteSpace: "nowrap" }}>{formatCurrency(record.amount)}</strong>
                    </button>
                  );
                })}
              </div>
              {omieRecords.length === 0 && (
                <div role="status" style={{ marginTop: 12, padding: 12, borderRadius: 8, background: "var(--surface-muted, rgba(0,0,0,.04))" }}>
                  <strong>Próxima etapa: carregar os lançamentos do Omie.</strong>
                  <p style={{ margin: "4px 0 0", fontSize: 12 }}>A fila bancária já foi recebida. Para comparar e concluir a conciliação, importe o CSV de movimentos do Omie pelo botão “Importar lançamentos Omie” no cabeçalho desta tela. Nenhuma movimentação será alterada até você confirmar uma decisão com justificativa.
                  </p>
                </div>
              )}
            </div>
          )}

          <div className="reconciliation-toolbar" role="region" aria-label="Filtros da mesa de conciliação">
            <input
              type="search"
              className="reconciliation-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar descrição, documento ou valor..."
              aria-label="Buscar descrição, documento ou valor"
            />

            <div className="reconciliation-pill-group" role="group" aria-label="Filtrar por direção">
              <button
                type="button"
                className={`reconciliation-pill${directionFilter === "all" ? " reconciliation-pill--active" : ""}`}
                onClick={() => setDirectionFilter("all")}
              >
                Todos
              </button>
              <button
                type="button"
                className={`reconciliation-pill${directionFilter === "entrada" ? " reconciliation-pill--active" : ""}`}
                onClick={() => setDirectionFilter("entrada")}
              >
                Entradas
              </button>
              <button
                type="button"
                className={`reconciliation-pill${directionFilter === "saída" ? " reconciliation-pill--active" : ""}`}
                onClick={() => setDirectionFilter("saída")}
              >
                Saídas
              </button>
            </div>

            <select
              className="reconciliation-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "suggestions" | "amount_desc" | "date_asc")}
              aria-label="Ordenar registros pendentes"
            >
              <option value="suggestions">Com sugestões primeiro</option>
              <option value="amount_desc">Maior valor</option>
              <option value="date_asc">Mais antigo</option>
            </select>

            {selectedBankAccountFilter && (
              <button
                type="button"
                className="reconciliation-filter-chip"
                onClick={() => setSelectedBankAccountFilter(null)}
                title="Remover filtro de conta bancária"
              >
                <span>
                  Filtrando: {selectedBankAccountFilter.bankName} · {selectedBankAccountFilter.accountId} ×
                </span>
              </button>
            )}
          </div>

          <div className="reconciliation-split-grid">
            <div className="unmatched-section">
              <h3 style={{ fontSize: "13px", marginBottom: "8px" }}>
                Extratos Bancários Pendentes ({filteredUnmatchedBank.length}
                {filteredUnmatchedBank.length !== unmatchedBank.length ? ` de ${unmatchedBank.length}` : ""})
              </h3>
              <div className="reconciliation-table-wrap" role="region" aria-label="Tabela de conciliação bancária" tabIndex={0}>
          <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: "36px" }}>Sel</th>
                    <th>Data</th>
                    <th>Descrição</th>
                    <th>Valor</th>
                    <th>Banco</th>
                    <th style={{ width: "132px" }}>Sugestões</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUnmatchedBank.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: "center", color: "var(--muted)", padding: "16px" }}>
                        Nenhum extrato pendente corresponde aos filtros aplicados.
                      </td>
                    </tr>
                  ) : (
                    filteredUnmatchedBank.map((record) => {
                      const candidates = suggestionsByBankId.get(record.id) ?? [];
                      const titleCandidates = titleCandidatesByBankId?.get(record.id) ?? [];
                      const topScore = candidates[0]?.score ?? 0;
                      const hasSuggestions = candidates.length > 0 || titleCandidates.length > 0;
                      const expanded = expandedBankId === record.id;
                      const isSelected = selectedBankId === record.id;
                      return (
                        <Fragment key={record.id}>
                          <tr
                            onClick={() => setSelectedBankId(isSelected ? null : record.id)}
                            className={`reconciliation-row${isSelected ? " reconciliation-row--selected" : ""}`}
                          >
                            <td onClick={(e) => e.stopPropagation()}>
                              <input
                                type="radio"
                                name="bankSelection"
                                checked={isSelected}
                                onChange={() => setSelectedBankId(record.id)}
                              />
                            </td>
                            <td>{formatDatePtBr(record.date)}</td>
                            <td style={{ fontSize: "12px" }}>{record.description}</td>
                            <td><strong>{formatCurrency(record.amount)}</strong></td>
                            <td>{record.bankName || "-"}</td>
                            <td onClick={(e) => e.stopPropagation()}>
                              {hasSuggestions ? (
                                <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                                  {titleCandidates.length > 0 && (
                                    <button
                                      type="button"
                                      className="reconciliation-confidence-badge"
                                      style={{
                                        background: "rgba(16, 185, 129, 0.12)",
                                        color: "#059669",
                                        borderColor: "rgba(16, 185, 129, 0.3)"
                                      }}
                                      onClick={() => setExpandedBankId(expanded ? null : record.id)}
                                      title="Títulos Omie (Receber/Pagar) compatíveis"
                                    >
                                      {expanded && candidates.length === 0 ? "Ocultar" : `📑 ${titleCandidates.length} título(s)`}
                                    </button>
                                  )}
                                  {candidates.length > 0 && (
                                    <button
                                      type="button"
                                      className="reconciliation-confidence-badge"
                                      onClick={() => setExpandedBankId(expanded ? null : record.id)}
                                      title="Ver lançamentos Omie candidatos com score e evidências"
                                    >
                                      {expanded && titleCandidates.length === 0 ? "Ocultar" : `${candidates.length} Omie · até ${topScore} pts`}
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <span style={{ fontSize: "12px", color: "var(--muted)" }}>—</span>
                              )}
                            </td>
                          </tr>
                          {expanded && hasSuggestions && (
                            <tr key={`${record.id}-candidates`}>
                              <td colSpan={6} style={{ background: "var(--surface-raised)", padding: "12px 14px" }}>
                                {/* TÍTULOS OMIE COMPATÍVEIS */}
                                {titleCandidates.length > 0 && (
                                  <div style={{ marginBottom: candidates.length > 0 ? "14px" : 0 }}>
                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px", flexWrap: "wrap", gap: "6px" }}>
                                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                        <span style={{ fontSize: "14px" }}>📑</span>
                                        <strong style={{ fontSize: "12px", color: "var(--ink)" }}>Títulos Omie Compatíveis (Receber &amp; Pagar)</strong>
                                        <span className="badge badge-green" style={{ fontSize: "12px" }}>{titleCandidates.length} identificado(s)</span>
                                      </div>
                                      {setSelectedTab && (
                                        <button
                                          type="button"
                                          className="text-button"
                                          style={{ fontSize: "12px", color: "var(--rsbuild-terracotta)", fontWeight: 600 }}
                                          onClick={() => setSelectedTab("titulos")}
                                        >
                                          Ver na Mesa de Títulos →
                                        </button>
                                      )}
                                    </div>
                                    <div style={{ display: "grid", gap: "8px" }}>
                                      {titleCandidates.map((cand) => {
                                        const isPayable = cand.title.category === "payable";
                                        return (
                                          <div
                                            key={cand.title.id}
                                            style={{
                                              display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap",
                                              padding: "10px 12px", border: "1px solid rgba(16, 185, 129, 0.3)", borderRadius: "6px", background: "var(--surface)"
                                            }}
                                          >
                                            <div style={{ minWidth: 0, flex: 1 }}>
                                              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                                                <strong style={{ fontSize: "12px", color: isPayable ? "#dc2626" : "#059669" }}>
                                                  {formatCurrency(cand.title.balance ?? cand.title.amount)}
                                                </strong>
                                                <span className={`badge ${isPayable ? "badge-red" : "badge-green"}`} style={{ fontSize: "12px" }}>
                                                  {isPayable ? "A Pagar" : "A Receber"}
                                                </span>
                                                <span className="badge badge-blue" style={{ fontSize: "12px" }}>
                                                  Venc: {formatDatePtBr(cand.title.dueDate)}
                                                </span>
                                                {cand.amountDifference !== 0 && (
                                                  <span className="badge badge-amber" style={{ fontSize: "12px" }}>
                                                    dif. {formatCurrency(cand.amountDifference)}
                                                  </span>
                                                )}
                                                {cand.title.hasProof && (
                                                  <span className="badge badge-green" style={{ fontSize: "12px" }}>✓ Canhoto Anexado</span>
                                                )}
                                              </div>
                                              <div style={{ fontSize: "12px", fontWeight: 600, marginTop: "4px" }}>
                                                Doc: {cand.title.documentNumber || "S/N"} · {cand.title.customerName}
                                              </div>
                                              {cand.notes && cand.notes.length > 0 && (
                                                <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: "2px" }}>
                                                  {cand.notes.join(" · ")}
                                                </div>
                                              )}
                                            </div>
                                            {onConfirmSingleTitleSettlement && (
                                              <button
                                                type="button"
                                                className="primary-button"
                                                style={{ fontSize: "12px", padding: "6px 12px", whiteSpace: "nowrap" }}
                                                onClick={async () => {
                                                  await onConfirmSingleTitleSettlement(cand.title.id, record.id);
                                                  setExpandedBankId(null);
                                                }}
                                                title="Concilia este extrato com o título e liquida no ERP"
                                              >
                                                ✓ Conciliar &amp; Baixar Título
                                              </button>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                {/* LANÇAMENTOS DE CONTA-CORRENTE OMIE */}
                                {candidates.length > 0 && (
                                  <div>
                                    <div style={{ fontSize: "12px", color: "var(--muted)", marginBottom: "8px" }}>
                                      Candidatos de conta-corrente Omie (valor, data, documento e descrição). A seleção carrega o par para conciliação auditada.
                                    </div>
                                    <div style={{ display: "grid", gap: "8px" }}>
                                      {candidates.map((candidate) => (
                                        <div
                                          key={candidate.omieRecord.id}
                                          style={{
                                            display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap",
                                            padding: "8px 10px", border: "1px solid var(--line)", borderRadius: "6px", background: "var(--surface)"
                                          }}
                                        >
                                          <div style={{ minWidth: 0, flex: 1 }}>
                                            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                                              <strong style={{ fontSize: "12px" }}>{formatCurrency(candidate.omieRecord.amount)}</strong>
                                              <span style={{ fontSize: "12px", color: "var(--muted)" }}>{formatDatePtBr(candidate.omieRecord.date)}</span>
                                              {candidate.amountDifference !== 0 && (
                                                <span className="badge badge-blue">dif. {formatCurrency(candidate.amountDifference)}</span>
                                              )}
                                              <span className="badge badge-green" title="Score de similaridade (0-130)">{candidate.score} pts</span>
                                            </div>
                                            <div style={{ fontSize: "12px", marginTop: "4px" }}>
                                              {candidate.omieRecord.description}
                                              {candidate.omieRecord.documentNumber && (
                                                <span style={{ color: "var(--muted)" }}> · doc {candidate.omieRecord.documentNumber}</span>
                                              )}
                                            </div>
                                            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
                                              {candidate.evidence.map((item) => (
                                                <span key={item} style={{ fontSize: "12px", color: "var(--muted)", border: "1px solid var(--line)", borderRadius: "4px", padding: "1px 6px" }}>{item}</span>
                                              ))}
                                            </div>
                                          </div>
                                          <button
                                            type="button"
                                            className="secondary-button"
                                            onClick={() => {
                                              setSelectedBankId(record.id);
                                              setSelectedOmieId(candidate.omieRecord.id);
                                              setExpandedBankId(null);
                                            }}
                                          >
                                            Selecionar par
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
          </div>
            </div>

            <div className="unmatched-section">
              <h3 style={{ fontSize: "13px", marginBottom: "8px" }}>
                Lançamentos Omie Pendentes ({filteredUnmatchedOmie.length}
                {filteredUnmatchedOmie.length !== unmatchedOmie.length ? ` de ${unmatchedOmie.length}` : ""})
              </h3>
              {filteredUnmatchedOmie.length === 0 && titles.length > 0 && (
                <div style={{ padding: "12px", background: "var(--surface-muted, rgba(0,0,0,.04))", borderRadius: "8px", marginBottom: "12px" }}>
                  <strong style={{ fontSize: "12px", color: "var(--muted)" }}>
                    ℹ️ Nenhum lançamento Omie importado. Use os títulos abaixo para conciliar.
                  </strong>
                </div>
              )}
              <div className="reconciliation-table-wrap" role="region" aria-label="Tabela de conciliação bancária" tabIndex={0}>
          <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: "36px" }}>Sel</th>
                    <th>Data</th>
                    <th>Descrição</th>
                    <th>Valor</th>
                    <th>Documento</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUnmatchedOmie.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: "center", color: "var(--muted)", padding: "16px" }}>
                        {titles.length > 0 ? "Use os títulos abaixo para conciliar." : "Nenhum registro pendente no Omie para os filtros atuais."}
                      </td>
                    </tr>
                  ) : (
                    filteredUnmatchedOmie.map((record) => {
                      const isSelected = selectedOmieId === record.id;
                      const candidate = selectedBankCandidateMap.get(record.id);
                      const sameDirection = selectedBankRecord ? record.direction === selectedBankRecord.direction : false;
                      const diff = selectedBankRecord ? Math.abs(record.amount - selectedBankRecord.amount) : Infinity;
                      const isExact = Boolean(selectedBankRecord && sameDirection && diff <= 0.01);
                      const isClose = Boolean(
                        selectedBankRecord &&
                          sameDirection &&
                          !isExact &&
                          (diff <= 50 || diff / Math.max(selectedBankRecord.amount, 1) <= 0.05)
                      );
                      const rowClass = [
                        "reconciliation-row",
                        isSelected
                          ? "reconciliation-row--selected"
                          : isExact
                            ? "reconciliation-row--exact"
                            : isClose || candidate
                              ? "reconciliation-row--compatible"
                              : ""
                      ]
                        .filter(Boolean)
                        .join(" ");

                      return (
                        <tr
                          key={record.id}
                          onClick={() => setSelectedOmieId(isSelected ? null : record.id)}
                          className={rowClass}
                        >
                          <td onClick={(e) => e.stopPropagation()}>
                            <input
                              type="radio"
                              name="omieSelection"
                              checked={isSelected}
                              onChange={() => setSelectedOmieId(record.id)}
                            />
                          </td>
                          <td>{formatDatePtBr(record.date)}</td>
                          <td style={{ fontSize: "12px" }}>
                            <div>{record.description}</div>
                            {(candidate || isExact || isClose) && (
                              <span
                                className={`reconciliation-match-tag ${
                                  isExact ? "reconciliation-match-tag--exact" : "reconciliation-match-tag--close"
                                }`}
                              >
                                {candidate
                                  ? `${candidate.score} pts${isExact ? " · Valor exato" : ""}`
                                  : isExact
                                    ? "Valor exato"
                                    : "Valor próximo"}
                              </span>
                            )}
                          </td>
                          <td><strong>{formatCurrency(record.amount)}</strong></td>
                          <td>{record.documentNumber || "-"}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
          </div>

          {/* Seção de Títulos Omie */}
          {titles.length > 0 && (
            <>
              <h3 style={{ fontSize: "13px", marginTop: "16px", marginBottom: "8px" }}>
                Títulos Omie Disponíveis ({titles.filter(t => t.status !== "baixado").length})
              </h3>
              <div className="reconciliation-table-wrap" role="region" aria-label="Tabela de títulos Omie" tabIndex={0}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Tipo</th>
                      <th>Vencimento</th>
                      <th>Cliente/Fornecedor</th>
                      <th>Valor</th>
                      <th>Status</th>
                      <th>Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {titles.filter(t => t.status !== "baixado").slice(0, 10).map((title) => {
                      const isPayable = title.category === "payable";
                      const hasMatch = selectedBankRecord && titleCandidatesByBankId.get(selectedBankRecord.id)?.some(c => c.title.id === title.id);
                      return (
                        <tr key={title.id} style={{ background: hasMatch ? "var(--accent-soft)" : undefined }}>
                          <td>
                            <span className={`badge ${isPayable ? "badge-red" : "badge-green"}`} style={{ fontSize: "12px" }}>
                              {isPayable ? "Pagar" : "Receber"}
                            </span>
                          </td>
                          <td style={{ fontSize: "12px" }}>{formatDatePtBr(title.dueDate)}</td>
                          <td style={{ fontSize: "12px" }}>{title.customerName}</td>
                          <td><strong>{formatCurrency(title.balance ?? title.amount)}</strong></td>
                          <td>
                            <span className={`badge ${title.status === "pendente" ? "badge-blue" : "badge-green"}`} style={{ fontSize: "12px" }}>
                              {title.status === "pendente" ? "Em aberto" : title.status}
                            </span>
                          </td>
                          <td>
                            {onConfirmSingleTitleSettlement && selectedBankRecord && (
                              <button
                                type="button"
                                className="primary-button"
                                style={{ fontSize: "12px", padding: "4px 8px" }}
                                onClick={async () => {
                                  await onConfirmSingleTitleSettlement(title.id, selectedBankRecord.id);
                                }}
                                disabled={!hasMatch}
                                title={hasMatch ? "Conciliar com extrato selecionado" : "Selecione um extrato compatível primeiro"}
                              >
                                ✓ Baixar
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {titles.filter(t => t.status !== "baixado").length > 10 && (
                <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: "8px", textAlign: "center" }}>
                  Mostrando 10 de {titles.filter(t => t.status !== "baixado").length} títulos. Use filtros ou busca para ver mais.
                </div>
              )}
            </>
          )}
            </div>
          </div>

          {selectedBankRecord && selectedOmieRecord && (() => {
            const amountDiff = Math.abs(selectedBankRecord.amount - selectedOmieRecord.amount);
            const isExactDiff = amountDiff <= 0.01 && selectedBankRecord.direction === selectedOmieRecord.direction;
            return (
              <div className="reconciliation-action-dock" role="region" aria-label="Confirmação de conciliação manual">
                <div className="reconciliation-dock-header">
                  <div className="reconciliation-dock-pair">
                    <span className="reconciliation-dock-side">
                      <strong>Banco:</strong> {formatCurrency(selectedBankRecord.amount)} · {formatDatePtBr(selectedBankRecord.date)}
                    </span>
                    <span className="reconciliation-dock-arrow" aria-hidden="true">⇄</span>
                    <span className="reconciliation-dock-side">
                      <strong>Omie:</strong> {formatCurrency(selectedOmieRecord.amount)} · {formatDatePtBr(selectedOmieRecord.date)}
                    </span>
                    <span
                      className={`reconciliation-diff-badge ${
                        isExactDiff ? "reconciliation-diff-badge--ok" : "reconciliation-diff-badge--amber"
                      }`}
                    >
                      {isExactDiff ? `${formatCurrency(0)} · Valor exato` : `Diferença: ${formatCurrency(amountDiff)}`}
                    </span>
                  </div>

                  <span
                    style={{
                      fontSize: "12px",
                      fontWeight: 700,
                      color: "var(--rsbuild-terracotta)",
                      background: "var(--rsbuild-terracotta-soft)",
                      padding: "3px 8px",
                      borderRadius: "4px"
                    }}
                  >
                    {roleMeta.badge} · {author}
                  </span>
                </div>

                <div className="reconciliation-chips-row">
                  {QUICK_JUSTIFICATIONS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`reconciliation-chip${manualJustification === preset ? " reconciliation-chip--active" : ""}`}
                      onClick={() => setManualJustification(preset)}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div className="reconciliation-dock-form">
                  <input
                    type="text"
                    className="reconciliation-dock-input"
                    value={manualJustification}
                    onChange={(e) => setManualJustification(e.target.value)}
                    placeholder="Justificativa formal para trilha de auditoria..."
                    aria-label="Justificativa formal para conciliação manual"
                  />
                  <div className="reconciliation-dock-actions">
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={handleClearSelection}
                    >
                      Limpar seleção
                    </button>
                    <button
                      type="button"
                      className="primary-button"
                      onClick={handleManualMatch}
                      disabled={!canMatch}
                      title={!canMatch ? "Seu perfil não possui permissão para conciliação manual." : undefined}
                    >
                      Confirmar Conciliação
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
        </section>
  );
}
