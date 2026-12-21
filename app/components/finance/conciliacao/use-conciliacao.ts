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
  type TitleCandidateMatch,
  type ReconciliationDecisionHistoryItem
} from "./shared";
import type { ReconciliationMatch } from "@/lib/reconciliation";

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
    initialSelectedBankIds = EMPTY_BANK_IDS,
    isLoadingBankRecords = false,
    titles = [],
    matches = [],
    matchStats,
    proofs = [],
    onConfirmSettlementInSession,
    onConfirmSingleTitleSettlement,
    onExportBatchSettlement,
    onLoadOperationalData,
    onSyncOmieTitles,
    isSyncingOmie = false,
    omieApiSyncAvailable = true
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
  const [decisionHistory, setDecisionHistory] = useState<ReconciliationDecisionHistoryItem[]>([]);
  const [isLoadingDecisionHistory, setIsLoadingDecisionHistory] = useState(true);
  const [decisionHistoryError, setDecisionHistoryError] = useState("");
  const [titleEvidence, setTitleEvidence] = useState<OmieRecord[]>([]);
  const [titleEvidenceError, setTitleEvidenceError] = useState("");
  const [selectedBankAccountFilter, setSelectedBankAccountFilter] = useState<BankAccountFilter | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [directionFilter, setDirectionFilter] = useState<"all" | "entrada" | "saída">("all");
  const [sortBy, setSortBy] = useState<"suggestions" | "amount_desc" | "date_asc">("suggestions");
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
  // O status de financial_records permanece independente e não é usado para inferir match.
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
          matchAuthor: decision.actorId ?? "sistema",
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

  const unmatchedBank = useMemo(
    () => bankRecords.filter((record) => !activeBankRecordIds.has(record.id)),
    [bankRecords, activeBankRecordIds]
  );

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

    const openTitles = titles.filter((t) => t.status !== "cancelado"); // baixados do histórico também conferem extrato passado

    for (const bankRecord of unmatchedBank) {
      // 1. Matches formais do motor de títulos
      const exacts = titleMatchesByBankId.get(bankRecord.id)?.filter(
        (match) => match.title.status !== "cancelado"
      );
      if (exacts && exacts.length > 0) {
        map.set(
          bankRecord.id,
          exacts.map((m) => ({
            title: m.title,
            confidence: m.confidence,
            amountDifference: m.amountDifference,
            notes: m.notes,
            evidence: m.notes
          }))
        );
        continue;
      }

      // 2. Sugestão por direção, contraparte/documento e data.
      const isBankCredit = bankRecord.amount > 0 || bankRecord.direction === "entrada";
      const candidates: TitleCandidateMatch[] = [];

      const normalizeIdentity = (value: string) => value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase("pt-BR")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
      const description = normalizeIdentity(bankRecord.description);
      const movementDate = Date.parse(`${bankRecord.date}T00:00:00Z`);

      for (const title of openTitles) {
        const isPayable = title.category === "payable";
        if (isBankCredit === isPayable) continue;

        const document = normalizeIdentity(title.documentNumber).replace(/\s+/g, "");
        const ourNumber = normalizeIdentity(title.ourNumber ?? "").replace(/\s+/g, "");
        const descriptionCompact = description.replace(/\s+/g, "");
        const documentMatch = document.length >= 4 && descriptionCompact.includes(document);
        const ourNumberMatch = ourNumber.length >= 4 && descriptionCompact.includes(ourNumber);
        const ignored = new Set(["ltda", "eireli", "alimentos", "comercio", "atacado", "varejo", "distribuidora"]);
        const identityTokens = normalizeIdentity(title.customerName)
          .split(/\s+/)
          .filter((token) => token.length >= 4 && !ignored.has(token));
        const descriptionTokens = new Set(description.split(/\s+/));
        const matchedIdentityTokens = identityTokens.filter((token) => descriptionTokens.has(token));
        const counterpartyMatch = matchedIdentityTokens.length >= 2 || matchedIdentityTokens.some((token) => token.length >= 8);
        if (!documentMatch && !ourNumberMatch && !counterpartyMatch) continue;

        const dueDate = Date.parse(`${title.dueDate}T00:00:00Z`);
        const daysFromDue = Math.abs(movementDate - dueDate) / 86_400_000;
        if (!Number.isFinite(daysFromDue) || daysFromDue > 14) continue;

        const bankAbs = Math.abs(bankRecord.amount);
        const titleAmount = title.balance ?? title.amount;
        const diff = Math.abs(bankAbs - titleAmount);

        if (diff < 0.01) {
          candidates.push({
            title,
            confidence: "exato",
            amountDifference: 0,
            notes: ["Valor idêntico ao saldo do título"],
            evidence: [documentMatch ? "Documento" : ourNumberMatch ? "Nosso número" : "Contraparte", "Direção compatível", "Vencimento até 14 dias", "Valor exato"]
          });
        } else if ((documentMatch || ourNumberMatch || counterpartyMatch) && diff <= Math.max(5.0, titleAmount * 0.05)) {
          candidates.push({
            title,
            confidence: "aproximado",
            amountDifference: bankAbs - titleAmount,
            notes: [`Diferença de valor: ${formatCurrency(bankAbs - titleAmount)}`],
            evidence: [documentMatch ? "Documento" : ourNumberMatch ? "Nosso número" : "Contraparte", "Direção compatível", "Vencimento até 14 dias", "Valor aproximado"]
          });
        }
      }

      if (candidates.length > 0) {
        candidates.sort((a, b) => {
          if (a.confidence === "exato" && b.confidence !== "exato") return -1;
          if (b.confidence === "exato" && a.confidence !== "exato") return 1;
          return Math.abs(a.amountDifference) - Math.abs(b.amountDifference);
        });
        // Mostrar apenas o melhor título relacionado a este movimento.
        // Se houver empate na evidência financeira, exigir revisão manual.
        const best = candidates[0];
        const tied = candidates.filter((candidate) =>
          candidate.confidence === best.confidence &&
          Math.abs(candidate.amountDifference) === Math.abs(best.amountDifference)
        );
        if (tied.length === 1) {
          map.set(bankRecord.id, [best]);
        } else if (tied.length > 1) {
          // Em caso de empate, mostrar todos os candidatos para revisão manual
          map.set(bankRecord.id, tied.slice(0, 3));
        }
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
      if (activeBankRecordIds.has(record.id)) {
        totals[key].matched += record.amount;
      } else {
        totals[key].unmatched += record.amount;
        totals[key].unmatchedCount += 1;
      }
    }

    return totals;
  }, [bankRecords, activeBankRecordIds]);

  const kpis = useMemo(() => {
    const totalBankCount = bankRecords.length;
    const matchedCount = matched.length;
    const matchedPercentage = totalBankCount > 0 ? Math.round((matchedCount / totalBankCount) * 100) : 0;
    const matchedAmount = matched.reduce((acc, item) => acc + item.bankRecord.amount, 0);
    const unmatchedBankAmount = unmatchedBank.reduce((acc, item) => acc + item.amount, 0);
    const suggestedCount = Math.max(suggestionsByBankId.size, titleCandidatesByBankId.size);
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
  }, [unmatchedBank, selectedBankAccountFilter, directionFilter, searchQuery, sortBy, suggestionsByBankId, batchQueue, selectedBankId]);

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
    directionFilter, setDirectionFilter,
    sortBy, setSortBy,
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
    handleClearSelection, handleSelectAccountCard, handleManualMatch, handleUnmatch, handleOmieFile
  };
}

export type ConciliacaoCtx = ReturnType<typeof useConciliacao>;
