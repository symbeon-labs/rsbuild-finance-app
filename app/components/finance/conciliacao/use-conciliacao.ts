"use client";

import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  FinancialRecord,
  OmieRecord,
  matchRecords,
  manualMatch,
  unmatchRecord,
  formatCurrency,
  parseOmieMovementsCsv
} from "@/lib/finance";
import { detectInternalTransfers } from "@/lib/internal-transfers";
import { suggestOmieCandidates, type OmieCandidate } from "@/lib/reconciliation-suggestions";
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
  type TitleCandidateMatch
} from "./shared";
import type { ReconciliationMatch } from "@/lib/reconciliation";

const EMPTY_BANK_IDS: string[] = [];

export function useConciliacao(props: ConciliacaoViewProps) {
  const {
    bankRecords,
    omieRecords,
    author,
    role,
    onRecordsUpdated,
    onImportOmieRecords,
    onImportOmieRecordsPersist,
    onReconciliationDecision,
    initialSelectedBankIds = EMPTY_BANK_IDS,
    titles = [],
    matches = [],
    matchStats,
    proofs = [],
    onConfirmSettlementInSession,
    onConfirmSingleTitleSettlement,
    onExportBatchSettlement,
    onLoadOperationalData,
    onSyncOmieTitles,
    isSyncingOmie = false
  } = props;
  const [selectedTab, setSelectedTab] = useState<"summary" | "matched" | "unmatched" | "transfers" | "titulos">("summary");
  const [blockingNotice, setBlockingNotice] = useState("");
  const [selectedBankId, setSelectedBankId] = useState<string | null>(null);
  const [selectedOmieId, setSelectedOmieId] = useState<string | null>(null);
  const [expandedBankId, setExpandedBankId] = useState<string | null>(null);
  const [manualJustification, setManualJustification] = useState("");
  const [omieImportFeedback, setOmieImportFeedback] = useState("");
  const [batchQueue, setBatchQueue] = useState<string[]>([]);
  const [batchSelectionFeedback, setBatchSelectionFeedback] = useState("");
  const [selectedBankAccountFilter, setSelectedBankAccountFilter] = useState<BankAccountFilter | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [directionFilter, setDirectionFilter] = useState<"all" | "entrada" | "saída">("all");
  const [sortBy, setSortBy] = useState<"suggestions" | "amount_desc" | "date_asc">("suggestions");
  const omieInputRef = useRef<HTMLInputElement>(null);
  const titlesInputRef = useRef<HTMLInputElement>(null);
  const canMatch = canPerformManualMatch(role);
  const canApproveDiscrepancy = canApproveDiscrepantMatch(role);
  const roleMeta = getRoleMetadata(role);

  const matchResults = useMemo(() => {
    return matchRecords(bankRecords, omieRecords, author);
  }, [bankRecords, omieRecords, author]);

  const { matched, unmatchedBank, unmatchedOmie } = matchResults;

  useEffect(() => {
    if (!initialSelectedBankIds.length) {
      setBatchQueue([]);
      setBatchSelectionFeedback("");
      return;
    }
    const pendingIds = initialSelectedBankIds.filter((id) => unmatchedBank.some((record) => record.id === id));
    const matchedCount = initialSelectedBankIds.length - pendingIds.length;
    setBatchQueue(pendingIds);
    setSelectedBankId(pendingIds[0] ?? null);
    setSelectedOmieId(null);
    setManualJustification("");
    setSelectedTab("unmatched");
    setBatchSelectionFeedback(pendingIds.length
      ? `${pendingIds.length} de ${initialSelectedBankIds.length} movimentação(ões) selecionada(s) aguardam conciliação.${matchedCount ? ` ${matchedCount} já possuem correspondência automática ou não estão mais pendentes.` : ""}`
      : `Nenhuma das ${initialSelectedBankIds.length} movimentação(ões) selecionadas está pendente nesta visão. Verifique filtros, período ou correspondências automáticas.`);
  }, [initialSelectedBankIds, unmatchedBank]);

  const suggestionsByBankId = useMemo(() => {
    const map = new Map<string, OmieCandidate[]>();
    for (const record of unmatchedBank) {
      const candidates = suggestOmieCandidates(record, unmatchedOmie, { limit: 3 });
      if (candidates.length) map.set(record.id, candidates);
    }
    return map;
  }, [unmatchedBank, unmatchedOmie]);

  // Mapeamento de matches de títulos existentes por id do registro bancário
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

  // Candidatos de títulos Omie (Receber/Pagar) por extrato bancário pendente
  const titleCandidatesByBankId = useMemo(() => {
    const map = new Map<string, TitleCandidateMatch[]>();
    if (!titles.length) return map;

    const openTitles = titles.filter((t) => t.status !== "baixado");

    for (const bankRecord of unmatchedBank) {
      // 1. Matches formais do motor de títulos
      const exacts = titleMatchesByBankId.get(bankRecord.id);
      if (exacts && exacts.length > 0) {
        map.set(
          bankRecord.id,
          exacts.map((m) => ({
            title: m.title,
            confidence: m.confidence,
            amountDifference: m.amountDifference,
            notes: m.notes
          }))
        );
        continue;
      }

      // 2. Heurística direta por valor e direção para extratos pendentes
      const isBankCredit = bankRecord.amount > 0 || bankRecord.direction === "entrada";
      const candidates: TitleCandidateMatch[] = [];

      for (const title of openTitles) {
        const isPayable = title.category === "payable";
        if (isBankCredit === isPayable) continue;

        const bankAbs = Math.abs(bankRecord.amount);
        const titleAmount = title.balance ?? title.amount;
        const diff = Math.abs(bankAbs - titleAmount);

        if (diff < 0.01) {
          candidates.push({
            title,
            confidence: "exato",
            amountDifference: 0,
            notes: ["Valor idêntico ao saldo do título"]
          });
        } else if (diff <= Math.max(5.0, titleAmount * 0.05)) {
          candidates.push({
            title,
            confidence: "aproximado",
            amountDifference: bankAbs - titleAmount,
            notes: [`Diferença de valor: ${formatCurrency(bankAbs - titleAmount)}`]
          });
        }
      }

      if (candidates.length > 0) {
        candidates.sort((a, b) => {
          if (a.confidence === "exato" && b.confidence !== "exato") return -1;
          if (b.confidence === "exato" && a.confidence !== "exato") return 1;
          return Math.abs(a.amountDifference) - Math.abs(b.amountDifference);
        });
        map.set(bankRecord.id, candidates.slice(0, 3));
      }
    }

    return map;
  }, [titles, unmatchedBank, titleMatchesByBankId]);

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
      if (record.status === "conciliado") {
        totals[key].matched += record.amount;
      } else {
        totals[key].unmatched += record.amount;
        totals[key].unmatchedCount += 1;
      }
    }

    return totals;
  }, [bankRecords]);

  const kpis = useMemo(() => {
    const totalBankCount = bankRecords.length;
    const matchedCount = matched.length;
    const matchedPercentage = totalBankCount > 0 ? Math.round((matchedCount / totalBankCount) * 100) : 0;
    const matchedAmount = matched.reduce((acc, item) => acc + item.bankRecord.amount, 0);
    const unmatchedBankAmount = unmatchedBank.reduce((acc, item) => acc + item.amount, 0);
    const suggestedCount = suggestionsByBankId.size;
    const titlesCount = titles.length;
    const titlesReadyCount = matchStats?.ready.length ?? 0;
    const titlesReadyAmount = matchStats?.totalReadyAmount ?? 0;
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
      titlesSuggestedCount
    };
  }, [bankRecords.length, matched, unmatchedBank, suggestionsByBankId.size, internalTransfers.length, suggestedTransfers.length, titles.length, matchStats, titleCandidatesByBankId.size]);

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
    const filtered = unmatchedBank.filter((record) => {
      if (selectedBankAccountFilter) {
        const identity = getBankAccountIdentity(record);
        if (identity.key !== selectedBankAccountFilter.key) return false;
      }
      if (directionFilter !== "all" && record.direction !== directionFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const identity = getBankAccountIdentity(record);
        const matches = matchesSearchTerm(searchQuery, [
          record.description,
          record.amount,
          formatCurrency(record.amount),
          record.bankName,
          identity.bankName,
          identity.accountId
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
  }, [unmatchedBank, selectedBankAccountFilter, directionFilter, searchQuery, sortBy, suggestionsByBankId]);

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
      await onReconciliationDecision?.(bankRecord.id, "manual_match", omieRecord.description, manualJustification);
      setBatchSelectionFeedback("Conciliação manual registrada e confirmada no servidor.");
      setSelectedBankId(null);
      setSelectedOmieId(null);
      setManualJustification("");
      const remainingBatch = batchQueue.filter((id) => id !== bankRecord.id);
      setBatchQueue(remainingBatch);
      setSelectedBankId(remainingBatch[0] ?? null);
    } catch (error) {
      onRecordsUpdated(bankRecords);
      setBatchSelectionFeedback(error instanceof Error ? error.message : "Não foi possível confirmar a persistência. A movimentação foi restaurada na tela.");
    }
  };

  const handleUnmatch = async (bankId: string) => {
    const bankRecord = bankRecords.find(r => r.id === bankId);
    if (!bankRecord) return;
    const updated = unmatchRecord(bankRecord, author);
    onRecordsUpdated(bankRecords.map(r => r.id === updated.id ? updated : r));
    try {
      await onReconciliationDecision?.(bankId, "unmatch");
      setBatchSelectionFeedback("Desconciliação registrada e confirmada no servidor.");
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

  return {
    author,
    bankRecords,
    omieRecords,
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
    suggestionsByBankId, internalTransfers, suggestedTransfers, ambiguousTransfers,
    accountTotals, kpis,
    selectedBankRecord, selectedOmieRecord, selectedBankCandidateMap,
    filteredUnmatchedBank, filteredUnmatchedOmie,
    titles, matches, matchStats, proofs,
    titleMatchesByBankId, titleCandidatesByBankId,
    onConfirmSettlementInSession, onConfirmSingleTitleSettlement, onExportBatchSettlement,
    onLoadOperationalData, onSyncOmieTitles, isSyncingOmie,
    handleClearSelection, handleSelectAccountCard, handleManualMatch, handleUnmatch, handleOmieFile
  };
}

export type ConciliacaoCtx = ReturnType<typeof useConciliacao>;
