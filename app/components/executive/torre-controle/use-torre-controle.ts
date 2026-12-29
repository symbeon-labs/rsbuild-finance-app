"use client";

import { useEffect, useMemo, useState } from "react";
import { formatCurrency } from "@/lib/finance";
import { ReceivableTitle } from "@/lib/reconciliation";
import { OmieIntegrationStatus } from "@/app/components/admin/omie-integration-card";
import { computeCashFlowProjection, PayableTitleInput } from "@/lib/cash-flow";
import { buildControllershipSummary, ControllershipAuditInput } from "@/lib/controllership";
import { summarizeBankMovementsByAccount } from "@/lib/executive-bank-distribution";
import { isOmieApiSyncEnabledForSlug } from "@/lib/workspace-module-access";
import type { TorreControleViewProps, TorreSubTab } from "./types";

export function useTorreControle({
  organizationId = "",
  organizationSlug = "",
  companyName = "RSBUILD Inovação",
  isDirector = false,
  canManageIntegration = false,
  currentUserEmail,
  isPlatformAdministrator = false,
  records,
  totals,
  titles,
  matches,
  proofs,
  deliveryMetrics,
  evaluations,
  orders,
  hubAcaiMetrics,
  opsStats,
  opsStatsLoading,
  onNavigateToTab
}: TorreControleViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<TorreSubTab>("estrategia");
  const [copiedMemo, setCopiedMemo] = useState(false);
  const [omieStatus, setOmieStatus] = useState<OmieIntegrationStatus | null>(null);
  const [auditEvents, setAuditEvents] = useState<ControllershipAuditInput[]>([]);

  const canAdminIntegration = canManageIntegration || isDirector;
  const omieApiSyncAvailable = isOmieApiSyncEnabledForSlug(organizationSlug);

  // Contexto operacional (Hub Açaí vs RSBUILD / Indústria)
  const isHubAcai = useMemo(
    () => companyName.toLowerCase().includes("açaí") || companyName.toLowerCase().includes("acai"),
    [companyName]
  );

  useEffect(() => {
    if (!canAdminIntegration || !organizationId) return;
    let active = true;
    fetch(`/api/organization-integrations?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" })
      .then(async (r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.integrations) return;
        const omie = data.integrations.find((item: OmieIntegrationStatus) => item.provider === "omie");
        if (omie) setOmieStatus(omie);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [organizationId, canAdminIntegration]);

  // Busca eventos de auditoria para o Painel de Controladoria
  useEffect(() => {
    if (!organizationId) return;
    let active = true;
    fetch(`/api/audit-events?organizationId=${encodeURIComponent(organizationId)}&limit=100`, { cache: "no-store" })
      .then(async (r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active) return;
        const events: ControllershipAuditInput[] = Array.isArray(data?.events) ? data.events : [];
        setAuditEvents(events);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [organizationId]);

  // Todos os registros exigem revisão humana; metadados completos não autenticam a evidência.
  const documentaryReviewCount = evaluations.length;
  const incompleteEvidenceCount = evaluations.filter((e) => e.risk !== "metadata_complete").length;

  // Prontos para baixa: mesma fonte única da Central/mesa (opsStats).
  // Sem opsStats (prévia), cai para as correspondências da sessão.
  const readySettlements = opsStats
    ? (Number.isFinite(opsStats.readyToSettleCount) ? Math.max(0, Math.round(opsStats.readyToSettleCount)) : 0)
    : matches.filter((m) => m.suggestedStatus === "pronto_para_baixa").length;

  // Separação entre recebíveis e contas a pagar em aberto
  const { receivableTitles, payableTitles } = useMemo(() => {
    const receivables: ReceivableTitle[] = [];
    const payables: PayableTitleInput[] = [];

    for (const t of titles) {
      if (t.status === "baixado") continue;
      if (t.category === "payable") {
        payables.push({
          id: t.id,
          amount: t.amount,
          dueDate: t.dueDate,
          status: t.status === "cancelado" ? "cancelado" : "pendente",
          supplierName: t.customerName
        });
      } else {
        receivables.push(t);
      }
    }

    return { receivableTitles: receivables, payableTitles: payables };
  }, [titles]);

  // Cálculo modular do healthScore ponderado pelas fontes disponíveis no tenant
  const { healthScore, scoreCompositionText } = useMemo(() => {
    const components: Array<{ label: string; score: number; weight: number }> = [];

    if (records.length > 0) {
      const liquidityScore =
        totals.balance >= 0
          ? Math.min(100, 75 + (totals.incoming > 0 ? Math.round((totals.balance / totals.incoming) * 25) : 0))
          : Math.max(10, 50 - Math.round((Math.abs(totals.balance) / Math.max(1, totals.incoming)) * 40));
      components.push({ label: "liquidez dos extratos", score: liquidityScore, weight: 0.25 });
    }

    if (titles.length > 0 && records.length > 0) {
      const reconcilRate = Math.round((readySettlements / titles.length) * 100);
      components.push({ label: "correspondência de títulos", score: reconcilRate, weight: 0.35 });
    }

    if (proofs.length > 0) {
      components.push({ label: "cobertura de comprovantes", score: deliveryMetrics.coverageRate, weight: 0.4 });
    }

    if (isHubAcai && orders.length > 0) {
      const logisticsEfficiency = Math.min(100, hubAcaiMetrics.hrOccupancy);
      components.push({ label: "ocupação estimada da frota", score: logisticsEfficiency, weight: 0.25 });
    }

    const finiteComponents = components.filter((c) => Number.isFinite(c.score) && Number.isFinite(c.weight));
    if (finiteComponents.length === 0) {
      return {
        healthScore: null,
        scoreCompositionText:
          "Indicador experimental — importe extratos ou títulos para calcular."
      };
    }

    const totalWeight = finiteComponents.reduce((sum, c) => sum + c.weight, 0);
    const weightedSum = finiteComponents.reduce((sum, c) => sum + c.score * c.weight, 0);
    const score = Math.max(0, Math.min(100, Math.round(weightedSum / totalWeight)));

    const breakdown = finiteComponents
      .map((c) => `${c.label} (${Math.round((c.weight / totalWeight) * 100)}%)`)
      .join(", ");

    return {
      healthScore: score,
      scoreCompositionText: `Indicador experimental (${breakdown}) — pesos provisórios, não é KPI oficial.`
    };
  }, [records.length, totals.balance, totals.incoming, titles.length, readySettlements, proofs.length, deliveryMetrics.coverageRate, isHubAcai, orders.length, hubAcaiMetrics.hrOccupancy]);

  // Curva de Sabores Vendidos no WhatsApp (Hub Açaí)
  const flavorsBreakdown = useMemo(() => {
    const counts: Record<string, { boxes: number; revenue: number }> = {};
    orders.forEach((ord) => {
      ord.items.forEach((item) => {
        if (!counts[item.flavor]) {
          counts[item.flavor] = { boxes: 0, revenue: 0 };
        }
        counts[item.flavor].boxes += item.boxesTotal || item.quantity;
        counts[item.flavor].revenue += item.totalAmount;
      });
    });
    return Object.entries(counts)
      .map(([flavor, data]) => ({ flavor, ...data }))
      .sort((a, b) => b.boxes - a.boxes);
  }, [orders]);

  // Distribuição de Títulos por Banco (para RSBUILD e Indústria)
  // Extratos: financial_records.account_id é a única chave de atribuição.
  const bankDistribution = useMemo(
    () => summarizeBankMovementsByAccount(records),
    [records]
  );

  // Síntese calculada a partir dos dados disponíveis
  // Cockpit Matinal & Liquidez Real (Requisitos Mundo do Sabor / Gestão Raquel)
  const morningCockpit = useMemo(() => {
    const payableAmount = payableTitles.reduce((acc, p) => acc + (Number.isFinite(p.amount) ? p.amount : 0), 0);
    const payableCount = payableTitles.length;
    return {
      payableAmount,
      payableCount,
      readySettlements,
      atRiskProtestAmount: deliveryMetrics.atRiskProtestAmount,
      documentaryReviewCount,
    };
  }, [payableTitles, readySettlements, deliveryMetrics.atRiskProtestAmount, documentaryReviewCount]);

  const liquidityClassification = useMemo(() => {
    let operationalFree = 0; // Itaú, Safra, Inter, Cora, Caixinha
    let strategicReserve = 0; // XP
    let lockedFinancing = 0;  // BNB, Financiamento, L2P

    if (records.length > 0) {
      records.forEach((record) => {
        const name = (record.bankName || record.source || "").toLowerCase();
        const raw = Number.isFinite(record.amount) ? record.amount : 0;
        const amount = record.direction === "entrada" ? raw : -raw;
        if (name.includes("bnb") || name.includes("nordeste") || name.includes("financiamento") || name.includes("l2p") || name.includes("23713") || name.includes("9938")) {
          lockedFinancing += amount;
        } else if (name.includes("xp") || name.includes("invest") || name.includes("aplicação") || name.includes("reserva")) {
          strategicReserve += amount;
        } else {
          operationalFree += amount;
        }
      });
    }

    const total = operationalFree + strategicReserve + lockedFinancing;
    if (total === 0 && totals.balance !== 0) {
      operationalFree = totals.balance;
    }

    const freeBase = Math.max(0, operationalFree);
    const reserveBase = Math.max(0, strategicReserve);
    const lockedBase = Math.max(0, lockedFinancing);
    const sumPositive = freeBase + reserveBase + lockedBase || 1;

    return {
      operationalFree,
      strategicReserve,
      lockedFinancing,
      freePercentage: Math.min(100, Math.max(0, Math.round((freeBase / sumPositive) * 100))),
      reservePercentage: Math.max(0, Math.round((reserveBase / sumPositive) * 100)),
      lockedPercentage: Math.max(0, Math.round((lockedBase / sumPositive) * 100)),
    };
  }, [records, totals.balance]);

  const rsGuardiaoDiagnosis = useMemo(() => {
    if (healthScore === null) {
      return {
        status: "Dados insuficientes",
        statusTone: "neutral",
        summary:
          "Ainda não há dados operacionais suficientes para calcular o índice de governança. Importe extratos bancários e títulos financeiros para habilitar a análise consolidada.",
        recommendations: [
          {
            priority: "Alta",
            action: "Completar fontes de dados",
            detail: isHubAcai
              ? "Disponibilize registros financeiros, títulos, comprovantes de entrega e pedidos para habilitar a análise consolidada."
              : "Disponibilize extratos bancários e títulos a receber/pagar para habilitar a análise consolidada."
          }
        ]
      };
    }

    let healthStatus = "Faixa experimental elevada";
    let statusTone = "positive";
    if (healthScore < 50) {
      healthStatus = "Faixa experimental baixa";
      statusTone = "negative";
    } else if (healthScore < 75) {
      healthStatus = "Faixa experimental intermediária";
      statusTone = "neutral";
    }

    if (isHubAcai) {
      const revenueFormatted = formatCurrency(hubAcaiMetrics.totalRevenue);
      const riskAmountFormatted = formatCurrency(deliveryMetrics.atRiskProtestAmount);
      const topFlavor = flavorsBreakdown[0]?.flavor || "Tradicional";
      const topFlavorShare =
        hubAcaiMetrics.totalBoxes > 0
          ? Math.round(((flavorsBreakdown[0]?.boxes || 0) / hubAcaiMetrics.totalBoxes) * 100)
          : 0;

      return {
        status: healthStatus,
        statusTone,
        summary: `Painel de governança Hub Açaí: índice calculado de ${healthScore}%. No comercial, foram consolidadas ${hubAcaiMetrics.totalBoxes} caixas (${revenueFormatted}), com o sabor '${topFlavor}' liderando ${topFlavorShare}% da esteira de pedidos. O caminhão HR opera a ${hubAcaiMetrics.hrOccupancy}% da capacidade. No financeiro, há ${riskAmountFormatted} associados a ${documentaryReviewCount} registro(s) para revisão humana.`,
        recommendations: [
          {
            priority: "Alta",
            action: "Revisão de evidências",
            detail: `Existem ${documentaryReviewCount} registro(s) que exigem revisão humana. Metadados cadastrados não autenticam arquivos ou assinaturas.`
          },
          {
            priority: "Média",
            action: "Ocupação da Frota HR",
            detail:
              hubAcaiMetrics.hrOccupancy > 85
                ? "Caminhão HR operando próximo da lotação (350 cx). Avaliar suporte de veículo auxiliar na rota."
                : "Capacidade da frota favorável. Margem livre para acolher novos pedidos sem custo extra de frete."
          },
          {
            priority: "Estratégica",
            action: "Revisão de correspondências",
            detail: `${readySettlements} correspondências candidatas para revisão humana. ${
              omieStatus?.status === "verified" ? "Integração Omie verificada." : "A integração Omie não está conectada."
            }`
          }
        ]
      };
    }

    const totalIncomingFormatted = formatCurrency(totals.incoming);
    const balanceFormatted = formatCurrency(totals.balance);

    return {
      status: healthStatus,
      statusTone,
      summary: `Painel de governança · ${companyName}: índice calculado em ${healthScore}%. Os registros financeiros disponíveis totalizam ${totalIncomingFormatted} em entradas e saldo líquido de ${balanceFormatted}. Existem ${readySettlements} correspondências candidatas para revisão humana; nenhuma baixa ou sincronização com ERP é executada automaticamente.`,
      recommendations: [
        {
          priority: "Alta",
          action: "Reconciliação ERP & Baixas",
          detail: `${readySettlements} correspondência(s) candidata(s) identificada(s) por valor e data; exigem revisão humana e não foram enviadas ao ERP.`
        },
        {
          priority: "Média",
          action: "Governança de Caixa",
          detail: `Saldo operacional mantido em ${balanceFormatted} distribuído entre as contas homologadas, com ${payableTitles.length} título(s) a pagar em aberto.`
        },
        {
          priority: "Estratégica",
          action: "Conferência de dados",
          detail: "Validar a origem e a cobertura dos dados antes de emitir demonstrativos ou afirmar sincronização contábil."
        }
      ]
    };
  }, [
    isHubAcai,
    healthScore,
    companyName,
    hubAcaiMetrics,
    deliveryMetrics,
    documentaryReviewCount,
    flavorsBreakdown,
    totals,
    readySettlements,
    omieStatus,
    payableTitles.length
  ]);

  // Fluxo de Caixa Projetado 7/15/30/60 dias com recebíveis e contas a pagar
  const cashFlowProjection = useMemo(
    () =>
      computeCashFlowProjection({
        currentBalance: totals.balance,
        titles: receivableTitles,
        payables: payableTitles
      }),
    [totals.balance, receivableTitles, payableTitles]
  );

  // Painel de Controladoria e Auditoria
  const controllershipSummary = useMemo(
    () => buildControllershipSummary({ auditEvents, matches }),
    [auditEvents, matches]
  );

  function handleCopyMemo() {
    const contextLines = isHubAcai
      ? `Valor dos pedidos na sessão: ${formatCurrency(hubAcaiMetrics.totalRevenue)} (${hubAcaiMetrics.totalBoxes} caixas)\n` +
        `Ocupação estimada da HR: ${hubAcaiMetrics.hrOccupancy}%\n` +
        `Pendências documentais: ${formatCurrency(deliveryMetrics.atRiskProtestAmount)}\n`
      : `Entradas importadas: ${formatCurrency(totals.incoming)}\n` +
        `Saldo consolidado: ${formatCurrency(totals.balance)}\n` +
        `Correspondências prontas: ${readySettlements} título(s)\n` +
        `Contas a pagar em aberto: ${payableTitles.length} título(s)\n`;

    const memoText =
      `*RELATÓRIO EXECUTIVO · RSBUILD OS*\n` +
      `Workspace: ${companyName}\n` +
      `Data: ${new Date().toLocaleDateString("pt-BR")}\n` +
      `Score Operacional: ${healthScore === null ? "Não calculado — dados insuficientes" : `${healthScore}%`}\n` +
      contextLines +
      `\n*Síntese do painel:*\n${rsGuardiaoDiagnosis.summary}\n\n` +
      `_Documento gerado a partir dos dados disponíveis no workspace; não representa aprovação ou sincronização externa._`;

    navigator.clipboard.writeText(memoText);
    setCopiedMemo(true);
    setTimeout(() => setCopiedMemo(false), 3000);
  }

  return {
    // props relevantes para as abas
    organizationId,
    organizationSlug,
    companyName,
    opsStats,
    opsStatsLoading,
    currentUserEmail,
    isPlatformAdministrator,
    canAdminIntegration,
    records,
    totals,
    titles,
    matches,
    proofs,
    deliveryMetrics,
    evaluations,
    orders,
    hubAcaiMetrics,
    onNavigateToTab,
    // estado
    activeSubTab,
    setActiveSubTab,
    copiedMemo,
    omieStatus,
    setOmieStatus,
    omieApiSyncAvailable,
    // derivados
    isHubAcai,
    documentaryReviewCount,
    incompleteEvidenceCount,
    readySettlements,
    receivableTitles,
    payableTitles,
    healthScore,
    scoreCompositionText,
    flavorsBreakdown,
    bankDistribution,
    morningCockpit,
    liquidityClassification,
    rsGuardiaoDiagnosis,
    cashFlowProjection,
    controllershipSummary,
    // handlers
    handleCopyMemo
  };
}

export type TorreContext = ReturnType<typeof useTorreControle>;
