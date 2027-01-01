"use client";

import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  OmieRecord,
  type MatchResult,
  manualMatch,
  unmatchRecord,
  formatCurrency,
  parseOmieMovementsCsv
} from "@/lib/finance";
import { resolveBatchReconciliationSelection, visibleBatchUnmatchedIds } from "@/lib/batch-reconciliation-selection";
import { detectInternalTransfers } from "@/lib/internal-transfers";
import { classifyMovementNature, type MovementNature } from "@/lib/movement-nature";
import { type OmieCandidate } from "@/lib/reconciliation-suggestions";
import { suggestionSummary, tenantConfigFromJson, tenantConfigStorageKey } from "@/lib/reconciliation-candidates";
import {
  canPerformManualMatch,
  canApproveDiscrepantMatch,
  getRoleMetadata
} from "@/lib/permissions";
import {
  getBankAccountIdentity,
  matchesSearchTerm,
  type BankAccountFilter,
  type ConciliacaoViewProps,
  type TitleCandidateMatch,
  type ReconciliationDecisionHistoryItem
} from "./shared";
import type { ReconciliationMatch, ReceivableTitle } from "@/lib/reconciliation";
import { buildExactConferenceDecision, classifyMatchSituation } from "@/lib/reconciliation-journey";
import { titleComparisonAmount } from "@/lib/match-memory";
import { candidateInterest } from "@/lib/settlement-composition";
import type { DdaCandidateSet } from "@/lib/dda-candidate-sets";
import { finishBatchProcess, initialBatchProcess, updateBatchStep, type BatchPauseControl, type BatchProcessState } from "@/lib/batch-process";
import { batchMatchSummary, batchPreparerSummary, runBatchMatchPlan, runBatchMatchPlanChunked, runBatchPreparer, type BatchMatchItem, type BatchMatchPlan, type BatchPreparer } from "@/lib/batch-match-plan";
import { AGGREGATE_CATEGORY_PREFIX } from "@/lib/aggregate-trail";
import { pendingRecordIds, reconciledCounter } from "@/lib/reconciled-counter";

const EMPTY_BANK_IDS: string[] = [];

export function useConciliacao(props: ConciliacaoViewProps) {
  const {
    organizationId,
    bankRecords,
    omieRecords,
    author,
    role,
    onRecordsUpdated,
    onImportOmieRecords,
    onImportOmieRecordsPersist,
    onReconciliationDecision,
    onReconciliationDecisionsBatch,
    initialSelectedBankIds = EMPTY_BANK_IDS,
    isLoadingBankRecords = false,
    titles = [],
    matches = [],
    matchStats,
    proofs = [],
    onConfirmSettlementInSession,
    onConfirmSingleTitleSettlement,
    onConfirmBatchTitleSettlements,
    onExportBatchSettlement,
    onLoadOperationalData,
    onSyncOmieTitles,
    isSyncingOmie = false,
    omieApiSyncAvailable = true
  } = props;
  const [selectedTab, setSelectedTab] = useState<"summary" | "matched" | "unmatched" | "transfers" | "titulos">("unmatched");
  const [blockingNotice, setBlockingNotice] = useState("");
  const [selectedBankId, setSelectedBankId] = useState<string | null>(null);
  const [selectedOmieId, setSelectedOmieId] = useState<string | null>(null);
  const [expandedBankId, setExpandedBankId] = useState<string | null>(null);
  const [manualJustification, setManualJustification] = useState("");
  const [omieImportFeedback, setOmieImportFeedback] = useState("");
  const [batchQueue, setBatchQueue] = useState<string[]>([]);
  const [batchSelectionFeedback, setBatchSelectionFeedback] = useState("");
  const [decisionHistory, setDecisionHistory] = useState<ReconciliationDecisionHistoryItem[]>([]);
  const [isLoadingDecisionHistory, setIsLoadingDecisionHistory] = useState(true);
  const [decisionHistoryError, setDecisionHistoryError] = useState("");
  const [titleEvidence, setTitleEvidence] = useState<OmieRecord[]>([]);
  const [titleEvidenceError, setTitleEvidenceError] = useState("");
  const [selectedBankAccountFilter, setSelectedBankAccountFilter] = useState<BankAccountFilter | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [directionFilter, setDirectionFilter] = useState<"all" | "entrada" | "saída">("all");
  const [natureFilter, setNatureFilter] = useState<MovementNature | "all">("all");
  const [sortBy, setSortBy] = useState<"suggestions" | "amount_desc" | "date_asc">("suggestions");
  const [bankAccountKeyFilter, setBankAccountKeyFilter] = useState("all");
  const [dateFromFilter, setDateFromFilter] = useState("");
  const [dateToFilter, setDateToFilter] = useState("");
  const [situationFilter, setSituationFilter] = useState<"all" | "exact" | "partial" | "none">("all");
  const [interestFilter, setInterestFilter] = useState(false);
  const [amountMinFilter, setAmountMinFilter] = useState("");
  const [amountMaxFilter, setAmountMaxFilter] = useState("");
  const omieInputRef = useRef<HTMLInputElement>(null);
  const titlesInputRef = useRef<HTMLInputElement>(null);
  const batchSelectionSignatureRef = useRef("");
  const canMatch = canPerformManualMatch(role);
  const canApproveDiscrepancy = canApproveDiscrepantMatch(role);
  const roleMeta = getRoleMetadata(role);

  const loadDecisionHistory = useCallback(async () => {
    setIsLoadingDecisionHistory(true);
    if (!organizationId) {
      setDecisionHistory([]);
      setDecisionHistoryError("");
      setIsLoadingDecisionHistory(false);
      return;
    }
    try {
      const response = await fetch(
        `/api/reconciliation-decisions?organizationId=${encodeURIComponent(organizationId)}`,
        { cache: "no-store" }
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !Array.isArray(payload.decisions)) {
        throw new Error(payload.error || "Não foi possível carregar o histórico de conciliação.");
      }
      setDecisionHistory([...(payload.decisions as ReconciliationDecisionHistoryItem[])].reverse());
      setDecisionHistoryError("");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha ao carregar o histórico de conciliação.";
      setDecisionHistoryError(message);
      throw error;
    } finally {
      setIsLoadingDecisionHistory(false);
    }
  }, [organizationId]);

  useEffect(() => {
    void loadDecisionHistory().catch(() => undefined);
  }, [loadDecisionHistory]);

  useEffect(() => {
    let cancelled = false;
    if (!organizationId) {
      setTitleEvidence([]);
      setTitleEvidenceError("");
      return;
    }
    void fetch(`/api/reconciliation-evidence?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !Array.isArray(payload.evidence)) {
          throw new Error(payload.error || "Não foi possível carregar as evidências ERP.");
        }
        if (!cancelled) {
          setTitleEvidence(payload.evidence as OmieRecord[]);
          setTitleEvidenceError("");
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setTitleEvidenceError(error instanceof Error ? error.message : "Falha ao carregar títulos ERP.");
        }
      });
    return () => { cancelled = true; };
  }, [organizationId]);

  const reconciliationOmieRecords = useMemo(() => {
    const byId = new Map<string, OmieRecord>();
    for (const record of omieRecords) byId.set(record.id, record);
    for (const record of titleEvidence) {
      if (!byId.has(record.id)) byId.set(record.id, record);
    }
    return [...byId.values()];
  }, [omieRecords, titleEvidence]);

  // O histórico append-only é a fonte de verdade para correspondências confirmadas.
  // O histórico append-only manda; financial_records.status só reflete a última decisão (RPC sincroniza).
  const latestDecisionByBankId = useMemo(() => {
    const latest = new Map<string, ReconciliationDecisionHistoryItem>();
    for (const decision of decisionHistory) {
      latest.set(decision.financialRecordId, decision);
    }
    return latest;
  }, [decisionHistory]);

  const activeDecisionByBankId = useMemo(() => {
    const active = new Map<string, ReconciliationDecisionHistoryItem>();
    for (const [bankId, decision] of latestDecisionByBankId) {
      if (decision.decisionType === "manual_match" || decision.decisionType === "erp_match") {
        active.set(bankId, decision);
      }
    }
    return active;
  }, [latestDecisionByBankId]);

  const activeBankRecordIds = useMemo(
    () => new Set(activeDecisionByBankId.keys()),
    [activeDecisionByBankId]
  );

  // Fonte única do contador Conciliado: decisões ativas + agregados
  // reconhecidos + status conciliado, sem duplicar (lib/reconciled-counter).
  const reconciled = useMemo(
    () => reconciledCounter(bankRecords, activeBankRecordIds),
    [bankRecords, activeBankRecordIds]
  );

  const activeErpMovementIds = useMemo(
    () => new Set([...activeDecisionByBankId.values()]
      .map((decision) => decision.erpMovementId ? String(decision.erpEvidenceType ?? "movement") + ":" + decision.erpMovementId : null)
      .filter((id): id is string => Boolean(id))),
    [activeDecisionByBankId]
  );

  const matched = useMemo<MatchResult[]>(() => {
    const byId = new Map(bankRecords.map((record) => [record.id, record]));
    const results: MatchResult[] = [];
    for (const decision of activeDecisionByBankId.values()) {
      const bankRecord = byId.get(decision.financialRecordId);
      if (!bankRecord) continue;
      const erpMovement = decision.erpMovement
        ?? reconciliationOmieRecords.find((movement) => movement.id === decision.erpMovementId);
      const reason = decision.justification
        || decision.counterpartLabel
        || (decision.erpMovementId ? "Correspondência ERP confirmada" : "Decisão legada sem vínculo ERP tipado");
      results.push({
        bankRecord: {
          ...bankRecord,
          matchedWith: decision.erpMovementId ?? undefined,
          matchType: "manual",
          matchDate: decision.createdAt,
          matchAuthor: decision.actorLabel ?? "ator não identificado",
          matchJustification: reason,
          status: "conciliado"
        },
        omieRecord: erpMovement ?? undefined,
        matchType: "manual",
        matchReason: reason
      });
    }
    return results.sort((a, b) => b.bankRecord.date.localeCompare(a.bankRecord.date));
  }, [activeDecisionByBankId, bankRecords, reconciliationOmieRecords]);

  const unmatchedBank = useMemo(() => {
    const pendingIds = pendingRecordIds(bankRecords, activeBankRecordIds);
    return bankRecords.filter((record) => pendingIds.has(record.id));
  }, [bankRecords, activeBankRecordIds]);

  const unmatchedOmie = useMemo(
    () => reconciliationOmieRecords.filter((movement) => !activeErpMovementIds.has(String(movement.evidenceType ?? "movement") + ":" + (movement.evidenceId ?? movement.id))),
    [reconciliationOmieRecords, activeErpMovementIds]
  );

  const batchSelectionSignature = initialSelectedBankIds.join("|");

  useEffect(() => {
    if (!batchSelectionSignature) {
      batchSelectionSignatureRef.current = "";
      if (batchQueue.length) setBatchQueue([]);
      return;
    }
    if (isLoadingBankRecords || isLoadingDecisionHistory) return;

    const unmatchedIds = new Set(unmatchedBank.map((record) => record.id));
    if (batchSelectionSignatureRef.current !== batchSelectionSignature) {
      const resolution = resolveBatchReconciliationSelection({
        selectedIds: initialSelectedBankIds,
        unmatchedIds: [...unmatchedIds],
        isLedgerLoading: false
      });
      batchSelectionSignatureRef.current = batchSelectionSignature;
      setBatchQueue(resolution.pendingIds);
      setBatchSelectionFeedback(resolution.feedback);
      if (resolution.status !== "ready") return;
      setSelectedBankId(resolution.pendingIds[0] ?? null);
      setExpandedBankId(resolution.pendingIds[0] ?? null);
      setSelectedOmieId(null);
      setSelectedBankAccountFilter(null);
      setSearchQuery("");
      setDirectionFilter("all");
      setManualJustification("");
      setSelectedTab("unmatched");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    // Keep the existing queue and filters. Remove only movements that have
    // left the unmatched ledger after a successful reconciliation.
    const nextQueue = batchQueue.filter((id) => unmatchedIds.has(id));
    if (nextQueue.length !== batchQueue.length) {
      setBatchQueue(nextQueue);
      if (selectedBankId && !nextQueue.includes(selectedBankId)) {
        setSelectedBankId(nextQueue[0] ?? null);
        setExpandedBankId(nextQueue[0] ?? null);
        setSelectedOmieId(null);
      }
    }
  }, [batchSelectionSignature, initialSelectedBankIds, unmatchedBank, isLoadingBankRecords, isLoadingDecisionHistory, batchQueue, selectedBankId]);

  // Motor único: mesa e Central consomem suggestionSummary com a mesma
  // configuração por organização — sugestões/prontos não divergem.
  const tenantConfig = useMemo(() => {
    try { return tenantConfigFromJson(localStorage.getItem(tenantConfigStorageKey(organizationId ?? ""))); }
    catch { return tenantConfigFromJson(null); }
  }, [organizationId]);
  const summary = useMemo(
    () => suggestionSummary(unmatchedBank, titles, unmatchedOmie, matches, tenantConfig),
    [unmatchedBank, titles, unmatchedOmie, matches, tenantConfig]
  );
  const suggestionsByBankId = summary.suggestionsByBankId;
  const titleCandidatesByBankId = summary.titleCandidatesByBankId as Map<string, TitleCandidateMatch[]>;
  const titleMatchesByBankId = useMemo(() => {
    const map = new Map<string, ReconciliationMatch[]>();
    for (const m of matches) {
      if (m.statementRecord?.id) {
        const existing = map.get(m.statementRecord.id) || [];
        existing.push(m);
        map.set(m.statementRecord.id, existing);
      }
    }
    return map;
  }, [matches]);

  const internalTransfers = useMemo(
    () => detectInternalTransfers(bankRecords),
    [bankRecords]
  );
  const suggestedTransfers = internalTransfers.filter((item) => item.status === "suggested");
  const ambiguousTransfers = internalTransfers.filter((item) => item.status === "ambiguous");

  // Totais por conta
  const accountTotals = useMemo(() => {
    const totals: Record<
      string,
      { bankName: string; accountId: string; total: number; matched: number; unmatched: number; count: number; unmatchedCount: number }
    > = {};

    for (const record of bankRecords) {
      const { key, bankName, accountId } = getBankAccountIdentity(record);
      if (!totals[key]) {
        totals[key] = { bankName, accountId, total: 0, matched: 0, unmatched: 0, count: 0, unmatchedCount: 0 };
      }
      totals[key].total += record.amount;
      totals[key].count += 1;
      if (reconciled.resolvedIds.has(record.id)) {
        totals[key].matched += record.amount;
      } else {
        totals[key].unmatched += record.amount;
        totals[key].unmatchedCount += 1;
      }
    }

    return totals;
  }, [bankRecords, reconciled]);

  const kpis = useMemo(() => {
    const totalBankCount = bankRecords.length;
    const matchedCount = reconciled.count;
    const matchedPercentage = reconciled.percentage;
    const matchedAmount = reconciled.amount;
    const unmatchedBankAmount = unmatchedBank.reduce((acc, item) => acc + item.amount, 0);
    const suggestedCount = summary.suggestedCount;
    const titlesCount = titles.length;
    const titlesReadyCount = summary.settleCount;
    const titlesReadyAmount = summary.settleAmount;
    const titlesConferenceCount = summary.conferenceCount;
    const titlesConferenceAmount = summary.conferenceAmount;
    const titlesSuggestedCount = titleCandidatesByBankId.size;
    return {
      totalBankCount,
      matchedCount,
      matchedPercentage,
      matchedAmount,
      unmatchedBankCount: unmatchedBank.length,
      unmatchedBankAmount,
      suggestedCount,
      internalTransfersCount: internalTransfers.length,
      suggestedTransfersCount: suggestedTransfers.length,
      titlesCount,
      titlesReadyCount,
      titlesReadyAmount,
      titlesConferenceCount,
      titlesConferenceAmount,
      titlesSuggestedCount
    };
  }, [bankRecords.length, reconciled, unmatchedBank, summary, internalTransfers.length, suggestedTransfers.length, titles.length, matchStats, titleCandidatesByBankId.size]);

  const selectedBankRecord = useMemo(
    () => unmatchedBank.find((record) => record.id === selectedBankId) ?? null,
    [unmatchedBank, selectedBankId]
  );

  const selectedOmieRecord = useMemo(
    () => unmatchedOmie.find((record) => record.id === selectedOmieId) ?? null,
    [unmatchedOmie, selectedOmieId]
  );

  const selectedBankCandidateMap = useMemo(() => {
    const map = new Map<string, OmieCandidate>();
    if (!selectedBankId) return map;
    const candidates = suggestionsByBankId.get(selectedBankId) ?? [];
    for (const candidate of candidates) {
      map.set(candidate.omieRecord.id, candidate);
    }
    return map;
  }, [selectedBankId, suggestionsByBankId]);

  const filteredUnmatchedBank = useMemo(() => {
    const visibleBatchIds = new Set(visibleBatchUnmatchedIds(
      batchQueue,
      selectedBankId,
      unmatchedBank.map((record) => record.id)
    ));
    const filtered = unmatchedBank.filter((record) => {
      if (batchQueue.length > 0 && !visibleBatchIds.has(record.id)) return false;
      if (selectedBankAccountFilter) {
        const identity = getBankAccountIdentity(record);
        if (identity.key !== selectedBankAccountFilter.key) return false;
      }
      if (directionFilter !== "all" && record.direction !== directionFilter) {
        return false;
      }
      if (natureFilter !== "all" && classifyMovementNature(record.description) !== natureFilter) {
        return false;
      }
      if (bankAccountKeyFilter !== "all" && getBankAccountIdentity(record).key !== bankAccountKeyFilter) return false;
      if (dateFromFilter && record.date < dateFromFilter) return false;
      if (dateToFilter && record.date > dateToFilter) return false;
      const amountAbs = Math.abs(record.amount);
      const amountMin = Number(amountMinFilter.replace(",", "."));
      const amountMax = Number(amountMaxFilter.replace(",", "."));
      if (amountMinFilter && Number.isFinite(amountMin) && amountAbs < amountMin) return false;
      if (amountMaxFilter && Number.isFinite(amountMax) && amountAbs > amountMax) return false;
      if (situationFilter !== "all") {
        const situation = classifyMatchSituation(record, titleCandidatesByBankId.get(record.id));
        if (situation !== situationFilter) return false;
      }
      if (interestFilter) {
        const withInterest = (titleCandidatesByBankId.get(record.id) ?? []).some((c) =>
          candidateInterest({
            bankAmount: record.amount,
            principal: c.title.status === "baixado" ? c.title.amount : titleComparisonAmount(c.title),
            settled: c.title.status === "baixado",
            dueDate: c.title.dueDate, recordDate: record.date,
            interest: c.title.interest, fine: c.title.fine, discount: c.title.discount,
          }) !== null);
        if (!withInterest) return false;
      }
      if (searchQuery.trim()) {
        const identity = getBankAccountIdentity(record);
        const matches = matchesSearchTerm(searchQuery, [
          record.description,
          record.amount,
          formatCurrency(record.amount),
          record.bankName,
          identity.bankName,
          identity.accountId,
          ...(titleCandidatesByBankId.get(record.id) ?? []).flatMap((c) => [c.title.customerName, c.title.customerLegalName, c.title.documentNumber, c.title.customerDoc])
        ]);
        if (!matches) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === "amount_desc") {
        return b.amount - a.amount;
      }
      if (sortBy === "date_asc") {
        return a.date.localeCompare(b.date);
      }
      const aCandidates = suggestionsByBankId.get(a.id) ?? [];
      const bCandidates = suggestionsByBankId.get(b.id) ?? [];
      if ((bCandidates.length > 0) !== (aCandidates.length > 0)) {
        return bCandidates.length > 0 ? 1 : -1;
      }
      const aTopScore = aCandidates[0]?.score ?? 0;
      const bTopScore = bCandidates[0]?.score ?? 0;
      if (bTopScore !== aTopScore) return bTopScore - aTopScore;
      return b.amount - a.amount;
    });
  }, [unmatchedBank, selectedBankAccountFilter, directionFilter, natureFilter, searchQuery, sortBy, suggestionsByBankId, batchQueue, selectedBankId, bankAccountKeyFilter, dateFromFilter, dateToFilter, situationFilter, interestFilter, amountMinFilter, amountMaxFilter, titleCandidatesByBankId]);

  const filteredUnmatchedOmie = useMemo(() => {
    const filtered = unmatchedOmie.filter((record) => {
      if (directionFilter !== "all" && record.direction !== directionFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const matches = matchesSearchTerm(searchQuery, [
          record.description,
          record.documentNumber,
          record.amount,
          formatCurrency(record.amount)
        ]);
        if (!matches) return false;
      }
      return true;
    });

    const getCompatibilityRank = (record: OmieRecord): { tier: number; score: number; diff: number } => {
      if (!selectedBankRecord) {
        return { tier: 3, score: 0, diff: 0 };
      }
      const candidate = selectedBankCandidateMap.get(record.id);
      const sameDirection = record.direction === selectedBankRecord.direction;
      const diff = Math.abs(record.amount - selectedBankRecord.amount);
      const exactAmount = sameDirection && diff <= 0.01;
      const closeAmount =
        sameDirection &&
        !exactAmount &&
        (diff <= 50 || diff / Math.max(selectedBankRecord.amount, 1) <= 0.05);

      if (candidate || exactAmount) {
        return { tier: 0, score: candidate?.score ?? 100, diff };
      }
      if (closeAmount) {
        return { tier: 1, score: 0, diff };
      }
      if (sameDirection) {
        return { tier: 2, score: 0, diff };
      }
      return { tier: 3, score: 0, diff };
    };

    return [...filtered].sort((a, b) => {
      if (selectedBankRecord) {
        const rankA = getCompatibilityRank(a);
        const rankB = getCompatibilityRank(b);
        if (rankA.tier !== rankB.tier) return rankA.tier - rankB.tier;
        if (rankA.score !== rankB.score) return rankB.score - rankA.score;
        if (rankA.diff !== rankB.diff) return rankA.diff - rankB.diff;
      }
      if (sortBy === "amount_desc") {
        return b.amount - a.amount;
      }
      if (sortBy === "date_asc") {
        return a.date.localeCompare(b.date);
      }
      return b.amount - a.amount;
    });
  }, [unmatchedOmie, directionFilter, searchQuery, sortBy, selectedBankRecord, selectedBankCandidateMap]);

  const handleClearSelection = () => {
    setSelectedBankId(null);
    setSelectedOmieId(null);
    setManualJustification("");
  };

  const handleSelectAccountCard = (filter: BankAccountFilter) => {
    setSelectedBankAccountFilter(filter);
    if (selectedBankId) {
      const current = unmatchedBank.find((r) => r.id === selectedBankId);
      if (current && getBankAccountIdentity(current).key !== filter.key) {
        setSelectedBankId(null);
      }
    }
    setSelectedTab("unmatched");
  };

  const handleManualMatch = async () => {
    if (!selectedBankId || !selectedOmieId || !manualJustification.trim()) {
      setBlockingNotice("Selecione um registro bancário, um registro Omie e forneça uma justificativa formal para auditoria.");
      return;
    }

    const bankRecord = unmatchedBank.find(r => r.id === selectedBankId);
    const omieRecord = unmatchedOmie.find(r => r.id === selectedOmieId);

    if (!bankRecord || !omieRecord) {
      setBlockingNotice("Registros não encontrados na base.");
      return;
    }

    // Trava de Alçada: Divergência de valores exige perfil executivo (Diretoria/Owner)
    const isDiscrepant = Math.abs(bankRecord.amount - omieRecord.amount) > 0.01;
    if (isDiscrepant && !canApproveDiscrepancy) {
      setBlockingNotice(`Alçada de diretoria necessária: o valor do extrato (${formatCurrency(bankRecord.amount)}) difere do lançamento Omie (${formatCurrency(omieRecord.amount)}). Conciliações manuais com divergência financeira exigem autorização de diretoria (owner ou admin).`);
      return;
    }

    const updated = manualMatch(bankRecord, omieRecord, manualJustification, author);
    const updatedRecords = bankRecords.map(r => r.id === updated.id ? updated : r);
    onRecordsUpdated(updatedRecords);
    try {
      await onReconciliationDecision?.(bankRecord.id, "manual_match", omieRecord.description, manualJustification, omieRecord.evidenceId ?? omieRecord.id, omieRecord.evidenceType ?? "movement");
      try {
        await loadDecisionHistory();
        setBatchSelectionFeedback("Conciliação manual registrada e confirmada no histórico do servidor.");
      } catch {
        setBatchSelectionFeedback("A decisão foi gravada, mas a leitura do histórico falhou. Atualize a tela antes de continuar.");
      }
      setSelectedBankId(null);
      setSelectedOmieId(null);
      setManualJustification("");
      const remainingBatch = batchQueue.filter((id) => id !== bankRecord.id);
      setBatchQueue(remainingBatch);
      setSelectedBankId(remainingBatch[0] ?? null);
      setExpandedBankId(remainingBatch[0] ?? null);
    } catch (error) {
      onRecordsUpdated(bankRecords);
      setBatchSelectionFeedback(error instanceof Error ? error.message : "Não foi possível confirmar a persistência. A movimentação foi restaurada na tela.");
    }
  };

  /** Match exato contra título já liquidado no Omie: confirma a conferência
   *  (decisão + memória de raciocínio) sem gerar nova baixa. */
  const handleConfirmExactConference = async (recordId: string, title: ReceivableTitle) => {
    const bankRecord = unmatchedBank.find((r) => r.id === recordId);
    if (!bankRecord) throw new Error("Movimento não encontrado na mesa.");
    const decision = buildExactConferenceDecision(bankRecord, title);
    await onReconciliationDecision?.(
      decision.recordId, decision.decisionType, decision.counterpartLabel,
      decision.justification, decision.evidenceId, decision.evidenceType
    );
    await loadDecisionHistory();
    setBatchSelectionFeedback("Conferência exata registrada: movimento conciliado contra título já liquidado no Omie, sem nova baixa.");
    setExpandedBankId(null);
  };

  /** Conjunto DDA que fecha o movimento ao centavo. Só liquidados:
   *  conferência auditada, sem nova baixa (caminho separado). Com
   *  título aberto: alocação transacional N:1 no servidor — aberto
   *  baixa pelo saldo, liquidado só confere no conjunto, decisão e
   *  auditoria na mesma transação. Fail-closed na soma e no status;
   *  chave idempotente determinística por movimento+conjunto, retry
   *  não duplica baixa. */
  const handleConfirmDdaCandidateSet = async (recordId: string, set: DdaCandidateSet) => {
    const bankRecord = unmatchedBank.find((r) => r.id === recordId);
    if (!bankRecord) throw new Error("Movimento não encontrado na mesa.");
    if (!set.titles.length || set.titles.some((title) => title.category !== "payable")) {
      throw new Error("Conjunto DDA inválido: só títulos a pagar do Omie entram no conjunto.");
    }
    const totalMinor = set.titles.reduce((sum, title) => sum + Math.round(titleComparisonAmount(title) * 100), 0);
    if (totalMinor !== Math.round(Math.abs(bankRecord.amount) * 100)) {
      throw new Error("Conjunto DDA não fecha o valor do movimento ao centavo; confirmação bloqueada.");
    }
    const listing = set.titles
      .map((title) => `${title.customerName} · ${title.documentNumber || "sem documento"} · R$ ${titleComparisonAmount(title).toFixed(2).replace(".", ",")} · ${title.status === "baixado" ? "já liquidado" : "aberto"}`)
      .join("; ");
    if (set.confirmableAsConference) {
      await onReconciliationDecision?.(
        bankRecord.id,
        "manual_match",
        `Conjunto DDA · ${set.titles.length} título(s) Omie já liquidado(s)`,
        `Boleto DDA agregado conferido contra conjunto de ${set.titles.length} título(s) já liquidado(s) no Omie, soma exata do movimento, sem nova baixa: ${listing}.`,
        set.titles[0].id,
        "payable_title",
        set.titles.map((title) => title.id)
      );
      await loadDecisionHistory();
      setBatchSelectionFeedback("Conferência do conjunto DDA registrada: movimento conciliado contra títulos já liquidados no Omie, sem nova baixa.");
      setExpandedBankId(null);
      return;
    }
    if (!organizationId) throw new Error("Workspace não identificado para baixar o conjunto DDA.");
    const titleIds = set.titles.map((title) => title.id);
    const response = await fetch(
      `/api/reconciliation/dda-set/confirm?organizationId=${encodeURIComponent(organizationId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          movementId: bankRecord.id,
          titleIds,
          idempotencyKey: `dda-set:${bankRecord.id}:${[...titleIds].sort().join(",")}`,
          justification: `Boleto DDA agregado baixado em conjunto N:1: ${set.openCount} título(s) aberto(s) baixado(s) pelo saldo e ${set.settledCount} liquidado(s) conferido(s), soma exata do movimento ao centavo: ${listing}.`
        })
      }
    );
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const named: Record<string, string> = {
        dda_set_amount_mismatch: "O conjunto não fecha mais o valor do movimento ao centavo — sincronize os títulos e monte o conjunto de novo.",
        title_already_conferenced: "Um título do conjunto já foi conferido contra outro movimento — monte o conjunto de novo.",
        title_has_active_settlement: "Um título liquidado do conjunto já tem baixa local ativa — revisão humana necessária.",
        movement_already_decided: "Este movimento já tem decisão ativa — atualize a mesa.",
        movement_already_allocated: "Este movimento já tem baixa ativa — atualize a mesa.",
        idempotency_key_conflict: "Chave de confirmação reusada em outro conjunto — atualize a mesa e tente de novo.",
        dda_set_all_settled_use_conference: "Conjunto só de liquidados confirma como conferência, sem baixa."
      };
      throw new Error(named[payload.error] ?? "Não foi possível baixar o conjunto DDA. Nada foi baixado pela metade.");
    }
    await loadDecisionHistory().catch(() => undefined);
    onLoadOperationalData?.();
    setBatchSelectionFeedback(
      payload.result?.idempotent
        ? "Conjunto DDA já estava baixado: confirmação idempotente, nenhuma baixa duplicada."
        : `Conjunto DDA baixado: ${set.openCount} título(s) aberto(s) baixado(s)${set.settledCount ? ` e ${set.settledCount} liquidado(s) conferido(s) no conjunto` : ""}, movimento conciliado.`
    );
    setExpandedBankId(null);
  };

  /** Conferências em blocos no servidor com progresso visível; sem o
   *  executor em bloco, cai para item a item. Retomar não duplica: o
   *  preparador recalculado só traz o que ainda está pendente. */
  const runConferirPlan = async (
    plan: BatchMatchPlan,
    process?: { emit: (fn: (s: BatchProcessState) => BatchProcessState) => void; pause: BatchPauseControl }
  ) => {
    const itemExecutor = async (item: BatchMatchItem) => {
      const decision = buildExactConferenceDecision(item.record, item.title);
      await onReconciliationDecision?.(
        decision.recordId, decision.decisionType, decision.counterpartLabel,
        decision.justification, decision.evidenceId, decision.evidenceType
      );
    };
    const progress = (done: number, total: number) => {
      setBatchSelectionFeedback(`Registrando conferências… ${done} de ${total}. Não feche a tela.`);
      process?.emit((s) => updateBatchStep(s, "conferencias", { done, status: process.pause.paused ? "pausado" : "executando" }));
    };
    progress(0, plan.items.length);
    if (!onReconciliationDecisionsBatch) return runBatchMatchPlan(plan, itemExecutor, progress);
    return runBatchMatchPlanChunked(plan, async (items) => {
      await onReconciliationDecisionsBatch(items.map((item) => {
        const decision = buildExactConferenceDecision(item.record, item.title);
        return {
          recordId: decision.recordId, counterpartLabel: decision.counterpartLabel,
          justification: decision.justification, erpMovementId: decision.evidenceId,
          evidenceType: decision.evidenceType
        };
      }));
    }, itemExecutor, progress, 100, process?.pause.waitIfPaused);
  };

  /** Lote de matches confirmado na prévia: conferir registra decisão sem
   *  baixa; baixar/sugestão baixa item a item. Um erro não trava o lote. */
  const handleConfirmBatchMatchPlan = async (plan: BatchMatchPlan): Promise<string> => {
    let results;
    if (plan.kind === "conferir") {
      results = await runConferirPlan(plan);
      await loadDecisionHistory().catch(() => undefined);
    } else {
      if (!onConfirmBatchTitleSettlements) throw new Error("Baixa em lote não está disponível neste workspace.");
      const settled = await onConfirmBatchTitleSettlements(
        plan.items.map((item) => ({ titleId: item.title.id, statementRecordId: item.record.id }))
      );
      const byTitle = new Map(settled.map((r) => [r.titleId, r]));
      results = plan.items.map((item) => {
        const result = byTitle.get(item.title.id);
        return { recordId: item.record.id, titleId: item.title.id, ok: Boolean(result?.ok), error: result?.error };
      });
    }
    const summary = batchMatchSummary(plan, results);
    setBatchSelectionFeedback(summary);
    return summary;
  };

  /** Preparador confirmado: uma aprovação executa conferências, baixas e
   *  reconhecimento de agregados simultaneamente, cada decisão gravada
   *  individualmente. Revisão humana nunca entra. */
  const handleConfirmBatchPreparer = async (
    preparer: BatchPreparer,
    process?: { emit: (fn: (s: BatchProcessState) => BatchProcessState) => void; pause: BatchPauseControl }
  ): Promise<string> => {
    process?.emit(() => initialBatchProcess(preparer));
    const results = await runBatchPreparer(preparer, {
      conferir: (plan) => runConferirPlan(plan, process),
      baixar: async (items) => {
        if (!onConfirmBatchTitleSettlements) throw new Error("Baixa em lote não está disponível neste workspace.");
        const settled = await onConfirmBatchTitleSettlements(
          items.map((item) => ({ titleId: item.title.id, statementRecordId: item.record.id }))
        );
        const byTitle = new Map(settled.map((r) => [r.titleId, r]));
        return items.map((item) => {
          const result = byTitle.get(item.title.id);
          return { recordId: item.record.id, titleId: item.title.id, ok: Boolean(result?.ok), error: result?.error };
        });
      },
      reconhecerAgregados: async (records) => {
        // Bloco de 500 com naturezas mistas é o caso normal; a rota julga
        // item a item. Bloco que falha não derruba os próximos, e só o
        // que entrou muda na tela. Retomar recalcula os pendentes.
        const okIds: string[] = [];
        const errors: string[] = [];
        for (let i = 0; i < records.length; i += 500) {
          await process?.pause.waitIfPaused();
          const chunk = records.slice(i, i + 500);
          try {
            const res = await fetch(`/api/reconciliation/aggregate-trail?organizationId=${encodeURIComponent(organizationId ?? "")}`, {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ recordIds: chunk.map((r) => r.id), decision: "acknowledge", justification: "Preparador de lotes: agregado reconhecível dentro dos padrões." })
            });
            const payload = await res.json().catch(() => ({}));
            if (!res.ok || !Array.isArray(payload.okIds)) {
              errors.push(`Bloco de ${chunk.length} agregados recusado (${payload.error ?? res.status}). Nada entrou nesse bloco; retomar não duplica.`);
            } else {
              okIds.push(...payload.okIds);
              for (const failure of Array.isArray(payload.failures) ? payload.failures : []) {
                const record = chunk.find((r) => r.id === failure.recordId);
                errors.push(`${record?.description ?? failure.recordId}: ${failure.error}`);
              }
            }
          } catch {
            errors.push(`Bloco de ${chunk.length} agregados sem resposta do servidor. Retomar não duplica.`);
          }
          process?.emit((s) => updateBatchStep(s, "reconhecimentos", {
            done: Math.min(i + chunk.length, records.length),
            status: process.pause.paused ? "pausado" : "executando"
          }));
        }
        const ids = new Set(okIds);
        onRecordsUpdated(bankRecords.map((r) => ids.has(r.id)
          ? { ...r, status: "ignorado" as const, category: `${AGGREGATE_CATEGORY_PREFIX}: ${classifyMovementNature(r.description)}` }
          : r));
        return { okIds, errors };
      }
    }, {
      waitIfPaused: process?.pause.waitIfPaused,
      onStep: (step, phase, errors) => process?.emit((s) => updateBatchStep(s, step, phase === "inicio"
        ? { status: "executando" }
        : {
            status: errors.length ? "com_erros" : "concluido",
            done: s.steps.find((x) => x.id === step)?.total ?? 0,
            errors: errors.slice(0, 5)
          }))
    });
    await loadDecisionHistory().catch(() => undefined);
    const summary = batchPreparerSummary(preparer, results);
    process?.emit((s) => finishBatchProcess(s, summary));
    setBatchSelectionFeedback(summary);
    return summary;
  };

  const handleUnmatch = async (bankId: string) => {
    const bankRecord = bankRecords.find(r => r.id === bankId);
    if (!bankRecord) return;
    const updated = unmatchRecord(bankRecord, author);
    onRecordsUpdated(bankRecords.map(r => r.id === updated.id ? updated : r));
    try {
      await onReconciliationDecision?.(bankId, "unmatch");
      try {
        await loadDecisionHistory();
        setBatchSelectionFeedback("Desconciliação registrada no histórico do servidor.");
      } catch {
        setBatchSelectionFeedback("A reversão da correspondência foi gravada, mas a leitura do histórico falhou. Atualize a tela.");
      }
    } catch (error) {
      onRecordsUpdated(bankRecords);
      setBatchSelectionFeedback(error instanceof Error ? error.message : "Não foi possível confirmar a desconciliação. O estado anterior foi restaurado.");
    }
  };

  const handleOmieFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || (!onImportOmieRecords && !onImportOmieRecordsPersist)) return;
    try {
      const text = await file.text();
      const result = parseOmieMovementsCsv(text);
      if (!result.records.length) {
        setOmieImportFeedback(result.errors[0] || "Nenhum lançamento Omie reconhecido no arquivo.");
        return;
      }
      if (onImportOmieRecordsPersist) await onImportOmieRecordsPersist(result.records);
      else onImportOmieRecords?.(result.records);
      setOmieImportFeedback(`${result.records.length} lançamento(s) Omie importado(s) e enviados para persistência.`);
    } catch (error) {
      setOmieImportFeedback(error instanceof Error ? error.message : "Falha ao importar o arquivo Omie. Nenhuma confirmação foi emitida.");
    }
  };

  const bankAccountOptions = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    for (const record of unmatchedBank) {
      const identity = getBankAccountIdentity(record);
      const current = map.get(identity.key);
      if (current) current.count += 1;
      else map.set(identity.key, { key: identity.key, label: `${identity.bankName} · ${identity.accountId}`, count: 1 });
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [unmatchedBank]);
  const clearDeskFilters = () => {
    setSearchQuery(""); setDirectionFilter("all"); setNatureFilter("all");
    setBankAccountKeyFilter("all"); setDateFromFilter(""); setDateToFilter("");
    setSituationFilter("all"); setInterestFilter(false); setAmountMinFilter(""); setAmountMaxFilter("");
    setSelectedBankAccountFilter(null);
  };

  return {
    author,
    role,
    bankRecords,
    omieRecords: reconciliationOmieRecords,
    titleEvidenceError,
    selectedTab, setSelectedTab, blockingNotice, setBlockingNotice,
    selectedBankId, setSelectedBankId,
    selectedOmieId, setSelectedOmieId,
    expandedBankId, setExpandedBankId,
    manualJustification, setManualJustification,
    omieImportFeedback, setOmieImportFeedback,
    batchQueue, setBatchQueue, batchSelectionFeedback, setBatchSelectionFeedback,
    selectedBankAccountFilter, setSelectedBankAccountFilter,
    searchQuery, setSearchQuery,
    directionFilter, setDirectionFilter, natureFilter, setNatureFilter,
    sortBy, setSortBy,
    bankAccountKeyFilter, setBankAccountKeyFilter, bankAccountOptions,
    dateFromFilter, setDateFromFilter, dateToFilter, setDateToFilter,
    situationFilter, setSituationFilter, interestFilter, setInterestFilter,
    amountMinFilter, setAmountMinFilter, amountMaxFilter, setAmountMaxFilter,
    clearDeskFilters,
    omieInputRef, titlesInputRef,
    canMatch, canApproveDiscrepancy, roleMeta,
    matched, unmatchedBank, unmatchedOmie,
    suggestionsByBankId, internalTransfers, suggestedTransfers, ambiguousTransfers,
    accountTotals, kpis,
    selectedBankRecord, selectedOmieRecord, selectedBankCandidateMap,
    filteredUnmatchedBank, filteredUnmatchedOmie,
    decisionHistory, isLoadingDecisionHistory, decisionHistoryError, loadDecisionHistory,
    titles, matches, matchStats, proofs,
    titleMatchesByBankId, titleCandidatesByBankId,
    onConfirmSettlementInSession, onConfirmSingleTitleSettlement, onExportBatchSettlement,
    onLoadOperationalData, onSyncOmieTitles, isSyncingOmie, omieApiSyncAvailable,
    handleClearSelection, handleSelectAccountCard, handleManualMatch, handleConfirmExactConference, handleConfirmDdaCandidateSet, handleConfirmBatchMatchPlan, handleConfirmBatchPreparer, handleUnmatch, handleOmieFile
  };
}

export type ConciliacaoCtx = ReturnType<typeof useConciliacao>;
