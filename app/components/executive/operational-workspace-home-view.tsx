"use client";

import { useEffect, useMemo, useState } from "react";
import { searchPlatformResources } from "@/lib/resource-search";
import { RUBI_CONVERSATION_LABEL, resolveRubiContextualAction } from "@/lib/rubi-contextual-action";

import { RsbuildIcon } from "@/app/components/rsbuild-icons";
import { type RubiPresenceState } from "@/app/components/ai/rubi-presence";
import { RubiCommandCenter, type RubiOrbitModule } from "@/app/components/ai/rubi-command-center";
import { RubiChannelDrawer } from "@/app/components/ai/rubi-channel-drawer";
import { RubiWhatsAppPanel } from "@/app/components/admin/rubi-whatsapp-panel";
import { MODULE_CONFIGS } from "@/app/components/shell/sidebar";
import { WorkspaceIdentityHeader } from "@/app/components/shell/workspace-identity-header";
import {
  type EnabledModulesConfig,
  type ModuleType,
  type NavSection,
  type OrganizationId,
  type WorkspaceIconName
} from "@/app/types/workspace";

type PillarItem = {
  number: string;
  title: string;
  description: string;
  icon: WorkspaceIconName;
};

type RealityProfile = {
  eyebrow: string;
  headline: string;
  summary: string;
  environmentBadge: string;
  statusLabel: string;
  orgSubtitle: string;
  sectionEyebrow: string;
  sectionTitle: string;
  sectionSubtitle: string;
  pillars: PillarItem[];
  footerTitle: string;
  footerBody: string;
};

function resolveRealityProfile(
  organizationSlug: OrganizationId,
  organizationName: string,
  description?: string
): RealityProfile {
  const isQa = organizationSlug.endsWith("_qa");

  if (organizationSlug === "mundo_sabor" || organizationSlug === "mundo_sabor_qa") {
    return {
      eyebrow: isQa
        ? "RSBUILD OS · INDÚSTRIA ALIMENTÍCIA · AMBIENTE QA"
        : "RSBUILD OS · INDÚSTRIA ALIMENTÍCIA",
      headline: "Operação financeira e conciliação multibanco conectadas.",
      summary:
        "Ambiente dedicado da Mundo do Sabor para ingestão de extratos bancários, conferência de títulos a pagar e receber do Omie e rastreabilidade operacional.",
      environmentBadge: isQa ? "HOMOLOGAÇÃO · AMBIENTE QA" : "AMBIENTE OPERACIONAL",
      statusLabel: isQa ? "● ESCOPO DE HOMOLOGAÇÃO QA" : "● OPERAÇÃO ATIVA",
      orgSubtitle: isQa
        ? "Ambiente isolado para homologação de extratos, títulos Omie e rotinas financeiras."
        : "Central operacional da indústria com conciliação multibanco e governança de caixa.",
      sectionEyebrow: `COMO A ${organizationName.toUpperCase()} OPERA`,
      sectionTitle: "Pilares da operação financeira",
      sectionSubtitle:
        "Frentes estruturadas para manter previsibilidade de caixa, conferência bancária e integridade documental.",
      pillars: [
        {
          number: "01",
          title: "Extratos & Movimentação Multibanco",
          description:
            "Importação padronizada de arquivos OFX e CSV (Itaú, Safra e demais instituições) com identificação automática de conta e agência.",
          icon: "import"
        },
        {
          number: "02",
          title: "Conciliação & Baixas ERP",
          description:
            "Cruzamento direcional entre movimentos bancários e títulos a receber ou pagar, com mapeamento flexível de planilhas e trilha auditável.",
          icon: "reconciliation"
        },
        {
          number: "03",
          title: "Controladoria & Conformidade",
          description:
            "Acompanhamento de vencimentos, exposição documental de canhotos e histórico imutável de decisões por usuário e alçada.",
          icon: "guardian"
        }
      ],
      footerTitle: "Isolamento organizacional e trilha auditável",
      footerBody:
        "Todos os extratos, títulos e decisões deste ambiente permanecem isolados à organização ativa, com registro de responsável, data e justificativa em cada conferência."
    };
  }

  if (organizationSlug === "hub_acai" || organizationSlug === "hub_acai_qa") {
    return {
      eyebrow: isQa
        ? "RSBUILD OS · DISTRIBUIÇÃO EXPRESSA · AMBIENTE QA"
        : "RSBUILD OS · DISTRIBUIÇÃO EXPRESSA",
      headline: "Pedidos rápidos, logística de frota e caixa em sincronia.",
      summary:
        "Ambiente operacional do Hub Açaí para estruturar pedidos recebidos por mensagem, acompanhar cubagem da frota HR e conferir recebimentos e canhotos.",
      environmentBadge: isQa ? "HOMOLOGAÇÃO · AMBIENTE QA" : "DISTRIBUIÇÃO ATIVA",
      statusLabel: isQa ? "● ESCOPO DE HOMOLOGAÇÃO QA" : "● OPERAÇÃO ATIVA",
      orgSubtitle: isQa
        ? "Ambiente isolado para testes de pedidos WhatsApp, logística HR e conciliação."
        : "Operação de distribuição expressa com roteirização, canhotos e conferência financeira.",
      sectionEyebrow: `COMO O ${organizationName.toUpperCase()} OPERA`,
      sectionTitle: "Pilares da distribuição expressa",
      sectionSubtitle:
        "Fluxo integrado do pedido comercial ao comprovante de entrega e fechamento financeiro diário.",
      pillars: [
        {
          number: "01",
          title: "Pedidos & Demanda Comercial",
          description:
            "Leitura estruturada de pedidos por sabor e volume de caixas com preparação padronizada para faturamento no ERP.",
          icon: "delivery"
        },
        {
          number: "02",
          title: "Frota HR & Protocolo de Canhotos",
          description:
            "Monitoramento da ocupação logística (capacidade de 350 caixas) e conferência documental de comprovantes de entrega.",
          icon: "logistics"
        },
        {
          number: "03",
          title: "Conciliação & Fluxo de Caixa",
          description:
            "Conferência entre boletos, recebimentos bancários e títulos em aberto com visibilidade diária de liquidez.",
          icon: "finance"
        }
      ],
      footerTitle: "Operação orientada por alçada e rastreabilidade",
      footerBody:
        "Pedidos, entregas e lançamentos financeiros respeitam as permissões de cada operador e ficam isolados neste workspace."
    };
  }

  return {
    eyebrow: isQa
      ? "RSBUILD OS · AMBIENTE DE HOMOLOGAÇÃO"
      : "RSBUILD OS · WORKSPACE OPERACIONAL",
    headline: "Operação conectada com visibilidade e controle.",
    summary:
      description ||
      "Ambiente estruturado para integrar movimentações financeiras, conferência de títulos e governança operacional em um único lugar.",
    environmentBadge: isQa ? "HOMOLOGAÇÃO · AMBIENTE QA" : "AMBIENTE OPERACIONAL",
    statusLabel: isQa ? "● CONTEXTO QA" : "● OPERAÇÃO ATIVA",
    orgSubtitle: "Espaço operacional dedicado da organização com acesso aos módulos contratados.",
    sectionEyebrow: `COMO A ${organizationName.toUpperCase()} OPERA`,
    sectionTitle: "Frentes do ambiente",
    sectionSubtitle:
      "Módulos organizados para dar ritmo à rotina diária sem misturar responsabilidades.",
    pillars: [
      {
        number: "01",
        title: "Gestão Financeira",
        description: "Importação de extratos bancários, acompanhamento de saldo e visão consolidada.",
        icon: "finance"
      },
      {
        number: "02",
        title: "Reconciliação ERP",
        description: "Conferência de títulos a receber e pagar contra movimentações reais de conta.",
        icon: "reconciliation"
      },
      {
        number: "03",
        title: "Auditoria & Governança",
        description: "Rastreabilidade completa de ações, responsáveis e evidências operacionais.",
        icon: "guardian"
      }
    ],
    footerTitle: "Acesso orientado por responsabilidade",
    footerBody:
      "Cada módulo e ação é liberado conforme o papel do usuário e as licenças ativas desta organização."
  };
}

const MODULE_DESTINATIONS: Record<ModuleType, NavSection> = {
  finance: "visao-geral",
  reconciliation: "integracao-omie",
  logistics: "pedidos-ha",
  audit: "torre-controle"
};

const MODULE_DESCRIPTIONS: Record<ModuleType, string> = {
  finance: "Movimentações, importações e visão financeira",
  reconciliation: "Conferência de títulos, conciliação e baixas",
  logistics: "Pedidos, expedição e comprovantes de entrega",
  audit: "Governança, rastreabilidade e auditoria operacional"
};

export type OpsCenterStats = {
  movementsCount: number;
  pendingReviewCount: number;
  periodBalance: number;
  titlesOpenCount: number;
  titlesRegistryCount?: number;
  readyToSettleCount: number;
  readyToSettleAmount: number;
  readyToConferenceCount?: number;
  readyToConferenceAmount?: number;
  suggestedCount?: number;
  attentionCount: number;
  proofsPendingCount: number;
  ordersCount: number;
  totalBoxes: number;
  /** Quando esta leitura foi feita (ISO): mostrador declara a atualização. */
  observedAt?: string;
};

type Props = {
  organizationSlug: OrganizationId;
  organizationId?: string;
  organizationName: string;
  organizationDescription?: string;
  companyLogoUrl?: string;
  brandColor?: string;
  tagline?: string;
  enabledModules: EnabledModulesConfig;
  opsStats?: OpsCenterStats;
  opsStatsLoading?: boolean;
  onImportFile?: () => void;
  onNavigateToSection: (section: NavSection) => void;
};

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function GadgetCard({
  icon,
  label,
  value,
  hint,
  source,
  observedAt,
  proportion,
  alert,
  onClick
}: {
  icon: WorkspaceIconName;
  label: string;
  value: string;
  hint?: string;
  /** Fonte do número: de onde a Rubi está lendo. */
  source?: string;
  observedAt?: string;
  /** 0..1 quando há universo conhecido: barra do mostrador. */
  proportion?: number;
  alert?: boolean;
  onClick: () => void;
}) {
  const observed = observedAt ? new Date(observedAt) : null;
  const observedLabel = observed && Number.isFinite(observed.getTime())
    ? observed.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="card cockpit-card"
      style={{
        display: "grid",
        gap: 10,
        padding: "18px 20px",
        textAlign: "left",
        cursor: "pointer",
        color: "var(--ink)",
        borderLeft: alert ? "3px solid var(--rsbuild-terracotta, #B5583C)" : undefined
      }}
    >
      <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <RsbuildIcon name={icon} size={22} tone="accent" />
        {alert && (
          <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: ".5px", color: "var(--rsbuild-terracotta, #B5583C)" }}>
            ATENÇÃO
          </span>
        )}
      </span>
      <span style={{ display: "grid", gap: 3 }}>
        <strong style={{ fontSize: 24, fontWeight: 750, letterSpacing: "-0.02em" }}>{value}</strong>
        <span style={{ color: "var(--muted)", fontSize: 12, fontWeight: 600 }}>{label}</span>
        {hint && <span style={{ color: "var(--muted)", fontSize: 12.5, lineHeight: 1.5 }}>{hint}</span>}
        {typeof proportion === "number" && (
          <span aria-hidden="true" style={{ display: "block", height: 5, borderRadius: 999, background: "var(--line)", overflow: "hidden" }}>
            <span style={{ display: "block", height: "100%", width: `${Math.max(0, Math.min(1, proportion)) * 100}%`, background: alert ? "var(--rsbuild-terracotta, #B5583C)" : "var(--rsbuild-terracotta, #B5583C)", borderRadius: 999 }} />
          </span>
        )}
        {(source || observedLabel) && (
          <span style={{ color: "var(--muted)", fontSize: 11.5, lineHeight: 1.45 }}>
            {source}{source && observedLabel ? " · " : ""}{observedLabel ? `lido às ${observedLabel}` : ""}
          </span>
        )}
      </span>
    </button>
  );
}

export function OperationalWorkspaceHomeView({
  organizationSlug,
  organizationId,
  organizationName,
  organizationDescription,
  companyLogoUrl,
  brandColor,
  tagline,
  enabledModules,
  opsStats,
  opsStatsLoading,
  onImportFile,
  onNavigateToSection
}: Props) {
  const profile = resolveRealityProfile(organizationSlug, organizationName, organizationDescription);
  // Celeridade operacional (28/12/2026): no ambiente operacional, interface
  // leve — atalhos primeiro e sem Central de Comandos da Rubi. O QA fica
  // fora desta mudança e mantém a Central e os atalhos como estão.
  const isQaEnvironment = organizationSlug.endsWith("_qa");
  const operationalLayout = !isQaEnvironment;
  const showRubiCommandCenter = !operationalLayout;
  const activeModules = MODULE_CONFIGS.filter((mod) => enabledModules[mod.id]);
  const hasFinance = enabledModules.finance;
  const hasReconciliation = enabledModules.reconciliation;
  const hasLogistics = enabledModules.logistics;
  const [resourceQuery, setResourceQuery] = useState("");
  const [rubiOpen, setRubiOpen] = useState(false);
  // Propostas aguardando humano: mesmo registro da transparência/governança.
  const [pendingProposals, setPendingProposals] = useState<number | null>(null);
  useEffect(() => {
    if (!organizationId) return;
    let alive = true;
    fetch(`/api/rubi/transparency?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!alive || !data) return;
        const item = Array.isArray(data.governance)
          ? data.governance.find((g: { key?: string }) => g.key === "propostas")
          : null;
        const value = item ? Number(item.value) : NaN;
        if (Number.isFinite(value)) setPendingProposals(value);
      })
      .catch(() => { /* sem número inventado: ação segue pelos fatos da mesa */ });
    return () => { alive = false; };
  }, [organizationId]);
  const rubiAction = resolveRubiContextualAction({
    loading: Boolean(opsStatsLoading && !opsStats),
    readyToSettleCount: opsStats?.readyToSettleCount,
    readyToConferenceCount: opsStats?.readyToConferenceCount,
    attentionCount: opsStats?.attentionCount,
    suggestedCount: opsStats?.suggestedCount,
    pendingReviewCount: opsStats?.pendingReviewCount,
    proofsPendingCount: opsStats?.proofsPendingCount,
    pendingProposals
  });
  const runRubiAction = () => {
    if (rubiAction.target === "conciliacao") onNavigateToSection("conciliacao");
    else if (rubiAction.target === "canhotos") onNavigateToSection("canhotos");
    else if (rubiAction.target === "propostas" || rubiAction.target === "memoria") onNavigateToSection("auditoria");
    else if (rubiAction.target === "conversa") setRubiOpen(true);
  };
  const rubiState: RubiPresenceState = !opsStats ? "observando" : opsStats.readyToSettleCount > 0 ? "propondo" : opsStats.attentionCount > 0 ? "alerta" : (opsStats.suggestedCount ?? 0) > 0 ? "propondo" : "observando";
  const rubiLine = opsStatsLoading
    ? "Lendo a operação agora — os números aparecem assim que a leitura terminar."
    : !opsStats
    ? "Estou observando a operação. Abra meu canal para pedir uma leitura ou uma proposta — nada executa sem sua aprovação."
    : opsStats.readyToSettleCount > 0
      ? `${opsStats.readyToSettleCount} ${opsStats.readyToSettleCount === 1 ? "item pronto" : "itens prontos"} para baixa na mesa (${brl.format(opsStats.readyToSettleAmount)}). A confirmação continua sendo sua.`
      : opsStats.attentionCount > 0
        ? `${opsStats.attentionCount} ${opsStats.attentionCount === 1 ? "item pede" : "itens pedem"} revisão na conciliação.`
        : `${opsStats.pendingReviewCount} pendentes na mesa · ${opsStats.titlesOpenCount} títulos em aberto no registro. Sem proposta aguardando agora.`;
  const rubiModules: RubiOrbitModule[] = [
    ...(hasFinance ? [{ label: "Documentos", icon: "document" as const, hint: "Extratos e arquivos do mês", onClick: () => onNavigateToSection("importacoes") }] : []),
    ...(hasReconciliation ? [{ label: "Conciliar", icon: "matching" as const, hint: "Entradas, mesa e fechamento", badge: opsStats?.attentionCount || undefined, status: opsStats ? `${opsStats.pendingReviewCount} pendentes` : undefined, onClick: () => onNavigateToSection("conciliacao") }] : []),
    ...(hasFinance ? [{ label: "Finanças", icon: "finance" as const, hint: "Caixa e movimentações", status: opsStats ? `${opsStats.movementsCount} movimentos` : undefined, onClick: () => onNavigateToSection("movimentacoes") }] : []),
    ...(hasFinance ? [{ label: "Precificação", icon: "analytics" as const, hint: "Preço com margem protegida", onClick: () => onNavigateToSection("precificacao") }] : []),
    ...(hasLogistics ? [{ label: "Logística", icon: "delivery" as const, hint: "Pedidos e canhotos", onClick: () => onNavigateToSection("pedidos-ha") }] : []),
    ...(enabledModules.audit ? [{ label: "Governança", icon: "guardian" as const, hint: "Auditoria e acessos", onClick: () => onNavigateToSection("auditoria") }] : [])
  ];
  const resourceResults = useMemo(
    () => searchPlatformResources(resourceQuery, enabledModules, 8, { operational: operationalLayout }),
    [resourceQuery, enabledModules, operationalLayout]
  );

  const shortcutsSection = (
      <section aria-label={resourceQuery ? "Resultados da busca" : "Atalhos"} style={{ display: "grid", gap: 10 }}>
        <div className="eyebrow">{resourceQuery ? "RESULTADOS" : "ATALHOS"}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 220px), 1fr))", gap: 12 }}>
          {resourceResults.map((resource) => (
            <button
              key={`${resource.section}-${resource.title}`}
              type="button"
              onClick={() => onNavigateToSection(resource.section)}
              className="card cockpit-card"
              style={{ display: "grid", alignContent: "start", gap: 12, minHeight: 124, padding: 18, borderRadius: 16, color: "var(--ink)", textAlign: "left", cursor: "pointer" }}
            >
              <span style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
                <span style={{ display: "grid", placeItems: "center", width: 48, height: 48, borderRadius: 12, background: "var(--rsbuild-terracotta-soft, rgba(181,88,60,.10))" }}>
                  <RsbuildIcon name={resource.icon} size={24} tone="accent" />
                </span>
                <span style={{ color: "var(--muted)", fontSize: 12, fontWeight: 800, letterSpacing: ".6px" }}>{resource.moduleLabel.toUpperCase()}</span>
              </span>
              <span style={{ display: "grid", gap: 4 }}>
                <strong style={{ fontSize: 15, lineHeight: 1.25 }}>{resource.title}</strong>
                {resourceQuery && <span style={{ color: "var(--muted)", fontSize: 12, lineHeight: 1.45 }}>{resource.description}</span>}
              </span>
            </button>
          ))}
        </div>
      </section>
  );

  return (
    <section
      aria-labelledby="workspace-launcher-title"
      style={{ display: "grid", gap: 22, paddingBottom: 36, maxWidth: 1160, margin: "0 auto" }}
    >
      <WorkspaceIdentityHeader
        slug={organizationSlug}
        name={organizationName}
        logoUrl={companyLogoUrl}
        brandColor={brandColor}
        tagline={tagline}
        headline={profile.headline}
      />

      <section aria-label="Buscar recurso" style={{ display: "grid", gap: 12, justifyItems: "center", textAlign: "center" }}>
        <label style={{ display: "grid", gap: 10, width: "min(100%, 760px)", justifyItems: "center" }}>
          <span style={{ fontSize: "clamp(24px, 3.4vw, 32px)", fontWeight: 750, letterSpacing: "-0.02em", lineHeight: 1.15, color: "var(--ink)" }}>O que você procura?</span>
          <span style={{ fontSize: 14, lineHeight: 1.5, color: "var(--muted)" }}>Pergunte do seu jeito — a gente encontra o caminho na plataforma.</span>
          <input
            type="search"
            value={resourceQuery}
            onChange={(event) => setResourceQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && resourceResults[0]) onNavigateToSection(resourceResults[0].section);
            }}
            placeholder="Ex.: baixar um título, importar extrato, ver o saldo…"
            aria-label="Buscar recurso da plataforma em linguagem natural"
            style={{ width: "100%", minHeight: 56, padding: "15px 22px", borderRadius: 999, boxShadow: "0 10px 32px rgba(0,0,0,.09)", border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 16, textAlign: "center" }}
          />
        </label>
          {resourceQuery && resourceResults.length === 0 && (
            <p style={{ color: "var(--muted)", fontSize: 13, margin: 0 }}>Nada encontrado para “{resourceQuery}”. Tente “extrato”, “título” ou “saldo”.</p>
          )}
      </section>

      {operationalLayout && shortcutsSection}

      {showRubiCommandCenter && (
      <RubiCommandCenter
        workspaceKey={organizationSlug}
        organizationId={organizationId}
        eyebrow="RUBI · CENTRAL DE COMANDOS"
        line={rubiLine}
        state={rubiState}
        primaryLabel={rubiAction.label}
        primaryDisabled={rubiAction.disabled}
        onPrimary={runRubiAction}
        secondaryLabel={RUBI_CONVERSATION_LABEL}
        onSecondary={() => setRubiOpen(true)}
        modules={rubiModules}
      />
      )}

      {opsStatsLoading && (
        <section aria-label="Painel do dia carregando" role="status" style={{ display: "grid", gap: 12 }}>
          <div className="eyebrow">{operationalLayout ? "PAINEL DO DIA" : "PAINEL DO DIA · O QUE A RUBI ESTÁ VENDO"}</div>
          <p style={{ color: "var(--muted)", margin: 0, fontSize: 13 }}>Lendo movimentos e títulos do registro…</p>
          <div aria-hidden="true" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: 12 }}>
            {[0,1,2,3].map((i) => <div key={i} className="card" style={{ minHeight: 118, opacity: .45 }} />)}
          </div>
        </section>
      )}
      {!opsStatsLoading && opsStats && (
        <section style={{ display: "grid", gap: 12 }}>
          <div>
            <div className="eyebrow">{operationalLayout ? "PAINEL DO DIA" : "PAINEL DO DIA · TRANSPARÊNCIA DA RUBI"}</div>
            <h2 style={{ color: "var(--ink)", margin: "4px 0 2px", fontSize: 18 }}>
              {operationalLayout ? "Operação agora" : "O que ela está vendo agora"}
            </h2>
            <p style={{ color: "var(--muted)", margin: 0, fontSize: 13 }}>
              Mesmos números da mesa e do registro — cada mostrador diz a fonte e abre a camada dele.
            </p>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
              gap: 12
            }}
          >
            {hasReconciliation && (
              <GadgetCard
                icon="reconciliation"
                label="prontos para baixa"
                value={String(opsStats.readyToSettleCount)}
                hint={`${brl.format(opsStats.readyToSettleAmount)} p/ baixar · ${opsStats.readyToConferenceCount ?? 0} exato(s) p/ conferir (já liquidado) · ${opsStats.suggestedCount ?? 0} com sugestão`}
                source="motor da mesa de conciliação"
                observedAt={opsStats.observedAt}
                alert={opsStats.attentionCount > 0}
                onClick={() => onNavigateToSection("conciliacao")}
              />
            )}
            {hasReconciliation && (
              <GadgetCard
                icon="matching"
                label="divergências ou sem identificação"
                value={String(opsStats.attentionCount)}
                hint="Movimentos elegíveis sem sugestão — agregados ficam na trilha própria"
                source="mesmo motor da mesa"
                observedAt={opsStats.observedAt}
                alert={opsStats.attentionCount > 0}
                onClick={() => onNavigateToSection("conciliacao")}
              />
            )}
            {hasFinance && (
              <GadgetCard
                icon="finance"
                label="movimentações no período"
                value={String(opsStats.movementsCount)}
                hint={`${opsStats.pendingReviewCount} pendentes na mesa de conciliação · saldo no período ${brl.format(opsStats.periodBalance)}`}
                source="extratos importados no registro"
                observedAt={opsStats.observedAt}
                proportion={opsStats.movementsCount ? opsStats.pendingReviewCount / opsStats.movementsCount : 0}
                onClick={() => onNavigateToSection("movimentacoes")}
              />
            )}
            {hasFinance && (
              <GadgetCard
                icon="document"
                label="títulos em aberto"
                value={String(opsStats.titlesOpenCount)}
                hint={`de ${opsStats.titlesRegistryCount ?? opsStats.titlesOpenCount} títulos no registro permanente`}
                source="registro permanente de títulos"
                observedAt={opsStats.observedAt}
                proportion={opsStats.titlesRegistryCount ? opsStats.titlesOpenCount / opsStats.titlesRegistryCount : undefined}
                onClick={() => onNavigateToSection("baixas")}
              />
            )}
            {hasLogistics && (
              <GadgetCard
                icon="delivery"
                label="canhotos pendentes"
                value={String(opsStats.proofsPendingCount)}
                hint="Entregas aguardando comprovante"
                source="registro de canhotos"
                observedAt={opsStats.observedAt}
                alert={opsStats.proofsPendingCount > 0}
                onClick={() => onNavigateToSection("canhotos")}
              />
            )}
            {hasLogistics && (
              <GadgetCard
                icon="logistics"
                label="pedidos registrados"
                value={String(opsStats.ordersCount)}
                hint={`${opsStats.totalBoxes} caixas na operação`}
                source="registro de pedidos"
                observedAt={opsStats.observedAt}
                onClick={() => onNavigateToSection("pedidos-ha")}
              />
            )}
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            {hasReconciliation && (
              <button
                type="button"
                className="secondary-button"
                onClick={() => onNavigateToSection("conciliacao")}
                style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
              >
                <RsbuildIcon name="reconciliation" size={16} tone="primary" />
                Abrir conciliação
              </button>
            )}
            {onImportFile && hasFinance && (
              <button
                type="button"
                className="secondary-button"
                onClick={onImportFile}
                style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
              >
                <RsbuildIcon name="import" size={16} tone="accent" />
                Importar extrato
              </button>
            )}
            {hasFinance && (
              <button
                type="button"
                className="secondary-button"
                onClick={() => onNavigateToSection("importacoes")}
                style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
              >
                <RsbuildIcon name="document" size={16} tone="accent" />
                Central de documentos
              </button>
            )}
          </div>
        </section>
      )}


      {organizationId && <RubiWhatsAppPanel organizationId={organizationId} />}

      {!operationalLayout && shortcutsSection}
      <RubiChannelDrawer
        isOpen={rubiOpen}
        onClose={() => setRubiOpen(false)}
        workspaceContext={{ organizationSlug, companyName: organizationName, currentSection: "workspace", enabledModules }}
        onNavigateToSection={onNavigateToSection}
      />

    </section>
  );
}
