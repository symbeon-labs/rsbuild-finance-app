"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { formatCurrency } from "@/lib/finance";
import { batchQueueProgress } from "@/lib/batch-reconciliation-selection";
import { formatDatePtBr } from "@/lib/date-format";
import { canConfirmBankLinkedSettlement, canUseTransactionalBankAllocation } from "@/lib/title-settlement";
import { QUICK_JUSTIFICATIONS } from "./shared";
import { matchMemory, isExactMatch, readyFirst } from "@/lib/match-memory";
import type { ConciliacaoCtx } from "./use-conciliacao";

export function UnmatchedTab({ ctx }: { ctx: ConciliacaoCtx }) {
  const {
    author, role, bankRecords, omieRecords, batchQueue, searchQuery, setSearchQuery,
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
  const [settlingTitleId, setSettlingTitleId] = useState<string | null>(null);
  const PAGE_SIZE = 100;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  useEffect(() => { setVisibleCount(PAGE_SIZE); }, [searchQuery, directionFilter, sortBy, selectedBankAccountFilter]);
  const selectedRecordRef = useRef<HTMLDivElement>(null);

  // Auto-scroll para o extrato selecionado
  useEffect(() => {
    if (selectedBankId && selectedRecordRef.current) {
      selectedRecordRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [selectedBankId]);

  const batchProgress = batchQueueProgress(
    batchQueue,
    unmatchedBank.map((record) => record.id),
    [...suggestionsByBankId.keys()]
  );
  const totalItems = batchQueue.length > 0 ? batchProgress.pendingCount : unmatchedBank.length;
  const withSuggestions = batchQueue.length > 0 ? batchProgress.suggestedCount : suggestionsByBankId.size;
  const progress = totalItems > 0 ? Math.round((withSuggestions / totalItems) * 100) : 0;

  return (
    <section className="panel">
      {/* Guia rápido em 1 linha */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12, padding: "10px 12px", background: "var(--surface-raised)", border: "1px solid var(--line)", borderRadius: 8 }}>
        <div style={{ fontSize: "12.5px", color: "var(--ink)" }}>
          <strong>1.</strong> Clique em <strong>Baixar agora</strong> nos itens prontos em verde · <strong>2.</strong> Toque na linha para revisar outros casos.
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ fontSize: "12px", color: "var(--muted)" }}>
            <strong>{totalItems}</strong> pendentes · <strong>{withSuggestions}</strong> com sugestão ({progress}%)
          </div>
          <div style={{ width: 96, height: 6, background: "var(--line)", borderRadius: 3, overflow: "hidden" }}>
            <div style={{ width: `${progress}%`, height: "100%", background: "var(--success)", borderRadius: 3 }} />
          </div>
          {batchQueue.length > 0 && (
            <button
              type="button"
              onClick={() => setExpandedBankId(expandedBankId === "batch" ? null : "batch")}
              style={{ fontSize: "12px", padding: "4px 8px", background: "var(--accent-soft)", border: "1px solid var(--accent-action)", borderRadius: 4, cursor: "pointer" }}
            >
              {expandedBankId === "batch" ? "▼ Ocultar fila" : "▶ Fila (" + batchQueue.length + ")"}
            </button>
          )}
        </div>
      </div>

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

      {/* Filtros Compactos */}
      <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Buscar..."
          style={{ flex: 1, minWidth: 200, padding: "6px 10px", border: "1px solid var(--border)", borderRadius: 6, fontSize: "12px" }}
        />
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as "suggestions" | "amount_desc" | "date_asc")}
          style={{ padding: "6px 10px", border: "1px solid var(--border)", borderRadius: 6, fontSize: "12px" }}
        >
          <option value="suggestions">Sugestões primeiro</option>
          <option value="amount_desc">Maior valor</option>
          <option value="date_asc">Mais antigo</option>
        </select>
        <select
          value={directionFilter}
          onChange={(e) => setDirectionFilter(e.target.value as "all" | "entrada" | "saída")}
          style={{ padding: "6px 10px", border: "1px solid var(--border)", borderRadius: 6, fontSize: "12px" }}
        >
          <option value="all">Todos</option>
          <option value="entrada">Entradas</option>
          <option value="saída">Saídas</option>
        </select>
      </div>

      <h3 style={{ margin: "4px 0 8px", fontSize: 14 }}>✅ Prontos para baixar primeiro</h3>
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
            const canQuickSettle = Boolean(
              quickTitle &&
              onConfirmSingleTitleSettlement &&
              canConfirmBankLinkedSettlement(role) &&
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
                    padding: "10px 12px", border: isSelected ? "2px solid var(--accent-action)" : canQuickSettle ? "1px solid var(--success)" : "1px solid var(--border)",
                    borderRadius: 8, background: isSelected ? "var(--accent-soft)" : "var(--surface)", cursor: "pointer",
                    transition: "all 0.16s ease"
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4, flexWrap: "wrap" }}>
                        <span style={{ fontSize: "13px", fontWeight: 600 }}>{formatDatePtBr(record.date)}</span>
                        <span style={{ fontSize: "12px", color: "var(--muted)" }}>{record.bankName || record.source}</span>
                        {hasMatch && (
                          <span className="badge badge-green" style={{ fontSize: "12.5px", padding: "2px 6px" }}>
                            {quickTitle ? `${isExactMatch(record.amount, quickTitle.title.balance ?? quickTitle.title.amount) ? "Pronto" : "Parcial · conferir"} · ${quickTitle.title.customerName}` : candidates.length > 0 ? `${candidates.length} matches` : `${titleCandidates.length} títulos`}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: "12px", color: "var(--ink)" }}>{record.description}</div>
                      {quickTitle ? (
                        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 6, fontSize: "12.5px" }} aria-label="Transação e título associado">
                          <span>🏦 {formatCurrency(record.amount)} · {formatDatePtBr(record.date)}</span>
                          <span aria-hidden="true">↔</span>
                          <span>🧾 {quickTitle.title.customerName} · {formatCurrency(quickTitle.title.balance ?? quickTitle.title.amount)} · venc. {formatDatePtBr(quickTitle.title.dueDate)}</span>
                          {isExactMatch(record.amount, quickTitle.title.balance ?? quickTitle.title.amount) ? <span className="badge badge-green">match exato</span> : <span className="badge badge-yellow">parcial · requer conferência</span>}
                          <span style={{ width: "100%", color: "var(--muted)" }}>{matchMemory(record, quickTitle.title)}</span>
                        </div>
                      ) : hasMatch ? (
                        <div style={{ marginTop: 6, fontSize: "12.5px", color: "var(--muted)" }}>Toque para revisar {titleCandidates.length + candidates.length} candidato(s) associados</div>
                      ) : (
                        <div style={{ marginTop: 6, fontSize: "12.5px", color: "var(--muted)" }}>Sem título associado</div>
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
                          {settlingTitleId === quickTitle.title.id ? "Baixando..." : "✓ Baixar agora"}
                        </button>
                      )}
                      <span style={{ fontSize: "16px", color: "var(--muted)" }}>{isExpanded ? "▼" : "▶"}</span>
                    </div>
                  </div>
                </div>

                {/* Sugestões Expandidas */}
                {isExpanded && (
                  <div style={{ marginTop: 8, padding: 12, background: "var(--surface-muted, rgba(0,0,0,.04))", borderRadius: 6, border: "1px solid var(--border)" }}>
                    {/* Títulos */}
                    {titleCandidates.length > 0 && (
                      <div style={{ marginBottom: candidates.length > 0 ? 12 : 0 }}>
                        <div style={{ fontSize: "12.5px", fontWeight: 700, color: "var(--muted)", marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.5px" }}>
                          {titleCandidates.length === 1 ? "Título Relacionado" : `Títulos Relacionados (${titleCandidates.length})`}
                        </div>
                        {titleCandidates.map((cand) => {
                          const isPayable = cand.title.category === "payable";
                          const canSettle = canConfirmBankLinkedSettlement(role) && canUseTransactionalBankAllocation(cand.title, record);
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
                                  <span style={{ fontSize: "12px", fontWeight: 600 }}>{formatCurrency(cand.title.balance ?? cand.title.amount)}</span>
                                  <span style={{ fontSize: "12.5px", color: "var(--muted)" }}>Venc: {formatDatePtBr(cand.title.dueDate)}</span>
                                  {cand.amountDifference !== 0 && (
                                    <span className="badge badge-amber" style={{ fontSize: "12.5px" }}>
                                      dif. {formatCurrency(cand.amountDifference)}
                                    </span>
                                  )}
                                </div>
                                <div style={{ fontSize: "12.5px", color: "var(--muted)", marginTop: 2 }}>
                                  {cand.title.customerName} · {cand.title.documentNumber || "S/N"}
                                </div>
                                {cand.amountDifference !== 0 && <div style={{ fontSize: "12.5px", marginTop: 4 }}>Valor divergente: confira se é pagamento parcial/agrupado. Você pode baixar parcial (saldo permanece) ou não baixar e deixar pendente para revisão.</div>}
                                <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: 4 }} aria-label="Evidências do match">
                                  Evidências: {(cand.evidence ?? cand.notes ?? [cand.confidence === "exato" ? "Correspondência exata" : "Correspondência aproximada"]).join(" · ")}
                                </div>
                              </div>
                              {onConfirmSingleTitleSettlement && (
                                <button
                                  type="button"
                                  className="primary-button"
                                  style={{ fontSize: "12.5px", padding: "4px 8px", opacity: canSettle ? 1 : 0.55 }}
                                  disabled={!canSettle || settlingTitleId === cand.title.id}
                                  title={!canConfirmBankLinkedSettlement(role)
                                    ? "Ação permitida para Owner, Admin ou Operador."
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
                      <div style={{ fontSize: "12px", color: "var(--muted)", padding: 8, textAlign: "center" }}>
                        Nenhuma sugestão automática. Use a busca manual ou a tabela de lançamentos Omie.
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
    </section>
  );
}
