"use client";

import { RsbuildIcon } from "@/app/components/rsbuild-icons";
import type { OpsCenterStats } from "@/app/components/executive/operational-workspace-home-view";
import type { EnabledModulesConfig, NavSection, WorkspaceIconName } from "@/app/types/workspace";

type Shortcut = {
  section: NavSection;
  title: string;
  description: string;
  icon: WorkspaceIconName;
  module: keyof EnabledModulesConfig;
  status?: string;
  alert?: boolean;
};

/**
 * Atalhos sóbrios do ambiente operacional (28/12/2026): substitui a Torre
 * de Controle orbital fora do QA. Mesmos números reais da mesa/registro,
 * sem palco — a operação entra direto no trabalho, em ordem de processo.
 * O QA mantém a Torre como está.
 */
export function OperationalShortcutsView({
  enabledModules,
  opsStats,
  opsStatsLoading,
  onNavigateToSection
}: {
  enabledModules: EnabledModulesConfig;
  opsStats?: OpsCenterStats;
  opsStatsLoading?: boolean;
  onNavigateToSection: (section: NavSection) => void;
}) {
  const allShortcuts: Shortcut[] = [
    {
      section: "integracao-omie",
      title: "Entradas",
      description: "Importar extrato bancário e documentos do mês",
      icon: "import",
      module: "reconciliation",
      status: opsStats ? `${opsStats.movementsCount} movimentações no registro` : undefined
    },
    {
      section: "conciliacao",
      title: "Conciliar",
      description: "Casar extrato com título, revisar divergências e baixar",
      icon: "reconciliation",
      module: "reconciliation",
      status: opsStats
        ? `${opsStats.pendingReviewCount} pendentes · ${opsStats.attentionCount} pedem revisão`
        : undefined,
      alert: Boolean(opsStats && opsStats.attentionCount > 0)
    },
    {
      section: "ciclo-mensal",
      title: "Fechamento",
      description: "Ciclo mensal, exportar formato Omie e pendências do mês",
      icon: "document",
      module: "reconciliation",
      status: opsStats ? `${opsStats.readyToSettleCount} prontos para baixa` : undefined
    },
    {
      section: "visao-geral",
      title: "Caixa",
      description: "Saldo, entradas e saídas do período",
      icon: "analytics",
      module: "finance",
      status: opsStats ? `${opsStats.titlesOpenCount} títulos em aberto` : undefined
    },
    {
      section: "movimentacoes",
      title: "Lançamentos",
      description: "Movimentações financeiras e classificação",
      icon: "finance",
      module: "finance"
    },
    {
      section: "precificacao",
      title: "Precificação",
      description: "Custo, margem e preço de venda",
      icon: "analytics",
      module: "finance"
    },
    {
      section: "pedidos-ha",
      title: "Pedidos",
      description: "Pedidos recebidos e preparação da expedição",
      icon: "integration",
      module: "logistics",
      status: opsStats ? `${opsStats.ordersCount} pedidos registrados` : undefined
    },
    {
      section: "canhotos",
      title: "Comprovantes e canhotos",
      description: "Conferência documental das entregas",
      icon: "delivery",
      module: "logistics",
      status: opsStats ? `${opsStats.proofsPendingCount} canhotos pendentes` : undefined,
      alert: Boolean(opsStats && opsStats.proofsPendingCount > 0)
    },
    {
      section: "relatorios",
      title: "Resultado de Caixa",
      description: "Entradas, saídas e evolução líquida do período",
      icon: "analytics",
      module: "audit"
    },
    {
      section: "auditoria",
      title: "Trilha de auditoria",
      description: "Quem fez o quê, quando e com qual evidência",
      icon: "audit",
      module: "audit"
    }
  ];
  const shortcuts = allShortcuts.filter((shortcut) => enabledModules[shortcut.module]);

  return (
    <section aria-labelledby="operational-shortcuts-title" style={{ display: "grid", gap: 18, maxWidth: 1160, margin: "0 auto", paddingBottom: 36 }}>
      <div style={{ display: "grid", gap: 4 }}>
        <div className="eyebrow">ATALHOS OPERACIONAIS</div>
        <h2 id="operational-shortcuts-title" style={{ color: "var(--ink)", margin: 0, fontSize: 22, letterSpacing: "-0.02em" }}>
          Operação
        </h2>
        <p style={{ color: "var(--muted)", margin: 0, fontSize: 13.5, lineHeight: 1.55 }} role={opsStatsLoading && !opsStats ? "status" : undefined}>
          {opsStatsLoading && !opsStats
            ? "Lendo movimentos e títulos do registro…"
            : opsStats
              ? `${opsStats.pendingReviewCount} pendentes na conciliação · ${opsStats.attentionCount} pedem revisão · ${opsStats.titlesOpenCount} títulos em aberto.`
              : "Entre direto no trabalho, na ordem do processo."}
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 240px), 1fr))", gap: 12 }}>
        {shortcuts.map((shortcut) => (
          <button
            key={shortcut.section}
            type="button"
            onClick={() => onNavigateToSection(shortcut.section)}
            className="card cockpit-card"
            style={{
              display: "grid",
              alignContent: "start",
              gap: 12,
              minHeight: 124,
              padding: 18,
              borderRadius: 14,
              color: "var(--ink)",
              textAlign: "left",
              cursor: "pointer",
              borderLeft: shortcut.alert ? "3px solid var(--rsbuild-terracotta, #B5583C)" : undefined
            }}
          >
            <span style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
              <span style={{ display: "grid", placeItems: "center", width: 48, height: 48, borderRadius: 12, background: "var(--rsbuild-terracotta-soft, rgba(181,88,60,.10))" }}>
                <RsbuildIcon name={shortcut.icon} size={24} tone="accent" />
              </span>
              {shortcut.alert && (
                <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".5px", color: "var(--rsbuild-terracotta, #B5583C)" }}>
                  ATENÇÃO
                </span>
              )}
            </span>
            <span style={{ display: "grid", gap: 4 }}>
              <strong style={{ fontSize: 15, lineHeight: 1.25 }}>{shortcut.title}</strong>
              <span style={{ color: "var(--muted)", fontSize: 12.5, lineHeight: 1.5 }}>{shortcut.description}</span>
              {shortcut.status && (
                <span style={{ color: "var(--muted)", fontSize: 12.5, fontWeight: 600, lineHeight: 1.5 }}>{shortcut.status}</span>
              )}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
